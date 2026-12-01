package com.example.ui.screens

import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.aspectRatio
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.rounded.ArrowBack
import androidx.compose.material.icons.rounded.AutoFixHigh
import androidx.compose.material.icons.rounded.CloudUpload
import androidx.compose.material.icons.rounded.DeleteOutline
import androidx.compose.material.icons.rounded.Description
import androidx.compose.material.icons.rounded.Image
import androidx.compose.material.icons.rounded.Refresh
import androidx.compose.material.icons.rounded.Save
import androidx.compose.material.icons.rounded.Timeline
import androidx.compose.material.icons.rounded.Tune
import androidx.compose.material3.AlertDialog
import androidx.compose.material3.Button
import androidx.compose.material3.ButtonDefaults
import androidx.compose.material3.Checkbox
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material3.DatePicker
import androidx.compose.material3.DatePickerDialog
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.HorizontalDivider
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedButton
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.material3.rememberDatePickerState
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.mutableLongStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.layout.ContentScale
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import coil.compose.AsyncImage
import com.example.R
import com.example.core.database.CachedYouTubeChannelEntity
import com.example.core.network.PublishProjectRequest
import com.example.core.network.ReplaceSceneMediaRequest
import com.example.core.network.RerenderProjectRequest
import com.example.core.network.SceneDto
import com.example.core.network.UpdateProjectSettingsRequest
import com.example.ui.components.BrandingAndMixerSection
import com.example.ui.components.ReplaceClipSheet
import com.example.ui.components.SceneTimelineCard
import com.example.ui.components.StatusPill
import com.example.ui.components.StudioSectionHeader
import com.example.ui.components.StudioTimePickerDialog
import com.example.ui.components.SubtitleStyleSelectorSection
import com.example.ui.components.ThumbnailStudioCard
import com.example.ui.components.ViralProductionControlsSection
import com.example.ui.components.VoiceSelectorSection
import com.example.ui.components.buildUtcIsoFromLocalDateTime
import com.example.ui.components.downloadVideoToDownloads
import com.example.ui.components.shareVideoLink
import com.example.ui.theme.PipelineCyan
import com.example.ui.theme.SignalCrimson
import com.example.ui.theme.StudioAmber
import com.example.ui.theme.StudioEmerald
import com.example.ui.viewmodel.StudioUiState
import com.example.ui.viewmodel.VoiceSettingsUiState
import kotlinx.coroutines.launch
import java.util.Calendar
import java.util.TimeZone

