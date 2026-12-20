import * as THREE from 'three';
import type {
  ArrowStyle,
  FlowerPalette,
  PlanterMaterialStyle,
  SeasonMode,
  SidewalkColorPreset,
  SidewalkPattern,
  SpeedLimitValue,
} from '../types/config';

/** Deterministic PRNG for repeatable cracks, aggregate, wear, and patches */
function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function makeCanvas(w: number, h: number): [HTMLCanvasElement, CanvasRenderingContext2D] {
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d')!;
  return [canvas, ctx];
}

function configureTexture(
  canvas: HTMLCanvasElement,
  isColor: boolean,
  anisotropy: number,
  repeatX = 1,
  repeatY = 1,
  wrap: THREE.Wrapping = THREE.RepeatWrapping,
): THREE.CanvasTexture {
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = isColor ? THREE.SRGBColorSpace : THREE.NoColorSpace;
  tex.wrapS = wrap;
  tex.wrapT = wrap;
  tex.repeat.set(repeatX, repeatY);
  tex.anisotropy = Math.max(1, anisotropy);
  tex.needsUpdate = true;
  return tex;
}

export interface AsphaltTextureSet {
  albedo: THREE.CanvasTexture;
  roughness: THREE.CanvasTexture;
  normal: THREE.CanvasTexture;
  dispose: () => void;
}

/**
 * Generates seamless-feel PBR asphalt albedo, roughness, and normal maps
 * with mineral aggregate, repair patches, hairline cracks, and subtle polish.
 */
export function buildAsphaltTextures(
  opts: { tone: number; cracks: number; patches: number },
  anisotropy: number,
): AsphaltTextureSet {
  const size = 512;
  const rng = mulberry32(42071);

  const [albedoC, aCtx] = makeCanvas(size, size);
  const [roughC, rCtx] = makeCanvas(size, size);
  const [heightC, hCtx] = makeCanvas(size, size);

  const base = Math.round(THREE.MathUtils.clamp(opts.tone, 0.12, 0.62) * 255);
  aCtx.fillStyle = `rgb(${base},${base + 2},${base + 4})`;
  aCtx.fillRect(0, 0, size, size);

  rCtx.fillStyle = 'rgb(212,212,212)';
  rCtx.fillRect(0, 0, size, size);

  hCtx.fillStyle = 'rgb(128,128,128)';
  hCtx.fillRect(0, 0, size, size);

  // Subtle macro tonal variation (wraps smoothly via 3x3 tiling stamps)
  for (let i = 0; i < 42; i++) {
    const cx = rng() * size;
    const cy = rng() * size;
    const rad = 36 + rng() * 88;
    const delta = (rng() - 0.5) * 26;
    const shade = THREE.MathUtils.clamp(Math.round(base + delta), 18, 220);
    for (let ox = -1; ox <= 1; ox++) {
      for (let oy = -1; oy <= 1; oy++) {
        const g = aCtx.createRadialGradient(cx + ox * size, cy + oy * size, 2, cx + ox * size, cy + oy * size, rad);
        g.addColorStop(0, `rgba(${shade},${shade + 1},${shade + 2},0.22)`);
        g.addColorStop(1, `rgba(${shade},${shade + 1},${shade + 2},0)`);
        aCtx.fillStyle = g;
        aCtx.fillRect(cx + ox * size - rad, cy + oy * size - rad, rad * 2, rad * 2);
      }
    }
  }

  // Repair patches (rectangular dark bitumen patches with tarred seam)
  if (opts.patches > 0.02) {
    const patchCount = Math.round(1 + opts.patches * 6);
    for (let i = 0; i < patchCount; i++) {
      const px = rng() * size * 0.72;
      const py = rng() * size * 0.78;
      const pw = 48 + rng() * 96;
      const ph = 30 + rng() * 72;
      const darken = Math.round(14 + rng() * 18 * opts.patches);
      const pv = Math.max(18, base - darken);
      const pAlpha = THREE.MathUtils.clamp(0.32 + opts.patches * 0.55, 0, 0.88);

      aCtx.fillStyle = `rgba(${pv},${pv + 1},${pv + 3},${pAlpha})`;
      aCtx.fillRect(px, py, pw, ph);

      // Tarred perimeter seam
      aCtx.strokeStyle = `rgba(16,18,22,${Math.min(0.82, pAlpha + 0.15)})`;
      aCtx.lineWidth = 2.2;
      aCtx.strokeRect(px, py, pw, ph);

      // Patches are slightly smoother/shinier than weathered asphalt
      const rv = Math.round(165 - opts.patches * 30);
      rCtx.fillStyle = `rgba(${rv},${rv},${rv},${pAlpha * 0.85})`;
      rCtx.fillRect(px, py, pw, ph);

      hCtx.fillStyle = `rgba(142,142,142,${pAlpha * 0.5})`;
      hCtx.fillRect(px, py, pw, ph);
    }
  }

  // Fine mineral aggregate grains (pixel buffer for razor sharpness and speed)
  const aImg = aCtx.getImageData(0, 0, size, size);
  const rImg = rCtx.getImageData(0, 0, size, size);
  const hImg = hCtx.getImageData(0, 0, size, size);
  const ad = aImg.data;
  const rd = rImg.data;
  const hd = hImg.data;

  for (let i = 0; i < size * size; i++) {
    const idx = i * 4;
    const n1 = rng();
    const grain = n1 < 0.08 ? 26 + rng() * 24 : n1 > 0.86 ? -(18 + rng() * 22) : (rng() - 0.5) * 18;
    ad[idx] = THREE.MathUtils.clamp(ad[idx] + grain, 10, 240);
    ad[idx + 1] = THREE.MathUtils.clamp(ad[idx + 1] + grain, 10, 240);
    ad[idx + 2] = THREE.MathUtils.clamp(ad[idx + 2] + grain * 0.96, 10, 240);

    const rNoise = (rng() - 0.5) * 34 - grain * 0.4;
    const rv = THREE.MathUtils.clamp(rd[idx] + rNoise, 95, 250);
    rd[idx] = rv;
    rd[idx + 1] = rv;
    rd[idx + 2] = rv;

    const hv = THREE.MathUtils.clamp(hd[idx] + grain * 1.45, 0, 255);
    hd[idx] = hv;
    hd[idx + 1] = hv;
    hd[idx + 2] = hv;
  }

  aCtx.putImageData(aImg, 0, 0);
  rCtx.putImageData(rImg, 0, 0);
  hCtx.putImageData(hImg, 0, 0);

  // Subtle aggregate flecks (slightly bigger quartz / dark basalt chips)
  for (let i = 0; i < 2400; i++) {
    const x = rng() * size;
    const y = rng() * size;
    const s = 1 + rng() * 1.8;
    const bright = rng() > 0.45;
    const shade = bright ? Math.min(220, base + 42 + rng() * 35) : Math.max(12, base - 28 - rng() * 18);
    aCtx.fillStyle = `rgba(${shade},${shade},${shade + 2},0.48)`;
    aCtx.fillRect(x, y, s, s);
    hCtx.fillStyle = bright ? 'rgba(182,182,182,0.55)' : 'rgba(85,85,85,0.5)';
    hCtx.fillRect(x, y, s, s);
  }

  // Hairline branching cracks
  if (opts.cracks > 0.02) {
    const crackCount = Math.round(2 + opts.cracks * 14);
    const drawCrack = (x0: number, y0: number, ang: number, len: number, width: number, depth: number) => {
      if (depth > 2 || len < 10) return;
      aCtx.beginPath();
      rCtx.beginPath();
      hCtx.beginPath();
      let x = x0;
      let y = y0;
      let a = ang;
      aCtx.moveTo(x, y);
      rCtx.moveTo(x, y);
      hCtx.moveTo(x, y);
      const steps = Math.max(4, Math.floor(len / 8));
      for (let s = 0; s < steps; s++) {
        a += (rng() - 0.5) * 0.65;
        x += Math.cos(a) * 8;
        y += Math.sin(a) * 8;
        aCtx.lineTo(x, y);
        rCtx.lineTo(x, y);
        hCtx.lineTo(x, y);
        if (rng() < 0.11 && depth < 2) {
          drawCrack(x, y, a + (rng() > 0.5 ? 0.55 : -0.55), len * 0.45, width * 0.65, depth + 1);
        }
      }
      const alpha = THREE.MathUtils.clamp(0.32 + opts.cracks * 0.6, 0, 0.9);
      aCtx.strokeStyle = `rgba(12,13,16,${alpha})`;
      aCtx.lineWidth = width;
      aCtx.stroke();

      rCtx.strokeStyle = `rgba(245,245,245,${alpha})`;
      rCtx.lineWidth = width + 0.6;
      rCtx.stroke();

      hCtx.strokeStyle = `rgba(30,30,30,${alpha})`;
      hCtx.lineWidth = width + 1.0;
      hCtx.stroke();
    };

    for (let i = 0; i < crackCount; i++) {
      drawCrack(rng() * size, rng() * size, rng() * Math.PI * 2, 55 + rng() * 140, 1.0 + rng() * 1.3 * opts.cracks, 0);
    }
  }

  // Convert height map to tangent-space normal map via Sobel derivative
  const hData = hCtx.getImageData(0, 0, size, size).data;
  const [normC, nCtx] = makeCanvas(size, size);
  const nImg = nCtx.createImageData(size, size);
  const nd = nImg.data;
  const strength = 1.85;

  const sampleH = (x: number, y: number): number => {
    const wx = ((x % size) + size) % size;
    const wy = ((y % size) + size) % size;
    return hData[(wy * size + wx) * 4] / 255;
  };

  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const hL = sampleH(x - 1, y);
      const hR = sampleH(x + 1, y);
      const hD = sampleH(x, y + 1);
      const hU = sampleH(x, y - 1);
      const dx = (hL - hR) * strength;
      const dy = (hU - hD) * strength;
      const dz = 1.0;
      const invLen = 1 / Math.sqrt(dx * dx + dy * dy + dz * dz);
      const idx = (y * size + x) * 4;
      nd[idx] = Math.round((dx * invLen * 0.5 + 0.5) * 255);
      nd[idx + 1] = Math.round((dy * invLen * 0.5 + 0.5) * 255);
      nd[idx + 2] = Math.round((dz * invLen * 0.5 + 0.5) * 255);
      nd[idx + 3] = 255;
    }
  }
  nCtx.putImageData(nImg, 0, 0);

  const albedo = configureTexture(albedoC, true, anisotropy, 6, 2);
  const roughness = configureTexture(roughC, false, anisotropy, 6, 2);
  const normal = configureTexture(normC, false, anisotropy, 6, 2);

  return {
    albedo,
    roughness,
    normal,
    dispose: () => {
      albedo.dispose();
      roughness.dispose();
      normal.dispose();
    },
  };
}

/**
 * Generates an independent procedural wear mask canvas (black/alpha)
 * used with `destination-out` compositing on clean road markings.
 * Concentrates erosion along longitudinal tire wheel-track bands & jagged transverse cracks.
 */
