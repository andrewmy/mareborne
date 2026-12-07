import type * as THREE from 'three';
import { BUILD_STAMP } from 'virtual:build-info';
import { getMessages } from '../i18n/index.ts';
import type { HudSnapshot } from './hud.ts';

export interface ScreenshotResult {
  filename: string;
  copiedToClipboard: boolean;
  savedToFile: boolean;
}

const FONT_STACK = "'Inter', -apple-system, BlinkMacSystemFont, 'Segoe UI', sans-serif";
const SERIF_STACK = "Georgia, 'Times New Roman', serif";

function pad2(n: number): string {
  return String(n).padStart(2, '0');
}

export function formatScreenshotFilename(date = new Date()): string {
  const stamp = `${date.getFullYear()}${pad2(date.getMonth() + 1)}${pad2(date.getDate())}-${pad2(
    date.getHours(),
  )}${pad2(date.getMinutes())}${pad2(date.getSeconds())}`;
  return `mareborne-${stamp}.png`;
}

function triggerDownload(blob: Blob, filename: string): boolean {
  try {
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = filename;
    link.style.display = 'none';
    document.body.appendChild(link);
    link.click();
    link.remove();
    window.setTimeout(() => URL.revokeObjectURL(url), 30000);
    return true;
  } catch {
    return false;
  }
}

function drawHudOverlay(
  ctx: CanvasRenderingContext2D,
  width: number,
  height: number,
  snap: HudSnapshot,
): void {
  const scale = Math.max(0.85, Math.min(2.0, width / 1280));
  const t = getMessages(snap.locale);
  ctx.save();

  // Top-left Kurbads HP & Stamina bars
  if (snap.screen !== 'title') {
    const x = 24 * scale;
    const y = 20 * scale;
    const barW = 280 * scale;
    const hpH = 10 * scale;
    const stamW = barW * 0.85;
    const stamH = 7 * scale;

    ctx.font = `600 ${12 * scale}px ${SERIF_STACK}`;
    ctx.fillStyle = '#cfc3aa';
    ctx.fillText(t.heroName, x, y + 10 * scale);

    const hpY = y + 18 * scale;
    ctx.fillStyle = 'rgba(12, 15, 18, 0.85)';
    ctx.fillRect(x, hpY, barW, hpH);
    ctx.fillStyle = '#b92c27';
    ctx.fillRect(x, hpY, barW * Math.max(0, snap.hp / snap.maxHp), hpH);
    ctx.strokeStyle = 'rgba(212, 198, 168, 0.35)';
    ctx.strokeRect(x, hpY, barW, hpH);

    const stamY = hpY + hpH + 6 * scale;
    ctx.fillStyle = 'rgba(12, 15, 18, 0.85)';
    ctx.fillRect(x, stamY, stamW, stamH);
    ctx.fillStyle = snap.witchChillTimer > 0 ? '#4ba373' : '#659656';
    ctx.fillRect(x, stamY, stamW * Math.max(0, snap.stamina / snap.staminaMax), stamH);
    ctx.strokeStyle = 'rgba(212, 198, 168, 0.35)';
    ctx.strokeRect(x, stamY, stamW, stamH);
  }

  // Bottom-center Boss bar when active
  if (snap.bossActive && snap.screen !== 'title') {
    const barW = Math.min(640 * scale, width * 0.8);
    const x = (width - barW) * 0.5;
    const y = height - 66 * scale;

    ctx.font = `600 ${15 * scale}px ${SERIF_STACK}`;
    ctx.fillStyle = '#f0e4cd';
    ctx.fillText(t.bossName, x, y - 8 * scale);

    ctx.fillStyle = 'rgba(12, 15, 18, 0.88)';
    ctx.fillRect(x, y, barW, 12 * scale);
    ctx.fillStyle = '#a82520';
    ctx.fillRect(x, y, barW * Math.max(0, snap.bossHp / snap.bossMaxHp), 12 * scale);
    ctx.strokeStyle = 'rgba(212, 198, 168, 0.35)';
    ctx.strokeRect(x, y, barW, 12 * scale);

    const postY = y + 16 * scale;
    const posturePct = snap.bossStaggered ? 1 : Math.min(1, snap.bossPosture / snap.bossMaxPosture);
    ctx.fillStyle = 'rgba(12, 15, 18, 0.85)';
    ctx.fillRect(x, postY, barW, 5 * scale);
    ctx.fillStyle = snap.bossStaggered ? '#fff0a8' : '#edc064';
    ctx.fillRect(x, postY, barW * posturePct, 5 * scale);
  }

  // Subtle bottom-left build watermark
  ctx.font = `500 ${11 * scale}px ${FONT_STACK}`;
  ctx.fillStyle = 'rgba(224, 210, 182, 0.52)';
  ctx.fillText(`${t.watermarkTitle} · b${BUILD_STAMP}`, 20 * scale, height - 16 * scale);

  ctx.restore();
}

/**
 * Renders a fresh WebGL frame, composites Mareborne HUD overlays at native resolution,
 * downloads a timestamped PNG, and attempts clipboard copy when triggered via keyboard.
 */
export async function captureGameScreenshot(
  renderer: THREE.WebGLRenderer,
  scene: THREE.Scene,
  camera: THREE.Camera,
  snap: HudSnapshot,
  copyToClipboard = true,
): Promise<ScreenshotResult> {
  const filename = formatScreenshotFilename();
  renderer.render(scene, camera);

  const srcCanvas = renderer.domElement;
  const outCanvas = document.createElement('canvas');
  outCanvas.width = srcCanvas.width;
  outCanvas.height = srcCanvas.height;

  const ctx = outCanvas.getContext('2d');
  if (!ctx) {
    return { filename, copiedToClipboard: false, savedToFile: false };
  }

  ctx.drawImage(srcCanvas, 0, 0);
  drawHudOverlay(ctx, outCanvas.width, outCanvas.height, snap);

  const blob = await new Promise<Blob | null>((resolve) => {
    outCanvas.toBlob((b) => resolve(b), 'image/png');
  });
  if (!blob) {
    return { filename, copiedToClipboard: false, savedToFile: false };
  }

  const savedToFile = triggerDownload(blob, filename);
  let copiedToClipboard = false;

  if (
    copyToClipboard &&
    typeof navigator !== 'undefined' &&
    navigator.clipboard &&
    typeof ClipboardItem !== 'undefined'
  ) {
    try {
      await navigator.clipboard.write([new ClipboardItem({ 'image/png': blob })]);
      copiedToClipboard = true;
    } catch {
      copiedToClipboard = false;
    }
  }

  return { filename, copiedToClipboard, savedToFile };
}
