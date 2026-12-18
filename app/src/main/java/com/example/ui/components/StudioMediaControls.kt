package com.example.ui.components

import android.app.DownloadManager
import android.content.ContentValues
import android.content.Context
import android.content.Intent
import android.media.MediaScannerConnection
import android.net.Uri
import android.os.Build
import android.os.Environment
import android.provider.MediaStore
import com.example.core.network.CustomBgmTrackDto
import com.example.core.network.VoiceCastConfigDto
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext
import okhttp3.OkHttpClient
import okhttp3.Request
import java.io.File
import java.io.FileOutputStream
import java.io.IOException
import java.util.concurrent.TimeUnit
import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.background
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
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.rounded.AutoAwesome
import androidx.compose.material.icons.rounded.CheckCircle
import androidx.compose.material.icons.rounded.Link
import androidx.compose.material.icons.rounded.MusicNote
import androidx.compose.material.icons.rounded.Palette
import androidx.compose.material.icons.rounded.Public
import androidx.compose.material.icons.rounded.RecordVoiceOver
import androidx.compose.material.icons.rounded.Speed
import androidx.compose.material.icons.rounded.Subtitles
import androidx.compose.material3.Card
import androidx.compose.material3.CardDefaults
import androidx.compose.material3.FilterChip
import androidx.compose.material3.Icon
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.Surface
import androidx.compose.material3.Switch
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.text.SpanStyle
import androidx.compose.ui.text.buildAnnotatedString
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.text.withStyle
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import com.example.ui.theme.PipelineCyan
import com.example.ui.theme.SignalCrimson
import com.example.ui.theme.StudioAmber
import com.example.ui.theme.StudioEmerald

import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.lazy.LazyRow
import androidx.compose.foundation.lazy.items
import androidx.compose.material.icons.rounded.GraphicEq
import androidx.compose.material.icons.rounded.PlayArrow
import androidx.compose.material.icons.rounded.Search
import androidx.compose.material.icons.rounded.Stop
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material3.FilledTonalIconButton
import androidx.compose.material3.IconButtonDefaults
import androidx.compose.material3.OutlinedButton

data class StudioVoiceOption(
    val id: String,
    val displayName: String,
    val gender: String, // "male" or "female"
    val tone: String,
    val badge: String
)

/**
 * All 30 official Gemini TTS prebuilt voices (16 Male + 14 Female), mapped 1:1 on the backend
 * to both Gemini TTS prebuilt voices and distinct ElevenLabs premade voice IDs.
 */
val STUDIO_VOICE_OPTIONS = listOf(
    // Male (16)
    StudioVoiceOption("Charon", "Charon", "male", "Informative & Deep Documentary", "Male"),
    StudioVoiceOption("Fenrir", "Fenrir", "male", "Excitable & High Energy", "Male"),
    StudioVoiceOption("Puck", "Puck", "male", "Upbeat & Conversational", "Male"),
    StudioVoiceOption("Orus", "Orus", "male", "Firm & Crisp Broadcast", "Male"),
    StudioVoiceOption("Enceladus", "Enceladus", "male", "Breathy & Cinematic", "Male"),
    StudioVoiceOption("Iapetus", "Iapetus", "male", "Clear & Articulated", "Male"),
    StudioVoiceOption("Umbriel", "Umbriel", "male", "Easy-Going & Calm", "Male"),
    StudioVoiceOption("Algieba", "Algieba", "male", "Smooth & Studio Polished", "Male"),
    StudioVoiceOption("Algenib", "Algenib", "male", "Gravelly & Intense", "Male"),
    StudioVoiceOption("Rasalgethi", "Rasalgethi", "male", "Informative & Analytical", "Male"),
    StudioVoiceOption("Alnilam", "Alnilam", "male", "Firm & Commanding", "Male"),
    StudioVoiceOption("Schedar", "Schedar", "male", "Even & Balanced", "Male"),
    StudioVoiceOption("Achird", "Achird", "male", "Friendly & Approachable", "Male"),
    StudioVoiceOption("Zubenelgenubi", "Zubenelgenubi", "male", "Casual & Podcast Host", "Male"),
    StudioVoiceOption("Sadachbia", "Sadachbia", "male", "Lively & Dynamic", "Male"),
    StudioVoiceOption("Sadaltager", "Sadaltager", "male", "Knowledgeable & Trusted", "Male"),
    // Female (14)
    StudioVoiceOption("Kore", "Kore", "female", "Firm & Clear Narrator", "Female"),
    StudioVoiceOption("Aoede", "Aoede", "female", "Breezy & Warm Storyteller", "Female"),
    StudioVoiceOption("Leda", "Leda", "female", "Youthful & Lively", "Female"),
    StudioVoiceOption("Zephyr", "Zephyr", "female", "Bright & Modern", "Female"),
    StudioVoiceOption("Callirrhoe", "Callirrhoe", "female", "Easy-Going & Natural", "Female"),
    StudioVoiceOption("Autonoe", "Autonoe", "female", "Bright & Energetic", "Female"),
    StudioVoiceOption("Despina", "Despina", "female", "Smooth & Refined", "Female"),
    StudioVoiceOption("Erinome", "Erinome", "female", "Clear & Studio Crisp", "Female"),
    StudioVoiceOption("Laomedeia", "Laomedeia", "female", "Upbeat & Motivational", "Female"),
    StudioVoiceOption("Achernar", "Achernar", "female", "Soft & Soothing", "Female"),
    StudioVoiceOption("Gacrux", "Gacrux", "female", "Mature & Authoritative", "Female"),
    StudioVoiceOption("Pulcherrima", "Pulcherrima", "female", "Forward & Confident", "Female"),
    StudioVoiceOption("Vindemiatrix", "Vindemiatrix", "female", "Gentle & Poised", "Female"),
    StudioVoiceOption("Sulafat", "Sulafat", "female", "Warm & Engaging", "Female")
)

data class SubtitlePresetOption(
    val id: String,
    val name: String,
    val tagline: String,
    val previewPrefix: String,
    val previewHighlight: String,
    val previewSuffix: String,
    val baseColor: Color,
    val highlightColor: Color,
    val backgroundColor: Color
)

