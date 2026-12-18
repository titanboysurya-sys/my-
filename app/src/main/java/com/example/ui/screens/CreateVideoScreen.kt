package com.example.ui.screens

import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.ExperimentalLayoutApi
import androidx.compose.foundation.layout.FlowRow
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.rounded.AutoAwesome
import androidx.compose.material.icons.rounded.ExpandLess
import androidx.compose.material.icons.rounded.ExpandMore
import androidx.compose.material.icons.rounded.FlashOn
import androidx.compose.material.icons.rounded.Groups
import androidx.compose.material.icons.rounded.Layers
import androidx.compose.material.icons.rounded.Person
import androidx.compose.material.icons.rounded.RocketLaunch
import androidx.compose.material.icons.rounded.Tune
import androidx.compose.material3.Button
import androidx.compose.material3.ButtonDefaults
import androidx.compose.material3.Card
import androidx.compose.material3.CardDefaults
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material3.DatePicker
import androidx.compose.material3.DatePickerDialog
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.FilterChip
import androidx.compose.material3.Icon
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedButton
import androidx.compose.material3.Switch
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.material3.rememberDatePickerState
import androidx.compose.runtime.Composable
import androidx.compose.ui.Alignment
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.mutableLongStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.unit.dp
import com.example.core.database.CachedYouTubeChannelEntity
import com.example.core.datastore.StudioAppSettings
import com.example.core.network.BulkCreateProjectsRequest
import com.example.core.network.CreateProjectRequest
import com.example.core.network.CustomBgmTrackDto
import com.example.core.network.SavedVoiceCastPresetDto
import com.example.core.network.TopicResearchRequest
import com.example.core.network.VoiceCastConfigDto
import com.example.ui.components.BrandingAndMixerSection
import com.example.ui.components.StoryVoiceCastSection
import com.example.ui.components.StudioSectionHeader
import com.example.ui.components.StudioTimePickerDialog
import com.example.ui.components.SubtitleStyleSelectorSection
import com.example.ui.components.VideoWatermarkQuickToggleRow
import com.example.ui.components.ViralProductionControlsSection
import com.example.ui.components.VisualPrecisionControlsSection
import com.example.ui.components.VoiceSelectorSection
import com.example.ui.components.buildAutoCastFromDetectedSpeakers
import com.example.ui.components.buildUtcIsoFromLocalDateTime
import com.example.ui.components.countSpokenScriptWords
import com.example.ui.components.defaultCountryForLanguage
import com.example.ui.components.defaultFamilyStoryCast
import com.example.ui.components.deserializeVoiceCastFromJson
import com.example.ui.components.serializeVoiceCastToJson
import com.example.ui.i18n.UiLanguageTogglePill
import com.example.ui.i18n.rememberStudioCopy
import com.example.ui.theme.PipelineCyan
import com.example.ui.theme.SignalCrimson
import com.example.ui.theme.StudioEmerald
import com.example.ui.viewmodel.ScriptDraftTransfer
import com.example.ui.viewmodel.StudioUiState
import com.example.ui.viewmodel.VoiceSettingsUiState
import java.util.Calendar
import java.util.TimeZone

val ALL_STUDIO_NICHES = listOf(
    "Facts", "Cartoon", "History", "Technology", "AI News", "Educational", "Comedy",
    "Motivation", "Stories", "Science", "Business", "Finance",
    "Entertainment", "Travel", "Documentary"
)

val STUDIO_LANGUAGES = listOf(
    "en" to "English",
    "hi" to "Hindi (हिंदी)",
    "hinglish" to "Hinglish",
    "es" to "Spanish",
    "fr" to "French",
    "de" to "German",
    "ja" to "Japanese",
    "pt" to "Portuguese"
)

val STUDIO_CONTENT_STYLES = listOf(
    "documentary", "cartoon", "storytelling", "fast_facts", "explainer", "news_brief", "cinematic"
)

