import test from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import {
  createSignedOAuthState,
  decryptSecret,
  encryptSecret,
  maskApiKey,
  verifySignedOAuthState,
} from '../src/security/crypto.js';
import { assertSafeExternalUrl, resolveConfinedPath } from '../src/security/urlGuard.js';
import { sanitizeErrorMessage } from '../src/config/env.js';
import {
  FallbackAIProvider,
  computeScenePlanTargets,
  enforceMicroBeatScenePacing,
  generateAndVerifyScriptWithAI,
  generateSceneBreakdownWithAI,
  generateScriptWithAI,
  groupBeatsIntoPlanningChunks,
  isFactualHistoricalNiche,
  resolveLanguageMeta,
  shouldUseChronologicalTrueStoryBlueprint,
  splitScriptIntoSemanticBeats,
  targetWordRangeForDuration,
  verifySceneVisualMatchesWithAI,
  verifyScriptAccuracyAndCompletenessWithAI,
  type AIProviderClient,
} from '../src/services/aiProvider.js';
import {
  isModelRetiredOrUnsupportedError,
  rankGeminiTextModels,
  rankGeminiTtsModels,
  rankGroqChatModels,
} from '../src/services/modelResolver.js';
import {
  GroqRateLimitTracker,
  computeSafeMaxTokensForGroq,
  estimateTokenCount,
  isGroqDailyLimitError,
  parseGroqDurationMs,
  parseWaitMsFromErrorBody,
} from '../src/services/groqRateLimiter.js';
import {
  buildAiVisualSearchQuery,
  isCartoonOrStylizedIntent,
  scoreMediaCandidate,
  searchCivitaiImages,
  searchLexicaImages,
  type MediaCandidate,
} from '../src/services/mediaSearchService.js';
import {
  applyVoiceFxToAudioBuffer,
  buildGeminiTtsStylePrompt,
  buildVoiceFxAudioFilter,
  defaultPreviewSampleText,
  normalizeVoiceFx,
  normalizeVoiceMood,
  resolveStudioVoiceProfile,
  splitTextForTtsChunks,
  STUDIO_VOICE_CATALOG,
  wrapPcm16AsWav,
} from '../src/services/voiceService.js';
import {
  analyzeScriptPacingAndQuality,
  buildScriptStudioPrompts,
  normalizeScriptStudioSessions,
  runScriptStudioTurn,
  type ScriptStudioSession,
} from '../src/services/scriptStudioService.js';
import {
  extractSceneEmotionBadge,
  isEmphasisPowerWord,
  normalizeSubtitleFont,
  normalizeSubtitleScriptMode,
  resolveAssFontName,
  transliterateDevanagariToHinglish,
} from '../src/services/subtitleEnhancer.js';
import {
  buildSceneImagePrompt,
  normalizeVisualArtStyle,
  normalizeVisualMatchMode,
  resolveAutoCharacterBible,
} from '../src/services/geminiVisualService.js';
import {
  assignSpeakerColorsToScenes,
  buildMultiSpeakerScriptPromptInstructions,
  buildRoleAudioFilter,
  buildRoleVocalDirectionPrompt,
  defaultFamilyStoryVoiceCast,
  normalizeVoiceCastConfig,
  parseMultiSpeakerDialogueTurns,
  shapeSpeakerTurnAudioToWav,
  stitchDialogueTurnWavsWithPauses,
  stripMultiSpeakerLabelsForSubtitles,
} from '../src/services/multiSpeakerService.js';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import {
  buildColorGradeFilter,
  buildSmoothMotionZoompanFilter,
  buildSynchronizedAss,
  buildSynchronizedSrt,
  buildUnifiedAlignedTimeline,
  calibrateClipDurations,
  generateThumbnailVariationsFromVideo,
  isAlignedTimelineSane,
  normalizeColorGrade,
  normalizeEditingPace,
  normalizeSubtitlePreset,
  renderVideoWithFfmpeg,
  resolveOutputDimensions,
  resolveRenderEncodingProfile,
  resolveSceneTransitionStyle,
} from '../src/services/ffmpegRenderer.js';
import {
  VIDEO_VISUAL_INSTRUCTIONS_END,
  VIDEO_VISUAL_INSTRUCTIONS_START,
  VOICEOVER_SCRIPT_END,
  VOICEOVER_SCRIPT_START,
  formatDelimitedScriptDocument,
  parseDelimitedScriptSections,
  prepareExpressiveTtsText,
  sanitizeSpokenNarration,
  sanitizeSubtitleDisplayText,
} from '../src/services/narrationSanitizer.js';
import {
  autoBgmMoodForNiche,
  generateProceduralBgmTrack,
  generateTransitionSfxAssets,
  normalizeBgmMood,
} from '../src/services/soundDesignService.js';
import {
  alignFullScriptWordsGlobally,
  distributeWordsAcrossSpeechIntervals,
  isSpeechIntervalsCoverageValid,
  isWhisperWordCoverageValid,
  mapScriptWordsToWhisperTimings,
  parseSilenceDetectIntervals,
  trimAudioDeadAir,
} from '../src/services/whisperAlignService.js';
import {
  appendAutoYoutubeChapters,
  computeRetryBackoffSeconds,
  evaluateScriptPreVideoGate,
  isPermanentError,
  reconcileClipsSubtitleCoverage,
  resolvePipelineScriptFromCustomInput,
  shouldSkipStage,
} from '../src/services/pipelineExecutor.js';
import {
  normalizeCustomBgmTracks,
  resolveAllowedAudioFormat,
} from '../src/services/customBgmService.js';
import {
  buildAutopilotSeriesEpisodePlan,
  buildScheduleSlotIdempotencyKey,
  computeNextScheduledSlotIso,
  resolveAutomationHookStyle,
} from '../src/scheduler.js';

const execFileAsync = promisify(execFile);

const TEST_ENC_KEY = crypto.randomBytes(32).toString('hex');

test('AES-256-GCM encrypts/decrypts credentials and rejects wrong-owner AAD', () => {
  const secret = 'AIzaSyFakeTestKeyExample1234567890';
  const encrypted = encryptSecret(secret, TEST_ENC_KEY, 'user-A:gemini');

  assert.notEqual(encrypted.ciphertext, secret);
  const decrypted = decryptSecret(encrypted, TEST_ENC_KEY, 'user-A:gemini');
  assert.equal(decrypted, secret);

  // Tenant isolation: decrypting with another user's AAD MUST fail
  assert.throws(() => decryptSecret(encrypted, TEST_ENC_KEY, 'user-B:gemini'));
});

test('maskApiKey never exposes middle key material', () => {
  assert.equal(maskApiKey('AIzaSyD9876543210XYZ'), 'AIza••••••••0XYZ');
  assert.equal(maskApiKey('short'), '••••••••');
});

test('HMAC OAuth state verifies valid token and blocks tampered state', () => {
  const token = createSignedOAuthState('user-123', TEST_ENC_KEY, 300);
  const parsed = verifySignedOAuthState(token, TEST_ENC_KEY);
  assert.equal(parsed.userId, 'user-123');

  const tampered = `${token.slice(0, -2)}AA`;
  assert.throws(() => verifySignedOAuthState(tampered, TEST_ENC_KEY));
});

test('SSRF guard allows Pexels HTTPS and blocks private IPs / metadata / HTTP', () => {
  assert.doesNotThrow(() =>
    assertSafeExternalUrl('https://videos.pexels.com/video-files/123/hd.mp4', 'media')
  );
  assert.throws(() => assertSafeExternalUrl('http://videos.pexels.com/hd.mp4', 'media'));
  assert.throws(() => assertSafeExternalUrl('https://169.254.169.254/latest/meta-data', 'media'));
  assert.throws(() => assertSafeExternalUrl('https://127.0.0.1:8080/admin', 'media'));
  assert.throws(() => assertSafeExternalUrl('https://evil.example.com/file.mp4', 'media'));
});

test('Path confinement blocks directory traversal', () => {
  assert.doesNotThrow(() => resolveConfinedPath('/tmp/work', 'job_1', 'video.mp4'));
  assert.throws(() => resolveConfinedPath('/tmp/work', '../../etc/passwd'));
});

test('Error sanitizer strips API keys and Bearer tokens', () => {
  const raw = 'Failed calling https://api?key=AIzaSySecretKey1234567890123456 with Bearer eyJhbGciOiJIUzI1NiJ9.abc';
  const clean = sanitizeErrorMessage(raw);
  assert.ok(!clean.includes('AIzaSySecretKey'));
  assert.ok(!clean.includes('eyJhbGci'));
});

test('Script duration target word ranges calibrate 30s and 60s videos', () => {
  const r30 = targetWordRangeForDuration(30);
  assert.ok(r30.min >= 60 && r30.max <= 95);
  const r60 = targetWordRangeForDuration(60);
  assert.ok(r60.min >= 120 && r60.max <= 170);
});

test('Media relevance scoring favors matching portrait HD video and rejects duplicates', () => {
  const portraitMatch: MediaCandidate = {
    provider: 'pexels',
    externalId: 'pexels-v-1',
    mediaType: 'video',
    originalUrl: 'https://pexels.com/video/ancient-artifact',
    downloadUrl: 'https://videos.pexels.com/1.mp4',
    width: 1080,
    height: 1920,
    durationSec: 8,
    titleOrTags: 'ancient artifact museum discovery history',
    authorName: 'Creator',
    licenseMetadata: {},
  };

  const unrelated: MediaCandidate = {
    ...portraitMatch,
    externalId: 'pexels-v-2',
    width: 640,
    height: 360,
    titleOrTags: 'puppy dog beach sunset',
  };

  const scoreGood = scoreMediaCandidate(portraitMatch, {
    keywords: ['ancient artifact', 'archaeological discovery'],
    visualDescription: 'Close-up of mysterious ancient artifact',
    targetDurationSec: 5,
    format: '9:16',
    preferredType: 'video',
    alreadyUsed: false,
  });
  const scoreBad = scoreMediaCandidate(unrelated, {
    keywords: ['ancient artifact', 'archaeological discovery'],
    visualDescription: 'Close-up of mysterious ancient artifact',
    targetDurationSec: 5,
    format: '9:16',
    preferredType: 'video',
    alreadyUsed: false,
  });
  const scoreDuplicate = scoreMediaCandidate(portraitMatch, {
    keywords: ['ancient artifact'],
    visualDescription: 'ancient artifact',
    targetDurationSec: 5,
    format: '9:16',
    preferredType: 'video',
    alreadyUsed: true,
  });

  assert.ok(scoreGood > 0.8);
  assert.ok(scoreGood > scoreBad);
  assert.equal(scoreDuplicate, 0);
});

test('PCM16 WAV wrapper creates valid RIFF WAVE header', () => {
  const pcm = Buffer.alloc(1000, 0);
  const wav = wrapPcm16AsWav(pcm, 24000, 1);
  assert.equal(wav.subarray(0, 4).toString('ascii'), 'RIFF');
  assert.equal(wav.subarray(8, 12).toString('ascii'), 'WAVE');
  assert.equal(wav.length, 1044);
});

test('SRT generator produces properly formatted synchronized captions and dimensions', () => {
  const srt = buildSynchronizedSrt([
    {
      sceneNumber: 1,
      localMediaPath: '/tmp/a.mp4',
      mediaType: 'video',
      durationSec: 4,
      subtitleText: 'Did you know ancient libraries held hidden engineering secrets',
      transition: 'fade',
    },
  ]);
  assert.ok(srt.includes('00:00:00,000 --> '));
  assert.ok(srt.includes('Did you know ancient libraries'));
  assert.deepEqual(resolveOutputDimensions('9:16', '1080p'), { width: 1080, height: 1920 });
  assert.deepEqual(resolveOutputDimensions('16:9', '720p'), { width: 1280, height: 720 });
});

test('Pipeline crash recovery skips completed stages & prevents infinite retries on auth errors', () => {
  const completed = ['researching', 'generating_script', 'generating_scenes'];
  assert.equal(shouldSkipStage(completed, 'generating_script'), true);
  assert.equal(shouldSkipStage(completed, 'rendering'), false);
  assert.equal(isPermanentError('Invalid Gemini API key. Update in settings.'), true);
  assert.equal(isPermanentError('Network ECONNRESET timeout'), false);
  assert.ok(computeRetryBackoffSeconds(2) > computeRetryBackoffSeconds(0));
});

test('Scheduler produces identical idempotency key within same UTC hour slot to prevent duplicate jobs', () => {
  const t1 = new Date('2026-11-21T14:00:00Z');
  const t2 = new Date('2026-11-21T14:05:00Z');
  const t3 = new Date('2026-11-21T15:00:00Z');

  assert.equal(
    buildScheduleSlotIdempotencyKey('user-1', t1),
    buildScheduleSlotIdempotencyKey('user-1', t2)
  );
  assert.notEqual(
    buildScheduleSlotIdempotencyKey('user-1', t1),
    buildScheduleSlotIdempotencyKey('user-1', t3)
  );
  // Multi-channel schedules in the same hour generate distinct non-colliding keys
  assert.notEqual(
    buildScheduleSlotIdempotencyKey('user-1', t1, 'channel-aaa-111'),
    buildScheduleSlotIdempotencyKey('user-1', t1, 'channel-bbb-222')
  );
});

test('Timezone-aware scheduler computes exact UTC instant for Asia/Kolkata (+05:30) and respects weekdays', () => {
  // 2026-11-22T10:00:00Z is Sunday 15:30 IST; scheduling 18:00 IST should yield 12:30Z same day
  const now = new Date('2026-11-22T10:00:00.000Z');
  const sameDayIst = computeNextScheduledSlotIso({
    publishingTimes: ['18:00'],
    daysOfWeek: ['sun', 'mon'],
    timezone: 'Asia/Kolkata',
    now,
  });
  assert.equal(sameDayIst, '2026-11-22T12:30:00.000Z');

  // When Sunday is excluded, should jump to Monday 18:00 IST = 2026-11-23T12:30:00.000Z
  const mondayIst = computeNextScheduledSlotIso({
    publishingTimes: ['18:00'],
    daysOfWeek: ['mon'],
    timezone: 'Asia/Kolkata',
    now,
  });
  assert.equal(mondayIst, '2026-11-23T12:30:00.000Z');
});

test('Word-calibrated scene timing and ASS subtitles lock voiceover sync and bottom-safe placement', () => {
  const calibrated = calibrateClipDurations(
    [
      {
        sceneNumber: 1,
        localMediaPath: '/tmp/1.mp4',
        mediaType: 'video',
        durationSec: 5,
        subtitleText: 'Short hook here',
        transition: 'fade',
      },
      {
        sceneNumber: 2,
        localMediaPath: '/tmp/2.mp4',
        mediaType: 'video',
        durationSec: 5,
        subtitleText:
          'This second scene has a much longer explanation with many more spoken words to narrate accurately',
        transition: 'fade',
      },
    ],
    20
  );
  const sum = calibrated.reduce((a, c) => a + c.durationSec, 0);
  assert.ok(Math.abs(sum - 20) < 0.05);
  assert.ok(calibrated[1].durationSec > calibrated[0].durationSec * 2);

  const ass = buildSynchronizedAss(calibrated, 720, 1280, {
    enabled: true,
    burnIn: true,
    fontSize: 44,
    primaryColor: '#FFFFFF',
    outlineColor: '#000000',
    position: 'bottom_safe',
  });
  assert.ok(ass.includes('PlayResX: 720'));
  assert.ok(ass.includes('PlayResY: 1280'));
  assert.ok(ass.includes(',2,54,54,205,1')); // bottom-center alignment=2, MarginV=205 (16% of 1280, Shorts UI safe)
  assert.ok(ass.includes('Dialogue: 0,0:00:00.00,'));
});

test('Language resolver maps Hindi and Hinglish strictly to explicit instructions', () => {
  const hi = resolveLanguageMeta('hi');
  assert.equal(hi.ttsName, 'Hindi');
  assert.ok(hi.scriptInstruction.includes('Devanagari'));

  const hinglish = resolveLanguageMeta('hinglish');
  assert.equal(hinglish.code, 'hinglish');
  assert.ok(hinglish.scriptInstruction.includes('Roman'));
});

test('Groq API key redaction, permanent error detection, and 429 failover to Groq work reliably', async () => {
  const leaked = 'Authorization failed for gsk_FakeGroqSecretKey1234567890abcd';
  const cleaned = sanitizeErrorMessage(leaked);
  assert.ok(!cleaned.includes('gsk_FakeGroqSecretKey'));
  assert.ok(cleaned.includes('[REDACTED_GROQ_KEY]'));

  assert.equal(isPermanentError('Invalid Groq API key. Update your key in API Settings.'), true);

  let groqCalled = false;
  const rateLimitedGemini: AIProviderClient = {
    name: 'gemini',
    async generateJson() {
      throw new Error('Gemini API quota or rate limit exceeded (HTTP 429).');
    },
  };
  const healthyGroq: AIProviderClient = {
    name: 'groq',
    async generateJson<T>() {
      groqCalled = true;
      return { ok: true, provider: 'groq' } as T;
    },
  };

  const fallback = new FallbackAIProvider([rateLimitedGemini, healthyGroq]);
  const result = await fallback.generateJson<{ ok: boolean; provider: string }>(
    'Return JSON',
    'test'
  );
  assert.equal(groqCalled, true);
  assert.equal(result.ok, true);
  assert.equal(result.provider, 'groq');
});

test('Live model resolver skips retired/non-chat models and automatically adopts newest active Groq & Gemini models', () => {
  // Simulate Groq /models after llama-3.3-70b-versatile is retired and newer models are live
  const groqLive = [
    { id: 'whisper-large-v3', active: true },
    { id: 'llama-guard-4-12b', active: true },
    { id: 'playai-tts', active: true },
    { id: 'groq/compound', active: true },
    { id: 'llama-3.3-70b-versatile', active: false },
    { id: 'openai/gpt-oss-120b', active: true },
    { id: 'openai/gpt-oss-20b', active: true },
    { id: 'llama-3.1-8b-instant', active: true },
  ];

  // Auto mode skips inactive/audio/guard models and picks strongest active production model
  const groqAuto = rankGroqChatModels(groqLive, 'auto');
  assert.equal(groqAuto[0], 'openai/gpt-oss-120b');
  assert.ok(!groqAuto.includes('whisper-large-v3'));
  assert.ok(!groqAuto.includes('llama-3.3-70b-versatile'));

  // Fast mode prioritizes ultra-high-limit fast models
  const groqFast = rankGroqChatModels(groqLive, 'fast');
  assert.ok(groqFast[0] === 'llama-3.1-8b-instant' || groqFast[0] === 'openai/gpt-oss-20b');

  // Retired pinned model is safely ignored and replaced with active flagship
  const groqPinnedRetired = rankGroqChatModels(groqLive, 'llama-3.3-70b-versatile');
  assert.equal(groqPinnedRetired[0], 'openai/gpt-oss-120b');

  // Simulate Gemini /v1beta/models with next-gen 3.5/4.0 models alongside 2.5
  const geminiLive = [
    { name: 'models/text-embedding-004', supportedGenerationMethods: ['embedContent'] },
    { name: 'models/gemini-2.5-flash', supportedGenerationMethods: ['generateContent'] },
    { name: 'models/gemini-2.5-flash-lite', supportedGenerationMethods: ['generateContent'] },
    { name: 'models/gemini-3.5-flash', supportedGenerationMethods: ['generateContent'] },
    { name: 'models/gemini-2.5-flash-preview-tts', supportedGenerationMethods: ['generateContent'] },
    { name: 'models/gemini-3.0-flash-tts', supportedGenerationMethods: ['generateContent'] },
  ];

  const geminiText = rankGeminiTextModels(geminiLive);
  assert.equal(geminiText[0], 'gemini-3.5-flash');
  assert.ok(!geminiText.includes('gemini-2.5-flash-preview-tts'));
  assert.ok(!geminiText.includes('text-embedding-004'));

  const geminiTts = rankGeminiTtsModels(geminiLive);
  assert.equal(geminiTts[0], 'gemini-3.0-flash-tts');
  assert.equal(geminiTts[1], 'gemini-2.5-flash-preview-tts');

  assert.equal(
    isModelRetiredOrUnsupportedError(400, 'The model llama-3.3-70b-versatile has been decommissioned'),
    true
  );
  assert.equal(isModelRetiredOrUnsupportedError(404, 'Model not found'), true);
  assert.equal(isModelRetiredOrUnsupportedError(429, 'Rate limit exceeded'), false);
});

