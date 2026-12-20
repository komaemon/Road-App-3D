export const APP_VERSION = 'v0.9.8';

export type MotionEasing = 'sin' | 'easeInOut' | 'cubic' | 'linear';

export type WeatherMode = 'sunny' | 'cloudy' | 'rain' | 'snow';

export type PresetRoadCategory = 'city' | 'bypass' | 'mountain-highway' | 'residential';

export type PresetRoadFilter = 'all' | PresetRoadCategory;

export type PresetWeatherFilter = 'all' | WeatherMode;

export type SeasonMode = 'spring' | 'summer' | 'autumn' | 'winter';

export type LaneConfig =
  | 'oneway-1'
  | 'oneway-2'
  | 'oneway-3'
  | 'twoway-1'
  | 'twoway-2';

export type SpeedLimitValue = 0 | 30 | 40 | 50 | 60;

export type ArrowStyle =
  | 'none'
  | 'straight'
  | 'left'
  | 'right'
  | 'straight-left'
  | 'straight-right';

export type SignalControlMode = 'auto' | 'green' | 'yellow' | 'red';

export type SignalPhase = 'green' | 'yellow' | 'red';

export type PedSignalState = 'walk' | 'blink' | 'stop';

export type ControlTab =
  | 'driving'
  | 'road'
  | 'surface'
  | 'weather'
  | 'props'
  | 'save';

export type FlowerPalette = 'mixed' | 'sakura' | 'marigold' | 'lavender' | 'white';

export type PlanterMaterialStyle = 'concrete' | 'stone' | 'terracotta' | 'dark-metal';

export type SidewalkPattern =
  | 'interlocking'
  | 'checker'
  | 'herringbone'
  | 'large-slab'
  | 'tile-grid'
  | 'tactile-accent';

export type SidewalkColorPreset =
  | 'gray'
  | 'sand'
  | 'slate'
  | 'charcoal'
  | 'retro'
  | 'snow-country';

export type GuardrailColor = 'galvanized' | 'white' | 'brown' | 'dark';

export type CustomTextureKey =
  | 'asphaltAlbedo'
  | 'asphaltNormal'
  | 'asphaltRoughness'
  | 'sidewalkAlbedo';

export type TextureLoadState = 'idle' | 'loading' | 'loaded' | 'fallback';

export interface CustomTextureStatusMap {
  asphaltAlbedo: TextureLoadState;
  asphaltNormal: TextureLoadState;
  asphaltRoughness: TextureLoadState;
  sidewalkAlbedo: TextureLoadState;
}

export interface RoadDisplayConfig {
  // Camera & Coordinate System
  pitchDeg: number; // 30 to 90 (default 90 top-down)
  zoom: number; // 0.35 to 3.0 (distance factor)
  panX: number; // world offset X
  panZ: number; // world offset Z
  headingDeg: number; // travel heading, 0 = left (-X)
  idleHideSec: number; // 5 to 120, default 20
  topBarVisible: boolean; // legacy alias kept in sync with panelsVisible
  panelsVisible: boolean; // synchronized top bar + bottom 6-tab panel visibility
  panelWakeMode: 'click-or-double-tap'; // hover wake removed in v0.9.7
  renderMarginScale: number; // 1.0 to 2.0 viewport overscan / pre-render margin

  // Driving & Vehicle Guide
  scrollActive: boolean;
  speedKmh: number; // 0 to 120
  motionEasing: MotionEasing;
  accelDurationSec: number; // 0.8 to 8.0s smooth start-up duration
  decelDurationSec: number; // 0.8 to 8.0s smooth stop duration
  stopAtLine: boolean;
  guideVisible: boolean;
  guideLength: number; // meters equivalent
  guideWidth: number;
  guideScaleMult: number;
  guideOpacity: number; // 0 to 1
  guideColor: string;
  guideLinkedScale: boolean; // default ON

