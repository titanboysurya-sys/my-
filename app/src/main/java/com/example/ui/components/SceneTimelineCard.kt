package com.example.ui.components

import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.aspectRatio
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.lazy.LazyRow
import androidx.compose.foundation.lazy.itemsIndexed
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.rounded.Image
import androidx.compose.material.icons.rounded.Movie
import androidx.compose.material.icons.rounded.SwapHoriz
import androidx.compose.material.icons.rounded.Videocam
import androidx.compose.material.icons.rounded.ViewTimeline
import androidx.compose.material3.Card
import androidx.compose.material3.CardDefaults
import androidx.compose.material3.Icon
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.remember
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.layout.ContentScale
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import coil.compose.AsyncImage
import com.example.core.network.MediaAssetDto
import com.example.core.network.SceneDto
import com.example.ui.theme.PipelineCyan
import com.example.ui.theme.SignalCrimson
import com.example.ui.theme.StudioAmber

private data class TimelineSegmentItem(
    val scene: SceneDto,
    val asset: MediaAssetDto?,
    val startSec: Double,
    val endSec: Double
)

@Composable
fun SceneTimelineCard(
    scenes: List<SceneDto>,
    mediaAssets: List<MediaAssetDto>,
    selectedSceneId: String?,
    onSelectSegmentToReplace: (SceneDto) -> Unit,
    modifier: Modifier = Modifier
) {
    if (scenes.isEmpty()) return

    val segments = remember(scenes, mediaAssets) {
        val assetMap = mediaAssets
            .filter { !it.sceneId.isNullOrBlank() }
            .associateBy { it.sceneId!! }
        var cursor = 0.0
        scenes.map { sc ->
            val dur = sc.duration.coerceAtLeast(0.5)
            val start = cursor
            val end = cursor + dur
            cursor = end
            TimelineSegmentItem(
                scene = sc,
                asset = assetMap[sc.id],
                startSec = start,
                endSec = end
            )
        }
    }
    val totalDurationSec = segments.lastOrNull()?.endSec ?: 0.0

    Card(
        modifier = modifier
            .fillMaxWidth()
            .testTag("video_timeline_card"),
        shape = MaterialTheme.shapes.medium,
        colors = CardDefaults.cardColors(containerColor = MaterialTheme.colorScheme.surface),
        border = BorderStroke(1.dp, MaterialTheme.colorScheme.outline)
    ) {
        Column(
            modifier = Modifier.padding(vertical = 14.dp),
            verticalArrangement = Arrangement.spacedBy(10.dp)
        ) {
            Row(
                modifier = Modifier
                    .fillMaxWidth()
                    .padding(horizontal = 16.dp),
                horizontalArrangement = Arrangement.SpaceBetween,
                verticalAlignment = Alignment.CenterVertically
            ) {
                Row(
                    verticalAlignment = Alignment.CenterVertically,
                    modifier = Modifier.weight(1f)
                ) {
                    Icon(
                        imageVector = Icons.Rounded.ViewTimeline,
                        contentDescription = null,
                        tint = PipelineCyan,
                        modifier = Modifier.size(22.dp)
                    )
                    Spacer(modifier = Modifier.width(8.dp))
                    Column {
                        Text(
                            text = "Clip Timeline (${scenes.size} Segments)",
                            style = MaterialTheme.typography.titleMedium
                        )
                        Text(
                            text = "Tap any segment on the timeline to replace its clip from Pexels, Pixabay & AI sources",
                            style = MaterialTheme.typography.bodySmall,
                            color = MaterialTheme.colorScheme.onSurfaceVariant
                        )
                    }
                }
                Spacer(modifier = Modifier.width(8.dp))
                Surface(
                    shape = RoundedCornerShape(8.dp),
                    color = PipelineCyan.copy(alpha = 0.14f)
                ) {
                    Text(
                        text = formatTimelineSec(totalDurationSec),
                        style = MaterialTheme.typography.labelMedium,
                        color = PipelineCyan,
                        fontWeight = FontWeight.Bold,
                        modifier = Modifier.padding(horizontal = 8.dp, vertical = 4.dp)
                    )
                }
            }

            LazyRow(
                modifier = Modifier
                    .fillMaxWidth()
                    .testTag("video_timeline_strip"),
                contentPadding = PaddingValues(horizontal = 16.dp),
                horizontalArrangement = Arrangement.spacedBy(10.dp)
            ) {
                itemsIndexed(segments, key = { _, item -> item.scene.id }) { index, item ->
                    TimelineSegmentTile(
                        item = item,
                        isSelected = item.scene.id == selectedSceneId,
                        onClick = { onSelectSegmentToReplace(item.scene) },
                        modifier = Modifier.testTag("timeline_segment_${item.scene.sceneNumber}")
                    )
                }
            }
        }
    }
}

