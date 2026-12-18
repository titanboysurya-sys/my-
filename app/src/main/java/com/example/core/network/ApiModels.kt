package com.example.core.network

import com.squareup.moshi.Json
import com.squareup.moshi.JsonClass

// --- Health Check ---
@JsonClass(generateAdapter = true)
data class HealthResponse(
    val status: String = "unknown",
    val service: String = "",
    val apiVersion: String = "",
    val capabilities: List<String> = emptyList(),
    val supabaseConfigured: Boolean = false,
    val encryptionConfigured: Boolean = false,
    val youtubeOAuthConfigured: Boolean = false
)

// --- Supabase Auth REST DTOs ---
@JsonClass(generateAdapter = true)
data class SupabaseAuthRequest(
    val email: String,
    val password: String
)

@JsonClass(generateAdapter = true)
data class SupabaseIdTokenRequest(
    val provider: String = "google",
    @Json(name = "id_token") val idToken: String,
    val nonce: String? = null
)

@JsonClass(generateAdapter = true)
data class SupabaseRefreshRequest(
    @Json(name = "refresh_token") val refreshToken: String
)

@JsonClass(generateAdapter = true)
data class SupabaseAuthUser(
    val id: String,
    val email: String? = null
)

@JsonClass(generateAdapter = true)
data class SupabaseAuthResponse(
    @Json(name = "access_token") val accessToken: String? = null,
    @Json(name = "refresh_token") val refreshToken: String? = null,
    @Json(name = "expires_in") val expiresIn: Long? = 3600,
    val user: SupabaseAuthUser? = null
)

// --- Dashboard ---
@JsonClass(generateAdapter = true)
data class DashboardStatsDto(
    val todayJobs: Int = 0,
    val completedVideos: Int = 0,
    val failedJobs: Int = 0,
    val scheduledVideos: Int = 0,
    val connectedProvidersCount: Int = 0
)

@JsonClass(generateAdapter = true)
data class DashboardResponse(
    val connectedChannel: YouTubeChannelDto? = null,
    val automationEnabled: Boolean = false,
    val nextScheduledRun: String? = null,
    val stats: DashboardStatsDto = DashboardStatsDto(),
    val recentJobs: List<VideoJobDto> = emptyList(),
    val recentNotifications: List<NotificationDto> = emptyList()
)

// --- Profile & Cloud Preferences ---
@JsonClass(generateAdapter = true)
data class ProfileDto(
    val id: String = "",
    @Json(name = "user_id") val userId: String = "",
    @Json(name = "display_name") val displayName: String = "",
    val preferences: Map<String, Any?>? = null
)

@JsonClass(generateAdapter = true)
data class ProfileResponse(
    val profile: ProfileDto? = null
)

@JsonClass(generateAdapter = true)
data class ProfilePreferencesRequest(
    val preferences: Map<String, Any>,
    val displayName: String? = null
)

// --- BYOK Credentials ---
@JsonClass(generateAdapter = true)
data class MaskedCredentialDto(
    val provider: String,
    val status: String = "not_connected",
    val maskedKey: String? = null,
    val lastValidatedAt: String? = null,
    val lastError: String? = null,
    val usageInfo: Map<String, Any?>? = null,
    val docsUrl: String = ""
)

@JsonClass(generateAdapter = true)
data class CredentialsListResponse(
    val credentials: List<MaskedCredentialDto> = emptyList()
)

@JsonClass(generateAdapter = true)
data class CredentialInputRequest(
    val provider: String,
    val apiKey: String,
    val providerConfig: Map<String, Any>? = null,
    val skipValidation: Boolean = false
)

@JsonClass(generateAdapter = true)
data class CredentialValidationDto(
    val valid: Boolean = false,
    val status: String = "invalid_key",
    val message: String = ""
)

@JsonClass(generateAdapter = true)
data class ValidateCredentialResponse(
    val validation: CredentialValidationDto
)

@JsonClass(generateAdapter = true)
data class SaveCredentialResponse(
    val record: MaskedCredentialDto,
    val validation: CredentialValidationDto
)

// --- YouTube OAuth & Accounts ---
@JsonClass(generateAdapter = true)
data class YouTubeConnectResponse(
    val authUrl: String
)

