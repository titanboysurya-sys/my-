import crypto from 'node:crypto';
import { createWriteStream } from 'node:fs';
import fs from 'node:fs/promises';
import { config } from '../config/env.js';
import { getSupabaseAdmin, uploadToStorageWithAutoBucket } from '../db/supabase.js';
import {
  assertSafeExternalUrl,
  assertSafeExternalUrlAsync,
  resolveConfinedPath,
} from '../security/urlGuard.js';
import { resolveUserProviderKey } from './credentialService.js';

export type MediaProviderDbKey =
  | 'pexels'
  | 'pixabay'
  | 'wikimedia'
  | 'nasa'
  | 'user_upload'
  | 'ai_generated';
export type MediaSourceMode = 'all' | 'open_source_only' | 'api_only';

export interface MediaCandidate {
  provider: MediaProviderDbKey;
  externalId: string;
  mediaType: 'video' | 'image';
  originalUrl: string;
  downloadUrl: string;
  previewImageUrl?: string;
  width: number;
  height: number;
  durationSec: number;
  titleOrTags: string;
  authorName: string;
  licenseMetadata: Record<string, unknown>;
  isUserSuppliedUrl?: boolean;
}

export interface ScoredMediaCandidate extends MediaCandidate {
  relevanceScore: number;
  isFallback: boolean;
}

export interface SceneMediaSearchInput {
  userId: string;
  projectId: string;
  sceneId: string;
  narration?: string;
  visualDescription: string;
  primaryKeyword: string;
  alternativeKeywords: string[];
  preferredType: 'video' | 'image';
  targetDurationSec: number;
  format: '9:16' | '16:9' | '1:1';
  usedExternalIds: Set<string>;
  mediaSourceMode?: MediaSourceMode;
  customMediaUrl?: string | null;
  niche?: string;
  contentStyle?: string;
  characterBible?: string | null;
}

export function isCartoonOrStylizedIntent(input: {
  niche?: string;
  contentStyle?: string;
  visualDescription?: string;
  primaryKeyword?: string;
  characterBible?: string | null;
}): boolean {
  const combined = `${input.niche || ''} ${input.contentStyle || ''} ${input.visualDescription || ''} ${input.primaryKeyword || ''} ${input.characterBible || ''}`;
  return /\b(cartoon|anime|animated|animation|pixar|disney|3d\s*art|2d\s*art|comic|manga|illustration|kids\s*story|fairy\s*tale|storybook|fantasy)\b/i.test(
    combined
  );
}

export function buildAiVisualSearchQuery(
  keyword: string,
  visualDescription: string,
  cartoonIntent: boolean,
  characterBible?: string | null
): string {
  const base = (keyword || visualDescription || '').trim();
  const charAnchor = (characterBible || '').replace(/\s+/g, ' ').trim().slice(0, 72);
  const withChar = charAnchor && !base.toLowerCase().includes(charAnchor.toLowerCase().slice(0, 16))
    ? `${charAnchor}, ${base}`.trim()
    : base;
  if (!withChar) return cartoonIntent ? 'colorful cartoon illustration' : 'cinematic scene';
  if (!cartoonIntent) return withChar;
  if (/\b(cartoon|anime|animated|illustration|3d|pixar|comic)\b/i.test(withChar)) {
    return withChar;
  }
  return `${withChar} cartoon illustration`;
}

/**
 * Multi-factor media relevance scorer with primary-subject anchoring and a strict zero-relevance gate.
 * Technical metadata (HD, portrait, duration) can NEVER push an unrelated clip past the acceptance threshold.
 */
export function scoreMediaCandidate(
  candidate: MediaCandidate,
  params: {
    keywords: string[];
    visualDescription: string;
    narration?: string;
    targetDurationSec: number;
    format: '9:16' | '16:9' | '1:1';
    preferredType: 'video' | 'image';
    alreadyUsed: boolean;
  }
): number {
  if (params.alreadyUsed) return 0;

  const primaryTokens = tokenize(params.keywords.slice(0, 2).join(' '));
  const contextTokens = tokenize(
    `${params.keywords.join(' ')} ${params.visualDescription} ${params.narration || ''}`
  );
  const candidateTokens = tokenize(candidate.titleOrTags);

  let primaryOverlap = 0;
  for (const token of primaryTokens) {
    if (candidateTokens.has(token)) primaryOverlap++;
  }

  let contextOverlap = 0;
  for (const token of contextTokens) {
    if (candidateTokens.has(token)) contextOverlap++;
  }

  const primaryScore =
    primaryTokens.size > 0
      ? Math.min(1, primaryOverlap / Math.min(2, primaryTokens.size))
      : 0;
  const contextScore =
    contextTokens.size > 0
      ? Math.min(1, contextOverlap / Math.min(4, contextTokens.size))
      : 0.35;

  const semanticScore =
    primaryTokens.size > 0
      ? Math.min(1, primaryScore * 0.75 + contextScore * 0.25)
      : contextScore;

  // Hard semantic gate: zero lexical overlap cannot score above 0.12 regardless of HD/portrait specs
  const totalOverlap = Math.max(primaryOverlap, contextOverlap);
  const semanticGate =
    totalOverlap === 0 ? 0.12 : primaryTokens.size > 0 && primaryOverlap === 0 && contextOverlap <= 1 ? 0.34 : 1.0;

  // Orientation match score
  const ratio = candidate.height > 0 ? candidate.width / candidate.height : 1;
  let orientationScore = 0.6;
  if (params.format === '9:16') {
    orientationScore = ratio < 0.85 ? 1.0 : ratio <= 1.2 ? 0.68 : 0.38;
  } else if (params.format === '16:9') {
    orientationScore = ratio > 1.3 ? 1.0 : ratio >= 0.9 ? 0.68 : 0.34;
  } else {
    orientationScore = ratio >= 0.8 && ratio <= 1.25 ? 1.0 : 0.72;
  }

  // Resolution quality score
  const minDim = Math.min(candidate.width || 1280, candidate.height || 720);
  const resolutionScore = minDim >= 1080 ? 1.0 : minDim >= 720 ? 0.85 : minDim >= 480 ? 0.58 : 0.3;

  // Duration suitability (penalize ultra-short < 2.2s video clips that loop choppily)
  let durationScore = 0.85;
  if (candidate.mediaType === 'video' && candidate.durationSec > 0) {
    if (candidate.durationSec < 2.2) {
      durationScore = 0.2;
    } else if (
      candidate.durationSec >= params.targetDurationSec * 0.85 &&
      candidate.durationSec <= params.targetDurationSec * 5
    ) {
      durationScore = 1.0;
    } else if (candidate.durationSec >= 2.5) {
      durationScore = 0.75;
    } else {
      durationScore = 0.4;
    }
  }

  const typeScore = candidate.mediaType === params.preferredType ? 1.0 : 0.72;

  const technicalScore =
    orientationScore * 0.42 +
    resolutionScore * 0.26 +
    durationScore * 0.18 +
    typeScore * 0.14;

  const combined =
    semanticScore * 0.72 + technicalScore * 0.28 * Math.min(1, semanticScore + 0.25);

  const gated = Math.min(semanticGate, combined);
  return Math.round(Math.max(0, Math.min(1, gated)) * 1000) / 1000;
}

function extractUrlSlugText(url: string): string {
  try {
    const pathname = new URL(url).pathname;
    return pathname
      .replace(/\/(video|photo|videos|photos|file|details)\//gi, ' ')
      .replace(/-\d+\/?$/g, ' ')
      .replace(/[-_/]+/g, ' ')
      .trim();
  } catch {
    return '';
  }
}

function stemToken(word: string): string {
  if (word.length > 5 && word.endsWith('ies')) return `${word.slice(0, -3)}y`;
  if (word.length > 5 && word.endsWith('ing')) return word.slice(0, -3);
  if (word.length > 4 && word.endsWith('es') && !word.endsWith('ses')) return word.slice(0, -2);
  if (word.length > 4 && word.endsWith('ed')) return word.slice(0, -2);
  if (word.length > 3 && word.endsWith('s') && !word.endsWith('ss')) return word.slice(0, -1);
  return word;
}

function tokenize(input: string): Set<string> {
  const stopWords = new Set([
    'the',
    'and',
    'for',
    'with',
    'from',
    'that',
    'this',
    'into',
    'over',
    'under',
    'about',
    'their',
    'there',
    'which',
    'while',
    'being',
    'shot',
    'scene',
    'view',
    'video',
    'photo',
    'image',
    'pexels',
    'pixabay',
    'free',
    'stock',
    'footage',
    'showing',
    'close',
    'closeup',
    'cinematic',
    'man',
    'woman',
    'person',
    'people',
    'human',
    'dark',
    'light',
    'bright',
    'background',
    'abstract',
    'motion',
    'slow',
    'fast',
    'dramatic',
    'glowing',
    'epic',
    'modern',
    'concept',
    'particle',
    'particles',
    'texture',
    'pattern',
    'blur',
    'bokeh',
    'loop',
    'clip',
    'beautiful',
    'amazing',
    'high',
    'quality',
    'full',
    'vertical',
    'portrait',
    'landscape',
    'aerial',
  ]);
  const out = new Set<string>();
  const words = input
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, ' ')
    .split(/\s+/);
  for (const raw of words) {
    if (raw.length < 3 || stopWords.has(raw)) continue;
    const stemmed = stemToken(raw);
    if (stemmed.length >= 3 && !stopWords.has(stemmed)) {
      out.add(stemmed);
    }
  }
  return out;
}

