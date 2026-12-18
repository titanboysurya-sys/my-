import os from 'node:os';
import fs from 'node:fs/promises';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { config } from '../config/env.js';
import {
  isNonSpokenInstructionLine,
  prepareExpressiveTtsText,
  sanitizeSpokenNarration,
  sanitizeSubtitleDisplayText,
} from './narrationSanitizer.js';
import {
  normalizeVoiceMood,
  resolveStudioVoiceProfile,
  wrapPcm16AsWav,
  type VoiceMoodPreset,
} from './voiceService.js';

const execFileAsync = promisify(execFile);

export type SpeakerRoleType =
  | 'narrator'
  | 'male'
  | 'female'
  | 'child'
  | 'elder'
  | 'villain';

export interface VoiceCastMember {
  speaker: string;
  aliases?: string[];
  voiceId: string;
  roleType: SpeakerRoleType;
  mood?: VoiceMoodPreset;
  speed?: number;
  subtitleColor?: string;
}

export interface VoiceCastConfig {
  enabled: boolean;
  pauseBetweenSpeakersMs: number;
  colorCodeSubtitles: boolean;
  members: VoiceCastMember[];
}

export interface ParsedDialogueTurn {
  turnIndex: number;
  speakerLabel: string;
  member: VoiceCastMember;
  expressiveText: string;
  cleanSubtitleText: string;
}

export function normalizeSpeakerRole(raw?: string | null): SpeakerRoleType {
  switch ((raw || 'narrator').trim().toLowerCase()) {
    case 'male':
    case 'man':
    case 'husband':
    case 'father':
    case 'boy':
      return 'male';
    case 'female':
    case 'woman':
    case 'wife':
    case 'mother':
    case 'girl':
    case 'lady':
      return 'female';
    case 'child':
    case 'kid':
    case 'baby':
    case 'baccha':
    case 'son':
    case 'daughter':
      return 'child';
    case 'elder':
    case 'old':
    case 'grandpa':
    case 'grandma':
    case 'dada':
    case 'dadi':
      return 'elder';
    case 'villain':
    case 'ghost':
    case 'monster':
    case 'demon':
      return 'villain';
    case 'narrator':
    default:
      return 'narrator';
  }
}

export function defaultSubtitleColorForRole(role: SpeakerRoleType): string {
  switch (role) {
    case 'male':
      return '#38BDF8'; // Electric Sky Blue
    case 'female':
      return '#FF7AD9'; // Vibrant Rose Pink
    case 'child':
      return '#4ADE80'; // Bright Mint Green
    case 'elder':
      return '#FBBF24'; // Warm Amber Gold
    case 'villain':
      return '#FF5252'; // Crimson Red
    case 'narrator':
    default:
      return '#FFE600'; // Classic Viral Yellow
  }
}

export function defaultFamilyStoryVoiceCast(): VoiceCastConfig {
  return {
    enabled: true,
    pauseBetweenSpeakersMs: 320,
    colorCodeSubtitles: false,
    members: [
      {
        speaker: 'Narrator',
        aliases: ['Storyteller', 'Kathavachak', 'कथावाचक', 'सूत्रधार', 'VO'],
        voiceId: 'Charon',
        roleType: 'narrator',
        mood: 'emotional',
        speed: 1.0,
        subtitleColor: '#FFE600',
      },
      {
        speaker: 'Husband',
        aliases: ['Pati', 'पति', 'Father', 'Papa', 'पापा', 'Man'],
        voiceId: 'Puck',
        roleType: 'male',
        mood: 'auto',
        speed: 1.0,
        subtitleColor: '#38BDF8',
      },
      {
        speaker: 'Wife',
        aliases: ['Patni', 'पत्नी', 'Mother', 'Maa', 'माँ', 'Lady', 'Woman'],
        voiceId: 'Aoede',
        roleType: 'female',
        mood: 'auto',
        speed: 1.0,
        subtitleColor: '#FF7AD9',
      },
      {
        speaker: 'Child',
        aliases: ['Kid', 'Baccha', 'बच्चा', 'Beta', 'बेटा', 'Beti', 'बेटी', 'Boy', 'Girl'],
        voiceId: 'Leda',
        roleType: 'child',
        mood: 'auto',
        speed: 1.02,
        subtitleColor: '#4ADE80',
      },
    ],
  };
}

