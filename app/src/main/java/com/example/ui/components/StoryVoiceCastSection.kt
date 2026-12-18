package com.example.ui.components

import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.ExperimentalLayoutApi
import androidx.compose.foundation.layout.FlowRow
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.lazy.LazyRow
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.rounded.Add
import androidx.compose.material.icons.rounded.BookmarkAdd
import androidx.compose.material.icons.rounded.Close
import androidx.compose.material.icons.rounded.DeleteOutline
import androidx.compose.material.icons.rounded.Groups
import androidx.compose.material.icons.rounded.Lock
import androidx.compose.material.icons.rounded.PlayArrow
import androidx.compose.material.icons.rounded.Stop
import androidx.compose.material3.AlertDialog
import androidx.compose.material3.Button
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material3.FilledTonalIconButton
import androidx.compose.material3.FilterChip
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedButton
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.Surface
import androidx.compose.material3.Switch
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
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
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import com.example.core.network.SavedVoiceCastPresetDto
import com.example.core.network.VoiceCastConfigDto
import com.example.core.network.VoiceCastMemberDto
import com.example.ui.theme.PipelineCyan
import com.example.ui.theme.SignalCrimson
import com.example.ui.theme.StudioAmber
import com.example.ui.theme.StudioEmerald
import com.squareup.moshi.Moshi
import com.squareup.moshi.Types
import java.util.UUID

private val SPEAKER_ROLE_OPTIONS = listOf(
    "narrator" to "Narrator",
    "male" to "Male",
    "female" to "Female",
    "child" to "Child",
    "elder" to "Elder",
    "villain" to "Villain"
)

private val PAUSE_GAP_OPTIONS = listOf(
    200 to "Snappy",
    320 to "Natural",
    500 to "Dramatic"
)

private val CAST_MEMBER_SPEED_OPTIONS = listOf(
    0.9 to "0.9x",
    1.0 to "1.0x",
    1.15 to "1.15x"
)

private val CAST_MEMBER_MOOD_OPTIONS = listOf(
    "auto" to "Auto",
    "emotional" to "Emotional",
    "suspense" to "Suspense",
    "energetic" to "Energetic",
    "cinematic" to "Cinematic"
)

private val NON_SPEAKER_DIRECTIVES = setOf(
    "scene", "visual", "visual cue", "visual description", "visual prompt",
    "visual instruction", "visual note", "b-roll", "broll", "camera",
    "camera angle", "shot", "footage", "clip", "sfx", "sound", "sound effect",
    "sound cue", "music", "music cue", "bgm", "background", "background music",
    "audio", "audio cue", "audio note", "audio instruction", "transition",
    "overlay", "text on screen", "on screen text", "caption", "subtitle",
    "note", "notes", "direction", "directions", "stage direction",
    "instruction", "instructions", "editing", "edit", "editing note",
    "video", "video instruction", "video note", "video cue", "voice",
    "voice change", "voice switch", "voice note", "voice direction",
    "voice instruction", "voice modulation", "speaker note", "narration note",
    "step", "tip", "tips", "timing", "timestamp", "duration", "keyword",
    "keywords", "prompt", "title", "hook", "cta",
    "निर्देश", "इंस्ट्रक्शन", "दृश्य", "विजुअल", "वीडियो", "कैमरा", "शॉट",
    "आवाज़", "आवाज", "वॉइस", "आवाज़ बदलें", "आवाज बदलें", "संगीत", "म्यूजिक",
    "बैकग्राउंड", "साउंड", "टिप", "सुझाव", "सूचना"
)

private val SPEAKER_LINE_REGEX = Regex(
    """^\s*(?:[-*•]\s*)?(?:\*\*|__)?([^\n:：()\[\]]{1,30}?)(?:\s*\(([^)\n]{1,36})\))?(?:\*\*|__)?\s*[:：]\s*(.+)$"""
)

private val SCRIPT_WORD_SPLIT_REGEX = Regex("""\s+""")

private val voiceCastMoshi by lazy { Moshi.Builder().build() }
private val voiceCastJsonAdapter by lazy { voiceCastMoshi.adapter(VoiceCastConfigDto::class.java) }
private val savedCastPresetsAdapter by lazy {
    voiceCastMoshi.adapter<List<SavedVoiceCastPresetDto>>(
        Types.newParameterizedType(List::class.java, SavedVoiceCastPresetDto::class.java)
    )
}

fun serializeVoiceCastToJson(cast: VoiceCastConfigDto): String =
    runCatching { voiceCastJsonAdapter.toJson(cast) }.getOrDefault("")

fun deserializeVoiceCastFromJson(json: String?): VoiceCastConfigDto? =
    json?.takeIf { it.isNotBlank() }?.let {
        runCatching { voiceCastJsonAdapter.fromJson(it) }.getOrNull()
    }

