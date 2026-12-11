package com.example.ui.components

import android.content.Context
import android.net.Uri
import android.provider.OpenableColumns
import android.util.Base64
import androidx.activity.compose.rememberLauncherForActivityResult
import androidx.activity.result.contract.ActivityResultContracts
import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.background
import androidx.compose.foundation.border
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
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.rounded.AudioFile
import androidx.compose.material.icons.rounded.Close
import androidx.compose.material.icons.rounded.LibraryMusic
import androidx.compose.material.icons.rounded.UploadFile
import androidx.compose.material3.Card
import androidx.compose.material3.CardDefaults
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material3.FilterChip
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedButton
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.text.SpanStyle
import androidx.compose.ui.text.buildAnnotatedString
import androidx.compose.ui.text.font.FontFamily
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.text.withStyle
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import com.example.core.network.CustomBgmTrackDto
import com.example.core.network.VoiceCastConfigDto
import com.example.ui.theme.PipelineCyan
import com.example.ui.theme.SignalCrimson
import com.example.ui.theme.StudioAmber
import com.example.ui.theme.StudioEmerald
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext

/**
 * Interactive dark studio frame showing live subtitle styling, position, font weight,
 * Hinglish vs original script, power-word crimson highlight, and multi-speaker color coding.
 */
@OptIn(ExperimentalLayoutApi::class)
@Composable
fun LiveSubtitlePreviewStage(
    selectedPreset: String,
    selectedPosition: String,
    selectedFont: String,
    selectedScriptMode: String,
    keywordEmphasis: Boolean,
    voiceCast: VoiceCastConfigDto? = null,
    modifier: Modifier = Modifier
) {
    val preset = remember(selectedPreset) {
        STUDIO_SUBTITLE_PRESETS.firstOrNull { it.id.equals(selectedPreset, ignoreCase = true) }
            ?: STUDIO_SUBTITLE_PRESETS.first()
    }
    val useColorCodedCast = voiceCast?.enabled == true && voiceCast.colorCodeSubtitles && voiceCast.members.size >= 2
    val previewMembers = remember(voiceCast) {
        if (useColorCodedCast) voiceCast?.members?.take(4).orEmpty() else emptyList()
    }
    var activeSpeakerIndex by remember(previewMembers.size) { mutableStateOf(0) }
    val activeMember = previewMembers.getOrNull(activeSpeakerIndex)

    val speakerAccentColor = remember(activeMember, preset) {
        if (activeMember != null) {
            val hex = activeMember.subtitleColor?.takeIf { Regex("^#[0-9a-fA-F]{6}$").matches(it) }
                ?: defaultSubtitleColorHex(activeMember.roleType)
            runCatching { Color(android.graphics.Color.parseColor(hex)) }.getOrElse { preset.highlightColor }
        } else {
            preset.highlightColor
        }
    }

    val fontFamily = when (selectedFont.lowercase()) {
        "cinematic_serif" -> FontFamily.Serif
        "clean_modern", "rounded_viral" -> FontFamily.SansSerif
        else -> FontFamily.Default
    }

    val captionAlignment = when (selectedPosition.lowercase()) {
        "top_safe" -> Alignment.TopCenter
        "center" -> Alignment.Center
        else -> Alignment.BottomCenter
    }

    val sampleWords = remember(selectedScriptMode, preset.id) {
        if (selectedScriptMode == "hinglish") {
            Triple("Raat ke ", "12 BAJE ", "darwaza khula!")
        } else if (preset.id == "word_pop") {
            Triple("", "SHOCKING!", "")
        } else {
            Triple("रात के ", "100% सच ", "सामने आया!")
        }
    }

    val isPill = preset.id == "capcut_pill"
    val isSinglePop = preset.id == "word_pop"
    val highlightColor = if (keywordEmphasis && !useColorCodedCast && preset.id != "cinematic_gold") {
        if (selectedScriptMode == "hinglish" || sampleWords.second.contains("100%")) {
            if (isPill) Color(0xFFFFE600) else Color(0xFFFF4D6D)
        } else speakerAccentColor
    } else {
        speakerAccentColor
    }

    Card(
        modifier = modifier
            .fillMaxWidth()
            .testTag("live_subtitle_preview_stage"),
        shape = MaterialTheme.shapes.medium,
        colors = CardDefaults.cardColors(containerColor = Color(0xFF0A0E17)),
        border = BorderStroke(1.dp, MaterialTheme.colorScheme.outline.copy(alpha = 0.6f))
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
                Text(
                    text = "Live Caption Preview",
                    style = MaterialTheme.typography.labelMedium,
                    color = PipelineCyan,
                    fontWeight = FontWeight.Bold
                )
                Text(
                    text = "${preset.name} • ${selectedPosition.replace("_", " ").uppercase()}",
                    style = MaterialTheme.typography.labelSmall,
                    color = MaterialTheme.colorScheme.onSurfaceVariant
                )
            }

            Box(
                modifier = Modifier
                    .fillMaxWidth()
                    .height(148.dp)
                    .clip(RoundedCornerShape(12.dp))
                    .background(
                        Brush.verticalGradient(
                            colors = listOf(
                                Color(0xFF172033),
                                Color(0xFF0E1422),
                                Color(0xFF070A12)
                            )
                        )
                    )
                    .border(1.dp, Color.White.copy(alpha = 0.10f), RoundedCornerShape(12.dp))
                    .padding(horizontal = 14.dp, vertical = 14.dp)
            ) {
                // Subtle cinematic frame guides
                Text(
                    text = if (selectedScriptMode == "hinglish") "HINGLISH CAPTIONS" else "ORIGINAL SCRIPT",
                    style = MaterialTheme.typography.labelSmall,
                    fontSize = 9.sp,
                    color = Color.White.copy(alpha = 0.38f),
                    modifier = Modifier.align(Alignment.TopStart)
                )
                if (activeMember != null) {
                    Row(
                        modifier = Modifier
                            .align(Alignment.TopEnd)
                            .clip(RoundedCornerShape(6.dp))
                            .background(speakerAccentColor.copy(alpha = 0.2f))
                            .padding(horizontal = 6.dp, vertical = 2.dp),
                        verticalAlignment = Alignment.CenterVertically,
                        horizontalArrangement = Arrangement.spacedBy(4.dp)
                    ) {
                        Box(
                            modifier = Modifier
                                .size(7.dp)
                                .clip(CircleShape)
                                .background(speakerAccentColor)
                        )
                        Text(
                            text = activeMember.speaker,
                            fontSize = 10.sp,
                            fontWeight = FontWeight.Bold,
                            color = speakerAccentColor
                        )
                    }
                }

                // Live Rendered Caption Box at Exact Selected Vertical Position
                Box(
                    modifier = Modifier
                        .align(captionAlignment)
                        .clip(RoundedCornerShape(if (isPill) 14.dp else 8.dp))
                        .background(
                            when {
                                isPill -> speakerAccentColor
                                preset.id == "classic" -> Color.Black.copy(alpha = 0.65f)
                                else -> Color.Black.copy(alpha = 0.35f)
                            }
                        )
                        .padding(
                            horizontal = if (isPill) 14.dp else 10.dp,
                            vertical = if (isPill) 7.dp else 5.dp
                        )
                ) {
                    Text(
                        text = buildAnnotatedString {
                            if (sampleWords.first.isNotEmpty()) {
                                withStyle(
                                    SpanStyle(
                                        color = if (isPill) Color.White else preset.baseColor,
                                        fontWeight = FontWeight.ExtraBold,
                                        fontFamily = fontFamily
                                    )
                                ) {
                                    append(sampleWords.first)
                                }
                            }
                            withStyle(
                                SpanStyle(
                                    color = if (isPill) Color(0xFF0A0D14) else highlightColor,
                                    fontWeight = FontWeight.Black,
                                    fontFamily = fontFamily,
                                    fontSize = if (isSinglePop) 22.sp else 17.sp
                                )
                            ) {
                                append(sampleWords.second)
                            }
                            if (sampleWords.third.isNotEmpty()) {
                                withStyle(
                                    SpanStyle(
                                        color = if (isPill) Color.White else preset.baseColor,
                                        fontWeight = FontWeight.ExtraBold,
                                        fontFamily = fontFamily
                                    )
                                ) {
                                    append(sampleWords.third)
                                }
                            }
                        },
                        fontSize = if (isSinglePop) 22.sp else 16.sp,
                        textAlign = TextAlign.Center,
                        maxLines = 2
                    )
                }
            }

            if (previewMembers.isNotEmpty()) {
                FlowRow(
                    horizontalArrangement = Arrangement.spacedBy(6.dp),
                    verticalArrangement = Arrangement.spacedBy(4.dp)
                ) {
                    previewMembers.forEachIndexed { idx, member ->
                        val hex = member.subtitleColor?.takeIf { Regex("^#[0-9a-fA-F]{6}$").matches(it) }
                            ?: defaultSubtitleColorHex(member.roleType)
                        val dotColor = runCatching { Color(android.graphics.Color.parseColor(hex)) }
                            .getOrElse { StudioAmber }
                        FilterChip(
                            selected = activeSpeakerIndex == idx,
                            onClick = { activeSpeakerIndex = idx },
                            leadingIcon = {
                                Box(
                                    modifier = Modifier
                                        .size(8.dp)
                                        .clip(CircleShape)
                                        .background(dotColor)
                                )
                            },
                            label = { Text(member.speaker, style = MaterialTheme.typography.labelSmall) },
                            modifier = Modifier.testTag("subtitle_preview_speaker_$idx")
                        )
                    }
                }
            }
        }
    }
}

