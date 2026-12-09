package com.example.ui.components

import android.content.Context
import android.graphics.Bitmap
import android.graphics.BitmapFactory
import android.net.Uri
import android.util.Base64
import androidx.activity.compose.rememberLauncherForActivityResult
import androidx.activity.result.PickVisualMediaRequest
import androidx.activity.result.contract.ActivityResultContracts
import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.ExperimentalLayoutApi
import androidx.compose.foundation.layout.FlowRow
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.aspectRatio
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.navigationBarsPadding
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.rounded.AutoAwesome
import androidx.compose.material.icons.rounded.Close
import androidx.compose.material.icons.rounded.Image
import androidx.compose.material.icons.rounded.PhotoLibrary
import androidx.compose.material.icons.rounded.Search
import androidx.compose.material.icons.rounded.Videocam
import androidx.compose.material3.Button
import androidx.compose.material3.ButtonDefaults
import androidx.compose.material3.Card
import androidx.compose.material3.CardDefaults
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.FilterChip
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.ModalBottomSheet
import androidx.compose.material3.OutlinedButton
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.Switch
import androidx.compose.material3.Text
import androidx.compose.material3.rememberModalBottomSheetState
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.layout.ContentScale
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import coil.compose.AsyncImage
import com.example.core.network.ReplaceSceneMediaRequest
import com.example.core.network.ReplacementMediaOptionDto
import com.example.core.network.SceneDto
import com.example.core.network.SceneMediaSearchResponse
import com.example.ui.theme.PipelineCyan
import com.example.ui.theme.SignalCrimson
import com.example.ui.theme.StudioEmerald
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext
import java.io.ByteArrayOutputStream
import kotlin.math.max

private val REPLACE_MEDIA_TYPES = listOf(
    "all" to "All",
    "video" to "Videos",
    "image" to "Images"
)

private fun buildActiveReplaceProviders(connectedProviders: Set<String>): List<Pair<String, String>> {
    val list = mutableListOf("all" to "All Active")
    if ("pexels" in connectedProviders) list += ("pexels" to "Pexels")
    if ("pixabay" in connectedProviders) list += ("pixabay" to "Pixabay")
    // Free built-in zero-key visual sources always ready on backend
    list += ("lexica" to "Lexica AI")
    list += ("openverse" to "Openverse")
    list += ("wikimedia" to "Wikimedia")
    return list
}