@JsonClass(generateAdapter = true)
data class YouTubeChannelDto(
    val id: String,
    val channelId: String,
    val channelName: String,
    val channelHandle: String? = null,
    val channelThumbnailUrl: String? = null,
    val subscriberCount: Long = 0,
    val tokenStatus: String = "connected",
    val isDefault: Boolean = true,
    val connectedAt: String = ""
)

@JsonClass(generateAdapter = true)
data class YouTubeAccountsResponse(
    val accounts: List<YouTubeChannelDto> = emptyList()
)

@JsonClass(generateAdapter = true)
data class YouTubeDisconnectRequest(
    val accountId: String? = null
)

@JsonClass(generateAdapter = true)
data class SetDefaultYouTubeRequest(
    val accountId: String
)

// --- AI Voices Catalog & Live Preview ---
@JsonClass(generateAdapter = true)
data class VoiceCatalogItemDto(
    val id: String,
    val displayName: String = "",
    val label: String = "",
    val gender: String = "male",
    val tone: String = "",
    val style: String = "",
    val geminiVoiceName: String = ""
)

@JsonClass(generateAdapter = true)
data class VoicesCatalogResponse(
    val voices: List<VoiceCatalogItemDto> = emptyList()
)

@JsonClass(generateAdapter = true)
data class VoiceCastMemberDto(
    val speaker: String = "Narrator",
    val aliases: List<String>? = null,
    val voiceId: String = "Charon",
    val roleType: String = "narrator",
    val mood: String = "auto",
    val speed: Double = 1.0,
    val subtitleColor: String? = null
)

@JsonClass(generateAdapter = true)
data class VoiceCastConfigDto(
    val enabled: Boolean = false,
    val pauseBetweenSpeakersMs: Int = 320,
    val colorCodeSubtitles: Boolean = false,
    val members: List<VoiceCastMemberDto> = emptyList()
)

@JsonClass(generateAdapter = true)
data class VoicePreviewRequest(
    val voiceId: String,
    val provider: String = "gemini_tts",
    val language: String = "en",
    val speed: Double = 1.0,
    val voiceMood: String = "auto",
    val voiceFx: String = "studio_clean",
    val roleType: String? = null,
    val sampleText: String? = null
)

@JsonClass(generateAdapter = true)
data class VoicePreviewResponse(
    val voiceId: String,
    val providerUsed: String = "gemini_tts",
    val mimeType: String = "audio/wav",
    val audioBase64: String = "",
    val sampleText: String = ""
)

// --- Topic Research ---
@JsonClass(generateAdapter = true)
data class TopicResearchRequest(
    val niche: String,
    val language: String = "en",
    val audienceCountry: String = "US",
    val contentStyle: String = "documentary",
    val durationSeconds: Int = 60,
    val topicType: String = "evergreen",
    val count: Int = 5
)

@JsonClass(generateAdapter = true)
data class ResearchReferenceDto(
    val title: String = "",
    val source: String = "",
    val url: String = "",
    val publishedAt: String = ""
)

@JsonClass(generateAdapter = true)
data class TopicSuggestionDto(
    val topic: String = "",
    val angle: String = "",
    val whyNow: String = "",
    val references: List<ResearchReferenceDto> = emptyList()
)

@JsonClass(generateAdapter = true)
data class TopicResearchResponse(
    val suggestions: List<TopicSuggestionDto> = emptyList(),
    val verifiedReferences: List<ResearchReferenceDto> = emptyList()
)

