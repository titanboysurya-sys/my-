package com.example.ui.i18n

import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.Immutable
import androidx.compose.runtime.remember
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import com.example.ui.theme.PipelineCyan

@Immutable
data class StudioCopy(
    val uiLanguageCode: String,
    // Bottom Navigation / Rail
    val navDashboard: String,
    val navCreate: String,
    val navAutopilot: String,
    val navProjects: String,
    val navSettings: String,
    // Dashboard
    val heroTitle: String,
    val heroIdleSubtitle: String,
    val heroNextRunPrefix: String,
    val heroGenerateBtn: String,
    val autopilotActivePill: String,
    val autopilotPausedPill: String,
    val scriptStudioCardTitle: String,
    val scriptStudioCardDesc: String,
    val startAutomationBtn: String,
    val pauseAutopilotBtn: String,
    val statTodayJobs: String,
    val statCompleted: String,
    val statScheduled: String,
    val statFailed: String,
    val pipelineTitle: String,
    val pipelineSubtitle: String,
    val noJobsTitle: String,
    val recentActivityTitle: String,
    // Create Video Screen
    val createHeaderTitle: String,
    val createHeaderSubtitle: String,
    val quickModeLabel: String,
    val proModeLabel: String,
    val quickModeHint: String,
    val quickVoiceSingleLabel: String,
    val quickVoiceMultiLabel: String,
    val quickVisualMotionTitle: String,
    val quickVisualMotionDesc: String,
    val quickShowProLabel: String,
    val quickHideProLabel: String,
    val topicHintLabel: String,
    val customScriptBtnLabel: String,
    val generateVideoBtn: String,
    val queueSeriesBtnPrefix: String,
    val startingPipelineBtn: String,
    // Automation / Autopilot Screen
    val autopilotTitle: String,
    val autopilotSubtitle: String,
    val enableAutopilotTitle: String,
    val generateNowBtn: String,
    val multiSpeakerCardTitle: String,
    val multiSpeakerCardDesc: String,
    val multiPartSeriesTitle: String,
    val multiPartSeriesDesc: String,
    val enableSeriesSwitch: String,
    val seriesNameLabel: String,
    val totalPartsLabel: String,
    val smoothAiVisualsSwitch: String,
    val smoothAiVisualsDesc: String,
    val saveScheduleBtn: String,
    // Projects & Settings
    val projectsTitle: String,
    val projectsSubtitle: String,
    val noProjectsTitle: String,
    val createFirstVideoBtn: String,
    val settingsTitle: String,
    val uiLanguageCardTitle: String,
    val uiLanguageCardDesc: String,
    val studioPrefsTitle: String,
    val darkThemeTitle: String,
    val notificationsTitle: String,
    val clearCacheBtn: String,
    val signOutBtn: String
)

fun normalizeUiLanguageCode(raw: String?): String {
    return when (raw?.trim()?.lowercase()) {
        "hi", "hindi" -> "hi"
        "hinglish" -> "hinglish"
        else -> "en"
    }
}

