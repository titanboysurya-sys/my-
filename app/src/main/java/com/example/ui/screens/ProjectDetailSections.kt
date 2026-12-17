package com.example.ui.screens

import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.ColumnScope
import androidx.compose.foundation.layout.ExperimentalLayoutApi
import androidx.compose.foundation.layout.FlowRow
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.aspectRatio
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.rounded.CalendarMonth
import androidx.compose.material.icons.rounded.CheckCircle
import androidx.compose.material.icons.rounded.CloudUpload
import androidx.compose.material.icons.rounded.Download
import androidx.compose.material.icons.rounded.ExpandLess
import androidx.compose.material.icons.rounded.ExpandMore
import androidx.compose.material.icons.rounded.Movie
import androidx.compose.material.icons.rounded.Refresh
import androidx.compose.material.icons.rounded.Save
import androidx.compose.material.icons.rounded.Schedule
import androidx.compose.material.icons.rounded.Share
import androidx.compose.material.icons.rounded.SmartDisplay
import androidx.compose.material.icons.rounded.SwapHoriz
import androidx.compose.material.icons.rounded.VerifiedUser
import androidx.compose.material.icons.rounded.WarningAmber
import androidx.compose.material3.Button
import androidx.compose.material3.ButtonDefaults
import androidx.compose.material3.Card
import androidx.compose.material3.CardDefaults
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material3.FilterChip
import androidx.compose.material3.HorizontalDivider
import androidx.compose.material3.Icon
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedButton
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.vector.ImageVector
import androidx.compose.ui.layout.ContentScale
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import coil.compose.AsyncImage
import com.example.core.database.CachedYouTubeChannelEntity
import com.example.core.network.MediaAssetDto
import com.example.core.network.ProjectDto
import com.example.core.network.SceneDto
import com.example.ui.components.StatusPill
import com.example.ui.components.format24hTo12hDisplay
import com.example.ui.components.formatHourMinute24
import com.example.ui.components.formatIsoToLocalDisplay
import com.example.ui.components.formatLocalDateSummary
import com.example.ui.theme.PipelineCyan
import com.example.ui.theme.SignalCrimson
import com.example.ui.theme.StudioAmber
import com.example.ui.theme.StudioEmerald

@Composable
internal fun CollapsibleStudioCard(
    title: String,
    subtitle: String,
    icon: ImageVector,
    iconTint: Color,
    expanded: Boolean,
    onToggle: () -> Unit,
    testTag: String,
    accentBorderColor: Color? = null,
    content: @Composable ColumnScope.() -> Unit
) {
    Card(
        shape = MaterialTheme.shapes.medium,
        colors = CardDefaults.cardColors(containerColor = MaterialTheme.colorScheme.surface),
        border = BorderStroke(
            width = if (accentBorderColor != null) 1.5.dp else 1.dp,
            color = accentBorderColor ?: MaterialTheme.colorScheme.outline
        )
    ) {
        Column(
            modifier = Modifier.padding(16.dp),
            verticalArrangement = Arrangement.spacedBy(12.dp)
        ) {
            Row(
                modifier = Modifier
                    .fillMaxWidth()
                    .heightIn(min = 48.dp)
                    .clickable(onClick = onToggle)
                    .testTag(testTag),
                horizontalArrangement = Arrangement.SpaceBetween,
                verticalAlignment = Alignment.CenterVertically
            ) {
                Row(
                    verticalAlignment = Alignment.CenterVertically,
                    modifier = Modifier.weight(1f)
                ) {
                    Icon(imageVector = icon, contentDescription = null, tint = iconTint)
                    Spacer(modifier = Modifier.width(10.dp))
                    Column {
                        Text(
                            text = title,
                            style = MaterialTheme.typography.titleMedium,
                            maxLines = 1,
                            overflow = TextOverflow.Ellipsis
                        )
                        Text(
                            text = subtitle,
                            style = MaterialTheme.typography.bodySmall,
                            color = MaterialTheme.colorScheme.onSurfaceVariant,
                            maxLines = 1,
                            overflow = TextOverflow.Ellipsis
                        )
                    }
                }
                Spacer(modifier = Modifier.width(8.dp))
                Icon(
                    imageVector = if (expanded) Icons.Rounded.ExpandLess else Icons.Rounded.ExpandMore,
                    contentDescription = if (expanded) "Collapse $title" else "Expand $title",
                    tint = MaterialTheme.colorScheme.onSurfaceVariant
                )
            }

            if (expanded) {
                HorizontalDivider()
                content()
            }
        }
    }
}