// --- Projects, Scripts, Scenes ---
@JsonClass(generateAdapter = true)
data class CreateProjectRequest(
    val title: String? = null,
    val topic: String,
    val scriptMode: String = "ai",
    val customScript: String? = null,
    val niche: String = "Facts",
    val language: String = "en",
    val audienceCountry: String = "US",
    val contentStyle: String = "documentary",
    val topicType: String = "evergreen",
    val format: String = "9:16",
    val durationSeconds: Int = 60,
    val qualityPreset: String = "1080p",
    val autoProduce: Boolean = true,
    val voiceProvider: String = "gemini_tts",
    val voiceId: String = "Charon",
    val voiceSpeed: Double = 1.0,
    val voiceMood: String = "auto",
    val voiceFx: String = "studio_clean",
    val subtitlePreset: String = "mrbeast",
    val subtitlePosition: String = "bottom_safe",
    val subtitlesEnabled: Boolean = true,
    val subtitleFont: String = "auto",
    val subtitleScriptMode: String = "original",
    val keywordEmphasis: Boolean = true,
    val visualMode: String = "auto_hybrid",
    val visualArtStyle: String = "auto",
    val visionVerify: Boolean = true,
    val autoUpload: Boolean = false,
    val reviewBeforeUpload: Boolean = true,
    val privacyStatus: String = "private",
    val scheduledPublishTime: String? = null,
    val youtubeAccountId: String? = null,
    val mediaSourceMode: String = "all",
    val customMediaUrls: List<String>? = null,
    val startImmediately: Boolean = true,
    val editingPace: String = "viral_fast",
    val bgmMood: String = "auto",
    val sfxEnabled: Boolean = true,
    val colorGrade: String = "vibrant",
    val whisperSync: Boolean = true,
    val hookStyle: String = "viral_retention",
    val hookBannerEnabled: Boolean = true,
    val characterBible: String? = null,
    val seriesContext: String? = null,
    val watermarkEnabled: Boolean = true,
    val watermarkText: String? = "Yashora Reel Generator",
    val watermarkPosition: String = "top_right",
    val watermarkOpacity: Double = 0.92,
    val watermarkSize: String = "medium",
    val outroBrandingEnabled: Boolean = true,
    val outroBrandingText: String? = "Made by Yashora Reel Generator",
    val subscribeCtaEnabled: Boolean = false,
    val narrationVolume: Double = 1.05,
    val musicVolume: Double = 0.16,
    val sfxVolume: Double = 1.0,
    val duckingEnabled: Boolean = true,
    val customBgmTrackId: String? = null,
    val voiceCast: VoiceCastConfigDto? = null,
    val strictScriptGate: Boolean = true,
    val requireScriptApproval: Boolean = false,
    val preferredTopics: List<String>? = null,
    val avoidedTopics: List<String>? = null
)

@JsonClass(generateAdapter = true)
data class BulkSeriesEpisodeDto(
    val title: String,
    val topic: String,
    val customScript: String? = null
)

@JsonClass(generateAdapter = true)
data class BulkCreateProjectsRequest(
    val topics: List<String>? = null,
    val episodes: List<BulkSeriesEpisodeDto>? = null,
    val strictScriptGate: Boolean = true,
    val seriesName: String? = null,
    val scheduleIntervalHours: Int = 24,
    val niche: String = "Facts",
    val language: String = "en",
    val audienceCountry: String = "US",
    val contentStyle: String = "documentary",
    val format: String = "9:16",
    val durationSeconds: Int = 60,
    val qualityPreset: String = "1080p",
    val voiceProvider: String = "gemini_tts",
    val voiceId: String = "Charon",
    val voiceSpeed: Double = 1.0,
    val voiceMood: String = "auto",
    val voiceFx: String = "studio_clean",
    val subtitlePreset: String = "mrbeast",
    val subtitlePosition: String = "bottom_safe",
    val subtitlesEnabled: Boolean = true,
    val subtitleFont: String = "auto",
    val subtitleScriptMode: String = "original",
    val keywordEmphasis: Boolean = true,
    val visualMode: String = "auto_hybrid",
    val visualArtStyle: String = "auto",
    val visionVerify: Boolean = true,
    val autoUpload: Boolean = false,
    val reviewBeforeUpload: Boolean = true,
    val privacyStatus: String = "private",
    val youtubeAccountId: String? = null,
    val mediaSourceMode: String = "all",
    val editingPace: String = "viral_fast",
    val bgmMood: String = "auto",
    val sfxEnabled: Boolean = true,
    val colorGrade: String = "vibrant",
    val whisperSync: Boolean = true,
    val hookStyle: String = "viral_retention",
    val hookBannerEnabled: Boolean = true,
    val characterBible: String? = null,
    val watermarkEnabled: Boolean = true,
    val watermarkText: String? = "Yashora Reel Generator",
    val watermarkPosition: String = "top_right",
    val watermarkOpacity: Double = 0.92,
    val watermarkSize: String = "medium",
    val outroBrandingEnabled: Boolean = true,
    val outroBrandingText: String? = "Made by Yashora Reel Generator",
    val subscribeCtaEnabled: Boolean = false,
    val narrationVolume: Double = 1.05,
    val musicVolume: Double = 0.16,
    val sfxVolume: Double = 1.0,
    val duckingEnabled: Boolean = true,
    val customBgmTrackId: String? = null,
    val voiceCast: VoiceCastConfigDto? = null
)

