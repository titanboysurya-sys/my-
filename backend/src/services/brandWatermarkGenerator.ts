import fs from 'node:fs/promises';
import path from 'node:path';
import zlib from 'node:zlib';

export type WatermarkPosition =
  | 'top_left'
  | 'top_right'
  | 'bottom_left'
  | 'bottom_right';

export type WatermarkSize = 'small' | 'medium' | 'large';

export const DEFAULT_BRAND_WATERMARK_TITLE = 'Yashora Reel Generator';
export const DEFAULT_OUTRO_BRANDING_TEXT = 'Made by Yashora Reel Generator';

export interface BrandWatermarkConfig {
  watermarkEnabled?: boolean;
  watermarkText?: string | null;
  watermarkPosition?: WatermarkPosition | string | null;
  watermarkOpacity?: number | null;
  watermarkSize?: WatermarkSize | string | null;
  outroBrandingEnabled?: boolean;
  outroBrandingText?: string | null;
}

export interface NormalizedBrandWatermarkConfig {
  watermarkEnabled: boolean;
  watermarkText: string;
  watermarkPosition: WatermarkPosition;
  watermarkOpacity: number;
  watermarkSize: WatermarkSize;
  outroBrandingEnabled: boolean;
  outroBrandingText: string;
}

export interface CornerWatermarkLayout {
  pillX: number;
  pillY: number;
  pillW: number;
  pillH: number;
  pillRadius: number;
  logoX: number;
  logoY: number;
  logoSize: number;
  textX: number;
  textY: number;
  fontSize: number;
}

export interface OutroBrandingLayout {
  cardX: number;
  cardY: number;
  cardW: number;
  cardH: number;
  cardRadius: number;
  logoX: number;
  logoY: number;
  logoSize: number;
  kickerX: number;
  kickerY: number;
  kickerFontSize: number;
  titleX: number;
  titleY: number;
  titleFontSize: number;
  outroStartSec: number;
  outroEndSec: number;
  kickerText: string;
  mainText: string;
}

export interface BrandWatermarkAssets {
  config: NormalizedBrandWatermarkConfig;
  cornerLayout: CornerWatermarkLayout | null;
  outroLayout: OutroBrandingLayout | null;
  cornerLogoPath: string | null;
  outroLogoPath: string | null;
}

export function normalizeWatermarkPosition(raw?: string | null): WatermarkPosition {
  switch ((raw || '').trim().toLowerCase()) {
    case 'top_left':
      return 'top_left';
    case 'bottom_left':
      return 'bottom_left';
    case 'bottom_right':
      return 'bottom_right';
    case 'top_right':
    default:
      return 'top_right';
  }
}

export function normalizeWatermarkSize(raw?: string | null): WatermarkSize {
  switch ((raw || '').trim().toLowerCase()) {
    case 'small':
      return 'small';
    case 'large':
      return 'large';
    case 'medium':
    default:
      return 'medium';
  }
}

export function normalizeBrandWatermarkConfig(
  cfg?: BrandWatermarkConfig | null
): NormalizedBrandWatermarkConfig {
  const watermarkEnabled = cfg?.watermarkEnabled ?? true;
  const rawTitle = (cfg?.watermarkText ?? '').replace(/[{}\\\r\n]/g, ' ').trim();
  const watermarkText = (rawTitle || DEFAULT_BRAND_WATERMARK_TITLE).slice(0, 42);
  const watermarkPosition = normalizeWatermarkPosition(cfg?.watermarkPosition);
  const rawOpacity =
    typeof cfg?.watermarkOpacity === 'number' && Number.isFinite(cfg.watermarkOpacity)
      ? cfg.watermarkOpacity
      : 0.92;
  const watermarkOpacity = Math.max(0.35, Math.min(1.0, rawOpacity));
  const watermarkSize = normalizeWatermarkSize(cfg?.watermarkSize);
  const outroBrandingEnabled = cfg?.outroBrandingEnabled ?? true;
  const rawOutro = (cfg?.outroBrandingText ?? '').replace(/[{}\\\r\n]/g, ' ').trim();
  const outroBrandingText = (rawOutro || DEFAULT_OUTRO_BRANDING_TEXT).slice(0, 56);

  return {
    watermarkEnabled,
    watermarkText,
    watermarkPosition,
    watermarkOpacity,
    watermarkSize,
    outroBrandingEnabled,
    outroBrandingText,
  };
}

