import { execFile } from 'node:child_process';
import fs from 'node:fs/promises';
import { promisify } from 'node:util';
import { config } from '../config/env.js';
import { resolveConfinedPath } from '../security/urlGuard.js';
import { sanitizeSubtitleDisplayText } from './narrationSanitizer.js';
import {
  buildVoiceFxAudioFilter,
  normalizeVoiceFx,
  type VoiceFxPreset,
} from './voiceService.js';
import {
  alignFullScriptWordsGlobally,
  distributeWordsAcrossSpeechIntervals,
  isSpeechIntervalsCoverageValid,
  isWhisperWordCoverageValid,
  type AudioSpeechInterval,
  type SceneTimingHint,
  type WordTimestamp,
} from './whisperAlignService.js';
import {
  buildAssRoundedRectDrawing,
  computeBrandWatermarkLayout,
  writeBrandWatermarkAssets,
  type WatermarkPosition,
  type WatermarkSize,
} from './brandWatermarkGenerator.js';
import {
  isEmphasisPowerWord,
  normalizeSubtitleFont,
  normalizeSubtitleScriptMode,
  resolveAssFontName,
  transliterateDevanagariToHinglish,
  type SubtitleFontId,
  type SubtitleScriptMode,
} from './subtitleEnhancer.js';

const execFileAsync = promisify(execFile);

export interface TimelineSceneClip {
  sceneNumber: number;
  localMediaPath: string;
  mediaType: 'video' | 'image';
  durationSec: number;
  subtitleText: string;
  transition: string;
  speakerHighlightColor?: string;
}

export type SubtitlePresetId =
  | 'mrbeast'
  | 'hormozi'
  | 'capcut_pill'
  | 'word_pop'
  | 'neon_glow'
  | 'cinematic_gold'
  | 'classic';

export type EditingPacePreset = 'viral_fast' | 'balanced' | 'cinematic';
export type ColorGradePreset = 'vibrant' | 'dark_moody' | 'teal_orange' | 'clean';
export type SceneTransitionEffect =
  | 'punch'
  | 'slide_left'
  | 'slide_right'
  | 'slide_up'
  | 'zoom'
  | 'flash'
  | 'fade';

const VIRAL_TRANSITION_CYCLE: SceneTransitionEffect[] = [
  'slide_left',
  'punch',
  'slide_right',
  'zoom',
  'flash',
  'slide_up',
];

const BALANCED_TRANSITION_CYCLE: SceneTransitionEffect[] = [
  'slide_left',
  'zoom',
  'slide_right',
  'fade',
  'punch',
  'slide_up',
];

const CINEMATIC_TRANSITION_CYCLE: SceneTransitionEffect[] = [
  'fade',
  'zoom',
  'slide_left',
  'fade',
  'slide_right',
];

/**
 * Resolves a distinct, frame-exact visual transition for every scene cut so consecutive
 * shots switch dynamically (whip slides, zoom punch, surge, camera flash, or smooth fade)
 * without ever shifting audio/subtitle alignment.
 */
export function resolveSceneTransitionStyle(
  rawTransition: string | undefined,
  sceneIndex: number,
  pace: EditingPacePreset,
  prevEffect?: SceneTransitionEffect | null
): SceneTransitionEffect {
  if (sceneIndex === 0) {
    return pace === 'cinematic' ? 'fade' : 'punch';
  }
  const normalized = (rawTransition || '').trim().toLowerCase();
  const cycle =
    pace === 'viral_fast'
      ? VIRAL_TRANSITION_CYCLE
      : pace === 'cinematic'
        ? CINEMATIC_TRANSITION_CYCLE
        : BALANCED_TRANSITION_CYCLE;

  let chosen: SceneTransitionEffect;
  if (normalized === 'slide_left' || normalized === 'swipe_left') {
    chosen = 'slide_left';
  } else if (normalized === 'slide_right' || normalized === 'swipe_right') {
    chosen = 'slide_right';
  } else if (normalized === 'slide_up' || normalized === 'swipe_up') {
    chosen = 'slide_up';
  } else if (normalized === 'slide' || normalized === 'swipe' || normalized === 'whip') {
    const slideVariants: SceneTransitionEffect[] = ['slide_left', 'slide_right', 'slide_up'];
    chosen = slideVariants[sceneIndex % slideVariants.length];
  } else if (normalized === 'punch') {
    chosen = 'punch';
  } else if (normalized === 'flash') {
    chosen = 'flash';
  } else if (normalized === 'zoom') {
    chosen = 'zoom';
  } else if (normalized === 'fade' || normalized === 'dip') {
    chosen = 'fade';
  } else {
    chosen = cycle[(sceneIndex - 1) % cycle.length];
  }

  // Prevent monotonous back-to-back identical transitions on consecutive cuts
  if (prevEffect && chosen === prevEffect) {
    const idxInCycle = cycle.indexOf(chosen);
    chosen = cycle[(idxInCycle + 1 + sceneIndex) % cycle.length];
    if (chosen === prevEffect) {
      chosen = cycle[(idxInCycle + 2) % cycle.length];
    }
  }
  return chosen;
}

export interface SubtitleStyleConfig {
  enabled: boolean;
  burnIn: boolean;
  preset?: SubtitlePresetId;
  fontStyle?: SubtitleFontId;
  scriptMode?: SubtitleScriptMode;
  keywordEmphasis?: boolean;
  colorCodeSubtitles?: boolean;
  fontSize: number;
  primaryColor: string;
  highlightColor?: string;
  outlineColor: string;
  position: 'bottom_safe' | 'center' | 'top_safe';
}

export interface RenderVideoRequest {
  workDir: string;
  clips: TimelineSceneClip[];
  narrationAudioPath: string;
  totalNarrationDurationSec: number;
  format: '9:16' | '16:9' | '1:1';
  qualityPreset: '720p' | '1080p';
  subtitleStyle: SubtitleStyleConfig;
  editingPace?: EditingPacePreset;
  colorGrade?: ColorGradePreset;
  hookBannerText?: string | null;
  whisperWords?: WordTimestamp[];
  speechIntervals?: AudioSpeechInterval[];
  geminiSceneTimings?: SceneTimingHint[];
  backgroundMusicPath?: string | null;
  musicVolume?: number;
  narrationVolume?: number;
  sfxVolume?: number;
  duckingEnabled?: boolean;
  voiceFx?: VoiceFxPreset;
  sfxEnabled?: boolean;
  hookBoomPath?: string | null;
  whooshPath?: string | null;
  watermarkEnabled?: boolean;
  watermarkText?: string | null;
  watermarkPosition?: WatermarkPosition;
  watermarkOpacity?: number;
  watermarkSize?: WatermarkSize;
  outroBrandingEnabled?: boolean;
  outroBrandingText?: string | null;
  subscribeCtaEnabled?: boolean;
}

export interface RenderVideoOutput {
  finalVideoPath: string;
  srtPath: string;
  width: number;
  height: number;
  durationSec: number;
  fileSizeBytes: number;
}

export function resolveOutputDimensions(
  format: '9:16' | '16:9' | '1:1',
  qualityPreset: '720p' | '1080p'
): { width: number; height: number } {
  const high = qualityPreset === '1080p';
  switch (format) {
    case '9:16':
      return high ? { width: 1080, height: 1920 } : { width: 720, height: 1280 };
    case '16:9':
      return high ? { width: 1920, height: 1080 } : { width: 1280, height: 720 };
    case '1:1':
      return high ? { width: 1080, height: 1080 } : { width: 720, height: 720 };
  }
}

export interface SmoothMotionZoompanResult {
  motionProfile: string;
  zoomExpr: string;
  panXExpr: string;
  panYExpr: string;
  zpWidth: number;
  zpHeight: number;
  filters: string[];
}

/**
 * Generates smooth, eased Ken Burns & parallax-like camera motion for still images and
 * AI-generated story frames so consecutive scenes glide organically instead of stiff static holds.
 */
export function buildSmoothMotionZoompanFilter(params: {
  clipIndex: number;
  transitionEffect: SceneTransitionEffect;
  pace: EditingPacePreset;
  frames: number;
  transFrames: number;
  width: number;
  height: number;
  fps: number;
}): SmoothMotionZoompanResult {
  const safeFrames = Math.max(2, Math.round(params.frames));
  const safeTrans = Math.max(2, Math.round(params.transFrames));
  const denom = Math.max(1, safeFrames - 1);
  // Smooth sinusoidal ease-in-out curve [0..1] across the scene duration
  const easeCurve = `(0.5-0.5*cos(PI*min(1,on/${denom})))`;
  // Overscan ~1.26x kept under 512 MB RAM ceiling while giving generous pan room
  const zpWidth = Math.ceil((params.width * 1.26) / 2) * 2;
  const zpHeight = Math.ceil((params.height * 1.26) / 2) * 2;
  const driftSign = params.clipIndex % 2 === 0 ? '+' : '-';

  let motionProfile = 'dolly_in';
  let zoomExpr = `1.02+0.12*${easeCurve}`;
  let panXExpr = `iw/2-(iw/zoom/2)${driftSign}(iw-iw/zoom)*0.16*${easeCurve}`;
  let panYExpr = `ih/2-(ih/zoom/2)`;

  switch (params.transitionEffect) {
    case 'punch':
      motionProfile = 'punch_dolly';
      zoomExpr = `1.05+0.18*pow(1-min(1,on/${safeTrans}),3)+0.09*${easeCurve}`;
      panXExpr = `iw/2-(iw/zoom/2)${driftSign}(iw-iw/zoom)*0.12*${easeCurve}`;
      panYExpr = `ih/2-(ih/zoom/2)`;
      break;
    case 'slide_left':
      motionProfile = 'pan_left_drift';
      zoomExpr = `1.15+0.06*${easeCurve}`;
      panXExpr = `iw/2-(iw/zoom/2)+(iw-iw/zoom)*(0.45*pow(1-min(1,on/${safeTrans}),3)-0.22*${easeCurve})`;
      panYExpr = `ih/2-(ih/zoom/2)`;
      break;
    case 'slide_right':
      motionProfile = 'pan_right_drift';
      zoomExpr = `1.15+0.06*${easeCurve}`;
      panXExpr = `iw/2-(iw/zoom/2)+(iw-iw/zoom)*(-0.45*pow(1-min(1,on/${safeTrans}),3)+0.22*${easeCurve})`;
      panYExpr = `ih/2-(ih/zoom/2)`;
      break;
    case 'slide_up':
      motionProfile = 'pedestal_rise';
      zoomExpr = `1.14+0.06*${easeCurve}`;
      panXExpr = `iw/2-(iw/zoom/2)`;
      panYExpr = `ih/2-(ih/zoom/2)+(ih-ih/zoom)*(0.42*pow(1-min(1,on/${safeTrans}),3)-0.22*${easeCurve})`;
      break;
    case 'zoom':
      motionProfile = 'eased_dolly_drift';
      zoomExpr = `1.02+0.15*${easeCurve}`;
      panXExpr = `iw/2-(iw/zoom/2)${driftSign}(iw-iw/zoom)*0.18*${easeCurve}`;
      panYExpr = `ih/2-(ih/zoom/2)-(ih-ih/zoom)*0.08*${easeCurve}`;
      break;
    case 'flash':
      motionProfile = 'pull_back_reveal';
      zoomExpr = `1.16-0.12*${easeCurve}`;
      panXExpr = `iw/2-(iw/zoom/2)${driftSign}(iw-iw/zoom)*0.14*${easeCurve}`;
      panYExpr = `ih/2-(ih/zoom/2)`;
      break;
    case 'fade':
    default: {
      const variant = params.clipIndex % 4;
      if (variant === 0) {
        motionProfile = 'cinematic_zoom_in';
        zoomExpr = `1.02+0.13*${easeCurve}`;
        panXExpr = `iw/2-(iw/zoom/2)+(iw-iw/zoom)*0.15*${easeCurve}`;
      } else if (variant === 1) {
        motionProfile = 'cinematic_zoom_out';
        zoomExpr = `1.16-0.12*${easeCurve}`;
        panXExpr = `iw/2-(iw/zoom/2)-(iw-iw/zoom)*0.15*${easeCurve}`;
      } else if (variant === 2) {
        motionProfile = 'diagonal_float_up';
        zoomExpr = `1.12+0.05*${easeCurve}`;
        panXExpr = `iw/2-(iw/zoom/2)+(iw-iw/zoom)*(0.18-0.36*${easeCurve})`;
        panYExpr = `ih/2-(ih/zoom/2)+(ih-ih/zoom)*(0.15-0.30*${easeCurve})`;
      } else {
        motionProfile = 'diagonal_float_down';
        zoomExpr = `1.12+0.05*${easeCurve}`;
        panXExpr = `iw/2-(iw/zoom/2)+(iw-iw/zoom)*(-0.18+0.36*${easeCurve})`;
        panYExpr = `ih/2-(ih/zoom/2)+(ih-ih/zoom)*(-0.14+0.28*${easeCurve})`;
      }
      break;
    }
  }

  return {
    motionProfile,
    zoomExpr,
    panXExpr,
    panYExpr,
    zpWidth,
    zpHeight,
    filters: [
      `scale=${zpWidth}:${zpHeight}:force_original_aspect_ratio=increase:flags=lanczos`,
      `crop=${zpWidth}:${zpHeight}`,
      `zoompan=z='${zoomExpr}':x='${panXExpr}':y='${panYExpr}':d=${safeFrames}:s=${params.width}x${params.height}:fps=${params.fps}`,
    ],
  };
}