test('Studio voice catalog exposes all 30 official voices (16 male, 14 female) with localized preview samples', () => {
  const males = STUDIO_VOICE_CATALOG.filter((v) => v.gender === 'male');
  const females = STUDIO_VOICE_CATALOG.filter((v) => v.gender === 'female');
  const uniqueIds = new Set(STUDIO_VOICE_CATALOG.map((v) => v.id));

  assert.equal(STUDIO_VOICE_CATALOG.length, 30);
  assert.equal(uniqueIds.size, 30);
  assert.equal(males.length, 16);
  assert.equal(females.length, 14);

  const charon = resolveStudioVoiceProfile('Charon');
  assert.equal(charon.gender, 'male');
  assert.equal(charon.geminiVoiceName, 'Charon');
  assert.ok(charon.elevenLabsVoiceId.length >= 15);

  const enceladus = resolveStudioVoiceProfile('Enceladus');
  assert.equal(enceladus.gender, 'male');
  assert.equal(enceladus.geminiVoiceName, 'Enceladus');

  const sulafat = resolveStudioVoiceProfile('sulafat');
  assert.equal(sulafat.gender, 'female');
  assert.equal(sulafat.geminiVoiceName, 'Sulafat');
  assert.notEqual(sulafat.elevenLabsVoiceId, charon.elevenLabsVoiceId);

  // Custom raw ElevenLabs voice IDs are preserved verbatim
  const custom = resolveStudioVoiceProfile('CustomVoiceId123456789');
  assert.equal(custom.elevenLabsVoiceId, 'CustomVoiceId123456789');

  // Preview sample text localizes cleanly for Hindi, Hinglish, and English
  const hiSample = defaultPreviewSampleText('hi', 'Charon');
  assert.ok(hiSample.includes('Charon'));
  assert.ok(hiSample.includes('नमस्ते'));

  const hinglishSample = defaultPreviewSampleText('hinglish', 'Sulafat');
  assert.ok(hinglishSample.includes('Sulafat'));
  assert.ok(hinglishSample.toLowerCase().includes('namaste'));

  const enSample = defaultPreviewSampleText('en', 'Fenrir');
  assert.ok(enSample.includes('Fenrir'));
});

test('Colorful viral subtitle presets emit word-by-word ASS color pop and preserve Devanagari Hindi text', () => {
  assert.equal(normalizeSubtitlePreset('mrbeast'), 'mrbeast');
  assert.equal(normalizeSubtitlePreset('hormozi'), 'hormozi');
  assert.equal(normalizeSubtitlePreset('bold_shorts'), 'mrbeast');

  const mrbeastAss = buildSynchronizedAss(
    [
      {
        sceneNumber: 1,
        localMediaPath: '/tmp/1.mp4',
        mediaType: 'video',
        durationSec: 4,
        subtitleText: 'This ancient secret changed history forever',
        transition: 'fade',
      },
    ],
    1080,
    1920,
    {
      enabled: true,
      burnIn: true,
      preset: 'mrbeast',
      fontSize: 44,
      primaryColor: '#FFFFFF',
      outlineColor: '#000000',
      position: 'bottom_safe',
    }
  );
  // Active word highlight color tag & pop scaling should be present
  assert.ok(mrbeastAss.includes('{\\c&H'));
  assert.ok(mrbeastAss.includes('\\fscx11'));
  assert.ok(mrbeastAss.includes('ANCIENT'));

  const hormoziHindiAss = buildSynchronizedAss(
    [
      {
        sceneNumber: 1,
        localMediaPath: '/tmp/2.mp4',
        mediaType: 'video',
        durationSec: 4,
        subtitleText: 'यह अद्भुत इतिहास आज भी दुनिया को हैरान करता है',
        transition: 'fade',
      },
    ],
    1080,
    1920,
    {
      enabled: true,
      burnIn: true,
      preset: 'hormozi',
      fontSize: 44,
      primaryColor: '#FFFFFF',
      outlineColor: '#000000',
      position: 'center',
    }
  );
  assert.ok(hormoziHindiAss.includes('इतिहास'));
  assert.ok(hormoziHindiAss.includes('{\\c&H'));
});

test('User custom open-source media URL guard allows public HTTPS links and blocks private/local/HTTP URLs', () => {
  assert.doesNotThrow(() =>
    assertSafeExternalUrl('https://commons.wikimedia.org/wiki/File:Taj_Mahal.jpg', 'user_media')
  );
  assert.doesNotThrow(() =>
    assertSafeExternalUrl('https://archive.org/details/apollo11_launch', 'user_media')
  );
  assert.throws(() => assertSafeExternalUrl('http://commons.wikimedia.org/wiki/File:Test.jpg', 'user_media'));
  assert.throws(() => assertSafeExternalUrl('https://localhost:3000/secret.mp4', 'user_media'));
  assert.throws(() => assertSafeExternalUrl('https://10.0.0.5/internal.jpg', 'user_media'));
  assert.throws(() => assertSafeExternalUrl('https://169.254.169.254/latest/meta-data', 'user_media'));
  assert.throws(() => assertSafeExternalUrl('https://user:pass@example.com/clip.mp4', 'user_media'));
});

test('Narration sanitizer strips visual instructions, stage cues, and labels while keeping Hindi & English spoken text', () => {
  const dirtyScript = [
    '**Scene 1: Hook**',
    '[Visual: Dramatic drone zoom over ancient Rome at sunset]',
    '(Camera zooms in fast with whoosh SFX)',
    '00:00 - 00:03 Narrator: क्या आप जानते हैं कि रोमन कंक्रीट आज भी खुद को ठीक कर लेता है?',
    '*pause for impact*',
    'SFX: Boom',
    'Hook: Wait—here is the real scientific secret behind it.',
  ].join('\n');

  const clean = sanitizeSpokenNarration(dirtyScript);
  assert.ok(!clean.includes('Visual'));
  assert.ok(!clean.includes('Camera'));
  assert.ok(!clean.includes('Scene 1'));
  assert.ok(!clean.includes('Narrator:'));
  assert.ok(!clean.includes('SFX'));
  assert.ok(!clean.includes('pause'));
  assert.ok(clean.includes('क्या आप जानते हैं कि रोमन कंक्रीट आज भी खुद को ठीक कर लेता है?'));
  assert.ok(clean.includes('Wait—here is the real scientific secret behind it.'));
});

test('Phase 1 viral editing presets, BGM moods, Whisper word timing, and HookBanner ASS work cleanly', () => {
  assert.equal(normalizeEditingPace('viral_fast'), 'viral_fast');
  assert.equal(normalizeColorGrade('teal_orange'), 'teal_orange');
  assert.ok(buildColorGradeFilter('dark_moody').includes('vignette'));
  assert.equal(autoBgmMoodForNiche('AI News'), 'tech');
  assert.equal(autoBgmMoodForNiche('History'), 'mystery');
  assert.equal(normalizeBgmMood('dark'), 'dark_phonk');

  const aligned = mapScriptWordsToWhisperTimings(
    ['THIS', 'SECRET', 'WORKS'],
    [
      { word: 'this', startSec: 0.1, endSec: 0.45 },
      { word: 'secret', startSec: 0.5, endSec: 1.05 },
      { word: 'works', startSec: 1.1, endSec: 1.65 },
    ],
    0,
    2.0
  );
  assert.equal(aligned.length, 3);
  assert.equal(aligned[1].startSec, 0.5);
  assert.equal(aligned[1].endSec, 1.05);

  const ass = buildSynchronizedAss(
    [
      {
        sceneNumber: 1,
        localMediaPath: '/tmp/1.mp4',
        mediaType: 'video',
        durationSec: 2.0,
        subtitleText: '[Visual: rocket] This secret works',
        transition: 'punch',
      },
    ],
    720,
    1280,
    {
      enabled: true,
      burnIn: true,
      preset: 'mrbeast',
      fontSize: 44,
      primaryColor: '#FFFFFF',
      outlineColor: '#000000',
      position: 'bottom_safe',
    },
    {
      whisperWords: aligned,
      hookBannerText: 'Hidden Roman Concrete Secret',
    }
  );
  assert.ok(ass.includes('Style: HookBanner'));
  assert.ok(ass.includes('HIDDEN ROMAN CONCRETE SECRET'));
  assert.ok(!ass.includes('[Visual'));
});

test('Delimited script parser separates Video Visual Instructions from Voiceover Script independently', () => {
  const delimitedDoc = [
    VIDEO_VISUAL_INSTRUCTIONS_START,
    'Scene 1 (0:00-0:03): Fast drone push-in over Roman Colosseum, SFX sub boom.',
    'Scene 2 (0:03-0:06): Close-up microscopic volcanic ash mixing with seawater.',
    VIDEO_VISUAL_INSTRUCTIONS_END,
    '',
    VOICEOVER_SCRIPT_START,
    'क्या आप जानते हैं कि रोमन कंक्रीट दो हजार साल बाद भी खुद को ठीक कर लेता है?',
    'वैज्ञानिकों ने पाया कि इसमें मौजूद चूने के कण पानी के संपर्क में आते ही दरारें भर देते हैं।',
    VOICEOVER_SCRIPT_END,
  ].join('\n');

  const parsed = parseDelimitedScriptSections(delimitedDoc);
  assert.equal(parsed.hasExplicitDelimiters, true);
  assert.ok(parsed.videoVisualInstructions.includes('Fast drone push-in'));
  assert.ok(parsed.videoVisualInstructions.includes('microscopic volcanic ash'));
  assert.ok(!parsed.voiceoverScript.includes('Colosseum'));
  assert.ok(!parsed.voiceoverScript.includes('drone'));
  assert.ok(!parsed.voiceoverScript.includes('SFX'));
  assert.ok(!parsed.voiceoverScript.includes(VOICEOVER_SCRIPT_START));
  assert.ok(parsed.voiceoverScript.includes('रोमन कंक्रीट'));
  assert.ok(parsed.voiceoverScript.includes('दरारें भर देते हैं'));

  // sanitizeSpokenNarration also strips delimited visual blocks automatically
  const sanitized = sanitizeSpokenNarration(delimitedDoc);
  assert.equal(sanitized, parsed.voiceoverScript);

  const formatted = formatDelimitedScriptDocument(parsed.voiceoverScript, parsed.videoVisualInstructions);
  assert.ok(formatted.includes(VIDEO_VISUAL_INSTRUCTIONS_START));
  assert.ok(formatted.includes(VOICEOVER_SCRIPT_START));
});

test('generateScriptWithAI prompt enforces explicit delimiters and parses sections independently', async () => {
  let capturedSystemPrompt = '';
  let capturedUserPrompt = '';

  const mockAi: AIProviderClient = {
    name: 'mock-gemini',
    async generateJson<T>(systemPrompt: string, userPrompt: string): Promise<T> {
      capturedSystemPrompt = systemPrompt;
      capturedUserPrompt = userPrompt;
      return {
        titleIdea: 'Roman Concrete Secret',
        hook: '[Visual: zoom] Stop scrolling because ancient concrete still heals itself.',
        videoVisualInstructions: `${VIDEO_VISUAL_INSTRUCTIONS_START}\n00:00-00:03: Drone shot of Roman harbor ruins\n00:03-00:06: Lab microscope cutaway\n${VIDEO_VISUAL_INSTRUCTIONS_END}`,
        voiceoverScript: `${VOICEOVER_SCRIPT_START}\nStop scrolling because ancient Roman concrete still heals itself today. Scientists discovered hot-mixed lime clasts react with rainwater to seal cracks automatically.\n${VOICEOVER_SCRIPT_END}`,
        narrationText: `${VIDEO_VISUAL_INSTRUCTIONS_START}\nDrone shot of ruins\n${VIDEO_VISUAL_INSTRUCTIONS_END}\nStop scrolling because ancient Roman concrete still heals itself today. Scientists discovered hot-mixed lime clasts react with rainwater to seal cracks automatically.`,
        fullScript: 'placeholder',
        ending: 'Which explains why their harbors survived two millennia.',
        callToAction: 'Follow for more history.',
      } as unknown as T;
    },
  };

  const generated = await generateScriptWithAI(mockAi, {
    topic: 'Roman self-healing concrete',
    niche: 'History',
    language: 'en',
    contentStyle: 'documentary',
    durationSeconds: 30,
  });

  // Prompt explicitly instructs Gemini with section names and delimiters
  assert.ok(capturedSystemPrompt.includes(VIDEO_VISUAL_INSTRUCTIONS_START));
  assert.ok(capturedSystemPrompt.includes(VIDEO_VISUAL_INSTRUCTIONS_END));
  assert.ok(capturedSystemPrompt.includes(VOICEOVER_SCRIPT_START));
  assert.ok(capturedSystemPrompt.includes(VOICEOVER_SCRIPT_END));
  assert.ok(capturedUserPrompt.includes('Video Visual Instructions') || capturedSystemPrompt.includes('Video Visual Instructions'));
  assert.ok(capturedSystemPrompt.includes('Voiceover Script'));

  // Independent parsing ensures zero visual instructions leak into spoken narrationText or hook
  assert.ok(generated.visualInstructions?.includes('Drone shot of Roman harbor ruins'));
  assert.ok(!generated.narrationText.includes('Drone shot'));
  assert.ok(!generated.narrationText.includes('Lab microscope'));
  assert.ok(!generated.narrationText.includes(VOICEOVER_SCRIPT_START));
  assert.ok(!generated.hook.includes('Visual'));
  assert.ok(generated.narrationText.includes('Stop scrolling because ancient Roman concrete still heals itself today.'));
  assert.ok(generated.fullScript.includes(VIDEO_VISUAL_INSTRUCTIONS_START));
  assert.ok(generated.fullScript.includes(VOICEOVER_SCRIPT_START));
});

