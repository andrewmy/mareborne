import * as THREE from 'three';

function makeCanvas(
  width: number,
  height: number,
): {
  canvas: HTMLCanvasElement;
  ctx: CanvasRenderingContext2D;
} {
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');
  if (!ctx) {
    throw new Error('Could not create 2D canvas context for procedural texture');
  }
  return { canvas, ctx };
}

function finalizeTexture(
  canvas: HTMLCanvasElement,
  repeatX = 1,
  repeatY = 1,
  nearest = false,
): THREE.CanvasTexture {
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(repeatX, repeatY);
  if (nearest) {
    tex.magFilter = THREE.NearestFilter;
    tex.minFilter = THREE.LinearMipmapLinearFilter;
  }
  tex.needsUpdate = true;
  return tex;
}

/**
 * Woven crimson & unbleached oat-linen Latvian Lielvārde belt pattern
 * featuring stepped diamonds, Auseklis eight-pointed stars, and Māras krusts motifs.
 */
export function createLielvardeBeltTexture(): THREE.CanvasTexture {
  const w = 256;
  const h = 64;
  const { canvas, ctx } = makeCanvas(w, h);

  // Unbleached oat-linen ground
  ctx.fillStyle = '#e6dbc4';
  ctx.fillRect(0, 0, w, h);

  // Subtle warp/weft grain
  for (let y = 0; y < h; y += 2) {
    ctx.fillStyle = y % 4 === 0 ? 'rgba(130, 110, 82, 0.12)' : 'rgba(255, 250, 240, 0.08)';
    ctx.fillRect(0, y, w, 1);
  }

  // Crimson selvedge borders
  ctx.fillStyle = '#9a1f1b';
  ctx.fillRect(0, 3, w, 4);
  ctx.fillRect(0, h - 7, w, 4);

  // Dark charcoal inner guard lines
  ctx.fillStyle = '#2d1c19';
  ctx.fillRect(0, 9, w, 2);
  ctx.fillRect(0, h - 11, w, 2);

  // Repeat geometric Lielvārde blocks (32px wide each)
  const blockW = 32;
  const cy = h / 2;
  for (let bx = 0; bx < w; bx += blockW) {
    const cx = bx + blockW / 2;

    // Stepped crimson diamond
    ctx.fillStyle = '#9a1f1b';
    for (let step = 0; step < 5; step++) {
      const halfSpan = (5 - step) * 2.5;
      const yOffset = step * 3.5;
      ctx.fillRect(cx - halfSpan, cy - yOffset - 1.5, halfSpan * 2, 3);
      ctx.fillRect(cx - halfSpan, cy + yOffset - 1.5, halfSpan * 2, 3);
    }

    // Inner linen diamond
    ctx.fillStyle = '#e6dbc4';
    for (let step = 0; step < 3; step++) {
      const halfSpan = (3 - step) * 2.2;
      const yOffset = step * 3;
      ctx.fillRect(cx - halfSpan, cy - yOffset - 1.2, halfSpan * 2, 2.4);
      ctx.fillRect(cx - halfSpan, cy + yOffset - 1.2, halfSpan * 2, 2.4);
    }

    // Center Auseklis / Māras krusts cross-dot
    ctx.fillStyle = '#9a1f1b';
    ctx.fillRect(cx - 2, cy - 5, 4, 10);
    ctx.fillRect(cx - 5, cy - 2, 10, 4);
    ctx.fillStyle = '#2d1c19';
    ctx.fillRect(cx - 1.5, cy - 1.5, 3, 3);

    // Side chevrons at tile boundary
    ctx.fillStyle = '#9a1f1b';
    ctx.fillRect(bx, cy - 11, 3, 4);
    ctx.fillRect(bx, cy + 7, 3, 4);
    ctx.fillRect(bx + blockW - 3, cy - 11, 3, 4);
    ctx.fillRect(bx + blockW - 3, cy + 7, 3, 4);
  }

  return finalizeTexture(canvas, 2, 1, true);
}

/**
 * Subtly wrong dark bog-green and bruised charcoal-rust broken weave for the Witch's Disguise.
 */
export function createCorruptedRibbonTexture(): THREE.CanvasTexture {
  const w = 256;
  const h = 64;
  const { canvas, ctx } = makeCanvas(w, h);

  ctx.fillStyle = '#9b9687';
  ctx.fillRect(0, 0, w, h);

  ctx.fillStyle = '#2c4230';
  ctx.fillRect(0, 4, w, 5);
  ctx.fillRect(0, h - 9, w, 4);

  // Broken asymmetrical motifs
  for (let bx = 0; bx < w; bx += 28) {
    ctx.fillStyle = '#482323';
    ctx.fillRect(bx + 4, 16, 10, 14);
    ctx.fillStyle = '#2c4230';
    ctx.fillRect(bx + 11, 24, 12, 18);
    ctx.fillStyle = '#232620';
    ctx.fillRect(bx + 2, 34, 7, 9);
  }

  // Smudged damp stains
  for (let i = 0; i < 18; i++) {
    ctx.fillStyle = 'rgba(32, 48, 34, 0.35)';
    ctx.fillRect((i * 37) % w, (i * 19) % h, 14, 10);
  }

  return finalizeTexture(canvas, 2, 1, true);
}

/**
 * Oat-linen cross-weave for Kurbads's tunic (krekls) and leg wraps (kājauti).
 */
