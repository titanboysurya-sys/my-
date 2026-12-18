import crypto from 'node:crypto';
import os from 'node:os';
import { execFile } from 'node:child_process';
import fs from 'node:fs/promises';
import { promisify } from 'node:util';
import { config, sanitizeErrorMessage } from '../config/env.js';
import { uploadToStorageWithAutoBucket } from '../db/supabase.js';
import { resolveConfinedPath } from '../security/urlGuard.js';
import { resolveUserProviderKey } from './credentialService.js';
import {
  parseDelimitedScriptSections,
  prepareExpressiveTtsText,
  sanitizeSpokenNarration,
  sanitizeSubtitleDisplayText,
} from './narrationSanitizer.js';
import {
  isModelRetiredOrUnsupportedError,
  markGeminiTtsModelRetired,
  resolveActiveGeminiTtsModels,
} from './modelResolver.js';
import {
  buildRoleVocalDirectionPrompt,
  normalizeSpeakerRole,
  normalizeVoiceCastConfig,
  parseMultiSpeakerDialogueTurns,
  shapeSpeakerTurnAudioToWav,
  stitchDialogueTurnWavsWithPauses,
  type SpeakerRoleType,
  type VoiceCastConfig,
} from './multiSpeakerService.js';

const execFileAsync = promisify(execFile);

export type VoiceProviderName = 'gemini_tts' | 'elevenlabs';

export type VoiceMoodPreset =
  | 'auto'
  | 'energetic'
  | 'emotional'
  | 'suspense'
  | 'spiritual'
  | 'cinematic'
  | 'casual';

export type VoiceFxPreset =
  | 'studio_clean'
  | 'warm_podcast'
  | 'spiritual_echo'
  | 'cinematic_deep'
  | 'horror_eerie'
  | 'raw';

export function normalizeVoiceMood(raw?: string | null): VoiceMoodPreset {
  switch ((raw || 'auto').trim().toLowerCase()) {
    case 'energetic':
    case 'viral':
    case 'excited':
      return 'energetic';
    case 'emotional':
    case 'story':
    case 'warm':
      return 'emotional';
    case 'suspense':
    case 'horror':
    case 'mystery':
    case 'thriller':
      return 'suspense';
    case 'spiritual':
    case 'devotional':
    case 'calm':
      return 'spiritual';
    case 'cinematic':
    case 'epic':
    case 'documentary':
      return 'cinematic';
    case 'casual':
    case 'friendly':
    case 'podcast':
      return 'casual';
    case 'auto':
    default:
      return 'auto';
  }
}

export function normalizeVoiceFx(raw?: string | null): VoiceFxPreset {
  switch ((raw || 'studio_clean').trim().toLowerCase()) {
    case 'warm_podcast':
    case 'podcast':
      return 'warm_podcast';
    case 'spiritual_echo':
    case 'echo':
    case 'reverb':
    case 'spiritual':
      return 'spiritual_echo';
    case 'cinematic_deep':
    case 'cinematic':
    case 'deep':
      return 'cinematic_deep';
    case 'horror_eerie':
    case 'horror':
    case 'eerie':
      return 'horror_eerie';
    case 'raw':
    case 'none':
    case 'off':
      return 'raw';
    case 'studio_clean':
    case 'clean':
    default:
      return 'studio_clean';
  }
}

/**
 * Builds the official concise Gemini TTS vocal direction wrapper when an explicit
 * mood preset is chosen. In 'auto' mode, sends pure expressive text (preserving emojis
 * and inline [laughs]/[sigh]/[whispering] cues) so the model follows the script naturally.
 */
export function buildGeminiTtsStylePrompt(mood: VoiceMoodPreset, spokenText: string): string {
  const text = spokenText.trim();
  if (!text) return '';
  switch (mood) {
    case 'energetic':
      return `Say with high energy, excitement, and punchy viral storytelling pacing: ${text}`;
    case 'emotional':
      return `Say warmly, deeply emotionally, and empathetically like a heartfelt storyteller: ${text}`;
    case 'suspense':
      return `Say in a low, gripping, suspenseful, dramatic whisper-to-intense thriller tone: ${text}`;
    case 'spiritual':
      return `Say in a serene, deeply calm, reverent, soulful spiritual voice with gentle pauses: ${text}`;
    case 'cinematic':
      return `Say in a deep, resonant, authoritative cinematic documentary voice: ${text}`;
    case 'casual':
      return `Say in a natural, relaxed, friendly conversational podcast tone: ${text}`;
    case 'auto':
    default:
      return text;
  }
}

/**
 * Returns a safe, strictly allowlisted FFmpeg audio mastering filter chain for each
 * Studio Voice FX preset (applied on dry narration in live previews and final FFmpeg mix).
 */
export function buildVoiceFxAudioFilter(fx: VoiceFxPreset): string {
  switch (fx) {
    case 'warm_podcast':
      return 'highpass=f=75,equalizer=f=135:t=q:w=1.1:g=3.5,equalizer=f=3200:t=q:w=1.4:g=2.2,acompressor=threshold=-18dB:ratio=2.8:attack=12:release=140';
    case 'spiritual_echo':
      return 'highpass=f=80,equalizer=f=180:t=q:w=1.2:g=2.0,equalizer=f=2800:t=q:w=1.4:g=1.4,aecho=0.82:0.86:55|115:0.26|0.14';
    case 'cinematic_deep':
      return 'highpass=f=65,equalizer=f=110:t=q:w=1.0:g=4.5,equalizer=f=3600:t=q:w=1.3:g=1.8,aecho=0.84:0.88:40:0.18,acompressor=threshold=-16dB:ratio=3.0:attack=10:release=120';
    case 'horror_eerie':
      return 'highpass=f=90,lowpass=f=7600,equalizer=f=140:t=q:w=1.1:g=3.0,aecho=0.8:0.84:75|155:0.30|0.18';
    case 'raw':
      return '';
    case 'studio_clean':
    default:
      return 'highpass=f=75,equalizer=f=160:t=q:w=1.2:g=1.4,equalizer=f=3400:t=q:w=1.5:g=1.6';
  }
}