  // Traffic Signal
  signalMode: SignalControlMode;
  signalCycleGreenSec: number;
  signalCycleYellowSec: number;
  signalCycleRedSec: number;
  trafficLightScale: number;
  trafficLightTiltBias: number; // 0 to 35 deg upward compensation
  trafficLightTiltAuto: boolean; // optional pitch-linked auto tilt
  pedestrianCount: number; // 0 to 14
  pedClearance: number; // 0.40 to 1.60m minimum spacing radius
  pedAvoidanceEnabled: boolean; // pedestrian-to-pedestrian steering & separation
  pedPauseRatio: number; // 0.0 to 0.65 share of walkers who pause naturally on sidewalk
  pedSpeedVariance: number; // 0.0 to 0.70 individual walking speed diversity

  // Road & Markings
  laneConfig: LaneConfig;
  laneWidthScale: number;
  crosswalkEnabled: boolean;
  crosswalkWidth: number; // 2.0 to 10.0 meters
  crosswalkLoopMeters: 64 | 128 | 192; // periodic intersection anchor loop length (multiples of 64m marking tile)
  crosswalkStripeCount: number; // 4 to 16 zebra stripes
  crosswalkStripeRatio: number; // 0.30 to 0.78 stripe paint fill ratio
  crosswalkStopGap: number; // 0.5 to 8.0 meters gap to stop line
  crosswalkWearLinked: boolean; // link crosswalk wear to markingWear
  crosswalkWearBias: number; // -0.5 to +0.5 fine adjustment when linked
  crosswalkWear: number; // 0.0 to 1.0 standalone crosswalk wear when unlinked
  stopLineEnabled: boolean;
  diamondMarkEnabled: boolean;
  speedLimit: SpeedLimitValue;
  arrowStyle: ArrowStyle;
  noUTurnEnabled: boolean;
  busPriorityEnabled: boolean;
  markingWear: number; // 0.0 (fresh) to 1.0 (heavily worn)
  markingScale: number;
  markingOrientationSync: boolean; // lock all road marking orientations to lane travel direction
  centerLineYellow: boolean;

  // Surface, Asphalt & Snow
  asphaltTone: number; // 0.15 (dark) to 0.55 (light gray)
  crackIntensity: number; // 0 to 1
  patchIntensity: number; // 0 to 1
  wetnessOverride: number; // 0 to 1 (extra dampness even after rain)
  puddleAmount: number; // 0 to 1
  snowAmount: number; // 0 to 1
  snowRutClear: number; // 0 to 1
  tireTrackScale: number;
  customTexturesEnabled: boolean;

  // Weather & Lighting
  weather: WeatherMode;
  precipitation: number; // 0.0 to 1.0 single slider for rain/snow
  sunIntensity: number; // 0.0 to 3.5
  sunTempK: number; // 2400 (warm sunset) to 9500 (cool moonlight/overcast)
  sunAzimuthDeg: number; // 0 to 360
  sunElevationDeg: number; // 10 to 85
  ambientIntensity: number; // 0.05 to 2.0
  shadowSoftness: number; // 0.5 to 5.0
  masterBrightness: number; // 0.00 (pitch black) to 2.00 master exposure/light gain
  nightStreetLights: boolean;
  streetLightIntensity: number; // 0.00 to 3.00 luminaire glow & ground illumination gain

