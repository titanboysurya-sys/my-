package com.example.ui.screens

import androidx.compose.foundation.BorderStroke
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
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.rounded.AutoAwesome
import androidx.compose.material.icons.rounded.CheckCircle
import androidx.compose.material.icons.rounded.ContentCopy
import androidx.compose.material.icons.rounded.FactCheck
import androidx.compose.material.icons.rounded.Layers
import androidx.compose.material.icons.rounded.MovieFilter
import androidx.compose.material.icons.rounded.Public
import androidx.compose.material.icons.rounded.Speed
import androidx.compose.material.icons.rounded.Style
import androidx.compose.material.icons.rounded.Verified
import androidx.compose.material.icons.rounded.WarningAmber
import androidx.compose.material3.AssistChip
import androidx.compose.material3.Button
import androidx.compose.material3.ButtonDefaults
import androidx.compose.material3.Card
import androidx.compose.material3.CardDefaults
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.FilterChip
import androidx.compose.material3.HorizontalDivider
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.ModalBottomSheet
import androidx.compose.material3.OutlinedButton
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.LocalUriHandler
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import com.example.core.network.ScriptStudioProductionPackDto
import com.example.core.network.ScriptStudioVerificationDto
import com.example.ui.theme.PipelineCyan
import com.example.ui.theme.SignalCrimson
import com.example.ui.theme.StudioAmber
import com.example.ui.theme.StudioEmerald
import com.example.ui.viewmodel.ScriptSeriesPartItem

internal val REFERENCE_STYLE_PRESETS = listOf(
    "58h True-Story Flow" to """58 घंटे तक कुएँ में फँसी रही मासूम बच्ची! 😱😭
सोचिए, एक छोटी-सी बच्ची गहरे कुएँ में गिर जाए और उसे बचाने के लिए पूरा देश दुआ करने लगे!
1987 में अमेरिका के टेक्सास में दो साल की एक बच्ची जेसिका मैकक्ल्योर अचानक एक संकरे कुएँ में गिर गई।
वह जमीन के काफी नीचे फँस गई थी और उसे बाहर निकालना बेहद मुश्किल था।
रेस्क्यू टीम ने उसे बचाने के लिए कुएँ के बगल में एक दूसरा गड्ढा खोदना शुरू किया।
करीब 58 घंटे तक बचाव अभियान चलता रहा।
आखिरकार, बचावकर्मियों ने जेसिका को सुरक्षित बाहर निकाल लिया! ❤️😭
यह घटना दुनिया को दिखाती है कि उम्मीद और हिम्मत कभी नहीं छोड़नी चाहिए।
❤️ अगर आप वहाँ होते, तो क्या 58 घंटे तक उसके बचने की दुआ करते?""",
    "Viral Facts Top-3" to """दुनिया के 3 ऐसे सच जिन्हें जानकर आपके होश उड़ जाएंगे! 🤯🔥
नंबर 3: ... (एक लाइन में दमदार फैक्ट + कारण)
नंबर 2: ... (रोचक तथ्य + असर)
नंबर 1 सबसे हैरान करने वाला है! 😱 ...
आप इनमें से कौन-सा पहले से जानते थे? कमेंट में बताएं!""",
    "Emotional Drama" to """Narrator: वो रात उस परिवार की ज़िंदगी बदलने वाली थी... 😢
Wife: क्या हम सच में ये कर पाएंगे? [sigh]
Husband: भरोसा रखो, हिम्मत मत हारो।
Narrator: और अगली सुबह जो हुआ, उसने सबको रुला दिया! ❤️"""
)