test('Lexica AI, Civitai AI, Openverse, and AI Horde CDN hosts pass media SSRF guard and cartoon intent works', async () => {
  assert.doesNotThrow(() =>
    assertSafeExternalUrl('https://image.lexica.art/md/0482ee68-0368-4eca-8846-5930db866b33', 'media')
  );
  assert.doesNotThrow(() =>
    assertSafeExternalUrl(
      'https://image.civitai.com/xG1nkqKTMzGDvpLrqFT7WA/12345678/width=1080/sample.jpeg',
      'media'
    )
  );
  assert.doesNotThrow(() =>
    assertSafeExternalUrl('https://assets.aihorde.net/temporary/sample.webp', 'media')
  );
  assert.doesNotThrow(() =>
    assertSafeExternalUrl('https://stablehorde.net/temporary/12345.webp', 'media')
  );

  assert.equal(isCartoonOrStylizedIntent({ niche: 'Cartoon', contentStyle: 'documentary' }), true);
  assert.equal(isCartoonOrStylizedIntent({ niche: 'Finance', contentStyle: 'news_brief' }), false);
  assert.equal(
    buildAiVisualSearchQuery('clever fox', 'clever fox in forest', true),
    'clever fox cartoon illustration'
  );

  const originalFetch = globalThis.fetch;
  try {
    globalThis.fetch = (async (input: string | URL) => {
      const u = String(input);
      if (u.startsWith('https://lexica.art/api/v1/search')) {
        return new Response(
          JSON.stringify({
            images: [
              {
                id: 'lex-1',
                gallery: 'https://lexica.art?q=lex-1',
                src: 'https://image.lexica.art/md/lex-1',
                prompt: 'cute cartoon fox in forest',
                width: 768,
                height: 1024,
                nsfw: false,
              },
              {
                id: 'lex-nsfw',
                src: 'https://image.lexica.art/md/lex-nsfw',
                width: 768,
                height: 1024,
                nsfw: true,
              },
            ],
          }),
          { status: 200 }
        );
      }
      if (u.startsWith('https://civitai.com/api/v1/models')) {
        return new Response(
          JSON.stringify({
            items: [
              {
                id: 901,
                name: 'Pixar Cartoon 3D',
                nsfw: false,
                tags: ['cartoon', '3d', 'animation'],
                modelVersions: [
                  {
                    images: [
                      {
                        id: 4001,
                        url: 'https://image.civitai.com/xG1/abc/width=450/fox.jpeg',
                        type: 'image',
                        width: 1024,
                        height: 1024,
                        nsfwLevel: 1,
                      },
                    ],
                  },
                ],
              },
            ],
          }),
          { status: 200 }
        );
      }
      return new Response('{}', { status: 404 });
    }) as typeof fetch;

    const lexicaResults = await searchLexicaImages('cartoon fox');
    assert.equal(lexicaResults.length, 1);
    assert.equal(lexicaResults[0].provider, 'ai_generated');
    assert.equal(lexicaResults[0].externalId, 'lexica-lex-1');

    const civitaiResults = await searchCivitaiImages('cartoon');
    assert.equal(civitaiResults.length, 1);
    assert.equal(civitaiResults[0].provider, 'ai_generated');
    assert.ok(civitaiResults[0].downloadUrl.includes('/width=1080/'));
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test('Global Whisper DP alignment locks ASS & SRT captions to real voiceover timing even under severe pace skew', () => {
  // Simulate severe 8+ second pacing skew:
  // Scene 1 has 10 words spoken rapidly in 0.2s - 2.0s; Scene 2 starts at 2.3s; Scene 3 starts at 11.5s
  const clips = [
    {
      sceneNumber: 1,
      localMediaPath: '/tmp/1.jpg',
      mediaType: 'image' as const,
      durationSec: 12,
      subtitleText: 'One fast opening sentence spoken super quickly in two seconds',
      transition: 'punch',
    },
    {
      sceneNumber: 2,
      localMediaPath: '/tmp/2.jpg',
      mediaType: 'image' as const,
      durationSec: 4,
      subtitleText: 'Slow dramatic pause arrives here',
      transition: 'flash',
    },
  ];

  const whisperWords = [
    { word: 'One', startSec: 0.2, endSec: 0.35 },
    { word: 'fast', startSec: 0.36, endSec: 0.55 },
    { word: 'opening', startSec: 0.56, endSec: 0.8 },
    { word: 'sentence', startSec: 0.82, endSec: 1.05 },
    { word: 'spoken', startSec: 1.06, endSec: 1.25 },
    { word: 'super', startSec: 1.26, endSec: 1.45 },
    { word: 'quickly', startSec: 1.46, endSec: 1.65 },
    { word: 'in', startSec: 1.66, endSec: 1.75 },
    { word: 'two', startSec: 1.76, endSec: 1.88 },
    { word: 'seconds', startSec: 1.9, endSec: 2.1 },
    // Huge shift: proportional estimate would put "Slow" around ~10.0s, but Whisper puts it at 2.4s!
    { word: 'Slow', startSec: 2.4, endSec: 4.5 },
    { word: 'dramatic', startSec: 4.6, endSec: 7.2 },
    { word: 'pause', startSec: 7.3, endSec: 10.5 },
    { word: 'arrives', startSec: 10.6, endSec: 12.2 },
    { word: 'here', startSec: 12.3, endSec: 14.0 },
  ];

  const aligned = alignFullScriptWordsGlobally({
    scriptWords: clips.flatMap((c) => c.subtitleText.split(/\s+/)),
    totalDurationSec: 14.5,
    whisperWords,
  });
  // "Slow" is index 10 and MUST start right at 2.4s (never ~10s!)
  assert.equal(aligned[10].word, 'Slow');
  assert.ok(Math.abs(aligned[10].startSec - 2.4) < 0.05);

  const ass = buildSynchronizedAss(
    clips,
    720,
    1280,
    {
      enabled: true,
      burnIn: true,
      preset: 'mrbeast',
      fontSize: 44,
      primaryColor: '#FFFFFF',
      outlineColor: '#000000',
      position: 'bottom_safe',
    },
    { totalDurationSec: 14.5, whisperWords }
  );
  // First caption of Scene 2 ("SLOW DRAMATIC PAUSE") must appear right at 0:00:02.40!
  assert.ok(ass.includes('Dialogue: 0,0:00:02.40,'));

  const srt = buildSynchronizedSrt(clips, { totalDurationSec: 14.5, whisperWords });
  assert.ok(srt.includes('00:00:02,400 -->'));
});

test('FFmpeg silencedetect interval parser and narration coverage reconciler prevent drift without Whisper', () => {
  const sampleStderr = [
    '[silencedetect @ 0x1] silence_start: 0',
    '[silencedetect @ 0x1] silence_end: 0.80 | silence_duration: 0.80',
    '[silencedetect @ 0x1] silence_start: 4.20',
    '[silencedetect @ 0x1] silence_end: 5.10 | silence_duration: 0.90',
    '[silencedetect @ 0x1] silence_start: 9.00',
    '[silencedetect @ 0x1] silence_end: 10.00 | silence_duration: 1.00',
  ].join('\n');

  const intervals = parseSilenceDetectIntervals(sampleStderr, 10.0);
  assert.equal(intervals.length, 2);
  assert.ok(Math.abs(intervals[0].startSec - 0.8) < 0.01);
  assert.ok(Math.abs(intervals[0].endSec - 4.2) < 0.01);
  assert.ok(Math.abs(intervals[1].startSec - 5.1) < 0.01);
  assert.ok(Math.abs(intervals[1].endSec - 9.0) < 0.01);

  const distributed = distributeWordsAcrossSpeechIntervals(
    ['First', 'burst', 'second', 'burst'],
    intervals
  );
  assert.ok(distributed[0].startSec >= 0.8);
  assert.ok(distributed[3].endSec <= 9.01);

  // Reconciler restores spoken words when a scene is missing subtitle text
  const reconciled = reconcileClipsSubtitleCoverage(
    [
      {
        sceneNumber: 1,
        localMediaPath: '/tmp/1.jpg',
        mediaType: 'image',
        durationSec: 3,
        subtitleText: 'One',
        transition: 'cut',
      },
      {
        sceneNumber: 2,
        localMediaPath: '/tmp/2.jpg',
        mediaType: 'image',
        durationSec: 3,
        subtitleText: '',
        transition: 'cut',
      },
    ],
    'One two three four five six'
  );
  assert.ok(reconciled[1].subtitleText.includes('six'));
});

test('renderVideoWithFfmpeg succeeds end-to-end with ducked BGM, hook boom, and multi-cut whoosh asplit mix', async () => {
  const workDir = await fs.mkdtemp(path.join(os.tmpdir(), 'autotube_fftest_'));
  try {
    const imgPath = path.join(workDir, 'img.jpg');
    const narPath = path.join(workDir, 'nar.wav');
    await execFileAsync('ffmpeg', [
      '-y',
      '-f',
      'lavfi',
      '-i',
      'color=c=navy:s=360x640:d=1',
      '-frames:v',
      '1',
      imgPath,
    ]);
    await execFileAsync('ffmpeg', [
      '-y',
      '-f',
      'lavfi',
      '-i',
      'sine=frequency=330:duration=6',
      '-ac',
      '1',
      '-ar',
      '24000',
      narPath,
    ]);

    const bgmPath = await generateProceduralBgmTrack({
      workDir,
      mood: 'cinematic',
      durationSec: 12,
    });
    const sfx = await generateTransitionSfxAssets(workDir);

    const out = await renderVideoWithFfmpeg({
      workDir,
      clips: [
        {
          sceneNumber: 1,
          localMediaPath: imgPath,
          mediaType: 'image',
          durationSec: 2,
          subtitleText: 'First cartoon scene hook',
          transition: 'punch',
        },
        {
          sceneNumber: 2,
          localMediaPath: imgPath,
          mediaType: 'image',
          durationSec: 2,
          subtitleText: 'Second cartoon scene twist',
          transition: 'flash',
        },
        {
          sceneNumber: 3,
          localMediaPath: imgPath,
          mediaType: 'image',
          durationSec: 2,
          subtitleText: 'Third cartoon scene finale',
          transition: 'cut',
        },
      ],
      narrationAudioPath: narPath,
      totalNarrationDurationSec: 6,
      format: '9:16',
      qualityPreset: '720p',
      subtitleStyle: {
        enabled: true,
        burnIn: true,
        preset: 'mrbeast',
        fontSize: 44,
        primaryColor: '#FFFFFF',
        outlineColor: '#000000',
        position: 'bottom_safe',
      },
      editingPace: 'viral_fast',
      colorGrade: 'vibrant',
      hookBannerText: 'Auto Cartoon Video',
      backgroundMusicPath: bgmPath,
      duckingEnabled: true,
      sfxEnabled: true,
      hookBoomPath: sfx.hookBoomPath,
      whooshPath: sfx.whooshPath,
    });

    assert.ok(out.fileSizeBytes > 10_000);
    assert.ok(out.durationSec >= 5.5 && out.durationSec <= 6.5);
  } finally {
    await fs.rm(workDir, { recursive: true, force: true });
  }
});

test('Zero-overlap HD portrait stock clips are strictly rejected while stemmed literal subject matches score high', () => {
  const genericFiller: MediaCandidate = {
    provider: 'pexels',
    externalId: 'pexels-dust-999',
    mediaType: 'video',
    originalUrl: 'https://pexels.com/video/dark-dust-particles-background',
    downloadUrl: 'https://videos.pexels.com/dust.mp4',
    width: 1080,
    height: 1920,
    durationSec: 8,
    titleOrTags: 'dark man walking stairs abstract dust particles slow motion',
    authorName: 'Stock',
    licenseMetadata: {},
  };

  const literalMatch: MediaCandidate = {
    provider: 'wikimedia',
    externalId: 'wiki-chip-101',
    mediaType: 'image',
    originalUrl: 'https://commons.wikimedia.org/wiki/File:Nvidia_silicon_wafer.jpg',
    downloadUrl: 'https://upload.wikimedia.org/nvidia_chip.jpg',
    width: 1080,
    height: 1920,
    durationSec: 0,
    titleOrTags: 'nvidia microchip silicon wafers processor semiconductor factory',
    authorName: 'Wikimedia',
    licenseMetadata: {},
  };

  const fillerScore = scoreMediaCandidate(genericFiller, {
    keywords: ['nvidia microchips', 'silicon wafer'],
    visualDescription: 'Close-up of Nvidia microchips on silicon wafer',
    narration: 'Nvidia builds powerful AI microchips on silicon wafers',
    targetDurationSec: 4,
    format: '9:16',
    preferredType: 'video',
    alreadyUsed: false,
  });

  const literalScore = scoreMediaCandidate(literalMatch, {
    keywords: ['nvidia microchips', 'silicon wafer'],
    visualDescription: 'Close-up of Nvidia microchips on silicon wafer',
    narration: 'Nvidia builds powerful AI microchips on silicon wafers',
    targetDurationSec: 4,
    format: '9:16',
    preferredType: 'image',
    alreadyUsed: false,
  });

  // Zero-overlap filler must NEVER exceed the 0.12 semantic gate even when 1080x1920 8s portrait video!
  assert.ok(fillerScore <= 0.12, `Expected fillerScore <= 0.12, got ${fillerScore}`);
  // Stemmed match ("microchips" <-> "microchip", "wafers" <-> "wafer") must score > 0.85
  assert.ok(literalScore > 0.85, `Expected literalScore > 0.85, got ${literalScore}`);
});

test('Batch AI visual verifier picks literal narration match and emits rescue query/prompt when candidates mismatch', async () => {
  const mockAi: AIProviderClient = {
    name: 'gemini',
    async generateJson<T>() {
      return {
        decisions: [
          {
            sceneNumber: 1,
            selectedIdx: 1,
            confidence: 92,
          },
          {
            sceneNumber: 2,
            selectedIdx: null,
            confidence: 18,
            refinedQuery: 'credit rating downgrade red chart',
            imagePrompt: 'Financial analyst screen showing red credit rating downgrade chart on dark trading floor',
          },
        ],
      } as T;
    },
  };

  const decisions = await verifySceneVisualMatchesWithAI(mockAi, {
    topic: 'Clever Fox & Market Risk',
    niche: 'story',
    isCartoon: true,
    scenes: [
      {
        sceneNumber: 1,
        narration: 'Ek chalaak lomdi ghane jungle mein daud rahi thi',
        visualDescription: 'Clever red fox running through dense forest',
        primaryKeyword: 'red fox forest',
        candidates: [
          { idx: 0, mediaType: 'video', provider: 'pexels', description: 'fox news television studio anchor desk', lexicalScore: 0.55 },
          { idx: 1, mediaType: 'image', provider: 'Lexica AI', description: 'cute 3d cartoon red fox running through green forest', lexicalScore: 0.82 },
        ],
      },
      {
        sceneNumber: 2,
        narration: 'Credit rating girne ka khatra badh raha hai',
        visualDescription: 'Red financial chart falling credit rating warning',
        primaryKeyword: 'credit rating fall',
        candidates: [
          { idx: 0, mediaType: 'video', provider: 'pexels', description: 'man walking up empty office stairs', lexicalScore: 0.2 },
        ],
      },
    ],
  });

  assert.equal(decisions.get(1)?.selectedIdx, 1);
  assert.equal(decisions.get(1)?.confidence, 92);
  assert.equal(decisions.get(2)?.selectedIdx, null);
  assert.equal(decisions.get(2)?.refinedQuery, 'credit rating downgrade red chart');
  assert.ok(decisions.get(2)?.imagePrompt?.includes('credit rating downgrade'));
});

test('buildUnifiedAlignedTimeline locks visual cut boundaries strictly to spoken word timestamps with zero rescaling drift', () => {
  const clips = [
    {
      sceneNumber: 1,
      localMediaPath: '/tmp/s1.jpg',
      mediaType: 'image' as const,
      durationSec: 4,
      subtitleText: 'Alpha beta',
      transition: 'punch',
    },
    {
      sceneNumber: 2,
      localMediaPath: '/tmp/s2.jpg',
      mediaType: 'image' as const,
      durationSec: 4,
      subtitleText: 'Gamma delta epsilon',
      transition: 'cut',
    },
    {
      sceneNumber: 3,
      localMediaPath: '/tmp/s3.jpg',
      mediaType: 'image' as const,
      durationSec: 4,
      subtitleText: 'Zeta eta',
      transition: 'flash',
    },
  ];

  const whisperWords = [
    { word: 'Alpha', startSec: 0.1, endSec: 0.6 },
    { word: 'beta', startSec: 0.65, endSec: 1.2 },
    // Scene 2 spoken start is strictly 1.50s
    { word: 'Gamma', startSec: 1.5, endSec: 3.0 },
    { word: 'delta', startSec: 3.1, endSec: 5.0 },
    { word: 'epsilon', startSec: 5.1, endSec: 7.4 },
    // Scene 3 spoken start is strictly 7.80s
    { word: 'Zeta', startSec: 7.8, endSec: 9.0 },
    { word: 'eta', startSec: 9.1, endSec: 10.0 },
  ];

  const unified = buildUnifiedAlignedTimeline(clips, 10.0, { whisperWords });
  assert.equal(unified.hasRealAudioSync, true);

  const cut2Start = unified.clips[0].durationSec;
  const cut3Start = unified.clips[0].durationSec + unified.clips[1].durationSec;
  const totalDur = unified.clips.reduce((acc, c) => acc + c.durationSec, 0);

  assert.ok(Math.abs(cut2Start - 1.5) < 0.001, `Scene 2 cut must be exact 1.50s, got ${cut2Start}`);
  assert.ok(Math.abs(cut3Start - 7.8) < 0.001, `Scene 3 cut must be exact 7.80s, got ${cut3Start}`);
  assert.ok(Math.abs(totalDur - 10.0) < 0.001, `Total duration must equal 10.0s, got ${totalDur}`);
});

test('enforceMicroBeatScenePacing splits sluggish long scenes into rapid 1-2s micro-beats preserving every spoken word', () => {
  const input = [
    {
      sceneNumber: 1,
      narration:
        'Nvidia built an empire on AI chips, but one reckless pricing gamble pushed their credit outlook to the brink, and Wall Street froze overnight.',
      estimatedDuration: 9.0,
      visualDescription: 'Nvidia silicon wafer and red Wall Street stock ticker',
      primaryKeyword: 'nvidia microchip wafer',
      alternativeKeywords: ['wall street red ticker', 'corporate skyscraper night'],
      mediaTypePreference: 'video' as const,
      transition: 'punch',
      subtitleText:
        'Nvidia built an empire on AI chips, but one reckless pricing gamble pushed their credit outlook to the brink, and Wall Street froze overnight.',
    },
  ];

  const beats = enforceMicroBeatScenePacing(input, 'viral_fast');
  assert.ok(beats.length >= 3, `Expected >= 3 micro-beats, got ${beats.length}`);
  for (const beat of beats) {
    const wc = beat.narration.split(/\s+/).filter(Boolean).length;
    assert.ok(wc <= 10, `Expected <= 10 words per viral_fast micro-beat, got ${wc}: "${beat.narration}"`);
  }
  const joined = beats.map((b) => b.narration).join(' ');
  assert.equal(joined, input[0].narration);
});

test('resolvePipelineScriptFromCustomInput keeps pasted user script verbatim while stripping accidental stage tags', () => {
  const raw = '[Visual: Rocket launching] Is 1 second mein duniya ka sabse tez computer chal pada. [Zoom in] Ab har second history badal rahi hai!';
  const resolved = resolvePipelineScriptFromCustomInput(raw, 'Fastest Computer');
  assert.equal(
    resolved.narrationText,
    'Is 1 second mein duniya ka sabse tez computer chal pada. Ab har second history badal rahi hai!'
  );
  assert.ok(!resolved.narrationText.includes('Rocket launching'));
  assert.ok(!resolved.narrationText.includes('Zoom in'));
  assert.ok(resolved.wordCount >= 15);
});

test('renderVideoWithFfmpeg succeeds in low-memory RENDER mode across 7 cuts with pre-mixed SFX and ducked BGM', async () => {
  const prevRender = process.env.RENDER;
  process.env.RENDER = 'true';
  const workDir = await fs.mkdtemp(path.join(os.tmpdir(), 'autotube_lowmem_'));
  try {
    const imgPath = path.join(workDir, 'img.jpg');
    const narPath = path.join(workDir, 'nar.wav');
    await execFileAsync('ffmpeg', [
      '-y',
      '-f',
      'lavfi',
      '-i',
      'color=c=navy:s=360x640:d=1',
      '-frames:v',
      '1',
      imgPath,
    ]);
    await execFileAsync('ffmpeg', [
      '-y',
      '-f',
      'lavfi',
      '-i',
      'sine=frequency=330:duration=12',
      '-ac',
      '1',
      '-ar',
      '24000',
      narPath,
    ]);

    const bgmPath = await generateProceduralBgmTrack({
      workDir,
      mood: 'tech',
      durationSec: 12,
    });
    const sfx = await generateTransitionSfxAssets(workDir);

    const clips = Array.from({ length: 7 }, (_, i) => ({
      sceneNumber: i + 1,
      localMediaPath: imgPath,
      mediaType: 'image' as const,
      durationSec: 1.7,
      subtitleText: `Micro beat number ${i + 1} spoken words`,
      transition: i % 2 === 0 ? 'punch' : 'flash',
    }));

    const out = await renderVideoWithFfmpeg({
      workDir,
      clips,
      narrationAudioPath: narPath,
      totalNarrationDurationSec: 12,
      format: '9:16',
      qualityPreset: '1080p',
      subtitleStyle: {
        enabled: true,
        burnIn: true,
        preset: 'mrbeast',
        fontSize: 44,
        primaryColor: '#FFFFFF',
        outlineColor: '#000000',
        position: 'bottom_safe',
      },
      editingPace: 'viral_fast',
      colorGrade: 'vibrant',
      hookBannerText: 'Auto Cartoon Video',
      backgroundMusicPath: bgmPath,
      duckingEnabled: true,
      sfxEnabled: true,
      hookBoomPath: sfx.hookBoomPath,
      whooshPath: sfx.whooshPath,
    });

    assert.ok(out.fileSizeBytes > 10_000);
    assert.ok(out.durationSec >= 11.4 && out.durationSec <= 12.6);
  } finally {
    if (prevRender === undefined) {
      delete process.env.RENDER;
    } else {
      process.env.RENDER = prevRender;
    }
    await fs.rm(workDir, { recursive: true, force: true });
  }
});

test('resolveSceneTransitionStyle varies transitions cleanly across consecutive cuts and renders mixed image+video clips with zero duration drift', async () => {
  const hints = ['punch', 'slide', 'slide', 'zoom', 'flash', 'cut', 'fade'];
  const resolved: string[] = [];
  let prev: ReturnType<typeof resolveSceneTransitionStyle> | null = null;
  for (let i = 0; i < hints.length; i++) {
    const next = resolveSceneTransitionStyle(hints[i], i, 'viral_fast', prev);
    if (prev) {
      assert.notEqual(next, prev, `Consecutive scene ${i} repeated transition ${next}`);
    }
    resolved.push(next);
    prev = next;
  }
  assert.ok(new Set(resolved).size >= 5, `Expected >= 5 distinct transitions, got ${resolved.join(',')}`);

  const workDir = await fs.mkdtemp(path.join(os.tmpdir(), 'autotube_trans_'));
  try {
    const imgPath = path.join(workDir, 'img.jpg');
    const vidPath = path.join(workDir, 'vid.mp4');
    const narPath = path.join(workDir, 'nar.wav');
    await execFileAsync('ffmpeg', [
      '-y', '-f', 'lavfi', '-i', 'testsrc2=size=360x640:duration=1', '-frames:v', '1', imgPath,
    ]);
    await execFileAsync('ffmpeg', [
      '-y', '-f', 'lavfi', '-i', 'testsrc2=size=360x640:duration=2:rate=30', '-c:v', 'libx264', '-preset', 'ultrafast', '-an', vidPath,
    ]);
    await execFileAsync('ffmpeg', [
      '-y', '-f', 'lavfi', '-i', 'sine=frequency=330:duration=8', '-ac', '1', '-ar', '24000', narPath,
    ]);

    const out = await renderVideoWithFfmpeg({
      workDir,
      clips: [
        { sceneNumber: 1, localMediaPath: imgPath, mediaType: 'image', durationSec: 1.6, subtitleText: 'Hook beat one', transition: 'punch' },
        { sceneNumber: 2, localMediaPath: vidPath, mediaType: 'video', durationSec: 1.6, subtitleText: 'Whip slide left', transition: 'slide_left' },
        { sceneNumber: 3, localMediaPath: imgPath, mediaType: 'image', durationSec: 1.6, subtitleText: 'Whip slide right', transition: 'slide_right' },
        { sceneNumber: 4, localMediaPath: vidPath, mediaType: 'video', durationSec: 1.6, subtitleText: 'Vertical rise up', transition: 'slide_up' },
        { sceneNumber: 5, localMediaPath: vidPath, mediaType: 'video', durationSec: 1.6, subtitleText: 'Camera flash finale', transition: 'flash' },
      ],
      narrationAudioPath: narPath,
      totalNarrationDurationSec: 8,
      format: '9:16',
      qualityPreset: '720p',
      subtitleStyle: {
        enabled: true,
        burnIn: true,
        preset: 'mrbeast',
        fontSize: 44,
        primaryColor: '#FFFFFF',
        outlineColor: '#000000',
        position: 'bottom_safe',
      },
      editingPace: 'viral_fast',
      colorGrade: 'vibrant',
    });

    assert.ok(out.fileSizeBytes > 10_000);
    assert.ok(out.durationSec >= 7.6 && out.durationSec <= 8.4, `Expected ~8.0s, got ${out.durationSec}`);
  } finally {
    await fs.rm(workDir, { recursive: true, force: true });
  }
});

test('resolveRenderEncodingProfile optimizes 5-10m Render videos against timeouts & 50MB cap and single-pass ASS burns subtitles on later scenes', async () => {
  const shortProfile = resolveRenderEncodingProfile({ targetTotalSec: 60, lowMem: true });
  assert.equal(shortProfile.fps, 30);
  assert.equal(shortProfile.x264Preset, 'superfast');
  assert.equal(shortProfile.maxRateArgs.length, 0);

  const longProfile = resolveRenderEncodingProfile({ targetTotalSec: 300, lowMem: true });
  assert.equal(longProfile.fps, 24);
  assert.equal(longProfile.x264Preset, 'ultrafast');
  assert.equal(longProfile.crf, '25');
  assert.ok(longProfile.maxRateArgs.includes('-maxrate'), 'Expected bitrate cap on long lowMem render');
  assert.ok(longProfile.timeoutMs >= 25 * 60 * 1000, `Expected >=25m timeout for 5m video, got ${longProfile.timeoutMs}`);

  // Verify single-pass ASS subtitle burn-in visibly renders white/yellow caption pixels on Scene 2 (t=3.0s)
  const workDir = await fs.mkdtemp(path.join(os.tmpdir(), 'autotube_1pass_ass_'));
  try {
    const imgPath = path.join(workDir, 'dark.jpg');
    const narPath = path.join(workDir, 'nar.wav');
    await execFileAsync('ffmpeg', [
      '-y', '-f', 'lavfi', '-i', 'color=c=0x080814:s=360x640:d=1', '-frames:v', '1', imgPath,
    ]);
    await execFileAsync('ffmpeg', [
      '-y', '-f', 'lavfi', '-i', 'sine=frequency=300:duration=4', '-ac', '1', '-ar', '24000', narPath,
    ]);

    const out = await renderVideoWithFfmpeg({
      workDir,
      clips: [
        { sceneNumber: 1, localMediaPath: imgPath, mediaType: 'image', durationSec: 2, subtitleText: 'Scene one alpha', transition: 'punch' },
        { sceneNumber: 2, localMediaPath: imgPath, mediaType: 'image', durationSec: 2, subtitleText: 'SCENE TWO BRIGHT SUBTITLE', transition: 'slide_left' },
      ],
      narrationAudioPath: narPath,
      totalNarrationDurationSec: 4,
      format: '9:16',
      qualityPreset: '720p',
      subtitleStyle: {
        enabled: true,
        burnIn: true,
        preset: 'mrbeast',
        fontSize: 44,
        primaryColor: '#FFFFFF',
        outlineColor: '#000000',
        position: 'bottom_safe',
      },
      editingPace: 'viral_fast',
      colorGrade: 'clean',
    });

    const { stdout } = await execFileAsync('ffmpeg', [
      '-y', '-ss', '3.0', '-i', out.finalVideoPath, '-frames:v', '1', '-vf', 'signalstats,metadata=print:file=-', '-f', 'null', '-',
    ]);
    const yMax = Number(stdout.match(/YMAX=(\d+)/)?.[1] || 0);
    assert.ok(yMax >= 180, `Expected bright burned subtitle pixels on Scene 2 at t=3.0s, got YMAX=${yMax}`);
  } finally {
    await fs.rm(workDir, { recursive: true, force: true });
  }
});

test('Character bible anchoring, Watermark/Subscribe CTA ASS overlays, and 3-style Thumbnail Studio variations work cleanly', async () => {
  const anchoredQuery = buildAiVisualSearchQuery(
    'exploring glowing cave',
    'Boy holding lantern in cave',
    true,
    'Pixar-style curious 8-year-old boy in yellow hoodie'
  );
  assert.ok(anchoredQuery.includes('Pixar-style curious 8-year-old boy'), 'Character bible must anchor AI visual query');

  const ass = buildSynchronizedAss(
    [{ sceneNumber: 1, localMediaPath: 'a.mp4', mediaType: 'video', durationSec: 8, subtitleText: 'Hello world from AutoTube', transition: 'cut' }],
    720,
    1280,
    {
      enabled: false,
      burnIn: true,
      preset: 'mrbeast',
      fontSize: 44,
      primaryColor: '#FFFFFF',
      outlineColor: '#000000',
      position: 'bottom_safe',
    },
    {
      watermarkEnabled: true,
      watermarkText: '@AutoTubePro',
      watermarkPosition: 'top_left',
      outroBrandingEnabled: true,
      outroBrandingText: 'Made by Yashora Reel Generator',
      subscribeCtaEnabled: true,
    }
  );
  assert.ok(ass.includes('Style: WatermarkBg'), 'ASS must declare WatermarkBg style');
  assert.ok(ass.includes('Style: Watermark'), 'ASS must declare Watermark style');
  assert.ok(ass.includes('Style: OutroBg'), 'ASS must declare OutroBg style');
  assert.ok(ass.includes('Style: OutroTitle'), 'ASS must declare OutroTitle style');
  assert.ok(ass.includes('Style: SubscribeCta'), 'ASS must declare SubscribeCta style');
  assert.ok(ass.includes('@AutoTubePro'), 'ASS must include user watermark handle');
  assert.ok(ass.includes('MADE BY'), 'ASS must include outro kicker');
  assert.ok(ass.includes('Yashora Reel Generator'), 'ASS must include Yashora Reel Generator outro title');
  assert.ok(ass.includes('LIKE & SUBSCRIBE'), 'ASS must emit Subscribe CTA end-card');

  const workDir = await fs.mkdtemp(path.join(os.tmpdir(), 'autotube-thumb-studio-'));
  try {
    const execFileAsync = promisify(execFile);
    const sampleVid = path.join(workDir, 'sample.mp4');
    await execFileAsync('ffmpeg', [
      '-y', '-f', 'lavfi', '-i', 'testsrc=size=1280x720:rate=15:duration=6',
      '-c:v', 'libx264', '-pix_fmt', 'yuv420p', sampleVid,
    ]);
    const variations = await generateThumbnailVariationsFromVideo({
      workDir,
      videoPath: sampleVid,
      headlineText: 'THIS CHANGES EVERYTHING',
      durationSec: 6,
    });
    assert.equal(variations.length, 3);
    assert.deepEqual(
      variations.map((v) => v.styleId),
      ['viral_yellow', 'crimson_alert', 'cyber_cyan']
    );
    for (const v of variations) {
      const stat = await fs.stat(v.localPath);
      assert.ok(stat.size > 4000, `Thumbnail ${v.styleId} should be a valid non-empty JPEG`);
    }
  } finally {
    await fs.rm(workDir, { recursive: true, force: true });
  }
});

test('Yashora Reel Generator PNG logo generator and 4-corner watermark + ending outro layout work cleanly', async () => {
  const { generateYashoraLogoPngBuffer, computeBrandWatermarkLayout } = await import(
    '../src/services/brandWatermarkGenerator.js'
  );
  const png = generateYashoraLogoPngBuffer(96, 0.92);
  assert.ok(png.length > 1500, 'Generated Yashora logo PNG should be non-trivial');
  assert.deepEqual(
    [png[0], png[1], png[2], png[3], png[4], png[5], png[6], png[7]],
    [137, 80, 78, 71, 13, 10, 26, 10],
    'PNG signature must be valid'
  );
  assert.equal(png.readUInt32BE(16), 96, 'PNG width must match requested size');
  assert.equal(png.readUInt32BE(20), 96, 'PNG height must match requested size');

  const topLeft = computeBrandWatermarkLayout(720, 1280, 12, {
    watermarkEnabled: true,
    watermarkText: 'Yashora Reel Generator',
    watermarkPosition: 'top_left',
    watermarkOpacity: 0.9,
    watermarkSize: 'medium',
    outroBrandingEnabled: true,
    outroBrandingText: 'Made by Yashora Reel Generator',
  });
  const bottomRight = computeBrandWatermarkLayout(720, 1280, 12, {
    watermarkEnabled: true,
    watermarkText: 'Yashora Reel Generator',
    watermarkPosition: 'bottom_right',
    watermarkOpacity: 0.9,
    watermarkSize: 'large',
    outroBrandingEnabled: true,
  });

  assert.ok(topLeft.cornerLayout && bottomRight.cornerLayout);
  assert.ok(topLeft.cornerLayout.pillX < bottomRight.cornerLayout.pillX);
  assert.ok(topLeft.cornerLayout.pillY < bottomRight.cornerLayout.pillY);
  assert.ok(bottomRight.cornerLayout.logoSize > topLeft.cornerLayout.logoSize);
  assert.ok(topLeft.outroLayout);
  assert.equal(topLeft.outroLayout.kickerText, 'MADE BY');
  assert.equal(topLeft.outroLayout.mainText, 'Yashora Reel Generator');
});

test('Long 1000-word (5-10 min) scripts chunk into full verbatim scenes with no 13-clip cap, no broken noun phrases, batched AI verification, and chunked TTS', async () => {
  // 1. Verify noun phrases like "Imagine driving a school bus while a massive wildfire..." are NEVER torn mid-phrase
  const trickyScript =
    'Imagine driving a school bus while a massive wildfire surrounds the highway. Thick black smoke filled the air, and flames blocked every exit road. But Kevin refused to abandon the 22 frightened children inside the bus.';
  const beats = splitScriptIntoSemanticBeats(trickyScript, 7, 10, 45);
  assert.ok(beats.length >= 3, `Expected >= 3 clean semantic beats, got ${beats.length}`);
  assert.equal(beats.join(' '), trickyScript, 'Joined beats must reproduce 100% of spoken narration verbatim');
  assert.ok(
    !beats.some((b) => /\ba school$/i.test(b) || /\ba massive$/i.test(b)),
    `Beats must never tear noun phrases mid-modifier: ${JSON.stringify(beats)}`
  );

  // 2. Verify a ~1000-word (7+ minute) script produces proportionally many scenes (far beyond 13!) across multiple LLM chunks
  const sampleParagraphs = [
    'On a quiet morning in northern California, driver Kevin McKay started his yellow school bus route through the pine forest.',
    'Suddenly a bright orange glow appeared on the distant mountain ridge as fierce winds pushed the deadly Camp Fire toward town.',
    'Roads filled with panicked commuters while glowing embers rained down onto the asphalt highway and wooden fences.',
    'Inside the crowded yellow bus, twenty-two terrified elementary school students pressed their faces against the smoky glass windows.',
    'Kevin took off his own clean shirt, soaked it with bottled drinking water, and tore strips so every child could breathe safely.',
    'Thick ash turned the afternoon sky pitch black as flames leaped directly across both lanes of the narrow evacuation route.',
    'Traffic came to a complete standstill for nearly five agonizing hours while heat radiated through the steel doors of the bus.',
    'Even after learning that his own family house had burned to the ground, Kevin kept his hands steady on the steering wheel.',
    'He guided the bus carefully around fallen power lines and burning pine trees until emergency firefighters waved them through.',
    'Every single child reunited safely with crying parents at the rescue shelter because one ordinary driver refused to give up.',
  ];
  // Repeat 5 times (~1,000+ words, ~7+ minutes of spoken voiceover)
  const longScript = Array.from({ length: 5 }, (_, i) =>
    sampleParagraphs.map((p) => p.replace('On a quiet morning', `Chapter ${i + 1}: On a quiet morning`)).join(' ')
  ).join(' ');
  const totalWordCount = longScript.split(/\s+/).filter(Boolean).length;
  assert.ok(totalWordCount >= 950, `Expected >= 950 words, got ${totalWordCount}`);

  const targets = computeScenePlanTargets(totalWordCount, 450, 'balanced');
  assert.ok(targets.maxScenes >= 60, `Expected dynamic maxScenes >= 60 for 1000-word script, got ${targets.maxScenes}`);

  const preBeats = splitScriptIntoSemanticBeats(longScript, targets.targetWordsPerBeat, targets.maxWordsPerBeat, targets.maxScenes);
  const chunks = groupBeatsIntoPlanningChunks(preBeats, 14, 210);
  assert.ok(chunks.length >= 4, `Expected >= 4 sequential planning chunks for 1000-word script, got ${chunks.length}`);
  assert.ok(chunks[1].previousContext.length > 10, 'Later chunks must receive previousStoryContext for pronoun continuity');

  let aiCalls = 0;
  const mockChunkedAi: AIProviderClient = {
    name: 'mock-gemini',
    async generateJson<T>(_sys: string, userPrompt: string): Promise<T> {
      aiCalls++;
      const parsed = JSON.parse(userPrompt) as {
        beats?: Array<{ beatNumber: number; spokenText: string }>;
        scenes?: Array<{ sceneNumber: number }>;
      };
      if (Array.isArray(parsed.beats)) {
        return {
          scenes: parsed.beats.map((b) => ({
            beatNumber: b.beatNumber,
            visualDescription: `Literal scene for beat ${b.beatNumber}: ${b.spokenText.slice(0, 60)}`,
            primaryKeyword: `wildfire school bus beat ${b.beatNumber}`,
            alternativeKeywords: [`california wildfire rescue ${b.beatNumber}`, `evacuation smoke road ${b.beatNumber}`],
            mediaTypePreference: 'video',
            transition: 'slide_left',
          })),
        } as T;
      }
      // Batch verification path
      return {
        decisions: (parsed.scenes || []).map((s) => ({
          sceneNumber: s.sceneNumber,
          selectedIdx: 0,
          confidence: 90,
        })),
      } as T;
    },
  };

  const generatedScenes = await generateSceneBreakdownWithAI(mockChunkedAi, {
    narrationText: longScript,
    topic: 'Camp Fire School Bus Hero',
    niche: 'Documentary',
    language: 'en',
    durationSeconds: 450,
    format: '16:9',
    editingPace: 'balanced',
  });

  assert.ok(
    generatedScenes.length >= 45,
    `Expected >= 45 scenes for 1000-word script (never capped at 13!), got ${generatedScenes.length}`
  );
  assert.ok(aiCalls >= 4, `Expected chunked LLM calls >= 4, got ${aiCalls}`);
  assert.equal(
    generatedScenes.map((s) => s.narration).join(' '),
    longScript,
    'Chunked scene breakdown must preserve 100% of every spoken word in exact order'
  );

  // 3. Verify batched visual verification chunks 32 scenes into 3 calls (14 + 14 + 4) instead of overflowing 1 giant call
  const callsBeforeVerify = aiCalls;
  const verifyMap = await verifySceneVisualMatchesWithAI(mockChunkedAi, {
    topic: 'Camp Fire School Bus Hero',
    niche: 'Documentary',
    isCartoon: false,
    scenes: Array.from({ length: 32 }, (_, idx) => ({
      sceneNumber: idx + 1,
      narration: `Spoken beat ${idx + 1}`,
      visualDescription: `Visual ${idx + 1}`,
      primaryKeyword: `school bus fire ${idx + 1}`,
      candidates: [{ idx: 0, mediaType: 'video', provider: 'pexels', description: 'yellow school bus wildfire', lexicalScore: 0.85 }],
    })),
  });
  assert.equal(verifyMap.size, 32, 'Every scene in a 32-scene video must receive a verification decision');
  assert.equal(aiCalls - callsBeforeVerify, 3, '32 scenes must be verified in 3 batches (14+14+4)');

  // 4. Verify TTS text chunker splits long scripts cleanly at sentence boundaries without losing a single sentence
  const ttsChunks = splitTextForTtsChunks(longScript, 1600);
  assert.ok(ttsChunks.length >= 4, `Expected >= 4 TTS chunks for long script, got ${ttsChunks.length}`);
  assert.ok(ttsChunks.every((c) => c.length <= 1600), 'Every TTS chunk must stay within the 1600-char safety budget');
  assert.equal(ttsChunks.join(' '), longScript, 'Joined TTS chunks must preserve 100% of narration');
});

test('Groq TPM governor prevents HTTP 413/429 storms and processes 500-word Hindi scripts in compact small chunks', async () => {
  // 1. Duration parsing for Groq headers and error bodies
  assert.equal(parseGroqDurationMs('12'), 12000);
  assert.equal(parseGroqDurationMs('7.66s'), 7660);
  assert.equal(parseGroqDurationMs('1m12.5s'), 72500);
  assert.equal(parseGroqDurationMs('450ms'), 450);
  assert.equal(
    parseWaitMsFromErrorBody('Rate limit reached for model qwen. Please try again in 8.42s.'),
    8420
  );
  assert.equal(isGroqDailyLimitError('Rate limit reached on tokens per day (TPD): Limit 100000'), true);
  assert.equal(isGroqDailyLimitError('Rate limit reached on tokens per minute (TPM): Limit 6000'), false);

  // 2. Dynamic max_tokens cap keeps prompt + max_tokens strictly under 6K/8K TPM (preventing HTTP 413!)
  const safeForGptOss20b = computeSafeMaxTokensForGroq('openai/gpt-oss-20b', 1800, 8192);
  assert.ok(1800 + safeForGptOss20b < 8000, `Expected 1800 + ${safeForGptOss20b} < 8000 TPM`);
  const safeForQwen = computeSafeMaxTokensForGroq('qwen/qwen3.8-27b', 1600, 4096);
  assert.ok(1600 + safeForQwen < 6000, `Expected 1600 + ${safeForQwen} < 6000 TPM`);
  assert.ok(
    estimateTokenCount('भारत के इतिहास में एक अद्भुत वैज्ञानिक खोज ने दुनिया बदल दी।') >
      estimateTokenCount('A short English sentence.'),
    'Devanagari text must receive higher conservative token estimate than short ASCII'
  );

  // 3. Per-model proactive TPM rotation and 413/429 cooldown handling
  const tracker = new GroqRateLimitTracker(0);
  const models = ['openai/gpt-oss-120b', 'meta-llama/llama-4-scout-17b-16e-instruct', 'llama-3.3-70b-versatile'];
  const now = 1_700_000_000_000;

  // Record low remaining tokens on model 0 -> governor must proactively rotate to healthy model 1!
  tracker.recordResponseHeaders(
    'gsk_test_key',
    models[0],
    new Headers({
      'x-ratelimit-limit-tokens': '8000',
      'x-ratelimit-remaining-tokens': '600',
      'x-ratelimit-reset-tokens': '14s',
    }),
    now
  );
  const picked = tracker.pickBestModel('gsk_test_key', models, 2000, new Set(), now);
  assert.ok(picked !== null);
  assert.equal(picked.model, 'meta-llama/llama-4-scout-17b-16e-instruct');
  assert.equal(picked.waitMs, 0);

  // Record 429 on model 1 and 413 on model 2 -> governor returns exact shortest cooldown wait instead of hammering!
  tracker.recordRateLimitHit(
    'gsk_test_key',
    models[1],
    429,
    new Headers({ 'retry-after': '9' }),
    'Rate limit reached on tokens per minute (TPM). Please try again in 9s.',
    now
  );
  tracker.recordRateLimitHit(
    'gsk_test_key',
    models[2],
    413,
    new Headers(),
    'Request too large for model. Limit 6000, Requested 8900',
    now
  );
  const waitingPick = tracker.pickBestModel('gsk_test_key', models, 2000, new Set(), now);
  assert.ok(waitingPick !== null);
  assert.equal(waitingPick.reason, 'cooldown_wait');
  assert.ok(waitingPick.waitMs >= 2000, `Expected cooldown wait >= 2000ms, got ${waitingPick.waitMs}`);

  // 4. Live ranking prioritizes 30K TPM Llama 4 Scout when active alongside other models
  const rankedLive = rankGroqChatModels(
    [
      { id: 'openai/gpt-oss-120b', active: true },
      { id: 'qwen/qwen3.8-27b', active: true },
      { id: 'meta-llama/llama-4-scout-17b-16e-instruct', active: true },
      { id: 'llama-3.3-70b-versatile', active: true },
    ],
    'auto'
  );
  assert.equal(rankedLive[0], 'meta-llama/llama-4-scout-17b-16e-instruct');
  assert.equal(rankedLive[1], 'llama-3.3-70b-versatile');

  // 5. 500-word Hindi script on Groq uses small <=6-beat chunks, bounded maxOutputTokens, and splits on chunk error
  const hindiParagraph =
    'एक छोटे से पहाड़ी गांव में रहने वाले आरव ने एक दिन जंगल के बीच एक पुराना चमकता हुआ नक्शा खोज निकाला। ' +
    'उस नक्शे पर एक रहस्यमयी झील और सदियों पुराने मंदिर का रास्ता साफ-साफ बना हुआ था। ' +
    'गांव के बुजुर्गों ने चेतावनी दी कि रात के समय उस घाटी में तेज बर्फीली हवा और कोहरा छा जाता है। ' +
    'लेकिन आरव ने हार नहीं मानी और अपनी टॉर्च, रस्सी और डायरी लेकर सुबह सवेरे सफर पर निकल पड़ा। ' +
    'रास्ते में टूटे हुए लकड़ी के पुल और गहरी नदी को पार करते हुए उसने हर सुराग को ध्यान से परखा। ';
  const hindi500Words = Array.from({ length: 6 }, () => hindiParagraph.trim()).join(' ').trim();
  assert.ok(hindi500Words.split(/\s+/).length >= 480, 'Test Hindi script should be ~500 words');

  const observedBeatCounts: number[] = [];
  const observedMaxTokens: number[] = [];
  let simulatedOneFailure = false;

  const mockGroqAi: AIProviderClient = {
    name: 'groq',
    async generateJson<T>(_sys: string, userPrompt: string, options?: { maxOutputTokens?: number }): Promise<T> {
      const parsed = JSON.parse(userPrompt) as {
        beats?: Array<{ beatNumber: number; spokenText: string }>;
        scenes?: Array<{ sceneNumber: number }>;
      };
      if (options?.maxOutputTokens) {
        observedMaxTokens.push(options.maxOutputTokens);
      }
      if (Array.isArray(parsed.beats)) {
        observedBeatCounts.push(parsed.beats.length);
        // Simulate one transient chunk failure on a 6-beat chunk -> must split into 3+3 micro-beats!
        if (!simulatedOneFailure && parsed.beats.length >= 4) {
          simulatedOneFailure = true;
          throw new Error('Simulated transient Groq chunk error');
        }
        return {
          scenes: parsed.beats.map((b) => ({
            beatNumber: b.beatNumber,
            visualDescription: `Mountain boy exploring ancient glowing map beat ${b.beatNumber}`,
            primaryKeyword: `mountain explorer map ${b.beatNumber}`,
            alternativeKeywords: [`forest trail lantern ${b.beatNumber}`, `ancient stone temple ${b.beatNumber}`],
            mediaTypePreference: 'video',
            transition: 'slide_left',
          })),
        } as T;
      }
      return {
        decisions: (parsed.scenes || []).map((s) => ({
          sceneNumber: s.sceneNumber,
          selectedIdx: 0,
          confidence: 88,
        })),
      } as T;
    },
  };

  const groqScenes = await generateSceneBreakdownWithAI(mockGroqAi, {
    narrationText: hindi500Words,
    topic: 'रहस्यमयी नक्शे की खोज',
    niche: 'Storytelling',
    language: 'hi',
    durationSeconds: 220,
    format: '9:16',
    editingPace: 'balanced',
  });

  assert.ok(groqScenes.length >= 25, `Expected >= 25 scenes for 500-word Hindi script, got ${groqScenes.length}`);
  assert.ok(
    observedBeatCounts.every((c) => c <= 6),
    `Every Groq scene chunk must have <= 6 beats to stay safely under 6K TPM, got ${JSON.stringify(observedBeatCounts)}`
  );
  assert.ok(
    observedBeatCounts.some((c) => c <= 3),
    'Transient chunk failure must automatically halve the chunk into <=3-beat micro-chunks'
  );
  assert.ok(
    observedMaxTokens.every((t) => t <= 1800),
    `Groq scene chunks must cap maxOutputTokens <= 1800 (never 8192!), got ${JSON.stringify(observedMaxTokens)}`
  );
  assert.equal(groqScenes.map((s) => s.narration).join(' '), hindi500Words);

  // Verify visual verification on Groq uses small 6-scene batches (18 scenes -> 3 batches of 6)
  let groqVerifyBatches = 0;
  const verifyDecisions = await verifySceneVisualMatchesWithAI(mockGroqAi, {
    topic: 'रहस्यमयी नक्शे की खोज',
    niche: 'Storytelling',
    isCartoon: false,
    scenes: groqScenes.slice(0, 18).map((s) => ({
      sceneNumber: s.sceneNumber,
      narration: s.narration,
      visualDescription: s.visualDescription,
      primaryKeyword: s.primaryKeyword,
      candidates: [{ idx: 0, mediaType: 'video', provider: 'pexels', description: 'mountain forest trail', lexicalScore: 0.8 }],
    })),
    onBatchProgress: () => {
      groqVerifyBatches++;
    },
  });
  assert.equal(verifyDecisions.size, 18);
  assert.equal(groqVerifyBatches, 3, '18 scenes on Groq must be verified in 3 compact batches of 6');
});

test('Truncated or collapsed Whisper timestamps and quiet silencedetect tails NEVER crush early scenes or freeze the final clip', () => {
  // Build a realistic 24-scene, 180-second Hindi script
  const scenes = Array.from({ length: 24 }, (_, idx) => ({
    sceneNumber: idx + 1,
    localMediaPath: `/tmp/clip_${idx + 1}.mp4`,
    mediaType: (idx % 2 === 0 ? 'image' : 'video') as 'image' | 'video',
    durationSec: 7.5,
    subtitleText: `दृश्य ${idx + 1} में यात्री पहाड़ की चोटी पर नया रहस्य खोजता है और आगे बढ़ता है`,
    transition: 'slide_left',
  }));

  // Case 1: Groq Whisper stops transcribing at 26s out of a 180s voiceover
  const truncatedWhisper = Array.from({ length: 80 }, (_, i) => ({
    word: `word${i}`,
    startSec: i * 0.3,
    endSec: i * 0.3 + 0.25,
  }));
  assert.equal(
    isWhisperWordCoverageValid(truncatedWhisper, 180),
    false,
    'Whisper covering only 24s of a 180s narration must be rejected'
  );

  const timelineFromTruncated = buildUnifiedAlignedTimeline(scenes, 180, {
    whisperWords: truncatedWhisper,
  });
  const lastDur1 = timelineFromTruncated.clips[scenes.length - 1].durationSec;
  const totalDur1 = timelineFromTruncated.clips.reduce((acc, c) => acc + c.durationSec, 0);
  assert.ok(Math.abs(totalDur1 - 180) < 0.2, `Total duration must equal 180s, got ${totalDur1}`);
  assert.ok(
    lastDur1 < 18,
    `Last scene must NOT freeze/absorb remaining time (expected <18s, got ${lastDur1.toFixed(1)}s)`
  );
  assert.ok(
    timelineFromTruncated.clips.every((c) => c.durationSec >= 4 && c.durationSec <= 12),
    'Every equal-length scene must play smoothly scene-by-scene across the 180s voiceover'
  );

  // Case 2: Degenerate Whisper timestamps where all words report startSec=0
  const collapsedWhisper = Array.from({ length: 120 }, (_, i) => ({
    word: `token${i}`,
    startSec: 0,
    endSec: 0.08,
  }));
  assert.equal(isWhisperWordCoverageValid(collapsedWhisper, 180), false);
  const timelineFromCollapsed = buildUnifiedAlignedTimeline(scenes, 180, {
    whisperWords: collapsedWhisper,
  });
  assert.ok(
    timelineFromCollapsed.clips[scenes.length - 1].durationSec < 18,
    'Collapsed zero-timestamp Whisper output must never freeze the final scene'
  );

  // Case 3: Quiet TTS tail causes FFmpeg silencedetect to mark [25s..180s] as silence
  const quietTailStderr = [
    '[silencedetect @ 0x1] silence_start: 25.4',
    '[silencedetect @ 0x1] silence_end: 179.9 | silence_duration: 154.5',
  ].join('\n');
  const parsedIntervals = parseSilenceDetectIntervals(quietTailStderr, 180);
  assert.equal(parsedIntervals.length, 1);
  assert.equal(parsedIntervals[0].startSec, 0);
  assert.equal(parsedIntervals[0].endSec, 180);
  assert.equal(
    isSpeechIntervalsCoverageValid([{ startSec: 0, endSec: 25.4 }], 180),
    false,
    'Partial speech interval covering only first 25s of 180s must be rejected'
  );

  const timelineFromPartialSpeech = buildUnifiedAlignedTimeline(scenes, 180, {
    speechIntervals: [{ startSec: 0, endSec: 25.4 }],
  });
  assert.ok(
    timelineFromPartialSpeech.clips[scenes.length - 1].durationSec < 18,
    'Partial speech interval must never compress scenes 1..23 into 25s and freeze scene 24'
  );
});

test('Banded DP aligns 550+ word scripts (n*m > 250,000) accurately across the full audio duration', () => {
  const words = Array.from({ length: 560 }, (_, i) => `narratedword${i}`);
  const totalSec = 224;
  // Simulate full-coverage Whisper timestamps with slightly faster start and slower ending
  const whisper = words.map((word, i) => {
    const progress = i / words.length;
    const warped = Math.pow(progress, 1.08) * (totalSec - 0.5);
    return {
      word,
      startSec: warped,
      endSec: Math.min(totalSec, warped + 0.34),
    };
  });

  assert.equal(isWhisperWordCoverageValid(whisper, totalSec), true);
  const aligned = alignFullScriptWordsGlobally({
    scriptWords: words,
    totalDurationSec: totalSec,
    whisperWords: whisper,
  });

  assert.equal(aligned.length, words.length);
  // Midpoint word (index 280) and late word (index 520) should track warped Whisper timestamps tightly
  const midDiff = Math.abs(aligned[280].startSec - whisper[280].startSec);
  const lateDiff = Math.abs(aligned[520].startSec - whisper[520].startSec);
  assert.ok(midDiff < 0.8, `Expected banded DP mid-word sync within 0.8s, got ${midDiff.toFixed(2)}s`);
  assert.ok(lateDiff < 0.8, `Expected banded DP late-word sync within 0.8s, got ${lateDiff.toFixed(2)}s`);
  assert.ok(aligned[aligned.length - 1].endSec >= totalSec * 0.95);
});

test('renderVideoWithFfmpeg keeps 1:1 SAR, matching video/audio duration, and evenly paced scene cuts across mixed images and short videos', async () => {
  const workDir = await fs.mkdtemp(path.join(os.tmpdir(), 'autotube_sync_mix_'));
  try {
    const narPath = path.join(workDir, 'narration.wav');
    const img1 = path.join(workDir, 'img1.jpg');
    const img2 = path.join(workDir, 'img2.jpg');
    const vid1 = path.join(workDir, 'vid1.mp4');
    const vid2 = path.join(workDir, 'vid2.mp4');

    await execFileAsync('ffmpeg', ['-y', '-f', 'lavfi', '-i', 'sine=frequency=440:duration=16', '-ar', '24000', '-ac', '1', narPath]);
    await execFileAsync('ffmpeg', ['-y', '-f', 'lavfi', '-i', 'color=c=red:s=800x600:d=1', '-frames:v', '1', img1]);
    await execFileAsync('ffmpeg', ['-y', '-f', 'lavfi', '-i', 'color=c=blue:s=1200x1600:d=1', '-frames:v', '1', img2]);
    // Intentionally short 1.5s clip at 25fps + non-1:1 SAR clip at 29.97fps to verify uniform concat normalization
    await execFileAsync('ffmpeg', ['-y', '-f', 'lavfi', '-i', 'testsrc=duration=1.5:size=640x360:rate=25', '-c:v', 'libx264', '-pix_fmt', 'yuv420p', vid1]);
    await execFileAsync('ffmpeg', ['-y', '-f', 'lavfi', '-i', 'smptebars=duration=2:size=720x1280:rate=30000/1001', '-vf', 'setsar=4/3', '-c:v', 'libx264', '-pix_fmt', 'yuv420p', vid2]);

    // Also pass intentionally truncated Whisper timestamps (only 0s..3s of 16s!) to confirm end-to-end resilience
    const badWhisper = Array.from({ length: 12 }, (_, i) => ({
      word: `w${i}`,
      startSec: i * 0.22,
      endSec: i * 0.22 + 0.18,
    }));

    const out = await renderVideoWithFfmpeg({
      workDir,
      clips: [
        { sceneNumber: 1, localMediaPath: img1, mediaType: 'image', durationSec: 4, subtitleText: 'Scene one alpha beta gamma delta', transition: 'punch' },
        { sceneNumber: 2, localMediaPath: vid1, mediaType: 'video', durationSec: 4, subtitleText: 'Scene two alpha beta gamma delta', transition: 'slide_left' },
        { sceneNumber: 3, localMediaPath: img2, mediaType: 'image', durationSec: 4, subtitleText: 'Scene three alpha beta gamma delta', transition: 'zoom' },
        { sceneNumber: 4, localMediaPath: vid2, mediaType: 'video', durationSec: 4, subtitleText: 'Scene four alpha beta gamma delta', transition: 'fade' },
      ],
      narrationAudioPath: narPath,
      totalNarrationDurationSec: 16,
      whisperWords: badWhisper,
      format: '9:16',
      qualityPreset: '720p',
      subtitleStyle: {
        enabled: true,
        burnIn: true,
        preset: 'mrbeast',
        fontSize: 44,
        primaryColor: '#FFFFFF',
        outlineColor: '#000000',
        position: 'bottom_safe',
      },
      watermarkEnabled: true,
      watermarkText: 'SyncCheck',
    });

    const { stdout } = await execFileAsync('ffprobe', [
      '-v', 'error',
      '-show_entries', 'format=duration,start_time:stream=codec_type,sample_aspect_ratio,color_range,color_space,duration,start_time,nb_frames',
      '-of', 'json',
      out.finalVideoPath,
    ]);
    const probed = JSON.parse(stdout) as {
      streams?: Array<{
        codec_type?: string;
        sample_aspect_ratio?: string;
        color_range?: string;
        color_space?: string;
        duration?: string;
        start_time?: string;
        nb_frames?: string;
      }>;
      format?: { duration?: string; start_time?: string };
    };
    const vStream = probed.streams?.find((s) => s.codec_type === 'video');
    const aStream = probed.streams?.find((s) => s.codec_type === 'audio');
    assert.ok(vStream && aStream, 'Both video and audio streams must exist');
    assert.equal(vStream.sample_aspect_ratio, '1:1', `Expected normalized 1:1 SAR across all segments, got ${vStream.sample_aspect_ratio}`);
    assert.equal(vStream.color_range, 'tv', `Expected uniform limited-range tv color metadata, got ${vStream.color_range}`);
    assert.equal(vStream.color_space, 'bt709', `Expected uniform bt709 color space across mixed JPEG/video segments, got ${vStream.color_space}`);
    const vStart = Math.abs(Number(vStream.start_time || 0));
    assert.ok(vStart < 0.05, `Video stream start_time must be ~0s (no MPEG-TS offset), got ${vStart}`);
    const vDur = Number(vStream.duration || 0);
    const aDur = Number(aStream.duration || 0);
    assert.ok(vDur >= 15.5 && vDur <= 16.5, `Video stream duration must match ~16s, got ${vDur}`);
    assert.ok(Math.abs(vDur - aDur) < 0.5, `Video (${vDur}s) and audio (${aDur}s) streams must stay locked in duration`);

    // Verify scene cuts (segment keyframes) happen cleanly around 0s, ~4s, ~8s, ~12s — NOT all bunched in 0..3s!
    const { stdout: kfOut } = await execFileAsync('ffprobe', [
      '-v', 'error',
      '-select_streams', 'v:0',
      '-show_entries', 'packet=pts_time,flags',
      '-of', 'csv=p=0',
      out.finalVideoPath,
    ]);
    const keyframeTimes = kfOut
      .split(/\r?\n/)
      .map((l) => l.trim().split(','))
      .filter((parts) => parts.length >= 2 && parts[1].includes('K') && parts[0].length > 0)
      .map((parts) => Number(parts[0]))
      .filter((n) => Number.isFinite(n));
    assert.ok(
      keyframeTimes.some((t) => t >= 3.2 && t <= 4.8) &&
        keyframeTimes.some((t) => t >= 7.2 && t <= 8.8) &&
        keyframeTimes.some((t) => t >= 11.2 && t <= 12.8),
      `Scene cuts must be evenly paced across 0s/4s/8s/12s, got keyframes: ${JSON.stringify(keyframeTimes)}`
    );
  } finally {
    await fs.rm(workDir, { recursive: true, force: true });
  }
});

test('Quartile, half-track, and drift guards reject front-bunched Whisper hallucinations and squashed-early timelines', () => {
  const totalSec = 180;
  const scenes = Array.from({ length: 30 }, (_, i) => ({
    sceneNumber: i + 1,
    localMediaPath: `/tmp/s${i + 1}.jpg`,
    mediaType: 'image' as const,
    durationSec: 6,
    subtitleText: `Scene ${i + 1} explains an important milestone in technology history today`,
    transition: 'cut',
  }));

  // 1. 95% of Whisper words packed into 0..30s + 3 hallucinated words at 176..179s
  const frontBunchedWhisper = [
    ...Array.from({ length: 240 }, (_, i) => ({
      word: `w${i}`,
      startSec: (i / 240) * 29.5,
      endSec: (i / 240) * 29.5 + 0.1,
    })),
    { word: 'tail1', startSec: 176.2, endSec: 177.0 },
    { word: 'tail2', startSec: 177.2, endSec: 178.1 },
    { word: 'tail3', startSec: 178.3, endSec: 179.4 },
  ];
  assert.equal(
    isWhisperWordCoverageValid(frontBunchedWhisper, totalSec),
    false,
    'Front-bunched Whisper timestamps with trailing hallucinations must fail quartile coverage validation'
  );

  // 2. Speech intervals with 90% speech in first half and only a tiny blip at 178s
  assert.equal(
    isSpeechIntervalsCoverageValid(
      [
        { startSec: 0, endSec: 88 },
        { startSec: 176, endSec: 179.5 },
      ],
      totalSec
    ),
    false,
    'Speech intervals missing active speech in second half must be rejected'
  );

  // 3. Timeline where scenes 1..27 rush at 1.2s each and scenes 28..30 bloat to 48s+48s+51.6s
  const baseline = scenes.map((s) => ({ ...s, durationSec: 6 }));
  const brokenAligned = scenes.map((s, i) => ({
    ...s,
    durationSec: i < 27 ? 1.2 : i < 29 ? 48.0 : 51.6,
  }));
  const dummyWords = scenes.map((_, i) => [{ word: `w${i}`, startSec: i < 27 ? i * 1.2 : 179, endSec: 179.5 }]);
  assert.equal(
    isAlignedTimelineSane(brokenAligned, baseline, dummyWords, totalSec),
    false,
    'Drifted/squashed timeline with bloated final scenes must be rejected by isAlignedTimelineSane'
  );

  // 4. End-to-end buildUnifiedAlignedTimeline with front-bunched Whisper must fall back to even word-proportional sync
  const safeTimeline = buildUnifiedAlignedTimeline(scenes, totalSec, {
    whisperWords: frontBunchedWhisper,
  });
  const maxDur = Math.max(...safeTimeline.clips.map((c) => c.durationSec));
  const minDur = Math.min(...safeTimeline.clips.map((c) => c.durationSec));
  assert.ok(
    minDur >= 4.0 && maxDur <= 8.5,
    `All 30 scenes must stay evenly paced across 180s, got min=${minDur.toFixed(2)}s, max=${maxDur.toFixed(2)}s`
  );
});

test('Expressive TTS cues, clean emoji-free subtitles, Voice Mood style prompts, and FFmpeg Studio Voice FX mastering', async () => {
  const rawScript =
    'Narrator: [Visual: Dark temple at dawn] (camera zoom in) Arre bhai 😂 (laugh) suno ye raaz! (pause) [whisper] Raat ko mandir ke peeche 😱 [SFX: thunder] ek chamatkar hua 🔥';

  // 1. TTS text strictly strips visual/SFX/speaker directives AND ALL bracketed/parenthetical English vocal tags
  //    so TTS models NEVER speak extra English words like "whispering", "laughs", or "short pause" aloud.
  const expressive = prepareExpressiveTtsText(rawScript);
  assert.ok(!/\[laughs\]|\[whispering\]|\[short pause\]|\(laugh\)|\[whisper\]|\(pause\)/i.test(expressive), `Bracketed/parenthetical English vocal cues must be stripped: ${expressive}`);
  assert.ok(!/Visual:|camera zoom|SFX:|Narrator:/i.test(expressive), `Visual/SFX/speaker tags must be stripped: ${expressive}`);
  assert.ok(expressive.includes('Arre bhai') && expressive.includes('chamatkar hua'), `Spoken words must remain intact: ${expressive}`);

  // 2. Subtitle display text strips BOTH emojis and vocal tags cleanly (zero tofu boxes on screen)
  const cleanSub = sanitizeSubtitleDisplayText(rawScript);
  assert.ok(!/[😂😱🔥]/.test(cleanSub), `Subtitles must not contain emojis: ${cleanSub}`);
  assert.ok(!/\[laughs\]|\[whispering\]|\[short pause\]|\(laugh\)|\[whisper\]/i.test(cleanSub), `Subtitles must not contain vocal cue tags: ${cleanSub}`);
  assert.ok(cleanSub.includes('Arre bhai') && cleanSub.includes('chamatkar hua'), `Spoken words must remain intact: ${cleanSub}`);

  // 3. ASS subtitle generation produces clean captions without emojis or vocal tags
  const ass = buildSynchronizedAss(
    [
      {
        sceneNumber: 1,
        localMediaPath: '/tmp/scene1.mp4',
        mediaType: 'video',
        durationSec: 6,
        subtitleText: rawScript,
        transition: 'fade',
      },
    ],
    1080,
    1920,
    {
      enabled: true,
      burnIn: true,
      preset: 'mrbeast',
      fontSize: 44,
      primaryColor: '#FFFFFF',
      highlightColor: '#FFE600',
      outlineColor: '#000000',
      position: 'bottom_safe',
    }
  );
  assert.ok(!/[😂😱🔥]/.test(ass), 'ASS subtitles must be free of emojis');
  assert.ok(!/\[laughs\]|\[whispering\]|\[short pause\]/i.test(ass), 'ASS subtitles must be free of vocal tags');
  assert.ok(/chamatkar/i.test(ass), 'ASS subtitles must keep spoken words');

  // 4. Voice Mood style prompting + normalizers
  assert.equal(normalizeVoiceMood('SPIRITUAL'), 'spiritual');
  assert.equal(normalizeVoiceMood('unknown_value'), 'auto');
  assert.equal(normalizeVoiceFx('spiritual_echo'), 'spiritual_echo');
  assert.equal(normalizeVoiceFx('invalid_fx'), 'studio_clean');

  // Pure spoken text across ALL mood presets — ZERO prepended English direction sentences
  for (const mood of ['auto', 'energetic', 'emotional', 'suspense', 'spiritual', 'cinematic', 'casual'] as const) {
    assert.equal(
      buildGeminiTtsStylePrompt(mood, 'Koi peeche khada hai'),
      'Koi peeche khada hai',
      `Mood "${mood}" must NEVER prepend English instructions before Hinglish spoken text`
    );
    assert.equal(
      buildGeminiTtsStylePrompt(mood, 'The rescue lasted 58 hours.'),
      'The rescue lasted 58 hours.',
      `Mood "${mood}" must NEVER prepend English instructions before English spoken text`
    );
  }
  assert.equal(buildGeminiTtsStylePrompt('spiritual', 'Om shanti'), 'Om shanti');

  // 5. Allowlisted FFmpeg Voice FX chains & real FFmpeg processing on a PCM WAV buffer
  assert.equal(buildVoiceFxAudioFilter('raw'), '');
  assert.ok(buildVoiceFxAudioFilter('spiritual_echo')?.includes('aecho='));
  assert.ok(buildVoiceFxAudioFilter('horror_eerie')?.includes('aecho='));
  assert.ok(buildVoiceFxAudioFilter('warm_podcast')?.includes('acompressor='));

  const sampleRate = 24000;
  const pcm = Buffer.alloc(sampleRate * 2); // 1 second of 16-bit mono sine wave
  for (let i = 0; i < sampleRate; i++) {
    const val = Math.round(Math.sin((2 * Math.PI * 220 * i) / sampleRate) * 12000);
    pcm.writeInt16LE(val, i * 2);
  }
  const dryWav = wrapPcm16AsWav(pcm, sampleRate, 1, 16);

  const rawOut = await applyVoiceFxToAudioBuffer(dryWav, 'wav', 'raw');
  assert.equal(rawOut.length, dryWav.length, 'raw FX must return original dry buffer untouched');

  for (const fx of ['spiritual_echo', 'warm_podcast', 'horror_eerie'] as const) {
    const processed = await applyVoiceFxToAudioBuffer(dryWav, 'wav', fx);
    assert.equal(processed.subarray(0, 4).toString('ascii'), 'RIFF', `${fx} must output valid RIFF WAV`);
    assert.ok(processed.length > 1000, `${fx} must output non-empty mastered audio`);
  }

  // 6. End-to-end FFmpeg video render with spiritual_echo (aecho multi-tap | syntax) + ducked BGM in -filter_complex
  const tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), 'yashora-voicefx-'));
  try {
    const narPath = path.join(tmpDir, 'nar.wav');
    const bgmPath = path.join(tmpDir, 'bgm.wav');
    const imgPath = path.join(tmpDir, 'scene.png');
    await fs.writeFile(narPath, dryWav);
    await fs.writeFile(bgmPath, dryWav);
    await execFileAsync('ffmpeg', [
      '-y', '-f', 'lavfi', '-i', 'color=c=0x16213e:s=360x640:d=0.1', '-frames:v', '1', imgPath,
    ]);
    const rendered = await renderVideoWithFfmpeg({
      workDir: tmpDir,
      clips: [
        {
          sceneNumber: 1,
          localMediaPath: imgPath,
          mediaType: 'image',
          durationSec: 1.0,
          subtitleText: rawScript,
          transition: 'fade',
        },
      ],
      narrationAudioPath: narPath,
      totalNarrationDurationSec: 1.0,
      format: '9:16',
      qualityPreset: '720p',
      subtitleStyle: {
        enabled: true,
        burnIn: true,
        preset: 'mrbeast',
        fontSize: 40,
        primaryColor: '#FFFFFF',
        highlightColor: '#FFE600',
        outlineColor: '#000000',
        position: 'bottom_safe',
      },
      backgroundMusicPath: bgmPath,
      musicVolume: 0.15,
      narrationVolume: 1.05,
      duckingEnabled: true,
      voiceFx: 'spiritual_echo',
      sfxEnabled: false,
    });
    const outStats = await fs.stat(rendered.finalVideoPath);
    assert.ok(outStats.size > 5000, `Rendered MP4 with spiritual_echo FX must be non-empty, got ${outStats.size}`);
    const srtContent = await fs.readFile(rendered.srtPath, 'utf8');
    assert.ok(!/[😂😱🔥]/.test(srtContent), 'Rendered SRT must contain zero emojis');
    assert.ok(!/\[laughs\]|\[whispering\]/i.test(srtContent), 'Rendered SRT must contain zero vocal tags');
  } finally {
    await fs.rm(tmpDir, { recursive: true, force: true }).catch(() => undefined);
  }
});

