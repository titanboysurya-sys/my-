package com.example.ui.components

import androidx.compose.animation.AnimatedVisibility
import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.Canvas
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.ExperimentalLayoutApi
import androidx.compose.foundation.layout.FlowRow
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.rounded.BrandingWatermark
import androidx.compose.material.icons.rounded.FaceRetouchingNatural
import androidx.compose.material.icons.rounded.GraphicEq
import androidx.compose.material.icons.rounded.MovieFilter
import androidx.compose.material3.FilterChip
import androidx.compose.material3.HorizontalDivider
import androidx.compose.material3.Icon
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.Slider
import androidx.compose.material3.Surface
import androidx.compose.material3.Switch
import androidx.compose.material3.Text
import androidx.compose.material3.minimumInteractiveComponentSize
import androidx.compose.runtime.Composable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.alpha
import androidx.compose.ui.draw.clip
import androidx.compose.ui.geometry.CornerRadius
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.Path
import androidx.compose.ui.graphics.drawscope.Stroke
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import com.example.R
import com.example.ui.theme.PipelineCyan
import com.example.ui.theme.StudioAmber
import kotlin.math.roundToInt

private val WATERMARK_POSITIONS = listOf(
    "top_left" to "Top Left",
    "top_right" to "Top Right",
    "bottom_left" to "Bottom Left",
    "bottom_right" to "Bottom Right"
)

private val WATERMARK_SIZES = listOf(
    "small" to "Compact",
    "medium" to "Standard",
    "large" to "Bold"
)

/**
 * Official Yashora Reel Generator geometric "Y" squircle logo rendered directly from
 * the exact 108x108 SVG coordinates with obsidian luxury backdrop & cyan/purple backlight.
 */
@Composable
fun YashoraBrandLogoCanvas(
    modifier: Modifier = Modifier,
    size: Dp = 28.dp
) {
    Canvas(modifier = modifier.size(size)) {
        val sx = this.size.width / 108f
        val sy = this.size.height / 108f
        val corner = 24f * sx

        // Obsidian dark luxury linear gradient
        drawRoundRect(
            brush = Brush.linearGradient(
                colors = listOf(Color(0xFF0B0D14), Color(0xFF07080D), Color(0xFF030406)),
                start = Offset.Zero,
                end = Offset(this.size.width, this.size.height)
            ),
            cornerRadius = CornerRadius(corner, corner)
        )

        // Ambient radial cyan/purple glow
        drawCircle(
            brush = Brush.radialGradient(
                colors = listOf(
                    Color(0xFF00F0FF).copy(alpha = 0.34f),
                    Color(0xFF7B2CBF).copy(alpha = 0.18f),
                    Color.Transparent
                ),
                center = Offset(54f * sx, 48f * sy),
                radius = 40f * sx
            ),
            radius = 40f * sx,
            center = Offset(54f * sx, 48f * sy)
        )

        // Subtle neon glass rim
        drawRoundRect(
            color = Color(0xFF38BDF8).copy(alpha = 0.38f),
            cornerRadius = CornerRadius(corner, corner),
            style = Stroke(width = (1.5f * sx).coerceAtLeast(1f))
        )

        val yBrush = Brush.verticalGradient(
            colors = listOf(Color.White, Color(0xFFF8FAFC), Color(0xFFE2E8F0)),
            startY = 29.5f * sy,
            endY = 78.6f * sy
        )

        // Outer Left Wing
        val leftWing = Path().apply {
            moveTo(24.5f * sx, 29.5f * sy)
            lineTo(31.0f * sx, 29.5f * sy)
            lineTo(47.4f * sx, 54.8f * sy)
            lineTo(40.9f * sx, 54.8f * sy)
            close()
        }
        // Outer Right Wing
        val rightWing = Path().apply {
            moveTo(77.0f * sx, 29.5f * sy)
            lineTo(83.5f * sx, 29.5f * sy)
            lineTo(67.1f * sx, 54.8f * sy)
            lineTo(60.6f * sx, 54.8f * sy)
            close()
        }
        // Central Trunk & Inner V
        val centerTrunk = Path().apply {
            moveTo(35.1f * sx, 29.5f * sy)
            lineTo(41.7f * sx, 29.5f * sy)
            lineTo(54.0f * sx, 40.9f * sy)
            lineTo(66.3f * sx, 29.5f * sy)
            lineTo(72.9f * sx, 29.5f * sy)
            lineTo(59.7f * sx, 54.0f * sy)
            lineTo(59.7f * sx, 78.6f * sy)
            lineTo(48.3f * sx, 78.6f * sy)
            lineTo(48.3f * sx, 54.0f * sy)
            close()
        }

        drawPath(leftWing, brush = yBrush)
        drawPath(rightWing, brush = yBrush)
        drawPath(centerTrunk, brush = yBrush)
    }
}