@OptIn(ExperimentalLayoutApi::class)
@Composable
internal fun ReferenceStyleClonerSection(
    referenceStyleScript: String,
    onReferenceStyleChange: (String) -> Unit
) {
    Column(verticalArrangement = Arrangement.spacedBy(6.dp)) {
        Row(
            verticalAlignment = Alignment.CenterVertically,
            horizontalArrangement = Arrangement.spacedBy(6.dp)
        ) {
            Icon(Icons.Rounded.Style, contentDescription = null, tint = StudioAmber, modifier = Modifier.size(16.dp))
            Text(
                text = "Style Cloner / Reference Script (Optional)",
                style = MaterialTheme.typography.labelMedium,
                fontWeight = FontWeight.SemiBold
            )
        }
        Text(
            text = "Apni koi pasandida script paste karein ya preset chunein — AI bilkul usi rhythm, hook aur emotion me likhega.",
            style = MaterialTheme.typography.bodySmall,
            color = MaterialTheme.colorScheme.onSurfaceVariant
        )
        FlowRow(horizontalArrangement = Arrangement.spacedBy(6.dp)) {
            REFERENCE_STYLE_PRESETS.forEach { (label, sample) ->
                val isSelected = referenceStyleScript.trim().take(32) == sample.trim().take(32)
                FilterChip(
                    selected = isSelected,
                    onClick = { onReferenceStyleChange(sample) },
                    label = { Text(label) }
                )
            }
            if (referenceStyleScript.isNotBlank()) {
                AssistChip(
                    onClick = { onReferenceStyleChange("") },
                    label = { Text("Clear Style") }
                )
            }
        }
        OutlinedTextField(
            value = referenceStyleScript,
            onValueChange = onReferenceStyleChange,
            label = { Text("Reference Script to Clone") },
            placeholder = { Text("Paste any Hindi/English script whose storytelling style you want AI to copy...") },
            minLines = 3,
            maxLines = 5,
            modifier = Modifier
                .fillMaxWidth()
                .testTag("script_studio_reference_style_input")
        )
    }
}

@OptIn(ExperimentalLayoutApi::class)
@Composable
internal fun ScriptVerificationBadgeCard(
    verification: ScriptStudioVerificationDto
) {
    val uriHandler = LocalUriHandler.current
    val accent = if (verification.verified) StudioEmerald else StudioAmber
    Surface(
        shape = MaterialTheme.shapes.small,
        color = accent.copy(alpha = 0.12f),
        border = BorderStroke(1.dp, accent.copy(alpha = 0.55f)),
        modifier = Modifier
            .fillMaxWidth()
            .testTag("script_studio_verification_card")
    ) {
        Column(
            modifier = Modifier.padding(10.dp),
            verticalArrangement = Arrangement.spacedBy(6.dp)
        ) {
            Row(
                verticalAlignment = Alignment.CenterVertically,
                horizontalArrangement = Arrangement.spacedBy(6.dp)
            ) {
                Icon(
                    imageVector = if (verification.verified) Icons.Rounded.Verified else Icons.Rounded.WarningAmber,
                    contentDescription = if (verification.verified) "Verified script" else "Review needed",
                    tint = accent,
                    modifier = Modifier.size(18.dp)
                )
                Text(
                    text = if (verification.verified) {
                        "100% Fact & Story Verified (${verification.confidenceScore}%)"
                    } else {
                        "Fact Audit Review Needed (${verification.confidenceScore}%)"
                    },
                    style = MaterialTheme.typography.labelLarge,
                    color = accent,
                    fontWeight = FontWeight.Bold
                )
            }

            FlowRow(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                CheckPill("Facts", verification.factCheckPassed)
                CheckPill("Complete Arc", verification.storyCompletePassed)
                CheckPill("Date/Place/Outcome", verification.hasExactDatePlaceWhoOutcome)
            }

            if (verification.issues.isNotEmpty()) {
                verification.issues.forEach { issue ->
                    Text(
                        text = "• $issue",
                        style = MaterialTheme.typography.bodySmall,
                        color = SignalCrimson
                    )
                }
            }

            if (verification.correctedFactsNote.isNotBlank()) {
                Text(
                    text = verification.correctedFactsNote,
                    style = MaterialTheme.typography.bodySmall,
                    color = MaterialTheme.colorScheme.onSurfaceVariant
                )
            }

            if (verification.sources.isNotEmpty()) {
                FlowRow(horizontalArrangement = Arrangement.spacedBy(6.dp)) {
                    verification.sources.forEach { src ->
                        AssistChip(
                            onClick = { runCatching { uriHandler.openUri(src.url) } },
                            leadingIcon = {
                                Icon(Icons.Rounded.Public, contentDescription = null, modifier = Modifier.size(14.dp))
                            },
                            label = {
                                Text(src.title.take(24), maxLines = 1, overflow = TextOverflow.Ellipsis)
                            }
                        )
                    }
                }
            }
        }
    }
}