export async function applyVoiceFxToAudioBuffer(
  buffer: Buffer,
  ext: string,
  fx: VoiceFxPreset
): Promise<Buffer> {
  const filter = buildVoiceFxAudioFilter(fx);
  if (!filter) return buffer;
  const tmpPrefix = `${os.tmpdir()}/tts_fx_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
  const inPath = `${tmpPrefix}_in.${ext}`;
  const outPath = `${tmpPrefix}_out.${ext}`;
  try {
    await fs.writeFile(inPath, buffer);
    const fullFilter = `${filter},dynaudnorm=f=150:g=15`;
    await execFileAsync(
      config.ffmpegPath,
      ['-y', '-threads', '1', '-i', inPath, '-af', fullFilter, outPath],
      { timeout: 60_000, maxBuffer: 4 * 1024 * 1024 }
    );
    return await fs.readFile(outPath);
  } catch {
    return buffer;
  } finally {
    await fs.rm(inPath, { force: true }).catch(() => undefined);
    await fs.rm(outPath, { force: true }).catch(() => undefined);
  }
}

export interface StudioVoiceProfile {
  id: string;
  displayName: string;
  label: string;
  gender: 'male' | 'female';
  tone: string;
  style: string;
  geminiVoiceName: string;
  elevenLabsVoiceId: string;
}

/**
 * Full 30-voice official Gemini TTS prebuilt catalog (16 Male + 14 Female) mapped to
 * distinct ElevenLabs premade voice IDs so every voice works seamlessly on both providers.
 */
export const STUDIO_VOICE_CATALOG: StudioVoiceProfile[] = [
  // --- MALE VOICES (16) ---
  {
    id: 'Charon',
    displayName: 'Charon',
    label: 'Charon (Male • Informative Documentary)',
    gender: 'male',
    tone: 'Informative & Deep Documentary',
    style: 'deep authoritative informative documentary narration',
    geminiVoiceName: 'Charon',
    elevenLabsVoiceId: 'pNInz6obpgDQGcFmaJgB', // Adam
  },
  {
    id: 'Fenrir',
    displayName: 'Fenrir',
    label: 'Fenrir (Male • Excitable Viral Energy)',
    gender: 'male',
    tone: 'Excitable & High Energy',
    style: 'energetic excitable punchy high-retention storytelling',
    geminiVoiceName: 'Fenrir',
    elevenLabsVoiceId: 'TxGEqnHWrfWFTfGW9XjX', // Josh
  },
  {
    id: 'Puck',
    displayName: 'Puck',
    label: 'Puck (Male • Upbeat & Viral)',
    gender: 'male',
    tone: 'Upbeat & Conversational',
    style: 'friendly upbeat lively conversational storytelling',
    geminiVoiceName: 'Puck',
    elevenLabsVoiceId: 'ErXwobaYiN019PkySvjV', // Antoni
  },
  {
    id: 'Orus',
    displayName: 'Orus',
    label: 'Orus (Male • Firm News Anchor)',
    gender: 'male',
    tone: 'Firm & Crisp Broadcast',
    style: 'clear firm confident broadcast news anchor delivery',
    geminiVoiceName: 'Orus',
    elevenLabsVoiceId: 'VR6AewLTigWG4xSOukaG', // Arnold
  },
  {
    id: 'Enceladus',
    displayName: 'Enceladus',
    label: 'Enceladus (Male • Breathy Cinematic)',
    gender: 'male',
    tone: 'Breathy & Cinematic',
    style: 'cinematic breathy atmospheric dramatic narration',
    geminiVoiceName: 'Enceladus',
    elevenLabsVoiceId: 'yoZ06aMxZJJ28mfd3POQ', // Sam
  },
  {
    id: 'Iapetus',
    displayName: 'Iapetus',
    label: 'Iapetus (Male • Clear Educator)',
    gender: 'male',
    tone: 'Clear & Articulated',
    style: 'clear well-paced educational explainer narration',
    geminiVoiceName: 'Iapetus',
    elevenLabsVoiceId: 'onwK4e9ZLuTAKqWW03F9', // Daniel
  },
  {
    id: 'Umbriel',
    displayName: 'Umbriel',
    label: 'Umbriel (Male • Easy-Going Calm)',
    gender: 'male',
    tone: 'Easy-Going & Calm',
    style: 'relaxed calm easy-going thoughtful storytelling',
    geminiVoiceName: 'Umbriel',
    elevenLabsVoiceId: 'N2lVS1w4EtoT3dr4eOWO', // Callum
  },
  {
    id: 'Algieba',
    displayName: 'Algieba',
    label: 'Algieba (Male • Smooth & Polished)',
    gender: 'male',
    tone: 'Smooth & Studio Polished',
    style: 'smooth velvety studio commercial narration',
    geminiVoiceName: 'Algieba',
    elevenLabsVoiceId: 'pqHfZKP75CvOlQylNhV4', // Bill
  },
  {
    id: 'Algenib',
    displayName: 'Algenib',
    label: 'Algenib (Male • Gravelly Dramatic)',
    gender: 'male',
    tone: 'Gravelly & Intense',
    style: 'gravelly deep dramatic thriller narration',
    geminiVoiceName: 'Algenib',
    elevenLabsVoiceId: 'flq6f7yk4E4fJM5XTYuZ', // Michael
  },
  {
    id: 'Rasalgethi',
    displayName: 'Rasalgethi',
    label: 'Rasalgethi (Male • Informative Analyst)',
    gender: 'male',
    tone: 'Informative & Analytical',
    style: 'sharp informative tech and finance analyst delivery',
    geminiVoiceName: 'Rasalgethi',
    elevenLabsVoiceId: 'IKne3meq5aSn9XLyUdCD', // Charlie
  },
  {
    id: 'Alnilam',
    displayName: 'Alnilam',
    label: 'Alnilam (Male • Firm & Command)',
    gender: 'male',
    tone: 'Firm & Commanding',
    style: 'firm steady authoritative leadership narration',
    geminiVoiceName: 'Alnilam',
    elevenLabsVoiceId: 'SOYHLrjzK2X1ezoPC6cr', // Harry
  },
  {
    id: 'Schedar',
    displayName: 'Schedar',
    label: 'Schedar (Male • Even & Balanced)',
    gender: 'male',
    tone: 'Even & Balanced',
    style: 'even-toned balanced steady documentary voice',
    geminiVoiceName: 'Schedar',
    elevenLabsVoiceId: 'TX3LPaxmHKxFdv7VOQHJ', // Liam
  },
  {
    id: 'Achird',
    displayName: 'Achird',
    label: 'Achird (Male • Friendly Guide)',
    gender: 'male',
    tone: 'Friendly & Approachable',
    style: 'warm friendly relatable YouTube creator voice',
    geminiVoiceName: 'Achird',
    elevenLabsVoiceId: 'bIHbv24MWmeRgasZH58o', // Will
  },
  {
    id: 'Zubenelgenubi',
    displayName: 'Zubenelgenubi',
    label: 'Zubenelgenubi (Male • Casual Podcast)',
    gender: 'male',
    tone: 'Casual & Podcast Host',
    style: 'natural casual podcast host conversational tone',
    geminiVoiceName: 'Zubenelgenubi',
    elevenLabsVoiceId: 'cjVigY5qzO86Huf0OWal', // Eric
  },
  {
    id: 'Sadachbia',
    displayName: 'Sadachbia',
    label: 'Sadachbia (Male • Lively & Dynamic)',
    gender: 'male',
    tone: 'Lively & Dynamic',
    style: 'lively animated fast-paced viral creator tone',
    geminiVoiceName: 'Sadachbia',
    elevenLabsVoiceId: 'iP95p4xoKVk53GoZ742B', // Chris
  },
  {
    id: 'Sadaltager',
    displayName: 'Sadaltager',
    label: 'Sadaltager (Male • Knowledgeable Host)',
    gender: 'male',
    tone: 'Knowledgeable & Trusted',
    style: 'knowledgeable articulate science and history host',
    geminiVoiceName: 'Sadaltager',
    elevenLabsVoiceId: 'nPczCjzI2devNBz1zQrb', // Brian
  },

  // --- FEMALE VOICES (14) ---
  {
    id: 'Kore',
    displayName: 'Kore',
    label: 'Kore (Female • Firm & Clear)',
    gender: 'female',
    tone: 'Firm & Clear Narrator',
    style: 'clear firm confident studio narration',
    geminiVoiceName: 'Kore',
    elevenLabsVoiceId: '21m00Tcm4TlvDq8ikWAM', // Rachel
  },
  {
    id: 'Aoede',
    displayName: 'Aoede',
    label: 'Aoede (Female • Breezy Storyteller)',
    gender: 'female',
    tone: 'Breezy & Warm Storyteller',
    style: 'warm breezy expressive natural storytelling',
    geminiVoiceName: 'Aoede',
    elevenLabsVoiceId: 'EXAVITQu4vr4xnSDxMaL', // Bella
  },
  {
    id: 'Leda',
    displayName: 'Leda',
    label: 'Leda (Female • Youthful Shorts)',
    gender: 'female',
    tone: 'Youthful & Lively',
    style: 'youthful lively engaging short-form delivery',
    geminiVoiceName: 'Leda',
    elevenLabsVoiceId: 'MF3mGyEYCl7XYWbV9V6O', // Elli
  },
  {
    id: 'Zephyr',
    displayName: 'Zephyr',
    label: 'Zephyr (Female • Bright & Smooth)',
    gender: 'female',
    tone: 'Bright & Modern',
    style: 'bright modern smooth explainer delivery',
    geminiVoiceName: 'Zephyr',
    elevenLabsVoiceId: 'AZnzlk1XvdvUeBnXmlld', // Domi
  },
  {
    id: 'Callirrhoe',
    displayName: 'Callirrhoe',
    label: 'Callirrhoe (Female • Easy-Going)',
    gender: 'female',
    tone: 'Easy-Going & Natural',
    style: 'easy-going warm conversational lifestyle voice',
    geminiVoiceName: 'Callirrhoe',
    elevenLabsVoiceId: 'ThT5KcBeYPX3keUQqHPh', // Dorothy
  },
  {
    id: 'Autonoe',
    displayName: 'Autonoe',
    label: 'Autonoe (Female • Bright Explainer)',
    gender: 'female',
    tone: 'Bright & Energetic',
    style: 'bright clear enthusiastic educational presenter',
    geminiVoiceName: 'Autonoe',
    elevenLabsVoiceId: 'jBpfuIE2acCO8z3wKNLl', // Gigi
  },
  {
    id: 'Despina',
    displayName: 'Despina',
    label: 'Despina (Female • Smooth Luxury)',
    gender: 'female',
    tone: 'Smooth & Refined',
    style: 'smooth refined luxury brand and travel narration',
    geminiVoiceName: 'Despina',
    elevenLabsVoiceId: 'oWAxZDx7w5VEj9dCyTzz', // Grace
  },
  {
    id: 'Erinome',
    displayName: 'Erinome',
    label: 'Erinome (Female • Clear & Crisp)',
    gender: 'female',
    tone: 'Clear & Studio Crisp',
    style: 'crisp articulate news and documentary narration',
    geminiVoiceName: 'Erinome',
    elevenLabsVoiceId: 'XB0fDUnXU5powFXDhCwa', // Charlotte
  },
  {
    id: 'Laomedeia',
    displayName: 'Laomedeia',
    label: 'Laomedeia (Female • Upbeat Motivational)',
    gender: 'female',
    tone: 'Upbeat & Motivational',
    style: 'upbeat inspiring energetic motivational delivery',
    geminiVoiceName: 'Laomedeia',
    elevenLabsVoiceId: 'jsCqWAovK2LkecY7zXl4', // Freya
  },
  {
    id: 'Achernar',
    displayName: 'Achernar',
    label: 'Achernar (Female • Soft & Gentle)',
    gender: 'female',
    tone: 'Soft & Soothing',
    style: 'soft gentle calming bedtime and mindfulness voice',
    geminiVoiceName: 'Achernar',
    elevenLabsVoiceId: 'LcfcDJNUP1GQjkzn1xUU', // Emily
  },
  {
    id: 'Gacrux',
    displayName: 'Gacrux',
    label: 'Gacrux (Female • Mature & Authoritative)',
    gender: 'female',
    tone: 'Mature & Authoritative',
    style: 'mature poised authoritative documentary narrator',
    geminiVoiceName: 'Gacrux',
    elevenLabsVoiceId: 'XrExE9yKIg1WjnnlVkGX', // Matilda
  },
  {
    id: 'Pulcherrima',
    displayName: 'Pulcherrima',
    label: 'Pulcherrima (Female • Forward & Bold)',
    gender: 'female',
    tone: 'Forward & Confident',
    style: 'bold forward confident commentary and creator delivery',
    geminiVoiceName: 'Pulcherrima',
    elevenLabsVoiceId: 'pFZP5JQG7iQjIQuC4Bku', // Lily
  },
  {
    id: 'Vindemiatrix',
    displayName: 'Vindemiatrix',
    label: 'Vindemiatrix (Female • Gentle & Poised)',
    gender: 'female',
    tone: 'Gentle & Poised',
    style: 'gentle poised calm narrative storytelling',
    geminiVoiceName: 'Vindemiatrix',
    elevenLabsVoiceId: 'z9fAnlkpzviPz146aGWa', // Glinda
  },
  {
    id: 'Sulafat',
    displayName: 'Sulafat',
    label: 'Sulafat (Female • Warm & Engaging)',
    gender: 'female',
    tone: 'Warm & Engaging',
    style: 'warm deeply engaging heartfelt human storytelling',
    geminiVoiceName: 'Sulafat',
    elevenLabsVoiceId: 'cgSgspJ2msm6clMCkdW9', // Jessica
  },
];

const VOICE_BY_ID = new Map(
  STUDIO_VOICE_CATALOG.map((v) => [v.id.toLowerCase(), v])
);

export function resolveStudioVoiceProfile(voiceId?: string): StudioVoiceProfile {
  const raw = (voiceId || 'Charon').trim();
  const matched = VOICE_BY_ID.get(raw.toLowerCase());
  if (matched) return matched;
  if (/^[A-Za-z0-9]{15,64}$/.test(raw)) {
    return {
      ...STUDIO_VOICE_CATALOG[0],
      id: raw,
      displayName: raw,
      elevenLabsVoiceId: raw,
    };
  }
  return STUDIO_VOICE_CATALOG[0];
}

export function defaultPreviewSampleText(language: string, voiceName: string): string {
  switch ((language || 'en').trim().toLowerCase()) {
    case 'hi':
      return `नमस्ते! मैं ${voiceName} हूँ। आपके अगले वायरल यूट्यूब वीडियो की आवाज़ बिल्कुल ऐसी सुनाई देगी।`;
    case 'hinglish':
      return `Namaste! Main ${voiceName} hoon. Aapke agle YouTube video ka voiceover bilkul aisa sunai dega.`;
    case 'es':
      return `Hola, soy ${voiceName}. Así sonará la narración de tu próximo video de YouTube.`;
    case 'fr':
      return `Bonjour, je suis ${voiceName}. Voici à quoi ressemblera la voix de votre prochaine vidéo.`;
    case 'de':
      return `Hallo, ich bin ${voiceName}. Genau so klingt die Stimme für dein nächstes YouTube-Video.`;
    case 'ja':
      return `こんにちは、${voiceName}です。次の動画のナレーションはこのような声になります。`;
    case 'pt':
      return `Olá, eu sou ${voiceName}. É assim que a narração do seu próximo vídeo vai soar.`;
    default:
      return `Hello! I'm ${voiceName}. This is how your next YouTube video narration will sound.`;
  }
}

