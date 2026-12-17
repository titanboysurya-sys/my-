package com.example.ui.screens

import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.ExperimentalLayoutApi
import androidx.compose.foundation.layout.FlowRow
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.verticalScroll
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.rounded.Add
import androidx.compose.material.icons.rounded.AutoAwesome
import androidx.compose.material.icons.rounded.ContentCopy
import androidx.compose.material.icons.rounded.DeleteOutline
import androidx.compose.material.icons.rounded.FactCheck
import androidx.compose.material.icons.rounded.Key
import androidx.compose.material.icons.rounded.MovieCreation
import androidx.compose.material.icons.rounded.Psychology
import androidx.compose.material.icons.rounded.Stop
import androidx.compose.material.icons.rounded.VolumeUp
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
import androidx.compose.material3.Switch
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import com.example.core.network.SavedVoiceCastPresetDto
import com.example.core.network.ScriptStudioMessageDto
import com.example.core.network.ScriptStudioSessionDto
import com.example.core.network.VoiceCastConfigDto
import com.example.ui.components.StoryVoiceCastSection
import com.example.ui.components.StudioVoiceOption
import com.example.ui.theme.PipelineCyan
import com.example.ui.theme.SignalCrimson
import com.example.ui.theme.StudioAmber
import com.example.ui.theme.StudioEmerald

private val SCRIPT_STUDIO_NICHES = listOf(
    "Facts", "Stories", "Horror", "Motivation", "Spiritual", "History", "Technology", "Comedy", "Documentary"
)

private val SCRIPT_STUDIO_DURATIONS = listOf(
    30 to "30s",
    60 to "60s",
    90 to "90s",
    180 to "3 min",
    300 to "5 min"
)

