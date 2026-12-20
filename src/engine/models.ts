import * as THREE from 'three';
import type { FlowerPalette, GuardrailColor, SeasonMode } from '../types/config';
import {
  buildFabricTexture,
  buildHairCapTexture,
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
  albedo: THREE.CanvasTexture;
  normal: THREE.CanvasTexture;
}

export interface SharedPropTextures {
  housingMetal?: { map: THREE.Texture; roughnessMap?: THREE.Texture };
  galvanized?: { map: THREE.Texture; roughnessMap?: THREE.Texture };
  concrete?: { map: THREE.Texture; roughnessMap?: THREE.Texture };
  planterFrame?: { map: THREE.Texture; roughnessMap?: THREE.Texture };
  soil?: THREE.Texture;
  cubicleFront?: THREE.Texture;
  fabricOverride?: THREE.Texture;
  umbrellaOverride?: THREE.Texture;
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
  setPhase: (phase: 'green' | 'yellow' | 'red') => void;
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
    color: 0x13171b,
    roughness: 0.82,
    metalness: 0.22,
    envMapIntensity: 0.55,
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

  const setPhase = (phase: 'green' | 'yellow' | 'red') => {
    const keys: Array<'green' | 'yellow' | 'red'> = ['green', 'yellow', 'red'];
    for (const k of keys) {
      const on = k === phase;
      // Non-blown-out optical core with crisp dark smoked glass when OFF
      lenses[k].emissiveIntensity = on ? 1.55 : 0.02;
      lenses[k].color.setHex(on ? 0xe5eaee : 0x5c6268);
      halos[k].opacity = on ? 0.18 : 0.0;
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
  setState: (state: 'walk' | 'blink' | 'stop', blinkOn: boolean) => void;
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

  const setState = (state: 'walk' | 'blink' | 'stop', blinkOn: boolean) => {
    const walkLit = state === 'walk' || (state === 'blink' && blinkOn);
    const stopLit = state === 'stop';
    walkMat.emissiveIntensity = walkLit ? 1.38 : 0.03;
    walkMat.color.setHex(walkLit ? 0xe6ecee : 0x454c54);
    stopMat.emissiveIntensity = stopLit ? 1.38 : 0.03;
    stopMat.color.setHex(stopLit ? 0xe6ecee : 0x454c54);
    walkHaloMat.opacity = walkLit ? 0.16 : 0.0;
    stopHaloMat.opacity = stopLit ? 0.16 : 0.0;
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

/**
 * Creates a botanical street tree using furrowed bark trunk, tapered branches,
 * and layered high-resolution alpha cards (zero icosahedron/sphere blobs!)
 * with customDepthMaterial so sunlight casts real dappled leaf shadows.
 */
export function createStreetTree(
  season: SeasonMode,
  snowAmount: number,
  seed: number,
  assets?: {
    bark?: SharedBarkTextures;
    foliageCard?: THREE.Texture;
    winterCard?: THREE.Texture;
    glowTex?: THREE.Texture;
  },
): {
  group: THREE.Group;
  dispose: () => void;
} {
  const rng = mulberry32(seed);
  const group = new THREE.Group();
  const disposables: Array<{ dispose: () => void }> = [];

  // Subtle ground contact AO beneath tree canopy
  if (assets?.glowTex) {
    const aoGeo = new THREE.PlaneGeometry(4.2, 4.2);
    aoGeo.rotateX(-Math.PI / 2);
    const aoMat = new THREE.MeshBasicMaterial({
      map: assets.glowTex,
      color: 0x05070a,
      transparent: true,
      opacity: season === 'winter' ? 0.24 : 0.38,
      depthWrite: false,
    });
    const ao = new THREE.Mesh(aoGeo, aoMat);
    ao.position.y = 0.009;
    group.add(ao);
    disposables.push(aoGeo, aoMat);
  }

  // Cast-iron tree pit grate rim & recessed soil
  const curbGeo = new THREE.BoxGeometry(1.38, 0.06, 1.38);
  const curbMat = new THREE.MeshStandardMaterial({ color: 0x6f757b, roughness: 0.9, metalness: 0.05 });
  const curb = new THREE.Mesh(curbGeo, curbMat);
  curb.position.y = 0.03;
  curb.receiveShadow = true;
  group.add(curb);
  disposables.push(curbGeo, curbMat);

  const soilGeo = new THREE.BoxGeometry(1.18, 0.072, 1.18);
  const soilMat = new THREE.MeshStandardMaterial({
    color: snowAmount > 0.38 ? 0xcfd7e0 : 0x382c21,
    roughness: 0.97,
    metalness: 0,
  });
  const soil = new THREE.Mesh(soilGeo, soilMat);
  soil.position.y = 0.034;
  soil.receiveShadow = true;
  group.add(soil);
  disposables.push(soilGeo, soilMat);

  // Bark-textured tapered trunk & forked limbs
  const barkMat = new THREE.MeshStandardMaterial({
    color: assets?.bark ? 0xd8cfc6 : 0x523f31,
    map: assets?.bark?.albedo || null,
    normalMap: assets?.bark?.normal || null,
    roughness: 0.93,
    metalness: 0.01,
  });
  const trunkH = 2.05 + rng() * 0.35;
  const trunkGeo = new THREE.CylinderGeometry(0.115, 0.21, trunkH, 11);
  const trunk = new THREE.Mesh(trunkGeo, barkMat);
  trunk.position.y = trunkH * 0.5 + 0.04;
  trunk.castShadow = true;
  trunk.receiveShadow = true;
  group.add(trunk);
  disposables.push(barkMat, trunkGeo);

  const branchCount = 5;
  const branchTips: THREE.Vector3[] = [];
  for (let i = 0; i < branchCount; i++) {
    const yaw = (i / branchCount) * Math.PI * 2 + (rng() - 0.5) * 0.45;
    const len = 1.18 + rng() * 0.48;
    const tilt = 0.56 + rng() * 0.24;
    const bGeo = new THREE.CylinderGeometry(0.032, 0.082, len, 8);
    const branch = new THREE.Mesh(bGeo, barkMat);
    const baseY = trunkH * (0.72 + rng() * 0.14);
    const dir = new THREE.Vector3(Math.cos(yaw) * Math.sin(tilt), Math.cos(tilt), Math.sin(yaw) * Math.sin(tilt));
    branch.position.set(dir.x * len * 0.5, baseY + dir.y * len * 0.5, dir.z * len * 0.5);
    branch.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), dir.clone().normalize());
    branch.castShadow = true;
    group.add(branch);
    disposables.push(bGeo);

    branchTips.push(new THREE.Vector3(dir.x * len, baseY + dir.y * len, dir.z * len));
  }

  // Alpha-card canopy layer (zero spheres / icosahedrons!)
  const cardTex = season === 'winter' ? assets?.winterCard : assets?.foliageCard;
  if (cardTex) {
    const cardMat = new THREE.MeshStandardMaterial({
      map: cardTex,
      alphaTest: 0.36,
      roughness: season === 'winter' ? 0.9 : 0.78,
      metalness: 0.0,
      side: THREE.DoubleSide,
    });
    const depthMat = new THREE.MeshDepthMaterial({
      depthPacking: THREE.RGBADepthPacking,
      map: cardTex,
      alphaTest: 0.4,
    });
    const cardGeo = new THREE.PlaneGeometry(1, 1);
    disposables.push(cardMat, depthMat, cardGeo);

    if (season !== 'winter') {
      // 1. Staggered slightly tilted horizontal botanical cards (lush 90° top-down silhouette!)
      const topCardCenters = [
        { pos: new THREE.Vector3(0, trunkH + 1.55, 0), size: 2.85 },
        { pos: new THREE.Vector3(0, trunkH + 0.95, 0), size: 3.1 },
        ...branchTips.map((t) => ({
          pos: new THREE.Vector3(t.x * 0.95, t.y + 0.25, t.z * 0.95),
          size: 2.2 + rng() * 0.6,
        })),
      ];

      topCardCenters.forEach((tc, idx) => {
        const mesh = new THREE.Mesh(cardGeo, cardMat);
        mesh.customDepthMaterial = depthMat;
        mesh.position.copy(tc.pos);
        mesh.scale.set(tc.size, tc.size * (0.92 + rng() * 0.16), 1);
        mesh.rotation.x = -Math.PI * 0.5 + (rng() - 0.5) * 0.42;
        mesh.rotation.y = (rng() - 0.5) * 0.32;
        mesh.rotation.z = idx * 1.15 + rng() * Math.PI;
        mesh.castShadow = true;
        mesh.receiveShadow = true;
        group.add(mesh);
      });

      // 2. Intersecting vertical/angled cross-bough cards (rich 3D volume at 30°–60° oblique pitch!)
      const crossCount = 6;
      for (let i = 0; i < crossCount; i++) {
        const yaw = (i / crossCount) * Math.PI + (rng() - 0.5) * 0.25;
        const size = 2.6 + rng() * 0.7;
        const mesh = new THREE.Mesh(cardGeo, cardMat);
        mesh.customDepthMaterial = depthMat;
        mesh.scale.set(size, size * 0.85, 1);
        mesh.position.set(
          (rng() - 0.5) * 0.45,
          trunkH + 0.9 + (rng() - 0.5) * 0.42,
          (rng() - 0.5) * 0.45,
        );
        mesh.rotation.set((rng() - 0.5) * 0.38, yaw, (rng() - 0.5) * 0.25);
        mesh.castShadow = true;
        mesh.receiveShadow = true;
        group.add(mesh);
      }
    } else {
      // Winter fine crossed twig & frost sprays
      for (const tip of branchTips) {
        const s = 1.9 + rng() * 0.55;
        const hCard = new THREE.Mesh(cardGeo, cardMat);
        hCard.customDepthMaterial = depthMat;
        hCard.scale.set(s, s, 1);
        hCard.position.copy(tip).add(new THREE.Vector3(0, 0.14, 0));
        hCard.rotation.set(-Math.PI * 0.5 + (rng() - 0.5) * 0.5, 0, rng() * Math.PI * 2);
        hCard.castShadow = true;
        group.add(hCard);

        const vCard = new THREE.Mesh(cardGeo, cardMat);
        vCard.customDepthMaterial = depthMat;
        vCard.scale.set(s * 0.88, s * 0.88, 1);
        vCard.position.copy(tip).add(new THREE.Vector3(0, 0.1, 0));
        vCard.rotation.set((rng() - 0.5) * 0.3, rng() * Math.PI, 0);
        vCard.castShadow = true;
        group.add(vCard);
      }
    }
  }

  return {
    group,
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
  const wallTint = propTex?.planterFrame ? 0xffffff : THREE.MathUtils.lerp(0x9a9ea0, 0x5c6266, wetness * 0.5);
  const wallMat = new THREE.MeshStandardMaterial({
    color: wallTint,
    map: frameTex?.map || null,
    roughnessMap: frameTex?.roughnessMap || null,
    roughness: frameTex?.roughnessMap ? 1.0 : THREE.MathUtils.lerp(0.94, 0.58, wetness),
    metalness: 0.04,
    envMapIntensity: 0.24,
  });
  const rimTint = propTex?.planterFrame ? 0xdcdedd : THREE.MathUtils.lerp(0x8c9092, 0x565c60, wetness * 0.5);
  const rimMat = new THREE.MeshStandardMaterial({
    color: rimTint,
    map: frameTex?.map || null,
    roughnessMap: frameTex?.roughnessMap || null,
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

  // Recessed organic soil bed with procedural soil/mulch texture
  const soilMat = new THREE.MeshStandardMaterial({
    color: propTex?.soil ? 0xffffff : snowAmount > 0.35 ? 0xd8e0e8 : wetness > 0.4 ? 0x221912 : 0x3f2e22,
    map: propTex?.soil || null,
    roughness: THREE.MathUtils.lerp(0.98, 0.68, wetness),
    metalness: 0,
    envMapIntensity: 0.35,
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

    // 3 lengthwise vertical crossed botanical strips (rich volume from oblique angles)
    const vStripGeo = new THREE.PlaneGeometry(len - 0.14, 0.42);
    disposables.push(cardMat, depthMat, vStripGeo);
    for (let s = 0; s < 3; s++) {
      const strip = new THREE.Mesh(vStripGeo, cardMat);
      strip.customDepthMaterial = depthMat;
      strip.position.set(0, wallH + 0.14, (s - 1) * 0.16);
      strip.rotation.x = (s - 1) * 0.24;
      strip.castShadow = true;
      strip.receiveShadow = true;
      group.add(strip);
    }

    // 2 gentle tilted top-down foliage/blossom cards (lush natural 90° top-down view)
    const hCardGeo = new THREE.PlaneGeometry(len - 0.12, wid * 0.88);
    disposables.push(hCardGeo);
    for (let h = 0; h < 2; h++) {
      const topCard = new THREE.Mesh(hCardGeo, cardMat);
      topCard.customDepthMaterial = depthMat;
      topCard.position.set((rng() - 0.5) * 0.08, wallH + 0.12 + h * 0.085, (rng() - 0.5) * 0.05);
      topCard.rotation.x = -Math.PI * 0.5 + (h === 0 ? 0.12 : -0.1);
      topCard.rotation.z = (h === 0 ? 0.03 : -0.04);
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
  const beamMat = new THREE.MeshStandardMaterial({
    color: beamColor,
    map: isGalv ? propTex?.galvanized?.map || null : null,
    roughnessMap: isGalv ? propTex?.galvanized?.roughnessMap || null : null,
    roughness: isGalv ? (propTex?.galvanized?.roughnessMap ? 1.0 : 0.44) : THREE.MathUtils.lerp(0.62, 0.34, wet),
    metalness: isGalv ? 0.68 : colorStyle === 'dark' ? 0.42 : 0.16,
    envMapIntensity: colorStyle === 'white' ? 0.35 : 0.58,
  });
  const postMat = new THREE.MeshStandardMaterial({
    color: beamColor.clone().multiplyScalar(0.84),
    map: propTex?.galvanized?.map || null,
    roughness: THREE.MathUtils.lerp(0.56, 0.36, wet),
    metalness: isGalv ? 0.66 : 0.32,
    envMapIntensity: 0.46,
  });
  const reflectorMat = new THREE.MeshStandardMaterial({
    color: 0xe6a628,
    emissive: 0xd98a18,
    emissiveIntensity: 0.25,
    roughness: 0.22,
    metalness: 0.12,
  });
  disposables.push(beamMat, postMat, reflectorMat);

  // Subtle ground contact AO shadow strip along guardrail run
  if (glowTex) {
    const aoGeo = new THREE.PlaneGeometry(length + 0.5, 0.58);
    aoGeo.rotateX(-Math.PI / 2);
    const aoMat = new THREE.MeshBasicMaterial({
      color: 0x05070a,
      transparent: true,
      opacity: 0.24,
      depthWrite: false,
    });
    const ao = new THREE.Mesh(aoGeo, aoMat);
    ao.position.y = 0.008;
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
  const beam = new THREE.Mesh(beamGeo, beamMat);
  beam.castShadow = true;
  beam.receiveShadow = true;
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
    group.add(snowStrip);
    disposables.push(snowMat, snowGeo);
  }

  // Support posts every ~2.0m + small retro-reflectors every 4.0m
  const postStep = 2.0;
  const postCount = Math.max(2, Math.round(length / postStep) + 1);
  const postGeo = new THREE.CylinderGeometry(0.044, 0.048, height * 0.92, 10);
  const refGeo = new THREE.BoxGeometry(0.06, 0.09, 0.025);
  disposables.push(postGeo, refGeo);

  for (let i = 0; i < postCount; i++) {
    const px = -length * 0.5 + (i / (postCount - 1)) * length;
    const post = new THREE.Mesh(postGeo, postMat);
    post.position.set(px, height * 0.46, 0.055);
    post.castShadow = true;
    post.receiveShadow = true;
    group.add(post);

    if (i % 2 === 0 || i === 0 || i === postCount - 1) {
      const ref = new THREE.Mesh(refGeo, reflectorMat);
      ref.position.set(px, beamY, -0.045);
      group.add(ref);
    }
  }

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

/** Creates a slender curved Japanese LED streetlight */
export function createStreetLight(
  lit: boolean,
  glowTex: THREE.Texture,
  propTex?: SharedPropTextures,
): {
  group: THREE.Group;
  setLit: (on: boolean) => void;
  dispose: () => void;
} {
  const group = new THREE.Group();
  const disposables: Array<{ dispose: () => void }> = [];

  const metalMat = new THREE.MeshStandardMaterial({
    color: propTex?.galvanized ? 0x9aa2aa : 0x67707a,
    map: propTex?.galvanized?.map || null,
    roughnessMap: propTex?.galvanized?.roughnessMap || null,
    roughness: 0.45,
    metalness: 0.72,
    envMapIntensity: 0.78,
  });
  const lampMat = new THREE.MeshStandardMaterial({
    color: lit ? 0xfbf0d4 : 0xb4bcc4,
    emissive: 0xffd584,
    emissiveIntensity: lit ? 1.95 : 0,
    roughness: 0.24,
  });
  const poolMat = new THREE.MeshBasicMaterial({
    map: glowTex,
    color: 0xffdaa0,
    transparent: true,
    opacity: lit ? 0.22 : 0,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
  });
  disposables.push(metalMat, lampMat, poolMat);

  const poleGeo = new THREE.CylinderGeometry(0.06, 0.1, 6.2, 10);
  const pole = new THREE.Mesh(poleGeo, metalMat);
  pole.position.y = 3.1;
  pole.castShadow = true;
  group.add(pole);

  const armGeo = new THREE.CylinderGeometry(0.04, 0.055, 1.9, 8);
  armGeo.rotateX(Math.PI / 2);
  const arm = new THREE.Mesh(armGeo, metalMat);
  arm.position.set(0, 6.18, -0.9);
  arm.castShadow = true;
  group.add(arm);

  const headGeo = new THREE.BoxGeometry(0.32, 0.12, 0.56);
  const head = new THREE.Mesh(headGeo, metalMat);
  head.position.set(0, 6.18, -1.85);
  head.castShadow = true;
  group.add(head);

  const lensGeo = new THREE.PlaneGeometry(0.24, 0.42);
  lensGeo.rotateX(Math.PI / 2);
  const lens = new THREE.Mesh(lensGeo, lampMat);
  lens.position.set(0, 6.115, -1.85);
  group.add(lens);

  const poolGeo = new THREE.PlaneGeometry(7.2, 7.2);
  poolGeo.rotateX(-Math.PI / 2);
  const pool = new THREE.Mesh(poolGeo, poolMat);
  pool.position.set(0, 0.03, -2.1);
  group.add(pool);

  disposables.push(poleGeo, armGeo, headGeo, lensGeo, poolGeo);

  const setLit = (on: boolean) => {
    lampMat.emissiveIntensity = on ? 1.95 : 0;
    lampMat.color.setHex(on ? 0xfbf0d4 : 0xb4bcc4);
    poolMat.opacity = on ? 0.22 : 0;
  };

  return { group, setLit, dispose: () => disposables.forEach((d) => d.dispose()) };
}

export interface PedestrianRig {
  group: THREE.Group;
  leftLeg: THREE.Mesh;
  rightLeg: THREE.Mesh;
  leftArm: THREE.Mesh;
  rightArm: THREE.Mesh;
  setWalkPhase: (phase: number, walking: boolean) => void;
  setUmbrellaVisible: (visible: boolean) => void;
  dispose: () => void;
}

const JACKET_COLORS = [0x314a63, 0x733a3a, 0x3b5948, 0x62523a, 0x424750, 0x82553a, 0x524662, 0xb0b5ba];
const SCARF_COLORS = [0x8b3a3e, 0x39506a, 0xb69c72, 0x505d56, 0xc3c7cc];
const UMBRELLA_COLORS = [0xd6dfe7, 0x2f4054, 0x525962, 0x6e424c, 0xcad3db];
const HAT_COLORS = [0x2a3138, 0x4f463d, 0x35453b, 0x6a3c3c, 0x8d8982];

/** Photorealistic top-down multi-layer articulated pedestrian with woven fabric, hair/hat textures, bag straps & stitched umbrella */
export function createPedestrian(
  seed: number,
  glowTex?: THREE.Texture,
  startWithUmbrella = false,
  propTex?: SharedPropTextures,
): PedestrianRig {
  const rng = mulberry32(seed);
  const group = new THREE.Group();
  const disposables: Array<{ dispose: () => void }> = [];

  const jacketCol = JACKET_COLORS[Math.floor(rng() * JACKET_COLORS.length)];
  const pantsCol = rng() > 0.45 ? 0x252a32 : 0x45403a;
  const scarfCol = SCARF_COLORS[Math.floor(rng() * SCARF_COLORS.length)];
  const skinCol = 0xdfb999;
  const hairCol = rng() > 0.25 ? 0x1d1916 : 0x4a3626;
  const fabricKind: 'wool' | 'twill' | 'nylon' = rng() < 0.35 ? 'wool' : rng() < 0.72 ? 'twill' : 'nylon';
  const hatRoll = rng();
  const hatType: 'none' | 'cap' | 'beanie' = hatRoll < 0.52 ? 'none' : hatRoll < 0.78 ? 'cap' : 'beanie';
  const crownBaseCol = hatType === 'none' ? hairCol : HAT_COLORS[Math.floor(rng() * HAT_COLORS.length)];

  const fabricTex = propTex?.fabricOverride
    ? propTex.fabricOverride
    : buildFabricTexture(jacketCol, fabricKind, seed + 19, 4);
  const pantsTex = buildFabricTexture(pantsCol, 'twill', seed + 37, 4);
  const crownTex = buildHairCapTexture(crownBaseCol, hatType, seed + 53, 4);
  if (!propTex?.fabricOverride) disposables.push(fabricTex);
  disposables.push(pantsTex, crownTex);

  const jacketMat = new THREE.MeshStandardMaterial({
    color: propTex?.fabricOverride ? jacketCol : 0xffffff,
    map: fabricTex,
    roughness: fabricKind === 'nylon' ? 0.58 : 0.88,
    metalness: 0.02,
    envMapIntensity: fabricKind === 'nylon' ? 0.5 : 0.32,
  });
  const pantsMat = new THREE.MeshStandardMaterial({
    map: pantsTex,
    roughness: 0.92,
    metalness: 0.01,
    envMapIntensity: 0.28,
  });
  const shoeMat = new THREE.MeshStandardMaterial({ color: 0x1d1f23, roughness: 0.62, metalness: 0.08, envMapIntensity: 0.45 });
  const soleMat = new THREE.MeshStandardMaterial({ color: 0x484b4e, roughness: 0.9 });
  const scarfMat = new THREE.MeshStandardMaterial({ color: scarfCol, roughness: 0.9, metalness: 0.0, envMapIntensity: 0.3 });
  const skinMat = new THREE.MeshStandardMaterial({ color: skinCol, roughness: 0.76, envMapIntensity: 0.3 });
  const crownMat = new THREE.MeshStandardMaterial({
    map: crownTex,
    roughness: hatType === 'none' ? 0.68 : 0.88,
    metalness: 0.02,
    envMapIntensity: hatType === 'none' ? 0.55 : 0.3,
  });
  disposables.push(jacketMat, pantsMat, shoeMat, soleMat, scarfMat, skinMat, crownMat);

  // Soft dual-layer ground contact AO shadow directly under feet
  if (glowTex) {
    const aoGeo = new THREE.PlaneGeometry(1.06, 1.06);
    aoGeo.rotateX(-Math.PI / 2);
    const aoMat = new THREE.MeshBasicMaterial({
      map: glowTex,
      color: 0x05070a,
      transparent: true,
      opacity: 0.44,
      depthWrite: false,
    });
    const ao = new THREE.Mesh(aoGeo, aoMat);
    ao.position.y = 0.01;
    group.add(ao);
    disposables.push(aoGeo, aoMat);
  }

  // Sculpted legs & shoes with sole rim pivoted near hip height (0.78m)
  const legGeo = new THREE.CylinderGeometry(0.068, 0.056, 0.72, 10);
  legGeo.translate(0, -0.36, 0);
  const shoeGeo = new THREE.BoxGeometry(0.11, 0.065, 0.21);
  shoeGeo.translate(0, -0.73, 0.045);
  const soleGeo = new THREE.BoxGeometry(0.116, 0.02, 0.22);
  soleGeo.translate(0, -0.762, 0.045);

  const leftLeg = new THREE.Mesh(legGeo, pantsMat);
  leftLeg.position.set(-0.095, 0.78, 0);
  leftLeg.castShadow = true;
  leftLeg.add(new THREE.Mesh(shoeGeo, shoeMat), new THREE.Mesh(soleGeo, soleMat));
  group.add(leftLeg);

  const rightLeg = new THREE.Mesh(legGeo, pantsMat);
  rightLeg.position.set(0.095, 0.78, 0);
  rightLeg.castShadow = true;
  rightLeg.add(new THREE.Mesh(shoeGeo, shoeMat), new THREE.Mesh(soleGeo, soleMat));
  group.add(rightLeg);

  // Tailored flared coat torso with wider rounded shoulders for crisp 90° top-down silhouette
  const coatGeo = new THREE.CylinderGeometry(0.195, 0.242, 0.6, 14);
  const coat = new THREE.Mesh(coatGeo, jacketMat);
  coat.scale.set(1.18, 1, 0.69);
  coat.position.y = 1.02;
  coat.castShadow = true;
  coat.receiveShadow = true;
  group.add(coat);

  // Sculpted broad coat shoulder yoke
  const shoulderGeo = new THREE.SphereGeometry(0.246, 16, 12);
  const shoulders = new THREE.Mesh(shoulderGeo, jacketMat);
  shoulders.scale.set(1.2, 0.45, 0.74);
  shoulders.position.y = 1.28;
  shoulders.castShadow = true;
  shoulders.receiveShadow = true;
  group.add(shoulders);

  // Layered scarf/muffler collar + short draped end visible from above
  const collarGeo = new THREE.TorusGeometry(0.12, 0.046, 9, 16);
  collarGeo.rotateX(Math.PI / 2);
  const collar = new THREE.Mesh(collarGeo, scarfMat);
  collar.position.set(0, 1.355, 0.012);
  group.add(collar);

  const scarfTailGeo = new THREE.BoxGeometry(0.075, 0.028, 0.16);
  const scarfTail = new THREE.Mesh(scarfTailGeo, scarfMat);
  scarfTail.position.set(0.06, 1.355, 0.12);
  scarfTail.rotation.y = 0.28;
  group.add(scarfTail);

  // Tapered sleeves with cuffs pivoted near shoulders
  const armGeo = new THREE.CylinderGeometry(0.058, 0.049, 0.52, 9);
  armGeo.translate(0, -0.26, 0);
  const handGeo = new THREE.SphereGeometry(0.042, 8, 6);
  handGeo.translate(0, -0.53, 0);

  const leftArm = new THREE.Mesh(armGeo, jacketMat);
  leftArm.position.set(-0.275, 1.27, 0);
  leftArm.castShadow = true;
  leftArm.add(new THREE.Mesh(handGeo, skinMat));
  group.add(leftArm);

  const rightArm = new THREE.Mesh(armGeo, jacketMat);
  rightArm.position.set(0.275, 1.27, 0);
  rightArm.castShadow = true;
  rightArm.add(new THREE.Mesh(handGeo, skinMat));
  group.add(rightArm);

  // Head with top-down textured hair crown / baseball cap / knit beanie
  const headGeo = new THREE.SphereGeometry(0.136, 16, 12);
  const head = new THREE.Mesh(headGeo, skinMat);
  head.position.y = 1.495;
  head.castShadow = true;
  group.add(head);

  const crownGeo = new THREE.SphereGeometry(0.146, 16, 10, 0, Math.PI * 2, 0, Math.PI * 0.62);
  const crown = new THREE.Mesh(crownGeo, crownMat);
  crown.position.set(0, 1.508, -0.01);
  crown.castShadow = true;
  group.add(crown);

  // Curved visor brim when wearing a baseball cap (distinct silhouette from top-down!)
  if (hatType === 'cap') {
    const brimGeo = new THREE.CylinderGeometry(0.145, 0.155, 0.018, 12, 1, false, -Math.PI * 0.42, Math.PI * 0.84);
    const brim = new THREE.Mesh(brimGeo, crownMat);
    brim.position.set(0, 1.518, 0.085);
    brim.rotation.x = 0.12;
    brim.castShadow = true;
    group.add(brim);
    disposables.push(brimGeo);
  }

  // Backpack or shoulder tote bag with visible top straps
  const bagRoll = rng();
  if (bagRoll > 0.25) {
    const bagCol = rng() > 0.5 ? 0x22262b : 0x564334;
    const bagMat = new THREE.MeshStandardMaterial({ color: bagCol, roughness: 0.78, metalness: 0.05, envMapIntensity: 0.4 });
    if (bagRoll > 0.52) {
      // Daypack with twin shoulder straps wrapping over jacket shoulders
      const bagGeo = new THREE.BoxGeometry(0.27, 0.36, 0.15);
      const bag = new THREE.Mesh(bagGeo, bagMat);
      bag.position.set(0, 1.11, -0.185);
      bag.castShadow = true;
      group.add(bag);

      const strapGeo = new THREE.BoxGeometry(0.042, 0.035, 0.26);
      for (const sx of [-0.11, 0.11]) {
        const strap = new THREE.Mesh(strapGeo, bagMat);
        strap.position.set(sx, 1.355, -0.05);
        group.add(strap);
      }
      disposables.push(bagGeo, strapGeo);
    } else {
      // Side crossbody/tote bag clearly readable from overhead
      const toteGeo = new THREE.BoxGeometry(0.13, 0.3, 0.32);
      const side = rng() > 0.5 ? 1 : -1;
      const tote = new THREE.Mesh(toteGeo, bagMat);
      tote.position.set(side * 0.26, 0.94, 0.04);
      tote.castShadow = true;
      group.add(tote);
      disposables.push(toteGeo);
    }
    disposables.push(bagMat);
  }

  // Ribbed 8-gore rain umbrella with stitched texture & wet droplet beads
  const umbrellaGroup = new THREE.Group();
  umbrellaGroup.position.set(0.05, 1.9, 0.03);
  umbrellaGroup.rotation.z = -0.08;
  umbrellaGroup.rotation.x = 0.07;
  umbrellaGroup.visible = startWithUmbrella;

  const umbCol = UMBRELLA_COLORS[Math.floor(rng() * UMBRELLA_COLORS.length)];
  const isVinyl = umbCol === 0xd6dfe7 || umbCol === 0xcad3db;
  const umbTex = propTex?.umbrellaOverride
    ? propTex.umbrellaOverride
    : buildUmbrellaCanopyTexture(umbCol, isVinyl, 4);
  if (!propTex?.umbrellaOverride) disposables.push(umbTex);

  const canopyGeo = new THREE.SphereGeometry(0.58, 16, 8, 0, Math.PI * 2, 0, Math.PI * 0.42);
  const canopyMat = new THREE.MeshStandardMaterial({
    color: propTex?.umbrellaOverride ? umbCol : 0xffffff,
    map: umbTex,
    roughness: isVinyl ? 0.28 : 0.6,
    metalness: 0.04,
    transparent: isVinyl,
    opacity: isVinyl ? 0.82 : 1.0,
    envMapIntensity: isVinyl ? 0.85 : 0.5,
    side: THREE.DoubleSide,
  });
  const canopy = new THREE.Mesh(canopyGeo, canopyMat);
  canopy.scale.set(1, 0.55, 1);
  canopy.position.y = -0.16;
  canopy.castShadow = true;
  canopy.receiveShadow = true;
  umbrellaGroup.add(canopy);

  const ferruleGeo = new THREE.CylinderGeometry(0.015, 0.022, 0.68, 6);
  const ferruleMat = new THREE.MeshStandardMaterial({ color: 0x454d56, roughness: 0.42, metalness: 0.7 });
  const shaft = new THREE.Mesh(ferruleGeo, ferruleMat);
  shaft.position.y = -0.22;
  umbrellaGroup.add(shaft);

  const ribGeo = new THREE.CylinderGeometry(0.004, 0.004, 0.56, 4);
  ribGeo.translate(0, 0.28, 0);
  for (let r = 0; r < 8; r++) {
    const rib = new THREE.Mesh(ribGeo, ferruleMat);
    rib.position.y = 0.08;
    rib.rotation.z = Math.PI * 0.37;
    rib.rotation.y = (r / 8) * Math.PI * 2;
    umbrellaGroup.add(rib);
  }
  group.add(umbrellaGroup);

  disposables.push(
    legGeo,
    shoeGeo,
    soleGeo,
    coatGeo,
    shoulderGeo,
    collarGeo,
    scarfTailGeo,
    armGeo,
    handGeo,
    headGeo,
    crownGeo,
    canopyGeo,
    canopyMat,
    ferruleGeo,
    ferruleMat,
    ribGeo,
  );

  const setWalkPhase = (phase: number, walking: boolean) => {
    const amp = walking ? 0.52 : 0.0;
    leftLeg.rotation.x = Math.sin(phase) * amp;
    rightLeg.rotation.x = -Math.sin(phase) * amp;
    leftArm.rotation.x = -Math.sin(phase) * amp * 0.72;
    rightArm.rotation.x = umbrellaGroup.visible ? -0.35 : Math.sin(phase) * amp * 0.72;
  };

  const setUmbrellaVisible = (visible: boolean) => {
    umbrellaGroup.visible = visible;
  };

  return {
    group,
    leftLeg,
    rightLeg,
    leftArm,
    rightArm,
    setWalkPhase,
    setUmbrellaVisible,
    dispose: () => disposables.forEach((d) => d.dispose()),
  };
}

export { buildRadialGlowTexture };