function buildWearMaskCanvas(
  w: number,
  h: number,
  wear: number,
  totalLanes = 2,
  edgeInset = 24,
): HTMLCanvasElement {
  const [canvas, ctx] = makeCanvas(w, h);
  if (wear <= 0.005) return canvas;

  const rng = mulberry32(99173);
  ctx.clearRect(0, 0, w, h);

  const innerH = h - edgeInset * 2;
  const laneH = innerH / Math.max(1, totalLanes);

  // 1. Tire wheel-track abrasion bands centered around 27% & 73% of each lane width
  for (let li = 0; li < totalLanes; li++) {
    const laneTop = edgeInset + li * laneH;
    for (const trackFrac of [0.27, 0.73]) {
      const ty = laneTop + laneH * trackFrac;
      const bandH = laneH * (0.22 + wear * 0.14);
      const grad = ctx.createLinearGradient(0, ty - bandH * 0.5, 0, ty + bandH * 0.5);
      const peakA = THREE.MathUtils.clamp(wear * 0.68, 0, 0.85);
      grad.addColorStop(0, 'rgba(0,0,0,0)');
      grad.addColorStop(0.5, `rgba(0,0,0,${peakA})`);
      grad.addColorStop(1, 'rgba(0,0,0,0)');
      ctx.fillStyle = grad;
      ctx.fillRect(0, ty - bandH * 0.5, w, bandH);

      // Sharp longitudinal skid/scuff scratches inside each tire track
      const scuffCount = Math.round(45 + wear * 160);
      for (let i = 0; i < scuffCount; i++) {
        const sx = rng() * w;
        const sy = ty + (rng() - 0.5) * bandH * 0.9;
        const sw = 32 + rng() * (140 + wear * 260);
        const sh = 1.2 + rng() * (3.2 + wear * 5.0);
        const a = THREE.MathUtils.clamp((0.2 + rng() * 0.55) * wear * 1.25, 0, 0.96);
        ctx.fillStyle = `rgba(0,0,0,${a})`;
        ctx.fillRect(sx, sy, sw, sh);
      }
    }
  }

  // 2. Jagged asphalt crack streaks cutting across markings
  const crackCount = Math.round(6 + wear * 28);
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  for (let c = 0; c < crackCount; c++) {
    let cx = rng() * w;
    let cy = rng() * h;
    const steps = 8 + Math.floor(rng() * 14);
    ctx.strokeStyle = `rgba(0,0,0,${THREE.MathUtils.clamp(0.45 + wear * 0.5, 0, 0.98)})`;
    ctx.lineWidth = 1.2 + rng() * (2.6 + wear * 3.8);
    ctx.beginPath();
    ctx.moveTo(cx, cy);
    for (let s = 0; s < steps; s++) {
      cx += (rng() - 0.35) * 42;
      cy += (rng() - 0.5) * 68;
      ctx.lineTo(cx, cy);
    }
    ctx.stroke();
  }

  // 3. Asphalt stone aggregate chipping speckles through thermoplastic paint
  const flakeCount = Math.round((2200 + wear * 18000) * (w / 2048));
  for (let i = 0; i < flakeCount; i++) {
    const x = rng() * w;
    const y = rng() * h;
    const s = 1 + rng() * (2.2 + wear * 4.2);
    const alpha = THREE.MathUtils.clamp((0.22 + rng() * 0.72) * wear * 1.32, 0, 1);
    ctx.fillStyle = `rgba(0,0,0,${alpha})`;
    ctx.fillRect(x, y, s, s);
  }

  // 4. Larger peeled paint pockets at higher wear levels
  if (wear > 0.16) {
    const patchCount = Math.round(wear * 115 * (w / 2048));
    for (let i = 0; i < patchCount; i++) {
      const x = rng() * w;
      const y = rng() * h;
      const rx = (8 + rng() * (18 + wear * 34)) * (w / 2048);
      const ry = 3 + rng() * (7 + wear * 16);
      const grad = ctx.createRadialGradient(x, y, 0.5, x, y, Math.max(rx, ry));
      const strength = THREE.MathUtils.clamp((wear - 0.12) * 1.18, 0, 0.98);
      grad.addColorStop(0, `rgba(0,0,0,${strength})`);
      grad.addColorStop(1, 'rgba(0,0,0,0)');
      ctx.save();
      ctx.translate(x, y);
      ctx.scale(1, ry / rx);
      ctx.fillStyle = grad;
      ctx.beginPath();
      ctx.arc(0, 0, rx, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    }
  }

  return canvas;
}

/**
 * Draws an authentic Japanese diamond warning mark (◇) with ALL 4 vertices razor sharp.
 * Oriented along +X/-X travel direction.
 */
function drawSharpDiamond(
  ctx: CanvasRenderingContext2D,
  cx: number,
  cy: number,
  halfLen: number,
  halfWid: number,
  strokeW: number,
  color: string,
): void {
  ctx.save();
  ctx.lineJoin = 'miter';
  ctx.miterLimit = 10;
  ctx.lineCap = 'butt';
  ctx.fillStyle = color;

  // Outer sharp diamond polygon
  ctx.beginPath();
  ctx.moveTo(cx - halfLen, cy);
  ctx.lineTo(cx, cy - halfWid);
  ctx.lineTo(cx + halfLen, cy);
  ctx.lineTo(cx, cy + halfWid);
  ctx.closePath();

  // Exact Euclidean parallel inset so stroke width is uniform along all 4 legs and every vertex stays razor sharp
  const hyp = Math.hypot(halfLen, halfWid) || 1;
  const sinA = halfWid / hyp;
  const cosA = halfLen / hyp;
  const innerLen = Math.max(0.02, halfLen - strokeW / sinA);
  const innerWid = Math.max(0.02, halfWid - strokeW / cosA);
  ctx.moveTo(cx - innerLen, cy);
  ctx.lineTo(cx, cy + innerWid);
  ctx.lineTo(cx + innerLen, cy);
  ctx.lineTo(cx, cy - innerWid);
  ctx.closePath();

  ctx.fill('evenodd');
  ctx.restore();
}

/**
 * Draws Japanese elongated vertical road-surface speed limit numerals (30/40/50/60).
 * Outer corners and bends have gentle rounding, while inner counters and the '4'
 * pinch/notch are razor-sharp.
 * Coordinate convention: drawn upright reading left-to-right facing a driver heading -X.
 */
function drawJapaneseRoadDigit(
  ctx: CanvasRenderingContext2D,
  digit: string,
  x: number,
  y: number,
  w: number,
  h: number,
  color: string,
): void {
  const sw = w * 0.27; // thick road-paint stroke
  ctx.save();
  ctx.translate(x, y);
  ctx.fillStyle = color;

  if (digit === '0') {
    // Rounded outer capsule rectangle, crisp tight inner stadium counter
    const rx = w * 0.48;
    const ry = h * 0.22;
    ctx.beginPath();
    ctx.roundRect(0, 0, w, h, [rx, rx, rx, rx].map((r) => Math.min(r, w * 0.5, ry)));
    // Sharp-ended tall inner counter
    const ix = sw;
    const iy = h * 0.135;
    const iw = w - sw * 2;
    const ih = h - iy * 2;
    ctx.moveTo(ix + iw * 0.16, iy);
    ctx.lineTo(ix + iw * 0.84, iy);
    ctx.lineTo(ix + iw, iy + ih * 0.12);
    ctx.lineTo(ix + iw, iy + ih * 0.88);
    ctx.lineTo(ix + iw * 0.84, iy + ih);
    ctx.lineTo(ix + iw * 0.16, iy + ih);
    ctx.lineTo(ix, iy + ih * 0.88);
    ctx.lineTo(ix, iy + ih * 0.12);
    ctx.closePath();
    ctx.fill('evenodd');
  } else if (digit === '3') {
    // Authentic rounded outer profile with sharp inner waist pinch
    ctx.beginPath();
    ctx.moveTo(w * 0.04, h * 0.17);
    ctx.quadraticCurveTo(w * 0.08, 0, w * 0.5, 0);
    ctx.quadraticCurveTo(w * 0.96, 0, w * 0.97, h * 0.24);
    ctx.quadraticCurveTo(w * 0.97, h * 0.41, w * 0.72, h * 0.485);
    // Sharp waist pinch on right
    ctx.lineTo(w * 0.72, h * 0.515);
    ctx.quadraticCurveTo(w, h * 0.58, w, h * 0.76);
    ctx.quadraticCurveTo(w, h, w * 0.5, h);
    ctx.quadraticCurveTo(w * 0.06, h, w * 0.02, h * 0.8);
    ctx.lineTo(w * 0.29, h * 0.76);
    ctx.quadraticCurveTo(w * 0.31, h * 0.87, w * 0.5, h * 0.87);
    ctx.quadraticCurveTo(w * 0.72, h * 0.87, w * 0.72, h * 0.73);
    // Crisp sharp inner shelf
    ctx.lineTo(w * 0.72, h * 0.56);
    ctx.lineTo(w * 0.33, h * 0.56);
    ctx.lineTo(w * 0.33, h * 0.43);
    ctx.lineTo(w * 0.7, h * 0.43);
    ctx.lineTo(w * 0.7, h * 0.25);
    ctx.quadraticCurveTo(w * 0.7, h * 0.13, w * 0.5, h * 0.13);
    ctx.quadraticCurveTo(w * 0.33, h * 0.13, w * 0.3, h * 0.24);
    ctx.closePath();
    ctx.fill();
  } else if (digit === '4') {
    // Japanese road-marking '4': rounded outer corners with razor-sharp inner triangle & horizontal notch/waist
    ctx.beginPath();
    ctx.moveTo(w * 0.54, 0);
    ctx.lineTo(w * 0.82, 0);
    ctx.lineTo(w * 0.82, h * 0.62);
    ctx.lineTo(w * 0.99, h * 0.62);
    ctx.lineTo(w * 0.99, h * 0.77);
    ctx.lineTo(w * 0.82, h * 0.77);
    ctx.lineTo(w * 0.82, h);
    ctx.lineTo(w * 0.55, h);
    ctx.lineTo(w * 0.55, h * 0.77);
    // Sharp pinch step under bar
    ctx.lineTo(w * 0.02, h * 0.77);
    ctx.lineTo(w * 0.02, h * 0.59);
    ctx.closePath();

    // Sharp triangular inner counter cutout
    ctx.moveTo(w * 0.55, h * 0.21);
    ctx.lineTo(w * 0.55, h * 0.62);
    ctx.lineTo(w * 0.26, h * 0.62);
    ctx.closePath();
    ctx.fill('evenodd');
  } else if (digit === '5') {
    ctx.beginPath();
    ctx.moveTo(w * 0.12, 0);
    ctx.lineTo(w * 0.91, 0);
    ctx.lineTo(w * 0.91, h * 0.15);
    ctx.lineTo(w * 0.36, h * 0.15);
    ctx.lineTo(w * 0.32, h * 0.41);
    ctx.lineTo(w * 0.52, h * 0.35);
    ctx.quadraticCurveTo(w * 0.98, h * 0.35, w * 0.98, h * 0.68);
    ctx.quadraticCurveTo(w * 0.98, h, w * 0.5, h);
    ctx.quadraticCurveTo(w * 0.06, h, w * 0.02, h * 0.76);
    ctx.lineTo(w * 0.29, h * 0.73);
    ctx.quadraticCurveTo(w * 0.31, h * 0.86, w * 0.5, h * 0.86);
    ctx.quadraticCurveTo(w * 0.71, h * 0.86, w * 0.71, h * 0.67);
    ctx.quadraticCurveTo(w * 0.71, h * 0.49, w * 0.5, h * 0.49);
    ctx.lineTo(w * 0.29, h * 0.53);
    ctx.lineTo(w * 0.08, h * 0.51);
    ctx.closePath();
    ctx.fill();
  } else if (digit === '6') {
    // Rounded outer contour, sharp-edged inner counter & crisp notch at right opening
    ctx.beginPath();
    ctx.moveTo(w * 0.52, 0);
    ctx.quadraticCurveTo(w * 0.92, 0, w * 0.96, h * 0.22);
    ctx.lineTo(w * 0.69, h * 0.25);
    ctx.quadraticCurveTo(w * 0.66, h * 0.13, w * 0.5, h * 0.13);
    ctx.quadraticCurveTo(w * 0.29, h * 0.13, w * 0.27, h * 0.45);
    // Sharp inner notch where upper bowl joins lower loop
    ctx.lineTo(w * 0.55, h * 0.38);
    ctx.quadraticCurveTo(w * 0.99, h * 0.38, w * 0.99, h * 0.69);
    ctx.quadraticCurveTo(w * 0.99, h, w * 0.5, h);
    ctx.quadraticCurveTo(w * 0.02, h, w * 0.02, h * 0.52);
    ctx.quadraticCurveTo(w * 0.02, 0, w * 0.52, 0);
    ctx.closePath();

    // Sharp-cornered lower inner counter
    ctx.moveTo(w * 0.31, h * 0.54);
    ctx.lineTo(w * 0.68, h * 0.54);
    ctx.lineTo(w * 0.72, h * 0.62);
    ctx.lineTo(w * 0.72, h * 0.78);
    ctx.lineTo(w * 0.65, h * 0.86);
    ctx.lineTo(w * 0.36, h * 0.86);
    ctx.lineTo(w * 0.29, h * 0.78);
    ctx.lineTo(w * 0.29, h * 0.62);
    ctx.closePath();
    ctx.fill('evenodd');
  }

  ctx.restore();
}

function drawSpeedLimitMark(
  ctx: CanvasRenderingContext2D,
  speed: SpeedLimitValue,
  cx: number,
  cy: number,
  lanePxH: number,
  scale: number,
  color: string,
): void {
  if (!speed) return;
  const text = String(speed);
  ctx.save();
  // Rotate so a driver traveling toward -X reads the elongated digits upright ahead of them
  ctx.translate(cx, cy);
  ctx.rotate(Math.PI / 2);

  const digitW = Math.min(lanePxH * 0.25, 58) * scale;
  const digitH = digitW * 2.55; // authentic Japanese elongated vertical aspect ratio
  const gap = digitW * 0.24;
  const totalW = digitW * text.length + gap * (text.length - 1);

  for (let i = 0; i < text.length; i++) {
    drawJapaneseRoadDigit(
      ctx,
      text[i],
      -totalW / 2 + i * (digitW + gap),
      -digitH / 2,
      digitW,
      digitH,
      color,
    );
  }
  ctx.restore();
}

/** Draws crisp clean Japanese directional road arrows facing -X (travel direction) */
function drawArrowMark(
  ctx: CanvasRenderingContext2D,
  style: ArrowStyle,
  cx: number,
  cy: number,
  len: number,
  wid: number,
  color: string,
): void {
  if (style === 'none') return;
  ctx.save();
  ctx.translate(cx, cy);
  ctx.fillStyle = color;
  ctx.lineJoin = 'miter';
  ctx.miterLimit = 6;

  const shaftW = wid * 0.22;
  const hasStraight = style === 'straight' || style === 'straight-left' || style === 'straight-right';
  const hasLeft = style === 'left' || style === 'straight-left';
  const hasRight = style === 'right' || style === 'straight-right';

  const drawTriangleHead = (x0: number, y0: number, x1: number, y1: number, x2: number, y2: number) => {
    ctx.beginPath();
    ctx.moveTo(x0, y0);
    ctx.lineTo(x1, y1);
    ctx.lineTo(x2, y2);
    ctx.closePath();
    ctx.fill();
  };

  // Straight stem & sharp triangular tip pointing toward -X
  if (hasStraight) {
    ctx.fillRect(-len * 0.14, -shaftW * 0.5, len * 0.64, shaftW);
    drawTriangleHead(
      -len * 0.54, 0,
      -len * 0.12, -wid * 0.42,
      -len * 0.12, wid * 0.42,
    );
  } else {
    // Pure turn stem ends cleanly at elbow bend
    ctx.fillRect(len * 0.04, -shaftW * 0.5, len * 0.44, shaftW);
  }

  // Left turn branch (facing -X, driver's LEFT is +Y bottom side)
  if (hasLeft) {
    const branchX = hasStraight ? len * 0.06 : len * 0.04;
    const armHalf = shaftW * 0.46;
    ctx.beginPath();
    ctx.moveTo(branchX - armHalf, -shaftW * 0.42);
    ctx.lineTo(branchX + armHalf, -shaftW * 0.42);
    ctx.lineTo(branchX + armHalf, wid * 0.48);
    ctx.lineTo(branchX - armHalf, wid * 0.48);
    ctx.closePath();
    ctx.fill();

    drawTriangleHead(
      branchX, wid * 0.88,
      branchX - wid * 0.34, wid * 0.44,
      branchX + wid * 0.34, wid * 0.44,
    );
  }

  // Right turn branch (facing -X, driver's RIGHT is -Y top side)
  if (hasRight) {
    const branchX = hasStraight ? len * 0.06 : len * 0.04;
    const armHalf = shaftW * 0.46;
    ctx.beginPath();
    ctx.moveTo(branchX - armHalf, shaftW * 0.42);
    ctx.lineTo(branchX + armHalf, shaftW * 0.42);
    ctx.lineTo(branchX + armHalf, -wid * 0.48);
    ctx.lineTo(branchX - armHalf, -wid * 0.48);
    ctx.closePath();
    ctx.fill();

    drawTriangleHead(
      branchX, -wid * 0.88,
      branchX - wid * 0.34, -wid * 0.44,
      branchX + wid * 0.34, -wid * 0.44,
    );
  }

  ctx.restore();
}

/** Draws No U-turn (転回禁止) road surface auxiliary mark */
function drawNoUTurnMark(
  ctx: CanvasRenderingContext2D,
  cx: number,
  cy: number,
  size: number,
  color: string,
): void {
  ctx.save();
  ctx.translate(cx, cy);
  ctx.rotate(Math.PI / 2);

  // Outer warning ring
  ctx.strokeStyle = color;
  ctx.lineWidth = size * 0.11;
  ctx.beginPath();
  ctx.arc(0, 0, size * 0.46, 0, Math.PI * 2);
  ctx.stroke();

  // U-turn arrow inside
  ctx.strokeStyle = color;
  ctx.lineWidth = size * 0.1;
  ctx.lineCap = 'butt';
  ctx.beginPath();
  ctx.moveTo(size * 0.15, size * 0.24);
  ctx.lineTo(size * 0.15, -size * 0.06);
  ctx.arc(0, -size * 0.06, size * 0.15, 0, Math.PI, true);
  ctx.lineTo(-size * 0.15, size * 0.12);
  ctx.stroke();

  // Arrowhead pointing down on left leg
  ctx.fillStyle = color;
  ctx.beginPath();
  ctx.moveTo(-size * 0.15, size * 0.28);
  ctx.lineTo(-size * 0.28, size * 0.08);
  ctx.lineTo(-size * 0.02, size * 0.08);
  ctx.closePath();
  ctx.fill();

  // Diagonal prohibition slash
  ctx.strokeStyle = '#d9483b';
  ctx.lineWidth = size * 0.11;
  ctx.beginPath();
  ctx.moveTo(-size * 0.34, -size * 0.34);
  ctx.lineTo(size * 0.34, size * 0.34);
  ctx.stroke();

  ctx.restore();
}



export interface RoadMarkingsOptions {
  totalLanes: number;
  forwardLanes: number;
  opposingLanes: number;
  isOneWay: boolean;
  isSingleLane: boolean;
  centerLineYellow: boolean;
  crosswalkEnabled: boolean;
  stopLineEnabled: boolean;
  diamondMarkEnabled: boolean;
  speedLimit: SpeedLimitValue;
  arrowStyle: ArrowStyle;
  noUTurnEnabled: boolean;
  busPriorityEnabled: boolean;
  markingWear: number;
  markingScale: number;
  scrollMode: 'loop' | 'static-intersection';
  tileLengthMeters?: number;
  roadWidthMeters?: number;
}

/**
 * Generates a high-resolution (4096×1024) transparent road marking layer synced to the exact
 * world cycle of `intersectionGroup` (tileLengthMeters = 64m) so crosswalk, stop lines,
 * lane dividers, diamonds (◇), speed digits, arrows, bus priority, and no-U-turn marks
 * NEVER drift into or overlap one another.
 *
 * Every symbol is drawn in isotropic world meters (`pxPerMeterX`, `pxPerMeterY`) so Japanese
 * road marking proportions (e.g. diamond ◇ ~4.2m × 1.56m ≈ 2.69:1) stay authentic on all lane counts.
 */
export function buildRoadMarkingsTexture(
  opts: RoadMarkingsOptions,
  anisotropy: number,
): THREE.CanvasTexture {
  const w = 4096;
  const h = 1024;
  const tileLenM = opts.tileLengthMeters ?? 64;
  const roadWM = Math.max(2.5, opts.roadWidthMeters ?? opts.totalLanes * 3.25);
  const edgeInset = 24;
  const roadInnerH = h - edgeInset * 2;
  const laneH = roadInnerH / opts.totalLanes;
  const laneWM = roadWM / opts.totalLanes;

  const pxPerMX = w / tileLenM;
  const pxPerMY = roadInnerH / roadWM;

  const [cleanC, ctx] = makeCanvas(w, h);
  const white = '#eef1f3';
  const yellow = '#dfb024';

  // Exclusion zones synced with buildCrosswalkTexture (center = x = 0 / x = tileLenM):
  //   Crosswalk zebra stripes: local x ∈ [-2.63, +1.16]
  //   Forward stop line (+Z):  local x = +2.31
  //   Opposing stop line (-Z): local x = -3.88
  const hasIntersection = opts.crosswalkEnabled || opts.stopLineEnabled;
  const clearBeforeStop = opts.stopLineEnabled ? 2.68 : 1.55;
  const clearPastZebra = opts.stopLineEnabled ? 4.28 : 2.95;

  const isInLineExclusion = (xm: number) => {
    if (!hasIntersection) return false;
    return xm <= clearBeforeStop || xm >= tileLenM - clearPastZebra;
  };
  const isInEdgeExclusion = (xm: number) => {
    if (!opts.crosswalkEnabled) return false;
    return xm <= 1.48 || xm >= tileLenM - 2.95;
  };

  // Helper to draw horizontal bar segments skipping exclusion zones
  const drawSegmentedLine = (
    yPx: number,
    thickPx: number,
    color: string,
    dashed: boolean,
    dashM: number,
    gapM: number,
    skipFn: (xm: number) => boolean,
  ) => {
    ctx.fillStyle = color;
    const stepM = 0.25;
    if (!dashed) {
      let segStart = -1;
      for (let xm = 0; xm <= tileLenM; xm += stepM) {
        const blocked = xm >= tileLenM || skipFn(xm);
        if (!blocked && segStart < 0) segStart = xm;
        if (blocked && segStart >= 0) {
          ctx.fillRect(segStart * pxPerMX, yPx - thickPx * 0.5, (xm - segStart) * pxPerMX, thickPx);
          segStart = -1;
        }
      }
      return;
    }

    const period = dashM + gapM;
    for (let x0 = 0; x0 < tileLenM; x0 += period) {
      let segStart = -1;
      const xEnd = Math.min(tileLenM, x0 + dashM);
      for (let xm = x0; xm <= xEnd + 0.001; xm += stepM) {
        const clamped = Math.min(xm, xEnd);
        const blocked = xm > xEnd || skipFn(clamped);
        if (!blocked && segStart < 0) segStart = clamped;
        if (blocked && segStart >= 0) {
          const segW = (clamped - segStart) * pxPerMX;
          if (segW >= 4) {
            ctx.fillRect(segStart * pxPerMX, yPx - thickPx * 0.5, segW, thickPx);
          }
          segStart = -1;
        }
      }
    }
  };

  // Outer shoulder solid white boundary lines (break cleanly at crosswalk ramps)
  drawSegmentedLine(edgeInset, 14, white, false, 0, 0, isInEdgeExclusion);
  drawSegmentedLine(h - edgeInset, 14, white, false, 0, 0, isInEdgeExclusion);

  // Lane divider lines & center line (never slice through crosswalk stripes or stop lines)
  if (opts.totalLanes > 1) {
    for (let i = 1; i < opts.totalLanes; i++) {
      const y = edgeInset + i * laneH;
      const isCenterDivider = !opts.isOneWay && i === opts.opposingLanes;
      if (isCenterDivider) {
        if (opts.centerLineYellow) {
          drawSegmentedLine(y, 18, yellow, false, 0, 0, isInLineExclusion);
        } else {
          drawSegmentedLine(y, 16, white, true, 3.2, 3.2, isInLineExclusion);
        }
      } else {
        drawSegmentedLine(y, 12, white, true, 3.0, 3.4, isInLineExclusion);
      }
    }
  }

  // Japanese left-hand traffic: forward lanes (moving -X) sit on lower (+Z) half
  const forwardStartIdx = opts.opposingLanes;
  const forwardLaneCenters: number[] = [];
  for (let i = 0; i < opts.forwardLanes; i++) {
    forwardLaneCenters.push(edgeInset + (forwardStartIdx + i + 0.5) * laneH);
  }

  const allowBusPriority = opts.busPriorityEnabled && !opts.isSingleLane;
  const allowNoUTurn = opts.noUTurnEnabled && !opts.isOneWay;

  // Base real-world marking scale upgraded for clear visibility against vehicle guide frame
  // Keep every symbol strictly within lane boundaries & longitudinal gaps so ZERO overlap ever happens
  const msLaneCap = Math.max(0.55, (laneWM * 0.88) / 1.98);
  const msSlotCap = 1.42; // guarantees ≥1.5m clearance between consecutive symbols even at 3.0x slider
  const ms = Math.min(opts.markingScale, msLaneCap, msSlotCap);

  // Non-overlapping fixed slots along the 64m tile (all well outside [-6.2m, +5.8m] crosswalk exclusion zone!)
  const slotArrowM = 10.6;
  const slotSpeedM = 20.6;
  const slotDiamond1M = 31.2;
  const slotAuxM = 42.2;
  const slotDiamond2M = 52.8;

  for (let li = 0; li < forwardLaneCenters.length; li++) {
    const cy = forwardLaneCenters[li];

    // 1. Directional Arrow (closest to stop line with ≥4.5m clearance)
    if (opts.arrowStyle !== 'none') {
      const effectiveArrow: ArrowStyle =
        opts.isSingleLane && (opts.arrowStyle === 'straight-left' || opts.arrowStyle === 'straight-right')
          ? 'straight'
          : opts.arrowStyle;
      ctx.save();
      ctx.translate(slotArrowM * pxPerMX, cy);
      ctx.scale(pxPerMX, pxPerMY);
      drawArrowMark(ctx, effectiveArrow, 0, 0, 5.2 * ms, 1.88 * ms, white);
      ctx.restore();
    }

    // 2. Speed limit numerals (bold Japanese elongated vertical style in real-world meters)
    if (opts.speedLimit > 0) {
      ctx.save();
      ctx.translate(slotSpeedM * pxPerMX, cy);
      ctx.scale(pxPerMX, pxPerMY);
      drawSpeedLimitMark(ctx, opts.speedLimit, 0, 0, 4.3 * ms, 1.0, white);
      ctx.restore();
    }

    // 3. Authentic Japanese Diamond ◇ (5.4m × 2.0m ≈ 2.70:1 ratio, razor-sharp acute vertices!)
    if (opts.diamondMarkEnabled) {
      const dHalfLenM = 2.7 * ms;
      const dHalfWidM = 1.0 * ms;
      const dStrokeM = 0.21 * ms;

      ctx.save();
      ctx.translate(slotDiamond1M * pxPerMX, cy);
      ctx.scale(pxPerMX, pxPerMY);
      drawSharpDiamond(ctx, 0, 0, dHalfLenM, dHalfWidM, dStrokeM, white);
      ctx.restore();

      ctx.save();
      ctx.translate(slotDiamond2M * pxPerMX, cy);
      ctx.scale(pxPerMX, pxPerMY);
      drawSharpDiamond(ctx, 0, 0, dHalfLenM, dHalfWidM, dStrokeM, white);
      ctx.restore();
    }

    // 4. Bus priority on outermost left lane (never stacked onto diamond/speed/arrow)
    if (allowBusPriority && li === forwardLaneCenters.length - 1) {
      ctx.save();
      ctx.translate(slotAuxM * pxPerMX, cy);
      ctx.scale(pxPerMX, pxPerMY);
      ctx.rotate(Math.PI / 2);
      ctx.scale(0.0118, 0.052);
      ctx.fillStyle = '#eab034';
      ctx.font = `700 ${Math.round(58 * ms)}px "Noto Sans JP", sans-serif`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText('バス優先', 0, 0);
      ctx.restore();
      drawSegmentedLine(cy + laneH * 0.44, 7, 'rgba(234, 176, 52, 0.84)', false, 0, 0, isInLineExclusion);
    }

    // 5. No U-turn auxiliary circle on innermost lane (true circular meter ratio)
    if (allowNoUTurn && li === 0) {
      ctx.save();
      ctx.translate(slotAuxM * pxPerMX, cy);
      ctx.scale(pxPerMX, pxPerMY);
      drawNoUTurnMark(ctx, 0, 0, 2.38 * ms, white);
      ctx.restore();
    }
  }

  // Opposing lanes (moving +X, approaching crosswalk from -X = tileLenM - offset)
  if (!opts.isOneWay && opts.opposingLanes > 0) {
    for (let i = 0; i < opts.opposingLanes; i++) {
      const cy = edgeInset + (i + 0.5) * laneH;
      if (opts.arrowStyle !== 'none') {
        ctx.save();
        ctx.translate((tileLenM - slotArrowM) * pxPerMX, cy);
        ctx.scale(pxPerMX, pxPerMY);
        ctx.rotate(Math.PI);
        drawArrowMark(ctx, 'straight', 0, 0, 5.2 * ms, 1.84 * ms, white);
        ctx.restore();
      }
      if (opts.diamondMarkEnabled) {
        ctx.save();
        ctx.translate((tileLenM - slotDiamond1M) * pxPerMX, cy);
        ctx.scale(pxPerMX, pxPerMY);
        drawSharpDiamond(ctx, 0, 0, 2.7 * ms, 1.0 * ms, 0.21 * ms, white);
        ctx.restore();
      }
    }
  }

  // Subtle glass-bead thermoplastic paint grain (source-atop keeps edges crisp)
  const grainRng = mulberry32(44201);
  ctx.save();
  ctx.globalCompositeOperation = 'source-atop';
  for (let i = 0; i < 6500; i++) {
    const gx = grainRng() * w;
    const gy = grainRng() * h;
    ctx.fillStyle = grainRng() > 0.5 ? 'rgba(255,255,255,0.08)' : 'rgba(65,70,76,0.08)';
    ctx.fillRect(gx, gy, 2.5, 1.5);
  }
  ctx.restore();

  // Composite independent tire-track & crack wear mask via destination-out
  if (opts.markingWear > 0.005) {
    const wearMask = buildWearMaskCanvas(w, h, opts.markingWear, opts.totalLanes, edgeInset);
    ctx.save();
    ctx.globalCompositeOperation = 'destination-out';
    ctx.drawImage(wearMask, 0, 0);
    ctx.restore();
  }

  return configureTexture(cleanC, true, anisotropy, 1, 1, THREE.RepeatWrapping);
}

/**
 * Generates high-resolution (2048×2048) crosswalk zebra stripes + stop line texture
 * with thermoplastic grain and lane-aligned tire-track `destination-out` wear mask.
 */
export function buildCrosswalkTexture(
  opts: {
    crosswalkEnabled: boolean;
    stopLineEnabled: boolean;
    totalLanes: number;
    forwardLanes: number;
    opposingLanes: number;
    isOneWay: boolean;
    markingWear: number;
  },
  anisotropy: number,
): THREE.CanvasTexture {
  const w = 2048;
  const h = 2048;
  const [canvas, ctx] = makeCanvas(w, h);
  const white = '#f0f2f4';
  const edgeInset = 48;
  const innerH = h - edgeInset * 2;
  const laneH = innerH / opts.totalLanes;

  if (opts.crosswalkEnabled) {
    const stripeCount = Math.max(6, Math.round(opts.totalLanes * 3.8));
    const slotH = (innerH - 56) / stripeCount;
    const stripeH = slotH * 0.56;
    const xStart = w * 0.25;
    const stripeW = w * 0.36;
    ctx.fillStyle = white;
    for (let i = 0; i < stripeCount; i++) {
      const y = edgeInset + 28 + i * slotH + (slotH - stripeH) * 0.5;
      ctx.fillRect(xStart, y, stripeW, stripeH);
    }
  }

  if (opts.stopLineEnabled) {
    ctx.fillStyle = white;
    const stopX = w * 0.72;
    const lineW = 94;
    // Stop line across forward lanes (+Z lower portion)
    const fStartY = edgeInset + opts.opposingLanes * laneH + 8;
    const fHeight = opts.forwardLanes * laneH - 16;
    ctx.fillRect(stopX, fStartY, lineW, fHeight);

    // Opposing stop line for two-way roads
    if (!opts.isOneWay && opts.opposingLanes > 0) {
      const oHeight = opts.opposingLanes * laneH - 16;
      ctx.fillRect(w * 0.13, edgeInset + 8, lineW, oHeight);
    }
  }

  // Subtle thermoplastic texture grain
  const gRng = mulberry32(88317);
  ctx.save();
  ctx.globalCompositeOperation = 'source-atop';
  for (let i = 0; i < 4200; i++) {
    ctx.fillStyle = gRng() > 0.5 ? 'rgba(255,255,255,0.08)' : 'rgba(55,60,68,0.09)';
    ctx.fillRect(gRng() * w, gRng() * h, 3, 2);
  }
  ctx.restore();

  if (opts.markingWear > 0.005) {
    const wearMask = buildWearMaskCanvas(w, h, opts.markingWear, opts.totalLanes, edgeInset);
    ctx.save();
    ctx.globalCompositeOperation = 'destination-out';
    ctx.drawImage(wearMask, 0, 0);
    ctx.restore();
  }

  return configureTexture(canvas, true, anisotropy, 1, 1, THREE.ClampToEdgeWrapping);
}

export interface SidewalkTextureSet {
  albedo: THREE.CanvasTexture;
  normal: THREE.CanvasTexture;
  roughness: THREE.CanvasTexture;
  dispose: () => void;
}

const SIDEWALK_PALETTES: Record<
  SidewalkColorPreset,
  { base: [number, number, number]; alt: [number, number, number]; grout: string }
> = {
  gray: { base: [148, 151, 154], alt: [136, 139, 143], grout: '#797d80' },
  sand: { base: [176, 152, 128], alt: [154, 120, 98], grout: '#8b7b6c' },
  slate: { base: [118, 128, 140], alt: [100, 110, 124], grout: '#606a76' },
  charcoal: { base: [82, 86, 92], alt: [68, 72, 78], grout: '#42464c' },
  retro: { base: [142, 134, 118], alt: [114, 108, 96], grout: '#645e54' },
  'snow-country': { base: [170, 176, 182], alt: [150, 158, 166], grout: '#949ea8' },
};

/**
 * Generates sidewalk tile PBR textures supporting 6 geometric paving patterns,
 * 6 curated color presets, adjustable tile scale, grout width, and color variation.
 */
export function buildSidewalkTextures(
  opts: {
    tileScale: number;
    groutWidth: number;
    pattern?: SidewalkPattern;
    colorPreset?: SidewalkColorPreset;
    colorVariation?: number;
  },
  anisotropy: number,
): SidewalkTextureSet {
  const size = 512;
  const pattern: SidewalkPattern = opts.pattern ?? 'interlocking';
  const palette = SIDEWALK_PALETTES[opts.colorPreset ?? 'gray'];
  const variation = THREE.MathUtils.clamp(opts.colorVariation ?? 0.35, 0, 1);
  const rng = mulberry32(31415 + pattern.length * 191 + (opts.colorPreset?.length ?? 0) * 37);
  const [aC, aCtx] = makeCanvas(size, size);
  const [hC, hCtx] = makeCanvas(size, size);
  const [rC, rCtx] = makeCanvas(size, size);

  const tiles = pattern === 'large-slab' ? 2 : pattern === 'tile-grid' ? 6 : 4;
  const cell = size / tiles;
  const groutPx = Math.max(0.8, cell * opts.groutWidth * (pattern === 'large-slab' ? 0.42 : 0.72));

  aCtx.fillStyle = palette.grout;
  aCtx.fillRect(0, 0, size, size);
  hCtx.fillStyle = '#727272';
  hCtx.fillRect(0, 0, size, size);
  rCtx.fillStyle = '#dedede';
  rCtx.fillRect(0, 0, size, size);

  const drawTileBlock = (
    tx: number,
    ty: number,
    tw: number,
    th: number,
    useAlt: boolean,
  ) => {
    const src = useAlt ? palette.alt : palette.base;
    const toneShift = (rng() - 0.5) * 44 * variation;
    const warmShift = (rng() - 0.5) * 16 * variation;
    const r = Math.round(THREE.MathUtils.clamp(src[0] + toneShift + warmShift, 32, 224));
    const g = Math.round(THREE.MathUtils.clamp(src[1] + toneShift + warmShift * 0.25, 32, 224));
    const b = Math.round(THREE.MathUtils.clamp(src[2] + toneShift - warmShift * 0.45, 32, 224));
    aCtx.fillStyle = `rgb(${r},${g},${b})`;
    aCtx.fillRect(tx, ty, tw, th);

    // Subtle bevel highlight
    aCtx.strokeStyle = 'rgba(255,255,255,0.06)';
    aCtx.lineWidth = 1;
    aCtx.strokeRect(tx + 0.5, ty + 0.5, Math.max(1, tw - 1), Math.max(1, th - 1));

    const hv = Math.round(142 + (rng() - 0.5) * 16 * (0.4 + variation * 0.6));
    hCtx.fillStyle = `rgb(${hv},${hv},${hv})`;
    hCtx.fillRect(tx, ty, tw, th);

    const rv = Math.round(202 + (rng() - 0.5) * 28);
    rCtx.fillStyle = `rgb(${rv},${rv},${rv})`;
    rCtx.fillRect(tx, ty, tw, th);
  };

  if (pattern === 'herringbone') {
    const brickW = size / 4;
    const brickH = brickW * 0.5;
    for (let row = -2; row < 12; row++) {
      for (let col = -2; col < 10; col++) {
        const vertical = (row + col) % 2 === 0;
        const bx = col * brickH;
        const by = row * brickH;
        if (vertical) {
          drawTileBlock(bx + groutPx * 0.5, by + groutPx * 0.5, brickH - groutPx, brickW - groutPx, (col & 1) === 0);
        } else {
          drawTileBlock(bx + groutPx * 0.5, by + groutPx * 0.5, brickW - groutPx, brickH - groutPx, (row & 1) === 1);
        }
      }
    }
  } else {
    for (let row = 0; row < tiles; row++) {
      const stagger =
        pattern === 'interlocking' || pattern === 'tactile-accent'
          ? row % 2 === 0
            ? 0
            : cell * 0.5
          : 0;
      for (let col = -1; col <= tiles; col++) {
        const tx = col * cell + stagger + groutPx * 0.5;
        const ty = row * cell + groutPx * 0.5;
        const tw = cell - groutPx;
        const th = cell - groutPx;
        const useAlt =
          pattern === 'checker'
            ? (row + col) % 2 === 0
            : pattern === 'interlocking'
              ? rng() > 0.55
              : rng() > 0.68;
        drawTileBlock(tx, ty, tw, th, useAlt);

        // Tactile-accent mode adds crisp lengthwise architectural border grooves
        if (pattern === 'tactile-accent') {
          aCtx.fillStyle = 'rgba(42,46,50,0.22)';
          aCtx.fillRect(tx, ty + th * 0.14, tw, 2);
          aCtx.fillRect(tx, ty + th * 0.84, tw, 2);
          hCtx.fillStyle = '#5c5c5c';
          hCtx.fillRect(tx, ty + th * 0.14, tw, 2);
          hCtx.fillRect(tx, ty + th * 0.84, tw, 2);
        }
      }
    }
  }

  // Broad weathering / foot-traffic patina stains
  for (let i = 0; i < 28; i++) {
    const sx = rng() * size;
    const sy = rng() * size;
    const sr = 26 + rng() * 68;
    const dark = rng() > 0.35;
    for (let ox = -1; ox <= 1; ox++) {
      for (let oy = -1; oy <= 1; oy++) {
        const g = aCtx.createRadialGradient(sx + ox * size, sy + oy * size, 2, sx + ox * size, sy + oy * size, sr);
        g.addColorStop(0, dark ? 'rgba(66,68,64,0.12)' : 'rgba(215,212,204,0.08)');
        g.addColorStop(1, 'rgba(66,68,64,0)');
        aCtx.fillStyle = g;
        aCtx.fillRect(sx + ox * size - sr, sy + oy * size - sr, sr * 2, sr * 2);
      }
    }
  }

  // Fine mineral aggregate noise baked at pixel level
  const aImg = aCtx.getImageData(0, 0, size, size);
  const hImg = hCtx.getImageData(0, 0, size, size);
  const rImg = rCtx.getImageData(0, 0, size, size);
  const ad = aImg.data;
  const hd = hImg.data;
  const rd = rImg.data;
  for (let i = 0; i < size * size; i++) {
    const idx = i * 4;
    const n = (rng() - 0.5) * 18;
    const grit = rng() < 0.06 ? 12 : rng() > 0.94 ? -12 : 0;
    ad[idx] = THREE.MathUtils.clamp(ad[idx] + n + grit, 40, 232);
    ad[idx + 1] = THREE.MathUtils.clamp(ad[idx + 1] + n + grit, 40, 232);
    ad[idx + 2] = THREE.MathUtils.clamp(ad[idx + 2] + n + grit * 0.9, 40, 232);
    hd[idx] = THREE.MathUtils.clamp(hd[idx] + n * 1.1, 0, 255);
    hd[idx + 1] = hd[idx];
    hd[idx + 2] = hd[idx];
    rd[idx] = THREE.MathUtils.clamp(rd[idx] - n * 0.7, 130, 248);
    rd[idx + 1] = rd[idx];
    rd[idx + 2] = rd[idx];
  }
  aCtx.putImageData(aImg, 0, 0);
  hCtx.putImageData(hImg, 0, 0);
  rCtx.putImageData(rImg, 0, 0);

  // Faint weathered hairline cracks across a few tiles
  for (let c = 0; c < 4; c++) {
    let x = rng() * size;
    let y = rng() * size;
    let ang = rng() * Math.PI * 2;
    aCtx.beginPath();
    hCtx.beginPath();
    aCtx.moveTo(x, y);
    hCtx.moveTo(x, y);
    for (let s = 0; s < 10; s++) {
      ang += (rng() - 0.5) * 0.7;
      x += Math.cos(ang) * 7;
      y += Math.sin(ang) * 7;
      aCtx.lineTo(x, y);
      hCtx.lineTo(x, y);
    }
    aCtx.strokeStyle = 'rgba(55,56,54,0.22)';
    aCtx.lineWidth = 0.8;
    aCtx.stroke();
    hCtx.strokeStyle = 'rgba(60,60,60,0.45)';
    hCtx.lineWidth = 1.1;
    hCtx.stroke();
  }

  // Height -> Normal map (subtle relief)
  const hData = hCtx.getImageData(0, 0, size, size).data;
  const [nC, nCtx] = makeCanvas(size, size);
  const nImg = nCtx.createImageData(size, size);
  const nd = nImg.data;
  const sH = (x: number, y: number) =>
    hData[((((y % size) + size) % size) * size + (((x % size) + size) % size)) * 4] / 255;

  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const dx = (sH(x - 1, y) - sH(x + 1, y)) * 1.45;
      const dy = (sH(x, y - 1) - sH(x, y + 1)) * 1.45;
      const inv = 1 / Math.sqrt(dx * dx + dy * dy + 1);
      const idx = (y * size + x) * 4;
      nd[idx] = Math.round((dx * inv * 0.5 + 0.5) * 255);
      nd[idx + 1] = Math.round((dy * inv * 0.5 + 0.5) * 255);
      nd[idx + 2] = Math.round((inv * 0.5 + 0.5) * 255);
      nd[idx + 3] = 255;
    }
  }
  nCtx.putImageData(nImg, 0, 0);

  const repX = THREE.MathUtils.clamp(22 / Math.max(0.3, opts.tileScale), 6, 60);
  const repY = THREE.MathUtils.clamp(2.8 / Math.max(0.3, opts.tileScale), 1, 14);

  const albedo = configureTexture(aC, true, anisotropy, repX, repY);
  const normal = configureTexture(nC, false, anisotropy, repX, repY);
  const roughness = configureTexture(rC, false, anisotropy, repX, repY);

  return {
    albedo,
    normal,
    roughness,
    dispose: () => {
      albedo.dispose();
      normal.dispose();
      roughness.dispose();
    },
  };
}