  // Roadside Props
  treesEnabled: boolean;
  season: SeasonMode;
  treeScale: number;
  treeOffset: number; // 0.0 to 4.5m extra setback from curb/road edge
  treeSpacing: number; // 6.0 to 36.0m longitudinal pitch between street trees
  treeBranchDensity: number; // 0.4 to 1.8 skeletal secondary/twig density
  treeFoliageDensity: number; // 0.3 to 1.6 layered foliage volume & canopy openness
  plantersEnabled: boolean;
  flowerPalette: FlowerPalette;
  planterStyle: PlanterMaterialStyle;
  planterScale: number;
  planterOffset: number; // 0.0 to 4.5m extra setback from curb/walkway
  planterSpacing: number; // 3.0 to 24.0m longitudinal pitch between planters
  streetLightOffsetX: number; // -12 to +12m along-road shift
  streetLightSpacing: number; // 8 to 36m pitch between streetlights
  polesEnabled: boolean;
  wiresEnabled: boolean;
  poleScale: number;
  cubicleEnabled: boolean;
  cubicleScale: number;
  guardrailEnabled: boolean;
  guardrailHeight: number; // 0.55 to 1.25m
  guardrailOffset: number; // -0.08 to 0.45m from curb edge
  guardrailColor: GuardrailColor;
  gutterEnabled: boolean;
  gutterRust: number; // 0 to 1
  gutterScale: number;
  sidewalkWidthScale: number; // 0.75 to 1.80 multiplier over widened 5.85m base sidewalk
  sidewalkPattern: SidewalkPattern;
  sidewalkColorPreset: SidewalkColorPreset;
  sidewalkTileScale: number;
  sidewalkGroutWidth: number; // 0.01 to 0.18
  sidewalkColorVariation: number; // 0 to 1
  tactileBlockEnabled: boolean;
  tactileTileSize: number; // 0.20 to 0.60m per 1:1 square tile
  propScale: number; // global roadside prop fine scale
}

export interface HistoryEntry {
  id: string;
  label: string;
  savedAt: string;
  config: RoadDisplayConfig;
  presetId?: string;
  presetWeatherFilter?: PresetWeatherFilter;
  presetRoadFilter?: PresetRoadFilter;
}

export interface SimulationStatus {
  phase: SignalPhase;
  pedSignal: PedSignalState;
  crossingPedestrians: number;
  waitingPedestrians: number;
  exitingPedestrians: number;
  effectiveSpeedKmh: number;
  stoppedBySafetyInterlock: boolean;
  stoppedByRedLight: boolean;
  distanceToStopLine: number;
}

