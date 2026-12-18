package com.example.ui.screens

import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.clickable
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
import androidx.compose.material.icons.rounded.Add
import androidx.compose.material.icons.rounded.AutoMode
import androidx.compose.material.icons.rounded.Bolt
import androidx.compose.material.icons.rounded.Close
import androidx.compose.material.icons.rounded.Public
import androidx.compose.material.icons.rounded.Save
import androidx.compose.material.icons.rounded.Schedule
import androidx.compose.material.icons.rounded.SmartDisplay
import androidx.compose.material3.Button
import androidx.compose.material3.ButtonDefaults
import androidx.compose.material3.Card
import androidx.compose.material3.CardDefaults
import androidx.compose.material3.FilterChip
import androidx.compose.material3.Icon
import androidx.compose.material3.InputChip
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedButton
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.Switch
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.Stable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.unit.dp
import com.example.core.database.CachedYouTubeChannelEntity
import com.example.core.datastore.StudioAppSettings
import com.example.core.network.CreateProjectRequest
import com.example.core.network.SavedVoiceCastPresetDto
import com.example.core.network.UpdateScheduleRequest
import com.example.core.network.VoiceCastConfigDto
import com.example.ui.components.COMMON_TIMEZONES
import com.example.ui.components.STUDIO_SUBTITLE_PRESETS
import com.example.ui.components.StatusPill
import com.example.ui.components.StoryVoiceCastSection
import com.example.ui.components.StudioSectionHeader
import com.example.ui.components.StudioTimePickerDialog
import com.example.ui.components.ViralProductionControlsSection
import com.example.ui.components.VoiceSelectorSection
import com.example.ui.components.defaultCountryForLanguage
import com.example.ui.components.defaultFamilyStoryCast
import com.example.ui.components.format24hTo12hDisplay
import com.example.ui.components.formatHourMinute24
import com.example.ui.components.formatIsoToLocalDisplay
import com.example.ui.components.parseVoiceCastFromWireMap
import com.example.ui.components.voiceCastToWireMap
import com.example.ui.i18n.rememberStudioCopy
import com.example.ui.theme.PipelineCyan
import com.example.ui.theme.SignalCrimson
import com.example.ui.theme.StudioEmerald
import com.example.ui.viewmodel.StudioUiState
import com.example.ui.viewmodel.VoiceSettingsUiState
import java.util.TimeZone

private data class ChannelAutopilotProfile(
    val channelId: String,
    val channelName: String,
    val enabled: Boolean,
    val niche: String,
    val language: String,
    val audienceCountry: String,
    val videoFormat: String,
    val durationSeconds: Int,
    val videosPerDay: Int,
    val publishingTimes: List<String>,
    val daysOfWeek: Set<String>,
    val timezone: String,
    val voiceProvider: String,
    val voiceId: String = "Charon",
    val subtitleStyle: String = "mrbeast",
    val autoPublish: Boolean,
    val uploadPrivacy: String,
    val preferredTopics: String,
    val avoidedTopics: String,
    val editingPace: String = "viral_fast",
    val bgmMood: String = "auto",
    val sfxEnabled: Boolean = true,
    val colorGrade: String = "vibrant",
    val whisperSync: Boolean = true,
    val hookStyle: String = "story_arc",
    val hookBannerEnabled: Boolean = true,
    val strictScriptGate: Boolean = true,
    val requireScriptApproval: Boolean = false,
    val voiceCast: VoiceCastConfigDto = defaultFamilyStoryCast(enabled = false),
    val visualMode: String = "auto_hybrid",
    val visualArtStyle: String = "auto",
    val characterBible: String = "",
    val seriesEnabled: Boolean = false,
    val seriesTitle: String = "",
    val seriesTotalParts: Int = 5,
    val seriesCurrentPart: Int = 1,
    val seriesPreviousSummary: String = "",
    val nextRunAt: String? = null
)

private fun parseSeriesMap(raw: Any?): TupleSeriesState {
    val m = raw as? Map<*, *> ?: return TupleSeriesState()
    return TupleSeriesState(
        enabled = m["enabled"] as? Boolean ?: false,
        title = m["seriesTitle"]?.toString().orEmpty(),
        totalParts = (m["totalParts"] as? Number)?.toInt()?.coerceIn(2, 12) ?: 5,
        currentPart = (m["currentPart"] as? Number)?.toInt()?.coerceAtLeast(1) ?: 1,
        previousSummary = m["previousSummary"]?.toString().orEmpty()
    )
}

private data class TupleSeriesState(
    val enabled: Boolean = false,
    val title: String = "",
    val totalParts: Int = 5,
    val currentPart: Int = 1,
    val previousSummary: String = ""
)

private fun parseChannelSchedules(
    existingPrefs: Map<String, Any?>
): Map<String, ChannelAutopilotProfile> {
    val rawList = existingPrefs["channel_schedules"] as? List<*> ?: return emptyMap()
    val result = mutableMapOf<String, ChannelAutopilotProfile>()
    for (item in rawList) {
        val m = item as? Map<*, *> ?: continue
        val cid = m["channelId"]?.toString()?.takeIf { it.isNotBlank() } ?: continue
        val pubTimes = (m["publishingTimes"] as? List<*>)
            ?.mapNotNull { it?.toString()?.takeIf { s -> Regex("^\\d{2}:\\d{2}$").matches(s) } }
            ?.takeIf { it.isNotEmpty() }
            ?: listOf("18:00")
        val days = (m["daysOfWeek"] as? List<*>)
            ?.mapNotNull { it?.toString()?.lowercase() }
            ?.toSet()
            ?.takeIf { it.isNotEmpty() }
            ?: setOf("mon", "tue", "wed", "thu", "fri", "sat", "sun")
        val lang = m["language"]?.toString()?.ifBlank { "en" } ?: "en"
        val parsedSeries = parseSeriesMap(m["seriesConfig"])
        val parsedCast = parseVoiceCastFromWireMap(m["voiceCast"]) ?: defaultFamilyStoryCast(enabled = false)
        result[cid] = ChannelAutopilotProfile(
            channelId = cid,
            channelName = m["channelName"]?.toString() ?: "YouTube Channel",
            enabled = m["enabled"] as? Boolean ?: false,
            niche = m["niche"]?.toString() ?: "Facts",
            language = lang,
            audienceCountry = m["audienceCountry"]?.toString() ?: defaultCountryForLanguage(lang),
            videoFormat = m["videoFormat"]?.toString() ?: "9:16",
            durationSeconds = (m["durationSeconds"] as? Number)?.toInt() ?: 60,
            videosPerDay = (m["videosPerDay"] as? Number)?.toInt() ?: pubTimes.size.coerceAtLeast(1),
            publishingTimes = pubTimes,
            daysOfWeek = days,
            timezone = m["timezone"]?.toString()?.ifBlank { TimeZone.getDefault().id } ?: TimeZone.getDefault().id,
            voiceProvider = m["voiceProvider"]?.toString() ?: "gemini_tts",
            voiceId = m["voiceId"]?.toString()?.ifBlank { "Charon" } ?: "Charon",
            subtitleStyle = m["subtitleStyle"]?.toString()?.ifBlank { "mrbeast" } ?: "mrbeast",
            autoPublish = m["autoPublish"] as? Boolean ?: true,
            uploadPrivacy = m["uploadPrivacy"]?.toString() ?: "private",
            preferredTopics = (m["preferredTopics"] as? List<*>)?.joinToString(", ") ?: "",
            avoidedTopics = (m["avoidedTopics"] as? List<*>)?.joinToString(", ") ?: "",
            editingPace = m["editingPace"]?.toString()?.ifBlank { "viral_fast" } ?: "viral_fast",
            bgmMood = m["bgmMood"]?.toString()?.ifBlank { "auto" } ?: "auto",
            sfxEnabled = m["sfxEnabled"] as? Boolean ?: true,
            colorGrade = m["colorGrade"]?.toString()?.ifBlank { "vibrant" } ?: "vibrant",
            whisperSync = m["whisperSync"] as? Boolean ?: true,
            hookStyle = m["hookStyle"]?.toString()?.ifBlank { "story_arc" } ?: "story_arc",
            hookBannerEnabled = m["hookBannerEnabled"] as? Boolean ?: true,
            strictScriptGate = m["strictScriptGate"] as? Boolean ?: true,
            requireScriptApproval = m["requireScriptApproval"] as? Boolean ?: false,
            voiceCast = parsedCast,
            visualMode = m["visualMode"]?.toString()?.ifBlank { "auto_hybrid" } ?: "auto_hybrid",
            visualArtStyle = m["visualArtStyle"]?.toString()?.ifBlank { "auto" } ?: "auto",
            characterBible = m["characterBible"]?.toString().orEmpty(),
            seriesEnabled = parsedSeries.enabled,
            seriesTitle = parsedSeries.title,
            seriesTotalParts = parsedSeries.totalParts,
            seriesCurrentPart = parsedSeries.currentPart,
            seriesPreviousSummary = parsedSeries.previousSummary,
            nextRunAt = m["nextRunAt"]?.toString()
        )
    }
    return result
}

