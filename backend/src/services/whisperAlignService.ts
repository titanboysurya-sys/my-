import { execFile } from 'node:child_process';
import fs from 'node:fs/promises';
import { promisify } from 'node:util';
import { config } from '../config/env.js';
import { resolveConfinedPath } from '../security/urlGuard.js';
import { resolveUserProviderKey } from './credentialService.js';
import {
  isModelRetiredOrUnsupportedError,
  markGeminiTextModelRetired,
  resolveActiveGeminiTextModels,
} from './modelResolver.js';
import { probeAudioDurationSeconds } from './voiceService.js';

const execFileAsync = promisify(execFile);

export interface WordTimestamp {
  word: string;
  startSec: number;
  endSec: number;
}

export interface AudioSpeechInterval {
  startSec: number;
  endSec: number;
}

export interface SceneTimingHint {
  sceneNumber: number;
  startSec: number;
  endSec: number;
}

export interface WhisperWordAlignment {
  durationSec: number;
  words: WordTimestamp[];
  segments: Array<{ startSec: number; endSec: number; text: string }>;
}

/**
 * Removes awkward long pauses ("dead air" > 0.34s) from TTS voiceover so Shorts/Reels
 * maintain relentless high-retention pacing without sluggish silences.
 * Never alters normal speech cadence — falls back to original file if trimming fails or over-cuts.
 */
export async function trimAudioDeadAir(params: {
  workDir: string;
  inputAudioPath: string;
  originalDurationSec: number;
  minPauseSec?: number;
}): Promise<{ audioPath: string; durationSec: number; trimmed: boolean }> {
  const outPath = resolveConfinedPath(params.workDir, 'narration_tight.wav');
  const stopDurSec = Math.max(
    0.25,
    Math.min(1.5, Number.isFinite(params.minPauseSec) ? Number(params.minPauseSec) : 0.34)
  );
  try {
    await execFileAsync(
      config.ffmpegPath,
      [
        '-y',
        '-threads',
        '1',
        '-i',
        params.inputAudioPath,
        '-af',
        `silenceremove=start_periods=1:start_duration=0.05:start_threshold=-42dB:stop_periods=-1:stop_duration=${stopDurSec.toFixed(2)}:stop_threshold=-38dB`,
        '-ar',
        '24000',
        '-ac',
        '1',
        outPath,
      ],
      { timeout: 60_000, maxBuffer: 4 * 1024 * 1024 }
    );

    const newDuration = await probeAudioDurationSeconds(outPath);
    // Safety guard: never accept an aggressive trim that accidentally cuts >45% of audio
    if (newDuration >= 3 && newDuration >= params.originalDurationSec * 0.55) {
      return {
        audioPath: outPath,
        durationSec: newDuration,
        trimmed: params.originalDurationSec - newDuration > 0.25,
      };
    }
  } catch {
    // Non-fatal fallback to untrimmed audio
  }
  return {
    audioPath: params.inputAudioPath,
    durationSec: params.originalDurationSec,
    trimmed: false,
  };
}

/**
 * Pure parser for FFmpeg `silencedetect` stderr output -> active non-silent speech intervals.
 * Runs cleanly offline without API keys so subtitles stay pinned to actual spoken bursts.
 */
export function parseSilenceDetectIntervals(
  stderr: string,
  totalDurationSec: number
): AudioSpeechInterval[] {
  const total = Math.max(0.5, totalDurationSec);
  const silences: Array<{ start: number; end: number }> = [];
  let pendingStart: number | null = null;

  for (const line of stderr.split(/\r?\n/)) {
    const startMatch = line.match(/silence_start:\s*([0-9]+(?:\.[0-9]+)?)/);
    if (startMatch) {
      pendingStart = Math.max(0, Number(startMatch[1]));
      continue;
    }
    const endMatch = line.match(/silence_end:\s*([0-9]+(?:\.[0-9]+)?)/);
    if (endMatch) {
      const end = Math.min(total, Math.max(0, Number(endMatch[1])));
      const start = pendingStart !== null ? Math.min(pendingStart, end) : Math.max(0, end - 0.14);
      silences.push({ start, end });
      pendingStart = null;
    }
  }

  if (pendingStart !== null && pendingStart < total) {
    silences.push({ start: pendingStart, end: total });
  }

  if (silences.length === 0) {
    return [{ startSec: 0, endSec: total }];
  }

  silences.sort((a, b) => a.start - b.start);
  const speech: AudioSpeechInterval[] = [];
  let cursor = 0;

  for (const s of silences) {
    if (s.start > cursor + 0.06) {
      speech.push({ startSec: cursor, endSec: s.start });
    }
    cursor = Math.max(cursor, s.end);
  }
  if (total > cursor + 0.06) {
    speech.push({ startSec: cursor, endSec: total });
  }

  if (speech.length === 0) {
    return [{ startSec: 0, endSec: total }];
  }

  return isSpeechIntervalsCoverageValid(speech, total)
    ? speech
    : [{ startSec: 0, endSec: total }];
}

/**
 * Verifies that detected active speech intervals cover the audio track cleanly without
 * truncating a quieter opening/tail (which would otherwise compress all scenes early
 * and freeze the final clip while the voiceover continues).
 */