@OptIn(ExperimentalMaterial3Api::class, ExperimentalLayoutApi::class)
@Composable
fun ReplaceClipSheet(
    scene: SceneDto,
    searchResults: SceneMediaSearchResponse?,
    isSearching: Boolean,
    isReplacing: Boolean,
    connectedProviders: Set<String> = emptySet(),
    onSearch: (query: String, mediaType: String, provider: String) -> Unit,
    onReplace: (ReplaceSceneMediaRequest) -> Unit,
    onError: (String) -> Unit,
    onDismiss: () -> Unit
) {
    val context = LocalContext.current
    val scope = rememberCoroutineScope()
    val sheetState = rememberModalBottomSheetState(skipPartiallyExpanded = true)

    var query by remember(scene.id) {
        mutableStateOf(scene.primaryKeyword.ifBlank { scene.visualDescription.take(80) })
    }
    var selectedMediaType by remember(scene.id) { mutableStateOf("all") }
    var selectedProvider by remember(scene.id) { mutableStateOf("all") }
    var autoRerender by remember(scene.id) { mutableStateOf(true) }
    var isEncodingLocal by remember { mutableStateOf(false) }
    var aiImagePrompt by remember(scene.id) {
        mutableStateOf(scene.visualDescription.ifBlank { scene.primaryKeyword.ifBlank { scene.narration.take(140) } })
    }
    var aiArtStyle by remember(scene.id) { mutableStateOf("auto") }

    // Automatically run initial search using this scene's prompt when the browser opens
    LaunchedEffect(scene.id) {
        onSearch(query, "all", "all")
    }

    // Zero-permission Android Photo Picker (Play Store compliant)
    val photoPickerLauncher = rememberLauncherForActivityResult(
        contract = ActivityResultContracts.PickVisualMedia()
    ) { uri: Uri? ->
        if (uri == null) return@rememberLauncherForActivityResult
        scope.launch {
            isEncodingLocal = true
            val encoded = withContext(Dispatchers.IO) {
                encodePickedMediaForUpload(context, uri)
            }
            isEncodingLocal = false
            encoded.onSuccess { payload ->
                onReplace(
                    ReplaceSceneMediaRequest(
                        uploadBase64 = payload.base64,
                        mimeType = payload.mimeType,
                        mediaType = payload.mediaType,
                        updatedKeyword = query.trim().takeIf { it.isNotBlank() },
                        autoRerender = autoRerender
                    )
                )
            }.onFailure { err ->
                onError(err.message ?: "Could not read selected file from gallery.")
            }
        }
    }

    val activeProviders = remember(connectedProviders) {
        buildActiveReplaceProviders(connectedProviders)
    }
    val candidates = remember(searchResults, scene.id) {
        if (searchResults?.sceneId == scene.id) searchResults.candidates else emptyList()
    }
    val candidateRows = remember(candidates) { candidates.chunked(2) }
    val busy = isReplacing || isEncodingLocal

    ModalBottomSheet(
        onDismissRequest = { if (!busy) onDismiss() },
        sheetState = sheetState,
        containerColor = MaterialTheme.colorScheme.surface
    ) {
        LazyColumn(
            modifier = Modifier
                .fillMaxWidth()
                .navigationBarsPadding()
                .testTag("replace_clip_sheet"),
            contentPadding = PaddingValues(horizontal = 16.dp, vertical = 8.dp),
            verticalArrangement = Arrangement.spacedBy(12.dp)
        ) {
            // Header
            item {
                Row(
                    modifier = Modifier.fillMaxWidth(),
                    horizontalArrangement = Arrangement.SpaceBetween,
                    verticalAlignment = Alignment.CenterVertically
                ) {
                    Column(modifier = Modifier.weight(1f)) {
                        Text(
                            text = "Replace Scene ${scene.sceneNumber} Clip",
                            style = MaterialTheme.typography.titleLarge
                        )
                        Text(
                            text = scene.narration,
                            style = MaterialTheme.typography.bodySmall,
                            color = MaterialTheme.colorScheme.onSurfaceVariant,
                            maxLines = 2,
                            overflow = TextOverflow.Ellipsis
                        )
                    }
                    IconButton(
                        onClick = { if (!busy) onDismiss() },
                        modifier = Modifier.testTag("replace_clip_close_button")
                    ) {
                        Icon(Icons.Rounded.Close, contentDescription = "Close clip browser")
                    }
                }
            }

            // Original AI Prompt Display + Editable Search Input
            item {
                val aiKeyword = scene.primaryKeyword.trim()
                val aiVisualPrompt = scene.visualDescription.trim()
                Column(verticalArrangement = Arrangement.spacedBy(8.dp)) {
                    if (aiVisualPrompt.isNotBlank() || aiKeyword.isNotBlank()) {
                        Card(
                            shape = MaterialTheme.shapes.small,
                            colors = CardDefaults.cardColors(
                                containerColor = PipelineCyan.copy(alpha = 0.08f)
                            ),
                            border = BorderStroke(1.dp, PipelineCyan.copy(alpha = 0.35f))
                        ) {
                            Column(
                                modifier = Modifier
                                    .fillMaxWidth()
                                    .padding(horizontal = 10.dp, vertical = 8.dp),
                                verticalArrangement = Arrangement.spacedBy(4.dp)
                            ) {
                                Text(
                                    text = "Original Segment AI Prompt",
                                    style = MaterialTheme.typography.labelSmall,
                                    color = PipelineCyan,
                                    fontWeight = FontWeight.SemiBold
                                )
                                Text(
                                    text = aiVisualPrompt.ifBlank { aiKeyword },
                                    style = MaterialTheme.typography.bodySmall,
                                    color = MaterialTheme.colorScheme.onSurface,
                                    maxLines = 2,
                                    overflow = TextOverflow.Ellipsis
                                )
                                if (aiKeyword.isNotBlank() && aiVisualPrompt.isNotBlank() && !aiKeyword.equals(aiVisualPrompt, ignoreCase = true)) {
                                    FlowRow(
                                        horizontalArrangement = Arrangement.spacedBy(6.dp),
                                        verticalArrangement = Arrangement.spacedBy(4.dp)
                                    ) {
                                        FilterChip(
                                            selected = query.trim().equals(aiKeyword, ignoreCase = true),
                                            onClick = {
                                                query = aiKeyword
                                                onSearch(aiKeyword, selectedMediaType, selectedProvider)
                                            },
                                            label = { Text("Use Keyword") },
                                            modifier = Modifier.testTag("replace_use_ai_keyword_chip")
                                        )
                                        FilterChip(
                                            selected = query.trim().equals(aiVisualPrompt.take(100), ignoreCase = true),
                                            onClick = {
                                                val qPrompt = aiVisualPrompt.take(100)
                                                query = qPrompt
                                                onSearch(qPrompt, selectedMediaType, selectedProvider)
                                            },
                                            label = { Text("Use Full AI Prompt") },
                                            modifier = Modifier.testTag("replace_use_ai_visual_chip")
                                        )
                                    }
                                }
                            }
                        }
                    }

                    Row(
                        modifier = Modifier.fillMaxWidth(),
                        horizontalArrangement = Arrangement.spacedBy(8.dp),
                        verticalAlignment = Alignment.CenterVertically
                    ) {
                        OutlinedTextField(
                            value = query,
                            onValueChange = { query = it },
                            label = { Text("Search Prompt (Pexels, Pixabay, Lexica...)") },
                            singleLine = true,
                            modifier = Modifier
                                .weight(1f)
                                .testTag("replace_clip_search_input")
                        )
                        Button(
                            onClick = { onSearch(query, selectedMediaType, selectedProvider) },
                            enabled = !isSearching && !busy,
                            modifier = Modifier
                                .height(54.dp)
                                .testTag("replace_clip_search_button"),
                            colors = ButtonDefaults.buttonColors(containerColor = PipelineCyan)
                        ) {
                            Icon(Icons.Rounded.Search, contentDescription = "Search clips")
                        }
                    }
                }
            }

            // 1-Tap Custom Gemini AI Scene Image Generator
            item {
                Card(
                    shape = MaterialTheme.shapes.small,
                    colors = CardDefaults.cardColors(containerColor = SignalCrimson.copy(alpha = 0.08f)),
                    border = BorderStroke(1.dp, SignalCrimson.copy(alpha = 0.45f))
                ) {
                    Column(
                        modifier = Modifier.padding(12.dp),
                        verticalArrangement = Arrangement.spacedBy(8.dp)
                    ) {
                        Row(verticalAlignment = Alignment.CenterVertically) {
                            Icon(
                                imageVector = Icons.Rounded.AutoAwesome,
                                contentDescription = null,
                                tint = SignalCrimson,
                                modifier = Modifier.size(18.dp)
                            )
                            Spacer(modifier = Modifier.width(6.dp))
                            Text(
                                text = "Generate Exact Scene Image (Gemini AI)",
                                style = MaterialTheme.typography.titleSmall,
                                fontWeight = FontWeight.Bold
                            )
                        }
                        OutlinedTextField(
                            value = aiImagePrompt,
                            onValueChange = { aiImagePrompt = it },
                            label = { Text("Scene Visual Prompt") },
                            minLines = 2,
                            maxLines = 3,
                            modifier = Modifier
                                .fillMaxWidth()
                                .testTag("replace_ai_prompt_input")
                        )
                        FlowRow(
                            horizontalArrangement = Arrangement.spacedBy(6.dp),
                            verticalArrangement = Arrangement.spacedBy(4.dp)
                        ) {
                            listOf(
                                "auto" to "Auto",
                                "cinematic_realistic" to "Cinematic",
                                "3d_pixar" to "3D Pixar",
                                "anime_studio" to "Anime",
                                "dark_horror" to "Horror",
                                "spiritual_divine" to "Spiritual"
                            ).forEach { (id, label) ->
                                FilterChip(
                                    selected = aiArtStyle == id,
                                    onClick = { aiArtStyle = id },
                                    label = { Text(label) },
                                    modifier = Modifier.testTag("replace_ai_style_$id")
                                )
                            }
                        }
                        Button(
                            onClick = {
                                onReplace(
                                    ReplaceSceneMediaRequest(
                                        generateWithAi = true,
                                        aiPrompt = aiImagePrompt.trim().takeIf { it.isNotBlank() },
                                        visualArtStyle = aiArtStyle,
                                        updatedKeyword = query.trim().takeIf { it.isNotBlank() },
                                        autoRerender = autoRerender
                                    )
                                )
                            },
                            enabled = !busy,
                            modifier = Modifier
                                .fillMaxWidth()
                                .height(48.dp)
                                .testTag("replace_clip_generate_ai_button"),
                            colors = ButtonDefaults.buttonColors(containerColor = SignalCrimson)
                        ) {
                            Icon(
                                imageVector = Icons.Rounded.AutoAwesome,
                                contentDescription = null,
                                modifier = Modifier.size(18.dp)
                            )
                            Spacer(modifier = Modifier.width(8.dp))
                            Text(
                                text = "Generate AI Image for Scene ${scene.sceneNumber}",
                                fontWeight = FontWeight.SemiBold
                            )
                        }
                    }
                }
            }

            // Replace ONLY this scene from user's device (Photo or Video Clip)
            item {
                Card(
                    shape = MaterialTheme.shapes.small,
                    colors = CardDefaults.cardColors(containerColor = MaterialTheme.colorScheme.surfaceVariant.copy(alpha = 0.6f)),
                    border = BorderStroke(1.dp, PipelineCyan.copy(alpha = 0.45f))
                ) {
                    Column(
                        modifier = Modifier.padding(12.dp),
                        verticalArrangement = Arrangement.spacedBy(10.dp)
                    ) {
                        Button(
                            onClick = {
                                photoPickerLauncher.launch(
                                    PickVisualMediaRequest(ActivityResultContracts.PickVisualMedia.ImageAndVideo)
                                )
                            },
                            enabled = !busy,
                            modifier = Modifier
                                .fillMaxWidth()
                                .height(48.dp)
                                .testTag("replace_clip_gallery_button"),
                            colors = ButtonDefaults.buttonColors(containerColor = PipelineCyan)
                        ) {
                            Icon(
                                imageVector = Icons.Rounded.PhotoLibrary,
                                contentDescription = null,
                                modifier = Modifier.size(18.dp)
                            )
                            Spacer(modifier = Modifier.width(8.dp))
                            Text(
                                if (isEncodingLocal) "Preparing Selected Media..."
                                else "Replace Scene ${scene.sceneNumber} from Device (Photo / Video)",
                                fontWeight = FontWeight.SemiBold
                            )
                        }

                        Row(
                            modifier = Modifier.fillMaxWidth(),
                            horizontalArrangement = Arrangement.SpaceBetween,
                            verticalAlignment = Alignment.CenterVertically
                        ) {
                            Column(modifier = Modifier.weight(1f)) {
                                Text("Auto Re-Render After Swap", style = MaterialTheme.typography.titleSmall)
                                Text(
                                    text = if (autoRerender)
                                        "Replaces ONLY Scene ${scene.sceneNumber} and rebuilds MP4 keeping all other scenes unchanged"
                                    else
                                        "Swaps ONLY Scene ${scene.sceneNumber} so you can change more clips before rendering",
                                    style = MaterialTheme.typography.bodySmall,
                                    color = MaterialTheme.colorScheme.onSurfaceVariant
                                )
                            }
                            Switch(
                                checked = autoRerender,
                                onCheckedChange = { autoRerender = it },
                                modifier = Modifier.testTag("replace_clip_auto_rerender_switch")
                            )
                        }
                    }
                }
            }

            // Media Type & Connected Source Filter Chips
            item {
                Column(verticalArrangement = Arrangement.spacedBy(6.dp)) {
                    Row(
                        modifier = Modifier.fillMaxWidth(),
                        horizontalArrangement = Arrangement.spacedBy(8.dp)
                    ) {
                        REPLACE_MEDIA_TYPES.forEach { (id, label) ->
                            FilterChip(
                                selected = selectedMediaType == id,
                                onClick = {
                                    selectedMediaType = id
                                    onSearch(query, id, selectedProvider)
                                },
                                label = { Text(label) },
                                modifier = Modifier.testTag("replace_type_$id")
                            )
                        }
                    }
                    FlowRow(
                        horizontalArrangement = Arrangement.spacedBy(6.dp),
                        verticalArrangement = Arrangement.spacedBy(4.dp)
                    ) {
                        activeProviders.forEach { (id, label) ->
                            FilterChip(
                                selected = selectedProvider == id,
                                onClick = {
                                    selectedProvider = id
                                    onSearch(query, selectedMediaType, id)
                                },
                                label = { Text(label) },
                                modifier = Modifier.testTag("replace_provider_$id")
                            )
                        }
                    }
                }
            }

            // Status / Replacing indicator
            if (busy) {
                item {
                    Row(
                        modifier = Modifier
                            .fillMaxWidth()
                            .padding(vertical = 12.dp),
                        horizontalArrangement = Arrangement.Center,
                        verticalAlignment = Alignment.CenterVertically
                    ) {
                        CircularProgressIndicator(modifier = Modifier.size(22.dp), strokeWidth = 2.5.dp)
                        Spacer(modifier = Modifier.width(10.dp))
                        Text(
                            text = if (isEncodingLocal) "Uploading clip from gallery..." else "Replacing Scene ${scene.sceneNumber} clip...",
                            style = MaterialTheme.typography.titleSmall,
                            color = PipelineCyan
                        )
                    }
                }
            }

            // Results grid
            if (isSearching) {
                item {
                    Column(
                        modifier = Modifier
                            .fillMaxWidth()
                            .padding(vertical = 28.dp),
                        horizontalAlignment = Alignment.CenterHorizontally,
                        verticalArrangement = Arrangement.spacedBy(10.dp)
                    ) {
                        CircularProgressIndicator()
                        Text(
                            text = "Searching Pexels, Pixabay, Lexica AI & open sources...",
                            style = MaterialTheme.typography.bodySmall,
                            color = MaterialTheme.colorScheme.onSurfaceVariant
                        )
                    }
                }
            } else if (candidateRows.isEmpty()) {
                item {
                    Card(
                        shape = MaterialTheme.shapes.small,
                        colors = CardDefaults.cardColors(containerColor = MaterialTheme.colorScheme.surfaceVariant.copy(alpha = 0.4f))
                    ) {
                        Column(
                            modifier = Modifier
                                .fillMaxWidth()
                                .padding(20.dp),
                            horizontalAlignment = Alignment.CenterHorizontally,
                            verticalArrangement = Arrangement.spacedBy(6.dp)
                        ) {
                            Text("No matching clips found", style = MaterialTheme.typography.titleSmall)
                            Text(
                                text = "Try simpler English keywords, switch Source to All Sources, or pick a photo/clip from your gallery.",
                                style = MaterialTheme.typography.bodySmall,
                                color = MaterialTheme.colorScheme.onSurfaceVariant
                            )
                        }
                    }
                }
            } else {
                item {
                    val queriedSummary = searchResults?.sourcesQueried?.joinToString(" • ").orEmpty()
                    Text(
                        text = "Tap any clip to replace Scene ${scene.sceneNumber} (${candidates.size} matches${if (queriedSummary.isNotBlank()) " • $queriedSummary" else ""})",
                        style = MaterialTheme.typography.labelLarge,
                        color = StudioEmerald
                    )
                }

                items(candidateRows) { pair ->
                    Row(
                        modifier = Modifier.fillMaxWidth(),
                        horizontalArrangement = Arrangement.spacedBy(10.dp)
                    ) {
                        pair.forEach { option ->
                            ReplacementCandidateTile(
                                option = option,
                                enabled = !busy,
                                onClick = {
                                    onReplace(
                                        ReplaceSceneMediaRequest(
                                            downloadUrl = option.downloadUrl,
                                            originalUrl = option.originalUrl,
                                            previewImageUrl = option.previewImageUrl,
                                            provider = option.provider,
                                            externalId = option.externalId,
                                            mediaType = option.mediaType,
                                            width = option.width.takeIf { it >= 100 },
                                            height = option.height.takeIf { it >= 100 },
                                            durationSec = option.durationSec,
                                            authorName = option.authorName,
                                            sourceLabel = option.sourceLabel,
                                            updatedKeyword = query.trim().takeIf { it.isNotBlank() },
                                            autoRerender = autoRerender
                                        )
                                    )
                                },
                                modifier = Modifier.weight(1f)
                            )
                        }
                        if (pair.size == 1) {
                            Spacer(modifier = Modifier.weight(1f))
                        }
                    }
                }
            }

            item { Spacer(modifier = Modifier.height(20.dp)) }
        }
    }
}

