package com.example.ui.screens

import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.ExperimentalLayoutApi
import androidx.compose.foundation.layout.FlowRow
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.rounded.AutoAwesome
import androidx.compose.material.icons.rounded.CalendarMonth
import androidx.compose.material.icons.rounded.EditNote
import androidx.compose.material.icons.rounded.Explore
import androidx.compose.material.icons.rounded.Forum
import androidx.compose.material.icons.rounded.Groups
import androidx.compose.material.icons.rounded.Layers
import androidx.compose.material.icons.rounded.Schedule
import androidx.compose.material.icons.rounded.SmartDisplay
import androidx.compose.material3.Card
import androidx.compose.material3.CardDefaults
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material3.FilterChip
import androidx.compose.material3.Icon
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedButton
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.Surface
import androidx.compose.material3.Switch
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.remember
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.unit.dp
import com.example.core.database.CachedYouTubeChannelEntity
import com.example.core.network.TopicSuggestionDto
import com.example.ui.components.countSpokenScriptWords
import com.example.ui.components.detectDialogueSpeakersInScript
import com.example.ui.components.format24hTo12hDisplay
import com.example.ui.components.formatHourMinute24
import com.example.ui.components.formatIsoToLocalDisplay
import com.example.ui.components.formatLocalDateSummary
import com.example.ui.theme.PipelineCyan
import com.example.ui.theme.StudioAmber
import com.example.ui.theme.StudioEmerald