export interface VoicePreviewRequest {
  userId: string;
  preferredProvider: VoiceProviderName;
  voiceId: string;
  language: string;
  speed: number;
  voiceMood?: VoiceMoodPreset;
  voiceFx?: VoiceFxPreset;
  roleType?: SpeakerRoleType;
  sampleText?: string;
}

export interface VoicePreviewResult {
  voiceId: string;
  providerUsed: VoiceProviderName;
  mimeType: string;
  audioBase64: string;
  sampleText: string;
}

interface CachedPreviewEntry {
  result: VoicePreviewResult;
  expiresAt: number;
}

const previewCache = new Map<string, CachedPreviewEntry>();
const PREVIEW_CACHE_TTL_MS = 15 * 60 * 1000;
const PREVIEW_CACHE_MAX = 60;

/**
 * Generates a short live voice preview audio clip (in-memory, zero storage clutter)
 * so users can audition all 30 studio voices with live Mood, Role (Child/Elder/Villain), & Studio FX before rendering.
 */
export async function synthesizeVoicePreview(
  req: VoicePreviewRequest
): Promise<VoicePreviewResult> {
  const profile = resolveStudioVoiceProfile(req.voiceId);
  const speed = Math.max(0.75, Math.min(1.4, Number(req.speed || 1.0)));
  const language = (req.language || 'en').trim().toLowerCase();
  const voiceMood = normalizeVoiceMood(req.voiceMood);
  const voiceFx = normalizeVoiceFx(req.voiceFx);
  const roleType = req.roleType ? normalizeSpeakerRole(req.roleType) : undefined;
  const sampleText = Array.from((req.sampleText || '').trim()).slice(0, 180).join('') ||
    defaultPreviewSampleText(language, profile.displayName);

  const cacheKey = `${req.userId}:${req.preferredProvider}:${profile.id}:${language}:${speed.toFixed(2)}:${voiceMood}:${voiceFx}:${roleType || 'none'}:${sampleText}`;
  const now = Date.now();
  const cached = previewCache.get(cacheKey);
  if (cached && cached.expiresAt > now) {
    return cached.result;
  }

  const providerOrder: VoiceProviderName[] =
    req.preferredProvider === 'elevenlabs'
      ? ['elevenlabs', 'gemini_tts']
      : ['gemini_tts', 'elevenlabs'];

  const synthReq: VoiceSynthesisRequest = {
    userId: req.userId,
    projectId: 'preview',
    text: sampleText,
    language,
    preferredProvider: req.preferredProvider,
    voiceId: profile.id,
    speed,
    voiceMood,
    voiceFx,
    roleType,
    workDir: '',
  };

  const errors: string[] = [];
  for (const provider of providerOrder) {
    try {
      const audio =
        provider === 'elevenlabs'
          ? await generateWithElevenLabs(synthReq)
          : await generateWithGeminiTts(synthReq);

      let processedBuffer = audio.buffer;
      let processedExt = audio.ext;
      let processedMime = audio.mimeType;
      if (roleType && (roleType === 'child' || roleType === 'elder' || roleType === 'villain')) {
        processedBuffer = await shapeSpeakerTurnAudioToWav(audio.buffer, audio.ext, roleType, '');
        processedExt = 'wav';
        processedMime = 'audio/wav';
      }

      const masteredBuffer = await applyVoiceFxToAudioBuffer(processedBuffer, processedExt, voiceFx);

      const result: VoicePreviewResult = {
        voiceId: profile.id,
        providerUsed: provider,
        mimeType: processedMime,
        audioBase64: masteredBuffer.toString('base64'),
        sampleText,
      };

      if (previewCache.size >= PREVIEW_CACHE_MAX) {
        const oldestKey = previewCache.keys().next().value;
        if (oldestKey) previewCache.delete(oldestKey);
      }
      previewCache.set(cacheKey, { result, expiresAt: now + PREVIEW_CACHE_TTL_MS });
      return result;
    } catch (err) {
      errors.push(`${provider}: ${sanitizeErrorMessage(err)}`);
    }
  }

  throw new Error(
    `Voice preview failed. Ensure your Gemini or ElevenLabs API key is connected (${errors.join(' | ')})`
  );
}