@Composable
internal fun ProjectVideoPreviewCard(
    project: ProjectDto,
    videoUrl: String,
    isDownloading: Boolean = false,
    downloadProgressPercent: Int? = null,
    onDownload: () -> Unit,
    onShare: () -> Unit
) {
    Card(
        shape = MaterialTheme.shapes.medium,
        colors = CardDefaults.cardColors(containerColor = MaterialTheme.colorScheme.surface),
        border = BorderStroke(
            1.dp,
            if (project.status == "ready_for_review") StudioAmber else MaterialTheme.colorScheme.outline
        )
    ) {
        Column(
            modifier = Modifier.padding(12.dp),
            verticalArrangement = Arrangement.spacedBy(10.dp)
        ) {
            Row(
                modifier = Modifier.fillMaxWidth(),
                horizontalArrangement = Arrangement.SpaceBetween,
                verticalAlignment = Alignment.CenterVertically
            ) {
                Text("Rendered Video Preview", style = MaterialTheme.typography.titleMedium)
                StatusPill(status = project.status)
            }

            Media3VideoPlayer(videoUrl = videoUrl, format = project.format)

            Row(
                modifier = Modifier.fillMaxWidth(),
                horizontalArrangement = Arrangement.spacedBy(8.dp)
            ) {
                Button(
                    onClick = onDownload,
                    enabled = !isDownloading,
                    modifier = Modifier
                        .weight(1.35f)
                        .height(48.dp)
                        .testTag("project_download_mp4_button"),
                    colors = ButtonDefaults.buttonColors(containerColor = PipelineCyan)
                ) {
                    if (isDownloading) {
                        CircularProgressIndicator(
                            modifier = Modifier.size(18.dp),
                            strokeWidth = 2.dp,
                            color = MaterialTheme.colorScheme.onPrimary
                        )
                        Spacer(modifier = Modifier.width(8.dp))
                        val label = if (downloadProgressPercent != null && downloadProgressPercent > 0) {
                            "Saving $downloadProgressPercent%..."
                        } else {
                            "Saving to Gallery..."
                        }
                        Text(label, fontWeight = FontWeight.SemiBold, maxLines = 1)
                    } else {
                        Icon(Icons.Rounded.Download, contentDescription = null, modifier = Modifier.size(18.dp))
                        Spacer(modifier = Modifier.width(6.dp))
                        Text("Download MP4", fontWeight = FontWeight.SemiBold)
                    }
                }

                OutlinedButton(
                    onClick = onShare,
                    modifier = Modifier
                        .weight(0.85f)
                        .height(48.dp)
                        .testTag("project_share_video_button")
                ) {
                    Icon(Icons.Rounded.Share, contentDescription = null, modifier = Modifier.size(18.dp))
                    Spacer(modifier = Modifier.width(6.dp))
                    Text("Share")
                }
            }
        }
    }
}