@JsonClass(generateAdapter = true)
data class BulkCreateProjectsResponse(
    val count: Int = 0,
    val projects: List<ProjectDto> = emptyList(),
    val jobs: List<VideoJobDto> = emptyList()
)

@JsonClass(generateAdapter = true)
data class ProjectDto(
    val id: String,
    @Json(name = "user_id") val userId: String = "",
    val title: String = "",
    val topic: String = "",
    val niche: String = "Facts",
    val language: String = "en",
    val format: String = "9:16",
    @Json(name = "duration_seconds") val durationSeconds: Int = 60,
    @Json(name = "quality_preset") val qualityPreset: String = "1080p",
    @Json(name = "voice_provider") val voiceProvider: String = "gemini_tts",
    @Json(name = "voice_id") val voiceId: String = "Charon",
    @Json(name = "voice_speed") val voiceSpeed: Double = 1.0,
    @Json(name = "subtitle_style") val subtitleStyle: Map<String, Any?>? = null,
    @Json(name = "music_config") val musicConfig: Map<String, Any?>? = null,
    @Json(name = "upload_config") val uploadConfig: Map<String, Any?>? = null,
    @Json(name = "seo_metadata") val seoMetadata: Map<String, Any?>? = null,
    val status: String = "queued",
    @Json(name = "thumbnail_signed_url") val thumbnailSignedUrl: String? = null,
    @Json(name = "video_signed_url") val videoSignedUrl: String? = null,
    @Json(name = "subtitle_signed_url") val subtitleSignedUrl: String? = null,
    @Json(name = "created_at") val createdAt: String = ""
)

@JsonClass(generateAdapter = true)
data class ProjectSingleResponse(
    val project: ProjectDto
)

@JsonClass(generateAdapter = true)
data class CreateProjectResponse(
    val project: ProjectDto,
    val job: VideoJobDto? = null
)

@JsonClass(generateAdapter = true)
data class ProjectsListResponse(
    val projects: List<ProjectDto> = emptyList()
)

@JsonClass(generateAdapter = true)
data class ScriptDto(
    val id: String,
    val version: Int = 1,
    @Json(name = "title_idea") val titleIdea: String = "",
    val hook: String = "",
    @Json(name = "narration_text") val narrationText: String = "",
    @Json(name = "script_text") val scriptText: String = "",
    @Json(name = "word_count") val wordCount: Int = 0,
    val approved: Boolean = false,
    @Json(name = "created_at") val createdAt: String = ""
)

@JsonClass(generateAdapter = true)
data class SceneDto(
    val id: String,
    @Json(name = "scene_number") val sceneNumber: Int = 1,
    val narration: String = "",
    @Json(name = "visual_description") val visualDescription: String = "",
    @Json(name = "primary_keyword") val primaryKeyword: String = "",
    @Json(name = "search_keywords") val searchKeywords: List<String> = emptyList(),
    val duration: Double = 5.0,
    val status: String = "pending",
    @Json(name = "fallback_used") val fallbackUsed: Boolean = false
)

@JsonClass(generateAdapter = true)
data class MediaAssetDto(
    val id: String = "",
    @Json(name = "scene_id") val sceneId: String? = null,
    val provider: String = "",
    @Json(name = "external_id") val externalId: String = "",
    @Json(name = "media_type") val mediaType: String = "video",
    @Json(name = "original_url") val originalUrl: String? = null,
    @Json(name = "download_url") val downloadUrl: String? = null,
    @Json(name = "author_name") val authorName: String? = null,
    val duration: Double = 0.0,
    val width: Int = 1280,
    val height: Int = 720,
    @Json(name = "signed_preview_url") val signedPreviewUrl: String? = null,
    @Json(name = "source_label") val sourceLabel: String? = null
)

@JsonClass(generateAdapter = true)
data class ProjectDetailResponse(
    val project: ProjectDto,
    val scripts: List<ScriptDto> = emptyList(),
    val scenes: List<SceneDto> = emptyList(),
    val mediaAssets: List<MediaAssetDto> = emptyList(),
    val jobs: List<VideoJobDto> = emptyList()
)

