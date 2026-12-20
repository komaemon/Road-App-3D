import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import type { FlowerPalette, GuardrailColor, SeasonMode } from '../types/config';
import {
  buildPedestrianCardTextures,
  buildPedSignalIconTexture,
  buildRadialGlowTexture,
  buildUmbrellaCanopyTexture,
} from './proceduralTextures';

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

/** Builds a smooth beveled rounded-rectangle extruded geometry (die-cast aluminum signal shell) */
function buildRoundedHousingGeometry(width: number, height: number, depth: number, radius: number): THREE.ExtrudeGeometry {
  const hw = width * 0.5;
  const hh = height * 0.5;
  const r = Math.min(radius, hw * 0.45, hh * 0.45);
  const shape = new THREE.Shape();
  shape.moveTo(-hw + r, -hh);
  shape.lineTo(hw - r, -hh);
  shape.quadraticCurveTo(hw, -hh, hw, -hh + r);
  shape.lineTo(hw, hh - r);
  shape.quadraticCurveTo(hw, hh, hw - r, hh);
  shape.lineTo(-hw + r, hh);
  shape.quadraticCurveTo(-hw, hh, -hw, hh - r);
  shape.lineTo(-hw, -hh + r);
  shape.quadraticCurveTo(-hw, -hh, -hw + r, -hh);

  const geo = new THREE.ExtrudeGeometry(shape, {
    depth: Math.max(0.04, depth - 0.05),
    bevelEnabled: true,
    bevelThickness: 0.025,
    bevelSize: 0.022,
    bevelSegments: 4,
    curveSegments: 12,
  });
  geo.center();
  return geo;
}

export interface SharedSignalLensTextures {
  green: { map: THREE.CanvasTexture; emissiveMap: THREE.CanvasTexture };
  yellow: { map: THREE.CanvasTexture; emissiveMap: THREE.CanvasTexture };
  red: { map: THREE.CanvasTexture; emissiveMap: THREE.CanvasTexture };
}

export interface SharedBarkTextures {
  albedo: THREE.Texture;
  normal: THREE.CanvasTexture;
  roughness?: THREE.CanvasTexture;
}

export interface StreetTreeFoliageSets {
  inner: THREE.Texture[];
  mid: THREE.Texture[];
  outer: THREE.Texture[];
}

export interface StreetTreeRig {
  group: THREE.Group;
  setLighting: (sunPower: number, nightMix: number, wetness: number, sunHex: number) => void;
  dispose: () => void;
}

export interface SharedPropTextures {
  housingMetal?: { map: THREE.Texture; roughnessMap?: THREE.Texture };
  galvanized?: { map: THREE.Texture; roughnessMap?: THREE.Texture; normalMap?: THREE.Texture };
  streetLampOptic?: { map: THREE.Texture; emissiveMap: THREE.Texture; roughnessMap: THREE.Texture };
  guardrail?: { map: THREE.Texture; roughnessMap?: THREE.Texture; normalMap?: THREE.Texture };
  concrete?: { map: THREE.Texture; roughnessMap?: THREE.Texture };
  planterFrame?: { map: THREE.Texture; roughnessMap?: THREE.Texture; normalMap?: THREE.Texture };
  soil?: THREE.Texture;
  cubicleFront?: THREE.Texture;
  fabricOverride?: THREE.Texture;
  umbrellaOverride?: THREE.Texture;
  headOverride?: THREE.Texture;
  shoeOverride?: THREE.Texture;
}

export interface VehicleSignalRig {
  group: THREE.Group;
  tiltPivot: THREE.Group;
  lenses: {
    red: THREE.MeshStandardMaterial;
    yellow: THREE.MeshStandardMaterial;
    green: THREE.MeshStandardMaterial;
  };
  halos: {
    red: THREE.MeshBasicMaterial;
    yellow: THREE.MeshBasicMaterial;
    green: THREE.MeshBasicMaterial;
  };
  setPhase: (phase: 'green' | 'yellow' | 'red', glowMul?: number) => void;
  setTilt: (radUp: number) => void;
  dispose: () => void;
}

/**
 * Builds a photorealistic Japanese horizontal cantilever vehicle traffic signal with
 * slim galvanized pipe, flanged bolt base, clamp brace, rounded die-cast aluminum housing,
 * deep parabolic visors (庇), Fresnel micro-prism optical lenses, curved glass domes,
 * non-blown-out emissive core, and restrained optical halos.
 *
 * Local forward direction of lenses is +X (facing traffic coming toward -X).
 * Local arm extends toward -Z (over the roadway).
 */
export function createVehicleTrafficLightRig(
  glowTex: THREE.Texture,
  armReach = 2.5,
  poleHeight = 4.9,
  lensTextures?: SharedSignalLensTextures,
  propTex?: SharedPropTextures,
): VehicleSignalRig {
  const group = new THREE.Group();
  const disposables: Array<{ dispose: () => void }> = [];

  const poleMat = new THREE.MeshStandardMaterial({
    color: propTex?.galvanized ? 0xaab0b6 : 0x7c848c,
    map: propTex?.galvanized?.map || null,
    roughnessMap: propTex?.galvanized?.roughnessMap || null,
    roughness: propTex?.galvanized?.roughnessMap ? 1.0 : 0.38,
    metalness: 0.72,
    envMapIntensity: 0.85,
  });
  const housingMat = new THREE.MeshStandardMaterial({
    color: propTex?.housingMetal ? 0xffffff : 0x262c34,
    map: propTex?.housingMetal?.map || null,
    roughnessMap: propTex?.housingMetal?.roughnessMap || null,
    roughness: propTex?.housingMetal?.roughnessMap ? 1.0 : 0.48,
    metalness: 0.56,
    envMapIntensity: 0.75,
  });
  const visorMat = new THREE.MeshStandardMaterial({
    color: 0x111519,
    map: propTex?.housingMetal?.map || null,
    roughnessMap: propTex?.housingMetal?.roughnessMap || null,
    roughness: propTex?.housingMetal?.roughnessMap ? 1.0 : 0.84,
    metalness: 0.28,
    envMapIntensity: 0.52,
    side: THREE.DoubleSide,
  });
  const concreteMat = new THREE.MeshStandardMaterial({
    color: propTex?.concrete ? 0xd8dce0 : 0x8d9399,
    map: propTex?.concrete?.map || null,
    roughnessMap: propTex?.concrete?.roughnessMap || null,
    roughness: propTex?.concrete?.roughnessMap ? 1.0 : 0.92,
    metalness: 0.02,
    envMapIntensity: 0.5,
  });
  const boltMat = new THREE.MeshStandardMaterial({
    color: 0x454c54,
    roughness: 0.42,
    metalness: 0.76,
    envMapIntensity: 0.8,
  });
  disposables.push(poleMat, housingMat, visorMat, concreteMat, boltMat);

  // Subtle ground contact AO shadow disc around plinth
  const aoGeo = new THREE.PlaneGeometry(1.12, 1.12);
  aoGeo.rotateX(-Math.PI / 2);
  const aoMat = new THREE.MeshBasicMaterial({
    map: glowTex,
    color: 0x05070a,
    transparent: true,
    opacity: 0.38,
    depthWrite: false,
  });
  const ao = new THREE.Mesh(aoGeo, aoMat);
  ao.position.y = 0.008;
  group.add(ao);
  disposables.push(aoGeo, aoMat);

  // Flanged base pad with anchor bolts
  const plinthGeo = new THREE.CylinderGeometry(0.22, 0.27, 0.13, 14);
  const plinth = new THREE.Mesh(plinthGeo, concreteMat);
  plinth.position.y = 0.065;
  plinth.castShadow = true;
  plinth.receiveShadow = true;
  group.add(plinth);
  disposables.push(plinthGeo);

  const flangeGeo = new THREE.CylinderGeometry(0.175, 0.175, 0.045, 14);
  const flange = new THREE.Mesh(flangeGeo, poleMat);
  flange.position.y = 0.15;
  flange.castShadow = true;
  group.add(flange);
  disposables.push(flangeGeo);

  const boltGeo = new THREE.CylinderGeometry(0.015, 0.015, 0.038, 6);
  disposables.push(boltGeo);
  for (let i = 0; i < 4; i++) {
    const a = (i / 4) * Math.PI * 2 + Math.PI * 0.25;
    const bolt = new THREE.Mesh(boltGeo, boltMat);
    bolt.position.set(Math.cos(a) * 0.135, 0.18, Math.sin(a) * 0.135);
    group.add(bolt);
  }

  // Slim tapered galvanized steel pipe
  const poleGeo = new THREE.CylinderGeometry(0.068, 0.105, poleHeight, 16);
  const pole = new THREE.Mesh(poleGeo, poleMat);
  pole.position.y = poleHeight * 0.5 + 0.1;
  pole.castShadow = true;
  pole.receiveShadow = true;
  group.add(pole);
  disposables.push(poleGeo);

  const capGeo = new THREE.SphereGeometry(0.074, 12, 8);
  const cap = new THREE.Mesh(capGeo, poleMat);
  cap.position.y = poleHeight + 0.1;
  group.add(cap);
  disposables.push(capGeo);

  // Slim horizontal cantilever pipe arm + collar clamps
  const armY = poleHeight - 0.26;
  const armGeo = new THREE.CylinderGeometry(0.038, 0.052, armReach, 12);
  armGeo.rotateX(Math.PI / 2);
  const arm = new THREE.Mesh(armGeo, poleMat);
  arm.position.set(0, armY, -armReach * 0.5);
  arm.castShadow = true;
  group.add(arm);
  disposables.push(armGeo);

  const collarGeo = new THREE.CylinderGeometry(0.09, 0.09, 0.14, 14);
  const collarTop = new THREE.Mesh(collarGeo, boltMat);
  collarTop.position.set(0, armY, 0);
  group.add(collarTop);
  const collarLow = new THREE.Mesh(collarGeo, boltMat);
  collarLow.position.set(0, armY - 0.72, 0);
  group.add(collarLow);
  disposables.push(collarGeo);

  // Slender lower diagonal brace strut
  const braceLen = Math.hypot(armReach * 0.56, 0.7);
  const braceGeo = new THREE.CylinderGeometry(0.021, 0.026, braceLen, 10);
  const brace = new THREE.Mesh(braceGeo, poleMat);
  brace.position.set(0, armY - 0.36, -armReach * 0.28);
  brace.rotation.x = Math.atan2(armReach * 0.56, 0.7);
  brace.castShadow = true;
  group.add(brace);
  disposables.push(braceGeo);

  // Swivel mounting bracket connecting arm end to rounded housing
  const clampGeo = new THREE.BoxGeometry(0.16, 0.12, 0.14);
  const clamp = new THREE.Mesh(clampGeo, boltMat);
  clamp.position.set(0.03, armY, -armReach + 0.16);
  group.add(clamp);
  disposables.push(clampGeo);

  // Tilt pivot for clear top-down readability
  const tiltPivot = new THREE.Group();
  tiltPivot.position.set(0.11, armY, -armReach + 0.38);
  group.add(tiltPivot);

  // Rounded beveled die-cast aluminum housing (oriented along Z, lens faces +X)
  const headW = 1.24;
  const headH = 0.42;
  const headD = 0.19;
  const housingGeo = buildRoundedHousingGeometry(headW, headH, headD, 0.17);
  housingGeo.rotateY(Math.PI / 2);
  const housing = new THREE.Mesh(housingGeo, housingMat);
  housing.castShadow = true;
  housing.receiveShadow = true;
  tiltPivot.add(housing);
  disposables.push(housingGeo);

  // Rear weather-seal plate & louver seam
  const backPlateGeo = buildRoundedHousingGeometry(headW * 0.94, headH * 0.88, 0.05, 0.12);
  backPlateGeo.rotateY(Math.PI / 2);
  const backPlate = new THREE.Mesh(backPlateGeo, boltMat);
  backPlate.position.x = -headD * 0.48;
  tiltPivot.add(backPlate);
  disposables.push(backPlateGeo);

  // Recessed rubber gasket wells + Fresnel micro-prism lenses + curved glass dome + deep parabolic visors
  const wellGeo = new THREE.CylinderGeometry(0.156, 0.156, 0.032, 26);
  wellGeo.rotateZ(Math.PI / 2);
  const wellMat = new THREE.MeshStandardMaterial({ color: 0x090b0e, roughness: 0.78, metalness: 0.25 });

  const lensGeo = new THREE.CircleGeometry(0.144, 28);
  lensGeo.rotateY(Math.PI / 2);

  const domeGeo = new THREE.SphereGeometry(0.144, 20, 12, 0, Math.PI * 2, 0, Math.PI * 0.42);
  domeGeo.rotateZ(-Math.PI / 2);
  const glassMat = new THREE.MeshPhysicalMaterial({
    color: 0xffffff,
    roughness: 0.06,
    metalness: 0.08,
    transparent: true,
    opacity: 0.26,
    clearcoat: 1.0,
    clearcoatRoughness: 0.04,
    depthWrite: false,
  });

  // Deep parabolic sun visor hood curving around upper 200° of lens
  const visorGeo = new THREE.CylinderGeometry(0.164, 0.152, 0.26, 26, 1, true, Math.PI * 0.08, Math.PI * 0.84);
  visorGeo.rotateZ(-Math.PI / 2);

  const haloGeo = new THREE.PlaneGeometry(0.62, 0.62);
  haloGeo.rotateY(Math.PI / 2);
  disposables.push(wellGeo, wellMat, lensGeo, domeGeo, glassMat, visorGeo, haloGeo);

  const makeLensMat = (key: 'green' | 'yellow' | 'red', baseCol: number) => {
    const tex = lensTextures?.[key];
    return new THREE.MeshStandardMaterial({
      color: 0xffffff,
      map: tex?.map || null,
      emissive: baseCol,
      emissiveMap: tex?.emissiveMap || null,
      emissiveIntensity: 0.02,
      roughness: 0.16,
      metalness: 0.12,
      envMapIntensity: 0.95,
    });
  };

  const lenses = {
    green: makeLensMat('green', 0x16eab8),
    yellow: makeLensMat('yellow', 0xffbf1c),
    red: makeLensMat('red', 0xf73636),
  };
  disposables.push(lenses.green, lenses.yellow, lenses.red);

  const makeHaloMat = (col: number) =>
    new THREE.MeshBasicMaterial({
      map: glowTex,
      color: col,
      transparent: true,
      opacity: 0.0,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      side: THREE.DoubleSide,
    });

  const halos = {
    green: makeHaloMat(0x28f2c4),
    yellow: makeHaloMat(0xffc938),
    red: makeHaloMat(0xff4747),
  };
  disposables.push(halos.green, halos.yellow, halos.red);

  const positions: Array<{ key: 'green' | 'yellow' | 'red'; z: number }> = [
    { key: 'green', z: 0.39 },
    { key: 'yellow', z: 0 },
    { key: 'red', z: -0.39 },
  ];

  // Restrained optical edge indicator peeking gently from visor rim for pure 90° top-down recognition
  const topBeadGeo = new THREE.CylinderGeometry(0.032, 0.032, 0.18, 10);
  topBeadGeo.rotateX(Math.PI / 2);
  disposables.push(topBeadGeo);

  for (const p of positions) {
    const well = new THREE.Mesh(wellGeo, wellMat);
    well.position.set(headD * 0.5, 0, p.z);
    tiltPivot.add(well);

    const lens = new THREE.Mesh(lensGeo, lenses[p.key]);
    lens.position.set(headD * 0.5 + 0.018, 0, p.z);
    tiltPivot.add(lens);

    const dome = new THREE.Mesh(domeGeo, glassMat);
    dome.scale.set(0.3, 1, 1);
    dome.position.set(headD * 0.5 + 0.013, 0, p.z);
    tiltPivot.add(dome);

    const visor = new THREE.Mesh(visorGeo, visorMat);
    visor.position.set(headD * 0.5 + 0.115, 0.01, p.z);
    visor.rotation.x = Math.PI * 0.5;
    visor.castShadow = true;
    tiltPivot.add(visor);

    const halo = new THREE.Mesh(haloGeo, halos[p.key]);
    halo.position.set(headD * 0.5 + 0.085, 0, p.z);
    tiltPivot.add(halo);

    const topBead = new THREE.Mesh(topBeadGeo, lenses[p.key]);
    topBead.position.set(headD * 0.5 + 0.024, headH * 0.5 - 0.012, p.z);
    tiltPivot.add(topBead);
  }

  const setPhase = (phase: 'green' | 'yellow' | 'red', glowMul = 1.0) => {
    const keys: Array<'green' | 'yellow' | 'red'> = ['green', 'yellow', 'red'];
    const g = THREE.MathUtils.clamp(glowMul, 0, 2.0);
    for (const k of keys) {
      const on = k === phase;
      // Non-blown-out optical core with crisp dark smoked glass when OFF; adapts cleanly at masterBrightness=0
      lenses[k].emissiveIntensity = on ? 1.55 * g : 0.02 * g;
      lenses[k].color.setHex(on ? (g < 0.4 ? 0x626a72 : 0xe5eaee) : 0x5c6268);
      halos[k].opacity = on ? 0.18 * THREE.MathUtils.clamp(g, 0, 1.35) : 0.0;
    }
  };

  const setTilt = (radUp: number) => {
    tiltPivot.rotation.z = THREE.MathUtils.clamp(radUp, 0, THREE.MathUtils.degToRad(36));
  };

  setPhase('green');

  return {
    group,
    tiltPivot,
    lenses,
    halos,
    setPhase,
    setTilt,
    dispose: () => disposables.forEach((d) => d.dispose()),
  };
}

export interface PedSignalRig {
  group: THREE.Group;
  tiltPivot: THREE.Group;
  setState: (state: 'walk' | 'blink' | 'stop', blinkOn: boolean, glowMul?: number) => void;
  setTilt: (radUp: number) => void;
  dispose: () => void;
}

/**
 * Builds a photorealistic rounded die-cast Japanese pedestrian signal with
 * 256×256 LED micro-dot pictograms, deep sun visors, slim galvanized pipe,
 * smoked glass specular reflections, and restrained optical glow halos.
 */