export function normalizeVoiceCastConfig(raw: unknown): VoiceCastConfig | null {
  if (!raw || typeof raw !== 'object') return null;
  const obj = raw as Record<string, unknown>;
  const enabled = Boolean(obj.enabled);
  const rawMembers = Array.isArray(obj.members) ? obj.members : [];
  const members: VoiceCastMember[] = [];
  const seenSpeakers = new Set<string>();

  for (const item of rawMembers.slice(0, 6)) {
    if (!item || typeof item !== 'object') continue;
    const m = item as Record<string, unknown>;
    const speaker = typeof m.speaker === 'string' ? m.speaker.trim().slice(0, 40) : '';
    if (!speaker) continue;
    const key = speaker.toLowerCase();
    if (seenSpeakers.has(key)) continue;
    seenSpeakers.add(key);

    const roleType = normalizeSpeakerRole(typeof m.roleType === 'string' ? m.roleType : 'narrator');
    const rawVoiceId = typeof m.voiceId === 'string' && m.voiceId.trim() ? m.voiceId.trim() : 'Charon';
    const resolvedVoice = /^[A-Za-z0-9]{15,}$/.test(rawVoiceId)
      ? rawVoiceId
      : resolveStudioVoiceProfile(rawVoiceId).id;
    const aliases = Array.isArray(m.aliases)
      ? m.aliases
          .map((a) => (typeof a === 'string' ? a.trim().slice(0, 32) : ''))
          .filter(Boolean)
          .slice(0, 8)
      : undefined;
    const speedRaw = Number(m.speed);
    const speed = Number.isFinite(speedRaw) ? Math.max(0.8, Math.min(1.35, speedRaw)) : 1.0;
    const subtitleColor =
      typeof m.subtitleColor === 'string' && /^#[0-9a-fA-F]{6}$/.test(m.subtitleColor.trim())
        ? m.subtitleColor.trim().toUpperCase()
        : defaultSubtitleColorForRole(roleType);

    members.push({
      speaker,
      aliases,
      voiceId: resolvedVoice,
      roleType,
      mood: normalizeVoiceMood(typeof m.mood === 'string' ? m.mood : 'auto'),
      speed,
      subtitleColor,
    });
  }

  if (members.length === 0) {
    return null;
  }

  const pauseRaw = Number(obj.pauseBetweenSpeakersMs);
  const pauseBetweenSpeakersMs = Number.isFinite(pauseRaw)
    ? Math.max(80, Math.min(1200, Math.round(pauseRaw)))
    : 320;

  return {
    enabled,
    pauseBetweenSpeakersMs,
    colorCodeSubtitles: Boolean(obj.colorCodeSubtitles),
    members,
  };
}

const ROLE_SYNONYMS: Record<SpeakerRoleType, string[]> = {
  narrator: [
    'narrator',
    'storyteller',
    'kathavachak',
    'कथावाचक',
    'सूत्रधार',
    'voiceover',
    'vo',
    'host',
  ],
  male: [
    'husband',
    'pati',
    'पति',
    'father',
    'papa',
    'पापा',
    'dad',
    'man',
    'male',
    'gents',
    'gent',
    'gentleman',
    'जेंट्स',
    'मर्द',
    'पुरुष',
    'purush',
    'mard',
    'hero',
    'आदमी',
    'bhai',
    'भाई',
  ],
  female: [
    'wife',
    'patni',
    'पत्नी',
    'mother',
    'maa',
    'माँ',
    'mom',
    'woman',
    'female',
    'lady',
    'ladies',
    'लेडीज',
    'लेडीज़',
    'mahila',
    'महिला',
    'औरत',
    'ladki',
    'लड़की',
    'sister',
    'didi',
    'दीदी',
  ],
  child: [
    'child',
    'kid',
    'baccha',
    'bacha',
    'बच्चा',
    'बच्चे',
    'बच्ची',
    'beta',
    'बेटा',
    'beti',
    'बेटी',
    'boy',
    'ladka',
    'ladke',
    'लड़का',
    'लड़के',
    'girl',
    'son',
    'daughter',
    'munna',
    'chintu',
  ],
  elder: [
    'elder',
    'grandpa',
    'grandfather',
    'dada',
    'dadaji',
    'दादा',
    'दादाजी',
    'grandma',
    'dadi',
    'दादी',
    'old man',
    'old woman',
    'बुजुर्ग',
    'baba',
    'बाबा',
    'guru',
  ],
  villain: [
    'villain',
    'ghost',
    'bhoot',
    'भूत',
    'monster',
    'demon',
    'राक्षस',
    'शैतान',
    'stranger',
    'killer',
  ],
};

