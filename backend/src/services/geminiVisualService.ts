import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import { uploadToStorageWithAutoBucket } from '../db/supabase.js';
import { assertSafeExternalUrlAsync, resolveConfinedPath } from '../security/urlGuard.js';
import { resolveUserProviderKey } from './credentialService.js';
import { resolveActiveGeminiTextModels } from './modelResolver.js';
import type { ScoredMediaCandidate } from './mediaSearchService.js';

export type VisualMatchMode = 'auto_hybrid' | 'ai_images' | 'stock_only';

export type VisualArtStyle =
  | 'auto'
  | 'cinematic_realistic'
  | '3d_pixar'
  | 'anime_studio'
  | 'dark_horror'
  | 'vintage_documentary'
  | 'spiritual_divine';

export function normalizeVisualMatchMode(raw?: string | null): VisualMatchMode {
  switch ((raw || 'auto_hybrid').trim().toLowerCase()) {
    case 'ai_images':
    case 'ai_only':
    case 'ai':
      return 'ai_images';
    case 'stock_only':
    case 'stock':
      return 'stock_only';
    case 'auto_hybrid':
    case 'hybrid':
    default:
      return 'auto_hybrid';
  }
}

export function normalizeVisualArtStyle(raw?: string | null): VisualArtStyle {
  switch ((raw || 'auto').trim().toLowerCase()) {
    case 'cinematic_realistic':
    case 'cinematic':
    case 'realistic':
      return 'cinematic_realistic';
    case '3d_pixar':
    case 'pixar':
    case '3d':
    case 'cartoon':
      return '3d_pixar';
    case 'anime_studio':
    case 'anime':
      return 'anime_studio';
    case 'dark_horror':
    case 'horror':
    case 'thriller':
      return 'dark_horror';
    case 'vintage_documentary':
    case 'documentary':
    case 'vintage':
    case 'history':
      return 'vintage_documentary';
    case 'spiritual_divine':
    case 'spiritual':
    case 'mythology':
    case 'divine':
      return 'spiritual_divine';
    case 'auto':
    default:
      return 'auto';
  }
}

/**
 * Produces a concise deterministic fallback Character & Environment Continuity Bible when
 * a Story/Cartoon/Historical/AI-Images video doesn't already have an explicit Character Bible.
 */
export function buildFallbackCharacterBible(params: {
  topic?: string;
  niche?: string;
  visualArtStyle?: VisualArtStyle;
  firstSceneDescription?: string;
  speakerNames?: string[];
}): string {
  const style = normalizeVisualArtStyle(params.visualArtStyle);
  const styleTone =
    style === '3d_pixar'
      ? '3D Pixar-style expressive animated characters with warm rim lighting'
      : style === 'anime_studio'
        ? 'consistent modern anime character linework, uniform eye & outfit design'
        : style === 'dark_horror'
          ? 'moody dark atmospheric moonlight palette, period shadows'
          : style === 'vintage_documentary'
            ? 'period-authentic historical clothing, warm 35mm film grain'
            : style === 'spiritual_divine'
              ? 'luminous golden temple aura, traditional serene attire'
              : 'consistent protagonist face, hair, and signature outfit across every shot';

  const castPart =
    params.speakerNames && params.speakerNames.length > 0
      ? `Cast: ${params.speakerNames.slice(0, 4).join(', ')}. `
      : '';
  const anchor = (params.firstSceneDescription || params.topic || 'story subject')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 120);

  return `${castPart}${styleTone}. Continuity anchor from scene 1 (${params.niche || 'Story'}): ${anchor}`.slice(
    0,
    320
  );
}

/**
 * Generates or locks a consistent Character & Environment Visual Bible from the story/script
 * using the user's AI client so every generated AI scene keeps the exact same hero look, clothes, and palette.
 */