export function createPedestrianSignalRig(
  glowTex: THREE.Texture,
  poleHeight = 2.75,
  propTex?: SharedPropTextures,
  mounted = false,
): PedSignalRig {
  const group = new THREE.Group();
  const disposables: Array<{ dispose: () => void }> = [];

  const poleMat = new THREE.MeshStandardMaterial({
    color: propTex?.galvanized ? 0xaab0b6 : 0x7c848c,
    map: propTex?.galvanized?.map || null,
    roughnessMap: propTex?.galvanized?.roughnessMap || null,
    roughness: propTex?.galvanized?.roughnessMap ? 1.0 : 0.4,
    metalness: 0.72,
    envMapIntensity: 0.85,
  });
  const housingMat = new THREE.MeshStandardMaterial({
    color: propTex?.housingMetal ? 0xffffff : 0x262c34,
    map: propTex?.housingMetal?.map || null,
    roughnessMap: propTex?.housingMetal?.roughnessMap || null,
    roughness: propTex?.housingMetal?.roughnessMap ? 1.0 : 0.48,
    metalness: 0.56,
    envMapIntensity: 0.75,
  });
  const visorMat = new THREE.MeshStandardMaterial({
    color: 0x13171b,
    roughness: 0.84,
    metalness: 0.2,
    envMapIntensity: 0.55,
  });
  const boltMat = new THREE.MeshStandardMaterial({ color: 0x454c54, roughness: 0.42, metalness: 0.76, envMapIntensity: 0.8 });
  disposables.push(poleMat, housingMat, visorMat, boltMat);

  if (!mounted) {
    // Standalone ground contact AO + flanged pole (used only when no vehicle signal pole exists on that side)
    const aoGeo = new THREE.PlaneGeometry(0.76, 0.76);
    aoGeo.rotateX(-Math.PI / 2);
    const aoMat = new THREE.MeshBasicMaterial({
      map: glowTex,
      color: 0x05070a,
      transparent: true,
      opacity: 0.35,
      depthWrite: false,
    });
    const ao = new THREE.Mesh(aoGeo, aoMat);
    ao.position.y = 0.008;
    group.add(ao);
    disposables.push(aoGeo, aoMat);

    const baseGeo = new THREE.CylinderGeometry(0.135, 0.17, 0.11, 12);
    const base = new THREE.Mesh(baseGeo, poleMat);
    base.position.y = 0.055;
    base.castShadow = true;
    group.add(base);
    disposables.push(baseGeo);

    const poleGeo = new THREE.CylinderGeometry(0.042, 0.056, poleHeight, 12);
    const pole = new THREE.Mesh(poleGeo, poleMat);
    pole.position.y = poleHeight * 0.5 + 0.05;
    pole.castShadow = true;
    group.add(pole);
    disposables.push(poleGeo);
  } else {
    // Dual collar clamp & short horizontal bracket arm mounting directly onto the vehicle signal's steel column
    const collarGeo = new THREE.CylinderGeometry(0.105, 0.105, 0.075, 14);
    const cTop = new THREE.Mesh(collarGeo, boltMat);
    cTop.position.set(0, poleHeight - 0.18, -0.22);
    const cBot = new THREE.Mesh(collarGeo, boltMat);
    cBot.position.set(0, poleHeight - 0.52, -0.22);
    const armGeo = new THREE.BoxGeometry(0.065, 0.05, 0.28);
    const armTop = new THREE.Mesh(armGeo, poleMat);
    armTop.position.set(0, poleHeight - 0.18, -0.09);
    const armBot = new THREE.Mesh(armGeo, poleMat);
    armBot.position.set(0, poleHeight - 0.52, -0.09);
    group.add(cTop, cBot, armTop, armBot);
    disposables.push(collarGeo, armGeo);
  }

  // Mounting clamp brackets on housing back
  const clampGeo = new THREE.CylinderGeometry(0.058, 0.058, 0.06, 10);
  const cTop = new THREE.Mesh(clampGeo, boltMat);
  cTop.position.set(0, poleHeight - 0.18, 0);
  const cBot = new THREE.Mesh(clampGeo, boltMat);
  cBot.position.set(0, poleHeight - 0.52, 0);
  group.add(cTop, cBot);
  disposables.push(clampGeo);

  const tiltPivot = new THREE.Group();
  tiltPivot.position.set(0, poleHeight - 0.34, 0.13);
  group.add(tiltPivot);

  // Rounded die-cast aluminum vertical housing
  const boxGeo = buildRoundedHousingGeometry(0.3, 0.57, 0.16, 0.065);
  const box = new THREE.Mesh(boxGeo, housingMat);
  box.castShadow = true;
  box.receiveShadow = true;
  tiltPivot.add(box);
  disposables.push(boxGeo);

  const stopTex = buildPedSignalIconTexture('stop');
  const walkTex = buildPedSignalIconTexture('walk');
  disposables.push(stopTex, walkTex);

  const stopMat = new THREE.MeshStandardMaterial({
    map: stopTex,
    emissive: 0xf24236,
    emissiveMap: stopTex,
    emissiveIntensity: 1.65,
    roughness: 0.16,
    metalness: 0.1,
  });
  const walkMat = new THREE.MeshStandardMaterial({
    map: walkTex,
    emissive: 0x1de3d8,
    emissiveMap: walkTex,
    emissiveIntensity: 0.03,
    roughness: 0.16,
    metalness: 0.1,
  });
  disposables.push(stopMat, walkMat);

  const panelGeo = new THREE.PlaneGeometry(0.225, 0.225);
  const stopPanel = new THREE.Mesh(panelGeo, stopMat);
  stopPanel.position.set(0, 0.132, 0.086);
  tiltPivot.add(stopPanel);

  const walkPanel = new THREE.Mesh(panelGeo, walkMat);
  walkPanel.position.set(0, -0.132, 0.086);
  tiltPivot.add(walkPanel);
  disposables.push(panelGeo);

  // Deeper side-lipped sun visor hoods
  const hoodTopGeo = new THREE.BoxGeometry(0.255, 0.02, 0.17);
  const hoodSideGeo = new THREE.BoxGeometry(0.018, 0.15, 0.14);
  for (const hy of [0.25, -0.014]) {
    const ht = new THREE.Mesh(hoodTopGeo, visorMat);
    ht.position.set(0, hy, 0.155);
    tiltPivot.add(ht);
    for (const sx of [-0.12, 0.12]) {
      const hs = new THREE.Mesh(hoodSideGeo, visorMat);
      hs.position.set(sx, hy - 0.068, 0.14);
      tiltPivot.add(hs);
    }
  }
  disposables.push(hoodTopGeo, hoodSideGeo);

  // Subtle top optical edge bead for 90° top-down recognition
  const dotGeo = new THREE.CylinderGeometry(0.024, 0.024, 0.15, 8);
  dotGeo.rotateZ(Math.PI / 2);
  const dotMatStop = new THREE.MeshBasicMaterial({ color: 0xf24236 });
  const dotMatWalk = new THREE.MeshBasicMaterial({ color: 0x1de3d8 });
  const topDotStop = new THREE.Mesh(dotGeo, dotMatStop);
  topDotStop.position.set(0, 0.295, 0.022);
  tiltPivot.add(topDotStop);
  const topDotWalk = new THREE.Mesh(dotGeo, dotMatWalk);
  topDotWalk.position.set(0, 0.295, 0.022);
  tiltPivot.add(topDotWalk);
  disposables.push(dotGeo, dotMatStop, dotMatWalk);

  // Restrained optical halos
  const haloGeo = new THREE.PlaneGeometry(0.46, 0.46);
  const stopHaloMat = new THREE.MeshBasicMaterial({
    map: glowTex,
    color: 0xf5483d,
    transparent: true,
    opacity: 0.24,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
  });
  const walkHaloMat = new THREE.MeshBasicMaterial({
    map: glowTex,
    color: 0x22e3dc,
    transparent: true,
    opacity: 0.0,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
  });
  const stopHalo = new THREE.Mesh(haloGeo, stopHaloMat);
  stopHalo.position.set(0, 0.132, 0.115);
  tiltPivot.add(stopHalo);
  const walkHalo = new THREE.Mesh(haloGeo, walkHaloMat);
  walkHalo.position.set(0, -0.132, 0.115);
  tiltPivot.add(walkHalo);
  disposables.push(haloGeo, stopHaloMat, walkHaloMat);

  const setState = (state: 'walk' | 'blink' | 'stop', blinkOn: boolean, glowMul = 1.0) => {
    const g = THREE.MathUtils.clamp(glowMul, 0, 2.0);
    const walkLit = state === 'walk' || (state === 'blink' && blinkOn);
    const stopLit = state === 'stop';
    walkMat.emissiveIntensity = walkLit ? 1.38 * g : 0.03 * g;
    walkMat.color.setHex(walkLit ? (g < 0.4 ? 0x606870 : 0xe6ecee) : 0x454c54);
    stopMat.emissiveIntensity = stopLit ? 1.38 * g : 0.03 * g;
    stopMat.color.setHex(stopLit ? (g < 0.4 ? 0x606870 : 0xe6ecee) : 0x454c54);
    walkHaloMat.opacity = walkLit ? 0.16 * THREE.MathUtils.clamp(g, 0, 1.35) : 0.0;
    stopHaloMat.opacity = stopLit ? 0.16 * THREE.MathUtils.clamp(g, 0, 1.35) : 0.0;
    const dotDim = THREE.MathUtils.clamp(g, 0.08, 1.0);
    dotMatStop.color.setHex(0xf24236).multiplyScalar(dotDim);
    dotMatWalk.color.setHex(0x1de3d8).multiplyScalar(dotDim);
    topDotWalk.visible = walkLit;
    topDotStop.visible = stopLit;
  };

  const setTilt = (radUp: number) => {
    tiltPivot.rotation.x = -THREE.MathUtils.clamp(radUp, 0, THREE.MathUtils.degToRad(36));
  };

  setState('stop', false);

  return {
    group,
    tiltPivot,
    setState,
    setTilt,
    dispose: () => disposables.forEach((d) => d.dispose()),
  };
}

let cachedCurvedLeafGeo: THREE.BufferGeometry | null = null;

function getCurvedFoliageCardGeo(): THREE.BufferGeometry {
  if (cachedCurvedLeafGeo) return cachedCurvedLeafGeo;
  const g = new THREE.PlaneGeometry(1, 1, 3, 3);
  const pos = g.attributes.position as THREE.BufferAttribute;
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i);
    const y = pos.getY(i);
    // Gentle dome/cup arch so clusters keep organic depth from oblique 30°-60° views
    const r2 = x * x + y * y;
    const z = (0.14 - r2 * 0.42);
    pos.setZ(i, z);
  }
  g.computeVertexNormals();
  cachedCurvedLeafGeo = g;
  return g;
}

/**
 * Generates a tapered organic branch Tube-like BufferGeometry with baked vertex colors:
 * - Ground damp/moss AO near root base
 * - Subtle underside self-AO
 * - Top-facing frost/snow mask scaled by snowAmount (zero fragile custom GLSL needed)
 */