/** Tactile paving block texture (点字ブロック): calm, weathered ochre-yellow instead of bright toy yellow */
export function buildTactileBlockTexture(anisotropy: number): {
  albedo: THREE.CanvasTexture;
  normal: THREE.CanvasTexture;
  dispose: () => void;
} {
  const size = 128;
  const rng = mulberry32(27182);
  const [aC, aCtx] = makeCanvas(size, size);
  const [nC, nCtx] = makeCanvas(size, size);

  // Calm weathered Japanese ochre-yellow
  aCtx.fillStyle = '#b4984c';
  aCtx.fillRect(0, 0, size, size);
  aCtx.strokeStyle = 'rgba(76,65,40,0.42)';
  aCtx.lineWidth = 2.5;
  aCtx.strokeRect(1.5, 1.5, size - 3, size - 3);

  nCtx.fillStyle = 'rgb(128,128,255)';
  nCtx.fillRect(0, 0, size, size);

  // Subtle grime & aggregate speckles
  for (let i = 0; i < 420; i++) {
    const sx = rng() * size;
    const sy = rng() * size;
    const d = rng() > 0.45 ? 1 : -1;
    aCtx.fillStyle = d > 0 ? 'rgba(220,200,140,0.16)' : 'rgba(65,56,36,0.22)';
    aCtx.fillRect(sx, sy, 1.5, 1.5);
  }

  // Raised guide ribs (誘導ブロック)
  for (let i = 0; i < 4; i++) {
    const y = 16 + i * 32;
    aCtx.fillStyle = '#c4a95a';
    aCtx.fillRect(10, y - 4, size - 20, 7);
    aCtx.fillStyle = 'rgba(72,60,32,0.4)';
    aCtx.fillRect(10, y + 3, size - 20, 2.5);

    nCtx.fillStyle = 'rgb(128,196,255)';
    nCtx.fillRect(10, y - 4, size - 20, 3.5);
    nCtx.fillStyle = 'rgb(128,68,255)';
    nCtx.fillRect(10, y, size - 20, 3.5);
  }

  const albedo = configureTexture(aC, true, anisotropy, 64, 1);
  const normal = configureTexture(nC, false, anisotropy, 64, 1);
  return {
    albedo,
    normal,
    dispose: () => {
      albedo.dispose();
      normal.dispose();
    },
  };
}

