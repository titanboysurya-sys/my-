package com.example.ui.viewmodel

import android.app.Application
import android.media.AudioAttributes
import android.media.MediaPlayer
import android.util.Base64
import androidx.lifecycle.ViewModel
import androidx.lifecycle.ViewModelProvider
import androidx.lifecycle.viewModelScope
import com.example.core.network.AnalyzeScriptStudioSessionRequest
import com.example.core.network.BulkCreateProjectsRequest
import com.example.core.network.BulkSeriesEpisodeDto
import com.example.core.network.CreateScriptStudioSessionRequest
import com.example.core.network.ScriptDraftAudioPreviewRequest
import com.example.core.network.ScriptStudioSessionDto
import com.example.core.network.SendScriptStudioMessageRequest
import com.example.core.network.UpdateScriptStudioSessionRequest
import com.example.core.network.VoiceCastConfigDto
import com.example.data.StudioRepository
import com.example.ui.components.defaultFamilyStoryCast
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.flow.first
import kotlinx.coroutines.flow.update
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext
import java.io.File
import java.security.MessageDigest

data class ScriptDraftTransfer(
    val title: String,
    val script: String,
    val language: String,
    val niche: String,
    val durationSeconds: Int,
    val voiceCast: VoiceCastConfigDto? = null,
    val characterBible: String? = null
)

data class ScriptSeriesPartItem(
    val partNumber: Int,
    val title: String,
    val script: String
)

data class ScriptStudioUiState(
    val sessions: List<ScriptStudioSessionDto> = emptyList(),
    val activeSessionId: String? = null,
    val draftPrompt: String = "",
    val selectedProvider: String = "auto",
    val selectedLanguage: String = "hi",
    val selectedNiche: String = "Facts",
    val selectedDurationSeconds: Int = 60,
    val factCheckEnabled: Boolean = true,
    val referenceStyleScript: String = "",
    val voiceCast: VoiceCastConfigDto = defaultFamilyStoryCast(enabled = false),
    val characterBible: String = "",
    val isLoadingSessions: Boolean = false,
    val isSending: Boolean = false,
    val isAnalyzing: Boolean = false,
    val loadingAudioKey: String? = null,
    val playingAudioKey: String? = null,
    val isQueueingSeries: Boolean = false,
    val lastProviderUsed: String? = null,
    val errorMessage: String? = null,
    val statusMessage: String? = null
) {
    val activeSession: ScriptStudioSessionDto?
        get() = sessions.firstOrNull { it.id == activeSessionId }
}