@Composable
private fun CheckPill(label: String, passed: Boolean) {
    val color = if (passed) StudioEmerald else StudioAmber
    Surface(
        shape = MaterialTheme.shapes.extraSmall,
        color = color.copy(alpha = 0.16f),
        border = BorderStroke(1.dp, color.copy(alpha = 0.45f))
    ) {
        Row(
            modifier = Modifier.padding(horizontal = 8.dp, vertical = 3.dp),
            verticalAlignment = Alignment.CenterVertically,
            horizontalArrangement = Arrangement.spacedBy(4.dp)
        ) {
            Icon(
                imageVector = if (passed) Icons.Rounded.CheckCircle else Icons.Rounded.WarningAmber,
                contentDescription = null,
                tint = color,
                modifier = Modifier.size(12.dp)
            )
            Text(label, style = MaterialTheme.typography.labelSmall, color = color)
        }
    }
}

@OptIn(ExperimentalLayoutApi::class)
@Composable
internal fun ScriptProductionPackCard(
    pack: ScriptStudioProductionPackDto,
    onCopyText: (label: String, value: String) -> Unit
) {
    var selectedTab by remember { mutableIntStateOf(0) }
    val hookColor = if (pack.hookScore >= 8) StudioEmerald else if (pack.hookScore >= 6) StudioAmber else SignalCrimson
    val paceColor = if (pack.pacingStatus == "ideal") StudioEmerald else StudioAmber

    Card(
        shape = MaterialTheme.shapes.small,
        colors = CardDefaults.cardColors(containerColor = MaterialTheme.colorScheme.surface),
        border = BorderStroke(1.dp, PipelineCyan.copy(alpha = 0.4f)),
        modifier = Modifier
            .fillMaxWidth()
            .testTag("script_studio_production_pack_card")
    ) {
        Column(
            modifier = Modifier.padding(10.dp),
            verticalArrangement = Arrangement.spacedBy(8.dp)
        ) {
            // Top Viral & Pacing KPI Strip
            FlowRow(
                horizontalArrangement = Arrangement.spacedBy(6.dp),
                verticalArrangement = Arrangement.spacedBy(6.dp)
            ) {
                MetricPill("Hook ${pack.hookScore}/10", hookColor)
                MetricPill("Story ${pack.storyCompletenessScore}%", PipelineCyan)
                MetricPill("~${pack.estimatedSeconds}s / ${pack.targetSeconds}s", paceColor)
            }

            // Tab selector
            Row(horizontalArrangement = Arrangement.spacedBy(6.dp)) {
                listOf(
                    0 to "Score & Pace",
                    1 to "YouTube SEO",
                    2 to "Scenes (${pack.scenePrompts.size})"
                ).forEach { (idx, label) ->
                    FilterChip(
                        selected = selectedTab == idx,
                        onClick = { selectedTab = idx },
                        label = { Text(label) }
                    )
                }
            }

            when (selectedTab) {
                0 -> {
                    Column(verticalArrangement = Arrangement.spacedBy(4.dp)) {
                        Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(6.dp)) {
                            Icon(Icons.Rounded.AutoAwesome, contentDescription = null, tint = hookColor, modifier = Modifier.size(16.dp))
                            Text(pack.hookFeedback, style = MaterialTheme.typography.bodySmall)
                        }
                        Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(6.dp)) {
                            Icon(Icons.Rounded.Speed, contentDescription = null, tint = paceColor, modifier = Modifier.size(16.dp))
                            Text(pack.pacingNote, style = MaterialTheme.typography.bodySmall, color = MaterialTheme.colorScheme.onSurfaceVariant)
                        }
                    }
                }
                1 -> {
                    Column(verticalArrangement = Arrangement.spacedBy(6.dp)) {
                        if (pack.thumbnailTextIdea.isNotBlank()) {
                            Surface(
                                shape = MaterialTheme.shapes.extraSmall,
                                color = SignalCrimson.copy(alpha = 0.16f),
                                border = BorderStroke(1.dp, SignalCrimson.copy(alpha = 0.5f))
                            ) {
                                Text(
                                    text = "Thumb Text: ${pack.thumbnailTextIdea}",
                                    style = MaterialTheme.typography.labelMedium,
                                    color = SignalCrimson,
                                    fontWeight = FontWeight.Bold,
                                    modifier = Modifier.padding(horizontal = 8.dp, vertical = 4.dp)
                                )
                            }
                        }
                        Text(
                            text = pack.youtubeTitle,
                            style = MaterialTheme.typography.titleSmall,
                            fontWeight = FontWeight.Bold
                        )
                        Text(
                            text = pack.youtubeDescription,
                            style = MaterialTheme.typography.bodySmall,
                            color = MaterialTheme.colorScheme.onSurfaceVariant
                        )
                        if (pack.hashtags.isNotEmpty()) {
                            Text(
                                text = pack.hashtags.joinToString(" "),
                                style = MaterialTheme.typography.labelSmall,
                                color = PipelineCyan
                            )
                        }
                        OutlinedButton(
                            onClick = {
                                val fullSeo = buildString {
                                    appendLine("Title: ${pack.youtubeTitle}")
                                    appendLine("Thumbnail Text: ${pack.thumbnailTextIdea}")
                                    appendLine()
                                    appendLine(pack.youtubeDescription)
                                    if (pack.hashtags.isNotEmpty()) {
                                        appendLine()
                                        appendLine(pack.hashtags.joinToString(" "))
                                    }
                                }
                                onCopyText("YouTube Title & Tags", fullSeo)
                            },
                            modifier = Modifier.fillMaxWidth()
                        ) {
                            Icon(Icons.Rounded.ContentCopy, contentDescription = null, modifier = Modifier.size(16.dp))
                            Spacer(modifier = Modifier.width(6.dp))
                            Text("Copy YouTube Title, Description & Tags")
                        }
                    }
                }
                2 -> {
                    Column(verticalArrangement = Arrangement.spacedBy(6.dp)) {
                        pack.scenePrompts.forEach { scene ->
                            Surface(
                                shape = MaterialTheme.shapes.extraSmall,
                                color = MaterialTheme.colorScheme.surfaceVariant.copy(alpha = 0.5f),
                                modifier = Modifier.fillMaxWidth()
                            ) {
                                Column(modifier = Modifier.padding(8.dp), verticalArrangement = Arrangement.spacedBy(2.dp)) {
                                    Text(
                                        text = "Scene ${scene.sceneNumber}",
                                        style = MaterialTheme.typography.labelSmall,
                                        color = StudioAmber,
                                        fontWeight = FontWeight.Bold
                                    )
                                    if (scene.narrationLine.isNotBlank()) {
                                        Text(
                                            text = scene.narrationLine,
                                            style = MaterialTheme.typography.bodySmall,
                                            maxLines = 2,
                                            overflow = TextOverflow.Ellipsis
                                        )
                                    }
                                    if (scene.visualPrompt.isNotBlank()) {
                                        Text(
                                            text = "Visual: ${scene.visualPrompt}",
                                            style = MaterialTheme.typography.labelSmall,
                                            color = PipelineCyan
                                        )
                                    }
                                }
                            }
                        }
                        if (pack.scenePrompts.isNotEmpty()) {
                            OutlinedButton(
                                onClick = {
                                    val text = pack.scenePrompts.joinToString("\n\n") {
                                        "Scene ${it.sceneNumber}: ${it.narrationLine}\nVisual Prompt: ${it.visualPrompt}"
                                    }
                                    onCopyText("Scene Visual Prompts", text)
                                },
                                modifier = Modifier.fillMaxWidth()
                            ) {
                                Icon(Icons.Rounded.MovieFilter, contentDescription = null, modifier = Modifier.size(16.dp))
                                Spacer(modifier = Modifier.width(6.dp))
                                Text("Copy All Scene Prompts")
                            }
                        }
                    }
                }
            }
        }
    }
}