/** Realistic weathered concrete curb stone texture with expansion joints */
export function buildCurbTextures(anisotropy: number): {
  albedo: THREE.CanvasTexture;
  normal: THREE.CanvasTexture;
  dispose: () => void;
} {
  const w = 512;
  const h = 64;
  const rng = mulberry32(9091);
  const [aC, aCtx] = makeCanvas(w, h);
  const [nC, nCtx] = makeCanvas(w, h);

  aCtx.fillStyle = '#9aa0a4';
  aCtx.fillRect(0, 0, w, h);
  nCtx.fillStyle = 'rgb(128,128,255)';
  nCtx.fillRect(0, 0, w, h);

  const blockCount = 6;
  const bw = w / blockCount;
  for (let i = 0; i < blockCount; i++) {
    const shade = 148 + (rng() - 0.5) * 20;
    aCtx.fillStyle = `rgb(${Math.round(shade + 2)},${Math.round(shade)},${Math.round(shade - 2)})`;
    aCtx.fillRect(i * bw + 1, 0, bw - 2, h);

    // Subtle expansion seam
    aCtx.fillStyle = 'rgba(42,46,50,0.48)';
    aCtx.fillRect(i * bw, 0, 2, h);
    nCtx.fillStyle = 'rgb(88,128,255)';
    nCtx.fillRect(i * bw, 0, 2, h);
  }

  // Dirt & mineral speckling along bottom edge
  for (let i = 0; i < 650; i++) {
    const x = rng() * w;
    const y = rng() * h;
    const shade = rng() > 0.45 ? 'rgba(60,58,52,0.2)' : 'rgba(215,216,214,0.16)';
    aCtx.fillStyle = shade;
    aCtx.fillRect(x, y, 2, 2);
  }

  const albedo = configureTexture(aC, true, anisotropy, 16, 1);
  const normal = configureTexture(nC, false, anisotropy, 16, 1);
  return {
    albedo,
    normal,
    dispose: () => {
      albedo.dispose();
      normal.dispose();
    },
  };
}