@OptIn(ExperimentalLayoutApi::class)
@Composable
internal fun CreateScriptSourceCard(
    scriptMode: String,
    topic: String,
    customScript: String,
    customScriptError: Boolean,
    bulkSeriesName: String,
    bulkTopicsText: String,
    bulkTopicsError: Boolean,
    bulkScheduleIntervalHours: Int,
    selectedTopicType: String,
    isResearchingTopics: Boolean,
    topicSuggestions: List<TopicSuggestionDto>,
    onScriptModeChange: (String) -> Unit,
    onTopicChange: (String) -> Unit,
    onCustomScriptChange: (String) -> Unit,
    onBulkSeriesNameChange: (String) -> Unit,
    onBulkTopicsTextChange: (String) -> Unit,
    onBulkScheduleIntervalChange: (Int) -> Unit,
    onTopicTypeChange: (String) -> Unit,
    onResearchClick: (count: Int) -> Unit,
    onFillBulkFromResearch: () -> Unit,
    onOpenScriptStudio: () -> Unit = {},
    voiceCastEnabled: Boolean = false,
    onAutoEnableVoiceCastFromScript: (List<String>) -> Unit = {}
) {
    val customWordCount = remember(customScript) {
        countSpokenScriptWords(customScript)
    }
    val detectedSpeakers = remember(customScript) {
        detectDialogueSpeakersInScript(customScript)
    }
    val estimatedCustomSec = remember(customWordCount) {
        if (customWordCount == 0) 0 else (customWordCount / 2.35).toInt().coerceIn(10, 1800)
    }
    Card(
        shape = MaterialTheme.shapes.medium,
        colors = CardDefaults.cardColors(containerColor = MaterialTheme.colorScheme.surface),
        border = BorderStroke(1.dp, MaterialTheme.colorScheme.outline)
    ) {
        Column(
            modifier = Modifier.padding(16.dp),
            verticalArrangement = Arrangement.spacedBy(12.dp)
        ) {
            Text("Script Source", style = MaterialTheme.typography.titleMedium)
            FlowRow(
                modifier = Modifier.fillMaxWidth(),
                horizontalArrangement = Arrangement.spacedBy(8.dp),
                verticalArrangement = Arrangement.spacedBy(6.dp)
            ) {
                FilterChip(
                    selected = scriptMode == "ai",
                    onClick = { onScriptModeChange("ai") },
                    leadingIcon = { Icon(Icons.Rounded.AutoAwesome, contentDescription = null, modifier = Modifier.size(16.dp)) },
                    label = { Text("AI Viral Script") },
                    modifier = Modifier.testTag("create_script_mode_ai_chip")
                )
                FilterChip(
                    selected = scriptMode == "custom",
                    onClick = { onScriptModeChange("custom") },
                    leadingIcon = { Icon(Icons.Rounded.EditNote, contentDescription = null, modifier = Modifier.size(16.dp)) },
                    label = { Text("My Custom Script") },
                    modifier = Modifier.testTag("create_script_mode_custom_chip")
                )
                FilterChip(
                    selected = scriptMode == "bulk",
                    onClick = { onScriptModeChange("bulk") },
                    leadingIcon = { Icon(Icons.Rounded.Layers, contentDescription = null, modifier = Modifier.size(16.dp)) },
                    label = { Text("Bulk Series (2-7)") },
                    modifier = Modifier.testTag("create_script_mode_bulk_chip")
                )
            }

            OutlinedButton(
                onClick = onOpenScriptStudio,
                modifier = Modifier
                    .fillMaxWidth()
                    .height(48.dp)
                    .testTag("create_open_script_studio_button")
            ) {
                Icon(Icons.Rounded.Forum, contentDescription = null, tint = PipelineCyan, modifier = Modifier.size(18.dp))
                Spacer(modifier = Modifier.width(8.dp))
                Text("AI Script Studio (Chat, History & Use in Video)")
            }

            if (scriptMode == "bulk") {
                val parsedBulkTopics = remember(bulkTopicsText) {
                    bulkTopicsText.lineSequence()
                        .map { it.trim().removePrefix("-").removePrefix("•").trim() }
                        .filter { it.length >= 2 }
                        .take(7)
                        .toList()
                }
                OutlinedTextField(
                    value = bulkSeriesName,
                    onValueChange = { if (it.length <= 80) onBulkSeriesNameChange(it) },
                    label = { Text("Series Name Prefix (optional)") },
                    placeholder = { Text("e.g., Space Mysteries -> Space Mysteries Pt.1, Pt.2...") },
                    singleLine = true,
                    modifier = Modifier
                        .fillMaxWidth()
                        .testTag("create_bulk_series_name_input")
                )
                OutlinedTextField(
                    value = bulkTopicsText,
                    onValueChange = onBulkTopicsTextChange,
                    label = { Text("2 to 7 Episode Topics (one topic per line)") },
                    placeholder = {
                        Text("Why black holes bend time\nHow Europa hides a deep ocean\nWhat happens inside Jupiter's storm")
                    },
                    minLines = 4,
                    maxLines = 8,
                    isError = bulkTopicsError,
                    supportingText = {
                        if (bulkTopicsError) {
                            Text("Enter between 2 and 7 episode topics (one per line).")
                        } else {
                            Text(
                                text = "${parsedBulkTopics.size}/7 episodes ready • Cloud workers produce & stagger all episodes automatically",
                                color = PipelineCyan
                            )
                        }
                    },
                    modifier = Modifier
                        .fillMaxWidth()
                        .testTag("create_bulk_topics_input")
                )
                OutlinedButton(
                    onClick = {
                        if (topicSuggestions.size >= 2) onFillBulkFromResearch() else onResearchClick(5)
                    },
                    enabled = !isResearchingTopics,
                    modifier = Modifier
                        .fillMaxWidth()
                        .height(48.dp)
                        .testTag("bulk_fill_from_research_button")
                ) {
                    Icon(Icons.Rounded.Explore, contentDescription = null, modifier = Modifier.size(18.dp))
                    Spacer(modifier = Modifier.width(6.dp))
                    Text(
                        if (isResearchingTopics) "Researching Series Ideas..."
                        else if (topicSuggestions.size >= 2) "Fill ${topicSuggestions.size} Researched Topics"
                        else "AI Research 5 Series Topics"
                    )
                }
                Text("Staggered Publish Spacing (when Auto-Upload is ON)", style = MaterialTheme.typography.labelLarge)
                FlowRow(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                    listOf(0 to "No Stagger", 12 to "Every 12h", 24 to "Every 24h", 48 to "Every 48h").forEach { (hrs, label) ->
                        FilterChip(
                            selected = bulkScheduleIntervalHours == hrs,
                            onClick = { onBulkScheduleIntervalChange(hrs) },
                            label = { Text(label) }
                        )
                    }
                }
            } else if (scriptMode == "custom") {
                OutlinedTextField(
                    value = topic,
                    onValueChange = onTopicChange,
                    label = { Text("Video Title / Topic (optional)") },
                    placeholder = { Text("Auto-generated from your script if left blank") },
                    singleLine = true,
                    modifier = Modifier
                        .fillMaxWidth()
                        .testTag("create_custom_title_input")
                )
                OutlinedTextField(
                    value = customScript,
                    onValueChange = onCustomScriptChange,
                    label = { Text("Paste Your Exact Voiceover Script") },
                    placeholder = {
                        Text("Paste your Hindi, Hinglish, or English script here. AI will voice every word verbatim and cut 1-2s visuals + synced captions to match each sentence!")
                    },
                    minLines = 5,
                    maxLines = 10,
                    isError = customScriptError,
                    supportingText = {
                        if (customScriptError) {
                            Text("Please paste at least 10 characters for your custom script.")
                        } else {
                            Text(
                                text = if (customWordCount > 0)
                                    "$customWordCount words • ~${estimatedCustomSec}s video • Exact 1:1 Voiceover & Visual Match"
                                else
                                    "Exact words you paste become the voiceover, captions, and 1-2s visual shots",
                                color = PipelineCyan
                            )
                        }
                    },
                    modifier = Modifier
                        .fillMaxWidth()
                        .testTag("create_custom_script_input")
                )
                if (detectedSpeakers.size >= 2 && !voiceCastEnabled) {
                    Surface(
                        shape = MaterialTheme.shapes.small,
                        color = StudioEmerald.copy(alpha = 0.12f),
                        border = BorderStroke(1.dp, StudioEmerald.copy(alpha = 0.55f)),
                        modifier = Modifier
                            .fillMaxWidth()
                            .clickable { onAutoEnableVoiceCastFromScript(detectedSpeakers) }
                            .testTag("auto_enable_detected_cast_banner")
                    ) {
                        Row(
                            modifier = Modifier.padding(10.dp),
                            verticalAlignment = Alignment.CenterVertically,
                            horizontalArrangement = Arrangement.spacedBy(8.dp)
                        ) {
                            Icon(
                                imageVector = Icons.Rounded.Groups,
                                contentDescription = null,
                                tint = StudioEmerald,
                                modifier = Modifier.size(18.dp)
                            )
                            Text(
                                text = "Detected ${detectedSpeakers.size} speakers (${detectedSpeakers.take(4).joinToString(", ")}) — Tap to assign separate character voices",
                                style = MaterialTheme.typography.labelMedium,
                                color = StudioEmerald
                            )
                        }
                    }
                }
            } else {
                OutlinedTextField(
                    value = topic,
                    onValueChange = onTopicChange,
                    label = { Text("Video Topic (or leave blank to research)") },
                    placeholder = { Text("e.g., How ancient Roman concrete still heals itself") },
                    minLines = 2,
                    maxLines = 4,
                    modifier = Modifier
                        .fillMaxWidth()
                        .testTag("create_topic_input")
                )
                Row(
                    modifier = Modifier.fillMaxWidth(),
                    horizontalArrangement = Arrangement.spacedBy(8.dp)
                ) {
                    listOf("evergreen" to "Evergreen", "trending" to "Trending", "news" to "Verified News").forEach { (id, label) ->
                        FilterChip(
                            selected = selectedTopicType == id,
                            onClick = { onTopicTypeChange(id) },
                            label = { Text(label) }
                        )
                    }
                }
                OutlinedButton(
                    onClick = { onResearchClick(4) },
                    enabled = !isResearchingTopics,
                    modifier = Modifier
                        .fillMaxWidth()
                        .height(48.dp)
                        .testTag("research_topics_button")
                ) {
                    if (isResearchingTopics) {
                        CircularProgressIndicator(modifier = Modifier.size(18.dp), strokeWidth = 2.dp)
                        Spacer(modifier = Modifier.width(8.dp))
                        Text("Researching Verified Topics...")
                    } else {
                        Icon(Icons.Rounded.Explore, contentDescription = null, modifier = Modifier.size(18.dp))
                        Spacer(modifier = Modifier.width(8.dp))
                        Text("AI Research Verified Topics")
                    }
                }
                if (topicSuggestions.isNotEmpty()) {
                    Column(verticalArrangement = Arrangement.spacedBy(8.dp)) {
                        Text(
                            text = "Tap a suggestion to select it:",
                            style = MaterialTheme.typography.labelLarge,
                            color = PipelineCyan
                        )
                        topicSuggestions.forEach { suggestion ->
                            Card(
                                modifier = Modifier
                                    .fillMaxWidth()
                                    .clickable { onTopicChange(suggestion.topic) },
                                colors = CardDefaults.cardColors(containerColor = MaterialTheme.colorScheme.surfaceVariant)
                            ) {
                                Column(modifier = Modifier.padding(12.dp)) {
                                    Text(text = suggestion.topic, style = MaterialTheme.typography.titleSmall)
                                    if (suggestion.angle.isNotBlank()) {
                                        Text(
                                            text = suggestion.angle,
                                            style = MaterialTheme.typography.bodySmall,
                                            color = MaterialTheme.colorScheme.onSurfaceVariant
                                        )
                                    }
                                    if (suggestion.references.isNotEmpty()) {
                                        Text(
                                            text = "Sources: ${suggestion.references.joinToString { it.source }}",
                                            style = MaterialTheme.typography.labelSmall,
                                            color = PipelineCyan
                                        )
                                    }
                                }
                            }
                        }
                    }
                }
            }
        }
    }
}