fun deserializeSavedVoiceCastPresets(json: String?): List<SavedVoiceCastPresetDto> =
    json?.takeIf { it.isNotBlank() }?.let {
        runCatching { savedCastPresetsAdapter.fromJson(it) }.getOrNull()
    }.orEmpty()

fun serializeSavedVoiceCastPresets(presets: List<SavedVoiceCastPresetDto>): String =
    runCatching { savedCastPresetsAdapter.toJson(presets.take(12)) }.getOrDefault("[]")

fun voiceCastToWireMap(cast: VoiceCastConfigDto): Map<String, Any> = mapOf(
    "enabled" to cast.enabled,
    "pauseBetweenSpeakersMs" to cast.pauseBetweenSpeakersMs,
    "colorCodeSubtitles" to cast.colorCodeSubtitles,
    "members" to cast.members.map { m ->
        buildMap<String, Any> {
            put("speaker", m.speaker)
            put("voiceId", m.voiceId)
            put("roleType", m.roleType)
            put("mood", m.mood)
            put("speed", m.speed)
            m.subtitleColor?.let { put("subtitleColor", it) }
            m.aliases?.takeIf { it.isNotEmpty() }?.let { put("aliases", it) }
        }
    }
)

fun parseVoiceCastFromWireMap(raw: Any?): VoiceCastConfigDto? {
    val map = raw as? Map<*, *> ?: return null
    val enabled = map["enabled"] as? Boolean ?: false
    val pauseMs = (map["pauseBetweenSpeakersMs"] as? Number)?.toInt() ?: 320
    val colorCode = map["colorCodeSubtitles"] as? Boolean ?: false
    val rawMembers = (map["members"] as? List<*>) ?: return null
    val members = rawMembers.mapNotNull { item ->
        val mm = item as? Map<*, *> ?: return@mapNotNull null
        val speaker = mm["speaker"]?.toString()?.trim()?.takeIf { it.isNotBlank() } ?: return@mapNotNull null
        VoiceCastMemberDto(
            speaker = speaker,
            aliases = (mm["aliases"] as? List<*>)?.mapNotNull { it?.toString() }?.takeIf { it.isNotEmpty() },
            voiceId = mm["voiceId"]?.toString()?.ifBlank { "Charon" } ?: "Charon",
            roleType = mm["roleType"]?.toString()?.ifBlank { "narrator" } ?: "narrator",
            mood = mm["mood"]?.toString()?.ifBlank { "auto" } ?: "auto",
            speed = (mm["speed"] as? Number)?.toDouble() ?: 1.0,
            subtitleColor = mm["subtitleColor"]?.toString()
        )
    }
    if (members.isEmpty()) return null
    return VoiceCastConfigDto(
        enabled = enabled,
        pauseBetweenSpeakersMs = pauseMs,
        colorCodeSubtitles = colorCode,
        members = members
    )
}

/**
 * Counts purely spoken words across both single-voice and multi-speaker scripts,
 * ignoring <<<VIDEO_VISUAL_INSTRUCTIONS>>> blocks, stage [cues], and Speaker: prefixes.
 */
fun countSpokenScriptWords(rawScript: String): Int {
    if (rawScript.isBlank()) return 0
    val withoutVisualBlocks = rawScript
        .replace("\r\n", "\n")
        .replace(Regex("""<<<\s*VIDEO_VISUAL_INSTRUCTIONS_START\s*>>>[\s\S]*?(?:<<<\s*VIDEO_VISUAL_INSTRUCTIONS_END\s*>>>|(?=<<<\s*VOICEOVER_SCRIPT_START\s*>>>)|$)""", RegexOption.IGNORE_CASE), "\n")
        .replace(Regex("""<<<\s*(?:VOICEOVER_SCRIPT|VIDEO_VISUAL_INSTRUCTIONS)_(?:START|END)\s*>>>""", RegexOption.IGNORE_CASE), "\n")
        .replace(Regex("""\[[^\]\n]{1,200}\]"""), " ")

    var words = 0
    for (rawLine in withoutVisualBlocks.lineSequence()) {
        var line = rawLine.trim()
        if (line.isBlank()) continue
        val match = SPEAKER_LINE_REGEX.matchEntire(line)
        if (match != null) {
            val label = match.groupValues[1].trim().lowercase()
            if (NON_SPEAKER_DIRECTIVES.contains(label) ||
                Regex("""^(?:scene|step|part|shot|दृश्य|स्टेप)\s*\d+$""").matches(label) ||
                Regex("""^(?:visual|video|voice\s*(?:change|switch|note|direction|instruction|modulation)|instruction|editing|edit|camera|bgm|audio|sound|निर्देश|इंस्ट्रक्शन|वीडियो|दृश्य|आवा[जज़]\s*बदल).*""").matches(label)
            ) {
                continue
            }
            line = match.groupValues[3].trim()
        }
        line = line.replace(Regex("""\([^)\n]{1,120}\)"""), " ").trim()
        if (line.isNotBlank()) {
            words += line.split(SCRIPT_WORD_SPLIT_REGEX).count { it.isNotBlank() }
        }
    }
    return words
}

