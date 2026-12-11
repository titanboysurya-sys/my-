import crypto from 'node:crypto';
import { getSupabaseAdmin, uploadToStorageWithAutoBucket } from '../db/supabase.js';

export interface CustomBgmTrack {
  id: string;
  name: string;
  storagePath: string;
  mimeType: string;
  ext: string;
  sizeBytes: number;
  createdAt: string;
}

const MAX_TRACKS_PER_USER = 15;
const MAX_BGM_BYTES = 8 * 1024 * 1024; // 8 MB

const ALLOWED_AUDIO_MIME_TO_EXT: Record<string, { ext: string; canonicalMime: string }> = {
  'audio/mpeg': { ext: 'mp3', canonicalMime: 'audio/mpeg' },
  'audio/mp3': { ext: 'mp3', canonicalMime: 'audio/mpeg' },
  'audio/wav': { ext: 'wav', canonicalMime: 'audio/wav' },
  'audio/x-wav': { ext: 'wav', canonicalMime: 'audio/wav' },
  'audio/wave': { ext: 'wav', canonicalMime: 'audio/wav' },
  'audio/mp4': { ext: 'm4a', canonicalMime: 'audio/mp4' },
  'audio/m4a': { ext: 'm4a', canonicalMime: 'audio/mp4' },
  'audio/x-m4a': { ext: 'm4a', canonicalMime: 'audio/mp4' },
  'audio/aac': { ext: 'aac', canonicalMime: 'audio/aac' },
  'audio/ogg': { ext: 'ogg', canonicalMime: 'audio/ogg' },
};

export function resolveAllowedAudioFormat(
  rawMimeType?: string | null,
  fileName?: string | null
): { ext: string; canonicalMime: string } | null {
  const mime = (rawMimeType || '').split(';')[0].trim().toLowerCase();
  if (mime && ALLOWED_AUDIO_MIME_TO_EXT[mime]) {
    return ALLOWED_AUDIO_MIME_TO_EXT[mime];
  }
  const lowerName = (fileName || '').trim().toLowerCase();
  if (lowerName.endsWith('.mp3')) return ALLOWED_AUDIO_MIME_TO_EXT['audio/mpeg'];
  if (lowerName.endsWith('.wav')) return ALLOWED_AUDIO_MIME_TO_EXT['audio/wav'];
  if (lowerName.endsWith('.m4a') || lowerName.endsWith('.mp4')) return ALLOWED_AUDIO_MIME_TO_EXT['audio/mp4'];
  if (lowerName.endsWith('.aac')) return ALLOWED_AUDIO_MIME_TO_EXT['audio/aac'];
  if (lowerName.endsWith('.ogg')) return ALLOWED_AUDIO_MIME_TO_EXT['audio/ogg'];
  return null;
}

export function normalizeCustomBgmTracks(raw: unknown, expectedUserId?: string): CustomBgmTrack[] {
  if (!Array.isArray(raw)) return [];
  const result: CustomBgmTrack[] = [];
  for (const item of raw) {
    if (!item || typeof item !== 'object') continue;
    const obj = item as Record<string, unknown>;
    const id = typeof obj.id === 'string' && obj.id.trim() ? obj.id.trim() : '';
    const storagePath = typeof obj.storagePath === 'string' ? obj.storagePath.trim() : '';
    if (!id || !storagePath) continue;
    if (expectedUserId && !storagePath.startsWith(`${expectedUserId}/`)) continue;
    const extRaw = typeof obj.ext === 'string' ? obj.ext.trim().toLowerCase() : 'mp3';
    const ext = ['mp3', 'wav', 'm4a', 'aac', 'ogg'].includes(extRaw) ? extRaw : 'mp3';
    result.push({
      id,
      name:
        typeof obj.name === 'string' && obj.name.trim()
          ? obj.name.trim().slice(0, 60)
          : 'Custom BGM Track',
      storagePath,
      mimeType: typeof obj.mimeType === 'string' && obj.mimeType.trim() ? obj.mimeType.trim() : 'audio/mpeg',
      ext,
      sizeBytes: Math.max(0, Number(obj.sizeBytes || 0) || 0),
      createdAt:
        typeof obj.createdAt === 'string' && obj.createdAt.trim()
          ? obj.createdAt.trim()
          : new Date().toISOString(),
    });
  }
  return result
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt))
    .slice(0, MAX_TRACKS_PER_USER);
}