@OptIn(ExperimentalLayoutApi::class)
@Composable
internal fun ProjectPublishCardContent(
    isAwaitingReview: Boolean,
    isLoading: Boolean,
    publishTitle: String,
    publishDescription: String,
    publishTagsCsv: String,
    publishPrivacy: String,
    channels: List<CachedYouTubeChannelEntity>,
    selectedChannelId: String?,
    schedulePublishLater: Boolean,
    scheduledDateMillis: Long,
    scheduledHour: Int,
    scheduledMinute: Int,
    computedPublishAtIso: String?,
    onTitleChange: (String) -> Unit,
    onDescriptionChange: (String) -> Unit,
    onTagsChange: (String) -> Unit,
    onPrivacyChange: (String) -> Unit,
    onSelectChannel: (String) -> Unit,
    onScheduleLaterChange: (Boolean) -> Unit,
    onPickDate: () -> Unit,
    onPickTime: () -> Unit,
    onPublishClick: () -> Unit
) {
    Column(verticalArrangement = Arrangement.spacedBy(12.dp)) {
        OutlinedTextField(
            value = publishTitle,
            onValueChange = onTitleChange,
            label = { Text("YouTube Video Title") },
            singleLine = true,
            modifier = Modifier
                .fillMaxWidth()
                .testTag("publish_title_input")
        )

        OutlinedTextField(
            value = publishDescription,
            onValueChange = onDescriptionChange,
            label = { Text("YouTube Description") },
            minLines = 2,
            maxLines = 4,
            modifier = Modifier
                .fillMaxWidth()
                .testTag("publish_description_input")
        )

        OutlinedTextField(
            value = publishTagsCsv,
            onValueChange = onTagsChange,
            label = { Text("Tags (comma-separated)") },
            singleLine = true,
            modifier = Modifier.fillMaxWidth()
        )

        if (channels.isNotEmpty()) {
            Text("Target YouTube Channel", style = MaterialTheme.typography.labelLarge)
            FlowRow(
                horizontalArrangement = Arrangement.spacedBy(8.dp),
                verticalArrangement = Arrangement.spacedBy(6.dp)
            ) {
                channels.forEach { ch ->
                    FilterChip(
                        selected = selectedChannelId == ch.id,
                        onClick = { onSelectChannel(ch.id) },
                        leadingIcon = {
                            Icon(Icons.Rounded.SmartDisplay, contentDescription = null, modifier = Modifier.size(16.dp))
                        },
                        label = { Text(ch.channelName) }
                    )
                }
            }
        } else {
            Text(
                text = "Connect a YouTube channel in Settings -> YouTube before pushing.",
                style = MaterialTheme.typography.bodySmall,
                color = StudioAmber
            )
        }

        Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
            FilterChip(
                selected = !schedulePublishLater,
                onClick = { onScheduleLaterChange(false) },
                label = { Text("Publish Now") }
            )
            FilterChip(
                selected = schedulePublishLater,
                onClick = { onScheduleLaterChange(true) },
                label = { Text("Schedule Date & Time") }
            )
        }

        if (schedulePublishLater) {
            Row(
                modifier = Modifier.fillMaxWidth(),
                horizontalArrangement = Arrangement.spacedBy(8.dp)
            ) {
                OutlinedButton(
                    onClick = onPickDate,
                    modifier = Modifier.weight(1f).height(48.dp)
                ) {
                    Icon(Icons.Rounded.CalendarMonth, contentDescription = null, modifier = Modifier.size(18.dp))
                    Spacer(modifier = Modifier.width(6.dp))
                    Text(formatLocalDateSummary(scheduledDateMillis), maxLines = 1)
                }
                OutlinedButton(
                    onClick = onPickTime,
                    modifier = Modifier.weight(0.85f).height(48.dp)
                ) {
                    Icon(Icons.Rounded.Schedule, contentDescription = null, modifier = Modifier.size(18.dp))
                    Spacer(modifier = Modifier.width(6.dp))
                    Text(format24hTo12hDisplay(formatHourMinute24(scheduledHour, scheduledMinute)))
                }
            }
            formatIsoToLocalDisplay(computedPublishAtIso)?.let { label ->
                Text(
                    text = "Scheduled publish time: $label",
                    style = MaterialTheme.typography.bodySmall,
                    color = PipelineCyan
                )
            }
        } else {
            Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                listOf("private" to "Private", "unlisted" to "Unlisted", "public" to "Public").forEach { (p, label) ->
                    FilterChip(
                        selected = publishPrivacy == p,
                        onClick = { onPrivacyChange(p) },
                        label = { Text(label) }
                    )
                }
            }
        }

        Button(
            onClick = onPublishClick,
            enabled = !isLoading && channels.isNotEmpty(),
            modifier = Modifier
                .fillMaxWidth()
                .height(52.dp)
                .testTag("approve_push_youtube_button"),
            colors = ButtonDefaults.buttonColors(
                containerColor = if (isAwaitingReview) StudioEmerald else SignalCrimson
            )
        ) {
            Icon(Icons.Rounded.CloudUpload, contentDescription = null)
            Spacer(modifier = Modifier.width(8.dp))
            Text(
                text = if (isAwaitingReview) "Approve & Push to YouTube" else "Upload to YouTube Now",
                style = MaterialTheme.typography.titleMedium
            )
        }
    }
}