export interface ScriptDraftAudioPreviewRequest {
  userId: string;
  script: string;
  preferredProvider: VoiceProviderName;
  voiceId: string;
  language: string;
  speed: number;
  voiceMood?: VoiceMoodPreset;
  voiceFx?: VoiceFxPreset;
  voiceCast?: VoiceCastConfig | null;
}

export interface ScriptDraftAudioPreviewResult {
  providerUsed: VoiceProviderName;
  mimeType: string;
  audioBase64: string;
  previewedChars: number;
  totalChars: number;
  speakerCount: number;
  turnCount: number;
}

/**
 * Synthesizes an in-memory listenable audio preview of a full Script Studio draft
 * (supporting both single-speaker narration and multi-speaker Story Cast dialogue turns)
 * capped cleanly for fast interactive playback without storage clutter.
 */
export async function synthesizeScriptDraftAudioPreview(
  req: ScriptDraftAudioPreviewRequest
): Promise<ScriptDraftAudioPreviewResult> {
  const rawScript = (req.script || '').trim();
  if (!rawScript) {
    throw new Error('Script draft is empty. Generate or enter a script first.');
  }

  const speed = Math.max(0.75, Math.min(1.4, Number(req.speed || 1.0)));
  const language = (req.language || 'en').trim().toLowerCase();
  const voiceMood = normalizeVoiceMood(req.voiceMood);
  const voiceFx = normalizeVoiceFx(req.voiceFx);
  const profile = resolveStudioVoiceProfile(req.voiceId);
  const cast = normalizeVoiceCastConfig(req.voiceCast);
  const isMultiSpeaker = Boolean(cast?.enabled && cast.members.length >= 2);

  const hash = crypto
    .createHash('sha256')
    .update(
      JSON.stringify({
        u: req.userId,
        s: rawScript.slice(0, 1800),
        p: req.preferredProvider,
        v: profile.id,
        l: language,
        sp: speed.toFixed(2),
        m: voiceMood,
        fx: voiceFx,
        c: isMultiSpeaker ? cast : null,
      })
    )
    .digest('hex');
  const cacheKey = `draft:${hash}`;
  const now = Date.now();
  const cachedDraft = previewCache.get(cacheKey);
  if (cachedDraft && cachedDraft.expiresAt > now) {
    const res = cachedDraft.result as unknown as ScriptDraftAudioPreviewResult;
    if (res.audioBase64) return res;
  }

  const providerOrder: VoiceProviderName[] =
    req.preferredProvider === 'elevenlabs'
      ? ['elevenlabs', 'gemini_tts']
      : ['gemini_tts', 'elevenlabs'];

  if (isMultiSpeaker && cast) {
    const allTurns = parseMultiSpeakerDialogueTurns(rawScript, cast);
    const previewTurns: typeof allTurns = [];
    let accumulatedChars = 0;
    for (const turn of allTurns) {
      if (previewTurns.length >= 8 || accumulatedChars >= 1400) break;
      previewTurns.push(turn);
      accumulatedChars += turn.expressiveText.length;
    }

    if (previewTurns.length >= 1) {
      const uniqueSpeakers = new Set(previewTurns.map((t) => `${t.member.speaker}:${t.member.voiceId}`));
      const turnWavs: Buffer[] = [];
      let lastProvider: VoiceProviderName = providerOrder[0];

      for (let i = 0; i < previewTurns.length; i++) {
        const turn = previewTurns[i];
        const turnMood =
          turn.member.mood && turn.member.mood !== 'auto' ? turn.member.mood : voiceMood;
        const turnSpeed = turn.member.speed || speed;
        const turnReq: VoiceSynthesisRequest = {
          userId: req.userId,
          projectId: 'script-studio-preview',
          text: turn.expressiveText,
          language,
          preferredProvider: req.preferredProvider,
          voiceId: turn.member.voiceId,
          speed: turnSpeed,
          voiceMood: turnMood,
          voiceFx,
          roleType: turn.member.roleType,
          workDir: '',
        };

        let turnAudio: { buffer: Buffer; ext: string; mimeType: string } | null = null;
        const errors: string[] = [];
        for (const provider of providerOrder) {
          try {
            turnAudio =
              provider === 'elevenlabs'
                ? await generateWithElevenLabs(turnReq)
                : await generateWithGeminiTts(turnReq);
            lastProvider = provider;
            break;
          } catch (err) {
            errors.push(`${provider}: ${sanitizeErrorMessage(err)}`);
          }
        }
        if (!turnAudio) {
          throw new Error(
            `Script voice preview failed on turn ${i + 1} (${turn.member.speaker}): ${errors.join(' | ')}`
          );
        }

        const shapedWav = await shapeSpeakerTurnAudioToWav(
          turnAudio.buffer,
          turnAudio.ext,
          turn.member.roleType,
          ''
        );
        turnWavs.push(shapedWav);
      }

      const stitchedWav = await stitchDialogueTurnWavsWithPauses(
        turnWavs,
        cast.pauseBetweenSpeakersMs || 280
      );
      const mastered = await applyVoiceFxToAudioBuffer(stitchedWav, 'wav', voiceFx);
      const result: ScriptDraftAudioPreviewResult = {
        providerUsed: lastProvider,
        mimeType: 'audio/wav',
        audioBase64: mastered.toString('base64'),
        previewedChars: accumulatedChars,
        totalChars: rawScript.length,
        speakerCount: uniqueSpeakers.size,
        turnCount: previewTurns.length,
      };
      if (previewCache.size >= PREVIEW_CACHE_MAX) {
        const oldestKey = previewCache.keys().next().value;
        if (oldestKey) previewCache.delete(oldestKey);
      }
      previewCache.set(cacheKey, {
        result: result as unknown as VoicePreviewResult,
        expiresAt: now + PREVIEW_CACHE_TTL_MS,
      });
      return result;
    }
  }

  // Single-speaker script preview (up to 1,600 chars for fast responsive playback)
  const spoken =
    prepareExpressiveTtsText(rawScript) || sanitizeSpokenNarration(rawScript) || rawScript;
  const snippet = Array.from(spoken).slice(0, 1600).join('').trim();
  const synthReq: VoiceSynthesisRequest = {
    userId: req.userId,
    projectId: 'script-studio-preview',
    text: snippet,
    language,
    preferredProvider: req.preferredProvider,
    voiceId: profile.id,
    speed,
    voiceMood,
    voiceFx,
    workDir: '',
  };

  const errors: string[] = [];
  for (const provider of providerOrder) {
    try {
      const audio =
        provider === 'elevenlabs'
          ? await generateWithElevenLabs(synthReq)
          : await generateWithGeminiTts(synthReq);
      const mastered = await applyVoiceFxToAudioBuffer(audio.buffer, audio.ext, voiceFx);
      const result: ScriptDraftAudioPreviewResult = {
        providerUsed: provider,
        mimeType: audio.mimeType,
        audioBase64: mastered.toString('base64'),
        previewedChars: snippet.length,
        totalChars: rawScript.length,
        speakerCount: 1,
        turnCount: 1,
      };
      if (previewCache.size >= PREVIEW_CACHE_MAX) {
        const oldestKey = previewCache.keys().next().value;
        if (oldestKey) previewCache.delete(oldestKey);
      }
      previewCache.set(cacheKey, {
        result: result as unknown as VoicePreviewResult,
        expiresAt: now + PREVIEW_CACHE_TTL_MS,
      });
      return result;
    } catch (err) {
      errors.push(`${provider}: ${sanitizeErrorMessage(err)}`);
    }
  }

  throw new Error(
    `Script audio preview failed. Check your Gemini or ElevenLabs API key (${errors.join(' | ')})`
  );
}