/**
 * Prominent, reusable ON/OFF toggle row for Video Watermark used in Settings and Create Video.
 */
@Composable
fun VideoWatermarkQuickToggleRow(
    enabled: Boolean,
    onCheckedChange: (Boolean) -> Unit,
    switchTestTag: String,
    modifier: Modifier = Modifier
) {
    Row(
        modifier = modifier
            .fillMaxWidth()
            .clip(RoundedCornerShape(12.dp))
            .clickable { onCheckedChange(!enabled) }
            .padding(vertical = 4.dp),
        horizontalArrangement = Arrangement.SpaceBetween,
        verticalAlignment = Alignment.CenterVertically
    ) {
        Row(
            modifier = Modifier.weight(1f),
            verticalAlignment = Alignment.CenterVertically
        ) {
            YashoraBrandLogoCanvas(size = 32.dp)
            Spacer(modifier = Modifier.width(12.dp))
            Column(modifier = Modifier.weight(1f)) {
                Row(
                    verticalAlignment = Alignment.CenterVertically,
                    horizontalArrangement = Arrangement.spacedBy(8.dp)
                ) {
                    Text(
                        text = stringResource(R.string.watermark_toggle_title),
                        style = MaterialTheme.typography.titleSmall,
                        fontWeight = FontWeight.SemiBold
                    )
                    Surface(
                        shape = RoundedCornerShape(6.dp),
                        color = if (enabled) {
                            PipelineCyan.copy(alpha = 0.16f)
                        } else {
                            MaterialTheme.colorScheme.surfaceVariant
                        },
                        border = BorderStroke(
                            1.dp,
                            if (enabled) PipelineCyan.copy(alpha = 0.55f) else MaterialTheme.colorScheme.outline
                        )
                    ) {
                        Text(
                            text = stringResource(
                                if (enabled) R.string.watermark_status_on else R.string.watermark_status_off
                            ),
                            style = MaterialTheme.typography.labelSmall,
                            fontWeight = FontWeight.Bold,
                            color = if (enabled) PipelineCyan else MaterialTheme.colorScheme.onSurfaceVariant,
                            modifier = Modifier.padding(horizontal = 6.dp, vertical = 2.dp)
                        )
                    }
                }
                Spacer(modifier = Modifier.height(2.dp))
                Text(
                    text = stringResource(
                        if (enabled) R.string.watermark_toggle_on_subtitle else R.string.watermark_toggle_off_subtitle
                    ),
                    style = MaterialTheme.typography.bodySmall,
                    color = MaterialTheme.colorScheme.onSurfaceVariant
                )
            }
        }
        Spacer(modifier = Modifier.width(10.dp))
        Switch(
            checked = enabled,
            onCheckedChange = onCheckedChange,
            modifier = Modifier
                .minimumInteractiveComponentSize()
                .testTag(switchTestTag)
        )
    }
}

