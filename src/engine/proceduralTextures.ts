import * as THREE from 'three';
import type {
  ArrowStyle,
  FlowerPalette,
  GuardrailColor,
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
  laneDir: -1 | 1 = -1,
  syncOrientation = true,
): void {
  if (!speed) return;
  const text = String(speed);
  ctx.save();
  ctx.translate(cx, cy);
  // Forward lane travels -X: top of digit must point toward -X (canvas -PI/2 rotation).
  // Opposing lane travels +X: top of digit must point toward +X (canvas +PI/2 rotation).
  const rot = syncOrientation ? (laneDir === -1 ? -Math.PI / 2 : Math.PI / 2) : Math.PI / 2;
  ctx.rotate(rot);

  const digitW = Math.min(lanePxH * 0.25, 58) * scale;
  const digitH = digitW * 2.82; // authentic Japanese elongated vertical aspect ratio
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

/** Draws crisp clean Japanese directional road arrows aligned to lane travel direction */
function drawArrowMark(
  ctx: CanvasRenderingContext2D,
  style: ArrowStyle,
  cx: number,
  cy: number,
  len: number,
  wid: number,
  color: string,
  laneDir: -1 | 1 = -1,
): void {
  if (style === 'none') return;
  ctx.save();
  ctx.translate(cx, cy);
  if (laneDir === 1) ctx.rotate(Math.PI);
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

/** Draws No U-turn (転回禁止) road surface auxiliary mark aligned to lane travel direction */
function drawNoUTurnMark(
  ctx: CanvasRenderingContext2D,
  cx: number,
  cy: number,
  size: number,
  color: string,
  laneDir: -1 | 1 = -1,
  syncOrientation = true,
): void {
  ctx.save();
  ctx.translate(cx, cy);
  const rot = syncOrientation ? (laneDir === -1 ? -Math.PI / 2 : Math.PI / 2) : Math.PI / 2;
  ctx.rotate(rot);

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
  markingOrientationSync?: boolean;
  crosswalkWidthMeters?: number;
  crosswalkStopGapMeters?: number;
  stopLineThickMeters?: number;
  scrollMode: 'loop' | 'static-intersection';
  tileLengthMeters?: number;
  roadWidthMeters?: number;
}

/**
 * Generates a high-resolution (4096×1024) transparent road marking layer synced to the exact
 * world cycle of `intersectionGroup` (tileLengthMeters = 64m) with dynamic non-overlapping
 * slot layout adapting automatically to crosswalk width, stop-line gap, and marking scale.
 *
 * Every symbol's rotation angle matches its lane travel direction (-X forward / +X opposing)
 * and uses the same road-local coordinate frame as the `destination-out` wear mask.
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
  const syncOrient = opts.markingOrientationSync !== false;

  // Dynamic symmetric exclusion zone centered on intersectionGroup local x = 0 / x = tileLenM
  const cwHalfWM = Math.max(0.8, (opts.crosswalkWidthMeters ?? 3.8) * 0.5);
  const stopGapM = Math.max(0.45, opts.crosswalkStopGapMeters ?? 1.2);
  const stopThickM = Math.max(0.28, opts.stopLineThickMeters ?? 0.48);
  const hasIntersection = opts.crosswalkEnabled || opts.stopLineEnabled;

  const rawClearLine = opts.stopLineEnabled
    ? cwHalfWM + stopGapM + stopThickM + 0.35
    : cwHalfWM + 0.35;
  const clearLineM = hasIntersection ? Math.min(tileLenM * 0.42, rawClearLine) : 0;
  const clearEdgeM = opts.crosswalkEnabled ? Math.min(tileLenM * 0.4, cwHalfWM + 0.25) : 0;

  const isInLineExclusion = (xm: number) => {
    if (!hasIntersection) return false;
    return xm <= clearLineM || xm >= tileLenM - clearLineM;
  };
  const isInEdgeExclusion = (xm: number) => {
    if (!opts.crosswalkEnabled) return false;
    return xm <= clearEdgeM || xm >= tileLenM - clearEdgeM;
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

  // Base marking scale capped against lane width so marks stay cleanly inside lane boundaries
  const msLaneCap = Math.max(0.55, (laneWM * 0.88) / 1.98);
  let ms = Math.min(opts.markingScale, msLaneCap, 1.42);

  // Dynamic slot layout inside [safeStartM, safeEndM] guaranteed 100% clear of crosswalk & stop line
  const safeStartM = hasIntersection ? clearLineM + 0.85 : 2.0;
  const safeEndM = hasIntersection ? tileLenM - clearLineM - 0.85 : tileLenM - 2.0;
  const availLenM = Math.max(0, safeEndM - safeStartM);

  type SlotKind = 'arrow' | 'speed' | 'diamond1' | 'aux' | 'diamond2';
  const baseLens: Record<SlotKind, number> = {
    arrow: 5.2,
    speed: 3.15,
    diamond1: 5.4,
    aux: 3.2,
    diamond2: 5.4,
  };

  const activeKinds: SlotKind[] = [];
  if (opts.arrowStyle !== 'none') activeKinds.push('arrow');
  if (opts.speedLimit > 0) activeKinds.push('speed');
  if (opts.diamondMarkEnabled) activeKinds.push('diamond1');
  if (allowBusPriority || allowNoUTurn) activeKinds.push('aux');
  if (opts.diamondMarkEnabled) activeKinds.push('diamond2');

  const minGapM = 1.65;
  const computeTotalLen = (kinds: SlotKind[], scale: number) =>
    kinds.reduce((acc, k) => acc + baseLens[k] * scale, 0) + Math.max(0, kinds.length - 1) * minGapM;

  // Drop optional duplicate diamond2 if space is very tight (e.g. wide crosswalk + large stop gap)
  if (activeKinds.length > 0 && computeTotalLen(activeKinds, ms) > availLenM) {
    const d2Idx = activeKinds.indexOf('diamond2');
    if (d2Idx >= 0 && computeTotalLen(activeKinds, 0.72) > availLenM) {
      activeKinds.splice(d2Idx, 1);
    }
  }

  // Proportionally scale down if still exceeding available clear roadway length
  if (activeKinds.length > 0) {
    const sumBase = activeKinds.reduce((acc, k) => acc + baseLens[k], 0);
    const maxScaleForAvail =
      sumBase > 0 ? (availLenM - Math.max(0, activeKinds.length - 1) * minGapM) / sumBase : ms;
    if (maxScaleForAvail < ms) {
      ms = Math.max(0.45, maxScaleForAvail);
    }
  }

  // Evenly distribute active slots across [safeStartM, safeEndM]
  const slotCenterX = new Map<SlotKind, number>();
  if (activeKinds.length > 0 && availLenM > 1.5) {
    const totalSymLen = activeKinds.reduce((acc, k) => acc + baseLens[k] * ms, 0);
    const freeSpace = Math.max(0, availLenM - totalSymLen);
    const gapM = activeKinds.length > 1 ? Math.min(6.4, freeSpace / (activeKinds.length + 1)) : 0;
    const usedSpan = totalSymLen + gapM * Math.max(0, activeKinds.length - 1);
    let cursor =
      safeStartM + Math.max(0, Math.min((availLenM - usedSpan) * 0.5, availLenM - usedSpan));
    for (const k of activeKinds) {
      const symLen = baseLens[k] * ms;
      slotCenterX.set(k, cursor + symLen * 0.5);
      cursor += symLen + gapM;
    }
  }

  const drawBusPriorityText = (cx: number, cy: number, laneDir: -1 | 1) => {
    ctx.save();
    ctx.translate(cx, cy);
    ctx.scale(pxPerMX, pxPerMY);
    const rot = syncOrient ? (laneDir === -1 ? -Math.PI / 2 : Math.PI / 2) : Math.PI / 2;
    ctx.rotate(rot);
    // Exact isotropic meter sizing: 4 full-width glyphs at 100px ≈ 400px wide × 100px tall
    const targetWidM = Math.min(laneWM * 0.8, 2.35 * ms);
    const targetLenM = 2.9 * ms;
    ctx.scale(targetWidM / 400, targetLenM / 100);
    ctx.fillStyle = '#eab034';
    ctx.font = '700 100px "Noto Sans JP", sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText('バス優先', 0, 0);
    ctx.restore();
  };

  for (let li = 0; li < forwardLaneCenters.length; li++) {
    const cy = forwardLaneCenters[li];
    const laneDir: -1 | 1 = -1; // Forward lane travels -X

    // 1. Directional Arrow
    const arrowX = slotCenterX.get('arrow');
    if (arrowX !== undefined && opts.arrowStyle !== 'none') {
      const effectiveArrow: ArrowStyle =
        opts.isSingleLane && (opts.arrowStyle === 'straight-left' || opts.arrowStyle === 'straight-right')
          ? 'straight'
          : opts.arrowStyle;
      ctx.save();
      ctx.translate(arrowX * pxPerMX, cy);
      ctx.scale(pxPerMX, pxPerMY);
      drawArrowMark(ctx, effectiveArrow, 0, 0, 5.2 * ms, 1.88 * ms, white, laneDir);
      ctx.restore();
    }

    // 2. Speed limit numerals (facing forward driver travelling -X)
    const speedX = slotCenterX.get('speed');
    if (speedX !== undefined && opts.speedLimit > 0) {
      ctx.save();
      ctx.translate(speedX * pxPerMX, cy);
      ctx.scale(pxPerMX, pxPerMY);
      drawSpeedLimitMark(ctx, opts.speedLimit, 0, 0, 4.3 * ms, 1.0, white, laneDir, syncOrient);
      ctx.restore();
    }

    // 3. Authentic Japanese Diamond ◇ (5.4m × 2.0m ≈ 2.70:1 ratio, razor-sharp acute vertices)
    if (opts.diamondMarkEnabled) {
      const dHalfLenM = 2.7 * ms;
      const dHalfWidM = 1.0 * ms;
      const dStrokeM = 0.275 * ms;
      for (const dk of ['diamond1', 'diamond2'] as const) {
        const dx = slotCenterX.get(dk);
        if (dx !== undefined) {
          ctx.save();
          ctx.translate(dx * pxPerMX, cy);
          ctx.scale(pxPerMX, pxPerMY);
          drawSharpDiamond(ctx, 0, 0, dHalfLenM, dHalfWidM, dStrokeM, white);
          ctx.restore();
        }
      }
    }

    // 4. Bus priority on outermost left lane
    const auxX = slotCenterX.get('aux');
    if (allowBusPriority && li === forwardLaneCenters.length - 1) {
      if (auxX !== undefined) {
        drawBusPriorityText(auxX * pxPerMX, cy, laneDir);
      }
      drawSegmentedLine(cy + laneH * 0.44, 7, 'rgba(234, 176, 52, 0.84)', false, 0, 0, isInLineExclusion);
    }

    // 5. No U-turn auxiliary circle on innermost lane
    if (allowNoUTurn && li === 0 && auxX !== undefined) {
      ctx.save();
      ctx.translate(auxX * pxPerMX, cy);
      ctx.scale(pxPerMX, pxPerMY);
      drawNoUTurnMark(ctx, 0, 0, 2.38 * ms, white, laneDir, syncOrient);
      ctx.restore();
    }
  }

  // Opposing lanes (moving +X, symmetric mirror across 64m tile with inverted upright markings)
  if (!opts.isOneWay && opts.opposingLanes > 0) {
    for (let i = 0; i < opts.opposingLanes; i++) {
      const cy = edgeInset + (i + 0.5) * laneH;
      const laneDir: -1 | 1 = 1; // Opposing lane travels +X

      const arrowX = slotCenterX.get('arrow');
      if (arrowX !== undefined && opts.arrowStyle !== 'none') {
        ctx.save();
        ctx.translate((tileLenM - arrowX) * pxPerMX, cy);
        ctx.scale(pxPerMX, pxPerMY);
        drawArrowMark(ctx, 'straight', 0, 0, 5.2 * ms, 1.84 * ms, white, laneDir);
        ctx.restore();
      }

      const speedX = slotCenterX.get('speed');
      if (speedX !== undefined && opts.speedLimit > 0) {
        ctx.save();
        ctx.translate((tileLenM - speedX) * pxPerMX, cy);
        ctx.scale(pxPerMX, pxPerMY);
        drawSpeedLimitMark(ctx, opts.speedLimit, 0, 0, 4.3 * ms, 1.0, white, laneDir, syncOrient);
        ctx.restore();
      }

      const d1X = slotCenterX.get('diamond1');
      if (d1X !== undefined && opts.diamondMarkEnabled) {
        ctx.save();
        ctx.translate((tileLenM - d1X) * pxPerMX, cy);
        ctx.scale(pxPerMX, pxPerMY);
        drawSharpDiamond(ctx, 0, 0, 2.7 * ms, 1.0 * ms, 0.275 * ms, white);
        ctx.restore();
      }

      const auxX = slotCenterX.get('aux');
      if (allowNoUTurn && i === opts.opposingLanes - 1 && auxX !== undefined) {
        ctx.save();
        ctx.translate((tileLenM - auxX) * pxPerMX, cy);
        ctx.scale(pxPerMX, pxPerMY);
        drawNoUTurnMark(ctx, 0, 0, 2.38 * ms, white, laneDir, syncOrient);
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

  // Composite independent tire-track & crack wear mask via destination-out in identical road-local frame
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
 * Generates high-resolution (2048×2048) parametric crosswalk zebra stripes + stop line texture
 * centered symmetrically on x = 0 with real-world meter sizing, thermoplastic grain,
 * and lane-aligned tire-track `destination-out` wear mask.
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
    planeWidthMeters: number;
    crosswalkWidthMeters: number;
    stripeCount: number;
    stripeRatio: number;
    stopGapMeters: number;
    stopLineThickMeters: number;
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
  const planeW = Math.max(4, opts.planeWidthMeters);
  const pxPerMX = w / planeW;
  const xToPx = (xm: number) => (xm + planeW * 0.5) * pxPerMX;

  const cwHalfW = Math.max(0.8, opts.crosswalkWidthMeters * 0.5);

  if (opts.crosswalkEnabled) {
    const stripeCount = Math.max(4, Math.min(16, Math.round(opts.stripeCount)));
    const ratio = THREE.MathUtils.clamp(opts.stripeRatio, 0.3, 0.78);
    const padY = 28;
    const slotH = (innerH - padY * 2) / stripeCount;
    const stripeH = slotH * ratio;
    const xStartPx = xToPx(-cwHalfW);
    const stripeWPx = cwHalfW * 2 * pxPerMX;
    ctx.fillStyle = white;
    for (let i = 0; i < stripeCount; i++) {
      const y = edgeInset + padY + i * slotH + (slotH - stripeH) * 0.5;
      ctx.fillRect(xStartPx, y, stripeWPx, stripeH);
    }
  }

  if (opts.stopLineEnabled) {
    ctx.fillStyle = white;
    const lineThickPx = Math.max(24, opts.stopLineThickMeters * pxPerMX);
    const stopCenterM = cwHalfW + opts.stopGapMeters + opts.stopLineThickMeters * 0.5;

    // Stop line across forward lanes (+Z lower portion, facing -X)
    const fStartY = edgeInset + opts.opposingLanes * laneH + 8;
    const fHeight = opts.forwardLanes * laneH - 16;
    ctx.fillRect(xToPx(stopCenterM) - lineThickPx * 0.5, fStartY, lineThickPx, fHeight);

    // Symmetric opposing stop line across opposing lanes (-Z upper portion, facing +X)
    if (!opts.isOneWay && opts.opposingLanes > 0) {
      const oHeight = opts.opposingLanes * laneH - 16;
      ctx.fillRect(xToPx(-stopCenterM) - lineThickPx * 0.5, edgeInset + 8, lineThickPx, oHeight);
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
  const size = 1024;
  const pattern: SidewalkPattern = opts.pattern ?? 'interlocking';
  const palette = SIDEWALK_PALETTES[opts.colorPreset ?? 'gray'];
  const variation = THREE.MathUtils.clamp(opts.colorVariation ?? 0.35, 0, 1);
  const rng = mulberry32(31415 + pattern.length * 191 + (opts.colorPreset?.length ?? 0) * 37);
  const [aC, aCtx] = makeCanvas(size, size);
  const [hC, hCtx] = makeCanvas(size, size);
  const [rC, rCtx] = makeCanvas(size, size);

  const tiles = pattern === 'large-slab' ? 2 : pattern === 'tile-grid' ? 6 : 4;
  const cell = size / tiles;
  const groutPx = Math.max(1.6, cell * opts.groutWidth * (pattern === 'large-slab' ? 0.42 : 0.72));

  // Recessed grout base with sandy soil/moss tint
  aCtx.fillStyle = palette.grout;
  aCtx.fillRect(0, 0, size, size);
  hCtx.fillStyle = '#5c5c5c';
  hCtx.fillRect(0, 0, size, size);
  rCtx.fillStyle = '#ebebeb';
  rCtx.fillRect(0, 0, size, size);

  const drawTileBlock = (
    tx: number,
    ty: number,
    tw: number,
    th: number,
    useAlt: boolean,
  ) => {
    const src = useAlt ? palette.alt : palette.base;
    const toneShift = (rng() - 0.5) * 46 * variation;
    const warmShift = (rng() - 0.5) * 18 * variation;
    const r = Math.round(THREE.MathUtils.clamp(src[0] + toneShift + warmShift, 28, 224));
    const g = Math.round(THREE.MathUtils.clamp(src[1] + toneShift + warmShift * 0.25, 28, 224));
    const b = Math.round(THREE.MathUtils.clamp(src[2] + toneShift - warmShift * 0.45, 28, 224));
    aCtx.fillStyle = `rgb(${r},${g},${b})`;
    aCtx.fillRect(tx, ty, tw, th);

    // Subtle directional mineral shading across each paver slab
    const tGrad = aCtx.createLinearGradient(tx, ty, tx + tw, ty + th);
    tGrad.addColorStop(0, 'rgba(255,255,255,0.065)');
    tGrad.addColorStop(0.5, 'rgba(0,0,0,0)');
    tGrad.addColorStop(1, 'rgba(28,30,28,0.075)');
    aCtx.fillStyle = tGrad;
    aCtx.fillRect(tx, ty, tw, th);

    // Recessed edge darkening (grout crevice AO) + crisp bevel lip highlight
    aCtx.strokeStyle = 'rgba(32,34,30,0.22)';
    aCtx.lineWidth = 2.6;
    aCtx.strokeRect(tx + 1.3, ty + 1.3, Math.max(1, tw - 2.6), Math.max(1, th - 2.6));
    aCtx.strokeStyle = 'rgba(255,255,255,0.09)';
    aCtx.lineWidth = 1.2;
    aCtx.strokeRect(tx + 3.0, ty + 3.0, Math.max(1, tw - 6.0), Math.max(1, th - 6.0));

    // Tiny chipped grout corners on aged pavers
    const chipCount = 1 + Math.floor(rng() * 3);
    for (let ch = 0; ch < chipCount; ch++) {
      const edgeSide = Math.floor(rng() * 4);
      const cx =
        edgeSide === 0 || edgeSide === 1
          ? tx + rng() * tw
          : edgeSide === 2
            ? tx + 1
            : tx + tw - 1;
      const cy =
        edgeSide === 2 || edgeSide === 3
          ? ty + rng() * th
          : edgeSide === 0
            ? ty + 1
            : ty + th - 1;
      const cr = 1.8 + rng() * 3.8;
      aCtx.fillStyle = 'rgba(42,40,36,0.42)';
      aCtx.beginPath();
      aCtx.arc(cx, cy, cr, 0, Math.PI * 2);
      aCtx.fill();
      hCtx.fillStyle = '#606060';
      hCtx.beginPath();
      hCtx.arc(cx, cy, cr * 1.1, 0, Math.PI * 2);
      hCtx.fill();
    }

    const hv = Math.round(152 + (rng() - 0.5) * 18 * (0.4 + variation * 0.6));
    hCtx.fillStyle = `rgb(${hv},${hv},${hv})`;
    hCtx.fillRect(tx + 1.5, ty + 1.5, Math.max(1, tw - 3), Math.max(1, th - 3));
    hCtx.strokeStyle = `rgb(${Math.max(80, hv - 38)},${Math.max(80, hv - 38)},${Math.max(80, hv - 38)})`;
    hCtx.lineWidth = 2.4;
    hCtx.strokeRect(tx + 1.2, ty + 1.2, Math.max(1, tw - 2.4), Math.max(1, th - 2.4));

    // Slightly smoother center from foot-traffic polishing, rougher near grout
    const rv = Math.round(196 + (rng() - 0.5) * 30);
    rCtx.fillStyle = `rgb(${rv},${rv},${rv})`;
    rCtx.fillRect(tx, ty, tw, th);
    const rg = rCtx.createRadialGradient(
      tx + tw * 0.5,
      ty + th * 0.5,
      tw * 0.08,
      tx + tw * 0.5,
      ty + th * 0.5,
      Math.max(tw, th) * 0.62,
    );
    rg.addColorStop(0, `rgba(${Math.max(142, rv - 28)},${Math.max(142, rv - 28)},${Math.max(142, rv - 28)},0.42)`);
    rg.addColorStop(1, 'rgba(235,235,235,0.2)');
    rCtx.fillStyle = rg;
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

        if (pattern === 'tactile-accent') {
          aCtx.fillStyle = 'rgba(38,42,44,0.28)';
          aCtx.fillRect(tx, ty + th * 0.14, tw, 3.2);
          aCtx.fillRect(tx, ty + th * 0.84, tw, 3.2);
          hCtx.fillStyle = '#4c4c4c';
          hCtx.fillRect(tx, ty + th * 0.14, tw, 3.2);
          hCtx.fillRect(tx, ty + th * 0.84, tw, 3.2);
        }
      }
    }
  }

  // Broad weathering, moss shadows & foot-traffic patina stains (tile-seamless wrap)
  for (let i = 0; i < 48; i++) {
    const sx = rng() * size;
    const sy = rng() * size;
    const sr = 46 + rng() * 128;
    const kindRoll = rng();
    const color =
      kindRoll < 0.22
        ? 'rgba(54,66,46,0.11)' // subtle damp moss shadow
        : kindRoll < 0.68
          ? 'rgba(52,54,50,0.13)' // grime / tire dust
          : 'rgba(220,216,208,0.08)'; // sun-bleached efflorescence
    for (let ox = -1; ox <= 1; ox++) {
      for (let oy = -1; oy <= 1; oy++) {
        const g = aCtx.createRadialGradient(sx + ox * size, sy + oy * size, 4, sx + ox * size, sy + oy * size, sr);
        g.addColorStop(0, color);
        g.addColorStop(1, 'rgba(52,54,50,0)');
        aCtx.fillStyle = g;
        aCtx.fillRect(sx + ox * size - sr, sy + oy * size - sr, sr * 2, sr * 2);
      }
    }
  }

  // Mineral aggregate grit & surface pores baked cleanly at pixel level
  const aImg = aCtx.getImageData(0, 0, size, size);
  const hImg = hCtx.getImageData(0, 0, size, size);
  const rImg = rCtx.getImageData(0, 0, size, size);
  const ad = aImg.data;
  const hd = hImg.data;
  const rd = rImg.data;
  for (let i = 0; i < size * size; i++) {
    const idx = i * 4;
    const n = (rng() - 0.5) * 20;
    const grit = rng() < 0.055 ? 14 : rng() > 0.94 ? -15 : 0;
    ad[idx] = THREE.MathUtils.clamp(ad[idx] + n + grit, 32, 232);
    ad[idx + 1] = THREE.MathUtils.clamp(ad[idx + 1] + n + grit, 32, 232);
    ad[idx + 2] = THREE.MathUtils.clamp(ad[idx + 2] + n + grit * 0.88, 32, 232);
    hd[idx] = THREE.MathUtils.clamp(hd[idx] + n * 1.15 + grit * 0.8, 0, 255);
    hd[idx + 1] = hd[idx];
    hd[idx + 2] = hd[idx];
    rd[idx] = THREE.MathUtils.clamp(rd[idx] - n * 0.65, 134, 248);
    rd[idx + 1] = rd[idx];
    rd[idx + 2] = rd[idx];
  }
  aCtx.putImageData(aImg, 0, 0);
  hCtx.putImageData(hImg, 0, 0);
  rCtx.putImageData(rImg, 0, 0);

  // Branching hairline cracks & spall scratches across aged slabs
  for (let c = 0; c < 11; c++) {
    let x = rng() * size;
    let y = rng() * size;
    let ang = rng() * Math.PI * 2;
    const segs = 10 + Math.floor(rng() * 14);
    aCtx.beginPath();
    hCtx.beginPath();
    aCtx.moveTo(x, y);
    hCtx.moveTo(x, y);
    for (let s = 0; s < segs; s++) {
      ang += (rng() - 0.5) * 0.72;
      x += Math.cos(ang) * 10;
      y += Math.sin(ang) * 10;
      aCtx.lineTo(x, y);
      hCtx.lineTo(x, y);
    }
    aCtx.strokeStyle = 'rgba(42,43,40,0.28)';
    aCtx.lineWidth = 1.1 + rng() * 0.7;
    aCtx.stroke();
    hCtx.strokeStyle = 'rgba(46,46,46,0.58)';
    hCtx.lineWidth = 1.8;
    hCtx.stroke();
  }

  // Height -> Normal map (sharper bevels, grout seams & mineral grain)
  const hData = hCtx.getImageData(0, 0, size, size).data;
  const [nC, nCtx] = makeCanvas(size, size);
  const nImg = nCtx.createImageData(size, size);
  const nd = nImg.data;
  const sH = (x: number, y: number) =>
    hData[((((y % size) + size) % size) * size + (((x % size) + size) % size)) * 4] / 255;

  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const dx = (sH(x - 1, y) - sH(x + 1, y)) * 2.0;
      const dy = (sH(x, y - 1) - sH(x, y + 1)) * 2.0;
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

/** Tactile paving block texture (点字ブロック): 1:1 square tile supporting both guide ribs (誘導) and 5×5 warning domes (警告) */
export function buildTactileBlockTexture(
  anisotropy: number,
  kind: 'guide' | 'warning' = 'guide',
): {
  albedo: THREE.CanvasTexture;
  normal: THREE.CanvasTexture;
  roughness: THREE.CanvasTexture;
  dispose: () => void;
} {
  const size = 512;
  const rng = mulberry32(kind === 'warning' ? 31847 : 27182);
  const [aC, aCtx] = makeCanvas(size, size);
  const [hC, hCtx] = makeCanvas(size, size);
  const [rC, rCtx] = makeCanvas(size, size);

  // Calm weathered Japanese ochre-yellow base slab
  aCtx.fillStyle = '#ae9248';
  aCtx.fillRect(0, 0, size, size);
  hCtx.fillStyle = '#888888';
  hCtx.fillRect(0, 0, size, size);
  rCtx.fillStyle = '#b4b4b4';
  rCtx.fillRect(0, 0, size, size);

  // Recessed outer border seam + grit accumulation (exact 1:1 square tile edge)
  aCtx.strokeStyle = 'rgba(58,48,28,0.62)';
  aCtx.lineWidth = 10;
  aCtx.strokeRect(5, 5, size - 10, size - 10);
  hCtx.strokeStyle = '#383838';
  hCtx.lineWidth = 12;
  hCtx.strokeRect(6, 6, size - 12, size - 12);
  rCtx.strokeStyle = '#e0e0e0';
  rCtx.lineWidth = 12;
  rCtx.strokeRect(6, 6, size - 12, size - 12);

  // Dusty foot-traffic mottling across block valley
  for (let i = 0; i < 30; i++) {
    const sx = rng() * size;
    const sy = rng() * size;
    const sr = 26 + rng() * 72;
    const g = aCtx.createRadialGradient(sx, sy, 2, sx, sy, sr);
    g.addColorStop(0, rng() > 0.38 ? 'rgba(84,74,48,0.22)' : 'rgba(218,198,136,0.14)');
    g.addColorStop(1, 'rgba(84,74,48,0)');
    aCtx.fillStyle = g;
    aCtx.fillRect(sx - sr, sy - sr, sr * 2, sr * 2);
  }

  // Fine sand grit & aggregate noise
  for (let i = 0; i < 5200; i++) {
    const sx = rng() * size;
    const sy = rng() * size;
    const d = rng();
    aCtx.fillStyle =
      d > 0.56 ? 'rgba(232,212,150,0.18)' : d > 0.16 ? 'rgba(66,56,34,0.24)' : 'rgba(42,36,24,0.34)';
    aCtx.fillRect(sx, sy, 2 + rng() * 2, 2 + rng() * 2);
    const rv = 152 + Math.floor(rng() * 72);
    rCtx.fillStyle = `rgba(${rv},${rv},${rv},0.35)`;
    rCtx.fillRect(sx, sy, 3, 3);
  }

  if (kind === 'warning') {
    // 警告ブロック: JIS-standard 5×5 grid of truncated circular blister domes (点状突起)
    const count = 5;
    const margin = 64;
    const step = (size - margin * 2) / (count - 1);
    const domeR = 29;
    for (let row = 0; row < count; row++) {
      for (let col = 0; col < count; col++) {
        const cx = margin + col * step;
        const cy = margin + row * step;

        // Trapped sand/grime AO ring around dome base
        aCtx.fillStyle = 'rgba(54,44,24,0.44)';
        aCtx.beginPath();
        aCtx.arc(cx, cy + 3, domeR + 5, 0, Math.PI * 2);
        aCtx.fill();

        // Dome bevel shading
        const dg = aCtx.createRadialGradient(cx - 5, cy - 6, 3, cx, cy, domeR);
        dg.addColorStop(0, '#e3ca78');
        dg.addColorStop(0.55, '#c8ac58');
        dg.addColorStop(0.88, '#9e8238');
        dg.addColorStop(1, '#6f5a26');
        aCtx.fillStyle = dg;
        aCtx.beginPath();
        aCtx.arc(cx, cy, domeR, 0, Math.PI * 2);
        aCtx.fill();

        // Foot-worn specular crest highlight
        aCtx.fillStyle = 'rgba(248,236,188,0.28)';
        aCtx.beginPath();
        aCtx.arc(cx - 3, cy - 4, domeR * 0.42, 0, Math.PI * 2);
        aCtx.fill();

        // Truncated dome height profile
        const hg = hCtx.createRadialGradient(cx, cy, domeR * 0.35, cx, cy, domeR + 2);
        hg.addColorStop(0, '#f0f0f0');
        hg.addColorStop(0.65, '#dcdcdc');
        hg.addColorStop(1, '#7a7a7a');
        hCtx.fillStyle = hg;
        hCtx.beginPath();
        hCtx.arc(cx, cy, domeR + 2, 0, Math.PI * 2);
        hCtx.fill();

        // Polished top cap roughness
        rCtx.fillStyle = '#787878';
        rCtx.beginPath();
        rCtx.arc(cx, cy, domeR * 0.58, 0, Math.PI * 2);
        rCtx.fill();
      }
    }
  } else {
    // 誘導ブロック: 4 molded raised guide ribs (線状突起) aligned with tile forward axis
    for (let i = 0; i < 4; i++) {
      const cy = 64 + i * 128;
      const x0 = 36;
      const ribW = size - 72;
      const ribH = 38;

      // Valley shadow / trapped sand around rib base
      aCtx.fillStyle = 'rgba(54,44,24,0.38)';
      aCtx.beginPath();
      aCtx.roundRect(x0 - 4, cy - ribH * 0.5 - 3, ribW + 8, ribH + 12, 16);
      aCtx.fill();

      // Molded bevel gradient
      const rg = aCtx.createLinearGradient(0, cy - ribH * 0.5, 0, cy + ribH * 0.5);
      rg.addColorStop(0, '#d8be6e');
      rg.addColorStop(0.28, '#c8ac58');
      rg.addColorStop(0.76, '#b09344');
      rg.addColorStop(1, '#7a642e');
      aCtx.fillStyle = rg;
      aCtx.beginPath();
      aCtx.roundRect(x0, cy - ribH * 0.5, ribW, ribH, 14);
      aCtx.fill();

      // Subtle specular crest wear strip (polished by shoes)
      aCtx.fillStyle = 'rgba(246,232,182,0.24)';
      aCtx.beginPath();
      aCtx.roundRect(x0 + 8, cy - ribH * 0.24, ribW - 16, ribH * 0.26, 6);
      aCtx.fill();

      // Height profile for molded rounded trapezoid rib
      const hg = hCtx.createLinearGradient(0, cy - ribH * 0.5, 0, cy + ribH * 0.5);
      hg.addColorStop(0, '#888888');
      hg.addColorStop(0.25, '#e8e8e8');
      hg.addColorStop(0.75, '#e8e8e8');
      hg.addColorStop(1, '#727272');
      hCtx.fillStyle = hg;
      hCtx.beginPath();
      hCtx.roundRect(x0, cy - ribH * 0.5, ribW, ribH, 14);
      hCtx.fill();

      // Lower roughness (shinier crest) on worn molded plastic/concrete rib tops
      rCtx.fillStyle = '#7c7c7c';
      rCtx.beginPath();
      rCtx.roundRect(x0 + 6, cy - ribH * 0.3, ribW - 12, ribH * 0.6, 8);
      rCtx.fill();
    }
  }

  // Diagonal shoe scuff streaks
  aCtx.strokeStyle = 'rgba(54,50,42,0.16)';
  for (let s = 0; s < 14; s++) {
    const x1 = rng() * size;
    const y1 = rng() * size;
    const len = 36 + rng() * 90;
    const ang = (rng() - 0.5) * 0.9;
    aCtx.lineWidth = 4 + rng() * 7;
    aCtx.beginPath();
    aCtx.moveTo(x1, y1);
    aCtx.lineTo(x1 + Math.cos(ang) * len, y1 + Math.sin(ang) * len);
    aCtx.stroke();
  }

  // Height -> Normal map
  const hData = hCtx.getImageData(0, 0, size, size).data;
  const [nC, nCtx] = makeCanvas(size, size);
  const nImg = nCtx.createImageData(size, size);
  const nd = nImg.data;
  const sH = (x: number, y: number) =>
    hData[((((y % size) + size) % size) * size + (((x % size) + size) % size)) * 4] / 255;

  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const dx = (sH(x - 1, y) - sH(x + 1, y)) * 2.6;
      const dy = (sH(x, y - 1) - sH(x, y + 1)) * 2.6;
      const inv = 1 / Math.sqrt(dx * dx + dy * dy + 1);
      const idx = (y * size + x) * 4;
      nd[idx] = Math.round((dx * inv * 0.5 + 0.5) * 255);
      nd[idx + 1] = Math.round((dy * inv * 0.5 + 0.5) * 255);
      nd[idx + 2] = Math.round((inv * 0.5 + 0.5) * 255);
      nd[idx + 3] = 255;
    }
  }
  nCtx.putImageData(nImg, 0, 0);

  // Repeat starts at (1, 1); callers set exact world-space repeat = (worldLen / tileSize, worldWid / tileSize)
  const albedo = configureTexture(aC, true, anisotropy, 1, 1);
  const normal = configureTexture(nC, false, anisotropy, 1, 1);
  const roughness = configureTexture(rC, false, anisotropy, 1, 1);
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

/** Realistic weathered concrete curb stone texture with chipped joints, tire-scuff darkening, mud splash & moss streaks */
export function buildCurbTextures(anisotropy: number): {
  albedo: THREE.CanvasTexture;
  normal: THREE.CanvasTexture;
  roughness: THREE.CanvasTexture;
  dispose: () => void;
} {
  const w = 1024;
  const h = 256;
  const rng = mulberry32(9091);
  const [aC, aCtx] = makeCanvas(w, h);
  const [hC, hCtx] = makeCanvas(w, h);
  const [rC, rCtx] = makeCanvas(w, h);

  aCtx.fillStyle = '#8f959a';
  aCtx.fillRect(0, 0, w, h);
  hCtx.fillStyle = '#929292';
  hCtx.fillRect(0, 0, w, h);
  rCtx.fillStyle = '#dcdcdc';
  rCtx.fillRect(0, 0, w, h);

  const blockCount = 6;
  const bw = w / blockCount;
  for (let i = 0; i < blockCount; i++) {
    const shade = 144 + (rng() - 0.5) * 22;
    const warm = (rng() - 0.5) * 10;
    aCtx.fillStyle = `rgb(${Math.round(shade + warm)},${Math.round(shade)},${Math.round(shade - warm * 0.7)})`;
    aCtx.fillRect(i * bw + 3, 0, bw - 6, h);

    // Subtle top chamfer highlight
    const topHl = aCtx.createLinearGradient(0, 0, 0, h * 0.18);
    topHl.addColorStop(0, 'rgba(232,235,238,0.18)');
    topHl.addColorStop(1, 'rgba(232,235,238,0)');
    aCtx.fillStyle = topHl;
    aCtx.fillRect(i * bw + 3, 0, bw - 6, h * 0.18);

    // Recessed expansion seam with dirt/moss accumulation
    aCtx.fillStyle = 'rgba(36,38,34,0.68)';
    aCtx.fillRect(i * bw, 0, 6, h);
    hCtx.fillStyle = '#383838';
    hCtx.fillRect(i * bw, 0, 7, h);
    rCtx.fillStyle = '#f2f2f2';
    rCtx.fillRect(i * bw, 0, 7, h);

    // Moss/rainwater streak running down from each joint seam
    const st = aCtx.createLinearGradient(i * bw, 0, i * bw, h * (0.5 + rng() * 0.45));
    st.addColorStop(0, 'rgba(46,56,38,0.34)');
    st.addColorStop(1, 'rgba(46,56,38,0)');
    aCtx.fillStyle = st;
    aCtx.fillRect(i * bw - 8, 0, 24, h);

    // Occasional concrete edge chip near joint
    for (let c = 0; c < 3; c++) {
      const cy = rng() * h;
      const cr = 3 + rng() * 7;
      aCtx.fillStyle = 'rgba(48,48,46,0.42)';
      aCtx.beginPath();
      aCtx.arc(i * bw + (rng() > 0.5 ? 5 : bw - 5), cy, cr, 0, Math.PI * 2);
      aCtx.fill();
      hCtx.fillStyle = '#484848';
      hCtx.beginPath();
      hCtx.arc(i * bw + (rng() > 0.5 ? 5 : bw - 5), cy, cr * 1.1, 0, Math.PI * 2);
      hCtx.fill();
    }
  }

  // Heavy road-facing tire-scuff darkening & mud splash along lower edge
  const scuff = aCtx.createLinearGradient(0, h * 0.42, 0, h);
  scuff.addColorStop(0, 'rgba(32,33,30,0)');
  scuff.addColorStop(0.65, 'rgba(34,34,29,0.28)');
  scuff.addColorStop(1, 'rgba(24,25,22,0.52)');
  aCtx.fillStyle = scuff;
  aCtx.fillRect(0, h * 0.42, w, h * 0.58);

  // Horizontal black rubber tire rub marks
  for (let t = 0; t < 18; t++) {
    const tx = rng() * w;
    const tw = 38 + rng() * 140;
    const ty = h * (0.28 + rng() * 0.58);
    aCtx.fillStyle = `rgba(24,24,24,${0.12 + rng() * 0.22})`;
    aCtx.fillRect(tx, ty, tw, 4 + rng() * 11);
    rCtx.fillStyle = 'rgba(130,130,130,0.45)';
    rCtx.fillRect(tx, ty, tw, 4 + rng() * 11);
  }

  // Aggregate speckles, pores & mud flecks
  for (let i = 0; i < 9000; i++) {
    const x = rng() * w;
    const y = rng() * h;
    const nearBottom = y > h * 0.65;
    const shade = nearBottom && rng() < 0.42
      ? 'rgba(54,48,38,0.34)'
      : rng() > 0.45
        ? 'rgba(46,46,42,0.24)'
        : 'rgba(220,222,220,0.18)';
    aCtx.fillStyle = shade;
    aCtx.fillRect(x, y, 2 + rng() * 2, 2 + rng() * 2);

    const hv = 112 + Math.floor(rng() * 76);
    hCtx.fillStyle = `rgba(${hv},${hv},${hv},0.3)`;
    hCtx.fillRect(x, y, 2, 2);

    const rv = 186 + Math.floor(rng() * 64);
    rCtx.fillStyle = `rgba(${rv},${rv},${rv},0.28)`;
    rCtx.fillRect(x, y, 3, 3);
  }

  // Subtle vertical moss / rainwater streak lines
  for (let s = 0; s < 32; s++) {
    const sx = rng() * w;
    const gr = aCtx.createLinearGradient(sx, 0, sx, h);
    gr.addColorStop(0, rng() < 0.35 ? 'rgba(52,64,42,0.24)' : 'rgba(34,36,34,0.18)');
    gr.addColorStop(1, 'rgba(34,36,34,0)');
    aCtx.fillStyle = gr;
    aCtx.fillRect(sx, 0, 3 + rng() * 9, h);
  }

  // Height -> Normal map
  const hData = hCtx.getImageData(0, 0, w, h).data;
  const [nC, nCtx] = makeCanvas(w, h);
  const nImg = nCtx.createImageData(w, h);
  const nd = nImg.data;
  const sH = (x: number, y: number) =>
    hData[((((y % h) + h) % h) * w + (((x % w) + w) % w)) * 4] / 255;

  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const dx = (sH(x - 1, y) - sH(x + 1, y)) * 2.1;
      const dy = (sH(x, y - 1) - sH(x, y + 1)) * 2.1;
      const inv = 1 / Math.sqrt(dx * dx + dy * dy + 1);
      const idx = (y * w + x) * 4;
      nd[idx] = Math.round((dx * inv * 0.5 + 0.5) * 255);
      nd[idx + 1] = Math.round((dy * inv * 0.5 + 0.5) * 255);
      nd[idx + 2] = Math.round((inv * 0.5 + 0.5) * 255);
      nd[idx + 3] = 255;
    }
  }
  nCtx.putImageData(nImg, 0, 0);

  const albedo = configureTexture(aC, true, anisotropy, 16, 1);
  const normal = configureTexture(nC, false, anisotropy, 16, 1);
  const roughness = configureTexture(rC, false, anisotropy, 16, 1);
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
  const size = 512;
  const cx = size * 0.5;
  const cy = size * 0.5;
  const maxR = size * 0.48;

  const [aC, aCtx] = makeCanvas(size, size);
  const [eC, eCtx] = makeCanvas(size, size);

  const hues = {
    green: { core: '#63ffdf', mid: '#12c7a5', edge: '#05352d', off: '#081b18' },
    yellow: { core: '#ffe885', mid: '#e8a410', edge: '#462c03', off: '#1f1707' },
    red: { core: '#ff807c', mid: '#dd282a', edge: '#3f090b', off: '#1e0809' },
  }[kind];

  // Deep smoked reflector housing interior
  aCtx.fillStyle = '#040608';
  aCtx.fillRect(0, 0, size, size);
  eCtx.fillStyle = '#000000';
  eCtx.fillRect(0, 0, size, size);

  // Outer rubber seal gasket + deeper unlit smoked glass bowl
  aCtx.beginPath();
  aCtx.arc(cx, cy, maxR, 0, Math.PI * 2);
  const bowlGrad = aCtx.createRadialGradient(cx, cy, 12, cx, cy, maxR);
  bowlGrad.addColorStop(0, hues.off);
  bowlGrad.addColorStop(0.75, '#070a0d');
  bowlGrad.addColorStop(1, '#020304');
  aCtx.fillStyle = bowlGrad;
  aCtx.fill();

  // Concentric Fresnel micro-prism rings
  for (let r = maxR * 0.92; r > 18; r -= 22) {
    aCtx.beginPath();
    aCtx.arc(cx, cy, r, 0, Math.PI * 2);
    aCtx.strokeStyle = 'rgba(255,255,255,0.09)';
    aCtx.lineWidth = 3.2;
    aCtx.stroke();

    eCtx.beginPath();
    eCtx.arc(cx, cy, r, 0, Math.PI * 2);
    eCtx.strokeStyle = hues.edge;
    eCtx.lineWidth = 4.2;
    eCtx.stroke();
  }

  // Emissive optical gradient core (controlled so ACES never clips to ugly flat white)
  const eGrad = eCtx.createRadialGradient(cx, cy, 8, cx, cy, maxR * 0.92);
  eGrad.addColorStop(0, hues.core);
  eGrad.addColorStop(0.54, hues.mid);
  eGrad.addColorStop(0.88, hues.edge);
  eGrad.addColorStop(1, '#000000');
  eCtx.beginPath();
  eCtx.arc(cx, cy, maxR * 0.92, 0, Math.PI * 2);
  eCtx.fillStyle = eGrad;
  eCtx.fill();

  // High-density radial LED micro-lens diode array
  for (let ring = 1; ring <= 8; ring++) {
    const rr = ring * 24;
    const count = Math.round(ring * 9);
    for (let i = 0; i < count; i++) {
      const ang = (i / count) * Math.PI * 2 + (ring % 2) * 0.08;
      const dx = cx + Math.cos(ang) * rr;
      const dy = cy + Math.sin(ang) * rr;
      aCtx.fillStyle = 'rgba(255,255,255,0.14)';
      aCtx.beginPath();
      aCtx.arc(dx, dy, 4.6, 0, Math.PI * 2);
      aCtx.fill();

      eCtx.fillStyle = ring <= 4 ? hues.core : hues.mid;
      eCtx.beginPath();
      eCtx.arc(dx, dy, 5.2, 0, Math.PI * 2);
      eCtx.fill();
    }
  }

  // Dual-lobe curved glass specular reflections (sky + sun glint)
  const spec = aCtx.createRadialGradient(cx - 52, cy - 86, 8, cx - 34, cy - 58, maxR * 0.72);
  spec.addColorStop(0, 'rgba(255,255,255,0.42)');
  spec.addColorStop(0.35, 'rgba(235,244,255,0.12)');
  spec.addColorStop(1, 'rgba(255,255,255,0)');
  aCtx.beginPath();
  aCtx.arc(cx, cy, maxR * 0.92, 0, Math.PI * 2);
  aCtx.fillStyle = spec;
  aCtx.fill();

  const lowerBounce = aCtx.createRadialGradient(cx + 42, cy + 92, 6, cx + 30, cy + 70, maxR * 0.55);
  lowerBounce.addColorStop(0, 'rgba(180,205,225,0.14)');
  lowerBounce.addColorStop(1, 'rgba(180,205,225,0)');
  aCtx.beginPath();
  aCtx.arc(cx, cy, maxR * 0.92, 0, Math.PI * 2);
  aCtx.fillStyle = lowerBounce;
  aCtx.fill();

  // Subtle condensation/dust rim & thick rubber gasket AO shadow
  aCtx.beginPath();
  aCtx.arc(cx, cy, maxR * 0.91, 0, Math.PI * 2);
  aCtx.strokeStyle = 'rgba(165,172,175,0.12)';
  aCtx.lineWidth = 10;
  aCtx.stroke();

  aCtx.beginPath();
  aCtx.arc(cx, cy, maxR * 0.94, 0, Math.PI * 2);
  aCtx.strokeStyle = 'rgba(0,0,0,0.82)';
  aCtx.lineWidth = 18;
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