function buildTaperedBranchGeometry(
  curve: THREE.CatmullRomCurve3,
  tubularSegs: number,
  radialSegs: number,
  rStart: number,
  rEnd: number,
  snowAmount: number,
  isTrunkOrRoot = false,
): THREE.BufferGeometry {
  const pts = curve.getPoints(tubularSegs);
  const tangents: THREE.Vector3[] = [];
  for (let i = 0; i <= tubularSegs; i++) {
    tangents.push(curve.getTangent(i / tubularSegs).normalize());
  }

  // Parallel transport frame so branches never twist awkwardly along curves
  const normals: THREE.Vector3[] = [];
  const binormals: THREE.Vector3[] = [];
  const ref = Math.abs(tangents[0].y) < 0.9 ? new THREE.Vector3(0, 1, 0) : new THREE.Vector3(1, 0, 0);
  let n0 = new THREE.Vector3().crossVectors(tangents[0], ref).normalize();
  let b0 = new THREE.Vector3().crossVectors(tangents[0], n0).normalize();
  normals.push(n0.clone());
  binormals.push(b0.clone());

  for (let i = 1; i <= tubularSegs; i++) {
    const prevT = tangents[i - 1];
    const currT = tangents[i];
    const axis = new THREE.Vector3().crossVectors(prevT, currT);
    const sinA = axis.length();
    if (sinA > 1e-5) {
      axis.divideScalar(sinA);
      const angle = Math.acos(THREE.MathUtils.clamp(prevT.dot(currT), -1, 1));
      n0 = n0.clone().applyAxisAngle(axis, angle).normalize();
    }
    b0 = new THREE.Vector3().crossVectors(currT, n0).normalize();
    normals.push(n0.clone());
    binormals.push(b0.clone());
  }

  const ringStride = radialSegs + 1;
  const vertCount = (tubularSegs + 1) * ringStride;
  const positions = new Float32Array(vertCount * 3);
  const uvs = new Float32Array(vertCount * 2);
  const colors = new Float32Array(vertCount * 3);
  const indices: number[] = [];

  const arcLen = Math.max(0.2, curve.getLength());
  const snowCol = new THREE.Color(0xeef3f9);
  const mossCol = new THREE.Color(0x475436);
  const baseTmp = new THREE.Color();
  const dirTmp = new THREE.Vector3();

  for (let i = 0; i <= tubularSegs; i++) {
    const t = i / tubularSegs;
    const p = pts[i];
    const n = normals[i];
    const b = binormals[i];
    // Slight buttress flare at trunk base
    const baseFlare = isTrunkOrRoot && t < 0.22 ? Math.pow(1 - t / 0.22, 2.0) * rStart * 0.42 : 0;
    const radius = Math.max(0.008, THREE.MathUtils.lerp(rStart, rEnd, Math.pow(t, 0.85)) + baseFlare);
    const vCoord = t * arcLen * 0.9;

    for (let j = 0; j <= radialSegs; j++) {
      const u = j / radialSegs;
      const theta = u * Math.PI * 2;
      const cosT = Math.cos(theta);
      const sinT = Math.sin(theta);

      // Subtle bark fluted irregularity on trunk base
      const flute = isTrunkOrRoot && t < 0.35 ? 1 + Math.sin(theta * 5) * 0.08 * (1 - t / 0.35) : 1;
      dirTmp
        .set(
          n.x * cosT + b.x * sinT,
          n.y * cosT + b.y * sinT,
          n.z * cosT + b.z * sinT,
        )
        .normalize();

      const vx = p.x + dirTmp.x * radius * flute;
      const vy = p.y + dirTmp.y * radius * flute;
      const vz = p.z + dirTmp.z * radius * flute;

      const idx = i * ringStride + j;
      positions[idx * 3] = vx;
      positions[idx * 3 + 1] = vy;
      positions[idx * 3 + 2] = vz;
      uvs[idx * 2] = u * (isTrunkOrRoot ? 2 : 1);
      uvs[idx * 2 + 1] = vCoord;

      // Ground AO, moss near base, slight underside shading, and upper-edge snow ridge
      const groundAO = vy < 0.65 ? THREE.MathUtils.lerp(0.68, 1.0, THREE.MathUtils.clamp(vy / 0.65, 0, 1)) : 1.0;
      const underAO = THREE.MathUtils.lerp(0.76, 1.04, THREE.MathUtils.clamp(dirTmp.y * 0.5 + 0.5, 0, 1));
      const shade = groundAO * underAO;
      baseTmp.setRGB(shade, shade * 0.99, shade * 0.97);

      if (isTrunkOrRoot && vy < 0.95) {
        const mossAmt = Math.pow(1 - Math.max(0, vy) / 0.95, 1.6) * 0.24;
        baseTmp.lerp(mossCol, mossAmt);
      }

      if (snowAmount > 0.08 && dirTmp.y > 0.22) {
        // Horizontal branches collect more snow on their top ridge than vertical trunk faces
        const slopeBias = THREE.MathUtils.clamp((dirTmp.y - 0.22) / 0.55, 0, 1);
        const snowMask = THREE.MathUtils.clamp(slopeBias * (snowAmount * 1.15), 0, 0.94);
        baseTmp.lerp(snowCol, snowMask);
      }

      colors[idx * 3] = baseTmp.r;
      colors[idx * 3 + 1] = baseTmp.g;
      colors[idx * 3 + 2] = baseTmp.b;
    }
  }

  for (let i = 0; i < tubularSegs; i++) {
    for (let j = 0; j < radialSegs; j++) {
      const a = i * ringStride + j;
      const b = (i + 1) * ringStride + j;
      const c = (i + 1) * ringStride + (j + 1);
      const d = i * ringStride + (j + 1);
      indices.push(a, b, d);
      indices.push(b, c, d);
    }
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  geo.setAttribute('uv', new THREE.BufferAttribute(uvs, 2));
  geo.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  geo.setIndex(indices);
  geo.computeVertexNormals();
  return geo;
}

/**
 * Creates a botanical street tree (v0.9.8) featuring:
 * - 4-level curved tapered skeletal structure (roots -> trunk -> primary limbs -> secondary branches -> twigs)
 * - Merged single-draw-call bark mesh with PBR maps, knots/moss & vertex-color top-snow mask
 * - 3-layer curved botanical foliage cards (inner shadow / mid primary / outer sunlit SSS-edged)
 * - Distinct seasonal silhouettes (spring sakura, summer dappled green, autumn gradient, winter bare twigs)
 * - Soft dappled canopy shadow decal & textured seasonal mulch tree pit
 */
export function createStreetTree(
  season: SeasonMode,
  snowAmount: number,
  seed: number,
  assets?: {
    bark?: SharedBarkTextures;
    foliageSets?: StreetTreeFoliageSets;
    foliageCard?: THREE.Texture;
    winterCards?: THREE.Texture[];
    winterCard?: THREE.Texture;
    pitSoil?: THREE.Texture;
    dappledShadow?: THREE.Texture;
    glowTex?: THREE.Texture;
  },
  options?: {
    branchDensity?: number;
    foliageDensity?: number;
    wetness?: number;
  },
): StreetTreeRig {
  const rng = mulberry32(seed);
  const group = new THREE.Group();
  const disposables: Array<{ dispose: () => void }> = [];

  const branchDensity = THREE.MathUtils.clamp(options?.branchDensity ?? 1.0, 0.4, 1.8);
  const foliageDensity = THREE.MathUtils.clamp(options?.foliageDensity ?? 1.0, 0.3, 1.6);
  const initWetness = THREE.MathUtils.clamp(options?.wetness ?? 0.0, 0, 1);

  // Soft dappled canopy shadow decal (木漏れ日) resting cleanly on sidewalk
  let shadowMat: THREE.MeshBasicMaterial | null = null;
  const baseShadowOpacity =
    season === 'winter'
      ? snowAmount > 0.4 ? 0.36 : 0.48
      : season === 'summer'
        ? 0.62
        : season === 'spring'
          ? 0.48
          : 0.54;
  if (assets?.dappledShadow || assets?.glowTex) {
    const aoSize = season === 'winter' ? 4.4 : 4.9 + rng() * 0.55;
    const aoGeo = new THREE.PlaneGeometry(aoSize, aoSize);
    aoGeo.rotateX(-Math.PI / 2);
    shadowMat = new THREE.MeshBasicMaterial({
      map: assets.dappledShadow || assets.glowTex,
      color: assets.dappledShadow ? 0xffffff : 0x05070a,
      transparent: true,
      opacity: baseShadowOpacity,
      depthWrite: false,
    });
    const ao = new THREE.Mesh(aoGeo, shadowMat);
    ao.position.y = 0.011;
    ao.rotation.y = rng() * Math.PI * 2;
    group.add(ao);
    disposables.push(aoGeo, shadowMat);
  }

  // Hollow 4-sided stone/concrete tree-pit curb frame around recessed bark-mulch bed
  const pitSize = 1.56;
  const curbThick = 0.11;
  const curbH = 0.072;
  const curbMat = new THREE.MeshStandardMaterial({
    color: snowAmount > 0.35 ? 0xaab4be : 0x6f7479,
    roughness: 0.9,
    metalness: 0.04,
  });
  const horizCurbGeo = new THREE.BoxGeometry(pitSize, curbH, curbThick);
  const vertCurbGeo = new THREE.BoxGeometry(curbThick, curbH, pitSize - curbThick * 2);
  const edgeOff = (pitSize - curbThick) * 0.5;
  for (const s of [-1, 1] as const) {
    const ch = new THREE.Mesh(horizCurbGeo, curbMat);
    ch.position.set(0, curbH * 0.5, s * edgeOff);
    ch.receiveShadow = true;
    ch.castShadow = true;
    group.add(ch);

    const cv = new THREE.Mesh(vertCurbGeo, curbMat);
    cv.position.set(s * edgeOff, curbH * 0.5, 0);
    cv.receiveShadow = true;
    cv.castShadow = true;
    group.add(cv);
  }
  disposables.push(horizCurbGeo, vertCurbGeo, curbMat);

  // Thin dark cast-iron inner tree grate collar framing the soil bed
  const collarGeo = new THREE.BoxGeometry(pitSize - curbThick * 1.9, 0.018, pitSize - curbThick * 1.9);
  const collarMat = new THREE.MeshStandardMaterial({
    color: snowAmount > 0.42 ? 0xcfd7e2 : 0x3b2f24,
    map: assets?.pitSoil || null,
    roughness: assets?.pitSoil ? 0.94 : 0.97,
    metalness: 0.0,
  });
  const soil = new THREE.Mesh(collarGeo, collarMat);
  soil.position.y = 0.036;
  soil.receiveShadow = true;
  group.add(soil);
  disposables.push(collarGeo, collarMat);

  // Bark PBR material with vertex-color AO/moss/top-snow mask
  const barkMat = new THREE.MeshStandardMaterial({
    color: assets?.bark ? 0xe6dcd2 : 0x564334,
    map: assets?.bark?.albedo || null,
    normalMap: assets?.bark?.normal || null,
    normalScale: new THREE.Vector2(1.15, 1.15),
    roughnessMap: assets?.bark?.roughness || null,
    roughness: 0.94,
    metalness: 0.01,
    vertexColors: true,
  });
  disposables.push(barkMat);

  // 4-level skeletal branch builder (all merged into one bark mesh per tree for crisp 60fps performance)
  const branchGeos: THREE.BufferGeometry[] = [];
  const innerAnchors: Array<{ pos: THREE.Vector3; dir: THREE.Vector3 }> = [];
  const midAnchors: Array<{ pos: THREE.Vector3; dir: THREE.Vector3 }> = [];
  const outerAnchors: Array<{ pos: THREE.Vector3; dir: THREE.Vector3 }> = [];

  const trunkH = 2.08 + rng() * 0.46;
  const leanX = (rng() - 0.5) * 0.24;
  const leanZ = (rng() - 0.5) * 0.24;
  const baseRadius = 0.215 + rng() * 0.035;
  const crownTopRadius = 0.105 + rng() * 0.018;

  const trunkCurve = new THREE.CatmullRomCurve3([
    new THREE.Vector3(0, 0.01, 0),
    new THREE.Vector3(leanX * 0.3, trunkH * 0.36, leanZ * 0.3),
    new THREE.Vector3(leanX * 0.72 + (rng() - 0.5) * 0.08, trunkH * 0.72, leanZ * 0.72 + (rng() - 0.5) * 0.08),
    new THREE.Vector3(leanX, trunkH, leanZ),
  ]);
  branchGeos.push(buildTaperedBranchGeometry(trunkCurve, 10, 10, baseRadius, crownTopRadius, snowAmount, true));

  // Level 0: Buttress root flares gripping the soil bed
  const rootCount = 4 + (rng() > 0.45 ? 1 : 0);
  for (let r = 0; r < rootCount; r++) {
    const rYaw = (r / rootCount) * Math.PI * 2 + (rng() - 0.5) * 0.38;
    const rLen = 0.42 + rng() * 0.22;
    const rCurve = new THREE.CatmullRomCurve3([
      new THREE.Vector3(Math.cos(rYaw) * baseRadius * 0.55, 0.28 + rng() * 0.12, Math.sin(rYaw) * baseRadius * 0.55),
      new THREE.Vector3(Math.cos(rYaw) * (baseRadius + rLen * 0.48), 0.10, Math.sin(rYaw) * (baseRadius + rLen * 0.48)),
      new THREE.Vector3(Math.cos(rYaw) * (baseRadius + rLen), 0.01, Math.sin(rYaw) * (baseRadius + rLen)),
    ]);
    branchGeos.push(buildTaperedBranchGeometry(rCurve, 4, 6, 0.072, 0.022, snowAmount, true));
  }

  // Level 1: Primary scaffold limbs (vase-shaped crown frame)
  const limbCount = Math.max(4, Math.round((5 + (rng() > 0.42 ? 1 : 0)) * THREE.MathUtils.lerp(0.85, 1.15, branchDensity - 0.4)));
  const goldenOffset = rng() * Math.PI * 2;
  const maxLimbCount = Math.min(8, limbCount);

  for (let i = 0; i < maxLimbCount; i++) {
    const tAttach = 0.66 + (i / maxLimbCount) * 0.30 + (rng() - 0.5) * 0.04;
    const startPt = trunkCurve.getPoint(THREE.MathUtils.clamp(tAttach, 0.62, 0.99));
    const yaw = goldenOffset + (i / maxLimbCount) * Math.PI * 2 + (rng() - 0.5) * 0.44;
    const spreadTilt = 0.58 + rng() * 0.28; // natural wide urban tree spread visible from 90° top-down
    const limbLen = 1.48 + rng() * 0.52;

    const dir1 = new THREE.Vector3(
      Math.cos(yaw) * Math.sin(spreadTilt),
      Math.cos(spreadTilt),
      Math.sin(yaw) * Math.sin(spreadTilt),
    ).normalize();

    const midPt = startPt
      .clone()
      .addScaledVector(dir1, limbLen * 0.54)
      .add(new THREE.Vector3((rng() - 0.5) * 0.14, 0.14 + rng() * 0.12, (rng() - 0.5) * 0.14));
    const tipPt = startPt
      .clone()
      .addScaledVector(dir1, limbLen)
      .add(new THREE.Vector3((rng() - 0.5) * 0.22, -0.06 + rng() * 0.24, (rng() - 0.5) * 0.22));

    const limbCurve = new THREE.CatmullRomCurve3([startPt, midPt, tipPt]);
    const limbR0 = 0.072 + rng() * 0.018;
    const limbR1 = 0.032 + rng() * 0.008;
    branchGeos.push(buildTaperedBranchGeometry(limbCurve, 6, 7, limbR0, limbR1, snowAmount, false));

    // Inner canopy shadow cluster anchored mid-way along primary limb (leaving core gaps!)
    innerAnchors.push({ pos: limbCurve.getPoint(0.68), dir: dir1.clone() });

    // Level 2: Secondary branches fanning out left/right/upward from each primary limb
    const secBaseCount = season === 'winter' ? 3 : 2 + (rng() > 0.45 ? 1 : 0);
    const secCount = Math.max(1, Math.min(4, Math.round(secBaseCount * branchDensity)));
    for (let s = 0; s < secCount; s++) {
      const sAttach = s === secCount - 1 ? 0.96 : 0.44 + (s / Math.max(1, secCount - 1)) * 0.44;
      const sOrigin = limbCurve.getPoint(THREE.MathUtils.clamp(sAttach, 0.35, 0.98));
      const fanSign = s % 2 === 0 ? 1 : -1;
      const sYaw = yaw + fanSign * (0.45 + rng() * 0.42) + (rng() - 0.5) * 0.24;
      const sTilt = 0.68 + rng() * 0.38; // wider horizontal reach for lush top-down & oblique framing
      const sLen = 0.78 + rng() * 0.46;

      const sDir = new THREE.Vector3(
        Math.cos(sYaw) * Math.sin(sTilt),
        Math.cos(sTilt),
        Math.sin(sYaw) * Math.sin(sTilt),
      ).normalize();

      const sMid = sOrigin
        .clone()
        .addScaledVector(sDir, sLen * 0.55)
        .add(new THREE.Vector3(0, 0.1 + rng() * 0.12, 0));
      // Slight graceful outer branch droop
      const sTip = sOrigin
        .clone()
        .addScaledVector(sDir, sLen)
        .add(new THREE.Vector3(0, -0.05 + rng() * 0.18, 0));

      const sCurve = new THREE.CatmullRomCurve3([sOrigin, sMid, sTip]);
      branchGeos.push(buildTaperedBranchGeometry(sCurve, 4, 5, 0.032, 0.015, snowAmount, false));

      midAnchors.push({ pos: sTip.clone(), dir: sDir.clone() });

      // Level 3: Fine terminal twigs (prominent in winter & around outer crown edges)
      const twigBase = season === 'winter' ? 2 + (rng() > 0.35 ? 1 : 0) : 1 + (rng() > 0.5 ? 1 : 0);
      const twigCount = Math.max(1, Math.min(3, Math.round(twigBase * Math.min(1.45, branchDensity))));
      for (let tw = 0; tw < twigCount; tw++) {
        const twOrigin = sCurve.getPoint(tw === 0 ? 0.96 : 0.58 + rng() * 0.32);
        const twYaw = sYaw + (tw - (twigCount - 1) * 0.5) * (0.62 + rng() * 0.32) + (rng() - 0.5) * 0.28;
        const twTilt = 0.72 + rng() * 0.52;
        const twLen = 0.42 + rng() * 0.30;
        const twDir = new THREE.Vector3(
          Math.cos(twYaw) * Math.sin(twTilt),
          Math.cos(twTilt),
          Math.sin(twYaw) * Math.sin(twTilt),
        ).normalize();
        const twTip = twOrigin
          .clone()
          .addScaledVector(twDir, twLen)
          .add(new THREE.Vector3(0, -0.08 + rng() * 0.14, 0));
        const twCurve = new THREE.CatmullRomCurve3([
          twOrigin,
          twOrigin.clone().lerp(twTip, 0.55).add(new THREE.Vector3(0, 0.06, 0)),
          twTip,
        ]);
        branchGeos.push(buildTaperedBranchGeometry(twCurve, 3, 4, 0.016, 0.008, snowAmount, false));
        outerAnchors.push({ pos: twTip.clone(), dir: twDir.clone() });
      }
    }
  }

  // Merge entire 4-level tree skeleton into ONE single draw call
  let mergedBarkGeo: THREE.BufferGeometry | null = null;
  try {
    mergedBarkGeo = mergeGeometries(branchGeos, false);
  } catch (err) {
    console.error('Street tree branch merge failed, rendering unmerged:', err);
  }
  if (mergedBarkGeo) {
    const skeletonMesh = new THREE.Mesh(mergedBarkGeo, barkMat);
    skeletonMesh.castShadow = true;
    skeletonMesh.receiveShadow = true;
    group.add(skeletonMesh);
    disposables.push(mergedBarkGeo);
    branchGeos.forEach((g) => g.dispose());
  } else {
    branchGeos.forEach((g) => {
      const m = new THREE.Mesh(g, barkMat);
      m.castShadow = true;
      m.receiveShadow = true;
      group.add(m);
      disposables.push(g);
    });
  }

  // 3-layer curved botanical foliage cards with seasonal SSS backlit sunlit tint & wet roughness response
  const leafGeo = getCurvedFoliageCardGeo();
  const sssMaterials: Array<{
    mat: THREE.MeshStandardMaterial;
    baseColor: THREE.Color;
    baseRough: number;
    sssStrength: number;
  }> = [];

  const treeHueShift = (rng() - 0.5) * 0.04;
  const treeValShift = 0.92 + rng() * 0.16;

  if (season !== 'winter') {
    const fallbackTex = assets?.foliageCard;
    const pickLayerTex = (layer: 'inner' | 'mid' | 'outer'): THREE.Texture | null => {
      const list = assets?.foliageSets?.[layer];
      if (list && list.length > 0) return list[Math.floor(rng() * list.length)];
      return fallbackTex || null;
    };

    const layerConfigs: Array<{
      layer: 'inner' | 'mid' | 'outer';
      anchors: Array<{ pos: THREE.Vector3; dir: THREE.Vector3 }>;
      baseSize: number;
      roughDry: number;
      roughWet: number;
      sssBase: number;
      alphaCut: number;
      keepProb: number;
    }> = [
      {
        layer: 'inner',
        anchors: innerAnchors,
        baseSize: 1.55,
        roughDry: 0.90,
        roughWet: 0.56,
        sssBase: 0.02,
        alphaCut: 0.42,
        keepProb: THREE.MathUtils.clamp(0.72 * foliageDensity, 0.25, 1.0),
      },
      {
        layer: 'mid',
        anchors: midAnchors,
        baseSize: 1.88,
        roughDry: 0.74,
        roughWet: 0.36,
        sssBase: 0.09,
        alphaCut: 0.37,
        keepProb: THREE.MathUtils.clamp(0.88 * foliageDensity, 0.30, 1.0),
      },
      {
        layer: 'outer',
        anchors: outerAnchors,
        baseSize: 1.52,
        roughDry: 0.58,
        roughWet: 0.24,
        sssBase: season === 'spring' ? 0.22 : season === 'autumn' ? 0.18 : 0.14,
        alphaCut: 0.34,
        keepProb: THREE.MathUtils.clamp(0.76 * foliageDensity, 0.22, 1.0),
      },
    ];

    const sssTint =
      season === 'spring'
        ? 0xffdbe8
        : season === 'autumn'
          ? 0xffb357
          : 0xaed45d;

    for (const lc of layerConfigs) {
      const cardTex = pickLayerTex(lc.layer);
      if (!cardTex) continue;

      const baseCol = new THREE.Color(0xffffff);
      baseCol.offsetHSL(treeHueShift, 0, (treeValShift - 1) * 0.28);

      const mat = new THREE.MeshStandardMaterial({
        color: baseCol.clone(),
        map: cardTex,
        alphaTest: lc.alphaCut,
        roughness: lc.roughDry,
        metalness: 0.0,
        emissive: new THREE.Color(sssTint),
        emissiveIntensity: lc.sssBase,
        side: THREE.DoubleSide,
      });
      const depthMat = new THREE.MeshDepthMaterial({
        depthPacking: THREE.RGBADepthPacking,
        map: cardTex,
        alphaTest: lc.alphaCut + 0.04,
      });
      disposables.push(mat, depthMat);
      sssMaterials.push({
        mat,
        baseColor: baseCol,
        baseRough: lc.roughDry,
        sssStrength: lc.sssBase,
      });

      const scaleBoost = THREE.MathUtils.lerp(0.8, 1.18, THREE.MathUtils.clamp((foliageDensity - 0.3) / 1.3, 0, 1));
      lc.anchors.forEach((anc, idx) => {
        if (rng() > lc.keepProb) return;
        const size = (lc.baseSize + rng() * 0.45) * scaleBoost;
        const horiz = new THREE.Mesh(leafGeo, mat);
        horiz.customDepthMaterial = depthMat;
        horiz.position.copy(anc.pos).add(
          new THREE.Vector3((rng() - 0.5) * 0.22, (lc.layer === 'outer' ? 0.06 : 0.02) + rng() * 0.14, (rng() - 0.5) * 0.22),
        );
        horiz.scale.set(size, size * (0.88 + rng() * 0.24), size * 0.72);
        // Slightly tilt outward along branch direction for natural weeping crown & non-flat 90° top-down layering
        horiz.rotation.set(
          -Math.PI * 0.5 + (anc.dir.z * 0.32) + (rng() - 0.5) * 0.38,
          (rng() - 0.5) * 0.34,
          idx * 1.37 + rng() * Math.PI,
        );
        horiz.castShadow = true;
        horiz.receiveShadow = true;
        group.add(horiz);

        // Paired angled cross-bough card on mid/outer layers gives rich volume at 30°–60° oblique pitch
        if (lc.layer !== 'inner' && rng() < (lc.layer === 'mid' ? 0.82 : 0.52) * foliageDensity) {
          const cross = new THREE.Mesh(leafGeo, mat);
          cross.customDepthMaterial = depthMat;
          cross.position.copy(horiz.position).add(new THREE.Vector3(0, -0.14, 0));
          cross.scale.set(size * 0.88, size * 0.76, size * 0.6);
          cross.rotation.set(
            (rng() - 0.5) * 0.55 - 0.15,
            Math.atan2(anc.dir.x, anc.dir.z) + (rng() - 0.5) * 1.2,
            (rng() - 0.5) * 0.4,
          );
          cross.castShadow = true;
          cross.receiveShadow = true;
          group.add(cross);
        }
      });
    }

    // Small airy crown apex tuft on top of mid branch forks (never seals off internal skeleton from 90° view)
    const apexTex = pickLayerTex('outer');
    if (apexTex && foliageDensity > 0.55) {
      const baseCol = new THREE.Color(0xffffff);
      baseCol.offsetHSL(treeHueShift, 0, (treeValShift - 1) * 0.28);
      const apexMat = new THREE.MeshStandardMaterial({
        color: baseCol.clone(),
        map: apexTex,
        alphaTest: 0.38,
        roughness: 0.6,
        metalness: 0.0,
        emissive: new THREE.Color(sssTint),
        emissiveIntensity: season === 'spring' ? 0.2 : 0.12,
        side: THREE.DoubleSide,
      });
      const apexDepth = new THREE.MeshDepthMaterial({
        depthPacking: THREE.RGBADepthPacking,
        map: apexTex,
        alphaTest: 0.42,
      });
      disposables.push(apexMat, apexDepth);
      sssMaterials.push({ mat: apexMat, baseColor: baseCol, baseRough: 0.6, sssStrength: 0.14 });

      const apexSize = (1.65 + rng() * 0.35) * THREE.MathUtils.lerp(0.85, 1.15, Math.min(1, foliageDensity));
      const apex = new THREE.Mesh(leafGeo, apexMat);
      apex.customDepthMaterial = apexDepth;
      apex.position.set(leanX + (rng() - 0.5) * 0.35, trunkH + 1.48 + rng() * 0.25, leanZ + (rng() - 0.5) * 0.35);
      apex.scale.set(apexSize, apexSize * 0.92, apexSize * 0.8);
      apex.rotation.set(-Math.PI * 0.5 + (rng() - 0.5) * 0.25, 0, rng() * Math.PI * 2);
      apex.castShadow = true;
      apex.receiveShadow = true;
      group.add(apex);
    }
  } else {
    // Winter: crisp bare 3D skeleton + frosted outer twig spray cards anchored right at twig tips
    const wCards =
      assets?.winterCards && assets.winterCards.length > 0
        ? assets.winterCards
        : assets?.winterCard
          ? [assets.winterCard]
          : [];
    if (wCards.length > 0) {
      const wMatList = wCards.map((wt) => {
        const wm = new THREE.MeshStandardMaterial({
          color: snowAmount > 0.2 ? 0xf2f6fa : 0xdad2c9,
          map: wt,
          alphaTest: 0.38,
          roughness: snowAmount > 0.2 ? 0.78 : 0.92,
          metalness: 0.0,
          side: THREE.DoubleSide,
        });
        const wd = new THREE.MeshDepthMaterial({
          depthPacking: THREE.RGBADepthPacking,
          map: wt,
          alphaTest: 0.42,
        });
        disposables.push(wm, wd);
        return { wm, wd };
      });

      const anchors = [...midAnchors, ...outerAnchors];
      anchors.forEach((anc) => {
        if (rng() > THREE.MathUtils.clamp(0.68 * branchDensity, 0.3, 0.95)) return;
        const pick = wMatList[Math.floor(rng() * wMatList.length)];
        const s = 1.05 + rng() * 0.45;
        const hCard = new THREE.Mesh(leafGeo, pick.wm);
        hCard.customDepthMaterial = pick.wd;
        hCard.scale.set(s, s, s * 0.55);
        hCard.position.copy(anc.pos);
        hCard.rotation.set(-Math.PI * 0.5 + (rng() - 0.5) * 0.45, 0, rng() * Math.PI * 2);
        hCard.castShadow = true;
        group.add(hCard);

        if (rng() > 0.45) {
          const vCard = new THREE.Mesh(leafGeo, pick.wm);
          vCard.customDepthMaterial = pick.wd;
          vCard.scale.set(s * 0.85, s * 0.8, s * 0.45);
          vCard.position.copy(anc.pos);
          vCard.rotation.set((rng() - 0.5) * 0.35, rng() * Math.PI, 0);
          vCard.castShadow = true;
          group.add(vCard);
        }
      });
    }
  }

  const barkBaseColor = new THREE.Color(assets?.bark ? 0xe6dcd2 : 0x564334);
  const sssColorTmp = new THREE.Color();

  const setLighting = (sunPower: number, nightMix: number, wetness: number, sunHex: number) => {
    const w = THREE.MathUtils.clamp(wetness, 0, 1);
    const sp = THREE.MathUtils.clamp(sunPower, 0, 2.5);
    const nm = THREE.MathUtils.clamp(nightMix, 0, 1);

    // Bark darkens & gets damper sheen in rain; dries matte otherwise
    barkMat.color.copy(barkBaseColor).multiplyScalar(THREE.MathUtils.lerp(1.0, 0.66, w));
    barkMat.roughness = THREE.MathUtils.lerp(0.94, 0.54, w * 0.82);

    // Shadow decal fades naturally at night / pitch black
    if (shadowMat) {
      shadowMat.opacity = baseShadowOpacity * THREE.MathUtils.lerp(1.0, 0.14, nm) * Math.min(1, sp * 0.9 + 0.1);
    }

    // SSS sunlit warm backlit glow + wet leaf darkening/gloss (completely zero when masterBrightness === 0)
    sssColorTmp.setHex(sunHex);
    const warmTarget = season === 'spring' ? 0xffd6e6 : season === 'autumn' ? 0xffad4f : 0xb2d85a;
    sssColorTmp.lerp(new THREE.Color(warmTarget), 0.58);

    for (const entry of sssMaterials) {
      entry.mat.color.copy(entry.baseColor).multiplyScalar(THREE.MathUtils.lerp(1.0, 0.72, w));
      entry.mat.roughness = THREE.MathUtils.lerp(entry.baseRough, Math.max(0.22, entry.baseRough * 0.48), w * 0.85);
      entry.mat.emissive.copy(sssColorTmp);
      entry.mat.emissiveIntensity = entry.sssStrength * sp * (1 - nm * 0.95) * (1 - w * 0.45);
    }
  };

  setLighting(1.0, 0.0, initWetness, 0xfff3d6);

  return {
    group,
    setLighting,
    dispose: () => disposables.forEach((d) => d.dispose()),
  };
}

/**
 * Creates a sidewalk concrete planter / flowerbed with thin hollow frame walls,
 * recessed granular soil bed, multi-layer botanical alpha cards (crossed vertical strips
 * & low top-down leaf/blossom canopy cards with dappled cast shadows), contact AO,
 * wet darkening, and natural snow dusting.
 */
export function createPlanter(
  _palette: FlowerPalette,
  snowAmount: number,
  wetness: number,
  seed: number,
  glowTex?: THREE.Texture,
  plantCardTex?: THREE.Texture,
  propTex?: SharedPropTextures,
): {
  group: THREE.Group;
  dispose: () => void;
} {
  const rng = mulberry32(seed);
  const group = new THREE.Group();
  const disposables: Array<{ dispose: () => void }> = [];

  // Subtle ground contact AO shadow under planter
  if (glowTex) {
    const aoGeo = new THREE.PlaneGeometry(2.62, 1.28);
    aoGeo.rotateX(-Math.PI / 2);
    const aoMat = new THREE.MeshBasicMaterial({
      map: glowTex,
      color: 0x05070a,
      transparent: true,
      opacity: 0.36,
      depthWrite: false,
    });
    const ao = new THREE.Mesh(aoGeo, aoMat);
    ao.position.y = 0.008;
    group.add(ao);
    disposables.push(aoGeo, aoMat);
  }

  const len = 2.08;
  const wid = 0.78;
  const wallH = 0.34;
  const wallT = 0.056;

  const frameTex = propTex?.planterFrame || propTex?.concrete;
  const frameNormal = propTex?.planterFrame?.normalMap || null;
  const wallTint = propTex?.planterFrame ? 0xffffff : THREE.MathUtils.lerp(0x9a9ea0, 0x5c6266, wetness * 0.5);
  const wallMat = new THREE.MeshStandardMaterial({
    color: wallTint,
    map: frameTex?.map || null,
    roughnessMap: frameTex?.roughnessMap || null,
    normalMap: frameNormal,
    normalScale: new THREE.Vector2(0.85, 0.85),
    roughness: frameTex?.roughnessMap ? 1.0 : THREE.MathUtils.lerp(0.94, 0.58, wetness),
    metalness: 0.04,
    envMapIntensity: 0.24,
  });
  const rimTint = propTex?.planterFrame ? 0xd8dadb : THREE.MathUtils.lerp(0x8c9092, 0x565c60, wetness * 0.5);
  const rimMat = new THREE.MeshStandardMaterial({
    color: rimTint,
    map: frameTex?.map || null,
    roughnessMap: frameTex?.roughnessMap || null,
    normalMap: frameNormal,
    normalScale: new THREE.Vector2(0.7, 0.7),
    roughness: frameTex?.roughnessMap ? 1.0 : THREE.MathUtils.lerp(0.9, 0.52, wetness),
    metalness: 0.04,
    envMapIntensity: 0.26,
  });
  disposables.push(wallMat, rimMat);

  // 4 thin concrete side walls (hollow frame)
  const frontBackGeo = new THREE.BoxGeometry(len, wallH, wallT);
  const leftRightGeo = new THREE.BoxGeometry(wallT, wallH, wid - wallT * 2);
  const frontWall = new THREE.Mesh(frontBackGeo, wallMat);
  frontWall.position.set(0, wallH * 0.5, (wid - wallT) * 0.5);
  const backWall = new THREE.Mesh(frontBackGeo, wallMat);
  backWall.position.set(0, wallH * 0.5, -(wid - wallT) * 0.5);
  const leftWall = new THREE.Mesh(leftRightGeo, wallMat);
  leftWall.position.set(-(len - wallT) * 0.5, wallH * 0.5, 0);
  const rightWall = new THREE.Mesh(leftRightGeo, wallMat);
  rightWall.position.set((len - wallT) * 0.5, wallH * 0.5, 0);
  frontWall.castShadow = backWall.castShadow = leftWall.castShadow = rightWall.castShadow = true;
  frontWall.receiveShadow = backWall.receiveShadow = leftWall.receiveShadow = rightWall.receiveShadow = true;
  group.add(frontWall, backWall, leftWall, rightWall);
  disposables.push(frontBackGeo, leftRightGeo);

  // Thin coping lip
  const lipFBGeo = new THREE.BoxGeometry(len + 0.045, 0.032, wallT + 0.022);
  const lipLRGeo = new THREE.BoxGeometry(wallT + 0.022, 0.032, wid - wallT * 2 + 0.018);
  const lipF = new THREE.Mesh(lipFBGeo, rimMat);
  lipF.position.set(0, wallH + 0.01, (wid - wallT) * 0.5);
  const lipB = new THREE.Mesh(lipFBGeo, rimMat);
  lipB.position.set(0, wallH + 0.01, -(wid - wallT) * 0.5);
  const lipL = new THREE.Mesh(lipLRGeo, rimMat);
  lipL.position.set(-(len - wallT) * 0.5, wallH + 0.01, 0);
  const lipR = new THREE.Mesh(lipLRGeo, rimMat);
  lipR.position.set((len - wallT) * 0.5, wallH + 0.01, 0);
  lipF.castShadow = lipB.castShadow = lipL.castShadow = lipR.castShadow = true;
  lipF.receiveShadow = lipB.receiveShadow = lipL.receiveShadow = lipR.receiveShadow = true;
  group.add(lipF, lipB, lipL, lipR);
  disposables.push(lipFBGeo, lipLRGeo);

  // Recessed organic soil bed with procedural soil/mulch/fallen-leaf texture
  const soilMat = new THREE.MeshStandardMaterial({
    color: propTex?.soil ? 0xffffff : snowAmount > 0.35 ? 0xd8e0e8 : wetness > 0.4 ? 0x221912 : 0x3f2e22,
    map: propTex?.soil || null,
    roughness: THREE.MathUtils.lerp(0.98, 0.68, wetness),
    metalness: 0,
    envMapIntensity: 0.32,
  });
  const soilGeo = new THREE.BoxGeometry(len - wallT * 2 - 0.01, 0.06, wid - wallT * 2 - 0.01);
  const soil = new THREE.Mesh(soilGeo, soilMat);
  soil.position.y = wallH - 0.06;
  soil.receiveShadow = true;
  group.add(soil);
  disposables.push(soilMat, soilGeo);

  // Multi-layer botanical foliage & blossom alpha cards
  if (plantCardTex) {
    const cardMat = new THREE.MeshStandardMaterial({
      map: plantCardTex,
      alphaTest: 0.34,
      roughness: THREE.MathUtils.lerp(0.84, 0.44, wetness),
      metalness: 0,
      side: THREE.DoubleSide,
    });
    const depthMat = new THREE.MeshDepthMaterial({
      depthPacking: THREE.RGBADepthPacking,
      map: plantCardTex,
      alphaTest: 0.38,
    });

    // 4 lengthwise vertical crossed botanical strips (rich volume from oblique angles)
    const vStripGeo = new THREE.PlaneGeometry(len - 0.14, 0.44);
    disposables.push(cardMat, depthMat, vStripGeo);
    for (let s = 0; s < 4; s++) {
      const strip = new THREE.Mesh(vStripGeo, cardMat);
      strip.customDepthMaterial = depthMat;
      strip.position.set(0, wallH + 0.14 + (s % 2) * 0.03, (s - 1.5) * 0.13);
      strip.rotation.x = (s - 1.5) * 0.2;
      strip.castShadow = true;
      strip.receiveShadow = true;
      group.add(strip);
    }

    // 2 short end-cap cross strips so side angles never appear paper-thin
    const eStripGeo = new THREE.PlaneGeometry(wid * 0.84, 0.38);
    disposables.push(eStripGeo);
    for (const ex of [-0.66, 0.66]) {
      const endCard = new THREE.Mesh(eStripGeo, cardMat);
      endCard.customDepthMaterial = depthMat;
      endCard.position.set(ex, wallH + 0.14, 0);
      endCard.rotation.y = Math.PI * 0.5 + (rng() - 0.5) * 0.16;
      endCard.castShadow = true;
      endCard.receiveShadow = true;
      group.add(endCard);
    }

    // 3 gentle tilted top-down foliage/blossom cards (lush overlapping petal depth from 90° top-down)
    const hCardGeo = new THREE.PlaneGeometry(len - 0.12, wid * 0.88);
    disposables.push(hCardGeo);
    for (let h = 0; h < 3; h++) {
      const topCard = new THREE.Mesh(hCardGeo, cardMat);
      topCard.customDepthMaterial = depthMat;
      topCard.position.set((rng() - 0.5) * 0.1, wallH + 0.09 + h * 0.075, (rng() - 0.5) * 0.06);
      topCard.rotation.x = -Math.PI * 0.5 + (h - 1) * 0.11;
      topCard.rotation.z = (h - 1) * 0.035;
      topCard.castShadow = true;
      topCard.receiveShadow = true;
      group.add(topCard);
    }
  }

  return { group, dispose: () => disposables.forEach((d) => d.dispose()) };
}

/**
 * Builds a realistic corrugated steel W-beam road guardrail run with support posts,
 * rounded end terminals, retro-reflective delineator tabs, ground contact AO,
 * wet darkening, and optional top snow cap.
 */
export function createGuardrailRun(
  length: number,
  height: number,
  colorStyle: GuardrailColor,
  wetness: number,
  snowAmount: number,
  glowTex?: THREE.Texture,
  propTex?: SharedPropTextures,
): {
  group: THREE.Group;
  dispose: () => void;
} {
  const group = new THREE.Group();
  const disposables: Array<{ dispose: () => void }> = [];

  const wet = THREE.MathUtils.clamp(wetness, 0, 1);
  const wetMul = THREE.MathUtils.lerp(1.0, 0.66, wet);
  const baseHex =
    colorStyle === 'white'
      ? 0xbec2c6
      : colorStyle === 'brown'
        ? 0x5c4738
        : colorStyle === 'dark'
          ? 0x3b4148
          : 0x9aa2a9;
  const beamColor = new THREE.Color(baseHex).multiplyScalar(wetMul);

  const isGalv = colorStyle === 'galvanized';
  const grTex = propTex?.guardrail;
  const beamMat = new THREE.MeshStandardMaterial({
    color: grTex?.map ? 0xffffff : beamColor,
    map: grTex?.map || (isGalv ? propTex?.galvanized?.map || null : null),
    roughnessMap: grTex?.roughnessMap || (isGalv ? propTex?.galvanized?.roughnessMap || null : null),
    normalMap: grTex?.normalMap || null,
    normalScale: new THREE.Vector2(0.9, 0.9),
    roughness: grTex?.roughnessMap
      ? 1.0
      : isGalv
        ? propTex?.galvanized?.roughnessMap
          ? 1.0
          : 0.44
        : THREE.MathUtils.lerp(0.62, 0.34, wet),
    metalness: isGalv ? 0.68 : colorStyle === 'dark' ? 0.44 : 0.18,
    envMapIntensity: colorStyle === 'white' ? 0.36 : 0.58,
  });
  const postMat = new THREE.MeshStandardMaterial({
    color: beamColor.clone().multiplyScalar(0.82),
    map: propTex?.galvanized?.map || null,
    roughnessMap: propTex?.galvanized?.roughnessMap || null,
    roughness: propTex?.galvanized?.roughnessMap ? 1.0 : THREE.MathUtils.lerp(0.58, 0.36, wet),
    metalness: isGalv ? 0.66 : 0.34,
    envMapIntensity: 0.46,
  });
  // Slightly dulled / road-aged retro-reflector delineators
  const reflectorMat = new THREE.MeshStandardMaterial({
    color: 0xd49622,
    emissive: 0xc27b14,
    emissiveIntensity: 0.18,
    roughness: 0.36,
    metalness: 0.14,
  });
  disposables.push(beamMat, postMat, reflectorMat);

  // Subtle ground contact AO shadow strip along guardrail run
  if (glowTex) {
    const aoGeo = new THREE.PlaneGeometry(length + 0.5, 0.58);
    aoGeo.rotateX(-Math.PI / 2);
    const aoMat = new THREE.MeshBasicMaterial({
      color: 0x05070a,
      transparent: true,
      opacity: 0.28,
      depthWrite: false,
    });
    const ao = new THREE.Mesh(aoGeo, aoMat);
    ao.position.y = 0.008;
    ao.frustumCulled = false;
    group.add(ao);
    disposables.push(aoGeo, aoMat);
  }

  // Corrugated W-beam cross-section profile extruded along X
  const beamH = Math.max(0.24, Math.min(0.36, height * 0.38));
  const beamY = height - beamH * 0.56;
  const profile = new THREE.Shape();
  const h2 = beamH * 0.5;
  profile.moveTo(0, -h2);
  profile.lineTo(0.055, -h2 * 0.65);
  profile.lineTo(0.015, 0);
  profile.lineTo(0.055, h2 * 0.65);
  profile.lineTo(0, h2);
  profile.lineTo(-0.028, h2);
  profile.lineTo(0.026, h2 * 0.62);
  profile.lineTo(-0.012, 0);
  profile.lineTo(0.026, -h2 * 0.62);
  profile.lineTo(-0.028, -h2);
  profile.closePath();

  const beamGeo = new THREE.ExtrudeGeometry(profile, {
    depth: length,
    bevelEnabled: false,
    steps: 1,
  });
  // Extrude builds along +Z; rotate so beam spans along X centered at 0
  beamGeo.rotateY(Math.PI / 2);
  beamGeo.translate(-length * 0.5, beamY, 0);

  // Align planar UVs along beam length (splice seam every 4.0m) & bottom-to-top mud splash
  const pos = beamGeo.attributes.position;
  const uvAttr = beamGeo.attributes.uv;
  if (uvAttr) {
    for (let i = 0; i < pos.count; i++) {
      const x = pos.getX(i);
      const y = pos.getY(i);
      uvAttr.setXY(i, (x + length * 0.5) / 4.0, (y - (beamY - h2)) / beamH);
    }
    uvAttr.needsUpdate = true;
  }

  const beam = new THREE.Mesh(beamGeo, beamMat);
  beam.castShadow = true;
  beam.receiveShadow = true;
  beam.frustumCulled = false;
  group.add(beam);
  disposables.push(beamGeo);

  // Curved end-terminal bullnose caps
  const capGeo = new THREE.CylinderGeometry(0.11, 0.11, beamH * 0.96, 12, 1, false, 0, Math.PI);
  disposables.push(capGeo);
  for (const end of [-1, 1] as const) {
    const cap = new THREE.Mesh(capGeo, beamMat);
    cap.position.set(end * (length * 0.5), beamY, 0.01);
    cap.rotation.y = end > 0 ? 0 : Math.PI;
    cap.castShadow = true;
    cap.frustumCulled = false;
    group.add(cap);
  }

  // Light snow ribbon along top flange when snow accumulates
  if (snowAmount > 0.15) {
    const snowMat = new THREE.MeshStandardMaterial({
      color: 0xd9e3ec,
      roughness: 0.92,
      metalness: 0,
      envMapIntensity: 0.25,
    });
    const snowGeo = new THREE.BoxGeometry(length, 0.032, 0.075);
    const snowStrip = new THREE.Mesh(snowGeo, snowMat);
    snowStrip.position.set(0, beamY + h2 + 0.014, 0.01);
    snowStrip.receiveShadow = true;
    snowStrip.frustumCulled = false;
    group.add(snowStrip);
    disposables.push(snowMat, snowGeo);
  }

  // Support posts every ~2.0m + small retro-reflectors every 4.0m (instanced for minimal draw calls)
  const postStep = 2.0;
  const postCount = Math.max(2, Math.round(length / postStep) + 1);
  const postGeo = new THREE.CylinderGeometry(0.044, 0.048, height * 0.92, 10);
  const refGeo = new THREE.BoxGeometry(0.06, 0.09, 0.025);
  disposables.push(postGeo, refGeo);

  const postInst = new THREE.InstancedMesh(postGeo, postMat, postCount);
  postInst.castShadow = true;
  postInst.receiveShadow = true;
  postInst.frustumCulled = false;

  const refIndices: number[] = [];
  const dummy = new THREE.Object3D();
  for (let i = 0; i < postCount; i++) {
    const px = -length * 0.5 + (i / (postCount - 1)) * length;
    dummy.position.set(px, height * 0.46, 0.055);
    dummy.updateMatrix();
    postInst.setMatrixAt(i, dummy.matrix);
    if (i % 2 === 0 || i === 0 || i === postCount - 1) {
      refIndices.push(i);
    }
  }
  postInst.instanceMatrix.needsUpdate = true;
  group.add(postInst);

  const refInst = new THREE.InstancedMesh(refGeo, reflectorMat, refIndices.length);
  refInst.frustumCulled = false;
  refIndices.forEach((postIdx, rIdx) => {
    const px = -length * 0.5 + (postIdx / (postCount - 1)) * length;
    dummy.position.set(px, beamY, -0.045);
    dummy.updateMatrix();
    refInst.setMatrixAt(rIdx, dummy.matrix);
  });
  refInst.instanceMatrix.needsUpdate = true;
  group.add(refInst);

  return { group, dispose: () => disposables.forEach((d) => d.dispose()) };
}

/**
 * Creates a Japanese concrete utility pole with steel crossarms, braces,
 * ceramic insulators, climbing steps, and cylindrical pole-mounted transformer.
 */
export function createUtilityPole(snowAmount: number, propTex?: SharedPropTextures): {
  group: THREE.Group;
  wireAttachY: number[];
  dispose: () => void;
} {
  const group = new THREE.Group();
  const disposables: Array<{ dispose: () => void }> = [];

  const concreteMat = new THREE.MeshStandardMaterial({
    color: propTex?.concrete ? 0xd4d8dc : 0xa4a9ae,
    map: propTex?.concrete?.map || null,
    roughnessMap: propTex?.concrete?.roughnessMap || null,
    roughness: propTex?.concrete?.roughnessMap ? 1.0 : 0.9,
    metalness: 0.03,
    envMapIntensity: 0.45,
  });
  const steelMat = new THREE.MeshStandardMaterial({
    color: propTex?.galvanized ? 0x9aa2aa : 0x5c646c,
    map: propTex?.galvanized?.map || null,
    roughnessMap: propTex?.galvanized?.roughnessMap || null,
    roughness: propTex?.galvanized?.roughnessMap ? 1.0 : 0.46,
    metalness: 0.72,
    envMapIntensity: 0.75,
  });
  const insulatorMat = new THREE.MeshStandardMaterial({ color: 0xdfe4e8, roughness: 0.28, metalness: 0.04, envMapIntensity: 0.7 });
  const transformerMat = new THREE.MeshStandardMaterial({
    color: propTex?.galvanized ? 0xb4bcc4 : 0x8d969f,
    map: propTex?.galvanized?.map || null,
    roughnessMap: propTex?.galvanized?.roughnessMap || null,
    roughness: 0.52,
    metalness: 0.5,
    envMapIntensity: 0.7,
  });
  disposables.push(concreteMat, steelMat, insulatorMat, transformerMat);

  const poleH = 8.4;
  const poleGeo = new THREE.CylinderGeometry(0.11, 0.19, poleH, 12);
  const pole = new THREE.Mesh(poleGeo, concreteMat);
  pole.position.y = poleH * 0.5;
  pole.castShadow = true;
  pole.receiveShadow = true;
  group.add(pole);
  disposables.push(poleGeo);

  // Two steel crossarms (spanning Z axis perpendicular to road)
  const armHeights = [7.6, 6.65];
  const armGeo = new THREE.BoxGeometry(0.1, 0.11, 2.2);
  const insGeo = new THREE.CylinderGeometry(0.055, 0.065, 0.16, 10);
  const braceGeo = new THREE.BoxGeometry(0.04, 0.04, 0.92);
  disposables.push(armGeo, insGeo, braceGeo);

  for (const ay of armHeights) {
    const arm = new THREE.Mesh(armGeo, steelMat);
    arm.position.set(0.16, ay, 0);
    arm.castShadow = true;
    group.add(arm);

    for (const side of [-1, 1]) {
      const brace = new THREE.Mesh(braceGeo, steelMat);
      brace.position.set(0.14, ay - 0.34, side * 0.36);
      brace.rotation.x = side * 0.8;
      group.add(brace);

      for (const iz of [0.55, 0.95]) {
        const ins = new THREE.Mesh(insGeo, insulatorMat);
        ins.position.set(0.16, ay + 0.12, side * iz);
        group.add(ins);
      }
    }
  }

  // Pole-mounted distribution transformer drum (柱上変圧器)
  const trGeo = new THREE.CylinderGeometry(0.32, 0.32, 0.88, 16);
  const tr = new THREE.Mesh(trGeo, transformerMat);
  tr.position.set(-0.34, 5.2, 0.15);
  tr.castShadow = true;
  group.add(tr);
  disposables.push(trGeo);

  const trCapGeo = new THREE.CylinderGeometry(0.35, 0.34, 0.08, 16);
  const trCap = new THREE.Mesh(trCapGeo, steelMat);
  trCap.position.set(-0.34, 5.66, 0.15);
  group.add(trCap);
  disposables.push(trCapGeo);

  // Small snow cap on transformer & crossarms
  if (snowAmount > 0.18) {
    const sMat = new THREE.MeshStandardMaterial({ color: 0xf1f5f9, roughness: 0.86 });
    const sGeo = new THREE.CylinderGeometry(0.33, 0.34, 0.05 + snowAmount * 0.08, 14);
    const cap = new THREE.Mesh(sGeo, sMat);
    cap.position.set(-0.34, 5.72 + snowAmount * 0.03, 0.15);
    group.add(cap);
    disposables.push(sMat, sGeo);
  }

  // Climbing bolt pegs along trunk
  const pegGeo = new THREE.CylinderGeometry(0.015, 0.015, 0.24, 6);
  pegGeo.rotateZ(Math.PI / 2);
  disposables.push(pegGeo);
  for (let y = 2.0; y < 6.4; y += 0.55) {
    const peg = new THREE.Mesh(pegGeo, steelMat);
    peg.position.set(y % 1.1 < 0.5 ? 0.18 : -0.18, y, 0);
    group.add(peg);
  }

  return {
    group,
    wireAttachY: [7.72, 6.77],
    dispose: () => disposables.forEach((d) => d.dispose()),
  };
}

/** Builds a sagging catenary overhead wire mesh between two world points */
export function createOverheadWire(a: THREE.Vector3, b: THREE.Vector3, sag = 0.55): THREE.Mesh {
  const mid = a.clone().lerp(b, 0.5);
  mid.y -= sag;
  const curve = new THREE.QuadraticBezierCurve3(a, mid, b);
  const geo = new THREE.TubeGeometry(curve, 16, 0.022, 5, false);
  const mat = new THREE.MeshStandardMaterial({ color: 0x1e2228, roughness: 0.72, metalness: 0.2 });
  return new THREE.Mesh(geo, mat);
}

/**
 * Creates a Japanese ground-mounted power cubicle / electrical cabinet (キュービクル / 配電盤)
 * with concrete plinth, louvered door decal, overhanging roof, contact shadow, and snow cap.
 */
export function createCubicle(
  frontTex: THREE.Texture,
  glowTex: THREE.Texture,
  snowAmount: number,
  propTex?: SharedPropTextures,
): {
  group: THREE.Group;
  dispose: () => void;
} {
  const group = new THREE.Group();
  const disposables: Array<{ dispose: () => void }> = [];

  // Ground contact shadow plane
  const shadowMat = new THREE.MeshBasicMaterial({
    map: glowTex,
    color: 0x05070a,
    transparent: true,
    opacity: 0.36,
    depthWrite: false,
  });
  const shadowGeo = new THREE.PlaneGeometry(2.3, 1.5);
  shadowGeo.rotateX(-Math.PI / 2);
  const contactShadow = new THREE.Mesh(shadowGeo, shadowMat);
  contactShadow.position.y = 0.012;
  group.add(contactShadow);
  disposables.push(shadowMat, shadowGeo);

  // Concrete plinth foundation
  const plinthMat = new THREE.MeshStandardMaterial({
    color: propTex?.concrete ? 0xc8ccd0 : 0x8f9499,
    map: propTex?.concrete?.map || null,
    roughnessMap: propTex?.concrete?.roughnessMap || null,
    roughness: propTex?.concrete?.roughnessMap ? 1.0 : 0.92,
    metalness: 0.02,
    envMapIntensity: 0.42,
  });
  const plinthGeo = new THREE.BoxGeometry(1.78, 0.22, 1.06);
  const plinth = new THREE.Mesh(plinthGeo, plinthMat);
  plinth.position.y = 0.11;
  plinth.castShadow = true;
  plinth.receiveShadow = true;
  group.add(plinth);
  disposables.push(plinthMat, plinthGeo);

  // Main cabinet body
  const sideMat = new THREE.MeshStandardMaterial({
    color: propTex?.galvanized ? 0xd2d5cf : 0xc2c5bf,
    map: propTex?.galvanized?.map || null,
    roughnessMap: propTex?.galvanized?.roughnessMap || null,
    roughness: 0.56,
    metalness: 0.36,
    envMapIntensity: 0.65,
  });
  const frontMat = new THREE.MeshStandardMaterial({
    map: propTex?.cubicleFront || frontTex,
    roughness: 0.52,
    metalness: 0.3,
    envMapIntensity: 0.65,
  });
  const bodyGeo = new THREE.BoxGeometry(1.56, 1.85, 0.88);
  const body = new THREE.Mesh(bodyGeo, [sideMat, sideMat, sideMat, sideMat, frontMat, sideMat]);
  body.position.y = 0.22 + 1.85 * 0.5;
  body.castShadow = true;
  body.receiveShadow = true;
  group.add(body);
  disposables.push(sideMat, frontMat, bodyGeo);

  // Overhanging rain-drip roof cap with galvanized zinc texture
  const roofMat = new THREE.MeshStandardMaterial({
    color: propTex?.galvanized ? 0xaab0b4 : 0x8e9396,
    map: propTex?.galvanized?.map || null,
    roughnessMap: propTex?.galvanized?.roughnessMap || null,
    roughness: 0.48,
    metalness: 0.52,
    envMapIntensity: 0.72,
  });
  const roofGeo = new THREE.BoxGeometry(1.72, 0.1, 1.04);
  const roof = new THREE.Mesh(roofGeo, roofMat);
  roof.position.y = 2.12;
  roof.castShadow = true;
  roof.receiveShadow = true;
  group.add(roof);
  disposables.push(roofMat, roofGeo);

  // Roof snow cap
  if (snowAmount > 0.12) {
    const sMat = new THREE.MeshStandardMaterial({ color: 0xf1f5f9, roughness: 0.86 });
    const sGeo = new THREE.BoxGeometry(1.66, 0.04 + snowAmount * 0.14, 0.98);
    const snowCap = new THREE.Mesh(sGeo, sMat);
    snowCap.position.y = 2.17 + snowAmount * 0.07;
    snowCap.receiveShadow = true;
    group.add(snowCap);
    disposables.push(sMat, sGeo);
  }

  return { group, dispose: () => disposables.forEach((d) => d.dispose()) };
}

export interface StreetLightRig {
  group: THREE.Group;
  headLocalOffset: THREE.Vector3;
  setLit: (on: boolean, power?: number, nightMix?: number, wetness?: number) => void;
  dispose: () => void;
}

/**
 * Creates a photorealistic Japanese LED streetlight matching the traffic signal craftsmanship:
 * concrete plinth, galvanized flange & hex anchor bolts, stepped tapered column with inspection hatch,
 * curved gooseneck tube arm with clamp collars & gusset reinforcement ribs, beveled die-cast aluminum
 * luminaire housing with cooling fins & rain-hood visor, multi-cell parabolic LED reflector optics,
 * dark smoked glass dome, restrained optical halo, and wet-responsive ground light pool.
 */
export function createStreetLight(
  lit: boolean,
  glowTex: THREE.Texture,
  propTex?: SharedPropTextures,
): StreetLightRig {
  const group = new THREE.Group();
  const disposables: Array<{ dispose: () => void }> = [];

  const poleMat = new THREE.MeshStandardMaterial({
    color: propTex?.galvanized ? 0xaab0b6 : 0x7c848c,
    map: propTex?.galvanized?.map || null,
    roughnessMap: propTex?.galvanized?.roughnessMap || null,
    normalMap: propTex?.galvanized?.normalMap || null,
    normalScale: new THREE.Vector2(0.42, 0.42),
    roughness: propTex?.galvanized?.roughnessMap ? 1.0 : 0.42,
    metalness: 0.72,
    envMapIntensity: 0.85,
  });
  const housingMat = new THREE.MeshStandardMaterial({
    color: propTex?.housingMetal ? 0xffffff : 0x262c34,
    map: propTex?.housingMetal?.map || null,
    roughnessMap: propTex?.housingMetal?.roughnessMap || null,
    roughness: propTex?.housingMetal?.roughnessMap ? 1.0 : 0.46,
    metalness: 0.58,
    envMapIntensity: 0.76,
  });
  const visorMat = new THREE.MeshStandardMaterial({
    color: 0x111519,
    map: propTex?.housingMetal?.map || null,
    roughnessMap: propTex?.housingMetal?.roughnessMap || null,
    roughness: propTex?.housingMetal?.roughnessMap ? 1.0 : 0.82,
    metalness: 0.28,
    envMapIntensity: 0.5,
  });
  const concreteMat = new THREE.MeshStandardMaterial({
    color: propTex?.concrete ? 0xd8dce0 : 0x8d9399,
    map: propTex?.concrete?.map || null,
    roughnessMap: propTex?.concrete?.roughnessMap || null,
    roughness: propTex?.concrete?.roughnessMap ? 1.0 : 0.92,
    metalness: 0.02,
    envMapIntensity: 0.48,
  });
  const boltMat = new THREE.MeshStandardMaterial({
    color: 0x3e454d,
    roughness: 0.44,
    metalness: 0.76,
    envMapIntensity: 0.8,
  });
  const gasketMat = new THREE.MeshStandardMaterial({
    color: 0x0b0e12,
    roughness: 0.82,
    metalness: 0.16,
  });
  const opticSet = propTex?.streetLampOptic;
  const opticMat = new THREE.MeshStandardMaterial({
    color: lit ? 0xf8e9cc : 0x262d36,
    map: opticSet?.map || null,
    emissive: 0xffd082,
    emissiveMap: opticSet?.emissiveMap || null,
    emissiveIntensity: lit ? 0.95 : 0,
    roughnessMap: opticSet?.roughnessMap || null,
    roughness: opticSet?.roughnessMap ? 1.0 : 0.28,
    metalness: 0.35,
    envMapIntensity: 0.92,
  });
  const glassMat = new THREE.MeshPhysicalMaterial({
    color: 0x161b22,
    roughness: 0.06,
    metalness: 0.12,
    transparent: true,
    opacity: 0.32,
    clearcoat: 1.0,
    clearcoatRoughness: 0.04,
    envMapIntensity: 1.05,
    depthWrite: false,
  });
  const haloMat = new THREE.MeshBasicMaterial({
    map: glowTex,
    color: 0xffd792,
    transparent: true,
    opacity: lit ? 0.14 : 0,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
  });
  const poolMat = new THREE.MeshBasicMaterial({
    map: glowTex,
    color: 0xffd99a,
    transparent: true,
    opacity: lit ? 0.14 : 0,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
  });
  disposables.push(
    poleMat,
    housingMat,
    visorMat,
    concreteMat,
    boltMat,
    gasketMat,
    opticMat,
    glassMat,
    haloMat,
    poolMat,
  );

  // Subtle ground contact AO shadow disc around plinth
  const aoGeo = new THREE.PlaneGeometry(1.06, 1.06);
  aoGeo.rotateX(-Math.PI / 2);
  const aoMat = new THREE.MeshBasicMaterial({
    map: glowTex,
    color: 0x05070a,
    transparent: true,
    opacity: 0.36,
    depthWrite: false,
  });
  const ao = new THREE.Mesh(aoGeo, aoMat);
  ao.position.y = 0.008;
  group.add(ao);
  disposables.push(aoGeo, aoMat);

  // Chamfered concrete plinth pad
  const plinthGeo = new THREE.CylinderGeometry(0.19, 0.24, 0.12, 14);
  const plinth = new THREE.Mesh(plinthGeo, concreteMat);
  plinth.position.y = 0.06;
  plinth.castShadow = true;
  plinth.receiveShadow = true;
  group.add(plinth);
  disposables.push(plinthGeo);

  // Galvanized base mounting flange + 4 hex anchor bolts & washers
  const flangeGeo = new THREE.CylinderGeometry(0.155, 0.165, 0.04, 14);
  const flange = new THREE.Mesh(flangeGeo, poleMat);
  flange.position.y = 0.14;
  flange.castShadow = true;
  group.add(flange);
  disposables.push(flangeGeo);

  const washerGeo = new THREE.CylinderGeometry(0.02, 0.02, 0.01, 10);
  const boltGeo = new THREE.CylinderGeometry(0.013, 0.013, 0.036, 6);
  disposables.push(washerGeo, boltGeo);
  for (let i = 0; i < 4; i++) {
    const a = (i / 4) * Math.PI * 2 + Math.PI * 0.25;
    const bx = Math.cos(a) * 0.118;
    const bz = Math.sin(a) * 0.118;
    const washer = new THREE.Mesh(washerGeo, boltMat);
    washer.position.set(bx, 0.164, bz);
    group.add(washer);
    const bolt = new THREE.Mesh(boltGeo, boltMat);
    bolt.position.set(bx, 0.178, bz);
    group.add(bolt);
  }

  // Stepped lower pole sleeve + decorative collar splice
  const lowerPoleGeo = new THREE.CylinderGeometry(0.088, 0.108, 1.55, 16);
  const lowerPole = new THREE.Mesh(lowerPoleGeo, poleMat);
  lowerPole.position.y = 0.92;
  lowerPole.castShadow = true;
  lowerPole.receiveShadow = true;
  group.add(lowerPole);
  disposables.push(lowerPoleGeo);

  const spliceCollarGeo = new THREE.CylinderGeometry(0.098, 0.102, 0.09, 16);
  const spliceCollar = new THREE.Mesh(spliceCollarGeo, boltMat);
  spliceCollar.position.y = 1.7;
  group.add(spliceCollar);
  disposables.push(spliceCollarGeo);

  // Lower inspection access hatch door + security latch bolt
  const hatchGeo = new THREE.BoxGeometry(0.09, 0.42, 0.032);
  const hatch = new THREE.Mesh(hatchGeo, boltMat);
  hatch.position.set(0, 0.92, -0.095);
  group.add(hatch);
  const latchGeo = new THREE.CylinderGeometry(0.012, 0.012, 0.02, 6);
  latchGeo.rotateX(Math.PI / 2);
  const latch = new THREE.Mesh(latchGeo, poleMat);
  latch.position.set(0.022, 1.06, -0.112);
  group.add(latch);
  disposables.push(hatchGeo, latchGeo);

  // Upper tapered galvanized steel shaft
  const upperPoleGeo = new THREE.CylinderGeometry(0.056, 0.086, 4.18, 16);
  const upperPole = new THREE.Mesh(upperPoleGeo, poleMat);
  upperPole.position.y = 3.79;
  upperPole.castShadow = true;
  upperPole.receiveShadow = true;
  group.add(upperPole);
  disposables.push(upperPoleGeo);

  const capGeo = new THREE.SphereGeometry(0.064, 12, 8);
  const cap = new THREE.Mesh(capGeo, poleMat);
  cap.position.y = 5.9;
  group.add(cap);
  disposables.push(capGeo);

  // Arm root clamping collars & triangular gusset reinforcement rib
  const armBaseY = 5.56;
  const armCollarGeo = new THREE.CylinderGeometry(0.084, 0.088, 0.14, 14);
  const collarTop = new THREE.Mesh(armCollarGeo, boltMat);
  collarTop.position.set(0, armBaseY + 0.04, 0);
  group.add(collarTop);
  const collarLow = new THREE.Mesh(armCollarGeo, boltMat);
  collarLow.position.set(0, armBaseY - 0.56, 0);
  group.add(collarLow);
  disposables.push(armCollarGeo);

  const armBoltGeo = new THREE.CylinderGeometry(0.012, 0.012, 0.19, 6);
  armBoltGeo.rotateZ(Math.PI / 2);
  const armBoltTop = new THREE.Mesh(armBoltGeo, poleMat);
  armBoltTop.position.set(0, armBaseY + 0.04, -0.075);
  group.add(armBoltTop);
  const armBoltLow = new THREE.Mesh(armBoltGeo, poleMat);
  armBoltLow.position.set(0, armBaseY - 0.56, -0.075);
  group.add(armBoltLow);
  disposables.push(armBoltGeo);

  // Curved gooseneck cantilever arm extending over the roadway (-Z)
  const armCurve = new THREE.CatmullRomCurve3([
    new THREE.Vector3(0, armBaseY, 0.0),
    new THREE.Vector3(0, armBaseY + 0.34, -0.58),
    new THREE.Vector3(0, armBaseY + 0.58, -1.28),
    new THREE.Vector3(0, armBaseY + 0.64, -1.96),
  ]);
  const armGeo = new THREE.TubeGeometry(armCurve, 18, 0.042, 10, false);
  const arm = new THREE.Mesh(armGeo, poleMat);
  arm.castShadow = true;
  group.add(arm);
  disposables.push(armGeo);

  // Diagonal gusset reinforcement brace strut + stamped rib plate at arm root
  const braceLen = Math.hypot(0.86, 0.9);
  const braceGeo = new THREE.CylinderGeometry(0.018, 0.022, braceLen, 10);
  const brace = new THREE.Mesh(braceGeo, poleMat);
  brace.position.set(0, armBaseY - 0.1, -0.42);
  brace.rotation.x = Math.atan2(0.86, 0.9);
  brace.castShadow = true;
  group.add(brace);
  disposables.push(braceGeo);

  const gussetShape = new THREE.Shape();
  gussetShape.moveTo(0, 0);
  gussetShape.lineTo(0.42, 0.24);
  gussetShape.lineTo(0, -0.34);
  gussetShape.closePath();
  const gussetGeo = new THREE.ExtrudeGeometry(gussetShape, {
    depth: 0.018,
    bevelEnabled: false,
  });
  gussetGeo.rotateY(Math.PI / 2);
  const gusset = new THREE.Mesh(gussetGeo, boltMat);
  gusset.position.set(-0.009, armBaseY + 0.02, -0.05);
  group.add(gusset);
  disposables.push(gussetGeo);

  // Swivel spigot coupler joining arm tip to die-cast aluminum luminaire head
  const headCenterY = armBaseY + 0.63;
  const headCenterZ = -2.14;
  const headLocalOffset = new THREE.Vector3(0, headCenterY - 0.08, headCenterZ);

  const spigotGeo = new THREE.CylinderGeometry(0.052, 0.058, 0.24, 12);
  spigotGeo.rotateX(Math.PI / 2);
  const spigot = new THREE.Mesh(spigotGeo, boltMat);
  spigot.position.set(0, headCenterY + 0.01, -1.9);
  group.add(spigot);
  disposables.push(spigotGeo);

  // Sleek beveled die-cast aluminum cobra/LED luminaire housing
  const headW = 0.42;
  const headH = 0.135;
  const headD = 0.68;
  const housingGeo = buildRoundedHousingGeometry(headW, headD, headH, 0.11);
  housingGeo.rotateX(Math.PI / 2);
  const housing = new THREE.Mesh(housingGeo, housingMat);
  housing.position.set(0, headCenterY + 0.03, headCenterZ);
  housing.castShadow = true;
  housing.receiveShadow = true;
  group.add(housing);
  disposables.push(housingGeo);

  // Upper heat-sink cooling fins (visible from top-down camera!)
  const finGeo = new THREE.BoxGeometry(0.022, 0.032, headD * 0.66);
  disposables.push(finGeo);
  for (let i = -3; i <= 3; i++) {
    const fin = new THREE.Mesh(finGeo, visorMat);
    fin.position.set(i * 0.044, headCenterY + 0.102, headCenterZ + 0.03);
    group.add(fin);
  }

  // Dark anodized rear cap seam + top photocell twilight sensor dome
  const photoCellGeo = new THREE.CylinderGeometry(0.024, 0.028, 0.052, 10);
  const photoCell = new THREE.Mesh(photoCellGeo, gasketMat);
  photoCell.position.set(0, headCenterY + 0.125, headCenterZ + 0.18);
  group.add(photoCell);
  disposables.push(photoCellGeo);

  // Recessed gasket bezel frame + rain-drip hood lip (庇/baffle) beneath housing
  const hoodGeo = new THREE.BoxGeometry(headW * 1.03, 0.042, headD * 0.96);
  const hood = new THREE.Mesh(hoodGeo, visorMat);
  hood.position.set(0, headCenterY - 0.036, headCenterZ);
  hood.castShadow = true;
  group.add(hood);
  disposables.push(hoodGeo);

  // Deep front/side baffle lip shielding glare from pedestrian eyes
  const lipGeo = new THREE.BoxGeometry(headW * 1.02, 0.045, 0.024);
  const lipF = new THREE.Mesh(lipGeo, visorMat);
  lipF.position.set(0, headCenterY - 0.064, headCenterZ - headD * 0.45);
  group.add(lipF);
  const lipB = new THREE.Mesh(lipGeo, visorMat);
  lipB.position.set(0, headCenterY - 0.064, headCenterZ + headD * 0.45);
  group.add(lipB);
  disposables.push(lipGeo);

  // Recessed multi-cell LED parabolic reflector optic plate
  const opticGeo = new THREE.PlaneGeometry(0.32, 0.56);
  opticGeo.rotateX(Math.PI / 2);
  const optic = new THREE.Mesh(opticGeo, opticMat);
  optic.position.set(0, headCenterY - 0.058, headCenterZ);
  group.add(optic);

  // Smoked protective optical glass cover dome
  const glassGeo = new THREE.PlaneGeometry(0.33, 0.57);
  glassGeo.rotateX(Math.PI / 2);
  const glass = new THREE.Mesh(glassGeo, glassMat);
  glass.position.set(0, headCenterY - 0.063, headCenterZ);
  glass.renderOrder = 2;
  group.add(glass);

  // Subtle glare halo beneath luminaire optics
  const haloGeo = new THREE.PlaneGeometry(2.15, 2.55);
  haloGeo.rotateX(Math.PI / 2);
  const halo = new THREE.Mesh(haloGeo, haloMat);
  halo.position.set(0, headCenterY - 0.14, headCenterZ);
  halo.renderOrder = 3;
  group.add(halo);

  // Soft projected ground light pool (supplements real pooled SpotLights for distant horizon lamps)
  const poolGeo = new THREE.PlaneGeometry(9.6, 8.8);
  poolGeo.rotateX(-Math.PI / 2);
  const pool = new THREE.Mesh(poolGeo, poolMat);
  pool.position.set(0, 0.028, headCenterZ - 0.25);
  group.add(pool);

  disposables.push(opticGeo, glassGeo, haloGeo, poolGeo);

  const setLit = (on: boolean, power = 1.0, nightMix = 0.0, wetness = 0.0) => {
    const p = on ? THREE.MathUtils.clamp(power, 0, 3.0) : 0;
    const nm = THREE.MathUtils.clamp(nightMix, 0, 1);
    const wet = THREE.MathUtils.clamp(wetness, 0, 1);
    if (p <= 0.001) {
      opticMat.emissiveIntensity = 0;
      opticMat.color.setHex(0x262d36);
      glassMat.opacity = 0.34;
      haloMat.opacity = 0;
      poolMat.opacity = 0;
      return;
    }
    // Restrained amber-ivory LED optical core (never harsh white blowout even at masterBrightness=0)
    opticMat.emissiveIntensity = Math.min(2.6, 0.92 * p * THREE.MathUtils.lerp(1.0, 0.62, nm));
    opticMat.color.setHex(nm > 0.6 ? 0xe5cca0 : 0xfaf0d8);
    glassMat.opacity = 0.22;
    haloMat.opacity = THREE.MathUtils.clamp(0.12 * p * THREE.MathUtils.lerp(0.65, 1.15, nm), 0, 0.52);
    poolMat.opacity = THREE.MathUtils.clamp(
      (0.10 + wet * 0.07) * p * THREE.MathUtils.lerp(0.28, 1.05, nm),
      0,
      0.5,
    );
  };

  setLit(lit, lit ? 1.0 : 0.0, 0.0, 0.0);

  return { group, headLocalOffset, setLit, dispose: () => disposables.forEach((d) => d.dispose()) };
}

export type PedestrianPose = 'walk' | 'stand' | 'phone' | 'look';

export interface PedestrianRig {
  group: THREE.Group;
  leftLeg: THREE.Object3D;
  rightLeg: THREE.Object3D;
  leftArm: THREE.Object3D;
  rightArm: THREE.Object3D;
  setWalkPhase: (phase: number, walking: boolean) => void;
  setUmbrellaVisible: (visible: boolean) => void;
  setWeatherSurface?: (wetness: number, snowAmount: number) => void;
  setPose?: (pose: PedestrianPose, timeSec: number) => void;
  dispose: () => void;
}

const JACKET_COLORS = [0x314a63, 0x733a3a, 0x3b5948, 0x62523a, 0x424750, 0x82553a, 0x524662, 0xb0b5ba];
const SCARF_COLORS = [0x8b3a3e, 0x39506a, 0xb69c72, 0x505d56, 0xc3c7cc];
const UMBRELLA_COLORS = [0xd6dfe7, 0x2f4054, 0x525962, 0x6e424c, 0xcad3db];
const HAT_COLORS = [0x2a3138, 0x4f463d, 0x35453b, 0x6a3c3c, 0x8d8982];

interface PedestrianSharedGeometries {
  aoPlane: THREE.PlaneGeometry;
  torso: THREE.LatheGeometry;
  pelvis: THREE.SphereGeometry;
  shoulderCap: THREE.SphereGeometry;
  clavicleBridge: THREE.CapsuleGeometry;
  lapelPanel: THREE.BoxGeometry;
  neck: THREE.CylinderGeometry;
  scarfCollar: THREE.TorusGeometry;
  scarfTail: THREE.CapsuleGeometry;
  head: THREE.SphereGeometry;
  hairDome: THREE.SphereGeometry;
  hairBack: THREE.SphereGeometry;
  ear: THREE.SphereGeometry;
  capDome: THREE.SphereGeometry;
  capBrim: THREE.CylinderGeometry;
  capButton: THREE.SphereGeometry;
  beanieDome: THREE.SphereGeometry;
  beanieCuff: THREE.TorusGeometry;
  upperArm: THREE.CapsuleGeometry;
  foreArm: THREE.CapsuleGeometry;
  hand: THREE.SphereGeometry;
  phone: THREE.BoxGeometry;
  thigh: THREE.CapsuleGeometry;
  shin: THREE.CapsuleGeometry;
  shoeSole: THREE.CapsuleGeometry;
  shoeUpper: THREE.SphereGeometry;
  shoeTopCap: THREE.PlaneGeometry;
  backpackBody: THREE.ExtrudeGeometry;
  backpackPocket: THREE.ExtrudeGeometry;
  backpackStrap: THREE.TubeGeometry;
  toteBody: THREE.ExtrudeGeometry;
  toteStrap: THREE.TubeGeometry;
  umbrellaCanopy: THREE.SphereGeometry;
  umbrellaShaft: THREE.CylinderGeometry;
  umbrellaTip: THREE.ConeGeometry;
  umbrellaRib: THREE.CylinderGeometry;
  umbrellaHandle: THREE.TorusGeometry;
}

let cachedPedGeos: PedestrianSharedGeometries | null = null;

function createRoundedBoxExtrude(
  w: number,
  h: number,
  d: number,
  r: number,
  curveSegs: number,
): THREE.ExtrudeGeometry {
  const s = new THREE.Shape();
  const hw = w * 0.5;
  const hh = h * 0.5;
  const rr = Math.min(r, hw * 0.8, hh * 0.8);
  s.moveTo(-hw + rr, -hh);
  s.lineTo(hw - rr, -hh);
  s.quadraticCurveTo(hw, -hh, hw, -hh + rr);
  s.lineTo(hw, hh - rr);
  s.quadraticCurveTo(hw, hh, hw - rr, hh);
  s.lineTo(-hw + rr, hh);
  s.quadraticCurveTo(-hw, hh, -hw, hh - rr);
  s.lineTo(-hw, -hh + rr);
  s.quadraticCurveTo(-hw, -hh, -hw + rr, -hh);
  const g = new THREE.ExtrudeGeometry(s, {
    depth: d,
    bevelEnabled: true,
    bevelThickness: Math.min(0.025, d * 0.25),
    bevelSize: Math.min(0.022, rr * 0.45),
    bevelSegments: 3,
    curveSegments: curveSegs,
  });
  g.center();
  return g;
}

function getPedestrianSharedGeometries(): PedestrianSharedGeometries {
  if (cachedPedGeos) return cachedPedGeos;

  const aoPlane = new THREE.PlaneGeometry(1.06, 1.18);
  aoPlane.rotateX(-Math.PI / 2);

  // High-segment sculpted human torso/coat profile (waist -> chest -> clavicle/shoulder -> collar)
  const torsoPts = [
    new THREE.Vector2(0.01, 0.0),
    new THREE.Vector2(0.185, 0.02),
    new THREE.Vector2(0.195, 0.12),
    new THREE.Vector2(0.172, 0.24),
    new THREE.Vector2(0.158, 0.36),
    new THREE.Vector2(0.176, 0.48),
    new THREE.Vector2(0.194, 0.58),
    new THREE.Vector2(0.186, 0.65),
    new THREE.Vector2(0.152, 0.70),
    new THREE.Vector2(0.095, 0.73),
    new THREE.Vector2(0.062, 0.74),
  ];
  const torso = new THREE.LatheGeometry(torsoPts, 28);
  torso.computeVertexNormals();

  const pelvis = new THREE.SphereGeometry(0.165, 22, 14);
  const shoulderCap = new THREE.SphereGeometry(0.078, 18, 14);
  const clavicleBridge = new THREE.CapsuleGeometry(0.068, 0.29, 10, 18);
  clavicleBridge.rotateZ(Math.PI / 2);
  const lapelPanel = new THREE.BoxGeometry(0.085, 0.48, 0.028);

  const neck = new THREE.CylinderGeometry(0.048, 0.060, 0.13, 16);
  const scarfCollar = new THREE.TorusGeometry(0.082, 0.036, 14, 28);
  scarfCollar.rotateX(Math.PI / 2);
  const scarfTail = new THREE.CapsuleGeometry(0.026, 0.16, 6, 10);

  // Smooth rounded cranium + hair volume + ears
  const head = new THREE.SphereGeometry(0.116, 28, 20);
  const hairDome = new THREE.SphereGeometry(0.123, 28, 16, 0, Math.PI * 2, 0, Math.PI * 0.58);
  const hairBack = new THREE.SphereGeometry(0.114, 22, 16);
  const ear = new THREE.SphereGeometry(0.021, 10, 8);

  // 6-panel cap dome + curved visor brim + button
  const capDome = new THREE.SphereGeometry(0.125, 28, 16, 0, Math.PI * 2, 0, Math.PI * 0.52);
  const capBrim = new THREE.CylinderGeometry(0.105, 0.118, 0.016, 24, 1, false, -Math.PI * 0.44, Math.PI * 0.88);
  const capButton = new THREE.SphereGeometry(0.016, 10, 8);

  // Ribbed knit cuffed beanie
  const beanieDome = new THREE.SphereGeometry(0.126, 28, 16, 0, Math.PI * 2, 0, Math.PI * 0.58);
  const beanieCuff = new THREE.TorusGeometry(0.118, 0.022, 12, 28);
  beanieCuff.rotateX(Math.PI / 2);

  // Articulated 2-segment arms (upper arm + bent forearm + hand + smartphone)
  const upperArm = new THREE.CapsuleGeometry(0.044, 0.21, 10, 16);
  upperArm.translate(0, -0.135, 0);
  const foreArm = new THREE.CapsuleGeometry(0.036, 0.20, 10, 16);
  foreArm.translate(0, -0.125, 0);
  const hand = new THREE.SphereGeometry(0.032, 12, 10);
  const phone = new THREE.BoxGeometry(0.068, 0.128, 0.012);

  // Articulated 2-segment legs (thigh + knee-bent shin + sculpted sneaker)
  const thigh = new THREE.CapsuleGeometry(0.068, 0.29, 10, 16);
  thigh.translate(0, -0.19, 0);
  const shin = new THREE.CapsuleGeometry(0.052, 0.30, 10, 16);
  shin.translate(0, -0.19, 0);
  const shoeSole = new THREE.CapsuleGeometry(0.048, 0.16, 8, 14);
  shoeSole.rotateX(Math.PI / 2);
  const shoeUpper = new THREE.SphereGeometry(0.054, 18, 12);
  const shoeTopCap = new THREE.PlaneGeometry(0.11, 0.24);
  shoeTopCap.rotateX(-Math.PI / 2);

  // Sculpted 3D backpack + front pocket + curved shoulder strap arches
  const backpackBody = createRoundedBoxExtrude(0.30, 0.39, 0.145, 0.055, 6);
  const backpackPocket = createRoundedBoxExtrude(0.24, 0.19, 0.05, 0.04, 5);
  const bpStrapCurve = new THREE.CatmullRomCurve3([
    new THREE.Vector3(0, 0.16, -0.13),
    new THREE.Vector3(0, 0.195, -0.02),
    new THREE.Vector3(0, 0.14, 0.105),
    new THREE.Vector3(0, -0.02, 0.132),
    new THREE.Vector3(0, -0.16, 0.095),
  ]);
  const backpackStrap = new THREE.TubeGeometry(bpStrapCurve, 18, 0.022, 8, false);

  // Sculpted tote bag + arched strap
  const toteBody = createRoundedBoxExtrude(0.11, 0.32, 0.29, 0.035, 5);
  const toteCurve = new THREE.CatmullRomCurve3([
    new THREE.Vector3(0, 0.14, -0.085),
    new THREE.Vector3(0, 0.38, -0.04),
    new THREE.Vector3(0, 0.42, 0.02),
    new THREE.Vector3(0, 0.36, 0.07),
    new THREE.Vector3(0, 0.14, 0.085),
  ]);
  const toteStrap = new THREE.TubeGeometry(toteCurve, 18, 0.011, 8, false);

  // High-segment 36×16 rain umbrella dome + shaft + tip + ribs + J-handle
  const umbrellaCanopy = new THREE.SphereGeometry(0.60, 36, 16, 0, Math.PI * 2, 0, Math.PI * 0.43);
  const umbrellaShaft = new THREE.CylinderGeometry(0.012, 0.016, 0.80, 10);
  const umbrellaTip = new THREE.ConeGeometry(0.018, 0.08, 10);
  const umbrellaRib = new THREE.CylinderGeometry(0.004, 0.004, 0.58, 6);
  umbrellaRib.translate(0, 0.29, 0);
  const umbrellaHandle = new THREE.TorusGeometry(0.032, 0.011, 10, 18, Math.PI);

  cachedPedGeos = {
    aoPlane,
    torso,
    pelvis,
    shoulderCap,
    clavicleBridge,
    lapelPanel,
    neck,
    scarfCollar,
    scarfTail,
    head,
    hairDome,
    hairBack,
    ear,
    capDome,
    capBrim,
    capButton,
    beanieDome,
    beanieCuff,
    upperArm,
    foreArm,
    hand,
    phone,
    thigh,
    shin,
    shoeSole,
    shoeUpper,
    shoeTopCap,
    backpackBody,
    backpackPocket,
    backpackStrap,
    toteBody,
    toteStrap,
    umbrellaCanopy,
    umbrellaShaft,
    umbrellaTip,
    umbrellaRib,
    umbrellaHandle,
  };
  return cachedPedGeos;
}

/**
 * High-segment volumetric 3D pedestrian using shared geometries for smooth 60fps rendering.
 * Features sculpted shoulders/clavicle, coat thickness, neck/scarf, rounded head/hair/hat,
 * articulated bent elbows & knees, 3D backpack/tote, smooth 36-segment umbrella, and
 * full texture detail / external texture priority / weather wetness & snow tinting.
 */
function createFallbackPedestrian(seed: number, startWithUmbrella: boolean): PedestrianRig {
  const rng = mulberry32(seed);
  const group = new THREE.Group();
  const bodyColor = JACKET_COLORS[Math.floor(rng() * JACKET_COLORS.length)];
  const pantsColor = 0x252a32;
  const skinColor = 0xdfb999;

  const bodyGeo = new THREE.CylinderGeometry(0.18, 0.2, 0.72, 12);
  const headGeo = new THREE.SphereGeometry(0.12, 12, 10);
  const limbGeo = new THREE.CylinderGeometry(0.055, 0.05, 0.68, 8);
  const armGeo = new THREE.CylinderGeometry(0.042, 0.036, 0.52, 8);
  const canopyGeo = new THREE.SphereGeometry(0.56, 16, 8, 0, Math.PI * 2, 0, Math.PI * 0.45);

  const coatMat = new THREE.MeshStandardMaterial({ color: bodyColor, roughness: 0.85 });
  const pantsMat = new THREE.MeshStandardMaterial({ color: pantsColor, roughness: 0.9 });
  const skinMat = new THREE.MeshStandardMaterial({ color: skinColor, roughness: 0.65 });
  const canopyMat = new THREE.MeshStandardMaterial({ color: 0x3b4d63, roughness: 0.5, side: THREE.DoubleSide });

  const torso = new THREE.Mesh(bodyGeo, coatMat);
  torso.position.y = 1.1;
  group.add(torso);

  const head = new THREE.Mesh(headGeo, skinMat);
  head.position.y = 1.62;
  group.add(head);

  const leftLeg = new THREE.Group();
  leftLeg.position.set(-0.09, 0.72, 0);
  const ll = new THREE.Mesh(limbGeo, pantsMat);
  ll.position.y = -0.34;
  leftLeg.add(ll);
  group.add(leftLeg);

  const rightLeg = new THREE.Group();
  rightLeg.position.set(0.09, 0.72, 0);
  const rl = new THREE.Mesh(limbGeo, pantsMat);
  rl.position.y = -0.34;
  rightLeg.add(rl);
  group.add(rightLeg);

  const leftArm = new THREE.Group();
  leftArm.position.set(-0.23, 1.38, 0);
  const la = new THREE.Mesh(armGeo, coatMat);
  la.position.y = -0.24;
  leftArm.add(la);
  group.add(leftArm);

  const rightArm = new THREE.Group();
  rightArm.position.set(0.23, 1.38, 0);
  const ra = new THREE.Mesh(armGeo, coatMat);
  ra.position.y = -0.24;
  rightArm.add(ra);
  group.add(rightArm);

  const umbrella = new THREE.Mesh(canopyGeo, canopyMat);
  umbrella.scale.set(1, 0.55, 1);
  umbrella.position.set(0.06, 1.78, 0.04);
  umbrella.visible = startWithUmbrella;
  group.add(umbrella);

  const disposables = [bodyGeo, headGeo, limbGeo, armGeo, canopyGeo, coatMat, pantsMat, skinMat, canopyMat];

  return {
    group,
    leftLeg,
    rightLeg,
    leftArm,
    rightArm,
    setWalkPhase: (phase: number, walking: boolean) => {
      const s = walking ? Math.sin(phase) : 0;
      leftLeg.rotation.x = s * 0.4;
      rightLeg.rotation.x = -s * 0.4;
      leftArm.rotation.x = -s * 0.3;
      rightArm.rotation.x = s * 0.3;
    },
    setUmbrellaVisible: (visible: boolean) => {
      umbrella.visible = visible;
    },
    dispose: () => disposables.forEach((d) => d.dispose()),
  };
}

export function createPedestrian(
  seed: number,
  glowTex?: THREE.Texture,
  startWithUmbrella = false,
  propTex?: SharedPropTextures,
): PedestrianRig {
  const disposables: Array<{ dispose: () => void }> = [];
  try {
    const rng = mulberry32(seed);
    const geo = getPedestrianSharedGeometries();
    const group = new THREE.Group();

  const jacketCol = JACKET_COLORS[Math.floor(rng() * JACKET_COLORS.length)];
  const pantsCol = rng() > 0.45 ? 0x252a32 : 0x45403a;
  const scarfCol = SCARF_COLORS[Math.floor(rng() * SCARF_COLORS.length)];
  const skinCol = rng() > 0.3 ? 0xdfb999 : 0xd3a784;
  const hairCol = rng() > 0.25 ? 0x1d1916 : 0x4a3626;
  const hatRoll = rng();
  const hatType: 'none' | 'cap' | 'beanie' = hatRoll < 0.54 ? 'none' : hatRoll < 0.8 ? 'cap' : 'beanie';
  const crownBaseCol = hatType === 'none' ? hairCol : HAT_COLORS[Math.floor(rng() * HAT_COLORS.length)];
  const bagRoll = rng();
  const hasBag: 'none' | 'backpack' | 'tote' = bagRoll < 0.24 ? 'none' : bagRoll < 0.66 ? 'backpack' : 'tote';
  const toteSide: 1 | -1 = rng() > 0.5 ? 1 : -1;
  const bagCol = rng() > 0.5 ? 0x24282e : 0x5c4534;
  const heightScale = 0.92 + rng() * 0.16; // Natural human height diversity

  // Reuse high-detail procedural shoe card texture (alphaTest plane cap) + build seamless opaque fabrics for 3D meshes
  const cards = buildPedestrianCardTextures({
    jacketHex: jacketCol,
    pantsHex: pantsCol,
    scarfHex: scarfCol,
    bagHex: bagCol,
    hasBag,
    toteSide,
    skinHex: skinCol,
    crownHex: crownBaseCol,
    hatType,
    seed: seed + 17,
    anisotropy: 4,
  });
  disposables.push(cards);

  const makeSeamlessFabric = (hex: number, mode: 'twill' | 'knit' | 'hair', seedOff: number) => {
    const cv = document.createElement('canvas');
    cv.width = 128;
    cv.height = 128;
    const ctx = cv.getContext('2d')!;
    const col = new THREE.Color(hex);
    ctx.fillStyle = `#${col.getHexString()}`;
    ctx.fillRect(0, 0, 128, 128);
    const fr = mulberry32(seed + seedOff);
    if (mode === 'twill') {
      ctx.strokeStyle = 'rgba(255,255,255,0.06)';
      ctx.lineWidth = 1;
      for (let i = -128; i < 256; i += 6) {
        ctx.beginPath();
        ctx.moveTo(i, 0);
        ctx.lineTo(i + 64, 128);
        ctx.stroke();
      }
      for (let i = 0; i < 900; i++) {
        ctx.fillStyle = fr() > 0.5 ? 'rgba(255,255,255,0.045)' : 'rgba(0,0,0,0.065)';
        ctx.fillRect(fr() * 128, fr() * 128, 2, 1.5);
      }
    } else if (mode === 'knit') {
      for (let x = 0; x < 128; x += 6) {
        ctx.fillStyle = x % 12 === 0 ? 'rgba(255,255,255,0.09)' : 'rgba(0,0,0,0.14)';
        ctx.fillRect(x, 0, 2, 128);
      }
    } else {
      for (let i = 0; i < 260; i++) {
        const y = fr() * 128;
        ctx.strokeStyle = fr() > 0.45 ? 'rgba(255,255,255,0.09)' : 'rgba(0,0,0,0.2)';
        ctx.lineWidth = 1 + fr() * 1.4;
        ctx.beginPath();
        ctx.moveTo(0, y);
        ctx.bezierCurveTo(42, y + (fr() - 0.5) * 6, 86, y + (fr() - 0.5) * 6, 128, y);
        ctx.stroke();
      }
    }
    const tex = new THREE.CanvasTexture(cv);
    tex.colorSpace = THREE.SRGBColorSpace;
    tex.wrapS = THREE.RepeatWrapping;
    tex.wrapT = THREE.RepeatWrapping;
    tex.repeat.set(mode === 'twill' ? 3 : 2, mode === 'twill' ? 2 : 1);
    tex.anisotropy = 4;
    disposables.push(tex);
    return tex;
  };

  const jacketFabricTex = propTex?.fabricOverride || makeSeamlessFabric(jacketCol, 'twill', 31);
  const scarfKnitTex = makeSeamlessFabric(scarfCol, 'knit', 53);
  const crownTex =
    propTex?.headOverride ||
    makeSeamlessFabric(crownBaseCol, hatType === 'beanie' ? 'knit' : hatType === 'cap' ? 'twill' : 'hair', 79);

  const jacketBaseColor = new THREE.Color(jacketCol);
  const pantsBaseColor = new THREE.Color(pantsCol);
  const scarfBaseColor = new THREE.Color(scarfCol);
  const crownBaseColor = new THREE.Color(crownBaseCol);
  const bagBaseColor = new THREE.Color(bagCol);

  const coatMat = new THREE.MeshStandardMaterial({
    color: propTex?.fabricOverride ? jacketBaseColor.clone() : new THREE.Color(0xffffff),
    map: jacketFabricTex,
    roughness: 0.82,
    metalness: 0.03,
    envMapIntensity: 0.42,
  });
  const sleeveMat = new THREE.MeshStandardMaterial({
    color: propTex?.fabricOverride ? jacketBaseColor.clone().multiplyScalar(0.92) : new THREE.Color(0xf2f2f2),
    map: jacketFabricTex,
    roughness: 0.84,
    metalness: 0.02,
    envMapIntensity: 0.36,
  });
  const lapelMat = new THREE.MeshStandardMaterial({
    color: jacketBaseColor.clone().multiplyScalar(0.76),
    roughness: 0.84,
    metalness: 0.02,
  });
  const pantsMat = new THREE.MeshStandardMaterial({
    color: pantsBaseColor.clone(),
    roughness: 0.88,
    metalness: 0.02,
    envMapIntensity: 0.32,
  });
  const skinMat = new THREE.MeshStandardMaterial({
    color: skinCol,
    roughness: 0.62,
    metalness: 0.01,
    envMapIntensity: 0.42,
  });
  const scarfMat = new THREE.MeshStandardMaterial({
    color: new THREE.Color(0xffffff),
    map: scarfKnitTex,
    roughness: 0.94,
    metalness: 0.01,
    envMapIntensity: 0.25,
  });
  const crownMat = new THREE.MeshStandardMaterial({
    color: propTex?.headOverride ? crownBaseColor.clone() : new THREE.Color(0xffffff),
    map: crownTex,
    roughness: hatType === 'none' ? 0.56 : 0.88,
    metalness: 0.03,
    envMapIntensity: hatType === 'none' ? 0.55 : 0.32,
  });
  const hairBackMat = new THREE.MeshStandardMaterial({
    color: hatType === 'none' ? hairCol : crownBaseCol,
    roughness: hatType === 'none' ? 0.62 : 0.88,
    metalness: 0.02,
  });
  const bagMat = new THREE.MeshStandardMaterial({
    color: bagBaseColor.clone(),
    roughness: 0.78,
    metalness: 0.05,
    envMapIntensity: 0.38,
  });
  const bagAccentMat = new THREE.MeshStandardMaterial({
    color: bagBaseColor.clone().multiplyScalar(0.68),
    roughness: 0.72,
    metalness: 0.08,
  });
  const soleMat = new THREE.MeshStandardMaterial({
    color: seed % 2 === 0 ? 0xd8dde2 : 0x383c42,
    roughness: 0.78,
    metalness: 0.02,
  });
  const shoeUpperMat = new THREE.MeshStandardMaterial({
    color: 0x1a1d22,
    roughness: 0.58,
    metalness: 0.06,
  });
  const shoeCapMap = propTex?.shoeOverride || cards.shoeTex;
  const shoeCapMat = new THREE.MeshStandardMaterial({
    map: shoeCapMap,
    alphaTest: 0.36,
    roughness: 0.62,
    metalness: 0.04,
  });
  const phoneMat = new THREE.MeshStandardMaterial({
    color: 0x161a20,
    emissive: 0x7cb8ff,
    emissiveIntensity: 0.65,
    roughness: 0.2,
    metalness: 0.8,
  });
  disposables.push(
    coatMat,
    sleeveMat,
    lapelMat,
    pantsMat,
    skinMat,
    scarfMat,
    crownMat,
    hairBackMat,
    bagMat,
    bagAccentMat,
    soleMat,
    shoeUpperMat,
    shoeCapMat,
    phoneMat,
  );

  // Soft elliptical ground contact AO shadow directly under feet
  if (glowTex) {
    const aoMat = new THREE.MeshBasicMaterial({
      map: glowTex,
      color: 0x05070a,
      transparent: true,
      opacity: 0.48,
      depthWrite: false,
    });
    const ao = new THREE.Mesh(geo.aoPlane, aoMat);
    ao.position.y = 0.012;
    group.add(ao);
    disposables.push(aoMat);
  }

  // Body root scaled gently by individual height
  const bodyRoot = new THREE.Group();
  bodyRoot.scale.set(1, heightScale, 1);
  group.add(bodyRoot);

  // Upper body assembly (tilts/sways subtly during stride or standing poses)
  const upperPivot = new THREE.Group();
  upperPivot.position.y = 0.82;
  bodyRoot.add(upperPivot);

  // Sculpted coat/jacket torso (broad across X, natural chest depth across Z)
  const torso = new THREE.Mesh(geo.torso, coatMat);
  torso.position.y = -0.10;
  torso.scale.set(1.16, 1.0, 0.72);
  torso.castShadow = true;
  torso.receiveShadow = true;
  upperPivot.add(torso);

  // Hip/pelvis rounding tying coat hem smoothly into legs
  const pelvis = new THREE.Mesh(geo.pelvis, pantsMat);
  pelvis.position.set(0, -0.05, 0);
  pelvis.scale.set(1.1, 0.62, 0.78);
  pelvis.castShadow = true;
  upperPivot.add(pelvis);

  // Clavicle / shoulder ridge bridge for authentic top-down human shoulder silhouette
  const clavicle = new THREE.Mesh(geo.clavicleBridge, sleeveMat);
  clavicle.position.set(0, 0.56, 0.005);
  clavicle.scale.set(1.0, 0.88, 1.15);
  clavicle.castShadow = true;
  clavicle.receiveShadow = true;
  upperPivot.add(clavicle);

  // Subtle folded coat lapel front contour (+Z is forward walking direction)
  const lapel = new THREE.Mesh(geo.lapelPanel, lapelMat);
  lapel.position.set(0, 0.30, 0.125);
  lapel.rotation.x = -0.06;
  upperPivot.add(lapel);

  // Neck & draped ribbed scarf collar + tail
  const neck = new THREE.Mesh(geo.neck, skinMat);
  neck.position.set(0, 0.66, 0.01);
  neck.castShadow = true;
  upperPivot.add(neck);

  const scarf = new THREE.Mesh(geo.scarfCollar, scarfMat);
  scarf.position.set(0, 0.63, 0.008);
  scarf.scale.set(1.08, 1.0, 0.96);
  scarf.castShadow = true;
  scarf.receiveShadow = true;
  upperPivot.add(scarf);

  const scarfTail = new THREE.Mesh(geo.scarfTail, scarfMat);
  scarfTail.position.set(0.05, 0.52, 0.125);
  scarfTail.rotation.x = -0.22;
  scarfTail.rotation.z = -0.14;
  scarfTail.castShadow = true;
  upperPivot.add(scarfTail);

  // Head pivot with rounded cranium, ears, hair volume OR 6-panel cap OR cuffed beanie
  const headPivot = new THREE.Group();
  headPivot.position.set(0, 0.79, 0.015);
  upperPivot.add(headPivot);

  const headMesh = new THREE.Mesh(geo.head, skinMat);
  headMesh.scale.set(0.94, 1.08, 1.02);
  headMesh.castShadow = true;
  headMesh.receiveShadow = true;
  headPivot.add(headMesh);

  for (const es of [-1, 1]) {
    const earMesh = new THREE.Mesh(geo.ear, skinMat);
    earMesh.position.set(es * 0.106, -0.005, -0.008);
    earMesh.scale.set(0.65, 1.05, 0.85);
    headPivot.add(earMesh);
  }

  if (hatType === 'none') {
    const hairTop = new THREE.Mesh(geo.hairDome, crownMat);
    hairTop.position.set(0, 0.008, -0.006);
    hairTop.scale.set(0.96, 1.06, 1.04);
    hairTop.castShadow = true;
    hairTop.receiveShadow = true;
    headPivot.add(hairTop);

    const hairRear = new THREE.Mesh(geo.hairBack, hairBackMat);
    hairRear.position.set(0, -0.014, -0.036);
    hairRear.scale.set(0.94, 0.92, 0.86);
    hairRear.castShadow = true;
    headPivot.add(hairRear);
  } else if (hatType === 'cap') {
    const hairRear = new THREE.Mesh(geo.hairBack, hairBackMat);
    hairRear.position.set(0, -0.025, -0.026);
    hairRear.scale.set(0.92, 0.72, 0.84);
    headPivot.add(hairRear);

    const cap = new THREE.Mesh(geo.capDome, crownMat);
    cap.position.set(0, 0.018, 0);
    cap.scale.set(0.98, 1.02, 1.04);
    cap.castShadow = true;
    cap.receiveShadow = true;
    headPivot.add(cap);

    const brim = new THREE.Mesh(geo.capBrim, hairBackMat);
    brim.position.set(0, 0.028, 0.072);
    brim.rotation.x = 0.16;
    brim.scale.set(0.95, 1.0, 1.08);
    brim.castShadow = true;
    headPivot.add(brim);

    const btn = new THREE.Mesh(geo.capButton, hairBackMat);
    btn.position.set(0, 0.142, 0);
    headPivot.add(btn);
  } else {
    const beanie = new THREE.Mesh(geo.beanieDome, crownMat);
    beanie.position.set(0, 0.018, -0.004);
    beanie.scale.set(0.98, 1.12, 1.04);
    beanie.castShadow = true;
    beanie.receiveShadow = true;
    headPivot.add(beanie);

    const cuff = new THREE.Mesh(geo.beanieCuff, hairBackMat);
    cuff.position.set(0, 0.022, 0);
    cuff.scale.set(0.98, 1.0, 1.04);
    cuff.castShadow = true;
    headPivot.add(cuff);
  }

  // Sculpted 3D backpack or tote bag
  if (hasBag === 'backpack') {
    const packGroup = new THREE.Group();
    packGroup.position.set(0, 0.34, -0.175);
    packGroup.rotation.x = 0.08;
    const body = new THREE.Mesh(geo.backpackBody, bagMat);
    body.castShadow = true;
    body.receiveShadow = true;
    packGroup.add(body);
    const pocket = new THREE.Mesh(geo.backpackPocket, bagAccentMat);
    pocket.position.set(0, -0.07, -0.075);
    pocket.castShadow = true;
    packGroup.add(pocket);
    upperPivot.add(packGroup);

    for (const sx of [-0.095, 0.095]) {
      const strap = new THREE.Mesh(geo.backpackStrap, bagAccentMat);
      strap.position.set(sx, 0.42, 0.005);
      strap.castShadow = true;
      upperPivot.add(strap);
    }
  } else if (hasBag === 'tote') {
    const toteGroup = new THREE.Group();
    toteGroup.position.set(toteSide * 0.255, 0.14, 0.02);
    toteGroup.rotation.z = toteSide * -0.12;
    const tote = new THREE.Mesh(geo.toteBody, bagMat);
    tote.castShadow = true;
    tote.receiveShadow = true;
    toteGroup.add(tote);
    const strap = new THREE.Mesh(geo.toteStrap, bagAccentMat);
    strap.position.set(toteSide * -0.03, 0.02, 0);
    strap.castShadow = true;
    toteGroup.add(strap);
    upperPivot.add(toteGroup);
  }

  // Articulated 2-segment arms with rounded shoulder caps, bent elbows, hands & phone prop
  const buildArm = (side: -1 | 1) => {
    const armPivot = new THREE.Group();
    armPivot.position.set(side * 0.228, 0.56, 0);
    armPivot.rotation.z = side * 0.10;
    const shCap = new THREE.Mesh(geo.shoulderCap, sleeveMat);
    shCap.scale.set(1.06, 0.94, 1.0);
    shCap.castShadow = true;
    armPivot.add(shCap);

    const upper = new THREE.Mesh(geo.upperArm, sleeveMat);
    upper.castShadow = true;
    upper.receiveShadow = true;
    armPivot.add(upper);

    const elbowPivot = new THREE.Group();
    elbowPivot.position.set(0, -0.275, 0);
    elbowPivot.rotation.x = -0.32; // Natural forward elbow bend
    armPivot.add(elbowPivot);

    const fore = new THREE.Mesh(geo.foreArm, sleeveMat);
    fore.castShadow = true;
    fore.receiveShadow = true;
    elbowPivot.add(fore);

    const handMesh = new THREE.Mesh(geo.hand, skinMat);
    handMesh.position.set(0, -0.25, 0);
    handMesh.castShadow = true;
    elbowPivot.add(handMesh);

    upperPivot.add(armPivot);
    return { armPivot, elbowPivot, handMesh };
  };

  const leftArmRig = buildArm(-1);
  const rightArmRig = buildArm(1);

  // Subtle handheld smartphone (shown during 'phone' standing pose)
  const phoneMesh = new THREE.Mesh(geo.phone, phoneMat);
  phoneMesh.position.set(-0.02, -0.26, 0.04);
  phoneMesh.rotation.x = -0.95;
  phoneMesh.visible = false;
  rightArmRig.elbowPivot.add(phoneMesh);

  // Articulated 2-segment legs with hip/knee bends & sculpted 3D sneakers
  const buildLeg = (side: -1 | 1) => {
    const legPivot = new THREE.Group();
    legPivot.position.set(side * 0.095, 0.78, 0);
    const thighMesh = new THREE.Mesh(geo.thigh, pantsMat);
    thighMesh.castShadow = true;
    thighMesh.receiveShadow = true;
    legPivot.add(thighMesh);

    const kneePivot = new THREE.Group();
    kneePivot.position.set(0, -0.37, 0);
    legPivot.add(kneePivot);

    const shinMesh = new THREE.Mesh(geo.shin, pantsMat);
    shinMesh.castShadow = true;
    shinMesh.receiveShadow = true;
    kneePivot.add(shinMesh);

    const footGroup = new THREE.Group();
    footGroup.position.set(0, -0.365, 0.045);
    const sole = new THREE.Mesh(geo.shoeSole, soleMat);
    sole.scale.set(1.0, 0.42, 1.0);
    sole.castShadow = true;
    footGroup.add(sole);

    const upper = new THREE.Mesh(geo.shoeUpper, shoeUpperMat);
    upper.position.set(0, 0.028, 0.008);
    upper.scale.set(0.95, 0.62, 1.95);
    upper.castShadow = true;
    footGroup.add(upper);

    // Crisp overhead stitched sneaker/lace card cap for razor-sharp 90° top-down view
    const topCap = new THREE.Mesh(geo.shoeTopCap, shoeCapMat);
    topCap.position.set(0, 0.068, 0.005);
    footGroup.add(topCap);

    kneePivot.add(footGroup);
    bodyRoot.add(legPivot);
    return { legPivot, kneePivot };
  };

  const leftLegRig = buildLeg(-1);
  const rightLegRig = buildLeg(1);

  // High-segment 36×16 ribbed 8-gore rain umbrella with ferrule tip & J-handle
  const umbrellaGroup = new THREE.Group();
  umbrellaGroup.position.set(0.08, 1.92, 0.05);
  umbrellaGroup.rotation.z = -0.07;
  umbrellaGroup.rotation.x = 0.06;
  umbrellaGroup.visible = startWithUmbrella;

  const umbCol = UMBRELLA_COLORS[Math.floor(rng() * UMBRELLA_COLORS.length)];
  const isVinyl = umbCol === 0xd6dfe7 || umbCol === 0xcad3db;
  const umbTex = propTex?.umbrellaOverride
    ? propTex.umbrellaOverride
    : buildUmbrellaCanopyTexture(umbCol, isVinyl, 4);
  if (!propTex?.umbrellaOverride) disposables.push(umbTex);

  const canopyMat = new THREE.MeshStandardMaterial({
    color: propTex?.umbrellaOverride ? umbCol : 0xffffff,
    map: umbTex,
    roughness: isVinyl ? 0.24 : 0.56,
    metalness: 0.04,
    transparent: isVinyl,
    opacity: isVinyl ? 0.82 : 1.0,
    envMapIntensity: isVinyl ? 0.88 : 0.52,
    side: THREE.DoubleSide,
  });
  const canopy = new THREE.Mesh(geo.umbrellaCanopy, canopyMat);
  canopy.scale.set(1, 0.56, 1);
  canopy.position.y = -0.17;
  canopy.castShadow = true;
  canopy.receiveShadow = true;
  umbrellaGroup.add(canopy);

  const ferruleMat = new THREE.MeshStandardMaterial({ color: 0x454d56, roughness: 0.38, metalness: 0.76 });
  const shaft = new THREE.Mesh(geo.umbrellaShaft, ferruleMat);
  shaft.position.y = -0.24;
  umbrellaGroup.add(shaft);

  const tip = new THREE.Mesh(geo.umbrellaTip, ferruleMat);
  tip.position.y = 0.19;
  umbrellaGroup.add(tip);

  const handle = new THREE.Mesh(geo.umbrellaHandle, bagAccentMat);
  handle.position.set(0.032, -0.64, 0);
  handle.rotation.z = Math.PI;
  umbrellaGroup.add(handle);

  for (let r = 0; r < 8; r++) {
    const rib = new THREE.Mesh(geo.umbrellaRib, ferruleMat);
    rib.position.y = 0.09;
    rib.rotation.z = Math.PI * 0.37;
    rib.rotation.y = (r / 8) * Math.PI * 2;
    umbrellaGroup.add(rib);
  }
  bodyRoot.add(umbrellaGroup);
  disposables.push(canopyMat, ferruleMat);

  let activePose: PedestrianPose = 'walk';
  let poseClock = 0;

  const setPose = (pose: PedestrianPose, timeSec: number) => {
    activePose = pose;
    poseClock = timeSec;
    phoneMesh.visible = pose === 'phone';
  };

  const setWalkPhase = (phase: number, walking: boolean) => {
    const s = walking ? Math.sin(phase) : 0;
    const c = walking ? Math.cos(phase) : 0;
    const sway = walking ? Math.sin(phase * 0.5) : 0;
    const bob = walking ? Math.abs(s) * 0.026 : 0;

    // Articulated leg stride with natural knee flexion on backswing
    leftLegRig.legPivot.rotation.x = s * 0.44;
    leftLegRig.kneePivot.rotation.x = walking ? Math.max(0, -c) * 0.52 + 0.06 : 0.03;
    rightLegRig.legPivot.rotation.x = -s * 0.44;
    rightLegRig.kneePivot.rotation.x = walking ? Math.max(0, c) * 0.52 + 0.06 : 0.03;

    // Upper body subtle bob & counter-rotation
    upperPivot.position.y = 0.82 + bob;
    upperPivot.rotation.y = sway * 0.055;
    upperPivot.rotation.x = walking ? 0.045 : 0.0;

    // Left arm swing
    leftArmRig.armPivot.rotation.x = -s * 0.36;
    leftArmRig.elbowPivot.rotation.x = walking ? -0.32 - Math.max(0, -s) * 0.24 : -0.22;

    // Right arm adapts smoothly for umbrella, phone check, looking around, or natural swing
    if (umbrellaGroup.visible) {
      rightArmRig.armPivot.rotation.x = -0.68;
      rightArmRig.elbowPivot.rotation.x = -0.92;
      headPivot.rotation.x = activePose === 'phone' ? 0.32 : 0;
      headPivot.rotation.y = activePose === 'look' ? Math.sin(poseClock * 0.85) * 0.42 : -sway * 0.04;
    } else if (!walking && activePose === 'phone') {
      rightArmRig.armPivot.rotation.x = -0.58;
      rightArmRig.elbowPivot.rotation.x = -1.08;
      leftArmRig.armPivot.rotation.x = -0.28;
      leftArmRig.elbowPivot.rotation.x = -0.58;
      headPivot.rotation.x = 0.36 + Math.sin(poseClock * 1.4) * 0.03;
      headPivot.rotation.y = Math.sin(poseClock * 0.7) * 0.08;
    } else if (!walking && activePose === 'look') {
      rightArmRig.armPivot.rotation.x = -0.06;
      rightArmRig.elbowPivot.rotation.x = -0.28;
      headPivot.rotation.x = -0.04;
      headPivot.rotation.y = Math.sin(poseClock * 0.92) * 0.48;
    } else {
      rightArmRig.armPivot.rotation.x = s * 0.36;
      rightArmRig.elbowPivot.rotation.x = walking ? -0.32 - Math.max(0, s) * 0.24 : -0.22;
      headPivot.rotation.x = walking ? -0.02 : 0.0;
      headPivot.rotation.y = -sway * 0.04;
    }
  };

  const setUmbrellaVisible = (visible: boolean) => {
    umbrellaGroup.visible = visible;
  };

  const setWeatherSurface = (wetness: number, snowAmount: number) => {
    const w = THREE.MathUtils.clamp(wetness, 0, 1);
    const sn = THREE.MathUtils.clamp(snowAmount, 0, 1);
    const wetDark = THREE.MathUtils.lerp(1.0, 0.74, w);
    const snowCol = new THREE.Color(0xdce5ee);

    coatMat.color
      .copy(propTex?.fabricOverride ? jacketBaseColor : new THREE.Color(0xffffff))
      .multiplyScalar(wetDark);
    if (sn > 0.05) coatMat.color.lerp(snowCol, sn * 0.28);
    coatMat.roughness = THREE.MathUtils.lerp(0.82, 0.42, w * 0.78);

    sleeveMat.color
      .copy(propTex?.fabricOverride ? jacketBaseColor.clone().multiplyScalar(0.92) : new THREE.Color(0xf2f2f2))
      .multiplyScalar(wetDark);
    if (sn > 0.05) sleeveMat.color.lerp(snowCol, sn * 0.22);
    sleeveMat.roughness = THREE.MathUtils.lerp(0.84, 0.46, w * 0.75);

    scarfMat.color.setHex(0xffffff).multiplyScalar(wetDark);
    if (sn > 0.05) scarfMat.color.lerp(snowCol, sn * 0.18);

    crownMat.color
      .copy(propTex?.headOverride ? crownBaseColor : new THREE.Color(0xffffff))
      .multiplyScalar(THREE.MathUtils.lerp(1.0, 0.80, w));
    if (sn > 0.05) crownMat.color.lerp(snowCol, sn * 0.36);
    crownMat.roughness = THREE.MathUtils.lerp(hatType === 'none' ? 0.56 : 0.88, 0.36, w * 0.72);

    pantsMat.color.copy(pantsBaseColor).multiplyScalar(wetDark);
    bagMat.color.copy(bagBaseColor).multiplyScalar(wetDark);
    shoeUpperMat.roughness = THREE.MathUtils.lerp(0.58, 0.28, w * 0.75);
  };

    return {
      group,
      leftLeg: leftLegRig.legPivot,
      rightLeg: rightLegRig.legPivot,
      leftArm: leftArmRig.armPivot,
      rightArm: rightArmRig.armPivot,
      setWalkPhase,
      setUmbrellaVisible,
      setWeatherSurface,
      setPose,
      dispose: () => disposables.forEach((d) => d.dispose()),
    };
  } catch (err) {
    console.error('Failed to build detailed pedestrian geometry, using fallback:', err);
    disposables.forEach((d) => {
      try {
        d.dispose();
      } catch {
        // Ignore cleanup errors during fallback recovery
      }
    });
    return createFallbackPedestrian(seed, startWithUmbrella);
  }
}

export { buildRadialGlowTexture };