@OptIn(ExperimentalLayoutApi::class)
@Composable
fun BrandingAndMixerSection(
    watermarkText: String,
    subscribeCtaEnabled: Boolean,
    characterBible: String,
    narrationVolume: Double,
    musicVolume: Double,
    sfxVolume: Double,
    duckingEnabled: Boolean,
    onWatermarkTextChange: (String) -> Unit,
    onSubscribeCtaChange: (Boolean) -> Unit,
    onCharacterBibleChange: (String) -> Unit,
    onNarrationVolumeChange: (Double) -> Unit,
    onMusicVolumeChange: (Double) -> Unit,
    onSfxVolumeChange: (Double) -> Unit,
    onDuckingEnabledChange: (Boolean) -> Unit,
    modifier: Modifier = Modifier,
    watermarkEnabled: Boolean = true,
    watermarkPosition: String = "top_right",
    watermarkOpacity: Double = 0.92,
    watermarkSize: String = "medium",
    outroBrandingEnabled: Boolean = true,
    outroBrandingText: String = "Made by Yashora Reel Generator",
    onWatermarkEnabledChange: (Boolean) -> Unit = {},
    onWatermarkPositionChange: (String) -> Unit = {},
    onWatermarkOpacityChange: (Double) -> Unit = {},
    onWatermarkSizeChange: (String) -> Unit = {},
    onOutroBrandingEnabledChange: (Boolean) -> Unit = {},
    onOutroBrandingTextChange: (String) -> Unit = {}
) {
    val displayBrandTitle = watermarkText.trim().ifBlank { "Yashora Reel Generator" }
    val displayOutroText = outroBrandingText.trim().ifBlank { "Made by Yashora Reel Generator" }

    Column(
        modifier = modifier.fillMaxWidth(),
        verticalArrangement = Arrangement.spacedBy(12.dp)
    ) {
        // 1. Yashora Branded Corner Watermark & Ending Outro
        VideoWatermarkQuickToggleRow(
            enabled = watermarkEnabled,
            onCheckedChange = { enabled ->
                onWatermarkEnabledChange(enabled)
                onOutroBrandingEnabledChange(enabled)
            },
            switchTestTag = "branding_watermark_enabled_switch"
        )

        // Live Video Frame Preview showing exact corner placement & ending outro look
        BrandWatermarkLivePreview(
            watermarkEnabled = watermarkEnabled,
            brandTitle = displayBrandTitle,
            position = watermarkPosition,
            opacity = watermarkOpacity.toFloat().coerceIn(0.35f, 1.0f),
            sizePreset = watermarkSize,
            outroEnabled = outroBrandingEnabled,
            outroText = displayOutroText
        )

        AnimatedVisibility(visible = watermarkEnabled) {
            Column(verticalArrangement = Arrangement.spacedBy(12.dp)) {
                OutlinedTextField(
                    value = watermarkText,
                    onValueChange = { if (it.length <= 42) onWatermarkTextChange(it) },
                    label = { Text("Corner Watermark Title") },
                    placeholder = { Text("Yashora Reel Generator") },
                    singleLine = true,
                    modifier = Modifier
                        .fillMaxWidth()
                        .testTag("branding_watermark_input")
                )

                Text("Corner Placement", style = MaterialTheme.typography.labelLarge)
                FlowRow(
                    horizontalArrangement = Arrangement.spacedBy(8.dp),
                    verticalArrangement = Arrangement.spacedBy(6.dp)
                ) {
                    WATERMARK_POSITIONS.forEach { (id, label) ->
                        FilterChip(
                            selected = watermarkPosition == id,
                            onClick = { onWatermarkPositionChange(id) },
                            label = { Text(label) },
                            modifier = Modifier.testTag("watermark_pos_$id")
                        )
                    }
                }

                Text("Badge Size", style = MaterialTheme.typography.labelLarge)
                Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                    WATERMARK_SIZES.forEach { (id, label) ->
                        FilterChip(
                            selected = watermarkSize == id,
                            onClick = { onWatermarkSizeChange(id) },
                            label = { Text(label) },
                            modifier = Modifier.testTag("watermark_size_$id")
                        )
                    }
                }

                MixerSliderRow(
                    label = "Watermark Visibility",
                    percentText = "${(watermarkOpacity * 100).roundToInt()}%",
                    value = watermarkOpacity.toFloat().coerceIn(0.35f, 1.0f),
                    valueRange = 0.35f..1.0f,
                    onValueChange = { onWatermarkOpacityChange(((it * 20).roundToInt() / 20.0)) },
                    testTag = "watermark_opacity_slider"
                )
            }
        }

        HorizontalDivider()

        // Ending "Made by Yashora Reel Generator" Outro Card
        Row(
            modifier = Modifier.fillMaxWidth(),
            horizontalArrangement = Arrangement.SpaceBetween,
            verticalAlignment = Alignment.CenterVertically
        ) {
            Row(
                verticalAlignment = Alignment.CenterVertically,
                modifier = Modifier.weight(1f)
            ) {
                Icon(
                    imageVector = Icons.Rounded.MovieFilter,
                    contentDescription = null,
                    tint = PipelineCyan,
                    modifier = Modifier.size(20.dp)
                )
                Spacer(modifier = Modifier.width(8.dp))
                Column {
                    Text("Ending Brand Outro Card", style = MaterialTheme.typography.titleSmall)
                    Text(
                        text = "Shows glowing logo + \"Made by Yashora Reel Generator\" at video end",
                        style = MaterialTheme.typography.bodySmall,
                        color = MaterialTheme.colorScheme.onSurfaceVariant
                    )
                }
            }
            Switch(
                checked = outroBrandingEnabled,
                onCheckedChange = onOutroBrandingEnabledChange,
                modifier = Modifier.testTag("branding_outro_enabled_switch")
            )
        }

        if (outroBrandingEnabled) {
            OutlinedTextField(
                value = outroBrandingText,
                onValueChange = { if (it.length <= 64) onOutroBrandingTextChange(it) },
                label = { Text("Ending Outro Credit Text") },
                placeholder = { Text("Made by Yashora Reel Generator") },
                singleLine = true,
                modifier = Modifier
                    .fillMaxWidth()
                    .testTag("branding_outro_text_input")
            )
        }

        Row(
            modifier = Modifier.fillMaxWidth(),
            horizontalArrangement = Arrangement.SpaceBetween,
            verticalAlignment = Alignment.CenterVertically
        ) {
            Column(modifier = Modifier.weight(1f)) {
                Text("Subscribe CTA Badge", style = MaterialTheme.typography.titleSmall)
                Text(
                    text = "Optional animated \"LIKE & SUBSCRIBE\" badge near end of video",
                    style = MaterialTheme.typography.bodySmall,
                    color = MaterialTheme.colorScheme.onSurfaceVariant
                )
            }
            Switch(
                checked = subscribeCtaEnabled,
                onCheckedChange = onSubscribeCtaChange,
                modifier = Modifier.testTag("branding_subscribe_cta_switch")
            )
        }

        HorizontalDivider()

        // 2. Character Consistency Lock
        Row(verticalAlignment = Alignment.CenterVertically) {
            Icon(
                imageVector = Icons.Rounded.FaceRetouchingNatural,
                contentDescription = null,
                tint = StudioAmber,
                modifier = Modifier.size(20.dp)
            )
            Spacer(modifier = Modifier.width(8.dp))
            Column {
                Text("Character Consistency Lock", style = MaterialTheme.typography.titleMedium)
                Text(
                    text = "Keep cartoon, anime, or story protagonists consistent across scenes",
                    style = MaterialTheme.typography.bodySmall,
                    color = MaterialTheme.colorScheme.onSurfaceVariant
                )
            }
        }

        OutlinedTextField(
            value = characterBible,
            onValueChange = { if (it.length <= 400) onCharacterBibleChange(it) },
            label = { Text("Character Appearance Guide (optional)") },
            placeholder = {
                Text("e.g., Pixar-style curious 8-year-old boy wearing yellow hoodie and round glasses")
            },
            minLines = 2,
            maxLines = 4,
            modifier = Modifier
                .fillMaxWidth()
                .testTag("character_bible_input")
        )

        HorizontalDivider()

        // 3. Pro Audio Mixer
        Row(verticalAlignment = Alignment.CenterVertically) {
            Icon(
                imageVector = Icons.Rounded.GraphicEq,
                contentDescription = null,
                tint = PipelineCyan,
                modifier = Modifier.size(20.dp)
            )
            Spacer(modifier = Modifier.width(8.dp))
            Column {
                Text("Pro Audio Mixer", style = MaterialTheme.typography.titleMedium)
                Text(
                    text = "Fine-tune narration, background music, and SFX balance",
                    style = MaterialTheme.typography.bodySmall,
                    color = MaterialTheme.colorScheme.onSurfaceVariant
                )
            }
        }

        MixerSliderRow(
            label = "Voiceover Narration",
            percentText = "${(narrationVolume * 100).roundToInt()}%",
            value = narrationVolume.toFloat().coerceIn(0.4f, 1.8f),
            valueRange = 0.4f..1.8f,
            onValueChange = { onNarrationVolumeChange(((it * 20).roundToInt() / 20.0)) },
            testTag = "mixer_narration_slider"
        )

        MixerSliderRow(
            label = "Background Music (BGM)",
            percentText = "${(musicVolume * 100).roundToInt()}%",
            value = musicVolume.toFloat().coerceIn(0.0f, 0.6f),
            valueRange = 0.0f..0.6f,
            onValueChange = { onMusicVolumeChange(((it * 50).roundToInt() / 50.0)) },
            testTag = "mixer_bgm_slider"
        )

        MixerSliderRow(
            label = "Transition SFX (Whoosh & Boom)",
            percentText = "${(sfxVolume * 100).roundToInt()}%",
            value = sfxVolume.toFloat().coerceIn(0.0f, 2.0f),
            valueRange = 0.0f..2.0f,
            onValueChange = { onSfxVolumeChange(((it * 20).roundToInt() / 20.0)) },
            testTag = "mixer_sfx_slider"
        )

        Row(
            modifier = Modifier.fillMaxWidth(),
            horizontalArrangement = Arrangement.SpaceBetween,
            verticalAlignment = Alignment.CenterVertically
        ) {
            Column(modifier = Modifier.weight(1f)) {
                Text("Auto-Duck Music Under Voice", style = MaterialTheme.typography.titleSmall)
                Text(
                    text = "Automatically lowers BGM whenever the narrator speaks",
                    style = MaterialTheme.typography.bodySmall,
                    color = MaterialTheme.colorScheme.onSurfaceVariant
                )
            }
            Switch(
                checked = duckingEnabled,
                onCheckedChange = onDuckingEnabledChange,
                modifier = Modifier.testTag("mixer_ducking_switch")
            )
        }
    }
}

