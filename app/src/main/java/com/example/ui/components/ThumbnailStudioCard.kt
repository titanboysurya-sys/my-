package com.example.ui.components

import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.aspectRatio
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.rounded.AutoAwesome
import androidx.compose.material.icons.rounded.CheckCircle
import androidx.compose.material.icons.rounded.PhotoSizeSelectLarge
import androidx.compose.material3.Button
import androidx.compose.material3.ButtonDefaults
import androidx.compose.material3.Card
import androidx.compose.material3.CardDefaults
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material3.Icon
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedButton
import androidx.compose.material3.OutlinedTextField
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
import androidx.compose.ui.layout.ContentScale
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import coil.compose.AsyncImage
import com.example.core.network.ThumbnailVariationDto
import com.example.ui.theme.PipelineCyan
import com.example.ui.theme.StudioAmber
import com.example.ui.theme.StudioEmerald

@Composable
fun ThumbnailStudioCard(
    defaultHeadline: String,
    currentThumbnailUrl: String?,
    variations: List<ThumbnailVariationDto>,
    isGenerating: Boolean,
    isApplying: Boolean,
    onGenerateVariations: (headline: String) -> Unit,
    onSelectVariation: (storagePath: String) -> Unit
) {
    var headline by remember(defaultHeadline) {
        mutableStateOf(defaultHeadline.take(56))
    }

    Card(
        shape = MaterialTheme.shapes.medium,
        colors = CardDefaults.cardColors(containerColor = MaterialTheme.colorScheme.surface),
        border = BorderStroke(1.dp, MaterialTheme.colorScheme.outline)
    ) {
        Column(
            modifier = Modifier.padding(16.dp),
            verticalArrangement = Arrangement.spacedBy(12.dp)
        ) {
            Row(verticalAlignment = Alignment.CenterVertically) {
                Icon(
                    imageVector = Icons.Rounded.PhotoSizeSelectLarge,
                    contentDescription = null,
                    tint = StudioAmber,
                    modifier = Modifier.size(22.dp)
                )
                Spacer(modifier = Modifier.width(8.dp))
                Column(modifier = Modifier.weight(1f)) {
                    Text("Thumbnail Studio (3 High-CTR Styles)", style = MaterialTheme.typography.titleMedium)
                    Text(
                        text = "Generate Viral Gold, Crimson Impact & Neon Cyber 1280×720 thumbnails from your video",
                        style = MaterialTheme.typography.bodySmall,
                        color = MaterialTheme.colorScheme.onSurfaceVariant
                    )
                }
            }

            if (!currentThumbnailUrl.isNullOrBlank() && variations.isEmpty()) {
                Box(
                    modifier = Modifier
                        .fillMaxWidth()
                        .aspectRatio(16f / 9f)
                        .clip(MaterialTheme.shapes.small)
                ) {
                    AsyncImage(
                        model = currentThumbnailUrl,
                        contentDescription = "Current project thumbnail",
                        contentScale = ContentScale.Crop,
                        modifier = Modifier.fillMaxSize()
                    )
                    Box(
                        modifier = Modifier
                            .align(Alignment.TopStart)
                            .padding(8.dp)
                            .background(Color.Black.copy(alpha = 0.72f), RoundedCornerShape(6.dp))
                            .padding(horizontal = 8.dp, vertical = 4.dp)
                    ) {
                        Text(
                            text = "ACTIVE THUMBNAIL",
                            style = MaterialTheme.typography.labelSmall,
                            color = StudioEmerald,
                            fontWeight = FontWeight.Bold
                        )
                    }
                }
            }

            OutlinedTextField(
                value = headline,
                onValueChange = { if (it.length <= 64) headline = it },
                label = { Text("Thumbnail Big Headline (2-5 punchy words)") },
                placeholder = { Text("e.g., THIS CHANGES EVERYTHING") },
                singleLine = true,
                modifier = Modifier
                    .fillMaxWidth()
                    .testTag("thumbnail_headline_input")
            )

            Button(
                onClick = { onGenerateVariations(headline) },
                enabled = !isGenerating && !isApplying,
                modifier = Modifier
                    .fillMaxWidth()
                    .height(48.dp)
                    .testTag("generate_thumbnails_button"),
                colors = ButtonDefaults.buttonColors(containerColor = StudioAmber, contentColor = Color(0xFF14110A))
            ) {
                if (isGenerating) {
                    CircularProgressIndicator(modifier = Modifier.size(18.dp), strokeWidth = 2.dp, color = Color(0xFF14110A))
                    Spacer(modifier = Modifier.width(8.dp))
                    Text("Rendering 3 High-CTR Thumbnails...", fontWeight = FontWeight.SemiBold)
                } else {
                    Icon(Icons.Rounded.AutoAwesome, contentDescription = null, modifier = Modifier.size(18.dp))
                    Spacer(modifier = Modifier.width(8.dp))
                    Text("Generate 3 Thumbnail Variations", fontWeight = FontWeight.SemiBold)
                }
            }

            if (variations.isNotEmpty()) {
                Column(verticalArrangement = Arrangement.spacedBy(12.dp)) {
                    variations.forEach { variant ->
                        Card(
                            shape = MaterialTheme.shapes.small,
                            colors = CardDefaults.cardColors(containerColor = MaterialTheme.colorScheme.surfaceVariant.copy(alpha = 0.6f)),
                            border = BorderStroke(1.dp, MaterialTheme.colorScheme.outline.copy(alpha = 0.7f))
                        ) {
                            Column(
                                modifier = Modifier.padding(10.dp),
                                verticalArrangement = Arrangement.spacedBy(8.dp)
                            ) {
                                Box(
                                    modifier = Modifier
                                        .fillMaxWidth()
                                        .aspectRatio(16f / 9f)
                                        .clip(MaterialTheme.shapes.small)
                                ) {
                                    AsyncImage(
                                        model = variant.signedUrl,
                                        contentDescription = "${variant.label} thumbnail variation",
                                        contentScale = ContentScale.Crop,
                                        modifier = Modifier.fillMaxSize()
                                    )
                                    Box(
                                        modifier = Modifier
                                            .align(Alignment.TopStart)
                                            .padding(8.dp)
                                            .background(Color.Black.copy(alpha = 0.75f), RoundedCornerShape(6.dp))
                                            .padding(horizontal = 8.dp, vertical = 3.dp)
                                    ) {
                                        Text(
                                            text = "${variant.label} • @ ${String.format("%.1f", variant.seekSec)}s",
                                            style = MaterialTheme.typography.labelSmall,
                                            color = PipelineCyan,
                                            fontWeight = FontWeight.Bold
                                        )
                                    }
                                }
                                OutlinedButton(
                                    onClick = { onSelectVariation(variant.storagePath) },
                                    enabled = !isApplying,
                                    modifier = Modifier
                                        .fillMaxWidth()
                                        .height(48.dp)
                                        .testTag("use_thumbnail_${variant.styleId}")
                                ) {
                                    Icon(Icons.Rounded.CheckCircle, contentDescription = null, modifier = Modifier.size(18.dp))
                                    Spacer(modifier = Modifier.width(6.dp))
                                    Text("Use ${variant.label}")
                                }
                            }
                        }
                    }
                }
            }
        }
    }
}
