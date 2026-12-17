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
import androidx.compose.runtime.Stable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableDoubleStateOf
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
import com.example.core.network.CustomBgmTrackDto
import com.example.core.network.PublishProjectRequest
import com.example.core.network.ReplaceSceneMediaRequest
import com.example.core.network.RerenderProjectRequest
import com.example.core.network.SavedVoiceCastPresetDto
import com.example.core.network.SceneDto
import com.example.core.network.UpdateProjectSettingsRequest
import com.example.core.network.VoiceCastConfigDto
import com.example.ui.components.BrandingAndMixerSection
import com.example.ui.components.ReplaceClipSheet
import com.example.ui.components.SceneTimelineCard
import com.example.ui.components.StatusPill
import com.example.ui.components.StoryVoiceCastSection
import com.example.ui.components.StudioSectionHeader
import com.example.ui.components.StudioTimePickerDialog
import com.example.ui.components.SubtitleStyleSelectorSection
import com.example.ui.components.ThumbnailStudioCard
import com.example.ui.components.ViralProductionControlsSection
import com.example.ui.components.VisualPrecisionControlsSection
import com.example.ui.components.VoiceSelectorSection
import com.example.ui.components.buildUtcIsoFromLocalDateTime
import com.example.ui.components.countSpokenScriptWords
import com.example.ui.components.parseVoiceCastFromMap
import com.example.ui.components.shareVideoLink
import com.example.ui.theme.PipelineCyan
import com.example.ui.theme.SignalCrimson
import com.example.ui.theme.StudioAmber
import com.example.ui.theme.StudioEmerald
import com.example.ui.viewmodel.StudioUiState
import com.example.ui.viewmodel.VoiceSettingsUiState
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
    savedVoiceCastPresets: List<SavedVoiceCastPresetDto> = emptyList(),
    onLoadDetail: (String) -> Unit,
    onSaveScript: (projectId: String, narration: String, titleIdea: String?, approveAndContinue: Boolean) -> Unit,
    onRegenerateScript: (projectId: String, tone: String, durationSeconds: Int) -> Unit,
    onSaveSettingsAndRerender: (
        projectId: String,
        settingsRequest: UpdateProjectSettingsRequest,
        rerenderRequest: RerenderProjectRequest?
    ) -> Unit,
    onPublishProject: (projectId: String, request: PublishProjectRequest) -> Unit,
    onDownloadProject: (projectId: String, title: String, fallbackUrl: String?) -> Unit = { _, _, _ -> },
    onUploadCustomBgm: (name: String, audioBase64: String, mimeType: String, fileName: String, onUploaded: (CustomBgmTrackDto) -> Unit) -> Unit = { _, _, _, _, _ -> },
    onDeleteCustomBgm: (String) -> Unit = {},
    onSaveVoiceCastPreset: (name: String, cast: VoiceCastConfigDto) -> Unit = { _, _ -> },
    onDeleteVoiceCastPreset: (String) -> Unit = {},
    onPreviewVoice: (voiceId: String, provider: String, language: String, speed: Double, mood: String, fx: String) -> Unit = { _, _, _, _, _, _ -> },
    onPreviewCastMember: (voiceId: String, provider: String, language: String, speed: Double, roleType: String, mood: String) -> Unit = { _, _, _, _, _, _ -> },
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

    LaunchedEffect(projectId) {
        onLoadDetail(projectId)
    }

    val detail = uiState.selectedProjectDetail?.takeIf { it.project.id == projectId }
    val project = detail?.project
    val latestScript = detail?.scripts?.firstOrNull()

    val projectKey = project?.id
    val scriptKey = latestScript?.id
    val channelsKey = channels.size

    val editor = remember(projectKey, scriptKey, channelsKey) {
        buildProjectDetailEditorState(project, latestScript, channels)
    }

    var tone by remember { mutableStateOf("engaging") }
    var showDeleteDialog by remember(projectId) { mutableStateOf(false) }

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

    var replacingScene by remember(projectId) { mutableStateOf<SceneDto?>(null) }
    var regenerateVoiceOnRerender by remember { mutableStateOf(false) }
    var refetchMediaOnRerender by remember { mutableStateOf(false) }

    val computedPublishAtIso = if (editor.schedulePublishLater) {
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
        title = editor.publishTitle.trim().takeIf { it.isNotBlank() },
        description = editor.publishDescription.trim(),
        tags = editor.publishTagsCsv.split(",").map { it.trim() }.filter { it.isNotBlank() }.take(25),
        voiceProvider = editor.editVoiceProvider,
        voiceId = editor.editVoiceId,
        voiceSpeed = editor.editVoiceSpeed,
        voiceMood = editor.editVoiceMood,
        voiceFx = editor.editVoiceFx,
        subtitlePreset = editor.editSubtitlePreset,
        subtitlePosition = editor.editSubtitlePosition,
        subtitlesEnabled = editor.editSubtitlesEnabled,
        subtitleFont = editor.editSubtitleFont,
        subtitleScriptMode = editor.editSubtitleScriptMode,
        keywordEmphasis = editor.editKeywordEmphasis,
        visualMode = editor.editVisualMode,
        visualArtStyle = editor.editVisualArtStyle,
        visionVerify = editor.editVisionVerify,
        editingPace = editor.editEditingPace,
        bgmMood = editor.editBgmMood,
        customBgmTrackId = editor.editCustomBgmTrackId,
        sfxEnabled = editor.editSfxEnabled,
        colorGrade = editor.editColorGrade,
        whisperSync = editor.editWhisperSync,
        hookBannerEnabled = editor.editHookBannerEnabled,
        characterBible = editor.editCharacterBible.trim(),
        watermarkEnabled = editor.editWatermarkEnabled,
        watermarkText = editor.editWatermarkText.trim().ifBlank { "Yashora Reel Generator" },
        watermarkPosition = editor.editWatermarkPosition,
        watermarkOpacity = editor.editWatermarkOpacity,
        watermarkSize = editor.editWatermarkSize,
        outroBrandingEnabled = editor.editOutroBrandingEnabled,
        outroBrandingText = editor.editOutroBrandingText.trim().ifBlank { "Made by Yashora Reel Generator" },
        subscribeCtaEnabled = editor.editSubscribeCtaEnabled,
        narrationVolume = editor.editNarrationVolume,
        musicVolume = editor.editMusicVolume,
        sfxVolume = editor.editSfxVolume,
        duckingEnabled = editor.editDuckingEnabled,
        voiceCast = editor.editVoiceCast.takeIf { it.enabled && it.members.size >= 2 }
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
                    val isDownloadingThis = uiState.downloadingProjectId == project.id
                    ProjectVideoPreviewCard(
                        project = project,
                        videoUrl = project.videoSignedUrl,
                        isDownloading = isDownloadingThis,
                        downloadProgressPercent = if (isDownloadingThis) uiState.downloadProgressPercent else null,
                        onDownload = {
                            onDownloadProject(project.id, project.title, project.videoSignedUrl)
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
                        expanded = editor.expandPublishCard,
                        onToggle = { editor.expandPublishCard = !editor.expandPublishCard },
                        testTag = "toggle_publish_card_button",
                        accentBorderColor = if (isAwaitingReview) StudioEmerald else null
                    ) {
                        ProjectPublishCardContent(
                            isAwaitingReview = isAwaitingReview,
                            isLoading = uiState.isLoading,
                            publishTitle = editor.publishTitle,
                            publishDescription = editor.publishDescription,
                            publishTagsCsv = editor.publishTagsCsv,
                            publishPrivacy = editor.publishPrivacy,
                            channels = channels,
                            selectedChannelId = editor.selectedChannelId,
                            schedulePublishLater = editor.schedulePublishLater,
                            scheduledDateMillis = scheduledDateMillis,
                            scheduledHour = scheduledHour,
                            scheduledMinute = scheduledMinute,
                            computedPublishAtIso = computedPublishAtIso,
                            onTitleChange = { editor.publishTitle = it },
                            onDescriptionChange = { editor.publishDescription = it },
                            onTagsChange = { editor.publishTagsCsv = it },
                            onPrivacyChange = { editor.publishPrivacy = it },
                            onSelectChannel = { editor.selectedChannelId = it },
                            onScheduleLaterChange = { editor.schedulePublishLater = it },
                            onPickDate = { showDatePicker = true },
                            onPickTime = { showTimePicker = true },
                            onPublishClick = {
                                onPublishProject(
                                    projectId,
                                    PublishProjectRequest(
                                        title = editor.publishTitle.trim().takeIf { it.isNotBlank() },
                                        description = editor.publishDescription.trim(),
                                        tags = editor.publishTagsCsv.split(",").map { it.trim() }.filter { it.isNotBlank() }.take(25),
                                        privacyStatus = if (editor.schedulePublishLater) "private" else editor.publishPrivacy,
                                        scheduledPublishTime = computedPublishAtIso,
                                        youtubeAccountId = editor.selectedChannelId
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
                        expanded = editor.expandThumbnailStudio,
                        onToggle = { editor.expandThumbnailStudio = !editor.expandThumbnailStudio },
                        testTag = "toggle_thumbnail_studio_button"
                    ) {
                        ThumbnailStudioCard(
                            defaultHeadline = editor.publishTitle.ifBlank { project.title },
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
                val castLabel = if (editor.editVoiceCast.enabled && editor.editVoiceCast.members.size >= 2) {
                    "Cast (${editor.editVoiceCast.members.size} Voices)"
                } else {
                    "Voice: ${editor.editVoiceId}"
                }
                CollapsibleStudioCard(
                    title = "Voice, Story Cast, Subtitles & Branding",
                    subtitle = "$castLabel • Subtitles: ${editor.editSubtitlePreset.uppercase()} • Watermark & Outro",
                    icon = Icons.Rounded.Tune,
                    iconTint = PipelineCyan,
                    expanded = editor.expandCreativeStudio,
                    onToggle = { editor.expandCreativeStudio = !editor.expandCreativeStudio },
                    testTag = "toggle_creative_studio_button"
                ) {
                    VoiceSelectorSection(
                        selectedProvider = editor.editVoiceProvider,
                        selectedVoiceId = editor.editVoiceId,
                        voiceSpeed = editor.editVoiceSpeed,
                        onProviderChange = {
                            editor.editVoiceProvider = it
                            regenerateVoiceOnRerender = true
                        },
                        onVoiceChange = {
                            editor.editVoiceId = it
                            regenerateVoiceOnRerender = true
                        },
                        onSpeedChange = {
                            editor.editVoiceSpeed = it
                            regenerateVoiceOnRerender = true
                        },
                        voiceMood = editor.editVoiceMood,
                        voiceFx = editor.editVoiceFx,
                        onVoiceMoodChange = {
                            editor.editVoiceMood = it
                            regenerateVoiceOnRerender = true
                        },
                        onVoiceFxChange = {
                            editor.editVoiceFx = it
                        },
                        voices = voiceState.voices,
                        previewingVoiceId = voiceState.previewingVoiceId,
                        playingVoiceId = voiceState.playingVoiceId,
                        previewError = voiceState.previewError,
                        onPreviewVoice = { vid ->
                            onPreviewVoice(
                                vid,
                                editor.editVoiceProvider,
                                project.language,
                                editor.editVoiceSpeed,
                                editor.editVoiceMood,
                                editor.editVoiceFx
                            )
                        },
                        onStopPreview = onStopVoicePreview,
                        onOpenFullVoiceStudio = onOpenVoiceStudio
                    )
                    HorizontalDivider()
                    StoryVoiceCastSection(
                        voiceCast = editor.editVoiceCast,
                        voices = voiceState.voices,
                        onVoiceCastChange = {
                            editor.editVoiceCast = it
                            regenerateVoiceOnRerender = true
                        },
                        onPreviewMember = { vid, roleType, mood, spd ->
                            onPreviewCastMember(
                                vid,
                                editor.editVoiceProvider,
                                project.language,
                                spd,
                                roleType,
                                mood
                            )
                        },
                        previewingVoiceId = voiceState.previewingVoiceId,
                        playingVoiceId = voiceState.playingVoiceId,
                        onStopPreview = onStopVoicePreview,
                        savedPresets = savedVoiceCastPresets,
                        onSaveCastPreset = onSaveVoiceCastPreset,
                        onDeleteCastPreset = onDeleteVoiceCastPreset
                    )
                    HorizontalDivider()
                    SubtitleStyleSelectorSection(
                        enabled = editor.editSubtitlesEnabled,
                        selectedPreset = editor.editSubtitlePreset,
                        selectedPosition = editor.editSubtitlePosition,
                        onEnabledChange = { editor.editSubtitlesEnabled = it },
                        onPresetChange = { editor.editSubtitlePreset = it },
                        onPositionChange = { editor.editSubtitlePosition = it },
                        selectedFont = editor.editSubtitleFont,
                        selectedScriptMode = editor.editSubtitleScriptMode,
                        keywordEmphasis = editor.editKeywordEmphasis,
                        onFontChange = { editor.editSubtitleFont = it },
                        onScriptModeChange = { editor.editSubtitleScriptMode = it },
                        onKeywordEmphasisChange = { editor.editKeywordEmphasis = it },
                        voiceCast = editor.editVoiceCast
                    )
                    HorizontalDivider()
                    VisualPrecisionControlsSection(
                        visualMode = editor.editVisualMode,
                        visualArtStyle = editor.editVisualArtStyle,
                        visionVerify = editor.editVisionVerify,
                        onVisualModeChange = {
                            editor.editVisualMode = it
                            refetchMediaOnRerender = true
                        },
                        onVisualArtStyleChange = {
                            editor.editVisualArtStyle = it
                            refetchMediaOnRerender = true
                        },
                        onVisionVerifyChange = { editor.editVisionVerify = it }
                    )
                    HorizontalDivider()
                    ViralProductionControlsSection(
                        editingPace = editor.editEditingPace,
                        bgmMood = editor.editBgmMood,
                        sfxEnabled = editor.editSfxEnabled,
                        colorGrade = editor.editColorGrade,
                        whisperSync = editor.editWhisperSync,
                        hookBannerEnabled = editor.editHookBannerEnabled,
                        onEditingPaceChange = { editor.editEditingPace = it },
                        onBgmMoodChange = { editor.editBgmMood = it },
                        onSfxEnabledChange = { editor.editSfxEnabled = it },
                        onColorGradeChange = { editor.editColorGrade = it },
                        onWhisperSyncChange = { editor.editWhisperSync = it },
                        onHookBannerEnabledChange = { editor.editHookBannerEnabled = it },
                        customBgmTracks = uiState.customBgmTracks,
                        selectedCustomBgmTrackId = editor.editCustomBgmTrackId,
                        isUploadingBgm = uiState.isUploadingBgm,
                        onSelectCustomBgmTrack = { editor.editCustomBgmTrackId = it },
                        onUploadCustomBgm = { name, base64, mime, fname ->
                            onUploadCustomBgm(name, base64, mime, fname) { uploaded ->
                                editor.editCustomBgmTrackId = uploaded.id
                            }
                        },
                        onDeleteCustomBgm = { trackId ->
                            if (editor.editCustomBgmTrackId == trackId) editor.editCustomBgmTrackId = null
                            onDeleteCustomBgm(trackId)
                        },
                        onCustomBgmError = { msg -> onNotifyUser(msg, true) }
                    )
                    HorizontalDivider()
                    BrandingAndMixerSection(
                        watermarkText = editor.editWatermarkText,
                        subscribeCtaEnabled = editor.editSubscribeCtaEnabled,
                        characterBible = editor.editCharacterBible,
                        narrationVolume = editor.editNarrationVolume,
                        musicVolume = editor.editMusicVolume,
                        sfxVolume = editor.editSfxVolume,
                        duckingEnabled = editor.editDuckingEnabled,
                        onWatermarkTextChange = { editor.editWatermarkText = it },
                        onSubscribeCtaChange = { editor.editSubscribeCtaEnabled = it },
                        onCharacterBibleChange = { editor.editCharacterBible = it },
                        onNarrationVolumeChange = { editor.editNarrationVolume = it },
                        onMusicVolumeChange = { editor.editMusicVolume = it },
                        onSfxVolumeChange = { editor.editSfxVolume = it },
                        onDuckingEnabledChange = { editor.editDuckingEnabled = it },
                        watermarkEnabled = editor.editWatermarkEnabled,
                        watermarkPosition = editor.editWatermarkPosition,
                        watermarkOpacity = editor.editWatermarkOpacity,
                        watermarkSize = editor.editWatermarkSize,
                        outroBrandingEnabled = editor.editOutroBrandingEnabled,
                        outroBrandingText = editor.editOutroBrandingText,
                        onWatermarkEnabledChange = { editor.editWatermarkEnabled = it },
                        onWatermarkPositionChange = { editor.editWatermarkPosition = it },
                        onWatermarkOpacityChange = { editor.editWatermarkOpacity = it },
                        onWatermarkSizeChange = { editor.editWatermarkSize = it },
                        onOutroBrandingEnabledChange = { editor.editOutroBrandingEnabled = it },
                        onOutroBrandingTextChange = { editor.editOutroBrandingText = it }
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
                val wordCount = remember(editor.scriptText) { countSpokenScriptWords(editor.scriptText) }
                val isAwaitingScriptApproval =
                    project.status == "awaiting_approval" || project.status == "awaiting_script_approval"
                val verMap = project.uploadConfig?.get("script_verification") as? Map<*, *>
                val verVerified = verMap?.get("verified") as? Boolean
                val verConfidence = (verMap?.get("confidence_score") as? Number)?.toInt()
                val verIssues = (verMap?.get("issues") as? List<*>)
                    ?.mapNotNull { it?.toString()?.takeIf { s -> s.isNotBlank() } }
                    .orEmpty()
                val verNote = verMap?.get("corrected_facts_note")?.toString().orEmpty()

                CollapsibleStudioCard(
                    title = if (isAwaitingScriptApproval)
                        "Review & Approve Script (v${latestScript?.version ?: 1})"
                    else
                        "Script Editor (v${latestScript?.version ?: 1})",
                    subtitle = if (verVerified == false)
                        "Paused before video creation • Tap to inspect accuracy & approve"
                    else if (verConfidence != null)
                        "$wordCount words • Fact-checked $verConfidence%"
                    else
                        "$wordCount spoken words • Tap to view or edit narration",
                    icon = Icons.Rounded.Description,
                    iconTint = if (isAwaitingScriptApproval && verVerified != true) StudioAmber else StudioEmerald,
                    expanded = editor.expandScriptEditor,
                    onToggle = { editor.expandScriptEditor = !editor.expandScriptEditor },
                    testTag = "toggle_script_editor_button",
                    accentBorderColor = if (isAwaitingScriptApproval) StudioAmber else null
                ) {
                    ProjectScriptEditorContent(
                        scriptText = editor.scriptText,
                        isAwaitingScriptApproval = isAwaitingScriptApproval,
                        verificationVerified = verVerified,
                        verificationConfidence = verConfidence,
                        verificationIssues = verIssues,
                        correctedFactsNote = verNote,
                        onScriptChange = { editor.scriptText = it },
                        onSave = { onSaveScript(projectId, editor.scriptText, project.title, false) },
                        onRegenerate = { onRegenerateScript(projectId, tone, project.durationSeconds) },
                        onApproveAndContinue = { onSaveScript(projectId, editor.scriptText, project.title, true) }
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

@Stable
private class ProjectDetailEditorState(
    scriptText: String,
    publishTitle: String,
    publishDescription: String,
    publishTagsCsv: String,
    publishPrivacy: String,
    selectedChannelId: String?,
    schedulePublishLater: Boolean,
    editVoiceProvider: String,
    editVoiceId: String,
    editVoiceSpeed: Double,
    editVoiceMood: String,
    editVoiceFx: String,
    editVoiceCast: VoiceCastConfigDto,
    editSubtitlesEnabled: Boolean,
    editSubtitlePreset: String,
    editSubtitlePosition: String,
    editSubtitleFont: String,
    editSubtitleScriptMode: String,
    editKeywordEmphasis: Boolean,
    editVisualMode: String,
    editVisualArtStyle: String,
    editVisionVerify: Boolean,
    editEditingPace: String,
    editBgmMood: String,
    editCustomBgmTrackId: String?,
    editSfxEnabled: Boolean,
    editColorGrade: String,
    editWhisperSync: Boolean,
    editHookBannerEnabled: Boolean,
    editWatermarkEnabled: Boolean,
    editWatermarkText: String,
    editWatermarkPosition: String,
    editWatermarkOpacity: Double,
    editWatermarkSize: String,
    editOutroBrandingEnabled: Boolean,
    editOutroBrandingText: String,
    editSubscribeCtaEnabled: Boolean,
    editCharacterBible: String,
    editNarrationVolume: Double,
    editMusicVolume: Double,
    editSfxVolume: Double,
    editDuckingEnabled: Boolean,
    expandPublishCard: Boolean,
    expandThumbnailStudio: Boolean,
    expandCreativeStudio: Boolean,
    expandScriptEditor: Boolean
) {
    var scriptText by mutableStateOf(scriptText)
    var publishTitle by mutableStateOf(publishTitle)
    var publishDescription by mutableStateOf(publishDescription)
    var publishTagsCsv by mutableStateOf(publishTagsCsv)
    var publishPrivacy by mutableStateOf(publishPrivacy)
    var selectedChannelId by mutableStateOf(selectedChannelId)
    var schedulePublishLater by mutableStateOf(schedulePublishLater)
    var editVoiceProvider by mutableStateOf(editVoiceProvider)
    var editVoiceId by mutableStateOf(editVoiceId)
    var editVoiceSpeed by mutableDoubleStateOf(editVoiceSpeed)
    var editVoiceMood by mutableStateOf(editVoiceMood)
    var editVoiceFx by mutableStateOf(editVoiceFx)
    var editVoiceCast by mutableStateOf(editVoiceCast)
    var editSubtitlesEnabled by mutableStateOf(editSubtitlesEnabled)
    var editSubtitlePreset by mutableStateOf(editSubtitlePreset)
    var editSubtitlePosition by mutableStateOf(editSubtitlePosition)
    var editSubtitleFont by mutableStateOf(editSubtitleFont)
    var editSubtitleScriptMode by mutableStateOf(editSubtitleScriptMode)
    var editKeywordEmphasis by mutableStateOf(editKeywordEmphasis)
    var editVisualMode by mutableStateOf(editVisualMode)
    var editVisualArtStyle by mutableStateOf(editVisualArtStyle)
    var editVisionVerify by mutableStateOf(editVisionVerify)
    var editEditingPace by mutableStateOf(editEditingPace)
    var editBgmMood by mutableStateOf(editBgmMood)
    var editCustomBgmTrackId by mutableStateOf(editCustomBgmTrackId)
    var editSfxEnabled by mutableStateOf(editSfxEnabled)
    var editColorGrade by mutableStateOf(editColorGrade)
    var editWhisperSync by mutableStateOf(editWhisperSync)
    var editHookBannerEnabled by mutableStateOf(editHookBannerEnabled)
    var editWatermarkEnabled by mutableStateOf(editWatermarkEnabled)
    var editWatermarkText by mutableStateOf(editWatermarkText)
    var editWatermarkPosition by mutableStateOf(editWatermarkPosition)
    var editWatermarkOpacity by mutableDoubleStateOf(editWatermarkOpacity)
    var editWatermarkSize by mutableStateOf(editWatermarkSize)
    var editOutroBrandingEnabled by mutableStateOf(editOutroBrandingEnabled)
    var editOutroBrandingText by mutableStateOf(editOutroBrandingText)
    var editSubscribeCtaEnabled by mutableStateOf(editSubscribeCtaEnabled)
    var editCharacterBible by mutableStateOf(editCharacterBible)
    var editNarrationVolume by mutableDoubleStateOf(editNarrationVolume)
    var editMusicVolume by mutableDoubleStateOf(editMusicVolume)
    var editSfxVolume by mutableDoubleStateOf(editSfxVolume)
    var editDuckingEnabled by mutableStateOf(editDuckingEnabled)
    var expandPublishCard by mutableStateOf(expandPublishCard)
    var expandThumbnailStudio by mutableStateOf(expandThumbnailStudio)
    var expandCreativeStudio by mutableStateOf(expandCreativeStudio)
    var expandScriptEditor by mutableStateOf(expandScriptEditor)
}

private fun buildProjectDetailEditorState(
    project: com.example.core.network.ProjectDto?,
    latestScript: com.example.core.network.ScriptDto?,
    channels: List<CachedYouTubeChannelEntity>
): ProjectDetailEditorState {
    val seoMap = project?.seoMetadata.orEmpty()
    val uploadMap = project?.uploadConfig.orEmpty()
    val subMap = project?.subtitleStyle.orEmpty()
    val musicMap = project?.musicConfig.orEmpty()
    val tagsList = (seoMap["tags"] as? List<*>)?.mapNotNull { it?.toString() }.orEmpty()
    val existingCh = uploadMap["youtube_account_id"]?.toString()?.takeIf { it.isNotBlank() }
    val defaultCh = existingCh ?: channels.firstOrNull { it.isDefault }?.id ?: channels.firstOrNull()?.id
    val status = project?.status

    return ProjectDetailEditorState(
        scriptText = latestScript?.narrationText ?: latestScript?.scriptText ?: "",
        publishTitle = (seoMap["title"] as? String)?.ifBlank { project?.title } ?: project?.title ?: "",
        publishDescription = seoMap["description"]?.toString().orEmpty(),
        publishTagsCsv = tagsList.joinToString(", "),
        publishPrivacy = uploadMap["privacy_status"]?.toString()?.ifBlank { "private" } ?: "private",
        selectedChannelId = defaultCh,
        schedulePublishLater = false,
        editVoiceProvider = project?.voiceProvider ?: "gemini_tts",
        editVoiceId = project?.voiceId?.ifBlank { "Charon" } ?: "Charon",
        editVoiceSpeed = project?.voiceSpeed ?: 1.0,
        editVoiceMood = uploadMap["voice_mood"]?.toString()?.ifBlank { "auto" } ?: "auto",
        editVoiceFx = uploadMap["voice_fx"]?.toString()?.ifBlank { "studio_clean" } ?: "studio_clean",
        editVoiceCast = parseVoiceCastFromMap(uploadMap["voice_cast"]),
        editSubtitlesEnabled = subMap["enabled"] as? Boolean ?: true,
        editSubtitlePreset = subMap["preset"]?.toString()?.ifBlank { "mrbeast" } ?: "mrbeast",
        editSubtitlePosition = subMap["position"]?.toString()?.ifBlank { "bottom_safe" } ?: "bottom_safe",
        editSubtitleFont = subMap["font_style"]?.toString()?.ifBlank { null }
            ?: uploadMap["subtitle_font"]?.toString()?.ifBlank { "auto" }
            ?: "auto",
        editSubtitleScriptMode = subMap["script_mode"]?.toString()?.ifBlank { null }
            ?: uploadMap["subtitle_script_mode"]?.toString()?.ifBlank { "original" }
            ?: "original",
        editKeywordEmphasis = (subMap["keyword_emphasis"] as? Boolean)
            ?: (uploadMap["keyword_emphasis"] as? Boolean)
            ?: true,
        editVisualMode = uploadMap["visual_mode"]?.toString()?.ifBlank { "auto_hybrid" } ?: "auto_hybrid",
        editVisualArtStyle = uploadMap["visual_art_style"]?.toString()?.ifBlank { "auto" } ?: "auto",
        editVisionVerify = uploadMap["vision_verify"] as? Boolean ?: true,
        editEditingPace = uploadMap["editing_pace"]?.toString()?.ifBlank { "viral_fast" } ?: "viral_fast",
        editBgmMood = uploadMap["bgm_mood"]?.toString()?.ifBlank { "auto" } ?: "auto",
        editCustomBgmTrackId = musicMap["custom_track_id"]?.toString()?.takeIf { it.isNotBlank() },
        editSfxEnabled = uploadMap["sfx_enabled"] as? Boolean ?: true,
        editColorGrade = uploadMap["color_grade"]?.toString()?.ifBlank { "vibrant" } ?: "vibrant",
        editWhisperSync = uploadMap["whisper_sync"] as? Boolean ?: true,
        editHookBannerEnabled = uploadMap["hook_banner"] as? Boolean ?: true,
        editWatermarkEnabled = uploadMap["watermark_enabled"] as? Boolean ?: true,
        editWatermarkText = uploadMap["watermark_text"]?.toString()?.ifBlank { "Yashora Reel Generator" }
            ?: "Yashora Reel Generator",
        editWatermarkPosition = uploadMap["watermark_position"]?.toString()?.ifBlank { "top_right" } ?: "top_right",
        editWatermarkOpacity = (uploadMap["watermark_opacity"] as? Number)?.toDouble()?.coerceIn(0.35, 1.0) ?: 0.92,
        editWatermarkSize = uploadMap["watermark_size"]?.toString()?.ifBlank { "medium" } ?: "medium",
        editOutroBrandingEnabled = uploadMap["outro_branding_enabled"] as? Boolean ?: true,
        editOutroBrandingText = uploadMap["outro_branding_text"]?.toString()?.ifBlank { "Made by Yashora Reel Generator" }
            ?: "Made by Yashora Reel Generator",
        editSubscribeCtaEnabled = uploadMap["subscribe_cta_enabled"] as? Boolean ?: false,
        editCharacterBible = uploadMap["character_bible"]?.toString().orEmpty(),
        editNarrationVolume = (musicMap["narration_volume"] as? Number)?.toDouble() ?: 1.05,
        editMusicVolume = (musicMap["music_volume"] as? Number)?.toDouble() ?: 0.16,
        editSfxVolume = (musicMap["sfx_volume"] as? Number)?.toDouble() ?: 1.0,
        editDuckingEnabled = musicMap["ducking_enabled"] as? Boolean ?: true,
        expandPublishCard = status == "ready_for_review",
        expandThumbnailStudio = false,
        expandCreativeStudio = false,
        expandScriptEditor = status == "draft" || status == "awaiting_approval" || status == "awaiting_script_approval"
    )
}