/** 512x512 high-detail furrowed tree bark PBR maps (albedo + normal + roughness) with knots, fissures, moss & rain streaks */
export function buildBarkTexture(anisotropy: number): {
  albedo: THREE.CanvasTexture;
  normal: THREE.CanvasTexture;
  roughness: THREE.CanvasTexture;
  dispose: () => void;
} {
  const size = 512;
  const rng = mulberry32(31415);
  const [aC, aCtx] = makeCanvas(size, size);
  const [hC, hCtx] = makeCanvas(size, size);
  const [rC, rCtx] = makeCanvas(size, size);

  aCtx.fillStyle = '#483a2f';
  aCtx.fillRect(0, 0, size, size);
  hCtx.fillStyle = 'rgb(120,120,120)';
  hCtx.fillRect(0, 0, size, size);
  rCtx.fillStyle = 'rgb(228,228,228)';
  rCtx.fillRect(0, 0, size, size);

  // Subtle vertical rain-streak darkening variation
  for (let i = 0; i < 36; i++) {
    const rx = rng() * size;
    const rw = 8 + rng() * 24;
    const dark = rng() > 0.45 ? 0.14 : 0.08;
    const grad = aCtx.createLinearGradient(rx, 0, rx + rw, 0);
    grad.addColorStop(0, 'rgba(20,16,12,0)');
    grad.addColorStop(0.5, `rgba(22,18,14,${dark})`);
    grad.addColorStop(1, 'rgba(20,16,12,0)');
    aCtx.fillStyle = grad;
    aCtx.fillRect(rx, 0, rw, size);
  }

  // Winding vertical bark ridges & deep dark fissures (seamlessly tile-wrapped)
  for (let i = 0; i < 92; i++) {
    const baseX = rng() * size;
    const ridgeW = 4 + rng() * 14;
    const shade = Math.round(62 + (rng() - 0.45) * 44);
    const freq = 0.012 + rng() * 0.018;
    const phase = rng() * Math.PI * 2;
    const amp = 4 + rng() * 9;

    const drawRibbon = (ctx: CanvasRenderingContext2D, color: string, width: number, xOff = 0) => {
      ctx.strokeStyle = color;
      ctx.lineWidth = width;
      ctx.lineCap = 'round';
      ctx.beginPath();
      for (let y = -16; y <= size + 16; y += 16) {
        const x = baseX + xOff + Math.sin(y * freq + phase) * amp;
        if (y === -16) ctx.moveTo(x, y);
        else ctx.lineTo(x, y);
      }
      ctx.stroke();
    };

    const r = Math.min(180, shade + 16);
    const g = Math.min(170, shade + 5);
    const b = Math.min(155, shade - 6);
    // Raised ridge
    drawRibbon(aCtx, `rgba(${r},${g},${b},0.68)`, ridgeW);
    drawRibbon(hCtx, `rgb(${Math.min(245, shade + 115)},${Math.min(245, shade + 115)},${Math.min(245, shade + 115)})`, ridgeW * 0.85);
    drawRibbon(rCtx, 'rgb(212,212,212)', ridgeW * 0.8);

    // Adjacent fissure crevice
    const crackOff = (rng() > 0.5 ? 1 : -1) * (ridgeW * 0.56);
    drawRibbon(aCtx, 'rgba(26,20,15,0.72)', 1.8 + rng() * 3.0, crackOff);
    drawRibbon(hCtx, 'rgb(28,28,28)', 2.4 + rng() * 3.0, crackOff);
    drawRibbon(rCtx, 'rgb(248,248,248)', 2.8, crackOff);
  }

  // Horizontal scaly lenticels & fine bark plate splits
  for (let i = 0; i < 480; i++) {
    const x = rng() * size;
    const y = rng() * size;
    const horiz = rng() > 0.72;
    if (horiz) {
      const len = 8 + rng() * 24;
      aCtx.fillStyle = rng() > 0.4 ? 'rgba(132,118,98,0.28)' : 'rgba(22,16,12,0.42)';
      aCtx.fillRect(x, y, len, 1.5 + rng() * 1.5);
      hCtx.fillStyle = 'rgb(70,70,70)';
      hCtx.fillRect(x, y, len, 2);
    } else {
      aCtx.fillStyle = rng() > 0.48 ? 'rgba(22,17,12,0.36)' : 'rgba(138,124,104,0.2)';
      aCtx.fillRect(x, y, 2 + rng() * 3, 12 + rng() * 34);
    }
  }

  // Organic wood knots / branch scars
  for (let k = 0; k < 6; k++) {
    const kx = 48 + rng() * (size - 96);
    const ky = 48 + rng() * (size - 96);
    const rx = 10 + rng() * 12;
    const ry = 14 + rng() * 18;
    const kg = aCtx.createRadialGradient(kx, ky, 2, kx, ky, ry);
    kg.addColorStop(0, 'rgba(24,18,13,0.85)');
    kg.addColorStop(0.55, 'rgba(66,51,38,0.72)');
    kg.addColorStop(1, 'rgba(72,58,47,0)');
    aCtx.fillStyle = kg;
    aCtx.beginPath();
    aCtx.ellipse(kx, ky, rx, ry, (rng() - 0.5) * 0.25, 0, Math.PI * 2);
    aCtx.fill();

    hCtx.strokeStyle = 'rgb(215,215,215)';
    hCtx.lineWidth = 3;
    hCtx.beginPath();
    hCtx.ellipse(kx, ky, rx * 0.85, ry * 0.85, 0, 0, Math.PI * 2);
    hCtx.stroke();
    hCtx.fillStyle = 'rgb(40,40,40)';
    hCtx.beginPath();
    hCtx.ellipse(kx, ky, rx * 0.45, ry * 0.45, 0, 0, Math.PI * 2);
    hCtx.fill();
  }

  // Subtle damp moss / lichen patches clinging in bark crevices
  for (let m = 0; m < 44; m++) {
    const mx = rng() * size;
    const my = rng() * size;
    const mr = 6 + rng() * 16;
    const isMoss = rng() > 0.35;
    const mg = aCtx.createRadialGradient(mx, my, 1, mx, my, mr);
    if (isMoss) {
      mg.addColorStop(0, `rgba(68,84,48,${0.26 + rng() * 0.22})`);
      mg.addColorStop(1, 'rgba(68,84,48,0)');
    } else {
      mg.addColorStop(0, `rgba(138,144,122,${0.20 + rng() * 0.16})`);
      mg.addColorStop(1, 'rgba(138,144,122,0)');
    }
    aCtx.fillStyle = mg;
    aCtx.beginPath();
    aCtx.ellipse(mx, my, mr * (0.7 + rng() * 0.6), mr * (1.0 + rng() * 0.6), 0, 0, Math.PI * 2);
    aCtx.fill();
    rCtx.fillStyle = 'rgba(242,242,242,0.5)';
    rCtx.beginPath();
    rCtx.arc(mx, my, mr * 0.7, 0, Math.PI * 2);
    rCtx.fill();
  }

  // Convert height canvas to crisp tangent-space normal map via Sobel differences
  const hData = hCtx.getImageData(0, 0, size, size).data;
  const [nC, nCtx] = makeCanvas(size, size);
  const nImg = nCtx.createImageData(size, size);
  const strength = 2.6;
  const sampleH = (x: number, y: number) => {
    const wx = ((x % size) + size) % size;
    const wy = ((y % size) + size) % size;
    return hData[(wy * size + wx) * 4] / 255;
  };
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const dx = (sampleH(x + 1, y) - sampleH(x - 1, y)) * strength;
      const dy = (sampleH(x, y + 1) - sampleH(x, y - 1)) * strength;
      const nx = -dx;
      const ny = -dy;
      const nz = 1.0;
      const invLen = 1 / Math.hypot(nx, ny, nz);
      const idx = (y * size + x) * 4;
      nImg.data[idx] = Math.round((nx * invLen * 0.5 + 0.5) * 255);
      nImg.data[idx + 1] = Math.round((ny * invLen * 0.5 + 0.5) * 255);
      nImg.data[idx + 2] = Math.round((nz * invLen * 0.5 + 0.5) * 255);
      nImg.data[idx + 3] = 255;
    }
  }
  nCtx.putImageData(nImg, 0, 0);

  const albedo = configureTexture(aC, true, anisotropy, 1, 2);
  const normal = configureTexture(nC, false, anisotropy, 1, 2);
  const roughness = configureTexture(rC, false, anisotropy, 1, 2);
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

