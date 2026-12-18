import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { Router, type Response } from 'express';
import { z } from 'zod';
import { config, sanitizeErrorMessage } from '../config/env.js';
import {
  createSignedStorageUrl,
  getSupabaseAdmin,
  uploadToStorageWithAutoBucket,
} from '../db/supabase.js';
import {
  getAuthUserId,
  requireAuth,
  sensitiveRateLimiter,
  type AuthenticatedRequest,
} from '../middleware/auth.js';
import {
  generateThumbnailVariationsFromVideo,
  normalizeColorGrade,
  normalizeEditingPace,
  normalizeSubtitlePreset,
} from '../services/ffmpegRenderer.js';
import {
  parseDelimitedScriptSections,
  prepareExpressiveTtsText,
  sanitizeSpokenNarration,
  sanitizeSubtitleDisplayText,
} from '../services/narrationSanitizer.js';
import {
  assertSafeExternalUrl,
  assertSafeExternalUrlAsync,
  resolveConfinedPath,
} from '../security/urlGuard.js';
import {
  createAIProviderForUser,
  generateAndVerifyScriptWithAI,
  generateScriptWithAI,
  researchTopicsWithAI,
} from '../services/aiProvider.js';
import {
  analyzeUserScriptStudioSession,
  createUserScriptStudioSession,
  deleteUserScriptStudioSession,
  listUserScriptStudioSessions,
  sendUserScriptStudioMessage,
  updateUserScriptStudioSession,
} from '../services/scriptStudioService.js';
import {
  deleteUserCredential,
  listUserCredentials,
  upsertUserCredential,
  validateProviderKey,
  type SupportedProvider,
} from '../services/credentialService.js';
import {
  downloadAndPersistMedia,
  searchReplacementCandidatesForScene,
  type MediaProviderDbKey,
  type MediaSourceMode,
} from '../services/mediaSearchService.js';
import {
  generateSceneImageWithGemini,
  normalizeVisualArtStyle,
  normalizeVisualMatchMode,
} from '../services/geminiVisualService.js';
import {
  normalizeSubtitleFont,
  normalizeSubtitleScriptMode,
} from '../services/subtitleEnhancer.js';
import {
  computeNextScheduledSlotIso,
  extractChannelSchedules,
  resolveEarliestNextRunIso,
} from '../scheduler.js';
import {
  buildYouTubeOAuthConsentUrl,
  disconnectYouTubeAccount,
  fetchConnectedChannelAnalytics,
  handleYouTubeOAuthCallback,
  listUserYouTubeAccounts,
  setDefaultYouTubeAccount,
} from '../services/youtubeService.js';
import {
  normalizeVoiceMood,
  STUDIO_VOICE_CATALOG,
  synthesizeScriptDraftAudioPreview,
  synthesizeVoicePreview,
} from '../services/voiceService.js';
import {
  deleteUserCustomBgmTrack,
  listUserCustomBgmTracks,
  resolveUserCustomBgmTrack,
  uploadUserCustomBgmTrack,
} from '../services/customBgmService.js';
import {
  normalizeVoiceCastConfig,
  parseMultiSpeakerDialogueTurns,
  stripMultiSpeakerLabelsForSubtitles,
} from '../services/multiSpeakerService.js';

const voiceCastMemberSchema = z.object({
  speaker: z.string().min(1).max(40),
  aliases: z.array(z.string().max(32)).max(8).optional(),
  voiceId: z.string().min(1).max(64).default('Charon'),
  roleType: z
    .enum(['narrator', 'male', 'female', 'child', 'elder', 'villain'])
    .default('narrator'),
  mood: z
    .string()
    .max(32)
    .default('auto')
    .transform((val) => normalizeVoiceMood(val)),
  speed: z.number().min(0.75).max(1.35).default(1.0),
  subtitleColor: z.string().max(16).optional(),
});

const voiceCastConfigSchema = z.object({
  enabled: z.boolean().default(false),
  pauseBetweenSpeakersMs: z.number().int().min(80).max(1200).default(320),
  colorCodeSubtitles: z.boolean().default(false),
  members: z.array(voiceCastMemberSchema).max(6).default([]),
});

export const apiRouter = Router();

const providerEnum = z.enum(['gemini', 'groq', 'openai_compatible', 'elevenlabs', 'pexels', 'pixabay']);