val STUDIO_SUBTITLE_PRESETS = listOf(
    SubtitlePresetOption(
        id = "mrbeast",
        name = "MrBeast Pop",
        tagline = "Punchy bold yellow active pop",
        previewPrefix = "THIS ",
        previewHighlight = "CHANGED",
        previewSuffix = " EVERYTHING",
        baseColor = Color(0xFFFFFFFF),
        highlightColor = Color(0xFFFFE600),
        backgroundColor = Color(0xFF1A1A22)
    ),
    SubtitlePresetOption(
        id = "hormozi",
        name = "Hormozi Viral",
        tagline = "Neon green & gold high-retention",
        previewPrefix = "WATCH ",
        previewHighlight = "THIS",
        previewSuffix = " SECRET",
        baseColor = Color(0xFFFFFFFF),
        highlightColor = Color(0xFF22FF66),
        backgroundColor = Color(0xFF121C18)
    ),
    SubtitlePresetOption(
        id = "capcut_pill",
        name = "CapCut Pill Box",
        tagline = "Vibrant colored box behind spoken phrase",
        previewPrefix = "",
        previewHighlight = " VIRAL BOX ",
        previewSuffix = "",
        baseColor = Color(0xFF101218),
        highlightColor = Color(0xFF101218),
        backgroundColor = Color(0xFFFFE600)
    ),
    SubtitlePresetOption(
        id = "word_pop",
        name = "1-Word Kinetic Pop",
        tagline = "Giant single-word spring bounce for Reels",
        previewPrefix = "",
        previewHighlight = "BOOM!",
        previewSuffix = "",
        baseColor = Color(0xFFFFFFFF),
        highlightColor = Color(0xFF00F0FF),
        backgroundColor = Color(0xFF161325)
    ),
    SubtitlePresetOption(
        id = "neon_glow",
        name = "Neon Cyber",
        tagline = "Electric cyan & magenta glow",
        previewPrefix = "FUTURE ",
        previewHighlight = "AI",
        previewSuffix = " TECH",
        baseColor = Color(0xFFE0FBFF),
        highlightColor = Color(0xFFFF33CC),
        backgroundColor = Color(0xFF121426)
    ),
    SubtitlePresetOption(
        id = "cinematic_gold",
        name = "Cinematic Gold",
        tagline = "Luxury documentary gold pill",
        previewPrefix = "The ",
        previewHighlight = "Hidden",
        previewSuffix = " Story",
        baseColor = Color(0xFFF7F7FA),
        highlightColor = Color(0xFFFFD166),
        backgroundColor = Color(0xFF201A12)
    ),
    SubtitlePresetOption(
        id = "classic",
        name = "Classic Clean",
        tagline = "Minimal readable white captions",
        previewPrefix = "Clear ",
        previewHighlight = "Studio",
        previewSuffix = " Captions",
        baseColor = Color(0xFFFFFFFF),
        highlightColor = Color(0xFF38BDF8),
        backgroundColor = Color(0xFF181A1F)
    )
)

val VOICE_MOOD_OPTIONS: List<Pair<String, String>> = listOf(
    "auto" to "Auto Smart",
    "energetic" to "Viral Energy",
    "emotional" to "Emotional Story",
    "suspense" to "Suspense / Horror",
    "spiritual" to "Spiritual Calm",
    "cinematic" to "Cinematic Epic",
    "casual" to "Casual Podcast"
)

val VOICE_FX_OPTIONS: List<Pair<String, String>> = listOf(
    "studio_clean" to "Studio Crisp",
    "warm_podcast" to "Warm Podcast",
    "spiritual_echo" to "Spiritual Echo",
    "cinematic_deep" to "Cinematic Deep",
    "horror_eerie" to "Horror Eerie",
    "raw" to "Raw Natural"
)

val EXPRESSIVE_VOICE_CUES: List<Pair<String, String>> = listOf(
    "[laughs]" to "[laughs]",
    "[sigh]" to "[sigh]",
    "[whispering]" to "[whispering]",
    "[gasp]" to "[gasp]",
    "[short pause]" to "[pause]",
    "😂" to "😂",
    "😱" to "😱",
    "🔥" to "🔥",
    "😢" to "😢"
)