private fun buildSeriesConfigWireMap(
    enabled: Boolean,
    title: String,
    totalParts: Int,
    currentPart: Int,
    previousSummary: String
): Map<String, Any> = buildMap {
    put("enabled", enabled)
    if (title.isNotBlank()) put("seriesTitle", title.trim())
    put("totalParts", totalParts.coerceIn(2, 12))
    put("currentPart", currentPart.coerceAtLeast(1))
    if (previousSummary.isNotBlank()) put("previousSummary", previousSummary.trim())
}

private fun ChannelAutopilotProfile.toWireMap(): Map<String, Any> = buildMap {
    put("channelId", channelId)
    put("channelName", channelName)
    put("enabled", enabled)
    put("niche", niche)
    put("language", language)
    put("audienceCountry", audienceCountry)
    put("videoFormat", videoFormat)
    put("durationSeconds", durationSeconds)
    put("videosPerDay", publishingTimes.size.coerceAtLeast(1))
    put("publishingTimes", publishingTimes)
    put("daysOfWeek", daysOfWeek.toList())
    put("timezone", timezone)
    put("voiceProvider", voiceProvider)
    put("voiceId", voiceId)
    put("subtitleStyle", subtitleStyle)
    put("autoPublish", autoPublish)
    put("uploadPrivacy", uploadPrivacy)
    put("preferredTopics", preferredTopics.split(",").map { it.trim() }.filter { it.isNotBlank() })
    put("avoidedTopics", avoidedTopics.split(",").map { it.trim() }.filter { it.isNotBlank() })
    put("editingPace", editingPace)
    put("bgmMood", bgmMood)
    put("sfxEnabled", sfxEnabled)
    put("colorGrade", colorGrade)
    put("whisperSync", whisperSync)
    put("hookStyle", hookStyle)
    put("hookBannerEnabled", hookBannerEnabled)
    put("strictScriptGate", strictScriptGate)
    put("requireScriptApproval", requireScriptApproval)
    put("voiceCast", voiceCastToWireMap(voiceCast))
    put("visualMode", visualMode)
    put("visualArtStyle", visualArtStyle)
    if (characterBible.isNotBlank()) put("characterBible", characterBible.trim())
    put(
        "seriesConfig",
        buildSeriesConfigWireMap(
            enabled = seriesEnabled,
            title = seriesTitle,
            totalParts = seriesTotalParts,
            currentPart = seriesCurrentPart,
            previousSummary = seriesPreviousSummary
        )
    )
}