@JsonClass(generateAdapter = true)
data class SceneOverrideRequest(
    val sceneId: String,
    val primaryKeyword: String? = null,
    val customMediaUrl: String? = null
)

@JsonClass(generateAdapter = true)
data class UpdateProjectSettingsRequest(
    val title: String? = null,
    val description: String? = null,
    val tags: List<String>? = null,
    val voiceProvider: String? = null,
    val voiceId: String? = null,
    val voiceSpeed: Double? = null,
    val voiceMood: String? = null,
    val voiceFx: String? = null,
    val subtitlePreset: String? = null,
    val subtitlePosition: String? = null,
    val subtitlesEnabled: Boolean? = null,
    val subtitleFont: String? = null,
    val subtitleScriptMode: String? = null,
    val keywordEmphasis: Boolean? = null,
    val visualMode: String? = null,
    val visualArtStyle: String? = null,
    val visionVerify: Boolean? = null,
    val mediaSourceMode: String? = null,
    val customMediaUrls: List<String>? = null,
    val sceneOverrides: List<SceneOverrideRequest>? = null,
    val editingPace: String? = null,
    val bgmMood: String? = null,
    val sfxEnabled: Boolean? = null,
    val colorGrade: String? = null,
    val whisperSync: Boolean? = null,
    val hookBannerEnabled: Boolean? = null,
    val characterBible: String? = null,
    val watermarkEnabled: Boolean? = null,
    val watermarkText: String? = null,
    val watermarkPosition: String? = null,
    val watermarkOpacity: Double? = null,
    val watermarkSize: String? = null,
    val outroBrandingEnabled: Boolean? = null,
    val outroBrandingText: String? = null,
    val subscribeCtaEnabled: Boolean? = null,
    val narrationVolume: Double? = null,
    val musicVolume: Double? = null,
    val sfxVolume: Double? = null,
    val duckingEnabled: Boolean? = null,
    val customBgmTrackId: String? = null,
    val voiceCast: VoiceCastConfigDto? = null
)

// --- 1-Tap Scene Clip Replacement Browser ---
@JsonClass(generateAdapter = true)
data class SceneMediaSearchRequest(
    val query: String? = null,
    val mediaType: String = "all",
    val provider: String = "all",
    val limit: Int = 24
)

@JsonClass(generateAdapter = true)
data class ReplacementMediaOptionDto(
    val externalId: String = "",
    val provider: String = "pexels",
    val sourceLabel: String = "",
    val mediaType: String = "image",
    val previewImageUrl: String = "",
    val downloadUrl: String = "",
    val originalUrl: String = "",
    val width: Int = 1280,
    val height: Int = 720,
    val durationSec: Double = 0.0,
    val titleOrTags: String = "",
    val authorName: String = "",
    val relevanceScore: Double = 0.0
)

@JsonClass(generateAdapter = true)
data class SceneMediaSearchResponse(
    val sceneId: String = "",
    val sceneNumber: Int = 1,
    val query: String = "",
    val sourcesQueried: List<String> = emptyList(),
    val candidates: List<ReplacementMediaOptionDto> = emptyList()
)

@JsonClass(generateAdapter = true)
data class ReplaceSceneMediaRequest(
    val downloadUrl: String? = null,
    val originalUrl: String? = null,
    val previewImageUrl: String? = null,
    val provider: String? = null,
    val externalId: String? = null,
    val mediaType: String = "image",
    val width: Int? = null,
    val height: Int? = null,
    val durationSec: Double? = null,
    val authorName: String? = null,
    val sourceLabel: String? = null,
    val uploadBase64: String? = null,
    val mimeType: String? = null,
    val generateWithAi: Boolean? = null,
    val aiPrompt: String? = null,
    val visualArtStyle: String? = null,
    val updatedKeyword: String? = null,
    val autoRerender: Boolean = true
)

@JsonClass(generateAdapter = true)
data class ReplaceSceneMediaResponse(
    val asset: MediaAssetDto? = null,
    val job: VideoJobDto? = null
)

// --- Thumbnail Studio ---
@JsonClass(generateAdapter = true)
data class GenerateThumbnailsRequest(
    val headlineText: String? = null
)

@JsonClass(generateAdapter = true)
data class ThumbnailVariationDto(
    val styleId: String = "",
    val label: String = "",
    val seekSec: Double = 0.0,
    val storagePath: String = "",
    val signedUrl: String = ""
)