export const DEFAULT_CONFIG: RoadDisplayConfig = {
  // Camera
  pitchDeg: 90,
  zoom: 1.0,
  panX: 0,
  panZ: 0,
  headingDeg: 0,
  idleHideSec: 20,
  topBarVisible: true,
  panelsVisible: true,
  panelWakeMode: 'click-or-double-tap',
  renderMarginScale: 1.35,

  // Driving & Guide
  scrollActive: true,
  speedKmh: 36,
  motionEasing: 'sin',
  accelDurationSec: 3.2,
  decelDurationSec: 3.6,
  stopAtLine: true,
  guideVisible: true,
  guideLength: 4.5,
  guideWidth: 1.9,
  guideScaleMult: 1.0,
  guideOpacity: 0.72,
  guideColor: '#38bdf8',
  guideLinkedScale: true,

  // Signals & Pedestrians
  signalMode: 'auto',
  signalCycleGreenSec: 11,
  signalCycleYellowSec: 3,
  signalCycleRedSec: 10,
  trafficLightScale: 1.0,
  trafficLightTiltBias: 16,
  trafficLightTiltAuto: false,
  pedestrianCount: 7,
  pedClearance: 0.78,
  pedAvoidanceEnabled: true,
  pedPauseRatio: 0.22,
  pedSpeedVariance: 0.35,

  // Road & Markings
  laneConfig: 'twoway-1',
  laneWidthScale: 1.0,
  crosswalkEnabled: true,
  crosswalkWidth: 3.8,
  crosswalkLoopMeters: 128,
  crosswalkStripeCount: 8,
  crosswalkStripeRatio: 0.56,
  crosswalkStopGap: 1.2,
  crosswalkWearLinked: true,
  crosswalkWearBias: 0.0,
  crosswalkWear: 0.22,
  stopLineEnabled: true,
  diamondMarkEnabled: true,
  speedLimit: 40,
  arrowStyle: 'straight',
  noUTurnEnabled: false,
  busPriorityEnabled: false,
  markingWear: 0.22,
  markingScale: 1.0,
  markingOrientationSync: true,
  centerLineYellow: true,

  // Surface & Snow
  asphaltTone: 0.26,
  crackIntensity: 0.35,
  patchIntensity: 0.28,
  wetnessOverride: 0.0,
  puddleAmount: 0.35,
  snowAmount: 0.0,
  snowRutClear: 0.65,
  tireTrackScale: 1.0,
  customTexturesEnabled: false,

  // Weather & Lighting (natural outdoor diffused sky + restrained direct sun)
  weather: 'sunny',
  precipitation: 0.0,
  sunIntensity: 1.38,
  sunTempK: 5600,
  sunAzimuthDeg: 132,
  sunElevationDeg: 52,
  ambientIntensity: 0.88,
  shadowSoftness: 3.4,
  masterBrightness: 1.0,
  nightStreetLights: false,
  streetLightIntensity: 1.0,

  // Roadside Props
  treesEnabled: true,
  season: 'summer',
  treeScale: 1.0,
  treeOffset: 1.85,
  treeSpacing: 12.0,
  treeBranchDensity: 1.0,
  treeFoliageDensity: 1.0,
  plantersEnabled: true,
  flowerPalette: 'mixed',
  planterStyle: 'concrete',
  planterScale: 1.0,
  planterOffset: 0.72,
  planterSpacing: 12.0,
  streetLightOffsetX: 0.0,
  streetLightSpacing: 18.0,
  polesEnabled: true,
  wiresEnabled: true,
  poleScale: 1.0,
  cubicleEnabled: true,
  cubicleScale: 1.0,
  guardrailEnabled: true,
  guardrailHeight: 0.82,
  guardrailOffset: 0.06,
  guardrailColor: 'galvanized',
  gutterEnabled: true,
  gutterRust: 0.35,
  gutterScale: 1.0,
  sidewalkWidthScale: 1.0,
  sidewalkPattern: 'interlocking',
  sidewalkColorPreset: 'gray',
  sidewalkTileScale: 1.0,
  sidewalkGroutWidth: 0.022,
  sidewalkColorVariation: 0.35,
  tactileBlockEnabled: true,
  tactileTileSize: 0.3,
  propScale: 1.0,
};

const HEX_COLOR_RE = /^#[0-9a-fA-F]{6}$/;

function clampNum(v: unknown, min: number, max: number, fallback: number): number {
  const n = typeof v === 'number' ? v : Number(v);
  if (!Number.isFinite(n)) return fallback;
  return Math.min(max, Math.max(min, n));
}

function asBool(v: unknown, fallback: boolean): boolean {
  return typeof v === 'boolean' ? v : fallback;
}

function asEnum<T extends string>(v: unknown, allowed: readonly T[], fallback: T): T {
  return typeof v === 'string' && (allowed as readonly string[]).includes(v)
    ? (v as T)
    : fallback;
}

/**
 * Normalizes any partial/imported JSON object onto DEFAULT_CONFIG,
 * filling missing keys and clamping numeric ranges safely.
 */