export async function resolveAutoCharacterBible(params: {
  existingBible?: string | null;
  topic: string;
  niche: string;
  narrationSample: string;
  visualArtStyle?: VisualArtStyle;
  speakerNames?: string[];
  aiGenerateJson?: <T>(systemPrompt: string, userPrompt: string, options?: { maxOutputTokens?: number }) => Promise<T>;
}): Promise<string | null> {
  const existing = (params.existingBible || '').trim();
  if (existing) return existing.slice(0, 400);

  if (params.aiGenerateJson) {
    try {
      const res = await params.aiGenerateJson<{ characterBible?: string }>(
        'You define a strict visual continuity lock (28-55 English words) for multi-scene AI video artwork. Describe exact recurring character faces, ages, hair, signature outfit colors, and recurring environment lighting/palette so every scene looks like the same film. Return JSON {"characterBible":"..."} only.',
        JSON.stringify({
          topic: params.topic.slice(0, 140),
          niche: params.niche,
          artStyle: normalizeVisualArtStyle(params.visualArtStyle),
          speakers: (params.speakerNames || []).slice(0, 4),
          storyExcerpt: params.narrationSample.slice(0, 500),
        }),
        { maxOutputTokens: 220 }
      );
      const locked = (res?.characterBible || '').replace(/\s+/g, ' ').trim();
      if (locked.length >= 20) {
        return locked.slice(0, 400);
      }
    } catch {
      // Fall back to deterministic lock
    }
  }

  return buildFallbackCharacterBible({
    topic: params.topic,
    niche: params.niche,
    visualArtStyle: params.visualArtStyle,
    firstSceneDescription: params.narrationSample.slice(0, 120),
    speakerNames: params.speakerNames,
  });
}

/**
 * Produces a unified art-direction + character-consistency anchor so every AI-generated
 * scene frame in a video looks like it belongs to the exact same film/series.
 */
export function buildSceneImagePrompt(params: {
  sceneDescription: string;
  narration?: string;
  topic?: string;
  niche?: string;
  visualArtStyle?: VisualArtStyle;
  characterBible?: string | null;
  sceneNumber?: number;
  totalScenes?: number;
  previousSceneVisual?: string | null;
  format: '9:16' | '16:9' | '1:1';
}): string {
  const style = normalizeVisualArtStyle(params.visualArtStyle);
  const aspectHint =
    params.format === '9:16'
      ? 'vertical 9:16 portrait composition, subject centered with clean breathing room for subtle slow motion pan/zoom'
      : params.format === '1:1'
        ? 'square 1:1 balanced cinematic composition'
        : 'widescreen 16:9 cinematic film frame with smooth depth layering';

  let styleDirective = '';
  switch (style) {
    case '3d_pixar':
      styleDirective =
        'High-budget 3D animated Pixar/Disney movie still, expressive lighting, rich subsurface scattering, vibrant cinematic colors, ultra-detailed 3D render';
      break;
    case 'anime_studio':
      styleDirective =
        'High-detail Makoto Shinkai / modern anime film still, dramatic rim lighting, crisp cel-shaded linework, atmospheric painted background';
      break;
    case 'dark_horror':
      styleDirective =
        'Atmospheric dark horror cinema still, moody chiaroscuro shadows, volumetric fog, eerie cold moonlight, intense suspenseful 35mm film grain';
      break;
    case 'vintage_documentary':
      styleDirective =
        'Authentic historical documentary cinematography, realistic period-accurate details, natural 35mm Kodak film color grading, museum-grade realism';
      break;
    case 'spiritual_divine':
      styleDirective =
        'Ethereal sacred cinematic artwork, warm golden divine rays, serene temple/cosmic atmosphere, luminous painterly realism, deeply reverent mood';
      break;
    case 'cinematic_realistic':
      styleDirective =
        'Ultra-photorealistic 8K cinematic film still, ARRI Alexa lens bokeh, dramatic volumetric lighting, sharp focus on main subject';
      break;
    case 'auto':
    default: {
      const nicheLower = (params.niche || '').toLowerCase();
      if (/horror|scary|mystery|crime/.test(nicheLower)) {
        styleDirective = 'Atmospheric dark suspense cinema still, moody dramatic lighting, sharp photorealism';
      } else if (/cartoon|kids|story|anime/.test(nicheLower)) {
        styleDirective = 'Vibrant 3D animated film still, warm expressive character lighting, ultra-crisp details';
      } else if (/spiritual|mythology|devotional/.test(nicheLower)) {
        styleDirective = 'Luminous sacred cinematic artwork, warm golden light rays, reverent epic detail';
      } else {
        styleDirective = 'Photorealistic 8K cinematic film still, crisp lighting, rich color depth';
      }
      break;
    }
  }

  const parts: string[] = [
    `Create a single clean visual scene depicting: ${params.sceneDescription.trim()}.`,
  ];
  if (typeof params.sceneNumber === 'number' && typeof params.totalScenes === 'number') {
    parts.push(`Sequence: Scene ${params.sceneNumber} of ${params.totalScenes}.`);
  }
  if (params.characterBible && params.characterBible.trim()) {
    parts.push(
      `Character & Visual Continuity Lock (KEEP IDENTICAL face, clothing, hair, palette across all scenes): ${params.characterBible.trim()}.`
    );
  }
  if (params.previousSceneVisual && params.previousSceneVisual.trim()) {
    parts.push(
      `Flow seamlessly from prior frame (${params.previousSceneVisual.trim().slice(0, 120)}) maintaining uniform lighting and world continuity.`
    );
  }
  parts.push(`Art Style: ${styleDirective}.`);
  parts.push(`Framing: ${aspectHint}.`);
  parts.push('STRICT RULE: Zero text, zero captions, zero watermarks, zero logos, zero split-screen frames.');

  return parts.join(' ').slice(0, 1250);
}