// Production directives that should NEVER be mistaken for character dialogue labels
const NON_SPEAKER_DIRECTIVES = new Set([
  'scene',
  'visual',
  'visual cue',
  'visual description',
  'visual prompt',
  'visual instruction',
  'visual note',
  'b-roll',
  'broll',
  'camera',
  'camera angle',
  'camera move',
  'shot',
  'footage',
  'clip',
  'sfx',
  'sound',
  'sound effect',
  'sound cue',
  'music',
  'music cue',
  'bgm',
  'background',
  'background music',
  'audio',
  'audio cue',
  'audio note',
  'audio instruction',
  'transition',
  'overlay',
  'text on screen',
  'on screen text',
  'caption',
  'subtitle',
  'note',
  'notes',
  'direction',
  'directions',
  'stage direction',
  'instruction',
  'instructions',
  'editing',
  'edit',
  'editing note',
  'video',
  'video instruction',
  'video note',
  'video cue',
  'voice',
  'voice change',
  'voice switch',
  'voice note',
  'voice direction',
  'voice instruction',
  'voice modulation',
  'speaker note',
  'narration note',
  'step',
  'tip',
  'tips',
  'timing',
  'timestamp',
  'duration',
  'keyword',
  'keywords',
  'prompt',
  'title',
  'hook',
  'cta',
  'निर्देश',
  'इंस्ट्रक्शन',
  'दृश्य',
  'विजुअल',
  'वीडियो',
  'कैमरा',
  'शॉट',
  'आवाज़',
  'आवाज',
  'वॉइस',
  'आवाज़ बदलें',
  'आवाज बदलें',
  'संगीत',
  'म्यूजिक',
  'बैकग्राउंड',
  'साउंड',
  'टिप',
  'सुझाव',
  'सूचना',
]);

function isNonSpeakerDirectiveLabel(rawLabel: string): boolean {
  const lower = rawLabel.trim().toLowerCase().replace(/\s+/g, ' ');
  if (!lower) return true;
  if (NON_SPEAKER_DIRECTIVES.has(lower)) return true;
  if (/^(?:scene|step|part|shot|दृश्य|स्टेप)\s*\d+$/i.test(lower)) return true;
  if (/^\d{1,2}$/.test(lower)) return true;
  if (
    /^(?:visual|video|voice\s*(?:change|switch|note|direction|instruction|modulation)|instruction|editing|edit|camera|bgm|audio\s*(?:cue|note)|sound\s*(?:cue|effect)|निर्देश|इंस्ट्रक्शन|वीडियो|दृश्य|आवा[जज़]\s*बदल)/i.test(
      lower
    )
  ) {
    return true;
  }
  return false;
}