test('AI Script Studio preserves persistent project memory, conversation history, and expressive cues across turns', async () => {
  const baseSession: ScriptStudioSession = {
    id: 'session-aarav-01',
    title: 'Untitled Script Project',
    niche: 'Mystery',
    language: 'hi',
    preferredProvider: 'groq',
    durationSeconds: 60,
    currentScript: '',
    memorySummary: '',
    messages: [],
    createdAt: '2026-12-09T06:00:00.000Z',
    updatedAt: '2026-12-09T06:00:00.000Z',
  };

  const capturedUserPrompts: string[] = [];
  let turnNumber = 0;

  const mockGroqAi: AIProviderClient = {
    name: 'groq',
    async generateJson<T>(_systemPrompt: string, userPrompt: string): Promise<T> {
      turnNumber++;
      capturedUserPrompts.push(userPrompt);
      if (turnNumber === 1) {
        return {
          reply: 'Maine Part 1 ka suspenseful script taiyaar kar diya hai! Aap ismein changes ya Part 2 bol sakte ho.',
          script: '[whispering] Raat ke 2 baje Aarav ko jungle ke beech ek chamakta hua mandir mila 😱 [short pause] Darwaze par likha tha — andar aane wala kabhi wapas nahi gaya! 🔥',
          title: 'Aarav & The Hidden Forest Temple',
          memorySummary: 'Hero: Aarav. Setting: Haunted forest temple at 2 AM with cursed door inscription. Tone: Suspenseful Hinglish mystery. Part 1 complete.',
        } as T;
      }
      return {
        reply: 'Part 2 ko Part 1 ke exact cliffhanger se aage badha diya hai!',
        script: '[gasp] Jaise hi Aarav ne bhaari patthar ka darwaza khola, andar hawa ruk gayi 😱 [short pause] Saamne rakhi purani diary par khud Aarav ka naam likha tha! 🔥',
        title: 'Should Not Overwrite Established Title',
        memorySummary: 'Hero: Aarav entered temple (Part 2) and found an ancient diary bearing his own name. Tone: Suspenseful Hinglish mystery.',
      } as T;
    },
  };

  // Turn 1: Create initial script on a fresh project
  const turn1 = await runScriptStudioTurn(
    mockGroqAi,
    baseSession,
    'Aarav naam ke ladke par ek 60 second ka mysterious forest temple reel script likho'
  );

  assert.equal(turn1.providerUsed, 'groq');
  assert.equal(turn1.updatedSession.title, 'Aarav & The Hidden Forest Temple');
  assert.equal(turn1.updatedSession.messages.length, 2);
  assert.ok(!turn1.updatedSession.currentScript.includes('[whispering]'), 'Bracketed English vocal tags must be stripped from scripts');
  assert.ok(!turn1.updatedSession.currentScript.includes('[short pause]'), 'Bracketed pause tags must be stripped from scripts');
  assert.ok(turn1.updatedSession.currentScript.includes('😱'), 'Expressive emojis may remain in script draft while stripped before TTS/subtitles');
  assert.ok(turn1.updatedSession.memorySummary.includes('Aarav'), 'Memory summary must capture established characters');

  // Turn 2: Continue the same project — prompt MUST carry Turn 1 memory, currentScript, and prior messages
  const turn2PromptCheck = buildScriptStudioPrompts(
    turn1.updatedSession,
    'Ab Part 2 likho jahan Aarav mandir ke andar jaata hai'
  );
  assert.ok(turn2PromptCheck.userPrompt.includes('Aarav & The Hidden Forest Temple'));
  assert.ok(turn2PromptCheck.userPrompt.includes('cursed door inscription'));
  assert.ok(turn2PromptCheck.userPrompt.includes('chamakta hua mandir'));

  const turn2 = await runScriptStudioTurn(
    mockGroqAi,
    turn1.updatedSession,
    'Ab Part 2 likho jahan Aarav mandir ke andar jaata hai'
  );

  assert.equal(capturedUserPrompts.length, 2);
  assert.ok(
    capturedUserPrompts[1].includes('Haunted forest temple'),
    'Turn 2 LLM call must inject persisted Turn 1 memory summary'
  );
  assert.equal(
    turn2.updatedSession.title,
    'Aarav & The Hidden Forest Temple',
    'Established project title must stay stable across follow-up turns'
  );
  assert.equal(
    turn2.updatedSession.messages.length,
    4,
    'Previous turns must never be wiped when continuing work on the same project'
  );
  assert.ok(!turn2.updatedSession.currentScript.includes('[gasp]'), 'Bracketed English [gasp] tag must be stripped from scripts');
  assert.ok(turn2.updatedSession.currentScript.includes('darwaza khola'));
  assert.ok(turn2.updatedSession.memorySummary.includes('ancient diary'));

  // Round-trip normalization (as stored in Supabase profiles.preferences.script_studio_sessions)
  const normalized = normalizeScriptStudioSessions([turn2.updatedSession, null, { bad: true }]);
  assert.equal(normalized.length, 2);
  const restored = normalized.find((s) => s.id === 'session-aarav-01');
  assert.ok(restored);
  assert.equal(restored.messages.length, 4);
  assert.equal(restored.preferredProvider, 'groq');
  assert.ok(restored.memorySummary.includes('ancient diary'));
});