@Composable
private fun TimelineSegmentTile(
    item: TimelineSegmentItem,
    isSelected: Boolean,
    onClick: () -> Unit,
    modifier: Modifier = Modifier
) {
    val scene = item.scene
    val asset = item.asset
    val isVideo = asset?.mediaType == "video"
    val borderColor = when {
        isSelected -> SignalCrimson
        isVideo -> PipelineCyan.copy(alpha = 0.7f)
        else -> MaterialTheme.colorScheme.outline.copy(alpha = 0.8f)
    }

    Column(
        modifier = modifier.width(164.dp),
        verticalArrangement = Arrangement.spacedBy(4.dp)
    ) {
        // Timecode ruler tick above segment
        Row(
            modifier = Modifier.fillMaxWidth(),
            horizontalArrangement = Arrangement.SpaceBetween,
            verticalAlignment = Alignment.CenterVertically
        ) {
            Text(
                text = formatTimelineSec(item.startSec),
                style = MaterialTheme.typography.labelSmall,
                color = PipelineCyan,
                fontWeight = FontWeight.SemiBold
            )
            Text(
                text = "${String.format("%.1f", scene.duration)}s",
                style = MaterialTheme.typography.labelSmall,
                color = MaterialTheme.colorScheme.onSurfaceVariant
            )
        }

        Card(
            modifier = Modifier
                .fillMaxWidth()
                .clip(MaterialTheme.shapes.small)
                .clickable(onClick = onClick),
            shape = MaterialTheme.shapes.small,
            colors = CardDefaults.cardColors(containerColor = MaterialTheme.colorScheme.surfaceVariant),
            border = BorderStroke(if (isSelected) 2.dp else 1.dp, borderColor)
        ) {
            Column {
                Box(
                    modifier = Modifier
                        .fillMaxWidth()
                        .aspectRatio(16f / 10f)
                        .background(Color(0xFF0E1117))
                ) {
                    if (!asset?.signedPreviewUrl.isNullOrBlank()) {
                        AsyncImage(
                            model = asset?.signedPreviewUrl,
                            contentDescription = "Timeline segment ${scene.sceneNumber} preview",
                            contentScale = ContentScale.Crop,
                            modifier = Modifier.fillMaxSize()
                        )
                    } else {
                        Box(
                            modifier = Modifier.fillMaxSize(),
                            contentAlignment = Alignment.Center
                        ) {
                            Icon(
                                imageVector = Icons.Rounded.Movie,
                                contentDescription = "Scene ${scene.sceneNumber} clip",
                                tint = MaterialTheme.colorScheme.onSurfaceVariant.copy(alpha = 0.6f),
                                modifier = Modifier.size(28.dp)
                            )
                        }
                    }

                    // Bottom readability scrim
                    Box(
                        modifier = Modifier
                            .fillMaxWidth()
                            .height(44.dp)
                            .align(Alignment.BottomCenter)
                            .background(
                                Brush.verticalGradient(
                                    listOf(Color.Transparent, Color.Black.copy(alpha = 0.82f))
                                )
                            )
                    )

                    // Scene badge + media type (top-left)
                    Row(
                        modifier = Modifier
                            .align(Alignment.TopStart)
                            .padding(6.dp)
                            .background(
                                color = (if (isVideo) SignalCrimson else StudioAmber).copy(alpha = 0.92f),
                                shape = RoundedCornerShape(5.dp)
                            )
                            .padding(horizontal = 5.dp, vertical = 2.dp),
                        verticalAlignment = Alignment.CenterVertically
                    ) {
                        Icon(
                            imageVector = if (isVideo) Icons.Rounded.Videocam else Icons.Rounded.Image,
                            contentDescription = null,
                            tint = if (isVideo) Color.White else Color(0xFF14110A),
                            modifier = Modifier.size(11.dp)
                        )
                        Spacer(modifier = Modifier.width(3.dp))
                        Text(
                            text = "#${scene.sceneNumber}",
                            style = MaterialTheme.typography.labelSmall,
                            color = if (isVideo) Color.White else Color(0xFF14110A),
                            fontWeight = FontWeight.Bold
                        )
                    }

                    // Source badge (top-right)
                    val sourceLabel = asset?.sourceLabel?.takeIf { it.isNotBlank() }
                        ?: asset?.provider?.takeIf { it.isNotBlank() }?.replaceFirstChar { it.uppercase() }
                    if (sourceLabel != null) {
                        Box(
                            modifier = Modifier
                                .align(Alignment.TopEnd)
                                .padding(6.dp)
                                .background(Color.Black.copy(alpha = 0.72f), RoundedCornerShape(5.dp))
                                .padding(horizontal = 5.dp, vertical = 2.dp)
                        ) {
                            Text(
                                text = sourceLabel,
                                style = MaterialTheme.typography.labelSmall,
                                color = Color.White,
                                maxLines = 1
                            )
                        }
                    }

                    // 1-Tap Replace pill (bottom-right)
                    Row(
                        modifier = Modifier
                            .align(Alignment.BottomEnd)
                            .padding(6.dp)
                            .background(PipelineCyan.copy(alpha = 0.92f), RoundedCornerShape(6.dp))
                            .padding(horizontal = 6.dp, vertical = 3.dp),
                        verticalAlignment = Alignment.CenterVertically
                    ) {
                        Icon(
                            imageVector = Icons.Rounded.SwapHoriz,
                            contentDescription = null,
                            tint = Color(0xFF041318),
                            modifier = Modifier.size(12.dp)
                        )
                        Spacer(modifier = Modifier.width(3.dp))
                        Text(
                            text = "Replace",
                            style = MaterialTheme.typography.labelSmall,
                            color = Color(0xFF041318),
                            fontWeight = FontWeight.Bold
                        )
                    }
                }

                // Track color strip
                Box(
                    modifier = Modifier
                        .fillMaxWidth()
                        .height(3.dp)
                        .background(if (isVideo) PipelineCyan else StudioAmber)
                )

                Column(
                    modifier = Modifier.padding(8.dp),
                    verticalArrangement = Arrangement.spacedBy(2.dp)
                ) {
                    Text(
                        text = scene.primaryKeyword.ifBlank { scene.visualDescription },
                        style = MaterialTheme.typography.labelMedium,
                        fontWeight = FontWeight.SemiBold,
                        maxLines = 1,
                        overflow = TextOverflow.Ellipsis
                    )
                    Text(
                        text = scene.narration,
                        style = MaterialTheme.typography.labelSmall,
                        color = MaterialTheme.colorScheme.onSurfaceVariant,
                        maxLines = 1,
                        overflow = TextOverflow.Ellipsis
                    )
                }
            }
        }
    }
}

private fun formatTimelineSec(sec: Double): String {
    val totalTenths = (sec.coerceAtLeast(0.0) * 10).toInt()
    val wholeSec = totalTenths / 10
    val mins = wholeSec / 60
    val remSec = wholeSec % 60
    return String.format("%d:%02d", mins, remSec)
}