export type FoliageLayerKind = 'inner' | 'mid' | 'outer';

/**
 * Generates a 512x512 high-detail botanical foliage bough alpha card for street trees.
 * Supports 3 distinct crown layers (inner shadow leaf, mid primary leaf, outer sunlit SSS-edged leaf)
 * with realistic internal twigs, midrib/lateral leaf veins, blossoms, and seasonal snow dusting.
 */
export function buildFoliageClusterTexture(
  season: SeasonMode,
  seed: number,
  snowAmount: number,
  anisotropy: number,
  layer: FoliageLayerKind = 'mid',
): THREE.CanvasTexture {
  const size = 512;
  const cx = size * 0.5;
  const cy = size * 0.5;
  const rng = mulberry32(seed);
  const [c, ctx] = makeCanvas(size, size);
  ctx.clearRect(0, 0, size, size);

  const palettes: Record<Exclude<SeasonMode, 'winter'>, Record<FoliageLayerKind, string[]>> = {
    spring: {
      inner: ['#c9879e', '#d9a4b7', '#5a7e4a', '#6d9158'],
      mid: ['#eaabc0', '#f4c7d6', '#f9dde7', '#789e5d', '#93b673'],
      outer: ['#f7d0df', '#fce7ef', '#fff2f6', '#9ec574', '#b4d685'],
    },
    summer: {
      inner: ['#1d3b20', '#244726', '#2b522c', '#204224'],
      mid: ['#2b592c', '#376c35', '#467e3e', '#569047', '#3f7236'],
      outer: ['#4a823b', '#5e9945', '#73ab4e', '#86ba5a', '#689e48'],
    },
    autumn: {
      inner: ['#5c1f16', '#722719', '#8a351e', '#5f2b18'],
      mid: ['#962f1c', '#bc4820', '#d87622', '#e0a22e', '#b5561e'],
      outer: ['#cc4c22', '#e37e26', '#f0b133', '#f5c94d', '#d96324'],
    },
  };
  const pal = season === 'winter' ? ['#3d4045'] : palettes[season][layer];

  // Visible fine branching twig skeleton inside cluster (reveals true structure from 90° top-down)
  const twigCount = layer === 'inner' ? 11 : layer === 'mid' ? 13 : 9;
  ctx.lineCap = 'round';
  for (let t = 0; t < twigCount; t++) {
    const ang = (t / twigCount) * Math.PI * 2 + (rng() - 0.5) * 0.42;
    const len = (layer === 'outer' ? 110 : 88) + rng() * 112;
    ctx.strokeStyle = season === 'spring' ? 'rgba(66,46,42,0.88)' : 'rgba(52,40,30,0.86)';
    ctx.lineWidth = (layer === 'inner' ? 4.2 : 2.8) + rng() * 2.8;
    const mx = cx + Math.cos(ang + (rng() - 0.5) * 0.25) * len * 0.55;
    const my = cy + Math.sin(ang + (rng() - 0.5) * 0.25) * len * 0.55;
    const ex = cx + Math.cos(ang) * len;
    const ey = cy + Math.sin(ang) * len;
    ctx.beginPath();
    ctx.moveTo(cx, cy);
    ctx.quadraticCurveTo(mx, my, ex, ey);
    ctx.stroke();

    // Fine fork twig off main spoke
    if (rng() > 0.25) {
      const fAng = ang + (rng() > 0.5 ? 1 : -1) * (0.42 + rng() * 0.35);
      const fLen = len * (0.34 + rng() * 0.22);
      ctx.lineWidth = Math.max(1.4, ctx.lineWidth * 0.58);
      ctx.beginPath();
      ctx.moveTo(mx, my);
      ctx.lineTo(mx + Math.cos(fAng) * fLen, my + Math.sin(fAng) * fLen);
      ctx.stroke();
    }
  }

  // Asymmetric natural sub-clump centers (breaks circular stamp feel!)
  const subClusters: Array<{ x: number; y: number; r: number }> = [];
  const subCount = layer === 'outer' ? 5 : 4;
  for (let s = 0; s < subCount; s++) {
    const a = (s / subCount) * Math.PI * 2 + rng() * 0.85;
    const dist = (layer === 'outer' ? 66 : 48) + rng() * 54;
    subClusters.push({
      x: cx + Math.cos(a) * dist,
      y: cy + Math.sin(a) * dist,
      r: 82 + rng() * 56,
    });
  }

  const baseCount =
    season === 'spring'
      ? layer === 'inner'
        ? 135
        : layer === 'mid'
          ? 168
          : 132
      : season === 'autumn'
        ? layer === 'inner'
          ? 122
          : layer === 'mid'
            ? 148
            : 112
        : layer === 'inner'
          ? 140
          : layer === 'mid'
            ? 166
            : 124;

  // Inner darker -> outer sunlit gradient with slight warm SSS edge lift on outer layer
  for (let i = 0; i < baseCount; i++) {
    const sc = subClusters[Math.floor(rng() * subClusters.length)];
    const r = Math.pow(rng(), layer === 'outer' ? 0.55 : 0.65) * sc.r;
    const ang = rng() * Math.PI * 2;
    const lx = sc.x + Math.cos(ang) * r;
    const ly = sc.y + Math.sin(ang) * r;
    const distFromCenter = Math.hypot(lx - cx, ly - cy);
    if (distFromCenter > size * 0.455) continue;

    // Slight radial gap near absolute core so 3D twigs peek through from 90° top-down
    if (layer !== 'inner' && distFromCenter < 22 && rng() > 0.35) continue;

    const rot = Math.atan2(ly - cx, lx - cy) + (rng() - 0.5) * 1.65;
    const radialNorm = distFromCenter / (size * 0.44);
    const coreDark =
      layer === 'inner'
        ? THREE.MathUtils.clamp(0.62 + radialNorm * 0.28, 0.58, 0.92)
        : layer === 'mid'
          ? THREE.MathUtils.clamp(0.76 + radialNorm * 0.30, 0.72, 1.08)
          : THREE.MathUtils.clamp(0.92 + radialNorm * 0.22, 0.88, 1.16);

    const baseHex = pal[Math.floor(rng() * pal.length)];
    const col = new THREE.Color(baseHex).multiplyScalar(coreDark);
    if (layer === 'outer' && radialNorm > 0.55) {
      // Subtle warm sunlit SSS rim shift
      col.lerp(new THREE.Color(season === 'spring' ? 0xfff5e8 : 0xf2de88), 0.14);
    }

    ctx.save();
    ctx.translate(lx, ly);
    ctx.rotate(rot);

    const blossomChance = season === 'spring' ? (layer === 'inner' ? 0.62 : 0.78) : 0;
    if (season === 'spring' && rng() < blossomChance) {
      // Delicate 5-petal notched cherry blossom
      const pr = (layer === 'outer' ? 11 : 9.5) + rng() * 9.5;
      ctx.fillStyle = `#${col.getHexString()}`;
      for (let p = 0; p < 5; p++) {
        const pa = (p / 5) * Math.PI * 2;
        ctx.beginPath();
        ctx.ellipse(
          Math.cos(pa) * pr * 0.68,
          Math.sin(pa) * pr * 0.68,
          pr * 0.56,
          pr * 0.40,
          pa,
          0,
          Math.PI * 2,
        );
        ctx.fill();
      }
      ctx.fillStyle = '#cf6c88';
      ctx.beginPath();
      ctx.arc(0, 0, pr * 0.20, 0, Math.PI * 2);
      ctx.fill();
      // Tiny pale stamens
      ctx.fillStyle = '#f8e6b4';
      for (let st = 0; st < 4; st++) {
        const sa = st * Math.PI * 0.5 + 0.3;
        ctx.fillRect(Math.cos(sa) * pr * 0.22 - 1, Math.sin(sa) * pr * 0.22 - 1, 2, 2);
      }
    } else if (season === 'autumn' && rng() > 0.55) {
      // Subtle lobed maple-like silhouette for authentic Japanese autumn depth
      const ml = 18 + rng() * 19;
      ctx.fillStyle = `#${col.getHexString()}`;
      ctx.beginPath();
      ctx.moveTo(-ml * 0.35, 0);
      ctx.lineTo(-ml * 0.1, -ml * 0.42);
      ctx.lineTo(ml * 0.12, -ml * 0.22);
      ctx.lineTo(ml * 0.28, -ml * 0.58);
      ctx.lineTo(ml * 0.42, -ml * 0.14);
      ctx.lineTo(ml * 0.85, 0);
      ctx.lineTo(ml * 0.42, ml * 0.14);
      ctx.lineTo(ml * 0.28, ml * 0.58);
      ctx.lineTo(ml * 0.12, ml * 0.22);
      ctx.lineTo(-ml * 0.1, ml * 0.42);
      ctx.closePath();
      ctx.fill();
    } else {
      // Pointed botanical leaf blade with central midrib + subtle lateral veins
      const lLen = (layer === 'outer' ? 21 : 19) + rng() * 20;
      const lWid = 9 + rng() * 8.5;
      ctx.fillStyle = `#${col.getHexString()}`;
      ctx.beginPath();
      ctx.moveTo(-lLen * 0.5, 0);
      ctx.quadraticCurveTo(0, -lWid, lLen * 0.52, 0);
      ctx.quadraticCurveTo(0, lWid, -lLen * 0.5, 0);
      ctx.closePath();
      ctx.fill();

      // Sunlit leaf margin sheen on outer layer
      if (layer === 'outer') {
        ctx.strokeStyle = 'rgba(255,248,210,0.22)';
        ctx.lineWidth = 1.1;
        ctx.stroke();
      }

      // Midrib + tiny angled veins
      ctx.strokeStyle = layer === 'inner' ? 'rgba(255,255,255,0.08)' : 'rgba(255,255,235,0.18)';
      ctx.lineWidth = 1.0;
      ctx.beginPath();
      ctx.moveTo(-lLen * 0.42, 0);
      ctx.lineTo(lLen * 0.42, 0);
      ctx.moveTo(-lLen * 0.08, 0);
      ctx.lineTo(lLen * 0.06, -lWid * 0.55);
      ctx.moveTo(-lLen * 0.08, 0);
      ctx.lineTo(lLen * 0.06, lWid * 0.55);
      ctx.stroke();
    }
    ctx.restore();
  }

  // Soft snow dusting adhering to upper crests on mid & outer layers when snowAmount > 0.12
  if (snowAmount > 0.12 && layer !== 'inner') {
    const sCount = Math.round(snowAmount * (layer === 'outer' ? 84 : 42));
    for (let s = 0; s < sCount; s++) {
      const sc = subClusters[Math.floor(rng() * subClusters.length)];
      const r = Math.pow(rng(), 0.7) * sc.r * 0.92;
      const ang = rng() * Math.PI * 2;
      const sx = sc.x + Math.cos(ang) * r;
      const sy = sc.y + Math.sin(ang) * r;
      const sr = 10 + rng() * (22 * snowAmount);
      const sg = ctx.createRadialGradient(sx, sy, 1, sx, sy, sr);
      sg.addColorStop(0, `rgba(240,245,252,${Math.min(0.92, snowAmount * 0.94)})`);
      sg.addColorStop(1, 'rgba(240,245,252,0)');
      ctx.fillStyle = sg;
      ctx.beginPath();
      ctx.arc(sx, sy, sr, 0, Math.PI * 2);
      ctx.fill();
    }
  }

  return configureTexture(c, true, anisotropy, 1, 1, THREE.ClampToEdgeWrapping);
}