@OptIn(ExperimentalLayoutApi::class)
@Composable
fun VoiceSelectorSection(
    selectedProvider: String,
    selectedVoiceId: String,
    voiceSpeed: Double,
    onProviderChange: (String) -> Unit,
    onVoiceChange: (String) -> Unit,
    onSpeedChange: (Double) -> Unit,
    voiceMood: String = "auto",
    voiceFx: String = "studio_clean",
    onVoiceMoodChange: ((String) -> Unit)? = null,
    onVoiceFxChange: ((String) -> Unit)? = null,
    voices: List<StudioVoiceOption> = STUDIO_VOICE_OPTIONS,
    previewingVoiceId: String? = null,
    playingVoiceId: String? = null,
    previewError: String? = null,
    onPreviewVoice: ((voiceId: String) -> Unit)? = null,
    onStopPreview: (() -> Unit)? = null,
    onOpenFullVoiceStudio: (() -> Unit)? = null,
    modifier: Modifier = Modifier
) {
    var genderFilter by remember { mutableStateOf("all") }
    var searchQuery by remember { mutableStateOf("") }
    val maleCount = remember(voices) { voices.count { it.gender == "male" } }
    val femaleCount = remember(voices) { voices.count { it.gender == "female" } }

    val filteredVoices = remember(voices, genderFilter, searchQuery) {
        val q = searchQuery.trim().lowercase()
        voices.filter { v ->
            val genderOk = genderFilter == "all" || v.gender.equals(genderFilter, ignoreCase = true)
            val queryOk = q.isBlank() ||
                v.displayName.lowercase().contains(q) ||
                v.tone.lowercase().contains(q)
            genderOk && queryOk
        }
    }

    val activeVoice = remember(voices, selectedVoiceId) {
        voices.firstOrNull { it.id.equals(selectedVoiceId, ignoreCase = true) } ?: voices.first()
    }

    Column(
        modifier = modifier.fillMaxWidth(),
        verticalArrangement = Arrangement.spacedBy(10.dp)
    ) {
        Row(
            modifier = Modifier.fillMaxWidth(),
            horizontalArrangement = Arrangement.SpaceBetween,
            verticalAlignment = Alignment.CenterVertically
        ) {
            Row(verticalAlignment = Alignment.CenterVertically, modifier = Modifier.weight(1f)) {
                Icon(
                    imageVector = Icons.Rounded.RecordVoiceOver,
                    contentDescription = null,
                    tint = PipelineCyan,
                    modifier = Modifier.size(20.dp)
                )
                Spacer(modifier = Modifier.width(8.dp))
                Column {
                    Text("Voice Artist (${voices.size} Voices)", style = MaterialTheme.typography.titleMedium)
                    Text(
                        text = "Selected: ${activeVoice.displayName} (${activeVoice.badge} • ${activeVoice.tone})",
                        style = MaterialTheme.typography.labelSmall,
                        color = StudioEmerald,
                        maxLines = 1,
                        overflow = TextOverflow.Ellipsis
                    )
                }
            }
        }

        // Provider Toggle
        Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
            FilterChip(
                selected = selectedProvider == "gemini_tts",
                onClick = { onProviderChange("gemini_tts") },
                label = { Text("Gemini TTS") },
                modifier = Modifier.testTag("voice_provider_gemini")
            )
            FilterChip(
                selected = selectedProvider == "elevenlabs",
                onClick = { onProviderChange("elevenlabs") },
                label = { Text("ElevenLabs") },
                modifier = Modifier.testTag("voice_provider_elevenlabs")
            )
        }

        // Search + Gender Filter Chips
        OutlinedTextField(
            value = searchQuery,
            onValueChange = { searchQuery = it },
            leadingIcon = { Icon(Icons.Rounded.Search, contentDescription = null, modifier = Modifier.size(18.dp)) },
            label = { Text("Search ${voices.size} voices...") },
            singleLine = true,
            modifier = Modifier
                .fillMaxWidth()
                .testTag("inline_voice_search_input")
        )

        Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
            listOf(
                "all" to "All (${voices.size})",
                "male" to "Male ($maleCount)",
                "female" to "Female ($femaleCount)"
            ).forEach { (id, label) ->
                FilterChip(
                    selected = genderFilter == id,
                    onClick = { genderFilter = id },
                    label = { Text(label) },
                    modifier = Modifier.testTag("voice_gender_filter_$id")
                )
            }
        }

        if (!previewError.isNullOrBlank()) {
            Text(
                text = previewError,
                style = MaterialTheme.typography.labelSmall,
                color = MaterialTheme.colorScheme.error
            )
        }

        // Horizontally scrollable studio voice cards with one-tap Live Audio Preview button
        LazyRow(
            modifier = Modifier.fillMaxWidth(),
            horizontalArrangement = Arrangement.spacedBy(10.dp)
        ) {
            items(filteredVoices, key = { it.id }) { voice ->
                val isSelected = selectedVoiceId.equals(voice.id, ignoreCase = true)
                val isPreviewing = previewingVoiceId.equals(voice.id, ignoreCase = true)
                val isPlaying = playingVoiceId.equals(voice.id, ignoreCase = true)
                val accent = if (voice.gender == "male") PipelineCyan else StudioAmber

                Surface(
                    modifier = Modifier
                        .width(210.dp)
                        .clip(MaterialTheme.shapes.small)
                        .clickable { onVoiceChange(voice.id) }
                        .testTag("voice_option_${voice.id.lowercase()}"),
                    shape = MaterialTheme.shapes.small,
                    color = if (isSelected) accent.copy(alpha = 0.16f) else MaterialTheme.colorScheme.surfaceVariant.copy(alpha = 0.55f),
                    border = BorderStroke(
                        width = if (isSelected || isPlaying) 1.5.dp else 1.dp,
                        color = when {
                            isPlaying -> StudioEmerald
                            isSelected -> accent
                            else -> MaterialTheme.colorScheme.outline.copy(alpha = 0.6f)
                        }
                    )
                ) {
                    Row(
                        modifier = Modifier
                            .fillMaxWidth()
                            .padding(horizontal = 10.dp, vertical = 10.dp),
                        verticalAlignment = Alignment.CenterVertically
                    ) {
                        Column(
                            modifier = Modifier.weight(1f),
                            verticalArrangement = Arrangement.spacedBy(2.dp)
                        ) {
                            Row(
                                verticalAlignment = Alignment.CenterVertically,
                                horizontalArrangement = Arrangement.spacedBy(5.dp)
                            ) {
                                Text(
                                    text = voice.displayName,
                                    style = MaterialTheme.typography.titleSmall,
                                    fontWeight = FontWeight.Bold,
                                    color = MaterialTheme.colorScheme.onSurface,
                                    maxLines = 1,
                                    overflow = TextOverflow.Ellipsis
                                )
                                if (isSelected) {
                                    Icon(
                                        imageVector = Icons.Rounded.CheckCircle,
                                        contentDescription = "Selected voice",
                                        tint = accent,
                                        modifier = Modifier.size(15.dp)
                                    )
                                }
                            }
                            Surface(
                                color = accent.copy(alpha = 0.2f),
                                shape = RoundedCornerShape(999.dp)
                            ) {
                                Text(
                                    text = voice.badge,
                                    style = MaterialTheme.typography.labelSmall,
                                    color = accent,
                                    modifier = Modifier.padding(horizontal = 6.dp, vertical = 1.dp)
                                )
                            }
                            Text(
                                text = voice.tone,
                                style = MaterialTheme.typography.bodySmall,
                                color = MaterialTheme.colorScheme.onSurfaceVariant,
                                maxLines = 1,
                                overflow = TextOverflow.Ellipsis
                            )
                        }

                        if (onPreviewVoice != null) {
                            Spacer(modifier = Modifier.width(6.dp))
                            FilledTonalIconButton(
                                onClick = {
                                    if (isPlaying) onStopPreview?.invoke() else onPreviewVoice(voice.id)
                                },
                                enabled = !isPreviewing,
                                colors = IconButtonDefaults.filledTonalIconButtonColors(
                                    containerColor = if (isPlaying) SignalCrimson.copy(alpha = 0.2f) else accent.copy(alpha = 0.16f),
                                    contentColor = if (isPlaying) SignalCrimson else accent
                                ),
                                modifier = Modifier
                                    .size(48.dp)
                                    .testTag("inline_voice_preview_${voice.id.lowercase()}")
                            ) {
                                if (isPreviewing) {
                                    CircularProgressIndicator(
                                        modifier = Modifier.size(18.dp),
                                        strokeWidth = 2.dp,
                                        color = accent
                                    )
                                } else {
                                    Icon(
                                        imageVector = if (isPlaying) Icons.Rounded.Stop else Icons.Rounded.PlayArrow,
                                        contentDescription = if (isPlaying) "Stop preview" else "Preview ${voice.displayName}"
                                    )
                                }
                            }
                        }
                    }
                }
            }
        }

        if (onOpenFullVoiceStudio != null) {
            OutlinedButton(
                onClick = onOpenFullVoiceStudio,
                modifier = Modifier
                    .fillMaxWidth()
                    .height(48.dp)
                    .testTag("open_full_voice_studio_button")
            ) {
                Icon(Icons.Rounded.GraphicEq, contentDescription = null, modifier = Modifier.size(18.dp))
                Spacer(modifier = Modifier.width(8.dp))
                Text("Browse & Audition All ${voices.size} Voices in Voice Studio")
            }
        }

        // Narration Pace / Speed
        Text("Voice Speed", style = MaterialTheme.typography.labelLarge)
        FlowRow(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
            listOf(0.9 to "0.9x Calm", 1.0 to "1.0x Natural", 1.12 to "1.12x Fast", 1.25 to "1.25x Viral").forEach { (spd, label) ->
                FilterChip(
                    selected = kotlin.math.abs(voiceSpeed - spd) < 0.04,
                    onClick = { onSpeedChange(spd) },
                    label = { Text(label) }
                )
            }
        }

        if (onVoiceMoodChange != null) {
            Text("Voice Emotion & Mood", style = MaterialTheme.typography.labelLarge)
            FlowRow(
                horizontalArrangement = Arrangement.spacedBy(8.dp),
                verticalArrangement = Arrangement.spacedBy(4.dp)
            ) {
                VOICE_MOOD_OPTIONS.forEach { (moodId, label) ->
                    FilterChip(
                        selected = voiceMood == moodId,
                        onClick = { onVoiceMoodChange(moodId) },
                        label = { Text(label) },
                        modifier = Modifier.testTag("voice_mood_$moodId")
                    )
                }
            }
        }

        if (onVoiceFxChange != null) {
            Text("Studio Voice FX (Mastering & Reverb)", style = MaterialTheme.typography.labelLarge)
            FlowRow(
                horizontalArrangement = Arrangement.spacedBy(8.dp),
                verticalArrangement = Arrangement.spacedBy(4.dp)
            ) {
                VOICE_FX_OPTIONS.forEach { (fxId, label) ->
                    FilterChip(
                        selected = voiceFx == fxId,
                        onClick = { onVoiceFxChange(fxId) },
                        label = { Text(label) },
                        modifier = Modifier.testTag("voice_fx_$fxId")
                    )
                }
            }
            Text(
                text = "Pure Voice Mode: Only your main spoken script is voiced — stage directions, speaker notes, and bracket tags are removed automatically so no extra English words are spoken.",
                style = MaterialTheme.typography.bodySmall,
                color = MaterialTheme.colorScheme.onSurfaceVariant
            )
        }
    }
}

