package com.example.ui.screens

import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.ExperimentalLayoutApi
import androidx.compose.foundation.layout.FlowRow
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.rounded.AutoAwesome
import androidx.compose.material.icons.rounded.MenuBook
import androidx.compose.material.icons.rounded.RestartAlt
import androidx.compose.material3.Card
import androidx.compose.material3.CardDefaults
import androidx.compose.material3.FilterChip
import androidx.compose.material3.Icon
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedButton
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.Surface
import androidx.compose.material3.Switch
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import com.example.ui.i18n.StudioCopy
import com.example.ui.theme.PipelineCyan
import com.example.ui.theme.StudioEmerald

private val AUTOPILOT_ART_STYLES = listOf(
    "auto" to "Auto Match",
    "3d_pixar" to "3D Pixar",
    "anime_studio" to "Anime",
    "cinematic_realistic" to "Realistic",
    "vintage_documentary" to "Documentary",
    "dark_horror" to "Horror",
    "spiritual_divine" to "Spiritual"
)

@OptIn(ExperimentalLayoutApi::class)
@Composable
internal fun AutopilotSeriesAndVisualsCard(
    copy: StudioCopy,
    seriesEnabled: Boolean,
    seriesTitle: String,
    seriesTotalParts: Int,
    seriesCurrentPart: Int,
    seriesPreviousSummary: String,
    visualMode: String,
    visualArtStyle: String,
    characterBible: String,
    onSeriesEnabledChange: (Boolean) -> Unit,
    onSeriesTitleChange: (String) -> Unit,
    onSeriesTotalPartsChange: (Int) -> Unit,
    onResetSeriesPart: () -> Unit,
    onSmoothAiVisualsChange: (Boolean) -> Unit,
    onVisualArtStyleChange: (String) -> Unit,
    onCharacterBibleChange: (String) -> Unit
) {
    Card(
        shape = MaterialTheme.shapes.medium,
        colors = CardDefaults.cardColors(containerColor = MaterialTheme.colorScheme.surface),
        border = BorderStroke(
            1.dp,
            if (seriesEnabled || visualMode == "ai_images") PipelineCyan.copy(alpha = 0.55f) else MaterialTheme.colorScheme.outline
        )
    ) {
        Column(
            modifier = Modifier.padding(16.dp),
            verticalArrangement = Arrangement.spacedBy(12.dp)
        ) {
            Row(
                verticalAlignment = Alignment.CenterVertically,
                horizontalArrangement = Arrangement.spacedBy(8.dp)
            ) {
                Icon(
                    imageVector = Icons.Rounded.MenuBook,
                    contentDescription = null,
                    tint = PipelineCyan,
                    modifier = Modifier.size(20.dp)
                )
                Column {
                    Text(copy.multiPartSeriesTitle, style = MaterialTheme.typography.titleMedium)
                    Text(
                        text = copy.multiPartSeriesDesc,
                        style = MaterialTheme.typography.bodySmall,
                        color = MaterialTheme.colorScheme.onSurfaceVariant
                    )
                }
            }

            Row(
                modifier = Modifier.fillMaxWidth(),
                horizontalArrangement = Arrangement.SpaceBetween,
                verticalAlignment = Alignment.CenterVertically
            ) {
                Text(
                    text = copy.enableSeriesSwitch,
                    style = MaterialTheme.typography.titleSmall,
                    modifier = Modifier.weight(1f).padding(end = 8.dp)
                )
                Switch(
                    checked = seriesEnabled,
                    onCheckedChange = onSeriesEnabledChange,
                    modifier = Modifier.testTag("automation_series_enabled_switch")
                )
            }

            if (seriesEnabled) {
                Surface(
                    shape = MaterialTheme.shapes.small,
                    color = StudioEmerald.copy(alpha = 0.1f),
                    border = BorderStroke(1.dp, StudioEmerald.copy(alpha = 0.45f)),
                    modifier = Modifier.fillMaxWidth()
                ) {
                    Row(
                        modifier = Modifier
                            .fillMaxWidth()
                            .padding(10.dp),
                        horizontalArrangement = Arrangement.SpaceBetween,
                        verticalAlignment = Alignment.CenterVertically
                    ) {
                        Column(modifier = Modifier.weight(1f).padding(end = 8.dp)) {
                            Text(
                                text = "Next Episode: Part ${seriesCurrentPart.coerceIn(1, seriesTotalParts)} of $seriesTotalParts",
                                style = MaterialTheme.typography.labelLarge,
                                fontWeight = FontWeight.Bold,
                                color = StudioEmerald
                            )
                            if (seriesPreviousSummary.isNotBlank()) {
                                Text(
                                    text = seriesPreviousSummary,
                                    style = MaterialTheme.typography.labelSmall,
                                    color = MaterialTheme.colorScheme.onSurfaceVariant,
                                    maxLines = 2
                                )
                            }
                        }
                        if (seriesCurrentPart > 1) {
                            OutlinedButton(
                                onClick = onResetSeriesPart,
                                modifier = Modifier.testTag("automation_series_reset_button")
                            ) {
                                Icon(Icons.Rounded.RestartAlt, contentDescription = null, modifier = Modifier.size(16.dp))
                                Spacer(modifier = Modifier.width(4.dp))
                                Text("Pt.1")
                            }
                        }
                    }
                }

                OutlinedTextField(
                    value = seriesTitle,
                    onValueChange = { if (it.length <= 90) onSeriesTitleChange(it) },
                    label = { Text(copy.seriesNameLabel) },
                    placeholder = { Text("e.g., Haunted Village Mystery / Mughal History") },
                    singleLine = true,
                    modifier = Modifier
                        .fillMaxWidth()
                        .testTag("automation_series_title_input")
                )

                Text(copy.totalPartsLabel, style = MaterialTheme.typography.labelLarge)
                FlowRow(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                    listOf(3, 5, 7, 10).forEach { count ->
                        FilterChip(
                            selected = seriesTotalParts == count,
                            onClick = { onSeriesTotalPartsChange(count) },
                            label = { Text("$count Parts") },
                            modifier = Modifier.testTag("automation_series_parts_$count")
                        )
                    }
                }
            }

            Row(
                modifier = Modifier.fillMaxWidth(),
                horizontalArrangement = Arrangement.SpaceBetween,
                verticalAlignment = Alignment.CenterVertically
            ) {
                Row(
                    verticalAlignment = Alignment.CenterVertically,
                    horizontalArrangement = Arrangement.spacedBy(8.dp),
                    modifier = Modifier.weight(1f).padding(end = 8.dp)
                ) {
                    Icon(
                        imageVector = Icons.Rounded.AutoAwesome,
                        contentDescription = null,
                        tint = PipelineCyan,
                        modifier = Modifier.size(18.dp)
                    )
                    Column {
                        Text(copy.smoothAiVisualsSwitch, style = MaterialTheme.typography.titleSmall)
                        Text(
                            text = copy.smoothAiVisualsDesc,
                            style = MaterialTheme.typography.bodySmall,
                            color = MaterialTheme.colorScheme.onSurfaceVariant
                        )
                    }
                }
                Switch(
                    checked = visualMode == "ai_images",
                    onCheckedChange = onSmoothAiVisualsChange,
                    modifier = Modifier.testTag("automation_smooth_ai_visuals_switch")
                )
            }

            if (visualMode == "ai_images" || seriesEnabled) {
                FlowRow(
                    horizontalArrangement = Arrangement.spacedBy(8.dp),
                    verticalArrangement = Arrangement.spacedBy(4.dp)
                ) {
                    AUTOPILOT_ART_STYLES.forEach { (id, label) ->
                        FilterChip(
                            selected = visualArtStyle == id,
                            onClick = { onVisualArtStyleChange(id) },
                            label = { Text(label) },
                            modifier = Modifier.testTag("automation_art_style_$id")
                        )
                    }
                }

                OutlinedTextField(
                    value = characterBible,
                    onValueChange = { if (it.length <= 240) onCharacterBibleChange(it) },
                    label = { Text("Character Consistency Lock (optional)") },
                    placeholder = { Text("e.g., Arjun in blue kurta, Meera in yellow saree, warm golden village lighting") },
                    minLines = 2,
                    maxLines = 3,
                    modifier = Modifier
                        .fillMaxWidth()
                        .testTag("automation_character_bible_input")
                )
            }
        }
    }
}