@JsonClass(generateAdapter = true)
data class GenerateThumbnailsResponse(
    val headlineText: String = "",
    val variations: List<ThumbnailVariationDto> = emptyList()
)

@JsonClass(generateAdapter = true)
data class SelectThumbnailRequest(
    val storagePath: String
)

// --- Live YouTube Channel Analytics ---
@JsonClass(generateAdapter = true)
data class YouTubeVideoAnalyticsDto(
    val videoId: String = "",
    val title: String = "",
    val thumbnailUrl: String? = null,
    val publishedAt: String = "",
    val viewCount: Long = 0,
    val likeCount: Long = 0,
    val commentCount: Long = 0,
    val videoUrl: String = ""
)

@JsonClass(generateAdapter = true)
data class YouTubeChannelAnalyticsResponse(
    val connected: Boolean = false,
    val channelId: String? = null,
    val channelName: String? = null,
    val channelHandle: String? = null,
    val subscriberCount: Long = 0,
    val totalViewCount: Long = 0,
    val videoCount: Long = 0,
    val recentVideos: List<YouTubeVideoAnalyticsDto> = emptyList(),
    val topVideo: YouTubeVideoAnalyticsDto? = null
)

@JsonClass(generateAdapter = true)
data class RerenderProjectRequest(
    val regenerateVoice: Boolean = true,
    val refetchMedia: Boolean = false,
    val regenerateScenes: Boolean = false,
    val reviewBeforeUpload: Boolean = true
)

@JsonClass(generateAdapter = true)
data class PublishProjectRequest(
    val title: String? = null,
    val description: String? = null,
    val tags: List<String>? = null,
    val privacyStatus: String = "private",
    val scheduledPublishTime: String? = null,
    val youtubeAccountId: String? = null
)

@JsonClass(generateAdapter = true)
data class UpdateScriptRequest(
    val narrationText: String,
    val titleIdea: String? = null,
    val approveAndContinue: Boolean = false
)

@JsonClass(generateAdapter = true)
data class ScriptVerificationDto(
    val verified: Boolean = true,
    val confidenceScore: Int = 100,
    val factCheckPassed: Boolean = true,
    val storyCompletePassed: Boolean = true,
    val clarityPassed: Boolean = true,
    val hasExactDatePlaceWhoOutcome: Boolean = true,
    val issues: List<String> = emptyList(),
    val correctedFactsNote: String = "",
    val attemptsUsed: Int = 1
)

@JsonClass(generateAdapter = true)
data class ScriptSingleResponse(
    val script: ScriptDto,
    val verification: ScriptVerificationDto? = null
)

@JsonClass(generateAdapter = true)
data class RegenerateScriptRequest(
    val tone: String? = null,
    val durationSeconds: Int? = null
)

// --- Video Jobs ---
@JsonClass(generateAdapter = true)
data class EmbeddedProjectMeta(
    val title: String? = null,
    val topic: String? = null,
    val format: String? = null
)

@JsonClass(generateAdapter = true)
data class VideoJobDto(
    val id: String,
    @Json(name = "user_id") val userId: String = "",
    @Json(name = "project_id") val projectId: String = "",
    @Json(name = "job_type") val jobType: String = "full_pipeline",
    val status: String = "queued",
    val progress: Int = 0,
    @Json(name = "current_stage") val currentStage: String = "queued",
    @Json(name = "status_message") val statusMessage: String = "",
    @Json(name = "completed_stages") val completedStages: List<String>? = emptyList(),
    @Json(name = "retry_count") val retryCount: Int = 0,
    @Json(name = "error_message") val errorMessage: String? = null,
    @Json(name = "created_at") val createdAt: String = "",
    @Json(name = "updated_at") val updatedAt: String = "",
    val projects: EmbeddedProjectMeta? = null
)

@JsonClass(generateAdapter = true)
data class JobsListResponse(
    val jobs: List<VideoJobDto> = emptyList()
)

@JsonClass(generateAdapter = true)
data class JobSingleResponse(
    val job: VideoJobDto
)