// --- Exact Yashora "Y" Monogram Polygons (viewBox 0 0 108 108) ---
type Pt = readonly [number, number];

const Y_LEFT_WING: readonly Pt[] = [
  [24.5, 29.5],
  [31.0, 29.5],
  [47.4, 54.8],
  [40.9, 54.8],
];

const Y_RIGHT_WING: readonly Pt[] = [
  [77.0, 29.5],
  [83.5, 29.5],
  [67.1, 54.8],
  [60.6, 54.8],
];

const Y_CENTER_TRUNK: readonly Pt[] = [
  [35.1, 29.5],
  [41.7, 29.5],
  [54.0, 40.9],
  [66.3, 29.5],
  [72.9, 29.5],
  [59.7, 54.0],
  [59.7, 78.6],
  [48.3, 78.6],
  [48.3, 54.0],
];

const Y_POLYGONS: readonly (readonly Pt[])[] = [
  Y_LEFT_WING,
  Y_RIGHT_WING,
  Y_CENTER_TRUNK,
];

function pointInPolygon(x: number, y: number, poly: readonly Pt[]): boolean {
  let inside = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const xi = poly[i][0];
    const yi = poly[i][1];
    const xj = poly[j][0];
    const yj = poly[j][1];
    const intersect =
      yi > y !== yj > y && x < ((xj - xi) * (y - yi)) / (yj - yi + 1e-12) + xi;
    if (intersect) inside = !inside;
  }
  return inside;
}

function pointToSegmentDistSq(
  px: number,
  py: number,
  ax: number,
  ay: number,
  bx: number,
  by: number
): number {
  const dx = bx - ax;
  const dy = by - ay;
  const lenSq = dx * dx + dy * dy;
  if (lenSq <= 1e-12) {
    const ex = px - ax;
    const ey = py - ay;
    return ex * ex + ey * ey;
  }
  const t = Math.max(0, Math.min(1, ((px - ax) * dx + (py - ay) * dy) / lenSq));
  const cx = ax + t * dx;
  const cy = ay + t * dy;
  const ex = px - cx;
  const ey = py - cy;
  return ex * ex + ey * ey;
}

function minDistToYMonogram(x: number, y: number): number {
  let minSq = Infinity;
  for (const poly of Y_POLYGONS) {
    if (pointInPolygon(x, y, poly)) return 0;
    for (let i = 0; i < poly.length; i++) {
      const a = poly[i];
      const b = poly[(i + 1) % poly.length];
      const dSq = pointToSegmentDistSq(x, y, a[0], a[1], b[0], b[1]);
      if (dSq < minSq) minSq = dSq;
    }
  }
  return Math.sqrt(minSq);
}

function roundedRectSignedDist(
  x: number,
  y: number,
  cx: number,
  cy: number,
  halfW: number,
  halfH: number,
  radius: number
): number {
  const qx = Math.abs(x - cx) - (halfW - radius);
  const qy = Math.abs(y - cy) - (halfH - radius);
  const outside = Math.hypot(Math.max(qx, 0), Math.max(qy, 0));
  const inside = Math.min(Math.max(qx, qy), 0);
  return outside + inside - radius;
}

// Precomputed CRC32 table for pure-Node PNG encoding
const CRC_TABLE = (() => {
  const tbl = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) {
      c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    }
    tbl[n] = c >>> 0;
  }
  return tbl;
})();

function crc32(buf: Buffer): number {
  let c = 0xffffffff;
  for (let i = 0; i < buf.length; i++) {
    c = CRC_TABLE[(c ^ buf[i]) & 0xff] ^ (c >>> 8);
  }
  return (c ^ 0xffffffff) >>> 0;
}