@Composable
private fun ReplacementCandidateTile(
    option: ReplacementMediaOptionDto,
    enabled: Boolean,
    onClick: () -> Unit,
    modifier: Modifier = Modifier
) {
    val isVideo = option.mediaType == "video"
    Card(
        modifier = modifier
            .clip(MaterialTheme.shapes.small)
            .clickable(enabled = enabled, onClick = onClick)
            .testTag("replace_candidate_${option.externalId}"),
        shape = MaterialTheme.shapes.small,
        colors = CardDefaults.cardColors(containerColor = MaterialTheme.colorScheme.surfaceVariant),
        border = BorderStroke(1.dp, MaterialTheme.colorScheme.outline.copy(alpha = 0.65f))
    ) {
        Column {
            Box(
                modifier = Modifier
                    .fillMaxWidth()
                    .aspectRatio(16f / 10f)
                    .background(Color(0xFF0E1117))
            ) {
                AsyncImage(
                    model = option.previewImageUrl.ifBlank { option.downloadUrl },
                    contentDescription = option.titleOrTags.ifBlank { "Replacement visual candidate" },
                    contentScale = ContentScale.Crop,
                    modifier = Modifier.fillMaxSize()
                )
                // Media Type Pill (top-left)
                Row(
                    modifier = Modifier
                        .align(Alignment.TopStart)
                        .padding(6.dp)
                        .background(
                            color = (if (isVideo) SignalCrimson else PipelineCyan).copy(alpha = 0.9f),
                            shape = RoundedCornerShape(6.dp)
                        )
                        .padding(horizontal = 6.dp, vertical = 2.dp),
                    verticalAlignment = Alignment.CenterVertically
                ) {
                    Icon(
                        imageVector = if (isVideo) Icons.Rounded.Videocam else Icons.Rounded.Image,
                        contentDescription = null,
                        tint = Color.White,
                        modifier = Modifier.size(12.dp)
                    )
                    Spacer(modifier = Modifier.width(3.dp))
                    Text(
                        text = if (isVideo && option.durationSec > 0.5) "${option.durationSec.toInt()}s" else if (isVideo) "VID" else "IMG",
                        style = MaterialTheme.typography.labelSmall,
                        color = Color.White,
                        fontWeight = FontWeight.Bold
                    )
                }

                // Source Badge (top-right)
                Box(
                    modifier = Modifier
                        .align(Alignment.TopEnd)
                        .padding(6.dp)
                        .background(
                            color = Color.Black.copy(alpha = 0.72f),
                            shape = RoundedCornerShape(6.dp)
                        )
                        .padding(horizontal = 6.dp, vertical = 2.dp)
                ) {
                    Text(
                        text = option.sourceLabel.ifBlank { option.provider.uppercase() },
                        style = MaterialTheme.typography.labelSmall,
                        color = Color.White,
                        maxLines = 1
                    )
                }
            }

            Column(
                modifier = Modifier.padding(8.dp),
                verticalArrangement = Arrangement.spacedBy(2.dp)
            ) {
                Text(
                    text = option.titleOrTags.ifBlank { "Stock Visual" },
                    style = MaterialTheme.typography.labelMedium,
                    maxLines = 1,
                    overflow = TextOverflow.Ellipsis
                )
                Text(
                    text = "Tap to use • ${option.authorName.ifBlank { option.sourceLabel }}",
                    style = MaterialTheme.typography.labelSmall,
                    color = MaterialTheme.colorScheme.onSurfaceVariant,
                    maxLines = 1,
                    overflow = TextOverflow.Ellipsis
                )
            }
        }
    }
}