export interface VoiceSynthesisRequest {
  userId: string;
  projectId: string;
  text: string;
  language: string;
  preferredProvider: VoiceProviderName;
  voiceId: string;
  speed: number;
  voiceMood?: VoiceMoodPreset;
  voiceFx?: VoiceFxPreset;
  roleType?: SpeakerRoleType;
  voiceCast?: VoiceCastConfig | null;
  onTurnProgress?: (completedTurns: number, totalTurns: number, speaker: string) => void;
  workDir: string;
}

export interface VoiceSynthesisResult {
  providerUsed: VoiceProviderName;
  localAudioPath: string;
  storagePath: string;
  durationSec: number;
  speakerCount?: number;
  turnCount?: number;
}

/**
 * Generates narration audio via Gemini TTS or ElevenLabs with automatic fallback,
 * supporting both single-narrator AND Multi-Speaker Story Cast (3–6 distinct speakers
 * with per-character voice/role timbre + seamless FFmpeg turn stitching),
 * persists it to Supabase Storage `voice-audio`, and measures exact duration via ffprobe.
 */
export async function synthesizeNarration(
  req: VoiceSynthesisRequest
): Promise<VoiceSynthesisResult> {
  const providerOrder: VoiceProviderName[] =
    req.preferredProvider === 'elevenlabs'
      ? ['elevenlabs', 'gemini_tts']
      : ['gemini_tts', 'elevenlabs'];

  // Multi-Speaker Story Cast synthesis path (Narrator + Husband + Wife + Child + ...)
  if (req.voiceCast?.enabled && req.voiceCast.members.length >= 2) {
    const turns = parseMultiSpeakerDialogueTurns(req.text, req.voiceCast);
    const uniqueSpeakers = new Set(turns.map((t) => `${t.member.speaker}:${t.member.voiceId}`));
    if (turns.length >= 2 || (turns.length === 1 && uniqueSpeakers.size >= 1)) {
      const turnWavs: Buffer[] = [];
      let lastProviderUsed: VoiceProviderName = providerOrder[0];

      for (let i = 0; i < turns.length; i++) {
        const turn = turns[i];
        const turnMood =
          turn.member.mood && turn.member.mood !== 'auto'
            ? turn.member.mood
            : normalizeVoiceMood(req.voiceMood);
        const turnSpeed = turn.member.speed || req.speed || 1.0;

        const turnReq: VoiceSynthesisRequest = {
          userId: req.userId,
          projectId: req.projectId,
          text: turn.expressiveText,
          language: req.language,
          preferredProvider: req.preferredProvider,
          voiceId: turn.member.voiceId,
          speed: turnSpeed,
          voiceMood: turnMood,
          voiceFx: normalizeVoiceFx(req.voiceFx),
          roleType: turn.member.roleType,
          workDir: req.workDir,
        };

        let turnAudio: { buffer: Buffer; ext: string; mimeType: string } | null = null;
        const turnErrors: string[] = [];

        for (const provider of providerOrder) {
          try {
            turnAudio =
              provider === 'elevenlabs'
                ? await generateWithElevenLabs(turnReq)
                : await generateWithGeminiTts(turnReq);
            lastProviderUsed = provider;
            break;
          } catch (err) {
            turnErrors.push(`${provider}: ${sanitizeErrorMessage(err)}`);
          }
        }

        if (!turnAudio) {
          throw new Error(
            `Multi-speaker TTS failed on turn ${i + 1} (${turn.member.speaker}): ${turnErrors.join(' | ')}`
          );
        }

        const shapedWav = await shapeSpeakerTurnAudioToWav(
          turnAudio.buffer,
          turnAudio.ext,
          turn.member.roleType,
          req.workDir
        );
        turnWavs.push(shapedWav);
        req.onTurnProgress?.(i + 1, turns.length, turn.member.speaker);

        // Polite 350ms spacing on multi-turn scripts helps prevent Gemini Free Tier RPM bursts
        if (i + 1 < turns.length && turns.length > 3 && lastProviderUsed === 'gemini_tts') {
          await new Promise((resolve) => setTimeout(resolve, 350));
        }
      }

      const masterWav = await stitchDialogueTurnWavsWithPauses(
        turnWavs,
        req.voiceCast.pauseBetweenSpeakersMs || 320,
        req.workDir
      );
      const localAudioPath = resolveConfinedPath(req.workDir, 'narration.wav');
      await fs.writeFile(localAudioPath, masterWav);

      const durationSec = await probeAudioDurationSeconds(localAudioPath);
      const storagePath = `${req.userId}/${req.projectId}/narration.wav`;
      const { error: uploadError } = await uploadToStorageWithAutoBucket({
        bucket: 'voice-audio',
        storagePath,
        data: masterWav,
        contentType: 'audio/wav',
        upsert: true,
      });

      if (uploadError) {
        throw new Error(`Failed to persist multi-speaker narration audio: ${uploadError.message}`);
      }

      return {
        providerUsed: lastProviderUsed,
        localAudioPath,
        storagePath,
        durationSec,
        speakerCount: uniqueSpeakers.size,
        turnCount: turns.length,
      };
    }
  }

  const expressiveText = prepareExpressiveTtsText(req.text);
  const parsed = parseDelimitedScriptSections(req.text);
  const cleanText = expressiveText || parsed.voiceoverScript || sanitizeSpokenNarration(req.text);
  if (!cleanText) {
    throw new Error('Spoken narration script is empty after removing non-spoken visual instructions.');
  }
  const cleanReq: VoiceSynthesisRequest = {
    ...req,
    text: cleanText,
    voiceMood: normalizeVoiceMood(req.voiceMood),
    voiceFx: normalizeVoiceFx(req.voiceFx),
  };

  const errors: string[] = [];

  for (const provider of providerOrder) {
    try {
      const audio =
        provider === 'elevenlabs'
          ? await generateWithElevenLabs(cleanReq)
          : await generateWithGeminiTts(cleanReq);

      const localAudioPath = resolveConfinedPath(req.workDir, `narration.${audio.ext}`);
      await fs.writeFile(localAudioPath, audio.buffer);

      const durationSec = await probeAudioDurationSeconds(localAudioPath);
      const storagePath = `${req.userId}/${req.projectId}/narration.${audio.ext}`;
      const { error: uploadError } = await uploadToStorageWithAutoBucket({
        bucket: 'voice-audio',
        storagePath,
        data: audio.buffer,
        contentType: audio.mimeType,
        upsert: true,
      });

      if (uploadError) {
        throw new Error(`Failed to persist narration audio: ${uploadError.message}`);
      }

      return {
        providerUsed: provider,
        localAudioPath,
        storagePath,
        durationSec,
        speakerCount: 1,
        turnCount: 1,
      };
    } catch (err) {
      errors.push(`${provider}: ${sanitizeErrorMessage(err)}`);
    }
  }

  throw new Error(`Voice generation failed across configured providers (${errors.join(' | ')})`);
}