@Composable
internal fun ProjectScriptEditorContent(
    scriptText: String,
    isAwaitingScriptApproval: Boolean = false,
    verificationVerified: Boolean? = null,
    verificationConfidence: Int? = null,
    verificationIssues: List<String> = emptyList(),
    correctedFactsNote: String = "",
    onScriptChange: (String) -> Unit,
    onSave: () -> Unit,
    onRegenerate: () -> Unit,
    onApproveAndContinue: () -> Unit
) {
    Column(verticalArrangement = Arrangement.spacedBy(10.dp)) {
        if (verificationVerified != null || isAwaitingScriptApproval) {
            val isVerifiedOk = verificationVerified == true
            val accent = if (isVerifiedOk) StudioEmerald else StudioAmber
            Surface(
                color = accent.copy(alpha = 0.12f),
                shape = RoundedCornerShape(10.dp),
                border = BorderStroke(1.dp, accent.copy(alpha = 0.45f)),
                modifier = Modifier
                    .fillMaxWidth()
                    .testTag("script_verification_banner")
            ) {
                Column(
                    modifier = Modifier.padding(12.dp),
                    verticalArrangement = Arrangement.spacedBy(6.dp)
                ) {
                    Row(
                        verticalAlignment = Alignment.CenterVertically,
                        horizontalArrangement = Arrangement.spacedBy(8.dp)
                    ) {
                        Icon(
                            imageVector = if (isVerifiedOk) Icons.Rounded.VerifiedUser else Icons.Rounded.WarningAmber,
                            contentDescription = null,
                            tint = accent,
                            modifier = Modifier.size(18.dp)
                        )
                        Text(
                            text = when {
                                isVerifiedOk && verificationConfidence != null ->
                                    "Verified Accurate & Complete ($verificationConfidence% confidence)"
                                verificationConfidence != null ->
                                    "Paused Before Video Creation ($verificationConfidence% confidence)"
                                else ->
                                    "Script Review Required Before Video Creation"
                            },
                            style = MaterialTheme.typography.titleSmall,
                            fontWeight = FontWeight.SemiBold,
                            color = accent
                        )
                    }
                    if (!isVerifiedOk && isAwaitingScriptApproval) {
                        Text(
                            text = "No video scenes or voiceover were created yet. Review or regenerate below, then tap Approve to start rendering.",
                            style = MaterialTheme.typography.bodySmall,
                            color = MaterialTheme.colorScheme.onSurfaceVariant
                        )
                    }
                    verificationIssues.forEach { issue ->
                        Text(
                            text = "• $issue",
                            style = MaterialTheme.typography.bodySmall,
                            color = MaterialTheme.colorScheme.onSurface
                        )
                    }
                    if (correctedFactsNote.isNotBlank()) {
                        Text(
                            text = "Fact note: $correctedFactsNote",
                            style = MaterialTheme.typography.bodySmall,
                            color = PipelineCyan
                        )
                    }
                }
            }
        }

        OutlinedTextField(
            value = scriptText,
            onValueChange = onScriptChange,
            label = { Text("Spoken Narration Script") },
            minLines = 5,
            maxLines = 12,
            modifier = Modifier
                .fillMaxWidth()
                .testTag("script_editor_input")
        )

        Row(
            modifier = Modifier.fillMaxWidth(),
            horizontalArrangement = Arrangement.spacedBy(8.dp)
        ) {
            OutlinedButton(
                onClick = onSave,
                modifier = Modifier
                    .weight(1f)
                    .height(48.dp)
                    .testTag("script_save_button")
            ) {
                Icon(Icons.Rounded.Save, contentDescription = null, modifier = Modifier.size(16.dp))
                Spacer(modifier = Modifier.width(6.dp))
                Text("Save")
            }
            OutlinedButton(
                onClick = onRegenerate,
                modifier = Modifier
                    .weight(1f)
                    .height(48.dp)
                    .testTag("script_regenerate_button")
            ) {
                Icon(Icons.Rounded.Refresh, contentDescription = null, modifier = Modifier.size(16.dp))
                Spacer(modifier = Modifier.width(6.dp))
                Text("Regenerate")
            }
        }

        Button(
            onClick = onApproveAndContinue,
            modifier = Modifier
                .fillMaxWidth()
                .height(48.dp)
                .testTag("script_approve_continue_button"),
            colors = ButtonDefaults.buttonColors(containerColor = StudioEmerald)
        ) {
            Icon(Icons.Rounded.CheckCircle, contentDescription = null)
            Spacer(modifier = Modifier.width(8.dp))
            Text("Approve Script & Continue Production")
        }
    }
}