@OptIn(ExperimentalLayoutApi::class)
@Composable
fun AutomationScreen(
    uiState: StudioUiState,
    settings: StudioAppSettings = StudioAppSettings(),
    voiceState: VoiceSettingsUiState = VoiceSettingsUiState(),
    channels: List<CachedYouTubeChannelEntity> = emptyList(),
    savedVoiceCastPresets: List<SavedVoiceCastPresetDto> = emptyList(),
    onPreviewVoice: (voiceId: String, provider: String, language: String, speed: Double) -> Unit = { _, _, _, _ -> },
    onPreviewCastMember: (voiceId: String, provider: String, language: String, speed: Double, roleType: String, mood: String) -> Unit = { _, _, _, _, _, _ -> },
    onStopVoicePreview: () -> Unit = {},
    onOpenVoiceStudio: () -> Unit = {},
    onSaveVoiceCastPreset: (name: String, cast: VoiceCastConfigDto) -> Unit = { _, _ -> },
    onDeleteVoiceCastPreset: (String) -> Unit = {},
    onSaveSchedule: (UpdateScheduleRequest) -> Unit,
    onToggleAutomation: (Boolean) -> Unit,
    onGenerateNow: (CreateProjectRequest) -> Unit
) {
    val copy = rememberStudioCopy(settings.uiLanguage)
    val existing = uiState.schedule
    val existingPrefs = existing?.preferences ?: emptyMap()
    val savedChannelMap = remember(existing) { parseChannelSchedules(existingPrefs) }

    var masterEnabled by remember(existing) { mutableStateOf(existing?.enabled ?: uiState.automationEnabled) }
    var selectedChannelId by remember(channels) {
        mutableStateOf(channels.firstOrNull { it.isDefault }?.id ?: channels.firstOrNull()?.id)
    }

    val selectedChannel = channels.firstOrNull { it.id == selectedChannelId }
    val activeSavedChannel = selectedChannelId?.let { savedChannelMap[it] }

    val form = remember(existing, selectedChannelId) {
        buildAutomationFormState(existing, existingPrefs, activeSavedChannel)
    }

    LaunchedEffect(channels) {
        if (selectedChannelId == null || channels.none { it.id == selectedChannelId }) {
            selectedChannelId = channels.firstOrNull { it.isDefault }?.id ?: channels.firstOrNull()?.id
        }
    }

    // Time picker state: editingIndex == -1 means adding a new daily slot; >= 0 replaces that slot
    var timePickerEditIndex by remember { mutableStateOf<Int?>(null) }

    timePickerEditIndex?.let { editIdx ->
        val existingSlot = if (editIdx in form.publishingTimes.indices) form.publishingTimes[editIdx] else "18:00"
        val parts = existingSlot.split(":")
        val initH = parts.getOrNull(0)?.toIntOrNull() ?: 18
        val initM = parts.getOrNull(1)?.toIntOrNull() ?: 0

        StudioTimePickerDialog(
            title = if (editIdx >= 0) "Change Publish Time" else "Add Daily Publish Time",
            initialHour = initH,
            initialMinute = initM,
            onDismiss = { timePickerEditIndex = null },
            onConfirm = { h, m ->
                val formatted = formatHourMinute24(h, m)
                form.publishingTimes = if (editIdx in form.publishingTimes.indices) {
                    form.publishingTimes.toMutableList().apply { this[editIdx] = formatted }.distinct().sorted()
                } else {
                    (form.publishingTimes + formatted).distinct().sorted().take(4)
                }
                timePickerEditIndex = null
            }
        )
    }

    val nextRunDisplay = formatIsoToLocalDisplay(
        iso = activeSavedChannel?.nextRunAt ?: uiState.nextScheduledRun,
        targetTimeZoneId = form.timezone
    )

    LazyColumn(
        modifier = Modifier
            .fillMaxSize()
            .testTag("automation_screen"),
        contentPadding = PaddingValues(16.dp),
        verticalArrangement = Arrangement.spacedBy(16.dp)
    ) {
        item {
            StudioSectionHeader(
                title = copy.autopilotTitle,
                subtitle = copy.autopilotSubtitle,
                trailing = {
                    StatusPill(status = if (masterEnabled) "ACTIVE" else "PAUSED")
                }
            )
        }

        // Master Autopilot Card
        item {
            Card(
                shape = MaterialTheme.shapes.medium,
                colors = CardDefaults.cardColors(containerColor = MaterialTheme.colorScheme.surface),
                border = BorderStroke(
                    1.dp,
                    if (masterEnabled) StudioEmerald.copy(alpha = 0.6f) else MaterialTheme.colorScheme.outline
                )
            ) {
                Column(
                    modifier = Modifier.padding(16.dp),
                    verticalArrangement = Arrangement.spacedBy(12.dp)
                ) {
                    Row(
                        modifier = Modifier.fillMaxWidth(),
                        horizontalArrangement = Arrangement.SpaceBetween,
                        verticalAlignment = Alignment.CenterVertically
                    ) {
                        Row(
                            verticalAlignment = Alignment.CenterVertically,
                            modifier = Modifier.weight(1f)
                        ) {
                            Icon(
                                imageVector = Icons.Rounded.AutoMode,
                                contentDescription = null,
                                tint = if (masterEnabled) StudioEmerald else MaterialTheme.colorScheme.onSurfaceVariant
                            )
                            Spacer(modifier = Modifier.width(10.dp))
                            Column {
                                Text(copy.enableAutopilotTitle, style = MaterialTheme.typography.titleMedium)
                                Text(
                                    text = nextRunDisplay?.let { "Next run: $it" }
                                        ?: "Save schedule below to activate your next slot",
                                    style = MaterialTheme.typography.bodySmall,
                                    color = if (nextRunDisplay != null) PipelineCyan else MaterialTheme.colorScheme.onSurfaceVariant
                                )
                            }
                        }
                        Switch(
                            checked = masterEnabled,
                            onCheckedChange = {
                                masterEnabled = it
                                onToggleAutomation(it)
                            },
                            modifier = Modifier.testTag("automation_master_switch")
                        )
                    }

                    OutlinedButton(
                        onClick = {
                            val prefList = form.preferredTopics
                                .split(",")
                                .map { it.trim() }
                                .filter { it.isNotBlank() }
                                .takeIf { it.isNotEmpty() }
                            val avoidList = form.avoidedTopics
                                .split(",")
                                .map { it.trim() }
                                .filter { it.isNotBlank() }
                                .takeIf { it.isNotEmpty() }
                            val cleanSeriesTitle = form.seriesTitle.trim().ifBlank { "${form.niche} Chronicles" }
                            val curPart = form.seriesCurrentPart.coerceIn(1, form.seriesTotalParts)
                            val manualSeriesContext = if (form.seriesEnabled) {
                                buildString {
                                    append("SERIES: \"$cleanSeriesTitle\" — EPISODE $curPart OF ${form.seriesTotalParts}. ")
                                    if (curPart > 1 && form.seriesPreviousSummary.isNotBlank()) {
                                        append("Previous episode recap: ${form.seriesPreviousSummary.trim()} ")
                                    }
                                    if (curPart >= form.seriesTotalParts) {
                                        append("Deliver a complete climax and finale resolution.")
                                    } else {
                                        append("End with a cliffhanger leading straight into Part ${curPart + 1}.")
                                    }
                                }
                            } else null

                            onGenerateNow(
                                CreateProjectRequest(
                                    title = when {
                                        form.seriesEnabled -> "$cleanSeriesTitle — Part $curPart/${form.seriesTotalParts}"
                                        selectedChannel != null -> "Auto ${form.niche} (${selectedChannel.channelName})"
                                        else -> "Auto ${form.niche} Video"
                                    },
                                    topic = if (form.seriesEnabled) {
                                        if (curPart == 1) cleanSeriesTitle else "$cleanSeriesTitle (Part $curPart of ${form.seriesTotalParts})"
                                    } else {
                                        "auto"
                                    },
                                    niche = form.niche,
                                    language = form.language,
                                    audienceCountry = form.audienceCountry,
                                    format = form.format,
                                    durationSeconds = form.durationSeconds,
                                    autoProduce = !form.requireScriptApproval,
                                    voiceProvider = form.voiceProvider,
                                    voiceId = form.voiceId,
                                    subtitlePreset = form.subtitleStyle,
                                    visualMode = form.visualMode,
                                    visualArtStyle = form.visualArtStyle,
                                    autoUpload = form.autoPublish,
                                    reviewBeforeUpload = !form.autoPublish,
                                    privacyStatus = form.uploadPrivacy,
                                    youtubeAccountId = if (form.autoPublish) selectedChannelId else null,
                                    startImmediately = true,
                                    editingPace = form.editingPace,
                                    bgmMood = form.bgmMood,
                                    sfxEnabled = form.sfxEnabled,
                                    colorGrade = form.colorGrade,
                                    whisperSync = form.whisperSync,
                                    hookStyle = form.hookStyle,
                                    hookBannerEnabled = form.hookBannerEnabled,
                                    characterBible = form.characterBible.trim().takeIf { it.isNotBlank() },
                                    seriesContext = manualSeriesContext,
                                    watermarkEnabled = settings.watermarkEnabled,
                                    outroBrandingEnabled = settings.watermarkEnabled,
                                    voiceCast = form.voiceCast.takeIf { it.enabled && it.members.size >= 2 },
                                    strictScriptGate = form.strictScriptGate,
                                    requireScriptApproval = form.requireScriptApproval,
                                    preferredTopics = prefList,
                                    avoidedTopics = avoidList
                                )
                            )
                        },
                        modifier = Modifier
                            .fillMaxWidth()
                            .height(48.dp)
                            .testTag("automation_generate_now_button")
                    ) {
                        Icon(Icons.Rounded.Bolt, contentDescription = null)
                        Spacer(modifier = Modifier.width(6.dp))
                        Text(
                            selectedChannel?.let { "${copy.generateNowBtn} (${it.channelName})" }
                                ?: copy.generateNowBtn
                        )
                    }
                }
            }
        }

        // Independent Multi-Channel Autopilot Selector
        if (channels.isNotEmpty()) {
            item {
                Card(
                    shape = MaterialTheme.shapes.medium,
                    colors = CardDefaults.cardColors(containerColor = MaterialTheme.colorScheme.surface),
                    border = BorderStroke(1.dp, MaterialTheme.colorScheme.outline)
                ) {
                    Column(
                        modifier = Modifier.padding(16.dp),
                        verticalArrangement = Arrangement.spacedBy(10.dp)
                    ) {
                        Text("Channel Autopilot Profile", style = MaterialTheme.typography.titleMedium)
                        Text(
                            text = "Each connected channel gets its own independent niche, language, and upload schedule — videos never duplicate across channels.",
                            style = MaterialTheme.typography.bodySmall,
                            color = MaterialTheme.colorScheme.onSurfaceVariant
                        )

                        FlowRow(
                            horizontalArrangement = Arrangement.spacedBy(8.dp),
                            verticalArrangement = Arrangement.spacedBy(6.dp)
                        ) {
                            channels.forEach { ch ->
                                val saved = savedChannelMap[ch.id]
                                val isActiveForChannel = saved?.enabled ?: false
                                FilterChip(
                                    selected = selectedChannelId == ch.id,
                                    onClick = { selectedChannelId = ch.id },
                                    leadingIcon = {
                                        Icon(
                                            imageVector = Icons.Rounded.SmartDisplay,
                                            contentDescription = null,
                                            modifier = Modifier.size(16.dp),
                                            tint = if (isActiveForChannel) StudioEmerald else MaterialTheme.colorScheme.onSurfaceVariant
                                        )
                                    },
                                    label = {
                                        Text(
                                            if (isActiveForChannel) "${ch.channelName} • ON" else ch.channelName
                                        )
                                    },
                                    modifier = Modifier.testTag("automation_channel_${ch.id}")
                                )
                            }
                        }

                        selectedChannel?.let { ch ->
                            Row(
                                modifier = Modifier.fillMaxWidth(),
                                horizontalArrangement = Arrangement.SpaceBetween,
                                verticalAlignment = Alignment.CenterVertically
                            ) {
                                Column(modifier = Modifier.weight(1f)) {
                                    Text(
                                        text = "Run Autopilot for ${ch.channelName}",
                                        style = MaterialTheme.typography.titleSmall
                                    )
                                    Text(
                                        text = if (form.channelEnabled)
                                            "Active — generates unique videos exclusively for ${ch.channelName}"
                                        else
                                            "Paused for this channel",
                                        style = MaterialTheme.typography.bodySmall,
                                        color = MaterialTheme.colorScheme.onSurfaceVariant
                                    )
                                }
                                Switch(
                                    checked = form.channelEnabled,
                                    onCheckedChange = { form.channelEnabled = it },
                                    modifier = Modifier.testTag("automation_channel_enabled_switch")
                                )
                            }
                        }
                    }
                }
            }
        }

        // Content Profile (Niche, Language Chips, Format, Duration)
        item {
            Card(
                shape = MaterialTheme.shapes.medium,
                colors = CardDefaults.cardColors(containerColor = MaterialTheme.colorScheme.surface),
                border = BorderStroke(1.dp, MaterialTheme.colorScheme.outline)
            ) {
                Column(
                    modifier = Modifier.padding(16.dp),
                    verticalArrangement = Arrangement.spacedBy(12.dp)
                ) {
                    Text(
                        text = selectedChannel?.let { "Content & Language (${it.channelName})" }
                            ?: "Content & Language",
                        style = MaterialTheme.typography.titleMedium
                    )

                    FlowRow(
                        horizontalArrangement = Arrangement.spacedBy(8.dp),
                        verticalArrangement = Arrangement.spacedBy(4.dp)
                    ) {
                        ALL_STUDIO_NICHES.forEach { n ->
                            FilterChip(
                                selected = form.niche == n,
                                onClick = { form.niche = n },
                                label = { Text(n) }
                            )
                        }
                    }

                    Text("Video Language (Script, Voice & Subtitles)", style = MaterialTheme.typography.titleSmall)
                    FlowRow(
                        horizontalArrangement = Arrangement.spacedBy(8.dp),
                        verticalArrangement = Arrangement.spacedBy(4.dp)
                    ) {
                        STUDIO_LANGUAGES.forEach { (code, label) ->
                            FilterChip(
                                selected = form.language == code,
                                onClick = {
                                    form.language = code
                                    form.audienceCountry = defaultCountryForLanguage(code)
                                },
                                label = { Text(label) },
                                modifier = Modifier.testTag("automation_lang_$code")
                            )
                        }
                    }

                    Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                        listOf("9:16" to "9:16 Shorts", "16:9" to "16:9 Wide", "1:1" to "1:1 Square").forEach { (f, label) ->
                            FilterChip(
                                selected = form.format == f,
                                onClick = { form.format = f },
                                label = { Text(label) }
                            )
                        }
                    }

                    Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                        listOf(30 to "30s", 60 to "60s", 180 to "3m", 300 to "5m").forEach { (sec, label) ->
                            FilterChip(
                                selected = form.durationSeconds == sec,
                                onClick = { form.durationSeconds = sec },
                                label = { Text(label) }
                            )
                        }
                    }
                }
            }
        }

        // Script Accuracy & Pre-Video Gate Card
        item {
            Card(
                shape = MaterialTheme.shapes.medium,
                colors = CardDefaults.cardColors(containerColor = MaterialTheme.colorScheme.surface),
                border = BorderStroke(
                    1.dp,
                    if (form.strictScriptGate) StudioEmerald.copy(alpha = 0.55f) else MaterialTheme.colorScheme.outline
                )
            ) {
                Column(
                    modifier = Modifier.padding(16.dp),
                    verticalArrangement = Arrangement.spacedBy(12.dp)
                ) {
                    Text(
                        text = "Script Accuracy & Pre-Video Gate",
                        style = MaterialTheme.typography.titleMedium
                    )
                    Text(
                        text = "Ensures complete chronological history stories (When, Where, Action & Exact Outcome) before any video is created.",
                        style = MaterialTheme.typography.bodySmall,
                        color = MaterialTheme.colorScheme.onSurfaceVariant
                    )

                    Row(
                        modifier = Modifier.fillMaxWidth(),
                        horizontalArrangement = Arrangement.SpaceBetween,
                        verticalAlignment = Alignment.CenterVertically
                    ) {
                        Column(modifier = Modifier.weight(1f).padding(end = 8.dp)) {
                            Text(
                                text = "100% Historical Fact & Story Gate",
                                style = MaterialTheme.typography.titleSmall
                            )
                            Text(
                                text = "Fact-checks dates, places & outcome against Wikipedia before rendering. Stops before video creation if unsure.",
                                style = MaterialTheme.typography.bodySmall,
                                color = MaterialTheme.colorScheme.onSurfaceVariant
                            )
                        }
                        Switch(
                            checked = form.strictScriptGate,
                            onCheckedChange = { form.strictScriptGate = it },
                            modifier = Modifier.testTag("automation_strict_script_gate_switch")
                        )
                    }

                    Row(
                        modifier = Modifier.fillMaxWidth(),
                        horizontalArrangement = Arrangement.SpaceBetween,
                        verticalAlignment = Alignment.CenterVertically
                    ) {
                        Column(modifier = Modifier.weight(1f).padding(end = 8.dp)) {
                            Text(
                                text = "Approve Script Before Video Render",
                                style = MaterialTheme.typography.titleSmall
                            )
                            Text(
                                text = "Autopilot writes & verifies the script first, then pauses until you tap Approve to create the video.",
                                style = MaterialTheme.typography.bodySmall,
                                color = MaterialTheme.colorScheme.onSurfaceVariant
                            )
                        }
                        Switch(
                            checked = form.requireScriptApproval,
                            onCheckedChange = { form.requireScriptApproval = it },
                            modifier = Modifier.testTag("automation_require_script_approval_switch")
                        )
                    }
                }
            }
        }

        // Schedule Cadence with Material 3 Time Picker & Local Timezone Selector
        item {
            Card(
                shape = MaterialTheme.shapes.medium,
                colors = CardDefaults.cardColors(containerColor = MaterialTheme.colorScheme.surface),
                border = BorderStroke(1.dp, MaterialTheme.colorScheme.outline)
            ) {
                Column(
                    modifier = Modifier.padding(16.dp),
                    verticalArrangement = Arrangement.spacedBy(12.dp)
                ) {
                    Text("Daily Publishing Time & Timezone", style = MaterialTheme.typography.titleMedium)

                    Text(
                        text = "Tap a time to change it, or add up to 4 daily publishing slots (${form.publishingTimes.size}/day):",
                        style = MaterialTheme.typography.bodySmall,
                        color = MaterialTheme.colorScheme.onSurfaceVariant
                    )

                    FlowRow(
                        horizontalArrangement = Arrangement.spacedBy(8.dp),
                        verticalArrangement = Arrangement.spacedBy(6.dp)
                    ) {
                        form.publishingTimes.forEachIndexed { idx, hhmm ->
                            InputChip(
                                selected = true,
                                onClick = { timePickerEditIndex = idx },
                                leadingIcon = {
                                    Icon(
                                        imageVector = Icons.Rounded.Schedule,
                                        contentDescription = null,
                                        modifier = Modifier.size(16.dp)
                                    )
                                },
                                trailingIcon = if (form.publishingTimes.size > 1) {
                                    {
                                        Icon(
                                            imageVector = Icons.Rounded.Close,
                                            contentDescription = "Remove time slot",
                                            modifier = Modifier
                                                .size(18.dp)
                                                .clickable {
                                                    form.publishingTimes = form.publishingTimes.filterIndexed { i, _ -> i != idx }
                                                }
                                        )
                                    }
                                } else null,
                                label = { Text(format24hTo12hDisplay(hhmm)) },
                                modifier = Modifier.testTag("automation_time_slot_$idx")
                            )
                        }

                        if (form.publishingTimes.size < 4) {
                            OutlinedButton(
                                onClick = { timePickerEditIndex = -1 },
                                modifier = Modifier
                                    .height(40.dp)
                                    .testTag("automation_add_time_button"),
                                contentPadding = PaddingValues(horizontal = 12.dp, vertical = 4.dp)
                            ) {
                                Icon(Icons.Rounded.Add, contentDescription = null, modifier = Modifier.size(16.dp))
                                Spacer(modifier = Modifier.width(4.dp))
                                Text("Add Time")
                            }
                        }
                    }

                    if (form.publishingTimes.size > 1) {
                        Text(
                            text = "Tip: Tap a chip to edit its clock time; tap Reset to 1 slot if you want only 1 video/day.",
                            style = MaterialTheme.typography.labelSmall,
                            color = MaterialTheme.colorScheme.onSurfaceVariant
                        )
                        OutlinedButton(
                            onClick = { form.publishingTimes = listOf(form.publishingTimes.first()) },
                            modifier = Modifier.height(36.dp),
                            contentPadding = PaddingValues(horizontal = 12.dp, vertical = 2.dp)
                        ) {
                            Text("Keep Only 1 Slot (${format24hTo12hDisplay(form.publishingTimes.first())})")
                        }
                    }

                    Row(verticalAlignment = Alignment.CenterVertically) {
                        Icon(
                            imageVector = Icons.Rounded.Public,
                            contentDescription = null,
                            modifier = Modifier.size(16.dp),
                            tint = PipelineCyan
                        )
                        Spacer(modifier = Modifier.width(6.dp))
                        Text("Timezone: ${form.timezone}", style = MaterialTheme.typography.titleSmall)
                    }
                    FlowRow(
                        horizontalArrangement = Arrangement.spacedBy(8.dp),
                        verticalArrangement = Arrangement.spacedBy(4.dp)
                    ) {
                        COMMON_TIMEZONES.forEach { (tzId, label) ->
                            FilterChip(
                                selected = form.timezone == tzId,
                                onClick = { form.timezone = tzId },
                                label = { Text(label) }
                            )
                        }
                    }

                    Text("Active Days of Week", style = MaterialTheme.typography.titleSmall)
                    FlowRow(horizontalArrangement = Arrangement.spacedBy(6.dp)) {
                        listOf("mon", "tue", "wed", "thu", "fri", "sat", "sun").forEach { day ->
                            val isSelected = form.selectedDays.contains(day)
                            FilterChip(
                                selected = isSelected,
                                onClick = {
                                    form.selectedDays = if (isSelected && form.selectedDays.size > 1) {
                                        form.selectedDays - day
                                    } else {
                                        form.selectedDays + day
                                    }
                                },
                                label = { Text(day.uppercase()) }
                            )
                        }
                    }

                    OutlinedTextField(
                        value = form.preferredTopics,
                        onValueChange = { form.preferredTopics = it },
                        label = { Text("Preferred Topics (comma-separated)") },
                        modifier = Modifier.fillMaxWidth()
                    )
                    OutlinedTextField(
                        value = form.avoidedTopics,
                        onValueChange = { form.avoidedTopics = it },
                        label = { Text("Avoided Topics (comma-separated)") },
                        modifier = Modifier.fillMaxWidth()
                    )
                }
            }
        }

        // Publishing, Concurrency & Retries
        item {
            Card(
                shape = MaterialTheme.shapes.medium,
                colors = CardDefaults.cardColors(containerColor = MaterialTheme.colorScheme.surface),
                border = BorderStroke(1.dp, MaterialTheme.colorScheme.outline)
            ) {
                Column(
                    modifier = Modifier.padding(16.dp),
                    verticalArrangement = Arrangement.spacedBy(12.dp)
                ) {
                    Text("Voice, Subtitles & YouTube Policy", style = MaterialTheme.typography.titleMedium)

                    VoiceSelectorSection(
                        selectedProvider = form.voiceProvider,
                        selectedVoiceId = form.voiceId,
                        voiceSpeed = voiceState.voiceSpeed,
                        onProviderChange = { form.voiceProvider = it },
                        onVoiceChange = { form.voiceId = it },
                        onSpeedChange = {},
                        voices = voiceState.voices,
                        previewingVoiceId = voiceState.previewingVoiceId,
                        playingVoiceId = voiceState.playingVoiceId,
                        previewError = voiceState.previewError,
                        onPreviewVoice = { vid ->
                            onPreviewVoice(vid, form.voiceProvider, form.language, 1.0)
                        },
                        onStopPreview = onStopVoicePreview,
                        onOpenFullVoiceStudio = onOpenVoiceStudio
                    )

                    Text("Colorful Subtitle Preset", style = MaterialTheme.typography.titleSmall)
                    FlowRow(
                        horizontalArrangement = Arrangement.spacedBy(8.dp),
                        verticalArrangement = Arrangement.spacedBy(4.dp)
                    ) {
                        STUDIO_SUBTITLE_PRESETS.forEach { preset ->
                            FilterChip(
                                selected = form.subtitleStyle.equals(preset.id, ignoreCase = true),
                                onClick = { form.subtitleStyle = preset.id },
                                label = { Text(preset.name) }
                            )
                        }
                    }

                    Row(
                        modifier = Modifier.fillMaxWidth(),
                        horizontalArrangement = Arrangement.SpaceBetween,
                        verticalAlignment = Alignment.CenterVertically
                    ) {
                        Column(modifier = Modifier.weight(1f)) {
                            Text("Authorize Automatic Publishing", style = MaterialTheme.typography.titleSmall)
                            Text(
                                text = "When on, uploads automatically at your scheduled time to the selected channel",
                                style = MaterialTheme.typography.bodySmall,
                                color = MaterialTheme.colorScheme.onSurfaceVariant
                            )
                        }
                        Switch(checked = form.autoPublish, onCheckedChange = { form.autoPublish = it })
                    }

                    Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                        listOf("private", "unlisted", "public").forEach { priv ->
                            FilterChip(
                                selected = form.uploadPrivacy == priv,
                                onClick = { form.uploadPrivacy = priv },
                                label = { Text(priv.replaceFirstChar { it.uppercase() }) }
                            )
                        }
                    }

                    Text(
                        text = "Max Concurrent Jobs: ${form.maxConcurrentJobs} • Max Retries: ${form.maxRetries}",
                        style = MaterialTheme.typography.labelMedium,
                        color = MaterialTheme.colorScheme.onSurfaceVariant
                    )
                    Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                        listOf(1, 2, 3).forEach { c ->
                            FilterChip(
                                selected = form.maxConcurrentJobs == c,
                                onClick = { form.maxConcurrentJobs = c },
                                label = { Text("$c Concurrent") }
                            )
                        }
                        listOf(2, 3, 5).forEach { r ->
                            FilterChip(
                                selected = form.maxRetries == r,
                                onClick = { form.maxRetries = r },
                                label = { Text("$r Retries") }
                            )
                        }
                    }

                    ViralProductionControlsSection(
                        editingPace = form.editingPace,
                        bgmMood = form.bgmMood,
                        sfxEnabled = form.sfxEnabled,
                        colorGrade = form.colorGrade,
                        whisperSync = form.whisperSync,
                        hookBannerEnabled = form.hookBannerEnabled,
                        onEditingPaceChange = { form.editingPace = it },
                        onBgmMoodChange = { form.bgmMood = it },
                        onSfxEnabledChange = { form.sfxEnabled = it },
                        onColorGradeChange = { form.colorGrade = it },
                        onWhisperSyncChange = { form.whisperSync = it },
                        onHookBannerEnabledChange = { form.hookBannerEnabled = it },
                        showHookStyleSelector = true,
                        hookStyle = form.hookStyle,
                        onHookStyleChange = { form.hookStyle = it },
                        modifier = Modifier.padding(top = 6.dp)
                    )
                }
            }
        }

        // Multi-Speaker Voice Cast for Scheduled Stories
        item {
            Card(
                shape = MaterialTheme.shapes.medium,
                colors = CardDefaults.cardColors(containerColor = MaterialTheme.colorScheme.surface),
                border = BorderStroke(
                    1.dp,
                    if (form.voiceCast.enabled) StudioEmerald.copy(alpha = 0.55f) else MaterialTheme.colorScheme.outline
                )
            ) {
                Column(
                    modifier = Modifier.padding(16.dp),
                    verticalArrangement = Arrangement.spacedBy(8.dp)
                ) {
                    Text(copy.multiSpeakerCardTitle, style = MaterialTheme.typography.titleMedium)
                    Text(
                        text = copy.multiSpeakerCardDesc,
                        style = MaterialTheme.typography.bodySmall,
                        color = MaterialTheme.colorScheme.onSurfaceVariant
                    )
                    StoryVoiceCastSection(
                        voiceCast = form.voiceCast,
                        voices = voiceState.voices,
                        onVoiceCastChange = { form.voiceCast = it },
                        onPreviewMember = { vid, roleType, mood, spd ->
                            onPreviewCastMember(vid, form.voiceProvider, form.language, spd, roleType, mood)
                        },
                        previewingVoiceId = voiceState.previewingVoiceId,
                        playingVoiceId = voiceState.playingVoiceId,
                        onStopPreview = onStopVoicePreview,
                        seriesLockBadge = form.seriesEnabled,
                        savedPresets = savedVoiceCastPresets,
                        onSaveCastPreset = onSaveVoiceCastPreset,
                        onDeleteCastPreset = onDeleteVoiceCastPreset
                    )
                }
            }
        }

        // Continuous Multi-Part Story Series + Smooth Motion AI Visuals
        item {
            AutopilotSeriesAndVisualsCard(
                copy = copy,
                seriesEnabled = form.seriesEnabled,
                seriesTitle = form.seriesTitle,
                seriesTotalParts = form.seriesTotalParts,
                seriesCurrentPart = form.seriesCurrentPart,
                seriesPreviousSummary = form.seriesPreviousSummary,
                visualMode = form.visualMode,
                visualArtStyle = form.visualArtStyle,
                characterBible = form.characterBible,
                onSeriesEnabledChange = { form.seriesEnabled = it },
                onSeriesTitleChange = { form.seriesTitle = it },
                onSeriesTotalPartsChange = { form.seriesTotalParts = it },
                onResetSeriesPart = {
                    form.seriesCurrentPart = 1
                    form.seriesPreviousSummary = ""
                },
                onSmoothAiVisualsChange = { enabled ->
                    form.visualMode = if (enabled) "ai_images" else "auto_hybrid"
                },
                onVisualArtStyleChange = { form.visualArtStyle = it },
                onCharacterBibleChange = { form.characterBible = it }
            )
        }

        // Save Schedule Button
        item {
            Button(
                onClick = {
                    val safeTimes = form.publishingTimes
                        .filter { Regex("^\\d{2}:\\d{2}$").matches(it) }
                        .ifEmpty { listOf("18:00") }
                    val safeTz = form.timezone.ifBlank { TimeZone.getDefault().id }

                    // Merge current channel profile into preferences.channel_schedules without losing other channels
                    val mergedChannelSchedules = savedChannelMap.toMutableMap()
                    if (selectedChannel != null) {
                        mergedChannelSchedules[selectedChannel.id] = ChannelAutopilotProfile(
                            channelId = selectedChannel.id,
                            channelName = selectedChannel.channelName,
                            enabled = form.channelEnabled,
                            niche = form.niche,
                            language = form.language,
                            audienceCountry = form.audienceCountry,
                            videoFormat = form.format,
                            durationSeconds = form.durationSeconds,
                            videosPerDay = safeTimes.size,
                            publishingTimes = safeTimes,
                            daysOfWeek = form.selectedDays,
                            timezone = safeTz,
                            voiceProvider = form.voiceProvider,
                            voiceId = form.voiceId,
                            subtitleStyle = form.subtitleStyle,
                            autoPublish = form.autoPublish,
                            uploadPrivacy = form.uploadPrivacy,
                            preferredTopics = form.preferredTopics,
                            avoidedTopics = form.avoidedTopics,
                            editingPace = form.editingPace,
                            bgmMood = form.bgmMood,
                            sfxEnabled = form.sfxEnabled,
                            colorGrade = form.colorGrade,
                            whisperSync = form.whisperSync,
                            hookStyle = form.hookStyle,
                            hookBannerEnabled = form.hookBannerEnabled,
                            strictScriptGate = form.strictScriptGate,
                            requireScriptApproval = form.requireScriptApproval,
                            voiceCast = form.voiceCast,
                            visualMode = form.visualMode,
                            visualArtStyle = form.visualArtStyle,
                            characterBible = form.characterBible,
                            seriesEnabled = form.seriesEnabled,
                            seriesTitle = form.seriesTitle,
                            seriesTotalParts = form.seriesTotalParts,
                            seriesCurrentPart = form.seriesCurrentPart,
                            seriesPreviousSummary = form.seriesPreviousSummary
                        )
                    }

                    val seriesWireMap = buildSeriesConfigWireMap(
                        enabled = form.seriesEnabled,
                        title = form.seriesTitle,
                        totalParts = form.seriesTotalParts,
                        currentPart = form.seriesCurrentPart,
                        previousSummary = form.seriesPreviousSummary
                    )

                    val prefsPayload = mutableMapOf<String, Any>(
                        "topic_preferences" to form.preferredTopics.split(",").map { it.trim() }.filter { it.isNotBlank() },
                        "avoided_topics" to form.avoidedTopics.split(",").map { it.trim() }.filter { it.isNotBlank() },
                        "voice_provider" to form.voiceProvider,
                        "voice_id" to form.voiceId,
                        "voice_cast" to voiceCastToWireMap(form.voiceCast),
                        "visual_mode" to form.visualMode,
                        "visual_art_style" to form.visualArtStyle,
                        "character_bible" to form.characterBible.trim(),
                        "series_config" to seriesWireMap,
                        "subtitle_style" to form.subtitleStyle,
                        "upload_privacy" to form.uploadPrivacy,
                        "auto_publish" to form.autoPublish,
                        "editing_pace" to form.editingPace,
                        "bgm_mood" to form.bgmMood,
                        "sfx_enabled" to form.sfxEnabled,
                        "color_grade" to form.colorGrade,
                        "whisper_sync" to form.whisperSync,
                        "hook_style" to form.hookStyle,
                        "hook_banner" to form.hookBannerEnabled,
                        "strict_script_gate" to form.strictScriptGate,
                        "require_script_approval" to form.requireScriptApproval,
                        "max_concurrent_jobs" to form.maxConcurrentJobs,
                        "max_retries" to form.maxRetries
                    )
                    if (mergedChannelSchedules.isNotEmpty()) {
                        prefsPayload["channel_schedules"] = mergedChannelSchedules.values.map { it.toWireMap() }
                    }
                    if (selectedChannel != null) {
                        prefsPayload["youtube_account_id"] = selectedChannel.id
                    }

                    onSaveSchedule(
                        UpdateScheduleRequest(
                            enabled = masterEnabled,
                            niche = form.niche,
                            language = form.language.ifBlank { "en" },
                            audienceCountry = form.audienceCountry.ifBlank { defaultCountryForLanguage(form.language) },
                            videoFormat = form.format,
                            durationSeconds = form.durationSeconds,
                            videosPerDay = safeTimes.size,
                            publishingTimes = safeTimes,
                            daysOfWeek = form.selectedDays.toList(),
                            timezone = safeTz,
                            preferences = prefsPayload
                        )
                    )
                },
                modifier = Modifier
                    .fillMaxWidth()
                    .height(54.dp)
                    .testTag("save_automation_settings_button"),
                colors = ButtonDefaults.buttonColors(containerColor = SignalCrimson)
            ) {
                Icon(Icons.Rounded.Save, contentDescription = null)
                Spacer(modifier = Modifier.width(8.dp))
                Text(
                    selectedChannel?.let { "${copy.saveScheduleBtn} (${it.channelName})" }
                        ?: copy.saveScheduleBtn
                )
            }
            Spacer(modifier = Modifier.height(16.dp))
        }
    }
}