/**
 * Splits long narration scripts cleanly at sentence boundaries so neither Gemini TTS nor
 * ElevenLabs hits per-request character/audio duration ceilings on 5-15 minute videos.
 */
export function splitTextForTtsChunks(text: string, maxChars: number): string[] {
  const clean = text.trim();
  if (!clean) return [];
  if (clean.length <= maxChars) return [clean];

  const sentences = clean
    .split(/(?<=[.!?।])\s+|\r?\n+/)
    .map((s) => s.trim())
    .filter(Boolean);

  const chunks: string[] = [];
  let current = '';

  const flushCurrent = () => {
    if (current.trim()) {
      chunks.push(current.trim());
      current = '';
    }
  };

  for (const sentence of sentences) {
    if (sentence.length > maxChars) {
      flushCurrent();
      // Split unusually long unpunctuated sentence cleanly at word boundaries
      const words = sentence.split(/\s+/).filter(Boolean);
      let part = '';
      for (const word of words) {
        if (part && part.length + 1 + word.length > maxChars) {
          chunks.push(part);
          part = word;
        } else {
          part = part ? `${part} ${word}` : word;
        }
      }
      if (part) chunks.push(part);
      continue;
    }

    if (current && current.length + 1 + sentence.length > maxChars) {
      flushCurrent();
      current = sentence;
    } else {
      current = current ? `${current} ${sentence}` : sentence;
    }
  }
  flushCurrent();
  return chunks.length > 0 ? chunks : [clean];
}