/**
 * Detects unique character speaker labels (e.g. Narrator, Husband, Wife, Child) in a pasted
 * script so the UI can offer 1-tap Multi-Speaker Story Cast activation.
 */
fun detectDialogueSpeakersInScript(rawScript: String): List<String> {
    if (rawScript.isBlank()) return emptyList()
    val speakers = linkedMapOf<String, String>()
    for (rawLine in rawScript.replace("\r\n", "\n").lineSequence()) {
        val trimmed = rawLine.trim()
        if (trimmed.isBlank()) continue
        val match = SPEAKER_LINE_REGEX.matchEntire(trimmed) ?: continue
        val rawLabel = match.groupValues[1].trim()
        val lower = rawLabel.lowercase()
        if (rawLabel.length > 28 ||
            NON_SPEAKER_DIRECTIVES.contains(lower) ||
            Regex("""^(?:scene|step|part|shot|दृश्य|स्टेप)\s*\d+$""").matches(lower) ||
            Regex("""^\d{1,2}$""").matches(lower) ||
            Regex("""^(?:visual|video|voice\s*(?:change|switch|note|direction|instruction|modulation)|instruction|editing|edit|camera|bgm|audio|sound|निर्देश|इंस्ट्रक्शन|वीडियो|दृश्य|आवा[जज़]\s*बदल).*""").matches(lower)
        ) {
            continue
        }
        if (!speakers.containsKey(lower)) {
            speakers[lower] = rawLabel
        }
    }
    return if (speakers.size >= 2) speakers.values.take(6).toList() else emptyList()
}

private fun inferRoleForSpeakerLabel(label: String): String {
    val clean = label.trim().lowercase()
        .replace(Regex("""\s+(?:ki\s+a+waz|की\s+आवा[जज़]|voice|speaker)\s*$"""), "")
        .trim()
    return when {
        listOf("narrator", "storyteller", "kathavachak", "कथावाचक", "सूत्रधार", "vo", "host")
            .any { clean.contains(it) } -> "narrator"
        listOf("child", "kid", "baccha", "bacha", "बच्चा", "बच्चे", "बच्ची", "beta", "बेटा", "beti", "बेटी", "boy", "ladka", "ladke", "लड़का", "लड़के", "son", "daughter")
            .any { clean.contains(it) } -> "child"
        listOf("wife", "patni", "पत्नी", "mother", "maa", "माँ", "woman", "female", "lady", "ladies", "लेडीज", "लेडीज़", "mahila", "महिला", "औरत", "ladki", "लड़की", "girl", "didi", "sister")
            .any { clean.contains(it) } -> "female"
        listOf("elder", "grandpa", "grandfather", "dada", "दादा", "grandma", "dadi", "दादी", "baba", "बुजुर्ग", "guru")
            .any { clean.contains(it) } -> "elder"
        listOf("villain", "ghost", "bhoot", "भूत", "monster", "demon", "राक्षस", "killer", "shadow")
            .any { clean.contains(it) } -> "villain"
        else -> "male"
    }
}

fun buildAutoCastFromDetectedSpeakers(speakers: List<String>): VoiceCastConfigDto {
    val cleanSpeakers = speakers.take(6)
    val members = cleanSpeakers.mapIndexed { idx, speaker ->
        val role = inferRoleForSpeakerLabel(speaker)
        val fallbackVoice = when {
            role != "male" -> recommendedVoiceForRole(role)
            idx == 0 -> "Charon"
            else -> "Puck"
        }
        VoiceCastMemberDto(
            speaker = speaker,
            voiceId = fallbackVoice,
            roleType = role,
            mood = if (role == "narrator") "emotional" else "auto",
            speed = if (role == "child") 1.02 else 1.0,
            subtitleColor = defaultSubtitleColorHex(role)
        )
    }
    return VoiceCastConfigDto(
        enabled = true,
        pauseBetweenSpeakersMs = 320,
        colorCodeSubtitles = true,
        members = members
    )
}

fun defaultSubtitleColorHex(roleType: String): String = when (roleType.lowercase()) {
    "male" -> "#38BDF8"
    "female" -> "#FF7AD9"
    "child" -> "#4ADE80"
    "elder" -> "#FBBF24"
    "villain" -> "#FF5252"
    else -> "#FFE600"
}

private fun parseColorDot(roleType: String, hexOverride: String?): Color {
    val hex = hexOverride?.takeIf { Regex("^#[0-9a-fA-F]{6}$").matches(it) }
        ?: defaultSubtitleColorHex(roleType)
    return runCatching { Color(android.graphics.Color.parseColor(hex)) }.getOrElse { StudioAmber }
}