fun getStudioCopy(rawLang: String?): StudioCopy {
    return when (normalizeUiLanguageCode(rawLang)) {
        "hi" -> StudioCopy(
            uiLanguageCode = "hi",
            navDashboard = "होम",
            navCreate = "बनाएँ",
            navAutopilot = "ऑटोपायलट",
            navProjects = "वीडियो",
            navSettings = "सेटिंग्स",
            heroTitle = "क्रिएटर कंट्रोल डेस्क",
            heroIdleSubtitle = "क्लाउड वर्कर तैयार हैं — नया वीडियो शुरू करें या ऑटोपायलट लगाएँ",
            heroNextRunPrefix = "अगला ऑटो-रन:",
            heroGenerateBtn = "वीडियो बनाएँ",
            autopilotActivePill = "ऑटोपायलट चालू",
            autopilotPausedPill = "ऑटोपायलट बंद",
            scriptStudioCardTitle = "AI स्क्रिप्ट स्टूडियो (Groq & Gemini)",
            scriptStudioCardDesc = "चैट करके सच और दमदार स्क्रिप्ट लिखें, फिर 1-टैप में वीडियो बनाएँ",
            startAutomationBtn = "ऑटोमेशन चालू करें",
            pauseAutopilotBtn = "ऑटोपायलट रोकें",
            statTodayJobs = "आज के वीडियो",
            statCompleted = "तैयार वीडियो",
            statScheduled = "शेड्यूल्ड",
            statFailed = "असफल",
            pipelineTitle = "क्लाउड वीडियो पाइपलाइन",
            pipelineSubtitle = "किसी भी जॉब पर टैप करके सभी स्टेज देखें",
            noJobsTitle = "अभी कोई वीडियो जॉब नहीं है",
            recentActivityTitle = "हाल की गतिविधि",
            createHeaderTitle = "ऑटोमेटेड वीडियो बनाएँ",
            createHeaderSubtitle = "तेज़ 1-टैप मोड चुनें या प्रो कंट्रोल खोलें",
            quickModeLabel = "क्विक मोड (1-टैप)",
            proModeLabel = "प्रो कंट्रोल",
            quickModeHint = "सिर्फ टॉपिक या स्क्रिप्ट डालें — आवाज़, सबटाइटल और स्मूद मोशन ऑटो-सेट हैं",
            quickVoiceSingleLabel = "1 आवाज़ (नैरेटर)",
            quickVoiceMultiLabel = "4 आवाज़ें (कहानी कास्ट)",
            quickVisualMotionTitle = "स्मूद मोशन AI स्टोरी फ्रेम्स",
            quickVisualMotionDesc = "हर सीन में एक-जैसे किरदार और स्मूद कैमरा मोशन",
            quickShowProLabel = "प्रो सेटिंग्स दिखाएँ (सबटाइटल, BGM, मिक्सर, शेड्यूल)",
            quickHideProLabel = "प्रो सेटिंग्स छुपाएँ",
            topicHintLabel = "वीडियो टॉपिक लिखें (या खाली छोड़ें)",
            customScriptBtnLabel = "AI स्क्रिप्ट स्टूडियो से स्क्रिप्ट लिखवाएँ",
            generateVideoBtn = "वीडियो बनाएँ",
            queueSeriesBtnPrefix = "सीरीज़ के एपिसोड शुरू करें:",
            startingPipelineBtn = "वीडियो तैयार हो रहा है...",
            autopilotTitle = "क्लाउड ऑटोपायलट",
            autopilotSubtitle = "आपके तय समय पर हर दिन मल्टी-वॉइस और सीरीज़ वीडियो अपने-आप बनेंगे",
            enableAutopilotTitle = "क्लाउड ऑटोपायलट चालू करें",
            generateNowBtn = "अभी 1 वीडियो बनाएँ",
            multiSpeakerCardTitle = "ऑटोपायलट में मल्टी-स्पीकर आवाज़ें",
            multiSpeakerCardDesc = "कहानियों में नैरेटर, लेडीज़, जेंट्स और बच्चे की अलग-अलग आवाज़ अपने-आप बदलें",
            multiPartSeriesTitle = "मल्टी-पार्ट स्टोरी सीरीज़ व स्मूद AI सीन",
            multiPartSeriesDesc = "हर शेड्यूल्ड स्लॉट में पिछली कहानी से जुड़ा अगला भाग (Part 1, 2, 3...) बनाएँ",
            enableSeriesSwitch = "रोज़ पार्ट-बाय-पार्ट कहानी सीरीज़ चलाएँ",
            seriesNameLabel = "सीरीज़ का नाम / थीम",
            totalPartsLabel = "कुल कितने भाग (Parts)",
            smoothAiVisualsSwitch = "स्मूद मोशन AI स्टोरी कैरेक्टर सीन",
            smoothAiVisualsDesc = "हर सीन में मिलते-जुलते किरदार और स्मूद ज़ूम/पैन मोशन",
            saveScheduleBtn = "ऑटोपायलट सेटिंग सेव करें",
            projectsTitle = "प्रोजेक्ट्स लाइब्रेरी",
            projectsSubtitle = "बने हुए वीडियो देखें, MP4 डाउनलोड करें या YouTube पर अपलोड करें",
            noProjectsTitle = "अभी कोई वीडियो नहीं बना है",
            createFirstVideoBtn = "पहला वीडियो बनाएँ",
            settingsTitle = "स्टूडियो सेटिंग्स",
            uiLanguageCardTitle = "ऐप की भाषा (UI Language)",
            uiLanguageCardDesc = "ऐप के बटन और मेनू 1-टैप में English, हिंदी या Hinglish में बदलें",
            studioPrefsTitle = "स्टूडियो प्राथमिकताएँ",
            darkThemeTitle = "डार्क थीम (Dark Mode)",
            notificationsTitle = "वीडियो और अपलोड अलर्ट",
            clearCacheBtn = "कैश साफ़ करें",
            signOutBtn = "लॉग आउट"
        )
        "hinglish" -> StudioCopy(
            uiLanguageCode = "hinglish",
            navDashboard = "Home",
            navCreate = "Banaein",
            navAutopilot = "Autopilot",
            navProjects = "Videos",
            navSettings = "Settings",
            heroTitle = "Creator Control Desk",
            heroIdleSubtitle = "Cloud workers ready hain — naya video banaein ya Autopilot ON karein",
            heroNextRunPrefix = "Agla auto run:",
            heroGenerateBtn = "Video Banaein",
            autopilotActivePill = "AUTOPILOT ON",
            autopilotPausedPill = "AUTOPILOT OFF",
            scriptStudioCardTitle = "AI Script Studio (Groq & Gemini)",
            scriptStudioCardDesc = "Chat karke accurate script likhein aur 1-tap mein video mein daalein",
            startAutomationBtn = "Autopilot ON Karein",
            pauseAutopilotBtn = "Autopilot Rokein",
            statTodayJobs = "Aaj ke Videos",
            statCompleted = "Ready Videos",
            statScheduled = "Scheduled",
            statFailed = "Failed",
            pipelineTitle = "Cloud Video Pipeline",
            pipelineSubtitle = "Tap karke saare live stages dekhein",
            noJobsTitle = "Abhi koi video job nahi chal rahi",
            recentActivityTitle = "Recent Activity",
            createHeaderTitle = "Naya Video Banaein",
            createHeaderSubtitle = "Fast 1-Tap Quick Mode use karein ya Pro Controls kholein",
            quickModeLabel = "Quick Mode (1-Tap)",
            proModeLabel = "Pro Controls",
            quickModeHint = "Bas topic ya script daalein — voice, captions aur smooth motion ready hai",
            quickVoiceSingleLabel = "1 Voice (Narrator)",
            quickVoiceMultiLabel = "4 Voices (Family Cast)",
            quickVisualMotionTitle = "Smooth Motion AI Story Frames",
            quickVisualMotionDesc = "Har scene mein same consistent characters aur smooth camera motion",
            quickShowProLabel = "Pro Controls Kholen (Subtitles, BGM, Mixer, Schedule)",
            quickHideProLabel = "Pro Controls Band Karein",
            topicHintLabel = "Video Topic likhein (ya khali chhodein)",
            customScriptBtnLabel = "AI Script Studio se Script likhwaein",
            generateVideoBtn = "Video Banaein",
            queueSeriesBtnPrefix = "Series Episodes Queue Karein:",
            startingPipelineBtn = "Video ban raha hai...",
            autopilotTitle = "Cloud Autopilot",
            autopilotSubtitle = "Aapke local time pe daily multi-voice aur series videos auto banenge",
            enableAutopilotTitle = "Cloud Autopilot Chalu Karein",
            generateNowBtn = "Abhi 1 Video Banaein",
            multiSpeakerCardTitle = "Autopilot Multi-Speaker Voices",
            multiSpeakerCardDesc = "Stories mein Narrator, Ladies, Gents aur Child ki alag voices auto switch hongi",
            multiPartSeriesTitle = "Multi-Part Story Series & Smooth AI Visuals",
            multiPartSeriesDesc = "Har daily slot pe pichhle episode se connected agla Part (1, 2, 3...) banega",
            enableSeriesSwitch = "Daily Part-by-Part Story Series chalaein",
            seriesNameLabel = "Series Name / Story Theme",
            totalPartsLabel = "Total Parts (Episodes)",
            smoothAiVisualsSwitch = "Smooth Motion AI Story Characters",
            smoothAiVisualsDesc = "Consistent characters aur smooth animated camera pan/zoom",
            saveScheduleBtn = "Autopilot Schedule Save Karein",
            projectsTitle = "Projects Library",
            projectsSubtitle = "Ready videos dekhein, MP4 download karein ya YouTube pe upload karein",
            noProjectsTitle = "Abhi koi video project nahi hai",
            createFirstVideoBtn = "Pehla Video Banaein",
            settingsTitle = "Studio Settings",
            uiLanguageCardTitle = "App Display Language (UI)",
            uiLanguageCardDesc = "1-tap mein English, हिंदी ya Hinglish UI select karein",
            studioPrefsTitle = "Studio Preferences",
            darkThemeTitle = "Obsidian Dark Theme",
            notificationsTitle = "Pipeline & Upload Alerts",
            clearCacheBtn = "Cache Clear Karein",
            signOutBtn = "Sign Out"
        )
        else -> StudioCopy(
            uiLanguageCode = "en",
            navDashboard = "Dashboard",
            navCreate = "Create",
            navAutopilot = "Autopilot",
            navProjects = "Projects",
            navSettings = "Settings",
            heroTitle = "Creator Control Desk",
            heroIdleSubtitle = "Cloud workers idle — configure schedule or start a video now",
            heroNextRunPrefix = "Next cloud run:",
            heroGenerateBtn = "Generate",
            autopilotActivePill = "AUTOPILOT ACTIVE",
            autopilotPausedPill = "AUTOPILOT PAUSED",
            scriptStudioCardTitle = "AI Script Studio (Groq & Gemini)",
            scriptStudioCardDesc = "Chat to write & continue scripts with saved project memory, then use in 1 tap",
            startAutomationBtn = "Start Automation",
            pauseAutopilotBtn = "Pause Autopilot",
            statTodayJobs = "Today's Jobs",
            statCompleted = "Completed Videos",
            statScheduled = "Scheduled Videos",
            statFailed = "Failed Jobs",
            pipelineTitle = "Cloud Production Pipeline",
            pipelineSubtitle = "Tap any job to inspect all 10 production stages",
            noJobsTitle = "No cloud production jobs yet",
            recentActivityTitle = "Recent Activity",
            createHeaderTitle = "Create Automated Video",
            createHeaderSubtitle = "Use 1-Tap Quick Mode for speed or switch to Pro Controls",
            quickModeLabel = "Quick Mode (1-Tap)",
            proModeLabel = "Pro Controls",
            quickModeHint = "Just add a topic or script — smart voice, subtitles & smooth motion are pre-tuned",
            quickVoiceSingleLabel = "Single Narrator",
            quickVoiceMultiLabel = "4-Voice Story Cast",
            quickVisualMotionTitle = "Smooth Motion AI Story Frames",
            quickVisualMotionDesc = "Locks consistent characters & smooth camera motion across every scene",
            quickShowProLabel = "Show Pro Controls (Subtitles, BGM, Mixer, Schedule)",
            quickHideProLabel = "Hide Pro Controls",
            topicHintLabel = "Video Topic (or leave blank to auto-research)",
            customScriptBtnLabel = "AI Script Studio (Chat, History & Use in Video)",
            generateVideoBtn = "Generate Video",
            queueSeriesBtnPrefix = "Queue Series Episodes:",
            startingPipelineBtn = "Starting Cloud Pipeline...",
            autopilotTitle = "Cloud Autopilot",
            autopilotSubtitle = "Runs 24/7 on your schedule with multi-voice stories & multi-part series",
            enableAutopilotTitle = "Enable Cloud Autopilot",
            generateNowBtn = "Generate Now",
            multiSpeakerCardTitle = "Autopilot Multi-Speaker Cast",
            multiSpeakerCardDesc = "Automatically switch between Narrator, Female, Male & Child voices in scheduled stories",
            multiPartSeriesTitle = "Multi-Part Series & Smooth AI Visuals",
            multiPartSeriesDesc = "Automatically continues Part 1 -> Part 2 -> Part 3... using prior episode plot memory",
            enableSeriesSwitch = "Run Continuous Multi-Part Story Series",
            seriesNameLabel = "Series Title / Main Story Theme",
            totalPartsLabel = "Total Episodes (Parts)",
            smoothAiVisualsSwitch = "Smooth Motion AI Story Frames",
            smoothAiVisualsDesc = "Locks character continuity & renders smooth cinematic pan/zoom motion",
            saveScheduleBtn = "Save Autopilot Configuration",
            projectsTitle = "Projects Library",
            projectsSubtitle = "Watch, download MP4, edit & review videos before pushing to YouTube",
            noProjectsTitle = "No video projects yet",
            createFirstVideoBtn = "Create First Video",
            settingsTitle = "Studio Settings",
            uiLanguageCardTitle = "App Display Language (UI)",
            uiLanguageCardDesc = "Switch app menus & buttons 1-tap between English, हिंदी, or Hinglish",
            studioPrefsTitle = "Studio Preferences",
            darkThemeTitle = "Obsidian Dark Theme",
            notificationsTitle = "Pipeline & Upload Notifications",
            clearCacheBtn = "Clear Cache",
            signOutBtn = "Sign Out"
        )
    }
}