@OptIn(ExperimentalLayoutApi::class)
@Composable
internal fun ScriptStudioSettingsPanel(
    selectedProvider: String,
    selectedLanguage: String,
    selectedNiche: String,
    selectedDurationSeconds: Int,
    factCheckEnabled: Boolean,
    referenceStyleScript: String,
    voiceCast: VoiceCastConfigDto,
    characterBible: String,
    voices: List<StudioVoiceOption>,
    savedVoiceCastPresets: List<SavedVoiceCastPresetDto> = emptyList(),
    previewingVoiceId: String?,
    playingVoiceId: String?,
    onSetProvider: (String) -> Unit,
    onSetLanguage: (String) -> Unit,
    onSetNiche: (String) -> Unit,
    onSetDuration: (Int) -> Unit,
    onSetFactCheckEnabled: (Boolean) -> Unit,
    onSetReferenceStyleScript: (String) -> Unit,
    onSetVoiceCast: (VoiceCastConfigDto) -> Unit,
    onSetCharacterBible: (String) -> Unit,
    onSaveVoiceCastPreset: (name: String, cast: VoiceCastConfigDto) -> Unit = { _, _ -> },
    onDeleteVoiceCastPreset: (String) -> Unit = {},
    onPreviewCastMember: (voiceId: String, roleType: String, mood: String, speed: Double) -> Unit,
    onStopVoicePreview: () -> Unit,
    onOpenApiKeys: () -> Unit
) {
    Card(
        shape = MaterialTheme.shapes.medium,
        colors = CardDefaults.cardColors(containerColor = MaterialTheme.colorScheme.surface),
        border = BorderStroke(1.dp, PipelineCyan.copy(alpha = 0.5f)),
        modifier = Modifier.fillMaxWidth()
    ) {
        Column(
            modifier = Modifier
                .fillMaxWidth()
                .heightIn(max = 420.dp)
                .verticalScroll(rememberScrollState())
                .padding(14.dp),
            verticalArrangement = Arrangement.spacedBy(10.dp)
        ) {
            Row(
                modifier = Modifier.fillMaxWidth(),
                horizontalArrangement = Arrangement.SpaceBetween,
                verticalAlignment = Alignment.CenterVertically
            ) {
                Text("AI Model & Series Cast Lock", style = MaterialTheme.typography.titleSmall, fontWeight = FontWeight.Bold)
                OutlinedButton(
                    onClick = onOpenApiKeys,
                    modifier = Modifier.testTag("script_studio_open_api_keys_button")
                ) {
                    Icon(Icons.Rounded.Key, contentDescription = null, modifier = Modifier.size(16.dp))
                    Spacer(modifier = Modifier.width(6.dp))
                    Text("Groq / Gemini Keys")
                }
            }

            Text("AI Engine (uses your API keys)", style = MaterialTheme.typography.labelMedium)
            FlowRow(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                listOf(
                    "auto" to "Auto (Groq + Gemini)",
                    "groq" to "Groq Fast",
                    "gemini" to "Gemini AI"
                ).forEach { (id, label) ->
                    FilterChip(
                        selected = selectedProvider == id,
                        onClick = { onSetProvider(id) },
                        label = { Text(label) },
                        modifier = Modifier.testTag("script_studio_provider_$id")
                    )
                }
            }

            Text("Script Language", style = MaterialTheme.typography.labelMedium)
            FlowRow(horizontalArrangement = Arrangement.spacedBy(6.dp)) {
                STUDIO_LANGUAGES.forEach { (code, label) ->
                    FilterChip(
                        selected = selectedLanguage == code,
                        onClick = { onSetLanguage(code) },
                        label = { Text(label) }
                    )
                }
            }

            Text("Niche / Style", style = MaterialTheme.typography.labelMedium)
            FlowRow(horizontalArrangement = Arrangement.spacedBy(6.dp)) {
                SCRIPT_STUDIO_NICHES.forEach { niche ->
                    FilterChip(
                        selected = selectedNiche.equals(niche, ignoreCase = true),
                        onClick = { onSetNiche(niche) },
                        label = { Text(niche) }
                    )
                }
            }

            Text("Target Video Length", style = MaterialTheme.typography.labelMedium)
            FlowRow(horizontalArrangement = Arrangement.spacedBy(6.dp)) {
                SCRIPT_STUDIO_DURATIONS.forEach { (sec, label) ->
                    FilterChip(
                        selected = selectedDurationSeconds == sec,
                        onClick = { onSetDuration(sec) },
                        label = { Text(label) }
                    )
                }
            }

            HorizontalDivider()

            Row(
                modifier = Modifier.fillMaxWidth(),
                horizontalArrangement = Arrangement.SpaceBetween,
                verticalAlignment = Alignment.CenterVertically
            ) {
                Column(modifier = Modifier.weight(1f).padding(end = 8.dp)) {
                    Row(
                        verticalAlignment = Alignment.CenterVertically,
                        horizontalArrangement = Arrangement.spacedBy(6.dp)
                    ) {
                        Icon(Icons.Rounded.FactCheck, contentDescription = null, tint = StudioEmerald, modifier = Modifier.size(16.dp))
                        Text(
                            text = "100% Fact-Check & Wikipedia Grounding",
                            style = MaterialTheme.typography.labelLarge,
                            fontWeight = FontWeight.SemiBold
                        )
                    }
                    Text(
                        text = "Sahi tarikh, jagah aur parinaam verify karke hi script final karta hai.",
                        style = MaterialTheme.typography.bodySmall,
                        color = MaterialTheme.colorScheme.onSurfaceVariant
                    )
                }
                Switch(
                    checked = factCheckEnabled,
                    onCheckedChange = onSetFactCheckEnabled,
                    modifier = Modifier.testTag("script_studio_fact_check_switch")
                )
            }

            ReferenceStyleClonerSection(
                referenceStyleScript = referenceStyleScript,
                onReferenceStyleChange = onSetReferenceStyleScript
            )

            HorizontalDivider()

            StoryVoiceCastSection(
                voiceCast = voiceCast,
                voices = voices,
                onVoiceCastChange = onSetVoiceCast,
                onPreviewMember = onPreviewCastMember,
                previewingVoiceId = previewingVoiceId,
                playingVoiceId = playingVoiceId,
                onStopPreview = onStopVoicePreview,
                seriesLockBadge = true,
                savedPresets = savedVoiceCastPresets,
                onSaveCastPreset = onSaveVoiceCastPreset,
                onDeleteCastPreset = onDeleteVoiceCastPreset
            )

            OutlinedTextField(
                value = characterBible,
                onValueChange = onSetCharacterBible,
                label = { Text("Series Character Visual Bible (Optional)") },
                placeholder = { Text("e.g., Husband: 32yo Indian man in blue kurta; Wife: red saree; Child: 7yo boy in yellow tee") },
                minLines = 2,
                maxLines = 4,
                modifier = Modifier
                    .fillMaxWidth()
                    .testTag("script_studio_character_bible_input")
            )
        }
    }
}