fun defaultFamilyStoryCast(enabled: Boolean = true): VoiceCastConfigDto = VoiceCastConfigDto(
    enabled = enabled,
    pauseBetweenSpeakersMs = 320,
    colorCodeSubtitles = true,
    members = listOf(
        VoiceCastMemberDto(
            speaker = "Narrator",
            aliases = listOf("Storyteller", "कथावाचक"),
            voiceId = "Charon",
            roleType = "narrator",
            mood = "cinematic",
            subtitleColor = defaultSubtitleColorHex("narrator")
        ),
        VoiceCastMemberDto(
            speaker = "Husband",
            aliases = listOf("Pati", "पति", "Gents", "जेंट्स", "Man", "Papa"),
            voiceId = "Puck",
            roleType = "male",
            mood = "auto",
            subtitleColor = defaultSubtitleColorHex("male")
        ),
        VoiceCastMemberDto(
            speaker = "Wife",
            aliases = listOf("Patni", "पत्नी", "Ladies", "लेडीज़", "Girl", "लड़की", "Maa"),
            voiceId = "Aoede",
            roleType = "female",
            mood = "emotional",
            subtitleColor = defaultSubtitleColorHex("female")
        ),
        VoiceCastMemberDto(
            speaker = "Child",
            aliases = listOf("Kid", "Baccha", "बच्चा", "Boy", "लड़का", "Beta", "Beti"),
            voiceId = "Leda",
            roleType = "child",
            mood = "energetic",
            subtitleColor = defaultSubtitleColorHex("child")
        )
    )
)

fun defaultHorrorSuspenseCast(enabled: Boolean = true): VoiceCastConfigDto = VoiceCastConfigDto(
    enabled = enabled,
    pauseBetweenSpeakersMs = 420,
    colorCodeSubtitles = true,
    members = listOf(
        VoiceCastMemberDto(
            speaker = "Narrator",
            aliases = listOf("Storyteller", "कथावाचक"),
            voiceId = "Enceladus",
            roleType = "narrator",
            mood = "suspense",
            subtitleColor = defaultSubtitleColorHex("narrator")
        ),
        VoiceCastMemberDto(
            speaker = "Lead",
            aliases = listOf("Girl", "Woman", "Wife"),
            voiceId = "Kore",
            roleType = "female",
            mood = "emotional",
            subtitleColor = defaultSubtitleColorHex("female")
        ),
        VoiceCastMemberDto(
            speaker = "Shadow",
            aliases = listOf("Ghost", "Villain", "Bhoot"),
            voiceId = "Alnilam",
            roleType = "villain",
            mood = "suspense",
            subtitleColor = defaultSubtitleColorHex("villain")
        )
    )
)

fun defaultKidsMoralCast(enabled: Boolean = true): VoiceCastConfigDto = VoiceCastConfigDto(
    enabled = enabled,
    pauseBetweenSpeakersMs = 300,
    colorCodeSubtitles = true,
    members = listOf(
        VoiceCastMemberDto(
            speaker = "Narrator",
            aliases = listOf("Storyteller"),
            voiceId = "Achird",
            roleType = "narrator",
            mood = "energetic",
            subtitleColor = defaultSubtitleColorHex("narrator")
        ),
        VoiceCastMemberDto(
            speaker = "Child",
            aliases = listOf("Kid", "Baccha", "Chintu"),
            voiceId = "Leda",
            roleType = "child",
            mood = "energetic",
            subtitleColor = defaultSubtitleColorHex("child")
        ),
        VoiceCastMemberDto(
            speaker = "Mother",
            aliases = listOf("Maa", "Mom", "Wife"),
            voiceId = "Vindemiatrix",
            roleType = "female",
            mood = "emotional",
            subtitleColor = defaultSubtitleColorHex("female")
        ),
        VoiceCastMemberDto(
            speaker = "Dada",
            aliases = listOf("Grandpa", "Elder", "Baba"),
            voiceId = "Rasalgethi",
            roleType = "elder",
            mood = "spiritual",
            subtitleColor = defaultSubtitleColorHex("elder")
        )
    )
)

@Suppress("UNCHECKED_CAST")
fun parseVoiceCastFromMap(raw: Any?): VoiceCastConfigDto {
    val map = raw as? Map<String, Any?> ?: return defaultFamilyStoryCast(enabled = false)
    val enabled = map["enabled"] as? Boolean ?: false
    val pauseMs = (map["pauseBetweenSpeakersMs"] as? Number)?.toInt()?.coerceIn(100, 1200) ?: 320
    val colorCode = map["colorCodeSubtitles"] as? Boolean ?: false
    val rawMembers = (map["members"] as? List<*>) ?: emptyList<Any?>()
    val parsedMembers = rawMembers.mapNotNull { item ->
        val m = item as? Map<String, Any?> ?: return@mapNotNull null
        val speaker = m["speaker"]?.toString()?.trim().orEmpty()
        if (speaker.isBlank()) return@mapNotNull null
        val aliases = (m["aliases"] as? List<*>)?.mapNotNull { it?.toString()?.trim()?.takeIf { s -> s.isNotBlank() } }
        VoiceCastMemberDto(
            speaker = speaker,
            aliases = aliases?.takeIf { it.isNotEmpty() },
            voiceId = m["voiceId"]?.toString()?.ifBlank { "Charon" } ?: "Charon",
            roleType = m["roleType"]?.toString()?.ifBlank { "narrator" } ?: "narrator",
            mood = m["mood"]?.toString()?.ifBlank { "auto" } ?: "auto",
            speed = (m["speed"] as? Number)?.toDouble()?.coerceIn(0.75, 1.35) ?: 1.0,
            subtitleColor = m["subtitleColor"]?.toString()?.takeIf { it.isNotBlank() }
        )
    }.take(6)

    return if (parsedMembers.size >= 2) {
        VoiceCastConfigDto(
            enabled = enabled,
            pauseBetweenSpeakersMs = pauseMs,
            colorCodeSubtitles = colorCode,
            members = parsedMembers
        )
    } else {
        defaultFamilyStoryCast(enabled = enabled)
    }
}