test('Subtitle Studio 2.0 (CapCut Pill-Box, 1-Word Pop, Hinglish 1-to-1 transliteration, Power-Word emphasis) & Gemini Visual Art Lock work end-to-end', async () => {
  // 1. Preset, font, script mode, and visual mode normalizers
  assert.equal(normalizeSubtitlePreset('capcut_pill'), 'capcut_pill');
  assert.equal(normalizeSubtitlePreset('word_pop'), 'word_pop');
  assert.equal(normalizeSubtitlePreset('mrbeast'), 'mrbeast');
  assert.equal(normalizeSubtitleFont('rounded_viral'), 'rounded_viral');
  assert.equal(normalizeSubtitleFont('unknown_font'), 'auto');
  assert.equal(normalizeSubtitleScriptMode('hinglish'), 'hinglish');
  assert.equal(normalizeSubtitleScriptMode('invalid'), 'original');
  assert.equal(normalizeVisualMatchMode('ai_images'), 'ai_images');
  assert.equal(normalizeVisualMatchMode('stock_only'), 'stock_only');
  assert.equal(normalizeVisualMatchMode('something_else'), 'auto_hybrid');
  assert.equal(normalizeVisualArtStyle('3d_pixar'), '3d_pixar');
  assert.equal(normalizeVisualArtStyle('dark_horror'), 'dark_horror');
  assert.equal(normalizeVisualArtStyle('unknown'), 'auto');

  // 2. Font resolution pairs Baloo 2 for Devanagari/rounded_viral and Montserrat/Poppins/Liberation Serif for Latin
  assert.equal(resolveAssFontName('rounded_viral', 'mrbeast', true), 'Baloo 2');
  assert.equal(resolveAssFontName('auto', 'capcut_pill', true), 'Baloo 2');
  assert.equal(resolveAssFontName('auto', 'word_pop', false), 'Montserrat');
  assert.equal(resolveAssFontName('cinematic_serif', 'cinematic_gold', false), 'Liberation Serif');

  // 3. Deterministic 1-to-1 word-count Devanagari -> Roman Hinglish transliteration preserves Whisper alignment
  const hindiLine = 'आज हम भारत के 100% असली रहस्य जानेंगे।';
  const origTokens = hindiLine.split(/\s+/).filter(Boolean);
  const hinglish = transliterateDevanagariToHinglish(hindiLine);
  const hinglishTokens = hinglish.split(/\s+/).filter(Boolean);
  assert.equal(
    hinglishTokens.length,
    origTokens.length,
    `Expected exact 1-to-1 word count (${origTokens.length}), got ${hinglishTokens.length}: "${hinglish}"`
  );
  assert.ok(!/[\u0900-\u097F]/.test(hinglish), `Transliterated Hinglish must contain zero Devanagari chars: ${hinglish}`);
  assert.ok(hinglish.toLowerCase().includes('aaj'), `Expected 'aaj' in "${hinglish}"`);
  assert.ok(hinglish.includes('100%'), `Expected numbers preserved in "${hinglish}"`);

  // 4. Smart Power-Word detection & emotion badge extraction
  assert.equal(isEmphasisPowerWord('100%'), true);
  assert.equal(isEmphasisPowerWord('₹500'), true);
  assert.equal(isEmphasisPowerWord('खतरनाक'), true);
  assert.equal(isEmphasisPowerWord('secret'), true);
  assert.equal(isEmphasisPowerWord('hello'), false);
  assert.equal(extractSceneEmotionBadge('Shocking secret 😱 revealed')?.label, 'SHOCKING');

  // 5. ASS & SRT generation for CapCut Pill-Box with Hinglish + rounded_viral + keyword emphasis
  const capcutAss = buildSynchronizedAss(
    [
      {
        sceneNumber: 1,
        localMediaPath: '/tmp/s1.jpg',
        mediaType: 'image',
        durationSec: 4,
        subtitleText: hindiLine,
        transition: 'punch',
      },
    ],
    1080,
    1920,
    {
      enabled: true,
      burnIn: true,
      preset: 'capcut_pill',
      fontSize: 44,
      fontStyle: 'rounded_viral',
      scriptMode: 'hinglish',
      keywordEmphasis: true,
      primaryColor: '#FFFFFF',
      outlineColor: '#000000',
      position: 'bottom_safe',
    }
  );
  assert.ok(capcutAss.includes('Baloo 2'), 'CapCut Pill-Box with rounded_viral must use Baloo 2 font');
  assert.ok(capcutAss.includes('\\xbord') && capcutAss.includes('\\ybord'), 'CapCut Pill-Box must emit pill padding overrides');
  assert.ok(capcutAss.includes('\\t(0,85,'), 'CapCut Pill-Box must emit spring-pop animation');
  assert.ok(!/[\u0900-\u097F]/.test(capcutAss), 'Hinglish script mode must transliterate Devanagari inside ASS output');

  const hinglishSrt = buildSynchronizedSrt(
    [
      {
        sceneNumber: 1,
        localMediaPath: '/tmp/s1.jpg',
        mediaType: 'image',
        durationSec: 4,
        subtitleText: hindiLine,
        transition: 'cut',
      },
    ],
    { scriptMode: 'hinglish' }
  );
  assert.ok(!/[\u0900-\u097F]/.test(hinglishSrt), 'Hinglish SRT must also contain Romanized text');
  assert.ok(hinglishSrt.toLowerCase().includes('aaj'));

  // 6. ASS generation for 1-Word Kinetic Pop with Power-Word crimson highlight
  const wordPopAss = buildSynchronizedAss(
    [
      {
        sceneNumber: 1,
        localMediaPath: '/tmp/s1.jpg',
        mediaType: 'image',
        durationSec: 3,
        subtitleText: 'Watch this 100% secret now',
        transition: 'punch',
      },
    ],
    1080,
    1920,
    {
      enabled: true,
      burnIn: true,
      preset: 'word_pop',
      fontSize: 44,
      fontStyle: 'bold_impact',
      scriptMode: 'original',
      keywordEmphasis: true,
      primaryColor: '#FFFFFF',
      outlineColor: '#000000',
      position: 'center',
    }
  );
  assert.ok(wordPopAss.includes('\\t(0,80,'), '1-Word Kinetic Pop must emit 80ms spring pop');
  assert.ok(wordPopAss.includes('&H006D4DFF&'), 'Power words (100% / SECRET) must highlight in bold crimson');

  // 7. Gemini AI Scene Image Prompt builder enforces Character Bible + Art Style + 9:16 + No-Text rule
  const aiPrompt = buildSceneImagePrompt({
    sceneDescription: 'Aarav holding a glowing brass lantern inside a misty ancient forest temple',
    niche: 'Stories',
    visualArtStyle: '3d_pixar',
    characterBible: '8-year-old Indian boy Aarav wearing a bright yellow hoodie and brown backpack',
    format: '9:16',
  });
  assert.ok(aiPrompt.includes('Pixar'), 'Prompt must inject 3D Pixar art style directive');
  assert.ok(aiPrompt.includes('bright yellow hoodie'), 'Prompt must inject Character Bible lock');
  assert.ok(aiPrompt.includes('9:16'), 'Prompt must specify 9:16 framing');
  assert.ok(/zero text|no text|zero watermarks/i.test(aiPrompt), 'Prompt must strictly forbid text/watermarks');

  // 8. Real FFmpeg render smoke test verifying libass cleanly renders CapCut Pill-Box + Spring Pop + Hinglish
  const workDir = await fs.mkdtemp(path.join(os.tmpdir(), 'autotube_sub20_'));
  try {
    const imgPath = path.join(workDir, 'bg.jpg');
    const narPath = path.join(workDir, 'nar.wav');
    await execFileAsync('ffmpeg', [
      '-y', '-f', 'lavfi', '-i', 'color=c=0x101828:s=360x640:d=1', '-frames:v', '1', imgPath,
    ]);
    await execFileAsync('ffmpeg', [
      '-y', '-f', 'lavfi', '-i', 'sine=frequency=340:duration=4', '-ac', '1', '-ar', '24000', narPath,
    ]);
    const out = await renderVideoWithFfmpeg({
      workDir,
      clips: [
        {
          sceneNumber: 1,
          localMediaPath: imgPath,
          mediaType: 'image',
          durationSec: 4,
          subtitleText: hindiLine,
          transition: 'punch',
        },
      ],
      narrationAudioPath: narPath,
      totalNarrationDurationSec: 4,
      format: '9:16',
      qualityPreset: '720p',
      subtitleStyle: {
        enabled: true,
        burnIn: true,
        preset: 'capcut_pill',
        fontSize: 44,
        fontStyle: 'rounded_viral',
        scriptMode: 'hinglish',
        keywordEmphasis: true,
        primaryColor: '#FFFFFF',
        outlineColor: '#000000',
        position: 'bottom_safe',
      },
      editingPace: 'viral_fast',
      colorGrade: 'clean',
    });
    assert.ok(out.fileSizeBytes > 8_000, 'Rendered CapCut Pill-Box MP4 should be non-trivial');
    assert.ok(out.durationSec >= 3.6 && out.durationSec <= 4.4);
  } finally {
    await fs.rm(workDir, { recursive: true, force: true });
  }
});