// --- Automation Schedule ---
@JsonClass(generateAdapter = true)
data class ScheduleDto(
    val id: String? = null,
    val enabled: Boolean = false,
    val niche: String = "Facts",
    val language: String = "en",
    @Json(name = "audience_country") val audienceCountry: String = "US",
    @Json(name = "video_format") val videoFormat: String = "9:16",
    @Json(name = "duration_seconds") val durationSeconds: Int = 60,
    @Json(name = "videos_per_day") val videosPerDay: Int = 1,
    @Json(name = "publishing_times") val publishingTimes: List<String> = listOf("14:00"),
    @Json(name = "days_of_week") val daysOfWeek: List<String> = listOf("mon", "tue", "wed", "thu", "fri", "sat", "sun"),
    val timezone: String = "UTC",
    val preferences: Map<String, Any?>? = null,
    @Json(name = "next_run_at") val nextRunAt: String? = null
)

@JsonClass(generateAdapter = true)
data class ScheduleResponse(
    val schedule: ScheduleDto? = null
)

@JsonClass(generateAdapter = true)
data class UpdateScheduleRequest(
    val enabled: Boolean,
    val niche: String,
    val language: String,
    val audienceCountry: String,
    val videoFormat: String,
    val durationSeconds: Int,
    val videosPerDay: Int,
    val publishingTimes: List<String>,
    val daysOfWeek: List<String>,
    val timezone: String,
    val preferences: Map<String, Any>
)

// --- Notifications & Generic Responses ---
@JsonClass(generateAdapter = true)
data class NotificationDto(
    val id: String,
    @Json(name = "event_type") val eventType: String = "",
    val title: String = "",
    val body: String = "",
    @Json(name = "created_at") val createdAt: String = ""
)

@JsonClass(generateAdapter = true)
data class NotificationsListResponse(
    val notifications: List<NotificationDto> = emptyList()
)

@JsonClass(generateAdapter = true)
data class SimpleStatusResponse(
    val deleted: Boolean? = null,
    val removed: Boolean? = null,
    val disconnected: Boolean? = null,
    val status: String? = null
)

// --- AI Script Studio (Conversational Script Writer with Persistent Project Memory) ---
@JsonClass(generateAdapter = true)
data class ScriptStudioSourceRefDto(
    val title: String = "",
    val url: String = ""
)

@JsonClass(generateAdapter = true)
data class ScriptStudioVerificationDto(
    val verified: Boolean = true,
    val confidenceScore: Int = 100,
    val factCheckPassed: Boolean = true,
    val storyCompletePassed: Boolean = true,
    val clarityPassed: Boolean = true,
    val hasExactDatePlaceWhoOutcome: Boolean = true,
    val issues: List<String> = emptyList(),
    val correctedFactsNote: String = "",
    val sources: List<ScriptStudioSourceRefDto> = emptyList()
)

@JsonClass(generateAdapter = true)
data class ScriptStudioScenePromptDto(
    val sceneNumber: Int = 1,
    val narrationLine: String = "",
    val visualPrompt: String = ""
)

@JsonClass(generateAdapter = true)
data class ScriptStudioProductionPackDto(
    val wordCount: Int = 0,
    val estimatedSeconds: Int = 0,
    val targetSeconds: Int = 60,
    val pacingStatus: String = "ideal",
    val pacingNote: String = "",
    val hookScore: Int = 8,
    val hookFeedback: String = "",
    val storyCompletenessScore: Int = 85,
    val youtubeTitle: String = "",
    val youtubeDescription: String = "",
    val hashtags: List<String> = emptyList(),
    val thumbnailTextIdea: String = "",
    val scenePrompts: List<ScriptStudioScenePromptDto> = emptyList()
)

@JsonClass(generateAdapter = true)
data class ScriptStudioMessageDto(
    val id: String = "",
    val role: String = "user",
    val content: String = "",
    val scriptDraft: String? = null,
    val providerUsed: String? = null,
    val verification: ScriptStudioVerificationDto? = null,
    val productionPack: ScriptStudioProductionPackDto? = null,
    val createdAt: String = ""
)

@JsonClass(generateAdapter = true)
data class ScriptStudioSessionDto(
    val id: String = "",
    val title: String = "Untitled Script Project",
    val niche: String = "Facts",
    val language: String = "hi",
    val preferredProvider: String = "auto",
    val durationSeconds: Int = 60,
    val currentScript: String = "",
    val memorySummary: String = "",
    val characterBible: String = "",
    val referenceStyleScript: String = "",
    val factCheckEnabled: Boolean = true,
    val voiceCast: VoiceCastConfigDto? = null,
    val lastVerification: ScriptStudioVerificationDto? = null,
    val lastProductionPack: ScriptStudioProductionPackDto? = null,
    val messages: List<ScriptStudioMessageDto> = emptyList(),
    val createdAt: String = "",
    val updatedAt: String = ""
)