export function isSpeechIntervalsCoverageValid(
  intervals: AudioSpeechInterval[],
  totalDurationSec: number
): boolean {
  const total = Math.max(0.5, totalDurationSec);
  const clean = intervals
    .filter(
      (iv) =>
        Number.isFinite(iv.startSec) &&
        Number.isFinite(iv.endSec) &&
        iv.endSec > iv.startSec + 0.04
    )
    .sort((a, b) => a.startSec - b.startSec);
  if (clean.length === 0) return false;

  const firstStart = Math.max(0, clean[0].startSec);
  const lastEnd = Math.min(total, clean[clean.length - 1].endSec);
  const coveredSpan = lastEnd - firstStart;
  const totalSpeech = clean.reduce(
    (acc, iv) => acc + (Math.min(total, iv.endSec) - Math.max(0, iv.startSec)),
    0
  );

  // Short clips (< 6s) may legitimately have a brief leading/trailing silence (~1s),
  // while longer narrations must span across at least 76% of the audio track.
  if (total < 6) {
    return totalSpeech >= Math.min(0.4, total * 0.25) && lastEnd >= total * 0.55;
  }
  if (
    firstStart > total * 0.22 ||
    lastEnd < total * 0.78 ||
    coveredSpan < total * 0.68 ||
    totalSpeech < total * 0.42
  ) {
    return false;
  }

  // On longer narrations (>= 20s), ensure active speech isn't overwhelmingly crammed into one half
  // while the other half is treated as dead silence (which causes scenes to rush then freeze).
  if (total >= 20) {
    const mid = total * 0.5;
    let firstHalfSpeech = 0;
    let secondHalfSpeech = 0;
    for (const iv of clean) {
      const s = Math.max(0, iv.startSec);
      const e = Math.min(total, iv.endSec);
      if (e <= s) continue;
      if (s < mid) firstHalfSpeech += Math.min(e, mid) - s;
      if (e > mid) secondHalfSpeech += e - Math.max(s, mid);
    }
    if (firstHalfSpeech < total * 0.14 || secondHalfSpeech < total * 0.14) {
      return false;
    }
  }

  return true;
}

/**
 * Validates that Whisper word timestamps cover the real narration audio cleanly and are
 * neither truncated early (common on long Hindi audio), front-bunched with hallucinated
 * tail words, nor collapsed/degenerate (all ~0s).
 */
export function isWhisperWordCoverageValid(
  words: WordTimestamp[],
  totalDurationSec: number
): boolean {
  const total = Math.max(1, totalDurationSec);
  const clean = words
    .filter(
      (w) =>
        w.word.trim().length > 0 &&
        Number.isFinite(w.startSec) &&
        Number.isFinite(w.endSec) &&
        w.startSec >= 0 &&
        w.endSec > w.startSec
    )
    .sort((a, b) => a.startSec - b.startSec);
  if (clean.length < 2) return false;

  let minStart = Number.POSITIVE_INFINITY;
  let maxEnd = 0;
  const distinctBuckets = new Set<number>();
  for (const w of clean) {
    if (w.startSec < minStart) minStart = w.startSec;
    if (w.endSec > maxEnd) maxEnd = w.endSec;
    distinctBuckets.add(Math.round(w.startSec * 10)); // 100ms buckets
  }

  const clampedMaxEnd = Math.min(total, maxEnd);
  const span = clampedMaxEnd - minStart;

  if (total >= 8) {
    if (minStart > total * 0.25) return false;
    if (clampedMaxEnd < total * 0.75) return false;
    if (span < total * 0.65) return false;
  } else {
    if (clampedMaxEnd < total * 0.55 || span < total * 0.4) return false;
  }

  // Reject collapsed timestamps where most words share the same start time (e.g. start=0)
  const minDistinct = Math.max(2, Math.min(clean.length, Math.floor(clean.length * 0.25)));
  if (distinctBuckets.size < minDistinct) return false;

  // Reject if timestamps dramatically exceed the actual audio file length (corrupt header/timestamps)
  if (maxEnd > total * 1.35 + 3) return false;

  // Reject front-bunched or back-bunched timestamp distributions (e.g. 95% of words packed in 0..30s
  // plus 2-3 hallucinated trailing words near the end of a 180s audio track).
  if (total >= 20 && clean.length >= 20) {
    const q25 = clean[Math.floor(clean.length * 0.25)].startSec;
    const q50 = clean[Math.floor(clean.length * 0.5)].startSec;
    const q75 = clean[Math.floor(clean.length * 0.75)].startSec;
    if (q25 < total * 0.06 || q25 > total * 0.55) return false;
    if (q50 < total * 0.22 || q50 > total * 0.78) return false;
    if (q75 < total * 0.45 || q75 > total * 0.94) return false;
  }

  return true;
}

/**
 * Expands Whisper segment-level timestamps into approximate word timestamps when
 * word-level timestamps are missing or collapsed while segment-level coverage is valid.
 */
function expandWhisperSegmentsToWords(
  segments: Array<{ startSec: number; endSec: number; text: string }>
): WordTimestamp[] {
  const out: WordTimestamp[] = [];
  for (const seg of segments) {
    const words = seg.text.trim().split(/\s+/).filter(Boolean);
    if (words.length === 0) continue;
    const expanded = distributeWordsAcrossSpan(words, seg.startSec, seg.endSec);
    out.push(...expanded);
  }
  return out;
}

/**
 * Probes the rendered voiceover file via FFmpeg `silencedetect` to extract exact active
 * speech bursts (eliminating leading/trailing silence and inter-sentence pause drift).
 */