async function concatenateAudioBuffersWithFfmpeg(
  buffers: Buffer[],
  ext: 'wav' | 'mp3',
  workDirHint: string
): Promise<Buffer> {
  if (buffers.length === 1) return buffers[0];
  const baseDir = workDirHint && workDirHint.trim() ? workDirHint : os.tmpdir();
  const stamp = `${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
  const partPaths: string[] = [];
  const listPath = `${baseDir}/tts_concat_${stamp}.txt`;
  const outPath = `${baseDir}/tts_joined_${stamp}.${ext}`;
  try {
    for (let i = 0; i < buffers.length; i++) {
      const p = `${baseDir}/tts_part_${stamp}_${String(i).padStart(3, '0')}.${ext}`;
      await fs.writeFile(p, buffers[i]);
      partPaths.push(p);
    }
    const listBody = partPaths.map((p) => `file '${p.replace(/'/g, "'\\''")}'`).join('\n');
    await fs.writeFile(listPath, listBody, 'utf8');

    const codecArgs =
      ext === 'mp3'
        ? ['-c:a', 'libmp3lame', '-b:a', '128k', '-ar', '24000', '-ac', '1']
        : ['-c:a', 'pcm_s16le', '-ar', '24000', '-ac', '1'];

    await execFileAsync(
      config.ffmpegPath,
      ['-y', '-threads', '1', '-f', 'concat', '-safe', '0', '-i', listPath, ...codecArgs, outPath],
      { timeout: 90_000, maxBuffer: 4 * 1024 * 1024 }
    );
    return await fs.readFile(outPath);
  } finally {
    await Promise.all([
      ...partPaths.map((p) => fs.rm(p, { force: true }).catch(() => undefined)),
      fs.rm(listPath, { force: true }).catch(() => undefined),
      fs.rm(outPath, { force: true }).catch(() => undefined),
    ]);
  }
}

async function generateWithElevenLabs(
  req: VoiceSynthesisRequest
): Promise<{ buffer: Buffer; ext: string; mimeType: string }> {
  const cred = await resolveUserProviderKey(req.userId, 'elevenlabs');
  if (!cred) {
    throw new Error('ElevenLabs API key not configured.');
  }

  const profile = resolveStudioVoiceProfile(req.voiceId);
  // Accept a raw custom ElevenLabs 15+ char Voice ID if supplied; otherwise map from selected studio voice profile
  const voiceId = /^[A-Za-z0-9]{15,}$/.test(req.voiceId)
    ? req.voiceId
    : profile.elevenLabsVoiceId;

  const mood = normalizeVoiceMood(req.voiceMood);
  const elevenMoodSettings =
    mood === 'energetic'
      ? { stability: 0.34, similarity_boost: 0.78, style: 0.55 }
      : mood === 'emotional'
        ? { stability: 0.38, similarity_boost: 0.8, style: 0.48 }
        : mood === 'suspense'
          ? { stability: 0.42, similarity_boost: 0.82, style: 0.42 }
          : mood === 'spiritual'
            ? { stability: 0.62, similarity_boost: 0.82, style: 0.25 }
            : mood === 'cinematic'
              ? { stability: 0.52, similarity_boost: 0.82, style: 0.35 }
              : { stability: 0.45, similarity_boost: 0.78, style: 0.2 };

  // Strip Gemini-specific bracket vocal tags so ElevenLabs doesn't read "[laughs]" literally
  const elevenCleanText = sanitizeSubtitleDisplayText(req.text) || req.text.trim();

  // ElevenLabs v2 caps single requests at 5,000 chars; chunk cleanly along sentences for 5-15m videos
  const textChunks = splitTextForTtsChunks(elevenCleanText, 3600);
  const audioParts: Buffer[] = [];

  for (const chunkText of textChunks) {
    const res = await fetch(
      `https://api.elevenlabs.io/v1/text-to-speech/${encodeURIComponent(voiceId)}`,
      {
        method: 'POST',
        headers: {
          'xi-api-key': cred.apiKey,
          'Content-Type': 'application/json',
          Accept: 'audio/mpeg',
        },
        body: JSON.stringify({
          text: chunkText,
          model_id: 'eleven_multilingual_v2',
          voice_settings: {
            stability: elevenMoodSettings.stability,
            similarity_boost: elevenMoodSettings.similarity_boost,
            style: elevenMoodSettings.style,
            speed: Math.max(0.7, Math.min(1.2, req.speed || 1.0)),
          },
        }),
      }
    );

    if (!res.ok) {
      throw new Error(`ElevenLabs HTTP ${res.status}`);
    }
    const buffer = Buffer.from(await res.arrayBuffer());
    if (buffer.length < 1024) {
      throw new Error('ElevenLabs returned empty audio buffer.');
    }
    audioParts.push(buffer);
  }

  const merged = await concatenateAudioBuffersWithFfmpeg(audioParts, 'mp3', req.workDir);
  return { buffer: merged, ext: 'mp3', mimeType: 'audio/mpeg' };
}