/** Cast-iron drainage steel grate texture with bearing bars, cross ribs, hex bolts, rust/mud, and normal map */
export function buildGrateTexture(rust: number, anisotropy: number): {
  albedo: THREE.CanvasTexture;
  roughness: THREE.CanvasTexture;
  normal: THREE.CanvasTexture;
  dispose: () => void;
} {
  const w = 256;
  const h = 128;
  const rng = mulberry32(7731);
  const [aC, aCtx] = makeCanvas(w, h);
  const [rC, rCtx] = makeCanvas(w, h);
  const [hC, hCtx] = makeCanvas(w, h);

  // Dark drainage channel void beneath grate bars
  aCtx.fillStyle = '#0e1115';
  aCtx.fillRect(0, 0, w, h);
  rCtx.fillStyle = '#f5f5f5';
  rCtx.fillRect(0, 0, w, h);
  hCtx.fillStyle = '#181818';
  hCtx.fillRect(0, 0, w, h);

  // Cast-iron frame border
  aCtx.fillStyle = '#4c535b';
  aCtx.fillRect(0, 0, w, 12);
  aCtx.fillRect(0, h - 12, w, 12);
  aCtx.fillRect(0, 0, 14, h);
  aCtx.fillRect(w - 14, 0, 14, h);

  rCtx.fillStyle = '#6f6f6f';
  rCtx.fillRect(0, 0, w, 12);
  rCtx.fillRect(0, h - 12, w, 12);
  rCtx.fillRect(0, 0, 14, h);
  rCtx.fillRect(w - 14, 0, 14, h);

  hCtx.fillStyle = '#dcdcdc';
  hCtx.fillRect(0, 0, w, 12);
  hCtx.fillRect(0, h - 12, w, 12);
  hCtx.fillRect(0, 0, 14, h);
  hCtx.fillRect(w - 14, 0, 14, h);

  // Dense transverse cast-iron bearing bars with bevel highlight
  for (let x = 20; x < w - 16; x += 14) {
    aCtx.fillStyle = '#535b64';
    aCtx.fillRect(x, 10, 6, h - 20);
    aCtx.fillStyle = '#757f8a';
    aCtx.fillRect(x, 10, 1.5, h - 20);
    aCtx.fillStyle = '#252a30';
    aCtx.fillRect(x + 4.5, 10, 1.5, h - 20);

    rCtx.fillStyle = '#626262';
    rCtx.fillRect(x, 10, 6, h - 20);
    hCtx.fillStyle = '#d4d4d4';
    hCtx.fillRect(x, 10, 6, h - 20);
  }

  // Longitudinal reinforcing ribs
  for (const ry of [h * 0.34, h * 0.66]) {
    aCtx.fillStyle = '#474f57';
    aCtx.fillRect(10, ry - 4, w - 20, 8);
    aCtx.fillStyle = '#6b747e';
    aCtx.fillRect(10, ry - 4, w - 20, 2);
    rCtx.fillStyle = '#6d6d6d';
    rCtx.fillRect(10, ry - 4, w - 20, 8);
    hCtx.fillStyle = '#e0e0e0';
    hCtx.fillRect(10, ry - 4, w - 20, 8);
  }

  // Corner recessed hex bolts
  const bolts: [number, number][] = [
    [7, 6],
    [w - 7, 6],
    [7, h - 6],
    [w - 7, h - 6],
  ];
  for (const [bx, by] of bolts) {
    aCtx.fillStyle = '#181c20';
    aCtx.beginPath();
    aCtx.arc(bx, by, 4, 0, Math.PI * 2);
    aCtx.fill();
    aCtx.fillStyle = '#626b75';
    aCtx.beginPath();
    aCtx.arc(bx, by, 2.1, 0, Math.PI * 2);
    aCtx.fill();
    hCtx.fillStyle = '#303030';
    hCtx.beginPath();
    hCtx.arc(bx, by, 4, 0, Math.PI * 2);
    hCtx.fill();
  }

  // Rust & mud weathering patches
  if (rust > 0.02) {
    const count = Math.round(36 + rust * 150);
    for (let i = 0; i < count; i++) {
      const rx = rng() * w;
      const ry = rng() * h;
      const rad = 4 + rng() * (12 + rust * 18);
      const isMud = rng() > 0.56;
      const g = aCtx.createRadialGradient(rx, ry, 0.5, rx, ry, rad);
      if (isMud) {
        g.addColorStop(0, `rgba(82,70,50,${rust * 0.58})`);
        g.addColorStop(1, 'rgba(82,70,50,0)');
      } else {
        g.addColorStop(0, `rgba(128,62,28,${rust * 0.62})`);
        g.addColorStop(1, 'rgba(128,62,28,0)');
      }
      aCtx.fillStyle = g;
      aCtx.fillRect(rx - rad, ry - rad, rad * 2, rad * 2);

      rCtx.fillStyle = `rgba(225,225,225,${rust * 0.45})`;
      rCtx.beginPath();
      rCtx.arc(rx, ry, rad * 0.7, 0, Math.PI * 2);
      rCtx.fill();
    }
  }

  // Height -> Normal map for crisp metal bar bevels
  const hData = hCtx.getImageData(0, 0, w, h).data;
  const [nC, nCtx] = makeCanvas(w, h);
  const nImg = nCtx.createImageData(w, h);
  const nd = nImg.data;
  const sH = (x: number, y: number) =>
    hData[((((y % h) + h) % h) * w + (((x % w) + w) % w)) * 4] / 255;

  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const dx = (sH(x - 1, y) - sH(x + 1, y)) * 2.6;
      const dy = (sH(x, y - 1) - sH(x, y + 1)) * 2.6;
      const inv = 1 / Math.sqrt(dx * dx + dy * dy + 1);
      const idx = (y * w + x) * 4;
      nd[idx] = Math.round((dx * inv * 0.5 + 0.5) * 255);
      nd[idx + 1] = Math.round((dy * inv * 0.5 + 0.5) * 255);
      nd[idx + 2] = Math.round((inv * 0.5 + 0.5) * 255);
      nd[idx + 3] = 255;
    }
  }
  nCtx.putImageData(nImg, 0, 0);

  const albedo = configureTexture(aC, true, anisotropy, 64, 1);
  const roughness = configureTexture(rC, false, anisotropy, 64, 1);
  const normal = configureTexture(nC, false, anisotropy, 64, 1);
  return {
    albedo,
    roughness,
    normal,
    dispose: () => {
      albedo.dispose();
      roughness.dispose();
      normal.dispose();
    },
  };
}

/** Cubicle louvered vent panel, rivets, subtle weathering & Japanese high-voltage warning decal */
export function buildCubicleFrontTexture(anisotropy: number): THREE.CanvasTexture {
  const w = 256;
  const h = 384;
  const rng = mulberry32(71041);
  const [c, ctx] = makeCanvas(w, h);

  // Industrial beige-gray powder-coated steel with gentle vertical gradient & rain grime
  const bg = ctx.createLinearGradient(0, 0, 0, h);
  bg.addColorStop(0, '#c8cbc4');
  bg.addColorStop(0.75, '#bdbfb8');
  bg.addColorStop(1, '#9fa29c');
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, w, h);

  // Powder-coat mottling & fine vertical rain streaks
  for (let i = 0; i < 1400; i++) {
    const v = 175 + Math.floor(rng() * 35);
    ctx.fillStyle = `rgba(${v},${v + 2},${v - 2},0.16)`;
    ctx.fillRect(rng() * w, rng() * h, 2 + rng() * 3, 2 + rng() * 3);
  }
  for (let s = 0; s < 22; s++) {
    const sx = rng() * w;
    const len = 35 + rng() * 140;
    const sg = ctx.createLinearGradient(sx, 0, sx, len);
    sg.addColorStop(0, 'rgba(62,65,60,0.16)');
    sg.addColorStop(1, 'rgba(62,65,60,0)');
    ctx.fillStyle = sg;
    ctx.fillRect(sx, 0, 2 + rng() * 4, len);
  }

  // Recessed double door seams
  ctx.strokeStyle = '#626764';
  ctx.lineWidth = 4;
  ctx.strokeRect(12, 12, w - 24, h - 24);
  ctx.beginPath();
  ctx.moveTo(w / 2, 12);
  ctx.lineTo(w / 2, h - 12);
  ctx.stroke();

  // Inner highlight bevel edge
  ctx.strokeStyle = 'rgba(255,255,255,0.22)';
  ctx.lineWidth = 1.5;
  ctx.strokeRect(15, 15, w - 30, h - 30);

  // Louvered vent slots
  for (let side = 0; side < 2; side++) {
    const lx = side === 0 ? 28 : w / 2 + 16;
    const lw = w / 2 - 44;
    for (let y = 262; y < 344; y += 9) {
      ctx.fillStyle = '#323638';
      ctx.fillRect(lx, y, lw, 4);
      ctx.fillStyle = '#dcddd7';
      ctx.fillRect(lx, y + 4, lw, 2);
    }
  }

  // Upper inspection louver
  for (let y = 34; y < 86; y += 9) {
    ctx.fillStyle = '#383c3e';
    ctx.fillRect(28, y, w / 2 - 44, 4);
    ctx.fillRect(w / 2 + 16, y, w / 2 - 44, 4);
  }

  // Corner mounting rivets
  ctx.fillStyle = '#6e7370';
  for (const rx of [20, w - 20]) {
    for (const ry of [22, h / 2, h - 22]) {
      ctx.beginPath();
      ctx.arc(rx, ry, 2.5, 0, Math.PI * 2);
      ctx.fill();
    }
  }

  // Yellow high-voltage warning plate (slightly weathered)
  ctx.fillStyle = '#eab308';
  ctx.fillRect(w / 2 + 22, 124, 82, 58);
  ctx.strokeStyle = '#1f2937';
  ctx.lineWidth = 3;
  ctx.strokeRect(w / 2 + 22, 124, 82, 58);
  ctx.fillStyle = '#111827';
  ctx.font = '700 18px "Noto Sans JP", sans-serif';
  ctx.textAlign = 'center';
  ctx.fillText('危険', w / 2 + 63, 148);
  ctx.font = '700 13px "Noto Sans JP", sans-serif';
  ctx.fillText('高圧電気', w / 2 + 63, 170);

  // Recessed latch handles & keyhole
  ctx.fillStyle = '#2d3135';
  ctx.fillRect(w / 2 - 22, 175, 10, 38);
  ctx.fillRect(w / 2 + 12, 175, 10, 38);
  ctx.fillStyle = '#9aa1a7';
  ctx.beginPath();
  ctx.arc(w / 2 - 17, 198, 2.2, 0, Math.PI * 2);
  ctx.arc(w / 2 + 17, 198, 2.2, 0, Math.PI * 2);
  ctx.fill();

  return configureTexture(c, true, anisotropy, 1, 1, THREE.ClampToEdgeWrapping);
}

/** Soft radial glow texture for traffic signal halos, streetlights & spray */
export function buildRadialGlowTexture(innerRgba = 'rgba(255,255,255,0.95)', outerRgba = 'rgba(255,255,255,0)'): THREE.CanvasTexture {
  const size = 128;
  const [c, ctx] = makeCanvas(size, size);
  const g = ctx.createRadialGradient(size / 2, size / 2, 2, size / 2, size / 2, size / 2);
  g.addColorStop(0, innerRgba);
  g.addColorStop(0.32, innerRgba.replace(/[\d.]+\)$/, '0.45)'));
  g.addColorStop(1, outerRgba);
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, size, size);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;
  return tex;
}

/** Soft tire track streak canvas texture (for cloudy rubber / snow ruts) */
export function buildTireTrackTexture(mode: 'rubber' | 'rut', anisotropy: number): THREE.CanvasTexture {
  const w = 512;
  const h = 128;
  const [c, ctx] = makeCanvas(w, h);
  ctx.clearRect(0, 0, w, h);

  if (mode === 'rubber') {
    const g = ctx.createLinearGradient(0, 0, w, 0);
    g.addColorStop(0, 'rgba(18,20,24,0)');
    g.addColorStop(0.25, 'rgba(18,20,24,0.34)');
    g.addColorStop(0.75, 'rgba(18,20,24,0.28)');
    g.addColorStop(1, 'rgba(18,20,24,0)');
    ctx.fillStyle = g;
    ctx.fillRect(0, 22, w, 84);
    // Subtle tread grooves
    ctx.fillStyle = 'rgba(8,10,12,0.16)';
    for (let x = 0; x < w; x += 18) {
      ctx.fillRect(x, 26, 8, 22);
      ctx.fillRect(x + 6, 80, 8, 22);
    }
  } else {
    // Deep recessed snow tire rut with darker wet asphalt center & packed snow edges
    const g = ctx.createLinearGradient(0, 0, w, 0);
    g.addColorStop(0, 'rgba(54,60,68,0)');
    g.addColorStop(0.18, 'rgba(54,60,68,0.82)');
    g.addColorStop(0.85, 'rgba(64,72,82,0.72)');
    g.addColorStop(1, 'rgba(54,60,68,0)');
    ctx.fillStyle = g;
    ctx.fillRect(0, 28, w, 72);

    ctx.fillStyle = 'rgba(220,232,245,0.48)';
    for (let x = 0; x < w; x += 22) {
      ctx.fillRect(x, 18, 12, 10);
      ctx.fillRect(x + 8, 100, 12, 10);
    }
  }

  return configureTexture(c, true, anisotropy, 1, 1, THREE.ClampToEdgeWrapping);
}

/** Pedestrian signal LED pictogram canvas (256x256 with smoked bezel & micro-dot matrix) */
export function buildPedSignalIconTexture(mode: 'walk' | 'stop'): THREE.CanvasTexture {
  const size = 256;
  const [c, ctx] = makeCanvas(size, size);
  ctx.fillStyle = '#06090c';
  ctx.fillRect(0, 0, size, size);

  // Subtle smoked glass border
  ctx.strokeStyle = 'rgba(255,255,255,0.06)';
  ctx.lineWidth = 4;
  ctx.strokeRect(4, 4, size - 8, size - 8);

  const col = mode === 'walk' ? '#1de3d8' : '#f24236';
  ctx.fillStyle = col;
  ctx.strokeStyle = col;

  // Head
  ctx.beginPath();
  ctx.arc(128, 56, 24, 0, Math.PI * 2);
  ctx.fill();

  if (mode === 'walk') {
    ctx.lineWidth = 24;
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    ctx.beginPath();
    ctx.moveTo(128, 86);
    ctx.lineTo(124, 148);
    ctx.moveTo(126, 98);
    ctx.lineTo(80, 134);
    ctx.moveTo(126, 98);
    ctx.lineTo(176, 124);
    ctx.moveTo(124, 144);
    ctx.lineTo(84, 214);
    ctx.moveTo(124, 144);
    ctx.lineTo(174, 214);
    ctx.stroke();
  } else {
    ctx.beginPath();
    ctx.roundRect(96, 88, 64, 78, 12);
    ctx.fill();
    ctx.fillRect(102, 162, 22, 58);
    ctx.fillRect(132, 162, 22, 58);
    ctx.fillRect(76, 92, 20, 66);
    ctx.fillRect(160, 92, 20, 66);
  }

  // Subtle micro-dot LED matrix grid mask over pictogram
  ctx.save();
  ctx.globalCompositeOperation = 'source-atop';
  ctx.fillStyle = 'rgba(0,0,0,0.22)';
  for (let y = 0; y < size; y += 8) {
    ctx.fillRect(0, y, size, 1.5);
  }
  for (let x = 0; x < size; x += 8) {
    ctx.fillRect(x, 0, 1.5, size);
  }
  ctx.restore();

  // Delicate curved glass sheen
  const sheen = ctx.createLinearGradient(0, 0, size * 0.7, size * 0.7);
  sheen.addColorStop(0, 'rgba(255,255,255,0.14)');
  sheen.addColorStop(0.42, 'rgba(255,255,255,0.0)');
  ctx.fillStyle = sheen;
  ctx.fillRect(0, 0, size, size);

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;
  return tex;
}