/** 512x512 fine winter bare twig spray alpha card with buds & upper-edge frost/snow ridges */
export function buildWinterBranchTexture(
  snowAmount: number,
  anisotropy: number,
  seed = 71042,
): THREE.CanvasTexture {
  const size = 512;
  const rng = mulberry32(seed);
  const [c, ctx] = makeCanvas(size, size);
  ctx.clearRect(0, 0, size, size);
  ctx.lineCap = 'round';

  const drawBranch = (x: number, y: number, len: number, angle: number, width: number, depth: number) => {
    if (depth <= 0 || len < 9) return;
    const mx = x + Math.cos(angle + (rng() - 0.5) * 0.16) * len * 0.55;
    const my = y + Math.sin(angle + (rng() - 0.5) * 0.16) * len * 0.55;
    const x2 = x + Math.cos(angle) * len;
    const y2 = y + Math.sin(angle) * len;
    ctx.strokeStyle = depth >= 3 ? '#3b2e25' : depth === 2 ? '#4d4035' : '#615347';
    ctx.lineWidth = width;
    ctx.beginPath();
    ctx.moveTo(x, y);
    ctx.quadraticCurveTo(mx, my, x2, y2);
    ctx.stroke();

    // Subtle upper-edge snow ridge clinging to dormant winter twigs
    if (snowAmount > 0.10 && depth <= 3) {
      ctx.strokeStyle = `rgba(238,244,252,${Math.min(0.92, snowAmount * 0.96)})`;
      ctx.lineWidth = Math.max(1.4, width * 0.72);
      ctx.beginPath();
      ctx.moveTo(x, y - 1.6);
      ctx.quadraticCurveTo(mx, my - 1.6, x2, y2 - 1.6);
      ctx.stroke();
    }

    // Tiny dried buds near outer forks
    if (depth === 1 && rng() > 0.45) {
      ctx.fillStyle = snowAmount > 0.25 ? '#dde6f0' : '#4a3a30';
      ctx.beginPath();
      ctx.arc(x2, y2, 2.2 + rng() * 1.4, 0, Math.PI * 2);
      ctx.fill();
    }

    const forks = depth > 2 ? 2 : 2 + (rng() > 0.48 ? 1 : 0);
    for (let i = 0; i < forks; i++) {
      const spread = (i - (forks - 1) * 0.5) * (0.46 + rng() * 0.28) + (rng() - 0.5) * 0.22;
      drawBranch(x2, y2, len * (0.64 + rng() * 0.17), angle + spread, width * 0.65, depth - 1);
    }
  };

  const mainSpokes = 6 + (seed % 2);
  for (let b = 0; b < mainSpokes; b++) {
    const baseAngle = (b / mainSpokes) * Math.PI * 2 + (rng() - 0.5) * 0.35;
    drawBranch(size * 0.5, size * 0.5, 62 + rng() * 24, baseAngle, 6.2, 4);
  }

  return configureTexture(c, true, anisotropy, 1, 1, THREE.ClampToEdgeWrapping);
}