function makePngChunk(type: string, data: Buffer): Buffer {
  const typeBuf = Buffer.from(type, 'ascii');
  const lenBuf = Buffer.alloc(4);
  lenBuf.writeUInt32BE(data.length, 0);
  const crcInput = Buffer.concat([typeBuf, data]);
  const crcBuf = Buffer.alloc(4);
  crcBuf.writeUInt32BE(crc32(crcInput), 0);
  return Buffer.concat([lenBuf, typeBuf, data, crcBuf]);
}

function encodeRgbaPng(width: number, height: number, rgba: Uint8Array): Buffer {
  const signature = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(width, 0);
  ihdr.writeUInt32BE(height, 4);
  ihdr[8] = 8; // bit depth
  ihdr[9] = 6; // RGBA
  ihdr[10] = 0;
  ihdr[11] = 0;
  ihdr[12] = 0;

  const stride = width * 4;
  const raw = Buffer.alloc((stride + 1) * height);
  for (let y = 0; y < height; y++) {
    const rowOff = y * (stride + 1);
    raw[rowOff] = 0; // filter type None
    raw.set(rgba.subarray(y * stride, (y + 1) * stride), rowOff + 1);
  }
  const compressed = zlib.deflateSync(raw, { level: 6 });

  return Buffer.concat([
    signature,
    makePngChunk('IHDR', ihdr),
    makePngChunk('IDAT', compressed),
    makePngChunk('IEND', Buffer.alloc(0)),
  ]);
}

const logoPngCache = new Map<string, Buffer>();

/**
 * Generates a crisp, 2x supersampled anti-aliased RGBA PNG of the official
 * Yashora Reel Generator squircle logo matching the exact SVG monogram geometry,
 * obsidian dark luxury backdrop, cyan/purple neon backlight, and metallic sheen.
 */