test('Multi-Speaker Story Cast (3-6 voices: Narrator, Husband, Wife, Child) + Series Voice Lock works end-to-end', async () => {
  // 1. Default 4-voice family cast and normalization
  const rawCast = { ...defaultFamilyStoryVoiceCast(), enabled: true };
  const cast = normalizeVoiceCastConfig(rawCast);
  assert.ok(cast && cast.enabled);
  assert.equal(cast.members.length, 4);
  assert.deepEqual(
    cast.members.map((m) => m.roleType),
    ['narrator', 'male', 'female', 'child']
  );

  // 2. Dialogue parser maps English & Hindi aliases, strips [Visual:] directives, converts (emotion), merges same-speaker turns
  const multiSpeakerScript = [
    '[Visual: Rainy evening outside an Indian home]',
    'Narrator: Ek baarish ki shaam thi aur ghar mein ajeeb si khamoshi thi.',
    'Narrator: Tabhi darwaze par tez dastak hui.',
    'पति: Suno, bahar koi khada hai — darwaza kholne se pehle dekh lo.',
    'Wife (whispering): Mujhe darr lag raha hai, raat ke barah baj rahe hain!',
    'बच्चा: Papa! Maine khidki se dekha, bahar ek chhota sa puppy hai!',
  ].join('\n');

  const turns = parseMultiSpeakerDialogueTurns(multiSpeakerScript, cast);
  assert.equal(turns.length, 4, 'Consecutive Narrator lines should merge into 1 turn, yielding 4 distinct speaker turns');
  assert.equal(turns[0].member.roleType, 'narrator');
  assert.equal(turns[0].member.voiceId, 'Charon');
  assert.ok(turns[0].expressiveText.includes('baaris') || turns[0].expressiveText.includes('baarish'));
  assert.ok(!turns[0].expressiveText.includes('[Visual:'), 'Visual directives must never enter spoken turns');

  assert.equal(turns[1].member.roleType, 'male');
  assert.equal(turns[1].member.voiceId, 'Puck');
  assert.equal(turns[2].member.roleType, 'female');
  assert.equal(turns[2].member.voiceId, 'Aoede');
  assert.ok(!turns[2].expressiveText.includes('[whispering]'), 'Inline (whispering) cue must NOT inject English [whispering] tag into spoken dialogue');
  assert.ok(turns[2].expressiveText.includes('Mujhe darr lag raha hai'));
  assert.equal(turns[3].member.roleType, 'child');
  assert.equal(turns[3].member.voiceId, 'Leda');

  // 3. Label stripping keeps burned-in subtitles & Whisper clean of speaker prefixes
  const cleanSubtitles = stripMultiSpeakerLabelsForSubtitles(multiSpeakerScript);
  assert.ok(!cleanSubtitles.includes('Narrator:'));
  assert.ok(!cleanSubtitles.includes('पति:'));
  assert.ok(!cleanSubtitles.includes('Wife (whispering):'));
  assert.ok(!cleanSubtitles.includes('बच्चा:'));
  assert.ok(!cleanSubtitles.includes('[Visual:'));
  assert.ok(cleanSubtitles.includes('puppy hai'));

  // 4. Role vocal direction returns pure spoken text (ZERO prepended English sentences) + FFmpeg timbre filters
  const childPrompt = buildRoleVocalDirectionPrompt('child', 'energetic', 'Papa dekho!');
  assert.equal(childPrompt, 'Papa dekho!', 'Role vocal direction must NEVER prepend English instructions');
  const childFilter = buildRoleAudioFilter('child');
  assert.ok(childFilter && childFilter.includes('asetrate=24000*1.15') && childFilter.includes('atempo=0.87'));
  const elderFilter = buildRoleAudioFilter('elder');
  assert.ok(elderFilter && elderFilter.includes('asetrate=24000*0.95'));
  const villainFilter = buildRoleAudioFilter('villain');
  assert.ok(villainFilter && villainFilter.includes('asetrate=24000*0.91'));

  // 5. Real FFmpeg smoke test: shape 2 turns (narrator + child) and stitch with 320ms pause gap
  const tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), 'autotube_multicast_'));
  try {
    const rawTurn1Path = path.join(tmpDir, 't1.wav');
    const rawTurn2Path = path.join(tmpDir, 't2.wav');
    await execFileAsync('ffmpeg', [
      '-y', '-f', 'lavfi', '-i', 'sine=frequency=220:duration=1', '-ac', '1', '-ar', '24000', rawTurn1Path,
    ]);
    await execFileAsync('ffmpeg', [
      '-y', '-f', 'lavfi', '-i', 'sine=frequency=440:duration=1', '-ac', '1', '-ar', '24000', rawTurn2Path,
    ]);
    const shaped1 = await shapeSpeakerTurnAudioToWav(await fs.readFile(rawTurn1Path), 'wav', 'narrator', tmpDir);
    const shaped2 = await shapeSpeakerTurnAudioToWav(await fs.readFile(rawTurn2Path), 'wav', 'child', tmpDir);
    const stitched = await stitchDialogueTurnWavsWithPauses([shaped1, shaped2], 320, tmpDir);

    assert.equal(stitched.subarray(0, 4).toString('ascii'), 'RIFF');
    assert.equal(stitched.subarray(8, 12).toString('ascii'), 'WAVE');
    const durationSec = (stitched.length - 44) / (24000 * 2);
    assert.ok(
      durationSec >= 2.15 && durationSec <= 2.55,
      `Expected ~2.32s stitched WAV (1s + 0.32s pause + 1s), got ${durationSec.toFixed(2)}s`
    );

    // Ensure intentional inter-speaker pauses survive trimAudioDeadAir when minPauseSec protects them
    const stitchedPath = path.join(tmpDir, 'stitched.wav');
    await fs.writeFile(stitchedPath, stitched);
    const keptPause = await trimAudioDeadAir({
      workDir: tmpDir,
      inputAudioPath: stitchedPath,
      originalDurationSec: durationSec,
      minPauseSec: 0.65,
    });
    assert.ok(
      keptPause.durationSec >= durationSec - 0.15,
      `Expected 320ms inter-speaker pause preserved with minPauseSec=0.65, got ${keptPause.durationSec.toFixed(2)}s`
    );
  } finally {
    await fs.rm(tmpDir, { recursive: true, force: true });
  }

  // 5b. Per-speaker subtitle color-coding propagates into synchronized ASS captions
  const colorCast = { ...cast, colorCodeSubtitles: true };
  const dummyClips = turns.map((t, idx) => ({
    sceneNumber: idx + 1,
    localMediaPath: `/tmp/clip_${idx + 1}.mp4`,
    mediaType: 'video' as const,
    durationSec: 2,
    subtitleText: t.cleanSubtitleText,
    transition: 'fade',
  }));
  const coloredClips = assignSpeakerColorsToScenes(multiSpeakerScript, dummyClips, colorCast);
  assert.equal(coloredClips[0].speakerHighlightColor, '#FFE600');
  assert.equal(coloredClips[1].speakerHighlightColor, '#38BDF8');
  assert.equal(coloredClips[2].speakerHighlightColor, '#FF7AD9');
  assert.equal(coloredClips[3].speakerHighlightColor, '#4ADE80');

  const assOut = buildSynchronizedAss(coloredClips, 1080, 1920, {
    enabled: true,
    burnIn: true,
    preset: 'mrbeast',
    colorCodeSubtitles: true,
    fontSize: 44,
    primaryColor: '#FFFFFF',
    outlineColor: '#000000',
    position: 'bottom_safe',
  });
  assert.ok(assOut.includes('&H00F8BD38'), 'Male Husband subtitle color (#38BDF8 -> BGR &H00F8BD38) missing from ASS');
  assert.ok(assOut.includes('&H00D97AFF'), 'Female Wife subtitle color (#FF7AD9 -> BGR &H00D97AFF) missing from ASS');
  assert.ok(assOut.includes('&H0080DE4A'), 'Child subtitle color (#4ADE80 -> BGR &H0080DE4A) missing from ASS');

  // 6. AI Script Studio Series Voice Lock + Character Bible continuity across Part 1 -> Part 2
  const promptInstructions = buildMultiSpeakerScriptPromptInstructions(cast);
  assert.ok(promptInstructions.includes('Narrator:') || promptInstructions.includes('"Narrator"'));
  assert.ok(promptInstructions.includes('Husband') && promptInstructions.includes('Wife') && promptInstructions.includes('Child'));

  const seriesSession: ScriptStudioSession = {
    id: 'series-family-01',
    title: 'Barish Ki Kahani',
    niche: 'Stories',
    language: 'hi',
    preferredProvider: 'groq',
    durationSeconds: 60,
    currentScript: '',
    memorySummary: '',
    characterBible: 'Husband: 32yo Indian man in blue kurta; Wife: red saree; Child: 7yo boy in yellow tee',
    voiceCast: cast,
    messages: [],
    createdAt: '2026-12-10T00:00:00.000Z',
    updatedAt: '2026-12-10T00:00:00.000Z',
  };

  const builtPrompts = buildScriptStudioPrompts(seriesSession, 'Part 1 likho');
  assert.ok(builtPrompts.systemPrompt.includes('MULTI-SPEAKER'), 'System prompt must enforce locked multi-speaker cast');
  assert.ok(builtPrompts.userPrompt.includes('blue kurta'), 'User prompt must include Series Character Visual Bible');

  const mockAi: AIProviderClient = {
    name: 'groq',
    async generateJson<T>(): Promise<T> {
      return {
        reply: 'Part 1 taiyaar hai 4 locked voices ke saath!',
        script: 'Narrator: Shaam ko barish shuru hui.\nHusband: Darwaza band kar do.\nWife: Dekho bahar kaun hai!\nChild: Papa, woh toh hamara puppy hai!',
        title: 'Barish Ki Kahani',
        memorySummary: 'Family found a lost puppy on a rainy evening. Locked 4-speaker cast active.',
      } as T;
    },
  };

  const turnRes = await runScriptStudioTurn(mockAi, seriesSession, 'Part 1 likho');
  assert.ok(turnRes.updatedSession.currentScript.includes('Narrator:'), 'Multi-speaker labels must be preserved in Script Studio');
  assert.ok(turnRes.updatedSession.currentScript.includes('Husband:'));
  assert.ok(turnRes.updatedSession.currentScript.includes('Child:'));

  const restoredSessions = normalizeScriptStudioSessions([turnRes.updatedSession]);
  assert.equal(restoredSessions[0].voiceCast?.enabled, true);
  assert.equal(restoredSessions[0].voiceCast?.members.length, 4);
  assert.ok(restoredSessions[0].characterBible?.includes('blue kurta'));
});