const GEMINI_IMAGE_MODEL_FALLBACKS = [
  'gemini-2.5-flash-image',
  'gemini-2.5-flash-image-preview',
  'gemini-2.0-flash-exp-image-generation',
];

const IMAGEN_MODEL_FALLBACKS = ['imagen-3.0-generate-002', 'imagen-3.0-fast-generate-001'];

function aspectRatioString(format: '9:16' | '16:9' | '1:1'): '9:16' | '16:9' | '1:1' {
  return format;
}

/**
 * Generates a custom, script-exact scene image using the user's own Gemini API key
 * (Gemini Native Image Generation with automatic Imagen fallback) and persists it to
 * Supabase Storage `source-media` so it plugs directly into FFmpeg rendering & scene swapping.
 */
export async function generateSceneImageWithGemini(params: {
  userId: string;
  projectId: string;
  sceneId: string;
  sceneNumber: number;
  totalScenes?: number;
  sceneDescription: string;
  narration?: string;
  topic?: string;
  niche?: string;
  visualArtStyle?: VisualArtStyle;
  characterBible?: string | null;
  previousSceneVisual?: string | null;
  format: '9:16' | '16:9' | '1:1';
  workDir?: string;
}): Promise<{
  candidate: ScoredMediaCandidate;
  storagePath: string;
  sha256: string;
  sizeBytes: number;
  localFilePath?: string;
  modelUsed: string;
} | null> {
  const cred = await resolveUserProviderKey(params.userId, 'gemini');
  if (!cred) {
    return null;
  }

  const prompt = buildSceneImagePrompt({
    sceneDescription: params.sceneDescription,
    narration: params.narration,
    topic: params.topic,
    niche: params.niche,
    visualArtStyle: params.visualArtStyle,
    characterBible: params.characterBible,
    sceneNumber: params.sceneNumber,
    totalScenes: params.totalScenes,
    previousSceneVisual: params.previousSceneVisual,
    format: params.format,
  });

  let imgBuf: Buffer | null = null;
  let mimeType = 'image/png';
  let modelUsed = '';

  // 1. Try Gemini native multimodal image generation models (generateContent with responseModalities: IMAGE)
  for (const model of GEMINI_IMAGE_MODEL_FALLBACKS) {
    try {
      const endpoint = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(
        model
      )}:generateContent?key=${encodeURIComponent(cred.apiKey)}`;
      const controller = new AbortController();
      const timeout = setTimeout(() => controller.abort(), 35_000);
      const res = await fetch(endpoint, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        signal: controller.signal,
        body: JSON.stringify({
          contents: [{ parts: [{ text: prompt }] }],
          generationConfig: {
            responseModalities: ['IMAGE', 'TEXT'],
          },
        }),
      }).finally(() => clearTimeout(timeout));

      if (!res.ok) continue;
      const json = (await res.json()) as {
        candidates?: Array<{
          content?: {
            parts?: Array<{
              inlineData?: { data?: string; mimeType?: string };
              inline_data?: { data?: string; mime_type?: string };
            }>;
          };
        }>;
      };
      const parts = json.candidates?.[0]?.content?.parts || [];
      for (const part of parts) {
        const inlineData = part.inlineData;
        const inlineSnake = part.inline_data;
        const b64 = inlineData?.data || inlineSnake?.data;
        if (b64) {
          const decoded = Buffer.from(b64, 'base64');
          if (decoded.length >= 2048) {
            imgBuf = decoded;
            mimeType = inlineData?.mimeType || inlineSnake?.mime_type || 'image/png';
            modelUsed = model;
            break;
          }
        }
      }
      if (imgBuf) break;
    } catch {
      // Try next Gemini image model
    }
  }

  // 2. Secondary fallback: Imagen :predict endpoint on the same Gemini API key
  if (!imgBuf) {
    for (const model of IMAGEN_MODEL_FALLBACKS) {
      try {
        const endpoint = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(
          model
        )}:predict?key=${encodeURIComponent(cred.apiKey)}`;
        const controller = new AbortController();
        const timeout = setTimeout(() => controller.abort(), 35_000);
        const res = await fetch(endpoint, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          signal: controller.signal,
          body: JSON.stringify({
            instances: [{ prompt }],
            parameters: {
              sampleCount: 1,
              aspectRatio: aspectRatioString(params.format),
            },
          }),
        }).finally(() => clearTimeout(timeout));

        if (!res.ok) continue;
        const json = (await res.json()) as {
          predictions?: Array<{ bytesBase64Encoded?: string; mimeType?: string }>;
        };
        const pred = json.predictions?.[0];
        if (pred?.bytesBase64Encoded) {
          const decoded = Buffer.from(pred.bytesBase64Encoded, 'base64');
          if (decoded.length >= 2048) {
            imgBuf = decoded;
            mimeType = pred.mimeType || 'image/png';
            modelUsed = model;
            break;
          }
        }
      } catch {
        // Try next model
      }
    }
  }

  if (!imgBuf) {
    return null;
  }

  const ext = mimeType.includes('jpeg') || mimeType.includes('jpg') ? '.jpg' : '.png';
  const sha256 = crypto.createHash('sha256').update(imgBuf).digest('hex');
  const storagePath = `${params.userId}/${params.projectId}/gemini_ai_s${params.sceneNumber}_${sha256.slice(0, 12)}${ext}`;

  const { error: uploadErr } = await uploadToStorageWithAutoBucket({
    bucket: 'source-media',
    storagePath,
    data: imgBuf,
    contentType: mimeType,
    upsert: true,
  });
  if (uploadErr) {
    throw new Error(`Failed to store Gemini AI scene image: ${uploadErr.message}`);
  }

  let localFilePath: string | undefined;
  if (params.workDir) {
    localFilePath = resolveConfinedPath(params.workDir, `scene_${params.sceneId}${ext}`);
    await fs.writeFile(localFilePath, imgBuf);
  }

  const dims =
    params.format === '9:16'
      ? { width: 1080, height: 1920 }
      : params.format === '1:1'
        ? { width: 1080, height: 1080 }
        : { width: 1920, height: 1080 };

  const candidate: ScoredMediaCandidate = {
    provider: 'ai_generated',
    externalId: `gemini-img-${sha256.slice(0, 14)}`,
    mediaType: 'image',
    originalUrl: `storage://source-media/${storagePath}`,
    downloadUrl: `storage://source-media/${storagePath}`,
    width: dims.width,
    height: dims.height,
    durationSec: 0,
    titleOrTags: params.sceneDescription.slice(0, 140),
    authorName: `Gemini AI (${modelUsed})`,
    licenseMetadata: {
      source: 'Gemini AI Image',
      model: modelUsed,
      visual_style: normalizeVisualArtStyle(params.visualArtStyle),
      prompt: params.sceneDescription.slice(0, 260),
    },
    relevanceScore: 0.96,
    isFallback: false,
  };

  return {
    candidate,
    storagePath,
    sha256,
    sizeBytes: imgBuf.length,
    localFilePath,
    modelUsed,
  };
}