private data class EncodedLocalAudio(
    val name: String,
    val fileName: String,
    val mimeType: String,
    val base64: String
)

private fun encodePickedAudioForUpload(context: Context, uri: Uri): Result<EncodedLocalAudio> = runCatching {
    val resolver = context.contentResolver
    val mimeType = (resolver.getType(uri) ?: "audio/mpeg").lowercase()
    var displayName = "Custom_BGM.mp3"
    resolver.query(uri, arrayOf(OpenableColumns.DISPLAY_NAME), null, null, null)?.use { cursor ->
        if (cursor.moveToFirst()) {
            val col = cursor.getColumnIndex(OpenableColumns.DISPLAY_NAME)
            if (col >= 0) {
                cursor.getString(col)?.takeIf { it.isNotBlank() }?.let { displayName = it }
            }
        }
    }

    val raw = resolver.openInputStream(uri)?.use { it.readBytes() }
        ?: throw IllegalStateException("Could not open selected audio file.")
    if (raw.size < 1024) {
        throw IllegalArgumentException("Selected audio file is empty or too short.")
    }
    if (raw.size > 8 * 1024 * 1024) {
        throw IllegalArgumentException("Audio file exceeds 8 MB limit. Please pick a shorter MP3/WAV track.")
    }

    val cleanTitle = displayName
        .replace(Regex("""\.[^.]{1,5}$"""), "")
        .trim()
        .take(50)
        .ifBlank { "Custom BGM" }

    EncodedLocalAudio(
        name = cleanTitle,
        fileName = displayName,
        mimeType = mimeType,
        base64 = Base64.encodeToString(raw, Base64.NO_WRAP)
    )
}