export function normalizeConfig(raw: unknown): RoadDisplayConfig {
  const src = (raw && typeof raw === 'object' ? raw : {}) as Partial<Record<keyof RoadDisplayConfig, unknown>>;
  const d = DEFAULT_CONFIG;

  const laneConfig = asEnum<LaneConfig>(
    src.laneConfig,
    ['oneway-1', 'oneway-2', 'oneway-3', 'twoway-1', 'twoway-2'],
    d.laneConfig,
  );

  const speedValRaw = Number(src.speedLimit);
  const speedLimit: SpeedLimitValue = ([0, 30, 40, 50, 60] as number[]).includes(speedValRaw)
    ? (speedValRaw as SpeedLimitValue)
    : d.speedLimit;

  const guideColor =
    typeof src.guideColor === 'string' && HEX_COLOR_RE.test(src.guideColor)
      ? src.guideColor
      : d.guideColor;

  return {
    pitchDeg: clampNum(src.pitchDeg, 30, 90, d.pitchDeg),
    zoom: clampNum(src.zoom, 0.35, 3.0, d.zoom),
    panX: clampNum(src.panX, -24, 24, d.panX),
    panZ: clampNum(src.panZ, -24, 24, d.panZ),
    headingDeg: clampNum(src.headingDeg, -180, 180, d.headingDeg),
    idleHideSec: clampNum(src.idleHideSec, 5, 120, d.idleHideSec),
    topBarVisible: asBool(src.panelsVisible ?? src.topBarVisible, d.topBarVisible),
    panelsVisible: asBool(src.panelsVisible ?? src.topBarVisible, d.panelsVisible),
    panelWakeMode: asEnum<'click-or-double-tap'>(
      src.panelWakeMode,
      ['click-or-double-tap'],
      d.panelWakeMode,
    ),
    renderMarginScale: clampNum(src.renderMarginScale, 1.0, 2.0, d.renderMarginScale),

    scrollActive: asBool(src.scrollActive, d.scrollActive),
    speedKmh: clampNum(src.speedKmh, 0, 160, d.speedKmh),
    motionEasing: asEnum<MotionEasing>(
      src.motionEasing,
      ['sin', 'easeInOut', 'cubic', 'linear'],
      d.motionEasing,
    ),
    accelDurationSec: clampNum(src.accelDurationSec, 0.8, 8.0, d.accelDurationSec),
    decelDurationSec: clampNum(src.decelDurationSec, 0.8, 8.0, d.decelDurationSec),
    stopAtLine: asBool(src.stopAtLine, d.stopAtLine),
    guideVisible: asBool(src.guideVisible, d.guideVisible),
    guideLength: clampNum(src.guideLength, 1.5, 14, d.guideLength),
    guideWidth: clampNum(src.guideWidth, 0.9, 5.5, d.guideWidth),
    guideScaleMult: clampNum(src.guideScaleMult, 0.4, 3.0, d.guideScaleMult),
    guideOpacity: clampNum(src.guideOpacity, 0.05, 1.0, d.guideOpacity),
    guideColor,
    guideLinkedScale: asBool(src.guideLinkedScale, d.guideLinkedScale),

    signalMode: asEnum<SignalControlMode>(src.signalMode, ['auto', 'green', 'yellow', 'red'], d.signalMode),
    signalCycleGreenSec: clampNum(src.signalCycleGreenSec, 3, 60, d.signalCycleGreenSec),
    signalCycleYellowSec: clampNum(src.signalCycleYellowSec, 1, 10, d.signalCycleYellowSec),
    signalCycleRedSec: clampNum(src.signalCycleRedSec, 3, 60, d.signalCycleRedSec),
    trafficLightScale: clampNum(src.trafficLightScale, 0.4, 3.0, d.trafficLightScale),
    trafficLightTiltBias: clampNum(src.trafficLightTiltBias, 0, 35, d.trafficLightTiltBias),
    trafficLightTiltAuto: asBool(src.trafficLightTiltAuto, d.trafficLightTiltAuto),
    pedestrianCount: Math.round(clampNum(src.pedestrianCount, 0, 14, d.pedestrianCount)),
    pedClearance: clampNum(src.pedClearance, 0.4, 1.6, d.pedClearance),
    pedAvoidanceEnabled: asBool(src.pedAvoidanceEnabled, d.pedAvoidanceEnabled),
    pedPauseRatio: clampNum(src.pedPauseRatio, 0.0, 0.65, d.pedPauseRatio),
    pedSpeedVariance: clampNum(src.pedSpeedVariance, 0.0, 0.7, d.pedSpeedVariance),

    laneConfig,
    laneWidthScale: clampNum(src.laneWidthScale, 0.6, 2.2, d.laneWidthScale),
    crosswalkEnabled: asBool(src.crosswalkEnabled, d.crosswalkEnabled),
    crosswalkWidth: clampNum(src.crosswalkWidth, 2.0, 10.0, d.crosswalkWidth),
    crosswalkLoopMeters: ([64, 128, 192] as number[]).includes(Number(src.crosswalkLoopMeters))
      ? (Number(src.crosswalkLoopMeters) as 64 | 128 | 192)
      : d.crosswalkLoopMeters,
    crosswalkStripeCount: Math.round(clampNum(src.crosswalkStripeCount, 4, 16, d.crosswalkStripeCount)),
    crosswalkStripeRatio: clampNum(src.crosswalkStripeRatio, 0.3, 0.78, d.crosswalkStripeRatio),
    crosswalkStopGap: clampNum(src.crosswalkStopGap, 0.5, 8.0, d.crosswalkStopGap),
    crosswalkWearLinked: asBool(src.crosswalkWearLinked, d.crosswalkWearLinked),
    crosswalkWearBias: clampNum(src.crosswalkWearBias, -0.5, 0.5, d.crosswalkWearBias),
    crosswalkWear: clampNum(src.crosswalkWear, 0, 1, d.crosswalkWear),
    stopLineEnabled: asBool(src.stopLineEnabled, d.stopLineEnabled),
    diamondMarkEnabled: asBool(src.diamondMarkEnabled, d.diamondMarkEnabled),
    speedLimit,
    arrowStyle: asEnum<ArrowStyle>(
      src.arrowStyle,
      ['none', 'straight', 'left', 'right', 'straight-left', 'straight-right'],
      d.arrowStyle,
    ),
    noUTurnEnabled: asBool(src.noUTurnEnabled, d.noUTurnEnabled),
    busPriorityEnabled: asBool(src.busPriorityEnabled, d.busPriorityEnabled),
    markingWear: clampNum(src.markingWear, 0, 1, d.markingWear),
    markingScale: clampNum(src.markingScale, 0.5, 3.0, d.markingScale),
    markingOrientationSync: asBool(src.markingOrientationSync, d.markingOrientationSync),
    centerLineYellow: asBool(src.centerLineYellow, d.centerLineYellow),

    asphaltTone: clampNum(src.asphaltTone, 0.12, 0.62, d.asphaltTone),
    crackIntensity: clampNum(src.crackIntensity, 0, 1, d.crackIntensity),
    patchIntensity: clampNum(src.patchIntensity, 0, 1, d.patchIntensity),
    wetnessOverride: clampNum(src.wetnessOverride, 0, 1, d.wetnessOverride),
    puddleAmount: clampNum(src.puddleAmount, 0, 1, d.puddleAmount),
    snowAmount: clampNum(src.snowAmount, 0, 1, d.snowAmount),
    snowRutClear: clampNum(src.snowRutClear, 0, 1, d.snowRutClear),
    tireTrackScale: clampNum(src.tireTrackScale, 0.4, 3.0, d.tireTrackScale),
    customTexturesEnabled: asBool(src.customTexturesEnabled, d.customTexturesEnabled),

    weather: asEnum<WeatherMode>(src.weather, ['sunny', 'cloudy', 'rain', 'snow'], d.weather),
    precipitation: clampNum(src.precipitation, 0, 1, d.precipitation),
    sunIntensity: clampNum(src.sunIntensity, 0, 3.8, d.sunIntensity),
    sunTempK: clampNum(src.sunTempK, 2200, 10000, d.sunTempK),
    sunAzimuthDeg: clampNum(src.sunAzimuthDeg, 0, 360, d.sunAzimuthDeg),
    sunElevationDeg: clampNum(src.sunElevationDeg, 8, 88, d.sunElevationDeg),
    ambientIntensity: clampNum(src.ambientIntensity, 0.05, 2.2, d.ambientIntensity),
    shadowSoftness: clampNum(src.shadowSoftness, 0.5, 6.0, d.shadowSoftness),
    masterBrightness: clampNum(src.masterBrightness, 0.0, 2.0, d.masterBrightness),
    nightStreetLights: asBool(src.nightStreetLights, d.nightStreetLights),
    streetLightIntensity: clampNum(src.streetLightIntensity, 0.0, 3.0, d.streetLightIntensity),

    treesEnabled: asBool(src.treesEnabled, d.treesEnabled),
    season: asEnum<SeasonMode>(src.season, ['spring', 'summer', 'autumn', 'winter'], d.season),
    treeScale: clampNum(src.treeScale, 0.35, 3.5, d.treeScale),
    treeOffset: clampNum(src.treeOffset, 0.0, 4.5, d.treeOffset),
    treeSpacing: clampNum(src.treeSpacing, 6.0, 36.0, d.treeSpacing),
    treeBranchDensity: clampNum(src.treeBranchDensity, 0.4, 1.8, d.treeBranchDensity),
    treeFoliageDensity: clampNum(src.treeFoliageDensity, 0.3, 1.6, d.treeFoliageDensity),
    plantersEnabled: asBool(src.plantersEnabled, d.plantersEnabled),
    flowerPalette: asEnum<FlowerPalette>(
      src.flowerPalette,
      ['mixed', 'sakura', 'marigold', 'lavender', 'white'],
      d.flowerPalette,
    ),
    planterStyle: asEnum<PlanterMaterialStyle>(
      src.planterStyle,
      ['concrete', 'stone', 'terracotta', 'dark-metal'],
      d.planterStyle,
    ),
    planterScale: clampNum(src.planterScale, 0.35, 3.5, d.planterScale),
    planterOffset: clampNum(src.planterOffset, 0.0, 4.5, d.planterOffset),
    planterSpacing: clampNum(src.planterSpacing, 3.0, 24.0, d.planterSpacing),
    streetLightOffsetX: clampNum(src.streetLightOffsetX, -12, 12, d.streetLightOffsetX),
    streetLightSpacing: clampNum(src.streetLightSpacing, 8, 36, d.streetLightSpacing),
    polesEnabled: asBool(src.polesEnabled, d.polesEnabled),
    wiresEnabled: asBool(src.wiresEnabled, d.wiresEnabled),
    poleScale: clampNum(src.poleScale, 0.35, 3.2, d.poleScale),
    cubicleEnabled: asBool(src.cubicleEnabled, d.cubicleEnabled),
    cubicleScale: clampNum(src.cubicleScale, 0.35, 3.2, d.cubicleScale),
    guardrailEnabled: asBool(src.guardrailEnabled, d.guardrailEnabled),
    guardrailHeight: clampNum(src.guardrailHeight, 0.55, 1.25, d.guardrailHeight),
    guardrailOffset: clampNum(src.guardrailOffset, -0.08, 0.45, d.guardrailOffset),
    guardrailColor: asEnum<GuardrailColor>(
      src.guardrailColor,
      ['galvanized', 'white', 'brown', 'dark'],
      d.guardrailColor,
    ),
    gutterEnabled: asBool(src.gutterEnabled, d.gutterEnabled),
    gutterRust: clampNum(src.gutterRust, 0, 1, d.gutterRust),
    gutterScale: clampNum(src.gutterScale, 0.35, 3.0, d.gutterScale),
    sidewalkWidthScale: clampNum(src.sidewalkWidthScale, 0.75, 1.8, d.sidewalkWidthScale),
    sidewalkPattern: asEnum<SidewalkPattern>(
      src.sidewalkPattern,
      ['interlocking', 'checker', 'herringbone', 'large-slab', 'tile-grid', 'tactile-accent'],
      d.sidewalkPattern,
    ),
    sidewalkColorPreset: asEnum<SidewalkColorPreset>(
      src.sidewalkColorPreset,
      ['gray', 'sand', 'slate', 'charcoal', 'retro', 'snow-country'],
      d.sidewalkColorPreset,
    ),
    sidewalkTileScale: clampNum(src.sidewalkTileScale, 0.3, 3.0, d.sidewalkTileScale),
    sidewalkGroutWidth: clampNum(src.sidewalkGroutWidth, 0.01, 0.18, d.sidewalkGroutWidth),
    sidewalkColorVariation: clampNum(src.sidewalkColorVariation, 0, 1, d.sidewalkColorVariation),
    tactileBlockEnabled: asBool(src.tactileBlockEnabled, d.tactileBlockEnabled),
    tactileTileSize: clampNum(src.tactileTileSize, 0.2, 0.6, d.tactileTileSize),
    propScale: clampNum(src.propScale, 0.4, 2.8, d.propScale),
  };
}