export interface VisionThumbnailVerificationResult {
  selectedIdx: number | null;
  confidence: number;
  reason: string;
  imagePrompt?: string;
}

async function fetchLightweightThumbnailAsBase64(
  url: string
): Promise<{ data: string; mimeType: string } | null> {
  try {
    const safeUrl = await assertSafeExternalUrlAsync(url, 'media');
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 5_500);
    const res = await fetch(safeUrl.toString(), {
      method: 'GET',
      signal: controller.signal,
      headers: { Accept: 'image/jpeg,image/png,image/webp,image/*' },
    }).finally(() => clearTimeout(timeout));
    if (!res.ok) return null;
    const contentType = (res.headers.get('content-type') || 'image/jpeg').split(';')[0].trim().toLowerCase();
    if (!contentType.startsWith('image/')) return null;
    const arrayBuf = await res.arrayBuffer();
    const buf = Buffer.from(arrayBuf);
    // Keep Vision payload fast and Render-RAM-safe (<= 450 KB per thumbnail)
    if (buf.length < 512 || buf.length > 450_000) return null;
    return {
      data: buf.toString('base64'),
      mimeType: contentType,
    };
  } catch {
    return null;
  }
}

/**
 * Visually inspects up to 3 candidate thumbnails using Gemini Multimodal Vision against the
 * exact spoken script beat. Catches misleading stock tags (e.g. "bank" showing a riverbank
 * instead of money, or wrong subject/mood) and recommends a custom AI image prompt on mismatch.
 */