@Composable
private fun BrandWatermarkLivePreview(
    watermarkEnabled: Boolean,
    brandTitle: String,
    position: String,
    opacity: Float,
    sizePreset: String,
    outroEnabled: Boolean,
    outroText: String
) {
    val cornerAlign = when (position) {
        "top_left" -> Alignment.TopStart
        "bottom_left" -> Alignment.BottomStart
        "bottom_right" -> Alignment.BottomEnd
        else -> Alignment.TopEnd
    }
    val logoDp = when (sizePreset) {
        "small" -> 18.dp
        "large" -> 26.dp
        else -> 22.dp
    }
    val fontSp = when (sizePreset) {
        "small" -> 9.sp
        "large" -> 12.sp
        else -> 10.5.sp
    }

    Box(
        modifier = Modifier
            .fillMaxWidth()
            .height(142.dp)
            .clip(RoundedCornerShape(12.dp))
            .background(
                Brush.linearGradient(
                    colors = listOf(Color(0xFF0A101D), Color(0xFF15192B), Color(0xFF0B0E17))
                )
            )
            .border(1.dp, Color(0xFF38BDF8).copy(alpha = 0.35f), RoundedCornerShape(12.dp))
            .padding(10.dp)
    ) {
        // Live Corner Watermark Badge Preview
        if (watermarkEnabled) {
            Surface(
                modifier = Modifier
                    .align(cornerAlign)
                    .alpha(opacity),
                shape = RoundedCornerShape(10.dp),
                color = Color(0xFF07080D).copy(alpha = 0.86f),
                border = BorderStroke(1.dp, Color(0xFF00F0FF).copy(alpha = 0.45f))
            ) {
                Row(
                    modifier = Modifier.padding(horizontal = 7.dp, vertical = 4.dp),
                    verticalAlignment = Alignment.CenterVertically
                ) {
                    YashoraBrandLogoCanvas(size = logoDp)
                    Spacer(modifier = Modifier.width(6.dp))
                    Text(
                        text = brandTitle,
                        color = Color.White,
                        fontSize = fontSp,
                        fontWeight = FontWeight.Bold,
                        maxLines = 1,
                        overflow = TextOverflow.Ellipsis
                    )
                }
            }
        }

        // Ending Outro Card Preview in center
        if (outroEnabled) {
            Surface(
                modifier = Modifier.align(Alignment.Center),
                shape = RoundedCornerShape(12.dp),
                color = Color(0xFF07080D).copy(alpha = 0.9f),
                border = BorderStroke(1.dp, Color(0xFF00F0FF).copy(alpha = 0.4f))
            ) {
                Row(
                    modifier = Modifier.padding(horizontal = 12.dp, vertical = 8.dp),
                    verticalAlignment = Alignment.CenterVertically,
                    horizontalArrangement = Arrangement.spacedBy(8.dp)
                ) {
                    YashoraBrandLogoCanvas(size = 30.dp)
                    Column {
                        Text(
                            text = "ENDING OUTRO PREVIEW",
                            color = Color(0xFF38BDF8),
                            fontSize = 8.sp,
                            fontWeight = FontWeight.Bold,
                            letterSpacing = 0.8.sp
                        )
                        Text(
                            text = outroText,
                            color = Color.White,
                            fontSize = 11.sp,
                            fontWeight = FontWeight.Bold,
                            maxLines = 1,
                            overflow = TextOverflow.Ellipsis
                        )
                    }
                }
            }
        } else if (!watermarkEnabled) {
            Text(
                text = "Watermark & Outro Disabled",
                style = MaterialTheme.typography.labelMedium,
                color = MaterialTheme.colorScheme.onSurfaceVariant,
                modifier = Modifier.align(Alignment.Center)
            )
        }
    }
}

@Composable
private fun MixerSliderRow(
    label: String,
    percentText: String,
    value: Float,
    valueRange: ClosedFloatingPointRange<Float>,
    onValueChange: (Float) -> Unit,
    testTag: String
) {
    Column(modifier = Modifier.fillMaxWidth()) {
        Row(
            modifier = Modifier.fillMaxWidth(),
            horizontalArrangement = Arrangement.SpaceBetween,
            verticalAlignment = Alignment.CenterVertically
        ) {
            Text(text = label, style = MaterialTheme.typography.labelLarge)
            Text(
                text = percentText,
                style = MaterialTheme.typography.labelLarge,
                color = PipelineCyan,
                fontWeight = FontWeight.SemiBold
            )
        }
        Slider(
            value = value,
            onValueChange = onValueChange,
            valueRange = valueRange,
            modifier = Modifier
                .fillMaxWidth()
                .testTag(testTag)
        )
    }
}
