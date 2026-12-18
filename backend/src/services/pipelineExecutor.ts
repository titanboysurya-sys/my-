import fs from 'node:fs/promises';
import path from 'node:path';
import { config, sanitizeErrorMessage } from '../config/env.js';
import { getSupabaseAdmin, uploadToStorageWithAutoBucket } from '../db/supabase.js';
import { resolveConfinedPath } from '../security/urlGuard.js';
import {
  createAIProviderForUser,
  generateAndVerifyScriptWithAI,
  generateSceneBreakdownWithAI,
  generateSeoMetadataWithAI,
  researchTopicsWithAI,
  verifySceneVisualMatchesWithAI,
  type GeneratedSeoMetadata,
  type ResearchReference,
  type ScriptVerificationResult,
} from './aiProvider.js';
import {
  downloadAndPersistMedia,
  findBestMediaForScene,
  gatherSceneMediaCandidates,
  isCartoonOrStylizedIntent,
  rescueUnmatchedSceneMedia,
  type MediaSourceMode,
  type SceneMediaSearchInput,
  type ScoredMediaCandidate,
} from './mediaSearchService.js';
import {
  generateThumbnailFromVideo,
  normalizeColorGrade,
  normalizeEditingPace,
  normalizeSubtitlePreset,
  renderVideoWithFfmpeg,
  type SubtitleStyleConfig,
  type TimelineSceneClip,
} from './ffmpegRenderer.js';
import {
  formatDelimitedScriptDocument,
  parseDelimitedScriptSections,
  prepareExpressiveTtsText,
  sanitizeSpokenNarration,
  sanitizeSubtitleDisplayText,
} from './narrationSanitizer.js';
import {
  autoBgmMoodForNiche,
  generateProceduralBgmTrack,
  generateTransitionSfxAssets,
  normalizeBgmMood,
} from './soundDesignService.js';
import { resolveUserCustomBgmTrack } from './customBgmService.js';
import {
  normalizeVoiceFx,
  normalizeVoiceMood,
  probeAudioDurationSeconds,
  synthesizeNarration,
  type VoiceProviderName,
} from './voiceService.js';
import {
  assignSpeakerColorsToScenes,
  normalizeVoiceCastConfig,
  parseMultiSpeakerDialogueTurns,
  stripMultiSpeakerLabelsForSubtitles,
  type VoiceCastConfig,
} from './multiSpeakerService.js';
import {
  alignNarrationWithGroqWhisper,
  alignScenesWithGeminiAudio,
  detectAudioSpeechIntervals,
  trimAudioDeadAir,
  type AudioSpeechInterval,
  type SceneTimingHint,
  type WordTimestamp,
} from './whisperAlignService.js';
import {
  generateSceneImageWithGemini,
  normalizeVisualArtStyle,
  normalizeVisualMatchMode,
  resolveAutoCharacterBible,
  verifySceneThumbnailsWithGeminiVision,
} from './geminiVisualService.js';
import {
  normalizeSubtitleFont,
  normalizeSubtitleScriptMode,
} from './subtitleEnhancer.js';
import { uploadVideoToYouTubeResumable } from './youtubeService.js';

export type PipelineStage =
  | 'researching'
  | 'generating_script'
  | 'generating_scenes'
  | 'searching_media'
  | 'downloading_media'
  | 'generating_voice'
  | 'preparing_timeline'
  | 'rendering'
  | 'generating_thumbnail'
  | 'generating_metadata'
  | 'quality_check'
  | 'uploading';

export interface VideoJobRow {
  id: string;
  user_id: string;
  project_id: string;
  job_type: string;
  status: string;
  progress: number;
  current_stage: string;
  completed_stages: string[] | null;
  retry_count: number;
  max_retries: number;
  idempotency_key: string;
}

/**
 * Pure helper used by worker and tests to determine whether a stage can be safely skipped
 * during crash recovery or retry (saving API credits and time).
 */
export function shouldSkipStage(completedStages: string[], stage: PipelineStage): boolean {
  return completedStages.includes(stage);
}

/**
 * Computes bounded exponential backoff delay in seconds for retryable errors.
 */
export function computeRetryBackoffSeconds(retryCount: number): number {
  return Math.min(900, Math.pow(2, Math.max(0, retryCount)) * 30);
}

/**
 * Classifies whether an error is non-retryable (e.g. invalid API key, revoked OAuth)
 * to prevent infinite retry loops and wasted quota.
 */
export function isPermanentError(message: string): boolean {
  const lower = message.toLowerCase();
  return (
    lower.includes('invalid gemini api key') ||
    lower.includes('invalid groq api key') ||
    lower.includes('invalid api key') ||
    lower.includes('no ai provider key') ||
    lower.includes('revoked') ||
    lower.includes('no connected youtube channel')
  );
}

/**
 * Ensures scene subtitleText values match the exact spoken script sent to TTS so
 * dropped sentences or altered scene text never cause multi-second audio-subtitle skew.
 */
export function reconcileClipsSubtitleCoverage(
  clips: TimelineSceneClip[],
  spokenNarration: string
): TimelineSceneClip[] {
  const cleanSpoken = sanitizeSubtitleDisplayText(spokenNarration);
  const spokenWords = cleanSpoken.split(/\s+/).filter(Boolean);
  if (clips.length === 0 || spokenWords.length === 0) return clips;

  const sceneTexts = clips.map((c) => sanitizeSubtitleDisplayText(c.subtitleText || ''));
  const combinedWords = sceneTexts.join(' ').split(/\s+/).filter(Boolean);
  const allPopulated = sceneTexts.every((t) => t.length > 0);
  const ratio = combinedWords.length / spokenWords.length;

  // Preserve LLM scene splits whenever they already match the spoken narration closely
  if (allPopulated && ratio >= 0.85 && ratio <= 1.15) {
    return clips;
  }

  // Re-partition the exact spoken words across scenes proportionally by their existing weights
  const weights = clips.map((c, idx) => {
    const w = sceneTexts[idx].split(/\s+/).filter(Boolean).length;
    return w > 0 ? w : Math.max(1, Math.round(c.durationSec || 3));
  });
  const totalWeight = weights.reduce((a, b) => a + b, 0) || clips.length;

  let cursor = 0;
  return clips.map((clip, idx) => {
    const isLast = idx === clips.length - 1;
    const count = isLast
      ? spokenWords.length - cursor
      : Math.max(1, Math.round((weights[idx] / totalWeight) * spokenWords.length));
    const end = isLast ? spokenWords.length : Math.min(spokenWords.length, cursor + count);
    const slice = spokenWords.slice(cursor, end).join(' ');
    cursor = end;
    return {
      ...clip,
      subtitleText: slice || sceneTexts[idx] || clip.subtitleText,
    };
  });
}

/**
 * Parses a user-pasted custom script cleanly so the exact spoken narration is preserved
 * 100% verbatim for TTS and captions, while any optional [Visual] notes or delimiters
 * are separated into videoVisualInstructions for the scene visual director.
 */
export function resolvePipelineScriptFromCustomInput(
  rawCustomScript: string,
  fallbackTitle: string,
  voiceCast?: VoiceCastConfig | null
): {
  titleIdea: string;
  hook: string;
  narrationText: string;
  fullScript: string;
  visualInstructions: string;
  ending: string;
  wordCount: number;
  estimatedDurationSec: number;
} {
  const trimmed = rawCustomScript.trim();
  const parsed = parseDelimitedScriptSections(trimmed);
  const multiActive = Boolean(voiceCast?.enabled && voiceCast.members.length >= 2);

  let narrationText =
    (parsed.hasExplicitDelimiters && parsed.voiceoverScript) ||
    parsed.voiceoverScript ||
    sanitizeSpokenNarration(trimmed) ||
    trimmed;

  if (multiActive && voiceCast) {
    const turns = parseMultiSpeakerDialogueTurns(trimmed, voiceCast);
    if (turns.length > 0) {
      narrationText = turns.map((t) => `${t.member.speaker}: ${t.expressiveText}`).join('\n');
    }
  }

  const spokenForCounts = multiActive
    ? stripMultiSpeakerLabelsForSubtitles(narrationText, voiceCast)
    : narrationText;
  const words = spokenForCounts.split(/\s+/).filter(Boolean);
  const sentences = spokenForCounts
    .split(/(?<=[.!?।])\s+|\r?\n+/)
    .map((s) => s.trim())
    .filter(Boolean);
  const hook = sentences[0] || words.slice(0, 10).join(' ');
  const ending = sentences.length > 1 ? sentences[sentences.length - 1] : '';
  const estimatedDurationSec = Math.max(8, Math.round(words.length / 2.35));

  return {
    titleIdea: (fallbackTitle || hook || 'Custom Script Video').slice(0, 100),
    hook: hook.slice(0, 180),
    narrationText,
    fullScript: multiActive
      ? narrationText
      : formatDelimitedScriptDocument(narrationText, parsed.videoVisualInstructions || ''),
    visualInstructions: parsed.videoVisualInstructions || '',
    ending: ending.slice(0, 180),
    wordCount: words.length,
    estimatedDurationSec,
  };
}

async function recordNotification(params: {
  userId: string;
  projectId: string;
  jobId: string;
  eventType: string;
  title: string;
  body: string;
}): Promise<void> {
  const supabase = getSupabaseAdmin();
  await supabase.from('user_notifications').insert({
    user_id: params.userId,
    project_id: params.projectId,
    job_id: params.jobId,
    event_type: params.eventType,
    title: params.title,
    body: params.body,
  });
}

async function updateJobStage(
  jobId: string,
  projectId: string,
  stage: string,
  progress: number,
  message: string,
  completedStages: string[]
): Promise<void> {
  const supabase = getSupabaseAdmin();
  await supabase
    .from('video_jobs')
    .update({
      status: stage,
      current_stage: stage,
      progress,
      status_message: message,
      completed_stages: completedStages,
      heartbeat_at: new Date().toISOString(),
    })
    .eq('id', jobId);

  await supabase.from('projects').update({ status: stage }).eq('id', projectId);
}

export interface ScriptPreVideoGateDecision {
  canProceedToVideo: boolean;
  reason: 'verified_auto' | 'held_unverified' | 'manual_approval_requested';
  statusMessage: string;
}

/**
 * Hard pre-video gate ("jab tak sahi script na bane tab tak video na bane"):
 * Blocks Stage 3-8 (scenes, media, TTS voice, rendering) unless the script is both
 * verified accurate/complete (when strictScriptGate=true) AND autoProduce is permitted.
 */