export async function detectAudioSpeechIntervals(
  audioPath: string,
  totalDurationSec: number
): Promise<AudioSpeechInterval[]> {
  try {
    const { stderr } = await execFileAsync(
      config.ffmpegPath,
      [
        '-threads',
        '1',
        '-i',
        audioPath,
        '-af',
        // -42dB avoids misclassifying quiet/calm Hindi or female TTS sentences as silence
        'silencedetect=noise=-42dB:d=0.20',
        '-f',
        'null',
        '-',
      ],
      { timeout: 60_000, maxBuffer: 4 * 1024 * 1024 }
    );
    return parseSilenceDetectIntervals(stderr || '', totalDurationSec);
  } catch {
    return [{ startSec: 0, endSec: Math.max(0.5, totalDurationSec) }];
  }
}

/**
 * Extracts exact millisecond-level spoken word timestamps using the user's Groq Whisper API
 * (`whisper-large-v3-turbo`), returning null cleanly if Groq key is not configured, fails,
 * or returns truncated/corrupt timestamps that don't cover the full narration audio.
 */
export async function alignNarrationWithGroqWhisper(params: {
  userId: string;
  audioPath: string;
  language: string;
  expectedDurationSec?: number;
}): Promise<WhisperWordAlignment | null> {
  try {
    const cred = await resolveUserProviderKey(params.userId, 'groq');
    if (!cred?.apiKey) return null;

    const expectedDur =
      params.expectedDurationSec && params.expectedDurationSec > 0
        ? params.expectedDurationSec
        : await probeAudioDurationSeconds(params.audioPath);

    let uploadBytes = await fs.readFile(params.audioPath);
    let ext = params.audioPath.toLowerCase().endsWith('.mp3') ? 'mp3' : 'wav';
    let mime = ext === 'mp3' ? 'audio/mpeg' : 'audio/wav';

    // Compress large 5-15 min WAV voiceovers into a compact 32kbps 16kHz mono MP3 (~2.4 MB per 10 min)
    // so Groq Whisper aligns full long-form videos accurately without hitting the 25 MB upload limit.
    if (uploadBytes.length > 18 * 1024 * 1024) {
      const compactPath = `${params.audioPath}.whisper_16k.mp3`;
      try {
        await execFileAsync(
          config.ffmpegPath,
          [
            '-y',
            '-threads',
            '1',
            '-i',
            params.audioPath,
            '-ac',
            '1',
            '-ar',
            '16000',
            '-b:a',
            '32k',
            compactPath,
          ],
          { timeout: 60_000, maxBuffer: 2 * 1024 * 1024 }
        );
        uploadBytes = await fs.readFile(compactPath);
        ext = 'mp3';
        mime = 'audio/mpeg';
      } finally {
        await fs.rm(compactPath, { force: true }).catch(() => undefined);
      }
    }

    if (uploadBytes.length < 1024 || uploadBytes.length > 24 * 1024 * 1024) {
      return null;
    }

    const langLower = (params.language || 'en').trim().toLowerCase();
    // For code-switched Hinglish, omit explicit language hint so Whisper tracks mixed tokens cleanly
    const whisperLang =
      langLower === 'hi'
        ? 'hi'
        : langLower === 'en' ||
            langLower === 'es' ||
            langLower === 'fr' ||
            langLower === 'de' ||
            langLower === 'ja' ||
            langLower === 'pt'
          ? langLower
          : null;

    const modelsToTry = ['whisper-large-v3-turbo', 'whisper-large-v3'];
    let segmentFallback: WhisperWordAlignment | null = null;

    for (const model of modelsToTry) {
      const form = new FormData();
      form.append('file', new Blob([uploadBytes], { type: mime }), `narration.${ext}`);
      form.append('model', model);
      form.append('response_format', 'verbose_json');
      form.append('timestamp_granularities[]', 'word');
      form.append('timestamp_granularities[]', 'segment');
      if (whisperLang) {
        form.append('language', whisperLang);
      }

      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), 75_000);
      const res = await fetch('https://api.groq.com/openai/v1/audio/transcriptions', {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${cred.apiKey}`,
        },
        body: form,
        signal: controller.signal,
      }).catch(() => null);
      clearTimeout(timer);

      if (!res || !res.ok) continue;

      const payload = (await res.json()) as {
        duration?: number;
        words?: Array<{ word?: string; start?: number; end?: number }>;
        segments?: Array<{ start?: number; end?: number; text?: string }>;
      };

      const words: WordTimestamp[] = (payload.words || [])
        .filter((w) => typeof w.word === 'string' && w.word.trim().length > 0)
        .map((w) => ({
          word: String(w.word).trim(),
          startSec: Math.max(0, Number(w.start || 0)),
          endSec: Math.max(Number(w.start || 0) + 0.08, Number(w.end || 0)),
        }))
        .sort((a, b) => a.startSec - b.startSec);

      const segments = (payload.segments || [])
        .filter((s) => typeof s.text === 'string' && s.text.trim().length > 0)
        .map((s) => ({
          startSec: Math.max(0, Number(s.start || 0)),
          endSec: Math.max(Number(s.start || 0) + 0.2, Number(s.end || 0)),
          text: String(s.text).trim(),
        }))
        .sort((a, b) => a.startSec - b.startSec);

      if (words.length > 0 && isWhisperWordCoverageValid(words, expectedDur)) {
        return {
          durationSec: Math.max(
            expectedDur,
            Number(payload.duration || words[words.length - 1].endSec)
          ),
          words,
          segments,
        };
      }

      // If word-level timestamps failed coverage (e.g. turbo dropped/collapsed timestamps),
      // keep segment-expanded words as a fallback while still trying whisper-large-v3 next.
      if (!segmentFallback && segments.length > 0) {
        const segWords = expandWhisperSegmentsToWords(segments);
        if (isWhisperWordCoverageValid(segWords, expectedDur)) {
          segmentFallback = {
            durationSec: Math.max(
              expectedDur,
              Number(payload.duration || segWords[segWords.length - 1].endSec)
            ),
            words: segWords,
            segments,
          };
        }
      }

      console.warn(
        `[AutoTube Whisper] Model "${model}" returned incomplete/collapsed word coverage (${words.length} words, lastEnd=${
          words.length ? words[words.length - 1].endSec.toFixed(1) : 0
        }s vs expected ${expectedDur.toFixed(1)}s); trying next model/fallback.`
      );
    }

    if (segmentFallback) {
      return segmentFallback;
    }
  } catch {
    // Non-fatal: pipeline falls back to Gemini audio alignment / FFmpeg speech bursts
  }
  return null;
}

/**
 * Validates candidate scene timestamps returned by Gemini Audio Alignment so corrupted or
 * non-monotonic timestamps can never degrade subtitle sync.
 */
export function validateSceneTimingHints(
  hints: SceneTimingHint[],
  expectedSceneNumbers: number[],
  totalDurationSec: number
): SceneTimingHint[] | null {
  if (expectedSceneNumbers.length === 0 || hints.length === 0) {
    return null;
  }

  const minRequired = Math.max(
    expectedSceneNumbers.length <= 2 ? expectedSceneNumbers.length : 2,
    Math.ceil(expectedSceneNumbers.length * 0.7)
  );
  if (hints.length < minRequired) {
    return null;
  }

  const byScene = new Map<number, SceneTimingHint>();
  for (const h of hints) {
    const num = Math.round(Number(h.sceneNumber));
    const startSec = Number(h.startSec);
    const endSec = Number(h.endSec);
    if (!Number.isFinite(num) || !Number.isFinite(startSec) || !Number.isFinite(endSec)) {
      continue;
    }
    byScene.set(num, {
      sceneNumber: num,
      startSec: Math.max(0, startSec),
      endSec: Math.min(totalDurationSec + 0.5, endSec),
    });
  }

  const matchedCount = expectedSceneNumbers.filter((num) => byScene.has(num)).length;
  if (matchedCount < minRequired) {
    return null;
  }

  // Build ordered slots and smoothly interpolate any rare skipped scene between neighbors
  const rawSlots: Array<SceneTimingHint | null> = expectedSceneNumbers.map(
    (num) => byScene.get(num) || null
  );

  for (let i = 0; i < rawSlots.length; i++) {
    if (rawSlots[i]) continue;
    let left = i - 1;
    while (left >= 0 && !rawSlots[left]) left--;
    let right = i + 1;
    while (right < rawSlots.length && !rawSlots[right]) right++;

    const gapStart = left >= 0 ? rawSlots[left]!.endSec : 0;
    const gapEnd = right < rawSlots.length ? Math.max(gapStart + 0.3, rawSlots[right]!.startSec) : totalDurationSec;
    const span = right - left;
    const slice = Math.max(0.25, (gapEnd - gapStart) / Math.max(1, span - 1));
    const s = gapStart + (i - left - 1) * slice;
    rawSlots[i] = {
      sceneNumber: expectedSceneNumbers[i],
      startSec: Math.min(totalDurationSec, s),
      endSec: Math.min(totalDurationSec, s + slice),
    };
  }

  const ordered: SceneTimingHint[] = [];
  let prevEnd = 0;
  for (let i = 0; i < expectedSceneNumbers.length; i++) {
    const item = rawSlots[i]!;
    const startSec = Math.max(prevEnd, item.startSec);
    const endSec = Math.max(startSec + 0.2, item.endSec);
    if (startSec > totalDurationSec + 0.4) return null;
    ordered.push({
      sceneNumber: expectedSceneNumbers[i],
      startSec,
      endSec: Math.min(totalDurationSec, endSec),
    });
    prevEnd = Math.min(totalDurationSec, endSec);
  }

  const firstStart = ordered[0].startSec;
  const lastEnd = ordered[ordered.length - 1].endSec;
  const coveredSpan = lastEnd - firstStart;
  if (
    firstStart > totalDurationSec * 0.22 ||
    lastEnd < totalDurationSec * 0.78 ||
    coveredSpan < Math.max(2, totalDurationSec * 0.7)
  ) {
    return null;
  }
  return ordered;
}

/**
 * Uses the user's connected Gemini multimodal model to listen directly to the rendered
 * narration audio and align each scene's spoken sentence to exact timestamps when Groq
 * Whisper is unavailable (zero extra API key required).
 */
export async function alignScenesWithGeminiAudio(params: {
  userId: string;
  workDir: string;
  audioPath: string;
  durationSec: number;
  scenes: Array<{ sceneNumber: number; text: string }>;
}): Promise<SceneTimingHint[] | null> {
  const nonEmptyScenes = params.scenes.filter((s) => s.text.trim().length > 0);
  if (nonEmptyScenes.length === 0 || params.durationSec < 2 || params.durationSec > 240) {
    return null;
  }

  const compactMp3Path = resolveConfinedPath(params.workDir, 'align_probe_16k.mp3');
  try {
    const cred = await resolveUserProviderKey(params.userId, 'gemini');
    if (!cred?.apiKey) return null;

    await execFileAsync(
      config.ffmpegPath,
      [
        '-y',
        '-threads',
        '1',
        '-i',
        params.audioPath,
        '-ac',
        '1',
        '-ar',
        '16000',
        '-b:a',
        '48k',
        compactMp3Path,
      ],
      { timeout: 15_000, maxBuffer: 2 * 1024 * 1024 }
    );

    const mp3Bytes = await fs.readFile(compactMp3Path);
    if (mp3Bytes.length < 512 || mp3Bytes.length > 10 * 1024 * 1024) {
      return null;
    }

    const models = (await resolveActiveGeminiTextModels(cred.apiKey)).slice(0, 2);
    const prompt = JSON.stringify({
      task: 'Listen carefully to the voiceover audio and return the exact spoken startSec and endSec for every scene in strict chronological order.',
      totalAudioDurationSec: Number(params.durationSec.toFixed(2)),
      rules: [
        'Each scene startSec/endSec MUST match when those exact words are actually spoken in the audio.',
        'Timestamps MUST be strictly non-overlapping and monotonically increasing within [0, totalAudioDurationSec].',
        'Return strictly valid JSON: {"scenes":[{"sceneNumber":1,"startSec":0.1,"endSec":2.4}]}',
      ],
      scenes: nonEmptyScenes.map((s) => ({
        sceneNumber: s.sceneNumber,
        spokenText: s.text,
      })),
    });

    const body = JSON.stringify({
      contents: [
        {
          role: 'user',
          parts: [
            {
              inlineData: {
                mimeType: 'audio/mpeg',
                data: mp3Bytes.toString('base64'),
              },
            },
            { text: prompt },
          ],
        },
      ],
      generationConfig: {
        temperature: 0.0,
        responseMimeType: 'application/json',
      },
    });

    for (const model of models) {
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), 25_000);
      const endpoint = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(
        model
      )}:generateContent?key=${encodeURIComponent(cred.apiKey)}`;

      const res = await fetch(endpoint, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body,
        signal: controller.signal,
      }).catch(() => null);
      clearTimeout(timer);

      if (!res) continue;
      if (!res.ok) {
        const errText = await res.text().catch(() => '');
        if (isModelRetiredOrUnsupportedError(res.status, errText)) {
          markGeminiTextModelRetired(cred.apiKey, model);
        }
        continue;
      }

      const payload = (await res.json()) as {
        candidates?: Array<{ content?: { parts?: Array<{ text?: string }> } }>;
      };
      const rawText = payload.candidates?.[0]?.content?.parts?.[0]?.text || '';
      if (!rawText) continue;

      const cleaned = rawText
        .replace(/^```json\s*/i, '')
        .replace(/```$/i, '')
        .trim();
      const parsed = JSON.parse(cleaned) as { scenes?: SceneTimingHint[] };
      const validated = validateSceneTimingHints(
        Array.isArray(parsed.scenes) ? parsed.scenes : [],
        nonEmptyScenes.map((s) => s.sceneNumber),
        params.durationSec
      );
      if (validated) {
        return validated;
      }
    }
  } catch {
    // Non-fatal fallback to acoustic speech intervals
  } finally {
    await fs.rm(compactMp3Path, { force: true }).catch(() => undefined);
  }
  return null;
}