export async function listUserCustomBgmTracks(userId: string): Promise<CustomBgmTrack[]> {
  const supabase = getSupabaseAdmin();
  const { data, error } = await supabase
    .from('profiles')
    .select('preferences')
    .eq('user_id', userId)
    .maybeSingle();
  if (error) throw new Error(error.message);
  const prefs = (data?.preferences as Record<string, unknown> | null) || {};
  return normalizeCustomBgmTracks(prefs.custom_bgm_tracks, userId);
}

async function persistUserCustomBgmTracks(
  userId: string,
  tracks: CustomBgmTrack[]
): Promise<CustomBgmTrack[]> {
  const supabase = getSupabaseAdmin();
  const { data: existingProfile, error: readErr } = await supabase
    .from('profiles')
    .select('preferences')
    .eq('user_id', userId)
    .maybeSingle();
  if (readErr) throw new Error(readErr.message);

  const normalized = normalizeCustomBgmTracks(tracks, userId);
  const existingPrefs = (existingProfile?.preferences as Record<string, unknown> | null) || {};
  const { error: upsertErr } = await supabase
    .from('profiles')
    .upsert(
      {
        user_id: userId,
        preferences: {
          ...existingPrefs,
          custom_bgm_tracks: normalized,
        },
      },
      { onConflict: 'user_id' }
    );
  if (upsertErr) throw new Error(upsertErr.message);
  return normalized;
}

export async function resolveUserCustomBgmTrack(
  userId: string,
  trackId: string | null | undefined
): Promise<CustomBgmTrack | null> {
  const cleanId = (trackId || '').trim();
  if (!cleanId) return null;
  const tracks = await listUserCustomBgmTracks(userId);
  return tracks.find((t) => t.id === cleanId) || null;
}

export async function uploadUserCustomBgmTrack(
  userId: string,
  input: {
    name: string;
    audioBase64: string;
    mimeType?: string;
    fileName?: string;
  }
): Promise<CustomBgmTrack> {
  const format = resolveAllowedAudioFormat(input.mimeType, input.fileName);
  if (!format) {
    throw new Error('Unsupported audio format. Please pick an MP3, WAV, M4A, AAC, or OGG audio file.');
  }

  const cleanBase64 = input.audioBase64.replace(/^data:audio\/[a-z0-9.+-]+;base64,/i, '').trim();
  const rawBytes = Buffer.from(cleanBase64, 'base64');
  if (rawBytes.length < 1024) {
    throw new Error('Selected audio file is empty or too short.');
  }
  if (rawBytes.length > MAX_BGM_BYTES) {
    throw new Error('Custom BGM file must be 8 MB or smaller. Trim or compress the MP3 and retry.');
  }

  const existing = await listUserCustomBgmTracks(userId);
  const id = crypto.randomUUID();
  const safeName =
    input.name
      .replace(/\.[^.]{1,5}$/, '')
      .replace(/[^\p{L}\p{N}\s._-]/gu, '')
      .trim()
      .slice(0, 60) || 'Custom BGM';

  const storagePath = `${userId}/${id}.${format.ext}`;
  const { error: uploadErr } = await uploadToStorageWithAutoBucket({
    bucket: 'music-tracks',
    storagePath,
    data: rawBytes,
    contentType: format.canonicalMime,
    upsert: true,
  });
  if (uploadErr) {
    throw new Error(`Could not upload background music: ${uploadErr.message}`);
  }

  const created: CustomBgmTrack = {
    id,
    name: safeName,
    storagePath,
    mimeType: format.canonicalMime,
    ext: format.ext,
    sizeBytes: rawBytes.length,
    createdAt: new Date().toISOString(),
  };

  // If user exceeded 15 tracks, clean up oldest dropped track from storage
  const nextList = [created, ...existing];
  const dropped = nextList.slice(MAX_TRACKS_PER_USER);
  if (dropped.length > 0) {
    const supabase = getSupabaseAdmin();
    const dropPaths = dropped.map((d) => d.storagePath).filter((p) => p.startsWith(`${userId}/`));
    if (dropPaths.length > 0) {
      await supabase.storage.from('music-tracks').remove(dropPaths).catch(() => undefined);
    }
  }

  await persistUserCustomBgmTracks(userId, nextList.slice(0, MAX_TRACKS_PER_USER));
  return created;
}

export async function deleteUserCustomBgmTrack(userId: string, trackId: string): Promise<void> {
  const existing = await listUserCustomBgmTracks(userId);
  const target = existing.find((t) => t.id === trackId);
  if (!target) return;

  if (target.storagePath.startsWith(`${userId}/`)) {
    const supabase = getSupabaseAdmin();
    await supabase.storage.from('music-tracks').remove([target.storagePath]).catch(() => undefined);
  }
  await persistUserCustomBgmTracks(
    userId,
    existing.filter((t) => t.id !== trackId)
  );
}