/**
 * Calibrates each scene's duration proportionally to its actual spoken text weight
 * so visuals and subtitles stay tightly synchronized with the TTS voiceover from start to finish.
 */
export function calibrateClipDurations(
  clips: TimelineSceneClip[],
  totalNarrationDurationSec: number
): TimelineSceneClip[] {
  const targetTotal = Math.max(totalNarrationDurationSec, 5);
  if (clips.length === 0) return [];

  const weights = clips.map((clip) => {
    const clean = sanitizeSubtitleDisplayText(clip.subtitleText || '');
    if (!clean) return Math.max(0.8, clip.durationSec);
    const words = clean.split(/\s+/).filter(Boolean).length;
    const chars = clean.replace(/\s+/g, '').length;
    // Blend word & character count so both English and Devanagari/CJK pacing stay accurate
    return Math.max(0.8, words * 0.65 + (chars / 5) * 0.35);
  });

  const sumWeight = weights.reduce((a, b) => a + b, 0) || 1;
  // Keep minimum scene cut nimble (0.65s) so short punch scenes do not push later captions late
  const minSceneSec = Math.min(0.65, targetTotal / clips.length);

  const rawDurations = weights.map((w) => Math.max(minSceneSec, (w / sumWeight) * targetTotal));
  const rawSum = rawDurations.reduce((a, b) => a + b, 0) || targetTotal;

  return clips.map((clip, idx) => ({
    ...clip,
    durationSec: (rawDurations[idx] / rawSum) * targetTotal,
  }));
}

function splitCaptionChunks(text: string, maxWordsPerChunk: number): string[] {
  const words = text.trim().split(/\s+/).filter(Boolean);
  if (words.length === 0) return [];
  const chunks: string[] = [];
  for (let i = 0; i < words.length; i += maxWordsPerChunk) {
    chunks.push(words.slice(i, i + maxWordsPerChunk).join(' '));
  }
  return chunks;
}

export interface AlignedClipTimeline {
  clips: TimelineSceneClip[];
  wordTimingsByScene: WordTimestamp[][];
  hasRealAudioSync: boolean;
}

/**
 * Checks whether an aligned scene timeline is structurally healthy and prevents the
 * classic "all scenes rush at the start, last frame freezes while voiceover continues"
 * failure caused by truncated/mismatched Whisper, Gemini, or silencedetect timestamps.
 */
export function isAlignedTimelineSane(
  alignedClips: TimelineSceneClip[],
  baselineClips: TimelineSceneClip[],
  wordTimingsByScene: WordTimestamp[][],
  safeTotal: number
): boolean {
  if (alignedClips.length !== baselineClips.length || alignedClips.length === 0) {
    return false;
  }

  // 1. Check that spoken words actually reach near the end of the audio track
  let lastWordEnd = 0;
  for (let i = wordTimingsByScene.length - 1; i >= 0; i--) {
    const arr = wordTimingsByScene[i];
    if (arr.length > 0) {
      lastWordEnd = arr[arr.length - 1].endSec;
      break;
    }
  }
  if (safeTotal >= 8 && lastWordEnd < safeTotal * 0.72) {
    return false;
  }

  // 2. Guard against the LAST scene absorbing a huge tail while earlier scenes got squashed
  if (alignedClips.length >= 3) {
    const lastIdx = alignedClips.length - 1;
    const lastDur = alignedClips[lastIdx].durationSec;
    const baseLastDur = Math.max(0.5, baselineClips[lastIdx].durationSec);
    if (
      baseLastDur < safeTotal * 0.25 &&
      lastDur > Math.max(baseLastDur * 2.4 + 2.5, 7.0)
    ) {
      return false;
    }
  }

  // 3. Guard against single-scene bloat, mass early compression, or cumulative timeline drift
  if (alignedClips.length >= 4) {
    let squashedCount = 0;
    let alignedCursor = 0;
    let baselineCursor = 0;
    const maxDriftSec = Math.max(8.0, safeTotal * 0.18);
    const midIdx = Math.floor(alignedClips.length / 2);

    for (let i = 0; i < alignedClips.length; i++) {
      const dur = alignedClips[i].durationSec;
      const baseDur = Math.max(0.5, baselineClips[i].durationSec);

      if (baseDur < safeTotal * 0.25 && dur > Math.max(baseDur * 2.6 + 3.0, 9.0)) {
        return false;
      }

      if (
        (baseDur >= 1.5 && dur < baseDur * 0.48) ||
        dur <= Math.min(0.65, baseDur * 0.38)
      ) {
        squashedCount++;
      }

      if (i > 0 && Math.abs(alignedCursor - baselineCursor) > maxDriftSec) {
        return false;
      }

      if (
        i === midIdx &&
        baselineCursor >= safeTotal * 0.42 &&
        alignedCursor < safeTotal * 0.25
      ) {
        return false;
      }

      alignedCursor += dur;
      baselineCursor += baseDur;
    }

    if (squashedCount > Math.floor(alignedClips.length * 0.3)) {
      return false;
    }
  }

  return true;
}

function buildCalibratedTimelineFromFlatWords(
  clips: TimelineSceneClip[],
  sceneWordArrays: string[][],
  flatAligned: WordTimestamp[],
  safeTotal: number,
  baselineClips: TimelineSceneClip[]
): AlignedClipTimeline | null {
  const expectedWords = sceneWordArrays.reduce((acc, arr) => acc + arr.length, 0);
  if (flatAligned.length !== expectedWords) return null;

  const wordTimingsByScene: WordTimestamp[][] = [];
  let offset = 0;
  for (const words of sceneWordArrays) {
    wordTimingsByScene.push(flatAligned.slice(offset, offset + words.length));
    offset += words.length;
  }

  const nonEmptyIndices = wordTimingsByScene
    .map((arr, idx) => (arr.length > 0 ? idx : -1))
    .filter((idx) => idx >= 0);

  if (nonEmptyIndices.length === 0) return null;

  const minGap = Math.min(0.25, safeTotal / Math.max(2, clips.length * 2));
  const sceneStarts = new Array<number>(clips.length + 1).fill(-1);
  sceneStarts[0] = 0;
  sceneStarts[clips.length] = safeTotal;

  for (let k = 1; k < nonEmptyIndices.length; k++) {
    const idx = nonEmptyIndices[k];
    const rawStart = wordTimingsByScene[idx][0].startSec;
    const maxRemainingScenes = clips.length - idx;
    const upperBound = Math.max(0, safeTotal - maxRemainingScenes * minGap);
    sceneStarts[idx] = Math.max(minGap, Math.min(upperBound, rawStart));
  }

  // Fill any rare empty-subtitle scenes cleanly between neighboring anchored boundaries
  let prevAnchor = 0;
  for (let i = 1; i <= clips.length; i++) {
    if (sceneStarts[i] >= 0) {
      const span = i - prevAnchor;
      if (span > 1) {
        const startVal = sceneStarts[prevAnchor];
        const endVal = Math.max(startVal + span * minGap, sceneStarts[i]);
        for (let m = prevAnchor + 1; m < i; m++) {
          sceneStarts[m] = startVal + ((endVal - startVal) * (m - prevAnchor)) / span;
        }
      }
      prevAnchor = i;
    }
  }

  // Enforce strict monotonicity without altering well-spaced spoken anchors
  for (let i = 1; i < clips.length; i++) {
    const lower = sceneStarts[i - 1] + minGap;
    const upper = safeTotal - (clips.length - i) * minGap;
    sceneStarts[i] = Math.min(upper, Math.max(lower, sceneStarts[i]));
  }

  const calibratedClips = clips.map((clip, idx) => ({
    ...clip,
    durationSec: Math.max(minGap, sceneStarts[idx + 1] - sceneStarts[idx]),
  }));

  if (!isAlignedTimelineSane(calibratedClips, baselineClips, wordTimingsByScene, safeTotal)) {
    return null;
  }

  return {
    clips: calibratedClips,
    wordTimingsByScene,
    hasRealAudioSync: true,
  };
}

/**
 * Computes a single unified timeline of spoken word timestamps AND matching scene cut
 * durations across the entire audio track so voiceover, burned ASS captions, exported SRT,
 * and scene cuts never drift apart.
 */