private data class EncodedLocalMedia(
    val base64: String,
    val mimeType: String,
    val mediaType: String
)

private fun encodePickedMediaForUpload(context: Context, uri: Uri): Result<EncodedLocalMedia> = runCatching {
    val resolver = context.contentResolver
    val detectedMime = (resolver.getType(uri) ?: "image/jpeg").lowercase()
    val isVideo = detectedMime.startsWith("video/")

    if (isVideo) {
        val raw = resolver.openInputStream(uri)?.use { it.readBytes() }
            ?: throw IllegalStateException("Could not open selected video clip.")
        if (raw.size > 11_500_000) {
            throw IllegalArgumentException("Selected video clip exceeds 11.5 MB. Trim to a shorter clip or select a photo.")
        }
        EncodedLocalMedia(
            base64 = Base64.encodeToString(raw, Base64.NO_WRAP),
            mimeType = "video/mp4",
            mediaType = "video"
        )
    } else {
        // Decode & scale image to max 1600px JPEG for crisp fast cloud upload
        val boundsOpts = BitmapFactory.Options().apply { inJustDecodeBounds = true }
        resolver.openInputStream(uri)?.use { BitmapFactory.decodeStream(it, null, boundsOpts) }
        val maxDim = max(boundsOpts.outWidth, boundsOpts.outHeight).coerceAtLeast(1)
        var sampleSize = 1
        while (maxDim / sampleSize > 1600) {
            sampleSize *= 2
        }
        val decodeOpts = BitmapFactory.Options().apply { inSampleSize = sampleSize }
        val bitmap = resolver.openInputStream(uri)?.use { BitmapFactory.decodeStream(it, null, decodeOpts) }
            ?: throw IllegalStateException("Could not decode selected photo.")
        val out = ByteArrayOutputStream()
        bitmap.compress(Bitmap.CompressFormat.JPEG, 86, out)
        bitmap.recycle()
        val bytes = out.toByteArray()
        if (bytes.size > 10 * 1024 * 1024) {
            throw IllegalArgumentException("Selected image is too large (> 10 MB).")
        }
        EncodedLocalMedia(
            base64 = Base64.encodeToString(bytes, Base64.NO_WRAP),
            mimeType = "image/jpeg",
            mediaType = "image"
        )
    }
}