export function createLinenTexture(): THREE.CanvasTexture {
  const s = 128;
  const { canvas, ctx } = makeCanvas(s, s);
  ctx.fillStyle = '#d8cdb4';
  ctx.fillRect(0, 0, s, s);

  for (let i = 0; i < s; i += 4) {
    ctx.fillStyle = i % 8 === 0 ? 'rgba(155, 140, 114, 0.22)' : 'rgba(255, 248, 232, 0.14)';
    ctx.fillRect(0, i, s, 2);
    ctx.fillRect(i, 0, 2, s);
  }

  return finalizeTexture(canvas, 2, 2);
}

/**
 * Coarse peat-charcoal wool for villaine cloak and trousers.
 */
export function createDarkWoolTexture(): THREE.CanvasTexture {
  const s = 128;
  const { canvas, ctx } = makeCanvas(s, s);
  ctx.fillStyle = '#24272d';
  ctx.fillRect(0, 0, s, s);

  for (let y = 0; y < s; y += 3) {
    for (let x = 0; x < s; x += 3) {
      const shade = ((x * 13 + y * 29) % 17) - 8;
      const v = 36 + shade;
      ctx.fillStyle = `rgb(${v}, ${v + 3}, ${v + 8})`;
      ctx.fillRect(x, y, 3, 3);
    }
  }

  return finalizeTexture(canvas, 2, 2);
}

/**
 * Silver-white Baltic birch bark with horizontal dark lenticels and mossy base tint.
 */
export function createBirchBarkTexture(): THREE.CanvasTexture {
  const w = 128;
  const h = 256;
  const { canvas, ctx } = makeCanvas(w, h);
  ctx.fillStyle = '#ddd8ce';
  ctx.fillRect(0, 0, w, h);

  // Horizontal lenticels
  for (let i = 0; i < 65; i++) {
    const x = (i * 47) % w;
    const y = (i * 23) % (h - 32);
    const len = 10 + ((i * 11) % 24);
    ctx.fillStyle = i % 3 === 0 ? '#3a3834' : '#6b675f';
    ctx.fillRect(x, y, len, 2 + (i % 2));
  }

  // Mossy dark base at bottom
  const grad = ctx.createLinearGradient(0, h - 60, 0, h);
  grad.addColorStop(0, 'rgba(34, 42, 30, 0)');
  grad.addColorStop(1, 'rgba(28, 34, 24, 0.92)');
  ctx.fillStyle = grad;
  ctx.fillRect(0, h - 60, w, 60);

  return finalizeTexture(canvas, 1, 1);
}

/**
 * Weathered grooved dark oak for clubs, threshold gates, and shrines.
 */
export function createWeatheredOakTexture(): THREE.CanvasTexture {
  const s = 128;
  const { canvas, ctx } = makeCanvas(s, s);
  ctx.fillStyle = '#3d2e22';
  ctx.fillRect(0, 0, s, s);

  for (let x = 0; x < s; x += 4) {
    const tone = ((x * 19) % 22) - 10;
    ctx.fillStyle = `rgb(${61 + tone}, ${46 + tone}, ${34 + tone})`;
    ctx.fillRect(x, 0, 3, s);
  }

  return finalizeTexture(canvas, 1, 2);
}

/**
 * Wet Baltic earth, mossy dirt track, and subtle stone-ring cobble variation.
 */
export function createGroundTexture(): THREE.CanvasTexture {
  const s = 512;
  const { canvas, ctx } = makeCanvas(s, s);
  ctx.fillStyle = '#252821';
  ctx.fillRect(0, 0, s, s);

  // High-contrast cobbled stone tiles & mossy patches for crisp ground-speed perception
  for (let i = 0; i < 320; i++) {
    const x = (i * 73) % s;
    const y = (i * 137) % s;
    const r = 10 + (i % 22);
    ctx.fillStyle =
      i % 3 === 0
        ? 'rgba(46, 58, 38, 0.42)'
        : i % 3 === 1
          ? 'rgba(62, 50, 38, 0.38)'
          : 'rgba(20, 22, 19, 0.46)';
    ctx.beginPath();
    ctx.arc(x, y, r, 0, Math.PI * 2);
    ctx.fill();
  }

  // Scattered pale slate flagstones and pebbles
  for (let i = 0; i < 160; i++) {
    const x = (i * 97) % s;
    const y = (i * 53) % s;
    const w = 10 + (i % 14);
    const h = 8 + ((i * 7) % 10);
    ctx.fillStyle = i % 2 === 0 ? 'rgba(92, 98, 92, 0.28)' : 'rgba(68, 72, 66, 0.34)';
    ctx.fillRect(x, y, w, h);
    ctx.strokeStyle = 'rgba(18, 20, 18, 0.45)';
    ctx.lineWidth = 1;
    ctx.strokeRect(x, y, w, h);
  }

  return finalizeTexture(canvas, 9, 9);
}

/**
 * Soft radial gradient texture for Trīsgalvis's internal sternum critical-opening glow.
 */
export function createInternalGlowTexture(): THREE.CanvasTexture {
  const s = 128;
  const { canvas, ctx } = makeCanvas(s, s);
  const half = s * 0.5;
  const grad = ctx.createRadialGradient(half, half, 0, half, half, half);
  grad.addColorStop(0.0, 'rgba(255, 252, 232, 1.0)');
  grad.addColorStop(0.18, 'rgba(255, 224, 130, 0.92)');
  grad.addColorStop(0.45, 'rgba(255, 152, 38, 0.42)');
  grad.addColorStop(0.78, 'rgba(215, 78, 12, 0.09)');
  grad.addColorStop(1.0, 'rgba(180, 40, 0, 0.0)');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, s, s);

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.ClampToEdgeWrapping;
  tex.wrapT = THREE.ClampToEdgeWrapping;
  tex.needsUpdate = true;
  return tex;
}