@OptIn(ExperimentalMaterial3Api::class)
@Composable
fun ProjectDetailScreen(
    projectId: String,
    uiState: StudioUiState,
    voiceState: VoiceSettingsUiState = VoiceSettingsUiState(),
    channels: List<CachedYouTubeChannelEntity> = emptyList(),
    connectedProviders: Set<String> = emptySet(),
    onLoadDetail: (String) -> Unit,
    onSaveScript: (projectId: String, narration: String, titleIdea: String?, approveAndContinue: Boolean) -> Unit,
    onRegenerateScript: (projectId: String, tone: String, durationSeconds: Int) -> Unit,
    onSaveSettingsAndRerender: (
        projectId: String,
        settingsRequest: UpdateProjectSettingsRequest,
        rerenderRequest: RerenderProjectRequest?
    ) -> Unit,
    onPublishProject: (projectId: String, request: PublishProjectRequest) -> Unit,
    onPreviewVoice: (voiceId: String, provider: String, language: String, speed: Double) -> Unit = { _, _, _, _ -> },
    onStopVoicePreview: () -> Unit = {},
    onOpenVoiceStudio: () -> Unit = {},
    onNotifyUser: (message: String, isError: Boolean) -> Unit,
    onOpenJobDetail: (String) -> Unit,
    onSearchSceneMedia: (projectId: String, sceneId: String, query: String, mediaType: String, provider: String) -> Unit = { _, _, _, _, _ -> },
    onClearSceneMediaSearch: () -> Unit = {},
    onReplaceSceneMedia: (projectId: String, sceneId: String, request: ReplaceSceneMediaRequest, onComplete: () -> Unit) -> Unit = { _, _, _, _ -> },
    onGenerateThumbnails: (projectId: String, headline: String?) -> Unit = { _, _ -> },
    onSelectThumbnail: (projectId: String, storagePath: String) -> Unit = { _, _ -> },
    onDeleteProject: (String) -> Unit,
    onBack: () -> Unit
) {
    val context = LocalContext.current
    val scope = rememberCoroutineScope()

    LaunchedEffect(projectId) {
        onLoadDetail(projectId)
    }

    val detail = uiState.selectedProjectDetail?.takeIf { it.project.id == projectId }
    val project = detail?.project
    val latestScript = detail?.scripts?.firstOrNull()

    var scriptText by remember(latestScript?.id) {
        mutableStateOf(latestScript?.narrationText ?: latestScript?.scriptText ?: "")
    }
    var tone by remember { mutableStateOf("engaging") }
    var isDownloadingMp4 by remember(projectId) { mutableStateOf(false) }
    var showDeleteDialog by remember(projectId) { mutableStateOf(false) }

    val seoMap = project?.seoMetadata.orEmpty()
    val uploadMap = project?.uploadConfig.orEmpty()
    val subMap = project?.subtitleStyle.orEmpty()
    val musicMap = project?.musicConfig.orEmpty()

    var publishTitle by remember(project?.id, project?.title) {
        mutableStateOf((seoMap["title"] as? String)?.ifBlank { project?.title } ?: project?.title ?: "")
    }
    var publishDescription by remember(project?.id, seoMap["description"]) {
        mutableStateOf(seoMap["description"]?.toString().orEmpty())
    }
    var publishTagsCsv by remember(project?.id, seoMap["tags"]) {
        val list = (seoMap["tags"] as? List<*>)?.mapNotNull { it?.toString() }.orEmpty()
        mutableStateOf(list.joinToString(", "))
    }
    var publishPrivacy by remember(project?.id, uploadMap["privacy_status"]) {
        mutableStateOf(uploadMap["privacy_status"]?.toString()?.ifBlank { "private" } ?: "private")
    }
    var selectedChannelId by remember(project?.id, channels) {
        val existingCh = uploadMap["youtube_account_id"]?.toString()?.takeIf { it.isNotBlank() }
        mutableStateOf(existingCh ?: channels.firstOrNull { it.isDefault }?.id ?: channels.firstOrNull()?.id)
    }
    var schedulePublishLater by remember(project?.id) { mutableStateOf(false) }

    val initialScheduleCal = remember {
        Calendar.getInstance().apply {
            add(Calendar.HOUR_OF_DAY, 2)
            set(Calendar.MINUTE, 0)
            set(Calendar.SECOND, 0)
            set(Calendar.MILLISECOND, 0)
        }
    }
    val initialUtcDateMillis = remember {
        Calendar.getInstance(TimeZone.getTimeZone("UTC")).apply {
            set(Calendar.YEAR, initialScheduleCal.get(Calendar.YEAR))
            set(Calendar.MONTH, initialScheduleCal.get(Calendar.MONTH))
            set(Calendar.DAY_OF_MONTH, initialScheduleCal.get(Calendar.DAY_OF_MONTH))
            set(Calendar.HOUR_OF_DAY, 0)
            set(Calendar.MINUTE, 0)
            set(Calendar.SECOND, 0)
            set(Calendar.MILLISECOND, 0)
        }.timeInMillis
    }
    var scheduledDateMillis by remember { mutableLongStateOf(initialUtcDateMillis) }
    var scheduledHour by remember { mutableIntStateOf(initialScheduleCal.get(Calendar.HOUR_OF_DAY)) }
    var scheduledMinute by remember { mutableIntStateOf(initialScheduleCal.get(Calendar.MINUTE)) }
    var showDatePicker by remember { mutableStateOf(false) }
    var showTimePicker by remember { mutableStateOf(false) }

    var editVoiceProvider by remember(project?.id, project?.voiceProvider) {
        mutableStateOf(project?.voiceProvider ?: "gemini_tts")
    }
    var editVoiceId by remember(project?.id, project?.voiceId) {
        mutableStateOf(project?.voiceId?.ifBlank { "Charon" } ?: "Charon")
    }
    var editVoiceSpeed by remember(project?.id, project?.voiceSpeed) {
        mutableStateOf(project?.voiceSpeed ?: 1.0)
    }
    var editSubtitlesEnabled by remember(project?.id, subMap["enabled"]) {
        mutableStateOf(subMap["enabled"] as? Boolean ?: true)
    }
    var editSubtitlePreset by remember(project?.id, subMap["preset"]) {
        mutableStateOf(subMap["preset"]?.toString()?.ifBlank { "mrbeast" } ?: "mrbeast")
    }
    var editSubtitlePosition by remember(project?.id, subMap["position"]) {
        mutableStateOf(subMap["position"]?.toString()?.ifBlank { "bottom_safe" } ?: "bottom_safe")
    }
    var editEditingPace by remember(project?.id, uploadMap["editing_pace"]) {
        mutableStateOf(uploadMap["editing_pace"]?.toString()?.ifBlank { "viral_fast" } ?: "viral_fast")
    }
    var editBgmMood by remember(project?.id, uploadMap["bgm_mood"]) {
        mutableStateOf(uploadMap["bgm_mood"]?.toString()?.ifBlank { "auto" } ?: "auto")
    }
    var editSfxEnabled by remember(project?.id, uploadMap["sfx_enabled"]) {
        mutableStateOf(uploadMap["sfx_enabled"] as? Boolean ?: true)
    }
    var editColorGrade by remember(project?.id, uploadMap["color_grade"]) {
        mutableStateOf(uploadMap["color_grade"]?.toString()?.ifBlank { "vibrant" } ?: "vibrant")
    }
    var editWhisperSync by remember(project?.id, uploadMap["whisper_sync"]) {
        mutableStateOf(uploadMap["whisper_sync"] as? Boolean ?: true)
    }
    var editHookBannerEnabled by remember(project?.id, uploadMap["hook_banner"]) {
        mutableStateOf(uploadMap["hook_banner"] as? Boolean ?: true)
    }
    var editWatermarkEnabled by remember(project?.id, uploadMap["watermark_enabled"]) {
        mutableStateOf(uploadMap["watermark_enabled"] as? Boolean ?: true)
    }
    var editWatermarkText by remember(project?.id, uploadMap["watermark_text"]) {
        mutableStateOf(
            uploadMap["watermark_text"]?.toString()?.ifBlank { "Yashora Reel Generator" }
                ?: "Yashora Reel Generator"
        )
    }
    var editWatermarkPosition by remember(project?.id, uploadMap["watermark_position"]) {
        mutableStateOf(uploadMap["watermark_position"]?.toString()?.ifBlank { "top_right" } ?: "top_right")
    }
    var editWatermarkOpacity by remember(project?.id, uploadMap["watermark_opacity"]) {
        mutableStateOf((uploadMap["watermark_opacity"] as? Number)?.toDouble()?.coerceIn(0.35, 1.0) ?: 0.92)
    }
    var editWatermarkSize by remember(project?.id, uploadMap["watermark_size"]) {
        mutableStateOf(uploadMap["watermark_size"]?.toString()?.ifBlank { "medium" } ?: "medium")
    }
    var editOutroBrandingEnabled by remember(project?.id, uploadMap["outro_branding_enabled"]) {
        mutableStateOf(uploadMap["outro_branding_enabled"] as? Boolean ?: true)
    }
    var editOutroBrandingText by remember(project?.id, uploadMap["outro_branding_text"]) {
        mutableStateOf(
            uploadMap["outro_branding_text"]?.toString()?.ifBlank { "Made by Yashora Reel Generator" }
                ?: "Made by Yashora Reel Generator"
        )
    }
    var editSubscribeCtaEnabled by remember(project?.id, uploadMap["subscribe_cta_enabled"]) {
        mutableStateOf(uploadMap["subscribe_cta_enabled"] as? Boolean ?: false)
    }
    var editCharacterBible by remember(project?.id, uploadMap["character_bible"]) {
        mutableStateOf(uploadMap["character_bible"]?.toString().orEmpty())
    }
    var editNarrationVolume by remember(project?.id, musicMap["narration_volume"]) {
        mutableStateOf((musicMap["narration_volume"] as? Number)?.toDouble() ?: 1.05)
    }
    var editMusicVolume by remember(project?.id, musicMap["music_volume"]) {
        mutableStateOf((musicMap["music_volume"] as? Number)?.toDouble() ?: 0.16)
    }
    var editSfxVolume by remember(project?.id, musicMap["sfx_volume"]) {
        mutableStateOf((musicMap["sfx_volume"] as? Number)?.toDouble() ?: 1.0)
    }
    var editDuckingEnabled by remember(project?.id, musicMap["ducking_enabled"]) {
        mutableStateOf(musicMap["ducking_enabled"] as? Boolean ?: true)
    }

    var replacingScene by remember(project?.id) { mutableStateOf<SceneDto?>(null) }
    var regenerateVoiceOnRerender by remember { mutableStateOf(false) }
    var refetchMediaOnRerender by remember { mutableStateOf(false) }

    var expandPublishCard by remember(project?.id, project?.status) {
        mutableStateOf(project?.status == "ready_for_review")
    }
    var expandThumbnailStudio by remember(project?.id) { mutableStateOf(false) }
    var expandCreativeStudio by remember(project?.id) { mutableStateOf(false) }
    var expandScriptEditor by remember(project?.id, project?.status) {
        mutableStateOf(project?.status == "draft" || project?.status == "awaiting_script_approval")
    }

    val computedPublishAtIso = if (schedulePublishLater) {
        buildUtcIsoFromLocalDateTime(scheduledDateMillis, scheduledHour, scheduledMinute)
    } else null

    if (showDeleteDialog) {
        AlertDialog(
            onDismissRequest = { showDeleteDialog = false },
            title = { Text("Delete Video Project?") },
            text = {
                Text(
                    "Are you sure you want to permanently delete \"${project?.title ?: "this project"}\"? This action cannot be undone."
                )
            },
            confirmButton = {
                Button(
                    onClick = {
                        showDeleteDialog = false
                        onDeleteProject(projectId)
                        onBack()
                    },
                    colors = ButtonDefaults.buttonColors(containerColor = MaterialTheme.colorScheme.error),
                    modifier = Modifier.testTag("confirm_delete_project_button")
                ) {
                    Text("Delete")
                }
            },
            dismissButton = {
                TextButton(
                    onClick = { showDeleteDialog = false },
                    modifier = Modifier.testTag("cancel_delete_project_button")
                ) {
                    Text("Cancel")
                }
            }
        )
    }

    if (showDatePicker) {
        val datePickerState = rememberDatePickerState(initialSelectedDateMillis = scheduledDateMillis)
        DatePickerDialog(
            onDismissRequest = { showDatePicker = false },
            confirmButton = {
                TextButton(onClick = {
                    datePickerState.selectedDateMillis?.let { scheduledDateMillis = it }
                    showDatePicker = false
                }) { Text("Confirm") }
            },
            dismissButton = {
                TextButton(onClick = { showDatePicker = false }) { Text("Cancel") }
            }
        ) {
            DatePicker(state = datePickerState)
        }
    }

    if (showTimePicker) {
        StudioTimePickerDialog(
            title = "Schedule YouTube Publish Time",
            initialHour = scheduledHour,
            initialMinute = scheduledMinute,
            onDismiss = { showTimePicker = false },
            onConfirm = { h, m ->
                scheduledHour = h
                scheduledMinute = m
                showTimePicker = false
            }
        )
    }

    fun buildSettingsPayload(): UpdateProjectSettingsRequest = UpdateProjectSettingsRequest(
        title = publishTitle.trim().takeIf { it.isNotBlank() },
        description = publishDescription.trim(),
        tags = publishTagsCsv.split(",").map { it.trim() }.filter { it.isNotBlank() }.take(25),
        voiceProvider = editVoiceProvider,
        voiceId = editVoiceId,
        voiceSpeed = editVoiceSpeed,
        subtitlePreset = editSubtitlePreset,
        subtitlePosition = editSubtitlePosition,
        subtitlesEnabled = editSubtitlesEnabled,
        editingPace = editEditingPace,
        bgmMood = editBgmMood,
        sfxEnabled = editSfxEnabled,
        colorGrade = editColorGrade,
        whisperSync = editWhisperSync,
        hookBannerEnabled = editHookBannerEnabled,
        characterBible = editCharacterBible.trim(),
        watermarkEnabled = editWatermarkEnabled,
        watermarkText = editWatermarkText.trim().ifBlank { "Yashora Reel Generator" },
        watermarkPosition = editWatermarkPosition,
        watermarkOpacity = editWatermarkOpacity,
        watermarkSize = editWatermarkSize,
        outroBrandingEnabled = editOutroBrandingEnabled,
        outroBrandingText = editOutroBrandingText.trim().ifBlank { "Made by Yashora Reel Generator" },
        subscribeCtaEnabled = editSubscribeCtaEnabled,
        narrationVolume = editNarrationVolume,
        musicVolume = editMusicVolume,
        sfxVolume = editSfxVolume,
        duckingEnabled = editDuckingEnabled
    )

    replacingScene?.let { activeScene ->
        ReplaceClipSheet(
            scene = activeScene,
            searchResults = uiState.sceneMediaSearchResults,
            isSearching = uiState.isSearchingSceneMedia,
            isReplacing = uiState.isReplacingSceneMedia,
            connectedProviders = connectedProviders,
            onSearch = { q, mType, prov ->
                onSearchSceneMedia(projectId, activeScene.id, q, mType, prov)
            },
            onReplace = { req ->
                onReplaceSceneMedia(projectId, activeScene.id, req) {
                    replacingScene = null
                    onClearSceneMediaSearch()
                }
            },
            onError = { msg -> onNotifyUser(msg, true) },
            onDismiss = {
                replacingScene = null
                onClearSceneMediaSearch()
            }
        )
    }

    LazyColumn(
        modifier = Modifier
            .fillMaxSize()
            .testTag("project_detail_screen"),
        contentPadding = PaddingValues(16.dp),
        verticalArrangement = Arrangement.spacedBy(14.dp)
    ) {
        item {
            Row(
                modifier = Modifier.fillMaxWidth(),
                verticalAlignment = Alignment.CenterVertically
            ) {
                IconButton(onClick = onBack) {
                    Icon(Icons.AutoMirrored.Rounded.ArrowBack, contentDescription = stringResource(R.string.cd_back))
                }
                Column(modifier = Modifier.weight(1f)) {
                    Text(
                        text = project?.title ?: "Project Details",
                        style = MaterialTheme.typography.titleLarge,
                        maxLines = 1,
                        overflow = TextOverflow.Ellipsis
                    )
                    project?.let {
                        Row(
                            verticalAlignment = Alignment.CenterVertically,
                            horizontalArrangement = Arrangement.spacedBy(8.dp)
                        ) {
                            Text(
                                text = "${it.niche} • ${it.format} • ${it.durationSeconds}s • ${it.voiceId}",
                                style = MaterialTheme.typography.labelSmall,
                                color = MaterialTheme.colorScheme.onSurfaceVariant,
                                maxLines = 1,
                                overflow = TextOverflow.Ellipsis,
                                modifier = Modifier.weight(1f, fill = false)
                            )
                            StatusPill(status = it.status)
                        }
                    }
                }
                IconButton(onClick = { onLoadDetail(projectId) }) {
                    Icon(Icons.Rounded.Refresh, contentDescription = "Refresh project")
                }
                IconButton(
                    onClick = { showDeleteDialog = true },
                    modifier = Modifier.testTag("project_delete_button")
                ) {
                    Icon(
                        imageVector = Icons.Rounded.DeleteOutline,
                        contentDescription = "Delete project",
                        tint = MaterialTheme.colorScheme.error
                    )
                }
            }
        }

        if (uiState.isLoadingProjectDetail && detail == null) {
            item {
                Box(
                    modifier = Modifier
                        .fillMaxWidth()
                        .padding(32.dp),
                    contentAlignment = Alignment.Center
                ) {
                    CircularProgressIndicator()
                }
            }
        } else if (detail != null && project != null) {
            if (!project.videoSignedUrl.isNullOrBlank()) {
                item {
                    ProjectVideoPreviewCard(
                        project = project,
                        videoUrl = project.videoSignedUrl,
                        isDownloading = isDownloadingMp4,
                        onDownload = {
                            if (isDownloadingMp4) return@ProjectVideoPreviewCard
                            scope.launch {
                                isDownloadingMp4 = true
                                val result = downloadVideoToDownloads(
                                    context = context,
                                    videoUrl = project.videoSignedUrl,
                                    title = project.title
                                )
                                isDownloadingMp4 = false
                                result.onSuccess { savedName ->
                                    onNotifyUser("Saved to Downloads/$savedName", false)
                                }.onFailure { err ->
                                    onNotifyUser(
                                        err.message ?: "Could not save MP4. Tap Refresh and retry.",
                                        true
                                    )
                                }
                            }
                        },
                        onShare = { shareVideoLink(context, project.videoSignedUrl, project.title) }
                    )
                }

                if (detail.scenes.isNotEmpty()) {
                    item {
                        SceneTimelineCard(
                            scenes = detail.scenes,
                            mediaAssets = detail.mediaAssets,
                            selectedSceneId = replacingScene?.id,
                            onSelectSegmentToReplace = { segment -> replacingScene = segment }
                        )
                    }
                }

                item {
                    val isAwaitingReview = project.status == "ready_for_review"
                    CollapsibleStudioCard(
                        title = if (isAwaitingReview) "Final Review & Publish to YouTube" else "Publish to YouTube",
                        subtitle = if (isAwaitingReview) "Edit title/tags or push directly to YouTube" else "Upload rendered MP4 directly without re-rendering",
                        icon = Icons.Rounded.CloudUpload,
                        iconTint = if (isAwaitingReview) StudioEmerald else SignalCrimson,
                        expanded = expandPublishCard,
                        onToggle = { expandPublishCard = !expandPublishCard },
                        testTag = "toggle_publish_card_button",
                        accentBorderColor = if (isAwaitingReview) StudioEmerald else null
                    ) {
                        ProjectPublishCardContent(
                            isAwaitingReview = isAwaitingReview,
                            isLoading = uiState.isLoading,
                            publishTitle = publishTitle,
                            publishDescription = publishDescription,
                            publishTagsCsv = publishTagsCsv,
                            publishPrivacy = publishPrivacy,
                            channels = channels,
                            selectedChannelId = selectedChannelId,
                            schedulePublishLater = schedulePublishLater,
                            scheduledDateMillis = scheduledDateMillis,
                            scheduledHour = scheduledHour,
                            scheduledMinute = scheduledMinute,
                            computedPublishAtIso = computedPublishAtIso,
                            onTitleChange = { publishTitle = it },
                            onDescriptionChange = { publishDescription = it },
                            onTagsChange = { publishTagsCsv = it },
                            onPrivacyChange = { publishPrivacy = it },
                            onSelectChannel = { selectedChannelId = it },
                            onScheduleLaterChange = { schedulePublishLater = it },
                            onPickDate = { showDatePicker = true },
                            onPickTime = { showTimePicker = true },
                            onPublishClick = {
                                onPublishProject(
                                    projectId,
                                    PublishProjectRequest(
                                        title = publishTitle.trim().takeIf { it.isNotBlank() },
                                        description = publishDescription.trim(),
                                        tags = publishTagsCsv.split(",").map { it.trim() }.filter { it.isNotBlank() }.take(25),
                                        privacyStatus = if (schedulePublishLater) "private" else publishPrivacy,
                                        scheduledPublishTime = computedPublishAtIso,
                                        youtubeAccountId = selectedChannelId
                                    )
                                )
                            }
                        )
                    }
                }

                item {
                    CollapsibleStudioCard(
                        title = "Thumbnail Studio",
                        subtitle = "Generate & apply high-CTR thumbnail variations",
                        icon = Icons.Rounded.Image,
                        iconTint = StudioAmber,
                        expanded = expandThumbnailStudio,
                        onToggle = { expandThumbnailStudio = !expandThumbnailStudio },
                        testTag = "toggle_thumbnail_studio_button"
                    ) {
                        ThumbnailStudioCard(
                            defaultHeadline = publishTitle.ifBlank { project.title },
                            currentThumbnailUrl = project.thumbnailSignedUrl,
                            variations = uiState.thumbnailVariations,
                            isGenerating = uiState.isGeneratingThumbnails,
                            isApplying = uiState.isApplyingThumbnail,
                            onGenerateVariations = { headline -> onGenerateThumbnails(projectId, headline) },
                            onSelectVariation = { storagePath -> onSelectThumbnail(projectId, storagePath) }
                        )
                    }
                }
            } else {
                if (!project.thumbnailSignedUrl.isNullOrBlank()) {
                    item {
                        AsyncImage(
                            model = project.thumbnailSignedUrl,
                            contentDescription = project.title,
                            contentScale = ContentScale.Crop,
                            modifier = Modifier
                                .fillMaxWidth()
                                .aspectRatio(16f / 9f)
                                .clip(MaterialTheme.shapes.medium)
                        )
                    }
                }
                if (detail.scenes.isNotEmpty()) {
                    item {
                        SceneTimelineCard(
                            scenes = detail.scenes,
                            mediaAssets = detail.mediaAssets,
                            selectedSceneId = replacingScene?.id,
                            onSelectSegmentToReplace = { segment -> replacingScene = segment }
                        )
                    }
                }
            }

            detail.jobs.firstOrNull()?.let { latestJob ->
                item {
                    OutlinedButton(
                        onClick = { onOpenJobDetail(latestJob.id) },
                        modifier = Modifier
                            .fillMaxWidth()
                            .height(48.dp)
                            .testTag("project_open_job_timeline_button")
                    ) {
                        Icon(Icons.Rounded.Timeline, contentDescription = null)
                        Spacer(modifier = Modifier.width(8.dp))
                        Text("Inspect Pipeline Timeline (${latestJob.progress}%)")
                    }
                }
            }

            item {
                CollapsibleStudioCard(
                    title = "Voice, Subtitles & Yashora Branding",
                    subtitle = "Voice: $editVoiceId • Subtitles: ${editSubtitlePreset.uppercase()} • Watermark & Outro",
                    icon = Icons.Rounded.Tune,
                    iconTint = PipelineCyan,
                    expanded = expandCreativeStudio,
                    onToggle = { expandCreativeStudio = !expandCreativeStudio },
                    testTag = "toggle_creative_studio_button"
                ) {
                    VoiceSelectorSection(
                        selectedProvider = editVoiceProvider,
                        selectedVoiceId = editVoiceId,
                        voiceSpeed = editVoiceSpeed,
                        onProviderChange = {
                            editVoiceProvider = it
                            regenerateVoiceOnRerender = true
                        },
                        onVoiceChange = {
                            editVoiceId = it
                            regenerateVoiceOnRerender = true
                        },
                        onSpeedChange = {
                            editVoiceSpeed = it
                            regenerateVoiceOnRerender = true
                        },
                        voices = voiceState.voices,
                        previewingVoiceId = voiceState.previewingVoiceId,
                        playingVoiceId = voiceState.playingVoiceId,
                        previewError = voiceState.previewError,
                        onPreviewVoice = { vid ->
                            onPreviewVoice(vid, editVoiceProvider, project.language, editVoiceSpeed)
                        },
                        onStopPreview = onStopVoicePreview,
                        onOpenFullVoiceStudio = onOpenVoiceStudio
                    )
                    HorizontalDivider()
                    SubtitleStyleSelectorSection(
                        enabled = editSubtitlesEnabled,
                        selectedPreset = editSubtitlePreset,
                        selectedPosition = editSubtitlePosition,
                        onEnabledChange = { editSubtitlesEnabled = it },
                        onPresetChange = { editSubtitlePreset = it },
                        onPositionChange = { editSubtitlePosition = it }
                    )
                    HorizontalDivider()
                    ViralProductionControlsSection(
                        editingPace = editEditingPace,
                        bgmMood = editBgmMood,
                        sfxEnabled = editSfxEnabled,
                        colorGrade = editColorGrade,
                        whisperSync = editWhisperSync,
                        hookBannerEnabled = editHookBannerEnabled,
                        onEditingPaceChange = { editEditingPace = it },
                        onBgmMoodChange = { editBgmMood = it },
                        onSfxEnabledChange = { editSfxEnabled = it },
                        onColorGradeChange = { editColorGrade = it },
                        onWhisperSyncChange = { editWhisperSync = it },
                        onHookBannerEnabledChange = { editHookBannerEnabled = it }
                    )
                    HorizontalDivider()
                    BrandingAndMixerSection(
                        watermarkText = editWatermarkText,
                        subscribeCtaEnabled = editSubscribeCtaEnabled,
                        characterBible = editCharacterBible,
                        narrationVolume = editNarrationVolume,
                        musicVolume = editMusicVolume,
                        sfxVolume = editSfxVolume,
                        duckingEnabled = editDuckingEnabled,
                        onWatermarkTextChange = { editWatermarkText = it },
                        onSubscribeCtaChange = { editSubscribeCtaEnabled = it },
                        onCharacterBibleChange = { editCharacterBible = it },
                        onNarrationVolumeChange = { editNarrationVolume = it },
                        onMusicVolumeChange = { editMusicVolume = it },
                        onSfxVolumeChange = { editSfxVolume = it },
                        onDuckingEnabledChange = { editDuckingEnabled = it },
                        watermarkEnabled = editWatermarkEnabled,
                        watermarkPosition = editWatermarkPosition,
                        watermarkOpacity = editWatermarkOpacity,
                        watermarkSize = editWatermarkSize,
                        outroBrandingEnabled = editOutroBrandingEnabled,
                        outroBrandingText = editOutroBrandingText,
                        onWatermarkEnabledChange = { editWatermarkEnabled = it },
                        onWatermarkPositionChange = { editWatermarkPosition = it },
                        onWatermarkOpacityChange = { editWatermarkOpacity = it },
                        onWatermarkSizeChange = { editWatermarkSize = it },
                        onOutroBrandingEnabledChange = { editOutroBrandingEnabled = it },
                        onOutroBrandingTextChange = { editOutroBrandingText = it }
                    )
                    HorizontalDivider()
                    Row(
                        modifier = Modifier.fillMaxWidth(),
                        verticalAlignment = Alignment.CenterVertically
                    ) {
                        Checkbox(
                            checked = regenerateVoiceOnRerender,
                            onCheckedChange = { regenerateVoiceOnRerender = it }
                        )
                        Text("Regenerate Voice", style = MaterialTheme.typography.bodySmall)
                        Spacer(modifier = Modifier.width(12.dp))
                        Checkbox(
                            checked = refetchMediaOnRerender,
                            onCheckedChange = { refetchMediaOnRerender = it }
                        )
                        Text("Refetch Clips", style = MaterialTheme.typography.bodySmall)
                    }
                    Row(
                        modifier = Modifier.fillMaxWidth(),
                        horizontalArrangement = Arrangement.spacedBy(8.dp)
                    ) {
                        OutlinedButton(
                            onClick = { onSaveSettingsAndRerender(projectId, buildSettingsPayload(), null) },
                            enabled = !uiState.isLoading,
                            modifier = Modifier
                                .weight(0.9f)
                                .height(48.dp)
                                .testTag("save_project_settings_button")
                        ) {
                            Icon(Icons.Rounded.Save, contentDescription = null, modifier = Modifier.size(16.dp))
                            Spacer(modifier = Modifier.width(6.dp))
                            Text("Save Only")
                        }
                        Button(
                            onClick = {
                                onSaveSettingsAndRerender(
                                    projectId,
                                    buildSettingsPayload(),
                                    RerenderProjectRequest(
                                        regenerateVoice = regenerateVoiceOnRerender,
                                        refetchMedia = refetchMediaOnRerender,
                                        regenerateScenes = false,
                                        reviewBeforeUpload = true
                                    )
                                )
                            },
                            enabled = !uiState.isLoading,
                            modifier = Modifier
                                .weight(1.3f)
                                .height(48.dp)
                                .testTag("save_and_rerender_button"),
                            colors = ButtonDefaults.buttonColors(containerColor = SignalCrimson)
                        ) {
                            Icon(Icons.Rounded.AutoFixHigh, contentDescription = null, modifier = Modifier.size(18.dp))
                            Spacer(modifier = Modifier.width(6.dp))
                            Text("Save & Re-Render")
                        }
                    }
                }
            }

            item {
                val wordCount = scriptText.trim().split(Regex("\\s+")).count { it.isNotBlank() }
                CollapsibleStudioCard(
                    title = "Script Editor (v${latestScript?.version ?: 1})",
                    subtitle = "$wordCount words • Tap to view or edit narration",
                    icon = Icons.Rounded.Description,
                    iconTint = StudioEmerald,
                    expanded = expandScriptEditor,
                    onToggle = { expandScriptEditor = !expandScriptEditor },
                    testTag = "toggle_script_editor_button"
                ) {
                    ProjectScriptEditorContent(
                        scriptText = scriptText,
                        onScriptChange = { scriptText = it },
                        onSave = { onSaveScript(projectId, scriptText, project.title, false) },
                        onRegenerate = { onRegenerateScript(projectId, tone, project.durationSeconds) },
                        onApproveAndContinue = { onSaveScript(projectId, scriptText, project.title, true) }
                    )
                }
            }

            if (detail.scenes.isNotEmpty()) {
                val assetBySceneId = detail.mediaAssets
                    .filter { !it.sceneId.isNullOrBlank() }
                    .associateBy { it.sceneId!! }
                item {
                    StudioSectionHeader(
                        title = "Scenes (${detail.scenes.size})",
                        subtitle = "Swap any single clip from connected sources or your device gallery"
                    )
                }
                items(detail.scenes, key = { it.id }) { scene ->
                    ProjectSceneItemCard(
                        scene = scene,
                        sceneAsset = assetBySceneId[scene.id],
                        onReplaceClipClick = { replacingScene = scene }
                    )
                }
                item {
                    Spacer(modifier = Modifier.height(16.dp))
                }
            }
        }
    }
}