@Composable
internal fun ScriptStudioMessageBubble(
    message: ScriptStudioMessageDto,
    isLoadingAudio: Boolean = false,
    isPlayingAudio: Boolean = false,
    onTogglePlayAudio: (String) -> Unit = {},
    onCopyScript: (String) -> Unit,
    onCopyMetaText: (String, String) -> Unit = { _, _ -> },
    onUseScriptInVideo: (String) -> Unit
) {
    val isUser = message.role == "user"
    Box(
        modifier = Modifier.fillMaxWidth(),
        contentAlignment = if (isUser) Alignment.CenterEnd else Alignment.CenterStart
    ) {
        Surface(
            shape = RoundedCornerShape(
                topStart = 16.dp,
                topEnd = 16.dp,
                bottomStart = if (isUser) 16.dp else 4.dp,
                bottomEnd = if (isUser) 4.dp else 16.dp
            ),
            color = if (isUser) {
                PipelineCyan.copy(alpha = 0.18f)
            } else {
                MaterialTheme.colorScheme.surface
            },
            border = BorderStroke(
                width = 1.dp,
                color = if (isUser) PipelineCyan.copy(alpha = 0.5f) else MaterialTheme.colorScheme.outline
            ),
            modifier = Modifier.fillMaxWidth(if (isUser) 0.88f else 0.96f)
        ) {
            Column(
                modifier = Modifier.padding(12.dp),
                verticalArrangement = Arrangement.spacedBy(8.dp)
            ) {
                if (!isUser) {
                    Row(
                        verticalAlignment = Alignment.CenterVertically,
                        horizontalArrangement = Arrangement.spacedBy(6.dp)
                    ) {
                        Icon(
                            imageVector = Icons.Rounded.AutoAwesome,
                            contentDescription = null,
                            tint = StudioAmber,
                            modifier = Modifier.size(16.dp)
                        )
                        Text(
                            text = "Yashora AI" + (message.providerUsed?.takeIf { it.isNotBlank() }?.let { " • ${it.uppercase()}" } ?: ""),
                            style = MaterialTheme.typography.labelMedium,
                            color = StudioAmber,
                            fontWeight = FontWeight.Bold
                        )
                    }
                }

                if (message.content.isNotBlank()) {
                    Text(
                        text = message.content,
                        style = MaterialTheme.typography.bodyMedium,
                        color = MaterialTheme.colorScheme.onSurface
                    )
                }

                val script = message.scriptDraft?.trim().orEmpty()
                if (script.isNotBlank()) {
                    val words = script.split(Regex("\\s+")).count { it.isNotBlank() }
                    val approxSec = (words / 2.35).toInt().coerceAtLeast(8)
                    Surface(
                        shape = MaterialTheme.shapes.small,
                        color = MaterialTheme.colorScheme.surfaceVariant.copy(alpha = 0.65f),
                        border = BorderStroke(1.dp, StudioEmerald.copy(alpha = 0.45f)),
                        modifier = Modifier.fillMaxWidth()
                    ) {
                        Column(
                            modifier = Modifier.padding(12.dp),
                            verticalArrangement = Arrangement.spacedBy(8.dp)
                        ) {
                            Row(
                                modifier = Modifier.fillMaxWidth(),
                                horizontalArrangement = Arrangement.SpaceBetween,
                                verticalAlignment = Alignment.CenterVertically
                            ) {
                                Text(
                                    text = "Ready Script • $words words (~${approxSec}s)",
                                    style = MaterialTheme.typography.labelSmall,
                                    color = StudioEmerald,
                                    fontWeight = FontWeight.Bold,
                                    modifier = Modifier.weight(1f)
                                )
                                IconButton(
                                    onClick = { onTogglePlayAudio(script) },
                                    modifier = Modifier.size(48.dp)
                                ) {
                                    when {
                                        isLoadingAudio -> CircularProgressIndicator(
                                            modifier = Modifier.size(18.dp),
                                            strokeWidth = 2.dp,
                                            color = PipelineCyan
                                        )
                                        isPlayingAudio -> Icon(
                                            imageVector = Icons.Rounded.Stop,
                                            contentDescription = "Stop draft audio",
                                            tint = SignalCrimson,
                                            modifier = Modifier.size(20.dp)
                                        )
                                        else -> Icon(
                                            imageVector = Icons.Rounded.VolumeUp,
                                            contentDescription = "Listen to script draft",
                                            tint = StudioAmber,
                                            modifier = Modifier.size(20.dp)
                                        )
                                    }
                                }
                                IconButton(
                                    onClick = { onCopyScript(script) },
                                    modifier = Modifier.size(48.dp)
                                ) {
                                    Icon(
                                        imageVector = Icons.Rounded.ContentCopy,
                                        contentDescription = "Copy script",
                                        tint = PipelineCyan,
                                        modifier = Modifier.size(18.dp)
                                    )
                                }
                            }

                            Text(
                                text = script,
                                style = MaterialTheme.typography.bodyMedium,
                                color = MaterialTheme.colorScheme.onSurface
                            )

                            message.verification?.let { verif ->
                                ScriptVerificationBadgeCard(verification = verif)
                            }

                            message.productionPack?.let { pack ->
                                ScriptProductionPackCard(
                                    pack = pack,
                                    onCopyText = onCopyMetaText
                                )
                            }

                            Button(
                                onClick = { onUseScriptInVideo(script) },
                                colors = ButtonDefaults.buttonColors(containerColor = SignalCrimson),
                                modifier = Modifier
                                    .fillMaxWidth()
                                    .height(48.dp)
                                    .testTag("use_message_script_in_video_button")
                            ) {
                                Icon(Icons.Rounded.MovieCreation, contentDescription = null, modifier = Modifier.size(18.dp))
                                Spacer(modifier = Modifier.width(8.dp))
                                Text("Use This Script in Video")
                            }
                        }
                    }
                }
            }
        }
    }
}