export function resolveCastMemberForSpeaker(
  speakerLabel: string,
  cast: VoiceCastConfig
): VoiceCastMember {
  const cleanRaw = speakerLabel.trim().toLowerCase();
  const clean = cleanRaw
    .replace(/\s+(?:ki\s+a+waz|की\s+आवा[जज़]|voice|speaker)\s*$/i, '')
    .trim();
  const narratorFallback =
    cast.members.find((m) => m.roleType === 'narrator') || cast.members[0];

  if (!clean) return narratorFallback;

  // 1. Exact speaker name match
  for (const member of cast.members) {
    if (member.speaker.trim().toLowerCase() === clean || member.speaker.trim().toLowerCase() === cleanRaw) {
      return member;
    }
  }

  // 2. Explicit alias match
  for (const member of cast.members) {
    if (member.aliases?.some((a) => a.trim().toLowerCase() === clean || a.trim().toLowerCase() === cleanRaw)) {
      return member;
    }
  }

  // 3. Substring match on speaker name (e.g., "Husband (Raj)" matches "Husband")
  for (const member of cast.members) {
    const mName = member.speaker.trim().toLowerCase();
    if (mName.length >= 3 && (clean.includes(mName) || mName.includes(clean))) {
      return member;
    }
  }

  // 4. Built-in Hindi/Hinglish/English role synonym match
  for (const [role, synonyms] of Object.entries(ROLE_SYNONYMS) as Array<
    [SpeakerRoleType, string[]]
  >) {
    if (synonyms.some((syn) => clean === syn || clean.includes(syn))) {
      const roleMatch = cast.members.find((m) => m.roleType === role);
      if (roleMatch) return roleMatch;
    }
  }

  // 5. Deterministic hash fallback across non-narrator cast members (or narrator if solo)
  const characterMembers = cast.members.filter((m) => m.roleType !== 'narrator');
  if (characterMembers.length > 0) {
    let hash = 0;
    for (let i = 0; i < clean.length; i++) {
      hash = (hash * 31 + clean.charCodeAt(i)) >>> 0;
    }
    return characterMembers[hash % characterMembers.length];
  }

  return narratorFallback;
}