private fun recommendedVoiceForRole(roleType: String): String = when (roleType.lowercase()) {
    "female" -> "Aoede"
    "child" -> "Leda"
    "male" -> "Puck"
    "elder" -> "Rasalgethi"
    "villain" -> "Alnilam"
    else -> "Charon"
}

@OptIn(ExperimentalLayoutApi::class)
@Composable
fun StoryVoiceCastSection(
    voiceCast: VoiceCastConfigDto,
    voices: List<StudioVoiceOption>,
    onVoiceCastChange: (VoiceCastConfigDto) -> Unit,
    onPreviewMember: ((voiceId: String, roleType: String, mood: String, speed: Double) -> Unit)? = null,
    previewingVoiceId: String? = null,
    playingVoiceId: String? = null,
    onStopPreview: (() -> Unit)? = null,
    seriesLockBadge: Boolean = false,
    savedPresets: List<SavedVoiceCastPresetDto> = emptyList(),
    onSaveCastPreset: ((name: String, cast: VoiceCastConfigDto) -> Unit)? = null,
    onDeleteCastPreset: ((presetId: String) -> Unit)? = null,
    modifier: Modifier = Modifier
) {
    val activeMembers = if (voiceCast.members.isEmpty()) defaultFamilyStoryCast(enabled = false).members else voiceCast.members
    val availableVoices = if (voices.isEmpty()) STUDIO_VOICE_OPTIONS else voices
    var showSavePresetDialog by remember { mutableStateOf(false) }
    var presetNameInput by remember { mutableStateOf("") }

    if (showSavePresetDialog && onSaveCastPreset != null) {
        AlertDialog(
            onDismissRequest = { showSavePresetDialog = false },
            title = { Text("Save Story Cast Preset") },
            text = {
                OutlinedTextField(
                    value = presetNameInput,
                    onValueChange = { presetNameInput = it },
                    label = { Text("Preset Name (e.g. Horror Family Cast)") },
                    singleLine = true,
                    modifier = Modifier
                        .fillMaxWidth()
                        .testTag("save_cast_preset_name_input")
                )
            },
            confirmButton = {
                Button(
                    onClick = {
                        val clean = presetNameInput.trim().ifBlank { "My Story Cast (${activeMembers.size})" }
                        onSaveCastPreset(clean, voiceCast.copy(enabled = true, members = activeMembers))
                        presetNameInput = ""
                        showSavePresetDialog = false
                    },
                    modifier = Modifier.testTag("confirm_save_cast_preset_button")
                ) {
                    Text("Save Preset")
                }
            },
            dismissButton = {
                TextButton(onClick = { showSavePresetDialog = false }) {
                    Text("Cancel")
                }
            }
        )
    }

    Column(
        modifier = modifier
            .fillMaxWidth()
            .testTag("story_voice_cast_section"),
        verticalArrangement = Arrangement.spacedBy(10.dp)
    ) {
        Row(
            modifier = Modifier.fillMaxWidth(),
            verticalAlignment = Alignment.CenterVertically,
            horizontalArrangement = Arrangement.SpaceBetween
        ) {
            Row(
                verticalAlignment = Alignment.CenterVertically,
                horizontalArrangement = Arrangement.spacedBy(8.dp),
                modifier = Modifier.weight(1f)
            ) {
                Icon(
                    imageVector = Icons.Rounded.Groups,
                    contentDescription = null,
                    tint = PipelineCyan,
                    modifier = Modifier.size(20.dp)
                )
                Column {
                    Text(
                        text = "Multi-Speaker Story Cast (3-6 Voices)",
                        style = MaterialTheme.typography.titleSmall,
                        fontWeight = FontWeight.Bold
                    )
                    Text(
                        text = if (seriesLockBadge) {
                            "Lock Narrator, Husband, Wife & Child voices across Part 1, 2, 3..."
                        } else {
                            "Separate distinct voices for Narrator + characters in one video"
                        },
                        style = MaterialTheme.typography.bodySmall,
                        color = MaterialTheme.colorScheme.onSurfaceVariant
                    )
                }
            }
            Switch(
                checked = voiceCast.enabled,
                onCheckedChange = { checked ->
                    val nextMembers = if (voiceCast.members.size >= 2) {
                        voiceCast.members
                    } else {
                        defaultFamilyStoryCast(enabled = checked).members
                    }
                    onVoiceCastChange(voiceCast.copy(enabled = checked, members = nextMembers))
                },
                modifier = Modifier.testTag("voice_cast_enabled_switch")
            )
        }

        if (voiceCast.enabled) {
            Surface(
                shape = MaterialTheme.shapes.small,
                color = StudioEmerald.copy(alpha = 0.1f),
                border = BorderStroke(1.dp, StudioEmerald.copy(alpha = 0.4f)),
                modifier = Modifier.fillMaxWidth()
            ) {
                Row(
                    modifier = Modifier.padding(10.dp),
                    verticalAlignment = Alignment.CenterVertically,
                    horizontalArrangement = Arrangement.spacedBy(8.dp)
                ) {
                    Icon(
                        imageVector = Icons.Rounded.Lock,
                        contentDescription = null,
                        tint = StudioEmerald,
                        modifier = Modifier.size(16.dp)
                    )
                    Text(
                        text = "Series Voice Lock ON (${activeMembers.size} voices) • Format: Narrator: ... / Husband: ... / Wife: ... / Child: ... (labels auto-hidden from subtitles)",
                        style = MaterialTheme.typography.labelSmall,
                        color = StudioEmerald
                    )
                }
            }

            Text("1-Tap Story Cast Templates", style = MaterialTheme.typography.labelMedium)
            FlowRow(
                horizontalArrangement = Arrangement.spacedBy(6.dp),
                verticalArrangement = Arrangement.spacedBy(6.dp)
            ) {
                FilterChip(
                    selected = activeMembers.size == 4 && activeMembers.any { it.speaker.equals("Husband", ignoreCase = true) },
                    onClick = { onVoiceCastChange(defaultFamilyStoryCast(enabled = true)) },
                    label = { Text("Family Story (4)") },
                    modifier = Modifier.testTag("cast_preset_family")
                )
                FilterChip(
                    selected = activeMembers.size == 3 && activeMembers.any { it.roleType == "villain" },
                    onClick = { onVoiceCastChange(defaultHorrorSuspenseCast(enabled = true)) },
                    label = { Text("Horror Cast (3)") },
                    modifier = Modifier.testTag("cast_preset_horror")
                )
                FilterChip(
                    selected = activeMembers.any { it.roleType == "elder" },
                    onClick = { onVoiceCastChange(defaultKidsMoralCast(enabled = true)) },
                    label = { Text("Kids Moral (4)") },
                    modifier = Modifier.testTag("cast_preset_kids")
                )
                if (onSaveCastPreset != null) {
                    FilterChip(
                        selected = false,
                        onClick = { showSavePresetDialog = true },
                        leadingIcon = {
                            Icon(
                                imageVector = Icons.Rounded.BookmarkAdd,
                                contentDescription = null,
                                modifier = Modifier.size(16.dp)
                            )
                        },
                        label = { Text("Save Current Cast") },
                        modifier = Modifier.testTag("save_current_cast_preset_chip")
                    )
                }
            }

            if (savedPresets.isNotEmpty()) {
                Text("Your Saved Cast Presets", style = MaterialTheme.typography.labelMedium, color = PipelineCyan)
                FlowRow(
                    horizontalArrangement = Arrangement.spacedBy(6.dp),
                    verticalArrangement = Arrangement.spacedBy(6.dp)
                ) {
                    savedPresets.forEach { saved ->
                        FilterChip(
                            selected = false,
                            onClick = { onVoiceCastChange(saved.cast.copy(enabled = true)) },
                            label = { Text("${saved.name} (${saved.cast.members.size})") },
                            trailingIcon = if (onDeleteCastPreset != null) {
                                {
                                    IconButton(
                                        onClick = { onDeleteCastPreset(saved.id) },
                                        modifier = Modifier
                                            .size(20.dp)
                                            .testTag("delete_saved_cast_${saved.id}")
                                    ) {
                                        Icon(
                                            imageVector = Icons.Rounded.Close,
                                            contentDescription = "Delete ${saved.name}",
                                            tint = SignalCrimson,
                                            modifier = Modifier.size(13.dp)
                                        )
                                    }
                                }
                            } else null,
                            modifier = Modifier.testTag("load_saved_cast_${saved.id}")
                        )
                    }
                }
            }

            Text("Pause Between Speakers", style = MaterialTheme.typography.labelMedium)
            FlowRow(horizontalArrangement = Arrangement.spacedBy(6.dp)) {
                PAUSE_GAP_OPTIONS.forEach { (ms, label) ->
                    FilterChip(
                        selected = voiceCast.pauseBetweenSpeakersMs == ms,
                        onClick = { onVoiceCastChange(voiceCast.copy(pauseBetweenSpeakersMs = ms)) },
                        label = { Text("$label (${ms}ms)") }
                    )
                }
            }

            Row(
                modifier = Modifier.fillMaxWidth(),
                verticalAlignment = Alignment.CenterVertically,
                horizontalArrangement = Arrangement.SpaceBetween
            ) {
                Column(modifier = Modifier.weight(1f)) {
                    Text(
                        text = "Color-Code Subtitles by Speaker",
                        style = MaterialTheme.typography.bodyMedium,
                        fontWeight = FontWeight.Medium
                    )
                    Text(
                        text = "Highlights each character's dialogue in their own caption accent color",
                        style = MaterialTheme.typography.bodySmall,
                        color = MaterialTheme.colorScheme.onSurfaceVariant
                    )
                }
                Switch(
                    checked = voiceCast.colorCodeSubtitles,
                    onCheckedChange = { checked ->
                        onVoiceCastChange(voiceCast.copy(colorCodeSubtitles = checked))
                    },
                    modifier = Modifier.testTag("voice_cast_color_subtitles_switch")
                )
            }

            activeMembers.forEachIndexed { index, member ->
                StoryCastMemberRow(
                    index = index,
                    member = member,
                    colorCodeSubtitles = voiceCast.colorCodeSubtitles,
                    canDelete = activeMembers.size > 2,
                    voices = availableVoices,
                    isPreviewing = previewingVoiceId.equals(member.voiceId, ignoreCase = true),
                    isPlaying = playingVoiceId.equals(member.voiceId, ignoreCase = true),
                    onUpdate = { updated ->
                        val next = activeMembers.toMutableList()
                        next[index] = updated
                        onVoiceCastChange(voiceCast.copy(members = next))
                    },
                    onDelete = {
                        val next = activeMembers.filterIndexed { i, _ -> i != index }
                        onVoiceCastChange(voiceCast.copy(members = next))
                    },
                    onPreview = if (onPreviewMember != null) {
                        {
                            if (playingVoiceId.equals(member.voiceId, ignoreCase = true)) {
                                onStopPreview?.invoke()
                            } else {
                                onPreviewMember(member.voiceId, member.roleType, member.mood, member.speed)
                            }
                        }
                    } else null
                )
            }

            if (activeMembers.size < 6) {
                OutlinedButton(
                    onClick = {
                        val nextNum = activeMembers.size + 1
                        val defaultRole = when (nextNum) {
                            3 -> "female"
                            4 -> "child"
                            5 -> "elder"
                            else -> "male"
                        }
                        val defaultName = when (defaultRole) {
                            "female" -> "Wife"
                            "child" -> "Child"
                            "elder" -> "Dada"
                            else -> "Character $nextNum"
                        }
                        val nextMembers = activeMembers + VoiceCastMemberDto(
                            speaker = defaultName,
                            voiceId = recommendedVoiceForRole(defaultRole),
                            roleType = defaultRole,
                            mood = "auto"
                        )
                        onVoiceCastChange(voiceCast.copy(members = nextMembers))
                    },
                    modifier = Modifier
                        .fillMaxWidth()
                        .testTag("add_voice_cast_member_button")
                ) {
                    Icon(Icons.Rounded.Add, contentDescription = null, modifier = Modifier.size(18.dp))
                    Spacer(modifier = Modifier.width(6.dp))
                    Text("Add Character Voice (${activeMembers.size}/6)")
                }
            }
        }
    }
}

