package com.example.core.network

import retrofit2.http.Body
import retrofit2.http.DELETE
import retrofit2.http.GET
import retrofit2.http.POST
import retrofit2.http.PUT
import retrofit2.http.Path
import retrofit2.http.Query

interface AutoTubeBackendApi {
    @GET("health")
    suspend fun getHealth(): HealthResponse

    @GET("api/dashboard")
    suspend fun getDashboard(): DashboardResponse

    @GET("api/profile")
    suspend fun getProfile(): ProfileResponse

    @PUT("api/profile/preferences")
    suspend fun updateProfilePreferences(@Body request: ProfilePreferencesRequest): ProfileResponse

    // BYOK Credentials
    @GET("api/credentials")
    suspend fun getCredentials(): CredentialsListResponse

    @POST("api/credentials/validate")
    suspend fun validateCredential(@Body request: CredentialInputRequest): ValidateCredentialResponse

    @POST("api/credentials")
    suspend fun saveCredential(@Body request: CredentialInputRequest): SaveCredentialResponse

    @DELETE("api/credentials/{provider}")
    suspend fun deleteCredential(@Path("provider") provider: String): SimpleStatusResponse

    // YouTube Integration
    @POST("api/youtube/connect")
    suspend fun initiateYouTubeConnect(): YouTubeConnectResponse

    @GET("api/youtube/accounts")
    suspend fun getYouTubeAccounts(): YouTubeAccountsResponse

    @POST("api/youtube/default")
    suspend fun setDefaultYouTube(@Body request: SetDefaultYouTubeRequest): YouTubeAccountsResponse

    @POST("api/youtube/disconnect")
    suspend fun disconnectYouTube(@Body request: YouTubeDisconnectRequest): SimpleStatusResponse

    @GET("api/youtube/analytics")
    suspend fun getYouTubeAnalytics(@Query("accountId") accountId: String? = null): YouTubeChannelAnalyticsResponse

    // AI Voices & Live Preview
    @GET("api/voices")
    suspend fun getVoicesCatalog(): VoicesCatalogResponse

    @POST("api/voices/preview")
    suspend fun previewVoice(@Body request: VoicePreviewRequest): VoicePreviewResponse

    // Topic Research & Projects
    @POST("api/research/topics")
    suspend fun researchTopics(@Body request: TopicResearchRequest): TopicResearchResponse

    @POST("api/projects")
    suspend fun createProject(@Body request: CreateProjectRequest): CreateProjectResponse

    @POST("api/projects/bulk")
    suspend fun createBulkProjects(@Body request: BulkCreateProjectsRequest): BulkCreateProjectsResponse

    @GET("api/projects")
    suspend fun getProjects(): ProjectsListResponse

    @GET("api/projects/{id}")
    suspend fun getProjectDetail(@Path("id") id: String): ProjectDetailResponse

    @PUT("api/projects/{id}/script")
    suspend fun updateProjectScript(
        @Path("id") id: String,
        @Body request: UpdateScriptRequest
    ): ScriptSingleResponse

    @POST("api/projects/{id}/script/regenerate")
    suspend fun regenerateProjectScript(
        @Path("id") id: String,
        @Body request: RegenerateScriptRequest
    ): ScriptSingleResponse

    @PUT("api/projects/{id}/settings")
    suspend fun updateProjectSettings(
        @Path("id") id: String,
        @Body request: UpdateProjectSettingsRequest
    ): ProjectSingleResponse

    @POST("api/projects/{id}/rerender")
    suspend fun rerenderProject(
        @Path("id") id: String,
        @Body request: RerenderProjectRequest
    ): JobSingleResponse

    @POST("api/projects/{id}/publish")
    suspend fun publishProject(
        @Path("id") id: String,
        @Body request: PublishProjectRequest
    ): JobSingleResponse

    @POST("api/projects/{id}/scenes/{sceneId}/search-media")
    suspend fun searchSceneMedia(
        @Path("id") id: String,
        @Path("sceneId") sceneId: String,
        @Body request: SceneMediaSearchRequest
    ): SceneMediaSearchResponse