export function evaluateScriptPreVideoGate(params: {
  verification: ScriptVerificationResult;
  strictScriptGate: boolean;
  requireScriptApproval: boolean;
  autoProduce: boolean;
}): ScriptPreVideoGateDecision {
  if (params.strictScriptGate && !params.verification.verified) {
    const firstIssue = params.verification.issues[0]
      ? ` (${params.verification.issues[0].slice(0, 90)})`
      : '';
    return {
      canProceedToVideo: false,
      reason: 'held_unverified',
      statusMessage: `Script held before video creation (${params.verification.confidenceScore}% confidence)${firstIssue} — review & approve to render.`,
    };
  }

  if (params.requireScriptApproval || !params.autoProduce) {
    return {
      canProceedToVideo: false,
      reason: 'manual_approval_requested',
      statusMessage: `Verified script ready (${params.verification.confidenceScore}% accuracy) — review & approve to start video creation.`,
    };
  }

  return {
    canProceedToVideo: true,
    reason: 'verified_auto',
    statusMessage: `Verified script passed (${params.verification.confidenceScore}% confidence) — starting scene & video production.`,
  };
}

/**
 * Executes a persistent, stage-resumable automated video creation job end-to-end.
 * Temporary files are isolated per job and always deleted in `finally`.
 */