export function buildUnifiedAlignedTimeline(
  clips: TimelineSceneClip[],
  totalDurationSec: number,
  options?: {
    whisperWords?: WordTimestamp[];
    speechIntervals?: AudioSpeechInterval[];
    geminiSceneTimings?: SceneTimingHint[];
  }
): AlignedClipTimeline {
  const safeTotal = Math.max(
    1,
    totalDurationSec || clips.reduce((acc, c) => acc + Math.max(0.5, c.durationSec), 0)
  );
  const baselineClips = calibrateClipDurations(clips, safeTotal);
  const cleanTexts = clips.map((c) => sanitizeSubtitleDisplayText(c.subtitleText || ''));
  const sceneWordArrays = cleanTexts.map((t) => t.split(/\s+/).filter(Boolean));
  const flatWords = sceneWordArrays.flat();

  if (flatWords.length === 0) {
    return {
      clips: baselineClips,
      wordTimingsByScene: clips.map(() => []),
      hasRealAudioSync: false,
    };
  }

  const validWhisper =
    options?.whisperWords &&
    options.whisperWords.length >= 2 &&
    isWhisperWordCoverageValid(options.whisperWords, safeTotal)
      ? options.whisperWords
      : undefined;

  const validSpeechIntervals =
    options?.speechIntervals &&
    options.speechIntervals.length > 0 &&
    isSpeechIntervalsCoverageValid(options.speechIntervals, safeTotal)
      ? options.speechIntervals
      : undefined;

  const geminiHints = options?.geminiSceneTimings || [];
  const hintByScene = new Map(geminiHints.map((h) => [h.sceneNumber, h]));

  // Tier 1: Validated Whisper word alignment (strictly sanity-checked against collapse/tail-freeze)
  if (validWhisper) {
    const flatAligned = alignFullScriptWordsGlobally({
      scriptWords: flatWords,
      totalDurationSec: safeTotal,
      whisperWords: validWhisper,
      speechIntervals: validSpeechIntervals,
    });
    const built = buildCalibratedTimelineFromFlatWords(
      clips,
      sceneWordArrays,
      flatAligned,
      safeTotal,
      baselineClips
    );
    if (built) return built;
    console.warn(
      '[AutoTube Timeline] Rejected skewed Whisper scene distribution; falling back to acoustic/proportional sync.'
    );
  }

  // Tier 2: Gemini Audio Alignment scene hints (strictly sanity-checked)
  if (
    geminiHints.length > 0 &&
    clips.every((c, idx) => sceneWordArrays[idx].length === 0 || hintByScene.has(c.sceneNumber))
  ) {
    const intervals = validSpeechIntervals || [];
    const flatAligned: WordTimestamp[] = [];
    for (let i = 0; i < clips.length; i++) {
      const words = sceneWordArrays[i];
      if (words.length === 0) continue;
      const hint = hintByScene.get(clips[i].sceneNumber)!;
      const clippedIntervals = intervals
        .map((iv) => ({
          startSec: Math.max(hint.startSec, iv.startSec),
          endSec: Math.min(hint.endSec, iv.endSec),
        }))
        .filter((iv) => iv.endSec > iv.startSec + 0.05);
      const sceneWords = distributeWordsAcrossSpeechIntervals(
        words,
        clippedIntervals,
        hint.startSec,
        hint.endSec
      );
      flatAligned.push(...sceneWords);
    }
    const built = buildCalibratedTimelineFromFlatWords(
      clips,
      sceneWordArrays,
      flatAligned,
      safeTotal,
      baselineClips
    );
    if (built) return built;
    console.warn(
      '[AutoTube Timeline] Rejected skewed Gemini scene timings; falling back to acoustic/proportional sync.'
    );
  }

  // Tier 3: Validated FFmpeg acoustic speech bursts (strictly sanity-checked)
  if (validSpeechIntervals) {
    const flatAligned = alignFullScriptWordsGlobally({
      scriptWords: flatWords,
      totalDurationSec: safeTotal,
      speechIntervals: validSpeechIntervals,
    });
    const built = buildCalibratedTimelineFromFlatWords(
      clips,
      sceneWordArrays,
      flatAligned,
      safeTotal,
      baselineClips
    );
    if (built) return built;
    console.warn(
      '[AutoTube Timeline] Rejected skewed acoustic interval alignment; falling back to spoken-word proportional sync.'
    );
  }

  // Tier 4: Pure spoken-word proportional fallback (guaranteed scene-by-scene coverage across [0, safeTotal])
  const scaled = baselineClips;
  const wordTimingsByScene: WordTimestamp[][] = [];
  let cursorSec = 0;
  for (let i = 0; i < scaled.length; i++) {
    const words = sceneWordArrays[i];
    const dur = scaled[i].durationSec;
    if (words.length === 0) {
      wordTimingsByScene.push([]);
      cursorSec += dur;
      continue;
    }
    const totalChars = words.reduce((acc, w) => acc + Math.max(2, w.length), 0);
    let innerCursor = cursorSec;
    const mapped = words.map((word, wi) => {
      const slice = (Math.max(2, word.length) / totalChars) * dur;
      const s = innerCursor;
      const e = wi === words.length - 1 ? cursorSec + dur : innerCursor + slice;
      innerCursor += slice;
      return { word, startSec: s, endSec: Math.max(s + 0.08, e) };
    });
    wordTimingsByScene.push(mapped);
    cursorSec += dur;
  }

  return {
    clips: scaled,
    wordTimingsByScene,
    hasRealAudioSync: false,
  };
}

/**
 * Generates synchronized phrase-level SRT subtitles from audio-aligned word timings.
 */
export function buildSynchronizedSrt(
  clips: TimelineSceneClip[],
  options?: {
    totalDurationSec?: number;
    whisperWords?: WordTimestamp[];
    speechIntervals?: AudioSpeechInterval[];
    geminiSceneTimings?: SceneTimingHint[];
    precomputedTimeline?: AlignedClipTimeline;
    scriptMode?: SubtitleScriptMode;
  }
): string {
  const totalDur =
    options?.totalDurationSec ??
    clips.reduce((acc, c) => acc + Math.max(0.5, c.durationSec), 0);
  const aligned =
    options?.precomputedTimeline ?? buildUnifiedAlignedTimeline(clips, totalDur, options);
  const useHinglish = normalizeSubtitleScriptMode(options?.scriptMode) === 'hinglish';

  const entries: string[] = [];
  let index = 1;

  for (let sceneIdx = 0; sceneIdx < aligned.clips.length; sceneIdx++) {
    const rawClean = sanitizeSubtitleDisplayText(aligned.clips[sceneIdx].subtitleText || '');
    const cleanSubtitle = useHinglish ? transliterateDevanagariToHinglish(rawClean) : rawClean;
    const chunks = splitCaptionChunks(cleanSubtitle, 5);
    const sceneWords = aligned.wordTimingsByScene[sceneIdx] || [];
    if (chunks.length === 0 || sceneWords.length === 0) continue;

    let wordCursor = 0;
    for (let ci = 0; ci < chunks.length; ci++) {
      const chunkWordsCount = chunks[ci].split(/\s+/).filter(Boolean).length;
      const sliceWords = sceneWords.slice(wordCursor, wordCursor + chunkWordsCount);
      wordCursor += chunkWordsCount;
      if (sliceWords.length === 0) continue;

      const start = sliceWords[0].startSec;
      const rawEnd = sliceWords[sliceWords.length - 1].endSec;
      const end = Math.max(start + 0.25, rawEnd);
      entries.push(`${index}\n${formatSrtTime(start)} --> ${formatSrtTime(end)}\n${chunks[ci]}\n`);
      index++;
    }
  }

  return entries.join('\n');
}

export function normalizeSubtitlePreset(raw?: string | null): SubtitlePresetId {
  switch ((raw || '').trim().toLowerCase()) {
    case 'mrbeast':
    case 'bold_shorts':
      return 'mrbeast';
    case 'hormozi':
      return 'hormozi';
    case 'capcut_pill':
    case 'capcut':
    case 'pill_box':
    case 'pill':
      return 'capcut_pill';
    case 'word_pop':
    case 'one_word':
    case 'kinetic':
      return 'word_pop';
    case 'neon_glow':
    case 'neon':
      return 'neon_glow';
    case 'cinematic_gold':
    case 'gold':
      return 'cinematic_gold';
    case 'classic':
    case 'classic_clean':
    case 'minimal':
      return 'classic';
    default:
      return 'mrbeast';
  }
}

interface ResolvedAssPreset {
  preset: SubtitlePresetId;
  primaryHex: string;
  highlightColorsHex: string[];
  outlineHex: string;
  backAss: string;
  borderStyle: 1 | 3;
  fontMultiplier: number;
  outlineMultiplier: number;
  shadowMultiplier: number;
  uppercaseLatin: boolean;
  wordPopScale: number;
  maxWordsVertical: number;
  maxWordsHorizontal: number;
  dynamicWordHighlight: boolean;
  springPopAnimation: boolean;
  pillBoxMode: boolean;
  pillBgColorsHex?: string[];
  neonBlurPx?: number;
}

function resolveAssPreset(style: SubtitleStyleConfig): ResolvedAssPreset {
  const preset = normalizeSubtitlePreset(style.preset);
  switch (preset) {
    case 'mrbeast':
      return {
        preset,
        primaryHex: '#FFFFFF',
        highlightColorsHex: ['#FFE600', '#FF5500'],
        outlineHex: '#000000',
        backAss: '&H90000000',
        borderStyle: 1,
        fontMultiplier: 1.18,
        outlineMultiplier: 0.125,
        shadowMultiplier: 0.08,
        uppercaseLatin: true,
        wordPopScale: 114,
        maxWordsVertical: 3,
        maxWordsHorizontal: 4,
        dynamicWordHighlight: true,
        springPopAnimation: true,
        pillBoxMode: false,
      };
    case 'hormozi':
      return {
        preset,
        primaryHex: '#FFFFFF',
        highlightColorsHex: ['#39FF14', '#FFD700', '#00E5FF'],
        outlineHex: '#0A0A0A',
        backAss: '&HA0000000',
        borderStyle: 1,
        fontMultiplier: 1.15,
        outlineMultiplier: 0.115,
        shadowMultiplier: 0.075,
        uppercaseLatin: true,
        wordPopScale: 112,
        maxWordsVertical: 3,
        maxWordsHorizontal: 4,
        dynamicWordHighlight: true,
        springPopAnimation: true,
        pillBoxMode: false,
      };
    case 'capcut_pill':
      return {
        preset,
        primaryHex: '#101218',
        highlightColorsHex: ['#101218', '#FFFFFF', '#101218'],
        outlineHex: '#FFE600',
        backAss: '&H0000E6FF',
        borderStyle: 3,
        fontMultiplier: 1.12,
        outlineMultiplier: 0.18,
        shadowMultiplier: 0.0,
        uppercaseLatin: true,
        wordPopScale: 112,
        maxWordsVertical: 2,
        maxWordsHorizontal: 3,
        dynamicWordHighlight: true,
        springPopAnimation: true,
        pillBoxMode: true,
        pillBgColorsHex: ['#FFE600', '#0066FF', '#39FF14'],
      };
    case 'word_pop':
      return {
        preset,
        primaryHex: '#FFFFFF',
        highlightColorsHex: ['#FFE600', '#00F0FF', '#FF3B6B', '#39FF14'],
        outlineHex: '#000000',
        backAss: '&HA8000000',
        borderStyle: 1,
        fontMultiplier: 1.32,
        outlineMultiplier: 0.135,
        shadowMultiplier: 0.09,
        uppercaseLatin: true,
        wordPopScale: 118,
        maxWordsVertical: 1,
        maxWordsHorizontal: 1,
        dynamicWordHighlight: true,
        springPopAnimation: true,
        pillBoxMode: false,
      };
    case 'neon_glow':
      return {
        preset,
        primaryHex: '#F8FAFC',
        highlightColorsHex: ['#00F0FF', '#FF2E97'],
        outlineHex: '#0D0B26',
        backAss: '&H88140C2E',
        borderStyle: 1,
        fontMultiplier: 1.1,
        outlineMultiplier: 0.11,
        shadowMultiplier: 0.09,
        uppercaseLatin: true,
        wordPopScale: 110,
        maxWordsVertical: 3,
        maxWordsHorizontal: 5,
        dynamicWordHighlight: true,
        springPopAnimation: true,
        pillBoxMode: false,
        neonBlurPx: 2.2,
      };
    case 'cinematic_gold':
      return {
        preset,
        primaryHex: '#FFF8E7',
        highlightColorsHex: ['#FFB703'],
        outlineHex: '#000000',
        backAss: '&H99090D14',
        borderStyle: 3,
        fontMultiplier: 1.0,
        outlineMultiplier: 0.08,
        shadowMultiplier: 0.0,
        uppercaseLatin: false,
        wordPopScale: 105,
        maxWordsVertical: 4,
        maxWordsHorizontal: 6,
        dynamicWordHighlight: true,
        springPopAnimation: false,
        pillBoxMode: false,
      };
    case 'classic':
    default:
      return {
        preset: 'classic',
        primaryHex: style.primaryColor || '#FFFFFF',
        highlightColorsHex: [style.highlightColor || '#FFD43B'],
        outlineHex: style.outlineColor || '#000000',
        backAss: '&H78000000',
        borderStyle: 1,
        fontMultiplier: 1.0,
        outlineMultiplier: 0.085,
        shadowMultiplier: 0.04,
        uppercaseLatin: false,
        wordPopScale: 100,
        maxWordsVertical: 4,
        maxWordsHorizontal: 6,
        dynamicWordHighlight: false,
        springPopAnimation: false,
        pillBoxMode: false,
      };
  }
}

function sanitizeAssWord(word: string, uppercaseLatin: boolean): string {
  const cleaned = word.replace(/\\/g, '').replace(/[{}]/g, '').replace(/\r?\n/g, ' ').trim();
  if (!cleaned) return '';
  // Preserve Devanagari/non-Latin scripts untouched while uppercasing Latin/Hinglish punch words
  const hasNonLatin = /[^\x00-\x7F]/.test(cleaned);
  return uppercaseLatin && !hasNonLatin ? cleaned.toUpperCase() : cleaned;
}

export function normalizeEditingPace(raw?: string | null): EditingPacePreset {
  switch ((raw || '').trim().toLowerCase()) {
    case 'balanced':
    case 'normal':
      return 'balanced';
    case 'cinematic':
    case 'slow':
      return 'cinematic';
    case 'viral_fast':
    case 'fast':
    default:
      return 'viral_fast';
  }
}