@OptIn(ExperimentalLayoutApi::class)
@Composable
internal fun CreateNicheLanguageCard(
    selectedNiche: String,
    selectedLanguage: String,
    onNicheChange: (String) -> Unit,
    onLanguageChange: (String) -> Unit
) {
    Card(
        shape = MaterialTheme.shapes.medium,
        colors = CardDefaults.cardColors(containerColor = MaterialTheme.colorScheme.surface),
        border = BorderStroke(1.dp, MaterialTheme.colorScheme.outline)
    ) {
        Column(
            modifier = Modifier.padding(16.dp),
            verticalArrangement = Arrangement.spacedBy(12.dp)
        ) {
            Text("Niche", style = MaterialTheme.typography.titleMedium)
            FlowRow(
                horizontalArrangement = Arrangement.spacedBy(8.dp),
                verticalArrangement = Arrangement.spacedBy(6.dp)
            ) {
                ALL_STUDIO_NICHES.forEach { niche ->
                    FilterChip(
                        selected = selectedNiche == niche,
                        onClick = { onNicheChange(niche) },
                        label = { Text(niche) }
                    )
                }
            }
            Text("Video Script, Voice & Subtitle Language", style = MaterialTheme.typography.titleMedium)
            FlowRow(
                horizontalArrangement = Arrangement.spacedBy(8.dp),
                verticalArrangement = Arrangement.spacedBy(6.dp)
            ) {
                STUDIO_LANGUAGES.forEach { (code, label) ->
                    FilterChip(
                        selected = selectedLanguage == code,
                        onClick = { onLanguageChange(code) },
                        label = { Text(label) },
                        modifier = Modifier.testTag("create_lang_$code")
                    )
                }
            }
        }
    }
}

