package com.example.ui.screens

import android.app.Activity
import android.content.ActivityNotFoundException
import android.content.Intent
import android.speech.RecognizerIntent
import androidx.activity.compose.rememberLauncherForActivityResult
import androidx.activity.result.contract.ActivityResultContracts
import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.imePadding
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.LazyRow
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.lazy.rememberLazyListState
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.rounded.ArrowBack
import androidx.compose.material.icons.automirrored.rounded.Send
import androidx.compose.material.icons.rounded.Add
import androidx.compose.material.icons.rounded.AutoAwesome
import androidx.compose.material.icons.rounded.ContentCopy
import androidx.compose.material.icons.rounded.Edit
import androidx.compose.material.icons.rounded.FactCheck
import androidx.compose.material.icons.rounded.Groups
import androidx.compose.material.icons.rounded.History
import androidx.compose.material.icons.rounded.Layers
import androidx.compose.material.icons.rounded.Mic
import androidx.compose.material.icons.rounded.MovieCreation
import androidx.compose.material.icons.rounded.Psychology
import androidx.compose.material.icons.rounded.Save
import androidx.compose.material.icons.rounded.Stop
import androidx.compose.material.icons.rounded.Style
import androidx.compose.material.icons.rounded.Tune
import androidx.compose.material.icons.rounded.Verified
import androidx.compose.material.icons.rounded.VolumeUp
import androidx.compose.material3.AssistChip
import androidx.compose.material3.Button
import androidx.compose.material3.ButtonDefaults
import androidx.compose.material3.Card
import androidx.compose.material3.CardDefaults
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material3.FilledIconButton
import androidx.compose.material3.FilterChip
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.IconButtonDefaults
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedButton
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.LocalClipboardManager
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.text.AnnotatedString
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import com.example.core.network.SavedVoiceCastPresetDto
import com.example.core.network.VoiceCastConfigDto
import com.example.ui.components.STUDIO_VOICE_OPTIONS
import com.example.ui.components.StudioBannerMessage
import com.example.ui.components.StudioVoiceOption
import com.example.ui.components.countSpokenScriptWords
import com.example.ui.components.defaultFamilyStoryCast
import com.example.ui.theme.PipelineCyan
import com.example.ui.theme.SignalCrimson
import com.example.ui.theme.StudioAmber
import com.example.ui.theme.StudioEmerald
import com.example.ui.viewmodel.ScriptSeriesPartItem
import com.example.ui.viewmodel.ScriptStudioUiState

private val QUICK_FOLLOW_UP_PROMPTS = listOf(
    "Continue Next Part" to "Write the next part / continuation from exactly where this script ended, keeping the exact same characters, speaker labels, and suspense.",
    "More Viral Hook" to "Rewrite the opening hook to be 10x more scroll-stopping while keeping the rest of the story intact.",
    "More Suspense" to "Enhance the current script with punchier pacing, emotional word choice, and natural suspense — keep ONLY pure spoken words with no bracket tags or stage directions.",
    "Shorter (45s)" to "Tighten this script into a punchy 45-second YouTube Short / Reel without losing the twist.",
    "More Emotional" to "Make the storytelling deeper, warmer, and more emotional.",
    "Hindi / Hinglish" to "Convert the current script into natural, gripping Hindi / Hinglish storytelling."
)

private val STARTER_SCRIPT_IDEAS = listOf(
    "True-Story History (100% Verified)" to "Ek 60 second ki 100% sachchi itihaas/rescue ghatna par Hindi script likho — bilkul chronological flow mein: Hook, exact saal/jagah/naam, kya hua, parinaam aur ek dil chhoo lene wala moral question.",
    "Family Story (4 Voices)" to "Ek 60 second ki emotional Hindi family kahani likho Part 1 ke roop mein jisme Narrator, Husband, Wife aur Child ki alag-alag baatcheet ho — main aage Part 2 aur Part 3 bhi banaunga",
    "Horror Reel (Hindi)" to "Ek 60 second ki gripping Hindi horror reel script likho ek purane mandir ke raaz par, pure spoken Hindi words mein bina kisi bracket cue ya stage instruction ke 😱",
    "Viral Facts Short" to "Write a 60 second viral Hindi facts reel about 3 mind-blowing secrets of the deep ocean 🔥",
    "Motivational Story" to "Ek emotional 60 second Hindi motivational kahani likho jo ek middle-class student ke comeback par ho",
    "Part-1 Story Series" to "Ek 3-part thriller series ka Part 1 likho Hindi mein — main aage tumse Part 2 aur Part 3 bhi likhwaunga"
)