export function normalizeColorGrade(raw?: string | null): ColorGradePreset {
  switch ((raw || '').trim().toLowerCase()) {
    case 'dark_moody':
    case 'dark':
    case 'moody':
      return 'dark_moody';
    case 'teal_orange':
    case 'cinematic':
      return 'teal_orange';
    case 'clean':
    case 'natural':
      return 'clean';
    case 'vibrant':
    default:
      return 'vibrant';
  }
}

export function buildColorGradeFilter(grade: ColorGradePreset): string {
  switch (grade) {
    case 'dark_moody':
      return 'eq=contrast=1.14:saturation=0.92:brightness=-0.02,colorbalance=bs=0.06:ms=-0.02:hs=-0.04,unsharp=5:5:0.45:5:5:0.0,vignette=PI/4.8';
    case 'teal_orange':
      return 'colorbalance=rs=-0.06:gs=0.02:bs=0.08:rh=0.09:gh=0.02:bh=-0.07,eq=contrast=1.10:saturation=1.15,unsharp=5:5:0.40:5:5:0.0,vignette=PI/6';
    case 'clean':
      return 'eq=contrast=1.04:saturation=1.07,unsharp=3:3:0.30:3:3:0.0';
    case 'vibrant':
    default:
      return 'eq=contrast=1.09:saturation=1.20:brightness=0.01,unsharp=5:5:0.45:5:5:0.0,vignette=PI/6';
  }
}

/**
 * Generates an Advanced SubStation Alpha (.ass) subtitle file with explicit PlayResX/PlayResY
 * matching the output video dimensions, optional Whisper word-level audio alignment,
 * optional 0-3s top-safe Hook Banner, and viral word-by-word color highlighting.
 */
export function buildSynchronizedAss(
  clips: TimelineSceneClip[],
  width: number,
  height: number,
  style: SubtitleStyleConfig,
  options?: {
    totalDurationSec?: number;
    whisperWords?: WordTimestamp[];
    speechIntervals?: AudioSpeechInterval[];
    geminiSceneTimings?: SceneTimingHint[];
    hookBannerText?: string | null;
    watermarkEnabled?: boolean;
    watermarkText?: string | null;
    watermarkPosition?: WatermarkPosition;
    watermarkOpacity?: number;
    watermarkSize?: WatermarkSize;
    outroBrandingEnabled?: boolean;
    outroBrandingText?: string | null;
    subscribeCtaEnabled?: boolean;
    precomputedTimeline?: AlignedClipTimeline;
  }
): string {
  const isVertical = height > width;
  const isSquare = Math.abs(height - width) < 40;
  const resolved = resolveAssPreset(style);

  // Responsive readable font size scaled directly to actual video resolution
  const baseFontSize = isVertical
    ? Math.round(width * 0.058)
    : isSquare
      ? Math.round(width * 0.052)
      : Math.round(height * 0.056);
  const scaleFactor = Math.max(0.75, Math.min(1.25, (style.fontSize || 44) / 44));
  const fontSize = Math.max(
    26,
    Math.min(92, Math.round(baseFontSize * scaleFactor * resolved.fontMultiplier))
  );

  const alignment =
    style.position === 'center' ? 5 : style.position === 'top_safe' ? 8 : 2;

  // Bottom-safe lower-third positioning: 16% from bottom on 9:16 (clears YouTube Shorts UI), 8% on 16:9
  const marginV =
    style.position === 'center'
      ? 0
      : style.position === 'top_safe'
        ? Math.round(height * 0.12)
        : isVertical
          ? Math.round(height * 0.16)
          : isSquare
            ? Math.round(height * 0.1)
            : Math.round(height * 0.08);

  const marginH = Math.round(width * 0.075);
  const outlinePx = Math.max(2, Math.round(fontSize * resolved.outlineMultiplier));
  const shadowPx =
    resolved.shadowMultiplier > 0 ? Math.max(1, Math.round(fontSize * resolved.shadowMultiplier)) : 0;

  const primaryAss = hexToAssColor(resolved.primaryHex, '00');
  const outlineAss = hexToAssColor(resolved.outlineHex, '00');
  const highlightAssList = resolved.highlightColorsHex.map((hex) => hexToAssColor(hex, '00'));

  const hookFontSize = Math.max(22, Math.round(fontSize * 0.62));
  const hookMarginV = isVertical ? Math.round(height * 0.08) : Math.round(height * 0.06);
  const ctaFontSize = Math.max(24, Math.round(fontSize * 0.58));
  const ctaMarginV = isVertical ? Math.round(height * 0.075) : Math.round(height * 0.055);

  const totalDur =
    options?.totalDurationSec ??
    clips.reduce((acc, c) => acc + Math.max(0.5, c.durationSec), 0);

  const brandLayout = computeBrandWatermarkLayout(width, height, totalDur, {
    watermarkEnabled: options?.watermarkEnabled,
    watermarkText: options?.watermarkText,
    watermarkPosition: options?.watermarkPosition,
    watermarkOpacity: options?.watermarkOpacity,
    watermarkSize: options?.watermarkSize,
    outroBrandingEnabled: options?.outroBrandingEnabled,
    outroBrandingText: options?.outroBrandingText,
  });

  const wmOpacity = brandLayout.config.watermarkOpacity;
  const wmTextAlpha = Math.round((1 - wmOpacity) * 255)
    .toString(16)
    .padStart(2, '0')
    .toUpperCase();
  const wmBgAlpha = Math.round((1 - wmOpacity * 0.8) * 255)
    .toString(16)
    .padStart(2, '0')
    .toUpperCase();
  const wmBorderAlpha = Math.round((1 - wmOpacity * 0.52) * 255)
    .toString(16)
    .padStart(2, '0')
    .toUpperCase();

  const wmFontSize = brandLayout.cornerLayout?.fontSize ?? Math.max(18, Math.round(fontSize * 0.44));
  const outroKickerSize = brandLayout.outroLayout?.kickerFontSize ?? 18;
  const outroTitleSize = brandLayout.outroLayout?.titleFontSize ?? 30;

  const scriptMode = normalizeSubtitleScriptMode(style.scriptMode);
  const useHinglish = scriptMode === 'hinglish';
  const fontStyle = normalizeSubtitleFont(style.fontStyle);
  const keywordEmphasisEnabled = style.keywordEmphasis !== false;
  const combinedRawSample = clips.map((c) => c.subtitleText || '').join(' ');
  const hasDevanagariCaption = !useHinglish && /[\u0900-\u097F]/.test(combinedRawSample);
  const captionFontName = resolveAssFontName(fontStyle, resolved.preset, hasDevanagariCaption);

  const header = [
    '[Script Info]',
    'ScriptType: v4.00+',
    `PlayResX: ${width}`,
    `PlayResY: ${height}`,
    'ScaledBorderAndShadow: yes',
    'WrapStyle: 2',
    '',
    '[V4+ Styles]',
    'Format: Name, Fontname, Fontsize, PrimaryColour, SecondaryColour, OutlineColour, BackColour, Bold, Italic, Underline, StrikeOut, ScaleX, ScaleY, Spacing, Angle, BorderStyle, Outline, Shadow, Alignment, MarginL, MarginR, MarginV, Encoding',
    `Style: Default,${captionFontName},${fontSize},${primaryAss},${highlightAssList[0]},${outlineAss},${resolved.backAss},-1,0,0,0,100,100,0,0,${resolved.borderStyle},${outlinePx},${shadowPx},${alignment},${marginH},${marginH},${marginV},1`,
    `Style: HookBanner,Noto Sans,${hookFontSize},&H0000E6FF,&H00FFFFFF,&H00000000,&HB0090D16,-1,0,0,0,100,100,0,0,3,${Math.max(2, Math.round(hookFontSize * 0.14))},0,8,${marginH},${marginH},${hookMarginV},1`,
    `Style: WatermarkBg,Noto Sans,10,&H${wmBgAlpha}140D0B,&H${wmBgAlpha}140D0B,&H${wmBorderAlpha}FFF000,&HFF000000,0,0,0,0,100,100,0,0,1,1.5,0,7,0,0,0,1`,
    `Style: Watermark,Noto Sans,${wmFontSize},&H${wmTextAlpha}FFFFFF,&H${wmTextAlpha}F8BD38,&H85000000,&H90000000,-1,0,0,0,100,100,0.4,0,1,1.5,1,4,0,0,0,1`,
    `Style: OutroBg,Noto Sans,10,&H200D0807,&H200D0807,&H45FFF000,&H90000000,0,0,0,0,100,100,0,0,1,2,2,7,0,0,0,1`,
    `Style: OutroKicker,Noto Sans,${outroKickerSize},&H00F8BD38,&H00FFFFFF,&H90000000,&H90000000,-1,0,0,0,100,100,3,0,1,1.5,0,8,0,0,0,1`,
    `Style: OutroTitle,Noto Sans,${outroTitleSize},&H00FFFFFF,&H00FFF000,&H75000000,&H90000000,-1,0,0,0,100,100,0.8,0,1,2,1,8,0,0,0,1`,
    `Style: SubscribeCta,Noto Sans,${ctaFontSize},&H00FFFFFF,&H0000E6FF,&H001818CC,&HCC1818E6,-1,0,0,0,100,100,1,0,3,${Math.max(3, Math.round(ctaFontSize * 0.18))},0,8,${marginH},${marginH},${ctaMarginV},1`,
    '',
    '[Events]',
    'Format: Layer, Start, End, Style, Name, MarginL, MarginR, MarginV, Effect, Text',
  ];

  const maxWords = isVertical ? resolved.maxWordsVertical : resolved.maxWordsHorizontal;
  const dialogueLines: string[] = [];

  const cleanBanner = sanitizeSubtitleDisplayText(options?.hookBannerText || '')
    .replace(/[{}\\]/g, '')
    .trim();
  if (cleanBanner) {
    const bannerOut = (/[^\x00-\x7F]/.test(cleanBanner) ? cleanBanner : cleanBanner.toUpperCase()).slice(0, 56);
    dialogueLines.push(
      `Dialogue: 1,0:00:00.00,0:00:03.10,HookBanner,,0,0,0,,{\\fad(120,220)}${bannerOut}`
    );
  }

  if (brandLayout.cornerLayout) {
    const c = brandLayout.cornerLayout;
    const pillDrawing = buildAssRoundedRectDrawing(c.pillX, c.pillY, c.pillW, c.pillH, c.pillRadius);
    dialogueLines.push(
      `Dialogue: 2,0:00:00.00,${formatAssTime(totalDur)},WatermarkBg,,0,0,0,,{\\an7\\pos(0,0)\\fad(220,220)\\p1}${pillDrawing}{\\p0}`
    );
    dialogueLines.push(
      `Dialogue: 3,0:00:00.00,${formatAssTime(totalDur)},Watermark,,0,0,0,,{\\an4\\pos(${c.textX},${c.textY})\\fad(220,220)}${brandLayout.config.watermarkText}`
    );
  }

  if (brandLayout.outroLayout) {
    const o = brandLayout.outroLayout;
    const cardDrawing = buildAssRoundedRectDrawing(o.cardX, o.cardY, o.cardW, o.cardH, o.cardRadius);
    const startStr = formatAssTime(o.outroStartSec);
    const endStr = formatAssTime(o.outroEndSec);
    dialogueLines.push(
      `Dialogue: 4,${startStr},${endStr},OutroBg,,0,0,0,,{\\an7\\pos(0,0)\\fad(320,200)\\p1}${cardDrawing}{\\p0}`
    );
    dialogueLines.push(
      `Dialogue: 5,${startStr},${endStr},OutroKicker,,0,0,0,,{\\an8\\pos(${o.kickerX},${o.kickerY})\\fad(320,200)}${o.kickerText}`
    );
    dialogueLines.push(
      `Dialogue: 6,${startStr},${endStr},OutroTitle,,0,0,0,,{\\an8\\pos(${o.titleX},${o.titleY})\\fad(320,200)}${o.mainText}`
    );
  }

  if (options?.subscribeCtaEnabled && totalDur >= 4.0) {
    const ctaStart = Math.max(3.2, totalDur - 3.6);
    dialogueLines.push(
      `Dialogue: 7,${formatAssTime(ctaStart)},${formatAssTime(totalDur)},SubscribeCta,,0,0,0,,{\\fad(180,250)\\t(0,220,\\fscx108\\fscy108)\\t(220,440,\\fscx100\\fscy100)}LIKE & SUBSCRIBE`
    );
  }

  const aligned =
    options?.precomputedTimeline ??
    buildUnifiedAlignedTimeline(clips, totalDur, {
      whisperWords: options?.whisperWords,
      speechIntervals: options?.speechIntervals,
      geminiSceneTimings: options?.geminiSceneTimings,
    });

  const emphasisPowerAss = hexToAssColor('#FF4D6D', '00');
  const pillBgAssList = (resolved.pillBgColorsHex || ['#FFE600']).map((hex) => hexToAssColor(hex, '00'));
  const neonBlurTag = resolved.neonBlurPx ? `\\blur${resolved.neonBlurPx}` : '';

  let globalWordIdx = 0;

  for (let sceneIdx = 0; sceneIdx < aligned.clips.length; sceneIdx++) {
    const rawCleanSub = sanitizeSubtitleDisplayText(aligned.clips[sceneIdx].subtitleText || '');
    const cleanSubtitle = useHinglish ? transliterateDevanagariToHinglish(rawCleanSub) : rawCleanSub;
    const chunks = splitCaptionChunks(cleanSubtitle, maxWords);
    const sceneWordTimings = aligned.wordTimingsByScene[sceneIdx] || [];
    const rawSceneColor = aligned.clips[sceneIdx].speakerHighlightColor;
    const sceneSpeakerHex =
      style.colorCodeSubtitles && rawSceneColor && /^#[0-9a-fA-F]{6}$/.test(rawSceneColor)
        ? rawSceneColor.toUpperCase()
        : null;
    const sceneSpeakerAss = sceneSpeakerHex ? hexToAssColor(sceneSpeakerHex, '00') : null;
    if (chunks.length === 0 || sceneWordTimings.length === 0) continue;

    let wordOffset = 0;
    for (let ci = 0; ci < chunks.length; ci++) {
      const rawChunkWords = chunks[ci].split(/\s+/).filter(Boolean);
      const alignedChunkSlice = sceneWordTimings.slice(wordOffset, wordOffset + rawChunkWords.length);
      wordOffset += rawChunkWords.length;

      const chunkWords: string[] = [];
      const chunkTimings: WordTimestamp[] = [];
      for (let wi = 0; wi < rawChunkWords.length; wi++) {
        const sanitized = sanitizeAssWord(rawChunkWords[wi], resolved.uppercaseLatin);
        if (!sanitized) continue;
        chunkWords.push(sanitized);
        if (alignedChunkSlice[wi]) {
          chunkTimings.push(alignedChunkSlice[wi]);
        }
      }

      if (chunkWords.length === 0 || chunkTimings.length === 0) continue;

      const chunkStart = chunkTimings[0].startSec;
      const chunkEnd = Math.max(chunkStart + 0.24, chunkTimings[chunkTimings.length - 1].endSec);

      // CapCut Pill-Box & 1-Word Kinetic Pop / Single-word chunks with crisp Spring Pop animation
      if (!resolved.dynamicWordHighlight || chunkWords.length === 1 || resolved.pillBoxMode) {
        if (resolved.pillBoxMode) {
          const paletteIdx = (globalWordIdx + ci) % pillBgAssList.length;
          const pillBgAss = sceneSpeakerAss || pillBgAssList[paletteIdx];
          const pillTextAss = sceneSpeakerHex
            ? hexToAssColor(sceneSpeakerHex === '#FF5252' ? '#FFFFFF' : '#101218', '00')
            : highlightAssList[paletteIdx % highlightAssList.length];
          const xPad = Math.max(10, Math.round(fontSize * 0.28));
          const yPad = Math.max(6, Math.round(fontSize * 0.14));
          const springAnim = `\\fscx92\\fscy92\\t(0,85,\\fscx112\\fscy112)\\t(85,180,\\fscx100\\fscy100)`;
          const textOut = `{\\3c${pillBgAss}&\\4c${pillBgAss}&\\xbord${xPad}\\ybord${yPad}\\c${pillTextAss}&${springAnim}}${chunkWords.join(' ')}`;
          dialogueLines.push(
            `Dialogue: 0,${formatAssTime(chunkStart)},${formatAssTime(chunkEnd)},Default,,0,0,0,,${textOut}`
          );
          globalWordIdx += chunkWords.length;
          continue;
        }

        const isPower = keywordEmphasisEnabled && isEmphasisPowerWord(chunkWords[0]);
        const activeColor =
          sceneSpeakerAss && !isPower
            ? sceneSpeakerAss
            : isPower
              ? emphasisPowerAss
              : highlightAssList[globalWordIdx % highlightAssList.length];
        const peakScale = Math.min(130, resolved.wordPopScale + (isPower ? 6 : 0));
        const animTag = resolved.springPopAnimation
          ? `\\fscx88\\fscy88\\t(0,80,\\fscx${peakScale}\\fscy${peakScale})\\t(80,175,\\fscx104\\fscy104)`
          : resolved.wordPopScale > 100
            ? `\\fscx${resolved.wordPopScale}\\fscy${resolved.wordPopScale}`
            : '';

        const textOut =
          resolved.dynamicWordHighlight && chunkWords.length === 1
            ? `{${neonBlurTag}\\c${activeColor}&${animTag}}${chunkWords[0]}{\\r}`
            : sceneSpeakerAss
              ? `{\\c${sceneSpeakerAss}&}${chunkWords.join(' ')}{\\r}`
              : chunkWords.join(' ');
        dialogueLines.push(
          `Dialogue: 0,${formatAssTime(chunkStart)},${formatAssTime(chunkEnd)},Default,,0,0,0,,${textOut}`
        );
        globalWordIdx += chunkWords.length;
        continue;
      }

      for (let wi = 0; wi < chunkWords.length; wi++) {
        const timing = chunkTimings[Math.min(wi, chunkTimings.length - 1)];
        const wStart = timing.startSec;
        const nextTiming = wi + 1 < chunkWords.length ? chunkTimings[Math.min(wi + 1, chunkTimings.length - 1)] : null;
        const wEnd =
          nextTiming && nextTiming.startSec > wStart + 0.05
            ? nextTiming.startSec
            : Math.max(wStart + 0.1, timing.endSec);

        const activeIsPower = keywordEmphasisEnabled && isEmphasisPowerWord(chunkWords[wi]);
        const hlColor = activeIsPower
          ? emphasisPowerAss
          : sceneSpeakerAss || highlightAssList[(globalWordIdx + wi) % highlightAssList.length];
        const peakScale = Math.min(126, resolved.wordPopScale + (activeIsPower ? 5 : 0));
        const popTag = resolved.springPopAnimation
          ? `\\t(0,80,\\fscx${peakScale}\\fscy${peakScale})\\t(80,180,\\fscx${Math.max(104, resolved.wordPopScale - 4)}\\fscy${Math.max(104, resolved.wordPopScale - 4)})`
          : resolved.wordPopScale > 100
            ? `\\fscx${resolved.wordPopScale}\\fscy${resolved.wordPopScale}`
            : '';

        const renderedLine = chunkWords
          .map((w, idx) => {
            if (idx === wi) {
              return `{${neonBlurTag}\\c${hlColor}&${popTag}}${w}{\\r}`;
            }
            if (keywordEmphasisEnabled && isEmphasisPowerWord(w)) {
              return `{\\c${highlightAssList[0]}&}${w}{\\r}`;
            }
            return w;
          })
          .join(' ');

        dialogueLines.push(
          `Dialogue: 0,${formatAssTime(wStart)},${formatAssTime(wEnd)},Default,,0,0,0,,${renderedLine}`
        );
      }

      globalWordIdx += chunkWords.length;
    }
  }

  return [...header, ...dialogueLines, ''].join('\n');
}