@OptIn(ExperimentalMaterial3Api::class, ExperimentalLayoutApi::class)
@Composable
fun CreateVideoScreen(
    settings: StudioAppSettings,
    uiState: StudioUiState,
    voiceState: VoiceSettingsUiState,
    channels: List<CachedYouTubeChannelEntity> = emptyList(),
    savedVoiceCastPresets: List<SavedVoiceCastPresetDto> = emptyList(),
    onResearchTopics: (TopicResearchRequest) -> Unit,
    onSelectVoice: (String) -> Unit,
    onSetVoiceProvider: (String) -> Unit,
    onSetVoiceSpeed: (Double) -> Unit,
    onSetVoiceMood: (String) -> Unit = {},
    onSetVoiceFx: (String) -> Unit = {},
    onPreviewVoice: (voiceId: String, provider: String, language: String, speed: Double) -> Unit,
    onPreviewCastMember: (voiceId: String, provider: String, language: String, speed: Double, roleType: String, mood: String) -> Unit = { _, _, _, _, _, _ -> },
    onStopVoicePreview: () -> Unit,
    onOpenVoiceStudio: () -> Unit,
    onOpenScriptStudio: () -> Unit = {},
    pendingScriptTransfer: ScriptDraftTransfer? = null,
    onConsumeScriptTransfer: () -> Unit = {},
    onToggleDefaultWatermark: (Boolean) -> Unit = {},
    onUploadCustomBgm: (name: String, audioBase64: String, mimeType: String, fileName: String, onUploaded: (CustomBgmTrackDto) -> Unit) -> Unit = { _, _, _, _, _ -> },
    onDeleteCustomBgm: (String) -> Unit = {},
    onSaveVoiceCastPreset: (name: String, cast: VoiceCastConfigDto) -> Unit = { _, _ -> },
    onDeleteVoiceCastPreset: (String) -> Unit = {},
    onNotifyUser: (message: String, isError: Boolean) -> Unit = { _, _ -> },
    onSwitchUiLanguage: (String) -> Unit = {},
    onToggleQuickCreateMode: (Boolean) -> Unit = {},
    onGenerateVideo: (CreateProjectRequest) -> Unit,
    onGenerateBulkSeries: (BulkCreateProjectsRequest) -> Unit = {}
) {
    val copy = rememberStudioCopy(settings.uiLanguage)
    val isQuickMode = settings.quickCreateMode
    var showProControlsInQuick by rememberSaveable { mutableStateOf(false) }
    var scriptMode by rememberSaveable { mutableStateOf("ai") }
    var customScript by rememberSaveable { mutableStateOf("") }
    var customScriptError by rememberSaveable { mutableStateOf(false) }
    var bulkSeriesName by rememberSaveable { mutableStateOf("") }
    var bulkTopicsText by rememberSaveable { mutableStateOf("") }
    var bulkTopicsError by rememberSaveable { mutableStateOf(false) }
    var bulkScheduleIntervalHours by rememberSaveable { mutableIntStateOf(24) }
    var topic by rememberSaveable { mutableStateOf("") }
    var selectedNiche by rememberSaveable { mutableStateOf("Facts") }
    var selectedLanguage by rememberSaveable { mutableStateOf(settings.appLanguage) }
    var selectedFormat by rememberSaveable { mutableStateOf(settings.defaultFormat) }
    var selectedDuration by rememberSaveable { mutableIntStateOf(60) }
    var selectedStyle by rememberSaveable { mutableStateOf("documentary") }
    var selectedTopicType by rememberSaveable { mutableStateOf("evergreen") }
    var selectedQuality by rememberSaveable { mutableStateOf(settings.defaultQuality) }
    var subtitlesEnabled by rememberSaveable { mutableStateOf(true) }
    var selectedSubtitlePreset by rememberSaveable { mutableStateOf("mrbeast") }
    var selectedSubtitlePosition by rememberSaveable { mutableStateOf("bottom_safe") }
    var selectedSubtitleFont by rememberSaveable { mutableStateOf("auto") }
    var selectedSubtitleScriptMode by rememberSaveable { mutableStateOf("original") }
    var keywordEmphasis by rememberSaveable { mutableStateOf(true) }
    var selectedVisualMode by rememberSaveable { mutableStateOf("auto_hybrid") }
    var selectedVisualArtStyle by rememberSaveable { mutableStateOf("auto") }
    var visionVerify by rememberSaveable { mutableStateOf(true) }
    var editingPace by rememberSaveable { mutableStateOf("viral_fast") }
    var bgmMood by rememberSaveable { mutableStateOf("auto") }
    var selectedCustomBgmTrackId by rememberSaveable { mutableStateOf<String?>(null) }
    var sfxEnabled by rememberSaveable { mutableStateOf(true) }
    var colorGrade by rememberSaveable { mutableStateOf("vibrant") }
    var whisperSync by rememberSaveable { mutableStateOf(true) }
    var hookStyle by rememberSaveable { mutableStateOf("viral_retention") }
    var hookBannerEnabled by rememberSaveable { mutableStateOf(true) }
    var watermarkEnabled by rememberSaveable { mutableStateOf(settings.watermarkEnabled) }
    var watermarkText by rememberSaveable { mutableStateOf("Yashora Reel Generator") }
    var watermarkPosition by rememberSaveable { mutableStateOf("top_right") }
    var watermarkOpacity by rememberSaveable { mutableStateOf(0.92) }
    var watermarkSize by rememberSaveable { mutableStateOf("medium") }
    var outroBrandingEnabled by rememberSaveable { mutableStateOf(settings.watermarkEnabled) }
    var outroBrandingText by rememberSaveable { mutableStateOf("Made by Yashora Reel Generator") }
    var subscribeCtaEnabled by rememberSaveable { mutableStateOf(false) }
    var characterBible by rememberSaveable { mutableStateOf("") }
    var voiceCastJson by rememberSaveable {
        mutableStateOf(serializeVoiceCastToJson(defaultFamilyStoryCast(enabled = false)))
    }
    var voiceCast by remember {
        mutableStateOf(
            deserializeVoiceCastFromJson(voiceCastJson) ?: defaultFamilyStoryCast(enabled = false)
        )
    }
    val updateVoiceCast: (com.example.core.network.VoiceCastConfigDto) -> Unit = { updated ->
        voiceCast = updated
        voiceCastJson = serializeVoiceCastToJson(updated)
    }
    LaunchedEffect(settings.watermarkEnabled) {
        watermarkEnabled = settings.watermarkEnabled
        outroBrandingEnabled = settings.watermarkEnabled
    }
    LaunchedEffect(pendingScriptTransfer) {
        val transfer = pendingScriptTransfer ?: return@LaunchedEffect
        scriptMode = "custom"
        customScript = transfer.script
        customScriptError = false
        if (transfer.title.isNotBlank() && transfer.title != "Untitled Script Project") {
            topic = transfer.title
        }
        if (STUDIO_LANGUAGES.any { it.first == transfer.language }) {
            selectedLanguage = transfer.language
        }
        if (ALL_STUDIO_NICHES.any { it.equals(transfer.niche, ignoreCase = true) }) {
            selectedNiche = ALL_STUDIO_NICHES.first { it.equals(transfer.niche, ignoreCase = true) }
        }
        selectedDuration = transfer.durationSeconds.coerceIn(15, 1800)
        if (transfer.voiceCast != null && transfer.voiceCast.enabled && transfer.voiceCast.members.size >= 2) {
            updateVoiceCast(transfer.voiceCast)
        }
        if (!transfer.characterBible.isNullOrBlank()) {
            characterBible = transfer.characterBible
        }
        onConsumeScriptTransfer()
    }
    var narrationVolume by rememberSaveable { mutableStateOf(1.05) }
    var musicVolume by rememberSaveable { mutableStateOf(0.16) }
    var sfxVolume by rememberSaveable { mutableStateOf(1.0) }
    var duckingEnabled by rememberSaveable { mutableStateOf(true) }
    var autoProduce by rememberSaveable { mutableStateOf(true) }
    var autoUpload by rememberSaveable { mutableStateOf(false) }
    var reviewBeforeUpload by rememberSaveable { mutableStateOf(true) }
    var privacyStatus by rememberSaveable { mutableStateOf("private") }

    val defaultChannelId = channels.firstOrNull { it.isDefault }?.id ?: channels.firstOrNull()?.id
    var selectedChannelId by rememberSaveable { mutableStateOf(defaultChannelId) }
    LaunchedEffect(channels) {
        if (selectedChannelId == null || channels.none { it.id == selectedChannelId }) {
            selectedChannelId = channels.firstOrNull { it.isDefault }?.id ?: channels.firstOrNull()?.id
        }
    }

    var schedulePublishLater by rememberSaveable { mutableStateOf(false) }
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
    var scheduledDateMillis by rememberSaveable { mutableLongStateOf(initialUtcDateMillis) }
    var scheduledHour by rememberSaveable { mutableIntStateOf(initialScheduleCal.get(Calendar.HOUR_OF_DAY)) }
    var scheduledMinute by rememberSaveable { mutableIntStateOf(initialScheduleCal.get(Calendar.MINUTE)) }
    var showDatePicker by remember { mutableStateOf(false) }
    var showTimePicker by remember { mutableStateOf(false) }

    val computedPublishAtIso = if (autoUpload && schedulePublishLater) {
        buildUtcIsoFromLocalDateTime(scheduledDateMillis, scheduledHour, scheduledMinute)
    } else null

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
            title = "Select Publish Time",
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

    LazyColumn(
        modifier = Modifier
            .fillMaxSize()
            .testTag("create_video_screen"),
        contentPadding = PaddingValues(16.dp),
        verticalArrangement = Arrangement.spacedBy(16.dp)
    ) {
        item {
            StudioSectionHeader(
                title = copy.createHeaderTitle,
                subtitle = copy.createHeaderSubtitle,
                trailing = {
                    UiLanguageTogglePill(
                        currentUiLanguage = settings.uiLanguage,
                        onSelectLanguage = onSwitchUiLanguage
                    )
                }
            )
        }

        item {
            Card(
                shape = MaterialTheme.shapes.medium,
                colors = CardDefaults.cardColors(containerColor = MaterialTheme.colorScheme.surface),
                border = BorderStroke(
                    1.dp,
                    if (isQuickMode) PipelineCyan.copy(alpha = 0.55f) else MaterialTheme.colorScheme.outline
                )
            ) {
                Column(
                    modifier = Modifier.padding(14.dp),
                    verticalArrangement = Arrangement.spacedBy(8.dp)
                ) {
                    FlowRow(
                        horizontalArrangement = Arrangement.spacedBy(8.dp),
                        verticalArrangement = Arrangement.spacedBy(6.dp)
                    ) {
                        FilterChip(
                            selected = isQuickMode,
                            onClick = { onToggleQuickCreateMode(true) },
                            leadingIcon = {
                                Icon(
                                    imageVector = Icons.Rounded.FlashOn,
                                    contentDescription = null,
                                    modifier = Modifier.size(16.dp)
                                )
                            },
                            label = { Text(copy.quickModeLabel) },
                            modifier = Modifier.testTag("create_quick_mode_chip")
                        )
                        FilterChip(
                            selected = !isQuickMode,
                            onClick = { onToggleQuickCreateMode(false) },
                            leadingIcon = {
                                Icon(
                                    imageVector = Icons.Rounded.Tune,
                                    contentDescription = null,
                                    modifier = Modifier.size(16.dp)
                                )
                            },
                            label = { Text(copy.proModeLabel) },
                            modifier = Modifier.testTag("create_pro_mode_chip")
                        )
                    }
                    if (isQuickMode) {
                        Text(
                            text = copy.quickModeHint,
                            style = MaterialTheme.typography.bodySmall,
                            color = MaterialTheme.colorScheme.onSurfaceVariant
                        )
                    }
                }
            }
        }

        item {
            CreateScriptSourceCard(
                scriptMode = scriptMode,
                topic = topic,
                customScript = customScript,
                customScriptError = customScriptError,
                bulkSeriesName = bulkSeriesName,
                bulkTopicsText = bulkTopicsText,
                bulkTopicsError = bulkTopicsError,
                bulkScheduleIntervalHours = bulkScheduleIntervalHours,
                selectedTopicType = selectedTopicType,
                isResearchingTopics = uiState.isResearchingTopics,
                topicSuggestions = uiState.topicSuggestions,
                onScriptModeChange = {
                    scriptMode = it
                    customScriptError = false
                    bulkTopicsError = false
                },
                onTopicChange = { topic = it },
                onCustomScriptChange = {
                    customScript = it
                    if (customScriptError && it.trim().length >= 10) customScriptError = false
                },
                onBulkSeriesNameChange = { bulkSeriesName = it },
                onBulkTopicsTextChange = {
                    bulkTopicsText = it
                    if (bulkTopicsError) bulkTopicsError = false
                },
                onBulkScheduleIntervalChange = { bulkScheduleIntervalHours = it },
                onTopicTypeChange = { selectedTopicType = it },
                onResearchClick = { count ->
                    onResearchTopics(
                        TopicResearchRequest(
                            niche = selectedNiche,
                            language = selectedLanguage,
                            audienceCountry = defaultCountryForLanguage(selectedLanguage),
                            contentStyle = selectedStyle,
                            durationSeconds = selectedDuration,
                            topicType = selectedTopicType,
                            count = count
                        )
                    )
                },
                onFillBulkFromResearch = {
                    bulkTopicsText = uiState.topicSuggestions.take(7).joinToString("\n") { it.topic }
                },
                onOpenScriptStudio = onOpenScriptStudio,
                voiceCastEnabled = voiceCast.enabled,
                onAutoEnableVoiceCastFromScript = { detectedSpeakers ->
                    updateVoiceCast(buildAutoCastFromDetectedSpeakers(detectedSpeakers))
                }
            )
        }

        item {
            CreateNicheLanguageCard(
                selectedNiche = selectedNiche,
                selectedLanguage = selectedLanguage,
                onNicheChange = { selectedNiche = it },
                onLanguageChange = { selectedLanguage = it }
            )
        }

        item {
            CreateFormatDurationCard(
                scriptMode = scriptMode,
                customScript = customScript,
                selectedFormat = selectedFormat,
                selectedQuality = selectedQuality,
                selectedDuration = selectedDuration,
                selectedStyle = selectedStyle,
                onFormatChange = { selectedFormat = it },
                onQualityChange = { selectedQuality = it },
                onDurationChange = { selectedDuration = it },
                onStyleChange = { selectedStyle = it }
            )
        }

        if (isQuickMode) {
            item {
                Card(
                    shape = MaterialTheme.shapes.medium,
                    colors = CardDefaults.cardColors(containerColor = MaterialTheme.colorScheme.surface),
                    border = BorderStroke(1.dp, StudioEmerald.copy(alpha = 0.5f))
                ) {
                    Column(
                        modifier = Modifier.padding(16.dp),
                        verticalArrangement = Arrangement.spacedBy(12.dp)
                    ) {
                        FlowRow(
                            horizontalArrangement = Arrangement.spacedBy(8.dp),
                            verticalArrangement = Arrangement.spacedBy(6.dp)
                        ) {
                            FilterChip(
                                selected = !voiceCast.enabled,
                                onClick = { updateVoiceCast(voiceCast.copy(enabled = false)) },
                                leadingIcon = {
                                    Icon(Icons.Rounded.Person, contentDescription = null, modifier = Modifier.size(16.dp))
                                },
                                label = { Text(copy.quickVoiceSingleLabel) },
                                modifier = Modifier.testTag("create_quick_voice_single")
                            )
                            FilterChip(
                                selected = voiceCast.enabled,
                                onClick = {
                                    val cast = if (voiceCast.members.size >= 2) {
                                        voiceCast.copy(enabled = true)
                                    } else {
                                        defaultFamilyStoryCast(enabled = true)
                                    }
                                    updateVoiceCast(cast)
                                },
                                leadingIcon = {
                                    Icon(Icons.Rounded.Groups, contentDescription = null, modifier = Modifier.size(16.dp))
                                },
                                label = { Text(copy.quickVoiceMultiLabel) },
                                modifier = Modifier.testTag("create_quick_voice_multi")
                            )
                        }

                        if (voiceCast.enabled) {
                            Text(
                                text = voiceCast.members.joinToString(" • ") { "${it.speaker} (${it.voiceId})" },
                                style = MaterialTheme.typography.labelSmall,
                                color = StudioEmerald
                            )
                        }

                        Row(
                            modifier = Modifier.fillMaxWidth(),
                            horizontalArrangement = Arrangement.SpaceBetween,
                            verticalAlignment = Alignment.CenterVertically
                        ) {
                            Row(
                                verticalAlignment = Alignment.CenterVertically,
                                horizontalArrangement = Arrangement.spacedBy(8.dp),
                                modifier = Modifier.weight(1f).padding(end = 8.dp)
                            ) {
                                Icon(
                                    imageVector = Icons.Rounded.AutoAwesome,
                                    contentDescription = null,
                                    tint = PipelineCyan,
                                    modifier = Modifier.size(20.dp)
                                )
                                Column {
                                    Text(
                                        text = copy.quickVisualMotionTitle,
                                        style = MaterialTheme.typography.titleSmall
                                    )
                                    Text(
                                        text = copy.quickVisualMotionDesc,
                                        style = MaterialTheme.typography.bodySmall,
                                        color = MaterialTheme.colorScheme.onSurfaceVariant
                                    )
                                }
                            }
                            Switch(
                                checked = selectedVisualMode == "ai_images",
                                onCheckedChange = { enabled ->
                                    selectedVisualMode = if (enabled) "ai_images" else "auto_hybrid"
                                    if (enabled && selectedVisualArtStyle == "auto") {
                                        selectedVisualArtStyle = when {
                                            selectedNiche.equals("Cartoon", true) || selectedNiche.equals("Stories", true) -> "3d_pixar"
                                            selectedNiche.equals("History", true) || selectedNiche.equals("Documentary", true) -> "vintage_documentary"
                                            else -> "auto"
                                        }
                                    }
                                },
                                modifier = Modifier.testTag("create_quick_smooth_visuals_switch")
                            )
                        }

                        OutlinedButton(
                            onClick = { showProControlsInQuick = !showProControlsInQuick },
                            modifier = Modifier
                                .fillMaxWidth()
                                .height(48.dp)
                                .testTag("create_expand_pro_controls")
                        ) {
                            Icon(
                                imageVector = if (showProControlsInQuick) Icons.Rounded.ExpandLess else Icons.Rounded.ExpandMore,
                                contentDescription = null,
                                modifier = Modifier.size(18.dp)
                            )
                            Spacer(modifier = Modifier.width(6.dp))
                            Text(if (showProControlsInQuick) copy.quickHideProLabel else copy.quickShowProLabel)
                        }
                    }
                }
            }
        }

        if (!isQuickMode || showProControlsInQuick) {
        item {
            Card(
                shape = MaterialTheme.shapes.medium,
                colors = CardDefaults.cardColors(containerColor = MaterialTheme.colorScheme.surface),
                border = BorderStroke(1.dp, MaterialTheme.colorScheme.outline)
            ) {
                VoiceSelectorSection(
                    selectedProvider = voiceState.selectedProvider,
                    selectedVoiceId = voiceState.selectedVoiceId,
                    voiceSpeed = voiceState.voiceSpeed,
                    onProviderChange = onSetVoiceProvider,
                    onVoiceChange = onSelectVoice,
                    onSpeedChange = onSetVoiceSpeed,
                    voiceMood = voiceState.voiceMood,
                    voiceFx = voiceState.voiceFx,
                    onVoiceMoodChange = onSetVoiceMood,
                    onVoiceFxChange = onSetVoiceFx,
                    voices = voiceState.voices,
                    previewingVoiceId = voiceState.previewingVoiceId,
                    playingVoiceId = voiceState.playingVoiceId,
                    previewError = voiceState.previewError,
                    onPreviewVoice = { vid ->
                        onPreviewVoice(vid, voiceState.selectedProvider, selectedLanguage, voiceState.voiceSpeed)
                    },
                    onStopPreview = onStopVoicePreview,
                    onOpenFullVoiceStudio = onOpenVoiceStudio,
                    modifier = Modifier.padding(16.dp)
                )
            }
        }

        item {
            Card(
                shape = MaterialTheme.shapes.medium,
                colors = CardDefaults.cardColors(containerColor = MaterialTheme.colorScheme.surface),
                border = BorderStroke(1.dp, MaterialTheme.colorScheme.outline)
            ) {
                StoryVoiceCastSection(
                    voiceCast = voiceCast,
                    voices = voiceState.voices,
                    onVoiceCastChange = updateVoiceCast,
                    onPreviewMember = { vid, roleType, mood, spd ->
                        onPreviewCastMember(vid, voiceState.selectedProvider, selectedLanguage, spd, roleType, mood)
                    },
                    previewingVoiceId = voiceState.previewingVoiceId,
                    playingVoiceId = voiceState.playingVoiceId,
                    onStopPreview = onStopVoicePreview,
                    seriesLockBadge = scriptMode == "bulk",
                    savedPresets = savedVoiceCastPresets,
                    onSaveCastPreset = onSaveVoiceCastPreset,
                    onDeleteCastPreset = onDeleteVoiceCastPreset,
                    modifier = Modifier.padding(16.dp)
                )
            }
        }

        item {
            Card(
                shape = MaterialTheme.shapes.medium,
                colors = CardDefaults.cardColors(containerColor = MaterialTheme.colorScheme.surface),
                border = BorderStroke(1.dp, MaterialTheme.colorScheme.outline)
            ) {
                SubtitleStyleSelectorSection(
                    enabled = subtitlesEnabled,
                    selectedPreset = selectedSubtitlePreset,
                    selectedPosition = selectedSubtitlePosition,
                    onEnabledChange = { subtitlesEnabled = it },
                    onPresetChange = { selectedSubtitlePreset = it },
                    onPositionChange = { selectedSubtitlePosition = it },
                    selectedFont = selectedSubtitleFont,
                    selectedScriptMode = selectedSubtitleScriptMode,
                    keywordEmphasis = keywordEmphasis,
                    onFontChange = { selectedSubtitleFont = it },
                    onScriptModeChange = { selectedSubtitleScriptMode = it },
                    onKeywordEmphasisChange = { keywordEmphasis = it },
                    voiceCast = voiceCast,
                    modifier = Modifier.padding(16.dp)
                )
            }
        }

        item {
            Card(
                shape = MaterialTheme.shapes.medium,
                colors = CardDefaults.cardColors(containerColor = MaterialTheme.colorScheme.surface),
                border = BorderStroke(1.dp, MaterialTheme.colorScheme.outline)
            ) {
                VisualPrecisionControlsSection(
                    visualMode = selectedVisualMode,
                    visualArtStyle = selectedVisualArtStyle,
                    visionVerify = visionVerify,
                    onVisualModeChange = { selectedVisualMode = it },
                    onVisualArtStyleChange = { selectedVisualArtStyle = it },
                    onVisionVerifyChange = { visionVerify = it },
                    modifier = Modifier.padding(16.dp)
                )
            }
        }

        item {
            Card(
                shape = MaterialTheme.shapes.medium,
                colors = CardDefaults.cardColors(containerColor = MaterialTheme.colorScheme.surface),
                border = BorderStroke(1.dp, MaterialTheme.colorScheme.outline)
            ) {
                ViralProductionControlsSection(
                    editingPace = editingPace,
                    bgmMood = bgmMood,
                    sfxEnabled = sfxEnabled,
                    colorGrade = colorGrade,
                    whisperSync = whisperSync,
                    hookBannerEnabled = hookBannerEnabled,
                    onEditingPaceChange = { editingPace = it },
                    onBgmMoodChange = { bgmMood = it },
                    onSfxEnabledChange = { sfxEnabled = it },
                    onColorGradeChange = { colorGrade = it },
                    onWhisperSyncChange = { whisperSync = it },
                    onHookBannerEnabledChange = { hookBannerEnabled = it },
                    showHookStyleSelector = true,
                    hookStyle = hookStyle,
                    onHookStyleChange = { hookStyle = it },
                    customBgmTracks = uiState.customBgmTracks,
                    selectedCustomBgmTrackId = selectedCustomBgmTrackId,
                    isUploadingBgm = uiState.isUploadingBgm,
                    onSelectCustomBgmTrack = { selectedCustomBgmTrackId = it },
                    onUploadCustomBgm = { name, base64, mime, fname ->
                        onUploadCustomBgm(name, base64, mime, fname) { uploaded ->
                            selectedCustomBgmTrackId = uploaded.id
                        }
                    },
                    onDeleteCustomBgm = { trackId ->
                        if (selectedCustomBgmTrackId == trackId) selectedCustomBgmTrackId = null
                        onDeleteCustomBgm(trackId)
                    },
                    onCustomBgmError = { msg -> onNotifyUser(msg, true) },
                    modifier = Modifier.padding(16.dp)
                )
            }
        }

        item {
            Card(
                shape = MaterialTheme.shapes.medium,
                colors = CardDefaults.cardColors(containerColor = MaterialTheme.colorScheme.surface),
                border = BorderStroke(1.dp, MaterialTheme.colorScheme.outline)
            ) {
                BrandingAndMixerSection(
                    watermarkText = watermarkText,
                    subscribeCtaEnabled = subscribeCtaEnabled,
                    characterBible = characterBible,
                    narrationVolume = narrationVolume,
                    musicVolume = musicVolume,
                    sfxVolume = sfxVolume,
                    duckingEnabled = duckingEnabled,
                    onWatermarkTextChange = { watermarkText = it },
                    onSubscribeCtaChange = { subscribeCtaEnabled = it },
                    onCharacterBibleChange = { characterBible = it },
                    onNarrationVolumeChange = { narrationVolume = it },
                    onMusicVolumeChange = { musicVolume = it },
                    onSfxVolumeChange = { sfxVolume = it },
                    onDuckingEnabledChange = { duckingEnabled = it },
                    watermarkEnabled = watermarkEnabled,
                    watermarkPosition = watermarkPosition,
                    watermarkOpacity = watermarkOpacity,
                    watermarkSize = watermarkSize,
                    outroBrandingEnabled = outroBrandingEnabled,
                    outroBrandingText = outroBrandingText,
                    onWatermarkEnabledChange = { enabled ->
                        watermarkEnabled = enabled
                        onToggleDefaultWatermark(enabled)
                    },
                    onWatermarkPositionChange = { watermarkPosition = it },
                    onWatermarkOpacityChange = { watermarkOpacity = it },
                    onWatermarkSizeChange = { watermarkSize = it },
                    onOutroBrandingEnabledChange = { outroBrandingEnabled = it },
                    onOutroBrandingTextChange = { outroBrandingText = it },
                    modifier = Modifier.padding(16.dp)
                )
            }
        }

        item {
            CreatePublishOptionsCard(
                autoProduce = autoProduce,
                autoUpload = autoUpload,
                reviewBeforeUpload = reviewBeforeUpload,
                channels = channels,
                selectedChannelId = selectedChannelId,
                schedulePublishLater = schedulePublishLater,
                scheduledDateMillis = scheduledDateMillis,
                scheduledHour = scheduledHour,
                scheduledMinute = scheduledMinute,
                computedPublishAtIso = computedPublishAtIso,
                privacyStatus = privacyStatus,
                onAutoProduceChange = { autoProduce = it },
                onAutoUploadChange = { autoUpload = it },
                onReviewBeforeUploadChange = { reviewBeforeUpload = it },
                onSelectChannel = { selectedChannelId = it },
                onScheduleLaterChange = { schedulePublishLater = it },
                onPickDate = { showDatePicker = true },
                onPickTime = { showTimePicker = true },
                onPrivacyChange = { privacyStatus = it }
            )
        }

        item {
            Card(
                shape = MaterialTheme.shapes.medium,
                colors = CardDefaults.cardColors(containerColor = MaterialTheme.colorScheme.surface),
                border = BorderStroke(1.dp, MaterialTheme.colorScheme.outline)
            ) {
                VideoWatermarkQuickToggleRow(
                    enabled = watermarkEnabled,
                    onCheckedChange = { enabled ->
                        watermarkEnabled = enabled
                        outroBrandingEnabled = enabled
                        onToggleDefaultWatermark(enabled)
                    },
                    switchTestTag = "create_video_watermark_quick_switch",
                    modifier = Modifier.padding(horizontal = 16.dp, vertical = 12.dp)
                )
            }
        }
        }

        item {
            val bulkTopicsCount = remember(bulkTopicsText) {
                bulkTopicsText.lineSequence()
                    .map { it.trim().removePrefix("-").removePrefix("•").trim() }
                    .filter { it.length >= 2 }
                    .take(7)
                    .count()
            }
            Button(
                onClick = {
                    if (scriptMode == "bulk") {
                        val parsedTopics = bulkTopicsText.lineSequence()
                            .map { it.trim().removePrefix("-").removePrefix("•").trim() }
                            .filter { it.length >= 2 }
                            .take(7)
                            .toList()
                        if (parsedTopics.size < 2) {
                            bulkTopicsError = true
                            return@Button
                        }
                        onGenerateBulkSeries(
                            BulkCreateProjectsRequest(
                                topics = parsedTopics,
                                seriesName = bulkSeriesName.trim().takeIf { it.isNotBlank() },
                                scheduleIntervalHours = bulkScheduleIntervalHours,
                                niche = selectedNiche,
                                language = selectedLanguage,
                                audienceCountry = defaultCountryForLanguage(selectedLanguage),
                                contentStyle = selectedStyle,
                                format = selectedFormat,
                                durationSeconds = selectedDuration,
                                qualityPreset = selectedQuality,
                                voiceProvider = voiceState.selectedProvider,
                                voiceId = voiceState.selectedVoiceId,
                                voiceSpeed = voiceState.voiceSpeed,
                                voiceMood = voiceState.voiceMood,
                                voiceFx = voiceState.voiceFx,
                                subtitlePreset = selectedSubtitlePreset,
                                subtitlePosition = selectedSubtitlePosition,
                                subtitlesEnabled = subtitlesEnabled,
                                subtitleFont = selectedSubtitleFont,
                                subtitleScriptMode = selectedSubtitleScriptMode,
                                keywordEmphasis = keywordEmphasis,
                                visualMode = selectedVisualMode,
                                visualArtStyle = selectedVisualArtStyle,
                                visionVerify = visionVerify,
                                autoUpload = autoUpload,
                                reviewBeforeUpload = reviewBeforeUpload,
                                privacyStatus = privacyStatus,
                                youtubeAccountId = if (autoUpload) selectedChannelId else null,
                                mediaSourceMode = "all",
                                editingPace = editingPace,
                                bgmMood = bgmMood,
                                customBgmTrackId = selectedCustomBgmTrackId,
                                sfxEnabled = sfxEnabled,
                                colorGrade = colorGrade,
                                whisperSync = whisperSync,
                                hookStyle = hookStyle,
                                hookBannerEnabled = hookBannerEnabled,
                                characterBible = characterBible.trim().takeIf { it.isNotBlank() },
                                watermarkEnabled = watermarkEnabled,
                                watermarkText = watermarkText.trim().ifBlank { "Yashora Reel Generator" },
                                watermarkPosition = watermarkPosition,
                                watermarkOpacity = watermarkOpacity,
                                watermarkSize = watermarkSize,
                                outroBrandingEnabled = outroBrandingEnabled,
                                outroBrandingText = outroBrandingText.trim().ifBlank { "Made by Yashora Reel Generator" },
                                subscribeCtaEnabled = subscribeCtaEnabled,
                                narrationVolume = narrationVolume,
                                musicVolume = musicVolume,
                                sfxVolume = sfxVolume,
                                duckingEnabled = duckingEnabled,
                                voiceCast = voiceCast.takeIf { it.enabled && it.members.size >= 2 }
                            )
                        )
                        return@Button
                    }

                    val trimmedCustom = customScript.trim()
                    if (scriptMode == "custom" && trimmedCustom.length < 10) {
                        customScriptError = true
                        return@Button
                    }
                    val customWords = countSpokenScriptWords(trimmedCustom)
                    val effectiveDuration = if (scriptMode == "custom" && customWords >= 6) {
                        (customWords / 2.35).toInt().coerceIn(10, 1800)
                    } else {
                        selectedDuration
                    }
                    val effectiveTopic = if (scriptMode == "custom") {
                        topic.trim().ifBlank {
                            trimmedCustom.lineSequence().firstOrNull { it.isNotBlank() }?.trim()?.take(90) ?: "Custom Script Video"
                        }
                    } else {
                        topic.trim().ifBlank { "auto" }
                    }
                    onGenerateVideo(
                        CreateProjectRequest(
                            title = if (effectiveTopic == "auto") "Auto $selectedNiche Video" else effectiveTopic.take(80),
                            topic = effectiveTopic,
                            scriptMode = scriptMode,
                            customScript = if (scriptMode == "custom") trimmedCustom else null,
                            niche = selectedNiche,
                            language = selectedLanguage,
                            audienceCountry = defaultCountryForLanguage(selectedLanguage),
                            contentStyle = selectedStyle,
                            topicType = selectedTopicType,
                            format = selectedFormat,
                            durationSeconds = effectiveDuration,
                            qualityPreset = selectedQuality,
                            autoProduce = if (scriptMode == "custom") true else autoProduce,
                            voiceProvider = voiceState.selectedProvider,
                            voiceId = voiceState.selectedVoiceId,
                            voiceSpeed = voiceState.voiceSpeed,
                            voiceMood = voiceState.voiceMood,
                            voiceFx = voiceState.voiceFx,
                            subtitlePreset = selectedSubtitlePreset,
                            subtitlePosition = selectedSubtitlePosition,
                            subtitlesEnabled = subtitlesEnabled,
                            subtitleFont = selectedSubtitleFont,
                            subtitleScriptMode = selectedSubtitleScriptMode,
                            keywordEmphasis = keywordEmphasis,
                            visualMode = selectedVisualMode,
                            visualArtStyle = selectedVisualArtStyle,
                            visionVerify = visionVerify,
                            autoUpload = autoUpload,
                            reviewBeforeUpload = reviewBeforeUpload,
                            privacyStatus = if (schedulePublishLater) "private" else privacyStatus,
                            scheduledPublishTime = computedPublishAtIso,
                            youtubeAccountId = if (autoUpload) selectedChannelId else null,
                            mediaSourceMode = "all",
                            customMediaUrls = null,
                            startImmediately = true,
                            editingPace = editingPace,
                            bgmMood = bgmMood,
                            customBgmTrackId = selectedCustomBgmTrackId,
                            sfxEnabled = sfxEnabled,
                            colorGrade = colorGrade,
                            whisperSync = whisperSync,
                            hookStyle = hookStyle,
                            hookBannerEnabled = hookBannerEnabled,
                            characterBible = characterBible.trim().takeIf { it.isNotBlank() },
                            watermarkEnabled = watermarkEnabled,
                            watermarkText = watermarkText.trim().ifBlank { "Yashora Reel Generator" },
                            watermarkPosition = watermarkPosition,
                            watermarkOpacity = watermarkOpacity,
                            watermarkSize = watermarkSize,
                            outroBrandingEnabled = outroBrandingEnabled,
                            outroBrandingText = outroBrandingText.trim().ifBlank { "Made by Yashora Reel Generator" },
                            subscribeCtaEnabled = subscribeCtaEnabled,
                            narrationVolume = narrationVolume,
                            musicVolume = musicVolume,
                            sfxVolume = sfxVolume,
                            duckingEnabled = duckingEnabled,
                            voiceCast = voiceCast.takeIf { it.enabled && it.members.size >= 2 }
                        )
                    )
                },
                enabled = !uiState.isLoading,
                modifier = Modifier
                    .fillMaxWidth()
                    .height(56.dp)
                    .testTag("generate_video_submit_button"),
                colors = ButtonDefaults.buttonColors(containerColor = SignalCrimson)
            ) {
                if (uiState.isLoading) {
                    CircularProgressIndicator(
                        modifier = Modifier.size(20.dp),
                        strokeWidth = 2.dp,
                        color = MaterialTheme.colorScheme.onPrimary
                    )
                    Spacer(modifier = Modifier.width(10.dp))
                    Text(if (scriptMode == "bulk") "${copy.queueSeriesBtnPrefix} ${bulkTopicsCount.coerceAtLeast(2)}" else copy.startingPipelineBtn)
                } else {
                    Icon(
                        imageVector = if (scriptMode == "bulk") Icons.Rounded.Layers else Icons.Rounded.RocketLaunch,
                        contentDescription = null
                    )
                    Spacer(modifier = Modifier.width(8.dp))
                    Text(
                        text = if (scriptMode == "bulk")
                            "${copy.queueSeriesBtnPrefix} ${bulkTopicsCount.coerceAtLeast(2)}"
                        else
                            copy.generateVideoBtn,
                        style = MaterialTheme.typography.titleMedium
                    )
                }
            }
            Spacer(modifier = Modifier.height(16.dp))
        }
    }
}