@OptIn(ExperimentalLayoutApi::class)
@Composable
fun SubtitleStyleSelectorSection(
    enabled: Boolean,
    selectedPreset: String,
    selectedPosition: String,
    onEnabledChange: (Boolean) -> Unit,
    onPresetChange: (String) -> Unit,
    onPositionChange: (String) -> Unit,
    selectedFont: String = "auto",
    selectedScriptMode: String = "original",
    keywordEmphasis: Boolean = true,
    onFontChange: (String) -> Unit = {},
    onScriptModeChange: (String) -> Unit = {},
    onKeywordEmphasisChange: (Boolean) -> Unit = {},
    voiceCast: VoiceCastConfigDto? = null,
    modifier: Modifier = Modifier
) {
    Column(
        modifier = modifier.fillMaxWidth(),
        verticalArrangement = Arrangement.spacedBy(10.dp)
    ) {
        Row(
            modifier = Modifier.fillMaxWidth(),
            horizontalArrangement = Arrangement.SpaceBetween,
            verticalAlignment = Alignment.CenterVertically
        ) {
            Row(verticalAlignment = Alignment.CenterVertically, modifier = Modifier.weight(1f)) {
                Icon(
                    imageVector = Icons.Rounded.Subtitles,
                    contentDescription = null,
                    tint = StudioAmber,
                    modifier = Modifier.size(20.dp)
                )
                Spacer(modifier = Modifier.width(8.dp))
                Column {
                    Text("Viral Subtitles Studio 2.0", style = MaterialTheme.typography.titleMedium)
                    Text(
                        text = "Spring-pop animations, CapCut pill-box, Hinglish captions & power-word highlights",
                        style = MaterialTheme.typography.bodySmall,
                        color = MaterialTheme.colorScheme.onSurfaceVariant
                    )
                }
            }
            Switch(
                checked = enabled,
                onCheckedChange = onEnabledChange,
                modifier = Modifier.testTag("subtitles_enabled_switch")
            )
        }

        if (enabled) {
            LiveSubtitlePreviewStage(
                selectedPreset = selectedPreset,
                selectedPosition = selectedPosition,
                selectedFont = selectedFont,
                selectedScriptMode = selectedScriptMode,
                keywordEmphasis = keywordEmphasis,
                voiceCast = voiceCast
            )

            Column(verticalArrangement = Arrangement.spacedBy(8.dp)) {
                STUDIO_SUBTITLE_PRESETS.forEach { preset ->
                    val isSelected = selectedPreset.equals(preset.id, ignoreCase = true)
                    val accentBorder = if (preset.id == "capcut_pill") preset.backgroundColor else preset.highlightColor
                    Card(
                        modifier = Modifier
                            .fillMaxWidth()
                            .clickable { onPresetChange(preset.id) }
                            .testTag("subtitle_preset_${preset.id}"),
                        shape = MaterialTheme.shapes.small,
                        colors = CardDefaults.cardColors(
                            containerColor = if (isSelected)
                                accentBorder.copy(alpha = 0.14f)
                            else
                                MaterialTheme.colorScheme.surfaceVariant.copy(alpha = 0.45f)
                        ),
                        border = BorderStroke(
                            width = if (isSelected) 1.5.dp else 1.dp,
                            color = if (isSelected) accentBorder else MaterialTheme.colorScheme.outline.copy(alpha = 0.55f)
                        )
                    ) {
                        Row(
                            modifier = Modifier
                                .fillMaxWidth()
                                .padding(horizontal = 12.dp, vertical = 10.dp),
                            horizontalArrangement = Arrangement.SpaceBetween,
                            verticalAlignment = Alignment.CenterVertically
                        ) {
                            Column(modifier = Modifier.weight(1f)) {
                                Row(verticalAlignment = Alignment.CenterVertically) {
                                    Text(
                                        text = preset.name,
                                        style = MaterialTheme.typography.titleSmall,
                                        fontWeight = FontWeight.Bold
                                    )
                                    if (isSelected) {
                                        Spacer(modifier = Modifier.width(6.dp))
                                        Icon(
                                            imageVector = Icons.Rounded.CheckCircle,
                                            contentDescription = "Selected subtitle preset",
                                            tint = accentBorder,
                                            modifier = Modifier.size(16.dp)
                                        )
                                    }
                                }
                                Text(
                                    text = preset.tagline,
                                    style = MaterialTheme.typography.bodySmall,
                                    color = MaterialTheme.colorScheme.onSurfaceVariant
                                )
                            }

                            Spacer(modifier = Modifier.width(8.dp))

                            // Live Styled Mini Caption Preview
                            Box(
                                modifier = Modifier
                                    .clip(RoundedCornerShape(8.dp))
                                    .background(preset.backgroundColor)
                                    .padding(horizontal = 10.dp, vertical = 6.dp),
                                contentAlignment = Alignment.Center
                            ) {
                                Text(
                                    text = buildAnnotatedString {
                                        withStyle(SpanStyle(color = preset.baseColor, fontWeight = FontWeight.ExtraBold)) {
                                            append(preset.previewPrefix)
                                        }
                                        withStyle(SpanStyle(color = preset.highlightColor, fontWeight = FontWeight.Black)) {
                                            append(preset.previewHighlight)
                                        }
                                        withStyle(SpanStyle(color = preset.baseColor, fontWeight = FontWeight.ExtraBold)) {
                                            append(preset.previewSuffix)
                                        }
                                    },
                                    fontSize = 11.sp,
                                    maxLines = 1
                                )
                            }
                        }
                    }
                }
            }

            Text("Caption Language Script (Hindi Audio -> Hinglish Option)", style = MaterialTheme.typography.labelLarge)
            FlowRow(horizontalArrangement = Arrangement.spacedBy(8.dp), verticalArrangement = Arrangement.spacedBy(6.dp)) {
                listOf(
                    "original" to "Original Script (हिन्दी / EN)",
                    "hinglish" to "Roman Hinglish (Aaj hum...)"
                ).forEach { (mode, label) ->
                    FilterChip(
                        selected = selectedScriptMode == mode,
                        onClick = { onScriptModeChange(mode) },
                        label = { Text(label) },
                        modifier = Modifier.testTag("subtitle_script_mode_$mode")
                    )
                }
            }

            Text("Caption Font Style", style = MaterialTheme.typography.labelLarge)
            FlowRow(horizontalArrangement = Arrangement.spacedBy(8.dp), verticalArrangement = Arrangement.spacedBy(6.dp)) {
                listOf(
                    "auto" to "Auto Match",
                    "bold_impact" to "Bold Impact",
                    "rounded_viral" to "Rounded Viral (Hindi+EN)",
                    "clean_modern" to "Clean Modern",
                    "cinematic_serif" to "Cinematic Serif"
                ).forEach { (fontId, label) ->
                    FilterChip(
                        selected = selectedFont == fontId,
                        onClick = { onFontChange(fontId) },
                        label = { Text(label) },
                        modifier = Modifier.testTag("subtitle_font_$fontId")
                    )
                }
            }

            Text("Caption Position", style = MaterialTheme.typography.labelLarge)
            FlowRow(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                listOf(
                    "bottom_safe" to "Bottom Safe",
                    "center" to "Center Viral",
                    "top_safe" to "Top Safe"
                ).forEach { (pos, label) ->
                    FilterChip(
                        selected = selectedPosition == pos,
                        onClick = { onPositionChange(pos) },
                        label = { Text(label) },
                        modifier = Modifier.testTag("subtitle_pos_$pos")
                    )
                }
            }

            Row(
                modifier = Modifier.fillMaxWidth(),
                horizontalArrangement = Arrangement.SpaceBetween,
                verticalAlignment = Alignment.CenterVertically
            ) {
                Column(modifier = Modifier.weight(1f)) {
                    Text("Smart Power-Word Highlight", style = MaterialTheme.typography.titleSmall)
                    Text(
                        text = "Auto-pops numbers (100%, ₹50) & viral hook words in bold crimson",
                        style = MaterialTheme.typography.bodySmall,
                        color = MaterialTheme.colorScheme.onSurfaceVariant
                    )
                }
                Switch(
                    checked = keywordEmphasis,
                    onCheckedChange = onKeywordEmphasisChange,
                    modifier = Modifier.testTag("subtitle_keyword_emphasis_switch")
                )
            }
        }
    }
}