@Stable
private class AutomationFormState(
    channelEnabled: Boolean,
    niche: String,
    language: String,
    audienceCountry: String,
    format: String,
    durationSeconds: Int,
    publishingTimes: List<String>,
    selectedDays: Set<String>,
    timezone: String,
    preferredTopics: String,
    avoidedTopics: String,
    voiceProvider: String,
    voiceId: String,
    subtitleStyle: String,
    uploadPrivacy: String,
    autoPublish: Boolean,
    editingPace: String,
    bgmMood: String,
    sfxEnabled: Boolean,
    colorGrade: String,
    whisperSync: Boolean,
    hookStyle: String,
    hookBannerEnabled: Boolean,
    strictScriptGate: Boolean,
    requireScriptApproval: Boolean,
    voiceCast: VoiceCastConfigDto,
    visualMode: String,
    visualArtStyle: String,
    characterBible: String,
    seriesEnabled: Boolean,
    seriesTitle: String,
    seriesTotalParts: Int,
    seriesCurrentPart: Int,
    seriesPreviousSummary: String,
    maxConcurrentJobs: Int,
    maxRetries: Int
) {
    var channelEnabled by mutableStateOf(channelEnabled)
    var niche by mutableStateOf(niche)
    var language by mutableStateOf(language)
    var audienceCountry by mutableStateOf(audienceCountry)
    var format by mutableStateOf(format)
    var durationSeconds by mutableIntStateOf(durationSeconds)
    var publishingTimes by mutableStateOf(publishingTimes)
    var selectedDays by mutableStateOf(selectedDays)
    var timezone by mutableStateOf(timezone)
    var preferredTopics by mutableStateOf(preferredTopics)
    var avoidedTopics by mutableStateOf(avoidedTopics)
    var voiceProvider by mutableStateOf(voiceProvider)
    var voiceId by mutableStateOf(voiceId)
    var subtitleStyle by mutableStateOf(subtitleStyle)
    var uploadPrivacy by mutableStateOf(uploadPrivacy)
    var autoPublish by mutableStateOf(autoPublish)
    var editingPace by mutableStateOf(editingPace)
    var bgmMood by mutableStateOf(bgmMood)
    var sfxEnabled by mutableStateOf(sfxEnabled)
    var colorGrade by mutableStateOf(colorGrade)
    var whisperSync by mutableStateOf(whisperSync)
    var hookStyle by mutableStateOf(hookStyle)
    var hookBannerEnabled by mutableStateOf(hookBannerEnabled)
    var strictScriptGate by mutableStateOf(strictScriptGate)
    var requireScriptApproval by mutableStateOf(requireScriptApproval)
    var voiceCast by mutableStateOf(voiceCast)
    var visualMode by mutableStateOf(visualMode)
    var visualArtStyle by mutableStateOf(visualArtStyle)
    var characterBible by mutableStateOf(characterBible)
    var seriesEnabled by mutableStateOf(seriesEnabled)
    var seriesTitle by mutableStateOf(seriesTitle)
    var seriesTotalParts by mutableIntStateOf(seriesTotalParts)
    var seriesCurrentPart by mutableIntStateOf(seriesCurrentPart)
    var seriesPreviousSummary by mutableStateOf(seriesPreviousSummary)
    var maxConcurrentJobs by mutableIntStateOf(maxConcurrentJobs)
    var maxRetries by mutableIntStateOf(maxRetries)
}