test('Custom BGM format/tenant validation and automatic YouTube timestamp chapters work cleanly', () => {
  assert.deepEqual(resolveAllowedAudioFormat('audio/mpeg', 'epic.mp3'), {
    ext: 'mp3',
    canonicalMime: 'audio/mpeg',
  });
  assert.deepEqual(resolveAllowedAudioFormat('application/octet-stream', 'horror_theme.wav'), {
    ext: 'wav',
    canonicalMime: 'audio/wav',
  });
  assert.equal(resolveAllowedAudioFormat('application/x-msdownload', 'evil.exe'), null);

  const normalized = normalizeCustomBgmTracks(
    [
      {
        id: 't1',
        name: 'Suspense Theme',
        storagePath: 'user-a/t1.mp3',
        mimeType: 'audio/mpeg',
        ext: 'mp3',
        sizeBytes: 120000,
        createdAt: '2026-12-10T01:00:00.000Z',
      },
      {
        id: 't2',
        name: 'Foreign User Track',
        storagePath: 'user-b/t2.mp3',
        mimeType: 'audio/mpeg',
        ext: 'mp3',
        sizeBytes: 90000,
        createdAt: '2026-12-10T02:00:00.000Z',
      },
    ],
    'user-a'
  );
  assert.equal(normalized.length, 1, 'Tracks belonging to another user path must be filtered out');
  assert.equal(normalized[0].id, 't1');

  const shortDesc = appendAutoYoutubeChapters(
    'Short reel description',
    [
      { sceneNumber: 1, localMediaPath: 'a.png', mediaType: 'image', durationSec: 20, subtitleText: 'Hook line', transition: 'fade' },
      { sceneNumber: 2, localMediaPath: 'b.png', mediaType: 'image', durationSec: 20, subtitleText: 'Body line', transition: 'fade' },
      { sceneNumber: 3, localMediaPath: 'c.png', mediaType: 'image', durationSec: 20, subtitleText: 'Outro line', transition: 'fade' },
    ],
    60
  );
  assert.equal(shortDesc, 'Short reel description', 'Shorts under 90s should not append chapters');

  const longClips = Array.from({ length: 10 }, (_, idx) => ({
    sceneNumber: idx + 1,
    localMediaPath: `s${idx + 1}.png`,
    mediaType: 'image' as const,
    durationSec: 20,
    subtitleText: `Chapter beat ${idx + 1} unfolds clearly in this story`,
    transition: 'fade',
  }));
  const longDesc = appendAutoYoutubeChapters('Full story summary', longClips, 200);
  assert.ok(longDesc.includes('Chapters:\n00:00 '), 'Long videos must start chapters at 00:00');
  assert.ok(longDesc.includes('01:00 ') || longDesc.includes('00:40 '), 'Chapters must format MM:SS timestamps');
});

test('Wikipedia URL guard allowlist and historical true-story blueprint resolution work accurately', () => {
  assert.doesNotThrow(() =>
    assertSafeExternalUrl('https://en.wikipedia.org/api/rest_v1/page/summary/Jessica_McClure', 'rss')
  );
  assert.doesNotThrow(() =>
    assertSafeExternalUrl('https://hi.wikipedia.org/w/api.php?action=query&list=search&srsearch=1987', 'rss')
  );
  assert.throws(() => assertSafeExternalUrl('https://127.0.0.1/api/rest_v1/page/summary/Test', 'rss'));

  assert.equal(isFactualHistoricalNiche('History', 'documentary'), true);
  assert.equal(isFactualHistoricalNiche('Comedy', 'skit'), false);

  assert.equal(
    shouldUseChronologicalTrueStoryBlueprint({ niche: 'History', contentStyle: 'documentary', hookStyle: 'viral_retention' }),
    true
  );
  assert.equal(
    shouldUseChronologicalTrueStoryBlueprint({ niche: 'Comedy', contentStyle: 'skit', hookStyle: 'story_arc' }),
    true
  );
  assert.equal(
    shouldUseChronologicalTrueStoryBlueprint({ niche: 'History', contentStyle: 'documentary', hookStyle: 'standard' }),
    false
  );

  assert.equal(resolveAutomationHookStyle(undefined, 'History', 'documentary'), 'story_arc');
  assert.equal(resolveAutomationHookStyle(undefined, 'Facts', 'documentary'), 'story_arc');
  assert.equal(resolveAutomationHookStyle(undefined, 'Comedy', 'skit'), 'viral_retention');
  assert.equal(resolveAutomationHookStyle('viral_retention', 'History', 'documentary'), 'viral_retention');
});