@OptIn(ExperimentalLayoutApi::class)
@Composable
fun VisualPrecisionControlsSection(
    visualMode: String,
    visualArtStyle: String,
    visionVerify: Boolean,
    onVisualModeChange: (String) -> Unit,
    onVisualArtStyleChange: (String) -> Unit,
    onVisionVerifyChange: (Boolean) -> Unit,
    modifier: Modifier = Modifier
) {
    Column(
        modifier = modifier.fillMaxWidth(),
        verticalArrangement = Arrangement.spacedBy(10.dp)
    ) {
        Row(verticalAlignment = Alignment.CenterVertically) {
            Icon(
                imageVector = Icons.Rounded.AutoAwesome,
                contentDescription = null,
                tint = PipelineCyan,
                modifier = Modifier.size(20.dp)
            )
            Spacer(modifier = Modifier.width(8.dp))
            Column {
                Text("AI Visual Precision & Scene Art Lock", style = MaterialTheme.typography.titleMedium)
                Text(
                    text = "Gemini Vision frame checks + custom Gemini AI scene artwork for exact script match",
                    style = MaterialTheme.typography.bodySmall,
                    color = MaterialTheme.colorScheme.onSurfaceVariant
                )
            }
        }

        Text("Scene Visual Engine", style = MaterialTheme.typography.labelLarge)
        FlowRow(
            horizontalArrangement = Arrangement.spacedBy(8.dp),
            verticalArrangement = Arrangement.spacedBy(6.dp)
        ) {
            listOf(
                "auto_hybrid" to "Hybrid (Stock + AI Rescue)",
                "ai_images" to "Gemini AI Art (Every Scene)",
                "stock_only" to "Stock Clips Only"
            ).forEach { (id, label) ->
                FilterChip(
                    selected = visualMode == id,
                    onClick = { onVisualModeChange(id) },
                    label = { Text(label) },
                    modifier = Modifier.testTag("visual_mode_$id")
                )
            }
        }

        Text("Art Style Consistency Lock", style = MaterialTheme.typography.labelLarge)
        FlowRow(
            horizontalArrangement = Arrangement.spacedBy(8.dp),
            verticalArrangement = Arrangement.spacedBy(6.dp)
        ) {
            listOf(
                "auto" to "Auto by Niche",
                "cinematic_realistic" to "8K Cinematic",
                "3d_pixar" to "3D Pixar",
                "anime_studio" to "Anime Film",
                "dark_horror" to "Dark Horror",
                "vintage_documentary" to "Documentary",
                "spiritual_divine" to "Spiritual Divine"
            ).forEach { (id, label) ->
                FilterChip(
                    selected = visualArtStyle == id,
                    onClick = { onVisualArtStyleChange(id) },
                    label = { Text(label) },
                    modifier = Modifier.testTag("visual_art_style_$id")
                )
            }
        }

        Row(
            modifier = Modifier.fillMaxWidth(),
            horizontalArrangement = Arrangement.SpaceBetween,
            verticalAlignment = Alignment.CenterVertically
        ) {
            Column(modifier = Modifier.weight(1f)) {
                Text("Gemini Vision Frame Check", style = MaterialTheme.typography.titleSmall)
                Text(
                    text = "Visually inspects stock thumbnails against spoken lines to reject off-topic clips",
                    style = MaterialTheme.typography.bodySmall,
                    color = MaterialTheme.colorScheme.onSurfaceVariant
                )
            }
            Switch(
                checked = visionVerify,
                onCheckedChange = onVisionVerifyChange,
                modifier = Modifier.testTag("vision_verify_switch")
            )
        }
    }
}

@OptIn(ExperimentalLayoutApi::class)
@Composable
fun MediaSourceAndLinksSection(
    mediaSourceMode: String,
    customLinksText: String,
    onModeChange: (String) -> Unit,
    onCustomLinksChange: (String) -> Unit,
    modifier: Modifier = Modifier
) {
    val parsedLinks = remember(customLinksText) { parseCustomMediaLinks(customLinksText) }

    Column(
        modifier = modifier.fillMaxWidth(),
        verticalArrangement = Arrangement.spacedBy(10.dp)
    ) {
        Row(verticalAlignment = Alignment.CenterVertically) {
            Icon(
                imageVector = Icons.Rounded.Public,
                contentDescription = null,
                tint = StudioEmerald,
                modifier = Modifier.size(20.dp)
            )
            Spacer(modifier = Modifier.width(8.dp))
            Column {
                Text("Visual Media Sources & Open-Source Links", style = MaterialTheme.typography.titleMedium)
                Text(
                    text = "Works even without Pexels/Pixabay keys — built-in Lexica AI, Civitai, Openverse, AI Horde, Wikimedia & NASA",
                    style = MaterialTheme.typography.bodySmall,
                    color = MaterialTheme.colorScheme.onSurfaceVariant
                )
            }
        }

        FlowRow(
            horizontalArrangement = Arrangement.spacedBy(8.dp),
            verticalArrangement = Arrangement.spacedBy(6.dp)
        ) {
            listOf(
                "all" to "All (APIs + Open-Source)",
                "open_source_only" to "Open-Source Only (Free)",
                "api_only" to "Stock APIs Only"
            ).forEach { (id, label) ->
                FilterChip(
                    selected = mediaSourceMode == id,
                    onClick = { onModeChange(id) },
                    label = { Text(label) },
                    modifier = Modifier.testTag("media_source_mode_$id")
                )
            }
        }

        OutlinedTextField(
            value = customLinksText,
            onValueChange = onCustomLinksChange,
            label = { Text("Optional Open-Source Media Links (1 HTTPS URL per line)") },
            placeholder = {
                Text("https://commons.wikimedia.org/wiki/File:...\nhttps://archive.org/details/...\nhttps://images.unsplash.com/...")
            },
            leadingIcon = {
                Icon(Icons.Rounded.Link, contentDescription = null)
            },
            minLines = 2,
            maxLines = 5,
            modifier = Modifier
                .fillMaxWidth()
                .testTag("custom_media_links_input")
        )

        Text(
            text = if (parsedLinks.isNotEmpty())
                "${parsedLinks.size} HTTPS media link(s) ready — mapped sequentially to scenes for exact voiceover match"
            else
                "Paste Wikimedia Commons, Internet Archive, NASA, Openverse, or direct HTTPS MP4/JPG/PNG links (optional).",
            style = MaterialTheme.typography.labelSmall,
            color = if (parsedLinks.isNotEmpty()) StudioEmerald else MaterialTheme.colorScheme.onSurfaceVariant
        )
    }
}