@JsonClass(generateAdapter = true)
data class ScriptStudioSessionsResponse(
    val sessions: List<ScriptStudioSessionDto> = emptyList()
)

@JsonClass(generateAdapter = true)
data class ScriptStudioSessionResponse(
    val session: ScriptStudioSessionDto
)

@JsonClass(generateAdapter = true)
data class CreateScriptStudioSessionRequest(
    val title: String? = null,
    val niche: String = "Facts",
    val language: String = "hi",
    val preferredProvider: String = "auto",
    val durationSeconds: Int = 60,
    val initialScript: String? = null,
    val characterBible: String? = null,
    val referenceStyleScript: String? = null,
    val factCheckEnabled: Boolean = true,
    val voiceCast: VoiceCastConfigDto? = null
)

@JsonClass(generateAdapter = true)
data class UpdateScriptStudioSessionRequest(
    val title: String? = null,
    val niche: String? = null,
    val language: String? = null,
    val preferredProvider: String? = null,
    val durationSeconds: Int? = null,
    val currentScript: String? = null,
    val characterBible: String? = null,
    val referenceStyleScript: String? = null,
    val factCheckEnabled: Boolean? = null,
    val voiceCast: VoiceCastConfigDto? = null
)

@JsonClass(generateAdapter = true)
data class SendScriptStudioMessageRequest(
    val message: String,
    val preferredProvider: String? = null,
    val language: String? = null,
    val niche: String? = null,
    val durationSeconds: Int? = null,
    val factCheck: Boolean? = null,
    val referenceStyleScript: String? = null
)

@JsonClass(generateAdapter = true)
data class AnalyzeScriptStudioSessionRequest(
    val scriptOverride: String? = null,
    val preferredProvider: String? = null
)

@JsonClass(generateAdapter = true)
data class SendScriptStudioMessageResponse(
    val session: ScriptStudioSessionDto,
    val assistantMessage: ScriptStudioMessageDto,
    val providerUsed: String = ""
)

@JsonClass(generateAdapter = true)
data class ScriptDraftAudioPreviewRequest(
    val script: String,
    val provider: String = "gemini_tts",
    val voiceId: String = "Charon",
    val language: String = "hi",
    val speed: Double = 1.0,
    val voiceMood: String = "auto",
    val voiceFx: String = "studio_clean",
    val voiceCast: VoiceCastConfigDto? = null
)

@JsonClass(generateAdapter = true)
data class ScriptDraftAudioPreviewResponse(
    val providerUsed: String = "gemini_tts",
    val mimeType: String = "audio/wav",
    val audioBase64: String = "",
    val previewedChars: Int = 0,
    val totalChars: Int = 0,
    val speakerCount: Int = 1,
    val turnCount: Int = 1
)

// --- Reliable MP4 Download & Custom BGM Library ---
@JsonClass(generateAdapter = true)
data class ProjectDownloadUrlResponse(
    val downloadUrl: String = "",
    val streamPath: String = "",
    val fileName: String = "",
    val expiresInSeconds: Int = 21600
)

@JsonClass(generateAdapter = true)
data class CustomBgmTrackDto(
    val id: String = "",
    val name: String = "",
    val storagePath: String = "",
    val mimeType: String = "audio/mpeg",
    val ext: String = "mp3",
    val sizeBytes: Long = 0L,
    val createdAt: String = ""
)

@JsonClass(generateAdapter = true)
data class CustomBgmListResponse(
    val tracks: List<CustomBgmTrackDto> = emptyList()
)

@JsonClass(generateAdapter = true)
data class UploadCustomBgmRequest(
    val name: String,
    val audioBase64: String,
    val mimeType: String? = null,
    val fileName: String? = null
)

@JsonClass(generateAdapter = true)
data class UploadCustomBgmResponse(
    val track: CustomBgmTrackDto
)

@JsonClass(generateAdapter = true)
data class SavedVoiceCastPresetDto(
    val id: String = "",
    val name: String = "",
    val cast: VoiceCastConfigDto = VoiceCastConfigDto()
)