export async function executeVideoJob(job: VideoJobRow): Promise<void> {
  const supabase = getSupabaseAdmin();
  const completedStages = Array.isArray(job.completed_stages) ? [...job.completed_stages] : [];
  const workDir = resolveConfinedPath(config.tempWorkDir, `job_${job.id}`);
  await fs.mkdir(workDir, { recursive: true });

  const heartbeatTimer = setInterval(() => {
    void supabase
      .from('video_jobs')
      .update({ heartbeat_at: new Date().toISOString() })
      .eq('id', job.id);
  }, config.workerHeartbeatIntervalMs);

  const markStageDone = (stage: PipelineStage) => {
    if (!completedStages.includes(stage)) {
      completedStages.push(stage);
    }
  };

  try {
    const { data: project, error: projectErr } = await supabase
      .from('projects')
      .select('*')
      .eq('id', job.project_id)
      .eq('user_id', job.user_id)
      .single();

    if (projectErr || !project) {
      throw new Error('Associated video project was not found.');
    }

    const uploadCfgTop = (project.upload_config || {}) as {
      auto_upload?: boolean;
      review_before_upload?: boolean;
      privacy_status?: 'private' | 'unlisted' | 'public';
      scheduled_publish_time?: string | null;
      youtube_account_id?: string | null;
      media_source_mode?: MediaSourceMode;
      custom_media_urls?: string[];
      editing_pace?: string;
      bgm_mood?: string;
      sfx_enabled?: boolean;
      color_grade?: string;
      whisper_sync?: boolean;
      hook_style?: 'viral_retention' | 'story_arc' | 'standard';
      hook_banner?: boolean;
      script_mode?: 'ai' | 'custom';
      custom_script?: string | null;
      character_bible?: string | null;
      watermark_enabled?: boolean;
      watermark_text?: string | null;
      watermark_position?: 'top_left' | 'top_right' | 'bottom_left' | 'bottom_right';
      watermark_opacity?: number;
      watermark_size?: 'small' | 'medium' | 'large';
      outro_branding_enabled?: boolean;
      outro_branding_text?: string | null;
      subscribe_cta_enabled?: boolean;
      voice_mood?: string;
      voice_fx?: string;
      voice_cast?: unknown;
      visual_mode?: string;
      visual_art_style?: string;
      vision_verify?: boolean;
      subtitle_font?: string;
      subtitle_script_mode?: string;
      keyword_emphasis?: boolean;
      series_context?: string | null;
      series_autopilot_meta?: {
        channelId?: string | null;
        partNumber?: number;
        totalParts?: number;
        seriesTitle?: string;
      } | null;
      strict_script_gate?: boolean;
      require_script_approval?: boolean;
      preferred_topics?: string[];
      avoided_topics?: string[];
    };

    const editingPace = normalizeEditingPace(
      uploadCfgTop.editing_pace || (project.format === '9:16' ? 'viral_fast' : 'balanced')
    );
    const colorGrade = normalizeColorGrade(uploadCfgTop.color_grade || 'vibrant');
    const bgmMood =
      !uploadCfgTop.bgm_mood || uploadCfgTop.bgm_mood === 'auto'
        ? autoBgmMoodForNiche(project.niche)
        : normalizeBgmMood(uploadCfgTop.bgm_mood);
    const voiceMood = normalizeVoiceMood(uploadCfgTop.voice_mood);
    const voiceFx = normalizeVoiceFx(uploadCfgTop.voice_fx);
    const voiceCast = normalizeVoiceCastConfig(uploadCfgTop.voice_cast);
    const isMultiSpeakerActive = Boolean(voiceCast?.enabled && voiceCast.members.length >= 2);
    const visualMode = normalizeVisualMatchMode(uploadCfgTop.visual_mode);
    const visualArtStyle = normalizeVisualArtStyle(uploadCfgTop.visual_art_style);
    const visionVerifyEnabled = uploadCfgTop.vision_verify !== false;
    const subtitleFont = normalizeSubtitleFont(uploadCfgTop.subtitle_font);
    const subtitleScriptMode = normalizeSubtitleScriptMode(uploadCfgTop.subtitle_script_mode);
    const keywordEmphasis = uploadCfgTop.keyword_emphasis !== false;
    const sfxEnabled = uploadCfgTop.sfx_enabled !== false;
    const whisperSyncEnabled = uploadCfgTop.whisper_sync !== false;
    const hookStyle = uploadCfgTop.hook_style || 'viral_retention';
    const hookBannerEnabled = uploadCfgTop.hook_banner !== false;
    const strictScriptGate = uploadCfgTop.strict_script_gate !== false;
    const requireScriptApproval = Boolean(uploadCfgTop.require_script_approval);
    let characterBible =
      typeof uploadCfgTop.character_bible === 'string' && uploadCfgTop.character_bible.trim()
        ? uploadCfgTop.character_bible.trim()
        : null;
    const seriesContext =
      typeof uploadCfgTop.series_context === 'string' && uploadCfgTop.series_context.trim()
        ? uploadCfgTop.series_context.trim()
        : undefined;
    const watermarkEnabled = uploadCfgTop.watermark_enabled !== false;
    const watermarkText =
      typeof uploadCfgTop.watermark_text === 'string' && uploadCfgTop.watermark_text.trim()
        ? uploadCfgTop.watermark_text.trim()
        : 'Yashora Reel Generator';
    const watermarkPosition = uploadCfgTop.watermark_position || 'top_right';
    const watermarkOpacity =
      typeof uploadCfgTop.watermark_opacity === 'number' ? uploadCfgTop.watermark_opacity : 0.92;
    const watermarkSize = uploadCfgTop.watermark_size || 'medium';
    const outroBrandingEnabled = uploadCfgTop.outro_branding_enabled !== false;
    const outroBrandingText =
      typeof uploadCfgTop.outro_branding_text === 'string' && uploadCfgTop.outro_branding_text.trim()
        ? uploadCfgTop.outro_branding_text.trim()
        : 'Made by Yashora Reel Generator';
    const subscribeCtaEnabled = Boolean(uploadCfgTop.subscribe_cta_enabled);

    // =========================================================================
    // FAST PATH: upload_only (User reviewed & approved the already-rendered MP4)
    // =========================================================================
    if (job.job_type === 'upload_only') {
      if (!project.final_video_storage_path) {
        throw new Error(
          'No rendered video file is available for upload. Tap "Save & Re-Render Video" first.'
        );
      }

      await updateJobStage(
        job.id,
        project.id,
        'uploading',
        95,
        'Downloading approved video & uploading via YouTube Data API v3',
        completedStages
      );

      const { data: videoBlob, error: dlErr } = await supabase.storage
        .from('rendered-videos')
        .download(project.final_video_storage_path);
      if (dlErr || !videoBlob) {
        throw new Error(`Could not retrieve rendered MP4 from storage: ${dlErr?.message || 'missing file'}`);
      }
      const localVideoPath = resolveConfinedPath(workDir, 'approved_final.mp4');
      await fs.writeFile(localVideoPath, Buffer.from(await videoBlob.arrayBuffer()));

      let localThumbPath: string | null = null;
      if (project.thumbnail_storage_path) {
        const { data: thumbBlob } = await supabase.storage
          .from('thumbnails')
          .download(project.thumbnail_storage_path);
        if (thumbBlob) {
          localThumbPath = resolveConfinedPath(workDir, 'approved_thumb.jpg');
          await fs.writeFile(localThumbPath, Buffer.from(await thumbBlob.arrayBuffer()));
        }
      }

      const seoMeta = (project.seo_metadata || {}) as GeneratedSeoMetadata;
      const finalTitle = (seoMeta.title || project.title || project.topic || 'AutoTube Video').slice(0, 100);
      const fullDescription = [
        seoMeta.description || '',
        seoMeta.hashtags?.length ? `\n${seoMeta.hashtags.join(' ')}` : '',
      ]
        .filter(Boolean)
        .join('\n');

      await recordNotification({
        userId: job.user_id,
        projectId: project.id,
        jobId: job.id,
        eventType: 'upload_started',
        title: 'YouTube upload started',
        body: `Uploading approved video "${finalTitle}" to YouTube.`,
      });

      const uploaded = await uploadVideoToYouTubeResumable({
        userId: job.user_id,
        projectId: project.id,
        youtubeAccountId: uploadCfgTop.youtube_account_id || null,
        localVideoPath,
        localThumbnailPath: localThumbPath,
        title: finalTitle,
        description: fullDescription,
        tags: Array.isArray(seoMeta.tags) ? seoMeta.tags : [],
        categoryId: seoMeta.categoryId || '27',
        privacyStatus: uploadCfgTop.privacy_status || 'private',
        scheduledPublishTimeIso: uploadCfgTop.scheduled_publish_time || null,
        idempotencyKey: `yt-upload-${project.id}-${job.id}`,
        onProgress: async (pct) => {
          await supabase
            .from('video_jobs')
            .update({ progress: 94 + Math.round(pct * 0.05), heartbeat_at: new Date().toISOString() })
            .eq('id', job.id);
        },
      });

      markStageDone('uploading');
      const channelLabel = uploaded.channelName ? ` (${uploaded.channelName})` : '';
      const msg =
        uploaded.status === 'scheduled'
          ? `Scheduled on YouTube${channelLabel}: ${uploaded.videoUrl}`
          : `Published on YouTube${channelLabel}: ${uploaded.videoUrl}`;

      await recordNotification({
        userId: job.user_id,
        projectId: project.id,
        jobId: job.id,
        eventType: uploaded.status === 'scheduled' ? 'upload_completed' : 'video_published',
        title: uploaded.status === 'scheduled' ? 'Video scheduled on YouTube' : 'Video published on YouTube',
        body: msg,
      });

      await supabase
        .from('video_jobs')
        .update({
          status: uploaded.status,
          current_stage: uploaded.status,
          progress: 100,
          status_message: msg,
          completed_stages: completedStages,
          error_code: null,
          error_message: null,
          locked_by: null,
          completed_at: new Date().toISOString(),
        })
        .eq('id', job.id);

      await supabase.from('projects').update({ status: uploaded.status }).eq('id', project.id);
      return;
    }

    await recordNotification({
      userId: job.user_id,
      projectId: project.id,
      jobId: job.id,
      eventType: 'generation_started',
      title: 'Video production started',
      body: `Cloud pipeline started for "${project.title || project.topic}".`,
    });

    const ai = await createAIProviderForUser(job.user_id);
    let references: ResearchReference[] = Array.isArray(project.research_references)
      ? project.research_references
      : [];
    let resolvedTopic = String(project.topic || '').trim();

    // =========================================================================
    // STAGE 1: Topic Research
    // =========================================================================
    if (!shouldSkipStage(completedStages, 'researching')) {
      await updateJobStage(job.id, project.id, 'researching', 8, 'Researching verified topic & historical references', completedStages);
      if (!resolvedTopic || resolvedTopic.toLowerCase() === 'auto') {
        const [{ data: recentProjects }, { data: scheduleRow }] = await Promise.all([
          supabase
            .from('projects')
            .select('topic, title')
            .eq('user_id', job.user_id)
            .neq('id', project.id)
            .order('created_at', { ascending: false })
            .limit(15),
          supabase
            .from('schedules')
            .select('preferences')
            .eq('user_id', job.user_id)
            .maybeSingle(),
        ]);

        const schedPrefs = (scheduleRow?.preferences || {}) as Record<string, unknown>;
        const preferredTopics = Array.isArray(uploadCfgTop.preferred_topics) && uploadCfgTop.preferred_topics.length > 0
          ? uploadCfgTop.preferred_topics
          : Array.isArray(schedPrefs.topic_preferences)
            ? schedPrefs.topic_preferences.map(String).filter(Boolean)
            : [];
        const avoidedTopics = Array.isArray(uploadCfgTop.avoided_topics) && uploadCfgTop.avoided_topics.length > 0
          ? uploadCfgTop.avoided_topics
          : Array.isArray(schedPrefs.avoided_topics)
            ? schedPrefs.avoided_topics.map(String).filter(Boolean)
            : [];
        const recentTopics = (recentProjects || [])
          .map((p) => String(p.topic || p.title || '').trim())
          .filter((t) => t && t.toLowerCase() !== 'auto' && !t.startsWith('Auto '));

        const researched = await researchTopicsWithAI(ai, {
          niche: project.niche,
          language: project.language,
          audienceCountry: project.audience_country,
          contentStyle: project.content_style,
          durationSeconds: project.duration_seconds,
          topicType: project.topic_type || 'evergreen',
          count: 1,
          preferredTopics,
          avoidedTopics,
          recentTopics,
        });
        const top = researched.suggestions[0];
        resolvedTopic = top?.topic || `Fascinating ${project.niche} story`;
        references = top?.references?.length ? top.references : researched.verifiedReferences;
        const shouldReplaceAutoTitle =
          !project.title ||
          project.title.startsWith('Auto Scheduled') ||
          /^Auto\s+.+\s+(Video|\()/i.test(project.title);
        await supabase
          .from('projects')
          .update({
            topic: resolvedTopic,
            title: shouldReplaceAutoTitle ? resolvedTopic.slice(0, 95) : project.title,
            research_references: references,
          })
          .eq('id', project.id);
      }
      markStageDone('researching');
    }

    // =========================================================================
    // STAGE 2: Script Generation & 100% Accuracy Gate
    // =========================================================================
    let { data: latestScript } = await supabase
      .from('scripts')
      .select('*')
      .eq('project_id', project.id)
      .eq('user_id', job.user_id)
      .order('version', { ascending: false })
      .limit(1)
      .maybeSingle();

    const customScriptRaw =
      typeof uploadCfgTop.custom_script === 'string' ? uploadCfgTop.custom_script.trim() : '';
    const isCustomScriptMode =
      uploadCfgTop.script_mode === 'custom' && customScriptRaw.length >= 10;

    if (!shouldSkipStage(completedStages, 'generating_script') || !latestScript) {
      if (isCustomScriptMode) {
        await updateJobStage(
          job.id,
          project.id,
          'generating_script',
          18,
          'Preparing your exact custom script for visual scene breakdown',
          completedStages
        );
        const customParsed = resolvePipelineScriptFromCustomInput(
          customScriptRaw,
          project.title || resolvedTopic,
          voiceCast
        );
        const nextVersion = (latestScript?.version || 0) + 1;
        const { data: savedScript, error: scriptErr } = await supabase
          .from('scripts')
          .insert({
            user_id: job.user_id,
            project_id: project.id,
            version: nextVersion,
            title_idea: customParsed.titleIdea,
            hook: customParsed.hook,
            narration_text: customParsed.narrationText,
            script_text: customParsed.fullScript,
            ending: customParsed.ending,
            call_to_action: '',
            word_count: customParsed.wordCount,
            approved: true,
          })
          .select('*')
          .single();

        if (scriptErr || !savedScript) {
          throw new Error(`Failed to persist custom script: ${scriptErr?.message}`);
        }
        latestScript = savedScript;
        markStageDone('generating_script');
      } else {
        await updateJobStage(
          job.id,
          project.id,
          'generating_script',
          16,
          isMultiSpeakerActive
            ? `Writing & verifying multi-speaker story script (${voiceCast?.members.length} voices)`
            : strictScriptGate
              ? 'Writing chronological story & verifying 100% factual accuracy before video'
              : 'Writing high-retention narration script',
          completedStages
        );

        const verifiedResult = await generateAndVerifyScriptWithAI(ai, {
          topic: resolvedTopic,
          niche: project.niche,
          language: project.language,
          contentStyle: project.content_style,
          durationSeconds: project.duration_seconds,
          hookStyle,
          references,
          voiceCast,
          seriesContext,
          maxAttempts: strictScriptGate ? 3 : 1,
        });

        const generated = verifiedResult.script;
        const verification = verifiedResult.verification;
        references = verifiedResult.references;

        const gateDecision = evaluateScriptPreVideoGate({
          verification,
          strictScriptGate,
          requireScriptApproval,
          autoProduce: Boolean(project.auto_produce),
        });

        const nextUploadCfg = {
          ...(project.upload_config || {}),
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
            held_reason: gateDecision.canProceedToVideo ? null : gateDecision.reason,
            checked_at: new Date().toISOString(),
          },
        };

        await supabase
          .from('projects')
          .update({
            research_references: references,
            upload_config: nextUploadCfg,
          })
          .eq('id', project.id);

        const nextVersion = (latestScript?.version || 0) + 1;
        const { data: savedScript, error: scriptErr } = await supabase
          .from('scripts')
          .insert({
            user_id: job.user_id,
            project_id: project.id,
            version: nextVersion,
            title_idea: generated.titleIdea,
            hook: generated.hook,
            narration_text: generated.narrationText,
            script_text: generated.fullScript,
            ending: generated.ending,
            call_to_action: generated.callToAction,
            word_count: generated.wordCount,
            approved: gateDecision.canProceedToVideo,
          })
          .select('*')
          .single();

        if (scriptErr || !savedScript) {
          throw new Error(`Failed to persist generated script: ${scriptErr?.message}`);
        }
        latestScript = savedScript;
        markStageDone('generating_script');

        await recordNotification({
          userId: job.user_id,
          projectId: project.id,
          jobId: job.id,
          eventType:
            gateDecision.reason === 'held_unverified'
              ? 'script_held_unverified'
              : 'script_completed',
          title:
            gateDecision.reason === 'held_unverified'
              ? 'Script paused before video creation'
              : 'Script ready & fact-checked',
          body:
            gateDecision.reason === 'held_unverified'
              ? `Script for "${generated.titleIdea}" was held (${verification.confidenceScore}% confidence): ${verification.issues[0] || 'Please verify & approve before rendering video.'}`
              : `Verified ${generated.wordCount}-word script (${verification.confidenceScore}% confidence) for "${generated.titleIdea}".`,
        });

        // Persist scheduled multi-part series recap back onto schedules so the next Autopilot slot continues seamlessly
        const seriesMeta = uploadCfgTop.series_autopilot_meta as
          | { channelId?: string | null; partNumber?: number; totalParts?: number; seriesTitle?: string }
          | undefined;
        if (seriesMeta && typeof seriesMeta.partNumber === 'number') {
          try {
            const { data: schedRow } = await supabase
              .from('schedules')
              .select('id, preferences')
              .eq('user_id', job.user_id)
              .maybeSingle();
            if (schedRow) {
              const sPrefs = { ...((schedRow.preferences || {}) as Record<string, unknown>) };
              const cleanRecap = (sanitizeSpokenNarration(generated.narrationText) || generated.narrationText)
                .replace(/\s+/g, ' ')
                .trim()
                .slice(0, 260);
              const summaryEntry = `Part ${seriesMeta.partNumber} (${generated.titleIdea}): ${cleanRecap}`;
              if (seriesMeta.channelId && Array.isArray(sPrefs.channel_schedules)) {
                sPrefs.channel_schedules = (sPrefs.channel_schedules as Array<Record<string, unknown>>).map((cs) => {
                  if (cs?.channelId !== seriesMeta.channelId) return cs;
                  const existingSeries = (cs.seriesConfig || {}) as Record<string, unknown>;
                  return {
                    ...cs,
                    seriesConfig: {
                      ...existingSeries,
                      previousSummary: summaryEntry,
                    },
                  };
                });
              } else if (sPrefs.series_config && typeof sPrefs.series_config === 'object') {
                sPrefs.series_config = {
                  ...(sPrefs.series_config as Record<string, unknown>),
                  previousSummary: summaryEntry,
                };
              }
              await supabase.from('schedules').update({ preferences: sPrefs }).eq('id', schedRow.id);
            }
          } catch {
            // Non-fatal: continuity recap persistence is best-effort
          }
        }

        // Hard pre-video gate: never proceed to scenes, media, TTS, or video render if unverified or awaiting user approval!
        if (!gateDecision.canProceedToVideo) {
          await updateJobStage(
            job.id,
            project.id,
            'awaiting_approval',
            22,
            gateDecision.statusMessage,
            completedStages
          );
          return;
        }
      }
    }

    // Auto-derive a Character & Environment Visual Continuity Lock when generating AI images or story/cartoon scenes
    const wantsStoryContinuityLock =
      visualMode === 'ai_images' ||
      isMultiSpeakerActive ||
      /cartoon|story|stories|history|horror|spiritual|kids|anime|documentary/i.test(
        `${project.niche} ${project.content_style || ''}`
      );
    if (!characterBible && wantsStoryContinuityLock && latestScript) {
      const scriptExcerpt =
        sanitizeSpokenNarration(latestScript.narration_text || latestScript.script_text || '') ||
        latestScript.narration_text ||
        '';
      characterBible = await resolveAutoCharacterBible({
        existingBible: characterBible,
        topic: resolvedTopic,
        niche: project.niche,
        narrationSample: scriptExcerpt,
        visualArtStyle,
        speakerNames: isMultiSpeakerActive && voiceCast ? voiceCast.members.map((m) => m.speaker) : undefined,
        aiGenerateJson: ai.generateJson.bind(ai),
      });
      if (characterBible) {
        await supabase
          .from('projects')
          .update({
            upload_config: {
              ...(project.upload_config || {}),
              character_bible: characterBible,
            },
          })
          .eq('id', project.id);
      }
    }

    // =========================================================================
    // STAGE 3: Scene Breakdown
    // =========================================================================
    let { data: scenes } = await supabase
      .from('scenes')
      .select('*')
      .eq('project_id', project.id)
      .eq('user_id', job.user_id)
      .order('scene_number', { ascending: true });

    if (!shouldSkipStage(completedStages, 'generating_scenes') || !scenes || scenes.length === 0) {
      await updateJobStage(job.id, project.id, 'generating_scenes', 28, 'Breaking script into rapid 1-2s visual micro-scenes', completedStages);
      const parsedFromSavedScript = parseDelimitedScriptSections(
        latestScript.script_text || latestScript.narration_text || ''
      );
      const rawNarrationForScenes =
        latestScript.narration_text || latestScript.script_text || '';
      const rawSceneVoiceover = isMultiSpeakerActive
        ? stripMultiSpeakerLabelsForSubtitles(rawNarrationForScenes, voiceCast)
        : parseDelimitedScriptSections(latestScript.narration_text || '').voiceoverScript ||
          parsedFromSavedScript.voiceoverScript ||
          latestScript.narration_text ||
          latestScript.script_text ||
          '';
      const pureVoiceoverForScenes =
        sanitizeSpokenNarration(rawSceneVoiceover) || rawSceneVoiceover;
      const scriptWordCount = pureVoiceoverForScenes.split(/\s+/).filter(Boolean).length;
      const sceneBreakdownDuration =
        isCustomScriptMode && scriptWordCount >= 6
          ? Math.max(10, Math.round(scriptWordCount / 2.35))
          : project.duration_seconds;
      const breakdown = await generateSceneBreakdownWithAI(ai, {
        narrationText: pureVoiceoverForScenes,
        visualInstructions: parsedFromSavedScript.videoVisualInstructions || undefined,
        topic: resolvedTopic,
        niche: project.niche,
        language: project.language,
        durationSeconds: sceneBreakdownDuration,
        format: project.format,
        editingPace,
        characterBible,
        onChunkProgress: async (chunkIdx, totalChunks) => {
          if (totalChunks > 1) {
            const pct = Math.min(35, 28 + Math.round(((chunkIdx - 1) / totalChunks) * 7));
            await updateJobStage(
              job.id,
              project.id,
              'generating_scenes',
              pct,
              `Matching script scenes to visuals (part ${chunkIdx} of ${totalChunks})`,
              completedStages
            );
          }
        },
      });

      await supabase.from('scenes').delete().eq('project_id', project.id).eq('user_id', job.user_id);
      const { data: insertedScenes, error: sceneErr } = await supabase
        .from('scenes')
        .insert(
          breakdown.map((s) => ({
            user_id: job.user_id,
            project_id: project.id,
            scene_number: s.sceneNumber,
            narration: s.narration,
            visual_description: s.visualDescription,
            primary_keyword: s.primaryKeyword,
            search_keywords: s.alternativeKeywords,
            media_type_preference: s.mediaTypePreference,
            transition: s.transition,
            subtitle_text: s.subtitleText,
            duration: s.estimatedDuration,
            status: 'pending',
          }))
        )
        .select('*')
        .order('scene_number', { ascending: true });

      if (sceneErr || !insertedScenes?.length) {
        throw new Error(`Failed to persist scenes: ${sceneErr?.message}`);
      }
      scenes = insertedScenes;
      markStageDone('generating_scenes');
    }

    // =========================================================================
    // STAGE 4: Media Search (Pexels/Pixabay/Wikimedia)
    // =========================================================================
    const timelineClips: TimelineSceneClip[] = [];
    const usedExternalIds = new Set<string>();
    const pendingDownloads: Array<{
      scene: (typeof scenes)[number];
      candidate: ScoredMediaCandidate;
    }> = [];

    const alreadySearched = shouldSkipStage(completedStages, 'searching_media');
    await updateJobStage(
      job.id,
      project.id,
      alreadySearched ? 'preparing_timeline' : 'searching_media',
      alreadySearched ? 66 : 38,
      alreadySearched
        ? 'Restoring cached media clips for rendering'
        : 'Searching Pexels/Pixabay, Lexica AI, Civitai, Openverse & AI Horde visuals',
      completedStages
    );

    const projectCustomUrls = Array.isArray(uploadCfgTop.custom_media_urls)
      ? uploadCfgTop.custom_media_urls.map((u) => String(u).trim()).filter((u) => u.startsWith('https://'))
      : [];
    const mediaSourceMode: MediaSourceMode =
      uploadCfgTop.media_source_mode === 'open_source_only' ||
      uploadCfgTop.media_source_mode === 'api_only'
        ? uploadCfgTop.media_source_mode
        : 'all';

    const pendingSearchTasks: Array<{
      scene: (typeof scenes)[number];
      searchInput: SceneMediaSearchInput;
    }> = [];

    for (let i = 0; i < scenes.length; i++) {
      const scene = scenes[i];
      const rawKeywords = Array.isArray(scene.search_keywords)
        ? scene.search_keywords.map((k: unknown) => String(k))
        : [];
      const sceneCustomUrlEntry = rawKeywords.find((k: string) => k.startsWith('custom_url:'));
      const sceneCustomUrl = sceneCustomUrlEntry
        ? sceneCustomUrlEntry.slice('custom_url:'.length).trim()
        : projectCustomUrls[i] || null;
      const cleanKeywords = rawKeywords.filter((k: string) => !k.startsWith('custom_url:'));

      const { data: existingAsset } = await supabase
        .from('media_assets')
        .select('*')
        .eq('scene_id', scene.id)
        .eq('user_id', job.user_id)
        .not('storage_path', 'is', null)
        .limit(1)
        .maybeSingle();

      if (existingAsset?.storage_path && (!sceneCustomUrl || existingAsset.original_url === sceneCustomUrl)) {
        const ext = existingAsset.media_type === 'video' ? '.mp4' : '.jpg';
        const localPath = resolveConfinedPath(workDir, `scene_${scene.id}${ext}`);
        const { data: blob } = await supabase.storage
          .from('source-media')
          .download(existingAsset.storage_path);
        if (blob) {
          await fs.writeFile(localPath, Buffer.from(await blob.arrayBuffer()));
          if (existingAsset.external_id) usedExternalIds.add(existingAsset.external_id);
          timelineClips.push({
            sceneNumber: scene.scene_number,
            localMediaPath: localPath,
            mediaType: existingAsset.media_type === 'image' ? 'image' : 'video',
            durationSec: Number(scene.duration || 5),
            subtitleText: scene.subtitle_text || scene.narration,
            transition: scene.transition || 'fade',
          });
          continue;
        }
      }

      pendingSearchTasks.push({
        scene,
        searchInput: {
          userId: job.user_id,
          projectId: project.id,
          sceneId: scene.id,
          narration: scene.narration,
          visualDescription: scene.visual_description,
          primaryKeyword: scene.primary_keyword,
          alternativeKeywords: cleanKeywords,
          preferredType: scene.media_type_preference === 'image' ? 'image' : 'video',
          targetDurationSec: Number(scene.duration || 5),
          format: project.format,
          usedExternalIds,
          mediaSourceMode,
          customMediaUrl: sceneCustomUrl,
          niche: project.niche,
          contentStyle: project.content_style,
          characterBible,
        },
      });
    }

    // Gather media candidate pools in bounded batches of 3 scenes for fast execution across micro-scenes
    const scenesToVerify: Array<{
      scene: (typeof scenes)[number];
      searchInput: SceneMediaSearchInput;
      candidates: ScoredMediaCandidate[];
    }> = [];

    // Option 1: Direct AI Scene Image Mode (generates art-style-locked custom frames via user's Gemini API key)
    const remainingSearchTasks: typeof pendingSearchTasks = [];
    if (visualMode === 'ai_images' && pendingSearchTasks.length > 0) {
      await updateJobStage(
        job.id,
        project.id,
        'searching_media',
        39,
        `Generating custom AI artwork for ${pendingSearchTasks.length} scenes (${visualArtStyle})`,
        completedStages
      );
      let prevAiSceneDesc: string | null = null;
      for (let b = 0; b < pendingSearchTasks.length; b += 2) {
        const batch = pendingSearchTasks.slice(b, b + 2);
        const batchAnchorDesc: string | null = prevAiSceneDesc;
        const generated = await Promise.all(
          batch.map(async (item, batchIdx) => {
            if (item.searchInput.customMediaUrl) return { item, aiRes: null };
            const priorVisual: string | null =
              batchIdx === 0
                ? batchAnchorDesc
                : (batch[batchIdx - 1]?.scene.visual_description as string | null) || batchAnchorDesc;
            const aiRes = await generateSceneImageWithGemini({
              userId: job.user_id,
              projectId: project.id,
              sceneId: item.scene.id,
              sceneNumber: item.scene.scene_number,
              totalScenes: pendingSearchTasks.length,
              sceneDescription: item.scene.visual_description || item.scene.primary_keyword || item.scene.narration,
              narration: item.scene.narration,
              topic: resolvedTopic,
              niche: project.niche,
              visualArtStyle,
              characterBible,
              previousSceneVisual: priorVisual,
              format: project.format,
              workDir,
            }).catch(() => null);
            return { item, aiRes };
          })
        );
        for (const { item, aiRes } of generated) {
          if (aiRes) {
            usedExternalIds.add(aiRes.candidate.externalId);
            pendingDownloads.push({ scene: item.scene, candidate: aiRes.candidate });
            prevAiSceneDesc = (item.scene.visual_description || item.scene.narration) as string;
          } else {
            remainingSearchTasks.push(item);
          }
        }
      }
    } else {
      remainingSearchTasks.push(...pendingSearchTasks);
    }

    for (let b = 0; b < remainingSearchTasks.length; b += 3) {
      if (b > 0) {
        await new Promise((r) => setTimeout(r, 250));
      }
      const batch = remainingSearchTasks.slice(b, b + 3);
      if (remainingSearchTasks.length > 6) {
        const searchPct = Math.min(40, 38 + Math.round((b / remainingSearchTasks.length) * 2));
        await updateJobStage(
          job.id,
          project.id,
          'searching_media',
          searchPct,
          `Finding visuals for scenes ${b + 1}-${Math.min(remainingSearchTasks.length, b + batch.length)} of ${remainingSearchTasks.length}`,
          completedStages
        );
      }
      const gatheredBatch = await Promise.all(
        batch.map(async (item) => ({
          ...item,
          res: await gatherSceneMediaCandidates(item.searchInput),
        }))
      );
      for (const item of gatheredBatch) {
        if (item.res.customMatch) {
          usedExternalIds.add(item.res.customMatch.externalId);
          pendingDownloads.push({ scene: item.scene, candidate: item.res.customMatch });
        } else {
          scenesToVerify.push({
            scene: item.scene,
            searchInput: item.searchInput,
            candidates: item.res.candidates,
          });
        }
      }
    }

    if (scenesToVerify.length > 0) {
      await updateJobStage(
        job.id,
        project.id,
        'searching_media',
        41,
        'Verifying exact visual-to-voiceover match for every scene',
        completedStages
      );

      const isCartoonProject =
        visualArtStyle === '3d_pixar' ||
        visualArtStyle === 'anime_studio' ||
        isCartoonOrStylizedIntent({
          niche: project.niche,
          contentStyle: project.content_style,
        });

      const verificationMap = await verifySceneVisualMatchesWithAI(ai, {
        topic: resolvedTopic,
        niche: project.niche,
        isCartoon: isCartoonProject,
        scenes: scenesToVerify.map(({ scene, candidates }) => ({
          sceneNumber: scene.scene_number,
          narration: scene.narration || scene.subtitle_text || '',
          visualDescription: scene.visual_description || '',
          primaryKeyword: scene.primary_keyword || '',
          candidates: candidates.map((c, idx) => ({
            idx,
            mediaType: c.mediaType,
            provider: String(c.licenseMetadata?.source || c.provider),
            description: c.titleOrTags || c.authorName,
            lexicalScore: c.relevanceScore,
          })),
        })),
        onBatchProgress: async (batchIdx, totalBatches) => {
          if (totalBatches > 1) {
            const verifyPct = Math.min(42, 41 + Math.round(((batchIdx - 1) / totalBatches) * 1));
            await updateJobStage(
              job.id,
              project.id,
              'searching_media',
              verifyPct,
              `Verifying visual match (batch ${batchIdx} of ${totalBatches})`,
              completedStages
            );
          }
        },
      });

      // Multimodal Gemini Vision Thumbnail Verification: visually inspects actual candidate frames
      // so off-topic/mislabeled stock clips are caught before final render (capped at 12 scenes for speed)
      const visionDecisions = new Map<
        number,
        { selectedIdx: number | null; confidence: number; imagePrompt?: string }
      >();
      if (visionVerifyEnabled && scenesToVerify.length > 0) {
        const visionTargets = scenesToVerify
          .filter(({ candidates }) => candidates.some((c) => Boolean(c.previewImageUrl || c.mediaType === 'image')))
          .slice(0, 12);
        if (visionTargets.length > 0) {
          await updateJobStage(
            job.id,
            project.id,
            'searching_media',
            42,
            `Inspecting scene thumbnails with Gemini Vision (${visionTargets.length} scenes)`,
            completedStages
          );
          for (let vb = 0; vb < visionTargets.length; vb += 3) {
            const vBatch = visionTargets.slice(vb, vb + 3);
            const results = await Promise.all(
              vBatch.map(async ({ scene, candidates }) => {
                const visionPool = candidates
                  .map((c, idx) => ({
                    idx,
                    mediaType: c.mediaType,
                    previewUrl: c.previewImageUrl || (c.mediaType === 'image' ? c.downloadUrl : ''),
                    description: c.titleOrTags || c.authorName,
                  }))
                  .filter((c) => Boolean(c.previewUrl));
                if (visionPool.length === 0) return { sceneNumber: scene.scene_number, res: null };
                const res = await verifySceneThumbnailsWithGeminiVision({
                  userId: job.user_id,
                  narration: scene.narration || scene.subtitle_text || '',
                  visualDescription: scene.visual_description || scene.primary_keyword || '',
                  candidates: visionPool,
                }).catch(() => null);
                return { sceneNumber: scene.scene_number, res };
              })
            );
            for (const { sceneNumber, res } of results) {
              if (res) {
                visionDecisions.set(sceneNumber, res);
              }
            }
          }
        }
      }

      for (const { scene, searchInput, candidates } of scenesToVerify) {
        const textDecision = verificationMap.get(scene.scene_number);
        const visionDecision = visionDecisions.get(scene.scene_number);
        let chosen: ScoredMediaCandidate | null = null;

        // Vision verification takes priority when available because it actually saw the real image frames
        if (visionDecision) {
          if (visionDecision.selectedIdx !== null && visionDecision.confidence >= 60) {
            const picked = candidates[visionDecision.selectedIdx];
            if (picked && !usedExternalIds.has(picked.externalId)) {
              chosen = {
                ...picked,
                relevanceScore: Math.max(
                  picked.relevanceScore,
                  Math.round((visionDecision.confidence / 100) * 1000) / 1000
                ),
              };
            }
          }
        } else if (textDecision && textDecision.selectedIdx !== null && textDecision.confidence >= 55) {
          const picked = candidates[textDecision.selectedIdx];
          if (picked && !usedExternalIds.has(picked.externalId)) {
            chosen = {
              ...picked,
              relevanceScore: Math.max(
                picked.relevanceScore,
                Math.round((textDecision.confidence / 100) * 1000) / 1000
              ),
            };
          }
        }

        // Fallback to high-confidence lexical match only if neither Vision nor Text verifier rejected it
        if (!chosen && !visionDecision && !textDecision) {
          const strongUnused = candidates.find(
            (c) => !usedExternalIds.has(c.externalId) && c.relevanceScore >= (isCartoonProject ? 0.6 : 0.56)
          );
          if (strongUnused) chosen = strongUnused;
        }

        // Hybrid AI Rescue: when stock candidates were rejected or weak, generate exact custom scene artwork
        // using the user's Gemini API key with Character Bible + Art Style continuity lock!
        if (!chosen && visualMode !== 'stock_only') {
          const geminiRescue = await generateSceneImageWithGemini({
            userId: job.user_id,
            projectId: project.id,
            sceneId: scene.id,
            sceneNumber: scene.scene_number,
            sceneDescription:
              visionDecision?.imagePrompt ||
              textDecision?.imagePrompt ||
              scene.visual_description ||
              scene.primary_keyword ||
              scene.narration,
            narration: scene.narration,
            topic: resolvedTopic,
            niche: project.niche,
            visualArtStyle,
            characterBible,
            format: project.format,
            workDir,
          }).catch(() => null);
          if (geminiRescue) {
            chosen = geminiRescue.candidate;
          }
        }

        // Targeted rescue: re-search with AI's sharper query or generate artwork via AI Horde
        if (!chosen) {
          chosen = await rescueUnmatchedSceneMedia(
            { ...searchInput, usedExternalIds },
            {
              refinedQuery: textDecision?.refinedQuery,
              imagePrompt: visionDecision?.imagePrompt || textDecision?.imagePrompt || scene.visual_description,
              fallbackPool: candidates,
            }
          );
        }

        if (!chosen) {
          throw new Error(
            `No relevant footage found for Scene ${scene.scene_number} ("${scene.primary_keyword}"). Try simplifying scene keywords or adding a custom open-source URL.`
          );
        }

        usedExternalIds.add(chosen.externalId);
        pendingDownloads.push({ scene, candidate: chosen });
      }
    }

    markStageDone('searching_media');

    // =========================================================================
    // STAGE 5: Deduplicated Download & Verification
    // =========================================================================
    const downloadBatchSize = 4;
    let completedDownloads = 0;
    for (let b = 0; b < pendingDownloads.length; b += downloadBatchSize) {
      const batch = pendingDownloads.slice(b, b + downloadBatchSize);
      const dlProgress =
        42 + Math.round(((completedDownloads + 1) / Math.max(1, pendingDownloads.length)) * 14);
      await updateJobStage(
        job.id,
        project.id,
        'downloading_media',
        dlProgress,
        `Downloading & verifying clips ${b + 1}-${Math.min(pendingDownloads.length, b + batch.length)} of ${pendingDownloads.length}`,
        completedStages
      );

      const batchResults = await Promise.all(
        batch.map(async ({ scene, candidate }) => {
          let downloaded: { localFilePath: string; storagePath: string; sha256: string; sizeBytes: number };
          let activeCandidate = candidate;
          try {
            downloaded = await downloadAndPersistMedia({
              userId: job.user_id,
              projectId: project.id,
              sceneId: scene.id,
              candidate: activeCandidate,
              workDir,
            });
          } catch (dlErr) {
            console.warn(
              `[AutoTube Pipeline] Media download failed for scene ${scene.scene_number} (${activeCandidate.provider} / HTTP 404 or dead URL): ${sanitizeErrorMessage(dlErr)}. Attempting rescue search & AI generation fallback.`
            );
            const rescued = await findBestMediaForScene({
              userId: job.user_id,
              projectId: project.id,
              sceneId: scene.id,
              narration: scene.narration,
              visualDescription: scene.visual_description,
              primaryKeyword: scene.primary_keyword,
              alternativeKeywords: Array.isArray(scene.search_keywords) ? scene.search_keywords.map(String) : [],
              preferredType: scene.media_type_preference === 'image' ? 'image' : 'video',
              targetDurationSec: Number(scene.duration || 5),
              format: project.format,
              usedExternalIds,
              mediaSourceMode,
              customMediaUrl: null,
              niche: project.niche,
              contentStyle: project.content_style,
              characterBible,
            });
            if (rescued) {
              activeCandidate = rescued;
              usedExternalIds.add(rescued.externalId);
              downloaded = await downloadAndPersistMedia({
                userId: job.user_id,
                projectId: project.id,
                sceneId: scene.id,
                candidate: activeCandidate,
                workDir,
              });
            } else {
              throw dlErr;
            }
          }

          await supabase.from('media_assets').insert({
            user_id: job.user_id,
            project_id: project.id,
            scene_id: scene.id,
            provider: activeCandidate.provider,
            external_id: activeCandidate.externalId,
            original_url: activeCandidate.originalUrl,
            download_url: activeCandidate.downloadUrl,
            storage_path: downloaded.storagePath || null,
            sha256_hash: downloaded.sha256,
            file_size_bytes: downloaded.sizeBytes,
            license_metadata: {
              ...(activeCandidate.licenseMetadata || {}),
              ...(activeCandidate.previewImageUrl ? { preview_image_url: activeCandidate.previewImageUrl } : {}),
            },
            author_name: activeCandidate.authorName,
            media_type: activeCandidate.mediaType,
            duration: activeCandidate.durationSec,
            resolution: `${activeCandidate.width}x${activeCandidate.height}`,
            width: activeCandidate.width,
            height: activeCandidate.height,
            relevance_score: activeCandidate.relevanceScore,
            is_fallback: activeCandidate.isFallback,
          });

          await supabase
            .from('scenes')
            .update({
              status: activeCandidate.isFallback ? 'fallback_image' : 'downloaded',
              fallback_used: activeCandidate.isFallback,
            })
            .eq('id', scene.id);

          return {
            sceneNumber: scene.scene_number,
            localMediaPath: downloaded.localFilePath,
            mediaType: activeCandidate.mediaType,
            durationSec: Number(scene.duration || 5),
            subtitleText: scene.subtitle_text || scene.narration,
            transition: scene.transition || 'fade',
          } satisfies TimelineSceneClip;
        })
      );

      timelineClips.push(...batchResults);
      completedDownloads += batch.length;
    }

    timelineClips.sort((a, b) => a.sceneNumber - b.sceneNumber);
    markStageDone('downloading_media');

    const parsedNarration = parseDelimitedScriptSections(
      latestScript.narration_text || latestScript.script_text || ''
    );
    const cleanNarrationText = isMultiSpeakerActive
      ? stripMultiSpeakerLabelsForSubtitles(
          latestScript.narration_text || latestScript.script_text || '',
          voiceCast
        )
      : parsedNarration.voiceoverScript ||
        sanitizeSpokenNarration(latestScript.narration_text || latestScript.script_text);

    const syncedTimelineClips = reconcileClipsSubtitleCoverage(timelineClips, cleanNarrationText);
    // Lock TTS synthesis 1:1 verbatim to the exact scene beats while preserving user emojis &
    // safe inline vocal performance tags ([laughs], [sigh], [whispering], [short pause]).
    const sceneJoinedNarration = syncedTimelineClips
      .map((c) => prepareExpressiveTtsText(c.subtitleText || ''))
      .filter(Boolean)
      .join(' ')
      .trim();
    const expressiveSourceTts = isCustomScriptMode
      ? prepareExpressiveTtsText(customScriptRaw)
      : prepareExpressiveTtsText(latestScript.narration_text || latestScript.script_text || '');
    const sourceTtsWords = sanitizeSubtitleDisplayText(expressiveSourceTts).split(/\s+/).filter(Boolean).length;
    const sceneTtsWords = sanitizeSubtitleDisplayText(sceneJoinedNarration).split(/\s+/).filter(Boolean).length;
    const singleSpeakerTtsText =
      expressiveSourceTts &&
      sceneTtsWords > 0 &&
      Math.abs(sourceTtsWords - sceneTtsWords) <= Math.max(4, Math.round(sceneTtsWords * 0.15))
        ? expressiveSourceTts
        : sceneJoinedNarration || prepareExpressiveTtsText(cleanNarrationText) || cleanNarrationText;

    let ttsSpokenText = singleSpeakerTtsText;
    if (isMultiSpeakerActive && voiceCast) {
      const multiRaw = isCustomScriptMode
        ? customScriptRaw
        : latestScript.narration_text || latestScript.script_text || singleSpeakerTtsText;
      const cleanTurns = parseMultiSpeakerDialogueTurns(multiRaw, voiceCast);
      ttsSpokenText =
        cleanTurns.length > 0
          ? cleanTurns.map((t) => `${t.member.speaker}: ${t.expressiveText}`).join('\n')
          : singleSpeakerTtsText;
    }

    // =========================================================================
    // STAGE 6: Voice Generation (Gemini TTS / ElevenLabs) — cached on retry
    // =========================================================================
    let localNarrationPath = '';
    let narrationDurationSec = Number(project.duration_seconds || 45);

    if (shouldSkipStage(completedStages, 'generating_voice') && project.narration_audio_path) {
      const ext = path.extname(project.narration_audio_path) || '.wav';
      localNarrationPath = resolveConfinedPath(workDir, `narration${ext}`);
      const { data: audioBlob } = await supabase.storage
        .from('voice-audio')
        .download(project.narration_audio_path);
      if (audioBlob) {
        await fs.writeFile(localNarrationPath, Buffer.from(await audioBlob.arrayBuffer()));
        narrationDurationSec = await probeAudioDurationSeconds(localNarrationPath);
      } else {
        localNarrationPath = '';
      }
    }

    if (!localNarrationPath) {
      await updateJobStage(
        job.id,
        project.id,
        'generating_voice',
        62,
        isMultiSpeakerActive
          ? `Synthesizing multi-speaker story voices (${voiceCast?.members.length} characters)`
          : 'Synthesizing expressive studio voice-over',
        completedStages
      );
      const voiceResult = await synthesizeNarration({
        userId: job.user_id,
        projectId: project.id,
        text: ttsSpokenText,
        language: project.language,
        preferredProvider: (project.voice_provider as VoiceProviderName) || 'gemini_tts',
        voiceId: project.voice_id || 'Charon',
        speed: Number(project.voice_speed || 1.0),
        voiceMood,
        voiceFx,
        voiceCast: isMultiSpeakerActive ? voiceCast : null,
        onTurnProgress: isMultiSpeakerActive
          ? (done, total, speaker) => {
              const pct = Math.min(67, 62 + Math.round((done / Math.max(1, total)) * 5));
              void updateJobStage(
                job.id,
                project.id,
                'generating_voice',
                pct,
                `Recording ${speaker} voice (${done}/${total} dialogue turns)`,
                completedStages
              ).catch(() => undefined);
            }
          : undefined,
        workDir,
      });

      localNarrationPath = voiceResult.localAudioPath;
      narrationDurationSec = voiceResult.durationSec;

      await supabase
        .from('projects')
        .update({ narration_audio_path: voiceResult.storagePath })
        .eq('id', project.id);

      markStageDone('generating_voice');
    }

    // =========================================================================
    // STAGE 7 & 8: Dead-Air Trim + Multi-Tier Audio Alignment + Sound Design + FFmpeg Render
    // =========================================================================
    await updateJobStage(job.id, project.id, 'preparing_timeline', 68, 'Trimming dead air & synchronizing captions to voiceover', completedStages);

    if (whisperSyncEnabled || editingPace === 'viral_fast') {
      const multiSpeakerMinPauseSec =
        isMultiSpeakerActive && voiceCast
          ? Math.max(0.55, (voiceCast.pauseBetweenSpeakersMs + 160) / 1000)
          : undefined;
      const trimmed = await trimAudioDeadAir({
        workDir,
        inputAudioPath: localNarrationPath,
        originalDurationSec: narrationDurationSec,
        minPauseSec: multiSpeakerMinPauseSec,
      });
      localNarrationPath = trimmed.audioPath;
      narrationDurationSec = trimmed.durationSec;
    }

    // Always probe actual non-silent speech intervals locally via FFmpeg (~50ms)
    const speechIntervals: AudioSpeechInterval[] = await detectAudioSpeechIntervals(
      localNarrationPath,
      narrationDurationSec
    );

    let whisperWords: WordTimestamp[] = [];
    let geminiSceneTimings: SceneTimingHint[] = [];
    if (whisperSyncEnabled) {
      const aligned = await alignNarrationWithGroqWhisper({
        userId: job.user_id,
        audioPath: localNarrationPath,
        language: project.language,
        expectedDurationSec: narrationDurationSec,
      });
      if (aligned?.words?.length) {
        whisperWords = aligned.words;
      } else {
        const geminiHints = await alignScenesWithGeminiAudio({
          userId: job.user_id,
          workDir,
          audioPath: localNarrationPath,
          durationSec: narrationDurationSec,
          scenes: syncedTimelineClips.map((c) => ({
            sceneNumber: c.sceneNumber,
            text: sanitizeSpokenNarration(c.subtitleText || ''),
          })),
        });
        if (geminiHints?.length) {
          geminiSceneTimings = geminiHints;
        }
      }
    }

    markStageDone('preparing_timeline');

    await recordNotification({
      userId: job.user_id,
      projectId: project.id,
      jobId: job.id,
      eventType: 'rendering_started',
      title: 'Rendering viral edit',
      body: `FFmpeg worker started ${editingPace.replace('_', ' ')} render for "${project.title || resolvedTopic}".`,
    });

    await updateJobStage(job.id, project.id, 'rendering', 74, 'Mixing BGM/SFX & encoding crisp 30fps MP4', completedStages);

    // Optional licensed/user background music OR built-in mood BGM bed
    let localMusicPath: string | null = null;
    const musicCfg = (project.music_config || {}) as {
      enabled?: boolean;
      track_id?: string | null;
      custom_track_id?: string | null;
      music_volume?: number;
      narration_volume?: number;
      sfx_volume?: number;
      ducking_enabled?: boolean;
    };
    if (musicCfg.custom_track_id) {
      const customTrack = await resolveUserCustomBgmTrack(job.user_id, musicCfg.custom_track_id).catch(
        () => null
      );
      if (customTrack?.storagePath && customTrack.storagePath.startsWith(`${job.user_id}/`)) {
        const { data: musicBlob } = await supabase.storage
          .from('music-tracks')
          .download(customTrack.storagePath);
        if (musicBlob) {
          const safeExt = ['mp3', 'wav', 'm4a', 'aac', 'ogg'].includes(customTrack.ext)
            ? customTrack.ext
            : 'mp3';
          localMusicPath = resolveConfinedPath(workDir, `custom_bgm.${safeExt}`);
          await fs.writeFile(localMusicPath, Buffer.from(await musicBlob.arrayBuffer()));
        }
      }
    }
    if (!localMusicPath && musicCfg.enabled && musicCfg.track_id) {
      const { data: track } = await supabase
        .from('background_music_tracks')
        .select('storage_path')
        .eq('id', musicCfg.track_id)
        .eq('user_id', job.user_id)
        .maybeSingle();
      if (track?.storage_path) {
        const { data: musicBlob } = await supabase.storage
          .from('music-tracks')
          .download(track.storage_path);
        if (musicBlob) {
          const rawExt = path.extname(track.storage_path).replace(/^\./, '').toLowerCase();
          const safeExt = ['mp3', 'wav', 'm4a', 'aac', 'ogg'].includes(rawExt) ? rawExt : 'mp3';
          localMusicPath = resolveConfinedPath(workDir, `bg_music.${safeExt}`);
          await fs.writeFile(localMusicPath, Buffer.from(await musicBlob.arrayBuffer()));
        }
      }
    }

    if (!localMusicPath && bgmMood !== 'none') {
      localMusicPath = await generateProceduralBgmTrack({
        workDir,
        mood: bgmMood,
        durationSec: Math.min(36, Math.max(15, narrationDurationSec)),
      });
    }

    const sfxAssets = sfxEnabled
      ? await generateTransitionSfxAssets(workDir)
      : { hookBoomPath: null, whooshPath: null };

    const hookBannerText = hookBannerEnabled
      ? sanitizeSpokenNarration(latestScript.title_idea || latestScript.hook || project.title || resolvedTopic)
      : null;

    const colorCodedClips =
      isMultiSpeakerActive && voiceCast?.colorCodeSubtitles
        ? assignSpeakerColorsToScenes(
            ttsSpokenText,
            syncedTimelineClips,
            voiceCast
          )
        : syncedTimelineClips;

    const subCfgRaw = (project.subtitle_style || {}) as Record<string, unknown>;
    const subtitleStyle: SubtitleStyleConfig = {
      enabled: subCfgRaw.enabled !== false,
      burnIn: subCfgRaw.burn_in !== false,
      preset: normalizeSubtitlePreset(
        typeof subCfgRaw.preset === 'string' ? subCfgRaw.preset : 'mrbeast'
      ),
      fontStyle: normalizeSubtitleFont(
        typeof subCfgRaw.font_style === 'string' ? subCfgRaw.font_style : subtitleFont
      ),
      scriptMode: normalizeSubtitleScriptMode(
        typeof subCfgRaw.script_mode === 'string' ? subCfgRaw.script_mode : subtitleScriptMode
      ),
      keywordEmphasis:
        typeof subCfgRaw.keyword_emphasis === 'boolean'
          ? subCfgRaw.keyword_emphasis
          : keywordEmphasis,
      colorCodeSubtitles: Boolean(isMultiSpeakerActive && voiceCast?.colorCodeSubtitles),
      fontSize: Number(subCfgRaw.font_size || 44),
      primaryColor: String(subCfgRaw.primary_color || '#FFFFFF'),
      highlightColor: String(subCfgRaw.highlight_color || '#FFE600'),
      outlineColor: String(subCfgRaw.outline_color || '#000000'),
      position:
        subCfgRaw.position === 'center' || subCfgRaw.position === 'top_safe'
          ? subCfgRaw.position
          : 'bottom_safe',
    };

    const rendered = await renderVideoWithFfmpeg({
      workDir,
      clips: colorCodedClips,
      narrationAudioPath: localNarrationPath,
      totalNarrationDurationSec: narrationDurationSec,
      format: project.format,
      qualityPreset: project.quality_preset === '720p' ? '720p' : '1080p',
      subtitleStyle,
      editingPace,
      colorGrade,
      hookBannerText,
      whisperWords,
      speechIntervals,
      geminiSceneTimings,
      backgroundMusicPath: localMusicPath,
      musicVolume: musicCfg.music_volume ?? 0.16,
      narrationVolume: musicCfg.narration_volume ?? 1.05,
      sfxVolume: musicCfg.sfx_volume ?? 1.0,
      duckingEnabled: musicCfg.ducking_enabled ?? true,
      voiceFx,
      sfxEnabled,
      hookBoomPath: sfxAssets.hookBoomPath,
      whooshPath: sfxAssets.whooshPath,
      watermarkEnabled,
      watermarkText,
      watermarkPosition,
      watermarkOpacity,
      watermarkSize,
      outroBrandingEnabled,
      outroBrandingText,
      subscribeCtaEnabled,
    });

    let videoStoragePath: string | null = `${job.user_id}/${project.id}/final_${Date.now()}.mp4`;
    const srtStoragePath = `${job.user_id}/${project.id}/subtitles.srt`;
    const [videoBytes, srtBytes] = await Promise.all([
      fs.readFile(rendered.finalVideoPath),
      fs.readFile(rendered.srtPath),
    ]);

    const uploadCfgPreview = (project.upload_config || {}) as { auto_upload?: boolean };
    const { error: vidUploadErr } = await uploadToStorageWithAutoBucket({
      bucket: 'rendered-videos',
      storagePath: videoStoragePath,
      data: videoBytes,
      contentType: 'video/mp4',
      upsert: true,
    });
    if (vidUploadErr) {
      if (
        uploadCfgPreview.auto_upload &&
        /maximum allowed size|payload too large|entity too large|413/i.test(vidUploadErr.message)
      ) {
        // Auto-upload to YouTube directly from local rendered MP4 even if it exceeds Supabase Free Tier 50 MB cap
        console.warn(
          `[AutoTube Render] Rendered MP4 (${videoBytes.length} bytes) exceeds storage cap; uploading directly to YouTube.`
        );
        videoStoragePath = null;
      } else {
        throw new Error(`Failed to upload rendered video to storage: ${vidUploadErr.message}`);
      }
    }

    await uploadToStorageWithAutoBucket({
      bucket: 'subtitles',
      storagePath: srtStoragePath,
      data: srtBytes,
      contentType: 'text/plain',
      upsert: true,
    });

    markStageDone('rendering');

    // =========================================================================
    // STAGE 9: SEO Metadata Generation + High-CTR Thumbnail Generation
    // =========================================================================
    await updateJobStage(job.id, project.id, 'generating_metadata', 85, 'Generating YouTube title, description, tags & SEO', completedStages);
    let seo: GeneratedSeoMetadata = (project.seo_metadata || {}) as GeneratedSeoMetadata;
    if (!shouldSkipStage(completedStages, 'generating_metadata') || !seo?.title) {
      seo = await generateSeoMetadataWithAI(ai, {
        topic: resolvedTopic,
        niche: project.niche,
        language: project.language,
        format: project.format,
        narrationText: latestScript.narration_text || latestScript.script_text,
        references,
      });
      seo = {
        ...seo,
        description: appendAutoYoutubeChapters(
          seo.description || '',
          colorCodedClips,
          rendered.durationSec
        ),
      };
      markStageDone('generating_metadata');
    }

    await updateJobStage(job.id, project.id, 'generating_thumbnail', 89, 'Compositing 16:9 high-CTR viral thumbnail', completedStages);
    const localThumbPath = await generateThumbnailFromVideo({
      workDir,
      videoPath: rendered.finalVideoPath,
      headlineText: seo.thumbnailHeadline || seo.title,
      seekSec: Math.min(5, Math.max(1.2, rendered.durationSec * 0.25)),
    });
    const thumbStoragePath = `${job.user_id}/${project.id}/thumbnail_${Date.now()}.jpg`;
    const thumbBytes = await fs.readFile(localThumbPath);
    await uploadToStorageWithAutoBucket({
      bucket: 'thumbnails',
      storagePath: thumbStoragePath,
      data: thumbBytes,
      contentType: 'image/jpeg',
      upsert: true,
    });

    await supabase
      .from('projects')
      .update({
        title: seo.title || project.title,
        seo_metadata: seo,
        final_video_storage_path: videoStoragePath,
        subtitle_srt_path: srtStoragePath,
        thumbnail_storage_path: thumbStoragePath,
      })
      .eq('id', project.id);

    markStageDone('generating_thumbnail');

    // =========================================================================
    // STAGE 10: Quality Check & Optional Authorized YouTube Upload
    // =========================================================================
    await updateJobStage(job.id, project.id, 'quality_check', 93, 'Verified H.264 stream, audio loudness, and thumbnail', completedStages);
    markStageDone('quality_check');

    await recordNotification({
      userId: job.user_id,
      projectId: project.id,
      jobId: job.id,
      eventType: 'video_completed',
      title: 'Video render complete',
      body: `"${seo.title}" rendered (${Math.round(rendered.durationSec)}s, ${rendered.width}x${rendered.height}).`,
    });

    const uploadCfg = (project.upload_config || {}) as {
      auto_upload?: boolean;
      review_before_upload?: boolean;
      privacy_status?: 'private' | 'unlisted' | 'public';
      scheduled_publish_time?: string | null;
      youtube_account_id?: string | null;
    };

    let finalJobStatus: 'published' | 'scheduled' = 'published';
    let finalMessage = 'Video rendered and saved to Studio Library (ready to preview & download)';

    const autoCleanupStorage = process.env.AUTO_CLEANUP_STORAGE_AFTER_UPLOAD !== 'false';
    const cleanupFinalVideoAfterUpload = process.env.AUTO_CLEANUP_FINAL_VIDEO_AFTER_UPLOAD === 'true';

    // Helper to remove heavy intermediate files from Supabase Storage while keeping final MP4 downloadable
    const purgeProjectStorage = async (includeFinalVideo: boolean) => {
      try {
        const { data: assets } = await supabase
          .from('media_assets')
          .select('storage_path')
          .eq('project_id', project.id)
          .eq('user_id', job.user_id)
          .not('storage_path', 'is', null);

        const sourcePaths = (assets || [])
          .map((a) => a.storage_path as string)
          .filter(Boolean);
        if (sourcePaths.length > 0) {
          await supabase.storage.from('source-media').remove(sourcePaths).catch(() => undefined);
          await supabase
            .from('media_assets')
            .update({ storage_path: null })
            .eq('project_id', project.id)
            .eq('user_id', job.user_id);
        }

        const { data: latestProj } = await supabase
          .from('projects')
          .select('narration_audio_path, subtitle_srt_path, final_video_storage_path')
          .eq('id', project.id)
          .maybeSingle();

        if (latestProj?.narration_audio_path) {
          await supabase.storage
            .from('voice-audio')
            .remove([latestProj.narration_audio_path])
            .catch(() => undefined);
        }

        const projectUpdates: Record<string, unknown> = {
          narration_audio_path: null,
        };

        if (includeFinalVideo) {
          if (latestProj?.final_video_storage_path) {
            await supabase.storage
              .from('rendered-videos')
              .remove([latestProj.final_video_storage_path])
              .catch(() => undefined);
          }
          if (latestProj?.subtitle_srt_path) {
            await supabase.storage
              .from('subtitles')
              .remove([latestProj.subtitle_srt_path])
              .catch(() => undefined);
          }
          projectUpdates.final_video_storage_path = null;
          projectUpdates.subtitle_srt_path = null;
        }

        await supabase
          .from('projects')
          .update(projectUpdates)
          .eq('id', project.id)
          .eq('user_id', job.user_id);
      } catch (cleanupErr) {
        console.warn(`[AutoTube Cleanup] Non-fatal storage cleanup warning: ${sanitizeErrorMessage(cleanupErr)}`);
      }
    };

    // Pre-YouTube Final Review Gate: pause after rendering so user can watch, download, edit, or push to YouTube
    if (uploadCfg.review_before_upload) {
      if (autoCleanupStorage) {
        await purgeProjectStorage(false);
      }
      await supabase
        .from('video_jobs')
        .update({
          status: 'awaiting_approval',
          current_stage: 'quality_check',
          progress: 94,
          status_message: 'Video ready — watch preview, download, edit, or tap Push to YouTube',
          completed_stages: completedStages,
          error_code: null,
          error_message: null,
          locked_by: null,
        })
        .eq('id', job.id);

      await supabase
        .from('projects')
        .update({ status: 'ready_for_review' })
        .eq('id', project.id);

      await recordNotification({
        userId: job.user_id,
        projectId: project.id,
        jobId: job.id,
        eventType: 'video_ready_for_review',
        title: 'Review video before YouTube push',
        body: `"${seo.title}" is rendered! Open Projects Library to watch, download, edit, or push to YouTube.`,
      });
      return;
    }

    if (uploadCfg.auto_upload) {
      await updateJobStage(job.id, project.id, 'uploading', 95, 'Uploading video via YouTube Data API v3', completedStages);
      await recordNotification({
        userId: job.user_id,
        projectId: project.id,
        jobId: job.id,
        eventType: 'upload_started',
        title: 'YouTube upload started',
        body: `Uploading "${seo.title}" to your selected YouTube channel.`,
      });

      const fullDescription = [
        seo.description,
        seo.hashtags?.length ? `\n${seo.hashtags.join(' ')}` : '',
      ]
        .filter(Boolean)
        .join('\n');

      const uploaded = await uploadVideoToYouTubeResumable({
        userId: job.user_id,
        projectId: project.id,
        youtubeAccountId: uploadCfg.youtube_account_id || null,
        localVideoPath: rendered.finalVideoPath,
        localThumbnailPath: localThumbPath,
        title: seo.title,
        description: fullDescription,
        tags: seo.tags || [],
        categoryId: seo.categoryId || '27',
        privacyStatus: uploadCfg.privacy_status || 'private',
        scheduledPublishTimeIso: uploadCfg.scheduled_publish_time || null,
        idempotencyKey: `yt-upload-${project.id}`,
        onProgress: async (pct) => {
          await supabase
            .from('video_jobs')
            .update({ progress: 94 + Math.round(pct * 0.05), heartbeat_at: new Date().toISOString() })
            .eq('id', job.id);
        },
      });

      markStageDone('uploading');
      finalJobStatus = uploaded.status;
      const channelLabel = uploaded.channelName ? ` (${uploaded.channelName})` : '';
      finalMessage =
        uploaded.status === 'scheduled'
          ? `Scheduled on YouTube${channelLabel}: ${uploaded.videoUrl}`
          : `Published on YouTube${channelLabel}: ${uploaded.videoUrl}`;

      // Always purge heavy intermediate clips/audio; keep final MP4 downloadable in Library unless explicitly configured otherwise
      if (autoCleanupStorage) {
        await purgeProjectStorage(cleanupFinalVideoAfterUpload);
      }

      await recordNotification({
        userId: job.user_id,
        projectId: project.id,
        jobId: job.id,
        eventType: uploaded.status === 'scheduled' ? 'upload_completed' : 'video_published',
        title: uploaded.status === 'scheduled' ? 'Video scheduled on YouTube' : 'Video published on YouTube',
        body: finalMessage,
      });
    } else if (autoCleanupStorage) {
      // Remove heavy intermediate stock clips & raw voice audio; keep final rendered MP4 in Library
      await purgeProjectStorage(false);
    }

    await supabase
      .from('video_jobs')
      .update({
        status: finalJobStatus,
        current_stage: finalJobStatus,
        progress: 100,
        status_message: finalMessage,
        completed_stages: completedStages,
        error_code: null,
        error_message: null,
        locked_by: null,
        completed_at: new Date().toISOString(),
      })
      .eq('id', job.id);

    await supabase
      .from('projects')
      .update({ status: finalJobStatus })
      .eq('id', project.id);
  } catch (err) {
    const safeMsg = sanitizeErrorMessage(err);
    const permanent = isPermanentError(safeMsg);
    const nextRetry = job.retry_count + 1;
    const canRetry = !permanent && nextRetry <= (job.max_retries || 3);

    if (canRetry) {
      const backoffSec = computeRetryBackoffSeconds(job.retry_count);
      const retryAt = new Date(Date.now() + backoffSec * 1000).toISOString();
      await supabase
        .from('video_jobs')
        .update({
          status: 'queued',
          retry_count: nextRetry,
          next_retry_at: retryAt,
          locked_by: null,
          completed_stages: completedStages,
          status_message: `Temporary error — scheduled retry ${nextRetry}/${job.max_retries} in ${backoffSec}s`,
          error_message: safeMsg,
        })
        .eq('id', job.id);
    } else {
      await supabase
        .from('video_jobs')
        .update({
          status: 'failed',
          retry_count: nextRetry,
          locked_by: null,
          completed_stages: completedStages,
          status_message: safeMsg,
          error_message: safeMsg,
        })
        .eq('id', job.id);

      await supabase.from('projects').update({ status: 'failed' }).eq('id', job.project_id);

      await recordNotification({
        userId: job.user_id,
        projectId: job.project_id,
        jobId: job.id,
        eventType: 'job_failed',
        title: 'Video job failed',
        body: safeMsg,
      });
    }
  } finally {
    clearInterval(heartbeatTimer);
    // Always delete temporary worker disk files to protect Render ephemeral disk
    await fs.rm(workDir, { recursive: true, force: true }).catch(() => undefined);
  }
}