@OptIn(ExperimentalLayoutApi::class)
@Composable
fun ViralProductionControlsSection(
    editingPace: String,
    bgmMood: String,
    sfxEnabled: Boolean,
    colorGrade: String,
    whisperSync: Boolean,
    hookBannerEnabled: Boolean,
    onEditingPaceChange: (String) -> Unit,
    onBgmMoodChange: (String) -> Unit,
    onSfxEnabledChange: (Boolean) -> Unit,
    onColorGradeChange: (String) -> Unit,
    onWhisperSyncChange: (Boolean) -> Unit,
    onHookBannerEnabledChange: (Boolean) -> Unit,
    showHookStyleSelector: Boolean = false,
    hookStyle: String = "viral_retention",
    onHookStyleChange: ((String) -> Unit)? = null,
    customBgmTracks: List<CustomBgmTrackDto> = emptyList(),
    selectedCustomBgmTrackId: String? = null,
    isUploadingBgm: Boolean = false,
    onSelectCustomBgmTrack: ((String?) -> Unit)? = null,
    onUploadCustomBgm: ((name: String, audioBase64: String, mimeType: String, fileName: String) -> Unit)? = null,
    onDeleteCustomBgm: ((String) -> Unit)? = null,
    onCustomBgmError: ((String) -> Unit)? = null,
    modifier: Modifier = Modifier
) {
    Column(
        modifier = modifier.fillMaxWidth(),
        verticalArrangement = Arrangement.spacedBy(12.dp)
    ) {
        Row(verticalAlignment = Alignment.CenterVertically) {
            Icon(
                imageVector = Icons.Rounded.AutoAwesome,
                contentDescription = null,
                tint = SignalCrimson,
                modifier = Modifier.size(20.dp)
            )
            Spacer(modifier = Modifier.width(8.dp))
            Column {
                Text("Viral Editing, Sound & Color Studio", style = MaterialTheme.typography.titleMedium)
                Text(
                    text = "Fast dynamic cuts, auto-ducked BGM, SFX hits, color grading & Whisper word sync",
                    style = MaterialTheme.typography.bodySmall,
                    color = MaterialTheme.colorScheme.onSurfaceVariant
                )
            }
        }

        // Editing Pace
        Row(verticalAlignment = Alignment.CenterVertically) {
            Icon(Icons.Rounded.Speed, contentDescription = null, tint = PipelineCyan, modifier = Modifier.size(16.dp))
            Spacer(modifier = Modifier.width(6.dp))
            Text("Editing Pace & Motion", style = MaterialTheme.typography.labelLarge)
        }
        FlowRow(
            horizontalArrangement = Arrangement.spacedBy(8.dp),
            verticalArrangement = Arrangement.spacedBy(6.dp)
        ) {
            listOf(
                "viral_fast" to "Viral Fast Cuts (2.4s)",
                "balanced" to "Balanced (3.4s)",
                "cinematic" to "Cinematic (4.8s)"
            ).forEach { (id, label) ->
                FilterChip(
                    selected = editingPace == id,
                    onClick = { onEditingPaceChange(id) },
                    label = { Text(label) },
                    modifier = Modifier.testTag("viral_pace_$id")
                )
            }
        }

        // Background Music Mood
        Row(verticalAlignment = Alignment.CenterVertically) {
            Icon(Icons.Rounded.MusicNote, contentDescription = null, tint = StudioEmerald, modifier = Modifier.size(16.dp))
            Spacer(modifier = Modifier.width(6.dp))
            Text("Background Music (Auto-Ducked)", style = MaterialTheme.typography.labelLarge)
        }
        FlowRow(
            horizontalArrangement = Arrangement.spacedBy(8.dp),
            verticalArrangement = Arrangement.spacedBy(6.dp)
        ) {
            listOf(
                "auto" to "Auto Mood",
                "cinematic" to "Cinematic",
                "mystery" to "Mystery",
                "motivational" to "Motivational",
                "tech" to "Tech",
                "dark_phonk" to "Dark",
                "none" to "Off"
            ).forEach { (id, label) ->
                FilterChip(
                    selected = bgmMood == id && selectedCustomBgmTrackId.isNullOrBlank(),
                    onClick = {
                        onSelectCustomBgmTrack?.invoke(null)
                        onBgmMoodChange(id)
                    },
                    label = { Text(label) },
                    modifier = Modifier.testTag("viral_bgm_$id")
                )
            }
        }

        if (onSelectCustomBgmTrack != null && onUploadCustomBgm != null && onDeleteCustomBgm != null) {
            CustomBgmLibraryCard(
                tracks = customBgmTracks,
                selectedTrackId = selectedCustomBgmTrackId,
                isUploading = isUploadingBgm,
                onSelectTrack = onSelectCustomBgmTrack,
                onUploadTrack = onUploadCustomBgm,
                onDeleteTrack = onDeleteCustomBgm,
                onError = { msg -> onCustomBgmError?.invoke(msg) }
            )
        }

        // Color Grading Preset
        Row(verticalAlignment = Alignment.CenterVertically) {
            Icon(Icons.Rounded.Palette, contentDescription = null, tint = StudioAmber, modifier = Modifier.size(16.dp))
            Spacer(modifier = Modifier.width(6.dp))
            Text("Color Grading", style = MaterialTheme.typography.labelLarge)
        }
        FlowRow(
            horizontalArrangement = Arrangement.spacedBy(8.dp),
            verticalArrangement = Arrangement.spacedBy(6.dp)
        ) {
            listOf(
                "vibrant" to "Vibrant",
                "teal_orange" to "Teal & Orange",
                "dark_moody" to "Dark Moody",
                "clean" to "Clean"
            ).forEach { (id, label) ->
                FilterChip(
                    selected = colorGrade == id,
                    onClick = { onColorGradeChange(id) },
                    label = { Text(label) },
                    modifier = Modifier.testTag("viral_color_$id")
                )
            }
        }

        if (showHookStyleSelector && onHookStyleChange != null) {
            Text("Script Narrative Formula", style = MaterialTheme.typography.labelLarge)
            FlowRow(
                horizontalArrangement = Arrangement.spacedBy(8.dp),
                verticalArrangement = Arrangement.spacedBy(6.dp)
            ) {
                listOf(
                    "story_arc" to "True Story / History (Recommended)",
                    "viral_retention" to "Fast Viral Hook",
                    "standard" to "Standard"
                ).forEach { (id, label) ->
                    FilterChip(
                        selected = hookStyle == id,
                        onClick = { onHookStyleChange(id) },
                        label = { Text(label) },
                        modifier = Modifier.testTag("viral_hook_style_$id")
                    )
                }
            }
            Text(
                text = if (hookStyle == "story_arc")
                    "Chronological flow: Hook -> Exact Year & Place -> Incident -> Struggle -> Exact Outcome -> Moral & Question"
                else
                    "High-pace retention hook while keeping facts and story outcome complete",
                style = MaterialTheme.typography.bodySmall,
                color = MaterialTheme.colorScheme.onSurfaceVariant
            )
        }

        // Sound Effects Toggle
        Row(
            modifier = Modifier
                .fillMaxWidth()
                .heightIn(min = 48.dp),
            horizontalArrangement = Arrangement.SpaceBetween,
            verticalAlignment = Alignment.CenterVertically
        ) {
            Column(modifier = Modifier.weight(1f).padding(end = 8.dp)) {
                Text("Transition SFX (Whoosh & Boom)", style = MaterialTheme.typography.titleSmall)
                Text(
                    text = "Adds hook sub-impact drop and crisp scene cut whooshes",
                    style = MaterialTheme.typography.bodySmall,
                    color = MaterialTheme.colorScheme.onSurfaceVariant
                )
            }
            Switch(
                checked = sfxEnabled,
                onCheckedChange = onSfxEnabledChange,
                modifier = Modifier.testTag("viral_sfx_switch")
            )
        }

        // Whisper Word Sync + Dead-Air Removal Toggle
        Row(
            modifier = Modifier
                .fillMaxWidth()
                .heightIn(min = 48.dp),
            horizontalArrangement = Arrangement.SpaceBetween,
            verticalAlignment = Alignment.CenterVertically
        ) {
            Column(modifier = Modifier.weight(1f).padding(end = 8.dp)) {
                Text("Whisper Word Sync & Dead-Air Cut", style = MaterialTheme.typography.titleSmall)
                Text(
                    text = "Trims silent pauses and locks word pops to exact voice timing",
                    style = MaterialTheme.typography.bodySmall,
                    color = MaterialTheme.colorScheme.onSurfaceVariant
                )
            }
            Switch(
                checked = whisperSync,
                onCheckedChange = onWhisperSyncChange,
                modifier = Modifier.testTag("viral_whisper_sync_switch")
            )
        }

        // 0-3s Top Hook Banner Toggle
        Row(
            modifier = Modifier
                .fillMaxWidth()
                .heightIn(min = 48.dp),
            horizontalArrangement = Arrangement.SpaceBetween,
            verticalAlignment = Alignment.CenterVertically
        ) {
            Column(modifier = Modifier.weight(1f).padding(end = 8.dp)) {
                Text("0-3s Top Hook Banner", style = MaterialTheme.typography.titleSmall)
                Text(
                    text = "Shows bold scroll-stopping headline overlay in the first 3 seconds",
                    style = MaterialTheme.typography.bodySmall,
                    color = MaterialTheme.colorScheme.onSurfaceVariant
                )
            }
            Switch(
                checked = hookBannerEnabled,
                onCheckedChange = onHookBannerEnabledChange,
                modifier = Modifier.testTag("viral_hook_banner_switch")
            )
        }
    }
}