    @POST("api/projects/{id}/scenes/{sceneId}/replace-media")
    suspend fun replaceSceneMedia(
        @Path("id") id: String,
        @Path("sceneId") sceneId: String,
        @Body request: ReplaceSceneMediaRequest
    ): ReplaceSceneMediaResponse

    @POST("api/projects/{id}/thumbnails/generate")
    suspend fun generateThumbnails(
        @Path("id") id: String,
        @Body request: GenerateThumbnailsRequest
    ): GenerateThumbnailsResponse

    @POST("api/projects/{id}/thumbnails/select")
    suspend fun selectThumbnail(
        @Path("id") id: String,
        @Body request: SelectThumbnailRequest
    ): ProjectSingleResponse

    @DELETE("api/projects/{id}")
    suspend fun deleteProject(@Path("id") id: String): SimpleStatusResponse

    // Jobs
    @GET("api/jobs")
    suspend fun getJobs(): JobsListResponse

    @GET("api/jobs/{id}")
    suspend fun getJobDetail(@Path("id") id: String): JobSingleResponse

    @POST("api/jobs/{id}/retry")
    suspend fun retryJob(@Path("id") id: String): JobSingleResponse

    @POST("api/jobs/{id}/cancel")
    suspend fun cancelJob(@Path("id") id: String): JobSingleResponse

    // Automation
    @GET("api/automation/settings")
    suspend fun getAutomationSettings(): ScheduleResponse

    @PUT("api/automation/settings")
    suspend fun updateAutomationSettings(@Body request: UpdateScheduleRequest): ScheduleResponse

    @POST("api/automation/start")
    suspend fun startAutomation(): ScheduleResponse

    @POST("api/automation/pause")
    suspend fun pauseAutomation(): ScheduleResponse

    // Notifications
    @GET("api/notifications")
    suspend fun getNotifications(): NotificationsListResponse

    // AI Script Studio (Conversational Script Writer & History)
    @GET("api/script-studio/sessions")
    suspend fun getScriptStudioSessions(): ScriptStudioSessionsResponse

    @POST("api/script-studio/sessions")
    suspend fun createScriptStudioSession(
        @Body request: CreateScriptStudioSessionRequest
    ): ScriptStudioSessionResponse

    @PUT("api/script-studio/sessions/{id}")
    suspend fun updateScriptStudioSession(
        @Path("id") id: String,
        @Body request: UpdateScriptStudioSessionRequest
    ): ScriptStudioSessionResponse

    @DELETE("api/script-studio/sessions/{id}")
    suspend fun deleteScriptStudioSession(@Path("id") id: String): SimpleStatusResponse

    @POST("api/script-studio/sessions/{id}/messages")
    suspend fun sendScriptStudioMessage(
        @Path("id") id: String,
        @Body request: SendScriptStudioMessageRequest
    ): SendScriptStudioMessageResponse

    @POST("api/script-studio/sessions/{id}/analyze")
    suspend fun analyzeScriptStudioSession(
        @Path("id") id: String,
        @Body request: AnalyzeScriptStudioSessionRequest
    ): SendScriptStudioMessageResponse

    @POST("api/script-studio/preview-audio")
    suspend fun previewScriptDraftAudio(
        @Body request: ScriptDraftAudioPreviewRequest
    ): ScriptDraftAudioPreviewResponse

    // Reliable MP4 Download URL
    @GET("api/projects/{id}/download-url")
    suspend fun getProjectDownloadUrl(@Path("id") id: String): ProjectDownloadUrlResponse

    // Custom BGM Audio Library
    @GET("api/music")
    suspend fun getCustomBgmTracks(): CustomBgmListResponse

    @POST("api/music/upload")
    suspend fun uploadCustomBgmTrack(
        @Body request: UploadCustomBgmRequest
    ): UploadCustomBgmResponse

    @DELETE("api/music/{id}")
    suspend fun deleteCustomBgmTrack(@Path("id") id: String): SimpleStatusResponse

    // Account Deletion (Play Store & Multi-User Production Compliance)
    @DELETE("api/account")
    suspend fun deleteAccount(): SimpleStatusResponse
}
