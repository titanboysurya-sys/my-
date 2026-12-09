package com.example.ui.viewmodel

import androidx.lifecycle.ViewModel
import androidx.lifecycle.ViewModelProvider
import androidx.lifecycle.viewModelScope
import com.example.core.network.CreateScriptStudioSessionRequest
import com.example.core.network.ScriptStudioSessionDto
import com.example.core.network.SendScriptStudioMessageRequest
import com.example.core.network.UpdateScriptStudioSessionRequest
import com.example.data.StudioRepository
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.flow.update
import kotlinx.coroutines.launch

data class ScriptDraftTransfer(
    val title: String,
    val script: String,
    val language: String,
    val niche: String,
    val durationSeconds: Int
)

data class ScriptStudioUiState(
    val sessions: List<ScriptStudioSessionDto> = emptyList(),
    val activeSessionId: String? = null,
    val draftPrompt: String = "",
    val selectedProvider: String = "auto",
    val selectedLanguage: String = "hi",
    val selectedNiche: String = "Facts",
    val selectedDurationSeconds: Int = 60,
    val isLoadingSessions: Boolean = false,
    val isSending: Boolean = false,
    val lastProviderUsed: String? = null,
    val errorMessage: String? = null,
    val statusMessage: String? = null
) {
    val activeSession: ScriptStudioSessionDto?
        get() = sessions.firstOrNull { it.id == activeSessionId }
}

class ScriptStudioViewModel(
    private val repository: StudioRepository
) : ViewModel() {

    private val _uiState = MutableStateFlow(ScriptStudioUiState())
    val uiState: StateFlow<ScriptStudioUiState> = _uiState.asStateFlow()

    private val _pendingScriptTransfer = MutableStateFlow<ScriptDraftTransfer?>(null)
    val pendingScriptTransfer: StateFlow<ScriptDraftTransfer?> = _pendingScriptTransfer.asStateFlow()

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
                        selectedDurationSeconds = active?.durationSeconds ?: state.selectedDurationSeconds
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
        _uiState.update {
            it.copy(
                activeSessionId = target.id,
                selectedProvider = target.preferredProvider,
                selectedLanguage = target.language,
                selectedNiche = target.niche,
                selectedDurationSeconds = target.durationSeconds,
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
        val current = _uiState.value
        val req = CreateScriptStudioSessionRequest(
            title = title?.trim()?.takeIf { it.isNotBlank() },
            niche = niche ?: current.selectedNiche,
            language = language ?: current.selectedLanguage,
            preferredProvider = current.selectedProvider,
            durationSeconds = durationSeconds ?: current.selectedDurationSeconds,
            initialScript = initialScript?.trim()?.takeIf { it.isNotBlank() }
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

    fun sendMessage(overrideText: String? = null) {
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
                val createdRes = repository.createScriptStudioSession(
                    CreateScriptStudioSessionRequest(
                        title = messageText.take(64),
                        niche = state.selectedNiche,
                        language = state.selectedLanguage,
                        preferredProvider = state.selectedProvider,
                        durationSeconds = state.selectedDurationSeconds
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

            repository.sendScriptStudioMessage(
                sessionId = targetSessionId,
                request = SendScriptStudioMessageRequest(
                    message = messageText,
                    preferredProvider = _uiState.value.selectedProvider,
                    language = _uiState.value.selectedLanguage,
                    niche = _uiState.value.selectedNiche,
                    durationSeconds = _uiState.value.selectedDurationSeconds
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

    fun transferScriptToVideo(
        title: String,
        script: String,
        language: String,
        niche: String,
        durationSeconds: Int
    ) {
        val trimmed = script.trim()
        if (trimmed.isBlank()) return
        _pendingScriptTransfer.value = ScriptDraftTransfer(
            title = title.trim(),
            script = trimmed,
            language = language,
            niche = niche,
            durationSeconds = durationSeconds
        )
    }

    fun consumeScriptTransfer() {
        _pendingScriptTransfer.value = null
    }

    fun dismissFeedback() {
        _uiState.update { it.copy(errorMessage = null, statusMessage = null) }
    }

    class Factory(
        private val repository: StudioRepository
    ) : ViewModelProvider.Factory {
        @Suppress("UNCHECKED_CAST")
        override fun <T : ViewModel> create(modelClass: Class<T>): T {
            return ScriptStudioViewModel(repository) as T
        }
    }
}