@OptIn(ExperimentalLayoutApi::class)
@Composable
internal fun CreateFormatDurationCard(
    scriptMode: String,
    customScript: String,
    selectedFormat: String,
    selectedQuality: String,
    selectedDuration: Int,
    selectedStyle: String,
    onFormatChange: (String) -> Unit,
    onQualityChange: (String) -> Unit,
    onDurationChange: (Int) -> Unit,
    onStyleChange: (String) -> Unit
) {
    Card(
        shape = MaterialTheme.shapes.medium,
        colors = CardDefaults.cardColors(containerColor = MaterialTheme.colorScheme.surface),
        border = BorderStroke(1.dp, MaterialTheme.colorScheme.outline)
    ) {
        Column(
            modifier = Modifier.padding(16.dp),
            verticalArrangement = Arrangement.spacedBy(12.dp)
        ) {
            Text("Video Format & Quality", style = MaterialTheme.typography.titleMedium)
            Row(
                modifier = Modifier.fillMaxWidth(),
                horizontalArrangement = Arrangement.spacedBy(8.dp)
            ) {
                listOf("9:16" to "9:16 Shorts", "16:9" to "16:9 Wide", "1:1" to "1:1 Square").forEach { (fmt, label) ->
                    FilterChip(
                        selected = selectedFormat == fmt,
                        onClick = { onFormatChange(fmt) },
                        label = { Text(label) }
                    )
                }
            }
            Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                listOf("720p", "1080p").forEach { q ->
                    FilterChip(
                        selected = selectedQuality == q,
                        onClick = { onQualityChange(q) },
                        label = { Text("$q H.264") }
                    )
                }
            }
            Text("Target Video Length", style = MaterialTheme.typography.titleMedium)
            if (scriptMode == "custom") {
                val customWords = remember(customScript) { countSpokenScriptWords(customScript) }
                val estSec = if (customWords >= 6) (customWords / 2.35).toInt().coerceIn(10, 1800) else selectedDuration
                Text(
                    text = "Auto-matched to your custom script (~${estSec}s spoken duration)",
                    style = MaterialTheme.typography.bodySmall,
                    color = PipelineCyan
                )
            } else {
                FlowRow(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                    listOf(30 to "30s", 60 to "60s", 180 to "3m", 300 to "5m", 600 to "10m").forEach { (sec, label) ->
                        FilterChip(
                            selected = selectedDuration == sec,
                            onClick = { onDurationChange(sec) },
                            label = { Text(label) }
                        )
                    }
                }
            }
            Text("Content Style", style = MaterialTheme.typography.titleMedium)
            FlowRow(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                STUDIO_CONTENT_STYLES.forEach { style ->
                    FilterChip(
                        selected = selectedStyle == style,
                        onClick = { onStyleChange(style) },
                        label = { Text(style.replace('_', ' ').replaceFirstChar { it.uppercase() }) }
                    )
                }
            }
        }
    }
}