test('Script accuracy verification fails closed when incomplete, auto-retries with feedback, and blocks video until verified', async () => {
  let genCalls = 0;
  let verifyCalls = 0;
  const capturedPrompts: string[] = [];

  const mockAi: AIProviderClient = {
    name: 'mock-verifier',
    async generateJson<T>(systemPrompt: string, userPrompt: string): Promise<T> {
      if (systemPrompt.includes('historical fact-checker')) {
        verifyCalls++;
        if (verifyCalls === 1) {
          return {
            factCheckPassed: false,
            storyCompletePassed: false,
            clarityPassed: true,
            hasExactDatePlaceWhoOutcome: false,
            confidenceScore: 68,
            issues: ['Missing exact year (1987), place (Texas), and clear final rescue outcome.'],
            correctedFactsNote: 'In October 1987 in Midland, Texas, 18-month-old Jessica McClure fell into a well and was rescued alive after 58 hours.',
          } as T;
        }
        return {
          factCheckPassed: true,
          storyCompletePassed: true,
          clarityPassed: true,
          hasExactDatePlaceWhoOutcome: true,
          confidenceScore: 98,
          issues: [],
          correctedFactsNote: '',
        } as T;
      }

      genCalls++;
      capturedPrompts.push(userPrompt);
      if (genCalls === 1) {
        return {
          titleIdea: 'कुएँ में गिरी बच्ची',
          hook: 'सोचिए एक बच्ची कुएँ में गिर गई!',
          voiceoverScript: '[[[VOICEOVER_SCRIPT_START]]]\nएक बार एक बच्ची बहुत गहरे कुएँ में गिर गई और सभी लोग बहुत परेशान हो गए थे। यह कहानी बहुत डरावनी थी और हर कोई देख रहा था कि आगे क्या होगा।\n[[[VOICEOVER_SCRIPT_END]]]',
          narrationText: 'एक बार एक बच्ची बहुत गहरे कुएँ में गिर गई और सभी लोग बहुत परेशान हो गए थे। यह कहानी बहुत डरावनी थी और हर कोई देख रहा था कि आगे क्या होगा।',
          ending: 'यह कहानी बहुत कुछ सिखाती है।',
          callToAction: 'चैनल सब्सक्राइब करें।',
        } as T;
      }

      return {
        titleIdea: '58 घंटे बाद सुरक्षित निकली जेसिका',
        hook: '58 घंटे तक कुएँ में फँसी रही मासूम बच्ची!',
        voiceoverScript: '[[[VOICEOVER_SCRIPT_START]]]\n58 घंटे तक कुएँ में फँसी रही मासूम बच्ची! 1987 में अमेरिका के टेक्सास में जेसिका मैकक्ल्योर एक संकरे कुएँ में गिर गई। रेस्क्यू टीम ने बगल में दूसरा गड्ढा खोदा और 58 घंटे बाद जेसिका को सुरक्षित बाहर निकाल लिया! यह घटना दिखाती है कि उम्मीद कभी नहीं छोड़नी चाहिए।\n[[[VOICEOVER_SCRIPT_END]]]',
        narrationText: '58 घंटे तक कुएँ में फँसी रही मासूम बच्ची! 1987 में अमेरिका के टेक्सास में जेसिका मैकक्ल्योर एक संकरे कुएँ में गिर गई। रेस्क्यू टीम ने बगल में दूसरा गड्ढा खोदा और 58 घंटे बाद जेसिका को सुरक्षित बाहर निकाल लिया! यह घटना दिखाती है कि उम्मीद कभी नहीं छोड़नी चाहिए।',
        ending: 'उम्मीद और हिम्मत कभी नहीं छोड़नी चाहिए।',
        callToAction: 'अगर आप वहाँ होते तो क्या दुआ करते?',
      } as T;
    },
  };

  const result = await generateAndVerifyScriptWithAI(mockAi, {
    topic: '1987 Baby Jessica Well Rescue',
    niche: 'History',
    language: 'hi',
    contentStyle: 'documentary',
    durationSeconds: 60,
    hookStyle: 'story_arc',
    maxAttempts: 3,
    fetchGrounding: false,
  });

  assert.equal(genCalls, 2);
  assert.equal(verifyCalls, 2);
  assert.equal(result.verification.verified, true);
  assert.equal(result.verification.confidenceScore, 98);
  assert.equal(result.verification.attemptsUsed, 2);
  assert.ok(
    capturedPrompts[1].includes('Missing exact year (1987)'),
    'Second attempt must feed exact verifier feedback into the script writer'
  );

  // Hard pre-video gate must BLOCK video rendering when unverified
  const failClosedAudit = await verifyScriptAccuracyAndCompletenessWithAI(
    {
      name: 'failing-verifier',
      async generateJson<T>(): Promise<T> {
        return {
          factCheckPassed: false,
          storyCompletePassed: true,
          clarityPassed: true,
          hasExactDatePlaceWhoOutcome: false,
          confidenceScore: 72,
          issues: ['Year mismatch detected'],
          correctedFactsNote: 'Verify exact historical year before rendering.',
        } as T;
      },
    },
    {
      topic: '1987 Baby Jessica Well Rescue',
      niche: 'History',
      language: 'hi',
      contentStyle: 'documentary',
      narrationText: 'एक बार एक बच्ची कुएँ में गिर गई और बहुत देर बाद बचा ली गई क्योंकि सबने कोशिश की।',
    }
  );
  assert.equal(failClosedAudit.verified, false);

  const blockedUnverified = evaluateScriptPreVideoGate({
    verification: failClosedAudit,
    strictScriptGate: true,
    requireScriptApproval: false,
    autoProduce: true,
  });
  assert.equal(blockedUnverified.canProceedToVideo, false);
  assert.equal(blockedUnverified.reason, 'held_unverified');

  // Must also pause before video if user requested pre-video script approval even when verified
  const blockedApproval = evaluateScriptPreVideoGate({
    verification: result.verification,
    strictScriptGate: true,
    requireScriptApproval: true,
    autoProduce: true,
  });
  assert.equal(blockedApproval.canProceedToVideo, false);
  assert.equal(blockedApproval.reason, 'manual_approval_requested');

  const allowedAuto = evaluateScriptPreVideoGate({
    verification: result.verification,
    strictScriptGate: true,
    requireScriptApproval: false,
    autoProduce: true,
  });
  assert.equal(allowedAuto.canProceedToVideo, true);
  assert.equal(allowedAuto.reason, 'verified_auto');
});

test('52. AI Script Studio v2 fact-check grounding, style cloner, pacing/hook analyzer, and production pack persistence', async () => {
  const baseSession: ScriptStudioSession = {
    id: 'studio-v2-test',
    title: 'Baby Jessica Rescue',
    niche: 'History',
    language: 'hi',
    preferredProvider: 'gemini',
    durationSeconds: 60,
    currentScript: '',
    memorySummary: '',
    referenceStyleScript: '58 घंटे तक कुएँ में फँसी रही मासूम बच्ची! 😱😭\nक्या आप दुआ करते?',
    factCheckEnabled: true,
    messages: [],
    createdAt: new Date().toISOString(),
    updatedAt: new Date().toISOString(),
  };

  const wikiFacts = [
    {
      title: 'Rescue of Jessica McClure',
      url: 'https://en.wikipedia.org/wiki/Rescue_of_Jessica_McClure',
      summary: 'In October 1987, 18-month-old Jessica McClure fell into a narrow well in Midland, Texas and was rescued after 58 hours.',
      language: 'en',
    },
  ];

  const built = buildScriptStudioPrompts(baseSession, 'Is par script likho', {
    wikipediaFacts: wikiFacts,
  });
  assert.ok(built.userPrompt.includes('VERIFIED WIKIPEDIA'));
  assert.ok(built.userPrompt.includes('REFERENCE STYLE TO CLONE'));
  assert.ok(built.userPrompt.includes('Rescue_of_Jessica_McClure'));

  // Simulate turn: first draft fails verification -> second corrective draft passes verification
  let genCount = 0;
  const mockAi: AIProviderClient = {
    name: 'gemini',
    async generateJson<T>(_sys: string, userPrompt: string): Promise<T> {
      if (userPrompt.includes('factualGroundings') && userPrompt.includes('requiredJsonSchema')) {
        if (genCount <= 1) {
          return {
            factCheckPassed: false,
            storyCompletePassed: true,
            clarityPassed: true,
            hasExactDatePlaceWhoOutcome: false,
            confidenceScore: 68,
            issues: ['Missing exact year 1987 and Texas location'],
            correctedFactsNote: 'Year 1987, Midland Texas, 58 hours, rescued safely.',
          } as T;
        }
        return {
          factCheckPassed: true,
          storyCompletePassed: true,
          clarityPassed: true,
          hasExactDatePlaceWhoOutcome: true,
          confidenceScore: 98,
          issues: [],
          correctedFactsNote: '1987 Texas rescue verified.',
        } as T;
      }
      genCount += 1;
      return {
        reply: 'Verified Hindi true-story script ready!',
        script:
          '58 घंटे तक कुएँ में फँसी रही मासूम बच्ची! 😱😭 1987 में अमेरिका के टेक्सास में जेसिका मैकक्ल्योर कुएँ में गिरी और बचावकर्मियों ने उसे सुरक्षित बाहर निकाला! ❤️',
        title: '1987 Texas Well Rescue',
        memorySummary: '1987 Texas rescue verified.',
        hookScore: 9,
        hookFeedback: 'High curiosity & emotional number hook.',
        storyCompletenessScore: 96,
        youtubeTitle: '58 घंटे कुएँ में फँसी बच्ची 😱 | 1987 True Story',
        youtubeDescription: '1987 Texas ki sachchi rescue ghatna.',
        hashtags: ['#shorts', '#history', '#truestory'],
        thumbnailTextIdea: '58 घंटे कुएँ में!',
        scenePrompts: [
          {
            sceneNumber: 1,
            narrationLine: '58 घंटे तक कुएँ में फँसी रही मासूम बच्ची!',
            visualPrompt: 'Dramatic 1987 Texas rescue crew beside narrow well at dusk',
          },
        ],
      } as T;
    },
  };

  const turn = await runScriptStudioTurn(mockAi, baseSession, '1987 Texas rescue par likho', {
    forceFactCheck: true,
    wikipediaFacts: wikiFacts,
  });

  assert.equal(genCount, 2);
  assert.equal(turn.assistantMessage.verification?.verified, true);
  assert.equal(turn.assistantMessage.verification?.confidenceScore, 98);
  assert.equal(turn.assistantMessage.verification?.sources.length, 1);
  assert.equal(turn.assistantMessage.productionPack?.hookScore, 9);
  assert.equal(turn.assistantMessage.productionPack?.scenePrompts.length, 1);
  assert.equal(turn.updatedSession.lastVerification?.verified, true);
  assert.equal(turn.updatedSession.lastProductionPack?.thumbnailTextIdea, '58 घंटे कुएँ में!');

  // Verify Room/JSON session normalizer preserves all v2 metadata
  const restored = normalizeScriptStudioSessions([turn.updatedSession]);
  assert.equal(restored.length, 1);
  assert.equal(restored[0].factCheckEnabled, true);
  assert.ok(restored[0].referenceStyleScript?.includes('58 घंटे'));
  assert.equal(restored[0].lastProductionPack?.hookScore, 9);

  // Verify pacing analyzer flags too_short & too_long accurately
  const shortPack = analyzeScriptPacingAndQuality({
    script: 'Tiny 5 word script.',
    targetDurationSeconds: 60,
  });
  assert.equal(shortPack.pacingStatus, 'too_short');
});

test('Hindi/English voice-switch & video-making instructions never leak into narration audio, dialogue turns, or subtitles', async () => {
  const dirtyScriptWithInstructions = [
    'Instruction: Video mein pehle dark forest ka scene zoom in karke dikhayein.',
    'निर्देश: यहाँ लेडीज़ की आवाज़ बदलें और बैकग्राउंड म्यूजिक धीमा रखें।',
    'वीडियो में क्या करना है: अब बच्चे की आवाज़ में बोलें।',
    'Voice Change: Ladies voice',
    'Narrator (deep male voice): एक रात गाँव में अजीब सन्नाटा था।',
    'Ladies (महिला की आवाज़ में बोलें): सुनो, बाहर कोई खड़ा है!',
    'Gents (आवाज़ बदलें - पुरुष): अरे डरने की बात नहीं, मैं देखता हूँ।',
    'लड़का (लड़के की आवाज़): पापा मैं भी साथ चलूँगा! (वीडियो में यहाँ ज़ूम करें)',
    'यहाँ बच्चे की आवाज़ में बोलें।',
    'Scene 2: Show flashlight beam in the dark.',
  ].join('\n');

  // 1. Single-speaker sanitizer & expressive TTS must strip ALL directives, parenthetical voice notes, and prefixes
  const singleSpoken = prepareExpressiveTtsText(dirtyScriptWithInstructions);
  assert.ok(!/Instruction|Voice Change|Ladies voice|ज़ूम करें|आवाज़ बदलें|महिला की आवाज़|लड़के की आवाज़|बच्चे की आवाज़|Show flashlight|Scene 2|Ladies:|Gents:|Narrator:|लड़का:/i.test(singleSpoken));
  assert.ok(singleSpoken.includes('एक रात गाँव में अजीब सन्नाटा था'));
  assert.ok(singleSpoken.includes('सुनो, बाहर कोई खड़ा है'));
  assert.ok(singleSpoken.includes('पापा मैं भी साथ चलूँगा'));

  const singleSubtitles = sanitizeSubtitleDisplayText(dirtyScriptWithInstructions);
  assert.ok(!/Instruction|Ladies|Gents|Narrator|लड़का:|आवाज़/i.test(singleSubtitles));
  assert.ok(singleSubtitles.includes('एक रात गाँव में अजीब सन्नाटा था'));

  // 2. Multi-speaker parser must drop ALL instruction lines cleanly while routing Ladies/Gents/Boy roles accurately
  const cast = { ...defaultFamilyStoryVoiceCast(), enabled: true };
  const turns = parseMultiSpeakerDialogueTurns(dirtyScriptWithInstructions, cast);
  assert.equal(turns.length, 4, 'Only the 4 real spoken dialogue turns should remain (all instruction lines dropped)');
  assert.equal(turns[0].member.roleType, 'narrator');
  assert.equal(turns[1].member.roleType, 'female', 'Ladies should route to female cast voice');
  assert.equal(turns[2].member.roleType, 'male', 'Gents should route to male cast voice');
  assert.equal(turns[3].member.roleType, 'child', 'लड़का should route to child cast voice');

  for (const t of turns) {
    assert.ok(!/महिला की आवाज़|लड़के की आवाज़|आवाज़ बदलें|ज़ूम करें|Instruction|Scene 2/i.test(t.expressiveText));
    assert.ok(!/महिला की आवाज़|लड़के की आवाज़|आवाज़ बदलें|ज़ूम करें|Instruction|Scene 2/i.test(t.cleanSubtitleText));
  }

  // 3. Subtitle cleanup in Multi-Speaker mode removes speaker names & instructions completely
  const multiSubs = stripMultiSpeakerLabelsForSubtitles(dirtyScriptWithInstructions, cast);
  assert.ok(!/Ladies:|Gents:|Narrator:|लड़का:|आवाज़ बदलें|Instruction/i.test(multiSubs));
  assert.ok(multiSubs.includes('पापा मैं भी साथ चलूँगा'));

  // 4. Script Studio AI turn sanitizes leaked instructions even if LLM returns them inside script
  const studioSession: ScriptStudioSession = {
    id: 'leak-check-session',
    title: 'Family Mystery',
    niche: 'Stories',
    language: 'hi',
    preferredProvider: 'groq',
    durationSeconds: 60,
    currentScript: '',
    memorySummary: '',
    factCheckEnabled: false,
    voiceCast: cast,
    messages: [],
    createdAt: new Date().toISOString(),
    updatedAt: new Date().toISOString(),
  };

  const mockAiWithLeakedInstructions: AIProviderClient = {
    name: 'mock-groq',
    generateJson: async <T>() =>
      ({
        reply: 'मैंने 4 आवाज़ों वाली कहानी तैयार कर दी है।',
        script: dirtyScriptWithInstructions,
        title: 'गाँव की रात',
        memorySummary: 'Family mystery story with 4 speakers.',
      }) as T,
  };

  const studioRes = await runScriptStudioTurn(mockAiWithLeakedInstructions, studioSession, 'कहानी लिखो');
  assert.ok(!/Instruction:|Voice Change:|ज़ूम करें|महिला की आवाज़|यहाँ बच्चे की आवाज़/i.test(studioRes.updatedSession.currentScript));
  assert.ok(studioRes.updatedSession.currentScript.includes('पापा मैं भी साथ चलूँगा'));

  // 5. Custom script with acting cues, emojis, and non-auto voiceMood yields 100% pure spoken text with ZERO prepended English words
  const userCustomHinglish = '1987 mein Texas ke ek chhote se gaon mein do saal ki bachchi kuen mein gir gayi! 😱 (sadly) [short pause] 58 ghante baad use surakshit bahar nikala gaya. ❤️';
  const cleanedCustom = sanitizeSubtitleDisplayText(userCustomHinglish);
  assert.equal(
    cleanedCustom,
    '1987 mein Texas ke ek chhote se gaon mein do saal ki bachchi kuen mein gir gayi! 58 ghante baad use surakshit bahar nikala gaya.',
    'Custom script sent to TTS must contain ONLY user spoken words — no emojis, no bracket tags, no parenthetical acting cues'
  );
  assert.equal(
    buildGeminiTtsStylePrompt('emotional', cleanedCustom),
    cleanedCustom,
    'Emotional mood must NEVER prepend English "Say warmly..." before custom Hinglish script'
  );
});

test('Smooth motion eased zoompan profiles vary cleanly and auto character bible locks consecutive AI story frames', async () => {
  const transitions = ['fade', 'fade', 'fade', 'fade', 'punch', 'slide_left', 'zoom'] as const;
  const profiles = transitions.map((t, idx) =>
    buildSmoothMotionZoompanFilter({
      clipIndex: idx,
      transitionEffect: t,
      pace: 'cinematic',
      frames: 90,
      transFrames: 7,
      width: 1080,
      height: 1920,
      fps: 30,
    })
  );
  assert.ok(new Set(profiles.map((p) => p.motionProfile)).size >= 6, 'Expected varied smooth motion profiles');
  for (const p of profiles) {
    assert.ok(p.zoomExpr.includes('cos(PI*min(1,on/'), `Expected eased sinusoidal curve in ${p.zoomExpr}`);
    assert.ok(p.filters[0].includes('flags=lanczos'), 'Expected lanczos high-quality upscaling');
    assert.equal(p.zpWidth % 2, 0);
    assert.equal(p.zpHeight % 2, 0);
  }

  // Auto character bible via AI and deterministic fallback
  const lockedFromAi = await resolveAutoCharacterBible({
    existingBible: '',
    topic: 'Aarav and the Magic Lantern',
    niche: 'Stories',
    narrationSample: 'Aarav (boy in blue hoodie) and his sister Meera discover a glowing forest lantern.',
    visualArtStyle: '3d_pixar',
    speakerNames: ['Narrator', 'Aarav', 'Meera'],
    aiGenerateJson: async <T>() =>
      ({
        characterBible:
          'Aarav: 9-year-old boy with curly black hair and blue hoodie; Meera: 7-year-old girl in yellow scarf; warm glowing golden storybook forest palette.',
      }) as T,
  });
  assert.ok(lockedFromAi && lockedFromAi.includes('blue hoodie'));

  const prompt = buildSceneImagePrompt({
    sceneDescription: 'Aarav lifting the lantern beside ancient stone steps',
    sceneNumber: 2,
    totalScenes: 6,
    previousSceneVisual: 'Aarav and Meera standing at misty forest entrance',
    characterBible: lockedFromAi,
    visualArtStyle: '3d_pixar',
    format: '9:16',
  });
  assert.ok(prompt.includes('Scene 2 of 6'));
  assert.ok(prompt.includes('KEEP IDENTICAL'));
  assert.ok(prompt.includes('Flow seamlessly from prior frame'));
});

test('Autopilot multi-part series planner tracks episode progression, prior recap, and finale wrap', () => {
  const part1 = buildAutopilotSeriesEpisodePlan({
    niche: 'Stories',
    channelId: 'ch-1',
    seriesConfig: {
      enabled: true,
      seriesTitle: 'Gaon Ka Rahasya',
      totalParts: 3,
      currentPart: 1,
    },
  });
  assert.equal(part1.title, 'Gaon Ka Rahasya — Part 1/3');
  assert.ok(part1.seriesContext?.includes('EPISODE 1 OF 3'));
  assert.equal(part1.nextSeriesConfig?.currentPart, 2);

  const part2 = buildAutopilotSeriesEpisodePlan({
    niche: 'Stories',
    channelId: 'ch-1',
    seriesConfig: {
      ...part1.nextSeriesConfig!,
      previousSummary: 'Part 1: Aarav heard footsteps near the old banyan temple.',
    },
  });
  assert.equal(part2.title, 'Gaon Ka Rahasya — Part 2/3');
  assert.ok(part2.seriesContext?.includes('Aarav heard footsteps'));
  assert.equal(part2.nextSeriesConfig?.currentPart, 3);

  const part3 = buildAutopilotSeriesEpisodePlan({
    niche: 'Stories',
    channelId: 'ch-1',
    seriesConfig: part2.nextSeriesConfig,
  });
  assert.equal(part3.title, 'Gaon Ka Rahasya — Part 3/3');
  assert.ok(part3.seriesContext?.includes('FINAL Part 3 of 3'));
  assert.equal(part3.nextSeriesConfig?.currentPart, 1, 'After final part, series wraps cleanly back to Part 1');
});