export async function verifySceneThumbnailsWithGeminiVision(params: {
  userId: string;
  narration: string;
  visualDescription: string;
  candidates: Array<{
    idx: number;
    mediaType: 'video' | 'image';
    previewUrl: string;
    description: string;
  }>;
}): Promise<VisionThumbnailVerificationResult | null> {
  const cred = await resolveUserProviderKey(params.userId, 'gemini');
  if (!cred || params.candidates.length === 0) return null;

  // Fetch up to 3 lightweight candidate preview thumbnails in parallel
  const topCandidates = params.candidates.slice(0, 3);
  const loaded = (
    await Promise.all(
      topCandidates.map(async (c) => {
        const img = await fetchLightweightThumbnailAsBase64(c.previewUrl);
        return img ? { ...c, img } : null;
      })
    )
  ).filter((item): item is NonNullable<typeof item> => item !== null);

  if (loaded.length === 0) return null;

  const models = (await resolveActiveGeminiTextModels(cred.apiKey)).slice(0, 2);
  const parts: Array<Record<string, unknown>> = [
    {
      text: [
        'You are a strict multimodal film editor visually checking stock thumbnails against a video script line.',
        `SPOKEN LINE: "${params.narration.slice(0, 220)}"`,
        `INTENDED VISUAL: "${params.visualDescription.slice(0, 200)}"`,
        'Inspect the attached candidate images in order. Pick the candidate idx whose ACTUAL visual frame literally matches the spoken line and intended scene.',
        'If NONE of the images genuinely match (e.g., wrong subject, text-heavy graphic, off-topic stock clip), set "selectedIdx": null and provide a sharp 12-18 word English "imagePrompt" to generate the exact scene.',
        'Return STRICT valid JSON only: { "selectedIdx": number | null, "confidence": 0-100, "reason": "short 1-line reason", "imagePrompt": "optional prompt if null" }.',
      ].join('\n'),
    },
  ];

  for (const item of loaded) {
    parts.push({
      text: `Candidate idx=${item.idx} (${item.mediaType}): ${item.description.slice(0, 90)}`,
    });
    parts.push({
      inline_data: {
        mime_type: item.img.mimeType,
        data: item.img.data,
      },
    });
  }

  for (const model of models) {
    try {
      const endpoint = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(
        model
      )}:generateContent?key=${encodeURIComponent(cred.apiKey)}`;
      const controller = new AbortController();
      const timeout = setTimeout(() => controller.abort(), 14_000);
      const res = await fetch(endpoint, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        signal: controller.signal,
        body: JSON.stringify({
          contents: [{ parts }],
          generationConfig: {
            responseMimeType: 'application/json',
            temperature: 0.1,
            maxOutputTokens: 256,
          },
        }),
      }).finally(() => clearTimeout(timeout));

      if (!res.ok) continue;
      const json = (await res.json()) as {
        candidates?: Array<{ content?: { parts?: Array<{ text?: string }> } }>;
      };
      const rawText = json.candidates?.[0]?.content?.parts?.[0]?.text || '';
      const jsonMatch = rawText.match(/\{[\s\S]*\}/);
      if (!jsonMatch) continue;
      const parsed = JSON.parse(jsonMatch[0]) as {
        selectedIdx?: number | null;
        confidence?: number;
        reason?: string;
        imagePrompt?: string;
      };
      const validIds = new Set(loaded.map((l) => l.idx));
      const selectedIdx =
        typeof parsed.selectedIdx === 'number' && validIds.has(parsed.selectedIdx)
          ? parsed.selectedIdx
          : null;
      return {
        selectedIdx,
        confidence: Math.max(0, Math.min(100, Math.round(Number(parsed.confidence || 0)))),
        reason: typeof parsed.reason === 'string' ? parsed.reason.slice(0, 160) : '',
        imagePrompt:
          typeof parsed.imagePrompt === 'string' && parsed.imagePrompt.trim()
            ? parsed.imagePrompt.trim().slice(0, 260)
            : undefined,
      };
    } catch {
      // Try next vision-capable Gemini model
    }
  }

  return null;
}