/** 512x512 granular bark-chip mulch & tree-pit soil with seasonal petals / fallen leaves / snow rim */
export function buildTreePitSoilTexture(
  season: SeasonMode,
  snowAmount: number,
  wetness: number,
  anisotropy: number,
): THREE.CanvasTexture {
  const size = 512;
  const cx = size * 0.5;
  const cy = size * 0.5;
  const rng = mulberry32(94821);
  const [c, ctx] = makeCanvas(size, size);

  const wetDark = THREE.MathUtils.lerp(1.0, 0.56, wetness);
  const baseR = Math.round(62 * wetDark);
  const baseG = Math.round(48 * wetDark);
  const baseB = Math.round(35 * wetDark);
  ctx.fillStyle = `rgb(${baseR},${baseG},${baseB})`;
  ctx.fillRect(0, 0, size, size);

  // Dark soil granules & bark mulch chips
  for (let i = 0; i < 1400; i++) {
    const x = rng() * size;
    const y = rng() * size;
    const chip = rng() > 0.72;
    const lum = 0.65 + rng() * 0.7;
    if (chip) {
      ctx.save();
      ctx.translate(x, y);
      ctx.rotate(rng() * Math.PI);
      ctx.fillStyle = `rgb(${Math.round(baseR * lum * 1.2)},${Math.round(baseG * lum * 1.1)},${Math.round(baseB * lum * 0.95)})`;
      ctx.fillRect(-5, -2, 8 + rng() * 9, 2.5 + rng() * 3.5);
      ctx.restore();
    } else {
      ctx.fillStyle = `rgba(${Math.round(baseR * lum)},${Math.round(baseG * lum)},${Math.round(baseB * lum)},0.85)`;
      ctx.beginPath();
      ctx.arc(x, y, 1.5 + rng() * 4.5, 0, Math.PI * 2);
      ctx.fill();
    }
  }

  // Root-zone ambient occlusion around center trunk base
  const rootAO = ctx.createRadialGradient(cx, cy, 12, cx, cy, size * 0.36);
  rootAO.addColorStop(0, 'rgba(10,8,6,0.58)');
  rootAO.addColorStop(1, 'rgba(10,8,6,0)');
  ctx.fillStyle = rootAO;
  ctx.fillRect(0, 0, size, size);

  // Subtle rim shadow inside concrete curb frame
  const edgeAO = ctx.createRadialGradient(cx, cy, size * 0.32, cx, cy, size * 0.62);
  edgeAO.addColorStop(0, 'rgba(10,8,6,0)');
  edgeAO.addColorStop(1, 'rgba(8,6,4,0.48)');
  ctx.fillStyle = edgeAO;
  ctx.fillRect(0, 0, size, size);

  // Seasonal fallen debris (spring sakura petals / autumn fallen leaves)
  if (season === 'spring' && snowAmount < 0.45) {
    for (let p = 0; p < 160; p++) {
      const px = rng() * size;
      const py = rng() * size;
      ctx.save();
      ctx.translate(px, py);
      ctx.rotate(rng() * Math.PI * 2);
      ctx.fillStyle = rng() > 0.35 ? 'rgba(246,204,218,0.86)' : 'rgba(255,232,240,0.82)';
      ctx.beginPath();
      ctx.ellipse(0, 0, 3.2 + rng() * 2.5, 1.8 + rng() * 1.4, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    }
  } else if (season === 'autumn' && snowAmount < 0.45) {
    const autCols = ['#9e351c', '#c85922', '#df8e26', '#d8ae32', '#6b2919'];
    for (let p = 0; p < 145; p++) {
      const px = rng() * size;
      const py = rng() * size;
      ctx.save();
      ctx.translate(px, py);
      ctx.rotate(rng() * Math.PI * 2);
      ctx.fillStyle = autCols[Math.floor(rng() * autCols.length)];
      ctx.beginPath();
      ctx.moveTo(-6, 0);
      ctx.quadraticCurveTo(0, -4, 7, 0);
      ctx.quadraticCurveTo(0, 4, -6, 0);
      ctx.fill();
      ctx.restore();
    }
  }

  // Snow accumulation rim & drifts across soil surface
  if (snowAmount > 0.08) {
    const snAlpha = Math.min(0.95, snowAmount * 1.05);
    const drifts = Math.round(snowAmount * 52);
    for (let s = 0; s < drifts; s++) {
      const sx = rng() * size;
      const sy = rng() * size;
      const edgeBias = Math.max(Math.abs(sx - cx), Math.abs(sy - cy)) / (size * 0.5);
      if (snowAmount < 0.5 && edgeBias < 0.35 && rng() > 0.25) continue;
      const sr = 24 + rng() * (64 * snowAmount);
      const sg = ctx.createRadialGradient(sx, sy, 2, sx, sy, sr);
      sg.addColorStop(0, `rgba(232,239,248,${snAlpha * (0.65 + rng() * 0.35)})`);
      sg.addColorStop(1, 'rgba(232,239,248,0)');
      ctx.fillStyle = sg;
      ctx.beginPath();
      ctx.arc(sx, sy, sr, 0, Math.PI * 2);
      ctx.fill();
    }
  }

  return configureTexture(c, true, anisotropy, 1, 1, THREE.ClampToEdgeWrapping);
}

/** 512x512 soft mottled dappled canopy shadow decal matching seasonal foliage density */
export function buildTreeDappledShadowTexture(
  season: SeasonMode,
  anisotropy: number,
): THREE.CanvasTexture {
  const size = 512;
  const cx = size * 0.5;
  const cy = size * 0.5;
  const rng = mulberry32(season === 'winter' ? 5011 : season === 'spring' ? 5022 : season === 'autumn' ? 5033 : 5044);
  const [c, ctx] = makeCanvas(size, size);
  ctx.clearRect(0, 0, size, size);

  if (season === 'winter') {
    // Delicate web of bare branch shadows on sidewalk
    const drawRay = (x: number, y: number, len: number, ang: number, w: number, depth: number) => {
      if (depth <= 0 || len < 14) return;
      const x2 = x + Math.cos(ang) * len;
      const y2 = y + Math.sin(ang) * len;
      ctx.strokeStyle = `rgba(6,8,12,${0.26 - (4 - depth) * 0.04})`;
      ctx.lineWidth = w;
      ctx.lineCap = 'round';
      ctx.beginPath();
      ctx.moveTo(x, y);
      ctx.lineTo(x2, y2);
      ctx.stroke();
      drawRay(x2, y2, len * 0.68, ang - 0.34 - rng() * 0.2, w * 0.65, depth - 1);
      drawRay(x2, y2, len * 0.68, ang + 0.34 + rng() * 0.2, w * 0.65, depth - 1);
    };
    for (let i = 0; i < 6; i++) {
      drawRay(cx, cy, 86 + rng() * 26, (i / 6) * Math.PI * 2 + (rng() - 0.5) * 0.3, 10, 4);
    }
    const baseG = ctx.createRadialGradient(cx, cy, 10, cx, cy, size * 0.44);
    baseG.addColorStop(0, 'rgba(6,8,12,0.38)');
    baseG.addColorStop(1, 'rgba(6,8,12,0)');
    ctx.fillStyle = baseG;
    ctx.beginPath();
    ctx.arc(cx, cy, size * 0.44, 0, Math.PI * 2);
    ctx.fill();
  } else {
    // Layered soft canopy shadow lobes
    const baseOpacity = season === 'summer' ? 0.52 : season === 'spring' ? 0.38 : 0.42;
    const baseG = ctx.createRadialGradient(cx, cy, 12, cx, cy, size * 0.46);
    baseG.addColorStop(0, `rgba(4,7,10,${baseOpacity})`);
    baseG.addColorStop(0.58, `rgba(4,7,10,${baseOpacity * 0.72})`);
    baseG.addColorStop(1, 'rgba(4,7,10,0)');
    ctx.fillStyle = baseG;
    ctx.beginPath();
    ctx.arc(cx, cy, size * 0.46, 0, Math.PI * 2);
    ctx.fill();

    // Soft leaf-cluster outer scallops
    for (let i = 0; i < 28; i++) {
      const a = rng() * Math.PI * 2;
      const dist = 42 + rng() * 118;
      const sr = 28 + rng() * 44;
      const lg = ctx.createRadialGradient(
        cx + Math.cos(a) * dist,
        cy + Math.sin(a) * dist,
        2,
        cx + Math.cos(a) * dist,
        cy + Math.sin(a) * dist,
        sr,
      );
      lg.addColorStop(0, `rgba(4,7,10,${0.26 + rng() * 0.16})`);
      lg.addColorStop(1, 'rgba(4,7,10,0)');
      ctx.fillStyle = lg;
      ctx.beginPath();
      ctx.arc(cx + Math.cos(a) * dist, cy + Math.sin(a) * dist, sr, 0, Math.PI * 2);
      ctx.fill();
    }

    // Punch subtle sunlit dappled holes (木漏れ日) using destination-out
    ctx.save();
    ctx.globalCompositeOperation = 'destination-out';
    const holeCount = season === 'summer' ? 42 : season === 'spring' ? 64 : 56;
    for (let h = 0; h < holeCount; h++) {
      const a = rng() * Math.PI * 2;
      const dist = Math.pow(rng(), 0.7) * 185;
      const hr = 6 + rng() * (season === 'summer' ? 14 : 20);
      const hg = ctx.createRadialGradient(
        cx + Math.cos(a) * dist,
        cy + Math.sin(a) * dist,
        0,
        cx + Math.cos(a) * dist,
        cy + Math.sin(a) * dist,
        hr,
      );
      hg.addColorStop(0, 'rgba(0,0,0,0.62)');
      hg.addColorStop(1, 'rgba(0,0,0,0)');
      ctx.fillStyle = hg;
      ctx.beginPath();
      ctx.arc(cx + Math.cos(a) * dist, cy + Math.sin(a) * dist, hr, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.restore();
  }

  return configureTexture(c, true, anisotropy, 1, 1, THREE.ClampToEdgeWrapping);
}

/** 1024×512 botanical planter foliage & blossom alpha card with veined leaves, buds, fallen petals & snow veil */
export function buildPlanterFoliageCardTexture(
  palette: FlowerPalette,
  wetness: number,
  snowAmount: number,
  seed: number,
  anisotropy: number,
): THREE.CanvasTexture {
  const w = 1024;
  const h = 512;
  const rng = mulberry32(seed);
  const [c, ctx] = makeCanvas(w, h);
  ctx.clearRect(0, 0, w, h);

  const wetDark = THREE.MathUtils.lerp(1.0, 0.72, wetness * 0.65);
  const leafCols = ['#1f4022', '#2b552c', '#3b6a38', '#4d7c42', '#618f4b'];
  const flowerCols: Record<FlowerPalette, string[]> = {
    mixed: ['#d64560', '#e6a828', '#db74a8', '#f1f3f0', '#7e5cc4'],
    sakura: ['#f6c6d8', '#ed96b8', '#f7f2f5', '#df769f'],
    marigold: ['#e28a14', '#d45a16', '#ecc43c', '#f0a224'],
    lavender: ['#724bb4', '#9270cf', '#b098df', '#5d399c'],
    white: ['#f3f5f7', '#e5e9ee', '#d5dce3'],
  };
  const fPal = flowerCols[palette];

  // Deep interior under-canopy leaf layer for lush AO depth
  for (let i = 0; i < 210; i++) {
    const lx = 24 + rng() * (w - 48);
    const ly = h * 0.94 - rng() * (h * 0.72);
    const rot = -Math.PI * 0.5 + (rng() - 0.5) * 2.15;
    const heightShade = 0.64 + (1 - ly / h) * 0.48;
    const col = new THREE.Color(leafCols[Math.floor(rng() * leafCols.length)]).multiplyScalar(wetDark * heightShade);
    const lLen = 40 + rng() * 68;
    const lWid = 16 + rng() * 24;

    ctx.save();
    ctx.translate(lx, ly);
    ctx.rotate(rot);
    const lGrad = ctx.createLinearGradient(-lLen * 0.5, 0, lLen * 0.5, 0);
    lGrad.addColorStop(0, `#${col.clone().multiplyScalar(0.7).getHexString()}`);
    lGrad.addColorStop(0.55, `#${col.getHexString()}`);
    lGrad.addColorStop(1, `#${col.clone().multiplyScalar(1.18).getHexString()}`);
    ctx.fillStyle = lGrad;
    ctx.beginPath();
    ctx.moveTo(-lLen * 0.5, 0);
    ctx.quadraticCurveTo(0, -lWid, lLen * 0.5, 0);
    ctx.quadraticCurveTo(0, lWid, -lLen * 0.5, 0);
    ctx.closePath();
    ctx.fill();

    // Central leaf midrib vein
    ctx.strokeStyle = 'rgba(180,210,130,0.22)';
    ctx.lineWidth = 1.6;
    ctx.beginPath();
    ctx.moveTo(-lLen * 0.42, 0);
    ctx.lineTo(lLen * 0.4, 0);
    ctx.stroke();
    ctx.restore();
  }

  // Slender stems, overlapping multi-petal blossoms & closed buds
  if (snowAmount < 0.78) {
    for (let f = 0; f < 46; f++) {
      const fx = 42 + rng() * (w - 84);
      const fy = h * 0.16 + rng() * (h * 0.56);
      ctx.strokeStyle = '#2d532a';
      ctx.lineWidth = 3.8;
      ctx.beginPath();
      ctx.moveTo(fx + (rng() - 0.5) * 26, h * 0.96);
      ctx.quadraticCurveTo(fx + (rng() - 0.5) * 18, (fy + h) * 0.5, fx, fy);
      ctx.stroke();

      const fc = new THREE.Color(fPal[Math.floor(rng() * fPal.length)]).multiplyScalar(wetDark);
      const fcInner = fc.clone().multiplyScalar(0.72);
      const pr = 16 + rng() * 17;
      const petals = rng() > 0.35 ? 5 : 6;
      const isBud = rng() < 0.18;

      ctx.save();
      ctx.translate(fx, fy);
      ctx.rotate(rng() * Math.PI * 2);

      if (isBud) {
        ctx.fillStyle = `#${fc.getHexString()}`;
        ctx.beginPath();
        ctx.ellipse(0, 0, pr * 0.42, pr * 0.62, 0, 0, Math.PI * 2);
        ctx.fill();
      } else {
        // Subtle shadow disc underneath blossom for crisp petal separation
        ctx.fillStyle = 'rgba(14,24,12,0.34)';
        ctx.beginPath();
        ctx.arc(0, 3, pr * 1.05, 0, Math.PI * 2);
        ctx.fill();

        // Outer petals
        for (let p = 0; p < petals; p++) {
          const pa = (p / petals) * Math.PI * 2;
          const pg = ctx.createRadialGradient(
            Math.cos(pa) * pr * 0.35,
            Math.sin(pa) * pr * 0.35,
            2,
            Math.cos(pa) * pr * 0.65,
            Math.sin(pa) * pr * 0.65,
            pr * 0.65,
          );
          pg.addColorStop(0, `#${fcInner.getHexString()}`);
          pg.addColorStop(1, `#${fc.getHexString()}`);
          ctx.fillStyle = pg;
          ctx.beginPath();
          ctx.ellipse(Math.cos(pa) * pr * 0.62, Math.sin(pa) * pr * 0.62, pr * 0.56, pr * 0.42, pa, 0, Math.PI * 2);
          ctx.fill();
        }
        // Inner offset petal ring
        ctx.fillStyle = `#${fc.clone().multiplyScalar(1.08).getHexString()}`;
        for (let p = 0; p < petals; p++) {
          const pa = ((p + 0.5) / petals) * Math.PI * 2;
          ctx.beginPath();
          ctx.ellipse(Math.cos(pa) * pr * 0.34, Math.sin(pa) * pr * 0.34, pr * 0.32, pr * 0.24, pa, 0, Math.PI * 2);
          ctx.fill();
        }
        // Stamen dot cluster
        ctx.fillStyle = '#e5b838';
        ctx.beginPath();
        ctx.arc(0, 0, pr * 0.24, 0, Math.PI * 2);
        ctx.fill();
        ctx.fillStyle = '#9c6818';
        ctx.beginPath();
        ctx.arc(0, 0, pr * 0.11, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.restore();
    }
  }

  // Scattered fallen petals near lower edge
  if (snowAmount < 0.55) {
    for (let fp = 0; fp < 26; fp++) {
      const px = 40 + rng() * (w - 80);
      const py = h * 0.78 + rng() * (h * 0.18);
      const pc = new THREE.Color(fPal[Math.floor(rng() * fPal.length)]).multiplyScalar(wetDark * 0.9);
      ctx.save();
      ctx.translate(px, py);
      ctx.rotate(rng() * Math.PI);
      ctx.fillStyle = `#${pc.getHexString()}`;
      ctx.beginPath();
      ctx.ellipse(0, 0, 8 + rng() * 6, 4 + rng() * 3, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    }
  }

  // Natural snow veil along upper edge when snowy
  if (snowAmount > 0.14) {
    for (let s = 0; s < Math.round(snowAmount * 56); s++) {
      const sx = 32 + rng() * (w - 64);
      const sy = h * 0.1 + rng() * (h * 0.44);
      const sr = 28 + rng() * (56 * snowAmount);
      const sg = ctx.createRadialGradient(sx, sy, 4, sx, sy, sr);
      sg.addColorStop(0, `rgba(232,240,248,${Math.min(0.9, snowAmount * 0.92)})`);
      sg.addColorStop(1, 'rgba(232,240,248,0)');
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
 * with subtle orange-peel grain, UV fade mottling, micro-scratches, bolt shadows, and rain streaks.
 */
export function buildDieCastMetalTexture(
  baseHex: number,
  seed: number,
  anisotropy: number,
): { map: THREE.CanvasTexture; roughnessMap: THREE.CanvasTexture; dispose: () => void } {
  const size = 512;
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

  // Subtle UV oxidation / sun-fade blotches
  for (let i = 0; i < 30; i++) {
    const x = rng() * size;
    const y = rng() * size;
    const rad = 32 + rng() * 92;
    const g = aCtx.createRadialGradient(x, y, 4, x, y, rad);
    g.addColorStop(0, rng() > 0.45 ? 'rgba(185,192,200,0.08)' : 'rgba(12,14,18,0.12)');
    g.addColorStop(1, 'rgba(0,0,0,0)');
    aCtx.fillStyle = g;
    aCtx.beginPath();
    aCtx.arc(x, y, rad, 0, Math.PI * 2);
    aCtx.fill();
  }

  // Powder-coat orange-peel mottling
  for (let i = 0; i < 7500; i++) {
    const d = Math.floor((rng() - 0.5) * 26);
    const rr = Math.min(255, Math.max(0, br + d));
    const gg = Math.min(255, Math.max(0, bg + d));
    const bbv = Math.min(255, Math.max(0, bb + d));
    aCtx.fillStyle = `rgba(${rr},${gg},${bbv},0.4)`;
    aCtx.fillRect(rng() * size, rng() * size, 3 + rng() * 4, 3 + rng() * 4);

    const rv = Math.min(228, Math.max(66, 126 + Math.floor((rng() - 0.5) * 64)));
    rCtx.fillStyle = `rgb(${rv},${rv},${rv})`;
    rCtx.fillRect(rng() * size, rng() * size, 4, 4);
  }

  // Fine machining / wear micro-scratches
  aCtx.lineCap = 'round';
  for (let s = 0; s < 160; s++) {
    const x = rng() * size;
    const y = rng() * size;
    const len = 14 + rng() * 68;
    const ang = (rng() - 0.5) * 0.65;
    aCtx.strokeStyle = rng() > 0.45 ? 'rgba(225,232,238,0.12)' : 'rgba(8,10,12,0.18)';
    aCtx.lineWidth = 0.8 + rng() * 1.1;
    aCtx.beginPath();
    aCtx.moveTo(x, y);
    aCtx.lineTo(x + Math.cos(ang) * len, y + Math.sin(ang) * len);
    aCtx.stroke();
  }

  // Subtle vertical rain grime streaks
  for (let k = 0; k < 34; k++) {
    const kx = rng() * size;
    const kw = 3 + rng() * 11;
    const kh = 90 + rng() * 290;
    const gr = aCtx.createLinearGradient(kx, 0, kx, kh);
    gr.addColorStop(0, 'rgba(14,16,18,0.22)');
    gr.addColorStop(1, 'rgba(14,16,18,0)');
    aCtx.fillStyle = gr;
    aCtx.fillRect(kx, 0, kw, kh);
    rCtx.fillStyle = 'rgba(198,198,198,0.22)';
    rCtx.fillRect(kx, 0, kw, kh * 0.7);
  }

  // Faint panel seam & recessed corner bolt shadows
  aCtx.strokeStyle = 'rgba(6,8,10,0.34)';
  aCtx.lineWidth = 2;
  aCtx.strokeRect(18, 18, size - 36, size - 36);
  for (const [bx, by] of [
    [34, 34],
    [size - 34, 34],
    [34, size - 34],
    [size - 34, size - 34],
  ]) {
    aCtx.fillStyle = 'rgba(0,0,0,0.48)';
    aCtx.beginPath();
    aCtx.arc(bx, by, 7, 0, Math.PI * 2);
    aCtx.fill();
    aCtx.fillStyle = 'rgba(140,148,156,0.42)';
    aCtx.beginPath();
    aCtx.arc(bx - 1, by - 1, 3.8, 0, Math.PI * 2);
    aCtx.fill();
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

/** Galvanized zinc steel texture for signal & streetlight poles, crossarms, and cabinet roof caps */
export function buildGalvanizedMetalTexture(
  anisotropy: number,
): {
  map: THREE.CanvasTexture;
  roughnessMap: THREE.CanvasTexture;
  normalMap: THREE.CanvasTexture;
  dispose: () => void;
} {
  const size = 512;
  const rng = mulberry32(90211);
  const [aC, aCtx] = makeCanvas(size, size);
  const [rC, rCtx] = makeCanvas(size, size);
  const [hC, hCtx] = makeCanvas(size, size);

  aCtx.fillStyle = '#8b9298';
  aCtx.fillRect(0, 0, size, size);
  rCtx.fillStyle = '#787878';
  rCtx.fillRect(0, 0, size, size);
  hCtx.fillStyle = '#808080';
  hCtx.fillRect(0, 0, size, size);

  // Zinc spangle facets
  for (let i = 0; i < 1200; i++) {
    const x = rng() * size;
    const y = rng() * size;
    const rad = 7 + rng() * 24;
    const lum = 112 + Math.floor(rng() * 58);
    aCtx.fillStyle = `rgba(${lum},${lum + 2},${lum + 4},0.26)`;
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

    const rv = 72 + Math.floor(rng() * 98);
    rCtx.fillStyle = `rgba(${rv},${rv},${rv},0.35)`;
    rCtx.fillRect(x - rad * 0.5, y - rad * 0.5, rad, rad);

    const hv = 112 + Math.floor(rng() * 34);
    hCtx.fillStyle = `rgba(${hv},${hv},${hv},0.25)`;
    hCtx.fillRect(x - rad * 0.45, y - rad * 0.45, rad * 0.9, rad * 0.9);
  }

  // Fine handling & weathering micro-scratches
  for (let i = 0; i < 180; i++) {
    const x1 = rng() * size;
    const y1 = rng() * size;
    const ang = (rng() - 0.5) * 0.7 + (rng() < 0.5 ? 0 : Math.PI * 0.5);
    const len = 10 + rng() * 44;
    const dark = rng() < 0.45;
    aCtx.strokeStyle = dark ? 'rgba(54,58,64,0.22)' : 'rgba(182,190,198,0.2)';
    aCtx.lineWidth = 0.7 + rng() * 0.9;
    aCtx.beginPath();
    aCtx.moveTo(x1, y1);
    aCtx.lineTo(x1 + Math.cos(ang) * len, y1 + Math.sin(ang) * len);
    aCtx.stroke();

    hCtx.strokeStyle = dark ? 'rgba(84,84,84,0.35)' : 'rgba(164,164,164,0.25)';
    hCtx.lineWidth = 0.8;
    hCtx.beginPath();
    hCtx.moveTo(x1, y1);
    hCtx.lineTo(x1 + Math.cos(ang) * len, y1 + Math.sin(ang) * len);
    hCtx.stroke();
  }

  // Vertical rain-streak grime & rust drips from collars / welds
  for (let s = 0; s < 56; s++) {
    const sx = rng() * size;
    const isRust = rng() < 0.34;
    const sh = size * (0.28 + rng() * 0.56);
    const sw = isRust ? 2.5 + rng() * 5.5 : 3 + rng() * 9;
    const gr = aCtx.createLinearGradient(sx, 0, sx, sh);
    gr.addColorStop(0, isRust ? 'rgba(112,62,32,0.36)' : 'rgba(46,50,56,0.26)');
    gr.addColorStop(0.55, isRust ? 'rgba(98,58,34,0.16)' : 'rgba(46,50,56,0.10)');
    gr.addColorStop(1, 'rgba(46,50,56,0)');
    aCtx.fillStyle = gr;
    aCtx.fillRect(sx, 0, sw, sh);

    const rgr = rCtx.createLinearGradient(sx, 0, sx, sh);
    rgr.addColorStop(0, 'rgba(218,218,218,0.45)');
    rgr.addColorStop(1, 'rgba(180,180,180,0)');
    rCtx.fillStyle = rgr;
    rCtx.fillRect(sx, 0, sw, sh);
  }

  // Subtle seam ring band near top & bottom mud splash grime
  const bottomGrime = aCtx.createLinearGradient(0, size * 0.72, 0, size);
  bottomGrime.addColorStop(0, 'rgba(54,48,40,0)');
  bottomGrime.addColorStop(0.65, 'rgba(64,56,44,0.28)');
  bottomGrime.addColorStop(1, 'rgba(48,40,30,0.46)');
  aCtx.fillStyle = bottomGrime;
  aCtx.fillRect(0, size * 0.72, size, size * 0.28);

  const bottomRough = rCtx.createLinearGradient(0, size * 0.72, 0, size);
  bottomRough.addColorStop(0, 'rgba(235,235,235,0)');
  bottomRough.addColorStop(1, 'rgba(242,242,242,0.7)');
  rCtx.fillStyle = bottomRough;
  rCtx.fillRect(0, size * 0.72, size, size * 0.28);

  for (let i = 0; i < 95; i++) {
    const x = rng() * size;
    const y = size * (0.76 + rng() * 0.24);
    const rr = 1.2 + rng() * 3.8;
    aCtx.fillStyle = `rgba(68,58,44,${0.18 + rng() * 0.24})`;
    aCtx.beginPath();
    aCtx.arc(x, y, rr, 0, Math.PI * 2);
    aCtx.fill();
  }

  const hData = hCtx.getImageData(0, 0, size, size).data;
  const [normalCanvas, nCtx] = makeCanvas(size, size);
  const nImg = nCtx.createImageData(size, size);
  const nd = nImg.data;
  const sH = (x: number, y: number) =>
    hData[((((y % size) + size) % size) * size + (((x % size) + size) % size)) * 4] / 255;
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const dx = (sH(x - 1, y) - sH(x + 1, y)) * 1.55;
      const dy = (sH(x, y - 1) - sH(x, y + 1)) * 1.55;
      const inv = 1 / Math.sqrt(dx * dx + dy * dy + 1);
      const idx = (y * size + x) * 4;
      nd[idx] = Math.round((dx * inv * 0.5 + 0.5) * 255);
      nd[idx + 1] = Math.round((dy * inv * 0.5 + 0.5) * 255);
      nd[idx + 2] = Math.round((inv * 0.5 + 0.5) * 255);
      nd[idx + 3] = 255;
    }
  }
  nCtx.putImageData(nImg, 0, 0);
  const map = configureTexture(aC, true, anisotropy, 1, 1, THREE.RepeatWrapping);
  const roughnessMap = configureTexture(rC, false, anisotropy, 1, 1, THREE.RepeatWrapping);
  const normalMap = configureTexture(normalCanvas, false, anisotropy, 1, 1, THREE.RepeatWrapping);
  return {
    map,
    roughnessMap,
    normalMap,
    dispose: () => {
      map.dispose();
      roughnessMap.dispose();
      normalMap.dispose();
    },
  };
}

/** Multi-cell parabolic reflector & warm LED optical array texture for photorealistic streetlights */
export function buildStreetLampOpticTexture(
  anisotropy: number,
): {
  map: THREE.CanvasTexture;
  emissiveMap: THREE.CanvasTexture;
  roughnessMap: THREE.CanvasTexture;
  dispose: () => void;
} {
  const w = 256;
  const h = 512;
  const [aC, aCtx] = makeCanvas(w, h);
  const [eC, eCtx] = makeCanvas(w, h);
  const [rC, rCtx] = makeCanvas(w, h);

  // Dark anodized aluminum housing bezel inside optical chamber
  aCtx.fillStyle = '#14181e';
  aCtx.fillRect(0, 0, w, h);
  eCtx.fillStyle = '#000000';
  eCtx.fillRect(0, 0, w, h);
  rCtx.fillStyle = '#626262';
  rCtx.fillRect(0, 0, w, h);

  const cols = 3;
  const rows = 5;
  const padX = 16;
  const padY = 20;
  const gapX = 10;
  const gapY = 12;
  const cellW = (w - padX * 2 - gapX * (cols - 1)) / cols;
  const cellH = (h - padY * 2 - gapY * (rows - 1)) / rows;

  for (let ry = 0; ry < rows; ry++) {
    for (let cx = 0; cx < cols; cx++) {
      const x = padX + cx * (cellW + gapX);
      const y = padY + ry * (cellH + gapY);
      const midX = x + cellW * 0.5;
      const midY = y + cellH * 0.5;
      const rad = Math.min(cellW, cellH) * 0.54;

      // Reflective silver parabolic cup (visible dark-silver when OFF)
      const cupGrad = aCtx.createRadialGradient(midX, midY, rad * 0.1, midX, midY, rad);
      cupGrad.addColorStop(0, '#a6aeb8');
      cupGrad.addColorStop(0.55, '#59616c');
      cupGrad.addColorStop(0.9, '#232830');
      cupGrad.addColorStop(1, '#101419');
      aCtx.fillStyle = cupGrad;
      aCtx.fillRect(x, y, cellW, cellH);

      // Subtle concentric lens ring lines
      aCtx.strokeStyle = 'rgba(18,22,28,0.42)';
      aCtx.lineWidth = 1.5;
      for (const f of [0.35, 0.58, 0.78]) {
        aCtx.beginPath();
        aCtx.arc(midX, midY, rad * f, 0, Math.PI * 2);
        aCtx.stroke();
      }

      // Warm amber-white LED emitter die inside each cup
      const ledGrad = eCtx.createRadialGradient(midX, midY, rad * 0.08, midX, midY, rad * 0.96);
      ledGrad.addColorStop(0, '#fff7e0');
      ledGrad.addColorStop(0.32, '#ffe0a2');
      ledGrad.addColorStop(0.7, '#d89d4e');
      ledGrad.addColorStop(1, '#120a03');
      eCtx.fillStyle = ledGrad;
      eCtx.fillRect(x, y, cellW, cellH);

      // Center phosphor die highlight
      aCtx.fillStyle = '#c8aa6a';
      aCtx.fillRect(midX - 5, midY - 5, 10, 10);

      // Smooth glossy reflector inside cup
      const rrGrad = rCtx.createRadialGradient(midX, midY, 2, midX, midY, rad);
      rrGrad.addColorStop(0, '#222222');
      rrGrad.addColorStop(0.85, '#3b3b3b');
      rrGrad.addColorStop(1, '#8c8c8c');
      rCtx.fillStyle = rrGrad;
      rCtx.fillRect(x, y, cellW, cellH);
    }
  }

  // Rubber perimeter weather gasket border
  aCtx.strokeStyle = '#090b0f';
  aCtx.lineWidth = 12;
  aCtx.strokeRect(6, 6, w - 12, h - 12);

  const map = configureTexture(aC, true, anisotropy, 1, 1, THREE.ClampToEdgeWrapping);
  const emissiveMap = configureTexture(eC, true, anisotropy, 1, 1, THREE.ClampToEdgeWrapping);
  const roughnessMap = configureTexture(rC, false, anisotropy, 1, 1, THREE.ClampToEdgeWrapping);
  return {
    map,
    emissiveMap,
    roughnessMap,
    dispose: () => {
      map.dispose();
      emissiveMap.dispose();
      roughnessMap.dispose();
    },
  };
}

/** Dedicated weathered W-beam guardrail texture with splice seams, bolt heads, mud splash & vertical rust streaks */
export function buildGuardrailTexture(
  colorStyle: GuardrailColor,
  wetness: number,
  anisotropy: number,
): {
  map: THREE.CanvasTexture;
  roughnessMap: THREE.CanvasTexture;
  normalMap: THREE.CanvasTexture;
  dispose: () => void;
} {
  const w = 512;
  const h = 256;
  const rng = mulberry32(44191 + colorStyle.length * 73);
  const [aC, aCtx] = makeCanvas(w, h);
  const [hC, hCtx] = makeCanvas(w, h);
  const [rC, rCtx] = makeCanvas(w, h);

  const wetMul = THREE.MathUtils.lerp(1.0, 0.68, THREE.MathUtils.clamp(wetness, 0, 1));
  const palette: Record<GuardrailColor, [number, number, number]> = {
    white: [194, 197, 200],
    brown: [98, 76, 60],
    dark: [62, 68, 76],
    galvanized: [154, 162, 169],
  };
  const base = palette[colorStyle];
  const br = Math.round(base[0] * wetMul);
  const bg = Math.round(base[1] * wetMul);
  const bb = Math.round(base[2] * wetMul);

  aCtx.fillStyle = `rgb(${br},${bg},${bb})`;
  aCtx.fillRect(0, 0, w, h);
  hCtx.fillStyle = '#808080';
  hCtx.fillRect(0, 0, w, h);
  const baseR = colorStyle === 'galvanized' ? 112 : 162;
  rCtx.fillStyle = `rgb(${baseR},${baseR},${baseR})`;
  rCtx.fillRect(0, 0, w, h);

  // Subtle mottling & oxidation patches
  for (let i = 0; i < 650; i++) {
    const x = rng() * w;
    const y = rng() * h;
    const d = (rng() - 0.5) * 30;
    aCtx.fillStyle = `rgba(${Math.round(THREE.MathUtils.clamp(br + d, 20, 228))},${Math.round(THREE.MathUtils.clamp(bg + d, 20, 228))},${Math.round(THREE.MathUtils.clamp(bb + d, 20, 228))},0.3)`;
    aCtx.fillRect(x, y, 4 + rng() * 14, 4 + rng() * 12);
    const rv = THREE.MathUtils.clamp(baseR + Math.floor((rng() - 0.5) * 66), 60, 238);
    rCtx.fillStyle = `rgba(${rv},${rv},${rv},0.32)`;
    rCtx.fillRect(x, y, 6, 6);
  }

  // W-beam corrugation shading hint (top/bottom ridge + recessed center groove)
  const wGrad = aCtx.createLinearGradient(0, 0, 0, h);
  wGrad.addColorStop(0, 'rgba(255,255,255,0.1)');
  wGrad.addColorStop(0.28, 'rgba(0,0,0,0.08)');
  wGrad.addColorStop(0.5, 'rgba(0,0,0,0.18)');
  wGrad.addColorStop(0.72, 'rgba(255,255,255,0.06)');
  wGrad.addColorStop(1, 'rgba(0,0,0,0.22)');
  aCtx.fillStyle = wGrad;
  aCtx.fillRect(0, 0, w, h);

  // Splice plate lap seam & bolt array at mid-tile
  const sx = w * 0.5;
  aCtx.fillStyle = 'rgba(28,30,32,0.42)';
  aCtx.fillRect(sx - 2, 0, 4, h);
  hCtx.fillStyle = '#484848';
  hCtx.fillRect(sx - 2, 0, 5, h);
  for (const bx of [sx - 22, sx + 22]) {
    for (const by of [h * 0.24, h * 0.5, h * 0.76]) {
      aCtx.fillStyle = 'rgba(30,32,34,0.65)';
      aCtx.beginPath();
      aCtx.arc(bx, by, 6, 0, Math.PI * 2);
      aCtx.fill();
      aCtx.fillStyle = 'rgba(195,202,208,0.52)';
      aCtx.beginPath();
      aCtx.arc(bx - 1, by - 1, 3.6, 0, Math.PI * 2);
      aCtx.fill();
      hCtx.fillStyle = '#e0e0e0';
      hCtx.beginPath();
      hCtx.arc(bx, by, 5, 0, Math.PI * 2);
      hCtx.fill();

      // Rust drip streaking downward from each bolt head
      const rg = aCtx.createLinearGradient(bx, by, bx, Math.min(h, by + 64));
      rg.addColorStop(0, 'rgba(104,60,34,0.34)');
      rg.addColorStop(1, 'rgba(104,60,34,0)');
      aCtx.fillStyle = rg;
      aCtx.fillRect(bx - 4, by, 8, Math.min(h - by, 64));
    }
  }

  // Lower-edge road mud splash darkening
  const mud = aCtx.createLinearGradient(0, h * 0.62, 0, h);
  mud.addColorStop(0, 'rgba(42,36,28,0)');
  mud.addColorStop(1, 'rgba(36,30,22,0.48)');
  aCtx.fillStyle = mud;
  aCtx.fillRect(0, h * 0.62, w, h * 0.38);

  // Fine mud speckles along bottom edge
  for (let m = 0; m < 650; m++) {
    const mx = rng() * w;
    const my = h * (0.58 + rng() * 0.42);
    aCtx.fillStyle = `rgba(48,40,30,${0.18 + rng() * 0.32})`;
    aCtx.fillRect(mx, my, 2 + rng() * 3, 2 + rng() * 3);
    rCtx.fillStyle = 'rgba(232,232,232,0.4)';
    rCtx.fillRect(mx, my, 3, 3);
  }

  // Height -> Normal map
  const hData = hCtx.getImageData(0, 0, w, h).data;
  const [nC, nCtx] = makeCanvas(w, h);
  const nImg = nCtx.createImageData(w, h);
  const nd = nImg.data;
  const sH = (x: number, y: number) =>
    hData[((((y % h) + h) % h) * w + (((x % w) + w) % w)) * 4] / 255;

  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const dx = (sH(x - 1, y) - sH(x + 1, y)) * 2.0;
      const dy = (sH(x, y - 1) - sH(x, y + 1)) * 2.0;
      const inv = 1 / Math.sqrt(dx * dx + dy * dy + 1);
      const idx = (y * w + x) * 4;
      nd[idx] = Math.round((dx * inv * 0.5 + 0.5) * 255);
      nd[idx + 1] = Math.round((dy * inv * 0.5 + 0.5) * 255);
      nd[idx + 2] = Math.round((inv * 0.5 + 0.5) * 255);
      nd[idx + 3] = 255;
    }
  }
  nCtx.putImageData(nImg, 0, 0);

  const map = configureTexture(aC, true, anisotropy, 6, 1, THREE.RepeatWrapping);
  const roughnessMap = configureTexture(rC, false, anisotropy, 6, 1, THREE.RepeatWrapping);
  const normalMap = configureTexture(nC, false, anisotropy, 6, 1, THREE.RepeatWrapping);
  return {
    map,
    roughnessMap,
    normalMap,
    dispose: () => {
      map.dispose();
      roughnessMap.dispose();
      normalMap.dispose();
    },
  };
}

/** Poured architectural concrete texture for planters, utility poles, and plinth bases */
export function buildConcretePropTexture(
  baseHex: number,
  seed: number,
  anisotropy: number,
): { map: THREE.CanvasTexture; roughnessMap: THREE.CanvasTexture; dispose: () => void } {
  const size = 512;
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
  for (let i = 0; i < 64; i++) {
    const x = rng() * size;
    const y = rng() * size;
    const rad = 28 + rng() * 78;
    const dark = rng() > 0.45;
    const g = aCtx.createRadialGradient(x, y, 4, x, y, rad);
    g.addColorStop(0, dark ? 'rgba(48,52,48,0.16)' : 'rgba(218,220,218,0.13)');
    g.addColorStop(1, 'rgba(0,0,0,0)');
    aCtx.fillStyle = g;
    aCtx.beginPath();
    aCtx.arc(x, y, rad, 0, Math.PI * 2);
    aCtx.fill();
  }

  // Fine sand & pinholes
  for (let i = 0; i < 9500; i++) {
    const x = rng() * size;
    const y = rng() * size;
    const d = Math.floor((rng() - 0.5) * 34);
    aCtx.fillStyle = `rgba(${Math.min(255, Math.max(0, br + d))},${Math.min(255, Math.max(0, bg + d))},${Math.min(255, Math.max(0, bb + d))},0.55)`;
    aCtx.fillRect(x, y, 2, 2);
    const rv = 186 + Math.floor(rng() * 62);
    rCtx.fillStyle = `rgb(${rv},${rv},${rv})`;
    rCtx.fillRect(x, y, 3, 3);
  }

  // Rainwater & moss staining near bottom edge
  const stain = aCtx.createLinearGradient(0, size * 0.6, 0, size);
  stain.addColorStop(0, 'rgba(38,44,36,0)');
  stain.addColorStop(1, 'rgba(34,38,32,0.34)');
  aCtx.fillStyle = stain;
  aCtx.fillRect(0, size * 0.6, size, size * 0.4);

  // Subtle formwork seam line
  aCtx.fillStyle = 'rgba(54,56,58,0.22)';
  aCtx.fillRect(0, size * 0.5, size, 2.5);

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

/** Organic garden soil texture with humus clumps, fallen dry leaves, bark mulch chips, pebbles & wetness darkening */
export function buildSoilTexture(
  wetness: number,
  snowAmount: number,
  anisotropy: number,
): THREE.CanvasTexture {
  const size = 512;
  const rng = mulberry32(55213);
  const [c, ctx] = makeCanvas(size, size);

  const wetMul = 1 - wetness * 0.42;
  ctx.fillStyle = `rgb(${Math.round(68 * wetMul)},${Math.round(50 * wetMul)},${Math.round(35 * wetMul)})`;
  ctx.fillRect(0, 0, size, size);

  // Subtle dark damp hollows
  for (let h = 0; h < 26; h++) {
    const hx = rng() * size;
    const hy = rng() * size;
    const hr = 24 + rng() * 68;
    const hg = ctx.createRadialGradient(hx, hy, 4, hx, hy, hr);
    hg.addColorStop(0, `rgba(${Math.round(28 * wetMul)},${Math.round(20 * wetMul)},${Math.round(14 * wetMul)},0.45)`);
    hg.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.fillStyle = hg;
    ctx.beginPath();
    ctx.arc(hx, hy, hr, 0, Math.PI * 2);
    ctx.fill();
  }

  // Humus clumps, bark mulch chips & tiny grit pebbles
  for (let i = 0; i < 8200; i++) {
    const x = rng() * size;
    const y = rng() * size;
    const r = 1.5 + rng() * 5.2;
    const tone = rng();
    if (tone < 0.14) {
      // Bark mulch chip
      ctx.save();
      ctx.translate(x, y);
      ctx.rotate(rng() * Math.PI);
      ctx.fillStyle = `rgba(${Math.round(112 * wetMul)},${Math.round(78 * wetMul)},${Math.round(48 * wetMul)},0.76)`;
      ctx.fillRect(-r, -r * 0.35, r * 2, r * 0.7);
      ctx.restore();
      continue;
    } else if (tone < 0.22) {
      // Tiny pale grit/perlite pebble
      ctx.fillStyle = `rgba(${Math.round(150 * wetMul)},${Math.round(142 * wetMul)},${Math.round(128 * wetMul)},0.58)`;
    } else {
      const dark = Math.floor(rng() * 38);
      ctx.fillStyle = `rgba(${Math.round((40 + dark) * wetMul)},${Math.round((29 + dark * 0.8) * wetMul)},${Math.round((20 + dark * 0.6) * wetMul)},0.78)`;
    }
    ctx.beginPath();
    ctx.arc(x, y, r, 0, Math.PI * 2);
    ctx.fill();
  }

  // Scattered fallen dry leaves on soil bed
  if (snowAmount < 0.62) {
    const dryLeaves = ['#7a532d', '#8e6231', '#654426', '#9b743c', '#594228'];
    for (let l = 0; l < 42; l++) {
      const lx = rng() * size;
      const ly = rng() * size;
      const col = new THREE.Color(dryLeaves[Math.floor(rng() * dryLeaves.length)]).multiplyScalar(wetMul);
      ctx.save();
      ctx.translate(lx, ly);
      ctx.rotate(rng() * Math.PI * 2);
      ctx.fillStyle = `#${col.getHexString()}`;
      ctx.beginPath();
      ctx.ellipse(0, 0, 8 + rng() * 9, 4 + rng() * 4, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    }
  }

  // Snow patches dusted over soil
  if (snowAmount > 0.12) {
    for (let s = 0; s < Math.round(snowAmount * 80); s++) {
      const sx = rng() * size;
      const sy = rng() * size;
      const sr = 14 + rng() * (56 * snowAmount);
      const sg = ctx.createRadialGradient(sx, sy, 2, sx, sy, sr);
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

/** 512px 8-gore stitched umbrella canopy texture with tension shading, rain sheen & droplet beads */
export function buildUmbrellaCanopyTexture(
  baseHex: number,
  isVinyl: boolean,
  anisotropy: number,
): THREE.CanvasTexture {
  const size = 512;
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

  // Alternating panel brightness & radial rib tension shading
  for (let i = 0; i < 8; i++) {
    const a0 = (i / 8) * Math.PI * 2;
    const a1 = ((i + 1) / 8) * Math.PI * 2;
    const shade = i % 2 === 0 ? 'rgba(255,255,255,0.09)' : 'rgba(0,0,0,0.1)';
    ctx.fillStyle = shade;
    ctx.beginPath();
    ctx.moveTo(cx, cy);
    ctx.arc(cx, cy, size * 0.72, a0, a1);
    ctx.closePath();
    ctx.fill();

    // Seam stitch rib line + shadow
    ctx.strokeStyle = 'rgba(0,0,0,0.22)';
    ctx.lineWidth = 5;
    ctx.beginPath();
    ctx.moveTo(cx, cy);
    ctx.lineTo(cx + Math.cos(a0) * size * 0.72, cy + Math.sin(a0) * size * 0.72);
    ctx.stroke();

    ctx.strokeStyle = isVinyl ? 'rgba(225,236,246,0.56)' : 'rgba(0,0,0,0.34)';
    ctx.lineWidth = 2.6;
    ctx.beginPath();
    ctx.moveTo(cx, cy);
    ctx.lineTo(cx + Math.cos(a0) * size * 0.72, cy + Math.sin(a0) * size * 0.72);
    ctx.stroke();
  }

  // Soft center cap highlight
  const capG = ctx.createRadialGradient(cx, cy, 4, cx, cy, size * 0.22);
  capG.addColorStop(0, 'rgba(255,255,255,0.24)');
  capG.addColorStop(1, 'rgba(255,255,255,0)');
  ctx.fillStyle = capG;
  ctx.beginPath();
  ctx.arc(cx, cy, size * 0.22, 0, Math.PI * 2);
  ctx.fill();

  // Multi-size wet raindrop specular beads across canopy
  for (let d = 0; d < 280; d++) {
    const dx = rng() * size;
    const dy = rng() * size;
    const dr = 1.2 + rng() * 3.8;
    ctx.fillStyle = `rgba(255,255,255,${0.18 + rng() * 0.36})`;
    ctx.beginPath();
    ctx.arc(dx, dy, dr, 0, Math.PI * 2);
    ctx.fill();
  }

  return configureTexture(c, true, anisotropy, 1, 1, THREE.ClampToEdgeWrapping);
}

/**
 * Generates weathered planter/flowerbed frame PBR textures (albedo, roughness & normal)
 * supporting concrete, dressed stone masonry, terracotta clay, and dark brushed metal,
 * with wet darkening, strong base grime/moss gradient, rim water drips, and light snow frosting.
 */
export function buildPlanterMaterialTexture(
  style: PlanterMaterialStyle,
  seed: number,
  wetness: number,
  snowAmount: number,
  anisotropy: number,
): {
  map: THREE.CanvasTexture;
  roughnessMap: THREE.CanvasTexture;
  normalMap: THREE.CanvasTexture;
  dispose: () => void;
} {
  const size = 512;
  const rng = mulberry32(seed);
  const [aC, aCtx] = makeCanvas(size, size);
  const [hC, hCtx] = makeCanvas(size, size);
  const [rC, rCtx] = makeCanvas(size, size);

  const wet = THREE.MathUtils.clamp(wetness, 0, 1);
  const snow = THREE.MathUtils.clamp(snowAmount, 0, 1);
  const wetMul = THREE.MathUtils.lerp(1.0, 0.56, wet);

  const baseColor =
    style === 'terracotta'
      ? [154, 92, 66]
      : style === 'stone'
        ? [132, 126, 118]
        : style === 'dark-metal'
          ? [60, 65, 72]
          : [118, 122, 125];

  const br = Math.round(baseColor[0] * wetMul);
  const bg = Math.round(baseColor[1] * wetMul);
  const bb = Math.round(baseColor[2] * wetMul);

  aCtx.fillStyle = `rgb(${br},${bg},${bb})`;
  aCtx.fillRect(0, 0, size, size);
  hCtx.fillStyle = '#8e8e8e';
  hCtx.fillRect(0, 0, size, size);
  const baseRough = style === 'dark-metal' ? 166 : 230;
  rCtx.fillStyle = `rgb(${baseRough},${baseRough},${baseRough})`;
  rCtx.fillRect(0, 0, size, size);

  if (style === 'stone') {
    aCtx.fillStyle = `rgb(${Math.round(64 * wetMul)},${Math.round(62 * wetMul)},${Math.round(58 * wetMul)})`;
    aCtx.fillRect(0, 0, size, size);
    hCtx.fillStyle = '#404040';
    hCtx.fillRect(0, 0, size, size);
    const rows = 4;
    const rh = size / rows;
    const cols = 3;
    const cw = size / cols;
    for (let r = 0; r < rows; r++) {
      const off = r % 2 === 0 ? 0 : cw * 0.5;
      for (let c = -1; c <= cols; c++) {
        const d = (rng() - 0.5) * 32;
        const w = (rng() - 0.5) * 14;
        const sr = Math.round(THREE.MathUtils.clamp((136 + d + w) * wetMul, 26, 192));
        const sg = Math.round(THREE.MathUtils.clamp((130 + d + w * 0.4) * wetMul, 26, 190));
        const sb = Math.round(THREE.MathUtils.clamp((122 + d - w * 0.3) * wetMul, 26, 185));
        aCtx.fillStyle = `rgb(${sr},${sg},${sb})`;
        aCtx.fillRect(c * cw + off + 5, r * rh + 5, cw - 10, rh - 10);
        aCtx.strokeStyle = 'rgba(255,255,255,0.08)';
        aCtx.lineWidth = 2;
        aCtx.strokeRect(c * cw + off + 6, r * rh + 6, cw - 12, rh - 12);
        const hv = 152 + Math.floor((rng() - 0.5) * 28);
        hCtx.fillStyle = `rgb(${hv},${hv},${hv})`;
        hCtx.fillRect(c * cw + off + 6, r * rh + 6, cw - 12, rh - 12);
      }
    }
  } else if (style === 'dark-metal') {
    for (let y = 0; y < size; y += 2) {
      const delta = (rng() - 0.5) * 14;
      aCtx.fillStyle = `rgba(${delta > 0 ? 185 : 10},${delta > 0 ? 190 : 12},${delta > 0 ? 198 : 16},0.07)`;
      aCtx.fillRect(0, y, size, 1.5);
    }
    aCtx.strokeStyle = 'rgba(14,18,22,0.62)';
    aCtx.lineWidth = 4;
    aCtx.strokeRect(12, 12, size - 24, size - 24);
    hCtx.strokeStyle = '#505050';
    hCtx.lineWidth = 4;
    hCtx.strokeRect(12, 12, size - 24, size - 24);
    for (const [rx, ry] of [
      [28, 28],
      [size - 28, 28],
      [28, size - 28],
      [size - 28, size - 28],
    ]) {
      aCtx.fillStyle = '#5e656e';
      aCtx.beginPath();
      aCtx.arc(rx, ry, 5, 0, Math.PI * 2);
      aCtx.fill();
      hCtx.fillStyle = '#dcdcdc';
      hCtx.beginPath();
      hCtx.arc(rx, ry, 5, 0, Math.PI * 2);
      hCtx.fill();
    }
  } else {
    for (let i = 0; i < 68; i++) {
      const x = rng() * size;
      const y = rng() * size;
      const rad = 28 + rng() * 82;
      const dark = rng() > 0.42;
      const g = aCtx.createRadialGradient(x, y, 4, x, y, rad);
      if (style === 'terracotta') {
        g.addColorStop(0, dark ? 'rgba(84,38,22,0.26)' : 'rgba(216,184,158,0.18)'); // mineral bloom
      } else {
        g.addColorStop(0, dark ? 'rgba(38,44,40,0.24)' : 'rgba(184,186,182,0.14)');
      }
      g.addColorStop(1, 'rgba(0,0,0,0)');
      aCtx.fillStyle = g;
      aCtx.beginPath();
      aCtx.arc(x, y, rad, 0, Math.PI * 2);
      aCtx.fill();
    }
    if (style === 'concrete') {
      aCtx.fillStyle = 'rgba(34,38,40,0.34)';
      aCtx.fillRect(size * 0.5 - 2, 0, 4, size);
      aCtx.fillRect(0, size * 0.5 - 1.5, size, 3);
      hCtx.fillStyle = '#4c4c4c';
      hCtx.fillRect(size * 0.5 - 2, 0, 4, size);
      hCtx.fillRect(0, size * 0.5 - 1.5, size, 3);
      for (const [hx, hy] of [
        [size * 0.25, size * 0.35],
        [size * 0.75, size * 0.35],
        [size * 0.25, size * 0.72],
        [size * 0.75, size * 0.72],
      ]) {
        aCtx.fillStyle = 'rgba(32,34,36,0.48)';
        aCtx.beginPath();
        aCtx.arc(hx, hy, 6, 0, Math.PI * 2);
        aCtx.fill();
        hCtx.fillStyle = '#383838';
        hCtx.beginPath();
        hCtx.arc(hx, hy, 6, 0, Math.PI * 2);
        hCtx.fill();
      }
    }
  }

  // Fine mineral grain & pinholes
  for (let i = 0; i < 9500; i++) {
    const x = rng() * size;
    const y = rng() * size;
    const d = (rng() - 0.5) * 34;
    aCtx.fillStyle = `rgba(${Math.round(THREE.MathUtils.clamp(br + d, 18, 220))},${Math.round(THREE.MathUtils.clamp(bg + d, 18, 220))},${Math.round(THREE.MathUtils.clamp(bb + d, 18, 220))},0.5)`;
    aCtx.fillRect(x, y, 2, 2);
    const hv = 110 + Math.floor(rng() * 72);
    hCtx.fillStyle = `rgba(${hv},${hv},${hv},0.28)`;
    hCtx.fillRect(x, y, 2, 2);
    const rv = THREE.MathUtils.clamp(baseRough + Math.floor((rng() - 0.5) * 48) - Math.round(wet * 68), 76, 250);
    rCtx.fillStyle = `rgb(${rv},${rv},${rv})`;
    rCtx.fillRect(x, y, 3, 3);
  }

  // Rainwater drip streaks from top rim
  for (let s = 0; s < 32; s++) {
    const sx = rng() * size;
    const sh = 64 + rng() * 190;
    const sg = aCtx.createLinearGradient(sx, 0, sx, sh);
    sg.addColorStop(0, style === 'dark-metal' ? 'rgba(12,14,16,0.28)' : 'rgba(34,42,30,0.28)');
    sg.addColorStop(1, 'rgba(34,42,30,0)');
    aCtx.fillStyle = sg;
    aCtx.fillRect(sx, 0, 3 + rng() * 9, sh);
  }

  // Strong base moisture / moss / ground-splash darkening gradient along lower skirt
  const baseGrime = aCtx.createLinearGradient(0, size * 0.48, 0, size);
  baseGrime.addColorStop(0, 'rgba(28,32,24,0)');
  baseGrime.addColorStop(0.62, style === 'dark-metal' ? 'rgba(14,16,18,0.28)' : 'rgba(34,40,28,0.28)');
  baseGrime.addColorStop(1, style === 'dark-metal' ? 'rgba(8,10,12,0.52)' : 'rgba(24,28,20,0.48)');
  aCtx.fillStyle = baseGrime;
  aCtx.fillRect(0, size * 0.48, size, size * 0.52);

  // Subtle top-lip snow frosting when snow accumulates
  if (snow > 0.14) {
    const frost = aCtx.createLinearGradient(0, 0, 0, size * 0.24);
    frost.addColorStop(0, `rgba(218,226,236,${Math.min(0.76, (snow - 0.1) * 0.86)})`);
    frost.addColorStop(1, 'rgba(218,226,236,0)');
    aCtx.fillStyle = frost;
    aCtx.fillRect(0, 0, size, size * 0.24);
  }

  // Height -> Normal map
  const hData = hCtx.getImageData(0, 0, size, size).data;
  const [nC, nCtx] = makeCanvas(size, size);
  const nImg = nCtx.createImageData(size, size);
  const nd = nImg.data;
  const sH = (x: number, y: number) =>
    hData[((((y % size) + size) % size) * size + (((x % size) + size) % size)) * 4] / 255;

  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const dx = (sH(x - 1, y) - sH(x + 1, y)) * 2.2;
      const dy = (sH(x, y - 1) - sH(x, y + 1)) * 2.2;
      const inv = 1 / Math.sqrt(dx * dx + dy * dy + 1);
      const idx = (y * size + x) * 4;
      nd[idx] = Math.round((dx * inv * 0.5 + 0.5) * 255);
      nd[idx + 1] = Math.round((dy * inv * 0.5 + 0.5) * 255);
      nd[idx + 2] = Math.round((inv * 0.5 + 0.5) * 255);
      nd[idx + 3] = 255;
    }
  }
  nCtx.putImageData(nImg, 0, 0);

  const map = configureTexture(aC, true, anisotropy, 1, 1, THREE.RepeatWrapping);
  const roughnessMap = configureTexture(rC, false, anisotropy, 1, 1, THREE.RepeatWrapping);
  const normalMap = configureTexture(nC, false, anisotropy, 1, 1, THREE.RepeatWrapping);
  return {
    map,
    roughnessMap,
    normalMap,
    dispose: () => {
      map.dispose();
      roughnessMap.dispose();
      normalMap.dispose();
    },
  };
}

export interface PedestrianCardTextureSet {
  bodyTopTex: THREE.CanvasTexture;
  bodyObliqueTex: THREE.CanvasTexture;
  headTopTex: THREE.CanvasTexture;
  shoeTex: THREE.CanvasTexture;
  dispose: () => void;
}

/**
 * Generates high-detail multi-layer alpha-card textures for photorealistic overhead & oblique pedestrians
 * (tailored shoulders/coat wrinkles/scarf/bag straps, vertical oblique silhouette, hair/hat crown, shoes).
 */
export function buildPedestrianCardTextures(opts: {
  jacketHex: number;
  pantsHex: number;
  scarfHex: number;
  bagHex: number;
  hasBag: 'none' | 'backpack' | 'tote';
  toteSide: 1 | -1;
  skinHex: number;
  crownHex: number;
  hatType: 'none' | 'cap' | 'beanie';
  seed: number;
  anisotropy: number;
}): PedestrianCardTextureSet {
  const rng = mulberry32(opts.seed);
  const jCol = new THREE.Color(opts.jacketHex);
  const jDark = jCol.clone().multiplyScalar(0.62);
  const jDeep = jCol.clone().multiplyScalar(0.46);
  const jLight = jCol.clone().multiplyScalar(1.24);
  const sCol = new THREE.Color(opts.scarfHex);
  const sDark = sCol.clone().multiplyScalar(0.72);
  const sLight = sCol.clone().multiplyScalar(1.18);
  const bCol = new THREE.Color(opts.bagHex);
  const bDark = bCol.clone().multiplyScalar(0.62);
  const bLight = bCol.clone().multiplyScalar(1.22);
  const pCol = new THREE.Color(opts.pantsHex);
  const pDark = pCol.clone().multiplyScalar(0.68);
  const cCol = new THREE.Color(opts.crownHex);
  const skinCol = new THREE.Color(opts.skinHex);
  const skinDark = skinCol.clone().multiplyScalar(0.82);
  const coatStyle: 'wool' | 'parka' | 'trench' =
    opts.seed % 3 === 0 ? 'wool' : opts.seed % 3 === 1 ? 'parka' : 'trench';

  // Helper: subtle diagonal twill/herringbone weave clipped to current path
  const paintTwillWeave = (
    ctx: CanvasRenderingContext2D,
    x0: number,
    y0: number,
    w: number,
    h: number,
    step: number,
    alpha: number,
  ) => {
    ctx.save();
    ctx.strokeStyle = `rgba(255,255,255,${alpha})`;
    ctx.lineWidth = 1.1;
    for (let i = -h; i < w + h; i += step) {
      ctx.beginPath();
      ctx.moveTo(x0 + i, y0);
      ctx.lineTo(x0 + i + h * 0.48, y0 + h);
      ctx.stroke();
    }
    ctx.strokeStyle = `rgba(0,0,0,${alpha * 1.45})`;
    for (let i = -h; i < w + h; i += step) {
      ctx.beginPath();
      ctx.moveTo(x0 + i + step * 0.5, y0);
      ctx.lineTo(x0 + i + step * 0.5 - h * 0.24, y0 + h);
      ctx.stroke();
    }
    ctx.restore();
  };

  // 1) Overhead torso/shoulders/coat/scarf/bag alpha card (768×768)
  const [bC, bCtx] = makeCanvas(768, 768);
  bCtx.clearRect(0, 0, 768, 768);

  // Soft cast contact shadow beneath optional backpack (-Z => top of canvas)
  if (opts.hasBag === 'backpack') {
    const bagAO = bCtx.createRadialGradient(384, 212, 30, 384, 224, 178);
    bagAO.addColorStop(0, 'rgba(0,0,0,0.44)');
    bagAO.addColorStop(1, 'rgba(0,0,0,0)');
    bCtx.fillStyle = bagAO;
    bCtx.beginPath();
    bCtx.ellipse(384, 224, 178, 126, 0, 0, Math.PI * 2);
    bCtx.fill();

    // Backpack body shell + front pocket lip
    bCtx.fillStyle = `#${bDark.getHexString()}`;
    bCtx.beginPath();
    bCtx.roundRect(246, 128, 276, 206, 52);
    bCtx.fill();
    const bgG = bCtx.createLinearGradient(252, 134, 516, 326);
    bgG.addColorStop(0, `#${bLight.getHexString()}`);
    bgG.addColorStop(0.55, `#${bCol.getHexString()}`);
    bgG.addColorStop(1, `#${bDark.getHexString()}`);
    bCtx.fillStyle = bgG;
    bCtx.beginPath();
    bCtx.roundRect(256, 138, 256, 186, 42);
    bCtx.fill();

    // Ripstop micro-grid texture on backpack
    bCtx.save();
    bCtx.beginPath();
    bCtx.roundRect(256, 138, 256, 186, 42);
    bCtx.clip();
    bCtx.strokeStyle = 'rgba(255,255,255,0.065)';
    bCtx.lineWidth = 1;
    for (let gx = 264; gx < 512; gx += 12) {
      bCtx.beginPath();
      bCtx.moveTo(gx, 138);
      bCtx.lineTo(gx, 324);
      bCtx.stroke();
    }
    for (let gy = 146; gy < 324; gy += 12) {
      bCtx.beginPath();
      bCtx.moveTo(256, gy);
      bCtx.lineTo(512, gy);
      bCtx.stroke();
    }
    bCtx.restore();

    // Zippered welt seam + metal pull tab + top haul loop
    bCtx.strokeStyle = 'rgba(0,0,0,0.52)';
    bCtx.lineWidth = 7;
    bCtx.beginPath();
    bCtx.moveTo(276, 214);
    bCtx.quadraticCurveTo(384, 224, 492, 214);
    bCtx.stroke();
    bCtx.strokeStyle = 'rgba(215,220,226,0.45)';
    bCtx.lineWidth = 2;
    bCtx.setLineDash([4, 4]);
    bCtx.stroke();
    bCtx.setLineDash([]);
    bCtx.fillStyle = '#c5cbd3';
    bCtx.beginPath();
    bCtx.roundRect(380, 214, 10, 20, 3);
    bCtx.fill();

    // Leather diamond lash patch
    bCtx.fillStyle = '#6c4932';
    bCtx.beginPath();
    bCtx.roundRect(366, 166, 36, 26, 5);
    bCtx.fill();
    bCtx.strokeStyle = 'rgba(0,0,0,0.45)';
    bCtx.lineWidth = 2;
    bCtx.stroke();
    bCtx.fillStyle = '#251a12';
    bCtx.fillRect(374, 173, 4, 12);
    bCtx.fillRect(390, 173, 4, 12);

    // Top webbed carry loop
    bCtx.strokeStyle = `#${bDark.getHexString()}`;
    bCtx.lineWidth = 10;
    bCtx.beginPath();
    bCtx.arc(384, 318, 22, 0.15 * Math.PI, 0.85 * Math.PI);
    bCtx.stroke();
  }

  // Broad natural human shoulder + tapered sleeve silhouette
  const drawTorsoPath = (ctx: CanvasRenderingContext2D) => {
    ctx.beginPath();
    ctx.moveTo(118, 392);
    ctx.bezierCurveTo(114, 286, 224, 228, 384, 228);
    ctx.bezierCurveTo(544, 228, 654, 286, 650, 392);
    ctx.bezierCurveTo(646, 504, 540, 566, 384, 566);
    ctx.bezierCurveTo(228, 566, 122, 504, 118, 392);
    ctx.closePath();
  };

  const torsoG = bCtx.createRadialGradient(384, 344, 36, 384, 392, 312);
  torsoG.addColorStop(0, `#${jLight.getHexString()}`);
  torsoG.addColorStop(0.54, `#${jCol.getHexString()}`);
  torsoG.addColorStop(0.86, `#${jDark.getHexString()}`);
  torsoG.addColorStop(1, `#${jDeep.getHexString()}`);
  bCtx.fillStyle = torsoG;
  drawTorsoPath(bCtx);
  bCtx.fill();

  // Soft shoulder cap sleeves extending organically from torso
  for (const sx of [156, 612]) {
    const sg = bCtx.createRadialGradient(sx, 386, 14, sx, 398, 102);
    sg.addColorStop(0, `#${jLight.getHexString()}`);
    sg.addColorStop(0.62, `#${jCol.getHexString()}`);
    sg.addColorStop(1, `#${jDeep.getHexString()}`);
    bCtx.fillStyle = sg;
    bCtx.beginPath();
    bCtx.ellipse(sx, 396, 72, 116, sx < 384 ? 0.16 : -0.16, 0, Math.PI * 2);
    bCtx.fill();
  }

  // Clipped diagonal twill weave + organic fabric fiber grain
  bCtx.save();
  drawTorsoPath(bCtx);
  bCtx.clip();
  paintTwillWeave(bCtx, 110, 218, 550, 360, coatStyle === 'parka' ? 14 : 9, coatStyle === 'wool' ? 0.065 : 0.045);
  for (let i = 0; i < 3600; i++) {
    const fx = 112 + rng() * 544;
    const fy = 224 + rng() * 344;
    bCtx.fillStyle = rng() > 0.48 ? 'rgba(255,255,255,0.048)' : 'rgba(0,0,0,0.072)';
    bCtx.fillRect(fx, fy, 3 + rng() * 3, 1.5);
  }
  bCtx.restore();

  // Tailored raglan / yoke shoulder seam stitching
  bCtx.strokeStyle = 'rgba(0,0,0,0.28)';
  bCtx.lineWidth = 5;
  bCtx.lineCap = 'round';
  for (const side of [-1, 1]) {
    bCtx.beginPath();
    bCtx.moveTo(384 + side * 96, 276);
    bCtx.quadraticCurveTo(384 + side * 168, 336, 384 + side * 214, 434);
    bCtx.stroke();
    bCtx.strokeStyle = 'rgba(255,255,255,0.12)';
    bCtx.lineWidth = 2;
    bCtx.setLineDash([6, 6]);
    bCtx.beginPath();
    bCtx.moveTo(384 + side * 96, 282);
    bCtx.quadraticCurveTo(384 + side * 164, 342, 384 + side * 208, 438);
    bCtx.stroke();
    bCtx.setLineDash([]);
    bCtx.strokeStyle = 'rgba(0,0,0,0.28)';
    bCtx.lineWidth = 5;
  }

  // Deep sculpted cloth crease shadows radiating from armpits and shoulder slopes
  for (const [x0, y0, cx, cy, x1, y1] of [
    [194, 334, 248, 356, 294, 384],
    [574, 334, 520, 356, 474, 384],
    [214, 456, 268, 438, 316, 412],
    [554, 456, 500, 438, 452, 412],
    [262, 514, 324, 496, 352, 466],
    [506, 514, 444, 496, 416, 466],
  ]) {
    bCtx.strokeStyle = 'rgba(0,0,0,0.23)';
    bCtx.lineWidth = 10;
    bCtx.beginPath();
    bCtx.moveTo(x0, y0);
    bCtx.quadraticCurveTo(cx, cy, x1, y1);
    bCtx.stroke();
    bCtx.strokeStyle = 'rgba(255,255,255,0.08)';
    bCtx.lineWidth = 3;
    bCtx.beginPath();
    bCtx.moveTo(x0, y0 - 5);
    bCtx.quadraticCurveTo(cx, cy - 5, x1, y1 - 5);
    bCtx.stroke();
  }

  // Forward coat placket, folded lapels & buttons/zipper (+Z => bottom)
  bCtx.fillStyle = `#${jDark.getHexString()}`;
  bCtx.beginPath();
  bCtx.moveTo(318, 424);
  bCtx.lineTo(384, 496);
  bCtx.lineTo(450, 424);
  bCtx.lineTo(426, 558);
  bCtx.lineTo(342, 558);
  bCtx.closePath();
  bCtx.fill();

  bCtx.fillStyle = `#${jLight.getHexString()}`;
  for (const side of [-1, 1]) {
    bCtx.beginPath();
    bCtx.moveTo(384 + side * 66, 428);
    bCtx.lineTo(384 + side * 12, 498);
    bCtx.lineTo(384 + side * 38, 542);
    bCtx.lineTo(384 + side * 98, 470);
    bCtx.closePath();
    bCtx.fill();
    bCtx.strokeStyle = 'rgba(0,0,0,0.24)';
    bCtx.lineWidth = 3;
    bCtx.stroke();
  }
  bCtx.strokeStyle = 'rgba(0,0,0,0.42)';
  bCtx.lineWidth = 5;
  bCtx.beginPath();
  bCtx.moveTo(384, 446);
  bCtx.lineTo(384, 560);
  bCtx.stroke();
  if (coatStyle === 'parka') {
    bCtx.strokeStyle = 'rgba(205,212,218,0.48)';
    bCtx.lineWidth = 2;
    bCtx.setLineDash([4, 3]);
    bCtx.stroke();
    bCtx.setLineDash([]);
  } else {
    for (const by of [488, 526, 552]) {
      bCtx.fillStyle = '#1b1d21';
      bCtx.beginPath();
      bCtx.arc(374, by, 6, 0, Math.PI * 2);
      bCtx.fill();
      bCtx.strokeStyle = 'rgba(255,255,255,0.22)';
      bCtx.lineWidth = 1.5;
      bCtx.stroke();
    }
  }

  // Backpack padded shoulder straps + metal buckles wrapping over coat
  if (opts.hasBag === 'backpack') {
    for (const stx of [244, 476]) {
      bCtx.fillStyle = 'rgba(0,0,0,0.34)';
      bCtx.beginPath();
      bCtx.roundRect(stx + 4, 282, 48, 212, 18);
      bCtx.fill();
      const strG = bCtx.createLinearGradient(stx, 276, stx + 48, 276);
      strG.addColorStop(0, `#${bDark.getHexString()}`);
      strG.addColorStop(0.5, `#${bLight.getHexString()}`);
      strG.addColorStop(1, `#${bDark.getHexString()}`);
      bCtx.fillStyle = strG;
      bCtx.beginPath();
      bCtx.roundRect(stx, 276, 48, 206, 16);
      bCtx.fill();
      // Buckle hardware & stitched edge
      bCtx.strokeStyle = 'rgba(255,255,255,0.16)';
      bCtx.lineWidth = 2;
      bCtx.strokeRect(stx + 5, 282, 38, 194);
      bCtx.fillStyle = '#25292e';
      bCtx.beginPath();
      bCtx.roundRect(stx + 6, 434, 36, 16, 4);
      bCtx.fill();
      bCtx.fillStyle = '#9aa3ae';
      bCtx.fillRect(stx + 12, 439, 24, 5);
    }
  } else if (opts.hasBag === 'tote') {
    const tx = opts.toteSide > 0 ? 566 : 112;
    bCtx.fillStyle = 'rgba(0,0,0,0.34)';
    bCtx.beginPath();
    bCtx.roundRect(tx + 5, 326, 94, 202, 26);
    bCtx.fill();
    const toteG = bCtx.createLinearGradient(tx, 318, tx + 92, 520);
    toteG.addColorStop(0, `#${bLight.getHexString()}`);
    toteG.addColorStop(0.6, `#${bCol.getHexString()}`);
    toteG.addColorStop(1, `#${bDark.getHexString()}`);
    bCtx.fillStyle = toteG;
    bCtx.beginPath();
    bCtx.roundRect(tx, 318, 92, 198, 24);
    bCtx.fill();
    bCtx.strokeStyle = 'rgba(0,0,0,0.42)';
    bCtx.lineWidth = 4;
    bCtx.stroke();
    // Stitched canvas handles across shoulder
    const handleX = opts.toteSide > 0 ? 520 : 210;
    bCtx.strokeStyle = `#${bDark.getHexString()}`;
    bCtx.lineWidth = 14;
    bCtx.beginPath();
    bCtx.moveTo(handleX, 290);
    bCtx.quadraticCurveTo(handleX + (opts.toteSide > 0 ? 48 : -48), 388, tx + 46, 438);
    bCtx.stroke();
  }

  // Ribbed knitted scarf wrapping neck + draped tail with delicate fringes
  const scG = bCtx.createRadialGradient(384, 384, 24, 384, 392, 146);
  scG.addColorStop(0, `#${sLight.getHexString()}`);
  scG.addColorStop(0.65, `#${sCol.getHexString()}`);
  scG.addColorStop(1, `#${sDark.getHexString()}`);
  bCtx.fillStyle = scG;
  bCtx.beginPath();
  bCtx.ellipse(384, 390, 134, 98, 0, 0, Math.PI * 2);
  bCtx.fill();
  bCtx.save();
  bCtx.beginPath();
  bCtx.ellipse(384, 390, 134, 98, 0, 0, Math.PI * 2);
  bCtx.clip();
  for (let a = 0; a < 36; a++) {
    const ang = (a / 36) * Math.PI * 2;
    bCtx.strokeStyle = a % 2 === 0 ? 'rgba(255,255,255,0.12)' : 'rgba(0,0,0,0.22)';
    bCtx.lineWidth = 5;
    bCtx.beginPath();
    bCtx.moveTo(384 + Math.cos(ang) * 44, 390 + Math.sin(ang) * 32);
    bCtx.lineTo(384 + Math.cos(ang) * 140, 390 + Math.sin(ang) * 104);
    bCtx.stroke();
  }
  bCtx.restore();

  // Draped scarf tail with ribbed lines + fringe tassels
  bCtx.fillStyle = `#${sCol.getHexString()}`;
  bCtx.beginPath();
  bCtx.roundRect(408, 418, 66, 118, 22);
  bCtx.fill();
  bCtx.strokeStyle = 'rgba(0,0,0,0.26)';
  bCtx.lineWidth = 3;
  bCtx.stroke();
  for (let rx = 418; rx <= 464; rx += 9) {
    bCtx.strokeStyle = rx % 18 === 0 ? 'rgba(255,255,255,0.12)' : 'rgba(0,0,0,0.18)';
    bCtx.lineWidth = 3;
    bCtx.beginPath();
    bCtx.moveTo(rx, 426);
    bCtx.lineTo(rx, 532);
    bCtx.stroke();
    // Fringe tassel
    bCtx.strokeStyle = `#${sLight.getHexString()}`;
    bCtx.lineWidth = 2.5;
    bCtx.beginPath();
    bCtx.moveTo(rx, 534);
    bCtx.lineTo(rx + (rng() - 0.5) * 6, 552);
    bCtx.stroke();
  }

  // Deep ambient occlusion shadow beneath head & jaw
  const headAO = bCtx.createRadialGradient(384, 384, 24, 384, 388, 154);
  headAO.addColorStop(0, 'rgba(0,0,0,0.62)');
  headAO.addColorStop(0.6, 'rgba(0,0,0,0.26)');
  headAO.addColorStop(1, 'rgba(0,0,0,0)');
  bCtx.fillStyle = headAO;
  bCtx.beginPath();
  bCtx.arc(384, 388, 154, 0, Math.PI * 2);
  bCtx.fill();

  // 2) Oblique vertical body alpha card (384×768) for crisp standing silhouette at 30° pitch
  const [oC, oCtx] = makeCanvas(384, 768);
  oCtx.clearRect(0, 0, 384, 768);

  const oCoatG = oCtx.createLinearGradient(0, 162, 0, 520);
  oCoatG.addColorStop(0, `#${jLight.getHexString()}`);
  oCoatG.addColorStop(0.45, `#${jCol.getHexString()}`);
  oCoatG.addColorStop(0.85, `#${jDark.getHexString()}`);
  oCoatG.addColorStop(1, `#${jDeep.getHexString()}`);
  const drawObliqueCoat = () => {
    oCtx.beginPath();
    oCtx.moveTo(64, 250);
    oCtx.quadraticCurveTo(192, 162, 320, 250);
    oCtx.lineTo(340, 492);
    oCtx.quadraticCurveTo(192, 532, 44, 492);
    oCtx.closePath();
  };
  oCtx.fillStyle = oCoatG;
  drawObliqueCoat();
  oCtx.fill();

  oCtx.save();
  drawObliqueCoat();
  oCtx.clip();
  paintTwillWeave(oCtx, 40, 160, 310, 380, 10, 0.048);
  // Subtle center closure seam, belt & pocket welts
  oCtx.strokeStyle = 'rgba(0,0,0,0.34)';
  oCtx.lineWidth = 4;
  oCtx.beginPath();
  oCtx.moveTo(192, 224);
  oCtx.lineTo(192, 514);
  oCtx.stroke();
  oCtx.fillStyle = 'rgba(0,0,0,0.18)';
  oCtx.fillRect(62, 372, 260, 14);
  // Side pocket flaps
  oCtx.strokeStyle = 'rgba(0,0,0,0.32)';
  oCtx.lineWidth = 4;
  oCtx.strokeRect(98, 408, 58, 12);
  oCtx.strokeRect(228, 408, 58, 12);
  oCtx.restore();

  // Scarf wrap collar
  const oScarfG = oCtx.createLinearGradient(116, 200, 268, 252);
  oScarfG.addColorStop(0, `#${sLight.getHexString()}`);
  oScarfG.addColorStop(1, `#${sDark.getHexString()}`);
  oCtx.fillStyle = oScarfG;
  oCtx.beginPath();
  oCtx.ellipse(192, 222, 82, 38, 0, 0, Math.PI * 2);
  oCtx.fill();
  oCtx.fillStyle = `#${sCol.getHexString()}`;
  oCtx.beginPath();
  oCtx.roundRect(198, 232, 34, 86, 12);
  oCtx.fill();

  // Sleeves shading & cuff trim
  oCtx.strokeStyle = 'rgba(0,0,0,0.28)';
  oCtx.lineWidth = 8;
  oCtx.lineCap = 'round';
  oCtx.beginPath();
  oCtx.moveTo(108, 282);
  oCtx.lineTo(102, 468);
  oCtx.moveTo(276, 282);
  oCtx.lineTo(282, 468);
  oCtx.stroke();

  // Tapered wool trousers with center crease shadow & shoes
  const legG = oCtx.createLinearGradient(0, 492, 0, 720);
  legG.addColorStop(0, `#${pDark.getHexString()}`);
  legG.addColorStop(0.55, `#${pCol.getHexString()}`);
  legG.addColorStop(1, `#${pDark.getHexString()}`);
  oCtx.fillStyle = legG;
  oCtx.beginPath();
  oCtx.roundRect(108, 492, 68, 224, 22);
  oCtx.roundRect(208, 492, 68, 224, 22);
  oCtx.fill();
  oCtx.fillStyle = '#1b1d22';
  oCtx.beginPath();
  oCtx.roundRect(104, 704, 76, 36, 14);
  oCtx.roundRect(204, 704, 76, 36, 14);
  oCtx.fill();

  // Vertical head silhouette + natural neck shadow
  oCtx.fillStyle = `#${skinDark.getHexString()}`;
  oCtx.beginPath();
  oCtx.roundRect(164, 176, 56, 34, 14);
  oCtx.fill();
  const faceG = oCtx.createRadialGradient(184, 134, 10, 192, 138, 68);
  faceG.addColorStop(0, `#${skinCol.getHexString()}`);
  faceG.addColorStop(1, `#${skinDark.getHexString()}`);
  oCtx.fillStyle = faceG;
  oCtx.beginPath();
  oCtx.ellipse(192, 138, 56, 66, 0, 0, Math.PI * 2);
  oCtx.fill();
  oCtx.fillStyle = `#${cCol.getHexString()}`;
  oCtx.beginPath();
  oCtx.arc(192, 122, 62, Math.PI * 0.94, Math.PI * 2.06);
  oCtx.fill();

  // 3) Overhead head + hair whorl / ears / stitched cap / cuffed beanie (384×384)
  const [hC, hCtx] = makeCanvas(384, 384);
  hCtx.clearRect(0, 0, 384, 384);

  // Subtle side ear hints for realism from overhead & oblique angles
  hCtx.fillStyle = `#${skinDark.getHexString()}`;
  hCtx.beginPath();
  hCtx.ellipse(76, 196, 14, 24, -0.1, 0, Math.PI * 2);
  hCtx.ellipse(308, 196, 14, 24, 0.1, 0, Math.PI * 2);
  hCtx.fill();

  // Forward brow / nose skin hint (+Z => bottom of canvas)
  const browG = hCtx.createRadialGradient(192, 232, 14, 192, 232, 104);
  browG.addColorStop(0, `#${skinCol.getHexString()}`);
  browG.addColorStop(1, `#${skinDark.getHexString()}`);
  hCtx.fillStyle = browG;
  hCtx.beginPath();
  hCtx.ellipse(192, 230, 92, 84, 0, 0, Math.PI * 2);
  hCtx.fill();

  // Crown base
  const crG = hCtx.createRadialGradient(174, 158, 18, 192, 188, 138);
  crG.addColorStop(0, `#${cCol.clone().multiplyScalar(1.36).getHexString()}`);
  crG.addColorStop(0.58, `#${cCol.getHexString()}`);
  crG.addColorStop(1, `#${cCol.clone().multiplyScalar(0.54).getHexString()}`);
  hCtx.fillStyle = crG;
  hCtx.beginPath();
  hCtx.arc(192, 188, 118, 0, Math.PI * 2);
  hCtx.fill();

  if (opts.hatType === 'none') {
    // Rich multi-layer hair crown whorl, curved locks & anisotropic sheen band
    for (let i = 0; i < 320; i++) {
      const a = (i / 320) * Math.PI * 2 + (rng() - 0.5) * 0.08;
      const r0 = 8 + rng() * 20;
      const r1 = 102 + rng() * 18;
      hCtx.strokeStyle =
        rng() > 0.44 ? 'rgba(255,255,255,0.12)' : 'rgba(0,0,0,0.26)';
      hCtx.lineWidth = 1.6 + rng() * 2.1;
      hCtx.beginPath();
      hCtx.moveTo(192 + Math.cos(a) * r0, 178 + Math.sin(a) * r0);
      hCtx.quadraticCurveTo(
        192 + Math.cos(a + 0.19) * 66,
        182 + Math.sin(a + 0.19) * 66,
        192 + Math.cos(a) * r1,
        188 + Math.sin(a) * r1,
      );
      hCtx.stroke();
    }
    // Natural anisotropic halo sheen across hair
    hCtx.strokeStyle = 'rgba(255,255,255,0.16)';
    hCtx.lineWidth = 14;
    hCtx.beginPath();
    hCtx.arc(192, 188, 66, Math.PI * 1.15, Math.PI * 1.85);
    hCtx.stroke();
    // Hair parting line exposing subtle scalp
    hCtx.strokeStyle = 'rgba(222,188,160,0.38)';
    hCtx.lineWidth = 4;
    hCtx.beginPath();
    hCtx.moveTo(192, 134);
    hCtx.lineTo(188, 224);
    hCtx.stroke();
  } else if (opts.hatType === 'cap') {
    // Curved stitched visor brim facing forward (+Z)
    const brimG = hCtx.createLinearGradient(192, 232, 192, 344);
    brimG.addColorStop(0, `#${cCol.clone().multiplyScalar(0.95).getHexString()}`);
    brimG.addColorStop(1, `#${cCol.clone().multiplyScalar(0.58).getHexString()}`);
    hCtx.fillStyle = brimG;
    hCtx.beginPath();
    hCtx.ellipse(192, 266, 100, 76, 0, 0.08, Math.PI - 0.08);
    hCtx.fill();
    // Concentric brim stitch arcs
    hCtx.strokeStyle = 'rgba(255,255,255,0.16)';
    hCtx.lineWidth = 2;
    for (const ry of [60, 68]) {
      hCtx.beginPath();
      hCtx.ellipse(192, 266, 90, ry, 0, 0.16, Math.PI - 0.16);
      hCtx.stroke();
    }
    // 6-panel cap seam stitching & eyelets
    hCtx.strokeStyle = 'rgba(255,255,255,0.18)';
    hCtx.lineWidth = 3;
    for (let s = 0; s < 6; s++) {
      const sa = (s / 6) * Math.PI * 2;
      hCtx.beginPath();
      hCtx.moveTo(192, 188);
      hCtx.lineTo(192 + Math.cos(sa) * 116, 188 + Math.sin(sa) * 116);
      hCtx.stroke();
      const ea = sa + Math.PI / 6;
      hCtx.fillStyle = 'rgba(0,0,0,0.45)';
      hCtx.beginPath();
      hCtx.arc(192 + Math.cos(ea) * 58, 188 + Math.sin(ea) * 58, 4, 0, Math.PI * 2);
      hCtx.fill();
    }
    // Top button
    hCtx.fillStyle = `#${cCol.clone().multiplyScalar(1.28).getHexString()}`;
    hCtx.beginPath();
    hCtx.arc(192, 188, 13, 0, Math.PI * 2);
    hCtx.fill();
    hCtx.strokeStyle = 'rgba(0,0,0,0.35)';
    hCtx.lineWidth = 2;
    hCtx.stroke();
  } else {
    // Ribbed knit cuffed beanie
    for (let i = 0; i < 56; i++) {
      const a = (i / 56) * Math.PI * 2;
      hCtx.strokeStyle = i % 2 === 0 ? 'rgba(255,255,255,0.14)' : 'rgba(0,0,0,0.26)';
      hCtx.lineWidth = 5;
      hCtx.beginPath();
      hCtx.moveTo(192 + Math.cos(a) * 14, 188 + Math.sin(a) * 14);
      hCtx.lineTo(192 + Math.cos(a) * 116, 188 + Math.sin(a) * 116);
      hCtx.stroke();
    }
    // Folded brim cuff ring
    hCtx.strokeStyle = 'rgba(0,0,0,0.28)';
    hCtx.lineWidth = 8;
    hCtx.beginPath();
    hCtx.arc(192, 188, 92, 0, Math.PI * 2);
    hCtx.stroke();
  }

  // 4) Stitched overhead sneaker/derby shoe & trouser cuff alpha card (192×384)
  const [sC, sCtx] = makeCanvas(192, 384);
  sCtx.clearRect(0, 0, 192, 384);
  // Rubber outsole/midsole rim
  sCtx.fillStyle = opts.seed % 2 === 0 ? '#d8dde2' : '#3a3e44';
  sCtx.beginPath();
  sCtx.ellipse(96, 202, 62, 138, 0, 0, Math.PI * 2);
  sCtx.fill();
  // Shoe leather/mesh upper
  const shoeG = sCtx.createRadialGradient(96, 240, 12, 96, 198, 128);
  shoeG.addColorStop(0, '#32363c');
  shoeG.addColorStop(1, '#14161a');
  sCtx.fillStyle = shoeG;
  sCtx.beginPath();
  sCtx.ellipse(96, 198, 54, 126, 0, 0, Math.PI * 2);
  sCtx.fill();
  // Vamp stitch arc & toe specular sheen
  sCtx.strokeStyle = 'rgba(255,255,255,0.2)';
  sCtx.lineWidth = 2.5;
  sCtx.setLineDash([5, 4]);
  sCtx.beginPath();
  sCtx.ellipse(96, 248, 38, 44, 0, Math.PI * 1.1, Math.PI * 1.9);
  sCtx.stroke();
  sCtx.setLineDash([]);
  sCtx.fillStyle = 'rgba(255,255,255,0.16)';
  sCtx.beginPath();
  sCtx.ellipse(96, 268, 32, 38, 0, 0, Math.PI * 2);
  sCtx.fill();
  // Crisscrossed shoelaces + eyelets
  sCtx.strokeStyle = 'rgba(220,226,232,0.52)';
  sCtx.lineWidth = 4;
  for (let ly = 162; ly <= 222; ly += 15) {
    sCtx.beginPath();
    sCtx.moveTo(68, ly);
    sCtx.lineTo(124, ly + 8);
    sCtx.moveTo(124, ly);
    sCtx.lineTo(68, ly + 8);
    sCtx.stroke();
  }
  // Trouser cuff overlapping heel with contact AO shadow
  sCtx.fillStyle = 'rgba(0,0,0,0.4)';
  sCtx.beginPath();
  sCtx.ellipse(96, 134, 64, 66, 0, 0, Math.PI * 2);
  sCtx.fill();
  sCtx.fillStyle = `#${pCol.getHexString()}`;
  sCtx.beginPath();
  sCtx.ellipse(96, 122, 62, 64, 0, 0, Math.PI * 2);
  sCtx.fill();
  sCtx.strokeStyle = 'rgba(0,0,0,0.28)';
  sCtx.lineWidth = 4;
  sCtx.stroke();

  const bodyTopTex = configureTexture(bC, true, opts.anisotropy, 1, 1, THREE.ClampToEdgeWrapping);
  const bodyObliqueTex = configureTexture(oC, true, opts.anisotropy, 1, 1, THREE.ClampToEdgeWrapping);
  const headTopTex = configureTexture(hC, true, opts.anisotropy, 1, 1, THREE.ClampToEdgeWrapping);
  const shoeTex = configureTexture(sC, true, opts.anisotropy, 1, 1, THREE.ClampToEdgeWrapping);

  return {
    bodyTopTex,
    bodyObliqueTex,
    headTopTex,
    shoeTex,
    dispose: () => {
      bodyTopTex.dispose();
      bodyObliqueTex.dispose();
      headTopTex.dispose();
      shoeTex.dispose();
    },
  };
}