/**
 * Photorealistic 256×256 traffic signal optical lens texture with concentric
 * Fresnel reflector rings, micro-prism LED array dots, rubber gasket rim, and curved sheen.
 */
export function buildSignalLensTexture(
  kind: 'green' | 'yellow' | 'red',
  anisotropy: number,
): { map: THREE.CanvasTexture; emissiveMap: THREE.CanvasTexture; dispose: () => void } {
  const size = 256;
  const cx = size * 0.5;
  const cy = size * 0.5;
  const maxR = size * 0.48;

  const [aC, aCtx] = makeCanvas(size, size);
  const [eC, eCtx] = makeCanvas(size, size);

  const hues = {
    green: { core: '#5affdd', mid: '#14cfab', edge: '#074036', off: '#0d2622' },
    yellow: { core: '#ffe57a', mid: '#f0ac12', edge: '#523404', off: '#29200a' },
    red: { core: '#ff7b78', mid: '#e52b2d', edge: '#4a0c0e', off: '#280d0e' },
  }[kind];

  // Base smoked reflector fill
  aCtx.fillStyle = '#07090b';
  aCtx.fillRect(0, 0, size, size);
  eCtx.fillStyle = '#000000';
  eCtx.fillRect(0, 0, size, size);

  // Outer rubber seal gasket
  aCtx.beginPath();
  aCtx.arc(cx, cy, maxR, 0, Math.PI * 2);
  aCtx.fillStyle = hues.off;
  aCtx.fill();

  // Concentric Fresnel micro-prism rings
  for (let r = maxR * 0.92; r > 12; r -= 14) {
    aCtx.beginPath();
    aCtx.arc(cx, cy, r, 0, Math.PI * 2);
    aCtx.strokeStyle = 'rgba(255,255,255,0.08)';
    aCtx.lineWidth = 2.2;
    aCtx.stroke();

    eCtx.beginPath();
    eCtx.arc(cx, cy, r, 0, Math.PI * 2);
    eCtx.strokeStyle = hues.edge;
    eCtx.lineWidth = 3;
    eCtx.stroke();
  }

  // Emissive optical gradient core (controlled so ACES never clips to ugly flat white)
  const eGrad = eCtx.createRadialGradient(cx, cy, 4, cx, cy, maxR * 0.92);
  eGrad.addColorStop(0, hues.core);
  eGrad.addColorStop(0.55, hues.mid);
  eGrad.addColorStop(0.9, hues.edge);
  eGrad.addColorStop(1, '#000000');
  eCtx.beginPath();
  eCtx.arc(cx, cy, maxR * 0.92, 0, Math.PI * 2);
  eCtx.fillStyle = eGrad;
  eCtx.fill();

  // Radial LED micro-lens array dots
  for (let ring = 1; ring <= 6; ring++) {
    const rr = ring * 16;
    const count = Math.round(ring * 8);
    for (let i = 0; i < count; i++) {
      const ang = (i / count) * Math.PI * 2;
      const dx = cx + Math.cos(ang) * rr;
      const dy = cy + Math.sin(ang) * rr;
      aCtx.fillStyle = 'rgba(255,255,255,0.12)';
      aCtx.beginPath();
      aCtx.arc(dx, dy, 3.2, 0, Math.PI * 2);
      aCtx.fill();

      eCtx.fillStyle = ring <= 3 ? hues.core : hues.mid;
      eCtx.beginPath();
      eCtx.arc(dx, dy, 3.4, 0, Math.PI * 2);
      eCtx.fill();
    }
  }

  // Top curved glass specular crescent on albedo
  const spec = aCtx.createRadialGradient(cx - 24, cy - 42, 4, cx - 16, cy - 28, maxR * 0.72);
  spec.addColorStop(0, 'rgba(255,255,255,0.34)');
  spec.addColorStop(0.45, 'rgba(255,255,255,0.06)');
  spec.addColorStop(1, 'rgba(255,255,255,0)');
  aCtx.beginPath();
  aCtx.arc(cx, cy, maxR * 0.92, 0, Math.PI * 2);
  aCtx.fillStyle = spec;
  aCtx.fill();

  // Dark inner bevel ring
  aCtx.beginPath();
  aCtx.arc(cx, cy, maxR * 0.94, 0, Math.PI * 2);
  aCtx.strokeStyle = 'rgba(0,0,0,0.68)';
  aCtx.lineWidth = 8;
  aCtx.stroke();

  const map = configureTexture(aC, true, anisotropy, 1, 1, THREE.ClampToEdgeWrapping);
  const emissiveMap = configureTexture(eC, true, anisotropy, 1, 1, THREE.ClampToEdgeWrapping);
  return {
    map,
    emissiveMap,
    dispose: () => {
      map.dispose();
      emissiveMap.dispose();
    },
  };
}

/** Realistic vertical furrowed tree bark albedo + normal maps */
export function buildBarkTexture(anisotropy: number): {
  albedo: THREE.CanvasTexture;
  normal: THREE.CanvasTexture;
  dispose: () => void;
} {
  const size = 256;
  const rng = mulberry32(31415);
  const [aC, aCtx] = makeCanvas(size, size);
  const [nC, nCtx] = makeCanvas(size, size);

  aCtx.fillStyle = '#4c3b2e';
  aCtx.fillRect(0, 0, size, size);
  nCtx.fillStyle = 'rgb(128,128,255)';
  nCtx.fillRect(0, 0, size, size);

  for (let i = 0; i < 65; i++) {
    const x = rng() * size;
    const w = 3 + rng() * 10;
    const shade = Math.round(52 + (rng() - 0.5) * 32);
    aCtx.fillStyle = `rgb(${shade + 14},${shade + 4},${shade - 6})`;
    aCtx.fillRect(x, 0, w, size);

    nCtx.fillStyle = rng() > 0.5 ? 'rgb(96,128,255)' : 'rgb(160,128,255)';
    nCtx.fillRect(x, 0, w * 0.4, size);
  }
  for (let i = 0; i < 400; i++) {
    const x = rng() * size;
    const y = rng() * size;
    aCtx.fillStyle = rng() > 0.5 ? 'rgba(28,22,16,0.38)' : 'rgba(130,118,98,0.22)';
    aCtx.fillRect(x, y, 2 + rng() * 3, 10 + rng() * 28);
  }

  const albedo = configureTexture(aC, true, anisotropy, 1, 2);
  const normal = configureTexture(nC, false, anisotropy, 1, 2);
  return {
    albedo,
    normal,
    dispose: () => {
      albedo.dispose();
      normal.dispose();
    },
  };
}

/**
 * Generates a 512×512 high-detail botanical foliage bough alpha card for street trees.
 * Renders real twigs, overlapping leaf blades with inner core AO shading, and seasonal blossoms/colors.
 */