async function applyAudioTempoBuffer(
  buffer: Buffer,
  ext: string,
  speed: number
): Promise<Buffer> {
  if (Math.abs(speed - 1.0) <= 0.03) return buffer;
  const clamped = Math.max(0.75, Math.min(1.4, speed));
  const tmpPrefix = `${os.tmpdir()}/tts_tempo_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
  const inPath = `${tmpPrefix}_in.${ext}`;
  const outPath = `${tmpPrefix}_out.${ext}`;
  try {
    await fs.writeFile(inPath, buffer);
    await execFileAsync(
      config.ffmpegPath,
      ['-y', '-i', inPath, '-af', `atempo=${clamped.toFixed(2)}`, outPath],
      { timeout: 60_000 }
    );
    return await fs.readFile(outPath);
  } catch {
    return buffer;
  } finally {
    await fs.rm(inPath, { force: true }).catch(() => undefined);
    await fs.rm(outPath, { force: true }).catch(() => undefined);
  }
}

async function generateWithGeminiTts(
  req: VoiceSynthesisRequest
): Promise<{ buffer: Buffer; ext: string; mimeType: string }> {
  const cred = await resolveUserProviderKey(req.userId, 'gemini');
  if (!cred) {
    throw new Error('Gemini API key not configured.');
  }

  const profile = resolveStudioVoiceProfile(req.voiceId);
  const voiceName = profile.geminiVoiceName;
  const speedClamped = Math.max(0.75, Math.min(1.4, Number(req.speed || 1.0)));
  const voiceMood = normalizeVoiceMood(req.voiceMood);

  // Preserve emojis and safe inline vocal performance tags ([laughs], [sigh], [whispering], [short pause])
  // while strictly stripping visual/camera instructions so Gemini TTS delivers rich human emotion.
  const pureSpokenText =
    prepareExpressiveTtsText(req.text) || sanitizeSpokenNarration(req.text) || req.text.trim();

  // Chunk long scripts (~1,600 chars / ~1.5-2 min per chunk) so 5-15 minute videos never hit Gemini TTS output limits
  const textChunks = splitTextForTtsChunks(pureSpokenText, 1600);
  if (textChunks.length > 1) {
    const partWavBuffers: Buffer[] = [];
    for (let idx = 0; idx < textChunks.length; idx++) {
      const partRes = await generateWithGeminiTts({
        ...req,
        text: textChunks[idx],
        voiceMood,
        speed: 1.0, // Apply tempo once after seamless concat so pacing stays uniform
      });
      partWavBuffers.push(partRes.buffer);
    }
    const mergedWav = await concatenateAudioBuffersWithFfmpeg(partWavBuffers, 'wav', req.workDir);
    const pacedWav = await applyAudioTempoBuffer(mergedWav, 'wav', speedClamped);
    return { buffer: pacedWav, ext: 'wav', mimeType: 'audio/wav' };
  }

  // When a turn already has a Multi-Speaker prebuilt voice + FFmpeg role formant filter,
  // OR voiceMood is auto, OR the narration uses non-Latin script (e.g. Hindi Devanagari),
  // send PURE spoken text without any English wrapper sentence so Gemini TTS NEVER speaks instructions aloud.
  const containsNonLatinScript = /[^\u0000-\u024F\s\p{P}\p{S}\d]/u.test(pureSpokenText);
  const styledText =
    req.roleType || voiceMood === 'auto' || containsNonLatinScript
      ? pureSpokenText
      : buildGeminiTtsStylePrompt(voiceMood, pureSpokenText);

  const requestBody = JSON.stringify({
    contents: [
      {
        parts: [
          {
            text: styledText,
          },
        ],
      },
    ],
    generationConfig: {
      responseModalities: ['AUDIO'],
      speechConfig: {
        voiceConfig: {
          prebuiltVoiceConfig: { voiceName },
        },
      },
    },
  });

  const ttsModels = (await resolveActiveGeminiTtsModels(cred.apiKey)).slice(0, 4);
  const errors: string[] = [];
  let sawRateLimit = false;

  for (let i = 0; i < ttsModels.length; i++) {
    const model = ttsModels[i];
    const endpoint = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(
      model
    )}:generateContent?key=${encodeURIComponent(cred.apiKey)}`;

    let res = await fetch(endpoint, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: requestBody,
    });

    if (res.status === 429) {
      sawRateLimit = true;
      // Brief single backoff handles per-minute (RPM) bursts on Gemini Free Tier
      await new Promise((resolve) => setTimeout(resolve, 4000));
      res = await fetch(endpoint, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: requestBody,
      });
    }

    if (!res.ok) {
      const errText = await res.text().catch(() => '');
      if (res.status === 401 || res.status === 403) {
        throw new Error('Invalid Gemini API key. Update your key in API Settings.');
      }
      if (isModelRetiredOrUnsupportedError(res.status, errText)) {
        console.warn(
          `[AutoTube Voice] Gemini TTS model "${model}" retired/unsupported (${res.status}); trying next active TTS model.`
        );
        markGeminiTtsModelRetired(cred.apiKey, model);
        errors.push(`${model}: retired (${res.status})`);
        continue;
      }
      if (res.status === 429) {
        errors.push(`${model}: HTTP 429`);
        if (i + 1 < ttsModels.length) continue;
        throw new Error(
          'Gemini TTS rate limit reached (HTTP 429). Wait a moment or add ElevenLabs in API Settings for voice-over.'
        );
      }
      errors.push(`${model}: HTTP ${res.status}`);
      if (i + 1 < ttsModels.length) continue;
      throw new Error(`Gemini TTS HTTP ${res.status}`);
    }

    const data = (await res.json()) as {
      candidates?: Array<{
        content?: {
          parts?: Array<{
            inlineData?: { mimeType?: string; data?: string };
          }>;
        };
      }>;
    };

    const inline = data.candidates?.[0]?.content?.parts?.find((p) => p.inlineData?.data)?.inlineData;
    if (!inline?.data) {
      errors.push(`${model}: empty audio payload`);
      continue;
    }

    const rawBytes = Buffer.from(inline.data, 'base64');
    const mime = (inline.mimeType || 'audio/L16;rate=24000').toLowerCase();

    if (mime.includes('l16') || mime.includes('pcm')) {
      const rateMatch = mime.match(/rate=(\d+)/);
      const sampleRate = rateMatch ? Number(rateMatch[1]) : 24000;
      const wavBuffer = await applyAudioTempoBuffer(
        wrapPcm16AsWav(rawBytes, sampleRate, 1),
        'wav',
        speedClamped
      );
      return { buffer: wavBuffer, ext: 'wav', mimeType: 'audio/wav' };
    }
    if (mime.includes('mp3') || mime.includes('mpeg')) {
      const sizedMp3 = await applyAudioTempoBuffer(rawBytes, 'mp3', speedClamped);
      return { buffer: sizedMp3, ext: 'mp3', mimeType: 'audio/mpeg' };
    }
    const sizedWav = await applyAudioTempoBuffer(rawBytes, 'wav', speedClamped);
    return { buffer: sizedWav, ext: 'wav', mimeType: 'audio/wav' };
  }

  if (sawRateLimit) {
    throw new Error(
      'Gemini TTS rate limit reached (HTTP 429). Wait a moment or add ElevenLabs in API Settings for voice-over.'
    );
  }
  throw new Error(`Gemini TTS failed across active models (${errors.join('; ')})`);
}

/**
 * Wraps raw signed 16-bit little-endian PCM bytes from Gemini TTS into a valid RIFF WAVE file.
 */
export function wrapPcm16AsWav(pcmData: Buffer, sampleRate: number, channels = 1): Buffer {
  const bitsPerSample = 16;
  const byteRate = (sampleRate * channels * bitsPerSample) / 8;
  const blockAlign = (channels * bitsPerSample) / 8;
  const header = Buffer.alloc(44);

  header.write('RIFF', 0);
  header.writeUInt32LE(36 + pcmData.length, 4);
  header.write('WAVE', 8);
  header.write('fmt ', 12);
  header.writeUInt32LE(16, 16);
  header.writeUInt16LE(1, 20); // PCM format
  header.writeUInt16LE(channels, 22);
  header.writeUInt32LE(sampleRate, 24);
  header.writeUInt32LE(byteRate, 28);
  header.writeUInt16LE(blockAlign, 32);
  header.writeUInt16LE(bitsPerSample, 34);
  header.write('data', 36);
  header.writeUInt32LE(pcmData.length, 40);

  return Buffer.concat([header, pcmData]);
}

export async function probeAudioDurationSeconds(filePath: string): Promise<number> {
  try {
    const { stdout } = await execFileAsync(config.ffprobePath, [
      '-v',
      'error',
      '-show_entries',
      'format=duration:stream=duration',
      '-of',
      'json',
      filePath,
    ]);
    const parsed = JSON.parse(stdout) as {
      format?: { duration?: string };
      streams?: Array<{ duration?: string }>;
    };
    const formatDur = Number(parsed.format?.duration || 0);
    if (Number.isFinite(formatDur) && formatDur > 0) {
      return formatDur;
    }
    const streamDurs = (parsed.streams || [])
      .map((s) => Number(s.duration || 0))
      .filter((d) => Number.isFinite(d) && d > 0);
    if (streamDurs.length > 0) {
      return Math.max(...streamDurs);
    }
    return 30;
  } catch {
    return 30;
  }
}