@Composable
fun ScriptStudioScreen(
    uiState: ScriptStudioUiState,
    voices: List<StudioVoiceOption> = STUDIO_VOICE_OPTIONS,
    savedVoiceCastPresets: List<SavedVoiceCastPresetDto> = emptyList(),
    previewingVoiceId: String? = null,
    playingVoiceId: String? = null,
    seriesParts: List<ScriptSeriesPartItem> = emptyList(),
    onSelectSession: (String) -> Unit,
    onCreateNewProject: () -> Unit,
    onDeleteSession: (String) -> Unit,
    onUpdateDraftPrompt: (String) -> Unit,
    onAppendDictatedIdea: (String) -> Unit = {},
    onSetProvider: (String) -> Unit,
    onSetLanguage: (String) -> Unit,
    onSetNiche: (String) -> Unit,
    onSetDuration: (Int) -> Unit,
    onSetFactCheckEnabled: (Boolean) -> Unit = {},
    onSetReferenceStyleScript: (String) -> Unit = {},
    onSetVoiceCast: (VoiceCastConfigDto) -> Unit = {},
    onSetCharacterBible: (String) -> Unit = {},
    onSaveVoiceCastPreset: (name: String, cast: VoiceCastConfigDto) -> Unit = { _, _ -> },
    onDeleteVoiceCastPreset: (String) -> Unit = {},
    onPreviewCastMember: (voiceId: String, roleType: String, mood: String, speed: Double) -> Unit = { _, _, _, _ -> },
    onStopVoicePreview: () -> Unit = {},
    onSaveManualScript: (title: String, script: String) -> Unit,
    onSendMessage: (overrideText: String?) -> Unit,
    onAnalyzeCurrentScript: (overrideScript: String?) -> Unit = {},
    onTogglePlayDraftAudio: (audioKey: String, script: String) -> Unit = { _, _ -> },
    onQueueSeriesEpisodes: (seriesTitle: String, format: String) -> Unit = { _, _ -> },
    onUseScriptInVideo: (title: String, script: String, language: String, niche: String, durationSeconds: Int) -> Unit,
    onOpenApiKeys: () -> Unit,
    onDismissFeedback: () -> Unit,
    onBack: () -> Unit
) {
    val active = uiState.activeSession
    val listState = rememberLazyListState()
    val clipboard = LocalClipboardManager.current

    var showHistorySheet by remember { mutableStateOf(false) }
    var showSettingsPanel by remember { mutableStateOf(false) }
    var showDraftEditor by remember { mutableStateOf(false) }
    var showWorkingInsights by remember { mutableStateOf(false) }
    var showQueueSeriesSheet by remember { mutableStateOf(false) }
    var editableTitle by remember(active?.id, active?.title) { mutableStateOf(active?.title ?: "") }
    var editableScript by remember(active?.id, active?.currentScript) { mutableStateOf(active?.currentScript ?: "") }
    var localNotice by remember { mutableStateOf<String?>(null) }

    val voiceSpeechLauncher = rememberLauncherForActivityResult(
        contract = ActivityResultContracts.StartActivityForResult()
    ) { result ->
        if (result.resultCode == Activity.RESULT_OK) {
            val spoken = result.data
                ?.getStringArrayListExtra(RecognizerIntent.EXTRA_RESULTS)
                ?.firstOrNull()
                ?.trim()
                .orEmpty()
            if (spoken.isNotBlank()) {
                onAppendDictatedIdea(spoken)
            }
        }
    }

    LaunchedEffect(active?.messages?.size, uiState.isSending, uiState.isAnalyzing) {
        val count = active?.messages?.size ?: 0
        if (count > 0) {
            listState.animateScrollToItem(count)
        }
    }

    if (showHistorySheet) {
        ScriptProjectsHistorySheet(
            sessions = uiState.sessions,
            activeSessionId = uiState.activeSessionId,
            onSelectSession = onSelectSession,
            onCreateNewProject = onCreateNewProject,
            onDeleteSession = onDeleteSession,
            onDismiss = { showHistorySheet = false }
        )
    }

    if (showQueueSeriesSheet && seriesParts.size >= 2 && active != null) {
        QueueSeriesEpisodesSheet(
            seriesTitle = active.title,
            parts = seriesParts,
            isQueueing = uiState.isQueueingSeries,
            hasMultiVoiceCast = uiState.voiceCast.enabled && uiState.voiceCast.members.size >= 2,
            onConfirmQueue = { seriesTitle, format ->
                showQueueSeriesSheet = false
                onQueueSeriesEpisodes(seriesTitle, format)
            },
            onDismiss = { showQueueSeriesSheet = false }
        )
    }

    Column(
        modifier = Modifier
            .fillMaxSize()
            .imePadding()
            .testTag("script_studio_screen")
    ) {
        // Top Header Bar
        Surface(
            color = MaterialTheme.colorScheme.surface,
            tonalElevation = 2.dp,
            modifier = Modifier.fillMaxWidth()
        ) {
            Column(modifier = Modifier.padding(horizontal = 8.dp, vertical = 8.dp)) {
                Row(
                    modifier = Modifier.fillMaxWidth(),
                    verticalAlignment = Alignment.CenterVertically
                ) {
                    IconButton(
                        onClick = onBack,
                        modifier = Modifier.testTag("script_studio_back_button")
                    ) {
                        Icon(Icons.AutoMirrored.Rounded.ArrowBack, contentDescription = "Back")
                    }
                    Column(modifier = Modifier.weight(1f)) {
                        Text(
                            text = active?.title ?: "AI Script Studio",
                            style = MaterialTheme.typography.titleMedium,
                            fontWeight = FontWeight.Bold,
                            maxLines = 1,
                            overflow = TextOverflow.Ellipsis
                        )
                        Row(
                            verticalAlignment = Alignment.CenterVertically,
                            horizontalArrangement = Arrangement.spacedBy(4.dp)
                        ) {
                            Icon(
                                Icons.Rounded.Psychology,
                                contentDescription = null,
                                tint = StudioEmerald,
                                modifier = Modifier.size(14.dp)
                            )
                            val lockedCastCount = if (uiState.voiceCast.enabled && uiState.voiceCast.members.size >= 2) {
                                uiState.voiceCast.members.size
                            } else 0
                            val castTag = if (lockedCastCount > 0) " • $lockedCastCount Voices" else ""
                            val styleTag = if (uiState.referenceStyleScript.isNotBlank()) " • Style Cloned" else ""
                            val factTag = if (uiState.factCheckEnabled) " • Fact-Check ON" else ""
                            Text(
                                text = if (active != null) {
                                    "${active.messages.size} msgs • ${uiState.selectedProvider.uppercase()}$factTag$castTag$styleTag"
                                } else {
                                    "Groq & Gemini Script Writer$factTag$castTag"
                                },
                                style = MaterialTheme.typography.labelSmall,
                                color = StudioEmerald,
                                maxLines = 1,
                                overflow = TextOverflow.Ellipsis
                            )
                        }
                    }
                    IconButton(
                        onClick = { showSettingsPanel = !showSettingsPanel },
                        modifier = Modifier.testTag("script_studio_toggle_settings_button")
                    ) {
                        Icon(
                            Icons.Rounded.Tune,
                            contentDescription = "Model and script settings",
                            tint = if (showSettingsPanel) PipelineCyan else MaterialTheme.colorScheme.onSurface
                        )
                    }
                    IconButton(
                        onClick = { showHistorySheet = true },
                        modifier = Modifier.testTag("script_studio_open_history_button")
                    ) {
                        Icon(Icons.Rounded.History, contentDescription = "Saved script projects")
                    }
                }

                // 1-Tap Feature & Project Switcher Strip
                LazyRow(
                    contentPadding = PaddingValues(horizontal = 8.dp),
                    horizontalArrangement = Arrangement.spacedBy(8.dp),
                    modifier = Modifier.fillMaxWidth()
                ) {
                    item {
                        AssistChip(
                            onClick = onCreateNewProject,
                            leadingIcon = { Icon(Icons.Rounded.Add, contentDescription = null, modifier = Modifier.size(16.dp)) },
                            label = { Text("New Project") },
                            modifier = Modifier.testTag("script_studio_new_project_chip")
                        )
                    }
                    item {
                        val isCastOn = uiState.voiceCast.enabled && uiState.voiceCast.members.size >= 2
                        FilterChip(
                            selected = isCastOn || showSettingsPanel,
                            onClick = { showSettingsPanel = !showSettingsPanel },
                            leadingIcon = { Icon(Icons.Rounded.Groups, contentDescription = null, modifier = Modifier.size(16.dp)) },
                            label = {
                                Text(if (isCastOn) "Cast: ${uiState.voiceCast.members.size}" else "Voice Cast")
                            },
                            modifier = Modifier.testTag("script_studio_voice_cast_chip")
                        )
                    }
                    item {
                        FilterChip(
                            selected = uiState.referenceStyleScript.isNotBlank(),
                            onClick = { showSettingsPanel = true },
                            leadingIcon = { Icon(Icons.Rounded.Style, contentDescription = null, modifier = Modifier.size(16.dp)) },
                            label = {
                                Text(if (uiState.referenceStyleScript.isNotBlank()) "Style Cloned" else "Clone Style")
                            },
                            modifier = Modifier.testTag("script_studio_clone_style_chip")
                        )
                    }
                    item {
                        FilterChip(
                            selected = uiState.factCheckEnabled,
                            onClick = { onSetFactCheckEnabled(!uiState.factCheckEnabled) },
                            leadingIcon = { Icon(Icons.Rounded.FactCheck, contentDescription = null, modifier = Modifier.size(16.dp)) },
                            label = { Text(if (uiState.factCheckEnabled) "Fact-Check ON" else "Fact-Check OFF") },
                            modifier = Modifier.testTag("script_studio_fact_check_chip")
                        )
                    }
                    items(uiState.sessions.take(10), key = { it.id }) { session ->
                        FilterChip(
                            selected = session.id == uiState.activeSessionId,
                            onClick = { onSelectSession(session.id) },
                            label = {
                                Text(
                                    text = session.title.take(22),
                                    maxLines = 1,
                                    overflow = TextOverflow.Ellipsis
                                )
                            }
                        )
                    }
                }
            }
        }

        // Banners
        uiState.errorMessage?.let { err ->
            StudioBannerMessage(message = err, isError = true, onDismiss = onDismissFeedback)
        }
        (localNotice ?: uiState.statusMessage)?.let { info ->
            StudioBannerMessage(
                message = info,
                isError = false,
                onDismiss = {
                    localNotice = null
                    onDismissFeedback()
                }
            )
        }

        if (showSettingsPanel) {
            Column(modifier = Modifier.padding(horizontal = 12.dp, vertical = 6.dp)) {
                ScriptStudioSettingsPanel(
                    selectedProvider = uiState.selectedProvider,
                    selectedLanguage = uiState.selectedLanguage,
                    selectedNiche = uiState.selectedNiche,
                    selectedDurationSeconds = uiState.selectedDurationSeconds,
                    factCheckEnabled = uiState.factCheckEnabled,
                    referenceStyleScript = uiState.referenceStyleScript,
                    voiceCast = uiState.voiceCast,
                    characterBible = uiState.characterBible,
                    voices = voices,
                    savedVoiceCastPresets = savedVoiceCastPresets,
                    previewingVoiceId = previewingVoiceId,
                    playingVoiceId = playingVoiceId,
                    onSetProvider = onSetProvider,
                    onSetLanguage = onSetLanguage,
                    onSetNiche = onSetNiche,
                    onSetDuration = onSetDuration,
                    onSetFactCheckEnabled = onSetFactCheckEnabled,
                    onSetReferenceStyleScript = onSetReferenceStyleScript,
                    onSetVoiceCast = onSetVoiceCast,
                    onSetCharacterBible = onSetCharacterBible,
                    onSaveVoiceCastPreset = onSaveVoiceCastPreset,
                    onDeleteVoiceCastPreset = onDeleteVoiceCastPreset,
                    onPreviewCastMember = onPreviewCastMember,
                    onStopVoicePreview = onStopVoicePreview,
                    onOpenApiKeys = onOpenApiKeys
                )
            }
        }

        // Latest Working Script Quick Action Bar + Insights + Series Queue
        if (active != null && active.currentScript.isNotBlank()) {
            val words = remember(active.currentScript) { countSpokenScriptWords(active.currentScript) }
            val workingAudioKey = "working_${active.id}"
            val isWorkingAudioLoading = uiState.loadingAudioKey == workingAudioKey
            val isWorkingAudioPlaying = uiState.playingAudioKey == workingAudioKey

            Card(
                shape = MaterialTheme.shapes.small,
                colors = CardDefaults.cardColors(containerColor = MaterialTheme.colorScheme.surfaceVariant.copy(alpha = 0.55f)),
                border = BorderStroke(1.dp, StudioEmerald.copy(alpha = 0.55f)),
                modifier = Modifier
                    .fillMaxWidth()
                    .padding(horizontal = 12.dp, vertical = 6.dp)
            ) {
                Column(
                    modifier = Modifier.padding(10.dp),
                    verticalArrangement = Arrangement.spacedBy(8.dp)
                ) {
                    Row(
                        modifier = Modifier.fillMaxWidth(),
                        horizontalArrangement = Arrangement.SpaceBetween,
                        verticalAlignment = Alignment.CenterVertically
                    ) {
                        Column(modifier = Modifier.weight(1f)) {
                            Text(
                                text = "Working Script ($words words)",
                                style = MaterialTheme.typography.labelLarge,
                                color = StudioEmerald,
                                fontWeight = FontWeight.Bold
                            )
                            Text(
                                text = active.currentScript.replace("\n", " "),
                                style = MaterialTheme.typography.bodySmall,
                                maxLines = 1,
                                overflow = TextOverflow.Ellipsis,
                                color = MaterialTheme.colorScheme.onSurfaceVariant
                            )
                        }
                        IconButton(
                            onClick = { onTogglePlayDraftAudio(workingAudioKey, active.currentScript) },
                            modifier = Modifier.testTag("script_studio_listen_draft_button")
                        ) {
                            when {
                                isWorkingAudioLoading -> CircularProgressIndicator(
                                    modifier = Modifier.size(18.dp),
                                    strokeWidth = 2.dp,
                                    color = PipelineCyan
                                )
                                isWorkingAudioPlaying -> Icon(
                                    Icons.Rounded.Stop,
                                    contentDescription = "Stop draft audio",
                                    tint = SignalCrimson
                                )
                                else -> Icon(
                                    Icons.Rounded.VolumeUp,
                                    contentDescription = "Listen to working script",
                                    tint = StudioAmber
                                )
                            }
                        }
                        IconButton(onClick = { showDraftEditor = !showDraftEditor }) {
                            Icon(Icons.Rounded.Edit, contentDescription = "Edit project script", tint = PipelineCyan)
                        }
                        IconButton(onClick = {
                            clipboard.setText(AnnotatedString(active.currentScript))
                            localNotice = "Script copied to clipboard!"
                        }) {
                            Icon(Icons.Rounded.ContentCopy, contentDescription = "Copy project script", tint = PipelineCyan)
                        }
                        Button(
                            onClick = {
                                onUseScriptInVideo(
                                    active.title,
                                    active.currentScript,
                                    active.language,
                                    active.niche,
                                    active.durationSeconds
                                )
                            },
                            colors = ButtonDefaults.buttonColors(containerColor = SignalCrimson),
                            contentPadding = PaddingValues(horizontal = 12.dp, vertical = 0.dp),
                            modifier = Modifier
                                .height(48.dp)
                                .testTag("script_studio_use_latest_script_button")
                        ) {
                            Icon(Icons.Rounded.MovieCreation, contentDescription = null, modifier = Modifier.size(16.dp))
                            Spacer(modifier = Modifier.width(4.dp))
                            Text("Use")
                        }
                    }

                    // Action Strip: Verify & Score + Insights Toggle + Queue All Parts
                    LazyRow(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                        item {
                            AssistChip(
                                onClick = {
                                    onAnalyzeCurrentScript(if (showDraftEditor) editableScript else null)
                                },
                                enabled = !uiState.isAnalyzing && !uiState.isSending,
                                leadingIcon = {
                                    if (uiState.isAnalyzing) {
                                        CircularProgressIndicator(modifier = Modifier.size(14.dp), strokeWidth = 2.dp)
                                    } else {
                                        Icon(Icons.Rounded.FactCheck, contentDescription = null, modifier = Modifier.size(16.dp))
                                    }
                                },
                                label = {
                                    Text(if (uiState.isAnalyzing) "Checking..." else "Fact-Check & YT Pack")
                                },
                                modifier = Modifier.testTag("script_studio_analyze_button")
                            )
                        }
                        if (active.lastVerification != null || active.lastProductionPack != null) {
                            item {
                                val verifTag = active.lastVerification?.let { v ->
                                    if (v.verified) "Verified ${v.confidenceScore}%" else "Review ${v.confidenceScore}%"
                                }
                                val hookTag = active.lastProductionPack?.let { "Hook ${it.hookScore}/10" }
                                FilterChip(
                                    selected = showWorkingInsights,
                                    onClick = { showWorkingInsights = !showWorkingInsights },
                                    leadingIcon = {
                                        Icon(Icons.Rounded.Verified, contentDescription = null, modifier = Modifier.size(16.dp))
                                    },
                                    label = {
                                        Text(listOfNotNull(verifTag, hookTag, "YT & Scenes").joinToString(" • "))
                                    },
                                    modifier = Modifier.testTag("script_studio_insights_chip")
                                )
                            }
                        }
                        if (seriesParts.size >= 2) {
                            item {
                                AssistChip(
                                    onClick = { showQueueSeriesSheet = true },
                                    enabled = !uiState.isQueueingSeries,
                                    leadingIcon = {
                                        Icon(Icons.Rounded.Layers, contentDescription = null, tint = SignalCrimson, modifier = Modifier.size(16.dp))
                                    },
                                    label = { Text("Queue All ${seriesParts.size} Parts") },
                                    modifier = Modifier.testTag("script_studio_queue_series_button")
                                )
                            }
                        }
                    }

                    if (showWorkingInsights) {
                        active.lastVerification?.let { verif ->
                            ScriptVerificationBadgeCard(verification = verif)
                        }
                        active.lastProductionPack?.let { pack ->
                            ScriptProductionPackCard(
                                pack = pack,
                                onCopyText = { label, text ->
                                    clipboard.setText(AnnotatedString(text))
                                    localNotice = "$label copied!"
                                }
                            )
                        }
                    }

                    if (showDraftEditor) {
                        OutlinedTextField(
                            value = editableTitle,
                            onValueChange = { editableTitle = it.take(100) },
                            label = { Text("Project Name") },
                            singleLine = true,
                            modifier = Modifier.fillMaxWidth()
                        )
                        OutlinedTextField(
                            value = editableScript,
                            onValueChange = { editableScript = it },
                            label = { Text("Working Script (saved in project memory)") },
                            minLines = 4,
                            maxLines = 8,
                            modifier = Modifier.fillMaxWidth()
                        )
                        OutlinedButton(
                            onClick = {
                                onSaveManualScript(editableTitle, editableScript)
                                showDraftEditor = false
                            },
                            modifier = Modifier
                                .fillMaxWidth()
                                .height(48.dp)
                        ) {
                            Icon(Icons.Rounded.Save, contentDescription = null, modifier = Modifier.size(16.dp))
                            Spacer(modifier = Modifier.width(6.dp))
                            Text("Save Manual Edits to History")
                        }
                    }
                }
            }
        }

        // Conversation Thread
        LazyColumn(
            state = listState,
            modifier = Modifier
                .weight(1f)
                .fillMaxWidth(),
            contentPadding = PaddingValues(12.dp),
            verticalArrangement = Arrangement.spacedBy(10.dp)
        ) {
            if (active == null || active.messages.isEmpty()) {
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
                            Row(
                                verticalAlignment = Alignment.CenterVertically,
                                horizontalArrangement = Arrangement.spacedBy(8.dp)
                            ) {
                                Icon(Icons.Rounded.AutoAwesome, contentDescription = null, tint = StudioAmber)
                                Text("AI Script Writer with Fact-Check & Memory", style = MaterialTheme.typography.titleMedium, fontWeight = FontWeight.Bold)
                            }
                            Text(
                                text = "Wikipedia fact-checking, style cloning, voice preview, viral hook & YouTube SEO pack, aur multi-part video queueing — sab kuch ek jagah!",
                                style = MaterialTheme.typography.bodySmall,
                                color = MaterialTheme.colorScheme.onSurfaceVariant
                            )
                            Text("Try a Starter Prompt:", style = MaterialTheme.typography.labelLarge)
                            STARTER_SCRIPT_IDEAS.forEach { (label, promptText) ->
                                OutlinedButton(
                                    onClick = {
                                        if (label.contains("4 Voices")) {
                                            onSetVoiceCast(defaultFamilyStoryCast(enabled = true))
                                            onSetNiche("Stories")
                                        } else if (label.contains("True-Story")) {
                                            onSetNiche("History")
                                            onSetFactCheckEnabled(true)
                                            if (uiState.referenceStyleScript.isBlank()) {
                                                onSetReferenceStyleScript(REFERENCE_STYLE_PRESETS.first().second)
                                            }
                                        }
                                        onSendMessage(promptText)
                                    },
                                    enabled = !uiState.isSending,
                                    modifier = Modifier
                                        .fillMaxWidth()
                                        .height(48.dp)
                                ) {
                                    Text(label, maxLines = 1, overflow = TextOverflow.Ellipsis)
                                }
                            }
                        }
                    }
                }
            } else {
                items(active.messages, key = { it.id }) { msg ->
                    val msgAudioKey = "msg_${msg.id}"
                    ScriptStudioMessageBubble(
                        message = msg,
                        isLoadingAudio = uiState.loadingAudioKey == msgAudioKey,
                        isPlayingAudio = uiState.playingAudioKey == msgAudioKey,
                        onTogglePlayAudio = { script -> onTogglePlayDraftAudio(msgAudioKey, script) },
                        onCopyScript = { script ->
                            clipboard.setText(AnnotatedString(script))
                            localNotice = "Script copied to clipboard!"
                        },
                        onCopyMetaText = { label, text ->
                            clipboard.setText(AnnotatedString(text))
                            localNotice = "$label copied!"
                        },
                        onUseScriptInVideo = { script ->
                            onUseScriptInVideo(
                                active.title,
                                script,
                                active.language,
                                active.niche,
                                active.durationSeconds
                            )
                        }
                    )
                }
            }

            if (uiState.isSending || uiState.isAnalyzing) {
                item {
                    Row(
                        modifier = Modifier
                            .fillMaxWidth()
                            .padding(vertical = 6.dp),
                        verticalAlignment = Alignment.CenterVertically,
                        horizontalArrangement = Arrangement.spacedBy(10.dp)
                    ) {
                        CircularProgressIndicator(modifier = Modifier.size(18.dp), strokeWidth = 2.dp, color = PipelineCyan)
                        Text(
                            text = if (uiState.isAnalyzing) {
                                "Verifying facts, scoring hook & building YouTube/Scene pack..."
                            } else {
                                "AI (${uiState.selectedProvider.uppercase()}) is writing with memory & fact grounding..."
                            },
                            style = MaterialTheme.typography.bodySmall,
                            color = PipelineCyan
                        )
                    }
                }
            }
        }

        // Sticky Bottom Composer with Quick Refinement Chips + Voice-to-Idea Mic
        Surface(
            color = MaterialTheme.colorScheme.surface,
            tonalElevation = 4.dp,
            modifier = Modifier.fillMaxWidth()
        ) {
            Column(
                modifier = Modifier.padding(horizontal = 12.dp, vertical = 8.dp),
                verticalArrangement = Arrangement.spacedBy(6.dp)
            ) {
                if (active != null && active.currentScript.isNotBlank()) {
                    LazyRow(horizontalArrangement = Arrangement.spacedBy(6.dp)) {
                        item {
                            AssistChip(
                                onClick = { onAnalyzeCurrentScript(null) },
                                enabled = !uiState.isSending && !uiState.isAnalyzing,
                                leadingIcon = {
                                    Icon(Icons.Rounded.FactCheck, contentDescription = null, modifier = Modifier.size(14.dp))
                                },
                                label = { Text("Fact-Check Script") }
                            )
                        }
                        items(QUICK_FOLLOW_UP_PROMPTS) { (label, instruction) ->
                            AssistChip(
                                onClick = { onSendMessage(instruction) },
                                enabled = !uiState.isSending,
                                label = { Text(label) }
                            )
                        }
                    }
                }

                Row(
                    modifier = Modifier.fillMaxWidth(),
                    verticalAlignment = Alignment.Bottom,
                    horizontalArrangement = Arrangement.spacedBy(8.dp)
                ) {
                    IconButton(
                        onClick = {
                            val localeTag = when (uiState.selectedLanguage.lowercase()) {
                                "hi" -> "hi-IN"
                                "es" -> "es-ES"
                                "fr" -> "fr-FR"
                                "de" -> "de-DE"
                                "pt" -> "pt-BR"
                                else -> "en-IN"
                            }
                            val intent = Intent(RecognizerIntent.ACTION_RECOGNIZE_SPEECH).apply {
                                putExtra(RecognizerIntent.EXTRA_LANGUAGE_MODEL, RecognizerIntent.LANGUAGE_MODEL_FREE_FORM)
                                putExtra(RecognizerIntent.EXTRA_LANGUAGE, localeTag)
                                putExtra(RecognizerIntent.EXTRA_PROMPT, "Apna video topic ya kahani bolein...")
                            }
                            try {
                                voiceSpeechLauncher.launch(intent)
                            } catch (_: ActivityNotFoundException) {
                                localNotice = "Voice recognition is not available on this device."
                            }
                        },
                        enabled = !uiState.isSending,
                        modifier = Modifier
                            .size(48.dp)
                            .testTag("script_studio_mic_button")
                    ) {
                        Icon(
                            imageVector = Icons.Rounded.Mic,
                            contentDescription = "Speak topic or story idea",
                            tint = PipelineCyan
                        )
                    }

                    OutlinedTextField(
                        value = uiState.draftPrompt,
                        onValueChange = onUpdateDraftPrompt,
                        placeholder = {
                            Text(
                                if (active?.messages?.isNotEmpty() == true)
                                    "Ask to refine, verify facts, or write Part 2..."
                                else
                                    "Type or speak your video idea / topic..."
                            )
                        },
                        maxLines = 4,
                        modifier = Modifier
                            .weight(1f)
                            .testTag("script_studio_prompt_input")
                    )
                    FilledIconButton(
                        onClick = { onSendMessage(null) },
                        enabled = uiState.draftPrompt.isNotBlank() && !uiState.isSending,
                        colors = IconButtonDefaults.filledIconButtonColors(
                            containerColor = SignalCrimson,
                            contentColor = MaterialTheme.colorScheme.onPrimary
                        ),
                        modifier = Modifier
                            .size(52.dp)
                            .testTag("script_studio_send_button")
                    ) {
                        Icon(Icons.AutoMirrored.Rounded.Send, contentDescription = "Send prompt")
                    }
                }
            }
        }
    }
}