const SPEAKER_LINE_REGEX =
  /^\s*(?:[-*•]\s*)?(?:\*\*|__)?([\p{L}\p{N}][\p{L}\p{N}\p{M}\s.'-]{0,30}?)(?:\s*\(([^)\n]{1,36})\))?(?:\*\*|__)?\s*[:：]\s*(.+)$/u;

const BRACKETED_STAGE_DIRECTIVE_REGEX =
  /^\s*\[(?:visual|scene|camera|shot|b-?roll|footage|sfx|music|bgm|transition|overlay|note|direction)[^\]]*\]\s*$/i;

const PAREN_EMOTION_TO_CUE: Record<string, string> = {
  whisper: '[whispering]',
  whispering: '[whispering]',
  whispers: '[whispering]',
  laugh: '[laughs]',
  laughing: '[laughs]',
  laughs: '[laughs]',
  sigh: '[sigh]',
  sighing: '[sigh]',
  gasp: '[gasp]',
  gasping: '[gasp]',
  scared: '[whispering]',
  afraid: '[whispering]',
  excited: '[excited]',
  sad: '[sad]',
  crying: '[sad]',
  angry: '[dramatic]',
  serious: '[serious]',
};

/**
 * Parses a multi-character story script into ordered dialogue turns, mapping each speaker
 * to their locked VoiceCastMember, stripping visual/camera cues, and merging consecutive
 * lines from the same speaker to minimize TTS API calls.
 */
export function parseMultiSpeakerDialogueTurns(
  rawScript: string,
  cast: VoiceCastConfig
): ParsedDialogueTurn[] {
  if (!rawScript || !rawScript.trim() || cast.members.length === 0) {
    return [];
  }

  // Strip delimited visual instructions blocks first without stripping speaker lines
  const normalized = rawScript
    .replace(/\r\n?/g, '\n')
    .replace(
      /<<<\s*VIDEO_VISUAL_INSTRUCTIONS_START\s*>>>[\s\S]*?(?:<<<\s*VIDEO_VISUAL_INSTRUCTIONS_END\s*>>>|(?=<<<\s*VOICEOVER_SCRIPT_START\s*>>>)|$)/gi,
      '\n'
    )
    .replace(/<<<\s*(?:VOICEOVER_SCRIPT|VIDEO_VISUAL_INSTRUCTIONS)_(?:START|END)\s*>>>/gi, '\n');

  const defaultSpeaker =
    cast.members.find((m) => m.roleType === 'narrator') || cast.members[0];

  const rawTurns: Array<{
    speakerLabel: string;
    member: VoiceCastMember;
    expressiveText: string;
    cleanSubtitleText: string;
  }> = [];

  let activeSpeakerLabel = defaultSpeaker.speaker;
  let activeMember = defaultSpeaker;

  for (const rawLine of normalized.split('\n')) {
    const trimmed = rawLine.trim();
    if (!trimmed) continue;

    // Skip pure section headers, markdown dividers, or standalone stage/editing instruction lines
    if (/^(?:={2,}|-{2,}|#{1,4})\s*$/.test(trimmed)) continue;
    if (BRACKETED_STAGE_DIRECTIVE_REGEX.test(trimmed)) continue;
    if (isNonSpokenInstructionLine(trimmed)) continue;

    let lineBody = trimmed;
    let inlineEmotionPrefix = '';

    const speakerMatch = trimmed.match(SPEAKER_LINE_REGEX);
    if (speakerMatch) {
      const candidateLabel = speakerMatch[1].trim();
      const parenHint = (speakerMatch[2] || '').trim().toLowerCase();
      const restOfLine = speakerMatch[3].trim();

      // Skip production directives like "Visual: ...", "Instruction: ...", "निर्देश: ...", "Scene 1: ..."
      if (isNonSpeakerDirectiveLabel(candidateLabel)) {
        continue;
      }

      activeSpeakerLabel = candidateLabel;
      activeMember = resolveCastMemberForSpeaker(candidateLabel, cast);
      lineBody = restOfLine;

      if (parenHint) {
        for (const [key, cue] of Object.entries(PAREN_EMOTION_TO_CUE)) {
          if (parenHint.includes(key)) {
            inlineEmotionPrefix = `${cue} `;
            break;
          }
        }
      }
    }

    if (!lineBody || isNonSpokenInstructionLine(lineBody)) continue;

    const expressive = prepareExpressiveTtsText(`${inlineEmotionPrefix}${lineBody}`);
    const cleanSub = sanitizeSubtitleDisplayText(lineBody);
    if (!expressive && !cleanSub) continue;

    rawTurns.push({
      speakerLabel: activeSpeakerLabel,
      member: activeMember,
      expressiveText: expressive || cleanSub,
      cleanSubtitleText: cleanSub || sanitizeSubtitleDisplayText(expressive),
    });
  }

  // Merge consecutive lines by the EXACT same speaker+voiceId (up to 650 chars) so we preserve
  // natural conversational flow and minimize Gemini/ElevenLabs per-minute API calls.
  const merged: ParsedDialogueTurn[] = [];
  for (const turn of rawTurns) {
    const prev = merged[merged.length - 1];
    if (
      prev &&
      prev.member.speaker === turn.member.speaker &&
      prev.member.voiceId === turn.member.voiceId &&
      prev.expressiveText.length + 1 + turn.expressiveText.length <= 650
    ) {
      prev.expressiveText = `${prev.expressiveText} ${turn.expressiveText}`.trim();
      prev.cleanSubtitleText = `${prev.cleanSubtitleText} ${turn.cleanSubtitleText}`.trim();
    } else {
      merged.push({
        turnIndex: merged.length,
        speakerLabel: turn.speakerLabel,
        member: turn.member,
        expressiveText: turn.expressiveText,
        cleanSubtitleText: turn.cleanSubtitleText,
      });
    }
  }

  return merged;
}

/**
 * Removes character dialogue labels (e.g., "Husband:", "Wife (scared):", "बच्चा:") from
 * multi-speaker scripts so burned-in subtitles, SRT files, and Whisper word alignment
 * ONLY contain clean spoken words.
 */
export function stripMultiSpeakerLabelsForSubtitles(
  rawScript: string,
  cast?: VoiceCastConfig | null
): string {
  if (!rawScript || !rawScript.trim()) return '';
  if (cast && cast.enabled && cast.members.length > 0) {
    const turns = parseMultiSpeakerDialogueTurns(rawScript, cast);
    if (turns.length > 0) {
      return turns
        .map((t) => t.cleanSubtitleText)
        .filter(Boolean)
        .join(' ')
        .replace(/\s+/g, ' ')
        .trim();
    }
  }

  // Generic speaker-label cleanup fallback when cast config is absent
  const lines = rawScript.replace(/\r\n?/g, '\n').split('\n');
  const cleaned: string[] = [];
  for (const rawLine of lines) {
    const trimmed = rawLine.trim();
    if (!trimmed) continue;
    if (BRACKETED_STAGE_DIRECTIVE_REGEX.test(trimmed)) continue;
    if (isNonSpokenInstructionLine(trimmed)) continue;
    const m = trimmed.match(SPEAKER_LINE_REGEX);
    if (m) {
      const lbl = m[1].trim();
      if (isNonSpeakerDirectiveLabel(lbl)) {
        continue;
      }
      const rest = m[3].trim();
      if (rest && !isNonSpokenInstructionLine(rest)) {
        cleaned.push(rest);
      }
    } else {
      cleaned.push(trimmed);
    }
  }
  return sanitizeSubtitleDisplayText(cleaned.join(' ')) || sanitizeSpokenNarration(rawScript);
}

/**
 * Maps each rendered scene clip to the active speaker's subtitle accent color in chronological
 * spoken-word order when color-coded multi-speaker subtitles are enabled.
 */
export function assignSpeakerColorsToScenes<T extends { subtitleText: string; speakerHighlightColor?: string }>(
  rawScript: string,
  scenes: T[],
  cast?: VoiceCastConfig | null
): T[] {
  if (!cast || !cast.enabled || !cast.colorCodeSubtitles || cast.members.length === 0 || scenes.length === 0) {
    return scenes;
  }

  const turns = parseMultiSpeakerDialogueTurns(rawScript, cast);
  if (turns.length === 0) return scenes;

  const wordColors: string[] = [];
  for (const turn of turns) {
    const color =
      turn.member.subtitleColor || defaultSubtitleColorForRole(turn.member.roleType);
    const words = turn.cleanSubtitleText.split(/\s+/).filter(Boolean);
    for (let i = 0; i < words.length; i++) {
      wordColors.push(color);
    }
  }
  if (wordColors.length === 0) return scenes;

  let cursor = 0;
  return scenes.map((scene) => {
    const sceneWordCount = sanitizeSubtitleDisplayText(scene.subtitleText || '')
      .split(/\s+/)
      .filter(Boolean).length;
    if (sceneWordCount === 0) return scene;

    const start = Math.min(cursor, wordColors.length - 1);
    const end = Math.min(wordColors.length, start + sceneWordCount);
    cursor = end;

    const counts = new Map<string, number>();
    for (let idx = start; idx < end; idx++) {
      const c = wordColors[idx];
      counts.set(c, (counts.get(c) || 0) + 1);
    }
    let dominantColor = wordColors[start];
    let bestCount = -1;
    for (const [color, count] of counts.entries()) {
      if (count > bestCount) {
        bestCount = count;
        dominantColor = color;
      }
    }
    return {
      ...scene,
      speakerHighlightColor: dominantColor,
    };
  });
}

/**
 * Builds role-aware Gemini TTS vocal direction prompt so a Child sounds genuinely like a child,
 * an Elder sounds warm and seasoned, a Villain sounds dark/ominous, and the Narrator contrasts
 * cleanly from dialogue characters.
 */
export function buildRoleVocalDirectionPrompt(
  roleType: SpeakerRoleType,
  mood: VoiceMoodPreset,
  spokenText: string
): string {
  const clean = spokenText.trim();
  if (!clean) return '';

  const moodHint =
    mood === 'energetic'
      ? 'with lively, punchy energy'
      : mood === 'emotional'
        ? 'with deep, heartfelt warmth and emotion'
        : mood === 'suspense'
          ? 'with hushed, gripping suspenseful drama'
          : mood === 'spiritual'
            ? 'with calm, serene, soulful reverence'
            : mood === 'cinematic'
              ? 'with authoritative, rich cinematic presence'
              : mood === 'casual'
                ? 'in a relaxed, natural conversational tone'
                : '';

  switch (roleType) {
    case 'child':
      return `Say in a bright, innocent, expressive young child's voice${moodHint ? ` ${moodHint}` : ''}: ${clean}`;
    case 'elder':
      return `Say in a warm, wise, slightly raspy elderly grandparent voice${moodHint ? ` ${moodHint}` : ''}: ${clean}`;
    case 'villain':
      return `Say in a dark, ominous, menacing dramatic voice${moodHint ? ` ${moodHint}` : ''}: ${clean}`;
    case 'narrator':
      return `Say as a captivating story narrator${moodHint ? ` ${moodHint}` : ' with clear cinematic pacing'}: ${clean}`;
    case 'female':
      return moodHint
        ? `Say in a natural, expressive female character dialogue voice ${moodHint}: ${clean}`
        : `Say in a natural, expressive conversational female dialogue voice: ${clean}`;
    case 'male':
      return moodHint
        ? `Say in a natural, expressive male character dialogue voice ${moodHint}: ${clean}`
        : `Say in a natural, expressive conversational male dialogue voice: ${clean}`;
    default:
      return clean;
  }
}

/**
 * Returns a strictly allowlisted FFmpeg filter chain for character vocal timbre + uniform
 * studio loudness normalization across all cast speakers.
 */
export function buildRoleAudioFilter(roleType: SpeakerRoleType): string {
  switch (roleType) {
    case 'child':
      // Gentle +2.4 semitone formant/pitch lift while preserving natural speaking speed
      return 'aresample=24000,asetrate=24000*1.15,aresample=24000,atempo=0.87,highpass=f=120,loudnorm=I=-16:TP=-1.5:LRA=9';
    case 'elder':
      // Subtle warm depth + seasoned low-mid body
      return 'aresample=24000,asetrate=24000*0.95,aresample=24000,atempo=1.05,equalizer=f=145:t=q:w=1.2:g=2.5,loudnorm=I=-16:TP=-1.5:LRA=9';
    case 'villain':
      // Deeper ominous chest resonance
      return 'aresample=24000,asetrate=24000*0.91,aresample=24000,atempo=1.10,equalizer=f=110:t=q:w=1.1:g=3.5,loudnorm=I=-16:TP=-1.5:LRA=9';
    case 'narrator':
    case 'male':
    case 'female':
    default:
      return 'aresample=24000,highpass=f=70,loudnorm=I=-16:TP=-1.5:LRA=9';
  }
}

/**
 * Applies role-specific timbre shaping + loudness normalization to a single speaker turn buffer,
 * returning a clean 24kHz mono PCM16 WAV buffer ready for seamless multi-speaker concatenation.
 */
export async function shapeSpeakerTurnAudioToWav(
  inputBuffer: Buffer,
  inputExt: string,
  roleType: SpeakerRoleType,
  workDirHint?: string
): Promise<Buffer> {
  const baseDir = workDirHint && workDirHint.trim() ? workDirHint : os.tmpdir();
  const stamp = `${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
  const inPath = `${baseDir}/ms_turn_in_${stamp}.${inputExt}`;
  const outPath = `${baseDir}/ms_turn_out_${stamp}.wav`;
  const filter = buildRoleAudioFilter(roleType);
  try {
    await fs.writeFile(inPath, inputBuffer);
    await execFileAsync(
      config.ffmpegPath,
      [
        '-y',
        '-threads',
        '1',
        '-i',
        inPath,
        '-af',
        filter,
        '-ar',
        '24000',
        '-ac',
        '1',
        '-c:a',
        'pcm_s16le',
        outPath,
      ],
      { timeout: 60_000, maxBuffer: 4 * 1024 * 1024 }
    );
    return await fs.readFile(outPath);
  } catch {
    // Fallback: convert cleanly to 24kHz mono WAV without failing render
    try {
      await execFileAsync(
        config.ffmpegPath,
        ['-y', '-threads', '1', '-i', inPath, '-ar', '24000', '-ac', '1', '-c:a', 'pcm_s16le', outPath],
        { timeout: 45_000 }
      );
      return await fs.readFile(outPath);
    } catch {
      return inputBuffer;
    }
  } finally {
    await Promise.all([
      fs.rm(inPath, { force: true }).catch(() => undefined),
      fs.rm(outPath, { force: true }).catch(() => undefined),
    ]);
  }
}

/**
 * Generates a pure 24kHz mono PCM16 WAV silence gap buffer of exact `durationMs` milliseconds
 * for natural conversational turn-taking between speakers.
 */
export function buildSilenceWavBuffer(durationMs: number, sampleRate = 24000): Buffer {
  const clampedMs = Math.max(40, Math.min(2000, Math.round(durationMs)));
  const numSamples = Math.round((sampleRate * clampedMs) / 1000);
  const pcm = Buffer.alloc(numSamples * 2, 0);
  return wrapPcm16AsWav(pcm, sampleRate, 1);
}

/**
 * Concatenates normalized 24kHz mono WAV dialogue turns with natural inter-speaker silence gaps
 * into one master narration WAV buffer.
 */
export async function stitchDialogueTurnWavsWithPauses(
  turnWavs: Buffer[],
  pauseMs: number,
  workDirHint?: string
): Promise<Buffer> {
  if (turnWavs.length === 0) {
    throw new Error('No dialogue turns available to stitch.');
  }
  if (turnWavs.length === 1) {
    return turnWavs[0];
  }

  const baseDir = workDirHint && workDirHint.trim() ? workDirHint : os.tmpdir();
  const stamp = `${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
  const partPaths: string[] = [];
  const listPath = `${baseDir}/ms_concat_${stamp}.txt`;
  const outPath = `${baseDir}/ms_master_${stamp}.wav`;
  const silencePath = `${baseDir}/ms_gap_${stamp}.wav`;

  try {
    await fs.writeFile(silencePath, buildSilenceWavBuffer(pauseMs));
    const concatEntries: string[] = [];
    for (let i = 0; i < turnWavs.length; i++) {
      const p = `${baseDir}/ms_turn_${stamp}_${String(i).padStart(3, '0')}.wav`;
      await fs.writeFile(p, turnWavs[i]);
      partPaths.push(p);
      concatEntries.push(`file '${p.replace(/'/g, "'\\''")}'`);
      if (i + 1 < turnWavs.length) {
        concatEntries.push(`file '${silencePath.replace(/'/g, "'\\''")}'`);
      }
    }
    await fs.writeFile(listPath, concatEntries.join('\n'), 'utf8');

    await execFileAsync(
      config.ffmpegPath,
      [
        '-y',
        '-threads',
        '1',
        '-f',
        'concat',
        '-safe',
        '0',
        '-i',
        listPath,
        '-ar',
        '24000',
        '-ac',
        '1',
        '-c:a',
        'pcm_s16le',
        outPath,
      ],
      { timeout: 120_000, maxBuffer: 4 * 1024 * 1024 }
    );
    return await fs.readFile(outPath);
  } finally {
    await Promise.all([
      ...partPaths.map((p) => fs.rm(p, { force: true }).catch(() => undefined)),
      fs.rm(silencePath, { force: true }).catch(() => undefined),
      fs.rm(listPath, { force: true }).catch(() => undefined),
      fs.rm(outPath, { force: true }).catch(() => undefined),
    ]);
  }
}

/**
 * Generates strict LLM instructions so AI Script Writer and AI Script Studio write clean
 * multi-character dialogue scripts using the exact locked Voice Cast speaker labels across
 * single videos and multi-part story series (Part 1, Part 2, Part 3...).
 */
export function buildMultiSpeakerScriptPromptInstructions(cast: VoiceCastConfig): string {
  const roster = cast.members
    .map((m) => `- "${m.speaker}:" (Role: ${m.roleType}, Voice: ${m.voiceId})`)
    .join('\n');
  const exampleSpeaker1 = cast.members[0]?.speaker || 'Narrator';
  const exampleSpeaker2 = cast.members[1]?.speaker || 'Husband';
  const exampleSpeaker3 = cast.members[2]?.speaker || 'Wife';
  return [
    'MULTI-SPEAKER STORY CAST MODE IS ACTIVE:',
    'Write the script as a gripping multi-character audio-drama dialogue using ONLY these exact speaker prefixes at the start of EVERY line:',
    roster,
    `FORMAT EXAMPLE:\n${exampleSpeaker1}: ...\n${exampleSpeaker2}: ...\n${exampleSpeaker3}: ...`,
    'RULES:',
    '- Every single spoken line MUST begin with one of the exact speaker names above followed by a colon (:).',
    '- Let the Narrator set the scene/tension and let characters speak directly to each other in crisp, natural conversational lines.',
    '- NEVER include instructions about how/when to switch voices (NO "(ladies voice)", NO "(boy voice)", NO "(आवाज़ बदलें)"), NO [Visual: ...], NO (camera zoom), NO editing/timing notes inside the dialogue script — write ONLY the pure spoken words!',
    '- Expressive emojis (😂😱🔥😢) and concise vocal cues ([laughs], [whispering], [gasp], [sigh]) are welcome inside dialogue where natural.',
    '- Keep the EXACT same character names across every part/episode of this series so their voices stay 100% consistent.',
  ].join('\n');
}