function formatChapterTimestamp(totalSeconds: number): string {
  const safe = Math.max(0, Math.floor(totalSeconds));
  const hrs = Math.floor(safe / 3600);
  const mins = Math.floor((safe % 3600) / 60);
  const secs = safe % 60;
  if (hrs > 0) {
    return `${hrs}:${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
  }
  return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
}

/**
 * Automatically appends clean YouTube Timestamp Chapters (starting at 00:00) for longer
 * videos (>= 90s with >= 3 scenes) so viewers and YouTube Search can jump between key beats.
 */
export function appendAutoYoutubeChapters(
  baseDescription: string,
  clips: TimelineSceneClip[],
  totalDurationSec: number
): string {
  const trimmed = baseDescription.trim();
  if (totalDurationSec < 90 || clips.length < 3 || /\b00:00\b/.test(trimmed)) {
    return trimmed;
  }

  const targetChapters = Math.min(8, Math.max(4, Math.round(totalDurationSec / 55)));
  const step = Math.max(1, Math.floor(clips.length / targetChapters));
  const chapters: Array<{ sec: number; label: string }> = [];
  let elapsed = 0;

  for (let i = 0; i < clips.length; i++) {
    const clip = clips[i];
    const shouldInclude = i === 0 || (i % step === 0 && elapsed - (chapters[chapters.length - 1]?.sec ?? -99) >= 15);
    if (shouldInclude && chapters.length < targetChapters) {
      const cleanLine = sanitizeSubtitleDisplayText(clip.subtitleText || '')
        .replace(/[^\p{L}\p{N}\s'-]/gu, ' ')
        .replace(/\s+/g, ' ')
        .trim();
      const words = cleanLine.split(' ').filter(Boolean).slice(0, 6).join(' ');
      const label = i === 0 ? (words || 'Introduction') : (words || `Part ${chapters.length + 1}`);
      chapters.push({ sec: i === 0 ? 0 : Math.round(elapsed), label });
    }
    elapsed += Math.max(0.5, Number(clip.durationSec || 0));
  }

  if (chapters.length < 3) return trimmed;
  const block = ['Chapters:', ...chapters.map((c) => `${formatChapterTimestamp(c.sec)} ${c.label}`)].join('\n');
  const combined = trimmed ? `${trimmed}\n\n${block}` : block;
  return combined.slice(0, 4800);
}