@OptIn(ExperimentalLayoutApi::class)
@Composable
internal fun CreatePublishOptionsCard(
    autoProduce: Boolean,
    autoUpload: Boolean,
    reviewBeforeUpload: Boolean,
    channels: List<CachedYouTubeChannelEntity>,
    selectedChannelId: String?,
    schedulePublishLater: Boolean,
    scheduledDateMillis: Long,
    scheduledHour: Int,
    scheduledMinute: Int,
    computedPublishAtIso: String?,
    privacyStatus: String,
    onAutoProduceChange: (Boolean) -> Unit,
    onAutoUploadChange: (Boolean) -> Unit,
    onReviewBeforeUploadChange: (Boolean) -> Unit,
    onSelectChannel: (String) -> Unit,
    onScheduleLaterChange: (Boolean) -> Unit,
    onPickDate: () -> Unit,
    onPickTime: () -> Unit,
    onPrivacyChange: (String) -> Unit
) {
    Card(
        shape = MaterialTheme.shapes.medium,
        colors = CardDefaults.cardColors(containerColor = MaterialTheme.colorScheme.surface),
        border = BorderStroke(1.dp, MaterialTheme.colorScheme.outline)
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
                Column(modifier = Modifier.weight(1f)) {
                    Text("Automatic Production", style = MaterialTheme.typography.titleMedium)
                    Text(
                        text = if (autoProduce)
                            "Runs full cloud pipeline end-to-end without pausing"
                        else
                            "Pauses after script generation for your manual review & editing",
                        style = MaterialTheme.typography.bodySmall,
                        color = MaterialTheme.colorScheme.onSurfaceVariant
                    )
                }
                Switch(
                    checked = autoProduce,
                    onCheckedChange = onAutoProduceChange,
                    modifier = Modifier.testTag("create_auto_produce_switch")
                )
            }
            Row(
                modifier = Modifier.fillMaxWidth(),
                horizontalArrangement = Arrangement.SpaceBetween,
                verticalAlignment = Alignment.CenterVertically
            ) {
                Column(modifier = Modifier.weight(1f)) {
                    Text("Auto-Upload to YouTube", style = MaterialTheme.typography.titleMedium)
                    Text(
                        text = "Upload directly to the exact channel & publish time you choose below",
                        style = MaterialTheme.typography.bodySmall,
                        color = MaterialTheme.colorScheme.onSurfaceVariant
                    )
                }
                Switch(
                    checked = autoUpload,
                    onCheckedChange = onAutoUploadChange,
                    modifier = Modifier.testTag("create_auto_upload_switch")
                )
            }
            Row(
                modifier = Modifier.fillMaxWidth(),
                horizontalArrangement = Arrangement.SpaceBetween,
                verticalAlignment = Alignment.CenterVertically
            ) {
                Column(modifier = Modifier.weight(1f)) {
                    Text("Review Video Before YouTube Push", style = MaterialTheme.typography.titleMedium)
                    Text(
                        text = if (reviewBeforeUpload)
                            "Recommended — pauses after render so you can preview, replace clips, or edit settings before upload"
                        else
                            "Uploads immediately after rendering without waiting for final preview",
                        style = MaterialTheme.typography.bodySmall,
                        color = MaterialTheme.colorScheme.onSurfaceVariant
                    )
                }
                Switch(
                    checked = reviewBeforeUpload,
                    onCheckedChange = onReviewBeforeUploadChange,
                    modifier = Modifier.testTag("create_review_before_upload_switch")
                )
            }

            if (autoUpload) {
                Text("Target YouTube Channel", style = MaterialTheme.typography.titleSmall)
                if (channels.isEmpty()) {
                    Text(
                        text = "No YouTube channel connected yet. Connect a channel in Settings -> YouTube first.",
                        style = MaterialTheme.typography.bodySmall,
                        color = StudioAmber
                    )
                } else {
                    FlowRow(
                        horizontalArrangement = Arrangement.spacedBy(8.dp),
                        verticalArrangement = Arrangement.spacedBy(6.dp)
                    ) {
                        channels.forEach { ch ->
                            FilterChip(
                                selected = selectedChannelId == ch.id,
                                onClick = { onSelectChannel(ch.id) },
                                leadingIcon = { Icon(Icons.Rounded.SmartDisplay, contentDescription = null, modifier = Modifier.size(16.dp)) },
                                label = { Text(if (ch.isDefault) "${ch.channelName} ★" else ch.channelName) },
                                modifier = Modifier.testTag("create_channel_${ch.id}")
                            )
                        }
                    }
                }
                Text("Publish Timing", style = MaterialTheme.typography.titleSmall)
                Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                    FilterChip(
                        selected = !schedulePublishLater,
                        onClick = { onScheduleLaterChange(false) },
                        label = { Text("Publish Right Away") },
                        modifier = Modifier.testTag("create_publish_now_chip")
                    )
                    FilterChip(
                        selected = schedulePublishLater,
                        onClick = { onScheduleLaterChange(true) },
                        label = { Text("Schedule Date & Time") },
                        modifier = Modifier.testTag("create_schedule_later_chip")
                    )
                }
                if (schedulePublishLater) {
                    Row(
                        modifier = Modifier.fillMaxWidth(),
                        horizontalArrangement = Arrangement.spacedBy(8.dp)
                    ) {
                        OutlinedButton(
                            onClick = onPickDate,
                            modifier = Modifier.weight(1f).height(48.dp).testTag("create_pick_date_button")
                        ) {
                            Icon(Icons.Rounded.CalendarMonth, contentDescription = null, modifier = Modifier.size(18.dp))
                            Spacer(modifier = Modifier.width(6.dp))
                            Text(formatLocalDateSummary(scheduledDateMillis), maxLines = 1)
                        }
                        OutlinedButton(
                            onClick = onPickTime,
                            modifier = Modifier.weight(0.85f).height(48.dp).testTag("create_pick_time_button")
                        ) {
                            Icon(Icons.Rounded.Schedule, contentDescription = null, modifier = Modifier.size(18.dp))
                            Spacer(modifier = Modifier.width(6.dp))
                            Text(format24hTo12hDisplay(formatHourMinute24(scheduledHour, scheduledMinute)))
                        }
                    }
                    formatIsoToLocalDisplay(computedPublishAtIso)?.let { localLabel ->
                        Text(
                            text = "YouTube will automatically publish at: $localLabel",
                            style = MaterialTheme.typography.bodySmall,
                            color = PipelineCyan
                        )
                    }
                } else {
                    Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                        listOf("private" to "Private", "unlisted" to "Unlisted", "public" to "Public").forEach { (p, label) ->
                            FilterChip(
                                selected = privacyStatus == p,
                                onClick = { onPrivacyChange(p) },
                                label = { Text(label) }
                            )
                        }
                    }
                }
            }
        }
    }
}