export function buildFoliageClusterTexture(
  season: SeasonMode,
  seed: number,
  snowAmount: number,
  anisotropy: number,
): THREE.CanvasTexture {
  const size = 512;
  const cx = size * 0.5;
  const cy = size * 0.5;
  const rng = mulberry32(seed);
  const [c, ctx] = makeCanvas(size, size);
  ctx.clearRect(0, 0, size, size);

  const palettes: Record<Exclude<SeasonMode, 'winter'>, string[]> = {
    spring: ['#e89eb3', '#f5c2d1', '#f9dce6', '#72995b', '#93b572'],
    summer: ['#254b27', '#2f5f30', '#3d7438', '#4f8944', '#659950'],
    autumn: ['#8c2b1b', '#b84220', '#d67422', '#e0a52c', '#6e2318'],
  };
  const pal = season === 'winter' ? ['#3d4045'] : palettes[season];

  // Subtle branching twig skeleton inside cluster
  ctx.strokeStyle = 'rgba(54, 41, 30, 0.85)';
  ctx.lineCap = 'round';
  for (let t = 0; t < 12; t++) {
    const ang = (t / 12) * Math.PI * 2 + (rng() - 0.5) * 0.3;
    const len = 95 + rng() * 115;
    ctx.lineWidth = 3 + rng() * 3.5;
    ctx.beginPath();
    ctx.moveTo(cx, cy);
    ctx.quadraticCurveTo(
      cx + Math.cos(ang + 0.15) * len * 0.55,
      cy + Math.sin(ang + 0.15) * len * 0.55,
      cx + Math.cos(ang) * len,
      cy + Math.sin(ang) * len,
    );
    ctx.stroke();
  }

  // Layered botanical leaf blades / cherry blossoms (inner darker -> outer sunlit)
  const leafCount = season === 'spring' ? 190 : 165;
  for (let i = 0; i < leafCount; i++) {
    const r = Math.pow(rng(), 0.62) * (size * 0.43);
    const ang = rng() * Math.PI * 2;
    const lx = cx + Math.cos(ang) * r;
    const ly = cy + Math.sin(ang) * r;
    const rot = ang + (rng() - 0.5) * 1.6;
    const coreDark = THREE.MathUtils.clamp(0.56 + (r / (size * 0.44)) * 0.52, 0.55, 1.08);

    const baseHex = pal[Math.floor(rng() * pal.length)];
    const col = new THREE.Color(baseHex).multiplyScalar(coreDark);
    ctx.save();
    ctx.translate(lx, ly);
    ctx.rotate(rot);

    if (season === 'spring' && rng() > 0.28) {
      // 5-petal sakura blossom silhouette
      const pr = 9 + rng() * 9;
      ctx.fillStyle = `#${col.getHexString()}`;
      for (let p = 0; p < 5; p++) {
        const pa = (p / 5) * Math.PI * 2;
        ctx.beginPath();
        ctx.ellipse(Math.cos(pa) * pr * 0.68, Math.sin(pa) * pr * 0.68, pr * 0.56, pr * 0.42, pa, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.fillStyle = '#d47c96';
      ctx.beginPath();
      ctx.arc(0, 0, pr * 0.22, 0, Math.PI * 2);
      ctx.fill();
    } else {
      // Pointed botanical leaf blade with central midrib vein
      const lLen = 19 + rng() * 20;
      const lWid = 9 + rng() * 9;
      ctx.fillStyle = `#${col.getHexString()}`;
      ctx.beginPath();
      ctx.moveTo(-lLen * 0.5, 0);
      ctx.quadraticCurveTo(0, -lWid, lLen * 0.5, 0);
      ctx.quadraticCurveTo(0, lWid, -lLen * 0.5, 0);
      ctx.closePath();
      ctx.fill();

      ctx.strokeStyle = 'rgba(255,255,255,0.14)';
      ctx.lineWidth = 1.1;
      ctx.beginPath();
      ctx.moveTo(-lLen * 0.42, 0);
      ctx.lineTo(lLen * 0.42, 0);
      ctx.stroke();
    }
    ctx.restore();
  }

  // Soft snow dusting clinging to outer leaf clusters when snowAmount > 0.14
  if (snowAmount > 0.14) {
    const sCount = Math.round(snowAmount * 68);
    for (let s = 0; s < sCount; s++) {
      const r = Math.pow(rng(), 0.7) * (size * 0.39);
      const ang = rng() * Math.PI * 2;
      const sx = cx + Math.cos(ang) * r;
      const sy = cy + Math.sin(ang) * r;
      const sr = 12 + rng() * (22 * snowAmount);
      const sg = ctx.createRadialGradient(sx, sy, 1, sx, sy, sr);
      sg.addColorStop(0, `rgba(240,245,250,${Math.min(0.88, snowAmount * 0.9)})`);
      sg.addColorStop(1, 'rgba(240,245,250,0)');
      ctx.fillStyle = sg;
      ctx.beginPath();
      ctx.arc(sx, sy, sr, 0, Math.PI * 2);
      ctx.fill();
    }
  }

  return configureTexture(c, true, anisotropy, 1, 1, THREE.ClampToEdgeWrapping);
}

/** 512×512 fine winter bare twig spray alpha card with optional frost/snow ridges */
export function buildWinterBranchTexture(snowAmount: number, anisotropy: number): THREE.CanvasTexture {
  const size = 512;
  const rng = mulberry32(71042);
  const [c, ctx] = makeCanvas(size, size);
  ctx.clearRect(0, 0, size, size);
  ctx.lineCap = 'round';

  const drawBranch = (x: number, y: number, len: number, angle: number, width: number, depth: number) => {
    if (depth <= 0 || len < 10) return;
    const x2 = x + Math.cos(angle) * len;
    const y2 = y + Math.sin(angle) * len;
    ctx.strokeStyle = depth > 2 ? '#3e3229' : '#53463c';
    ctx.lineWidth = width;
    ctx.beginPath();
    ctx.moveTo(x, y);
    ctx.lineTo(x2, y2);
    ctx.stroke();

    if (snowAmount > 0.12 && depth <= 3) {
      ctx.strokeStyle = `rgba(238,244,250,${Math.min(0.9, snowAmount * 0.95)})`;
      ctx.lineWidth = Math.max(1.2, width * 0.65);
      ctx.beginPath();
      ctx.moveTo(x, y - 1.5);
      ctx.lineTo(x2, y2 - 1.5);
      ctx.stroke();
    }

    const forks = depth > 2 ? 2 : 2 + (rng() > 0.55 ? 1 : 0);
    for (let i = 0; i < forks; i++) {
      const spread = (i - (forks - 1) * 0.5) * (0.48 + rng() * 0.25) + (rng() - 0.5) * 0.2;
      drawBranch(x2, y2, len * (0.64 + rng() * 0.16), angle + spread, width * 0.66, depth - 1);
    }
  };

  for (let b = 0; b < 6; b++) {
    const baseAngle = (b / 6) * Math.PI * 2 + (rng() - 0.5) * 0.3;
    drawBranch(size * 0.5, size * 0.5, 68 + rng() * 20, baseAngle, 5.5, 4);
  }

  return configureTexture(c, true, anisotropy, 1, 1, THREE.ClampToEdgeWrapping);
}

/** 512×256 botanical planter foliage & blossom alpha card (for crossed strip & top cards) */
export function buildPlanterFoliageCardTexture(
  palette: FlowerPalette,
  wetness: number,
  snowAmount: number,
  seed: number,
  anisotropy: number,
): THREE.CanvasTexture {
  const w = 512;
  const h = 256;
  const rng = mulberry32(seed);
  const [c, ctx] = makeCanvas(w, h);
  ctx.clearRect(0, 0, w, h);

  const wetDark = THREE.MathUtils.lerp(1.0, 0.72, wetness * 0.65);
  const leafCols = ['#264b29', '#315d31', '#40703b', '#528043'];
  const flowerCols: Record<FlowerPalette, string[]> = {
    mixed: ['#d84a64', '#e5a82b', '#db7aa8', '#f2f3f0', '#7e5cc4'],
    sakura: ['#f6c6d8', '#ee9cbd', '#f7f2f5'],
    marigold: ['#e08a16', '#d65e18', '#ecc43c'],
    lavender: ['#7650b8', '#9272cf', '#b098df'],
    white: ['#f3f5f7', '#e5e9ee', '#d8dfe6'],
  };
  const fPal = flowerCols[palette];

  // Layered leaves growing along entire horizontal bed width
  for (let i = 0; i < 115; i++) {
    const lx = 18 + rng() * (w - 36);
    const ly = h * 0.92 - rng() * (h * 0.66);
    const rot = -Math.PI * 0.5 + (rng() - 0.5) * 1.9;
    const col = new THREE.Color(leafCols[Math.floor(rng() * leafCols.length)]).multiplyScalar(
      wetDark * (0.72 + (1 - ly / h) * 0.42),
    );
    const lLen = 22 + rng() * 32;
    const lWid = 9 + rng() * 11;

    ctx.save();
    ctx.translate(lx, ly);
    ctx.rotate(rot);
    ctx.fillStyle = `#${col.getHexString()}`;
    ctx.beginPath();
    ctx.moveTo(-lLen * 0.5, 0);
    ctx.quadraticCurveTo(0, -lWid, lLen * 0.5, 0);
    ctx.quadraticCurveTo(0, lWid, -lLen * 0.5, 0);
    ctx.closePath();
    ctx.fill();
    ctx.restore();
  }

  // Slender stems & multi-petal blossoms
  if (snowAmount < 0.78) {
    for (let f = 0; f < 26; f++) {
      const fx = 28 + rng() * (w - 56);
      const fy = h * 0.22 + rng() * (h * 0.48);
      ctx.strokeStyle = '#325a2f';
      ctx.lineWidth = 2.4;
      ctx.beginPath();
      ctx.moveTo(fx + (rng() - 0.5) * 10, h * 0.94);
      ctx.lineTo(fx, fy);
      ctx.stroke();

      const fc = new THREE.Color(fPal[Math.floor(rng() * fPal.length)]).multiplyScalar(wetDark);
      const pr = 9 + rng() * 7;
      ctx.save();
      ctx.translate(fx, fy);
      ctx.fillStyle = `#${fc.getHexString()}`;
      for (let p = 0; p < 5; p++) {
        const pa = (p / 5) * Math.PI * 2;
        ctx.beginPath();
        ctx.ellipse(Math.cos(pa) * pr * 0.65, Math.sin(pa) * pr * 0.65, pr * 0.55, pr * 0.4, pa, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.fillStyle = '#e5b93a';
      ctx.beginPath();
      ctx.arc(0, 0, pr * 0.28, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    }
  }

  // Soft snow veil along upper edge when snowy
  if (snowAmount > 0.14) {
    for (let s = 0; s < Math.round(snowAmount * 36); s++) {
      const sx = 24 + rng() * (w - 48);
      const sy = h * 0.15 + rng() * (h * 0.42);
      const sr = 16 + rng() * (26 * snowAmount);
      const sg = ctx.createRadialGradient(sx, sy, 2, sx, sy, sr);
      sg.addColorStop(0, `rgba(238,244,250,${Math.min(0.92, snowAmount * 0.96)})`);
      sg.addColorStop(1, 'rgba(238,244,250,0)');
      ctx.fillStyle = sg;
      ctx.beginPath();
      ctx.arc(sx, sy, sr, 0, Math.PI * 2);
      ctx.fill();
    }
  }

  return configureTexture(c, true, anisotropy, 1, 1, THREE.ClampToEdgeWrapping);
}

/**
 * Generates weathered die-cast powder-coated metal textures (albedo + roughness)
 * with subtle orange-peel grain, micro-scratches, and rainwater grime streaks.
 */
export function buildDieCastMetalTexture(
  baseHex: number,
  seed: number,
  anisotropy: number,
): { map: THREE.CanvasTexture; roughnessMap: THREE.CanvasTexture; dispose: () => void } {
  const size = 256;
  const rng = mulberry32(seed);
  const [aC, aCtx] = makeCanvas(size, size);
  const [rC, rCtx] = makeCanvas(size, size);

  const base = new THREE.Color(baseHex);
  const br = Math.round(base.r * 255);
  const bg = Math.round(base.g * 255);
  const bb = Math.round(base.b * 255);

  aCtx.fillStyle = `rgb(${br},${bg},${bb})`;
  aCtx.fillRect(0, 0, size, size);
  rCtx.fillStyle = 'rgb(122,122,122)';
  rCtx.fillRect(0, 0, size, size);

  // Powder-coat mottling
  for (let i = 0; i < 4200; i++) {
    const d = Math.floor((rng() - 0.5) * 24);
    const rr = Math.min(255, Math.max(0, br + d));
    const gg = Math.min(255, Math.max(0, bg + d));
    const bbv = Math.min(255, Math.max(0, bb + d));
    aCtx.fillStyle = `rgba(${rr},${gg},${bbv},0.4)`;
    aCtx.fillRect(rng() * size, rng() * size, 2 + rng() * 3, 2 + rng() * 3);

    const rv = Math.min(220, Math.max(70, 124 + Math.floor((rng() - 0.5) * 56)));
    rCtx.fillStyle = `rgb(${rv},${rv},${rv})`;
    rCtx.fillRect(rng() * size, rng() * size, 3, 3);
  }

  // Fine machining / wear micro-scratches
  aCtx.lineCap = 'round';
  for (let s = 0; s < 90; s++) {
    const x = rng() * size;
    const y = rng() * size;
    const len = 8 + rng() * 36;
    const ang = (rng() - 0.5) * 0.4;
    aCtx.strokeStyle = rng() > 0.45 ? 'rgba(220,226,232,0.10)' : 'rgba(10,12,15,0.14)';
    aCtx.lineWidth = 0.7 + rng() * 0.8;
    aCtx.beginPath();
    aCtx.moveTo(x, y);
    aCtx.lineTo(x + Math.cos(ang) * len, y + Math.sin(ang) * len);
    aCtx.stroke();
  }

  // Vertical rain grime streaks
  for (let k = 0; k < 18; k++) {
    const kx = rng() * size;
    const kw = 2 + rng() * 6;
    const kh = 50 + rng() * 140;
    const gr = aCtx.createLinearGradient(kx, 0, kx, kh);
    gr.addColorStop(0, 'rgba(18,20,22,0.16)');
    gr.addColorStop(1, 'rgba(18,20,22,0)');
    aCtx.fillStyle = gr;
    aCtx.fillRect(kx, 0, kw, kh);
  }

  const map = configureTexture(aC, true, anisotropy, 1, 1, THREE.RepeatWrapping);
  const roughnessMap = configureTexture(rC, false, anisotropy, 1, 1, THREE.RepeatWrapping);
  return {
    map,
    roughnessMap,
    dispose: () => {
      map.dispose();
      roughnessMap.dispose();
    },
  };
}

/** Galvanized zinc steel texture for signal poles, utility crossarms, and cabinet roof caps */
export function buildGalvanizedMetalTexture(
  anisotropy: number,
): { map: THREE.CanvasTexture; roughnessMap: THREE.CanvasTexture; dispose: () => void } {
  const size = 256;
  const rng = mulberry32(90211);
  const [aC, aCtx] = makeCanvas(size, size);
  const [rC, rCtx] = makeCanvas(size, size);

  aCtx.fillStyle = '#8b9298';
  aCtx.fillRect(0, 0, size, size);
  rCtx.fillStyle = '#686868';
  rCtx.fillRect(0, 0, size, size);

  // Zinc spangle facets
  for (let i = 0; i < 650; i++) {
    const x = rng() * size;
    const y = rng() * size;
    const rad = 4 + rng() * 14;
    const lum = 118 + Math.floor(rng() * 52);
    aCtx.fillStyle = `rgba(${lum},${lum + 2},${lum + 4},0.28)`;
    aCtx.beginPath();
    const sides = 5 + Math.floor(rng() * 2);
    for (let s = 0; s < sides; s++) {
      const a = (s / sides) * Math.PI * 2 + rng() * 0.4;
      const r = rad * (0.65 + rng() * 0.55);
      if (s === 0) aCtx.moveTo(x + Math.cos(a) * r, y + Math.sin(a) * r);
      else aCtx.lineTo(x + Math.cos(a) * r, y + Math.sin(a) * r);
    }
    aCtx.closePath();
    aCtx.fill();

    const rv = 72 + Math.floor(rng() * 88);
    rCtx.fillStyle = `rgba(${rv},${rv},${rv},0.35)`;
    rCtx.fillRect(x - rad * 0.5, y - rad * 0.5, rad, rad);
  }

  // Subtle vertical oxidation streaks
  for (let s = 0; s < 24; s++) {
    const sx = rng() * size;
    const gr = aCtx.createLinearGradient(sx, 0, sx, size * 0.7);
    gr.addColorStop(0, 'rgba(60,64,66,0.16)');
    gr.addColorStop(1, 'rgba(60,64,66,0)');
    aCtx.fillStyle = gr;
    aCtx.fillRect(sx, 0, 2 + rng() * 4, size * 0.7);
  }

  const map = configureTexture(aC, true, anisotropy, 1, 1, THREE.RepeatWrapping);
  const roughnessMap = configureTexture(rC, false, anisotropy, 1, 1, THREE.RepeatWrapping);
  return {
    map,
    roughnessMap,
    dispose: () => {
      map.dispose();
      roughnessMap.dispose();
    },
  };
}

/** Poured architectural concrete texture for planters, utility poles, and plinth bases */
export function buildConcretePropTexture(
  baseHex: number,
  seed: number,
  anisotropy: number,
): { map: THREE.CanvasTexture; roughnessMap: THREE.CanvasTexture; dispose: () => void } {
  const size = 256;
  const rng = mulberry32(seed);
  const [aC, aCtx] = makeCanvas(size, size);
  const [rC, rCtx] = makeCanvas(size, size);

  const base = new THREE.Color(baseHex);
  const br = Math.round(base.r * 255);
  const bg = Math.round(base.g * 255);
  const bb = Math.round(base.b * 255);

  aCtx.fillStyle = `rgb(${br},${bg},${bb})`;
  aCtx.fillRect(0, 0, size, size);
  rCtx.fillStyle = 'rgb(218,218,218)';
  rCtx.fillRect(0, 0, size, size);

  // Soft blotchy curing variation
  for (let i = 0; i < 42; i++) {
    const x = rng() * size;
    const y = rng() * size;
    const rad = 18 + rng() * 42;
    const dark = rng() > 0.45;
    const g = aCtx.createRadialGradient(x, y, 2, x, y, rad);
    g.addColorStop(0, dark ? 'rgba(55,58,56,0.14)' : 'rgba(218,220,218,0.14)');
    g.addColorStop(1, 'rgba(0,0,0,0)');
    aCtx.fillStyle = g;
    aCtx.beginPath();
    aCtx.arc(x, y, rad, 0, Math.PI * 2);
    aCtx.fill();
  }

  // Fine sand & pinholes
  for (let i = 0; i < 5500; i++) {
    const x = rng() * size;
    const y = rng() * size;
    const d = Math.floor((rng() - 0.5) * 32);
    aCtx.fillStyle = `rgba(${Math.min(255, Math.max(0, br + d))},${Math.min(255, Math.max(0, bg + d))},${Math.min(255, Math.max(0, bb + d))},0.55)`;
    aCtx.fillRect(x, y, 1.5, 1.5);
    const rv = 190 + Math.floor(rng() * 55);
    rCtx.fillStyle = `rgb(${rv},${rv},${rv})`;
    rCtx.fillRect(x, y, 2, 2);
  }

  // Subtle rainwater staining near bottom edge
  const stain = aCtx.createLinearGradient(0, size * 0.65, 0, size);
  stain.addColorStop(0, 'rgba(42,46,42,0)');
  stain.addColorStop(1, 'rgba(42,46,42,0.22)');
  aCtx.fillStyle = stain;
  aCtx.fillRect(0, size * 0.65, size, size * 0.35);

  // Subtle formwork seam line
  aCtx.fillStyle = 'rgba(60,62,64,0.14)';
  aCtx.fillRect(0, size * 0.5, size, 1.5);

  const map = configureTexture(aC, true, anisotropy, 1, 1, THREE.RepeatWrapping);
  const roughnessMap = configureTexture(rC, false, anisotropy, 1, 1, THREE.RepeatWrapping);
  return {
    map,
    roughnessMap,
    dispose: () => {
      map.dispose();
      roughnessMap.dispose();
    },
  };
}

/** Organic garden soil texture with humus clumps, tiny pebbles, bark chips & wetness darkening */
export function buildSoilTexture(
  wetness: number,
  snowAmount: number,
  anisotropy: number,
): THREE.CanvasTexture {
  const size = 256;
  const rng = mulberry32(55213);
  const [c, ctx] = makeCanvas(size, size);

  const wetMul = 1 - wetness * 0.42;
  ctx.fillStyle = `rgb(${Math.round(72 * wetMul)},${Math.round(54 * wetMul)},${Math.round(39 * wetMul)})`;
  ctx.fillRect(0, 0, size, size);

  // Humus clumps & organic specks
  for (let i = 0; i < 4200; i++) {
    const x = rng() * size;
    const y = rng() * size;
    const r = 1 + rng() * 3.8;
    const tone = rng();
    if (tone < 0.14) {
      // Bark/twig fleck
      ctx.fillStyle = `rgba(${Math.round(108 * wetMul)},${Math.round(78 * wetMul)},${Math.round(52 * wetMul)},0.65)`;
    } else if (tone < 0.24) {
      // Tiny pale grit/perlite pebble
      ctx.fillStyle = `rgba(${Math.round(145 * wetMul)},${Math.round(138 * wetMul)},${Math.round(126 * wetMul)},0.5)`;
    } else {
      const dark = Math.floor(rng() * 34);
      ctx.fillStyle = `rgba(${Math.round((46 + dark) * wetMul)},${Math.round((34 + dark * 0.8) * wetMul)},${Math.round((24 + dark * 0.6) * wetMul)},0.72)`;
    }
    ctx.beginPath();
    ctx.arc(x, y, r, 0, Math.PI * 2);
    ctx.fill();
  }

  // Snow patches dusted over soil
  if (snowAmount > 0.12) {
    for (let s = 0; s < Math.round(snowAmount * 55); s++) {
      const sx = rng() * size;
      const sy = rng() * size;
      const sr = 8 + rng() * (34 * snowAmount);
      const sg = ctx.createRadialGradient(sx, sy, 1, sx, sy, sr);
      sg.addColorStop(0, `rgba(226,234,242,${Math.min(0.9, snowAmount * 0.92)})`);
      sg.addColorStop(1, 'rgba(226,234,242,0)');
      ctx.fillStyle = sg;
      ctx.beginPath();
      ctx.arc(sx, sy, sr, 0, Math.PI * 2);
      ctx.fill();
    }
  }

  return configureTexture(c, true, anisotropy, 1, 1, THREE.RepeatWrapping);
}

/** Woven coat/jacket fabric texture for photorealistic top-down pedestrians */
export function buildFabricTexture(
  baseHex: number,
  kind: 'wool' | 'twill' | 'nylon',
  seed: number,
  anisotropy: number,
): THREE.CanvasTexture {
  const size = 128;
  const rng = mulberry32(seed);
  const [c, ctx] = makeCanvas(size, size);

  const col = new THREE.Color(baseHex);
  const br = Math.round(col.r * 255);
  const bg = Math.round(col.g * 255);
  const bb = Math.round(col.b * 255);
  ctx.fillStyle = `rgb(${br},${bg},${bb})`;
  ctx.fillRect(0, 0, size, size);

  if (kind === 'wool' || kind === 'twill') {
    for (let y = 0; y < size; y += 3) {
      for (let x = 0; x < size; x += 3) {
        const shift = ((x + y) % 6 === 0 ? 10 : -8) + Math.floor((rng() - 0.5) * 10);
        ctx.fillStyle = `rgba(${Math.min(255, Math.max(0, br + shift))},${Math.min(255, Math.max(0, bg + shift))},${Math.min(255, Math.max(0, bb + shift))},0.55)`;
        ctx.fillRect(x, y, 2, 2);
      }
    }
  } else {
    // Subtle ripstop grid for modern rain jacket/windbreaker
    ctx.strokeStyle = 'rgba(255,255,255,0.06)';
    ctx.lineWidth = 1;
    for (let p = 0; p < size; p += 8) {
      ctx.beginPath();
      ctx.moveTo(p, 0);
      ctx.lineTo(p, size);
      ctx.stroke();
      ctx.beginPath();
      ctx.moveTo(0, p);
      ctx.lineTo(size, p);
      ctx.stroke();
    }
  }

  // Gentle soft crease variation across shoulders/back
  for (let f = 0; f < 5; f++) {
    const y = rng() * size;
    const fg = ctx.createLinearGradient(0, y - 10, 0, y + 10);
    fg.addColorStop(0, 'rgba(0,0,0,0)');
    fg.addColorStop(0.5, 'rgba(0,0,0,0.12)');
    fg.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.fillStyle = fg;
    ctx.fillRect(0, y - 10, size, 20);
  }

  return configureTexture(c, true, anisotropy, 1, 1, THREE.RepeatWrapping);
}

/** Realistic top-down crown hair strands / knit beanie / stitched cap texture */
export function buildHairCapTexture(
  baseHex: number,
  hatType: 'none' | 'cap' | 'beanie',
  seed: number,
  anisotropy: number,
): THREE.CanvasTexture {
  const size = 128;
  const rng = mulberry32(seed);
  const [c, ctx] = makeCanvas(size, size);
  const cx = size * 0.5;
  const cy = size * 0.5;

  const col = new THREE.Color(baseHex);
  const br = Math.round(col.r * 255);
  const bg = Math.round(col.g * 255);
  const bb = Math.round(col.b * 255);

  ctx.fillStyle = `rgb(${br},${bg},${bb})`;
  ctx.fillRect(0, 0, size, size);

  if (hatType === 'none') {
    // Radial hair strands fanning from natural crown whorl with subtle sheen halo
    for (let i = 0; i < 420; i++) {
      const a = rng() * Math.PI * 2;
      const r0 = 2 + rng() * 6;
      const r1 = 48 + rng() * 20;
      const tone = Math.floor((rng() - 0.35) * 38);
      ctx.strokeStyle = `rgba(${Math.min(255, Math.max(0, br + tone))},${Math.min(255, Math.max(0, bg + tone))},${Math.min(255, Math.max(0, bb + tone))},0.55)`;
      ctx.lineWidth = 1.1 + rng() * 1.1;
      ctx.beginPath();
      ctx.moveTo(cx + Math.cos(a) * r0, cy + Math.sin(a) * r0);
      ctx.quadraticCurveTo(
        cx + Math.cos(a + 0.14) * (r1 * 0.5),
        cy + Math.sin(a + 0.14) * (r1 * 0.5),
        cx + Math.cos(a) * r1,
        cy + Math.sin(a) * r1,
      );
      ctx.stroke();
    }
    // Natural anisotropic sheen ring on top of hair
    const sheen = ctx.createRadialGradient(cx, cy, 4, cx, cy, 38);
    sheen.addColorStop(0, 'rgba(255,250,240,0.06)');
    sheen.addColorStop(0.55, 'rgba(255,248,238,0.16)');
    sheen.addColorStop(1, 'rgba(0,0,0,0.12)');
    ctx.fillStyle = sheen;
    ctx.fillRect(0, 0, size, size);
  } else if (hatType === 'beanie') {
    // Radial knit ribbing lines
    for (let i = 0; i < 48; i++) {
      const a = (i / 48) * Math.PI * 2;
      ctx.strokeStyle = i % 2 === 0 ? 'rgba(255,255,255,0.12)' : 'rgba(0,0,0,0.22)';
      ctx.lineWidth = 2.4;
      ctx.beginPath();
      ctx.moveTo(cx, cy);
      ctx.lineTo(cx + Math.cos(a) * 68, cy + Math.sin(a) * 68);
      ctx.stroke();
    }
  } else {
    // 6-panel stitched baseball cap with center crown button
    ctx.strokeStyle = 'rgba(0,0,0,0.24)';
    ctx.lineWidth = 1.6;
    for (let p = 0; p < 6; p++) {
      const a = (p / 6) * Math.PI * 2;
      ctx.beginPath();
      ctx.moveTo(cx, cy);
      ctx.lineTo(cx + Math.cos(a) * 68, cy + Math.sin(a) * 68);
      ctx.stroke();
    }
    ctx.fillStyle = 'rgba(0,0,0,0.25)';
    ctx.beginPath();
    ctx.arc(cx, cy, 6, 0, Math.PI * 2);
    ctx.fill();
  }

  return configureTexture(c, true, anisotropy, 1, 1, THREE.ClampToEdgeWrapping);
}

/** 8-gore stitched umbrella canopy texture with rain sheen and bead droplets */
export function buildUmbrellaCanopyTexture(
  baseHex: number,
  isVinyl: boolean,
  anisotropy: number,
): THREE.CanvasTexture {
  const size = 256;
  const rng = mulberry32(33189);
  const [c, ctx] = makeCanvas(size, size);
  const cx = size * 0.5;
  const cy = size * 0.5;

  const col = new THREE.Color(baseHex);
  const br = Math.round(col.r * 255);
  const bg = Math.round(col.g * 255);
  const bb = Math.round(col.b * 255);

  ctx.fillStyle = `rgb(${br},${bg},${bb})`;
  ctx.fillRect(0, 0, size, size);

  // Subtle alternating panel brightness for realistic curved gore facets
  for (let i = 0; i < 8; i++) {
    const a0 = (i / 8) * Math.PI * 2;
    const a1 = ((i + 1) / 8) * Math.PI * 2;
    const shade = i % 2 === 0 ? 'rgba(255,255,255,0.08)' : 'rgba(0,0,0,0.08)';
    ctx.fillStyle = shade;
    ctx.beginPath();
    ctx.moveTo(cx, cy);
    ctx.arc(cx, cy, size * 0.72, a0, a1);
    ctx.closePath();
    ctx.fill();

    // Seam stitch rib line
    ctx.strokeStyle = isVinyl ? 'rgba(220,232,244,0.45)' : 'rgba(0,0,0,0.28)';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(cx, cy);
    ctx.lineTo(cx + Math.cos(a0) * size * 0.72, cy + Math.sin(a0) * size * 0.72);
    ctx.stroke();
  }

  // Wet raindrop specular beads across canopy
  for (let d = 0; d < 160; d++) {
    const dx = rng() * size;
    const dy = rng() * size;
    const dr = 0.8 + rng() * 2.2;
    ctx.fillStyle = `rgba(255,255,255,${0.2 + rng() * 0.35})`;
    ctx.beginPath();
    ctx.arc(dx, dy, dr, 0, Math.PI * 2);
    ctx.fill();
  }

  return configureTexture(c, true, anisotropy, 1, 1, THREE.ClampToEdgeWrapping);
}

/**
 * Generates weathered planter/flowerbed frame PBR textures (non-blown-out matte tone)
 * supporting concrete, dressed stone masonry, terracotta clay, and dark brushed metal,
 * with wet darkening, base grime, subtle mortar/panel seams, and light snow dusting.
 */
export function buildPlanterMaterialTexture(
  style: PlanterMaterialStyle,
  seed: number,
  wetness: number,
  snowAmount: number,
  anisotropy: number,
): { map: THREE.CanvasTexture; roughnessMap: THREE.CanvasTexture; dispose: () => void } {
  const size = 256;
  const rng = mulberry32(seed);
  const [aC, aCtx] = makeCanvas(size, size);
  const [rC, rCtx] = makeCanvas(size, size);

  const wet = THREE.MathUtils.clamp(wetness, 0, 1);
  const snow = THREE.MathUtils.clamp(snowAmount, 0, 1);
  const wetMul = THREE.MathUtils.lerp(1.0, 0.58, wet);

  const baseColor =
    style === 'terracotta'
      ? [154, 92, 66]
      : style === 'stone'
        ? [132, 126, 118]
        : style === 'dark-metal'
          ? [60, 65, 72]
          : [118, 122, 125]; // weathered architectural concrete (no whiteout!)

  const br = Math.round(baseColor[0] * wetMul);
  const bg = Math.round(baseColor[1] * wetMul);
  const bb = Math.round(baseColor[2] * wetMul);

  aCtx.fillStyle = `rgb(${br},${bg},${bb})`;
  aCtx.fillRect(0, 0, size, size);
  const baseRough = style === 'dark-metal' ? 168 : 230;
  rCtx.fillStyle = `rgb(${baseRough},${baseRough},${baseRough})`;
  rCtx.fillRect(0, 0, size, size);

  if (style === 'stone') {
    // Dressed stone masonry running bond with recessed mortar lines
    aCtx.fillStyle = `rgb(${Math.round(74 * wetMul)},${Math.round(72 * wetMul)},${Math.round(68 * wetMul)})`;
    aCtx.fillRect(0, 0, size, size);
    const rows = 4;
    const rh = size / rows;
    const cols = 3;
    const cw = size / cols;
    for (let r = 0; r < rows; r++) {
      const off = r % 2 === 0 ? 0 : cw * 0.5;
      for (let c = -1; c <= cols; c++) {
        const d = (rng() - 0.5) * 28;
        const w = (rng() - 0.5) * 12;
        const sr = Math.round(THREE.MathUtils.clamp((136 + d + w) * wetMul, 26, 192));
        const sg = Math.round(THREE.MathUtils.clamp((130 + d + w * 0.4) * wetMul, 26, 190));
        const sb = Math.round(THREE.MathUtils.clamp((122 + d - w * 0.3) * wetMul, 26, 185));
        aCtx.fillStyle = `rgb(${sr},${sg},${sb})`;
        aCtx.fillRect(c * cw + off + 2.5, r * rh + 2.5, cw - 5, rh - 5);
        aCtx.strokeStyle = 'rgba(255,255,255,0.06)';
        aCtx.lineWidth = 1;
        aCtx.strokeRect(c * cw + off + 3, r * rh + 3, cw - 6, rh - 6);
      }
    }
  } else if (style === 'dark-metal') {
    // Brushed horizontal grain & panel seam with corner rivets
    for (let y = 0; y < size; y += 2) {
      const delta = (rng() - 0.5) * 12;
      aCtx.fillStyle = `rgba(${delta > 0 ? 180 : 12},${delta > 0 ? 186 : 14},${delta > 0 ? 194 : 18},0.06)`;
      aCtx.fillRect(0, y, size, 1.5);
    }
    aCtx.strokeStyle = 'rgba(18,22,26,0.55)';
    aCtx.lineWidth = 2;
    aCtx.strokeRect(6, 6, size - 12, size - 12);
    for (const [rx, ry] of [
      [14, 14],
      [size - 14, 14],
      [14, size - 14],
      [size - 14, size - 14],
    ]) {
      aCtx.fillStyle = '#5a6068';
      aCtx.beginPath();
      aCtx.arc(rx, ry, 2.5, 0, Math.PI * 2);
      aCtx.fill();
    }
  } else {
    // Concrete curing mottling or terracotta kiln variation
    for (let i = 0; i < 48; i++) {
      const x = rng() * size;
      const y = rng() * size;
      const rad = 16 + rng() * 44;
      const dark = rng() > 0.42;
      const g = aCtx.createRadialGradient(x, y, 2, x, y, rad);
      if (style === 'terracotta') {
        g.addColorStop(0, dark ? 'rgba(90,42,26,0.22)' : 'rgba(204,148,118,0.16)');
      } else {
        g.addColorStop(0, dark ? 'rgba(42,46,44,0.20)' : 'rgba(182,184,180,0.12)');
      }
      g.addColorStop(1, 'rgba(0,0,0,0)');
      aCtx.fillStyle = g;
      aCtx.beginPath();
      aCtx.arc(x, y, rad, 0, Math.PI * 2);
      aCtx.fill();
    }
    if (style === 'concrete') {
      // Subtle vertical formwork panel joints & tie-hole dots
      aCtx.fillStyle = 'rgba(38,42,44,0.26)';
      aCtx.fillRect(size * 0.5, 0, 2, size);
      aCtx.fillRect(0, size * 0.5, size, 1.5);
      for (const [hx, hy] of [
        [size * 0.25, size * 0.35],
        [size * 0.75, size * 0.35],
        [size * 0.25, size * 0.72],
        [size * 0.75, size * 0.72],
      ]) {
        aCtx.fillStyle = 'rgba(38,40,42,0.4)';
        aCtx.beginPath();
        aCtx.arc(hx, hy, 3, 0, Math.PI * 2);
        aCtx.fill();
      }
    }
  }

  // Fine mineral grain & pinholes
  for (let i = 0; i < 4800; i++) {
    const x = rng() * size;
    const y = rng() * size;
    const d = (rng() - 0.5) * 32;
    aCtx.fillStyle = `rgba(${Math.round(THREE.MathUtils.clamp(br + d, 18, 220))},${Math.round(THREE.MathUtils.clamp(bg + d, 18, 220))},${Math.round(THREE.MathUtils.clamp(bb + d, 18, 220))},0.48)`;
    aCtx.fillRect(x, y, 1.5, 1.5);
    const rv = THREE.MathUtils.clamp(baseRough + Math.floor((rng() - 0.5) * 44) - Math.round(wet * 68), 80, 250);
    rCtx.fillStyle = `rgb(${rv},${rv},${rv})`;
    rCtx.fillRect(x, y, 2, 2);
  }

  // Base moisture / ground-splash darkening gradient along lower skirt
  const baseGrime = aCtx.createLinearGradient(0, size * 0.58, 0, size);
  baseGrime.addColorStop(0, 'rgba(28,30,26,0)');
  baseGrime.addColorStop(1, style === 'dark-metal' ? 'rgba(12,14,16,0.4)' : 'rgba(34,36,28,0.34)');
  aCtx.fillStyle = baseGrime;
  aCtx.fillRect(0, size * 0.58, size, size * 0.42);

  // Subtle top-lip snow frosting when snow accumulates
  if (snow > 0.14) {
    const frost = aCtx.createLinearGradient(0, 0, 0, size * 0.24);
    frost.addColorStop(0, `rgba(218,226,236,${Math.min(0.75, (snow - 0.1) * 0.85)})`);
    frost.addColorStop(1, 'rgba(218,226,236,0)');
    aCtx.fillStyle = frost;
    aCtx.fillRect(0, 0, size, size * 0.24);
  }

  const map = configureTexture(aC, true, anisotropy, 1, 1, THREE.RepeatWrapping);
  const roughnessMap = configureTexture(rC, false, anisotropy, 1, 1, THREE.RepeatWrapping);
  return {
    map,
    roughnessMap,
    dispose: () => {
      map.dispose();
      roughnessMap.dispose();
    },
  };
}


