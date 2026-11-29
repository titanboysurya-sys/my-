package com.example.ui.components

import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.rounded.BrandingWatermark
import androidx.compose.material.icons.rounded.FaceRetouchingNatural
import androidx.compose.material.icons.rounded.GraphicEq
import androidx.compose.material3.HorizontalDivider
import androidx.compose.material3.Icon
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.Slider
import androidx.compose.material3.Switch
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import com.example.ui.theme.PipelineCyan
import com.example.ui.theme.StudioAmber
import kotlin.math.roundToInt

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
    modifier: Modifier = Modifier
) {
    Column(
        modifier = modifier.fillMaxWidth(),
        verticalArrangement = Arrangement.spacedBy(12.dp)
    ) {
        // 1. Channel Branding Pack
        Row(verticalAlignment = Alignment.CenterVertically) {
            Icon(
                imageVector = Icons.Rounded.BrandingWatermark,
                contentDescription = null,
                tint = PipelineCyan,
                modifier = Modifier.size(20.dp)
            )
            Spacer(modifier = Modifier.width(8.dp))
            Column {
                Text(
                    text = "Channel Branding & CTA",
                    style = MaterialTheme.typography.titleMedium
                )
                Text(
                    text = "Burn your channel handle watermark & animated Subscribe end-card",
                    style = MaterialTheme.typography.bodySmall,
                    color = MaterialTheme.colorScheme.onSurfaceVariant
                )
            }
        }

        OutlinedTextField(
            value = watermarkText,
            onValueChange = { if (it.length <= 48) onWatermarkTextChange(it) },
            label = { Text("Channel Watermark Handle (optional)") },
            placeholder = { Text("e.g., @YourChannelName") },
            singleLine = true,
            modifier = Modifier
                .fillMaxWidth()
                .testTag("branding_watermark_input")
        )

        Row(
            modifier = Modifier.fillMaxWidth(),
            horizontalArrangement = Arrangement.SpaceBetween,
            verticalAlignment = Alignment.CenterVertically
        ) {
            Column(modifier = Modifier.weight(1f)) {
                Text("Subscribe CTA End-Card", style = MaterialTheme.typography.titleSmall)
                Text(
                    text = "Shows animated \"LIKE & SUBSCRIBE\" badge in final 3.6 seconds",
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
                Text(
                    text = "Character Consistency Lock",
                    style = MaterialTheme.typography.titleMedium
                )
                Text(
                    text = "Keep cartoon, anime, or story protagonists visually consistent across all scenes",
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
                Text(
                    text = "Pro Audio Mixer",
                    style = MaterialTheme.typography.titleMedium
                )
                Text(
                    text = "Fine-tune narration, background music, and whoosh/boom SFX balance",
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