export function generateYashoraLogoPngBuffer(
  sizePx: number,
  opacity = 1.0
): Buffer {
  const clampedSize = Math.max(32, Math.min(256, Math.round(sizePx)));
  const clampedOpacity = Math.max(0.35, Math.min(1.0, opacity));
  const cacheKey = `${clampedSize}_${Math.round(clampedOpacity * 100)}`;
  const cached = logoPngCache.get(cacheKey);
  if (cached) return cached;

  const rgba = new Uint8Array(clampedSize * clampedSize * 4);
  const scale = 108 / clampedSize;
  const subOffsets = [0.25, 0.75];

  for (let py = 0; py < clampedSize; py++) {
    for (let px = 0; px < clampedSize; px++) {
      let accR = 0;
      let accG = 0;
      let accB = 0;
      let accA = 0;

      for (const oy of subOffsets) {
        for (const ox of subOffsets) {
          const sx = (px + ox) * scale;
          const sy = (py + oy) * scale;

          // Android Adaptive Squircle mask (radius ~24 in 108x108 space)
          const sd = roundedRectSignedDist(sx, sy, 54, 54, 52.5, 52.5, 23.5);
          const maskAlpha = Math.max(0, Math.min(1, 0.65 - sd * 0.9));
          if (maskAlpha <= 0.001) continue;

          // 1. Base linear gradient #0B0D14 -> #07080D -> #030406
          const gradT = Math.max(0, Math.min(1, (sx + sy) / 216));
          let r: number;
          let g: number;
          let b: number;
          if (gradT < 0.5) {
            const k = gradT * 2;
            r = 11 + (7 - 11) * k;
            g = 13 + (8 - 13) * k;
            b = 20 + (13 - 20) * k;
          } else {
            const k = (gradT - 0.5) * 2;
            r = 7 + (3 - 7) * k;
            g = 8 + (4 - 8) * k;
            b = 13 + (6 - 13) * k;
          }

          // 2. Ambient radial vignette (#38BDF8 0.18 -> #7B2CBF 0.09 -> 0)
          const dAmb = Math.hypot(sx - 54, sy - 46) / 48;
          if (dAmb < 1) {
            const t1 = Math.max(0, 1 - dAmb / 0.5);
            const t2 = dAmb < 0.5 ? dAmb / 0.5 : Math.max(0, 1 - (dAmb - 0.5) / 0.5);
            const aCyan = 0.16 * t1;
            const aPurp = 0.1 * t2;
            r += 56 * aCyan + 123 * aPurp;
            g += 189 * aCyan + 44 * aPurp;
            b += 248 * aCyan + 191 * aPurp;
          }

          // 3. Foreground neon backlight glow behind Yashora 'Y' (#00F0FF 0.30 -> #7B2CBF 0.15)
          const dGlow = Math.hypot(sx - 54, sy - 48) / 34;
          if (dGlow < 1) {
            const cW = Math.max(0, 1 - dGlow / 0.62);
            const pW =
              dGlow < 0.6
                ? (dGlow / 0.6) * 0.75
                : Math.max(0, (1 - (dGlow - 0.6) / 0.4) * 0.75);
            const aC = 0.3 * cW;
            const aP = 0.16 * pW;
            r += 0 * aC + 123 * aP;
            g += 240 * aC + 44 * aP;
            b += 255 * aC + 191 * aP;
          }

          // 4. Subtle luminous cyan-white glass rim border
          if (sd > -2.0 && sd <= 0.3) {
            const borderStrength = Math.max(0, 1 - Math.abs(sd + 0.85) / 1.15) * 0.32;
            r = r * (1 - borderStrength) + 56 * borderStrength;
            g = g * (1 - borderStrength) + 215 * borderStrength;
            b = b * (1 - borderStrength) + 255 * borderStrength;
          }

          // 5. Geometric Yashora "Y" Monogram + Neon Cyan Drop Glow
          const distY = minDistToYMonogram(sx, sy);
          if (distY === 0) {
            // Vertical metallic white sheen #FFFFFF -> #F8FAFC -> #E2E8F0
            const yT = Math.max(0, Math.min(1, (sy - 29.5) / (78.6 - 29.5)));
            if (yT < 0.7) {
              const k = yT / 0.7;
              r = 255 + (248 - 255) * k;
              g = 255 + (250 - 255) * k;
              b = 255 + (252 - 255) * k;
            } else {
              const k = (yT - 0.7) / 0.3;
              r = 248 + (226 - 248) * k;
              g = 250 + (232 - 250) * k;
              b = 252 + (240 - 252) * k;
            }
          } else if (distY < 4.5) {
            // Soft cyan neon shadow around the 'Y' edges
            const glowA = Math.exp(-(distY * distY) / 5.5) * 0.36;
            r = r * (1 - glowA) + 0 * glowA;
            g = g * (1 - glowA) + 240 * glowA;
            b = b * (1 - glowA) + 255 * glowA;
          }

          const finalA = maskAlpha * clampedOpacity;
          accR += Math.min(255, Math.max(0, r)) * finalA;
          accG += Math.min(255, Math.max(0, g)) * finalA;
          accB += Math.min(255, Math.max(0, b)) * finalA;
          accA += finalA;
        }
      }

      const avgA = accA / 4;
      const idx = (py * clampedSize + px) * 4;
      if (avgA > 0.001) {
        rgba[idx] = Math.round(Math.min(255, accR / accA));
        rgba[idx + 1] = Math.round(Math.min(255, accG / accA));
        rgba[idx + 2] = Math.round(Math.min(255, accB / accA));
        rgba[idx + 3] = Math.round(Math.min(255, avgA * 255));
      } else {
        rgba[idx] = 0;
        rgba[idx + 1] = 0;
        rgba[idx + 2] = 0;
        rgba[idx + 3] = 0;
      }
    }
  }

  const png = encodeRgbaPng(clampedSize, clampedSize, rgba);
  logoPngCache.set(cacheKey, png);
  return png;
}