/**
 * Returns lane topology details including 1-lane automatic restrictions.
 */
export function getLaneGeometry(laneConfig: LaneConfig) {
  switch (laneConfig) {
    case 'oneway-1':
      return {
        totalLanes: 1,
        forwardLanes: 1,
        opposingLanes: 0,
        isOneWay: true,
        isSingleLane: true,
        baseLaneWidth: 3.8,
        label: '一方通行 1車線',
      };
    case 'oneway-2':
      return {
        totalLanes: 2,
        forwardLanes: 2,
        opposingLanes: 0,
        isOneWay: true,
        isSingleLane: false,
        baseLaneWidth: 3.25,
        label: '一方通行 2車線',
      };
    case 'oneway-3':
      return {
        totalLanes: 3,
        forwardLanes: 3,
        opposingLanes: 0,
        isOneWay: true,
        isSingleLane: false,
        baseLaneWidth: 3.1,
        label: '一方通行 3車線',
      };
    case 'twoway-2':
      return {
        totalLanes: 4,
        forwardLanes: 2,
        opposingLanes: 2,
        isOneWay: false,
        isSingleLane: false,
        baseLaneWidth: 3.05,
        label: '往復 2車線ずつ（計4）',
      };
    case 'twoway-1':
    default:
      return {
        totalLanes: 2,
        forwardLanes: 1,
        opposingLanes: 1,
        isOneWay: false,
        isSingleLane: false,
        baseLaneWidth: 3.25,
        label: '往復 1車線ずつ（計2）',
      };
  }
}