@OptIn(ExperimentalMaterial3Api::class)
@Composable
internal fun ScriptProjectsHistorySheet(
    sessions: List<ScriptStudioSessionDto>,
    activeSessionId: String?,
    onSelectSession: (String) -> Unit,
    onCreateNewProject: () -> Unit,
    onDeleteSession: (String) -> Unit,
    onDismiss: () -> Unit
) {
    ModalBottomSheet(onDismissRequest = onDismiss) {
        Column(
            modifier = Modifier
                .fillMaxWidth()
                .padding(horizontal = 16.dp, vertical = 8.dp),
            verticalArrangement = Arrangement.spacedBy(12.dp)
        ) {
            Row(
                modifier = Modifier.fillMaxWidth(),
                horizontalArrangement = Arrangement.SpaceBetween,
                verticalAlignment = Alignment.CenterVertically
            ) {
                Column {
                    Text("Saved Script Projects (${sessions.size})", style = MaterialTheme.typography.titleMedium, fontWeight = FontWeight.Bold)
                    Text(
                        "Each project keeps its own AI memory & chat history",
                        style = MaterialTheme.typography.bodySmall,
                        color = MaterialTheme.colorScheme.onSurfaceVariant
                    )
                }
                Button(
                    onClick = {
                        onCreateNewProject()
                        onDismiss()
                    },
                    colors = ButtonDefaults.buttonColors(containerColor = PipelineCyan),
                    modifier = Modifier.testTag("history_sheet_new_project_button")
                ) {
                    Icon(Icons.Rounded.Add, contentDescription = null, modifier = Modifier.size(18.dp))
                    Spacer(modifier = Modifier.width(4.dp))
                    Text("New")
                }
            }

            HorizontalDivider()

            if (sessions.isEmpty()) {
                Text(
                    text = "No saved script projects yet. Start chatting to create your first project!",
                    style = MaterialTheme.typography.bodyMedium,
                    color = MaterialTheme.colorScheme.onSurfaceVariant,
                    modifier = Modifier.padding(vertical = 20.dp)
                )
            } else {
                LazyColumn(
                    verticalArrangement = Arrangement.spacedBy(10.dp),
                    modifier = Modifier
                        .fillMaxWidth()
                        .padding(bottom = 24.dp)
                ) {
                    items(sessions, key = { it.id }) { session ->
                        val isActive = session.id == activeSessionId
                        Surface(
                            shape = MaterialTheme.shapes.medium,
                            color = if (isActive) PipelineCyan.copy(alpha = 0.14f) else MaterialTheme.colorScheme.surfaceVariant.copy(alpha = 0.45f),
                            border = BorderStroke(
                                width = if (isActive) 1.5.dp else 1.dp,
                                color = if (isActive) PipelineCyan else MaterialTheme.colorScheme.outline
                            ),
                            modifier = Modifier
                                .fillMaxWidth()
                                .clickable {
                                    onSelectSession(session.id)
                                    onDismiss()
                                }
                                .testTag("script_project_history_item_${session.id}")
                        ) {
                            Row(
                                modifier = Modifier
                                    .fillMaxWidth()
                                    .padding(12.dp),
                                verticalAlignment = Alignment.CenterVertically
                            ) {
                                Column(
                                    modifier = Modifier.weight(1f),
                                    verticalArrangement = Arrangement.spacedBy(4.dp)
                                ) {
                                    Text(
                                        text = session.title,
                                        style = MaterialTheme.typography.titleSmall,
                                        fontWeight = FontWeight.Bold,
                                        maxLines = 1,
                                        overflow = TextOverflow.Ellipsis
                                    )
                                    val castSuffix = session.voiceCast?.takeIf { it.enabled && it.members.size >= 2 }
                                        ?.let { " • ${it.members.size} Voices Locked" } ?: ""
                                    Text(
                                        text = "${session.niche} • ${session.language.uppercase()} • ${session.messages.size} msgs$castSuffix",
                                        style = MaterialTheme.typography.labelSmall,
                                        color = StudioEmerald
                                    )
                                    if (session.memorySummary.isNotBlank()) {
                                        Row(
                                            verticalAlignment = Alignment.CenterVertically,
                                            horizontalArrangement = Arrangement.spacedBy(4.dp)
                                        ) {
                                            Icon(
                                                Icons.Rounded.Psychology,
                                                contentDescription = null,
                                                tint = StudioAmber,
                                                modifier = Modifier.size(14.dp)
                                            )
                                            Text(
                                                text = session.memorySummary,
                                                style = MaterialTheme.typography.bodySmall,
                                                color = MaterialTheme.colorScheme.onSurfaceVariant,
                                                maxLines = 2,
                                                overflow = TextOverflow.Ellipsis
                                            )
                                        }
                                    }
                                }
                                IconButton(
                                    onClick = { onDeleteSession(session.id) },
                                    modifier = Modifier.size(48.dp)
                                ) {
                                    Icon(
                                        imageVector = Icons.Rounded.DeleteOutline,
                                        contentDescription = "Delete script project",
                                        tint = MaterialTheme.colorScheme.error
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