@Composable
fun rememberStudioCopy(uiLanguage: String): StudioCopy {
    val norm = normalizeUiLanguageCode(uiLanguage)
    return remember(norm) { getStudioCopy(norm) }
}

@Composable
fun UiLanguageTogglePill(
    currentUiLanguage: String,
    onSelectLanguage: (String) -> Unit,
    modifier: Modifier = Modifier
) {
    val active = normalizeUiLanguageCode(currentUiLanguage)
    Surface(
        shape = RoundedCornerShape(999.dp),
        color = MaterialTheme.colorScheme.surface.copy(alpha = 0.88f),
        border = BorderStroke(1.dp, MaterialTheme.colorScheme.outline.copy(alpha = 0.7f)),
        modifier = modifier
    ) {
        Row(
            verticalAlignment = Alignment.CenterVertically,
            horizontalArrangement = Arrangement.spacedBy(2.dp),
            modifier = Modifier.padding(horizontal = 4.dp, vertical = 2.dp)
        ) {
            listOf("en" to "EN", "hi" to "हिंदी", "hinglish" to "Hinglish").forEach { (code, label) ->
                val selected = active == code
                Surface(
                    shape = RoundedCornerShape(999.dp),
                    color = if (selected) PipelineCyan else Color.Transparent,
                    modifier = Modifier
                        .heightIn(min = 48.dp)
                        .clickable { onSelectLanguage(code) }
                        .testTag("ui_lang_toggle_$code")
                ) {
                    Row(
                        verticalAlignment = Alignment.CenterVertically,
                        modifier = Modifier.padding(horizontal = 10.dp, vertical = 6.dp)
                    ) {
                        Text(
                            text = label,
                            style = MaterialTheme.typography.labelMedium,
                            fontWeight = if (selected) FontWeight.Bold else FontWeight.Medium,
                            color = if (selected) Color(0xFF041318) else MaterialTheme.colorScheme.onSurfaceVariant
                        )
                    }
                }
            }
        }
    }
}