@Composable
internal fun ProjectSceneItemCard(
    scene: SceneDto,
    sceneAsset: MediaAssetDto?,
    onReplaceClipClick: () -> Unit
) {
    Card(
        shape = MaterialTheme.shapes.medium,
        colors = CardDefaults.cardColors(containerColor = MaterialTheme.colorScheme.surface),
        border = BorderStroke(1.dp, MaterialTheme.colorScheme.outline.copy(alpha = 0.65f))
    ) {
        Row(
            modifier = Modifier
                .fillMaxWidth()
                .padding(12.dp),
            horizontalArrangement = Arrangement.spacedBy(12.dp),
            verticalAlignment = Alignment.CenterVertically
        ) {
            Box(
                modifier = Modifier
                    .width(96.dp)
                    .aspectRatio(16f / 10f)
                    .clip(MaterialTheme.shapes.small)
                    .background(MaterialTheme.colorScheme.surfaceVariant),
                contentAlignment = Alignment.Center
            ) {
                if (!sceneAsset?.signedPreviewUrl.isNullOrBlank()) {
                    AsyncImage(
                        model = sceneAsset?.signedPreviewUrl,
                        contentDescription = "Scene ${scene.sceneNumber} visual preview",
                        contentScale = ContentScale.Crop,
                        modifier = Modifier.fillMaxWidth()
                    )
                } else {
                    Icon(
                        imageVector = Icons.Rounded.Movie,
                        contentDescription = null,
                        tint = PipelineCyan
                    )
                }
            }

            Column(
                modifier = Modifier.weight(1f),
                verticalArrangement = Arrangement.spacedBy(6.dp)
            ) {
                Row(
                    modifier = Modifier.fillMaxWidth(),
                    horizontalArrangement = Arrangement.SpaceBetween,
                    verticalAlignment = Alignment.CenterVertically
                ) {
                    Text(
                        text = "Scene ${scene.sceneNumber} • ${scene.duration}s",
                        style = MaterialTheme.typography.titleSmall,
                        fontWeight = FontWeight.SemiBold
                    )
                    if (sceneAsset != null) {
                        Surface(
                            color = PipelineCyan.copy(alpha = 0.14f),
                            shape = RoundedCornerShape(999.dp)
                        ) {
                            Text(
                                text = "${if (sceneAsset.mediaType == "video") "VID" else "IMG"} • ${sceneAsset.sourceLabel ?: sceneAsset.provider}",
                                style = MaterialTheme.typography.labelSmall,
                                color = PipelineCyan,
                                fontWeight = FontWeight.SemiBold,
                                maxLines = 1,
                                overflow = TextOverflow.Ellipsis,
                                modifier = Modifier.padding(horizontal = 8.dp, vertical = 2.dp)
                            )
                        }
                    }
                }

                Text(
                    text = scene.narration,
                    style = MaterialTheme.typography.bodySmall,
                    color = MaterialTheme.colorScheme.onSurfaceVariant,
                    maxLines = 2,
                    overflow = TextOverflow.Ellipsis
                )

                OutlinedButton(
                    onClick = onReplaceClipClick,
                    modifier = Modifier
                        .fillMaxWidth()
                        .height(48.dp)
                        .testTag("replace_scene_clip_${scene.sceneNumber}"),
                    border = BorderStroke(1.dp, PipelineCyan.copy(alpha = 0.65f))
                ) {
                    Icon(
                        imageVector = Icons.Rounded.SwapHoriz,
                        contentDescription = null,
                        tint = PipelineCyan,
                        modifier = Modifier.size(18.dp)
                    )
                    Spacer(modifier = Modifier.width(6.dp))
                    Text("Replace Clip", color = PipelineCyan, fontWeight = FontWeight.SemiBold)
                }
            }
        }
    }
}