function hexToAssColor(hex: string, alphaHex = '00'): string {
  const clean = hex.replace('#', '').trim();
  if (/^[0-9a-fA-F]{6}$/.test(clean)) {
    const r = clean.slice(0, 2).toUpperCase();
    const g = clean.slice(2, 4).toUpperCase();
    const b = clean.slice(4, 6).toUpperCase();
    return `&H${alphaHex}${b}${g}${r}`;
  }
  return `&H${alphaHex}FFFFFF`;
}

function formatAssTime(totalSec: number): string {
  const clamped = Math.max(0, totalSec);
  const hours = Math.floor(clamped / 3600);
  const minutes = Math.floor((clamped % 3600) / 60);
  const seconds = Math.floor(clamped % 60);
  const cs = Math.min(99, Math.round((clamped - Math.floor(clamped)) * 100));
  return `${hours}:${String(minutes).padStart(2, '0')}:${String(seconds).padStart(2, '0')}.${String(cs).padStart(2, '0')}`;
}

function formatSrtTime(totalSec: number): string {
  const clamped = Math.max(0, totalSec);
  const hours = Math.floor(clamped / 3600);
  const minutes = Math.floor((clamped % 3600) / 60);
  const seconds = Math.floor(clamped % 60);
  const ms = Math.round((clamped - Math.floor(clamped)) * 1000);
  return `${String(hours).padStart(2, '0')}:${String(minutes).padStart(2, '0')}:${String(
    seconds
  ).padStart(2, '0')},${String(Math.min(999, ms)).padStart(3, '0')}`;
}

function isLowMemoryRenderEnv(): boolean {
  if (process.env.HIGH_MEMORY_WORKER === 'true') return false;
  if (process.env.LOW_MEMORY_RENDER === 'true') return true;
  // Render Free / Starter web containers default to 512 MB RAM
  return process.env.RENDER === 'true';
}

export interface RenderEncodingProfile {
  fps: number;
  x264Preset: 'ultrafast' | 'superfast' | 'veryfast';
  crf: string;
  maxRateArgs: string[];
  timeoutMs: number;
}

/**
 * Selects crisp high-speed encoding parameters scaled by duration & container RAM.
 * Keeps short-form videos at 30fps crisp quality while ensuring 3m-10m long-form renders
 * finish well ahead of timeouts and stay cleanly under Supabase's 50 MB upload cap on Render.
 */
export function resolveRenderEncodingProfile(params: {
  targetTotalSec: number;
  lowMem: boolean;
}): RenderEncodingProfile {
  const safeDur = Math.max(5, params.targetTotalSec);
  const isLongForm = safeDur > 120;
  const fps = params.lowMem && safeDur > 150 ? 24 : 30;
  const x264Preset: RenderEncodingProfile['x264Preset'] = params.lowMem
    ? isLongForm
      ? 'ultrafast'
      : 'superfast'
    : 'veryfast';
  const crf = params.lowMem ? (isLongForm ? '25' : '23') : '21';

  const maxRateArgs: string[] = [];
  if (params.lowMem && isLongForm) {
    // Keep total MP4 (video + 128k audio) comfortably under ~45 MB even for 5m-10m videos
    const maxVideoKbps = Math.max(520, Math.min(1800, Math.floor((42 * 8192) / safeDur) - 140));
    maxRateArgs.push('-maxrate', `${maxVideoKbps}k`, '-bufsize', `${Math.max(1200, maxVideoKbps * 2)}k`);
  }

  // Dynamic timeout: minimum 15 min, scaling up to 45 min for long documentaries
  const timeoutMs = Math.max(15 * 60 * 1000, Math.min(45 * 60 * 1000, Math.ceil(safeDur * 5.5) * 1000));
  return { fps, x264Preset, crf, maxRateArgs, timeoutMs };
}

/**
 * Renders the complete video using FFmpeg via execFile (never shell interpolation):
 * 1. Calibrates scene durations proportionally by spoken word weight to lock voiceover sync
 * 2. Normalizes each clip + burns ASS subtitles in a single pass (zero Pass-2 video re-encode)
 * 3. Concatenates normalized clips with zero re-encode (-c copy)
 * 4. Stream-copies video while mixing narration + ducked BGM + pre-mixed transition SFX
 * 5. Runs ffprobe quality verification on the output MP4
 */