/**
 * Computes effective guide-linked scale factor.
 * Reference vehicle guide width is 1.9m * 1.0x.
 */
export function getGuideLinkedFactor(config: RoadDisplayConfig): number {
  if (!config.guideLinkedScale) return 1.0;
  const effectiveW = config.guideWidth * config.guideScaleMult;
  return clampNum(effectiveW / 1.9, 0.45, 2.8, 1.0);
}

/**
 * Converts Kelvin color temperature (approx. 1800K - 12000K) to hex RGB integer.
 */
export function kelvinToHex(kelvin: number): number {
  const temp = clampNum(kelvin, 1800, 12000, 5600) / 100;
  let r: number;
  let g: number;
  let b: number;

  if (temp <= 66) {
    r = 255;
    g = 99.4708025861 * Math.log(temp) - 161.1195681661;
    b = temp <= 19 ? 0 : 138.5177312231 * Math.log(temp - 10) - 305.0447927307;
  } else {
    r = 329.698727446 * Math.pow(temp - 60, -0.1332047592);
    g = 288.1221695283 * Math.pow(temp - 60, -0.0755148492);
    b = 255;
  }

  const rc = Math.round(Math.min(255, Math.max(0, r)));
  const gc = Math.round(Math.min(255, Math.max(0, g)));
  const bc = Math.round(Math.min(255, Math.max(0, b)));
  return (rc << 16) | (gc << 8) | bc;
}