function escapeHtml(text: string): string {
  return text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function renderOAuthHandoffHtml(params: {
  success: boolean;
  headline: string;
  detail: string;
  appDeepLink: string;
}): string {
  const safeDeepLink = escapeHtml(params.appDeepLink);
  const accent = params.success ? '#10B981' : '#EF4444';
  const badge = params.success ? 'CONNECTED' : 'ERROR';
  return `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1" />
  <meta http-equiv="refresh" content="1;url=${safeDeepLink}" />
  <title>AutoTube Studio — YouTube OAuth</title>
  <style>
    body { margin: 0; font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif; background: #0B0D12; color: #F8FAFC; display: flex; min-height: 100vh; align-items: center; justify-content: center; padding: 20px; }
    .card { max-width: 420px; width: 100%; background: #141923; border: 1px solid #263143; border-radius: 16px; padding: 28px 24px; text-align: center; }
    .badge { display: inline-block; padding: 4px 12px; border-radius: 999px; font-size: 12px; font-weight: 700; letter-spacing: 0.08em; background: ${accent}22; color: ${accent}; border: 1px solid ${accent}66; }
    h1 { font-size: 20px; margin: 16px 0 8px; }
    p { font-size: 14px; color: #94A3B8; line-height: 1.5; margin: 0 0 22px; word-break: break-word; }
    a.btn { display: block; background: #FF3B5C; color: #FFFFFF; text-decoration: none; font-weight: 600; padding: 14px 18px; border-radius: 12px; font-size: 15px; }
    .hint { font-size: 12px; color: #64748B; margin-top: 14px; }
  </style>
</head>
<body>
  <div class="card">
    <span class="badge">${badge}</span>
    <h1>${escapeHtml(params.headline)}</h1>
    <p>${escapeHtml(params.detail)}</p>
    <a class="btn" href="${safeDeepLink}">Return to AutoTube Studio</a>
    <div class="hint">If the app does not reopen automatically, tap the button above or close this tab.</div>
  </div>
</body>
</html>`;
}

// ============================================================================
// PUBLIC OAUTH CALLBACK (Verified via HMAC-SHA256 signed state parameter)
// ============================================================================
apiRouter.get('/youtube/oauth/callback', async (req, res) => {
  try {
    const code = String(req.query.code || '');
    const state = String(req.query.state || '');
    const oauthError = String(req.query.error || '');

    if (oauthError) {
      const deepLink = `${config.androidOAuthCallbackUri}?status=error&message=${encodeURIComponent(oauthError)}`;
      res.status(200).type('html').send(
        renderOAuthHandoffHtml({
          success: false,
          headline: 'YouTube Authorization Cancelled',
          detail: oauthError,
          appDeepLink: deepLink,
        })
      );
      return;
    }
    if (!code || !state) {
      res.status(400).type('html').send(
        renderOAuthHandoffHtml({
          success: false,
          headline: 'Invalid OAuth Callback',
          detail: 'Missing authorization code or state parameter.',
          appDeepLink: `${config.androidOAuthCallbackUri}?status=error&message=Missing+code+or+state`,
        })
      );
      return;
    }

    const result = await handleYouTubeOAuthCallback(code, state);
    const primaryName = result.channels[0]?.channelName || 'YouTube Channel';
    const deepLink = `${config.androidOAuthCallbackUri}?status=connected&channel=${encodeURIComponent(primaryName)}`;
    res.status(200).type('html').send(
      renderOAuthHandoffHtml({
        success: true,
        headline: 'YouTube Channel Connected!',
        detail: `${primaryName} is now linked to AutoTube Studio for automated cloud uploads.`,
        appDeepLink: deepLink,
      })
    );
  } catch (err) {
    const msg = sanitizeErrorMessage(err);
    const deepLink = `${config.androidOAuthCallbackUri}?status=error&message=${encodeURIComponent(msg)}`;
    res.status(200).type('html').send(
      renderOAuthHandoffHtml({
        success: false,
        headline: 'Could Not Connect YouTube Channel',
        detail: msg,
        appDeepLink: deepLink,
      })
    );
  }
});

// All routes below require valid Supabase Bearer JWT authentication
apiRouter.use(requireAuth);

// ============================================================================
// DASHBOARD OVERVIEW & PROFILE PREFERENCES
// ============================================================================
apiRouter.get('/dashboard', async (req: AuthenticatedRequest, res: Response) => {
  try {
    const userId = getAuthUserId(req);
    const supabase = getSupabaseAdmin();
    const todayStart = new Date();
    todayStart.setUTCHours(0, 0, 0, 0);

    const [channels, scheduleRes, jobsRes, uploadsRes, credentials, notificationsRes] =
      await Promise.all([
        listUserYouTubeAccounts(userId),
        supabase.from('schedules').select('*').eq('user_id', userId).maybeSingle(),
        supabase
          .from('video_jobs')
          .select('*, projects(title, topic, format, thumbnail_storage_path)')
          .eq('user_id', userId)
          .order('created_at', { ascending: false })
          .limit(30),
        supabase
          .from('uploads')
          .select('*')
          .eq('user_id', userId)
          .order('created_at', { ascending: false })
          .limit(15),
        listUserCredentials(userId),
        supabase
          .from('user_notifications')
          .select('*')
          .eq('user_id', userId)
          .order('created_at', { ascending: false })
          .limit(15),
      ]);

    const jobs = jobsRes.data || [];
    const todayJobs = jobs.filter((j) => new Date(j.created_at) >= todayStart).length;
    const completedVideos = jobs.filter(
      (j) => j.status === 'published' || j.status === 'scheduled'
    ).length;
    const failedJobs = jobs.filter((j) => j.status === 'failed').length;
    const scheduledVideos = (uploadsRes.data || []).filter(
      (u) => u.upload_status === 'scheduled'
    ).length;

    res.json({
      connectedChannel: channels.find((c) => c.isDefault) || channels[0] || null,
      automationEnabled: Boolean(scheduleRes.data?.enabled),
      nextScheduledRun: scheduleRes.data?.next_run_at || null,
      stats: {
        todayJobs,
        completedVideos,
        failedJobs,
        scheduledVideos,
        connectedProvidersCount: credentials.filter((c) => c.status === 'connected').length,
      },
      recentJobs: jobs.slice(0, 10),
      recentNotifications: notificationsRes.data || [],
    });
  } catch (err) {
    res.status(500).json({ error: sanitizeErrorMessage(err) });
  }
});

apiRouter.get('/profile', async (req: AuthenticatedRequest, res: Response) => {
  try {
    const userId = getAuthUserId(req);
    const supabase = getSupabaseAdmin();
    const { data, error } = await supabase
      .from('profiles')
      .select('id, user_id, display_name, email, preferences, plan_tier, monthly_video_quota, max_concurrent_jobs')
      .eq('user_id', userId)
      .maybeSingle();
    if (error) throw new Error(error.message);
    res.json({ profile: data });
  } catch (err) {
    res.status(500).json({ error: sanitizeErrorMessage(err) });
  }
});

apiRouter.put('/profile/preferences', async (req: AuthenticatedRequest, res: Response) => {
  try {
    const userId = getAuthUserId(req);
    const schema = z.object({
      preferences: z.record(z.string(), z.unknown()),
      displayName: z.string().min(1).max(80).optional(),
    });
    const parsed = schema.parse(req.body);
    const supabase = getSupabaseAdmin();
    const { data: existingProfile } = await supabase
      .from('profiles')
      .select('preferences')
      .eq('user_id', userId)
      .maybeSingle();
    const mergedPrefs = {
      ...((existingProfile?.preferences as Record<string, unknown>) || {}),
      ...parsed.preferences,
    };
    const { data, error } = await supabase
      .from('profiles')
      .upsert(
        {
          user_id: userId,
          preferences: mergedPrefs,
          ...(parsed.displayName ? { display_name: parsed.displayName } : {}),
        },
        { onConflict: 'user_id' }
      )
      .select('id, user_id, display_name, preferences')
      .single();

    if (error) throw new Error(error.message);
    res.json({ profile: data });
  } catch (err) {
    res.status(400).json({ error: sanitizeErrorMessage(err) });
  }
});

// Self-service account & cloud data deletion (Play Store & production multi-user compliance)
apiRouter.delete('/account', sensitiveRateLimiter, async (req: AuthenticatedRequest, res: Response) => {
  try {
    const userId = getAuthUserId(req);
    const supabase = getSupabaseAdmin();

    // Remove any stored user files across all private storage buckets
    const buckets = [
      'source-media',
      'voice-audio',
      'thumbnails',
      'rendered-videos',
      'subtitles',
      'music-tracks',
    ];
    for (const bucket of buckets) {
      const { data: topEntries } = await supabase.storage
        .from(bucket)
        .list(userId, { limit: 100 })
        .catch(() => ({ data: null }));
      if (!topEntries?.length) continue;

      const pathsToRemove: string[] = [];
      for (const entry of topEntries) {
        if (entry.id) {
          pathsToRemove.push(`${userId}/${entry.name}`);
        } else {
          // Subfolder (e.g., project_id)
          const { data: nested } = await supabase.storage
            .from(bucket)
            .list(`${userId}/${entry.name}`, { limit: 100 })
            .catch(() => ({ data: null }));
          for (const child of nested || []) {
            if (child.name) {
              pathsToRemove.push(`${userId}/${entry.name}/${child.name}`);
            }
          }
        }
      }
      if (pathsToRemove.length > 0) {
        await supabase.storage.from(bucket).remove(pathsToRemove).catch(() => undefined);
      }
    }

    // Delete auth user (cascades all 12 multi-user tables via ON DELETE CASCADE)
    const { error: deleteErr } = await supabase.auth.admin.deleteUser(userId);
    if (deleteErr) {
      throw new Error(deleteErr.message);
    }

    res.json({ deleted: true });
  } catch (err) {
    res.status(500).json({ error: sanitizeErrorMessage(err) });
  }
});

// ============================================================================
// BYOK CREDENTIALS (Encrypted at rest; full keys NEVER returned)
// ============================================================================
apiRouter.get('/credentials', async (req: AuthenticatedRequest, res: Response) => {
  try {
    const userId = getAuthUserId(req);
    const credentials = await listUserCredentials(userId);
    res.json({ credentials });
  } catch (err) {
    res.status(500).json({ error: sanitizeErrorMessage(err) });
  }
});

apiRouter.post('/credentials/validate', sensitiveRateLimiter, async (req: AuthenticatedRequest, res: Response) => {
  try {
    const schema = z.object({
      provider: providerEnum,
      apiKey: z.string().min(8).max(512),
      providerConfig: z.record(z.string(), z.unknown()).optional(),
    });
    const body = schema.parse(req.body);
    const validation = await validateProviderKey(
      body.provider as SupportedProvider,
      body.apiKey,
      body.providerConfig || {}
    );
    res.json({ validation });
  } catch (err) {
    res.status(400).json({ error: sanitizeErrorMessage(err) });
  }
});

apiRouter.post('/credentials', sensitiveRateLimiter, async (req: AuthenticatedRequest, res: Response) => {
  try {
    const userId = getAuthUserId(req);
    const schema = z.object({
      provider: providerEnum,
      apiKey: z.string().min(8).max(512),
      providerConfig: z.record(z.string(), z.unknown()).optional(),
      skipValidation: z.boolean().optional(),
    });
    const body = schema.parse(req.body);
    const result = await upsertUserCredential(
      userId,
      body.provider as SupportedProvider,
      body.apiKey,
      body.providerConfig || {},
      Boolean(body.skipValidation)
    );
    const statusCode = result.validation.valid ? 200 : 422;
    res.status(statusCode).json(result);
  } catch (err) {
    res.status(400).json({ error: sanitizeErrorMessage(err) });
  }
});

apiRouter.delete('/credentials/:provider', async (req: AuthenticatedRequest, res: Response) => {
  try {
    const userId = getAuthUserId(req);
    const provider = providerEnum.parse(req.params.provider);
    await deleteUserCredential(userId, provider);
    res.json({ removed: true, provider });
  } catch (err) {
    res.status(400).json({ error: sanitizeErrorMessage(err) });
  }
});

// ============================================================================
// YOUTUBE ACCOUNT INTEGRATION
// ============================================================================
apiRouter.post('/youtube/connect', async (req: AuthenticatedRequest, res: Response) => {
  try {
    const userId = getAuthUserId(req);
    const authUrl = buildYouTubeOAuthConsentUrl(userId);
    res.json({ authUrl });
  } catch (err) {
    res.status(400).json({ error: sanitizeErrorMessage(err) });
  }
});

apiRouter.get('/youtube/accounts', async (req: AuthenticatedRequest, res: Response) => {
  try {
    const userId = getAuthUserId(req);
    const accounts = await listUserYouTubeAccounts(userId);
    res.json({ accounts });
  } catch (err) {
    res.status(500).json({ error: sanitizeErrorMessage(err) });
  }
});

apiRouter.get('/youtube/status', async (req: AuthenticatedRequest, res: Response) => {
  try {
    const userId = getAuthUserId(req);
    const accounts = await listUserYouTubeAccounts(userId);
    const active = accounts.find((a) => a.isDefault) || accounts[0] || null;
    res.json({
      connected: Boolean(active && active.tokenStatus === 'connected'),
      account: active,
      totalChannels: accounts.length,
    });
  } catch (err) {
    res.status(500).json({ error: sanitizeErrorMessage(err) });
  }
});

apiRouter.post('/youtube/default', async (req: AuthenticatedRequest, res: Response) => {
  try {
    const userId = getAuthUserId(req);
    const body = z.object({ accountId: z.string().uuid() }).parse(req.body);
    const accounts = await setDefaultYouTubeAccount(userId, body.accountId);
    res.json({ accounts });
  } catch (err) {
    res.status(400).json({ error: sanitizeErrorMessage(err) });
  }
});

apiRouter.post('/youtube/disconnect', async (req: AuthenticatedRequest, res: Response) => {
  try {
    const userId = getAuthUserId(req);
    const accountId = typeof req.body?.accountId === 'string' ? req.body.accountId : undefined;
    await disconnectYouTubeAccount(userId, accountId);
    res.json({ disconnected: true });
  } catch (err) {
    res.status(500).json({ error: sanitizeErrorMessage(err) });
  }
});

// ============================================================================
// AI VOICES CATALOG (30 OFFICIAL VOICES) & LIVE AUDIO PREVIEW
// ============================================================================
apiRouter.get('/voices', async (_req: AuthenticatedRequest, res: Response) => {
  res.json({
    voices: STUDIO_VOICE_CATALOG.map((v) => ({
      id: v.id,
      displayName: v.displayName,
      label: v.label,
      gender: v.gender,
      tone: v.tone,
      style: v.style,
      geminiVoiceName: v.geminiVoiceName,
    })),
  });
});

apiRouter.post('/voices/preview', sensitiveRateLimiter, async (req: AuthenticatedRequest, res: Response) => {
  try {
    const userId = getAuthUserId(req);
    const body = z
      .object({
        voiceId: z.string().min(1).max(64).default('Charon'),
        provider: z.enum(['gemini_tts', 'elevenlabs']).default('gemini_tts'),
        language: z.string().min(2).max(16).default('en'),
        speed: z.number().min(0.75).max(1.4).default(1.0),
        voiceMood: z
          .enum(['auto', 'energetic', 'emotional', 'suspense', 'spiritual', 'cinematic', 'casual'])
          .default('auto'),
        voiceFx: z
          .enum(['studio_clean', 'warm_podcast', 'spiritual_echo', 'cinematic_deep', 'horror_eerie', 'raw'])
          .default('studio_clean'),
        roleType: z
          .enum(['narrator', 'male', 'female', 'child', 'elder', 'villain'])
          .optional(),
        sampleText: z.string().max(180).optional(),
      })
      .parse(req.body || {});

    const preview = await synthesizeVoicePreview({
      userId,
      preferredProvider: body.provider,
      voiceId: body.voiceId,
      language: body.language,
      speed: body.speed,
      voiceMood: body.voiceMood,
      voiceFx: body.voiceFx,
      roleType: body.roleType,
      sampleText: body.sampleText,
    });

    res.json(preview);
  } catch (err) {
    res.status(400).json({ error: sanitizeErrorMessage(err) });
  }
});

// ============================================================================
// TOPIC RESEARCH & PROJECTS
// ============================================================================
apiRouter.post('/research/topics', sensitiveRateLimiter, async (req: AuthenticatedRequest, res: Response) => {
  try {
    const userId = getAuthUserId(req);
    const schema = z.object({
      niche: z.string().min(2).max(60),
      language: z.string().min(2).max(16).default('en'),
      audienceCountry: z.string().min(2).max(16).default('US'),
      contentStyle: z.string().min(2).max(40).default('documentary'),
      durationSeconds: z.number().int().min(15).max(1800).default(60),
      topicType: z.enum(['evergreen', 'trending', 'news']).default('evergreen'),
      count: z.number().int().min(1).max(10).default(5),
    });
    const parsed = schema.parse(req.body);
    const ai = await createAIProviderForUser(userId);
    const researched = await researchTopicsWithAI(ai, parsed);
    res.json(researched);
  } catch (err) {
    res.status(400).json({ error: sanitizeErrorMessage(err) });
  }
});

apiRouter.post('/projects', sensitiveRateLimiter, async (req: AuthenticatedRequest, res: Response) => {
  try {
    const userId = getAuthUserId(req);
    const schema = z.object({
      title: z.string().min(1).max(120).optional(),
      topic: z.string().max(300).default(''),
      scriptMode: z.enum(['ai', 'custom']).default('ai'),
      customScript: z.string().max(40000).optional(),
      niche: z.string().min(2).max(60).default('Facts'),
      language: z.string().min(2).max(16).default('en'),
      audienceCountry: z.string().min(2).max(16).default('US'),
      contentStyle: z.string().min(2).max(50).default('documentary'),
      topicType: z.enum(['evergreen', 'trending', 'news']).default('evergreen'),
      format: z.enum(['9:16', '16:9', '1:1']).default('9:16'),
      durationSeconds: z.number().int().min(10).max(1800).default(60),
      qualityPreset: z.enum(['720p', '1080p']).default('1080p'),
      autoProduce: z.boolean().default(true),
      voiceProvider: z.enum(['gemini_tts', 'elevenlabs']).default('gemini_tts'),
      voiceId: z.string().min(1).max(64).default('Charon'),
      voiceSpeed: z.number().min(0.7).max(1.4).default(1.0),
      voiceMood: z
        .enum(['auto', 'energetic', 'emotional', 'suspense', 'spiritual', 'cinematic', 'casual'])
        .default('auto'),
      voiceFx: z
        .enum(['studio_clean', 'warm_podcast', 'spiritual_echo', 'cinematic_deep', 'horror_eerie', 'raw'])
        .default('studio_clean'),
      voiceCast: voiceCastConfigSchema.nullable().optional(),
      subtitlePreset: z
        .enum(['mrbeast', 'hormozi', 'capcut_pill', 'word_pop', 'neon_glow', 'cinematic_gold', 'classic'])
        .default('mrbeast'),
      subtitlePosition: z.enum(['bottom_safe', 'center', 'top_safe']).default('bottom_safe'),
      subtitlesEnabled: z.boolean().default(true),
      subtitleFont: z
        .enum(['auto', 'bold_impact', 'rounded_viral', 'cinematic_serif', 'clean_modern'])
        .default('auto'),
      subtitleScriptMode: z.enum(['original', 'hinglish']).default('original'),
      keywordEmphasis: z.boolean().default(true),
      visualMode: z.enum(['auto_hybrid', 'ai_images', 'stock_only']).default('auto_hybrid'),
      visualArtStyle: z
        .enum([
          'auto',
          'cinematic_realistic',
          '3d_pixar',
          'anime_studio',
          'dark_horror',
          'vintage_documentary',
          'spiritual_divine',
        ])
        .default('auto'),
      visionVerify: z.boolean().default(true),
      autoUpload: z.boolean().default(false),
      reviewBeforeUpload: z.boolean().default(true),
      privacyStatus: z.enum(['private', 'unlisted', 'public']).default('private'),
      scheduledPublishTime: z.string().nullable().optional(),
      youtubeAccountId: z.string().uuid().nullable().optional(),
      mediaSourceMode: z.enum(['all', 'open_source_only', 'api_only']).default('all'),
      customMediaUrls: z.array(z.string().max(1024)).max(15).optional(),
      editingPace: z.enum(['viral_fast', 'balanced', 'cinematic']).optional(),
      bgmMood: z
        .enum(['auto', 'none', 'cinematic', 'mystery', 'motivational', 'tech', 'dark_phonk'])
        .default('auto'),
      sfxEnabled: z.boolean().default(true),
      colorGrade: z.enum(['vibrant', 'dark_moody', 'teal_orange', 'clean']).default('vibrant'),
      whisperSync: z.boolean().default(true),
      hookStyle: z.enum(['viral_retention', 'story_arc', 'standard']).default('viral_retention'),
      hookBannerEnabled: z.boolean().default(true),
      characterBible: z.string().max(400).nullable().optional(),
      seriesContext: z.string().max(1200).nullable().optional(),
      watermarkEnabled: z.boolean().default(true),
      watermarkText: z.string().max(48).nullable().optional(),
      watermarkPosition: z
        .enum(['top_left', 'top_right', 'bottom_left', 'bottom_right'])
        .default('top_right'),
      watermarkOpacity: z.number().min(0.35).max(1.0).default(0.92),
      watermarkSize: z.enum(['small', 'medium', 'large']).default('medium'),
      outroBrandingEnabled: z.boolean().default(true),
      outroBrandingText: z.string().max(64).nullable().optional(),
      subscribeCtaEnabled: z.boolean().default(false),
      narrationVolume: z.number().min(0.4).max(1.8).default(1.05),
      musicVolume: z.number().min(0.0).max(0.6).default(0.16),
      sfxVolume: z.number().min(0.0).max(2.0).default(1.0),
      duckingEnabled: z.boolean().default(true),
      customBgmTrackId: z.string().max(80).nullable().optional(),
      strictScriptGate: z.boolean().default(true),
      requireScriptApproval: z.boolean().default(false),
      preferredTopics: z.array(z.string().max(120)).max(20).optional(),
      avoidedTopics: z.array(z.string().max(120)).max(20).optional(),
      startImmediately: z.boolean().default(true),
    });
    const body = schema.parse(req.body);

    const trimmedCustomScript = (body.customScript || '').trim();
    const isCustomScript = body.scriptMode === 'custom' || trimmedCustomScript.length >= 10;
    if (isCustomScript && trimmedCustomScript.length < 10) {
      res.status(400).json({ error: 'Custom script must be at least 10 characters long.' });
      return;
    }

    const parsedCustom = isCustomScript ? parseDelimitedScriptSections(trimmedCustomScript) : null;
    const spokenCustomPreview =
      parsedCustom?.voiceoverScript || sanitizeSpokenNarration(trimmedCustomScript) || trimmedCustomScript;
    const effectiveTopic =
      body.topic.trim().length >= 2
        ? body.topic.trim()
        : spokenCustomPreview.split(/\r?\n/)[0].trim().slice(0, 120) || 'Custom Script Video';

    if (!isCustomScript && effectiveTopic.length < 2) {
      res.status(400).json({ error: 'Enter a video topic (at least 2 characters) or paste a custom script.' });
      return;
    }

    const customWordCount = isCustomScript ? spokenCustomPreview.split(/\s+/).filter(Boolean).length : 0;
    const effectiveDuration =
      isCustomScript && customWordCount >= 6
        ? Math.min(1800, Math.max(10, Math.round(customWordCount / 2.35)))
        : body.durationSeconds;

    if (body.startImmediately) {
      await enforceUserJobQuota(userId);
    }

    const validatedCustomUrls = (body.customMediaUrls || [])
      .map((u) => u.trim())
      .filter(Boolean)
      .map((u) => assertSafeExternalUrl(u, 'user_media').toString());

    const supabase = getSupabaseAdmin();
    const resolvedPace = normalizeEditingPace(
      body.editingPace || (body.format === '9:16' ? 'viral_fast' : 'balanced')
    );

    const resolvedCustomBgm = body.customBgmTrackId
      ? await resolveUserCustomBgmTrack(userId, body.customBgmTrackId)
      : null;

    const { data: project, error } = await supabase
      .from('projects')
      .insert({
        user_id: userId,
        title: body.title?.trim() || effectiveTopic.slice(0, 90),
        topic: effectiveTopic,
        niche: body.niche,
        language: body.language,
        audience_country: body.audienceCountry,
        content_style: body.contentStyle,
        topic_type: body.topicType,
        format: body.format,
        duration_seconds: effectiveDuration,
        quality_preset: body.qualityPreset,
        auto_produce: isCustomScript ? true : (body.autoProduce && !body.requireScriptApproval),
        voice_provider: body.voiceProvider,
        voice_id: body.voiceId,
        voice_speed: body.voiceSpeed,
        subtitle_style: {
          enabled: body.subtitlesEnabled,
          burn_in: true,
          preset: normalizeSubtitlePreset(body.subtitlePreset),
          font_style: normalizeSubtitleFont(body.subtitleFont),
          script_mode: normalizeSubtitleScriptMode(body.subtitleScriptMode),
          keyword_emphasis: body.keywordEmphasis,
          font_size: 44,
          primary_color: '#FFFFFF',
          highlight_color: '#FFE600',
          outline_color: '#000000',
          position: body.subtitlePosition,
        },
        music_config: {
          enabled: body.bgmMood !== 'none' || Boolean(resolvedCustomBgm),
          custom_track_id: resolvedCustomBgm?.id || null,
          custom_track_name: resolvedCustomBgm?.name || null,
          music_volume: body.musicVolume,
          narration_volume: body.narrationVolume,
          sfx_volume: body.sfxVolume,
          ducking_enabled: body.duckingEnabled,
        },
        upload_config: {
          auto_upload: body.autoUpload,
          review_before_upload: body.reviewBeforeUpload,
          privacy_status: body.privacyStatus,
          scheduled_publish_time: body.scheduledPublishTime || null,
          youtube_account_id: body.youtubeAccountId || null,
          media_source_mode: body.mediaSourceMode,
          custom_media_urls: validatedCustomUrls,
          editing_pace: resolvedPace,
          bgm_mood: body.bgmMood,
          sfx_enabled: body.sfxEnabled,
          color_grade: normalizeColorGrade(body.colorGrade),
          whisper_sync: body.whisperSync,
          hook_style: body.hookStyle,
          hook_banner: body.hookBannerEnabled,
          script_mode: isCustomScript ? 'custom' : 'ai',
          custom_script: isCustomScript ? trimmedCustomScript : null,
          character_bible: body.characterBible?.trim() || null,
          series_context: body.seriesContext?.trim() || null,
          watermark_enabled: body.watermarkEnabled,
          watermark_text: body.watermarkText?.trim() || 'Yashora Reel Generator',
          watermark_position: body.watermarkPosition,
          watermark_opacity: body.watermarkOpacity,
          watermark_size: body.watermarkSize,
          outro_branding_enabled: body.outroBrandingEnabled,
          outro_branding_text: body.outroBrandingText?.trim() || 'Made by Yashora Reel Generator',
          subscribe_cta_enabled: body.subscribeCtaEnabled,
          voice_mood: body.voiceMood,
          voice_fx: body.voiceFx,
          voice_cast: normalizeVoiceCastConfig(body.voiceCast),
          visual_mode: normalizeVisualMatchMode(body.visualMode),
          visual_art_style: normalizeVisualArtStyle(body.visualArtStyle),
          vision_verify: body.visionVerify,
          subtitle_font: normalizeSubtitleFont(body.subtitleFont),
          subtitle_script_mode: normalizeSubtitleScriptMode(body.subtitleScriptMode),
          keyword_emphasis: body.keywordEmphasis,
          strict_script_gate: body.strictScriptGate,
          require_script_approval: body.requireScriptApproval,
          preferred_topics: (body.preferredTopics || []).map((t) => t.trim()).filter(Boolean),
          avoided_topics: (body.avoidedTopics || []).map((t) => t.trim()).filter(Boolean),
        },
        status: 'queued',
      })
      .select('*')
      .single();

    if (error || !project) {
      throw new Error(error?.message || 'Failed to create project');
    }

    let createdJob = null;
    if (body.startImmediately) {
      const idempotencyKey = `proj-${project.id}-${crypto.randomUUID()}`;
      const { data: job, error: jobErr } = await supabase
        .from('video_jobs')
        .insert({
          user_id: userId,
          project_id: project.id,
          job_type: 'full_pipeline',
          status: 'queued',
          current_stage: 'queued',
          progress: 0,
          status_message: 'Queued for cloud worker',
          idempotency_key: idempotencyKey,
        })
        .select('*')
        .single();
      if (jobErr) throw new Error(jobErr.message);
      createdJob = job;
    }

    res.status(201).json({ project, job: createdJob });
  } catch (err) {
    res.status(400).json({ error: sanitizeErrorMessage(err) });
  }
});

apiRouter.get('/projects', async (req: AuthenticatedRequest, res: Response) => {
  try {
    const userId = getAuthUserId(req);
    const supabase = getSupabaseAdmin();
    const { data, error } = await supabase
      .from('projects')
      .select('*')
      .eq('user_id', userId)
      .order('created_at', { ascending: false })
      .limit(50);

    if (error) throw new Error(error.message);

    const enriched = await Promise.all(
      (data || []).map(async (proj) => ({
        ...proj,
        thumbnail_signed_url: await createSignedStorageUrl('thumbnails', proj.thumbnail_storage_path),
        video_signed_url: await createSignedStorageUrl('rendered-videos', proj.final_video_storage_path),
      }))
    );

    res.json({ projects: enriched });
  } catch (err) {
    res.status(500).json({ error: sanitizeErrorMessage(err) });
  }
});

apiRouter.get('/projects/:id', async (req: AuthenticatedRequest, res: Response) => {
  try {
    const userId = getAuthUserId(req);
    const projectId = z.string().uuid().parse(req.params.id);
    const supabase = getSupabaseAdmin();

    const [projRes, scriptsRes, scenesRes, mediaRes, jobsRes, uploadsRes] = await Promise.all([
      supabase.from('projects').select('*').eq('id', projectId).eq('user_id', userId).maybeSingle(),
      supabase
        .from('scripts')
        .select('*')
        .eq('project_id', projectId)
        .eq('user_id', userId)
        .order('version', { ascending: false }),
      supabase
        .from('scenes')
        .select('*')
        .eq('project_id', projectId)
        .eq('user_id', userId)
        .order('scene_number', { ascending: true }),
      supabase
        .from('media_assets')
        .select('*')
        .eq('project_id', projectId)
        .eq('user_id', userId),
      supabase
        .from('video_jobs')
        .select('*')
        .eq('project_id', projectId)
        .eq('user_id', userId)
        .order('created_at', { ascending: false }),
      supabase
        .from('uploads')
        .select('*')
        .eq('project_id', projectId)
        .eq('user_id', userId)
        .order('created_at', { ascending: false }),
    ]);

    if (!projRes.data) {
      res.status(404).json({ error: 'Project not found' });
      return;
    }

    const project = {
      ...projRes.data,
      thumbnail_signed_url: await createSignedStorageUrl(
        'thumbnails',
        projRes.data.thumbnail_storage_path
      ),
      video_signed_url: await createSignedStorageUrl(
        'rendered-videos',
        projRes.data.final_video_storage_path
      ),
      subtitle_signed_url: await createSignedStorageUrl('subtitles', projRes.data.subtitle_srt_path),
    };

    const enrichedMediaAssets = await Promise.all(
      (mediaRes.data || []).map(async (asset) => {
        const meta = (asset.license_metadata || {}) as Record<string, unknown>;
        const metaPreview =
          typeof meta.preview_image_url === 'string' && meta.preview_image_url.startsWith('https://')
            ? meta.preview_image_url
            : null;
        let signedPreviewUrl: string | null = metaPreview;
        if (!signedPreviewUrl && asset.media_type === 'image' && asset.storage_path) {
          signedPreviewUrl = await createSignedStorageUrl('source-media', asset.storage_path);
        }
        if (!signedPreviewUrl && asset.media_type === 'image') {
          signedPreviewUrl = asset.download_url || asset.original_url || null;
        }
        return {
          ...asset,
          signed_preview_url: signedPreviewUrl,
          source_label:
            typeof meta.source === 'string' && meta.source.trim()
              ? meta.source
              : asset.provider,
        };
      })
    );

    res.json({
      project,
      scripts: scriptsRes.data || [],
      scenes: scenesRes.data || [],
      mediaAssets: enrichedMediaAssets,
      jobs: jobsRes.data || [],
      uploads: uploadsRes.data || [],
    });
  } catch (err) {
    res.status(400).json({ error: sanitizeErrorMessage(err) });
  }
});

// Bulk Series / 7-Day Batch Queue: create & queue 2-7 projects at once with optional staggered scheduling
apiRouter.post('/projects/bulk', sensitiveRateLimiter, async (req: AuthenticatedRequest, res: Response) => {
  try {
    const userId = getAuthUserId(req);
    const body = z
      .object({
        topics: z.array(z.string().min(2).max(200)).min(2).max(7).optional(),
        episodes: z
          .array(
            z.object({
              title: z.string().min(1).max(120),
              topic: z.string().min(1).max(300),
              customScript: z.string().max(40000).optional(),
            })
          )
          .min(2)
          .max(7)
          .optional(),
        strictScriptGate: z.boolean().default(true),
        niche: z.string().min(2).max(100),
        language: z.string().min(2).max(32).default('en'),
        audienceCountry: z.string().min(2).max(16).default('US'),
        contentStyle: z.string().min(2).max(50).default('documentary'),
        format: z.enum(['9:16', '16:9', '1:1']).default('9:16'),
        durationSeconds: z.number().int().min(10).max(1800).default(60),
        qualityPreset: z.enum(['720p', '1080p']).default('1080p'),
        voiceProvider: z.enum(['gemini_tts', 'elevenlabs']).default('gemini_tts'),
        voiceId: z.string().min(1).max(64).default('Charon'),
        voiceSpeed: z.number().min(0.7).max(1.4).default(1.0),
        voiceMood: z
          .enum(['auto', 'energetic', 'emotional', 'suspense', 'spiritual', 'cinematic', 'casual'])
          .default('auto'),
        voiceFx: z
          .enum(['studio_clean', 'warm_podcast', 'spiritual_echo', 'cinematic_deep', 'horror_eerie', 'raw'])
          .default('studio_clean'),
        voiceCast: voiceCastConfigSchema.nullable().optional(),
        subtitlePreset: z
          .enum(['mrbeast', 'hormozi', 'capcut_pill', 'word_pop', 'neon_glow', 'cinematic_gold', 'classic'])
          .default('mrbeast'),
        subtitlePosition: z.enum(['bottom_safe', 'center', 'top_safe']).default('bottom_safe'),
        subtitlesEnabled: z.boolean().default(true),
        subtitleFont: z
          .enum(['auto', 'bold_impact', 'rounded_viral', 'cinematic_serif', 'clean_modern'])
          .default('auto'),
        subtitleScriptMode: z.enum(['original', 'hinglish']).default('original'),
        keywordEmphasis: z.boolean().default(true),
        visualMode: z.enum(['auto_hybrid', 'ai_images', 'stock_only']).default('auto_hybrid'),
        visualArtStyle: z
          .enum([
            'auto',
            'cinematic_realistic',
            '3d_pixar',
            'anime_studio',
            'dark_horror',
            'vintage_documentary',
            'spiritual_divine',
          ])
          .default('auto'),
        visionVerify: z.boolean().default(true),
        autoUpload: z.boolean().default(false),
        reviewBeforeUpload: z.boolean().default(true),
        privacyStatus: z.enum(['private', 'unlisted', 'public']).default('private'),
        youtubeAccountId: z.string().uuid().nullable().optional(),
        mediaSourceMode: z.enum(['all', 'open_source_only', 'api_only']).default('all'),
        editingPace: z.enum(['viral_fast', 'balanced', 'cinematic']).optional(),
        bgmMood: z
          .enum(['auto', 'none', 'cinematic', 'mystery', 'motivational', 'tech', 'dark_phonk'])
          .default('auto'),
        sfxEnabled: z.boolean().default(true),
        colorGrade: z.enum(['vibrant', 'dark_moody', 'teal_orange', 'clean']).default('vibrant'),
        whisperSync: z.boolean().default(true),
        hookStyle: z.enum(['viral_retention', 'story_arc', 'standard']).default('viral_retention'),
        hookBannerEnabled: z.boolean().default(true),
        characterBible: z.string().max(600).nullable().optional(),
        watermarkEnabled: z.boolean().default(true),
        watermarkText: z.string().max(48).nullable().optional(),
        watermarkPosition: z
          .enum(['top_left', 'top_right', 'bottom_left', 'bottom_right'])
          .default('top_right'),
        watermarkOpacity: z.number().min(0.35).max(1.0).default(0.92),
        watermarkSize: z.enum(['small', 'medium', 'large']).default('medium'),
        outroBrandingEnabled: z.boolean().default(true),
        outroBrandingText: z.string().max(64).nullable().optional(),
        subscribeCtaEnabled: z.boolean().default(false),
        narrationVolume: z.number().min(0.4).max(1.8).default(1.05),
        musicVolume: z.number().min(0.0).max(0.6).default(0.16),
        sfxVolume: z.number().min(0.0).max(2.0).default(1.0),
        duckingEnabled: z.boolean().default(true),
        customBgmTrackId: z.string().max(80).nullable().optional(),
        scheduleIntervalHours: z.number().int().min(0).max(168).default(24),
        seriesName: z.string().max(80).nullable().optional(),
      })
      .refine((data) => Boolean(data.episodes?.length || data.topics?.length), {
        message: 'Provide at least 2 topics or series episodes.',
      })
      .parse(req.body);

    const supabase = getSupabaseAdmin();
    const resolvedPace = normalizeEditingPace(
      body.editingPace || (body.format === '9:16' ? 'viral_fast' : 'balanced')
    );
    const resolvedBulkCustomBgm = body.customBgmTrackId
      ? await resolveUserCustomBgmTrack(userId, body.customBgmTrackId)
      : null;
    const episodeList =
      body.episodes && body.episodes.length >= 2
        ? body.episodes
        : (body.topics || []).map((t, idx) => ({
            title: body.seriesName?.trim()
              ? `${body.seriesName.trim()} Pt.${idx + 1}: ${t.trim()}`
              : t.trim(),
            topic: t.trim(),
            customScript: undefined,
          }));
    const createdProjects: unknown[] = [];
    const createdJobs: unknown[] = [];
    const baseMs = Date.now();

    for (let i = 0; i < episodeList.length; i++) {
      const ep = episodeList[i];
      const topicText = ep.topic.trim();
      const seriesPrefix = body.seriesName?.trim()
        ? `${body.seriesName.trim()} Pt.${i + 1}: `
        : '';
      const computedTitle = ep.title?.trim()
        ? ep.title.trim()
        : `${seriesPrefix}${topicText}`;
      const hasCustomEpScript = Boolean(ep.customScript && ep.customScript.trim().length > 0);
      const scheduledIso =
        body.autoUpload && body.scheduleIntervalHours > 0
          ? new Date(baseMs + (i + 1) * body.scheduleIntervalHours * 3600_000).toISOString()
          : null;

      const { data: project, error } = await supabase
        .from('projects')
        .insert({
          user_id: userId,
          title: computedTitle.slice(0, 95),
          topic: topicText,
          niche: body.niche,
          language: body.language,
          audience_country: body.audienceCountry,
          content_style: body.contentStyle,
          topic_type: 'evergreen',
          format: body.format,
          duration_seconds: body.durationSeconds,
          quality_preset: body.qualityPreset,
          auto_produce: true,
          voice_provider: body.voiceProvider,
          voice_id: body.voiceId,
          voice_speed: body.voiceSpeed,
          subtitle_style: {
            enabled: body.subtitlesEnabled,
            burn_in: true,
            preset: normalizeSubtitlePreset(body.subtitlePreset),
            font_style: normalizeSubtitleFont(body.subtitleFont),
            script_mode: normalizeSubtitleScriptMode(body.subtitleScriptMode),
            keyword_emphasis: body.keywordEmphasis,
            font_size: 44,
            primary_color: '#FFFFFF',
            highlight_color: '#FFE600',
            outline_color: '#000000',
            position: body.subtitlePosition,
          },
          music_config: {
            enabled: body.bgmMood !== 'none' || Boolean(resolvedBulkCustomBgm),
            custom_track_id: resolvedBulkCustomBgm?.id || null,
            custom_track_name: resolvedBulkCustomBgm?.name || null,
            music_volume: body.musicVolume,
            narration_volume: body.narrationVolume,
            sfx_volume: body.sfxVolume,
            ducking_enabled: body.duckingEnabled,
          },
          upload_config: {
            auto_upload: body.autoUpload,
            review_before_upload: body.reviewBeforeUpload,
            privacy_status: body.privacyStatus,
            scheduled_publish_time: scheduledIso,
            youtube_account_id: body.youtubeAccountId || null,
            media_source_mode: body.mediaSourceMode,
            custom_media_urls: [],
            editing_pace: resolvedPace,
            bgm_mood: body.bgmMood,
            sfx_enabled: body.sfxEnabled,
            color_grade: normalizeColorGrade(body.colorGrade),
            whisper_sync: body.whisperSync,
            hook_style: body.hookStyle,
            hook_banner: body.hookBannerEnabled,
            script_mode: hasCustomEpScript ? 'custom' : 'ai',
            custom_script: hasCustomEpScript ? ep.customScript!.trim() : null,
            strict_script_gate: body.strictScriptGate,
            character_bible: body.characterBible?.trim() || null,
            watermark_enabled: body.watermarkEnabled,
            watermark_text: body.watermarkText?.trim() || 'Yashora Reel Generator',
            watermark_position: body.watermarkPosition,
            watermark_opacity: body.watermarkOpacity,
            watermark_size: body.watermarkSize,
            outro_branding_enabled: body.outroBrandingEnabled,
            outro_branding_text: body.outroBrandingText?.trim() || 'Made by Yashora Reel Generator',
            subscribe_cta_enabled: body.subscribeCtaEnabled,
            voice_mood: body.voiceMood,
            voice_fx: body.voiceFx,
            voice_cast: normalizeVoiceCastConfig(body.voiceCast),
            visual_mode: normalizeVisualMatchMode(body.visualMode),
            visual_art_style: normalizeVisualArtStyle(body.visualArtStyle),
            vision_verify: body.visionVerify,
            subtitle_font: normalizeSubtitleFont(body.subtitleFont),
            subtitle_script_mode: normalizeSubtitleScriptMode(body.subtitleScriptMode),
            keyword_emphasis: body.keywordEmphasis,
            series_context: body.seriesName?.trim()
              ? `Series "${body.seriesName.trim()}" — Episode ${i + 1} of ${episodeList.length}. Keep recurring character names, voices, and story continuity identical across every part.`
              : `Multi-part story series — Episode ${i + 1} of ${episodeList.length}. Maintain consistent characters and continuity.`,
          },
          status: 'queued',
        })
        .select('*')
        .single();

      if (error || !project) {
        throw new Error(error?.message || `Failed creating series episode ${i + 1}`);
      }

      const { data: job, error: jobErr } = await supabase
        .from('video_jobs')
        .insert({
          user_id: userId,
          project_id: project.id,
          job_type: 'full_pipeline',
          status: 'queued',
          current_stage: 'queued',
          progress: 0,
          status_message: `Queued episode ${i + 1} of ${episodeList.length}`,
          idempotency_key: `bulk-${project.id}-${crypto.randomUUID()}`,
        })
        .select('*')
        .single();

      if (jobErr) throw new Error(jobErr.message);
      createdProjects.push(project);
      createdJobs.push(job);
    }

    res.status(201).json({
      count: createdProjects.length,
      projects: createdProjects,
      jobs: createdJobs,
    });
  } catch (err) {
    res.status(400).json({ error: sanitizeErrorMessage(err) });
  }
});

// Edit, approve, or regenerate script for a project
apiRouter.put('/projects/:id/script', async (req: AuthenticatedRequest, res: Response) => {
  try {
    const userId = getAuthUserId(req);
    const projectId = z.string().uuid().parse(req.params.id);
    const body = z
      .object({
        narrationText: z.string().min(15).max(20000),
        titleIdea: z.string().max(150).optional(),
        approveAndContinue: z.boolean().default(false),
      })
      .parse(req.body);

    const supabase = getSupabaseAdmin();
    const [{ data: project }, { data: latest }] = await Promise.all([
      supabase
        .from('projects')
        .select('id, upload_config')
        .eq('id', projectId)
        .eq('user_id', userId)
        .maybeSingle(),
      supabase
        .from('scripts')
        .select('version')
        .eq('project_id', projectId)
        .eq('user_id', userId)
        .order('version', { ascending: false })
        .limit(1)
        .maybeSingle(),
    ]);

    if (!project) {
      res.status(404).json({ error: 'Project not found' });
      return;
    }

    const uploadCfg = (project.upload_config || {}) as Record<string, unknown>;
    const voiceCast = normalizeVoiceCastConfig(uploadCfg.voice_cast);
    const hasMultiCast = Boolean(voiceCast?.enabled && voiceCast.members.length >= 2);
    const parsedEdit = parseDelimitedScriptSections(body.narrationText);

    let expressiveSpoken =
      prepareExpressiveTtsText(body.narrationText) ||
      parsedEdit.voiceoverScript ||
      sanitizeSpokenNarration(body.narrationText) ||
      body.narrationText.trim();

    if (hasMultiCast && voiceCast) {
      const turns = parseMultiSpeakerDialogueTurns(body.narrationText, voiceCast);
      if (turns.length > 0) {
        expressiveSpoken = turns.map((t) => `${t.member.speaker}: ${t.expressiveText}`).join('\n');
      }
    }

    const spokenForWordCount = hasMultiCast
      ? stripMultiSpeakerLabelsForSubtitles(expressiveSpoken, voiceCast)
      : sanitizeSubtitleDisplayText(expressiveSpoken);
    const words = spokenForWordCount.split(/\s+/).filter(Boolean).length;
    const { data: script, error } = await supabase
      .from('scripts')
      .insert({
        user_id: userId,
        project_id: projectId,
        version: (latest?.version || 0) + 1,
        title_idea: body.titleIdea || '',
        narration_text: expressiveSpoken,
        script_text: body.narrationText.trim(),
        word_count: words,
        approved: body.approveAndContinue,
      })
      .select('*')
      .single();

    if (error) throw new Error(error.message);

    if (body.approveAndContinue) {
      const updatedCfg = {
        ...uploadCfg,
        script_verification: {
          ...((uploadCfg.script_verification as Record<string, unknown>) || {}),
          verified: true,
          user_approved: true,
          held_reason: null,
        },
      };
      await supabase
        .from('projects')
        .update({
          auto_produce: true,
          status: 'queued',
          narration_audio_path: null,
          upload_config: updatedCfg,
        })
        .eq('id', projectId)
        .eq('user_id', userId);

      // Clear stale scenes & media so pipeline rebuilds fresh visual cuts and audio for the updated script
      await supabase.from('media_assets').delete().eq('project_id', projectId).eq('user_id', userId);
      await supabase.from('scenes').delete().eq('project_id', projectId).eq('user_id', userId);

      const { data: resumed } = await supabase
        .from('video_jobs')
        .update({
          status: 'queued',
          status_message: 'Script approved — resuming cloud production pipeline',
          completed_stages: ['researching', 'generating_script'],
          next_retry_at: null,
        })
        .eq('project_id', projectId)
        .eq('user_id', userId)
        .eq('status', 'awaiting_approval')
        .select('id');

      if (!resumed || resumed.length === 0) {
        await enforceUserJobQuota(userId);
        await supabase.from('video_jobs').insert({
          user_id: userId,
          project_id: projectId,
          job_type: 'render_only',
          status: 'queued',
          current_stage: 'queued',
          progress: 22,
          completed_stages: ['researching', 'generating_script'],
          status_message: 'Rebuilding scenes, voiceover & visuals from your edited script',
          idempotency_key: `script-edit-${projectId}-${crypto.randomUUID()}`,
        });
      }
    }

    res.json({ script });
  } catch (err) {
    res.status(400).json({ error: sanitizeErrorMessage(err) });
  }
});

apiRouter.post('/projects/:id/script/regenerate', sensitiveRateLimiter, async (req: AuthenticatedRequest, res: Response) => {
  try {
    const userId = getAuthUserId(req);
    const projectId = z.string().uuid().parse(req.params.id);
    const body = z
      .object({
        tone: z.string().max(50).optional(),
        durationSeconds: z.number().int().min(15).max(1800).optional(),
      })
      .parse(req.body || {});

    const supabase = getSupabaseAdmin();
    const { data: project } = await supabase
      .from('projects')
      .select('*')
      .eq('id', projectId)
      .eq('user_id', userId)
      .single();
    if (!project) {
      res.status(404).json({ error: 'Project not found' });
      return;
    }

    const regenUploadCfg = (project.upload_config || {}) as Record<string, unknown>;
    const regenVoiceCast = normalizeVoiceCastConfig(regenUploadCfg.voice_cast);
    const regenSeriesContext =
      typeof regenUploadCfg.series_context === 'string' && regenUploadCfg.series_context.trim()
        ? regenUploadCfg.series_context.trim()
        : undefined;
    const regenHookStyle =
      regenUploadCfg.hook_style === 'story_arc' ||
      regenUploadCfg.hook_style === 'standard' ||
      regenUploadCfg.hook_style === 'viral_retention'
        ? regenUploadCfg.hook_style
        : 'story_arc';
    const strictGate = regenUploadCfg.strict_script_gate !== false;

    const ai = await createAIProviderForUser(userId);
    const existingRefs = Array.isArray(project.research_references)
      ? project.research_references
      : [];
    const verifiedResult = await generateAndVerifyScriptWithAI(ai, {
      topic: project.topic,
      niche: project.niche,
      language: project.language,
      contentStyle: project.content_style,
      durationSeconds: body.durationSeconds || project.duration_seconds,
      tone: body.tone || 'engaging',
      hookStyle: regenHookStyle,
      references: existingRefs,
      voiceCast: regenVoiceCast,
      seriesContext: regenSeriesContext,
      maxAttempts: strictGate ? 3 : 1,
    });
    const generated = verifiedResult.script;
    const verification = verifiedResult.verification;

    await supabase
      .from('projects')
      .update({
        research_references: verifiedResult.references,
        upload_config: {
          ...regenUploadCfg,
          script_verification: {
            verified: verification.verified,
            confidence_score: verification.confidenceScore,
            fact_check_passed: verification.factCheckPassed,
            story_complete_passed: verification.storyCompletePassed,
            clarity_passed: verification.clarityPassed,
            has_exact_date_place_who_outcome: verification.hasExactDatePlaceWhoOutcome,
            issues: verification.issues,
            corrected_facts_note: verification.correctedFactsNote,
            attempts_used: verification.attemptsUsed,
            checked_at: new Date().toISOString(),
          },
        },
      })
      .eq('id', projectId)
      .eq('user_id', userId);

    const { data: latest } = await supabase
      .from('scripts')
      .select('version')
      .eq('project_id', projectId)
      .eq('user_id', userId)
      .order('version', { ascending: false })
      .limit(1)
      .maybeSingle();

    const { data: script, error } = await supabase
      .from('scripts')
      .insert({
        user_id: userId,
        project_id: projectId,
        version: (latest?.version || 0) + 1,
        title_idea: generated.titleIdea,
        hook: generated.hook,
        narration_text: generated.narrationText,
        script_text: generated.fullScript,
        ending: generated.ending,
        call_to_action: generated.callToAction,
        tone: body.tone || 'engaging',
        word_count: generated.wordCount,
        approved: false,
      })
      .select('*')
      .single();

    if (error) throw new Error(error.message);
    res.json({ script, verification });
  } catch (err) {
    res.status(400).json({ error: sanitizeErrorMessage(err) });
  }
});

// Update voice, colorful subtitle style, metadata, custom open-source media links, or per-scene media
apiRouter.put('/projects/:id/settings', async (req: AuthenticatedRequest, res: Response) => {
  try {
    const userId = getAuthUserId(req);
    const projectId = z.string().uuid().parse(req.params.id);
    const body = z
      .object({
        title: z.string().min(1).max(120).optional(),
        description: z.string().max(5000).optional(),
        tags: z.array(z.string().max(60)).max(30).optional(),
        voiceProvider: z.enum(['gemini_tts', 'elevenlabs']).optional(),
        voiceId: z.string().min(1).max(64).optional(),
        voiceSpeed: z.number().min(0.7).max(1.4).optional(),
        subtitlePreset: z
          .enum(['mrbeast', 'hormozi', 'capcut_pill', 'word_pop', 'neon_glow', 'cinematic_gold', 'classic'])
          .optional(),
        subtitlePosition: z.enum(['bottom_safe', 'center', 'top_safe']).optional(),
        subtitlesEnabled: z.boolean().optional(),
        subtitleFont: z
          .enum(['auto', 'bold_impact', 'rounded_viral', 'cinematic_serif', 'clean_modern'])
          .optional(),
        subtitleScriptMode: z.enum(['original', 'hinglish']).optional(),
        keywordEmphasis: z.boolean().optional(),
        visualMode: z.enum(['auto_hybrid', 'ai_images', 'stock_only']).optional(),
        visualArtStyle: z
          .enum([
            'auto',
            'cinematic_realistic',
            '3d_pixar',
            'anime_studio',
            'dark_horror',
            'vintage_documentary',
            'spiritual_divine',
          ])
          .optional(),
        visionVerify: z.boolean().optional(),
        mediaSourceMode: z.enum(['all', 'open_source_only', 'api_only']).optional(),
        customMediaUrls: z.array(z.string().max(1024)).max(15).optional(),
        editingPace: z.enum(['viral_fast', 'balanced', 'cinematic']).optional(),
        bgmMood: z
          .enum(['auto', 'none', 'cinematic', 'mystery', 'motivational', 'tech', 'dark_phonk'])
          .optional(),
        sfxEnabled: z.boolean().optional(),
        colorGrade: z.enum(['vibrant', 'dark_moody', 'teal_orange', 'clean']).optional(),
        whisperSync: z.boolean().optional(),
        hookBannerEnabled: z.boolean().optional(),
        characterBible: z.string().max(400).nullable().optional(),
        watermarkEnabled: z.boolean().optional(),
        watermarkText: z.string().max(48).nullable().optional(),
        watermarkPosition: z
          .enum(['top_left', 'top_right', 'bottom_left', 'bottom_right'])
          .optional(),
        watermarkOpacity: z.number().min(0.35).max(1.0).optional(),
        watermarkSize: z.enum(['small', 'medium', 'large']).optional(),
        outroBrandingEnabled: z.boolean().optional(),
        outroBrandingText: z.string().max(64).nullable().optional(),
        subscribeCtaEnabled: z.boolean().optional(),
        narrationVolume: z.number().min(0.4).max(1.8).optional(),
        musicVolume: z.number().min(0.0).max(0.6).optional(),
        sfxVolume: z.number().min(0.0).max(2.0).optional(),
        duckingEnabled: z.boolean().optional(),
        customBgmTrackId: z.string().max(80).nullable().optional(),
        voiceMood: z
          .enum(['auto', 'energetic', 'emotional', 'suspense', 'spiritual', 'cinematic', 'casual'])
          .optional(),
        voiceFx: z
          .enum(['studio_clean', 'warm_podcast', 'spiritual_echo', 'cinematic_deep', 'horror_eerie', 'raw'])
          .optional(),
        voiceCast: voiceCastConfigSchema.nullable().optional(),
        sceneOverrides: z
          .array(
            z.object({
              sceneId: z.string().uuid(),
              primaryKeyword: z.string().min(1).max(150).optional(),
              customMediaUrl: z.string().max(1024).nullable().optional(),
            })
          )
          .max(30)
          .optional(),
      })
      .parse(req.body || {});

    const supabase = getSupabaseAdmin();
    const { data: existing } = await supabase
      .from('projects')
      .select('*')
      .eq('id', projectId)
      .eq('user_id', userId)
      .maybeSingle();

    if (!existing) {
      res.status(404).json({ error: 'Project not found' });
      return;
    }

    const existingSub = (existing.subtitle_style || {}) as Record<string, unknown>;
    const existingUpload = (existing.upload_config || {}) as Record<string, unknown>;
    const existingMusic = (existing.music_config || {}) as Record<string, unknown>;
    const existingSeo = (existing.seo_metadata || {}) as Record<string, unknown>;

    const updates: Record<string, unknown> = {};
    if (body.title !== undefined) updates.title = body.title.trim();
    if (body.voiceProvider !== undefined) updates.voice_provider = body.voiceProvider;
    if (body.voiceId !== undefined) updates.voice_id = body.voiceId;
    if (body.voiceSpeed !== undefined) updates.voice_speed = body.voiceSpeed;

    if (
      body.subtitlePreset !== undefined ||
      body.subtitlePosition !== undefined ||
      body.subtitlesEnabled !== undefined ||
      body.subtitleFont !== undefined ||
      body.subtitleScriptMode !== undefined ||
      body.keywordEmphasis !== undefined
    ) {
      updates.subtitle_style = {
        ...existingSub,
        enabled: body.subtitlesEnabled ?? existingSub.enabled ?? true,
        burn_in: true,
        preset: normalizeSubtitlePreset(
          body.subtitlePreset ?? (typeof existingSub.preset === 'string' ? existingSub.preset : 'mrbeast')
        ),
        font_style: normalizeSubtitleFont(
          body.subtitleFont ?? (typeof existingSub.font_style === 'string' ? existingSub.font_style : 'auto')
        ),
        script_mode: normalizeSubtitleScriptMode(
          body.subtitleScriptMode ?? (typeof existingSub.script_mode === 'string' ? existingSub.script_mode : 'original')
        ),
        keyword_emphasis:
          body.keywordEmphasis ??
          (typeof existingSub.keyword_emphasis === 'boolean' ? existingSub.keyword_emphasis : true),
        position: body.subtitlePosition ?? existingSub.position ?? 'bottom_safe',
      };
    }

    if (
      body.narrationVolume !== undefined ||
      body.musicVolume !== undefined ||
      body.sfxVolume !== undefined ||
      body.duckingEnabled !== undefined ||
      body.bgmMood !== undefined ||
      body.customBgmTrackId !== undefined
    ) {
      let nextCustomTrackId = (existingMusic.custom_track_id as string | null | undefined) ?? null;
      let nextCustomTrackName = (existingMusic.custom_track_name as string | null | undefined) ?? null;
      if (body.customBgmTrackId !== undefined) {
        if (!body.customBgmTrackId) {
          nextCustomTrackId = null;
          nextCustomTrackName = null;
        } else {
          const resolvedTrack = await resolveUserCustomBgmTrack(userId, body.customBgmTrackId);
          nextCustomTrackId = resolvedTrack?.id || null;
          nextCustomTrackName = resolvedTrack?.name || null;
        }
      }
      updates.music_config = {
        ...existingMusic,
        enabled:
          body.bgmMood !== undefined
            ? body.bgmMood !== 'none' || Boolean(nextCustomTrackId)
            : (existingMusic.enabled ?? true) || Boolean(nextCustomTrackId),
        custom_track_id: nextCustomTrackId,
        custom_track_name: nextCustomTrackName,
        narration_volume: body.narrationVolume ?? existingMusic.narration_volume ?? 1.05,
        music_volume: body.musicVolume ?? existingMusic.music_volume ?? 0.16,
        sfx_volume: body.sfxVolume ?? existingMusic.sfx_volume ?? 1.0,
        ducking_enabled: body.duckingEnabled ?? existingMusic.ducking_enabled ?? true,
      };
    }

    if (
      body.mediaSourceMode !== undefined ||
      body.customMediaUrls !== undefined ||
      body.editingPace !== undefined ||
      body.bgmMood !== undefined ||
      body.sfxEnabled !== undefined ||
      body.colorGrade !== undefined ||
      body.whisperSync !== undefined ||
      body.hookBannerEnabled !== undefined ||
      body.characterBible !== undefined ||
      body.watermarkEnabled !== undefined ||
      body.watermarkText !== undefined ||
      body.watermarkPosition !== undefined ||
      body.watermarkOpacity !== undefined ||
      body.watermarkSize !== undefined ||
      body.outroBrandingEnabled !== undefined ||
      body.outroBrandingText !== undefined ||
      body.subscribeCtaEnabled !== undefined ||
      body.voiceMood !== undefined ||
      body.voiceFx !== undefined ||
      body.voiceCast !== undefined ||
      body.visualMode !== undefined ||
      body.visualArtStyle !== undefined ||
      body.visionVerify !== undefined ||
      body.subtitleFont !== undefined ||
      body.subtitleScriptMode !== undefined ||
      body.keywordEmphasis !== undefined
    ) {
      const safeUrls =
        body.customMediaUrls !== undefined
          ? body.customMediaUrls
              .map((u) => u.trim())
              .filter(Boolean)
              .map((u) => assertSafeExternalUrl(u, 'user_media').toString())
          : existingUpload.custom_media_urls || [];
      updates.upload_config = {
        ...existingUpload,
        media_source_mode: body.mediaSourceMode ?? existingUpload.media_source_mode ?? 'all',
        custom_media_urls: safeUrls,
        editing_pace: body.editingPace ?? existingUpload.editing_pace ?? 'viral_fast',
        bgm_mood: body.bgmMood ?? existingUpload.bgm_mood ?? 'auto',
        sfx_enabled: body.sfxEnabled ?? existingUpload.sfx_enabled ?? true,
        color_grade: body.colorGrade ?? existingUpload.color_grade ?? 'vibrant',
        whisper_sync: body.whisperSync ?? existingUpload.whisper_sync ?? true,
        hook_banner: body.hookBannerEnabled ?? existingUpload.hook_banner ?? true,
        character_bible:
          body.characterBible !== undefined
            ? body.characterBible?.trim() || null
            : existingUpload.character_bible ?? null,
        watermark_enabled:
          body.watermarkEnabled ?? existingUpload.watermark_enabled ?? true,
        watermark_text:
          body.watermarkText !== undefined
            ? body.watermarkText?.trim() || 'Yashora Reel Generator'
            : existingUpload.watermark_text ?? 'Yashora Reel Generator',
        watermark_position:
          body.watermarkPosition ?? existingUpload.watermark_position ?? 'top_right',
        watermark_opacity:
          body.watermarkOpacity ?? existingUpload.watermark_opacity ?? 0.92,
        watermark_size:
          body.watermarkSize ?? existingUpload.watermark_size ?? 'medium',
        outro_branding_enabled:
          body.outroBrandingEnabled ?? existingUpload.outro_branding_enabled ?? true,
        outro_branding_text:
          body.outroBrandingText !== undefined
            ? body.outroBrandingText?.trim() || 'Made by Yashora Reel Generator'
            : existingUpload.outro_branding_text ?? 'Made by Yashora Reel Generator',
        subscribe_cta_enabled:
          body.subscribeCtaEnabled ?? existingUpload.subscribe_cta_enabled ?? false,
        voice_mood: body.voiceMood ?? existingUpload.voice_mood ?? 'auto',
        voice_fx: body.voiceFx ?? existingUpload.voice_fx ?? 'studio_clean',
        voice_cast:
          body.voiceCast !== undefined
            ? normalizeVoiceCastConfig(body.voiceCast)
            : existingUpload.voice_cast ?? null,
        visual_mode:
          body.visualMode !== undefined
            ? normalizeVisualMatchMode(body.visualMode)
            : existingUpload.visual_mode ?? 'auto_hybrid',
        visual_art_style:
          body.visualArtStyle !== undefined
            ? normalizeVisualArtStyle(body.visualArtStyle)
            : existingUpload.visual_art_style ?? 'auto',
        vision_verify: body.visionVerify ?? existingUpload.vision_verify ?? true,
        subtitle_font:
          body.subtitleFont !== undefined
            ? normalizeSubtitleFont(body.subtitleFont)
            : existingUpload.subtitle_font ?? 'auto',
        subtitle_script_mode:
          body.subtitleScriptMode !== undefined
            ? normalizeSubtitleScriptMode(body.subtitleScriptMode)
            : existingUpload.subtitle_script_mode ?? 'original',
        keyword_emphasis: body.keywordEmphasis ?? existingUpload.keyword_emphasis ?? true,
      };
    }

    if (body.title !== undefined || body.description !== undefined || body.tags !== undefined) {
      updates.seo_metadata = {
        ...existingSeo,
        title: body.title?.trim() ?? existingSeo.title ?? existing.title,
        description: body.description ?? existingSeo.description ?? '',
        tags: body.tags ?? existingSeo.tags ?? [],
      };
    }

    if (Object.keys(updates).length > 0) {
      const { error: updErr } = await supabase
        .from('projects')
        .update(updates)
        .eq('id', projectId)
        .eq('user_id', userId);
      if (updErr) throw new Error(updErr.message);
    }

    if (body.sceneOverrides?.length) {
      for (const ov of body.sceneOverrides) {
        const { data: sceneRow } = await supabase
          .from('scenes')
          .select('id, search_keywords')
          .eq('id', ov.sceneId)
          .eq('project_id', projectId)
          .eq('user_id', userId)
          .maybeSingle();
        if (!sceneRow) continue;

        const existingKw = Array.isArray(sceneRow.search_keywords)
          ? sceneRow.search_keywords.map((k: unknown) => String(k)).filter((k: string) => !k.startsWith('custom_url:'))
          : [];
        if (ov.customMediaUrl && ov.customMediaUrl.trim()) {
          const safeSceneUrl = assertSafeExternalUrl(ov.customMediaUrl.trim(), 'user_media').toString();
          existingKw.unshift(`custom_url:${safeSceneUrl}`);
        }
        const sceneUpdates: Record<string, unknown> = { search_keywords: existingKw };
        if (ov.primaryKeyword?.trim()) {
          sceneUpdates.primary_keyword = ov.primaryKeyword.trim();
        }
        await supabase
          .from('scenes')
          .update(sceneUpdates)
          .eq('id', ov.sceneId)
          .eq('user_id', userId);
      }
    }

    const { data: updated } = await supabase
      .from('projects')
      .select('*')
      .eq('id', projectId)
      .eq('user_id', userId)
      .single();

    res.json({ project: updated });
  } catch (err) {
    res.status(400).json({ error: sanitizeErrorMessage(err) });
  }
});

// 1-Tap Replace Clip Browser: Search matching images & video clips across Pexels, Pixabay, Lexica AI, Civitai, Openverse, Wikimedia & NASA
apiRouter.post(
  '/projects/:id/scenes/:sceneId/search-media',
  sensitiveRateLimiter,
  async (req: AuthenticatedRequest, res: Response) => {
    try {
      const userId = getAuthUserId(req);
      const projectId = z.string().uuid().parse(req.params.id);
      const sceneId = z.string().uuid().parse(req.params.sceneId);
      const body = z
        .object({
          query: z.string().max(180).optional(),
          mediaType: z.enum(['all', 'video', 'image']).default('all'),
          provider: z
            .enum(['all', 'pexels', 'pixabay', 'lexica', 'civitai', 'openverse', 'wikimedia', 'nasa'])
            .default('all'),
          limit: z.number().int().min(6).max(36).default(24),
        })
        .parse(req.body || {});

      const supabase = getSupabaseAdmin();
      const [{ data: project }, { data: scene }] = await Promise.all([
        supabase
          .from('projects')
          .select('id, format, niche, content_style, upload_config')
          .eq('id', projectId)
          .eq('user_id', userId)
          .maybeSingle(),
        supabase
          .from('scenes')
          .select('id, scene_number, narration, visual_description, primary_keyword')
          .eq('id', sceneId)
          .eq('project_id', projectId)
          .eq('user_id', userId)
          .maybeSingle(),
      ]);

      if (!project || !scene) {
        res.status(404).json({ error: 'Project or scene not found' });
        return;
      }

      const uploadCfg = (project.upload_config || {}) as Record<string, unknown>;
      const mediaSourceMode: MediaSourceMode =
        uploadCfg.media_source_mode === 'open_source_only' ||
        uploadCfg.media_source_mode === 'api_only'
          ? uploadCfg.media_source_mode
          : 'all';
      const characterBible =
        typeof uploadCfg.character_bible === 'string' ? uploadCfg.character_bible : null;

      const effectiveQuery = (
        body.query?.trim() ||
        scene.primary_keyword?.trim() ||
        scene.visual_description?.trim() ||
        ''
      ).slice(0, 160);

      const searchResult = await searchReplacementCandidatesForScene({
        userId,
        query: effectiveQuery,
        visualDescription: scene.visual_description || '',
        narration: scene.narration || '',
        format: project.format === '16:9' || project.format === '1:1' ? project.format : '9:16',
        mediaSourceMode,
        mediaTypeFilter: body.mediaType,
        providerFilter: body.provider,
        niche: project.niche,
        contentStyle: project.content_style,
        characterBible,
        limit: body.limit,
      });

      res.json({
        sceneId: scene.id,
        sceneNumber: scene.scene_number,
        query: searchResult.query,
        sourcesQueried: searchResult.sourcesQueried,
        candidates: searchResult.candidates,
      });
    } catch (err) {
      res.status(400).json({ error: sanitizeErrorMessage(err) });
    }
  }
);

// 1-Tap Replace Single Scene Clip: replaces ONLY this scene's clip (remote candidate OR local Photo Picker upload) & optionally re-renders fast
apiRouter.post(
  '/projects/:id/scenes/:sceneId/replace-media',
  sensitiveRateLimiter,
  async (req: AuthenticatedRequest, res: Response) => {
    let tempDir = '';
    try {
      const userId = getAuthUserId(req);
      const projectId = z.string().uuid().parse(req.params.id);
      const sceneId = z.string().uuid().parse(req.params.sceneId);

      const body = z
        .object({
          // Option A: remote candidate picked from Search Browser
          downloadUrl: z.string().url().max(2048).optional(),
          originalUrl: z.string().max(2048).optional(),
          previewImageUrl: z.string().max(2048).optional(),
          provider: z
            .enum(['pexels', 'pixabay', 'wikimedia', 'nasa', 'user_upload', 'ai_generated'])
            .optional(),
          externalId: z.string().max(180).optional(),
          mediaType: z.enum(['video', 'image']).default('image'),
          width: z.number().int().min(100).max(8000).optional(),
          height: z.number().int().min(100).max(8000).optional(),
          durationSec: z.number().min(0).max(600).optional(),
          authorName: z.string().max(140).optional(),
          sourceLabel: z.string().max(80).optional(),
          // Option B: direct local image/short video upload from Android Photo Picker
          uploadBase64: z.string().max(16 * 1024 * 1024).optional(),
          mimeType: z.string().max(64).optional(),
          // Option C: 1-tap Gemini AI Scene Image Generation using user's Gemini API key
          generateWithAi: z.boolean().optional(),
          aiPrompt: z.string().max(600).optional(),
          visualArtStyle: z
            .enum([
              'auto',
              'cinematic_realistic',
              '3d_pixar',
              'anime_studio',
              'dark_horror',
              'vintage_documentary',
              'spiritual_divine',
            ])
            .optional(),
          updatedKeyword: z.string().max(150).optional(),
          autoRerender: z.boolean().default(true),
        })
        .parse(req.body || {});

      if (!body.downloadUrl && !body.uploadBase64 && !body.generateWithAi) {
        res.status(400).json({ error: 'Provide downloadUrl, uploadBase64, or generateWithAi: true.' });
        return;
      }

      const supabase = getSupabaseAdmin();
      const [{ data: project }, { data: scene }] = await Promise.all([
        supabase
          .from('projects')
          .select('id, narration_audio_path, format, niche, topic, upload_config')
          .eq('id', projectId)
          .eq('user_id', userId)
          .maybeSingle(),
        supabase
          .from('scenes')
          .select('id, scene_number, narration, visual_description, primary_keyword, search_keywords')
          .eq('id', sceneId)
          .eq('project_id', projectId)
          .eq('user_id', userId)
          .maybeSingle(),
      ]);

      if (!project || !scene) {
        res.status(404).json({ error: 'Project or scene not found' });
        return;
      }

      tempDir = await fs.mkdtemp(path.join(os.tmpdir(), 'autotube-replace-'));
      let storagePath = '';
      let sha256 = '';
      let sizeBytes = 0;
      let resolvedMediaType: 'video' | 'image' = body.mediaType;
      let providerKey: MediaProviderDbKey = body.provider || 'user_upload';
      let externalId = body.externalId || `replace-${Date.now()}`;
      let originalUrl = body.originalUrl || body.downloadUrl || 'local://photo-picker';
      let downloadUrl = body.downloadUrl || 'local://photo-picker';
      let previewImageUrl = body.previewImageUrl || null;
      let authorName = body.authorName || 'User Selected';
      let sourceLabel = body.sourceLabel || providerKey;

      if (body.generateWithAi) {
        const projUploadCfg = (project.upload_config || {}) as Record<string, unknown>;
        const projStyle = normalizeVisualArtStyle(
          body.visualArtStyle ||
            (typeof projUploadCfg.visual_art_style === 'string' ? projUploadCfg.visual_art_style : 'auto')
        );
        const charBible =
          typeof projUploadCfg.character_bible === 'string' ? projUploadCfg.character_bible : null;
        const scenePrompt =
          (body.aiPrompt || '').trim() ||
          String(scene.visual_description || '').trim() ||
          String(scene.primary_keyword || '').trim() ||
          String(scene.narration || '').trim();

        const generated = await generateSceneImageWithGemini({
          userId,
          projectId,
          sceneId: scene.id,
          sceneNumber: scene.scene_number,
          sceneDescription: scenePrompt,
          narration: String(scene.narration || ''),
          topic: String(project.topic || ''),
          niche: String(project.niche || ''),
          visualArtStyle: projStyle,
          characterBible: charBible,
          format: project.format === '16:9' ? '16:9' : project.format === '1:1' ? '1:1' : '9:16',
          workDir: tempDir,
        });
        if (!generated) {
          res.status(400).json({
            error:
              'Gemini AI image generation unavailable. Connect your Gemini API key in API Settings or pick a stock clip.',
          });
          return;
        }
        storagePath = generated.storagePath;
        sha256 = generated.sha256;
        sizeBytes = generated.sizeBytes;
        resolvedMediaType = 'image';
        providerKey = 'ai_generated';
        externalId = generated.candidate.externalId;
        originalUrl = generated.candidate.originalUrl;
        downloadUrl = generated.candidate.downloadUrl;
        authorName = `Gemini AI (${generated.modelUsed})`;
        sourceLabel = 'Gemini AI Image';
      } else if (body.uploadBase64) {
        const cleanB64 = body.uploadBase64.replace(/^data:[^;]+;base64,/, '');
        const rawBuf = Buffer.from(cleanB64, 'base64');
        if (rawBuf.length < 256 || rawBuf.length > 11 * 1024 * 1024) {
          res.status(400).json({ error: 'Uploaded clip must be between 256 bytes and 11 MB.' });
          return;
        }
        const isVideo =
          body.mediaType === 'video' || (body.mimeType || '').toLowerCase().startsWith('video/');
        resolvedMediaType = isVideo ? 'video' : 'image';
        const ext = isVideo ? '.mp4' : '.jpg';
        const contentType = isVideo ? 'video/mp4' : body.mimeType || 'image/jpeg';
        sha256 = crypto.createHash('sha256').update(rawBuf).digest('hex');
        sizeBytes = rawBuf.length;
        storagePath = `${userId}/${projectId}/manual_${scene.scene_number}_${sha256.slice(0, 12)}${ext}`;
        const { error: upErr } = await uploadToStorageWithAutoBucket({
          bucket: 'source-media',
          storagePath,
          data: rawBuf,
          contentType,
          upsert: true,
        });
        if (upErr) {
          throw new Error(`Failed to store uploaded clip: ${upErr.message}`);
        }
        providerKey = 'user_upload';
        externalId = `upload-${sha256.slice(0, 14)}`;
        originalUrl = `storage://source-media/${storagePath}`;
        downloadUrl = originalUrl;
        authorName = 'Device Gallery';
        sourceLabel = 'My Device';
      } else if (body.downloadUrl) {
        await assertSafeExternalUrlAsync(body.downloadUrl, 'user_media');
        const downloaded = await downloadAndPersistMedia({
          userId,
          projectId,
          sceneId: scene.id,
          workDir: tempDir,
          candidate: {
            provider: providerKey,
            externalId,
            mediaType: resolvedMediaType,
            originalUrl,
            downloadUrl: body.downloadUrl,
            previewImageUrl: previewImageUrl || undefined,
            width: body.width || 1280,
            height: body.height || 720,
            durationSec: body.durationSec || (resolvedMediaType === 'video' ? 5 : 0),
            titleOrTags: body.updatedKeyword || scene.primary_keyword || '',
            authorName,
            licenseMetadata: {
              source: sourceLabel,
              ...(previewImageUrl ? { preview_image_url: previewImageUrl } : {}),
            },
            isUserSuppliedUrl: true,
            relevanceScore: 1.0,
            isFallback: resolvedMediaType === 'image',
          },
        });
        storagePath = downloaded.storagePath;
        sha256 = downloaded.sha256;
        sizeBytes = downloaded.sizeBytes;
      }

      // Replace ONLY this scene's media_assets row (all other scenes remain cached!)
      await supabase
        .from('media_assets')
        .delete()
        .eq('project_id', projectId)
        .eq('scene_id', scene.id)
        .eq('user_id', userId);

      const { data: insertedAsset, error: insertErr } = await supabase
        .from('media_assets')
        .insert({
          user_id: userId,
          project_id: projectId,
          scene_id: scene.id,
          provider: providerKey,
          external_id: externalId,
          original_url: originalUrl,
          download_url: downloadUrl,
          storage_path: storagePath || null,
          sha256_hash: sha256,
          file_size_bytes: sizeBytes,
          license_metadata: {
            source: sourceLabel,
            manual_replacement: true,
            ...(previewImageUrl ? { preview_image_url: previewImageUrl } : {}),
          },
          author_name: authorName,
          media_type: resolvedMediaType,
          duration: body.durationSec || (resolvedMediaType === 'video' ? 5 : 0),
          resolution: `${body.width || 1280}x${body.height || 720}`,
          width: body.width || 1280,
          height: body.height || 720,
          relevance_score: 1.0,
          is_fallback: resolvedMediaType === 'image',
        })
        .select('*')
        .single();

      if (insertErr) throw new Error(insertErr.message);

      // Clear any stale custom_url: override when mirrored to storage; keep exact downloadUrl fallback if oversized clip skipped mirror
      const cleanKw = Array.isArray(scene.search_keywords)
        ? scene.search_keywords.map((k: unknown) => String(k)).filter((k: string) => !k.startsWith('custom_url:'))
        : [];
      if (!storagePath && body.downloadUrl) {
        cleanKw.unshift(`custom_url:${body.downloadUrl}`);
      }
      await supabase
        .from('scenes')
        .update({
          status: resolvedMediaType === 'image' ? 'fallback_image' : 'downloaded',
          fallback_used: resolvedMediaType === 'image',
          search_keywords: cleanKw,
          ...(body.updatedKeyword?.trim() ? { primary_keyword: body.updatedKeyword.trim() } : {}),
        })
        .eq('id', scene.id)
        .eq('user_id', userId);

      let signedPreviewUrl = previewImageUrl;
      if (!signedPreviewUrl && resolvedMediaType === 'image' && storagePath) {
        signedPreviewUrl = await createSignedStorageUrl('source-media', storagePath);
      }

      let rerenderJob = null;
      if (body.autoRerender) {
        await enforceUserJobQuota(userId);
        const completedStages = [
          'researching',
          'generating_script',
          'generating_scenes',
          'searching_media',
          'downloading_media',
        ];
        if (project.narration_audio_path) {
          completedStages.push('generating_voice');
        }
        const { data: job, error: jobErr } = await supabase
          .from('video_jobs')
          .insert({
            user_id: userId,
            project_id: projectId,
            job_type: 'render_only',
            status: 'queued',
            current_stage: 'queued',
            progress: 64,
            completed_stages: completedStages,
            status_message: `Re-rendering video with replaced clip on Scene ${scene.scene_number}`,
            idempotency_key: `swap-${scene.id}-${crypto.randomUUID()}`,
          })
          .select('*')
          .single();
        if (jobErr) throw new Error(jobErr.message);
        rerenderJob = job;

        await supabase
          .from('projects')
          .update({ status: 'queued' })
          .eq('id', projectId)
          .eq('user_id', userId);
      }

      res.json({
        asset: {
          ...insertedAsset,
          signed_preview_url: signedPreviewUrl,
          source_label: sourceLabel,
        },
        job: rerenderJob,
      });
    } catch (err) {
      res.status(400).json({ error: sanitizeErrorMessage(err) });
    } finally {
      if (tempDir) {
        await fs.rm(tempDir, { recursive: true, force: true }).catch(() => undefined);
      }
    }
  }
);

// Thumbnail Studio: generate 3 distinct high-CTR thumbnail variations from the rendered MP4
apiRouter.post(
  '/projects/:id/thumbnails/generate',
  sensitiveRateLimiter,
  async (req: AuthenticatedRequest, res: Response) => {
    let tempDir = '';
    try {
      const userId = getAuthUserId(req);
      const projectId = z.string().uuid().parse(req.params.id);
      const body = z
        .object({
          headlineText: z.string().max(64).optional(),
        })
        .parse(req.body || {});

      const supabase = getSupabaseAdmin();
      const { data: project } = await supabase
        .from('projects')
        .select('id, title, topic, duration_seconds, final_video_storage_path, seo_metadata')
        .eq('id', projectId)
        .eq('user_id', userId)
        .maybeSingle();

      if (!project) {
        res.status(404).json({ error: 'Project not found' });
        return;
      }
      if (!project.final_video_storage_path) {
        res.status(400).json({ error: 'Render the video first before generating thumbnail variations.' });
        return;
      }

      const { data: videoBlob, error: dlErr } = await supabase.storage
        .from('rendered-videos')
        .download(project.final_video_storage_path);
      if (dlErr || !videoBlob) {
        throw new Error('Could not download rendered video for thumbnail generation.');
      }

      tempDir = await fs.mkdtemp(path.join(os.tmpdir(), 'autotube-thumbs-'));
      const localVideo = resolveConfinedPath(tempDir, 'source.mp4');
      await fs.writeFile(localVideo, Buffer.from(await videoBlob.arrayBuffer()));

      const seo = (project.seo_metadata || {}) as { thumbnailHeadline?: string; title?: string };
      const headline =
        body.headlineText?.trim() || seo.thumbnailHeadline || seo.title || project.title || project.topic;

      const generated = await generateThumbnailVariationsFromVideo({
        workDir: tempDir,
        videoPath: localVideo,
        headlineText: headline,
        durationSec: Number(project.duration_seconds || 0) || undefined,
      });

      const ts = Date.now();
      const variations = await Promise.all(
        generated.map(async (v) => {
          const storagePath = `${userId}/${projectId}/studio_${v.styleId}_${ts}.jpg`;
          const bytes = await fs.readFile(v.localPath);
          const { error: upErr } = await uploadToStorageWithAutoBucket({
            bucket: 'thumbnails',
            storagePath,
            data: bytes,
            contentType: 'image/jpeg',
            upsert: true,
          });
          if (upErr) throw new Error(upErr.message);
          const signedUrl = await createSignedStorageUrl('thumbnails', storagePath);
          return {
            styleId: v.styleId,
            label: v.label,
            seekSec: v.seekSec,
            storagePath,
            signedUrl: signedUrl || '',
          };
        })
      );

      res.json({ headlineText: headline, variations });
    } catch (err) {
      res.status(400).json({ error: sanitizeErrorMessage(err) });
    } finally {
      if (tempDir) {
        await fs.rm(tempDir, { recursive: true, force: true }).catch(() => undefined);
      }
    }
  }
);

// Thumbnail Studio: apply one of the generated thumbnail variations to the project
apiRouter.post('/projects/:id/thumbnails/select', async (req: AuthenticatedRequest, res: Response) => {
  try {
    const userId = getAuthUserId(req);
    const projectId = z.string().uuid().parse(req.params.id);
    const body = z
      .object({
        storagePath: z.string().min(5).max(300),
      })
      .parse(req.body || {});

    if (!body.storagePath.startsWith(`${userId}/${projectId}/`)) {
      res.status(403).json({ error: 'Invalid thumbnail storage path for this project.' });
      return;
    }

    const supabase = getSupabaseAdmin();
    const { data: updated, error } = await supabase
      .from('projects')
      .update({ thumbnail_storage_path: body.storagePath })
      .eq('id', projectId)
      .eq('user_id', userId)
      .select('*')
      .single();

    if (error || !updated) throw new Error(error?.message || 'Failed to apply thumbnail');

    res.json({
      project: {
        ...updated,
        thumbnail_signed_url: await createSignedStorageUrl('thumbnails', updated.thumbnail_storage_path),
      },
    });
  } catch (err) {
    res.status(400).json({ error: sanitizeErrorMessage(err) });
  }
});

// Live YouTube Channel Analytics & Recent Videos (real YouTube Data API v3)
apiRouter.get('/youtube/analytics', async (req: AuthenticatedRequest, res: Response) => {
  try {
    const userId = getAuthUserId(req);
    const accountId =
      typeof req.query.accountId === 'string' && req.query.accountId.trim()
        ? z.string().uuid().parse(req.query.accountId.trim())
        : undefined;
    const analytics = await fetchConnectedChannelAnalytics(userId, accountId);
    res.json(analytics);
  } catch (err) {
    res.status(400).json({ error: sanitizeErrorMessage(err) });
  }
});

// Re-render video after user edits voice, subtitle style, script, or custom media links (pauses for review)
apiRouter.post('/projects/:id/rerender', sensitiveRateLimiter, async (req: AuthenticatedRequest, res: Response) => {
  try {
    const userId = getAuthUserId(req);
    const projectId = z.string().uuid().parse(req.params.id);
    const body = z
      .object({
        regenerateVoice: z.boolean().default(true),
        refetchMedia: z.boolean().default(false),
        regenerateScenes: z.boolean().default(false),
        reviewBeforeUpload: z.boolean().default(true),
      })
      .parse(req.body || {});

    const supabase = getSupabaseAdmin();
    const { data: project } = await supabase
      .from('projects')
      .select('*')
      .eq('id', projectId)
      .eq('user_id', userId)
      .maybeSingle();

    if (!project) {
      res.status(404).json({ error: 'Project not found' });
      return;
    }

    await enforceUserJobQuota(userId);

    const completedStages: string[] = ['researching', 'generating_script'];
    if (!body.regenerateScenes) {
      completedStages.push('generating_scenes');
    }
    if (!body.refetchMedia && !body.regenerateScenes) {
      completedStages.push('searching_media', 'downloading_media');
    } else {
      // Clear cached media_assets so fresh open-source/custom media is fetched cleanly
      await supabase
        .from('media_assets')
        .delete()
        .eq('project_id', projectId)
        .eq('user_id', userId);
    }
    if (!body.regenerateVoice && !body.regenerateScenes && project.narration_audio_path) {
      completedStages.push('generating_voice');
    }

    const existingUpload = (project.upload_config || {}) as Record<string, unknown>;
    await supabase
      .from('projects')
      .update({
        auto_produce: true,
        status: 'queued',
        upload_config: {
          ...existingUpload,
          review_before_upload: body.reviewBeforeUpload,
        },
      })
      .eq('id', projectId)
      .eq('user_id', userId);

    const { data: job, error } = await supabase
      .from('video_jobs')
      .insert({
        user_id: userId,
        project_id: projectId,
        job_type: 'render_only',
        status: 'queued',
        current_stage: 'queued',
        progress: 25,
        completed_stages: completedStages,
        status_message: 'Re-rendering video with your updated voice, subtitles & media',
        idempotency_key: `rerender-${projectId}-${crypto.randomUUID()}`,
      })
      .select('*')
      .single();

    if (error) throw new Error(error.message);
    res.status(201).json({ job });
  } catch (err) {
    res.status(400).json({ error: sanitizeErrorMessage(err) });
  }
});

// Approve rendered video & push directly to YouTube (skips re-rendering!)
apiRouter.post('/projects/:id/publish', sensitiveRateLimiter, async (req: AuthenticatedRequest, res: Response) => {
  try {
    const userId = getAuthUserId(req);
    const projectId = z.string().uuid().parse(req.params.id);
    const body = z
      .object({
        title: z.string().min(1).max(100).optional(),
        description: z.string().max(5000).optional(),
        tags: z.array(z.string().max(60)).max(30).optional(),
        privacyStatus: z.enum(['private', 'unlisted', 'public']).default('private'),
        scheduledPublishTime: z.string().nullable().optional(),
        youtubeAccountId: z.string().uuid().nullable().optional(),
      })
      .parse(req.body || {});

    const supabase = getSupabaseAdmin();
    const { data: project } = await supabase
      .from('projects')
      .select('*')
      .eq('id', projectId)
      .eq('user_id', userId)
      .maybeSingle();

    if (!project) {
      res.status(404).json({ error: 'Project not found' });
      return;
    }
    if (!project.final_video_storage_path) {
      res.status(400).json({
        error: 'Video file is not rendered yet. Wait for rendering to finish or tap Re-Render.',
      });
      return;
    }

    await enforceUserJobQuota(userId);

    const existingUpload = (project.upload_config || {}) as Record<string, unknown>;
    const existingSeo = (project.seo_metadata || {}) as Record<string, unknown>;

    await supabase
      .from('projects')
      .update({
        title: body.title?.trim() || project.title,
        status: 'uploading',
        seo_metadata: {
          ...existingSeo,
          title: body.title?.trim() || existingSeo.title || project.title,
          description: body.description ?? existingSeo.description ?? '',
          tags: body.tags ?? existingSeo.tags ?? [],
        },
        upload_config: {
          ...existingUpload,
          auto_upload: true,
          review_before_upload: false,
          privacy_status: body.scheduledPublishTime ? 'private' : body.privacyStatus,
          scheduled_publish_time: body.scheduledPublishTime || null,
          youtube_account_id: body.youtubeAccountId ?? existingUpload.youtube_account_id ?? null,
        },
      })
      .eq('id', projectId)
      .eq('user_id', userId);

    // Mark any paused awaiting_approval job as superseded so queue stays tidy
    await supabase
      .from('video_jobs')
      .update({
        status: 'cancelled',
        status_message: 'Approved — handed off to YouTube upload job',
        locked_by: null,
      })
      .eq('project_id', projectId)
      .eq('user_id', userId)
      .eq('status', 'awaiting_approval');

    const { data: job, error } = await supabase
      .from('video_jobs')
      .insert({
        user_id: userId,
        project_id: projectId,
        job_type: 'upload_only',
        status: 'queued',
        current_stage: 'uploading',
        progress: 94,
        completed_stages: [
          'researching',
          'generating_script',
          'generating_scenes',
          'searching_media',
          'downloading_media',
          'generating_voice',
          'preparing_timeline',
          'rendering',
          'generating_metadata',
          'generating_thumbnail',
          'quality_check',
        ],
        status_message: 'Approved by user — pushing video to YouTube',
        idempotency_key: `publish-${projectId}-${crypto.randomUUID()}`,
      })
      .select('*')
      .single();

    if (error) throw new Error(error.message);
    res.status(201).json({ job });
  } catch (err) {
    res.status(400).json({ error: sanitizeErrorMessage(err) });
  }
});

apiRouter.delete('/projects/:id', async (req: AuthenticatedRequest, res: Response) => {
  try {
    const userId = getAuthUserId(req);
    const projectId = z.string().uuid().parse(req.params.id);
    const supabase = getSupabaseAdmin();

    const [{ data: proj }, { data: assets }] = await Promise.all([
      supabase
        .from('projects')
        .select('narration_audio_path, subtitle_srt_path, thumbnail_storage_path, final_video_storage_path')
        .eq('id', projectId)
        .eq('user_id', userId)
        .maybeSingle(),
      supabase
        .from('media_assets')
        .select('storage_path')
        .eq('project_id', projectId)
        .eq('user_id', userId)
        .not('storage_path', 'is', null),
    ]);

    const sourcePaths = (assets || []).map((a) => a.storage_path as string).filter(Boolean);
    if (sourcePaths.length > 0) {
      await supabase.storage.from('source-media').remove(sourcePaths).catch(() => undefined);
    }
    if (proj?.narration_audio_path) {
      await supabase.storage.from('voice-audio').remove([proj.narration_audio_path]).catch(() => undefined);
    }
    if (proj?.final_video_storage_path) {
      await supabase.storage.from('rendered-videos').remove([proj.final_video_storage_path]).catch(() => undefined);
    }
    if (proj?.subtitle_srt_path) {
      await supabase.storage.from('subtitles').remove([proj.subtitle_srt_path]).catch(() => undefined);
    }
    if (proj?.thumbnail_storage_path) {
      await supabase.storage.from('thumbnails').remove([proj.thumbnail_storage_path]).catch(() => undefined);
    }

    const { error } = await supabase
      .from('projects')
      .delete()
      .eq('id', projectId)
      .eq('user_id', userId);
    if (error) throw new Error(error.message);
    res.json({ deleted: true, id: projectId });
  } catch (err) {
    res.status(400).json({ error: sanitizeErrorMessage(err) });
  }
});

// ============================================================================
// JOBS (Create, List, Detail, Retry without repeating done stages, Cancel)
// ============================================================================
apiRouter.post('/jobs/create', sensitiveRateLimiter, async (req: AuthenticatedRequest, res: Response) => {
  try {
    const userId = getAuthUserId(req);
    const body = z
      .object({
        projectId: z.string().uuid(),
        jobType: z
          .enum(['full_pipeline', 'script_only', 'render_only', 'upload_only'])
          .default('full_pipeline'),
        idempotencyKey: z.string().min(8).max(128).optional(),
      })
      .parse(req.body);

    const supabase = getSupabaseAdmin();
    const { data: project } = await supabase
      .from('projects')
      .select('id')
      .eq('id', body.projectId)
      .eq('user_id', userId)
      .maybeSingle();

    if (!project) {
      res.status(404).json({ error: 'Project not found' });
      return;
    }

    await enforceUserJobQuota(userId);

    const key = body.idempotencyKey || `job-${body.projectId}-${Date.now()}`;
    const { data: job, error } = await supabase
      .from('video_jobs')
      .upsert(
        {
          user_id: userId,
          project_id: body.projectId,
          job_type: body.jobType,
          status: 'queued',
          current_stage: 'queued',
          progress: 0,
          status_message: 'Queued for background worker',
          idempotency_key: key,
        },
        { onConflict: 'idempotency_key' }
      )
      .select('*')
      .single();

    if (error) throw new Error(error.message);
    res.status(201).json({ job });
  } catch (err) {
    res.status(400).json({ error: sanitizeErrorMessage(err) });
  }
});

apiRouter.get('/jobs', async (req: AuthenticatedRequest, res: Response) => {
  try {
    const userId = getAuthUserId(req);
    const supabase = getSupabaseAdmin();
    const { data, error } = await supabase
      .from('video_jobs')
      .select('*, projects(title, topic, niche, format, duration_seconds, thumbnail_storage_path)')
      .eq('user_id', userId)
      .order('created_at', { ascending: false })
      .limit(50);

    if (error) throw new Error(error.message);
    res.json({ jobs: data || [] });
  } catch (err) {
    res.status(500).json({ error: sanitizeErrorMessage(err) });
  }
});

apiRouter.get('/jobs/:id', async (req: AuthenticatedRequest, res: Response) => {
  try {
    const userId = getAuthUserId(req);
    const jobId = z.string().uuid().parse(req.params.id);
    const supabase = getSupabaseAdmin();
    const { data: job, error } = await supabase
      .from('video_jobs')
      .select('*, projects(*)')
      .eq('id', jobId)
      .eq('user_id', userId)
      .maybeSingle();

    if (error) throw new Error(error.message);
    if (!job) {
      res.status(404).json({ error: 'Job not found' });
      return;
    }
    res.json({ job });
  } catch (err) {
    res.status(400).json({ error: sanitizeErrorMessage(err) });
  }
});

apiRouter.post('/jobs/:id/retry', async (req: AuthenticatedRequest, res: Response) => {
  try {
    const userId = getAuthUserId(req);
    const jobId = z.string().uuid().parse(req.params.id);
    const supabase = getSupabaseAdmin();

    // Preserves `completed_stages` so previously finished stages are NOT repeated unnecessarily
    const { data: job, error } = await supabase
      .from('video_jobs')
      .update({
        status: 'queued',
        status_message: 'Manual retry requested — resuming from last incomplete stage',
        next_retry_at: null,
        locked_by: null,
        error_message: null,
      })
      .eq('id', jobId)
      .eq('user_id', userId)
      .select('*')
      .single();

    if (error || !job) {
      res.status(404).json({ error: 'Job not found or cannot be retried' });
      return;
    }
    res.json({ job });
  } catch (err) {
    res.status(400).json({ error: sanitizeErrorMessage(err) });
  }
});

apiRouter.post('/jobs/:id/cancel', async (req: AuthenticatedRequest, res: Response) => {
  try {
    const userId = getAuthUserId(req);
    const jobId = z.string().uuid().parse(req.params.id);
    const supabase = getSupabaseAdmin();

    const { data: job, error } = await supabase
      .from('video_jobs')
      .update({
        status: 'cancelled',
        current_stage: 'cancelled',
        status_message: 'Cancelled by user',
        locked_by: null,
      })
      .eq('id', jobId)
      .eq('user_id', userId)
      .select('*')
      .single();

    if (error || !job) {
      res.status(404).json({ error: 'Job not found' });
      return;
    }
    res.json({ job });
  } catch (err) {
    res.status(400).json({ error: sanitizeErrorMessage(err) });
  }
});

// ============================================================================
// AUTOMATION & AUTOPILOT SCHEDULER SETTINGS
// ============================================================================
apiRouter.get('/automation/settings', async (req: AuthenticatedRequest, res: Response) => {
  try {
    const userId = getAuthUserId(req);
    const supabase = getSupabaseAdmin();
    const { data, error } = await supabase
      .from('schedules')
      .select('*')
      .eq('user_id', userId)
      .maybeSingle();
    if (error) throw new Error(error.message);
    res.json({ schedule: data });
  } catch (err) {
    res.status(500).json({ error: sanitizeErrorMessage(err) });
  }
});

apiRouter.put('/automation/settings', async (req: AuthenticatedRequest, res: Response) => {
  try {
    const userId = getAuthUserId(req);
    const body = z
      .object({
        enabled: z.boolean().optional(),
        niche: z.string().min(2).max(60).default('Facts'),
        language: z.string().min(2).max(16).default('en'),
        audienceCountry: z.string().min(2).max(16).default('US'),
        videoFormat: z.enum(['9:16', '16:9', '1:1']).default('9:16'),
        durationSeconds: z.number().int().min(15).max(1800).default(60),
        videosPerDay: z.number().int().min(1).max(10).default(1),
        publishingTimes: z.array(z.string().regex(/^\d{2}:\d{2}$/)).min(1).default(['14:00']),
        daysOfWeek: z.array(z.string()).min(1).default(['mon', 'tue', 'wed', 'thu', 'fri', 'sat', 'sun']),
        timezone: z.string().min(2).max(64).default('UTC'),
        preferences: z.record(z.string(), z.unknown()).default({}),
      })
      .parse(req.body);

    const now = new Date();
    const rawPrefs = { ...(body.preferences || {}) };
    const channelSchedules = extractChannelSchedules(rawPrefs).map((cs) => ({
      ...cs,
      nextRunAt: cs.enabled
        ? computeNextScheduledSlotIso({
            publishingTimes: cs.publishingTimes?.length ? cs.publishingTimes : body.publishingTimes,
            daysOfWeek: cs.daysOfWeek?.length ? cs.daysOfWeek : body.daysOfWeek,
            timezone: cs.timezone || body.timezone,
            now,
          })
        : null,
    }));

    if (channelSchedules.length > 0) {
      rawPrefs.channel_schedules = channelSchedules;
    }

    const fallbackNextRun = computeNextScheduledSlotIso({
      publishingTimes: body.publishingTimes,
      daysOfWeek: body.daysOfWeek,
      timezone: body.timezone,
      now,
    });
    const nextRun =
      channelSchedules.length > 0
        ? resolveEarliestNextRunIso(channelSchedules, fallbackNextRun)
        : fallbackNextRun;

    const supabase = getSupabaseAdmin();
    const { data, error } = await supabase
      .from('schedules')
      .upsert(
        {
          user_id: userId,
          enabled: body.enabled ?? false,
          niche: body.niche,
          language: body.language,
          audience_country: body.audienceCountry,
          video_format: body.videoFormat,
          duration_seconds: body.durationSeconds,
          videos_per_day: body.videosPerDay,
          publishing_times: body.publishingTimes,
          days_of_week: body.daysOfWeek,
          timezone: body.timezone,
          preferences: rawPrefs,
          next_run_at: nextRun,
        },
        { onConflict: 'user_id' }
      )
      .select('*')
      .single();

    if (error) throw new Error(error.message);
    res.json({ schedule: data });
  } catch (err) {
    res.status(400).json({ error: sanitizeErrorMessage(err) });
  }
});

apiRouter.post('/automation/start', async (req: AuthenticatedRequest, res: Response) => {
  try {
    const userId = getAuthUserId(req);
    const supabase = getSupabaseAdmin();
    const now = new Date();

    const { data: existing } = await supabase
      .from('schedules')
      .select('*')
      .eq('user_id', userId)
      .maybeSingle();

    const pubTimes =
      Array.isArray(existing?.publishing_times) && existing.publishing_times.length > 0
        ? (existing.publishing_times as string[])
        : ['18:00'];
    const days =
      Array.isArray(existing?.days_of_week) && existing.days_of_week.length > 0
        ? (existing.days_of_week as string[])
        : ['mon', 'tue', 'wed', 'thu', 'fri', 'sat', 'sun'];
    const tz = typeof existing?.timezone === 'string' && existing.timezone ? existing.timezone : 'Asia/Kolkata';

    const existingPrefs = ((existing?.preferences || {}) as Record<string, unknown>);
    const channelSchedules = extractChannelSchedules(existingPrefs).map((cs) => ({
      ...cs,
      nextRunAt: cs.enabled
        ? computeNextScheduledSlotIso({
            publishingTimes: cs.publishingTimes?.length ? cs.publishingTimes : pubTimes,
            daysOfWeek: cs.daysOfWeek?.length ? cs.daysOfWeek : days,
            timezone: cs.timezone || tz,
            now,
          })
        : null,
    }));

    const fallbackNextRun = computeNextScheduledSlotIso({
      publishingTimes: pubTimes,
      daysOfWeek: days,
      timezone: tz,
      now,
    });
    const nextRun =
      channelSchedules.length > 0
        ? resolveEarliestNextRunIso(channelSchedules, fallbackNextRun)
        : fallbackNextRun;

    const updatedPrefs =
      channelSchedules.length > 0
        ? { ...existingPrefs, channel_schedules: channelSchedules }
        : existingPrefs;

    const { data, error } = await supabase
      .from('schedules')
      .upsert(
        {
          user_id: userId,
          enabled: true,
          timezone: tz,
          publishing_times: pubTimes,
          days_of_week: days,
          preferences: updatedPrefs,
          next_run_at: nextRun,
        },
        { onConflict: 'user_id' }
      )
      .select('*')
      .single();
    if (error) throw new Error(error.message);
    res.json({ schedule: data });
  } catch (err) {
    res.status(500).json({ error: sanitizeErrorMessage(err) });
  }
});

apiRouter.post('/automation/pause', async (req: AuthenticatedRequest, res: Response) => {
  try {
    const userId = getAuthUserId(req);
    const supabase = getSupabaseAdmin();
    const { data, error } = await supabase
      .from('schedules')
      .upsert({ user_id: userId, enabled: false }, { onConflict: 'user_id' })
      .select('*')
      .single();
    if (error) throw new Error(error.message);
    res.json({ schedule: data });
  } catch (err) {
    res.status(500).json({ error: sanitizeErrorMessage(err) });
  }
});

// ============================================================================
// UPLOADS & NOTIFICATIONS
// ============================================================================
apiRouter.get('/uploads', async (req: AuthenticatedRequest, res: Response) => {
  try {
    const userId = getAuthUserId(req);
    const supabase = getSupabaseAdmin();
    const { data, error } = await supabase
      .from('uploads')
      .select('*, projects(title, format)')
      .eq('user_id', userId)
      .order('created_at', { ascending: false })
      .limit(40);
    if (error) throw new Error(error.message);
    res.json({ uploads: data || [] });
  } catch (err) {
    res.status(500).json({ error: sanitizeErrorMessage(err) });
  }
});

apiRouter.get('/uploads/:id', async (req: AuthenticatedRequest, res: Response) => {
  try {
    const userId = getAuthUserId(req);
    const id = z.string().uuid().parse(req.params.id);
    const supabase = getSupabaseAdmin();
    const { data, error } = await supabase
      .from('uploads')
      .select('*')
      .eq('id', id)
      .eq('user_id', userId)
      .maybeSingle();
    if (error) throw new Error(error.message);
    if (!data) {
      res.status(404).json({ error: 'Upload record not found' });
      return;
    }
    res.json({ upload: data });
  } catch (err) {
    res.status(400).json({ error: sanitizeErrorMessage(err) });
  }
});

apiRouter.get('/notifications', async (req: AuthenticatedRequest, res: Response) => {
  try {
    const userId = getAuthUserId(req);
    const supabase = getSupabaseAdmin();
    const { data, error } = await supabase
      .from('user_notifications')
      .select('*')
      .eq('user_id', userId)
      .order('created_at', { ascending: false })
      .limit(30);
    if (error) throw new Error(error.message);
    res.json({ notifications: data || [] });
  } catch (err) {
    res.status(500).json({ error: sanitizeErrorMessage(err) });
  }
});

// =========================================================================
// AI Script Studio (Conversational Script Writer with Persistent Project Memory)
// =========================================================================
apiRouter.get('/script-studio/sessions', async (req: AuthenticatedRequest, res: Response) => {
  try {
    const userId = getAuthUserId(req);
    const sessions = await listUserScriptStudioSessions(userId);
    res.json({ sessions });
  } catch (err) {
    res.status(500).json({ error: sanitizeErrorMessage(err) });
  }
});

apiRouter.post('/script-studio/sessions', async (req: AuthenticatedRequest, res: Response) => {
  try {
    const userId = getAuthUserId(req);
    const body = z
      .object({
        title: z.string().max(100).optional(),
        niche: z.string().max(60).optional(),
        language: z.string().max(24).optional(),
        preferredProvider: z.enum(['auto', 'groq', 'gemini']).default('auto'),
        durationSeconds: z.number().int().min(15).max(1800).default(60),
        initialScript: z.string().max(20000).optional(),
        characterBible: z.string().max(600).optional(),
        referenceStyleScript: z.string().max(4000).optional(),
        factCheckEnabled: z.boolean().default(true),
        voiceCast: voiceCastConfigSchema.nullable().optional(),
      })
      .parse(req.body || {});
    const session = await createUserScriptStudioSession(userId, body);
    res.status(201).json({ session });
  } catch (err) {
    res.status(400).json({ error: sanitizeErrorMessage(err) });
  }
});

apiRouter.put('/script-studio/sessions/:id', async (req: AuthenticatedRequest, res: Response) => {
  try {
    const userId = getAuthUserId(req);
    const sessionId = z.string().min(4).max(80).parse(req.params.id);
    const body = z
      .object({
        title: z.string().max(100).optional(),
        niche: z.string().max(60).optional(),
        language: z.string().max(24).optional(),
        preferredProvider: z.enum(['auto', 'groq', 'gemini']).optional(),
        durationSeconds: z.number().int().min(15).max(1800).optional(),
        currentScript: z.string().max(20000).optional(),
        characterBible: z.string().max(600).optional(),
        referenceStyleScript: z.string().max(4000).optional(),
        factCheckEnabled: z.boolean().optional(),
        voiceCast: voiceCastConfigSchema.nullable().optional(),
      })
      .parse(req.body || {});
    const session = await updateUserScriptStudioSession(userId, sessionId, body);
    res.json({ session });
  } catch (err) {
    res.status(400).json({ error: sanitizeErrorMessage(err) });
  }
});

apiRouter.delete('/script-studio/sessions/:id', async (req: AuthenticatedRequest, res: Response) => {
  try {
    const userId = getAuthUserId(req);
    const sessionId = z.string().min(4).max(80).parse(req.params.id);
    await deleteUserScriptStudioSession(userId, sessionId);
    res.json({ status: 'deleted' });
  } catch (err) {
    res.status(400).json({ error: sanitizeErrorMessage(err) });
  }
});

apiRouter.post(
  '/script-studio/sessions/:id/messages',
  sensitiveRateLimiter,
  async (req: AuthenticatedRequest, res: Response) => {
    try {
      const userId = getAuthUserId(req);
      const sessionId = z.string().min(4).max(80).parse(req.params.id);
      const body = z
        .object({
          message: z.string().min(1).max(4000),
          preferredProvider: z.enum(['auto', 'groq', 'gemini']).optional(),
          language: z.string().max(24).optional(),
          niche: z.string().max(60).optional(),
          durationSeconds: z.number().int().min(15).max(1800).optional(),
          factCheck: z.boolean().optional(),
          referenceStyleScript: z.string().max(4000).optional(),
        })
        .parse(req.body || {});

      const result = await sendUserScriptStudioMessage(userId, sessionId, body);
      res.json(result);
    } catch (err) {
      res.status(400).json({ error: sanitizeErrorMessage(err) });
    }
  }
);

apiRouter.post(
  '/script-studio/sessions/:id/analyze',
  sensitiveRateLimiter,
  async (req: AuthenticatedRequest, res: Response) => {
    try {
      const userId = getAuthUserId(req);
      const sessionId = z.string().min(4).max(80).parse(req.params.id);
      const body = z
        .object({
          scriptOverride: z.string().max(20000).optional(),
          preferredProvider: z.enum(['auto', 'groq', 'gemini']).optional(),
        })
        .parse(req.body || {});

      const result = await analyzeUserScriptStudioSession(userId, sessionId, body);
      res.json(result);
    } catch (err) {
      res.status(400).json({ error: sanitizeErrorMessage(err) });
    }
  }
);

apiRouter.post(
  '/script-studio/preview-audio',
  sensitiveRateLimiter,
  async (req: AuthenticatedRequest, res: Response) => {
    try {
      const userId = getAuthUserId(req);
      const body = z
        .object({
          script: z.string().min(1).max(20000),
          provider: z.enum(['gemini_tts', 'elevenlabs']).default('gemini_tts'),
          voiceId: z.string().min(1).max(64).default('Charon'),
          language: z.string().min(2).max(16).default('hi'),
          speed: z.number().min(0.75).max(1.4).default(1.0),
          voiceMood: z
            .enum(['auto', 'energetic', 'emotional', 'suspense', 'spiritual', 'cinematic', 'casual'])
            .default('auto'),
          voiceFx: z
            .enum(['studio_clean', 'warm_podcast', 'spiritual_echo', 'cinematic_deep', 'horror_eerie', 'raw'])
            .default('studio_clean'),
          voiceCast: voiceCastConfigSchema.nullable().optional(),
        })
        .parse(req.body || {});

      const preview = await synthesizeScriptDraftAudioPreview({
        userId,
        script: body.script,
        preferredProvider: body.provider,
        voiceId: body.voiceId,
        language: body.language,
        speed: body.speed,
        voiceMood: body.voiceMood,
        voiceFx: body.voiceFx,
        voiceCast: normalizeVoiceCastConfig(body.voiceCast),
      });

      res.json(preview);
    } catch (err) {
      res.status(400).json({ error: sanitizeErrorMessage(err) });
    }
  }
);

// ============================================================================
// RELIABLE MP4 VIDEO DOWNLOAD (FRESH SIGNED URL + DIRECT AUTHENTICATED STREAM)
// ============================================================================
function buildSafeMp4FileName(title: string | null | undefined): string {
  const base = (title || 'Yashora_Video')
    .replace(/[^a-zA-Z0-9 _-]/g, '')
    .trim()
    .replace(/\s+/g, '_')
    .slice(0, 48);
  return `${base || 'Yashora_Video'}.mp4`;
}

apiRouter.get('/projects/:id/download-url', async (req: AuthenticatedRequest, res: Response) => {
  try {
    const userId = getAuthUserId(req);
    const projectId = z.string().uuid().parse(req.params.id);
    const supabase = getSupabaseAdmin();

    const { data: project, error } = await supabase
      .from('projects')
      .select('id, title, final_video_storage_path')
      .eq('id', projectId)
      .eq('user_id', userId)
      .maybeSingle();

    if (error) throw new Error(error.message);
    if (!project) {
      res.status(404).json({ error: 'Project not found' });
      return;
    }
    if (!project.final_video_storage_path) {
      res.status(404).json({
        error: 'Rendered MP4 is not available in cloud storage. Tap Re-Render Video to generate a fresh MP4.',
      });
      return;
    }

    const fileName = buildSafeMp4FileName(project.title);
    const signedUrl = await createSignedStorageUrl(
      'rendered-videos',
      project.final_video_storage_path,
      21600,
      fileName
    );
    if (!signedUrl) {
      res.status(404).json({
        error: 'Could not create a download link for this video. Please tap Re-Render Video.',
      });
      return;
    }

    res.json({
      downloadUrl: signedUrl,
      streamPath: `/api/projects/${projectId}/download`,
      fileName,
      expiresInSeconds: 21600,
    });
  } catch (err) {
    res.status(400).json({ error: sanitizeErrorMessage(err) });
  }
});

apiRouter.get('/projects/:id/download', async (req: AuthenticatedRequest, res: Response) => {
  try {
    const userId = getAuthUserId(req);
    const projectId = z.string().uuid().parse(req.params.id);
    const supabase = getSupabaseAdmin();

    const { data: project, error } = await supabase
      .from('projects')
      .select('id, title, final_video_storage_path')
      .eq('id', projectId)
      .eq('user_id', userId)
      .maybeSingle();

    if (error) throw new Error(error.message);
    if (!project) {
      res.status(404).json({ error: 'Project not found' });
      return;
    }
    if (!project.final_video_storage_path) {
      res.status(404).json({
        error: 'Rendered MP4 is not available in cloud storage. Tap Re-Render Video first.',
      });
      return;
    }

    const { data: blob, error: dlErr } = await supabase.storage
      .from('rendered-videos')
      .download(project.final_video_storage_path);
    if (dlErr || !blob) {
      res.status(404).json({
        error: 'Video file could not be fetched from storage. Tap Re-Render Video to regenerate it.',
      });
      return;
    }

    const fileName = buildSafeMp4FileName(project.title);
    const buffer = Buffer.from(await blob.arrayBuffer());
    res.setHeader('Content-Type', 'video/mp4');
    res.setHeader('Content-Disposition', `attachment; filename="${fileName}"`);
    res.setHeader('Content-Length', String(buffer.length));
    res.setHeader('Cache-Control', 'private, no-store');
    res.status(200).send(buffer);
  } catch (err) {
    res.status(400).json({ error: sanitizeErrorMessage(err) });
  }
});

// ============================================================================
// CUSTOM BACKGROUND MUSIC (MP3 / WAV / M4A) LIBRARY
// ============================================================================
apiRouter.get('/music', async (req: AuthenticatedRequest, res: Response) => {
  try {
    const userId = getAuthUserId(req);
    const tracks = await listUserCustomBgmTracks(userId);
    res.json({ tracks });
  } catch (err) {
    res.status(500).json({ error: sanitizeErrorMessage(err) });
  }
});

apiRouter.post('/music/upload', sensitiveRateLimiter, async (req: AuthenticatedRequest, res: Response) => {
  try {
    const userId = getAuthUserId(req);
    const body = z
      .object({
        name: z.string().min(1).max(80),
        audioBase64: z.string().min(64).max(12_000_000),
        mimeType: z.string().max(64).optional(),
        fileName: z.string().max(120).optional(),
      })
      .parse(req.body || {});

    const track = await uploadUserCustomBgmTrack(userId, body);
    res.status(201).json({ track });
  } catch (err) {
    res.status(400).json({ error: sanitizeErrorMessage(err) });
  }
});

apiRouter.delete('/music/:id', async (req: AuthenticatedRequest, res: Response) => {
  try {
    const userId = getAuthUserId(req);
    const trackId = z.string().uuid().parse(req.params.id);
    await deleteUserCustomBgmTrack(userId, trackId);
    res.json({ deleted: true, id: trackId });
  } catch (err) {
    res.status(400).json({ error: sanitizeErrorMessage(err) });
  }
});

async function enforceUserJobQuota(userId: string): Promise<void> {
  const supabase = getSupabaseAdmin();
  const monthStart = new Date();
  monthStart.setUTCDate(1);
  monthStart.setUTCHours(0, 0, 0, 0);

  const [profileRes, activeRes, monthlyRes] = await Promise.all([
    supabase
      .from('profiles')
      .select('max_concurrent_jobs, monthly_video_quota')
      .eq('user_id', userId)
      .maybeSingle(),
    supabase
      .from('video_jobs')
      .select('id', { count: 'exact', head: true })
      .eq('user_id', userId)
      .not('status', 'in', '("published","scheduled","failed","cancelled","awaiting_approval")'),
    supabase
      .from('video_jobs')
      .select('id', { count: 'exact', head: true })
      .eq('user_id', userId)
      .gte('created_at', monthStart.toISOString()),
  ]);

  const maxConcurrent = Number(profileRes.data?.max_concurrent_jobs ?? 2);
  const monthlyQuota = Number(profileRes.data?.monthly_video_quota ?? 100);
  const activeCount = activeRes.count || 0;
  const monthlyCount = monthlyRes.count || 0;

  if (activeCount >= maxConcurrent) {
    throw new Error(
      `Concurrent job limit reached (${activeCount}/${maxConcurrent} active). Wait for an active render to finish before starting another.`
    );
  }
  if (monthlyQuota > 0 && monthlyCount >= monthlyQuota) {
    throw new Error(
      `Monthly video quota reached (${monthlyCount}/${monthlyQuota} this month).`
    );
  }
}