fun parseCustomMediaLinks(raw: String): List<String> =
    raw.lines()
        .map { it.trim() }
        .filter { it.startsWith("https://", ignoreCase = true) }
        .distinct()
        .take(15)

private val mp4DownloadClient: OkHttpClient by lazy {
    OkHttpClient.Builder()
        .connectTimeout(35, TimeUnit.SECONDS)
        .readTimeout(300, TimeUnit.SECONDS)
        .writeTimeout(60, TimeUnit.SECONDS)
        .followRedirects(true)
        .followSslRedirects(true)
        .retryOnConnectionFailure(true)
        .build()
}

private fun sanitizeDownloadFileName(title: String): String {
    val safeTitle = title
        .replace(Regex("[^a-zA-Z0-9 _-]"), "")
        .trim()
        .replace(Regex("\\s+"), "_")
        .take(44)
        .ifBlank { "Yashora_Video" }
    return "${safeTitle}_${System.currentTimeMillis() % 10000}.mp4"
}

/**
 * Reliable, Play-Policy-compliant MP4 download directly into Phone Gallery (Movies/AutoTube Studio)
 * with automatic fallback to Downloads folder and authenticated cloud stream fallback if a signed
 * storage URL expired or was blocked by mobile carrier/firewall. Never reports false success.
 */
suspend fun downloadVideoToDownloads(
    context: Context,
    videoUrl: String,
    title: String,
    fallbackStreamUrl: String? = null,
    authBearerToken: String? = null,
    onProgress: ((Int) -> Unit)? = null
): Result<String> = withContext(Dispatchers.IO) {
    val candidates = buildList {
        val primary = videoUrl.trim()
        if (primary.startsWith("https://", ignoreCase = true) || primary.startsWith("http://", ignoreCase = true)) {
            add(primary to false)
        }
        val stream = fallbackStreamUrl?.trim()
        if (!stream.isNullOrBlank() &&
            (stream.startsWith("https://", ignoreCase = true) || stream.startsWith("http://", ignoreCase = true)) &&
            stream != primary
        ) {
            add(stream to true)
        }
    }

    if (candidates.isEmpty()) {
        return@withContext Result.failure(
            IllegalArgumentException("Video download link is missing. Tap Refresh or Re-Render Video.")
        )
    }

    val fileName = sanitizeDownloadFileName(title)
    val attemptErrors = mutableListOf<String>()

    for ((candidateUrl, needsAuth) in candidates) {
        val attemptResult = runCatching {
            val reqBuilder = Request.Builder()
                .url(candidateUrl)
                .header("Accept", "video/mp4,application/octet-stream,*/*")
            if (needsAuth && !authBearerToken.isNullOrBlank()) {
                reqBuilder.header("Authorization", "Bearer $authBearerToken")
            }

            mp4DownloadClient.newCall(reqBuilder.build()).execute().use { response ->
                if (!response.isSuccessful) {
                    val hint = when (response.code) {
                        400, 403 -> "Video link expired (HTTP ${response.code})."
                        404 -> "Video file not found on server (HTTP 404). Tap Re-Render Video."
                        else -> "Server returned HTTP ${response.code}."
                    }
                    throw IOException(hint)
                }

                val contentType = response.header("Content-Type")?.lowercase().orEmpty()
                if (contentType.contains("text/html") || contentType.contains("application/json")) {
                    throw IOException("Server returned an error page instead of MP4 video.")
                }

                val body = response.body ?: throw IOException("Empty video response from server.")
                val totalBytes = body.contentLength()
                val savedLocation = saveStreamToDeviceMedia(
                    context = context,
                    fileName = fileName,
                    inputStream = body.byteStream(),
                    totalBytes = totalBytes,
                    onProgress = onProgress
                )
                savedLocation
            }
        }

        if (attemptResult.isSuccess) {
            return@withContext attemptResult
        }
        attemptErrors.add(attemptResult.exceptionOrNull()?.message ?: "Download error")
    }

    Result.failure(
        IOException(
            attemptErrors.firstOrNull()
                ?: "Could not download MP4. Check internet connection, tap Refresh, and retry."
        )
    )
}