class ScriptStudioViewModel(
    private val application: Application,
    private val repository: StudioRepository
) : ViewModel() {

    private val _uiState = MutableStateFlow(ScriptStudioUiState())
    val uiState: StateFlow<ScriptStudioUiState> = _uiState.asStateFlow()

    private val _pendingScriptTransfer = MutableStateFlow<ScriptDraftTransfer?>(null)
    val pendingScriptTransfer: StateFlow<ScriptDraftTransfer?> = _pendingScriptTransfer.asStateFlow()

    private var mediaPlayer: MediaPlayer? = null

    init {
        viewModelScope.launch {
            repository.scriptStudioSessionsFlow.collect { cached ->
                _uiState.update { state ->
                    val resolvedActive = when {
                        state.activeSessionId != null && cached.any { it.id == state.activeSessionId } ->
                            state.activeSessionId
                        cached.isNotEmpty() -> cached.first().id
                        else -> null
                    }
                    val active = cached.firstOrNull { it.id == resolvedActive }
                    state.copy(
                        sessions = cached,
                        activeSessionId = resolvedActive,
                        selectedProvider = active?.preferredProvider ?: state.selectedProvider,
                        selectedLanguage = active?.language ?: state.selectedLanguage,
                        selectedNiche = active?.niche ?: state.selectedNiche,
                        selectedDurationSeconds = active?.durationSeconds ?: state.selectedDurationSeconds,
                        factCheckEnabled = active?.factCheckEnabled ?: state.factCheckEnabled,
                        referenceStyleScript = active?.referenceStyleScript ?: state.referenceStyleScript,
                        voiceCast = active?.voiceCast ?: state.voiceCast,
                        characterBible = active?.characterBible ?: state.characterBible
                    )
                }
            }
        }

        viewModelScope.launch {
            repository.authSession.collect { session ->
                if (session != null) {
                    refreshSessions()
                }
            }
        }
    }

    override fun onCleared() {
        stopDraftAudio()
        super.onCleared()
    }

    fun refreshSessions() {
        viewModelScope.launch {
            _uiState.update { it.copy(isLoadingSessions = true, errorMessage = null) }
            repository.refreshScriptStudioSessions()
                .onSuccess {
                    _uiState.update { it.copy(isLoadingSessions = false) }
                }
                .onFailure { err ->
                    _uiState.update {
                        it.copy(
                            isLoadingSessions = false,
                            errorMessage = err.message ?: "Could not load script projects."
                        )
                    }
                }
        }
    }

    fun selectSession(sessionId: String) {
        val target = _uiState.value.sessions.firstOrNull { it.id == sessionId } ?: return
        stopDraftAudio()
        _uiState.update {
            it.copy(
                activeSessionId = target.id,
                selectedProvider = target.preferredProvider,
                selectedLanguage = target.language,
                selectedNiche = target.niche,
                selectedDurationSeconds = target.durationSeconds,
                factCheckEnabled = target.factCheckEnabled,
                referenceStyleScript = target.referenceStyleScript,
                voiceCast = target.voiceCast ?: defaultFamilyStoryCast(enabled = false),
                characterBible = target.characterBible,
                errorMessage = null,
                statusMessage = null
            )
        }
    }

    fun createNewProject(
        title: String? = null,
        niche: String? = null,
        language: String? = null,
        durationSeconds: Int? = null,
        initialScript: String? = null
    ) {
        stopDraftAudio()
        val current = _uiState.value
        val req = CreateScriptStudioSessionRequest(
            title = title?.trim()?.takeIf { it.isNotBlank() },
            niche = niche ?: current.selectedNiche,
            language = language ?: current.selectedLanguage,
            preferredProvider = current.selectedProvider,
            durationSeconds = durationSeconds ?: current.selectedDurationSeconds,
            initialScript = initialScript?.trim()?.takeIf { it.isNotBlank() },
            characterBible = current.characterBible.trim().takeIf { it.isNotBlank() },
            referenceStyleScript = current.referenceStyleScript.trim().takeIf { it.isNotBlank() },
            factCheckEnabled = current.factCheckEnabled,
            voiceCast = current.voiceCast.takeIf { it.enabled && it.members.size >= 2 }
        )
        viewModelScope.launch {
            _uiState.update { it.copy(isLoadingSessions = true, errorMessage = null) }
            repository.createScriptStudioSession(req)
                .onSuccess { created ->
                    _uiState.update {
                        it.copy(
                            isLoadingSessions = false,
                            activeSessionId = created.id,
                            selectedProvider = created.preferredProvider,
                            selectedLanguage = created.language,
                            selectedNiche = created.niche,
                            selectedDurationSeconds = created.durationSeconds,
                            factCheckEnabled = created.factCheckEnabled,
                            referenceStyleScript = created.referenceStyleScript,
                            voiceCast = created.voiceCast ?: it.voiceCast,
                            characterBible = created.characterBible,
                            draftPrompt = "",
                            statusMessage = "New script project started — AI memory ready."
                        )
                    }
                }
                .onFailure { err ->
                    _uiState.update {
                        it.copy(
                            isLoadingSessions = false,
                            errorMessage = err.message ?: "Could not create script project."
                        )
                    }
                }
        }
    }

    fun deleteSession(sessionId: String) {
        stopDraftAudio()
        viewModelScope.launch {
            repository.deleteScriptStudioSession(sessionId)
                .onSuccess {
                    _uiState.update { state ->
                        val remaining = state.sessions.filterNot { it.id == sessionId }
                        val nextActive = if (state.activeSessionId == sessionId) {
                            remaining.firstOrNull()?.id
                        } else {
                            state.activeSessionId
                        }
                        state.copy(
                            activeSessionId = nextActive,
                            statusMessage = "Script project deleted."
                        )
                    }
                }
                .onFailure { err ->
                    _uiState.update { it.copy(errorMessage = err.message ?: "Could not delete project.") }
                }
        }
    }

    fun updateDraftPrompt(text: String) {
        _uiState.update { it.copy(draftPrompt = text.take(4000)) }
    }

    fun appendDictatedIdea(spokenText: String) {
        val clean = spokenText.trim()
        if (clean.isBlank()) return
        _uiState.update { state ->
            val current = state.draftPrompt.trim()
            val combined = if (current.isBlank()) clean else "$current $clean"
            state.copy(
                draftPrompt = combined.take(4000),
                statusMessage = "Voice idea added — tap Send to generate!"
            )
        }
    }

    fun setProvider(provider: String) {
        _uiState.update { it.copy(selectedProvider = provider) }
        val activeId = _uiState.value.activeSessionId ?: return
        viewModelScope.launch {
            repository.updateScriptStudioSession(
                activeId,
                UpdateScriptStudioSessionRequest(preferredProvider = provider)
            )
        }
    }

    fun setLanguage(language: String) {
        _uiState.update { it.copy(selectedLanguage = language) }
        val activeId = _uiState.value.activeSessionId ?: return
        viewModelScope.launch {
            repository.updateScriptStudioSession(
                activeId,
                UpdateScriptStudioSessionRequest(language = language)
            )
        }
    }

    fun setNiche(niche: String) {
        _uiState.update { it.copy(selectedNiche = niche) }
        val activeId = _uiState.value.activeSessionId ?: return
        viewModelScope.launch {
            repository.updateScriptStudioSession(
                activeId,
                UpdateScriptStudioSessionRequest(niche = niche)
            )
        }
    }

    fun setDurationSeconds(durationSeconds: Int) {
        _uiState.update { it.copy(selectedDurationSeconds = durationSeconds) }
        val activeId = _uiState.value.activeSessionId ?: return
        viewModelScope.launch {
            repository.updateScriptStudioSession(
                activeId,
                UpdateScriptStudioSessionRequest(durationSeconds = durationSeconds)
            )
        }
    }

    fun setFactCheckEnabled(enabled: Boolean) {
        _uiState.update { it.copy(factCheckEnabled = enabled) }
        val activeId = _uiState.value.activeSessionId ?: return
        viewModelScope.launch {
            repository.updateScriptStudioSession(
                activeId,
                UpdateScriptStudioSessionRequest(factCheckEnabled = enabled)
            )
        }
    }

    fun setReferenceStyleScript(styleScript: String) {
        val trimmed = styleScript.take(4000)
        _uiState.update { it.copy(referenceStyleScript = trimmed) }
        val activeId = _uiState.value.activeSessionId ?: return
        viewModelScope.launch {
            repository.updateScriptStudioSession(
                activeId,
                UpdateScriptStudioSessionRequest(referenceStyleScript = trimmed)
            )
        }
    }

    fun setVoiceCast(cast: VoiceCastConfigDto) {
        _uiState.update { it.copy(voiceCast = cast) }
        val activeId = _uiState.value.activeSessionId ?: return
        viewModelScope.launch {
            repository.updateScriptStudioSession(
                activeId,
                UpdateScriptStudioSessionRequest(voiceCast = cast)
            )
        }
    }

    fun setCharacterBible(bible: String) {
        val trimmed = bible.take(1200)
        _uiState.update { it.copy(characterBible = trimmed) }
        val activeId = _uiState.value.activeSessionId ?: return
        viewModelScope.launch {
            repository.updateScriptStudioSession(
                activeId,
                UpdateScriptStudioSessionRequest(characterBible = trimmed)
            )
        }
    }

    fun saveManualScriptEdit(title: String, script: String) {
        val activeId = _uiState.value.activeSessionId ?: return
        viewModelScope.launch {
            repository.updateScriptStudioSession(
                activeId,
                UpdateScriptStudioSessionRequest(
                    title = title.trim().takeIf { it.isNotBlank() },
                    currentScript = script.trim()
                )
            ).onSuccess {
                _uiState.update { it.copy(statusMessage = "Project script saved to cloud history.") }
            }.onFailure { err ->
                _uiState.update { it.copy(errorMessage = err.message ?: "Could not save script.") }
            }
        }
    }

    fun sendMessage(overrideText: String? = null, forceFactCheck: Boolean? = null) {
        val state = _uiState.value
        val messageText = (overrideText ?: state.draftPrompt).trim()
        if (messageText.isBlank() || state.isSending) return

        viewModelScope.launch {
            _uiState.update {
                it.copy(
                    isSending = true,
                    errorMessage = null,
                    statusMessage = null,
                    draftPrompt = if (overrideText == null) "" else it.draftPrompt
                )
            }

            // Ensure an active persistent project exists before sending the turn
            var targetSessionId = state.activeSessionId
            if (targetSessionId == null) {
                val latestState = _uiState.value
                val createdRes = repository.createScriptStudioSession(
                    CreateScriptStudioSessionRequest(
                        title = messageText.take(64),
                        niche = latestState.selectedNiche,
                        language = latestState.selectedLanguage,
                        preferredProvider = latestState.selectedProvider,
                        durationSeconds = latestState.selectedDurationSeconds,
                        characterBible = latestState.characterBible.trim().takeIf { it.isNotBlank() },
                        referenceStyleScript = latestState.referenceStyleScript.trim().takeIf { it.isNotBlank() },
                        factCheckEnabled = latestState.factCheckEnabled,
                        voiceCast = latestState.voiceCast.takeIf { it.enabled && it.members.size >= 2 }
                    )
                )
                val created = createdRes.getOrNull()
                if (created == null) {
                    _uiState.update {
                        it.copy(
                            isSending = false,
                            draftPrompt = if (overrideText == null) messageText else it.draftPrompt,
                            errorMessage = createdRes.exceptionOrNull()?.message
                                ?: "Failed to create script project."
                        )
                    }
                    return@launch
                }
                targetSessionId = created.id
                _uiState.update { it.copy(activeSessionId = created.id) }
            }

            val latest = _uiState.value
            repository.sendScriptStudioMessage(
                sessionId = targetSessionId,
                request = SendScriptStudioMessageRequest(
                    message = messageText,
                    preferredProvider = latest.selectedProvider,
                    language = latest.selectedLanguage,
                    niche = latest.selectedNiche,
                    durationSeconds = latest.selectedDurationSeconds,
                    factCheck = forceFactCheck ?: latest.factCheckEnabled,
                    referenceStyleScript = latest.referenceStyleScript.trim().takeIf { it.isNotBlank() }
                )
            ).onSuccess { resp ->
                _uiState.update {
                    it.copy(
                        isSending = false,
                        activeSessionId = resp.session.id,
                        lastProviderUsed = resp.providerUsed,
                        errorMessage = null
                    )
                }
            }.onFailure { err ->
                _uiState.update {
                    it.copy(
                        isSending = false,
                        draftPrompt = if (overrideText == null) messageText else it.draftPrompt,
                        errorMessage = err.message
                            ?: "AI could not generate script. Connect your Groq or Gemini API key in Settings -> API Keys."
                    )
                }
            }
        }
    }

    fun analyzeAndFactCheckCurrentScript(scriptOverride: String? = null) {
        val state = _uiState.value
        val active = state.activeSession ?: return
        val scriptText = (scriptOverride ?: active.currentScript).trim()
        if (scriptText.isBlank() || state.isAnalyzing || state.isSending) return

        viewModelScope.launch {
            _uiState.update { it.copy(isAnalyzing = true, errorMessage = null, statusMessage = null) }
            repository.analyzeScriptStudioSession(
                sessionId = active.id,
                request = AnalyzeScriptStudioSessionRequest(
                    scriptOverride = scriptOverride?.trim()?.takeIf { it.isNotBlank() },
                    preferredProvider = state.selectedProvider
                )
            ).onSuccess { resp ->
                val verif = resp.session.lastVerification
                val msg = if (verif?.verified == true) {
                    "Verified ${verif.confidenceScore}%! Viral hook & YouTube pack ready."
                } else {
                    "Fact-check & viral score updated — review any notes below."
                }
                _uiState.update {
                    it.copy(
                        isAnalyzing = false,
                        lastProviderUsed = resp.providerUsed,
                        statusMessage = msg
                    )
                }
            }.onFailure { err ->
                _uiState.update {
                    it.copy(
                        isAnalyzing = false,
                        errorMessage = err.message ?: "Could not analyze script."
                    )
                }
            }
        }
    }

    fun playOrStopDraftAudio(audioKey: String, scriptText: String) {
        val current = _uiState.value
        if (current.playingAudioKey == audioKey && current.loadingAudioKey == null) {
            stopDraftAudio()
            return
        }
        val cleanScript = scriptText.trim()
        if (cleanScript.isBlank()) return

        stopDraftAudio()
        viewModelScope.launch {
            _uiState.update {
                it.copy(
                    loadingAudioKey = audioKey,
                    playingAudioKey = null,
                    errorMessage = null
                )
            }

            val settings = runCatching { repository.appSettings.first() }.getOrNull()
            val cast = _uiState.value.voiceCast.takeIf { it.enabled && it.members.size >= 2 }
            val voiceProvider = settings?.preferredVoiceProvider ?: "gemini_tts"
            val voiceId = settings?.preferredVoiceId ?: "Charon"
            val speed = (settings?.preferredVoiceSpeed ?: 1.0).coerceIn(0.75, 1.4)
            val mood = settings?.preferredVoiceMood ?: "auto"
            val fx = settings?.preferredVoiceFx ?: "studio_clean"
            val language = _uiState.value.selectedLanguage

            val cacheFile = buildAudioCacheFile(
                script = cleanScript,
                provider = voiceProvider,
                voiceId = voiceId,
                language = language,
                speed = speed,
                mood = mood,
                fx = fx,
                castSignature = cast?.members?.joinToString("|") { "${it.speaker}:${it.voiceId}:${it.roleType}" } ?: "single"
            )

            if (cacheFile.exists() && cacheFile.length() > 1024L) {
                startLocalAudioPlayback(audioKey, cacheFile, infoNote = null)
                return@launch
            }

            repository.previewScriptDraftAudio(
                ScriptDraftAudioPreviewRequest(
                    script = cleanScript,
                    provider = voiceProvider,
                    voiceId = voiceId,
                    language = language,
                    speed = speed,
                    voiceMood = mood,
                    voiceFx = fx,
                    voiceCast = cast
                )
            ).onSuccess { resp ->
                if (resp.audioBase64.isBlank()) {
                    _uiState.update {
                        it.copy(
                            loadingAudioKey = null,
                            errorMessage = "Audio preview returned empty audio."
                        )
                    }
                    return@onSuccess
                }
                val savedFile = withContext(Dispatchers.IO) {
                    val bytes = Base64.decode(resp.audioBase64, Base64.DEFAULT)
                    val ext = if (resp.mimeType.contains("mpeg", true) || resp.mimeType.contains("mp3", true)) {
                        "mp3"
                    } else {
                        "wav"
                    }
                    val target = File(cacheFile.parentFile, "${cacheFile.nameWithoutExtension}.$ext")
                    target.writeBytes(bytes)
                    target
                }
                val speakerLabel = if (resp.speakerCount > 1) {
                    "${resp.speakerCount} speakers (${resp.turnCount} turns)"
                } else {
                    voiceId
                }
                startLocalAudioPlayback(
                    audioKey = audioKey,
                    file = savedFile,
                    infoNote = "Playing draft preview via ${resp.providerUsed.uppercase()} • $speakerLabel"
                )
            }.onFailure { err ->
                _uiState.update {
                    it.copy(
                        loadingAudioKey = null,
                        playingAudioKey = null,
                        errorMessage = err.message ?: "Draft voice preview failed. Check Gemini or ElevenLabs API key."
                    )
                }
            }
        }
    }

    fun stopDraftAudio() {
        runCatching {
            mediaPlayer?.apply {
                if (isPlaying) stop()
                reset()
                release()
            }
        }
        mediaPlayer = null
        _uiState.update { it.copy(loadingAudioKey = null, playingAudioKey = null) }
    }

    private fun startLocalAudioPlayback(audioKey: String, file: File, infoNote: String?) {
        runCatching {
            val player = MediaPlayer().apply {
                setAudioAttributes(
                    AudioAttributes.Builder()
                        .setContentType(AudioAttributes.CONTENT_TYPE_SPEECH)
                        .setUsage(AudioAttributes.USAGE_MEDIA)
                        .build()
                )
                setDataSource(file.absolutePath)
                setOnCompletionListener {
                    stopDraftAudio()
                }
                setOnErrorListener { _, _, _ ->
                    stopDraftAudio()
                    true
                }
                prepare()
                start()
            }
            mediaPlayer = player
            _uiState.update {
                it.copy(
                    loadingAudioKey = null,
                    playingAudioKey = audioKey,
                    statusMessage = infoNote ?: it.statusMessage
                )
            }
        }.onFailure { err ->
            stopDraftAudio()
            _uiState.update {
                it.copy(errorMessage = "Could not play audio preview: ${err.localizedMessage ?: "error"}")
            }
        }
    }

    private fun buildAudioCacheFile(
        script: String,
        provider: String,
        voiceId: String,
        language: String,
        speed: Double,
        mood: String,
        fx: String,
        castSignature: String
    ): File {
        val dir = File(application.cacheDir, "script_studio_audio").apply { mkdirs() }
        val payload = "${script.take(1800)}|$provider|$voiceId|$language|$speed|$mood|$fx|$castSignature"
        val digest = MessageDigest.getInstance("SHA-256").digest(payload.toByteArray())
            .joinToString("") { "%02x".format(it) }
            .take(24)
        val wavFile = File(dir, "draft_$digest.wav")
        if (wavFile.exists()) return wavFile
        val mp3File = File(dir, "draft_$digest.mp3")
        if (mp3File.exists()) return mp3File
        return wavFile
    }

    fun queueSeriesEpisodes(
        seriesTitle: String,
        parts: List<ScriptSeriesPartItem>,
        format: String,
        onQueuedNavigateToJobs: () -> Unit
    ) {
        if (parts.size < 2 || _uiState.value.isQueueingSeries) return
        val state = _uiState.value
        viewModelScope.launch {
            _uiState.update { it.copy(isQueueingSeries = true, errorMessage = null) }
            val appSettings = runCatching { repository.appSettings.first() }.getOrNull()
            val episodes = parts.take(7).map { part ->
                BulkSeriesEpisodeDto(
                    title = part.title.take(115),
                    topic = part.title.take(280),
                    customScript = part.script
                )
            }
            val cast = state.voiceCast.takeIf { it.enabled && it.members.size >= 2 }
            val request = BulkCreateProjectsRequest(
                topics = null,
                episodes = episodes,
                strictScriptGate = state.factCheckEnabled,
                seriesName = seriesTitle.trim().take(75).ifBlank { "Script Series" },
                scheduleIntervalHours = 24,
                niche = state.selectedNiche,
                language = state.selectedLanguage,
                format = format,
                durationSeconds = state.selectedDurationSeconds,
                qualityPreset = appSettings?.defaultQuality ?: "1080p",
                voiceProvider = appSettings?.preferredVoiceProvider ?: "gemini_tts",
                voiceId = appSettings?.preferredVoiceId ?: "Charon",
                voiceSpeed = appSettings?.preferredVoiceSpeed ?: 1.0,
                voiceMood = appSettings?.preferredVoiceMood ?: "auto",
                voiceFx = appSettings?.preferredVoiceFx ?: "studio_clean",
                characterBible = state.characterBible.trim().takeIf { it.isNotBlank() },
                voiceCast = cast,
                hookStyle = if (state.selectedNiche.equals("History", true) || state.selectedNiche.equals("Documentary", true)) {
                    "story_arc"
                } else {
                    "viral_retention"
                }
            )

            repository.createBulkProjects(request)
                .onSuccess { resp ->
                    _uiState.update {
                        it.copy(
                            isQueueingSeries = false,
                            statusMessage = "Queued all ${resp.count} parts for video production!"
                        )
                    }
                    onQueuedNavigateToJobs()
                }
                .onFailure { err ->
                    _uiState.update {
                        it.copy(
                            isQueueingSeries = false,
                            errorMessage = err.message ?: "Failed to queue series episodes."
                        )
                    }
                }
        }
    }

    fun extractSeriesPartsFromActiveSession(): List<ScriptSeriesPartItem> {
        val active = _uiState.value.activeSession ?: return emptyList()
        val seenScripts = mutableSetOf<String>()
        val parts = mutableListOf<ScriptSeriesPartItem>()
        for (msg in active.messages) {
            if (msg.role != "assistant") continue
            val draft = msg.scriptDraft?.trim().orEmpty()
            if (draft.length < 30) continue
            val normKey = draft.replace(Regex("\\s+"), " ").take(240)
            if (seenScripts.add(normKey)) {
                val partNum = parts.size + 1
                parts.add(
                    ScriptSeriesPartItem(
                        partNumber = partNum,
                        title = "${active.title.take(55)} (Part $partNum)",
                        script = draft
                    )
                )
            }
        }
        return parts.take(7)
    }

    fun transferScriptToVideo(
        title: String,
        script: String,
        language: String,
        niche: String,
        durationSeconds: Int
    ) {
        val trimmed = script.trim()
        if (trimmed.isBlank()) return
        val current = _uiState.value
        val activeCast = (current.activeSession?.voiceCast ?: current.voiceCast)
            .takeIf { it.enabled && it.members.size >= 2 }
        val activeBible = (current.activeSession?.characterBible ?: current.characterBible)
            .trim()
            .takeIf { it.isNotBlank() }
        _pendingScriptTransfer.value = ScriptDraftTransfer(
            title = title.trim(),
            script = trimmed,
            language = language,
            niche = niche,
            durationSeconds = durationSeconds,
            voiceCast = activeCast,
            characterBible = activeBible
        )
    }

    fun consumeScriptTransfer() {
        _pendingScriptTransfer.value = null
    }

    fun dismissFeedback() {
        _uiState.update { it.copy(errorMessage = null, statusMessage = null) }
    }

    class Factory(
        private val application: Application,
        private val repository: StudioRepository
    ) : ViewModelProvider.Factory {
        @Suppress("UNCHECKED_CAST")
        override fun <T : ViewModel> create(modelClass: Class<T>): T {
            return ScriptStudioViewModel(application, repository) as T
        }
    }
}