/**
 * Generates an ASS vector drawing string (`\p1`) for a crisp rounded rectangle
 * positioned in PlayResX/PlayResY screen coordinates.
 */
export function buildAssRoundedRectDrawing(
  x: number,
  y: number,
  w: number,
  h: number,
  radius: number
): string {
  const r = Math.max(2, Math.min(radius, Math.floor(Math.min(w, h) / 2)));
  const k = Math.round(r * 0.55228);
  const x0 = Math.round(x);
  const y0 = Math.round(y);
  const x1 = Math.round(x + w);
  const y1 = Math.round(y + h);

  return [
    `m ${x0 + r} ${y0}`,
    `l ${x1 - r} ${y0}`,
    `b ${x1 - r + k} ${y0} ${x1} ${y0 + r - k} ${x1} ${y0 + r}`,
    `l ${x1} ${y1 - r}`,
    `b ${x1} ${y1 - r + k} ${x1 - r + k} ${y1} ${x1 - r} ${y1}`,
    `l ${x0 + r} ${y1}`,
    `b ${x0 + r - k} ${y1} ${x0} ${y1 - r + k} ${x0} ${y1 - r}`,
    `l ${x0} ${y0 + r}`,
    `b ${x0} ${y0 + r - k} ${x0 + r - k} ${y0} ${x0 + r} ${y0}`,
  ].join(' ');
}