export async function renderVideoWithFfmpeg(
  req: RenderVideoRequest
): Promise<RenderVideoOutput> {
  const lowMem = isLowMemoryRenderEnv();
  const effectiveQuality: '720p' | '1080p' = lowMem ? '720p' : req.qualityPreset;
  const { width, height } = resolveOutputDimensions(req.format, effectiveQuality);
  const targetTotal = Math.max(req.totalNarrationDurationSec, 5);
  const encProfile = resolveRenderEncodingProfile({ targetTotalSec: targetTotal, lowMem });
  const { fps, x264Preset, crf, maxRateArgs, timeoutMs } = encProfile;
  const threadFlags = lowMem
    ? ['-threads', '1', '-filter_threads', '1', '-filter_complex_threads', '1']
    : ['-threads', '2'];
  const x264Profile = x264Preset === 'ultrafast' ? 'baseline' : 'main';
  const x264MemParams = lowMem
    ? [
        '-x264-params',
        'rc-lookahead=8:ref=1:bframes=0:sync-lookahead=0:threads=1:repeat-headers=1',
        ...(maxRateArgs.length > 0 ? maxRateArgs : ['-bufsize', '2M']),
      ]
    : ['-x264-params', 'rc-lookahead=20:threads=2:repeat-headers=1', ...maxRateArgs];
  // Uniform Annex-B MPEG-TS segment encoding guarantees 100% identical H.264 SPS/PPS & BT.709 VUI
  // across JPEG images and stock videos so Android hardware MediaCodec never stalls on scene cuts.
  const uniformSegmentCodecArgs = [
    '-r',
    String(fps),
    '-pix_fmt',
    'yuv420p',
    '-color_range',
    'tv',
    '-colorspace',
    'bt709',
    '-color_primaries',
    'bt709',
    '-color_trc',
    'bt709',
    '-c:v',
    'libx264',
    '-profile:v',
    x264Profile,
    '-level:v',
    '4.0',
    '-preset',
    x264Preset,
    '-crf',
    crf,
    '-g',
    String(fps * 2),
    '-keyint_min',
    String(fps),
    ...x264MemParams,
    '-max_muxing_queue_size',
    '256',
    '-an',
    '-muxdelay',
    '0',
    '-muxpreload',
    '0',
    '-f',
    'mpegts',
  ];

  const pace = normalizeEditingPace(req.editingPace);
  const colorGrade = normalizeColorGrade(req.colorGrade);
  const gradeFilter = buildColorGradeFilter(colorGrade);

  const alignOpts = {
    totalDurationSec: targetTotal,
    whisperWords: req.whisperWords,
    speechIntervals: req.speechIntervals,
    geminiSceneTimings: req.geminiSceneTimings,
    hookBannerText: req.hookBannerText,
    watermarkEnabled: req.watermarkEnabled,
    watermarkText: req.watermarkText,
    watermarkPosition: req.watermarkPosition,
    watermarkOpacity: req.watermarkOpacity,
    watermarkSize: req.watermarkSize,
    outroBrandingEnabled: req.outroBrandingEnabled,
    outroBrandingText: req.outroBrandingText,
    subscribeCtaEnabled: req.subscribeCtaEnabled,
  };
  const unified = buildUnifiedAlignedTimeline(req.clips, targetTotal, alignOpts);
  const scaledClips = unified.clips;
  if (scaledClips.length > 0) {
    const durs = scaledClips.map((c) => c.durationSec);
    console.info(
      `[AutoTube Render] Timeline locked: ${scaledClips.length} scenes over ${targetTotal.toFixed(
        2
      )}s (sync=${unified.hasRealAudioSync}, min=${Math.min(...durs).toFixed(2)}s, max=${Math.max(
        ...durs
      ).toFixed(2)}s, last=${durs[durs.length - 1].toFixed(2)}s)`
    );
  }

  // 1. Write synchronized SRT, resolution-accurate ASS, and Yashora logo PNG overlays
  const srtPath = resolveConfinedPath(req.workDir, 'subtitles.srt');
  const assPath = resolveConfinedPath(req.workDir, 'subtitles.ass');
  const srtContent = buildSynchronizedSrt(scaledClips, {
    ...alignOpts,
    precomputedTimeline: unified,
    scriptMode: req.subtitleStyle.scriptMode,
  });
  const assContent = buildSynchronizedAss(
    req.subtitleStyle.enabled && req.subtitleStyle.burnIn ? scaledClips : [],
    width,
    height,
    req.subtitleStyle,
    req.subtitleStyle.enabled && req.subtitleStyle.burnIn
      ? { ...alignOpts, precomputedTimeline: unified }
      : alignOpts
  );
  const [, , brandAssets] = await Promise.all([
    fs.writeFile(srtPath, srtContent, 'utf8'),
    fs.writeFile(assPath, assContent, 'utf8'),
    writeBrandWatermarkAssets(req.workDir, width, height, targetTotal, {
      watermarkEnabled: req.watermarkEnabled,
      watermarkText: req.watermarkText,
      watermarkPosition: req.watermarkPosition,
      watermarkOpacity: req.watermarkOpacity,
      watermarkSize: req.watermarkSize,
      outroBrandingEnabled: req.outroBrandingEnabled,
      outroBrandingText: req.outroBrandingText,
    }),
  ]);

  const hasBrandOverlay =
    Boolean(brandAssets.cornerLayout) ||
    Boolean(brandAssets.outroLayout) ||
    Boolean(req.subscribeCtaEnabled);
  const burnSubtitles =
    hasBrandOverlay ||
    (req.subtitleStyle.enabled &&
      req.subtitleStyle.burnIn &&
      (srtContent.trim().length > 0 || Boolean(req.hookBannerText)));
  const escapedAss = assPath.replace(/\\/g, '/').replace(/:/g, '\\:').replace(/'/g, "\\'");

  // Helper to attach crisp Yashora corner & ending outro PNG logos in the same single-pass filter graph
  const buildLogoOverlayArgs = (
    baseFilters: string[],
    segStartSec: number,
    segDurSec: number
  ): { extraInputs: string[]; filterArgs: string[] } => {
    const segEndSec = segStartSec + segDurSec;
    const useCorner = Boolean(brandAssets.cornerLogoPath && brandAssets.cornerLayout);
    const useOutro = Boolean(
      brandAssets.outroLogoPath &&
        brandAssets.outroLayout &&
        segEndSec > brandAssets.outroLayout.outroStartSec &&
        segStartSec < brandAssets.outroLayout.outroEndSec
    );

    if (!useCorner && !useOutro) {
      return {
        extraInputs: [],
        filterArgs: ['-vf', [...baseFilters, 'format=yuv420p'].join(',')],
      };
    }

    const extraInputs: string[] = [];
    const graphParts: string[] = [`[0:v]${baseFilters.join(',')}[vbase]`];
    let currentPad = '[vbase]';
    let nextInputIdx = 1;

    if (useCorner && brandAssets.cornerLogoPath && brandAssets.cornerLayout) {
      extraInputs.push('-i', brandAssets.cornerLogoPath);
      const c = brandAssets.cornerLayout;
      const nextPad = '[vcorner]';
      graphParts.push(
        `${currentPad}[${nextInputIdx}:v]overlay=x=${c.logoX}:y=${c.logoY}:format=auto${nextPad}`
      );
      currentPad = nextPad;
      nextInputIdx += 1;
    }

    if (useOutro && brandAssets.outroLogoPath && brandAssets.outroLayout) {
      extraInputs.push('-i', brandAssets.outroLogoPath);
      const o = brandAssets.outroLayout;
      const localStart = Math.max(0, o.outroStartSec - segStartSec).toFixed(3);
      const localEnd = Math.min(segDurSec, o.outroEndSec - segStartSec).toFixed(3);
      const nextPad = '[voutro]';
      graphParts.push(
        `${currentPad}[${nextInputIdx}:v]overlay=x=${o.logoX}:y=${o.logoY}:format=auto:enable='between(t,${localStart},${localEnd})'${nextPad}`
      );
      currentPad = nextPad;
    }

    graphParts.push(`${currentPad}format=yuv420p[vout]`);
    return {
      extraInputs,
      filterArgs: ['-filter_complex', graphParts.join(';'), '-map', '[vout]'],
    };
  };

  // 2. Normalize every scene clip with cumulative frame-exact boundaries + single-pass ASS subtitle burn-in
  const normalizedPaths: string[] = [];
  const sceneCutOffsetsSec: number[] = [];
  let timelineCursor = 0;
  let renderedFrames = 0;
  const totalTargetFrames = Math.max(scaledClips.length, Math.round(targetTotal * fps));

  let prevTransitionEffect: SceneTransitionEffect | null = null;
  for (let idx = 0; idx < scaledClips.length; idx++) {
    const clip = scaledClips[idx];
    const clipStartSec = renderedFrames / fps;
    if (idx > 0) {
      sceneCutOffsetsSec.push(clipStartSec);
    }
    timelineCursor += clip.durationSec;

    const remainingClipsAfter = scaledClips.length - 1 - idx;
    const desiredEndFrame =
      idx === scaledClips.length - 1
        ? totalTargetFrames
        : Math.round(timelineCursor * fps);
    const targetEndFrame = Math.max(
      renderedFrames + 1,
      Math.min(totalTargetFrames - remainingClipsAfter, desiredEndFrame)
    );
    const clipFrames = Math.max(1, targetEndFrame - renderedFrames);
    const exactClipDurationSec = clipFrames / fps;
    renderedFrames = targetEndFrame;

    const outSegment = resolveConfinedPath(
      req.workDir,
      `seg_${String(idx + 1).padStart(3, '0')}.ts`
    );

    const transitionEffect = resolveSceneTransitionStyle(
      clip.transition,
      idx,
      pace,
      prevTransitionEffect
    );
    prevTransitionEffect = transitionEffect;

    // Ease-out transition window (4-8 frames = 0.13-0.27s) keeps cuts snappy with 0ms sync drift
    const transFrames = Math.min(
      pace === 'viral_fast' ? 7 : 9,
      Math.max(3, Math.floor(clipFrames * 0.28))
    );
    const transSec = (transFrames / fps).toFixed(3);
    const fadeDur = Math.min(0.18, Math.max(0.08, exactClipDurationSec * 0.12));

    if (clip.mediaType === 'image') {
      const frames = clipFrames;
      const motionFilter = buildSmoothMotionZoompanFilter({
        clipIndex: idx,
        transitionEffect,
        pace,
        frames,
        transFrames,
        width,
        height,
        fps,
      });

      const filters = [
        ...motionFilter.filters,
        'setsar=1',
        `fps=${fps}`,
        'setpts=PTS-STARTPTS',
        gradeFilter,
      ];
      if (transitionEffect === 'flash' && idx > 0) {
        filters.push('fade=t=in:st=0:d=0.10:color=white@0.65');
      } else if (transitionEffect === 'fade' || pace === 'cinematic') {
        const fadeOutStart = Math.max(0, exactClipDurationSec - fadeDur);
        filters.push(
          `fade=t=in:st=0:d=${fadeDur.toFixed(2)}`,
          `fade=t=out:st=${fadeOutStart.toFixed(2)}:d=${fadeDur.toFixed(2)}`
        );
      }
      if (burnSubtitles) {
        filters.push(
          `setpts=PTS+(${clipStartSec.toFixed(6)}/TB)`,
          `ass='${escapedAss}'`,
          'setpts=PTS-STARTPTS'
        );
      }
      const imgOverlay = buildLogoOverlayArgs(filters, clipStartSec, exactClipDurationSec);

      await runFfmpeg(
        [
          '-y',
          ...threadFlags,
          '-loop',
          '1',
          '-i',
          clip.localMediaPath,
          ...imgOverlay.extraInputs,
          '-frames:v',
          String(clipFrames),
          '-t',
          exactClipDurationSec.toFixed(6),
          ...imgOverlay.filterArgs,
          ...uniformSegmentCodecArgs,
          outSegment,
        ],
        timeoutMs
      );
    } else {
      const durSafe = Math.max(0.25, exactClipDurationSec).toFixed(3);
      const filters: string[] = [];

      const useFastCropMotion =
        transitionEffect === 'slide_left' ||
        transitionEffect === 'slide_right' ||
        transitionEffect === 'slide_up' ||
        targetTotal > 120 ||
        scaledClips.length > 35;

      if (useFastCropMotion) {
        // Static overscale + smooth cubic ease-out crop motion: 3-4x faster & lower RAM than eval=frame scale on 5-10m videos
        const slideW = Math.ceil((width * 1.18) / 2) * 2;
        const slideH = Math.ceil((height * 1.18) / 2) * 2;
        const xExpr =
          transitionEffect === 'slide_left'
            ? `(iw-ow)/2+(iw-ow)*0.48*pow(1-min(1\\,t/${transSec})\\,3)`
            : transitionEffect === 'slide_right'
              ? `(iw-ow)/2-(iw-ow)*0.48*pow(1-min(1\\,t/${transSec})\\,3)`
              : transitionEffect === 'punch' || transitionEffect === 'zoom'
                ? `(iw-ow)/2+(iw-ow)*0.22*(min(1\\,t/${durSafe})-0.5)`
                : `(iw-ow)/2`;
        const yExpr =
          transitionEffect === 'slide_up'
            ? `(ih-oh)/2+(ih-oh)*0.48*pow(1-min(1\\,t/${transSec})\\,3)`
            : transitionEffect === 'fade'
              ? `(ih-oh)/2+(ih-oh)*0.18*(min(1\\,t/${durSafe})-0.5)`
              : `(ih-oh)/2`;
        filters.push(
          `scale=${slideW}:${slideH}:force_original_aspect_ratio=increase`,
          `crop=${slideW}:${slideH}`,
          'setsar=1',
          `tpad=stop_mode=clone:stop_duration=${exactClipDurationSec.toFixed(3)}`,
          `fps=${fps}`,
          'setpts=PTS-STARTPTS',
          `crop=${width}:${height}:'${xExpr}':'${yExpr}'`,
          'setsar=1',
          gradeFilter
        );
      } else {
        let zoomScaleExpr: string;
        if (transitionEffect === 'punch') {
          zoomScaleExpr = `1.03+0.20*pow(1-min(1\\,t/${transSec})\\,3)+0.05*min(1\\,t/${durSafe})`;
        } else if (transitionEffect === 'zoom') {
          zoomScaleExpr = `1.0+0.15*min(1\\,t/${durSafe})`;
        } else if (transitionEffect === 'flash') {
          zoomScaleExpr = `1.12-0.08*min(1\\,t/${durSafe})`;
        } else {
          const zoomDelta = pace === 'viral_fast' ? 0.08 : 0.05;
          zoomScaleExpr =
            idx % 2 === 0
              ? `1.0+${zoomDelta}*min(1\\,t/${durSafe})`
              : `${(1.0 + zoomDelta).toFixed(2)}-${zoomDelta}*min(1\\,t/${durSafe})`;
        }

        filters.push(
          `scale=${width}:${height}:force_original_aspect_ratio=increase`,
          `crop=${width}:${height}`,
          'setsar=1',
          `tpad=stop_mode=clone:stop_duration=${exactClipDurationSec.toFixed(3)}`,
          `fps=${fps}`,
          'setpts=PTS-STARTPTS',
          `scale=w='trunc(${width}*(${zoomScaleExpr})/2)*2':h='trunc(${height}*(${zoomScaleExpr})/2)*2':eval=frame`,
          `crop=${width}:${height}:'(iw-ow)/2':'(ih-oh)/2'`,
          'setsar=1',
          gradeFilter
        );
      }

      if (transitionEffect === 'flash' && idx > 0) {
        filters.push('fade=t=in:st=0:d=0.10:color=white@0.65');
      } else if (transitionEffect === 'fade' || pace === 'cinematic') {
        const fadeOutStart = Math.max(0, exactClipDurationSec - fadeDur);
        filters.push(
          `fade=t=in:st=0:d=${fadeDur.toFixed(2)}`,
          `fade=t=out:st=${fadeOutStart.toFixed(2)}:d=${fadeDur.toFixed(2)}`
        );
      }
      if (burnSubtitles) {
        filters.push(
          `setpts=PTS+(${clipStartSec.toFixed(6)}/TB)`,
          `ass='${escapedAss}'`,
          'setpts=PTS-STARTPTS'
        );
      }
      const vidOverlay = buildLogoOverlayArgs(filters, clipStartSec, exactClipDurationSec);

      await runFfmpeg(
        [
          '-y',
          ...threadFlags,
          '-stream_loop',
          '-1',
          '-i',
          clip.localMediaPath,
          ...vidOverlay.extraInputs,
          '-frames:v',
          String(clipFrames),
          '-t',
          exactClipDurationSec.toFixed(6),
          ...vidOverlay.filterArgs,
          ...uniformSegmentCodecArgs,
          outSegment,
        ],
        timeoutMs
      );
    }

    normalizedPaths.push(outSegment);
  }

  // 3. Concatenate uniform Annex-B MPEG-TS segments via concat demuxer (zero re-encode, near-zero RAM)
  const concatListPath = resolveConfinedPath(req.workDir, 'concat_list.txt');
  const concatBody = normalizedPaths.map((p) => `file '${p.replace(/'/g, "'\\''")}'`).join('\n');
  await fs.writeFile(concatListPath, concatBody, 'utf8');

  const stitchedVideoPath = resolveConfinedPath(req.workDir, 'stitched_video.mp4');
  await runFfmpeg([
    '-y',
    '-f',
    'concat',
    '-safe',
    '0',
    '-i',
    concatListPath,
    '-c',
    'copy',
    '-avoid_negative_ts',
    'make_zero',
    '-movflags',
    '+faststart',
    stitchedVideoPath,
  ]);

  // Free disk/page-cache pressure from intermediate segment files right away
  await Promise.all(normalizedPaths.map((p) => fs.rm(p, { force: true }).catch(() => undefined)));

  // 4. Final pass: burn resolution-accurate ASS subtitles + mix narration + ducked BGM + transition SFX
  // Pre-mix hook boom + transition whooshes into one clean stereo WAV so the main video pass stays simple & low-RAM
  const sfxActive = req.sfxEnabled !== false;
  const validBoomPath =
    sfxActive && req.hookBoomPath && (await probeHasAudioStream(req.hookBoomPath))
      ? req.hookBoomPath
      : null;
  const validWhooshPath =
    sfxActive &&
    req.whooshPath &&
    sceneCutOffsetsSec.length > 0 &&
    (await probeHasAudioStream(req.whooshPath))
      ? req.whooshPath
      : null;
  const mixedSfxPath =
    validBoomPath || validWhooshPath
      ? await buildMixedSfxTrack({
          workDir: req.workDir,
          boomPath: validBoomPath,
          whooshPath: validWhooshPath,
          sceneCutOffsetsSec,
          totalDurationSec: targetTotal,
          sfxVolume: req.sfxVolume ?? 1.0,
        })
      : null;

  const hasValidMusic = req.backgroundMusicPath
    ? await probeHasAudioStream(req.backgroundMusicPath)
    : false;
  const hasValidSfx = mixedSfxPath ? await probeHasAudioStream(mixedSfxPath) : false;

  const finalVideoPath = resolveConfinedPath(req.workDir, 'final_output.mp4');
  const buildFinalPassArgs = (includeExtras: boolean): string[] => {
    const args: string[] = [
      '-y',
      ...threadFlags,
      '-i',
      stitchedVideoPath,
      '-i',
      req.narrationAudioPath,
    ];

    let nextInputIdx = 2;
    let musicInputIdx: number | null = null;
    let sfxInputIdx: number | null = null;

    if (includeExtras && hasValidMusic && req.backgroundMusicPath) {
      args.push('-stream_loop', '-1', '-i', req.backgroundMusicPath);
      musicInputIdx = nextInputIdx++;
    }
    if (includeExtras && hasValidSfx && mixedSfxPath) {
      args.push('-i', mixedSfxPath);
      sfxInputIdx = nextInputIdx++;
    }

    const filterParts: string[] = [];
    const videoMap = '0:v';

    const audioFmt = 'aformat=sample_fmts=fltp:sample_rates=44100:channel_layouts=stereo';
    const narVol = req.narrationVolume ?? 1.05;
    const voiceFxFilter = buildVoiceFxAudioFilter(normalizeVoiceFx(req.voiceFx));
    const voiceFxSegment = voiceFxFilter ? `${voiceFxFilter},` : '';
    const useDucking = musicInputIdx !== null && req.duckingEnabled !== false;
    const audioLayers: string[] = ['[nar]'];
    // FFmpeg filtergraph pads can only be consumed once: apply Studio Voice FX + dynaudnorm before ducking split
    filterParts.push(
      useDucking
        ? `[1:a]${audioFmt},${voiceFxSegment}volume=${narVol},dynaudnorm=f=150:g=15,asplit=2[nar][nar_pre];[nar_pre]${audioFmt}[nar_sc]`
        : `[1:a]${audioFmt},${voiceFxSegment}volume=${narVol},dynaudnorm=f=150:g=15[nar]`
    );

    if (musicInputIdx !== null) {
      const musVol = req.musicVolume ?? 0.16;
      const fadeOutStart = Math.max(0, targetTotal - 2);
      if (useDucking) {
        filterParts.push(
          `[${musicInputIdx}:a]${audioFmt},volume=${musVol},afade=t=in:st=0:d=1.2,afade=t=out:st=${fadeOutStart.toFixed(
            2
          )}:d=2[mus]`,
          `[mus][nar_sc]sidechaincompress=threshold=0.025:ratio=6:attack=20:release=240[ducked]`
        );
        audioLayers.push('[ducked]');
      } else {
        filterParts.push(
          `[${musicInputIdx}:a]${audioFmt},volume=${musVol},afade=t=in:st=0:d=1.2,afade=t=out:st=${fadeOutStart.toFixed(
            2
          )}:d=2[mus]`
        );
        audioLayers.push('[mus]');
      }
    }

    if (sfxInputIdx !== null) {
      filterParts.push(`[${sfxInputIdx}:a]${audioFmt}[sfx]`);
      audioLayers.push('[sfx]');
    }

    let audioMap = '[nar]';
    if (audioLayers.length > 1) {
      filterParts.push(
        `${audioLayers.join('')}amix=inputs=${audioLayers.length}:duration=first:normalize=0:dropout_transition=2[aout]`
      );
      audioMap = '[aout]';
    }

    if (filterParts.length > 0) {
      args.push('-filter_complex', filterParts.join(';'));
    }

    // Video segments already have subtitles burned in during Pass 1 -> stream-copy video in ~3s with zero re-encode!
    args.push('-map', videoMap, '-map', audioMap, '-c:v', 'copy');

    args.push(
      '-c:a',
      'aac',
      '-b:a',
      lowMem ? '128k' : '192k',
      '-ar',
      '44100',
      '-max_muxing_queue_size',
      '256',
      '-movflags',
      '+faststart',
      '-shortest',
      finalVideoPath
    );
    return args;
  };

  try {
    await runFfmpeg(buildFinalPassArgs(true), timeoutMs);
  } catch (err) {
    if (hasValidMusic || hasValidSfx) {
      await runFfmpeg(buildFinalPassArgs(false), timeoutMs);
    } else {
      throw err;
    }
  }
  await fs.rm(stitchedVideoPath, { force: true }).catch(() => undefined);
  if (mixedSfxPath) {
    await fs.rm(mixedSfxPath, { force: true }).catch(() => undefined);
  }

  // 5. Quality check via ffprobe
  const stats = await fs.stat(finalVideoPath);
  const verifiedDuration = await verifyRenderedMp4(finalVideoPath);

  return {
    finalVideoPath,
    srtPath,
    width,
    height,
    durationSec: verifiedDuration,
    fileSizeBytes: stats.size,
  };
}

async function resolveThumbnailFontPath(text: string): Promise<string> {
  const hasDevanagari = /[\u0900-\u097F]/.test(text);
  const candidates = hasDevanagari
    ? [
        '/usr/share/fonts/truetype/noto/NotoSansDevanagari-Bold.ttf',
        '/usr/share/fonts/truetype/lohit-devanagari/Lohit-Devanagari.ttf',
        '/usr/share/fonts/truetype/noto/NotoSans-Bold.ttf',
        '/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf',
      ]
    : [
        '/usr/share/fonts/truetype/noto/NotoSans-Bold.ttf',
        '/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf',
      ];
  for (const candidate of candidates) {
    try {
      await fs.access(candidate);
      return candidate;
    } catch {
      // try next installed font
    }
  }
  return '/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf';
}

export interface ThumbnailVariationResult {
  styleId: 'viral_yellow' | 'crimson_alert' | 'cyber_cyan';
  label: string;
  localPath: string;
  seekSec: number;
}

/**
 * Generates a YouTube-compliant 16:9 (1280x720) high-contrast thumbnail from the rendered video
 * with a dark cinematic bottom gradient and bold readable headline overlay.
 */
export async function generateThumbnailFromVideo(params: {
  workDir: string;
  videoPath: string;
  headlineText: string;
  seekSec?: number;
  styleId?: 'viral_yellow' | 'crimson_alert' | 'cyber_cyan';
  outputFileName?: string;
}): Promise<string> {
  const thumbPath = resolveConfinedPath(
    params.workDir,
    params.outputFileName || 'thumbnail_1280x720.jpg'
  );
  const hasNonLatin = /[^\x00-\x7F]/.test(params.headlineText);
  const safeHeadline = sanitizeSubtitleDisplayText(params.headlineText)
    .replace(/[':\\]/g, '')
    .replace(/\s+/g, ' ')
    .trim();
  const formattedHeadline = (hasNonLatin ? safeHeadline : safeHeadline.toUpperCase()).slice(0, 36);
  const fontFile = await resolveThumbnailFontPath(formattedHeadline);
  const seekPos = Math.max(0.5, params.seekSec ?? 2.4).toFixed(2);
  const styleId = params.styleId || 'viral_yellow';

  const palette =
    styleId === 'crimson_alert'
      ? {
          topColor: '0xFF3B30',
          bottomColor: '0xFFFFFF',
          eq: 'eq=contrast=1.26:saturation=1.18:brightness=-0.03',
          bannerColor: '0x990014@0.72',
        }
      : styleId === 'cyber_cyan'
        ? {
            topColor: '0x00F0FF',
            bottomColor: '0xFFE600',
            eq: 'eq=contrast=1.20:saturation=1.32:brightness=0.0',
            bannerColor: '0x051526@0.72',
          }
        : {
            topColor: '0xFFE600',
            bottomColor: '0xFFFFFF',
            eq: 'eq=contrast=1.22:saturation=1.28:brightness=-0.02',
            bannerColor: 'black@0.65',
          };

  // Two-tone stacked viral headline split on half of words for high CTR pop
  const headlineWords = formattedHeadline.split(' ').filter(Boolean);
  const mid = Math.ceil(headlineWords.length / 2);
  const topLine = headlineWords.slice(0, mid).join(' ');
  const bottomLine = headlineWords.slice(mid).join(' ');

  const textFilters = bottomLine
    ? [
        `drawtext=fontfile=${fontFile}:text='${topLine}':fontcolor=${palette.topColor}:fontsize=64:borderw=5:bordercolor=black:shadowcolor=black@0.85:shadowx=3:shadowy=4:x=(w-text_w)/2:y=505`,
        `drawtext=fontfile=${fontFile}:text='${bottomLine}':fontcolor=${palette.bottomColor}:fontsize=66:borderw=5:bordercolor=black:shadowcolor=black@0.85:shadowx=3:shadowy=4:x=(w-text_w)/2:y=585`,
      ]
    : [
        `drawtext=fontfile=${fontFile}:text='${topLine}':fontcolor=${palette.topColor}:fontsize=68:borderw=5:bordercolor=black:shadowcolor=black@0.85:shadowx=3:shadowy=4:x=(w-text_w)/2:y=545`,
      ];

  const vf = [
    'scale=1280:720:force_original_aspect_ratio=increase',
    'crop=1280:720',
    palette.eq,
    'unsharp=5:5:0.55:5:5:0.0',
    'vignette=PI/5',
    'drawbox=x=0:y=420:w=1280:h=300:color=black@0.38:t=fill',
    `drawbox=x=0:y=495:w=1280:h=225:color=${palette.bannerColor}:t=fill`,
    ...textFilters,
  ].join(',');

  await runFfmpeg([
    '-y',
    '-threads',
    '1',
    '-ss',
    seekPos,
    '-i',
    params.videoPath,
    '-frames:v',
    '1',
    '-vf',
    vf,
    '-q:v',
    '2',
    thumbPath,
  ]);

  return thumbPath;
}

/**
 * Thumbnail Studio: generates 3 distinct high-CTR thumbnail variations sampled across different
 * moments of the rendered video with editable headline text and distinct color palettes.
 */
export async function generateThumbnailVariationsFromVideo(params: {
  workDir: string;
  videoPath: string;
  headlineText: string;
  durationSec?: number;
}): Promise<ThumbnailVariationResult[]> {
  const probedDur =
    params.durationSec && params.durationSec > 1
      ? params.durationSec
      : await verifyRenderedMp4(params.videoPath).catch(() => 10);
  const safeDur = Math.max(2, probedDur);

  const specs: Array<{
    styleId: 'viral_yellow' | 'crimson_alert' | 'cyber_cyan';
    label: string;
    ratio: number;
  }> = [
    { styleId: 'viral_yellow', label: 'Viral Gold', ratio: 0.18 },
    { styleId: 'crimson_alert', label: 'Crimson Impact', ratio: 0.50 },
    { styleId: 'cyber_cyan', label: 'Neon Cyber', ratio: 0.78 },
  ];

  const results: ThumbnailVariationResult[] = [];
  for (let i = 0; i < specs.length; i++) {
    const spec = specs[i];
    const seekSec = Math.max(0.5, Math.min(Math.max(0.6, safeDur - 0.5), safeDur * spec.ratio));
    const localPath = await generateThumbnailFromVideo({
      workDir: params.workDir,
      videoPath: params.videoPath,
      headlineText: params.headlineText,
      seekSec,
      styleId: spec.styleId,
      outputFileName: `thumb_var_${spec.styleId}_${i + 1}.jpg`,
    });
    results.push({
      styleId: spec.styleId,
      label: spec.label,
      localPath,
      seekSec: Math.round(seekSec * 10) / 10,
    });
  }
  return results;
}

export async function verifyRenderedMp4(filePath: string): Promise<number> {
  const { stdout } = await execFileAsync(config.ffprobePath, [
    '-v',
    'error',
    '-show_entries',
    'format=duration:stream=codec_type,duration,nb_frames',
    '-of',
    'json',
    filePath,
  ]);

  const parsed = JSON.parse(stdout) as {
    streams?: Array<{ codec_type?: string; duration?: string; nb_frames?: string }>;
    format?: { duration?: string };
  };
  const streams = parsed.streams || [];
  const videoStream = streams.find((s) => s.codec_type === 'video');
  const audioStream = streams.find((s) => s.codec_type === 'audio');
  const duration = Number(parsed.format?.duration || 0);

  if (!videoStream || !audioStream || duration < 1) {
    throw new Error('Rendered MP4 failed quality check (missing video/audio stream or invalid duration).');
  }

  const videoDur = Number(videoStream.duration || duration);
  const audioDur = Number(audioStream.duration || duration);
  if (
    Number.isFinite(videoDur) &&
    Number.isFinite(audioDur) &&
    audioDur > 5 &&
    videoDur < audioDur * 0.85
  ) {
    throw new Error(
      `Rendered MP4 video stream (${videoDur.toFixed(1)}s) ended prematurely before audio (${audioDur.toFixed(1)}s).`
    );
  }
  return duration;
}

async function probeHasAudioStream(filePath: string): Promise<boolean> {
  try {
    const { stdout } = await execFileAsync(
      config.ffprobePath,
      [
        '-v',
        'error',
        '-select_streams',
        'a',
        '-show_entries',
        'stream=codec_type',
        '-of',
        'json',
        filePath,
      ],
      { timeout: 8000 }
    );
    const parsed = JSON.parse(stdout) as { streams?: Array<{ codec_type?: string }> };
    return Boolean(parsed.streams && parsed.streams.length > 0);
  } catch {
    return false;
  }
}

async function buildMixedSfxTrack(params: {
  workDir: string;
  boomPath: string | null;
  whooshPath: string | null;
  sceneCutOffsetsSec: number[];
  totalDurationSec: number;
  sfxVolume?: number;
}): Promise<string | null> {
  const sfxGain = Math.max(0, Math.min(2.0, params.sfxVolume ?? 1.0));
  if (sfxGain <= 0.01) return null;

  const sfxOutPath = resolveConfinedPath(params.workDir, 'sfx_mixed.wav');
  const args: string[] = [
    '-y',
    '-f',
    'lavfi',
    '-i',
    `anullsrc=r=44100:cl=stereo:d=${Math.max(1, params.totalDurationSec).toFixed(2)}`,
  ];
  const audioFmt = 'aformat=sample_fmts=fltp:sample_rates=44100:channel_layouts=stereo';
  const filterParts: string[] = [`[0:a]${audioFmt}[base]`];
  const mixInputs: string[] = ['[base]'];
  let nextIdx = 1;

  if (params.boomPath) {
    const boomVol = (0.22 * sfxGain).toFixed(3);
    args.push('-i', params.boomPath);
    filterParts.push(`[${nextIdx}:a]${audioFmt},volume=${boomVol}[boom]`);
    mixInputs.push('[boom]');
    nextIdx++;
  }

  if (params.whooshPath && params.sceneCutOffsetsSec.length > 0) {
    const whooshVol = (0.18 * sfxGain).toFixed(3);
    const step = Math.max(1, Math.ceil(params.sceneCutOffsetsSec.length / 8));
    const chosenCuts = params.sceneCutOffsetsSec.filter((_, i) => i % step === 0).slice(0, 8);
    chosenCuts.forEach((sec, idx) => {
      args.push('-i', params.whooshPath!);
      const delayMs = Math.max(0, Math.round((sec - 0.08) * 1000));
      filterParts.push(`[${nextIdx}:a]${audioFmt},volume=${whooshVol},adelay=${delayMs}|${delayMs}[w${idx}]`);
      mixInputs.push(`[w${idx}]`);
      nextIdx++;
    });
  }

  if (mixInputs.length <= 1) {
    return null;
  }

  filterParts.push(
    `${mixInputs.join('')}amix=inputs=${mixInputs.length}:duration=first:normalize=0[sfxout]`
  );

  try {
    await execFileAsync(
      config.ffmpegPath,
      [
        ...args,
        '-filter_complex',
        filterParts.join(';'),
        '-map',
        '[sfxout]',
        '-ac',
        '2',
        '-ar',
        '44100',
        sfxOutPath,
      ],
      { timeout: 60_000, maxBuffer: 4 * 1024 * 1024 }
    );
    return sfxOutPath;
  } catch {
    return null;
  }
}

async function runFfmpeg(args: string[], timeoutMs = 15 * 60 * 1000): Promise<void> {
  try {
    await execFileAsync(config.ffmpegPath, ['-nostats', '-loglevel', 'error', ...args], {
      maxBuffer: 10 * 1024 * 1024,
      timeout: timeoutMs,
    });
  } catch (err: unknown) {
    const execErr = err as { stderr?: string; killed?: boolean; signal?: string; code?: string | number };
    if (execErr?.killed || execErr?.signal === 'SIGTERM' || execErr?.signal === 'SIGKILL') {
      const mins = Math.max(1, Math.round(timeoutMs / 60_000));
      throw new Error(
        `FFmpeg render timed out after ${mins} minutes (${execErr.signal || 'SIGTERM'}). Try shorter duration or 720p quality.`
      );
    }
    const stderr = execErr?.stderr || '';
    const errorLines = stderr
      .split(/\r?\n/)
      .map((l) => l.trim())
      .filter((l) => /matches no streams|error|invalid|no such|conversion failed|unable to/i.test(l));
    const rawSnippet =
      errorLines.length > 0 ? errorLines.slice(-3).join(' | ') : stderr.slice(-480);
    const snippet =
      (rawSnippet.length > 480
        ? `${rawSnippet.slice(0, 220)} ... ${rawSnippet.slice(-240)}`
        : rawSnippet) ||
      (err instanceof Error ? err.message : 'FFmpeg error');
    throw new Error(`FFmpeg render failed: ${snippet}`);
  }
}