function hasNamedEntityOrBrandHint(input: SceneMediaSearchInput): boolean {
  if (input.preferredType === 'image') return true;
  const kw = input.primaryKeyword.trim();
  const desc = input.visualDescription.trim();
  // Detect proper nouns (e.g. Nvidia, Jensen Huang, Tesla, Taj Mahal, Bitcoin) or logos/portraits
  if (/\b(logo|ceo|founder|portrait|headquarters|building|statue|monument|company|brand)\b/i.test(`${kw} ${desc}`)) {
    return true;
  }
  const midSentenceCaps = desc.slice(1).match(/\b[A-Z][a-z]{2,}\b/g);
  return Boolean(midSentenceCaps && midSentenceCaps.length >= 1);
}

/**
 * Resolves a user-supplied open-source or direct HTTPS media link into a downloadable ScoredMediaCandidate.
 * Supports:
 * - Direct HTTPS image/video links (.mp4, .webm, .mov, .jpg, .jpeg, .png, .webp)
 * - Wikimedia Commons file pages (https://commons.wikimedia.org/wiki/File:...)
 * - Internet Archive item pages (https://archive.org/details/...)
 */
export async function resolveUserCustomMediaLink(
  rawUrl: string,
  sceneHint: string
): Promise<ScoredMediaCandidate | null> {
  const trimmed = rawUrl.trim();
  if (!trimmed) return null;

  const parsed = await assertSafeExternalUrlAsync(trimmed, 'user_media');
  let downloadUrl = parsed.toString();
  let mediaType: 'video' | 'image' = /\.(mp4|webm|mov|m4v)(\?|$)/i.test(parsed.pathname)
    ? 'video'
    : 'image';
  let sourceName = 'Custom Link';

  // Auto-resolve Wikimedia Commons wiki/File:... pages to direct file URL
  if (
    parsed.hostname.endsWith('wikimedia.org') &&
    /\/wiki\/File:/i.test(parsed.pathname)
  ) {
    const fileTitle = decodeURIComponent(parsed.pathname.replace(/^.*\/wiki\//i, ''));
    const apiUrl = `https://commons.wikimedia.org/w/api.php?action=query&titles=${encodeURIComponent(
      fileTitle
    )}&prop=imageinfo&iiprop=url|mime|size&format=json`;
    const res = await fetch(apiUrl, {
      headers: { 'User-Agent': 'AutoTubeStudio/1.0 (+https://autotubestudio.app)' },
    }).catch(() => null);
    if (res?.ok) {
      const data = (await res.json()) as {
        query?: {
          pages?: Record<string, { imageinfo?: Array<{ url?: string; mime?: string }> }>;
        };
      };
      const info = Object.values(data.query?.pages || {})[0]?.imageinfo?.[0];
      if (info?.url) {
        await assertSafeExternalUrlAsync(info.url, 'user_media');
        downloadUrl = info.url;
        mediaType = (info.mime || '').startsWith('video/') ? 'video' : 'image';
        sourceName = 'Wikimedia Commons Link';
      }
    }
  }

  // Auto-resolve Internet Archive /details/<id> pages to direct MP4/image file
  if (
    parsed.hostname.endsWith('archive.org') &&
    /^\/details\/([^/?#]+)/i.test(parsed.pathname)
  ) {
    const itemId = parsed.pathname.match(/^\/details\/([^/?#]+)/i)?.[1];
    if (itemId) {
      const metaRes = await fetch(`https://archive.org/metadata/${encodeURIComponent(itemId)}`).catch(
        () => null
      );
      if (metaRes?.ok) {
        const meta = (await metaRes.json()) as {
          files?: Array<{ name?: string; format?: string; size?: string }>;
        };
        const mp4 = (meta.files || []).find(
          (f) => f.name && /\.mp4$/i.test(f.name) && Number(f.size || 0) < config.maxDownloadBytes
        );
        const img = (meta.files || []).find((f) => f.name && /\.(jpg|jpeg|png)$/i.test(f.name));
        const chosen = mp4 || img;
        if (chosen?.name) {
          const direct = `https://archive.org/download/${encodeURIComponent(itemId)}/${encodeURIComponent(
            chosen.name
          )}`;
          await assertSafeExternalUrlAsync(direct, 'user_media');
          downloadUrl = direct;
          mediaType = mp4 ? 'video' : 'image';
          sourceName = 'Internet Archive Link';
        }
      }
    }
  }

  // If extension wasn't explicit, probe Content-Type via lightweight HEAD request
  if (!/\.(mp4|webm|mov|m4v|jpg|jpeg|png|webp)(\?|$)/i.test(new URL(downloadUrl).pathname)) {
    const controller = new AbortController();
    const t = setTimeout(() => controller.abort(), 6000);
    try {
      const head = await fetch(downloadUrl, { method: 'HEAD', signal: controller.signal });
      const ct = (head.headers.get('content-type') || '').toLowerCase();
      if (ct.startsWith('video/')) mediaType = 'video';
      else if (ct.startsWith('image/')) mediaType = 'image';
    } catch {
      // Fall back to default detection during download
    } finally {
      clearTimeout(t);
    }
  }

  const hashId = crypto.createHash('sha1').update(downloadUrl).digest('hex').slice(0, 14);
  return {
    provider: 'user_upload',
    externalId: `custom-${hashId}`,
    mediaType,
    originalUrl: trimmed,
    downloadUrl,
    width: 1280,
    height: 720,
    durationSec: mediaType === 'video' ? 8 : 0,
    titleOrTags: `${sceneHint} ${extractUrlSlugText(trimmed)}`.trim(),
    authorName: sourceName,
    licenseMetadata: { license: 'User Supplied Open-Source Link', source: sourceName },
    isUserSuppliedUrl: true,
    relevanceScore: 1.0,
    isFallback: mediaType === 'image',
  };
}

async function searchPexels(
  apiKey: string,
  query: string,
  mediaType: 'video' | 'image',
  format: '9:16' | '16:9' | '1:1'
): Promise<MediaCandidate[]> {
  const orientation = format === '9:16' ? 'portrait' : format === '16:9' ? 'landscape' : 'square';
  const url =
    mediaType === 'video'
      ? `https://api.pexels.com/videos/search?query=${encodeURIComponent(query)}&orientation=${orientation}&per_page=8`
      : `https://api.pexels.com/v1/search?query=${encodeURIComponent(query)}&orientation=${orientation}&per_page=8`;

  const res = await fetch(url, { headers: { Authorization: apiKey } }).catch(() => null);
  if (!res?.ok) return [];

  if (mediaType === 'video') {
    const data = (await res.json()) as {
      videos?: Array<{
        id: number;
        url: string;
        image?: string;
        duration: number;
        width: number;
        height: number;
        user?: { name?: string };
        video_files?: Array<{ link: string; width: number; height: number; file_type: string }>;
        video_pictures?: Array<{ picture?: string }>;
      }>;
    };
    return (data.videos || [])
      .map((v): MediaCandidate | null => {
        const maxWidth =
          process.env.RENDER === 'true' && process.env.HIGH_MEMORY_WORKER !== 'true' ? 1280 : 1920;
        const mp4Files = (v.video_files || [])
          .filter((f) => f.file_type === 'video/mp4' && f.width <= maxWidth)
          .sort((a, b) => b.width * b.height - a.width * a.height);
        const fallbackFiles = (v.video_files || [])
          .filter((f) => f.file_type === 'video/mp4' && f.width <= 1920)
          .sort((a, b) => a.width * a.height - b.width * b.height);
        const best = mp4Files[0] || fallbackFiles[0] || v.video_files?.[0];
        if (!best?.link) return null;
        return {
          provider: 'pexels' as const,
          externalId: `pexels-v-${v.id}`,
          mediaType: 'video' as const,
          originalUrl: v.url,
          downloadUrl: best.link,
          previewImageUrl: v.image || v.video_pictures?.[0]?.picture || undefined,
          width: best.width || v.width,
          height: best.height || v.height,
          durationSec: v.duration || 5,
          titleOrTags: extractUrlSlugText(v.url),
          authorName: v.user?.name || 'Pexels Creator',
          licenseMetadata: { source: 'Pexels', license: 'Pexels License', attributionRequired: false },
        };
      })
      .filter((x): x is MediaCandidate => x !== null);
  } else {
    const data = (await res.json()) as {
      photos?: Array<{
        id: number;
        url: string;
        width: number;
        height: number;
        alt?: string;
        photographer?: string;
        src?: { medium?: string; large?: string; large2x?: string; original?: string };
      }>;
    };
    return (data.photos || [])
      .map((p): MediaCandidate | null => {
        const dl = p.src?.large2x || p.src?.original;
        if (!dl) return null;
        return {
          provider: 'pexels' as const,
          externalId: `pexels-i-${p.id}`,
          mediaType: 'image' as const,
          originalUrl: p.url,
          downloadUrl: dl,
          previewImageUrl: p.src?.medium || p.src?.large || dl,
          width: p.width,
          height: p.height,
          durationSec: 0,
          titleOrTags: `${p.alt || ''} ${extractUrlSlugText(p.url)}`.trim(),
          authorName: p.photographer || 'Pexels Photographer',
          licenseMetadata: { source: 'Pexels', license: 'Pexels License', attributionRequired: false },
        };
      })
      .filter((x): x is MediaCandidate => x !== null);
  }
}

async function searchPixabay(
  apiKey: string,
  query: string,
  mediaType: 'video' | 'image'
): Promise<MediaCandidate[]> {
  const endpoint =
    mediaType === 'video'
      ? `https://pixabay.com/api/videos/?key=${encodeURIComponent(apiKey)}&q=${encodeURIComponent(query)}&per_page=8&safesearch=true`
      : `https://pixabay.com/api/?key=${encodeURIComponent(apiKey)}&q=${encodeURIComponent(query)}&image_type=photo&per_page=8&safesearch=true`;

  const res = await fetch(endpoint).catch(() => null);
  if (!res?.ok) return [];

  if (mediaType === 'video') {
    const data = (await res.json()) as {
      hits?: Array<{
        id: number;
        pageURL: string;
        tags: string;
        duration: number;
        user: string;
        picture_id?: string;
        videos?: {
          tiny?: { url: string; width: number; height: number; thumbnail?: string };
          small?: { url: string; width: number; height: number; thumbnail?: string };
          medium?: { url: string; width: number; height: number; thumbnail?: string };
          large?: { url: string; width: number; height: number; thumbnail?: string };
        };
      }>;
    };
    return (data.hits || [])
      .map((h): MediaCandidate | null => {
        const stream = h.videos?.medium?.url ? h.videos.medium : h.videos?.large;
        if (!stream?.url) return null;
        const thumb =
          h.videos?.medium?.thumbnail ||
          h.videos?.small?.thumbnail ||
          h.videos?.tiny?.thumbnail ||
          (h.picture_id ? `https://i.vimeocdn.com/video/${h.picture_id}_640x360.jpg` : undefined);
        return {
          provider: 'pixabay' as const,
          externalId: `pixabay-v-${h.id}`,
          mediaType: 'video' as const,
          originalUrl: h.pageURL,
          downloadUrl: stream.url,
          previewImageUrl: thumb,
          width: stream.width,
          height: stream.height,
          durationSec: h.duration || 5,
          titleOrTags: h.tags || '',
          authorName: h.user || 'Pixabay Creator',
          licenseMetadata: { source: 'Pixabay', license: 'Pixabay Content License', attributionRequired: false },
        };
      })
      .filter((x): x is MediaCandidate => x !== null);
  } else {
    const data = (await res.json()) as {
      hits?: Array<{
        id: number;
        pageURL: string;
        tags: string;
        imageWidth: number;
        imageHeight: number;
        previewURL?: string;
        webformatURL?: string;
        largeImageURL: string;
        user: string;
      }>;
    };
    return (data.hits || [])
      .filter((h) => Boolean(h.largeImageURL))
      .map((h) => ({
        provider: 'pixabay' as const,
        externalId: `pixabay-i-${h.id}`,
        mediaType: 'image' as const,
        originalUrl: h.pageURL,
        downloadUrl: h.largeImageURL,
        previewImageUrl: h.webformatURL || h.previewURL || h.largeImageURL,
        width: h.imageWidth,
        height: h.imageHeight,
        durationSec: 0,
        titleOrTags: h.tags || '',
        authorName: h.user || 'Pixabay Contributor',
        licenseMetadata: { source: 'Pixabay', license: 'Pixabay Content License', attributionRequired: false },
      }));
  }
}

/**
 * Open-Source (No API Key): Wikimedia Commons high-res CC/Public Domain images
 */
async function searchWikimediaCommonsImages(query: string): Promise<MediaCandidate[]> {
  const url = `https://commons.wikimedia.org/w/api.php?action=query&generator=search&gsrnamespace=6&gsrsearch=${encodeURIComponent(
    `${query} filetype:bitmap`
  )}&gsrlimit=8&prop=imageinfo&iiprop=url|size|mime|extmetadata&format=json`;
  const res = await fetch(url, {
    headers: { 'User-Agent': 'AutoTubeStudio/1.0 (+https://autotubestudio.app)' },
  }).catch(() => null);
  if (!res?.ok) return [];

  const data = (await res.json()) as {
    query?: {
      pages?: Record<
        string,
        {
          pageid: number;
          title: string;
          imageinfo?: Array<{
            url: string;
            descriptionurl: string;
            width: number;
            height: number;
            mime?: string;
            extmetadata?: {
              LicenseShortName?: { value?: string };
              Artist?: { value?: string };
              ImageDescription?: { value?: string };
            };
          }>;
        }
      >;
    };
  };

  const pages = Object.values(data.query?.pages || {});
  return pages
    .map((p): MediaCandidate | null => {
      const info = p.imageinfo?.[0];
      if (!info?.url || info.width < 640) return null;
      if (info.mime && !/^image\/(jpeg|png|webp)$/i.test(info.mime)) return null;
      const cleanTitle = p.title.replace(/^File:/i, '').replace(/\.[^.]+$/, '').replace(/[_-]+/g, ' ');
      const desc = (info.extmetadata?.ImageDescription?.value || '')
        .replace(/<[^>]+>/g, ' ')
        .slice(0, 140);
      return {
        provider: 'wikimedia' as const,
        externalId: `wiki-${p.pageid}`,
        mediaType: 'image' as const,
        originalUrl: info.descriptionurl || info.url,
        downloadUrl: info.url,
        width: info.width,
        height: info.height,
        durationSec: 0,
        titleOrTags: `${cleanTitle} ${desc}`.trim(),
        authorName: (info.extmetadata?.Artist?.value || 'Wikimedia Contributor')
          .replace(/<[^>]+>/g, '')
          .slice(0, 120),
        licenseMetadata: {
          source: 'Wikimedia Commons',
          license: info.extmetadata?.LicenseShortName?.value || 'Wikimedia Commons',
          attributionRequired: true,
        },
      };
    })
    .filter((x): x is MediaCandidate => x !== null);
}

/**
 * Open-Source (No API Key): Openverse Creative Commons curated photo & illustration index
 */
async function searchOpenverseImages(
  query: string,
  format: '9:16' | '16:9' | '1:1'
): Promise<MediaCandidate[]> {
  const aspect = format === '9:16' ? 'tall' : format === '16:9' ? 'wide' : 'square';
  const fetchOpenverse = async (withAspect: boolean) => {
    const url = withAspect
      ? `https://api.openverse.org/v1/images/?q=${encodeURIComponent(
          query
        )}&aspect_ratio=${aspect}&license_type=commercial&page_size=8`
      : `https://api.openverse.org/v1/images/?q=${encodeURIComponent(
          query
        )}&license_type=commercial&page_size=8`;
    const res = await fetch(url, {
      signal: controller.signal,
      headers: { 'User-Agent': 'AutoTubeStudio/1.0' },
    }).catch(() => null);
    if (!res?.ok) return [];
    const data = (await res.json()) as {
      results?: Array<{
        id: string;
        title?: string;
        url?: string;
        foreign_landing_url?: string;
        width?: number;
        height?: number;
        creator?: string;
        license?: string;
        tags?: Array<{ name?: string }>;
      }>;
    };
    return data.results || [];
  };

  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 8000);
  try {
    let results = await fetchOpenverse(true);
    if (results.length < 2) {
      const broad = await fetchOpenverse(false);
      if (broad.length > results.length) results = broad;
    }

    return results
      .map((r): MediaCandidate | null => {
        if (!r.url || !r.url.startsWith('https://')) return null;
        const w = r.width || 1280;
        const h = r.height || 720;
        if (Math.max(w, h) < 480) return null;
        try {
          assertSafeExternalUrl(r.url, 'user_media');
        } catch {
          return null;
        }
        const tagText = (r.tags || []).map((t) => t.name || '').join(' ');
        return {
          provider: 'wikimedia' as const, // stored under open-license provider enum
          externalId: `openverse-${r.id}`,
          mediaType: 'image' as const,
          originalUrl: r.foreign_landing_url || r.url,
          downloadUrl: r.url,
          width: w,
          height: h,
          durationSec: 0,
          titleOrTags: `${r.title || ''} ${tagText}`.trim(),
          authorName: r.creator || 'Openverse Creator',
          licenseMetadata: {
            source: 'Openverse',
            license: r.license || 'CC-BY',
            attributionRequired: true,
          },
          isUserSuppliedUrl: true,
        };
      })
      .filter((x): x is MediaCandidate => x !== null);
  } finally {
    clearTimeout(timeout);
  }
}

/**
 * Backend-Only AI Visual Source (No User API Key): Lexica AI prompt-matched image search
 * Endpoint: GET https://lexica.art/api/v1/search?q=...
 */
export async function searchLexicaImages(query: string): Promise<MediaCandidate[]> {
  const url = `https://lexica.art/api/v1/search?q=${encodeURIComponent(query)}`;
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 8000);
  try {
    const res = await fetch(url, {
      signal: controller.signal,
      headers: {
        'User-Agent': 'AutoTubeStudio/1.0',
        Accept: 'application/json',
      },
    }).catch(() => null);
    if (!res?.ok) return [];

    const data = (await res.json()) as {
      images?: Array<{
        id?: string;
        gallery?: string;
        src?: string;
        srcSmall?: string;
        prompt?: string;
        width?: number;
        height?: number;
        model?: string;
        nsfw?: boolean;
      }>;
    };

    return (data.images || [])
      .slice(0, 10)
      .map((img): MediaCandidate | null => {
        if (!img.id || img.nsfw || !img.src?.startsWith('https://')) return null;
        const w = Number(img.width || 768);
        const h = Number(img.height || 768);
        if (Math.max(w, h) < 480) return null;
        try {
          assertSafeExternalUrl(img.src, 'media');
        } catch {
          return null;
        }
        return {
          provider: 'ai_generated',
          externalId: `lexica-${img.id}`,
          mediaType: 'image',
          originalUrl: img.gallery || img.src,
          downloadUrl: img.src,
          previewImageUrl: img.srcSmall || img.src,
          width: w,
          height: h,
          durationSec: 0,
          titleOrTags: (img.prompt || '').trim(),
          authorName: 'Lexica AI',
          licenseMetadata: {
            source: 'Lexica AI',
            model: img.model || 'stable-diffusion',
            attributionRequired: false,
          },
        };
      })
      .filter((x): x is MediaCandidate => x !== null);
  } finally {
    clearTimeout(timeout);
  }
}

/**
 * Backend-Only AI Visual Source (No User API Key): Civitai public model & artwork search
 * Endpoint: GET https://civitai.com/api/v1/models?query=...&nsfw=false
 */
export async function searchCivitaiImages(query: string): Promise<MediaCandidate[]> {
  const fetchCivitaiModels = async (paramStr: string) => {
    const url = `https://civitai.com/api/v1/models?${paramStr}&nsfw=false&limit=6&sort=Highest%20Rated`;
    const res = await fetch(url, {
      signal: controller.signal,
      headers: {
        'User-Agent': 'AutoTubeStudio/1.0',
        Accept: 'application/json',
      },
    }).catch(() => null);
    if (!res?.ok) return [];
    const data = (await res.json()) as {
      items?: Array<{
        id?: number;
        name?: string;
        nsfw?: boolean;
        tags?: string[];
        modelVersions?: Array<{
          images?: Array<{
            id?: number;
            url?: string;
            type?: string;
            width?: number;
            height?: number;
            nsfwLevel?: number;
            meta?: { prompt?: string };
          }>;
        }>;
      }>;
    };
    return data.items || [];
  };

  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 8000);
  try {
    let items = await fetchCivitaiModels(`query=${encodeURIComponent(query)}`);
    if (items.length === 0) {
      const firstTag = query.split(/\s+/).find((w) => w.length >= 3);
      if (firstTag) {
        items = await fetchCivitaiModels(`tag=${encodeURIComponent(firstTag.toLowerCase())}`);
      }
    }

    const out: MediaCandidate[] = [];
    for (const item of items) {
      if (item.nsfw) continue;
      const versionImages = item.modelVersions?.[0]?.images || [];
      for (const img of versionImages.slice(0, 3)) {
        if (!img.url?.startsWith('https://')) continue;
        if (img.type && img.type.toLowerCase() !== 'image') continue;
        if (typeof img.nsfwLevel === 'number' && img.nsfwLevel > 2) continue;
        const upgradedUrl = img.url.replace(/\/width=\d+\//i, '/width=1080/');
        try {
          assertSafeExternalUrl(upgradedUrl, 'media');
        } catch {
          continue;
        }
        const imgId =
          img.id || crypto.createHash('sha1').update(upgradedUrl).digest('hex').slice(0, 12);
        out.push({
          provider: 'ai_generated',
          externalId: `civitai-${imgId}`,
          mediaType: 'image',
          originalUrl: `https://civitai.com/models/${item.id || ''}`,
          downloadUrl: upgradedUrl,
          width: Number(img.width || 1024),
          height: Number(img.height || 1024),
          durationSec: 0,
          titleOrTags: `${item.name || ''} ${(item.tags || []).join(' ')} ${
            img.meta?.prompt || ''
          }`.trim(),
          authorName: 'Civitai AI',
          licenseMetadata: {
            source: 'Civitai AI',
            modelName: item.name || 'Civitai Community Model',
            attributionRequired: false,
          },
        });
      }
    }
    return out;
  } finally {
    clearTimeout(timeout);
  }
}

/**
 * Backend-Only AI Image Generator (No User Key Required; uses AI_HORDE_API_KEY or '0000000000'):
 * AI Horde (https://aihorde.net/api/v2/generate/async) generates fresh scene artwork
 * for cartoons, animations, or scenes with no stock/open-source photo match.
 */
export async function generateImageWithAiHorde(params: {
  prompt: string;
  format: '9:16' | '16:9' | '1:1';
  isCartoon: boolean;
  maxPollCycles?: number;
}): Promise<ScoredMediaCandidate | null> {
  const apiKey = (process.env.AI_HORDE_API_KEY || '0000000000').trim();
  const dims =
    params.format === '9:16'
      ? { width: 512, height: 896 }
      : params.format === '16:9'
        ? { width: 896, height: 512 }
        : { width: 640, height: 640 };

  const cleanPrompt = params.prompt.replace(/[\r\n]+/g, ' ').trim().slice(0, 260);
  if (!cleanPrompt) return null;

  const styledPrompt = params.isCartoon
    ? `${cleanPrompt}, vibrant 3d cartoon animation style, colorful clean lighting, high detail, expressive`
    : `${cleanPrompt}, cinematic digital illustration, crisp lighting, ultra detailed, 8k`;

  const headers = {
    'Content-Type': 'application/json',
    apikey: apiKey,
    'Client-Agent': 'AutoTubeStudio:1.0:backend',
  };

  const controller = new AbortController();
  const overallTimeout = setTimeout(() => controller.abort(), 32_000);
  try {
    const submitRes = await fetch('https://aihorde.net/api/v2/generate/async', {
      method: 'POST',
      headers,
      signal: controller.signal,
      body: JSON.stringify({
        prompt: styledPrompt,
        params: {
          steps: 20,
          width: dims.width,
          height: dims.height,
          n: 1,
          cfg_scale: 7,
          sampler_name: 'k_euler_a',
        },
        nsfw: false,
        censor_nsfw: true,
        trusted_workers: false,
        r2: true,
        models: ['Deliberate', 'stable_diffusion'],
      }),
    }).catch(() => null);

    if (!submitRes?.ok) return null;
    const submitData = (await submitRes.json()) as { id?: string };
    const jobId = submitData.id;
    if (!jobId) return null;

    const maxCycles = params.maxPollCycles ?? 10;
    for (let cycle = 0; cycle < maxCycles; cycle++) {
      await new Promise((r) => setTimeout(r, 2500));
      const statusRes = await fetch(
        `https://aihorde.net/api/v2/generate/status/${encodeURIComponent(jobId)}`,
        {
          headers: { 'Client-Agent': 'AutoTubeStudio:1.0:backend' },
          signal: controller.signal,
        }
      ).catch(() => null);
      if (!statusRes?.ok) continue;

      const status = (await statusRes.json()) as {
        finished?: boolean | number;
        faulted?: boolean;
        wait_time?: number;
        generations?: Array<{ img?: string; censored?: boolean; model?: string }>;
      };

      if (status.faulted) return null;
      if (Number(status.wait_time || 0) > 120 && cycle >= 2) {
        // Queue too slow for synchronous pipeline wait; bail cleanly
        return null;
      }

      if (status.finished === true || status.finished === 1) {
        const gen = status.generations?.[0];
        if (!gen?.img || gen.censored || !gen.img.startsWith('https://')) {
          return null;
        }
        try {
          assertSafeExternalUrl(gen.img, 'user_media');
        } catch {
          return null;
        }
        return {
          provider: 'ai_generated',
          externalId: `aihorde-${jobId}`,
          mediaType: 'image',
          originalUrl: `https://aihorde.net/#${jobId}`,
          downloadUrl: gen.img,
          width: dims.width,
          height: dims.height,
          durationSec: 0,
          titleOrTags: styledPrompt,
          authorName: 'AI Horde',
          licenseMetadata: {
            source: 'AI Horde',
            model: gen.model || 'stable_diffusion',
            attributionRequired: false,
          },
          isUserSuppliedUrl: true,
          relevanceScore: 0.84,
          isFallback: true,
        };
      }
    }
    return null;
  } finally {
    clearTimeout(overallTimeout);
  }
}

/**
 * Open-Source (No API Key): NASA Public Domain Image Library (great for space, science, earth, tech)
 */
async function searchNasaImages(query: string): Promise<MediaCandidate[]> {
  const url = `https://images-api.nasa.gov/search?q=${encodeURIComponent(
    query
  )}&media_type=image&page_size=6`;
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 7000);
  try {
    const res = await fetch(url, { signal: controller.signal }).catch(() => null);
    if (!res?.ok) return [];

    const data = (await res.json()) as {
      collection?: {
        items?: Array<{
          data?: Array<{
            nasa_id?: string;
            title?: string;
            description?: string;
            keywords?: string[];
          }>;
          links?: Array<{ href?: string; rel?: string; render?: string }>;
        }>;
      };
    };

    return (data.collection?.items || [])
      .map((item): MediaCandidate | null => {
        const meta = item.data?.[0];
        const preview = item.links?.find((l) => l.rel === 'preview' && l.href?.startsWith('https://'));
        if (!meta?.nasa_id || !preview?.href) return null;
        return {
          provider: 'nasa' as const,
          externalId: `nasa-${meta.nasa_id}`,
          mediaType: 'image' as const,
          originalUrl: `https://images.nasa.gov/details-${meta.nasa_id}`,
          downloadUrl: preview.href,
          width: 1280,
          height: 720,
          durationSec: 0,
          titleOrTags: `${meta.title || ''} ${(meta.keywords || []).join(' ')} ${(meta.description || '').slice(0, 120)}`.trim(),
          authorName: 'NASA Public Domain',
          licenseMetadata: { source: 'NASA', license: 'Public Domain', attributionRequired: false },
        };
      })
      .filter((x): x is MediaCandidate => x !== null);
  } finally {
    clearTimeout(timeout);
  }
}

/**
 * Open-Source (No API Key): The Metropolitan Museum of Art Open Access API (world-class public domain art & historical artifacts)
 */
async function searchMetMuseumImages(query: string): Promise<MediaCandidate[]> {
  const searchUrl = `https://collectionapi.metmuseum.org/public/collection/v1/search?q=${encodeURIComponent(query)}`;
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 7000);
  try {
    const res = await fetch(searchUrl, { signal: controller.signal }).catch(() => null);
    if (!res?.ok) return [];

    const searchData = (await res.json()) as { objectIDs?: number[] };
    const objectIDs = (searchData.objectIDs || []).slice(0, 4);
    if (objectIDs.length === 0) return [];

    const candidates: MediaCandidate[] = [];
    for (const objectID of objectIDs) {
      const objUrl = `https://collectionapi.metmuseum.org/public/collection/v1/objects/${objectID}`;
      const objRes = await fetch(objUrl, { signal: controller.signal }).catch(() => null);
      if (!objRes?.ok) continue;

      const objData = (await objRes.json()) as {
        objectID?: number;
        title?: string;
        artistDisplayName?: string;
        primaryImage?: string;
        primaryImageSmall?: string;
        medium?: string;
        culture?: string;
      };

      const imageUrl = objData.primaryImage || objData.primaryImageSmall;
      if (!imageUrl || !imageUrl.startsWith('https://')) continue;

      candidates.push({
        provider: 'wikimedia' as const, // stored under open-license provider enum
        externalId: `met-${objData.objectID || objectID}`,
        mediaType: 'image' as const,
        originalUrl: `https://www.metmuseum.org/art/collection/search/${objData.objectID || objectID}`,
        downloadUrl: imageUrl,
        width: 1280,
        height: 720,
        durationSec: 0,
        titleOrTags: `${objData.title || ''} ${objData.artistDisplayName || ''} ${objData.medium || ''} ${objData.culture || ''}`.trim(),
        authorName: objData.artistDisplayName || 'The Metropolitan Museum of Art',
        licenseMetadata: { source: 'Metropolitan Museum of Art', license: 'Open Access / Public Domain', attributionRequired: false },
      });
    }

    return candidates;
  } finally {
    clearTimeout(timeout);
  }
}

/**
 * Open-Source (No API Key): Internet Archive Public Domain / Creative Commons MP4 clips
 */
async function searchInternetArchiveVideos(query: string): Promise<MediaCandidate[]> {
  const url = `https://archive.org/advancedsearch.php?q=${encodeURIComponent(
    `(${query}) AND mediatype:movies AND format:"h.264"`
  )}&fl[]=identifier&fl[]=title&fl[]=description&fl[]=subject&rows=4&output=json`;
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 7000);
  try {
    const res = await fetch(url, { signal: controller.signal }).catch(() => null);
    if (!res?.ok) return [];

    const data = (await res.json()) as {
      response?: {
        docs?: Array<{
          identifier?: string;
          title?: string;
          description?: string | string[];
          subject?: string | string[];
        }>;
      };
    };

    const docs = (data.response?.docs || []).slice(0, 3);
    const out: MediaCandidate[] = [];

    for (const doc of docs) {
      if (!doc.identifier) continue;
      const metaRes = await fetch(
        `https://archive.org/metadata/${encodeURIComponent(doc.identifier)}/files`,
        { signal: controller.signal }
      ).catch(() => null);
      if (!metaRes?.ok) continue;
      const meta = (await metaRes.json()) as {
        result?: Array<{ name?: string; size?: string; length?: string; width?: string; height?: string }>;
      };
      const mp4 = (meta.result || []).find(
        (f) =>
          f.name &&
          /\.mp4$/i.test(f.name) &&
          Number(f.size || 0) > 20_000 &&
          Number(f.size || 0) < 28 * 1024 * 1024
      );
      if (!mp4?.name) continue;
      const subjects = Array.isArray(doc.subject) ? doc.subject.join(' ') : doc.subject || '';
      out.push({
        provider: 'wikimedia' as const, // open-source bucket in media_assets enum
        externalId: `ia-${doc.identifier}`,
        mediaType: 'video',
        originalUrl: `https://archive.org/details/${doc.identifier}`,
        downloadUrl: `https://archive.org/download/${encodeURIComponent(
          doc.identifier
        )}/${encodeURIComponent(mp4.name)}`,
        width: Number(mp4.width || 1280),
        height: Number(mp4.height || 720),
        durationSec: Math.min(60, Math.max(4, Number(mp4.length || 10))),
        titleOrTags: `${doc.title || ''} ${subjects}`.trim(),
        authorName: 'Internet Archive',
        licenseMetadata: {
          source: 'Internet Archive',
          license: 'Public Domain / Creative Commons',
          attributionRequired: false,
        },
      });
    }
    return out;
  } finally {
    clearTimeout(timeout);
  }
}

function evaluateCandidatesForScene(
  candidates: MediaCandidate[],
  input: SceneMediaSearchInput,
  keywords: string[],
  opts: { isFallback: boolean; cartoonIntent: boolean; hasNoStockApiKey: boolean }
): ScoredMediaCandidate[] {
  return candidates
    .map((c) => {
      const baseScore = scoreMediaCandidate(c, {
        keywords,
        visualDescription: input.visualDescription,
        narration: input.narration,
        targetDurationSec: input.targetDurationSec,
        format: input.format,
        preferredType: opts.cartoonIntent ? 'image' : input.preferredType,
        alreadyUsed: input.usedExternalIds.has(c.externalId),
      });
      // Boost stylized AI artwork only when there is real semantic relevance (> 0.34)
      const styleBoost =
        baseScore > 0.34 && c.provider === 'ai_generated' && (opts.cartoonIntent || opts.hasNoStockApiKey)
          ? 0.08
          : 0;
      const adjusted = Math.round(Math.min(1, baseScore + styleBoost) * 1000) / 1000;
      return {
        ...c,
        isFallback: opts.isFallback,
        relevanceScore: adjusted,
      };
    })
    .filter((c) => c.relevanceScore > 0);
}

function dedupeAndSortCandidates(list: ScoredMediaCandidate[], limit = 6): ScoredMediaCandidate[] {
  const bestById = new Map<string, ScoredMediaCandidate>();
  for (const item of list) {
    const prev = bestById.get(item.externalId);
    if (!prev || item.relevanceScore > prev.relevanceScore) {
      bestById.set(item.externalId, item);
    }
  }
  return Array.from(bestById.values())
    .sort((a, b) => b.relevanceScore - a.relevanceScore)
    .slice(0, limit);
}

/**
 * Gathers a multi-source candidate pool for one scene across stock videos AND open-source / AI
 * visual libraries (Wikimedia Commons, Openverse, Lexica AI, Civitai AI, NASA, Pexels, Pixabay)
 * so an AI continuity verifier can pick the visual that literally matches the voiceover beat.
 */
export async function gatherSceneMediaCandidates(
  input: SceneMediaSearchInput
): Promise<{ customMatch: ScoredMediaCandidate | null; candidates: ScoredMediaCandidate[] }> {
  // Pass 0: Exact user-supplied media link for this scene
  if (input.customMediaUrl?.trim()) {
    try {
      const resolved = await resolveUserCustomMediaLink(
        input.customMediaUrl.trim(),
        input.visualDescription || input.primaryKeyword
      );
      if (resolved) return { customMatch: resolved, candidates: [] };
    } catch (err) {
      console.warn(
        `[AutoTube Media] Custom link skipped for scene ${input.sceneId}: ${
          err instanceof Error ? err.message : String(err)
        }`
      );
    }
  }

  const mode: MediaSourceMode = input.mediaSourceMode || 'all';
  const useApis = mode !== 'open_source_only';
  const useOpenSource = mode !== 'api_only';
  const cartoonIntent = isCartoonOrStylizedIntent(input);
  const namedEntityHint = hasNamedEntityOrBrandHint(input);

  const pexelsCred = useApis ? await resolveUserProviderKey(input.userId, 'pexels') : null;
  const pixabayCred = useApis ? await resolveUserProviderKey(input.userId, 'pixabay') : null;
  const hasNoStockApiKey = !pexelsCred && !pixabayCred;

  const keywords = [input.primaryKeyword, ...input.alternativeKeywords]
    .map((k) => k.trim())
    .filter(Boolean);

  const evalOpts = { cartoonIntent, hasNoStockApiKey };
  const rawPool: ScoredMediaCandidate[] = [];

  // Pass 1: Stock videos (Pexels / Pixabay) for non-cartoon scenes
  if (useApis && !cartoonIntent && (pexelsCred || pixabayCred)) {
    for (const kw of keywords.slice(0, 2)) {
      const queries: Array<Promise<MediaCandidate[]>> = [];
      if (pexelsCred) queries.push(searchPexels(pexelsCred.apiKey, kw, 'video', input.format));
      if (pixabayCred) queries.push(searchPixabay(pixabayCred.apiKey, kw, 'video'));
      const batches = await Promise.all(queries);
      rawPool.push(...evaluateCandidatesForScene(batches.flat(), input, keywords, { ...evalOpts, isFallback: false }));
    }
  }

  const topVideoNow = dedupeAndSortCandidates(rawPool, 1)[0];
  const hasUltraStrongVideo =
    Boolean(topVideoNow && topVideoNow.relevanceScore >= 0.84 && topVideoNow.durationSec >= 2.5) &&
    !cartoonIntent &&
    !namedEntityHint;

  // Pass 2: Always also query Open-Source + AI visual libraries (Wikimedia, Openverse, Lexica, Civitai, NASA, stock images)
  // unless a near-perfect non-entity stock video already matched — guarantees named people/brands/objects match accurately!
  if (!hasUltraStrongVideo) {
    for (const kw of keywords.slice(0, 2)) {
      const queries: Array<Promise<MediaCandidate[]>> = [];
      if (pexelsCred) queries.push(searchPexels(pexelsCred.apiKey, kw, 'image', input.format));
      if (pixabayCred) queries.push(searchPixabay(pixabayCred.apiKey, kw, 'image'));
      if (useOpenSource) {
        const aiQuery = buildAiVisualSearchQuery(
          kw,
          input.visualDescription,
          cartoonIntent,
          input.characterBible
        );
        queries.push(searchLexicaImages(aiQuery));
        queries.push(searchCivitaiImages(aiQuery));
        queries.push(searchOpenverseImages(kw, input.format));
        queries.push(searchWikimediaCommonsImages(kw));
        if (!cartoonIntent) {
          queries.push(searchNasaImages(kw));
          queries.push(searchMetMuseumImages(kw));
        }
      }
      const batches = await Promise.all(queries);
      rawPool.push(...evaluateCandidatesForScene(batches.flat(), input, keywords, { ...evalOpts, isFallback: true }));
    }
  }

  // Pass 2b: Open-source Internet Archive video if non-cartoon and pool still weak
  const topSoFar = dedupeAndSortCandidates(rawPool, 1)[0];
  if (useOpenSource && !cartoonIntent && keywords.length > 0 && (!topSoFar || topSoFar.relevanceScore < 0.62)) {
    const iaBatch = await searchInternetArchiveVideos(keywords[0]);
    rawPool.push(...evaluateCandidatesForScene(iaBatch, input, keywords, { ...evalOpts, isFallback: false }));
  }

  const ranked = dedupeAndSortCandidates(rawPool, 8);
  const meaningful = ranked.filter((c) => c.relevanceScore >= 0.28);
  return {
    customMatch: null,
    candidates: meaningful.length > 0 ? meaningful.slice(0, 6) : ranked.slice(0, 3),
  };
}

export interface ReplacementMediaOption {
  externalId: string;
  provider: MediaProviderDbKey;
  sourceLabel: string;
  mediaType: 'video' | 'image';
  previewImageUrl: string;
  downloadUrl: string;
  originalUrl: string;
  width: number;
  height: number;
  durationSec: number;
  titleOrTags: string;
  authorName: string;
  relevanceScore: number;
  licenseMetadata: Record<string, unknown>;
}

/**
 * Interactive multi-source clip/image search for the in-app "Replace Clip" browser.
 * Queries Pexels (video+image), Pixabay (video+image), Lexica AI, Civitai AI, Openverse,
 * Wikimedia Commons, and NASA simultaneously and returns deduplicated visual options with thumbnails.
 */
export async function searchReplacementCandidatesForScene(params: {
  userId: string;
  query: string;
  visualDescription?: string;
  narration?: string;
  format: '9:16' | '16:9' | '1:1';
  mediaSourceMode?: MediaSourceMode;
  mediaTypeFilter?: 'all' | 'video' | 'image';
  providerFilter?: 'all' | 'pexels' | 'pixabay' | 'lexica' | 'civitai' | 'openverse' | 'wikimedia' | 'nasa';
  niche?: string;
  contentStyle?: string;
  characterBible?: string | null;
  limit?: number;
}): Promise<{ query: string; sourcesQueried: string[]; candidates: ReplacementMediaOption[] }> {
  const cleanQuery = params.query.trim();
  if (!cleanQuery) {
    return { query: '', sourcesQueried: [], candidates: [] };
  }

  const mode: MediaSourceMode = params.mediaSourceMode || 'all';
  const useApis = mode !== 'open_source_only';
  const useOpenSource = mode !== 'api_only';
  const typeFilter = params.mediaTypeFilter || 'all';
  const providerFilter = params.providerFilter || 'all';
  const cartoonIntent = isCartoonOrStylizedIntent({
    niche: params.niche,
    contentStyle: params.contentStyle,
    visualDescription: params.visualDescription,
    primaryKeyword: cleanQuery,
    characterBible: params.characterBible,
  });

  const [pexelsCred, pixabayCred] = await Promise.all([
    useApis ? resolveUserProviderKey(params.userId, 'pexels') : Promise.resolve(null),
    useApis ? resolveUserProviderKey(params.userId, 'pixabay') : Promise.resolve(null),
  ]);

  const tasks: Array<Promise<MediaCandidate[]>> = [];
  const sourcesQueried: string[] = [];

  const allowProvider = (name: string) => providerFilter === 'all' || providerFilter === name;
  const allowVideo = typeFilter === 'all' || typeFilter === 'video';
  const allowImage = typeFilter === 'all' || typeFilter === 'image';

  if (pexelsCred && allowProvider('pexels')) {
    sourcesQueried.push('Pexels');
    if (allowVideo) tasks.push(searchPexels(pexelsCred.apiKey, cleanQuery, 'video', params.format));
    if (allowImage) tasks.push(searchPexels(pexelsCred.apiKey, cleanQuery, 'image', params.format));
  }
  if (pixabayCred && allowProvider('pixabay')) {
    sourcesQueried.push('Pixabay');
    if (allowVideo) tasks.push(searchPixabay(pixabayCred.apiKey, cleanQuery, 'video'));
    if (allowImage) tasks.push(searchPixabay(pixabayCred.apiKey, cleanQuery, 'image'));
  }

  if (useOpenSource && allowImage) {
    const aiQuery = buildAiVisualSearchQuery(
      cleanQuery,
      params.visualDescription || cleanQuery,
      cartoonIntent,
      params.characterBible
    );
    if (allowProvider('lexica')) {
      sourcesQueried.push('Lexica AI');
      tasks.push(searchLexicaImages(aiQuery));
    }
    if (allowProvider('civitai')) {
      sourcesQueried.push('Civitai AI');
      tasks.push(searchCivitaiImages(aiQuery));
    }
    if (allowProvider('openverse')) {
      sourcesQueried.push('Openverse');
      tasks.push(searchOpenverseImages(cleanQuery, params.format));
    }
    if (allowProvider('wikimedia')) {
      sourcesQueried.push('Wikimedia');
      tasks.push(searchWikimediaCommonsImages(cleanQuery));
    }
    if (allowProvider('nasa')) {
      sourcesQueried.push('NASA');
      tasks.push(searchNasaImages(cleanQuery));
    }
    if (allowProvider('met_museum') || allowProvider('nasa')) {
      sourcesQueried.push('Met Museum');
      tasks.push(searchMetMuseumImages(cleanQuery));
    }
  }
  if (useOpenSource && allowVideo && allowProvider('wikimedia')) {
    tasks.push(searchInternetArchiveVideos(cleanQuery));
  }

  const settled = await Promise.allSettled(tasks);
  const rawAll: MediaCandidate[] = [];
  for (const res of settled) {
    if (res.status === 'fulfilled' && Array.isArray(res.value)) {
      rawAll.push(...res.value);
    }
  }

  const keywords = [cleanQuery];
  const scored = rawAll
    .filter((c) => (typeFilter === 'all' ? true : c.mediaType === typeFilter))
    .map((c) => {
      const score = scoreMediaCandidate(c, {
        keywords,
        visualDescription: params.visualDescription || cleanQuery,
        narration: params.narration,
        targetDurationSec: 4,
        format: params.format,
        preferredType: typeFilter === 'image' ? 'image' : 'video',
        alreadyUsed: false,
      });
      const sourceLabel = String(
        c.licenseMetadata?.source ||
          (c.provider === 'pexels'
            ? 'Pexels'
            : c.provider === 'pixabay'
              ? 'Pixabay'
              : c.provider === 'wikimedia'
                ? 'Wikimedia'
                : c.provider === 'nasa'
                  ? 'NASA'
                  : 'AI Art')
      );
      const previewUrl =
        c.previewImageUrl ||
        (c.mediaType === 'image'
          ? c.downloadUrl
          : c.externalId.startsWith('ia-')
            ? `https://archive.org/services/img/${encodeURIComponent(c.externalId.slice(3))}`
            : c.originalUrl);

      return {
        externalId: c.externalId,
        provider: c.provider,
        sourceLabel,
        mediaType: c.mediaType,
        previewImageUrl: previewUrl,
        downloadUrl: c.downloadUrl,
        originalUrl: c.originalUrl,
        width: c.width || 1280,
        height: c.height || 720,
        durationSec: c.durationSec || 0,
        titleOrTags: c.titleOrTags || cleanQuery,
        authorName: c.authorName || sourceLabel,
        relevanceScore: Math.round(score * 1000) / 1000,
        licenseMetadata: c.licenseMetadata || {},
      } satisfies ReplacementMediaOption;
    });

  // Deduplicate by externalId and downloadUrl, sort by relevance while interleaving sources nicely
  const seen = new Set<string>();
  const unique: ReplacementMediaOption[] = [];
  for (const item of scored.sort((a, b) => b.relevanceScore - a.relevanceScore)) {
    const key = `${item.externalId}::${item.downloadUrl}`;
    if (seen.has(key)) continue;
    seen.add(key);
    unique.push(item);
  }

  return {
    query: cleanQuery,
    sourcesQueried: Array.from(new Set(sourcesQueried)),
    candidates: unique.slice(0, Math.min(36, Math.max(8, params.limit ?? 24))),
  };
}

/**
 * Targeted rescue flow when the initial candidate pool didn't match the spoken beat accurately:
 * 1. Re-searches enabled providers with the AI verifier's sharper concrete English `refinedQuery`.
 * 2. Generates a literal scene-matched visual via AI Horde using `imagePrompt || visualDescription`.
 * 3. Falls back to the highest-scoring unused candidate only if both rescue paths fail.
 */
export async function rescueUnmatchedSceneMedia(
  input: SceneMediaSearchInput,
  opts: {
    refinedQuery?: string;
    imagePrompt?: string;
    fallbackPool: ScoredMediaCandidate[];
  }
): Promise<ScoredMediaCandidate | null> {
  const mode: MediaSourceMode = input.mediaSourceMode || 'all';
  const useApis = mode !== 'open_source_only';
  const useOpenSource = mode !== 'api_only';
  const cartoonIntent = isCartoonOrStylizedIntent(input);

  const refined = (opts.refinedQuery || '').trim();
  const rescueCandidates: ScoredMediaCandidate[] = [];

  if (refined) {
    const pexelsCred = useApis ? await resolveUserProviderKey(input.userId, 'pexels') : null;
    const pixabayCred = useApis ? await resolveUserProviderKey(input.userId, 'pixabay') : null;
    const hasNoStockApiKey = !pexelsCred && !pixabayCred;
    const keywords = [refined, input.primaryKeyword, ...input.alternativeKeywords].filter(Boolean);

    const queries: Array<Promise<MediaCandidate[]>> = [];
    if (pexelsCred && !cartoonIntent) queries.push(searchPexels(pexelsCred.apiKey, refined, 'video', input.format));
    if (pixabayCred && !cartoonIntent) queries.push(searchPixabay(pixabayCred.apiKey, refined, 'video'));
    if (pexelsCred) queries.push(searchPexels(pexelsCred.apiKey, refined, 'image', input.format));
    if (pixabayCred) queries.push(searchPixabay(pixabayCred.apiKey, refined, 'image'));
    if (useOpenSource) {
      const aiQuery = buildAiVisualSearchQuery(
        refined,
        opts.imagePrompt || input.visualDescription,
        cartoonIntent,
        input.characterBible
      );
      queries.push(searchOpenverseImages(refined, input.format));
      queries.push(searchWikimediaCommonsImages(refined));
      queries.push(searchLexicaImages(aiQuery));
      queries.push(searchCivitaiImages(aiQuery));
    }
    const batches = await Promise.all(queries);
    rescueCandidates.push(
      ...evaluateCandidatesForScene(batches.flat(), input, keywords, {
        isFallback: true,
        cartoonIntent,
        hasNoStockApiKey,
      })
    );
  }

  const bestRefined = dedupeAndSortCandidates(rescueCandidates, 1)[0] || null;
  if (bestRefined && bestRefined.relevanceScore >= 0.58) {
    return bestRefined;
  }

  if (useOpenSource) {
    const basePrompt = (opts.imagePrompt || input.visualDescription || refined || input.primaryKeyword).trim();
    const charAnchor = (input.characterBible || '').trim();
    const hordePrompt = charAnchor ? `${charAnchor}. Scene: ${basePrompt}` : basePrompt;
    const hordeAsset = await generateImageWithAiHorde({
      prompt: hordePrompt,
      format: input.format,
      isCartoon: cartoonIntent,
    }).catch(() => null);
    if (hordeAsset) {
      return hordeAsset;
    }
  }

  const unusedFallback = opts.fallbackPool.find((c) => !input.usedExternalIds.has(c.externalId)) || null;
  if (bestRefined && unusedFallback) {
    return bestRefined.relevanceScore >= unusedFallback.relevanceScore ? bestRefined : unusedFallback;
  }
  return bestRefined || unusedFallback || null;
}

/**
 * Executes voiceover-matched media search cascade:
 * 0. User-provided custom / open-source direct link for this scene (highest priority!)
 * 1. Multi-source pool across Pexels/Pixabay + Wikimedia/Openverse/Lexica/Civitai/NASA/Internet Archive
 * 2. Live AI Horde image generation fallback when no strong semantic match (>= 0.56) was found.
 */
export async function findBestMediaForScene(
  input: SceneMediaSearchInput
): Promise<ScoredMediaCandidate | null> {
  const { customMatch, candidates } = await gatherSceneMediaCandidates(input);
  if (customMatch) return customMatch;

  const cartoonIntent = isCartoonOrStylizedIntent(input);
  const top = candidates[0] || null;
  if (top && top.relevanceScore >= (cartoonIntent ? 0.6 : 0.56)) {
    return top;
  }

  return rescueUnmatchedSceneMedia(input, {
    imagePrompt: input.visualDescription || input.primaryKeyword,
    fallbackPool: candidates,
  });
}

/**
 * Robust media downloader with SSRF protection, DNS verification, retry, file-size cap,
 * SHA-256 deduplication, and persistent storage upload to Supabase Storage `source-media`.
 */
export async function downloadAndPersistMedia(params: {
  userId: string;
  projectId: string;
  sceneId: string;
  candidate: ScoredMediaCandidate;
  workDir: string;
}): Promise<{ localFilePath: string; storagePath: string; sha256: string; sizeBytes: number }> {
  const supabase = getSupabaseAdmin();

  // Deduplication check: reuse already-persisted media for the same user & externalId
  const { data: existing } = await supabase
    .from('media_assets')
    .select('storage_path, sha256_hash, file_size_bytes')
    .eq('user_id', params.userId)
    .eq('provider', params.candidate.provider)
    .eq('external_id', params.candidate.externalId)
    .not('storage_path', 'is', null)
    .limit(1)
    .maybeSingle();

  const ext = params.candidate.mediaType === 'video' ? '.mp4' : '.jpg';
  const localFilePath = resolveConfinedPath(params.workDir, `scene_${params.sceneId}${ext}`);

  if (existing?.storage_path) {
    const { data: blob, error } = await supabase.storage
      .from('source-media')
      .download(existing.storage_path);
    if (!error && blob) {
      const buf = Buffer.from(await blob.arrayBuffer());
      await fs.writeFile(localFilePath, buf);
      return {
        localFilePath,
        storagePath: existing.storage_path,
        sha256: existing.sha256_hash || computeSha256(buf),
        sizeBytes: buf.length,
      };
    }
  }

  if (params.candidate.downloadUrl.startsWith('storage://source-media/')) {
    const directStoragePath = params.candidate.downloadUrl.slice('storage://source-media/'.length);
    const { data: blob, error } = await supabase.storage
      .from('source-media')
      .download(directStoragePath);
    if (!error && blob) {
      const buf = Buffer.from(await blob.arrayBuffer());
      await fs.writeFile(localFilePath, buf);
      return {
        localFilePath,
        storagePath: directStoragePath,
        sha256: computeSha256(buf),
        sizeBytes: buf.length,
      };
    }
  }

  // Validate outbound URL (plus DNS check for user/openverse links) before streaming to disk
  const guardKind = params.candidate.isUserSuppliedUrl ? 'user_media' : 'media';
  const safeUrl = await assertSafeExternalUrlAsync(params.candidate.downloadUrl, guardKind);
  const { sha256, sizeBytes } = await downloadToFileWithRetry(
    safeUrl.toString(),
    localFilePath,
    config.maxDownloadBytes,
    3,
    guardKind
  );

  // Basic file integrity check
  if (sizeBytes < 1024) {
    throw new Error('Downloaded media file failed integrity check (too small).');
  }

  const storagePath = `${params.userId}/${params.projectId}/${sha256.slice(0, 16)}${ext}`;
  const contentType = params.candidate.mediaType === 'video' ? 'video/mp4' : 'image/jpeg';

  // Skip mirroring oversized raw clips on low-memory containers (source clips are purged after render anyway)
  const lowMem = process.env.RENDER === 'true' && process.env.HIGH_MEMORY_WORKER !== 'true';
  if (lowMem && sizeBytes > 18 * 1024 * 1024) {
    return { localFilePath, storagePath: '', sha256, sizeBytes };
  }

  const buf = await fs.readFile(localFilePath);
  const { error: uploadError } = await uploadToStorageWithAutoBucket({
    bucket: 'source-media',
    storagePath,
    data: buf,
    contentType,
    upsert: true,
  });

  if (uploadError) {
    if (/maximum allowed size|payload too large|entity too large|413/i.test(uploadError.message)) {
      console.warn(
        `[AutoTube Media] Skipping persistent mirror for oversized clip (${sizeBytes} bytes); continuing with local file.`
      );
      return { localFilePath, storagePath: '', sha256, sizeBytes };
    }
    throw new Error(`Failed to upload source media to persistent storage: ${uploadError.message}`);
  }

  return { localFilePath, storagePath, sha256, sizeBytes };
}

async function downloadToFileWithRetry(
  url: string,
  destPath: string,
  maxBytes: number,
  retries: number,
  guardKind: 'media' | 'user_media' = 'media'
): Promise<{ sha256: string; sizeBytes: number }> {
  let lastError: unknown;
  for (let attempt = 1; attempt <= retries; attempt++) {
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 45000);
    try {
      let currentUrl = url;
      let res: globalThis.Response | null = null;
      // Follow up to 4 redirects safely, validating every redirect hop against SSRF guard
      for (let hop = 0; hop < 5; hop++) {
        res = await fetch(currentUrl, {
          signal: controller.signal,
          redirect: 'manual',
          headers: { 'User-Agent': 'AutoTubeStudio/1.0' },
        });
        if (res.status >= 300 && res.status < 400) {
          const loc = res.headers.get('location');
          if (!loc) throw new Error('Redirect missing Location header');
          const nextUrl = new URL(loc, currentUrl).toString();
          await assertSafeExternalUrlAsync(nextUrl, guardKind === 'user_media' ? 'user_media' : 'user_media');
          currentUrl = nextUrl;
          continue;
        }
        break;
      }

      if (!res || !res.ok) {
        throw new Error(`Media download returned HTTP ${res?.status ?? 0}`);
      }
      const ct = (res.headers.get('content-type') || '').toLowerCase();
      if (ct && !ct.startsWith('image/') && !ct.startsWith('video/') && !ct.includes('octet-stream')) {
        throw new Error(`Unsupported media content-type: ${ct}`);
      }
      const contentLength = Number(res.headers.get('content-length') || 0);
      if (contentLength > maxBytes) {
        throw new Error(`Media file exceeds maximum allowed size (${maxBytes} bytes).`);
      }

      const hash = crypto.createHash('sha256');
      let total = 0;
      const reader = res.body?.getReader();
      if (!reader) {
        const arr = Buffer.from(await res.arrayBuffer());
        if (arr.length > maxBytes) throw new Error('Downloaded buffer exceeded size limit.');
        await fs.writeFile(destPath, arr);
        hash.update(arr);
        return { sha256: hash.digest('hex'), sizeBytes: arr.length };
      }

      const fileStream = createWriteStream(destPath);
      try {
        while (true) {
          const { done, value } = await reader.read();
          if (done) break;
          total += value.byteLength;
          if (total > maxBytes) {
            throw new Error('Streaming download exceeded max allowed size.');
          }
          const chunk = Buffer.from(value);
          hash.update(chunk);
          if (!fileStream.write(chunk)) {
            await new Promise<void>((resolve) => fileStream.once('drain', resolve));
          }
        }
        await new Promise<void>((resolve, reject) => {
          fileStream.end(() => resolve());
          fileStream.once('error', reject);
        });
      } catch (streamErr) {
        fileStream.destroy();
        throw streamErr;
      }

      return { sha256: hash.digest('hex'), sizeBytes: total };
    } catch (err) {
      lastError = err;
      await fs.rm(destPath, { force: true }).catch(() => undefined);
      if (attempt < retries) {
        await new Promise((r) => setTimeout(r, attempt * 1500));
      }
    } finally {
      clearTimeout(timeout);
    }
  }
  throw lastError instanceof Error ? lastError : new Error('Media download failed after retries');
}

function computeSha256(buf: Buffer): string {
  return crypto.createHash('sha256').update(buf).digest('hex');
}