private fun buildAutomationFormState(
    existing: com.example.core.network.ScheduleDto?,
    existingPrefs: Map<String, Any?>,
    activeSavedChannel: ChannelAutopilotProfile?
): AutomationFormState {
    val lang = activeSavedChannel?.language ?: existing?.language ?: "hi"
    val defaultTz = TimeZone.getDefault().id
    val loadedTz = activeSavedChannel?.timezone ?: existing?.timezone
    val rawTimes = activeSavedChannel?.publishingTimes
        ?: existing?.publishingTimes?.takeIf { it.isNotEmpty() }
        ?: listOf("18:00")
    val rawSub = activeSavedChannel?.subtitleStyle
        ?: existingPrefs["subtitle_style"]?.toString()?.let { raw ->
            when (raw.lowercase()) {
                "bold_shorts" -> "mrbeast"
                "classic_clean", "minimal" -> "classic"
                else -> raw
            }
        }
        ?: "mrbeast"

    val globalSeries = parseSeriesMap(existingPrefs["series_config"])
    val resolvedCast = activeSavedChannel?.voiceCast
        ?: parseVoiceCastFromWireMap(existingPrefs["voice_cast"])
        ?: defaultFamilyStoryCast(enabled = false)

    return AutomationFormState(
        channelEnabled = activeSavedChannel?.enabled ?: true,
        niche = activeSavedChannel?.niche ?: existing?.niche ?: "Facts",
        language = lang,
        audienceCountry = activeSavedChannel?.audienceCountry
            ?: existing?.audienceCountry
            ?: defaultCountryForLanguage(lang),
        format = activeSavedChannel?.videoFormat ?: existing?.videoFormat ?: "9:16",
        durationSeconds = activeSavedChannel?.durationSeconds ?: existing?.durationSeconds ?: 60,
        publishingTimes = rawTimes,
        selectedDays = activeSavedChannel?.daysOfWeek
            ?: (existing?.daysOfWeek ?: listOf("mon", "tue", "wed", "thu", "fri", "sat", "sun")).toSet(),
        timezone = if (loadedTz.isNullOrBlank() || loadedTz == "UTC") defaultTz else loadedTz,
        preferredTopics = activeSavedChannel?.preferredTopics
            ?: (existingPrefs["topic_preferences"] as? List<*>)?.joinToString(", ")
            ?: "",
        avoidedTopics = activeSavedChannel?.avoidedTopics
            ?: (existingPrefs["avoided_topics"] as? List<*>)?.joinToString(", ")
            ?: "",
        voiceProvider = activeSavedChannel?.voiceProvider
            ?: existingPrefs["voice_provider"]?.toString()
            ?: "gemini_tts",
        voiceId = activeSavedChannel?.voiceId
            ?: existingPrefs["voice_id"]?.toString()
            ?: "Charon",
        subtitleStyle = rawSub,
        uploadPrivacy = activeSavedChannel?.uploadPrivacy
            ?: existingPrefs["upload_privacy"]?.toString()
            ?: "private",
        autoPublish = activeSavedChannel?.autoPublish
            ?: (existingPrefs["auto_publish"] as? Boolean ?: true),
        editingPace = activeSavedChannel?.editingPace
            ?: existingPrefs["editing_pace"]?.toString()?.ifBlank { "viral_fast" }
            ?: "viral_fast",
        bgmMood = activeSavedChannel?.bgmMood
            ?: existingPrefs["bgm_mood"]?.toString()?.ifBlank { "auto" }
            ?: "auto",
        sfxEnabled = activeSavedChannel?.sfxEnabled
            ?: (existingPrefs["sfx_enabled"] as? Boolean ?: true),
        colorGrade = activeSavedChannel?.colorGrade
            ?: existingPrefs["color_grade"]?.toString()?.ifBlank { "vibrant" }
            ?: "vibrant",
        whisperSync = activeSavedChannel?.whisperSync
            ?: (existingPrefs["whisper_sync"] as? Boolean ?: true),
        hookStyle = activeSavedChannel?.hookStyle
            ?: existingPrefs["hook_style"]?.toString()?.ifBlank { null }
            ?: "story_arc",
        hookBannerEnabled = activeSavedChannel?.hookBannerEnabled
            ?: (existingPrefs["hook_banner"] as? Boolean ?: true),
        strictScriptGate = activeSavedChannel?.strictScriptGate
            ?: (existingPrefs["strict_script_gate"] as? Boolean ?: true),
        requireScriptApproval = activeSavedChannel?.requireScriptApproval
            ?: (existingPrefs["require_script_approval"] as? Boolean ?: false),
        voiceCast = resolvedCast,
        visualMode = activeSavedChannel?.visualMode
            ?: existingPrefs["visual_mode"]?.toString()?.ifBlank { "auto_hybrid" }
            ?: "auto_hybrid",
        visualArtStyle = activeSavedChannel?.visualArtStyle
            ?: existingPrefs["visual_art_style"]?.toString()?.ifBlank { "auto" }
            ?: "auto",
        characterBible = activeSavedChannel?.characterBible
            ?: existingPrefs["character_bible"]?.toString().orEmpty(),
        seriesEnabled = activeSavedChannel?.seriesEnabled ?: globalSeries.enabled,
        seriesTitle = activeSavedChannel?.seriesTitle ?: globalSeries.title,
        seriesTotalParts = activeSavedChannel?.seriesTotalParts ?: globalSeries.totalParts,
        seriesCurrentPart = activeSavedChannel?.seriesCurrentPart ?: globalSeries.currentPart,
        seriesPreviousSummary = activeSavedChannel?.seriesPreviousSummary ?: globalSeries.previousSummary,
        maxConcurrentJobs = (existingPrefs["max_concurrent_jobs"] as? Number)?.toInt() ?: 1,
        maxRetries = (existingPrefs["max_retries"] as? Number)?.toInt() ?: 3
    )
}