@Composable
private fun MetricPill(text: String, color: androidx.compose.ui.graphics.Color) {
    Surface(
        shape = MaterialTheme.shapes.small,
        color = color.copy(alpha = 0.14f),
        border = BorderStroke(1.dp, color.copy(alpha = 0.5f))
    ) {
        Text(
            text = text,
            style = MaterialTheme.typography.labelMedium,
            color = color,
            fontWeight = FontWeight.Bold,
            modifier = Modifier.padding(horizontal = 8.dp, vertical = 4.dp)
        )
    }
}

@OptIn(ExperimentalMaterial3Api::class)
@Composable
internal fun QueueSeriesEpisodesSheet(
    seriesTitle: String,
    parts: List<ScriptSeriesPartItem>,
    isQueueing: Boolean,
    hasMultiVoiceCast: Boolean,
    onConfirmQueue: (seriesTitle: String, format: String) -> Unit,
    onDismiss: () -> Unit
) {
    var editableSeriesName by remember(seriesTitle) { mutableStateOf(seriesTitle) }
    var selectedFormat by remember { mutableStateOf("9:16") }

    ModalBottomSheet(onDismissRequest = onDismiss) {
        Column(
            modifier = Modifier
                .fillMaxWidth()
                .padding(horizontal = 16.dp, vertical = 8.dp),
            verticalArrangement = Arrangement.spacedBy(12.dp)
        ) {
            Row(
                verticalAlignment = Alignment.CenterVertically,
                horizontalArrangement = Arrangement.spacedBy(8.dp)
            ) {
                Icon(Icons.Rounded.Layers, contentDescription = null, tint = SignalCrimson)
                Column {
                    Text(
                        text = "Queue All ${parts.size} Parts as Videos",
                        style = MaterialTheme.typography.titleMedium,
                        fontWeight = FontWeight.Bold
                    )
                    Text(
                        text = if (hasMultiVoiceCast) {
                            "Locked Multi-Voice Cast & Character Visuals carry into every part"
                        } else {
                            "Each part creates its own complete video project automatically"
                        },
                        style = MaterialTheme.typography.bodySmall,
                        color = StudioEmerald
                    )
                }
            }

            OutlinedTextField(
                value = editableSeriesName,
                onValueChange = { editableSeriesName = it.take(75) },
                label = { Text("Series Name") },
                singleLine = true,
                modifier = Modifier.fillMaxWidth()
            )

            Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                FilterChip(
                    selected = selectedFormat == "9:16",
                    onClick = { selectedFormat = "9:16" },
                    label = { Text("9:16 Shorts / Reels") }
                )
                FilterChip(
                    selected = selectedFormat == "16:9",
                    onClick = { selectedFormat = "16:9" },
                    label = { Text("16:9 YouTube Video") }
                )
            }

            HorizontalDivider()

            LazyColumn(
                verticalArrangement = Arrangement.spacedBy(8.dp),
                modifier = Modifier
                    .fillMaxWidth()
                    .height((parts.size * 68).coerceIn(120, 240).dp)
            ) {
                items(parts, key = { it.partNumber }) { part ->
                    Surface(
                        shape = MaterialTheme.shapes.small,
                        color = MaterialTheme.colorScheme.surfaceVariant.copy(alpha = 0.5f),
                        modifier = Modifier.fillMaxWidth()
                    ) {
                        Column(modifier = Modifier.padding(10.dp)) {
                            Text(
                                text = part.title,
                                style = MaterialTheme.typography.labelLarge,
                                fontWeight = FontWeight.Bold,
                                maxLines = 1,
                                overflow = TextOverflow.Ellipsis
                            )
                            Text(
                                text = part.script.replace("\n", " "),
                                style = MaterialTheme.typography.bodySmall,
                                color = MaterialTheme.colorScheme.onSurfaceVariant,
                                maxLines = 1,
                                overflow = TextOverflow.Ellipsis
                            )
                        }
                    }
                }
            }

            Button(
                onClick = { onConfirmQueue(editableSeriesName, selectedFormat) },
                enabled = !isQueueing && parts.size >= 2,
                colors = ButtonDefaults.buttonColors(containerColor = SignalCrimson),
                modifier = Modifier
                    .fillMaxWidth()
                    .height(50.dp)
                    .testTag("confirm_queue_all_parts_button")
            ) {
                if (isQueueing) {
                    CircularProgressIndicator(
                        modifier = Modifier.size(18.dp),
                        strokeWidth = 2.dp,
                        color = MaterialTheme.colorScheme.onPrimary
                    )
                    Spacer(modifier = Modifier.width(8.dp))
                    Text("Queueing ${parts.size} Videos...")
                } else {
                    Icon(Icons.Rounded.FactCheck, contentDescription = null, modifier = Modifier.size(18.dp))
                    Spacer(modifier = Modifier.width(8.dp))
                    Text("Queue ${parts.size} Video Projects Now")
                }
            }
            Spacer(modifier = Modifier.height(12.dp))
        }
    }
}