function normalizeLexToken(token: string): string {
  return token
    .toLowerCase()
    .replace(/['’`\-.,!?;:"()[\]{}।]/g, '')
    .trim();
}

function tokenMatchScore(aRaw: string, bRaw: string): number {
  const a = normalizeLexToken(aRaw);
  const b = normalizeLexToken(bRaw);
  if (!a || !b) return -0.8;
  if (a === b) return 4.0;
  if (a.length >= 3 && b.length >= 3 && (a.startsWith(b) || b.startsWith(a))) {
    return 2.4;
  }
  // Bigram Dice coefficient for minor spelling/contraction variants
  if (a.length >= 3 && b.length >= 3) {
    const bigrams = (s: string) => {
      const set = new Set<string>();
      for (let i = 0; i < s.length - 1; i++) set.add(s.slice(i, i + 2));
      return set;
    };
    const ba = bigrams(a);
    const bb = bigrams(b);
    let hit = 0;
    for (const bg of ba) if (bb.has(bg)) hit++;
    const dice = (2 * hit) / (ba.size + bb.size);
    if (dice >= 0.6) return 2.2 * dice;
  }
  return -1.0;
}

function distributeWordsAcrossSpan(
  words: string[],
  startSec: number,
  endSec: number
): WordTimestamp[] {
  if (words.length === 0) return [];
  const safeStart = Math.max(0, startSec);
  const safeEnd = Math.max(safeStart + 0.1 * words.length, endSec);
  const span = safeEnd - safeStart;
  const totalChars = words.reduce((acc, w) => acc + Math.max(2, w.length), 0);
  let cursor = safeStart;
  return words.map((word, idx) => {
    const dur = (Math.max(2, word.length) / totalChars) * span;
    const s = cursor;
    const e = idx === words.length - 1 ? safeEnd : cursor + dur;
    cursor += dur;
    return { word, startSec: s, endSec: Math.max(s + 0.08, e) };
  });
}

/**
 * Distributes words strictly across active non-silent speech intervals [startSec, endSec]
 * so pauses and leading/trailing silences in the audio NEVER shift subtitles out of sync.
 */
export function distributeWordsAcrossSpeechIntervals(
  words: string[],
  intervals: AudioSpeechInterval[],
  fallbackStartSec = 0,
  fallbackEndSec = 5
): WordTimestamp[] {
  if (words.length === 0) return [];
  const cleanIntervals = intervals
    .filter((iv) => iv.endSec > iv.startSec + 0.04)
    .sort((a, b) => a.startSec - b.startSec);

  if (cleanIntervals.length === 0) {
    return distributeWordsAcrossSpan(words, fallbackStartSec, fallbackEndSec);
  }

  const cumulativeSpeech: number[] = [0];
  for (const iv of cleanIntervals) {
    cumulativeSpeech.push(cumulativeSpeech[cumulativeSpeech.length - 1] + (iv.endSec - iv.startSec));
  }
  const totalSpeech = cumulativeSpeech[cumulativeSpeech.length - 1];
  if (totalSpeech <= 0.1) {
    return distributeWordsAcrossSpan(words, fallbackStartSec, fallbackEndSec);
  }

  const speechOffsetToAudioTime = (speechOffset: number): number => {
    const clamped = Math.max(0, Math.min(totalSpeech, speechOffset));
    for (let k = 0; k < cleanIntervals.length; k++) {
      if (clamped <= cumulativeSpeech[k + 1] || k === cleanIntervals.length - 1) {
        const local = clamped - cumulativeSpeech[k];
        return Math.min(cleanIntervals[k].endSec, cleanIntervals[k].startSec + local);
      }
    }
    return cleanIntervals[cleanIntervals.length - 1].endSec;
  };

  const totalChars = words.reduce((acc, w) => acc + Math.max(2, w.length), 0);
  let charCursor = 0;
  return words.map((word, idx) => {
    const wChars = Math.max(2, word.length);
    const sSpeech = (charCursor / totalChars) * totalSpeech;
    charCursor += wChars;
    const eSpeech = idx === words.length - 1 ? totalSpeech : (charCursor / totalChars) * totalSpeech;
    const startSec = speechOffsetToAudioTime(sSpeech);
    const rawEnd = speechOffsetToAudioTime(eSpeech);
    return {
      word,
      startSec,
      endSec: Math.max(startSec + 0.08, rawEnd),
    };
  });
}

/**
 * Globally aligns the full flat array of spoken script words across the ENTIRE video
 * against real Whisper timestamps (via monotonic dynamic programming), OR against
 * Gemini scene timings / FFmpeg active speech intervals.
 *
 * Unlike windowed alignment, this prevents ANY cumulative 8-10s subtitle drift even when
 * scene durations or speech speed vary dramatically from start to finish!
 */
export function alignFullScriptWordsGlobally(params: {
  scriptWords: string[];
  totalDurationSec: number;
  whisperWords?: WordTimestamp[];
  speechIntervals?: AudioSpeechInterval[];
}): WordTimestamp[] {
  const { scriptWords, totalDurationSec } = params;
  if (scriptWords.length === 0) return [];
  const total = Math.max(1, totalDurationSec);
  const whisper = (params.whisperWords || [])
    .filter((w) => w.word.trim().length > 0 && Number.isFinite(w.startSec) && Number.isFinite(w.endSec))
    .sort((a, b) => a.startSec - b.startSec);

  // Guard: NEVER allow truncated or collapsed Whisper timestamps (e.g. stopping at 30s on a 180s
  // voiceover) to compress all scenes into the start and freeze the last clip until the end!
  if (whisper.length >= 2 && isWhisperWordCoverageValid(whisper, total)) {
    const n = scriptWords.length;
    const m = whisper.length;

    // Monotonic Needleman-Wunsch DP alignment:
    // - Full O(N*M) for short/medium scripts (n * m <= 250_000)
    // - Banded DP for long 500-2500+ word scripts so long videos stay word-locked in < 5ms!
    const anchorForScript = new Int32Array(n).fill(-1);
    let matchedCount = 0;
    const GAP_SCRIPT = -0.75;
    const GAP_WHISPER = -0.65;

    if (n * m <= 250_000) {
      const cols = m + 1;
      const dp = new Float32Array((n + 1) * cols);
      const bt = new Uint8Array((n + 1) * cols); // 1=diag, 2=up(skip script), 3=left(skip whisper)

      for (let i = 1; i <= n; i++) {
        dp[i * cols] = dp[(i - 1) * cols] + GAP_SCRIPT;
        bt[i * cols] = 2;
      }
      for (let j = 1; j <= m; j++) {
        dp[j] = dp[j - 1] + GAP_WHISPER;
        bt[j] = 3;
      }

      for (let i = 1; i <= n; i++) {
        const sWord = scriptWords[i - 1];
        const ratioI = (i - 0.5) / n;
        for (let j = 1; j <= m; j++) {
          const sim = tokenMatchScore(sWord, whisper[j - 1].word);
          const posBonus = sim > 0 ? Math.max(0, 0.25 - Math.abs(ratioI - (j - 0.5) / m) * 0.5) : 0;
          const diag = dp[(i - 1) * cols + (j - 1)] + sim + posBonus;
          const up = dp[(i - 1) * cols + j] + GAP_SCRIPT;
          const left = dp[i * cols + (j - 1)] + GAP_WHISPER;

          if (diag >= up && diag >= left) {
            dp[i * cols + j] = diag;
            bt[i * cols + j] = 1;
          } else if (up >= left) {
            dp[i * cols + j] = up;
            bt[i * cols + j] = 2;
          } else {
            dp[i * cols + j] = left;
            bt[i * cols + j] = 3;
          }
        }
      }

      let i = n;
      let j = m;
      while (i > 0 && j > 0) {
        const move = bt[i * cols + j];
        if (move === 1) {
          if (tokenMatchScore(scriptWords[i - 1], whisper[j - 1].word) >= 1.2) {
            anchorForScript[i - 1] = j - 1;
            matchedCount++;
          }
          i--;
          j--;
        } else if (move === 2) {
          i--;
        } else {
          j--;
        }
      }
    } else if (n <= 4000 && m <= 5000) {
      // Banded DP around the proportional diagonal center(i) = round(i * m / n)
      const halfBand = Math.max(48, Math.min(180, Math.floor(220_000 / Math.max(1, n + 1) / 2)));
      const bandWidth = halfBand * 2 + 1;
      const NEG_INF = -1e9;
      const dp = new Float32Array((n + 1) * bandWidth);
      const bt = new Uint8Array((n + 1) * bandWidth);
      dp.fill(NEG_INF);

      const center = (i: number) => Math.round((i * m) / n);
      const idxOf = (i: number, j: number): number => {
        const offset = j - center(i) + halfBand;
        if (offset < 0 || offset >= bandWidth) return -1;
        return i * bandWidth + offset;
      };

      const startIdx = idxOf(0, 0);
      if (startIdx >= 0) dp[startIdx] = 0;

      for (let j = 1; j <= Math.min(m, halfBand); j++) {
        const cur = idxOf(0, j);
        const prev = idxOf(0, j - 1);
        if (cur >= 0 && prev >= 0 && dp[prev] > NEG_INF / 2) {
          dp[cur] = dp[prev] + GAP_WHISPER;
          bt[cur] = 3;
        }
      }

      for (let i = 1; i <= n; i++) {
        const c = center(i);
        const jMin = Math.max(0, c - halfBand);
        const jMax = Math.min(m, c + halfBand);
        const sWord = scriptWords[i - 1];
        const ratioI = (i - 0.5) / n;

        for (let j = jMin; j <= jMax; j++) {
          const cur = idxOf(i, j);
          if (cur < 0) continue;

          let best = NEG_INF;
          let move = 0;

          if (j > 0) {
            const diagPrev = idxOf(i - 1, j - 1);
            if (diagPrev >= 0 && dp[diagPrev] > NEG_INF / 2) {
              const sim = tokenMatchScore(sWord, whisper[j - 1].word);
              const posBonus =
                sim > 0 ? Math.max(0, 0.25 - Math.abs(ratioI - (j - 0.5) / m) * 0.5) : 0;
              best = dp[diagPrev] + sim + posBonus;
              move = 1;
            }
          }

          const upPrev = idxOf(i - 1, j);
          if (upPrev >= 0 && dp[upPrev] > NEG_INF / 2) {
            const upVal = dp[upPrev] + GAP_SCRIPT;
            if (upVal > best) {
              best = upVal;
              move = 2;
            }
          }

          if (j > 0) {
            const leftPrev = idxOf(i, j - 1);
            if (leftPrev >= 0 && dp[leftPrev] > NEG_INF / 2) {
              const leftVal = dp[leftPrev] + GAP_WHISPER;
              if (leftVal > best) {
                best = leftVal;
                move = 3;
              }
            }
          }

          dp[cur] = best;
          bt[cur] = move;
        }
      }

      let i = n;
      let j = m;
      while (i > 0 && j > 0) {
        const cur = idxOf(i, j);
        if (cur < 0) break;
        const move = bt[cur];
        if (move === 1) {
          if (tokenMatchScore(scriptWords[i - 1], whisper[j - 1].word) >= 1.2) {
            anchorForScript[i - 1] = j - 1;
            matchedCount++;
          }
          i--;
          j--;
        } else if (move === 2) {
          i--;
        } else if (move === 3) {
          j--;
        } else {
          break;
        }
      }
    }

    // If enough lexical anchors locked on (>= 20% of words or >= 2), interpolate gaps between exact anchors!
    if (matchedCount >= Math.min(n, Math.max(2, Math.floor(n * 0.2)))) {
      const result: Array<WordTimestamp | null> = new Array(n).fill(null);
      const anchorIndices: number[] = [];
      for (let idx = 0; idx < n; idx++) {
        const wIdx = anchorForScript[idx];
        if (wIdx >= 0) {
          anchorIndices.push(idx);
          result[idx] = {
            word: scriptWords[idx],
            startSec: Math.max(0, whisper[wIdx].startSec),
            endSec: Math.min(total, Math.max(whisper[wIdx].startSec + 0.08, whisper[wIdx].endSec)),
          };
        }
      }

      // Fill leading words before first anchor
      const firstA = anchorIndices[0];
      if (firstA > 0) {
        const leadStart = Math.min(whisper[0].startSec, result[firstA]!.startSec);
        const leadEnd = Math.max(leadStart + 0.08 * firstA, result[firstA]!.startSec);
        const filled = distributeWordsAcrossSpan(scriptWords.slice(0, firstA), leadStart, leadEnd);
        for (let k = 0; k < firstA; k++) result[k] = filled[k];
      }

      // Fill gaps strictly between consecutive anchors
      for (let a = 0; a < anchorIndices.length - 1; a++) {
        const leftIdx = anchorIndices[a];
        const rightIdx = anchorIndices[a + 1];
        if (rightIdx - leftIdx <= 1) continue;
        const gapWords = scriptWords.slice(leftIdx + 1, rightIdx);
        const leftAnchor = result[leftIdx]!;
        const rightAnchor = result[rightIdx]!;
        const gapStart = Math.min(leftAnchor.endSec, rightAnchor.startSec);
        const gapEnd = Math.max(gapStart + 0.08 * gapWords.length, rightAnchor.startSec);
        const filled = distributeWordsAcrossSpan(gapWords, gapStart, gapEnd);
        for (let k = 0; k < filled.length; k++) {
          result[leftIdx + 1 + k] = filled[k];
        }
      }

      // Fill trailing words after last anchor
      const lastA = anchorIndices[anchorIndices.length - 1];
      if (lastA < n - 1) {
        const tailWords = scriptWords.slice(lastA + 1);
        const lastWhisperEnd = Math.min(total, whisper[m - 1].endSec);
        const tailStart = result[lastA]!.endSec;
        const tailEnd = Math.max(
          tailStart + 0.08 * tailWords.length,
          lastWhisperEnd,
          total * 0.96
        );
        const filled = distributeWordsAcrossSpan(
          tailWords,
          tailStart,
          Math.min(total, tailEnd)
        );
        for (let k = 0; k < filled.length; k++) {
          result[lastA + 1 + k] = filled[k];
        }
      }

      // Guarantee monotonic non-overlapping order
      const finalized: WordTimestamp[] = [];
      let prevStart = 0;
      for (let idx = 0; idx < n; idx++) {
        const item = result[idx]!;
        const s = Math.max(prevStart, Math.min(total - 0.08, item.startSec));
        const e = Math.min(total, Math.max(s + 0.08, item.endSec));
        finalized.push({ word: item.word, startSec: s, endSec: e });
        prevStart = s + 0.02;
      }

      // Verify the finalized words actually span across the audio instead of collapsing early
      if (finalized[finalized.length - 1].endSec >= total * 0.72) {
        return finalized;
      }
    }

    // Fallback when Whisper script differs lexically (e.g. Romanized Hindi): map onto Whisper's real speech intervals!
    const whisperIntervals: AudioSpeechInterval[] = [];
    for (const w of whisper) {
      const prev = whisperIntervals[whisperIntervals.length - 1];
      if (prev && w.startSec - prev.endSec <= 0.18) {
        prev.endSec = Math.max(prev.endSec, Math.min(total, w.endSec));
      } else {
        whisperIntervals.push({
          startSec: Math.max(0, w.startSec),
          endSec: Math.min(total, Math.max(w.startSec + 0.08, w.endSec)),
        });
      }
    }
    if (isSpeechIntervalsCoverageValid(whisperIntervals, total)) {
      return distributeWordsAcrossSpeechIntervals(scriptWords, whisperIntervals, 0, total);
    }
  }

  // Tier 3: Map words onto validated FFmpeg acoustic speech bursts (ignores leading/trailing silence & pauses)
  if (
    params.speechIntervals &&
    params.speechIntervals.length > 0 &&
    isSpeechIntervalsCoverageValid(params.speechIntervals, total)
  ) {
    return distributeWordsAcrossSpeechIntervals(scriptWords, params.speechIntervals, 0, total);
  }

  return distributeWordsAcrossSpan(scriptWords, 0, total);
}

/**
 * Maps clean original script words onto real Whisper spoken word timestamps inside a local window
 * (kept exported for direct unit testing & backwards compatibility).
 */
export function mapScriptWordsToWhisperTimings(
  scriptWords: string[],
  whisperWords: WordTimestamp[],
  windowStartSec: number,
  windowEndSec: number
): WordTimestamp[] {
  if (scriptWords.length === 0) return [];
  const safeWindowEnd = Math.max(windowStartSec + 0.25, windowEndSec);

  if (!whisperWords || whisperWords.length === 0) {
    return distributeWordsAcrossSpan(scriptWords, windowStartSec, safeWindowEnd);
  }

  const windowWords = whisperWords.filter(
    (w) => w.endSec >= windowStartSec - 0.15 && w.startSec <= safeWindowEnd + 0.15
  );
  const source = windowWords.length >= 2 ? windowWords : whisperWords;

  if (scriptWords.length === source.length) {
    return scriptWords.map((word, idx) => ({
      word,
      startSec: Math.max(windowStartSec, source[idx].startSec),
      endSec: Math.max(
        Math.max(windowStartSec, source[idx].startSec) + 0.09,
        Math.min(safeWindowEnd, source[idx].endSec)
      ),
    }));
  }

  const totalSpeechStart = Math.max(windowStartSec, source[0].startSec);
  const totalSpeechEnd = Math.min(safeWindowEnd, source[source.length - 1].endSec);
  const effectiveEnd = Math.max(totalSpeechStart + 0.25, totalSpeechEnd);

  return scriptWords.map((word, i) => {
    const ratioStart = i / scriptWords.length;
    const ratioEnd = (i + 1) / scriptWords.length;
    const startSec = totalSpeechStart + ratioStart * (effectiveEnd - totalSpeechStart);
    const endSec = totalSpeechStart + ratioEnd * (effectiveEnd - totalSpeechStart);
    return {
      word,
      startSec,
      endSec: Math.max(startSec + 0.09, endSec),
    };
  });
}