export function computeBrandWatermarkLayout(
  width: number,
  height: number,
  totalDurationSec: number,
  rawConfig?: BrandWatermarkConfig | null
): {
  config: NormalizedBrandWatermarkConfig;
  cornerLayout: CornerWatermarkLayout | null;
  outroLayout: OutroBrandingLayout | null;
} {
  const config = normalizeBrandWatermarkConfig(rawConfig);
  const minDim = Math.min(width, height);
  const isVertical = height > width;

  // --- Corner Watermark Pill ---
  let cornerLayout: CornerWatermarkLayout | null = null;
  if (config.watermarkEnabled && config.watermarkText.length > 0) {
    const sizeMult =
      config.watermarkSize === 'small'
        ? 0.84
        : config.watermarkSize === 'large'
          ? 1.18
          : 1.0;

    const logoSize = Math.max(36, Math.round(minDim * 0.062 * sizeMult));
    const fontSize = Math.max(16, Math.round(logoSize * 0.44));
    const padX = Math.max(8, Math.round(logoSize * 0.22));
    const padY = Math.max(6, Math.round(logoSize * 0.16));
    const gap = Math.max(8, Math.round(logoSize * 0.22));

    // Estimate crisp bold sans-serif text width so the glass pill hugs text neatly
    const estTextW = Math.round(config.watermarkText.length * fontSize * 0.56);
    const maxPillW = Math.round(width * (isVertical ? 0.72 : 0.46));
    const pillW = Math.min(maxPillW, padX + logoSize + gap + estTextW + padX + 4);
    const pillH = logoSize + padY * 2;
    const pillRadius = Math.round(pillH * 0.34);

    const marginX = Math.round(width * 0.036);
    const marginTop = Math.round(height * (isVertical ? 0.032 : 0.04));
    // Keep bottom corner clear of Shorts/Reels captions & mobile controls
    const marginBottom = Math.round(height * (isVertical ? 0.055 : 0.055));

    const pillX =
      config.watermarkPosition === 'top_left' || config.watermarkPosition === 'bottom_left'
        ? marginX
        : Math.max(marginX, width - marginX - pillW);

    const pillY =
      config.watermarkPosition === 'top_left' || config.watermarkPosition === 'top_right'
        ? marginTop
        : Math.max(marginTop, height - marginBottom - pillH);

    cornerLayout = {
      pillX,
      pillY,
      pillW,
      pillH,
      pillRadius,
      logoX: pillX + padX,
      logoY: pillY + padY,
      logoSize,
      textX: pillX + padX + logoSize + gap,
      textY: Math.round(pillY + pillH / 2),
      fontSize,
    };
  }

  // --- Ending "Made by Yashora Reel Generator" Outro Card ---
  let outroLayout: OutroBrandingLayout | null = null;
  if (config.outroBrandingEnabled && totalDurationSec >= 3.2) {
    const outroDur = Math.min(3.0, Math.max(2.2, totalDurationSec * 0.22));
    const outroStartSec = Math.max(0.8, totalDurationSec - outroDur);
    const outroEndSec = totalDurationSec;

    // Split "Made by Yashora Reel Generator" into sleek 2-line hierarchy if it starts with "Made by" / "Created by"
    const cleanOutro = config.outroBrandingText.trim();
    const prefixMatch = cleanOutro.match(/^(made\s+by|created\s+with|created\s+by|powered\s+by)\s+(.+)$/i);
    const kickerText = prefixMatch ? prefixMatch[1].toUpperCase() : 'MADE BY';
    const mainText = prefixMatch ? prefixMatch[2].trim() : cleanOutro;

    const logoSize = Math.max(68, Math.round(minDim * (isVertical ? 0.145 : 0.14)));
    const kickerFontSize = Math.max(15, Math.round(minDim * 0.025));
    const titleFontSize = Math.max(22, Math.round(minDim * (isVertical ? 0.042 : 0.04)));

    const padX = Math.round(logoSize * 0.36);
    const padY = Math.round(logoSize * 0.28);
    const estMainW = Math.round(mainText.length * titleFontSize * 0.56);
    const cardW = Math.min(
      Math.round(width * 0.88),
      Math.max(Math.round(minDim * 0.62), estMainW + padX * 2)
    );
    const cardH = padY + logoSize + Math.round(logoSize * 0.24) + kickerFontSize + Math.round(titleFontSize * 1.45) + padY;
    const cardRadius = Math.round(Math.min(32, cardH * 0.16));

    const cardX = Math.round((width - cardW) / 2);
    // Position neatly in lower-center / center so it's prominently visible at the end of Shorts & 16:9
    const cardY = Math.round((height - cardH) * (isVertical ? 0.54 : 0.52));

    const logoX = Math.round(cardX + (cardW - logoSize) / 2);
    const logoY = cardY + padY;
    const kickerX = Math.round(width / 2);
    const kickerY = logoY + logoSize + Math.round(logoSize * 0.22);
    const titleX = Math.round(width / 2);
    const titleY = kickerY + Math.round(kickerFontSize * 1.35);

    outroLayout = {
      cardX,
      cardY,
      cardW,
      cardH,
      cardRadius,
      logoX,
      logoY,
      logoSize,
      kickerX,
      kickerY,
      kickerFontSize,
      titleX,
      titleY,
      titleFontSize,
      outroStartSec,
      outroEndSec,
      kickerText,
      mainText,
    };
  }

  return { config, cornerLayout, outroLayout };
}

export async function writeBrandWatermarkAssets(
  workDir: string,
  width: number,
  height: number,
  totalDurationSec: number,
  rawConfig?: BrandWatermarkConfig | null
): Promise<BrandWatermarkAssets> {
  const { config, cornerLayout, outroLayout } = computeBrandWatermarkLayout(
    width,
    height,
    totalDurationSec,
    rawConfig
  );

  let cornerLogoPath: string | null = null;
  let outroLogoPath: string | null = null;

  if (cornerLayout) {
    cornerLogoPath = path.join(workDir, 'yashora_corner_logo.png');
    const buf = generateYashoraLogoPngBuffer(cornerLayout.logoSize, config.watermarkOpacity);
    await fs.writeFile(cornerLogoPath, buf);
  }

  if (outroLayout) {
    outroLogoPath = path.join(workDir, 'yashora_outro_logo.png');
    const buf = generateYashoraLogoPngBuffer(outroLayout.logoSize, 1.0);
    await fs.writeFile(outroLogoPath, buf);
  }

  return {
    config,
    cornerLayout,
    outroLayout,
    cornerLogoPath,
    outroLogoPath,
  };
}