@OptIn(ExperimentalLayoutApi::class)
@Composable
private fun StoryCastMemberRow(
    index: Int,
    member: VoiceCastMemberDto,
    colorCodeSubtitles: Boolean,
    canDelete: Boolean,
    voices: List<StudioVoiceOption>,
    isPreviewing: Boolean,
    isPlaying: Boolean,
    onUpdate: (VoiceCastMemberDto) -> Unit,
    onDelete: () -> Unit,
    onPreview: (() -> Unit)?
) {
    val prioritizedVoices = remember(voices, member.roleType) {
        val wantFemale = member.roleType.equals("female", ignoreCase = true) ||
            member.roleType.equals("child", ignoreCase = true)
        val preferred = voices.filter { v ->
            if (wantFemale) v.gender.equals("female", ignoreCase = true)
            else v.gender.equals("male", ignoreCase = true)
        }
        val others = voices.filterNot { preferred.contains(it) }
        (preferred.take(8) + others.take(6)).distinctBy { it.id }
    }

    Surface(
        shape = MaterialTheme.shapes.small,
        color = MaterialTheme.colorScheme.surfaceVariant.copy(alpha = 0.45f),
        border = BorderStroke(1.dp, MaterialTheme.colorScheme.outline.copy(alpha = 0.6f)),
        modifier = Modifier
            .fillMaxWidth()
            .testTag("voice_cast_member_card_$index")
    ) {
        Column(
            modifier = Modifier.padding(10.dp),
            verticalArrangement = Arrangement.spacedBy(8.dp)
        ) {
            Row(
                modifier = Modifier.fillMaxWidth(),
                verticalAlignment = Alignment.CenterVertically,
                horizontalArrangement = Arrangement.spacedBy(8.dp)
            ) {
                OutlinedTextField(
                    value = member.speaker,
                    onValueChange = { raw ->
                        onUpdate(member.copy(speaker = raw.replace(":", "").take(28)))
                    },
                    label = { Text("Speaker ${index + 1} Name") },
                    singleLine = true,
                    modifier = Modifier
                        .weight(1f)
                        .testTag("voice_cast_speaker_input_$index")
                )
                if (onPreview != null) {
                    FilledTonalIconButton(
                        onClick = onPreview,
                        modifier = Modifier
                            .size(48.dp)
                            .testTag("voice_cast_preview_button_$index")
                    ) {
                        when {
                            isPreviewing -> CircularProgressIndicator(
                                modifier = Modifier.size(18.dp),
                                strokeWidth = 2.dp
                            )
                            isPlaying -> Icon(
                                imageVector = Icons.Rounded.Stop,
                                contentDescription = "Stop preview for ${member.speaker}"
                            )
                            else -> Icon(
                                imageVector = Icons.Rounded.PlayArrow,
                                contentDescription = "Preview ${member.speaker} voice"
                            )
                        }
                    }
                }
                if (canDelete) {
                    IconButton(
                        onClick = onDelete,
                        modifier = Modifier
                            .size(48.dp)
                            .testTag("voice_cast_delete_button_$index")
                    ) {
                        Icon(
                            imageVector = Icons.Rounded.DeleteOutline,
                            contentDescription = "Remove ${member.speaker}",
                            tint = MaterialTheme.colorScheme.error
                        )
                    }
                }
            }

            FlowRow(
                horizontalArrangement = Arrangement.spacedBy(6.dp),
                verticalArrangement = Arrangement.spacedBy(4.dp)
            ) {
                SPEAKER_ROLE_OPTIONS.forEach { (roleId, roleLabel) ->
                    FilterChip(
                        selected = member.roleType.equals(roleId, ignoreCase = true),
                        onClick = {
                            val suggestedVoice = recommendedVoiceForRole(roleId)
                            onUpdate(
                                member.copy(
                                    roleType = roleId,
                                    voiceId = suggestedVoice,
                                    subtitleColor = defaultSubtitleColorHex(roleId)
                                )
                            )
                        },
                        label = { Text(roleLabel) }
                    )
                }
            }

            Row(
                verticalAlignment = Alignment.CenterVertically,
                horizontalArrangement = Arrangement.spacedBy(6.dp)
            ) {
                if (colorCodeSubtitles) {
                    Box(
                        modifier = Modifier
                            .size(10.dp)
                            .clip(CircleShape)
                            .background(parseColorDot(member.roleType, member.subtitleColor))
                    )
                }
                val roleHint = when (member.roleType.lowercase()) {
                    "child" -> "Child timbre pitch-shaping active (+bright kid tone)"
                    "elder" -> "Warm elder voice depth active"
                    "villain" -> "Deep dramatic villain resonance active"
                    else -> "Locked voice: ${member.voiceId}"
                }
                Text(
                    text = roleHint,
                    style = MaterialTheme.typography.labelSmall,
                    color = if (member.roleType == "child" || member.roleType == "elder" || member.roleType == "villain") {
                        StudioAmber
                    } else {
                        MaterialTheme.colorScheme.onSurfaceVariant
                    }
                )
            }

            LazyRow(
                horizontalArrangement = Arrangement.spacedBy(6.dp),
                modifier = Modifier.fillMaxWidth()
            ) {
                items(prioritizedVoices, key = { "${index}_${it.id}" }) { voice ->
                    FilterChip(
                        selected = member.voiceId.equals(voice.id, ignoreCase = true),
                        onClick = { onUpdate(member.copy(voiceId = voice.id)) },
                        label = { Text("${voice.displayName} (${voice.badge.first()})") }
                    )
                }
            }

            FlowRow(
                horizontalArrangement = Arrangement.spacedBy(6.dp),
                verticalArrangement = Arrangement.spacedBy(4.dp)
            ) {
                CAST_MEMBER_SPEED_OPTIONS.forEach { (spd, label) ->
                    FilterChip(
                        selected = kotlin.math.abs(member.speed - spd) < 0.04,
                        onClick = { onUpdate(member.copy(speed = spd)) },
                        label = { Text(label) }
                    )
                }
                CAST_MEMBER_MOOD_OPTIONS.forEach { (moodId, moodLabel) ->
                    FilterChip(
                        selected = member.mood.equals(moodId, ignoreCase = true),
                        onClick = { onUpdate(member.copy(mood = moodId)) },
                        label = { Text(moodLabel) }
                    )
                }
            }
        }
    }
}