private fun saveStreamToDeviceMedia(
    context: Context,
    fileName: String,
    inputStream: java.io.InputStream,
    totalBytes: Long,
    onProgress: ((Int) -> Unit)?
): String {
    fun copyWithProgress(out: java.io.OutputStream): Long {
        val buffer = ByteArray(32 * 1024)
        var bytesCopied = 0L
        var lastPct = -1
        inputStream.use { input ->
            out.use { output ->
                while (true) {
                    val read = input.read(buffer)
                    if (read < 0) break
                    output.write(buffer, 0, read)
                    bytesCopied += read
                    if (totalBytes > 0 && onProgress != null) {
                        val pct = ((bytesCopied * 100L) / totalBytes).toInt().coerceIn(0, 100)
                        if (pct != lastPct) {
                            lastPct = pct
                            onProgress(pct)
                        }
                    }
                }
                output.flush()
            }
        }
        if (bytesCopied < 4096L) {
            throw IOException("Downloaded file is incomplete ($bytesCopied bytes). Please retry.")
        }
        onProgress?.invoke(100)
        return bytesCopied
    }

    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
        val resolver = context.contentResolver

        // Target 1: MediaStore.Video -> Movies/AutoTube Studio (shows immediately in Phone Gallery & Photos!)
        val galleryValues = ContentValues().apply {
            put(MediaStore.Video.Media.DISPLAY_NAME, fileName)
            put(MediaStore.Video.Media.MIME_TYPE, "video/mp4")
            put(MediaStore.Video.Media.RELATIVE_PATH, "${Environment.DIRECTORY_MOVIES}/AutoTube Studio")
            put(MediaStore.Video.Media.IS_PENDING, 1)
        }
        val galleryUri = runCatching {
            resolver.insert(MediaStore.Video.Media.EXTERNAL_CONTENT_URI, galleryValues)
        }.getOrNull()

        if (galleryUri != null) {
            try {
                val out = resolver.openOutputStream(galleryUri)
                    ?: throw IOException("Could not open Gallery video stream.")
                copyWithProgress(out)
                val doneValues = ContentValues().apply {
                    put(MediaStore.Video.Media.IS_PENDING, 0)
                }
                resolver.update(galleryUri, doneValues, null, null)
                return "Gallery (Movies/AutoTube Studio/$fileName)"
            } catch (err: Throwable) {
                runCatching { resolver.delete(galleryUri, null, null) }
                throw err
            }
        }

        // Target 2: MediaStore.Downloads -> Downloads folder
        val dlValues = ContentValues().apply {
            put(MediaStore.Downloads.DISPLAY_NAME, fileName)
            put(MediaStore.Downloads.MIME_TYPE, "video/mp4")
            put(MediaStore.Downloads.RELATIVE_PATH, Environment.DIRECTORY_DOWNLOADS)
            put(MediaStore.Downloads.IS_PENDING, 1)
        }
        val dlUri = resolver.insert(MediaStore.Downloads.EXTERNAL_CONTENT_URI, dlValues)
            ?: throw IOException("Could not create video file in Gallery or Downloads folder.")
        try {
            val out = resolver.openOutputStream(dlUri)
                ?: throw IOException("Could not open Downloads output stream.")
            copyWithProgress(out)
            val doneValues = ContentValues().apply {
                put(MediaStore.Downloads.IS_PENDING, 0)
            }
            resolver.update(dlUri, doneValues, null, null)
            return "Downloads/$fileName"
        } catch (err: Throwable) {
            runCatching { resolver.delete(dlUri, null, null) }
            throw err
        }
    }

    // Android 9 and below (API <= 28): app-scoped external Movies folder (Play Policy compliant, no storage permission)
    val moviesDir = context.getExternalFilesDir(Environment.DIRECTORY_MOVIES)
        ?: context.filesDir
    if (!moviesDir.exists()) moviesDir.mkdirs()
    val outFile = File(moviesDir, fileName)
    try {
        copyWithProgress(FileOutputStream(outFile))
        runCatching {
            MediaScannerConnection.scanFile(context, arrayOf(outFile.absolutePath), arrayOf("video/mp4"), null)
        }
        return "Movies/$fileName"
    } catch (err: Throwable) {
        runCatching { outFile.delete() }
        throw err
    }
}

/**
 * Fallback system DownloadManager enqueue helper with graceful notification/path handling.
 */
fun downloadVideoWithManager(
    context: Context,
    videoUrl: String,
    title: String
): Boolean {
    val cleanUrl = videoUrl.trim()
    val uri = runCatching { Uri.parse(cleanUrl) }.getOrNull() ?: return false
    val scheme = uri.scheme?.lowercase()
    if (scheme != "https" && scheme != "http") return false
    val fileName = sanitizeDownloadFileName(title)
    val dm = runCatching {
        context.getSystemService(Context.DOWNLOAD_SERVICE) as? DownloadManager
    }.getOrNull() ?: return false

    fun buildBaseRequest(visibility: Int): DownloadManager.Request =
        DownloadManager.Request(uri)
            .setTitle(title.ifBlank { "Yashora Video" })
            .setDescription("Downloading MP4 video")
            .setMimeType("video/mp4")
            .setNotificationVisibility(visibility)
            .setAllowedOverMetered(true)
            .setAllowedOverRoaming(true)

    val attempts = listOf(
        {
            buildBaseRequest(DownloadManager.Request.VISIBILITY_VISIBLE_NOTIFY_COMPLETED)
                .setDestinationInExternalPublicDir(Environment.DIRECTORY_DOWNLOADS, fileName)
        },
        {
            buildBaseRequest(DownloadManager.Request.VISIBILITY_VISIBLE)
                .setDestinationInExternalPublicDir(Environment.DIRECTORY_DOWNLOADS, fileName)
        },
        {
            buildBaseRequest(DownloadManager.Request.VISIBILITY_VISIBLE)
                .setDestinationInExternalFilesDir(context, Environment.DIRECTORY_DOWNLOADS, fileName)
        }
    )

    for (attempt in attempts) {
        val enqueued = runCatching { dm.enqueue(attempt()) }.isSuccess
        if (enqueued) return true
    }
    return false
}

fun shareVideoLink(
    context: Context,
    videoUrl: String,
    title: String
): Boolean {
    return runCatching {
        val sendIntent = Intent(Intent.ACTION_SEND).apply {
            type = "text/plain"
            putExtra(Intent.EXTRA_SUBJECT, title)
            putExtra(Intent.EXTRA_TEXT, "$title\n$videoUrl")
            addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
        }
        context.startActivity(Intent.createChooser(sendIntent, "Share Rendered Video").apply {
            addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
        })
        true
    }.getOrDefault(false)
}