/**
 * Play-Policy-compliant Custom MP3/WAV Background Music uploader & library selector
 * using Android's zero-permission Storage Access Framework (OpenDocument).
 */
@OptIn(ExperimentalLayoutApi::class)
@Composable
fun CustomBgmLibraryCard(
    tracks: List<CustomBgmTrackDto>,
    selectedTrackId: String?,
    isUploading: Boolean,
    onSelectTrack: (String?) -> Unit,
    onUploadTrack: (name: String, audioBase64: String, mimeType: String, fileName: String) -> Unit,
    onDeleteTrack: (String) -> Unit,
    onError: (String) -> Unit = {},
    modifier: Modifier = Modifier
) {
    val context = LocalContext.current
    val scope = rememberCoroutineScope()
    var isReadingLocal by remember { mutableStateOf(false) }

    val audioPickerLauncher = rememberLauncherForActivityResult(
        contract = ActivityResultContracts.OpenDocument()
    ) { uri: Uri? ->
        if (uri == null) return@rememberLauncherForActivityResult
        scope.launch {
            isReadingLocal = true
            val encoded = withContext(Dispatchers.IO) {
                encodePickedAudioForUpload(context, uri)
            }
            isReadingLocal = false
            encoded.onSuccess { payload ->
                onUploadTrack(payload.name, payload.base64, payload.mimeType, payload.fileName)
            }.onFailure { err ->
                onError(err.message ?: "Could not read selected audio track.")
            }
        }
    }

    val busy = isUploading || isReadingLocal

    Surface(
        modifier = modifier
            .fillMaxWidth()
            .testTag("custom_bgm_library_card"),
        shape = MaterialTheme.shapes.small,
        color = MaterialTheme.colorScheme.surfaceVariant.copy(alpha = 0.45f),
        border = BorderStroke(
            1.dp,
            if (!selectedTrackId.isNullOrBlank()) StudioEmerald.copy(alpha = 0.7f)
            else MaterialTheme.colorScheme.outline.copy(alpha = 0.5f)
        )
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
                Row(
                    verticalAlignment = Alignment.CenterVertically,
                    horizontalArrangement = Arrangement.spacedBy(6.dp),
                    modifier = Modifier.weight(1f)
                ) {
                    Icon(
                        imageVector = Icons.Rounded.LibraryMusic,
                        contentDescription = null,
                        tint = StudioEmerald,
                        modifier = Modifier.size(18.dp)
                    )
                    Column {
                        Text(
                            text = "Your Own Background Music (MP3 / WAV)",
                            style = MaterialTheme.typography.titleSmall,
                            fontWeight = FontWeight.SemiBold
                        )
                        Text(
                            text = if (!selectedTrackId.isNullOrBlank())
                                "Custom MP3 active — auto-looped & voice-ducked in final video"
                            else
                                "Upload your own copyright-free MP3/WAV (up to 8 MB) for studio sound",
                            style = MaterialTheme.typography.bodySmall,
                            color = MaterialTheme.colorScheme.onSurfaceVariant
                        )
                    }
                }
            }

            OutlinedButton(
                onClick = {
                    audioPickerLauncher.launch(
                        arrayOf("audio/mpeg", "audio/wav", "audio/mp4", "audio/x-m4a", "audio/aac", "audio/*")
                    )
                },
                enabled = !busy,
                modifier = Modifier
                    .fillMaxWidth()
                    .height(48.dp)
                    .testTag("upload_custom_bgm_button")
            ) {
                if (busy) {
                    CircularProgressIndicator(modifier = Modifier.size(16.dp), strokeWidth = 2.dp)
                    Spacer(modifier = Modifier.width(8.dp))
                    Text(if (isReadingLocal) "Reading audio..." else "Uploading to cloud...")
                } else {
                    Icon(Icons.Rounded.UploadFile, contentDescription = null, modifier = Modifier.size(18.dp))
                    Spacer(modifier = Modifier.width(6.dp))
                    Text("Upload MP3 / WAV from Phone")
                }
            }

            if (tracks.isNotEmpty()) {
                FlowRow(
                    horizontalArrangement = Arrangement.spacedBy(6.dp),
                    verticalArrangement = Arrangement.spacedBy(6.dp)
                ) {
                    FilterChip(
                        selected = selectedTrackId.isNullOrBlank(),
                        onClick = { onSelectTrack(null) },
                        label = { Text("Use Mood BGM") },
                        modifier = Modifier.testTag("custom_bgm_none_chip")
                    )
                    tracks.forEach { track ->
                        val isSelected = selectedTrackId == track.id
                        val kbLabel = if (track.sizeBytes >= 1024 * 1024) {
                            String.format("%.1fMB", track.sizeBytes / (1024.0 * 1024.0))
                        } else {
                            "${(track.sizeBytes / 1024).coerceAtLeast(1)}KB"
                        }
                        FilterChip(
                            selected = isSelected,
                            onClick = { onSelectTrack(if (isSelected) null else track.id) },
                            leadingIcon = {
                                Icon(
                                    imageVector = Icons.Rounded.AudioFile,
                                    contentDescription = null,
                                    modifier = Modifier.size(15.dp)
                                )
                            },
                            label = {
                                Text(
                                    text = "${track.name} ($kbLabel)",
                                    maxLines = 1,
                                    overflow = TextOverflow.Ellipsis
                                )
                            },
                            trailingIcon = {
                                IconButton(
                                    onClick = {
                                        if (isSelected) onSelectTrack(null)
                                        onDeleteTrack(track.id)
                                    },
                                    modifier = Modifier
                                        .size(22.dp)
                                        .testTag("delete_custom_bgm_${track.id}")
                                ) {
                                    Icon(
                                        imageVector = Icons.Rounded.Close,
                                        contentDescription = "Delete ${track.name}",
                                        modifier = Modifier.size(14.dp),
                                        tint = SignalCrimson
                                    )
                                }
                            },
                            modifier = Modifier.testTag("custom_bgm_track_${track.id}")
                        )
                    }
                }
            }
        }
    }
}
