import * as THREE from 'three';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';
import {
  getGuideLinkedFactor,
  getLaneGeometry,
  kelvinToHex,
  type CustomTextureKey,
  type CustomTextureStatusMap,
  type MotionEasing,
  type PedSignalState,
  type RoadDisplayConfig,
  type SignalPhase,
  type SimulationStatus,
} from '../types/config';
import { preloadExternalTextures, type LoadedCustomTextures } from './externalTextures';
import {
  createCubicle,
  createGuardrailRun,
  createOverheadWire,
  createPedestrian,
  createPedestrianSignalRig,
  createPlanter,
  createStreetLight,
  createStreetTree,
  createUtilityPole,
  createVehicleTrafficLightRig,
  type PedestrianRig,
  type PedSignalRig,
  type SharedPropTextures,
  type SharedSignalLensTextures,
  type StreetLightRig,
  type StreetTreeFoliageSets,
  type StreetTreeRig,
  type VehicleSignalRig,
} from './models';
import {
  buildAsphaltTextures,
  buildBarkTexture,
  buildConcretePropTexture,
  buildCrosswalkTexture,
  buildCubicleFrontTexture,
  buildCurbTextures,
  buildDieCastMetalTexture,
  buildFoliageClusterTexture,
  buildGalvanizedMetalTexture,
  buildGrateTexture,
  buildGuardrailTexture,
  buildPlanterFoliageCardTexture,
  buildPlanterMaterialTexture,
  buildRadialGlowTexture,
  buildRoadMarkingsTexture,
  buildSidewalkTextures,
  buildSignalLensTexture,
  buildSoilTexture,
  buildStreetLampOpticTexture,
  buildTactileBlockTexture,
  buildTireTrackTexture,
  buildTreeDappledShadowTexture,
  buildTreePitSoilTexture,
  buildWinterBranchTexture,
  type AsphaltTextureSet,
  type SidewalkTextureSet,
} from './proceduralTextures';

const BASE_ROAD_LENGTH = 84;
const ROAD_LENGTH = 256; // exact 4 × MARKING_TILE_LEN (64m) for seamless ultra-wide overscan
const ROAD_REPEAT_MULT = ROAD_LENGTH / BASE_ROAD_LENGTH;
const PROP_TILE_LEN = 36;
const PROP_TILE_OFFSETS = [-108, -72, -36, 0, 36, 72, 108]; // 7 × 36m = 252m ring buffer (wraps at ±126m far outside frustum)
const MARKING_TILE_LEN = 64;
const CROSSWALK_X = -3.4;

const _vec3 = new THREE.Vector3();
const _raycaster = new THREE.Raycaster();
const _ndc = new THREE.Vector2();
const _groundPlane = new THREE.Plane(new THREE.Vector3(0, 1, 0), -0.02);

export interface GuideCornerScreenPoints {
  frontLeft: { x: number; y: number };
  frontRight: { x: number; y: number };
  rearRight: { x: number; y: number };
  rearLeft: { x: number; y: number };
  center: { x: number; y: number };
  widthPx: number;
  heightPx: number;
}

interface PedestrianActor {
  id: number;
  rig: PedestrianRig;
  state: 'entering' | 'waiting' | 'crossing' | 'exiting' | 'paused';
  prePauseState: 'entering' | 'exiting';
  fromSide: 1 | -1; // +1 = +Z curb, -1 = -Z curb
  xOffset: number;
  waitSlotX: number;
  waitRow: 0 | 1 | 2;
  z: number;
  laneBiasZ: number;
  baseSpeedFactor: number; // -1..+1 personal slow/normal/brisk trait
  walkSpeed: number;
  speedScale: number;
  waitTimer: number;
  pauseTimer: number;
  pauseTargetX: number | null;
  pausePose: 'phone' | 'look';
  hasPaused: boolean;
  gaitPhase: number;
  exitDir: 1 | -1;
  retiring: boolean;
  stuckTimer: number;
  detourOffset: number;
  detourDir: 1 | -1;
}

interface SprayParticle {
  x: number;
  y: number;
  z: number;
  vx: number;
  vy: number;
  vz: number;
  life: number;
  maxLife: number;
  side: 1 | -1;
}

interface RippleRing {
  mesh: THREE.Mesh;
  mat: THREE.MeshBasicMaterial;
  age: number;
  maxAge: number;
  baseX: number;
  baseZ: number;
}

function detectSoftwareGl(): boolean {
  try {
    const c = document.createElement('canvas');
    const gl = c.getContext('webgl2');
    if (!gl) return true;
    const ext = gl.getExtension('WEBGL_debug_renderer_info');
    const param = ext ? ext.UNMASKED_RENDERER_WEBGL : gl.RENDERER;
    const gpu = String(gl.getParameter(param) || '');
    gl.getExtension('WEBGL_lose_context')?.loseContext();
    return /SwiftShader|llvmpipe|softpipe|Software|Basic Render/i.test(gpu);
  } catch {
    return true;
  }
}

export class RoadDisplayEngine {
  private container: HTMLElement;
  private isSoftwareGl: boolean;
  private renderer: THREE.WebGLRenderer;
  private scene: THREE.Scene;
  private camera: THREE.PerspectiveCamera;
  private worldRoot: THREE.Group;

  // Lighting
  private sunLight: THREE.DirectionalLight;
  private hemiLight: THREE.HemisphereLight;
  private fillLight: THREE.DirectionalLight;

  // Core Groups
  private roadGroup: THREE.Group;
  private propTilesGroup: THREE.Group;
  private treeRingGroup: THREE.Group;
  private planterRingGroup: THREE.Group;
  private intersectionGroup: THREE.Group;
  private crosswalkClonesGroup: THREE.Group;
  private curbRampGroup: THREE.Group;
  private guardrailGroup: THREE.Group;
  private streetLightGroup: THREE.Group;
  private signalGroup: THREE.Group;
  private pedGroup: THREE.Group;
  private crosswalkCloneMeshes: THREE.Mesh[] = [];
  private trackGroup: THREE.Group;
  private weatherGroup: THREE.Group;
  private staticObstacleAABBs: Array<{ minX: number; maxX: number; minZ: number; maxZ: number }> = [];
  private tileObstacleAABBs: Array<{ minX: number; maxX: number; minZ: number; maxZ: number }> = [];
  private treeObstacleAABBs: Array<{ minX: number; maxX: number; minZ: number; maxZ: number }> = [];
  private planterObstacleAABBs: Array<{ minX: number; maxX: number; minZ: number; maxZ: number }> = [];
  private treeRingItems: Array<{ group: THREE.Group; baseX: number }> = [];
  private planterRingItems: Array<{ group: THREE.Group; baseX: number }> = [];
  private treeTotalSpan = 252;
  private planterTotalSpan = 252;
  private currentPlanterInnerEdgeZ = 3.2;

  // Road meshes & shader uniforms
  private outerGround!: THREE.Mesh;
  private asphaltMesh!: THREE.Mesh;
  private asphaltMat!: THREE.MeshStandardMaterial;
  private asphaltUniforms: {
    uTime: { value: number };
    uWetness: { value: number };
    uPuddles: { value: number };
    uSnow: { value: number };
    uSnowRutClear: { value: number };
    uRainRate: { value: number };
    uRoadHalfW: { value: number };
    uCwPlaneW: { value: number };
    uScrollX: { value: number };
    uIntersectionX: { value: number };
    uGuideCenterZ: { value: number };
    uTrackHalfW: { value: number };
  };
  private markingsMesh!: THREE.Mesh;
  private markingsMat!: THREE.MeshStandardMaterial;
  private crosswalkMesh!: THREE.Mesh;
  private crosswalkMat!: THREE.MeshStandardMaterial;
  private snowOverlayMesh!: THREE.Mesh;
  private snowOverlayMat!: THREE.MeshStandardMaterial;

  private sidewalkNorth!: THREE.Mesh;
  private sidewalkSouth!: THREE.Mesh;
  private sidewalkMat!: THREE.MeshStandardMaterial;
  private curbNorth!: THREE.Mesh;
  private curbSouth!: THREE.Mesh;
  private curbMat!: THREE.MeshStandardMaterial;
  private tactileNorth!: THREE.Mesh;
  private tactileSouth!: THREE.Mesh;
  private tactileShadowNorth!: THREE.Mesh;
  private tactileShadowSouth!: THREE.Mesh;
  private tactileMat!: THREE.MeshStandardMaterial;
  private tactileWarnMat!: THREE.MeshStandardMaterial;
  private gutterNorth!: THREE.Mesh;
  private gutterSouth!: THREE.Mesh;
  private grateMat!: THREE.MeshStandardMaterial;

  // Procedural / external textures
  private anisotropy: number;
  private glowTex: THREE.CanvasTexture;
  private cubicleFrontTex: THREE.CanvasTexture;
  private rubberTrackTex: THREE.CanvasTexture;
  private rutTrackTex: THREE.CanvasTexture;
  private asphaltTexSet: AsphaltTextureSet | null = null;
  private sidewalkTexSet: SidewalkTextureSet | null = null;
  private tactileTexSet: {
    albedo: THREE.CanvasTexture;
    normal: THREE.CanvasTexture;
    roughness: THREE.CanvasTexture;
    dispose: () => void;
  } | null = null;
  private tactileWarnTexSet: {
    albedo: THREE.CanvasTexture;
    normal: THREE.CanvasTexture;
    roughness: THREE.CanvasTexture;
    dispose: () => void;
  } | null = null;
  private curbTexSet: {
    albedo: THREE.CanvasTexture;
    normal: THREE.CanvasTexture;
    roughness: THREE.CanvasTexture;
    dispose: () => void;
  } | null = null;
  private grateTexSet: {
    albedo: THREE.CanvasTexture;
    roughness: THREE.CanvasTexture;
    normal: THREE.CanvasTexture;
    dispose: () => void;
  } | null = null;
  private markingsTex: THREE.CanvasTexture | null = null;
  private crosswalkTex: THREE.CanvasTexture | null = null;
  private signalLensTextures: SharedSignalLensTextures & { dispose: () => void };
  private barkTexSet: {
    albedo: THREE.CanvasTexture;
    normal: THREE.CanvasTexture;
    roughness: THREE.CanvasTexture;
    dispose: () => void;
  };
  private foliageCardTex: THREE.CanvasTexture | null = null;
  private foliageSets: StreetTreeFoliageSets | null = null;
  private foliageDisposables: THREE.CanvasTexture[] = [];
  private winterCardTex: THREE.CanvasTexture | null = null;
  private winterCardList: THREE.CanvasTexture[] = [];
  private treePitSoilTex: THREE.CanvasTexture | null = null;
  private treeDappledShadowTex: THREE.CanvasTexture | null = null;
  private planterCardTex: THREE.CanvasTexture | null = null;
  private housingMetalTexSet!: { map: THREE.CanvasTexture; roughnessMap: THREE.CanvasTexture; dispose: () => void };
  private galvanizedTexSet!: {
    map: THREE.CanvasTexture;
    roughnessMap: THREE.CanvasTexture;
    normalMap: THREE.CanvasTexture;
    dispose: () => void;
  };
  private streetLampOpticTexSet!: {
    map: THREE.CanvasTexture;
    emissiveMap: THREE.CanvasTexture;
    roughnessMap: THREE.CanvasTexture;
    dispose: () => void;
  };
  private guardrailTexSet: {
    map: THREE.CanvasTexture;
    roughnessMap: THREE.CanvasTexture;
    normalMap: THREE.CanvasTexture;
    dispose: () => void;
  } | null = null;
  private concretePropTexSet!: { map: THREE.CanvasTexture; roughnessMap: THREE.CanvasTexture; dispose: () => void };
  private planterFrameTexSet: {
    map: THREE.CanvasTexture;
    roughnessMap: THREE.CanvasTexture;
    normalMap: THREE.CanvasTexture;
    dispose: () => void;
  } | null = null;
  private soilTex: THREE.CanvasTexture | null = null;
  private externalTex: LoadedCustomTextures | null = null;
  private customStatuses: CustomTextureStatusMap = {
    asphaltAlbedo: 'idle',
    asphaltNormal: 'idle',
    asphaltRoughness: 'idle',
    sidewalkAlbedo: 'idle',
  };

  // Tire tracks & spray & ripples
  private trackLeftMesh!: THREE.Mesh;
  private trackRightMesh!: THREE.Mesh;
  private trackMat!: THREE.MeshBasicMaterial;
  private sprayPoints!: THREE.Points;
  private sprayPositions!: Float32Array;
  private sprayData: SprayParticle[] = [];
  private ripples: RippleRing[] = [];

  // Weather precipitation
  private rainLines!: THREE.LineSegments;
  private rainPositions!: Float32Array;
  private rainSeeds: Array<{ x: number; y: number; z: number; spd: number }> = [];
  private snowPoints!: THREE.Points;
  private snowPositions!: Float32Array;
  private snowSeeds: Array<{ x: number; y: number; z: number; spd: number; phase: number }> = [];

  // Traffic signals & props disposers
  private vehicleSignals: VehicleSignalRig[] = [];
  private pedSignals: PedSignalRig[] = [];
  private streetLights: StreetLightRig[] = [];
  private streetTrees: StreetTreeRig[] = [];
  private streetLightSpots: THREE.SpotLight[] = [];
  private streetLightSpotIds: number[] = [-1, -1, -1, -1, -1, -1];
  private streetLightSpotDists: number[] = [0, 0, 0, 0, 0, 0];
  private currentParticleLightMul = 1.0;
  private currentSignalGlowMul = 1.0;
  private currentBgBaseColor = new THREE.Color(0x323f4d);
  private propTileGroups: THREE.Group[] = [];
  private propDisposers: Array<() => void> = [];
  private pedestrians: PedestrianActor[] = [];
  private nextPedId = 1;

  // State & dirty keys
  private config: RoadDisplayConfig;
  private prevAsphaltKey = '';
  private prevMarkingsKey = '';
  private prevSidewalkKey = '';
  private prevGrateKey = '';
  private prevLayoutKey = '';
  private prevPedCount = -1;
  private prevPedTexKey = '';

  // Simulation runtime
  private scrollOffset = 0;
  private intersectionX = CROSSWALK_X;
  private effectiveSpeed = 0;
  private speedFrom = 0;
  private speedTo = 0;
  private speedElapsed = 0;
  private speedDuration = 3.2;
  private wasBrakingForStop = false;
  private simTime = 0;
  private signalTimer = 0;
  private currentPhase: SignalPhase = 'green';
  private currentPedSignal: PedSignalState = 'stop';
  private statusEmitAccum = 0;
  private onStatus?: (status: SimulationStatus) => void;
  private onTextureStatus?: (statuses: CustomTextureStatusMap) => void;
  private onGuideFrame?: (corners: GuideCornerScreenPoints | null) => void;
  private onCameraGesture?: (patch: Partial<Pick<RoadDisplayConfig, 'zoom' | 'panX' | 'panZ' | 'pitchDeg'>>) => void;

  // Smooth camera state
  private camPitchCurrent: number;
  private camZoomCurrent: number;
  private camPanXCurrent: number;
  private camPanZCurrent: number;
  private camHeadingCurrent: number;

  // Frame loop management
  private frameId = 0;
  private isDisposed = false;
  private lastTime = 0;
  private resizeObserver: ResizeObserver;
  private pmremGenerator?: THREE.PMREMGenerator;
  private envRT?: THREE.WebGLRenderTarget;

  // Pointer pan/zoom state
  private activePointers = new Map<number, { x: number; y: number }>();
  private lastPinchDist = 0;
  private lastPanPos = { x: 0, y: 0 };
  private isDraggingCanvas = false;

  constructor(
    container: HTMLElement,
    initialConfig: RoadDisplayConfig,
    callbacks: {
      onStatus?: (status: SimulationStatus) => void;
      onTextureStatus?: (statuses: CustomTextureStatusMap) => void;
      onGuideFrame?: (corners: GuideCornerScreenPoints | null) => void;
      onCameraGesture?: (patch: Partial<Pick<RoadDisplayConfig, 'zoom' | 'panX' | 'panZ' | 'pitchDeg'>>) => void;
    } = {},
  ) {
    this.container = container;
    this.config = { ...initialConfig };
    this.onStatus = callbacks.onStatus;
    this.onTextureStatus = callbacks.onTextureStatus;
    this.onGuideFrame = callbacks.onGuideFrame;
    this.onCameraGesture = callbacks.onCameraGesture;

    this.camPitchCurrent = initialConfig.pitchDeg;
    this.camZoomCurrent = initialConfig.zoom;
    this.camPanXCurrent = initialConfig.panX;
    this.camPanZCurrent = initialConfig.panZ;
    this.camHeadingCurrent = initialConfig.headingDeg;

    this.isSoftwareGl = detectSoftwareGl();

    this.renderer = new THREE.WebGLRenderer({
      antialias: !this.isSoftwareGl,
      powerPreference: 'high-performance',
    });
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 0.96;
    this.renderer.setPixelRatio(this.isSoftwareGl ? 1 : Math.min(window.devicePixelRatio || 1, 2));
    this.renderer.shadowMap.enabled = !this.isSoftwareGl;
    this.renderer.shadowMap.type = THREE.PCFShadowMap;

    const w = Math.max(1, container.clientWidth);
    const h = Math.max(1, container.clientHeight);
    this.renderer.setSize(w, h);
    this.renderer.domElement.style.display = 'block';
    this.renderer.domElement.style.width = '100%';
    this.renderer.domElement.style.height = '100%';
    this.renderer.domElement.style.touchAction = 'none';
    container.appendChild(this.renderer.domElement);

    this.anisotropy = Math.min(8, this.renderer.capabilities.getMaxAnisotropy() || 1);

    this.scene = new THREE.Scene();
    this.scene.background = new THREE.Color(0x232c36);
    this.scene.fog = new THREE.FogExp2(0x232c36, 0.011);

    // Zero-dependency procedural studio environment for metallic & wet reflections
    try {
      this.pmremGenerator = new THREE.PMREMGenerator(this.renderer);
      this.envRT = this.pmremGenerator.fromScene(new RoomEnvironment(), 0.04);
      this.scene.environment = this.envRT.texture;
    } catch (err) {
      console.error('PMREM environment generation failed, continuing without envMap:', err);
    }

    this.camera = new THREE.PerspectiveCamera(40, w / h, 0.25, 460);

    // World root rotated by headingDeg (0 = travel toward -X / screen left)
    this.worldRoot = new THREE.Group();
    this.scene.add(this.worldRoot);

    this.roadGroup = new THREE.Group();
    this.propTilesGroup = new THREE.Group();
    this.treeRingGroup = new THREE.Group();
    this.planterRingGroup = new THREE.Group();
    this.intersectionGroup = new THREE.Group();
    this.crosswalkClonesGroup = new THREE.Group();
    this.curbRampGroup = new THREE.Group();
    this.guardrailGroup = new THREE.Group();
    this.streetLightGroup = new THREE.Group();
    this.signalGroup = new THREE.Group();
    this.pedGroup = new THREE.Group();
    this.trackGroup = new THREE.Group();
    this.weatherGroup = new THREE.Group();
    this.intersectionGroup.position.x = CROSSWALK_X;
    this.intersectionGroup.add(
      this.crosswalkClonesGroup,
      this.curbRampGroup,
      this.guardrailGroup,
      this.streetLightGroup,
      this.signalGroup,
      this.pedGroup,
    );
    this.worldRoot.add(
      this.roadGroup,
      this.propTilesGroup,
      this.treeRingGroup,
      this.planterRingGroup,
      this.intersectionGroup,
      this.trackGroup,
      this.weatherGroup,
    );

    // Lighting rig (<= 1 shadow caster for crisp unified ground shadows)
    this.hemiLight = new THREE.HemisphereLight(0xdde8f8, 0x454a52, initialConfig.ambientIntensity);
    this.scene.add(this.hemiLight);

    this.sunLight = new THREE.DirectionalLight(0xfff3e0, initialConfig.sunIntensity);
    this.sunLight.castShadow = true;
    this.sunLight.shadow.mapSize.set(2048, 2048);
    const d = 38;
    this.sunLight.shadow.camera.left = -d;
    this.sunLight.shadow.camera.right = d;
    this.sunLight.shadow.camera.top = d;
    this.sunLight.shadow.camera.bottom = -d;
    this.sunLight.shadow.camera.near = 2;
    this.sunLight.shadow.camera.far = 115;
    this.sunLight.shadow.bias = -0.00035;
    this.sunLight.shadow.normalBias = 0.02;
    this.sunLight.shadow.radius = initialConfig.shadowSoftness;
    this.scene.add(this.sunLight);
    this.scene.add(this.sunLight.target);

    this.fillLight = new THREE.DirectionalLight(0xaec6e8, 0.26);
    this.fillLight.position.set(-18, 16, -20);
    this.scene.add(this.fillLight);

    // Pooled SpotLights attached to streetLightGroup for real PBR streetlight pools near camera
    for (let i = 0; i < 6; i++) {
      const spot = new THREE.SpotLight(0xffd9a0, 0, 26, 0.94, 0.78, 2.0);
      spot.castShadow = false;
      this.streetLightGroup.add(spot);
      this.streetLightGroup.add(spot.target);
      this.streetLightSpots.push(spot);
    }

    // Shared uniforms for asphalt, markings & crosswalk PBR shader extensions
    this.asphaltUniforms = {
      uTime: { value: 0 },
      uWetness: { value: 0 },
      uPuddles: { value: 0.35 },
      uSnow: { value: 0 },
      uSnowRutClear: { value: 0.65 },
      uRainRate: { value: 0 },
      uRoadHalfW: { value: 3.25 },
      uCwPlaneW: { value: 10.5 },
      uScrollX: { value: 0 },
      uIntersectionX: { value: CROSSWALK_X },
      uGuideCenterZ: { value: 1.625 },
      uTrackHalfW: { value: 0.9 },
    };

    // Shared reusable procedural sprites/textures
    this.glowTex = buildRadialGlowTexture('rgba(255,255,255,0.92)', 'rgba(255,255,255,0)');
    this.cubicleFrontTex = buildCubicleFrontTexture(this.anisotropy);
    this.rubberTrackTex = buildTireTrackTexture('rubber', this.anisotropy);
    this.rutTrackTex = buildTireTrackTexture('rut', this.anisotropy);

    const lensG = buildSignalLensTexture('green', this.anisotropy);
    const lensY = buildSignalLensTexture('yellow', this.anisotropy);
    const lensR = buildSignalLensTexture('red', this.anisotropy);
    this.signalLensTextures = {
      green: { map: lensG.map, emissiveMap: lensG.emissiveMap },
      yellow: { map: lensY.map, emissiveMap: lensY.emissiveMap },
      red: { map: lensR.map, emissiveMap: lensR.emissiveMap },
      dispose: () => {
        lensG.dispose();
        lensY.dispose();
        lensR.dispose();
      },
    };
    this.barkTexSet = buildBarkTexture(this.anisotropy);
    this.housingMetalTexSet = buildDieCastMetalTexture(0x282f38, 81123, this.anisotropy);
    this.galvanizedTexSet = buildGalvanizedMetalTexture(this.anisotropy);
    this.streetLampOpticTexSet = buildStreetLampOpticTexture(this.anisotropy);
    this.concretePropTexSet = buildConcretePropTexture(0x9a9ea0, 44109, this.anisotropy);

    this.initRoadMeshes();
    this.initTracksAndSpray();
    this.initWeatherParticles();
    this.applyConfig(initialConfig, true);
    this.updateCameraTransform(true);

    // Async preload optional external textures from public/assets/
    preloadExternalTextures(this.anisotropy, (statuses) => {
      this.customStatuses = statuses;
      this.onTextureStatus?.(statuses);
    })
      .then((loaded) => {
        if (this.isDisposed) {
          loaded.dispose();
          return;
        }
        try {
          this.externalTex = loaded;
          this.prevAsphaltKey = '';
          this.prevSidewalkKey = '';
          this.prevLayoutKey = '';
          this.prevPedTexKey = '';
          this.syncTexturesAndLayout();
          this.updateLightingProps();
          this.syncPedestrians();
        } catch (err) {
          console.error('Failed to apply preloaded external textures:', err);
        }
      })
      .catch((err) => {
        console.error('External texture preload failed, using procedural fallback:', err);
      });

    this.bindEvents();

    this.resizeObserver = new ResizeObserver(() => this.handleResize());
    this.resizeObserver.observe(container);

    if (!this.isSoftwareGl) {
      try {
        this.renderer.compile(this.scene, this.camera);
      } catch (err) {
        console.error('Initial shader precompile skipped:', err);
      }
    }

    this.lastTime = performance.now();
    this.scheduleNextFrame();
  }

  private getRoadMetrics() {
    const lane = getLaneGeometry(this.config.laneConfig);
    const guideFactor = getGuideLinkedFactor(this.config);
    const laneW = lane.baseLaneWidth * this.config.laneWidthScale * guideFactor;
    const roadW = laneW * lane.totalLanes;
    const roadHalfW = roadW * 0.5;
    const baseSidewalkW = 5.85 * this.config.sidewalkWidthScale;
    const sidewalkW = Math.max(4.6, baseSidewalkW * Math.max(0.85, guideFactor * 0.94));
    // Forward traffic (+Z lower half on Japanese left-hand drive)
    const forwardLaneCenterZ =
      lane.isOneWay
        ? 0
        : -roadHalfW + (lane.opposingLanes + lane.forwardLanes * 0.5) * laneW;
    return { lane, guideFactor, laneW, roadW, roadHalfW, sidewalkW, forwardLaneCenterZ };
  }

  private getIntersectionLoopMeters(): number {
    return this.config.crosswalkLoopMeters;
  }

  private getIntersectionAnchorSlots(loopMeters: number): number[] {
    if (loopMeters <= 64) return [-2, -1, 0, 1, 2];
    return [-1, 0, 1];
  }

  private disableFrustumCulling(obj: THREE.Object3D): void {
    obj.traverse((child) => {
      child.frustumCulled = false;
    });
  }

  private applyRoadLengthRepeat(tex: THREE.Texture | null | undefined, baseX?: number): void {
    if (!tex) return;
    if (tex.userData.baseRepeatX === undefined) {
      tex.userData.baseRepeatX = baseX ?? tex.repeat.x;
    }
    tex.repeat.x = (tex.userData.baseRepeatX as number) * ROAD_REPEAT_MULT;
  }

  private getCrosswalkLayout() {
    const c = this.config;
    const { guideFactor } = this.getRoadMetrics();
    const cwW = THREE.MathUtils.clamp(c.crosswalkWidth * guideFactor, 1.8, 16.0);
    const cwHalfW = cwW * 0.5;
    const stopGap = THREE.MathUtils.clamp(c.crosswalkStopGap * guideFactor, 0.45, 14.0);
    const stopLineThick = 0.48 * THREE.MathUtils.clamp(guideFactor * 0.95, 0.85, 1.45);
    const stopLineOffset = cwHalfW + stopGap + stopLineThick * 0.5;
    const margin = 0.65;
    const planeHalfW = cwHalfW + (c.stopLineEnabled ? stopGap + stopLineThick : 0) + margin;
    const planeW = Math.max(8.0, planeHalfW * 2);
    const effectiveCwWear = c.crosswalkWearLinked
      ? THREE.MathUtils.clamp(c.markingWear + c.crosswalkWearBias, 0, 1)
      : c.crosswalkWear;
    return { cwW, cwHalfW, stopGap, stopLineThick, stopLineOffset, planeW, effectiveCwWear };
  }

  private initRoadMeshes(): void {
    // Extended outdoor terrain apron fading naturally into fog
    const outerGeo = new THREE.PlaneGeometry(480, 480);
    outerGeo.rotateX(-Math.PI / 2);
    const outerMat = new THREE.MeshStandardMaterial({
      color: 0x3b434b,
      roughness: 0.96,
      metalness: 0.0,
    });
    this.outerGround = new THREE.Mesh(outerGeo, outerMat);
    this.outerGround.position.y = -0.04;
    this.outerGround.receiveShadow = true;
    this.outerGround.frustumCulled = false;
    this.roadGroup.add(this.outerGround);

    // Asphalt PBR material extended via onBeforeCompile for wetness, puddles, rain ripples & snow mask
    this.asphaltMat = new THREE.MeshStandardMaterial({
      color: 0xffffff,
      roughness: 0.88,
      metalness: 0.04,
      envMapIntensity: 0.72,
    });
    this.asphaltMat.customProgramCacheKey = () => 'rd-asphalt-v3';
    this.asphaltMat.onBeforeCompile = (shader) => {
      Object.assign(shader.uniforms, this.asphaltUniforms);
      shader.vertexShader =
        `uniform float uRoadHalfW;\nvarying vec2 vRdLocalPos;\n` +
        shader.vertexShader.replace(
          '#include <worldpos_vertex>',
          `#include <worldpos_vertex>
           vRdLocalPos = vec2(transformed.x, transformed.z * uRoadHalfW * 2.0);`,
        );

      shader.fragmentShader =
        `uniform float uTime;
         uniform float uWetness;
         uniform float uPuddles;
         uniform float uSnow;
         uniform float uSnowRutClear;
         uniform float uRainRate;
         uniform float uRoadHalfW;
         uniform float uScrollX;
         uniform float uGuideCenterZ;
         uniform float uTrackHalfW;
         varying vec2 vRdLocalPos;

         float rdHash(vec2 p) {
           return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453123);
         }
         float rdNoise(vec2 p) {
           vec2 i = floor(p);
           vec2 f = fract(p);
           vec2 u = f * f * (3.0 - 2.0 * f);
           return mix(
             mix(rdHash(i + vec2(0.0, 0.0)), rdHash(i + vec2(1.0, 0.0)), u.x),
             mix(rdHash(i + vec2(0.0, 1.0)), rdHash(i + vec2(1.0, 1.0)), u.x),
             u.y
           );
         }
         float rdFbm(vec2 p) {
           float v = 0.0;
           v += 0.52 * rdNoise(p);
           v += 0.30 * rdNoise(p * 2.13 + vec2(1.7, 9.2));
           v += 0.18 * rdNoise(p * 4.31 + vec2(8.3, 2.8));
           return v;
         }
        ` + shader.fragmentShader;

      shader.fragmentShader = shader.fragmentShader.replace(
        '#include <color_fragment>',
        `#include <color_fragment>
         vec2 rdUv = vec2(vRdLocalPos.x - uScrollX, vRdLocalPos.y);
         float macroN = rdFbm(rdUv * 0.16);
         float detailN = rdNoise(rdUv * 0.85);
         float puddleMask = smoothstep(0.68 - uPuddles * 0.34, 0.78 - uPuddles * 0.24, macroN) * uWetness;
         float wetFactor = clamp(uWetness * 0.85 + puddleMask * 0.45, 0.0, 1.0);

         // Wet darkening & subtle bluish sky sheen in standing water
         diffuseColor.rgb *= mix(1.0, 0.56, wetFactor);
         diffuseColor.rgb = mix(diffuseColor.rgb, diffuseColor.rgb * 0.72 + vec3(0.03, 0.045, 0.06), puddleMask * 0.65);

         // Snow accumulation (heavier near shoulders, cleared slightly inside active wheel ruts)
         float edgeFactor = smoothstep(uRoadHalfW * 0.18, uRoadHalfW * 0.96, abs(vRdLocalPos.y));
         float rutL = exp(-pow((vRdLocalPos.y - (uGuideCenterZ - uTrackHalfW)) / 0.42, 2.0));
         float rutR = exp(-pow((vRdLocalPos.y - (uGuideCenterZ + uTrackHalfW)) / 0.42, 2.0));
         float rutClear = clamp(rutL + rutR, 0.0, 1.0) * uSnowRutClear;
         float snowNoise = rdFbm(rdUv * 0.42 + vec2(4.1, -2.3));
         float snowRaw = uSnow * (0.48 + edgeFactor * 0.65 + (snowNoise - 0.5) * 0.45) - rutClear * 0.62 * uSnow;
         float snowMask = smoothstep(0.14, 0.58, snowRaw);
         vec3 snowCol = mix(vec3(0.76, 0.81, 0.86), vec3(0.94, 0.96, 0.99), detailN);
         diffuseColor.rgb = mix(diffuseColor.rgb, snowCol, snowMask * 0.92);
        `,
      );

      shader.fragmentShader = shader.fragmentShader.replace(
        '#include <roughnessmap_fragment>',
        `#include <roughnessmap_fragment>
         vec2 rUv = vec2(vRdLocalPos.x - uScrollX, vRdLocalPos.y);
         float rMacro = rdFbm(rUv * 0.16);
         float rPuddle = smoothstep(0.68 - uPuddles * 0.34, 0.78 - uPuddles * 0.24, rMacro) * uWetness;
         float rWet = clamp(uWetness * 0.82, 0.0, 1.0);
         roughnessFactor = mix(roughnessFactor, 0.24, rWet);
         roughnessFactor = mix(roughnessFactor, 0.04, rPuddle);
         float rEdge = smoothstep(uRoadHalfW * 0.18, uRoadHalfW * 0.96, abs(vRdLocalPos.y));
         float rRut = clamp(
           exp(-pow((vRdLocalPos.y - (uGuideCenterZ - uTrackHalfW)) / 0.42, 2.0)) +
           exp(-pow((vRdLocalPos.y - (uGuideCenterZ + uTrackHalfW)) / 0.42, 2.0)),
           0.0, 1.0
         ) * uSnowRutClear;
         float rSnow = smoothstep(0.14, 0.58, uSnow * (0.48 + rEdge * 0.65 + (rdFbm(rUv * 0.42 + vec2(4.1, -2.3)) - 0.5) * 0.45) - rRut * 0.62 * uSnow);
         roughnessFactor = mix(roughnessFactor, 0.86, rSnow * 0.9);
        `,
      );

      shader.fragmentShader = shader.fragmentShader.replace(
        '#include <normal_fragment_maps>',
        `#include <normal_fragment_maps>
         if (uRainRate > 0.02 && uWetness > 0.15) {
           vec2 rpUv = vec2(vRdLocalPos.x - uScrollX, vRdLocalPos.y) * 1.15;
           vec2 cell = floor(rpUv);
           vec2 f = fract(rpUv) - 0.5;
           float rnd = rdHash(cell);
           float t = fract(uTime * (0.9 + rnd * 0.6) + rnd * 13.7);
           float dist = length(f);
           float ring = sin((dist - t * 0.46) * 44.0) * exp(-abs(dist - t * 0.46) * 16.0) * (1.0 - t);
           float rMask = smoothstep(0.05, 0.45, uWetness) * uRainRate;
           normal = normalize(normal + vec3(f.x * ring * 0.24 * rMask, f.y * ring * 0.24 * rMask, 0.0));
         }
        `,
      );
    };

    const roadGeo = new THREE.PlaneGeometry(ROAD_LENGTH, 1);
    roadGeo.rotateX(-Math.PI / 2);
    this.asphaltMesh = new THREE.Mesh(roadGeo, this.asphaltMat);
    this.asphaltMesh.receiveShadow = true;
    this.asphaltMesh.frustumCulled = false;
    this.roadGroup.add(this.asphaltMesh);

    // Shared weather/puddle/snow compositing shader for smooth anti-aliased painted markings
    const attachMarkingWeatherShader = (
      mat: THREE.MeshStandardMaterial,
      cacheKey: string,
      isCrosswalk: boolean,
    ) => {
      mat.customProgramCacheKey = () => cacheKey;
      mat.onBeforeCompile = (shader) => {
        Object.assign(shader.uniforms, this.asphaltUniforms);
        const vertPosExpr = isCrosswalk
          ? 'vec2(transformed.x * uCwPlaneW + uIntersectionX, transformed.z * uRoadHalfW * 2.0)'
          : 'vec2(transformed.x, transformed.z * uRoadHalfW * 2.0)';
        shader.vertexShader =
          `uniform float uRoadHalfW;\nuniform float uCwPlaneW;\nuniform float uIntersectionX;\nvarying vec2 vRdMarkPos;\n` +
          shader.vertexShader.replace(
            '#include <worldpos_vertex>',
            `#include <worldpos_vertex>\nvRdMarkPos = ${vertPosExpr};`,
          );

        shader.fragmentShader =
          `uniform float uWetness;
           uniform float uPuddles;
           uniform float uSnow;
           uniform float uSnowRutClear;
           uniform float uRoadHalfW;
           uniform float uScrollX;
           uniform float uGuideCenterZ;
           uniform float uTrackHalfW;
           varying vec2 vRdMarkPos;

           float rdMHash(vec2 p) {
             return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453123);
           }
           float rdMNoise(vec2 p) {
             vec2 i = floor(p);
             vec2 f = fract(p);
             vec2 u = f * f * (3.0 - 2.0 * f);
             return mix(
               mix(rdMHash(i + vec2(0.0, 0.0)), rdMHash(i + vec2(1.0, 0.0)), u.x),
               mix(rdMHash(i + vec2(0.0, 1.0)), rdMHash(i + vec2(1.0, 1.0)), u.x),
               u.y
             );
           }
           float rdMFbm(vec2 p) {
             float v = 0.0;
             v += 0.52 * rdMNoise(p);
             v += 0.30 * rdMNoise(p * 2.13 + vec2(1.7, 9.2));
             v += 0.18 * rdMNoise(p * 4.31 + vec2(8.3, 2.8));
             return v;
           }
          ` + shader.fragmentShader;

        shader.fragmentShader = shader.fragmentShader.replace(
          '#include <color_fragment>',
          `#include <color_fragment>
           vec2 mkUv = vec2(vRdMarkPos.x - uScrollX, vRdMarkPos.y);
           float mkMacro = rdMFbm(mkUv * 0.16);
           float mkDetail = rdMNoise(mkUv * 0.85);
           float mkPuddle = smoothstep(0.68 - uPuddles * 0.34, 0.78 - uPuddles * 0.24, mkMacro) * uWetness;
           float mkWet = clamp(uWetness * 0.82 + mkPuddle * 0.45, 0.0, 1.0);

           // Wet darkening and subtle submergence inside standing rain puddles
           diffuseColor.rgb *= mix(1.0, 0.64, mkWet);
           diffuseColor.rgb = mix(diffuseColor.rgb, diffuseColor.rgb * 0.70 + vec3(0.03, 0.045, 0.065), mkPuddle * 0.62);
           diffuseColor.a *= mix(1.0, 0.68, mkPuddle);

           // Natural snow dusting synchronized identically with asphaltMat
           float mkEdge = smoothstep(uRoadHalfW * 0.18, uRoadHalfW * 0.96, abs(vRdMarkPos.y));
           float mkRut = clamp(
             exp(-pow((vRdMarkPos.y - (uGuideCenterZ - uTrackHalfW)) / 0.42, 2.0)) +
             exp(-pow((vRdMarkPos.y - (uGuideCenterZ + uTrackHalfW)) / 0.42, 2.0)),
             0.0, 1.0
           ) * uSnowRutClear;
           float mkSnowN = rdMFbm(mkUv * 0.42 + vec2(4.1, -2.3));
           float mkSnow = smoothstep(0.14, 0.58, uSnow * (0.48 + mkEdge * 0.65 + (mkSnowN - 0.5) * 0.45) - mkRut * 0.62 * uSnow);
           vec3 mkSnowCol = mix(vec3(0.76, 0.81, 0.86), vec3(0.94, 0.96, 0.99), mkDetail);
           diffuseColor.rgb = mix(diffuseColor.rgb, mkSnowCol, mkSnow * 0.94);
          `,
        );

        shader.fragmentShader = shader.fragmentShader.replace(
          '#include <roughnessmap_fragment>',
          `#include <roughnessmap_fragment>
           vec2 mrUv = vec2(vRdMarkPos.x - uScrollX, vRdMarkPos.y);
           float mrMacro = rdMFbm(mrUv * 0.16);
           float mrPuddle = smoothstep(0.68 - uPuddles * 0.34, 0.78 - uPuddles * 0.24, mrMacro) * uWetness;
           float mrWet = clamp(uWetness * 0.82, 0.0, 1.0);
           roughnessFactor = mix(roughnessFactor, 0.22, mrWet);
           roughnessFactor = mix(roughnessFactor, 0.05, mrPuddle);
           float mrEdge = smoothstep(uRoadHalfW * 0.18, uRoadHalfW * 0.96, abs(vRdMarkPos.y));
           float mrRut = clamp(
             exp(-pow((vRdMarkPos.y - (uGuideCenterZ - uTrackHalfW)) / 0.42, 2.0)) +
             exp(-pow((vRdMarkPos.y - (uGuideCenterZ + uTrackHalfW)) / 0.42, 2.0)),
             0.0, 1.0
           ) * uSnowRutClear;
           float mrSnow = smoothstep(0.14, 0.58, uSnow * (0.48 + mrEdge * 0.65 + (rdMFbm(mrUv * 0.42 + vec2(4.1, -2.3)) - 0.5) * 0.45) - mrRut * 0.62 * uSnow);
           roughnessFactor = mix(roughnessFactor, 0.88, mrSnow * 0.92);
          `,
        );
      };
    };

    // Scrolling lane markings layer (smooth anti-aliased alpha + wear mask + wet/snow shader)
    this.markingsMat = new THREE.MeshStandardMaterial({
      color: 0xffffff,
      transparent: true,
      alphaTest: 0,
      roughness: 0.62,
      metalness: 0.02,
      envMapIntensity: 0.58,
      polygonOffset: true,
      polygonOffsetFactor: -1,
      polygonOffsetUnits: -1,
      depthWrite: false,
    });
    attachMarkingWeatherShader(this.markingsMat, 'rd-markings-v4', false);
    const markGeo = new THREE.PlaneGeometry(ROAD_LENGTH, 1);
    markGeo.rotateX(-Math.PI / 2);
    this.markingsMesh = new THREE.Mesh(markGeo, this.markingsMat);
    this.markingsMesh.position.y = 0.014;
    this.markingsMesh.receiveShadow = true;
    this.markingsMesh.frustumCulled = false;
    this.roadGroup.add(this.markingsMesh);

    // Crosswalk & stop line locked to intersectionGroup (scrolls seamlessly with world)
    this.crosswalkMat = new THREE.MeshStandardMaterial({
      color: 0xffffff,
      transparent: true,
      alphaTest: 0,
      roughness: 0.62,
      metalness: 0.02,
      envMapIntensity: 0.58,
      polygonOffset: true,
      polygonOffsetFactor: -2,
      polygonOffsetUnits: -2,
      depthWrite: false,
    });
    attachMarkingWeatherShader(this.crosswalkMat, 'rd-crosswalk-v4', true);
    const cwGeo = new THREE.PlaneGeometry(1, 1);
    cwGeo.rotateX(-Math.PI / 2);
    this.crosswalkMesh = new THREE.Mesh(cwGeo, this.crosswalkMat);
    this.crosswalkMesh.position.set(0, 0.018, 0);
    this.crosswalkMesh.receiveShadow = true;
    this.crosswalkMesh.frustumCulled = false;
    this.intersectionGroup.add(this.crosswalkMesh);

    // Delicate top snow veil over markings when snow accumulation is strong
    this.snowOverlayMat = new THREE.MeshStandardMaterial({
      color: 0xeff4f9,
      transparent: true,
      opacity: 0,
      roughness: 0.88,
      metalness: 0,
      depthWrite: false,
    });
    const soGeo = new THREE.PlaneGeometry(ROAD_LENGTH, 1);
    soGeo.rotateX(-Math.PI / 2);
    this.snowOverlayMesh = new THREE.Mesh(soGeo, this.snowOverlayMat);
    this.snowOverlayMesh.position.y = 0.022;
    this.snowOverlayMesh.receiveShadow = true;
    this.snowOverlayMesh.frustumCulled = false;
    this.roadGroup.add(this.snowOverlayMesh);

    // Sidewalks, curbs, tactile blocks, drainage gutters
    this.sidewalkMat = new THREE.MeshStandardMaterial({ roughness: 0.86, metalness: 0.03, envMapIntensity: 0.52 });
    const swGeo = new THREE.BoxGeometry(ROAD_LENGTH, 0.14, 1);
    this.sidewalkNorth = new THREE.Mesh(swGeo, this.sidewalkMat);
    this.sidewalkNorth.position.y = 0.07;
    this.sidewalkNorth.receiveShadow = true;
    this.sidewalkNorth.frustumCulled = false;
    this.sidewalkSouth = new THREE.Mesh(swGeo, this.sidewalkMat);
    this.sidewalkSouth.position.y = 0.07;
    this.sidewalkSouth.receiveShadow = true;
    this.sidewalkSouth.frustumCulled = false;
    this.roadGroup.add(this.sidewalkNorth, this.sidewalkSouth);

    this.curbMat = new THREE.MeshStandardMaterial({ color: 0x9aa0a6, roughness: 0.85, metalness: 0.05, envMapIntensity: 0.44 });
    const curbGeo = new THREE.BoxGeometry(ROAD_LENGTH, 0.16, 0.22);
    this.curbNorth = new THREE.Mesh(curbGeo, this.curbMat);
    this.curbNorth.position.y = 0.08;
    this.curbNorth.castShadow = true;
    this.curbNorth.receiveShadow = true;
    this.curbNorth.frustumCulled = false;
    this.curbSouth = new THREE.Mesh(curbGeo, this.curbMat);
    this.curbSouth.position.y = 0.08;
    this.curbSouth.castShadow = true;
    this.curbSouth.receiveShadow = true;
    this.curbSouth.frustumCulled = false;
    this.roadGroup.add(this.curbNorth, this.curbSouth);

    this.tactileMat = new THREE.MeshStandardMaterial({ roughness: 0.96, metalness: 0.02, envMapIntensity: 0.45 });
    this.tactileWarnMat = new THREE.MeshStandardMaterial({ roughness: 0.96, metalness: 0.02, envMapIntensity: 0.45 });
    // Unit-width (1.0m) Z geometry so mesh.scale.z = tacSize guarantees exact 1:1 square world dimensions
    const tacGeo = new THREE.PlaneGeometry(ROAD_LENGTH, 1.0);
    tacGeo.rotateX(-Math.PI / 2);
    const tacShadowMat = new THREE.MeshBasicMaterial({
      color: 0x161410,
      transparent: true,
      opacity: 0.24,
      depthWrite: false,
    });
    this.tactileShadowNorth = new THREE.Mesh(tacGeo, tacShadowMat);
    this.tactileShadowNorth.position.y = 0.1445;
    this.tactileShadowNorth.frustumCulled = false;
    this.tactileShadowSouth = new THREE.Mesh(tacGeo, tacShadowMat);
    this.tactileShadowSouth.position.y = 0.1445;
    this.tactileShadowSouth.frustumCulled = false;

    this.tactileNorth = new THREE.Mesh(tacGeo, this.tactileMat);
    this.tactileNorth.position.y = 0.147;
    this.tactileNorth.receiveShadow = true;
    this.tactileNorth.frustumCulled = false;
    this.tactileSouth = new THREE.Mesh(tacGeo, this.tactileMat);
    this.tactileSouth.position.y = 0.147;
    this.tactileSouth.receiveShadow = true;
    this.tactileSouth.frustumCulled = false;
    this.roadGroup.add(
      this.tactileShadowNorth,
      this.tactileShadowSouth,
      this.tactileNorth,
      this.tactileSouth,
    );

    this.grateMat = new THREE.MeshStandardMaterial({ roughness: 0.48, metalness: 0.72 });
    const grGeo = new THREE.PlaneGeometry(ROAD_LENGTH, 0.48);
    grGeo.rotateX(-Math.PI / 2);
    this.gutterNorth = new THREE.Mesh(grGeo, this.grateMat);
    this.gutterNorth.position.y = 0.012;
    this.gutterNorth.receiveShadow = true;
    this.gutterNorth.frustumCulled = false;
    this.gutterSouth = new THREE.Mesh(grGeo, this.grateMat);
    this.gutterSouth.position.y = 0.012;
    this.gutterSouth.receiveShadow = true;
    this.gutterSouth.frustumCulled = false;
    this.roadGroup.add(this.gutterNorth, this.gutterSouth);
  }

  private initTracksAndSpray(): void {
    this.trackMat = new THREE.MeshBasicMaterial({
      map: this.rubberTrackTex,
      transparent: true,
      opacity: 0.0,
      depthWrite: false,
      polygonOffset: true,
      polygonOffsetFactor: -3,
    });
    const tGeo = new THREE.PlaneGeometry(11, 0.56);
    tGeo.rotateX(-Math.PI / 2);
    this.trackLeftMesh = new THREE.Mesh(tGeo, this.trackMat);
    this.trackRightMesh = new THREE.Mesh(tGeo, this.trackMat);
    this.trackLeftMesh.position.y = 0.025;
    this.trackRightMesh.position.y = 0.025;
    this.trackGroup.add(this.trackLeftMesh, this.trackRightMesh);

    // Spray / snow dust trailing behind rear wheels
    const count = 90;
    this.sprayPositions = new Float32Array(count * 3);
    for (let i = 0; i < count; i++) {
      this.sprayData.push({
        x: 0,
        y: -10,
        z: 0,
        vx: 0,
        vy: 0,
        vz: 0,
        life: Math.random(),
        maxLife: 0.45 + Math.random() * 0.55,
        side: i % 2 === 0 ? 1 : -1,
      });
      this.sprayPositions[i * 3 + 1] = -10;
    }
    const spGeo = new THREE.BufferGeometry();
    spGeo.setAttribute('position', new THREE.BufferAttribute(this.sprayPositions, 3));
    const spMat = new THREE.PointsMaterial({
      map: this.glowTex,
      size: 0.72,
      transparent: true,
      opacity: 0.48,
      color: 0xeef5fc,
      depthWrite: false,
    });
    this.sprayPoints = new THREE.Points(spGeo, spMat);
    this.sprayPoints.frustumCulled = false;
    this.trackGroup.add(this.sprayPoints);

    // Expanding rain ripple rings
    const ringGeo = new THREE.RingGeometry(0.18, 0.23, 24);
    ringGeo.rotateX(-Math.PI / 2);
    for (let i = 0; i < 16; i++) {
      const mat = new THREE.MeshBasicMaterial({
        color: 0xcbe3ff,
        transparent: true,
        opacity: 0,
        depthWrite: false,
      });
      const mesh = new THREE.Mesh(ringGeo, mat);
      mesh.position.y = 0.026;
      this.trackGroup.add(mesh);
      this.ripples.push({
        mesh,
        mat,
        age: Math.random() * 1.4,
        maxAge: 0.8 + Math.random() * 0.7,
        baseX: (Math.random() - 0.5) * 28,
        baseZ: (Math.random() - 0.5) * 10,
      });
    }
  }

  private initWeatherParticles(): void {
    // Rain streaks
    const rainCount = 460;
    this.rainPositions = new Float32Array(rainCount * 6);
    for (let i = 0; i < rainCount; i++) {
      this.rainSeeds.push({
        x: (Math.random() - 0.5) * 44,
        y: Math.random() * 20,
        z: (Math.random() - 0.5) * 28,
        spd: 19 + Math.random() * 10,
      });
    }
    const rGeo = new THREE.BufferGeometry();
    rGeo.setAttribute('position', new THREE.BufferAttribute(this.rainPositions, 3));
    const rMat = new THREE.LineBasicMaterial({
      color: 0xcde4fa,
      transparent: true,
      opacity: 0.45,
      depthWrite: false,
    });
    this.rainLines = new THREE.LineSegments(rGeo, rMat);
    this.rainLines.frustumCulled = false;
    this.weatherGroup.add(this.rainLines);

    // Snow flakes
    const snowCount = 520;
    this.snowPositions = new Float32Array(snowCount * 3);
    for (let i = 0; i < snowCount; i++) {
      this.snowSeeds.push({
        x: (Math.random() - 0.5) * 46,
        y: Math.random() * 18,
        z: (Math.random() - 0.5) * 28,
        spd: 1.6 + Math.random() * 1.8,
        phase: Math.random() * Math.PI * 2,
      });
    }
    const sGeo = new THREE.BufferGeometry();
    sGeo.setAttribute('position', new THREE.BufferAttribute(this.snowPositions, 3));
    const sMat = new THREE.PointsMaterial({
      map: this.glowTex,
      size: 0.24,
      transparent: true,
      opacity: 0.85,
      color: 0xf4f8fc,
      depthWrite: false,
    });
    this.snowPoints = new THREE.Points(sGeo, sMat);
    this.snowPoints.frustumCulled = false;
    this.weatherGroup.add(this.snowPoints);
  }

  private getPropTextures(): SharedPropTextures {
    const ext = this.config.customTexturesEnabled ? this.externalTex?.propTextures : undefined;
    return {
      housingMetal: ext?.metalAlbedo
        ? { map: ext.metalAlbedo, roughnessMap: this.housingMetalTexSet.roughnessMap }
        : { map: this.housingMetalTexSet.map, roughnessMap: this.housingMetalTexSet.roughnessMap },
      galvanized: ext?.galvanizedAlbedo
        ? {
            map: ext.galvanizedAlbedo,
            roughnessMap: this.galvanizedTexSet.roughnessMap,
            normalMap: this.galvanizedTexSet.normalMap,
          }
        : {
            map: this.galvanizedTexSet.map,
            roughnessMap: this.galvanizedTexSet.roughnessMap,
            normalMap: this.galvanizedTexSet.normalMap,
          },
      streetLampOptic: {
        map: this.streetLampOpticTexSet.map,
        emissiveMap: this.streetLampOpticTexSet.emissiveMap,
        roughnessMap: this.streetLampOpticTexSet.roughnessMap,
      },
      guardrail: this.guardrailTexSet
        ? {
            map: this.guardrailTexSet.map,
            roughnessMap: this.guardrailTexSet.roughnessMap,
            normalMap: this.guardrailTexSet.normalMap,
          }
        : undefined,
      concrete: ext?.concreteAlbedo
        ? { map: ext.concreteAlbedo, roughnessMap: this.concretePropTexSet.roughnessMap }
        : { map: this.concretePropTexSet.map, roughnessMap: this.concretePropTexSet.roughnessMap },
      planterFrame: ext?.planterAlbedo
        ? {
            map: ext.planterAlbedo,
            roughnessMap: this.planterFrameTexSet?.roughnessMap,
            normalMap: this.planterFrameTexSet?.normalMap,
          }
        : this.planterFrameTexSet
          ? {
              map: this.planterFrameTexSet.map,
              roughnessMap: this.planterFrameTexSet.roughnessMap,
              normalMap: this.planterFrameTexSet.normalMap,
            }
          : undefined,
      soil: ext?.soilAlbedo || this.soilTex || undefined,
      cubicleFront: ext?.cubicleFront || this.cubicleFrontTex,
      fabricOverride: ext?.fabricAlbedo || undefined,
      umbrellaOverride: ext?.umbrellaAlbedo || undefined,
      headOverride: ext?.pedestrianHeadAlbedo || undefined,
      shoeOverride: ext?.pedestrianShoeAlbedo || undefined,
    };
  }

  private easeProgress(t: number, mode: MotionEasing): number {
    const x = THREE.MathUtils.clamp(t, 0, 1);
    if (mode === 'sin') return 0.5 - 0.5 * Math.cos(Math.PI * x);
    if (mode === 'easeInOut') return x < 0.5 ? 2 * x * x : 1 - Math.pow(-2 * x + 2, 2) / 2;
    if (mode === 'cubic') return x < 0.5 ? 4 * x * x * x : 1 - Math.pow(-2 * x + 2, 3) / 2;
    return x;
  }

  public applyConfig(next: RoadDisplayConfig, force = false): void {
    this.config = { ...next };

    // Master brightness (0.00 = true night / pitch-black lights-out, 1.00 = nominal outdoor daylight)
    const mb = THREE.MathUtils.clamp(next.masterBrightness, 0, 2.0);
    const hasActiveSl = next.nightStreetLights && next.streetLightIntensity > 0.001;
    const worldLightMul = mb <= 0 ? 0 : Math.pow(mb, 1.35);
    const envMul = mb <= 0 ? 0 : Math.pow(mb, 1.25);
    const nightExposureFloor = hasActiveSl ? 0.38 : 0.0;
    this.renderer.toneMappingExposure =
      mb <= 1
        ? THREE.MathUtils.lerp(nightExposureFloor, 0.96, Math.pow(mb, 0.72))
        : 0.96 + (mb - 1) * 0.56;
    this.scene.environmentIntensity = envMul;
    this.currentParticleLightMul = Math.max(worldLightMul, hasActiveSl ? 0.14 : 0);
    this.currentSignalGlowMul =
      mb <= 0 && !hasActiveSl
        ? 0.0
        : THREE.MathUtils.lerp(0.24, 1.0, Math.min(mb, 1)) * (mb > 1 ? 1 + (mb - 1) * 0.28 : 1);

    // Lighting & atmosphere
    const sunColor = kelvinToHex(next.sunTempK);
    this.sunLight.color.setHex(sunColor);
    const weatherDim = next.weather === 'rain' ? 0.55 : next.weather === 'cloudy' ? 0.65 : next.weather === 'snow' ? 0.72 : 1.0;
    this.sunLight.intensity = next.sunIntensity * weatherDim * worldLightMul;

    const az = THREE.MathUtils.degToRad(next.sunAzimuthDeg);
    const el = THREE.MathUtils.degToRad(next.sunElevationDeg);
    const dist = 36;
    this.sunLight.position.set(
      Math.cos(el) * Math.cos(az) * dist,
      Math.sin(el) * dist,
      Math.cos(el) * Math.sin(az) * dist,
    );
    this.sunLight.shadow.radius = next.shadowSoftness;
    this.hemiLight.intensity = next.ambientIntensity * worldLightMul;
    this.fillLight.intensity = 0.26 * worldLightMul;

    // Sky/ground diffused fill tint adapts naturally to weather, snow & sun color temperature
    const isDark = next.sunIntensity < 0.7 || mb < 0.35;
    const skyTint = isDark
      ? 0x4b5e78
      : next.weather === 'snow'
        ? 0xd9e3ec
        : next.weather === 'rain'
          ? 0x9aa8b8
          : next.weather === 'cloudy'
            ? 0xbec9d4
            : next.sunTempK < 3800
              ? 0xe8cfb8
              : 0xd4e2f2;
    const groundTint = next.snowAmount > 0.45 ? 0x9aa6b2 : isDark ? 0x262d36 : next.sunTempK < 3800 ? 0x4d433d : 0x454a50;
    this.hemiLight.color.setHex(skyTint);
    this.hemiLight.groundColor.setHex(groundTint);

    // Sky/horizon fog color adapts seamlessly to weather, snow, time of day & master brightness
    const bgHex =
      isDark
        ? 0x111824
        : next.weather === 'snow'
          ? 0x6f7e8d
          : next.weather === 'rain'
            ? 0x2c3642
            : next.weather === 'cloudy'
              ? 0x45505c
              : next.sunTempK < 3800
                ? 0x4b3b3a
                : 0x323f4d;
    const bgMul = mb <= 0 ? 0 : Math.min(1.35, Math.pow(mb, 1.25));
    this.currentBgBaseColor.setHex(bgHex).multiplyScalar(bgMul);
    (this.scene.background as THREE.Color).copy(this.currentBgBaseColor);
    (this.scene.fog as THREE.FogExp2).color.copy(this.currentBgBaseColor);
    (this.scene.fog as THREE.FogExp2).density = next.weather === 'snow' ? 0.018 : next.weather === 'rain' ? 0.016 : 0.009;

    const outerMat = this.outerGround.material as THREE.MeshStandardMaterial;
    const outerMul = mb <= 0 && !hasActiveSl ? 0 : THREE.MathUtils.lerp(hasActiveSl ? 0.65 : 0.0, 1.0, Math.min(mb, 1));
    outerMat.color
      .setHex(
        next.snowAmount > 0.45 ? 0xdbe3eb : isDark ? 0x20262e : next.season === 'autumn' ? 0x46443a : 0x39433d,
      )
      .multiplyScalar(outerMul);

    if (force) {
      this.prevAsphaltKey = '';
      this.prevMarkingsKey = '';
      this.prevSidewalkKey = '';
      this.prevGrateKey = '';
      this.prevLayoutKey = '';
    }

    this.syncTexturesAndLayout();
    this.updateLightingProps();
    this.syncPedestrians();
    this.updateSignalTilt();
  }

  private syncTexturesAndLayout(): void {
    const c = this.config;
    const { lane, guideFactor, roadW, roadHalfW, sidewalkW, forwardLaneCenterZ } = this.getRoadMetrics();

    // Update road mesh dimensions
    const cwLayout = this.getCrosswalkLayout();
    this.asphaltMesh.scale.set(1, 1, roadW);
    this.markingsMesh.scale.set(1, 1, roadW);
    this.crosswalkMesh.scale.set(cwLayout.planeW, 1, roadW);
    for (const clone of this.crosswalkCloneMeshes) {
      clone.scale.set(cwLayout.planeW, 1, roadW);
    }
    this.snowOverlayMesh.scale.set(1, 1, roadW);
    this.asphaltUniforms.uCwPlaneW.value = cwLayout.planeW;

    this.sidewalkNorth.scale.set(1, 1, sidewalkW);
    this.sidewalkNorth.position.z = -(roadHalfW + sidewalkW * 0.5 + 0.14);
    this.sidewalkSouth.scale.set(1, 1, sidewalkW);
    this.sidewalkSouth.position.z = roadHalfW + sidewalkW * 0.5 + 0.14;

    this.curbNorth.position.z = -(roadHalfW + 0.11);
    this.curbSouth.position.z = roadHalfW + 0.11;

    // Strict 1:1 square tactile block dimensions following tactileTileSize & guideFactor
    const tacSize = THREE.MathUtils.clamp(c.tactileTileSize * guideFactor, 0.16, 1.2);
    const tacCenterOffset = roadHalfW + 0.36 + tacSize + 0.06 + tacSize * 0.5;
    this.tactileNorth.visible = c.tactileBlockEnabled;
    this.tactileSouth.visible = c.tactileBlockEnabled;
    this.tactileShadowNorth.visible = c.tactileBlockEnabled;
    this.tactileShadowSouth.visible = c.tactileBlockEnabled;
    this.tactileNorth.scale.set(1, 1, tacSize);
    this.tactileSouth.scale.set(1, 1, tacSize);
    this.tactileNorth.position.z = -tacCenterOffset;
    this.tactileSouth.position.z = tacCenterOffset;
    this.tactileShadowNorth.scale.set(1, 1, tacSize + 0.055);
    this.tactileShadowSouth.scale.set(1, 1, tacSize + 0.055);
    this.tactileShadowNorth.position.z = -tacCenterOffset;
    this.tactileShadowSouth.position.z = tacCenterOffset;

    const gutterW = 0.48 * c.gutterScale;
    this.gutterNorth.visible = c.gutterEnabled;
    this.gutterSouth.visible = c.gutterEnabled;
    this.gutterNorth.scale.set(1, 1, c.gutterScale);
    this.gutterSouth.scale.set(1, 1, c.gutterScale);
    this.gutterNorth.position.z = -(roadHalfW - gutterW * 0.5);
    this.gutterSouth.position.z = roadHalfW - gutterW * 0.5;

    // Subtle top snow veil only at extreme snow accumulation (shaders already blend snow onto asphalt & markings)
    this.snowOverlayMat.opacity = Math.max(0, (c.snowAmount - 0.65) * 0.25);

    // Asphalt textures (procedural or custom external if enabled & loaded)
    const asphaltKey = `${c.asphaltTone.toFixed(2)}|${c.crackIntensity.toFixed(2)}|${c.patchIntensity.toFixed(2)}|${c.customTexturesEnabled}`;
    if (asphaltKey !== this.prevAsphaltKey) {
      this.prevAsphaltKey = asphaltKey;
      this.asphaltTexSet?.dispose();
      this.asphaltTexSet = buildAsphaltTextures(
        { tone: c.asphaltTone, cracks: c.crackIntensity, patches: c.patchIntensity },
        this.anisotropy,
      );
      const useExt = c.customTexturesEnabled && this.externalTex?.textures;
      const extAlbedo = useExt && useExt.asphaltAlbedo;
      const extRough = useExt && useExt.asphaltRoughness;
      const extNorm = useExt && useExt.asphaltNormal;
      this.applyRoadLengthRepeat(extAlbedo || this.asphaltTexSet.albedo, extAlbedo ? 6 : undefined);
      this.applyRoadLengthRepeat(extRough || this.asphaltTexSet.roughness, extRough ? 6 : undefined);
      this.applyRoadLengthRepeat(extNorm || this.asphaltTexSet.normal, extNorm ? 6 : undefined);
      this.asphaltMat.map = extAlbedo || this.asphaltTexSet.albedo;
      this.asphaltMat.roughnessMap = extRough || this.asphaltTexSet.roughness;
      this.asphaltMat.normalMap = extNorm || this.asphaltTexSet.normal;
      this.asphaltMat.normalScale.set(0.8, 0.8);
      this.asphaltMat.needsUpdate = true;
    }

    // Road markings & crosswalk with separated `destination-out` wear mask & dynamic auto-layout
    const markKey = [
      c.laneConfig,
      c.laneWidthScale.toFixed(2),
      c.guideLinkedScale,
      (c.guideWidth * c.guideScaleMult).toFixed(2),
      c.centerLineYellow,
      c.crosswalkEnabled,
      c.crosswalkWidth.toFixed(2),
      c.crosswalkStripeCount,
      c.crosswalkStripeRatio.toFixed(2),
      c.crosswalkStopGap.toFixed(2),
      c.crosswalkWearLinked,
      c.crosswalkWearBias.toFixed(2),
      c.crosswalkWear.toFixed(2),
      c.stopLineEnabled,
      c.diamondMarkEnabled,
      c.speedLimit,
      c.arrowStyle,
      c.noUTurnEnabled,
      c.busPriorityEnabled,
      c.markingWear.toFixed(2),
      c.markingScale.toFixed(2),
      c.markingOrientationSync,
    ].join('|');
    if (markKey !== this.prevMarkingsKey) {
      this.prevMarkingsKey = markKey;
      this.markingsTex?.dispose();
      this.markingsTex = buildRoadMarkingsTexture(
        {
          totalLanes: lane.totalLanes,
          forwardLanes: lane.forwardLanes,
          opposingLanes: lane.opposingLanes,
          isOneWay: lane.isOneWay,
          isSingleLane: lane.isSingleLane,
          centerLineYellow: c.centerLineYellow,
          crosswalkEnabled: c.crosswalkEnabled,
          stopLineEnabled: c.stopLineEnabled,
          diamondMarkEnabled: c.diamondMarkEnabled,
          speedLimit: c.speedLimit,
          arrowStyle: c.arrowStyle,
          noUTurnEnabled: c.noUTurnEnabled,
          busPriorityEnabled: c.busPriorityEnabled,
          markingWear: c.markingWear,
          markingScale: c.markingScale,
          markingOrientationSync: c.markingOrientationSync,
          crosswalkWidthMeters: cwLayout.cwW,
          crosswalkStopGapMeters: cwLayout.stopGap,
          stopLineThickMeters: cwLayout.stopLineThick,
          scrollMode: 'loop',
          tileLengthMeters: MARKING_TILE_LEN,
          roadWidthMeters: roadW,
        },
        this.anisotropy,
      );
      this.markingsTex.repeat.set(ROAD_LENGTH / MARKING_TILE_LEN, 1);
      this.markingsMat.map = this.markingsTex;
      this.markingsMat.needsUpdate = true;

      this.crosswalkTex?.dispose();
      this.crosswalkTex = buildCrosswalkTexture(
        {
          crosswalkEnabled: c.crosswalkEnabled,
          stopLineEnabled: c.stopLineEnabled,
          totalLanes: lane.totalLanes,
          forwardLanes: lane.forwardLanes,
          opposingLanes: lane.opposingLanes,
          isOneWay: lane.isOneWay,
          markingWear: cwLayout.effectiveCwWear,
          planeWidthMeters: cwLayout.planeW,
          crosswalkWidthMeters: cwLayout.cwW,
          stripeCount: c.crosswalkStripeCount,
          stripeRatio: c.crosswalkStripeRatio,
          stopGapMeters: cwLayout.stopGap,
          stopLineThickMeters: cwLayout.stopLineThick,
        },
        this.anisotropy,
      );
      this.crosswalkMat.map = this.crosswalkTex;
      this.crosswalkMat.needsUpdate = true;
    }

    // Sidewalk tiles & tactile blocks
    const swKey = [
      c.sidewalkPattern,
      c.sidewalkColorPreset,
      c.sidewalkTileScale.toFixed(2),
      c.sidewalkGroutWidth.toFixed(3),
      c.sidewalkColorVariation.toFixed(2),
      c.customTexturesEnabled,
    ].join('|');
    if (swKey !== this.prevSidewalkKey) {
      this.prevSidewalkKey = swKey;
      this.sidewalkTexSet?.dispose();
      this.sidewalkTexSet = buildSidewalkTextures(
        {
          tileScale: c.sidewalkTileScale,
          groutWidth: c.sidewalkGroutWidth,
          pattern: c.sidewalkPattern,
          colorPreset: c.sidewalkColorPreset,
          colorVariation: c.sidewalkColorVariation,
        },
        this.anisotropy,
      );
      const useExt = c.customTexturesEnabled && this.externalTex?.textures.sidewalkAlbedo;
      this.applyRoadLengthRepeat(useExt || this.sidewalkTexSet.albedo);
      this.applyRoadLengthRepeat(this.sidewalkTexSet.normal);
      this.applyRoadLengthRepeat(this.sidewalkTexSet.roughness);
      this.sidewalkMat.map = useExt || this.sidewalkTexSet.albedo;
      this.sidewalkMat.normalMap = this.sidewalkTexSet.normal;
      this.sidewalkMat.roughnessMap = this.sidewalkTexSet.roughness;
      this.sidewalkMat.needsUpdate = true;

      if (!this.tactileTexSet) {
        this.tactileTexSet = buildTactileBlockTexture(this.anisotropy, 'guide');
        this.tactileMat.map = this.tactileTexSet.albedo;
        this.tactileMat.normalMap = this.tactileTexSet.normal;
        this.tactileMat.roughnessMap = this.tactileTexSet.roughness;
        this.tactileMat.normalScale.set(0.95, 0.95);
        this.tactileMat.needsUpdate = true;
      }
      if (!this.tactileWarnTexSet) {
        this.tactileWarnTexSet = buildTactileBlockTexture(this.anisotropy, 'warning');
        this.tactileWarnMat.map = this.tactileWarnTexSet.albedo;
        this.tactileWarnMat.normalMap = this.tactileWarnTexSet.normal;
        this.tactileWarnMat.roughnessMap = this.tactileWarnTexSet.roughness;
        this.tactileWarnMat.normalScale.set(0.95, 0.95);
        this.tactileWarnMat.needsUpdate = true;
      }
      this.tactileMat.color.setHex(c.sidewalkPattern === 'tactile-accent' ? 0xebdba0 : 0xd5ccb4);
      this.tactileWarnMat.color.copy(this.tactileMat.color);

      if (!this.curbTexSet) {
        this.curbTexSet = buildCurbTextures(this.anisotropy);
        this.applyRoadLengthRepeat(this.curbTexSet.albedo);
        this.applyRoadLengthRepeat(this.curbTexSet.normal);
        this.applyRoadLengthRepeat(this.curbTexSet.roughness);
        this.curbMat.map = this.curbTexSet.albedo;
        this.curbMat.normalMap = this.curbTexSet.normal;
        this.curbMat.roughnessMap = this.curbTexSet.roughness;
        this.curbMat.normalScale.set(0.95, 0.95);
        this.curbMat.needsUpdate = true;
      }
    }

    // Drainage grate rust/mud + cast-iron normal relief
    const grateKey = `${c.gutterRust.toFixed(2)}`;
    if (grateKey !== this.prevGrateKey) {
      this.prevGrateKey = grateKey;
      this.grateTexSet?.dispose();
      this.grateTexSet = buildGrateTexture(c.gutterRust, this.anisotropy);
      this.applyRoadLengthRepeat(this.grateTexSet.albedo);
      this.applyRoadLengthRepeat(this.grateTexSet.roughness);
      this.applyRoadLengthRepeat(this.grateTexSet.normal);
      this.grateMat.map = this.grateTexSet.albedo;
      this.grateMat.roughnessMap = this.grateTexSet.roughness;
      this.grateMat.normalMap = this.grateTexSet.normal;
      this.grateMat.normalScale.set(1.15, 1.15);
      this.grateMat.needsUpdate = true;
    }

    // Rebuild roadside props & traffic signals when layout/season/scales change
    const layoutKey = [
      c.laneConfig,
      c.laneWidthScale.toFixed(2),
      c.guideLinkedScale,
      (c.guideWidth * c.guideScaleMult).toFixed(2),
      c.trafficLightScale.toFixed(2),
      c.treesEnabled,
      c.season,
      c.treeScale.toFixed(2),
      c.treeOffset.toFixed(2),
      c.treeSpacing.toFixed(2),
      c.treeBranchDensity.toFixed(2),
      c.treeFoliageDensity.toFixed(2),
      c.plantersEnabled,
      c.flowerPalette,
      c.planterStyle,
      c.planterScale.toFixed(2),
      c.planterOffset.toFixed(2),
      c.planterSpacing.toFixed(2),
      c.streetLightOffsetX.toFixed(2),
      c.streetLightSpacing.toFixed(2),
      c.polesEnabled,
      c.wiresEnabled,
      c.poleScale.toFixed(2),
      c.cubicleEnabled,
      c.cubicleScale.toFixed(2),
      c.crosswalkEnabled,
      c.crosswalkWidth.toFixed(2),
      c.crosswalkLoopMeters,
      c.crosswalkStopGap.toFixed(2),
      c.guardrailEnabled,
      c.guardrailHeight.toFixed(2),
      c.guardrailOffset.toFixed(2),
      c.guardrailColor,
      c.sidewalkWidthScale.toFixed(2),
      c.tactileBlockEnabled,
      c.tactileTileSize.toFixed(3),
      c.renderMarginScale.toFixed(2),
      c.propScale.toFixed(2),
      c.snowAmount.toFixed(1),
      c.wetnessOverride.toFixed(1),
      c.weather,
      c.customTexturesEnabled,
    ].join('|');

    if (layoutKey !== this.prevLayoutKey) {
      this.prevLayoutKey = layoutKey;
      this.rebuildSignalsAndProps(roadHalfW, sidewalkW, guideFactor, forwardLaneCenterZ);
    }

    // Update snow/wet uniforms immediately
    const wetFromWeather = c.weather === 'rain' ? Math.max(0.45, c.precipitation * 0.95) : 0;
    const wetness = Math.max(wetFromWeather, c.wetnessOverride);
    this.asphaltUniforms.uWetness.value = wetness;
    this.asphaltUniforms.uPuddles.value = c.puddleAmount;
    this.asphaltUniforms.uSnow.value = c.snowAmount;
    this.asphaltUniforms.uSnowRutClear.value = c.snowRutClear;
    this.asphaltUniforms.uRainRate.value = c.weather === 'rain' ? c.precipitation : 0;
    this.asphaltUniforms.uRoadHalfW.value = roadHalfW;
    this.asphaltUniforms.uGuideCenterZ.value = forwardLaneCenterZ;
    this.asphaltUniforms.uTrackHalfW.value = c.guideWidth * c.guideScaleMult * 0.36;

    // Ensure guide strip UV repeat matches exact 1:1 square world dimensions (tileX === tileZ === tacSize)
    if (this.tactileTexSet) {
      const tacRepeatX = ROAD_LENGTH / tacSize;
      for (const tex of [
        this.tactileTexSet.albedo,
        this.tactileTexSet.normal,
        this.tactileTexSet.roughness,
      ]) {
        if (Math.abs(tex.repeat.x - tacRepeatX) > 0.001 || tex.repeat.y !== 1) {
          tex.repeat.set(tacRepeatX, 1);
          tex.needsUpdate = true;
        }
      }
    }

    // Balanced grime / wetness / snow compositing across sidewalk, curb & tactile blocks (no sunlit whiteout)
    // Modulate albedo gently by masterBrightness so 0.00 goes truly pitch-black when streetlights are off
    const mb = THREE.MathUtils.clamp(c.masterBrightness, 0, 2.0);
    const hasActiveSl = c.nightStreetLights && c.streetLightIntensity > 0.001;
    const albedoMul =
      mb <= 0 && !hasActiveSl ? 0.0 : THREE.MathUtils.lerp(hasActiveSl ? 0.85 : 0.0, 1.0, Math.min(mb, 1));
    const snowTint = c.snowAmount > 0.35;
    this.sidewalkMat.color
      .setHex(snowTint ? 0xdde5ed : wetness > 0.35 ? 0xaab2ba : 0xffffff)
      .multiplyScalar(albedoMul);
    this.sidewalkMat.roughness = THREE.MathUtils.lerp(0.98, 0.44, wetness * 0.72);
    this.curbMat.color
      .setHex(snowTint ? 0xd2dae2 : wetness > 0.35 ? 0x90989e : 0xffffff)
      .multiplyScalar(albedoMul);
    this.curbMat.roughness = THREE.MathUtils.lerp(0.98, 0.52, wetness * 0.68);
    this.tactileMat.roughness = THREE.MathUtils.lerp(0.96, 0.42, wetness * 0.7);
    if (snowTint) {
      this.tactileMat.color.setHex(0xc8c4b4);
    } else if (wetness > 0.35) {
      this.tactileMat.color.setHex(c.sidewalkPattern === 'tactile-accent' ? 0xbcae7a : 0xa59b82);
    } else {
      this.tactileMat.color.setHex(c.sidewalkPattern === 'tactile-accent' ? 0xebdba0 : 0xd5ccb4);
    }
    this.tactileMat.color.multiplyScalar(albedoMul);
    this.tactileWarnMat.roughness = this.tactileMat.roughness;
    this.tactileWarnMat.color.copy(this.tactileMat.color);
  }

  private clearSignalsAndProps(): void {
    this.vehicleSignals.forEach((s) => s.dispose());
    this.vehicleSignals = [];
    this.pedSignals.forEach((s) => s.dispose());
    this.pedSignals = [];
    this.streetLights.forEach((s) => s.dispose());
    this.streetLights = [];
    this.streetTrees = [];
    this.propDisposers.forEach((fn) => fn());
    this.propDisposers = [];

    this.staticObstacleAABBs = [];
    this.tileObstacleAABBs = [];
    this.treeObstacleAABBs = [];
    this.planterObstacleAABBs = [];
    this.treeRingItems = [];
    this.planterRingItems = [];
    this.propTileGroups = [];
    this.crosswalkCloneMeshes = [];

    while (this.crosswalkClonesGroup.children.length > 0) this.crosswalkClonesGroup.remove(this.crosswalkClonesGroup.children[0]);
    while (this.curbRampGroup.children.length > 0) this.curbRampGroup.remove(this.curbRampGroup.children[0]);
    while (this.guardrailGroup.children.length > 0) this.guardrailGroup.remove(this.guardrailGroup.children[0]);
    while (this.streetLightGroup.children.length > 0) this.streetLightGroup.remove(this.streetLightGroup.children[0]);
    for (const spot of this.streetLightSpots) {
      this.streetLightGroup.add(spot);
      this.streetLightGroup.add(spot.target);
    }
    while (this.signalGroup.children.length > 0) this.signalGroup.remove(this.signalGroup.children[0]);
    while (this.propTilesGroup.children.length > 0) this.propTilesGroup.remove(this.propTilesGroup.children[0]);
    while (this.treeRingGroup.children.length > 0) this.treeRingGroup.remove(this.treeRingGroup.children[0]);
    while (this.planterRingGroup.children.length > 0) this.planterRingGroup.remove(this.planterRingGroup.children[0]);
  }

  private rebuildSignalsAndProps(
    roadHalfW: number,
    sidewalkW: number,
    guideFactor: number,
    forwardLaneCenterZ: number,
  ): void {
    this.clearSignalsAndProps();
    const c = this.config;
    const pScale = c.propScale * guideFactor;
    const wetness = c.weather === 'rain' ? Math.max(0.5, c.precipitation) : c.wetnessOverride;

    // Refresh multi-variant 3-layer botanical alpha cards for current season / moisture / snow
    this.foliageDisposables.forEach((t) => t.dispose());
    this.foliageDisposables = [];
    this.foliageCardTex?.dispose();
    this.foliageCardTex = null;
    this.foliageSets = null;
    this.winterCardTex?.dispose();
    this.winterCardTex = null;
    this.winterCardList.forEach((t) => t.dispose());
    this.winterCardList = [];
    this.treePitSoilTex?.dispose();
    this.treePitSoilTex = null;
    this.treeDappledShadowTex?.dispose();
    this.treeDappledShadowTex = null;

    if (c.season !== 'winter') {
      const innerA = buildFoliageClusterTexture(c.season, 3031, c.snowAmount, this.anisotropy, 'inner');
      const innerB = buildFoliageClusterTexture(c.season, 3119, c.snowAmount, this.anisotropy, 'inner');
      const midA = buildFoliageClusterTexture(c.season, 3251, c.snowAmount, this.anisotropy, 'mid');
      const midB = buildFoliageClusterTexture(c.season, 3373, c.snowAmount, this.anisotropy, 'mid');
      const outerA = buildFoliageClusterTexture(c.season, 3499, c.snowAmount, this.anisotropy, 'outer');
      const outerB = buildFoliageClusterTexture(c.season, 3623, c.snowAmount, this.anisotropy, 'outer');
      this.foliageSets = {
        inner: [innerA, innerB],
        mid: [midA, midB],
        outer: [outerA, outerB],
      };
      this.foliageDisposables.push(innerA, innerB, midA, midB, outerA, outerB);
    } else {
      const wA = buildWinterBranchTexture(c.snowAmount, this.anisotropy, 71042);
      const wB = buildWinterBranchTexture(c.snowAmount, this.anisotropy, 72893);
      this.winterCardList = [wA, wB];
    }
    this.treePitSoilTex = buildTreePitSoilTexture(c.season, c.snowAmount, wetness, this.anisotropy);
    this.treeDappledShadowTex = buildTreeDappledShadowTexture(c.season, this.anisotropy);
    this.planterCardTex?.dispose();
    this.planterCardTex = buildPlanterFoliageCardTexture(
      c.flowerPalette,
      wetness,
      c.snowAmount,
      4049,
      this.anisotropy,
    );
    this.planterFrameTexSet?.dispose();
    this.planterFrameTexSet = buildPlanterMaterialTexture(
      c.planterStyle,
      7319,
      wetness,
      c.snowAmount,
      this.anisotropy,
    );
    this.soilTex?.dispose();
    this.soilTex = buildSoilTexture(wetness, c.snowAmount, this.anisotropy);
    this.guardrailTexSet?.dispose();
    this.guardrailTexSet = buildGuardrailTexture(c.guardrailColor, wetness, this.anisotropy);
    const propTex = this.getPropTextures();

    // 0. Unified multi-slot periodic intersection anchors (crosswalk + curb ramps + guardrail openings + traffic signals)
    //    Wrapping swaps pixel-identical twin anchors far outside the viewport — ZERO pop-in at any zoom/pan/tilt!
    const cwLayout = this.getCrosswalkLayout();
    const poleX = Math.max(2.45, cwLayout.cwHalfW + 0.85);
    const loopMeters = this.getIntersectionLoopMeters();
    const anchorSlots = this.getIntersectionAnchorSlots(loopMeters);
    const guardHalfSpan = Math.round(120 * Math.max(1, c.renderMarginScale));
    const maxSlotAbs = Math.max(...anchorSlots.map((k) => Math.abs(k)));
    const outerRailHalf = Math.max(guardHalfSpan, maxSlotAbs * loopMeters + Math.round(loopMeters * 0.55));
    const roadW = roadHalfW * 2;

    if (c.crosswalkEnabled || c.stopLineEnabled) {
      // Twin crosswalk/stop-line meshes for non-primary slots (share identical geometry & material)
      for (const slotIdx of anchorSlots) {
        if (slotIdx === 0) continue;
        const cloneCw = new THREE.Mesh(this.crosswalkMesh.geometry, this.crosswalkMat);
        cloneCw.position.set(slotIdx * loopMeters, 0.018, 0);
        cloneCw.scale.set(cwLayout.planeW, 1, roadW);
        cloneCw.receiveShadow = true;
        cloneCw.frustumCulled = false;
        this.crosswalkClonesGroup.add(cloneCw);
        this.crosswalkCloneMeshes.push(cloneCw);
      }
    }

    if (c.crosswalkEnabled) {
      // Barrier-free rounded curb drop aprons flanking EVERY periodic crosswalk anchor
      const rampMat = new THREE.MeshStandardMaterial({
        color: c.snowAmount > 0.45 ? 0xd8e0e8 : wetness > 0.4 ? 0x6f757b : 0x8e949a,
        roughness: THREE.MathUtils.lerp(0.88, 0.44, wetness),
        metalness: 0.03,
        envMapIntensity: 0.4,
      });
      const apronW = Math.max(2.4, cwLayout.cwW + 0.5);
      const rampGeo = new THREE.BoxGeometry(apronW, 0.055, 0.36);
      const wingGeo = new THREE.CylinderGeometry(0.24, 0.24, 0.16, 12, 1, false, 0, Math.PI * 0.5);
      this.propDisposers.push(() => {
        rampMat.dispose();
        rampGeo.dispose();
        wingGeo.dispose();
      });

      for (const slotIdx of anchorSlots) {
        const anchorX = slotIdx * loopMeters;
        for (const side of [-1, 1] as const) {
          const apron = new THREE.Mesh(rampGeo, rampMat);
          apron.position.set(anchorX, 0.028, side * (roadHalfW + 0.16));
          apron.receiveShadow = true;
          apron.frustumCulled = false;
          this.curbRampGroup.add(apron);

          for (const end of [-1, 1] as const) {
            const wing = new THREE.Mesh(wingGeo, rampMat);
            wing.position.set(anchorX + end * (apronW * 0.5 + 0.08), 0.08, side * (roadHalfW + 0.12));
            wing.rotation.y =
              side > 0
                ? end > 0
                  ? -Math.PI * 0.5
                  : Math.PI
                : end > 0
                  ? 0
                  : Math.PI * 0.5;
            wing.castShadow = true;
            wing.receiveShadow = true;
            wing.frustumCulled = false;
            this.curbRampGroup.add(wing);
          }
        }
      }

      // Exact 1:1 square warning tactile blocks (警告ブロック・点状突起) aligned at every crosswalk curb mouth
      if (c.tactileBlockEnabled && this.tactileWarnTexSet) {
        const tacSize = THREE.MathUtils.clamp(c.tactileTileSize * guideFactor, 0.16, 1.2);
        const warnCols = Math.max(2, Math.round(cwLayout.cwW / tacSize));
        const warnSpanX = warnCols * tacSize;
        for (const tex of [
          this.tactileWarnTexSet.albedo,
          this.tactileWarnTexSet.normal,
          this.tactileWarnTexSet.roughness,
        ]) {
          tex.repeat.set(warnCols, 1);
          tex.needsUpdate = true;
        }
        const warnGeo = new THREE.PlaneGeometry(warnSpanX, tacSize);
        warnGeo.rotateX(-Math.PI / 2);
        const warnShadowGeo = new THREE.PlaneGeometry(warnSpanX + 0.05, tacSize + 0.05);
        warnShadowGeo.rotateX(-Math.PI / 2);
        const warnShadowMat = new THREE.MeshBasicMaterial({
          color: 0x161410,
          transparent: true,
          opacity: 0.24,
          depthWrite: false,
        });
        this.propDisposers.push(() => {
          warnGeo.dispose();
          warnShadowGeo.dispose();
          warnShadowMat.dispose();
        });
        const warnZ = roadHalfW + 0.36 + tacSize * 0.5;
        for (const slotIdx of anchorSlots) {
          const anchorX = slotIdx * loopMeters;
          for (const side of [-1, 1] as const) {
            const wShadow = new THREE.Mesh(warnShadowGeo, warnShadowMat);
            wShadow.position.set(anchorX, 0.1455, side * warnZ);
            wShadow.frustumCulled = false;
            this.curbRampGroup.add(wShadow);

            const warnPad = new THREE.Mesh(warnGeo, this.tactileWarnMat);
            warnPad.position.set(anchorX, 0.1485, side * warnZ);
            warnPad.receiveShadow = true;
            warnPad.frustumCulled = false;
            this.curbRampGroup.add(warnPad);
          }
        }
      }
    }

    // 0b. Crosswalk-synced 3D corrugated steel guardrails with exact openings at EVERY periodic intersection anchor
    if (c.guardrailEnabled) {
      const railZ = roadHalfW + 0.2 + c.guardrailOffset;
      const openingHalf = c.crosswalkEnabled ? Math.min(28, cwLayout.cwHalfW + 1.15) : 0.0;
      const spans: Array<{ centerX: number; length: number }> = [];

      if (openingHalf > 0) {
        const firstStart = -outerRailHalf;
        const firstEnd = anchorSlots[0] * loopMeters - openingHalf;
        if (firstEnd - firstStart > 1.0) {
          spans.push({ centerX: (firstStart + firstEnd) * 0.5, length: firstEnd - firstStart });
        }
        for (let i = 0; i < anchorSlots.length - 1; i++) {
          const aEnd = anchorSlots[i] * loopMeters + openingHalf;
          const bStart = anchorSlots[i + 1] * loopMeters - openingHalf;
          if (bStart - aEnd > 1.0) {
            spans.push({ centerX: (aEnd + bStart) * 0.5, length: bStart - aEnd });
          }
        }
        const lastStart = anchorSlots[anchorSlots.length - 1] * loopMeters + openingHalf;
        const lastEnd = outerRailHalf;
        if (lastEnd - lastStart > 1.0) {
          spans.push({ centerX: (lastStart + lastEnd) * 0.5, length: lastEnd - lastStart });
        }
      } else {
        spans.push({ centerX: 0, length: outerRailHalf * 2 });
      }

      for (const side of [-1, 1] as const) {
        for (const span of spans) {
          const run = createGuardrailRun(
            span.length,
            c.guardrailHeight,
            c.guardrailColor,
            wetness,
            c.snowAmount,
            this.glowTex,
            propTex,
          );
          run.group.position.set(span.centerX, 0.14, side * railZ);
          run.group.rotation.y = side > 0 ? 0 : Math.PI;
          this.disableFrustumCulling(run.group);
          this.guardrailGroup.add(run.group);
          this.propDisposers.push(run.dispose);
        }
      }
    }

    // 1. Vehicle & Pedestrian Traffic Signals anchored identically on EVERY periodic intersection slot
    //    (frustumCulled disabled across pole, arm, housing, visor, lenses, and glow sprites so nothing pops piecemeal!)
    const sigScale = c.trafficLightScale * guideFactor * 0.9;
    const armReach = Math.min(3.45, Math.max(1.85, roadHalfW * 0.52 + Math.abs(forwardLaneCenterZ) * 0.12));
    const polePosZ = roadHalfW + 0.42;
    const isOneWay = getLaneGeometry(c.laneConfig).isOneWay;

    for (const slotIdx of anchorSlots) {
      const anchorX = slotIdx * loopMeters;
      const vSigMain = createVehicleTrafficLightRig(this.glowTex, armReach, 4.9, this.signalLensTextures, propTex);
      vSigMain.group.scale.setScalar(sigScale);
      vSigMain.group.position.set(anchorX - poleX, 0.14, polePosZ);
      this.disableFrustumCulling(vSigMain.group);
      this.signalGroup.add(vSigMain.group);
      this.vehicleSignals.push(vSigMain);
      if (slotIdx === 0) {
        this.staticObstacleAABBs.push({
          minX: -poleX - 0.36 * sigScale,
          maxX: -poleX + 0.36 * sigScale,
          minZ: polePosZ - 0.36 * sigScale,
          maxZ: polePosZ + 0.36 * sigScale,
        });
      }

      if (c.crosswalkEnabled) {
        const pSigSouth = createPedestrianSignalRig(this.glowTex, 2.75, propTex, true);
        pSigSouth.group.position.set(0, 0, -0.22);
        pSigSouth.group.rotation.y = Math.PI; // faces -Z across crosswalk
        this.disableFrustumCulling(pSigSouth.group);
        vSigMain.group.add(pSigSouth.group);
        this.pedSignals.push(pSigSouth);
      }

      if (!isOneWay) {
        const vSigOpp = createVehicleTrafficLightRig(this.glowTex, armReach * 0.88, 4.9, this.signalLensTextures, propTex);
        vSigOpp.group.scale.setScalar(sigScale);
        vSigOpp.group.rotation.y = Math.PI;
        vSigOpp.group.position.set(anchorX + poleX, 0.14, -polePosZ);
        this.disableFrustumCulling(vSigOpp.group);
        this.signalGroup.add(vSigOpp.group);
        this.vehicleSignals.push(vSigOpp);
        if (slotIdx === 0) {
          this.staticObstacleAABBs.push({
            minX: poleX - 0.36 * sigScale,
            maxX: poleX + 0.36 * sigScale,
            minZ: -polePosZ - 0.36 * sigScale,
            maxZ: -polePosZ + 0.36 * sigScale,
          });
        }

        if (c.crosswalkEnabled) {
          const pSigNorth = createPedestrianSignalRig(this.glowTex, 2.75, propTex, true);
          pSigNorth.group.position.set(0, 0, -0.22);
          pSigNorth.group.rotation.y = Math.PI; // parent rotated PI -> faces +Z world across crosswalk
          this.disableFrustumCulling(pSigNorth.group);
          vSigOpp.group.add(pSigNorth.group);
          this.pedSignals.push(pSigNorth);
        }
      } else if (c.crosswalkEnabled) {
        const pSigNorth = createPedestrianSignalRig(this.glowTex, 2.75, propTex, false);
        pSigNorth.group.scale.setScalar(sigScale);
        pSigNorth.group.position.set(anchorX + poleX, 0.14, -polePosZ);
        pSigNorth.group.rotation.y = 0; // faces +Z across crosswalk
        this.disableFrustumCulling(pSigNorth.group);
        this.signalGroup.add(pSigNorth.group);
        this.pedSignals.push(pSigNorth);
        if (slotIdx === 0) {
          this.staticObstacleAABBs.push({
            minX: poleX - 0.28 * sigScale,
            maxX: poleX + 0.28 * sigScale,
            minZ: -polePosZ - 0.28 * sigScale,
            maxZ: -polePosZ + 0.28 * sigScale,
          });
        }
      }
    }

    // 3. Build 7 periodic prop tiles (252m ring buffer) with widened sidewalk & curb-offset planters
    const poleXs = [-9, 9];
    const poleZ = -(roadHalfW + sidewalkW - 0.5);
    const planterEffScale = c.planterScale * pScale;
    const planterHalfZ = 0.44 * planterEffScale;
    const guardClearFromCurb = Math.max(1.38, 0.96 + Math.max(0, c.guardrailOffset));
    const minPlanterFromCurb = Math.max(
      guardClearFromCurb + 0.95,
      2.2 + c.planterOffset * Math.max(0.85, guideFactor * 0.92),
    );
    const planterMaxZ = Math.max(roadHalfW + guardClearFromCurb + planterHalfZ, roadHalfW + sidewalkW - 0.5 - planterHalfZ);
    const planterZ = Math.min(roadHalfW + minPlanterFromCurb + planterHalfZ * 0.72, planterMaxZ);

    const treeEffBase = c.treeScale * pScale;
    const treeHalfZ = 0.72 * treeEffBase;
    const minTreeFromCurb = Math.max(
      guardClearFromCurb + 1.05,
      2.65 + c.treeOffset * Math.max(0.85, guideFactor * 0.92),
    );
    const treeMaxZ = Math.max(roadHalfW + guardClearFromCurb + treeHalfZ, roadHalfW + sidewalkW - 0.65);
    const treeZ = Math.min(roadHalfW + minTreeFromCurb + treeHalfZ * 0.45, treeMaxZ);

    let walkwayOuterLimit = roadHalfW + sidewalkW - 0.55;
    if (c.plantersEnabled) {
      walkwayOuterLimit = Math.min(walkwayOuterLimit, planterZ - planterHalfZ);
    }
    if (c.treesEnabled) {
      walkwayOuterLimit = Math.min(walkwayOuterLimit, treeZ - treeHalfZ * 0.85);
    }
    this.currentPlanterInnerEdgeZ = Math.max(roadHalfW + Math.max(1.45, guardClearFromCurb + 0.15), walkwayOuterLimit);
    const cubEffScale = c.cubicleScale * pScale;
    const cubZ = -(roadHalfW + sidewalkW - 0.85 - Math.min(0.6, cubEffScale * 0.2));

    // Record periodic obstacle AABBs for poles & cubicles (36m tile span; wrapped in updatePedestrians)
    const addTileObstacle = (cx: number, cz: number, halfX: number, halfZ: number) => {
      this.tileObstacleAABBs.push({ minX: cx - halfX, maxX: cx + halfX, minZ: cz - halfZ, maxZ: cz + halfZ });
    };
    if (c.polesEnabled) {
      const s = c.poleScale * pScale;
      poleXs.forEach((px) => addTileObstacle(px, poleZ, 0.28 * s, 0.28 * s));
    }
    if (c.cubicleEnabled) {
      addTileObstacle(4.5, cubZ, 0.86 * cubEffScale, 0.56 * cubEffScale);
    }

    PROP_TILE_OFFSETS.forEach((tileX) => {
      const tile = new THREE.Group();
      tile.position.x = tileX;
      this.propTilesGroup.add(tile);
      this.propTileGroups.push(tile);

      // Utility poles & seamless sagging catenary overhead wires spanning entire tile (fully omitted when polesEnabled=false)
      if (c.polesEnabled) {
        const s = c.poleScale * pScale;
        let wireY = 7.72 * s;
        poleXs.forEach((px) => {
          const pole = createUtilityPole(c.snowAmount, propTex);
          pole.group.scale.setScalar(s);
          pole.group.position.set(px, 0.14, poleZ);
          tile.add(pole.group);
          this.propDisposers.push(pole.dispose);
          wireY = 0.14 + pole.wireAttachY[0] * s;
        });

        if (c.wiresEnabled) {
          const spans: Array<[number, number]> = [
            [-9, 9],
            [9, 27],
          ];
          for (const [xA, xB] of spans) {
            for (const zOff of [-0.72, 0.0, 0.72]) {
              const a = new THREE.Vector3(xA, wireY, poleZ + zOff * s);
              const b = new THREE.Vector3(xB, wireY, poleZ + zOff * s);
              const wire = createOverheadWire(a, b, 0.42 * c.poleScale);
              tile.add(wire);
              this.propDisposers.push(() => {
                wire.geometry.dispose();
                (wire.material as THREE.Material).dispose();
              });
            }
          }
        }
      }

      // Ground-mounted power cubicle cabinet on outer north sidewalk edge (one per tile)
      if (c.cubicleEnabled) {
        const cub = createCubicle(propTex.cubicleFront || this.cubicleFrontTex, this.glowTex, c.snowAmount, propTex);
        cub.group.scale.setScalar(cubEffScale);
        cub.group.position.set(4.5, 0.14, cubZ);
        tile.add(cub.group);
        this.propDisposers.push(cub.dispose);
      }
    });

    // 3b. Independent seamless periodic ring buffer for street trees (supports continuous treeSpacing slider)
    const minRingSpan = PROP_TILE_LEN * PROP_TILE_OFFSETS.length; // 252m
    const effTreeSpacing = THREE.MathUtils.clamp(c.treeSpacing * guideFactor, 5.0, 48.0);
    const treeCount = Math.max(8, Math.round(minRingSpan / effTreeSpacing));
    this.treeTotalSpan = treeCount * effTreeSpacing;
    const treeStaggerNorth = effTreeSpacing * 0.32;
    const extBark = c.customTexturesEnabled ? this.externalTex?.propTextures?.barkAlbedo : undefined;
    const barkAssets = {
      albedo: extBark || this.barkTexSet.albedo,
      normal: this.barkTexSet.normal,
      roughness: this.barkTexSet.roughness,
    };
    if (c.treesEnabled) {
      for (let i = 0; i < treeCount; i++) {
        const baseX = (i - treeCount * 0.5) * effTreeSpacing + effTreeSpacing * 0.5;
        const slot = new THREE.Group();
        slot.position.x = baseX;
        for (const side of [-1, 1] as const) {
          const localX = side < 0 ? treeStaggerNorth : 0;
          const ts = c.treeScale * pScale * (0.91 + ((i * 7 + (side > 0 ? 1 : 3)) % 5) * 0.042);
          let tree: StreetTreeRig;
          try {
            tree = createStreetTree(
              c.season,
              c.snowAmount,
              1000 + i * 37 + (side > 0 ? 7 : 19),
              {
                bark: barkAssets,
                foliageSets: this.foliageSets || undefined,
                winterCards: this.winterCardList,
                pitSoil: this.treePitSoilTex || undefined,
                dappledShadow: this.treeDappledShadowTex || undefined,
                glowTex: this.glowTex,
              },
              {
                branchDensity: c.treeBranchDensity,
                foliageDensity: c.treeFoliageDensity,
                wetness,
              },
            );
          } catch (err) {
            console.error('Street tree creation failed:', err);
            continue;
          }
          tree.group.scale.setScalar(ts);
          tree.group.position.set(localX, 0.14, side * treeZ);
          this.disableFrustumCulling(tree.group);
          slot.add(tree.group);
          this.streetTrees.push(tree);
          this.propDisposers.push(tree.dispose);

          const ox = baseX + localX;
          this.treeObstacleAABBs.push({
            minX: ox - 0.72 * ts,
            maxX: ox + 0.72 * ts,
            minZ: side * treeZ - 0.72 * ts,
            maxZ: side * treeZ + 0.72 * ts,
          });
        }
        this.treeRingGroup.add(slot);
        this.treeRingItems.push({ group: slot, baseX });
      }
    }

    // 3c. Independent seamless periodic ring buffer for planters / flowerbeds (supports continuous planterSpacing slider)
    const effPlanterSpacing = THREE.MathUtils.clamp(c.planterSpacing * guideFactor, 2.8, 36.0);
    const planterCount = Math.max(10, Math.round(minRingSpan / effPlanterSpacing));
    this.planterTotalSpan = planterCount * effPlanterSpacing;
    const planterStaggerNorth = -effPlanterSpacing * 0.22;
    if (c.plantersEnabled) {
      for (let i = 0; i < planterCount; i++) {
        const baseX = (i - planterCount * 0.5) * effPlanterSpacing + effPlanterSpacing * 0.5;
        const slot = new THREE.Group();
        slot.position.x = baseX;
        for (const side of [-1, 1] as const) {
          const localX = side < 0 ? planterStaggerNorth : 0;
          const planter = createPlanter(
            c.flowerPalette,
            c.snowAmount,
            wetness,
            2200 + i * 17 + (side > 0 ? 3 : 0),
            this.glowTex,
            this.planterCardTex || undefined,
            propTex,
          );
          planter.group.scale.setScalar(planterEffScale);
          planter.group.position.set(localX, 0.14, side * planterZ);
          this.disableFrustumCulling(planter.group);
          slot.add(planter.group);
          this.propDisposers.push(planter.dispose);

          const ox = baseX + localX;
          this.planterObstacleAABBs.push({
            minX: ox - 1.06 * planterEffScale,
            maxX: ox + 1.06 * planterEffScale,
            minZ: side * planterZ - planterHalfZ,
            maxZ: side * planterZ + planterHalfZ,
          });
        }
        this.planterRingGroup.add(slot);
        this.planterRingItems.push({ group: slot, baseX });
      }
    }

    // 4. Streetlights locked identically to each intersection anchor slot so they NEVER cross into
    //    any crosswalk, stop line, curb ramp apron, or traffic signal pole.
    const slSpacing = THREE.MathUtils.clamp(c.streetLightSpacing, 8, 36);
    const slShift = THREE.MathUtils.clamp(c.streetLightOffsetX, -12, 12);
    const exclMinX = c.crosswalkEnabled ? -(cwLayout.cwHalfW + 2.8) : -9999;
    const exclMaxX = c.crosswalkEnabled
      ? cwLayout.cwHalfW + (c.stopLineEnabled ? cwLayout.stopGap + cwLayout.stopLineThick : 0) + 2.2
      : -9999;

    const localLightXs: number[] = [];
    const maxSteps = Math.ceil(loopMeters / slSpacing) + 2;
    for (let k = -maxSteps; k <= maxSteps; k++) {
      const lx = slShift + k * slSpacing;
      if (lx < -loopMeters * 0.5 || lx >= loopMeters * 0.5) continue;
      if (c.crosswalkEnabled && lx > exclMinX && lx < exclMaxX) continue;
      if (Math.abs(lx + poleX) < 1.35 || Math.abs(lx - poleX) < 1.35) continue;
      localLightXs.push(lx);
    }

    const slZ = roadHalfW + Math.max(0.36, 0.28 + c.guardrailOffset * 0.5);
    for (const slotIdx of anchorSlots) {
      const anchorX = slotIdx * loopMeters;
      for (const lx of localLightXs) {
        const worldLocalX = anchorX + lx;
        if (Math.abs(worldLocalX) > outerRailHalf) continue;
        const sl = createStreetLight(c.nightStreetLights, this.glowTex, propTex);
        sl.group.scale.setScalar(pScale);
        sl.group.position.set(worldLocalX, 0.14, slZ);
        this.disableFrustumCulling(sl.group);
        this.streetLightGroup.add(sl.group);
        this.streetLights.push(sl);
        if (Math.abs(worldLocalX) <= 68) {
          this.staticObstacleAABBs.push({
            minX: worldLocalX - 0.22 * pScale,
            maxX: worldLocalX + 0.22 * pScale,
            minZ: slZ - 0.22 * pScale,
            maxZ: slZ + 0.22 * pScale,
          });
        }
      }
    }

    this.updatePropTilePositions();
    this.updateLightingProps();
    this.updateSignalVisuals();
    this.updateSignalTilt();
  }

  /**
   * Moves each periodic ring group (poles/cubicles, trees, planters) continuously along its
   * own wide ring buffer (±126m+) so every instance keeps its fixed seed & shape while visible
   * and wraps completely outside the camera frustum & fog horizon.
   */
  private updatePropTilePositions(): void {
    const totalSpan = PROP_TILE_LEN * PROP_TILE_OFFSETS.length;
    this.propTilesGroup.position.x = 0;
    for (let i = 0; i < this.propTileGroups.length; i++) {
      const raw = PROP_TILE_OFFSETS[i] + this.scrollOffset;
      const wrapped =
        (((raw + totalSpan * 0.5) % totalSpan) + totalSpan) % totalSpan - totalSpan * 0.5;
      this.propTileGroups[i].position.x = wrapped;
    }

    const tSpan = this.treeTotalSpan;
    if (tSpan > 0) {
      for (let i = 0; i < this.treeRingItems.length; i++) {
        const item = this.treeRingItems[i];
        const raw = item.baseX + this.scrollOffset;
        item.group.position.x = (((raw + tSpan * 0.5) % tSpan) + tSpan) % tSpan - tSpan * 0.5;
      }
    }

    const pSpan = this.planterTotalSpan;
    if (pSpan > 0) {
      for (let i = 0; i < this.planterRingItems.length; i++) {
        const item = this.planterRingItems[i];
        const raw = item.baseX + this.scrollOffset;
        item.group.position.x = (((raw + pSpan * 0.5) % pSpan) + pSpan) % pSpan - pSpan * 0.5;
      }
    }
  }

  private updateLightingProps(): void {
    const c = this.config;
    const mb = THREE.MathUtils.clamp(c.masterBrightness, 0, 2.0);
    const nightMix = THREE.MathUtils.clamp(1 - Math.min(mb, 1), 0, 1);
    const wetFromWeather = c.weather === 'rain' ? Math.max(0.45, c.precipitation * 0.95) : 0;
    const wetness = Math.max(wetFromWeather, c.wetnessOverride);
    const power = c.nightStreetLights ? THREE.MathUtils.clamp(c.streetLightIntensity, 0, 3.0) : 0;
    this.streetLights.forEach((sl) => sl.setLit(c.nightStreetLights, power, nightMix, wetness));
    const weatherDim = c.weather === 'rain' ? 0.55 : c.weather === 'cloudy' ? 0.65 : c.weather === 'snow' ? 0.72 : 1.0;
    const worldLightMul = mb <= 0 ? 0 : Math.min(2.2, Math.pow(mb, 1.1));
    const sunPower = (c.sunIntensity * weatherDim * worldLightMul) / 1.38;
    const sunHex = kelvinToHex(c.sunTempK);
    this.streetTrees.forEach((tr) => tr.setLighting(sunPower, nightMix, wetness, sunHex));
    this.syncStreetLightSpotPool();
  }

  private syncStreetLightSpotPool(): void {
    const c = this.config;
    const active = c.nightStreetLights && c.streetLightIntensity > 0.001 && this.streetLights.length > 0;
    if (!active) {
      for (let i = 0; i < this.streetLightSpots.length; i++) {
        this.streetLightSpots[i].intensity = 0;
      }
      return;
    }

    const mb = THREE.MathUtils.clamp(c.masterBrightness, 0, 2.0);
    const nightMix = THREE.MathUtils.clamp(1 - Math.min(mb, 1), 0, 1);
    const focusLocalX = this.camPanXCurrent - this.intersectionX;
    const spotCount = this.streetLightSpots.length;
    const ids = this.streetLightSpotIds;
    const dists = this.streetLightSpotDists;
    for (let j = 0; j < spotCount; j++) {
      ids[j] = -1;
      dists[j] = Infinity;
    }

    // Zero-GC top-K closest streetlights along camera focus X
    for (let i = 0; i < this.streetLights.length; i++) {
      const d = Math.abs(this.streetLights[i].group.position.x - focusLocalX);
      if (d >= dists[spotCount - 1]) continue;
      let insertAt = spotCount - 1;
      while (insertAt > 0 && d < dists[insertAt - 1]) {
        dists[insertAt] = dists[insertAt - 1];
        ids[insertAt] = ids[insertAt - 1];
        insertAt--;
      }
      dists[insertAt] = d;
      ids[insertAt] = i;
    }

    const pScale = this.streetLights[0].group.scale.x || 1;
    const intensityBase =
      95 * c.streetLightIntensity * THREE.MathUtils.lerp(0.55, 1.0, nightMix) * Math.max(0.55, pScale * pScale);
    const maxDist = Math.max(18, 26 * pScale);

    for (let j = 0; j < spotCount; j++) {
      const spot = this.streetLightSpots[j];
      const idx = ids[j];
      if (idx < 0) {
        spot.intensity = 0;
        continue;
      }
      const sl = this.streetLights[idx];
      const hx = sl.group.position.x + sl.headLocalOffset.x * pScale;
      const hy = sl.group.position.y + sl.headLocalOffset.y * pScale;
      const hz = sl.group.position.z + sl.headLocalOffset.z * pScale;
      spot.position.set(hx, hy, hz);
      spot.target.position.set(hx, 0, hz - 0.35 * pScale);
      spot.target.updateMatrixWorld();
      spot.distance = maxDist;
      spot.intensity = intensityBase;
    }
  }

  private updateSignalTilt(): void {
    // Explicit user-controlled tilt (0°–35°) with optional gentle pitch-linked auto extra
    const baseTilt = THREE.MathUtils.clamp(this.config.trafficLightTiltBias, 0, 35);
    const autoExtra = this.config.trafficLightTiltAuto
      ? THREE.MathUtils.clamp((this.camPitchCurrent - 38) / 52, 0, 1) * 14
      : 0;
    const tiltDeg = THREE.MathUtils.clamp(baseTilt + autoExtra, 0, 35);
    const tiltRad = THREE.MathUtils.degToRad(tiltDeg);
    this.vehicleSignals.forEach((s) => s.setTilt(tiltRad));
    this.pedSignals.forEach((s) => s.setTilt(tiltRad * 0.92));
  }

  private isPedestrianVisible(localX: number, localZ: number): boolean {
    const w = this.container.clientWidth;
    const h = this.container.clientHeight;
    if (w <= 0 || h <= 0) return false;
    this.worldRoot.updateMatrixWorld(true);
    this.camera.updateMatrixWorld();
    const margin = Math.max(1.24, this.config.renderMarginScale);
    _vec3.set(this.intersectionX + localX, 0.9, localZ);
    _vec3.applyMatrix4(this.worldRoot.matrixWorld);
    _vec3.project(this.camera);
    return _vec3.x >= -margin && _vec3.x <= margin && _vec3.y >= -margin && _vec3.y <= margin;
  }

  /**
   * Computes a guaranteed off-screen X offset (outside BOTH viewport & overscan pre-render margin)
   * on the requested sidewalk end so pedestrians never pop in regardless of zoom, aspect, or pitch.
   */
  private findOffscreenSpawnX(dir: 1 | -1, z: number, extraPad = 4.0): number {
    const baseDist = Math.max(32, 22 * this.camZoomCurrent * this.config.renderMarginScale + 8);
    let candidate = dir * (baseDist + extraPad);
    for (let step = 0; step < 10; step++) {
      if (!this.isPedestrianVisible(candidate, z)) return candidate;
      candidate += dir * 8.0;
    }
    return candidate;
  }

  private assignWaitSlot(
    idx: number,
    side: 1 | -1,
    walkHalfX: number,
  ): { x: number; row: 0 | 1 | 2 } {
    const sameSideIdx = Math.floor(idx / 2);
    const cols = Math.max(2, Math.min(5, Math.floor((walkHalfX * 2) / 0.78) + 1));
    const col = sameSideIdx % cols;
    const row = (Math.floor(sameSideIdx / cols) % 3) as 0 | 1 | 2;
    const span = walkHalfX * 1.72;
    const frac = cols === 1 ? 0.5 : col / (cols - 1);
    const base = (frac - 0.5) * Math.min(span, walkHalfX * 1.88);
    const stagger = row % 2 === 1 ? (side > 0 ? 0.2 : -0.2) : 0;
    const microJitter = (Math.random() - 0.5) * 0.22;
    return {
      x: THREE.MathUtils.clamp(base + stagger + microJitter, -walkHalfX, walkHalfX),
      row,
    };
  }

  private rollWalkSpeed(baseSpeedFactor: number): number {
    const spread = THREE.MathUtils.clamp(this.config.pedSpeedVariance, 0, 0.7);
    // Slow stroller (~0.75-0.95), normal (~1.35), brisk walker (~1.8-2.3 m/s)
    return THREE.MathUtils.clamp(1.38 * (1 + baseSpeedFactor * spread * 1.12), 0.65, 2.55);
  }

  private rollPauseTargetX(dir: 1 | -1, walkHalfX: number): number | null {
    if (Math.random() >= this.config.pedPauseRatio) return null;
    // Choose a natural sidewalk spot clearly outside the crosswalk apron so paused actors never block kerb ramps
    const minDist = walkHalfX + 2.2;
    const spotDist = minDist + Math.random() * 9.5;
    return (Math.random() > 0.4 ? -dir : dir) * spotDist;
  }

  private syncPedestrians(): void {
    const desired = this.config.crosswalkEnabled ? this.config.pedestrianCount : 0;
    const isRain = this.config.weather === 'rain';
    const ext = this.config.customTexturesEnabled ? this.externalTex?.propTextures : undefined;
    const wetFromWeather = this.config.weather === 'rain' ? Math.max(0.45, this.config.precipitation * 0.95) : 0;
    const wetness = Math.max(wetFromWeather, this.config.wetnessOverride);
    const pedTexKey = `${Boolean(ext?.fabricAlbedo)}|${Boolean(ext?.umbrellaAlbedo)}|${Boolean(ext?.pedestrianHeadAlbedo)}|${Boolean(ext?.pedestrianShoeAlbedo)}`;

    // Always keep umbrellas, weather surface & speed variance synced cleanly without resetting actors
    for (const p of this.pedestrians) {
      p.rig.setUmbrellaVisible(isRain);
      p.rig.setWeatherSurface?.(wetness, this.config.snowAmount);
      p.walkSpeed = this.rollWalkSpeed(p.baseSpeedFactor);
    }

    if (pedTexKey !== this.prevPedTexKey) {
      this.prevPedTexKey = pedTexKey;
      while (this.pedestrians.length > 0) {
        const p = this.pedestrians.pop()!;
        this.pedGroup.remove(p.rig.group);
        p.rig.dispose();
      }
      this.prevPedCount = -1;
    }

    if (desired === this.prevPedCount) return;
    this.prevPedCount = desired;

    // Gracefully retire excess pedestrians (remove immediately only if already strictly off-screen)
    let activeCount = 0;
    for (let i = this.pedestrians.length - 1; i >= 0; i--) {
      const p = this.pedestrians[i];
      if (activeCount < desired) {
        p.retiring = false;
        activeCount += 1;
      } else {
        p.retiring = true;
        if (!this.isPedestrianVisible(p.xOffset, p.z)) {
          this.pedGroup.remove(p.rig.group);
          p.rig.dispose();
          this.pedestrians.splice(i, 1);
        } else if (p.state === 'waiting' || p.state === 'entering' || p.state === 'paused') {
          p.state = 'exiting';
          p.pauseTargetX = null;
          p.exitDir = p.xOffset >= 0 ? 1 : -1;
        }
      }
    }

    const { roadHalfW, guideFactor } = this.getRoadMetrics();
    const walkHalfX = Math.max(0.65, this.getCrosswalkLayout().cwHalfW - 0.35);
    const propTex = this.getPropTextures();
    const curbBase = roadHalfW + Math.max(1.05, 0.85 + this.config.guardrailOffset);

    while (activeCount < desired) {
      const idx = this.pedestrians.length;
      const side: 1 | -1 = Math.random() > 0.5 ? 1 : -1;
      const slot = this.assignWaitSlot(idx, side, walkHalfX);
      let rig: PedestrianRig;
      try {
        rig = createPedestrian(5100 + idx * 73 + Math.floor(Math.random() * 9), this.glowTex, isRain, propTex);
      } catch (err) {
        console.error('Pedestrian spawn failed:', err);
        break;
      }
      rig.group.scale.setScalar(guideFactor * 0.96);
      rig.setWeatherSurface?.(wetness, this.config.snowAmount);

      // Zero pop-in policy: ALWAYS spawn strictly off-screen (never mid-viewport even on initial mount/preset switch).
      // Tighter staggered spacing keeps sidewalk/crosswalk naturally lively without popping in.
      const upstreamDir: 1 | -1 = this.config.scrollActive ? (Math.random() > 0.32 ? 1 : -1) : Math.random() > 0.5 ? 1 : -1;
      const laneBiasZ = (Math.random() - 0.5) * 0.95;
      const startZ = side * (curbBase + slot.row * 0.5 + 0.35 + laneBiasZ * 0.45);
      const staggerPad = 1.2 + (idx % 5) * 2.1 + Math.random() * 3.8;
      const startX = this.findOffscreenSpawnX(upstreamDir, startZ, staggerPad);
      const baseSpeedFactor = Math.random() * 2 - 1;

      const actor: PedestrianActor = {
        id: this.nextPedId++,
        rig,
        state: 'entering',
        prePauseState: 'entering',
        fromSide: side,
        xOffset: startX,
        waitSlotX: slot.x,
        waitRow: slot.row,
        z: startZ,
        laneBiasZ,
        baseSpeedFactor,
        walkSpeed: this.rollWalkSpeed(baseSpeedFactor),
        speedScale: 1.0,
        waitTimer: 0.25 + Math.random() * 1.65,
        pauseTimer: 0,
        pauseTargetX: this.rollPauseTargetX(upstreamDir, walkHalfX),
        pausePose: Math.random() > 0.42 ? 'phone' : 'look',
        hasPaused: false,
        gaitPhase: Math.random() * Math.PI * 2,
        exitDir: (upstreamDir * -1) as 1 | -1,
        retiring: false,
        stuckTimer: 0,
        detourOffset: 0,
        detourDir: Math.random() > 0.5 ? 1 : -1,
      };
      rig.group.position.set(actor.xOffset, 0.14, actor.z);
      rig.group.rotation.y = upstreamDir > 0 ? -Math.PI / 2 : Math.PI / 2;
      this.pedGroup.add(rig.group);
      this.pedestrians.push(actor);
      activeCount += 1;
    }
  }

  private updateSignalStateMachine(dt: number): void {
    const c = this.config;
    if (c.signalMode !== 'auto') {
      this.currentPhase = c.signalMode;
      this.currentPedSignal = c.signalMode === 'red' ? 'walk' : 'stop';
      this.signalTimer = 0;
    } else {
      this.signalTimer += dt;
      if (this.currentPhase === 'green') {
        this.currentPedSignal = 'stop';
        if (this.signalTimer >= c.signalCycleGreenSec) {
          this.currentPhase = 'yellow';
          this.signalTimer = 0;
        }
      } else if (this.currentPhase === 'yellow') {
        this.currentPedSignal = 'stop';
        if (this.signalTimer >= c.signalCycleYellowSec) {
          this.currentPhase = 'red';
          this.signalTimer = 0;
        }
      } else {
        const remain = c.signalCycleRedSec - this.signalTimer;
        this.currentPedSignal = remain > 3.2 ? 'walk' : remain > 0.6 ? 'blink' : 'stop';
        if (this.signalTimer >= c.signalCycleRedSec) {
          this.currentPhase = 'green';
          this.signalTimer = 0;
        }
      }
    }

    this.updateSignalVisuals();
  }

  private updateSignalVisuals(): void {
    const blinkOn = Math.floor(this.simTime * 3.8) % 2 === 0;
    this.vehicleSignals.forEach((s) => s.setPhase(this.currentPhase, this.currentSignalGlowMul));
    this.pedSignals.forEach((s) => s.setState(this.currentPedSignal, blinkOn, this.currentSignalGlowMul));
  }

  /**
   * Pedestrian State Machine:
   *   entering (off-screen sidewalk -> curb slot)
   *   -> waiting (on curb apron)
   *   -> crossing (walking zebra stripes)
   *   -> exiting (opposite sidewalk -> off-screen recycle or retire)
   * Includes priority-based collision avoidance (crossing > leading > waiting head > ID),
   * directional lane splitting, overtaking lateral detour, deadlock detection & recovery,
   * and final obstacle/boundary clamping so NO actors overlap, freeze, or clip into props.
   */
  private updatePedestrians(dt: number): { crossing: number; waiting: number; exiting: number } {
    const { roadHalfW, sidewalkW, guideFactor } = this.getRoadMetrics();
    const walkHalfX = Math.max(0.65, this.getCrosswalkLayout().cwHalfW - 0.35);
    const minWalkAbsZ = roadHalfW + Math.max(0.84, 0.56 + this.config.guardrailOffset);
    const maxWalkAbsZ = THREE.MathUtils.clamp(
      this.currentPlanterInnerEdgeZ - 0.36,
      minWalkAbsZ + 1.1,
      roadHalfW + sidewalkW - 0.55,
    );
    const walkMidAbsZ = (minWalkAbsZ + maxWalkAbsZ) * 0.5;
    const walkHalfBand = Math.max(0.45, (maxWalkAbsZ - minWalkAbsZ) * 0.42);
    const curbZ = Math.min(minWalkAbsZ + 0.28, maxWalkAbsZ - 0.32);
    const pedMargin = 0.34;
    const relTileShift =
      (((this.scrollOffset % PROP_TILE_LEN) + PROP_TILE_LEN) % PROP_TILE_LEN) -
      PROP_TILE_LEN * 0.5 -
      this.intersectionX;
    const minClear = Math.max(0.35, this.config.pedClearance * guideFactor * 0.96);
    const exitOffscreenDist = Math.max(28, 20 * this.camZoomCurrent * this.config.renderMarginScale + 10);

    // Deterministic priority: crossing > entering > exiting > waiting (+ route progress + ID tie-break)
    const getPriority = (p: PedestrianActor): number => {
      if (p.state === 'crossing') {
        const progress = p.fromSide > 0 ? roadHalfW - p.z : p.z + roadHalfW;
        return 3000 + progress * 20 - p.id * 0.001;
      }
      if (p.state === 'entering') {
        return 2000 - Math.abs(p.waitSlotX - p.xOffset) * 2 - p.id * 0.001;
      }
      if (p.state === 'exiting') {
        return 1800 + Math.abs(p.xOffset) * 2 - p.id * 0.001;
      }
      return 1000 + (p.waitRow === 0 ? 40 : 0) - p.id * 0.001;
    };

    // Resolve smooth lateral push-out so pedestrians NEVER penetrate planters, trees, cubicles, poles, streetlights or guardrails
    const avoidObstacles = (x: number, z: number): { x: number; z: number } => {
      let rx = x;
      let rz = z;
      const side = rz >= 0 ? 1 : -1;
      if (Math.abs(rz) < minWalkAbsZ) rz = side * minWalkAbsZ;

      const pushFrom = (box: { minX: number; maxX: number; minZ: number; maxZ: number }) => {
        const mMinX = box.minX - pedMargin;
        const mMaxX = box.maxX + pedMargin;
        const mMinZ = box.minZ - pedMargin;
        const mMaxZ = box.maxZ + pedMargin;
        if (rx > mMinX && rx < mMaxX && rz > mMinZ && rz < mMaxZ) {
          const dZUp = Math.abs(rz - mMinZ);
          const dZDown = Math.abs(mMaxZ - rz);
          if (side > 0 && mMinZ >= minWalkAbsZ - 0.25) {
            rz = mMinZ;
          } else if (side < 0 && mMaxZ <= -minWalkAbsZ + 0.25) {
            rz = mMaxZ;
          } else {
            rz = dZUp < dZDown ? mMinZ : mMaxZ;
          }
          if (Math.abs(rz) < minWalkAbsZ) {
            rz = side * minWalkAbsZ;
            rx = Math.abs(rx - mMinX) < Math.abs(mMaxX - rx) ? mMinX : mMaxX;
          }
        }
      };

      for (const box of this.staticObstacleAABBs) pushFrom(box);
      const checkPeriodicBoxes = (
        boxes: Array<{ minX: number; maxX: number; minZ: number; maxZ: number }>,
        span: number,
        shift: number,
      ) => {
        if (span <= 0) return;
        for (const box of boxes) {
          const boxCenterX = (box.minX + box.maxX) * 0.5;
          const boxHalfX = (box.maxX - box.minX) * 0.5;
          const wrappedCenter =
            (((boxCenterX + shift - rx + span * 0.5) % span) + span) % span -
            span * 0.5 +
            rx;
          pushFrom({
            minX: wrappedCenter - boxHalfX,
            maxX: wrappedCenter + boxHalfX,
            minZ: box.minZ,
            maxZ: box.maxZ,
          });
        }
      };
      checkPeriodicBoxes(this.tileObstacleAABBs, PROP_TILE_LEN, relTileShift);
      checkPeriodicBoxes(
        this.treeObstacleAABBs,
        this.treeTotalSpan,
        this.scrollOffset - this.intersectionX,
      );
      checkPeriodicBoxes(
        this.planterObstacleAABBs,
        this.planterTotalSpan,
        this.scrollOffset - this.intersectionX,
      );
      return { x: rx, z: rz };
    };

    // Pass 0: Clean up already-retired off-screen actors
    for (let i = this.pedestrians.length - 1; i >= 0; i--) {
      const p = this.pedestrians[i];
      if (p.retiring && p.xOffset > 500) {
        this.pedGroup.remove(p.rig.group);
        p.rig.dispose();
        this.pedestrians.splice(i, 1);
      }
    }

    // Pass 1: Priority overtaking, directional lane splitting & deadlock-free desired motion
    const prevX: number[] = [];
    const prevZ: number[] = [];
    const desiredSpeedScale: number[] = new Array(this.pedestrians.length).fill(1.0);
    const detourTarget: number[] = new Array(this.pedestrians.length).fill(0.0);

    if (this.config.pedAvoidanceEnabled) {
      for (let i = 0; i < this.pedestrians.length; i++) {
        const a = this.pedestrians[i];
        const aWalkSW = a.state === 'entering' || a.state === 'exiting';
        const dirAX = a.state === 'entering' ? Math.sign(a.waitSlotX - a.xOffset) : a.state === 'exiting' ? a.exitDir : 0;
        const sideSignA = Math.sign(a.z) || 1;

        // Keep-left directional sidewalk flow so oncoming streams pass cleanly without blocking
        if (aWalkSW && dirAX !== 0) {
          detourTarget[i] = (dirAX > 0 ? -1 : 1) * Math.min(0.46, walkHalfBand * 0.48);
        }

        for (let j = i + 1; j < this.pedestrians.length; j++) {
          const b = this.pedestrians[j];
          const dx = b.xOffset - a.xOffset;
          const dz = b.z - a.z;
          const dist = Math.hypot(dx, dz);
          if (dist > minClear * 2.5) continue;

          // Crossing pedestrians: overtake laterally instead of dead-stopping
          if (a.state === 'crossing' && b.state === 'crossing') {
            if (a.fromSide === b.fromSide) {
              const dirZ = -a.fromSide;
              const along = dz * dirZ;
              if (Math.abs(dx) < minClear * 1.05 && Math.abs(along) < minClear * 1.85) {
                if (along > 0) {
                  // b is ahead of a -> a shifts laterally around b & maintains brisk pass speed
                  const passDir = a.xOffset > walkHalfX - 0.5 ? -1 : a.xOffset < -walkHalfX + 0.5 ? 1 : a.detourDir;
                  detourTarget[i] += passDir * Math.min(minClear * 0.9, walkHalfX * 0.6);
                  desiredSpeedScale[i] = Math.min(desiredSpeedScale[i], 0.84);
                } else {
                  const passDir = b.xOffset > walkHalfX - 0.5 ? -1 : b.xOffset < -walkHalfX + 0.5 ? 1 : b.detourDir;
                  detourTarget[j] += passDir * Math.min(minClear * 0.9, walkHalfX * 0.6);
                  desiredSpeedScale[j] = Math.min(desiredSpeedScale[j], 0.84);
                }
              }
            } else if (Math.abs(dx) < minClear * 1.15) {
              // Opposite crossing directions split left/right cleanly
              const sep = Math.min(minClear * 0.72, walkHalfX * 0.55);
              detourTarget[i] += a.fromSide > 0 ? -sep : sep;
              detourTarget[j] += b.fromSide > 0 ? -sep : sep;
            }
          }

          // Sidewalk walking: lane change / overtake for same-dir; stronger separation for head-on
          const bWalkSW = b.state === 'entering' || b.state === 'exiting';
          if (aWalkSW && bWalkSW && Math.sign(a.z) === Math.sign(b.z) && Math.abs(dx) < minClear * 2.4) {
            const dirBX = b.state === 'entering' ? Math.sign(b.waitSlotX - b.xOffset) : b.exitDir;
            if (dirAX !== 0 && dirAX === dirBX && Math.abs(dz) < minClear * 0.92) {
              const along = dx * dirAX;
              if (along > 0 && along < minClear * 1.9) {
                const absZ = Math.abs(a.z);
                const passSign = absZ > walkMidAbsZ ? -sideSignA : sideSignA;
                detourTarget[i] = passSign * Math.min(walkHalfBand * 0.82, minClear * 0.95);
                desiredSpeedScale[i] = Math.min(desiredSpeedScale[i], 0.82);
              } else if (along < 0 && -along < minClear * 1.9) {
                const absZ = Math.abs(b.z);
                const passSign = absZ > walkMidAbsZ ? -sideSignA : sideSignA;
                detourTarget[j] = passSign * Math.min(walkHalfBand * 0.82, minClear * 0.95);
                desiredSpeedScale[j] = Math.min(desiredSpeedScale[j], 0.82);
              }
            } else if (dirAX !== dirBX) {
              const sep = Math.min(walkHalfBand * 0.88, minClear * 0.65);
              detourTarget[i] = (dirAX > 0 ? -1 : 1) * sep;
              detourTarget[j] = (dirBX > 0 ? -1 : 1) * sep;
            }
          }
        }
      }
    }

    for (let i = 0; i < this.pedestrians.length; i++) {
      const p = this.pedestrians[i];
      prevX.push(p.xOffset);
      prevZ.push(p.z);
      p.rig.group.scale.setScalar(guideFactor * 0.96);

      // Automatic deadlock speed recovery if stuck > 0.35s
      const targetSpd = p.stuckTimer > 0.35 ? Math.max(0.84, desiredSpeedScale[i]) : desiredSpeedScale[i];
      p.speedScale = THREE.MathUtils.damp(p.speedScale, targetSpd, 7.0, dt);
      p.detourOffset = THREE.MathUtils.damp(
        p.detourOffset,
        THREE.MathUtils.clamp(detourTarget[i], -1.25, 1.25),
        4.2,
        dt,
      );

      if (p.state === 'entering') {
        p.waitSlotX = THREE.MathUtils.clamp(p.waitSlotX, -walkHalfX, walkHalfX);
        const targetZ = p.fromSide * THREE.MathUtils.clamp(curbZ + p.waitRow * 0.52, curbZ, maxWalkAbsZ);
        const toX = p.waitSlotX - p.xOffset;
        const step = p.walkSpeed * 1.06 * p.speedScale * dt;

        // Occasional natural sidewalk pause (checking phone / looking around) well clear of crosswalk apron
        if (
          !p.retiring &&
          !p.hasPaused &&
          p.pauseTargetX !== null &&
          Math.abs(p.xOffset) > walkHalfX + 1.8 &&
          Math.abs(p.xOffset - p.pauseTargetX) <= step + 0.18
        ) {
          p.prePauseState = 'entering';
          p.state = 'paused';
          p.hasPaused = true;
          p.pauseTimer = 3.2 + Math.random() * 6.0;
          p.stuckTimer = 0;
          continue;
        }

        if (Math.abs(toX) <= step + 0.08) {
          p.xOffset = p.waitSlotX;
          p.z = THREE.MathUtils.damp(p.z, targetZ, 5.2, dt);
          if (Math.abs(p.z - targetZ) < 0.25) {
            p.state = 'waiting';
            p.stuckTimer = 0;
          }
        } else {
          p.xOffset += Math.sign(toX) * step;
          const laneAbsZ = THREE.MathUtils.clamp(walkMidAbsZ + p.laneBiasZ * 0.42 + p.detourOffset, minWalkAbsZ, maxWalkAbsZ);
          const cruiseZ = p.fromSide * laneAbsZ;
          p.z = THREE.MathUtils.damp(p.z, Math.abs(toX) < 2.8 ? targetZ : cruiseZ, 3.6, dt);
        }
        if (p.stuckTimer > 0.35) {
          p.z += p.fromSide * p.detourDir * 0.65 * dt;
        }
        p.gaitPhase += dt * p.walkSpeed * 4.8 * p.speedScale;
      } else if (p.state === 'paused') {
        p.stuckTimer = 0;
        p.pauseTimer -= dt;
        if (p.pauseTimer <= 0 || p.retiring) {
          p.state = p.prePauseState;
          p.pauseTargetX = null;
        }
      } else if (p.state === 'waiting') {
        p.waitSlotX = THREE.MathUtils.clamp(p.waitSlotX, -walkHalfX, walkHalfX);
        p.xOffset = THREE.MathUtils.damp(p.xOffset, p.waitSlotX, 4.0, dt);
        const waitZ = p.fromSide * THREE.MathUtils.clamp(curbZ + p.waitRow * 0.52, curbZ, maxWalkAbsZ);
        p.z = THREE.MathUtils.damp(p.z, waitZ, 4.0, dt);
        p.stuckTimer = 0;

        if (this.currentPedSignal === 'walk') {
          p.waitTimer -= dt;
          if (p.waitTimer <= 0) {
            p.state = 'crossing';
          }
        }
      } else if (p.state === 'crossing') {
        const dirZ = -p.fromSide;
        const blinkBoost = this.currentPedSignal === 'walk' ? 1.0 : 1.38;
        const speed = p.walkSpeed * blinkBoost * p.speedScale;
        p.z += dirZ * speed * dt;
        if (Math.abs(p.detourOffset) > 0.02) {
          p.xOffset += THREE.MathUtils.clamp(p.detourOffset, -0.9, 0.9) * dt * 1.1;
        }
        if (p.stuckTimer > 0.35) {
          p.xOffset += p.detourDir * 0.72 * dt;
        }
        p.gaitPhase += dt * speed * 5.2;

        if ((p.fromSide > 0 && p.z <= -curbZ) || (p.fromSide < 0 && p.z >= curbZ)) {
          p.z = -p.fromSide * (curbZ + 0.35);
          p.state = 'exiting';
          p.stuckTimer = 0;
        }
      } else {
        const step = p.walkSpeed * 1.02 * p.speedScale * dt;
        if (
          !p.retiring &&
          !p.hasPaused &&
          p.pauseTargetX !== null &&
          Math.abs(p.xOffset) > walkHalfX + 2.1 &&
          Math.abs(p.xOffset - p.pauseTargetX) <= step + 0.18
        ) {
          p.prePauseState = 'exiting';
          p.state = 'paused';
          p.hasPaused = true;
          p.pauseTimer = 3.2 + Math.random() * 6.0;
          p.stuckTimer = 0;
          continue;
        }
        p.xOffset += p.exitDir * step;
        const laneAbsZ = THREE.MathUtils.clamp(walkMidAbsZ + p.laneBiasZ * 0.42 + p.detourOffset, minWalkAbsZ, maxWalkAbsZ);
        const walkTargetZ = -p.fromSide * laneAbsZ;
        p.z = THREE.MathUtils.damp(p.z, walkTargetZ, 3.6, dt);
        if (p.stuckTimer > 0.35) {
          p.z += -p.fromSide * p.detourDir * 0.65 * dt;
        }
        p.gaitPhase += dt * p.walkSpeed * 4.8 * p.speedScale;
      }
    }

    // Pass 2: Priority-weighted pairwise minimum-clearance separation (with collinear slide bias to prevent deadlocks)
    if (this.config.pedAvoidanceEnabled && this.pedestrians.length > 1) {
      for (let iter = 0; iter < 2; iter++) {
        for (let i = 0; i < this.pedestrians.length; i++) {
          const a = this.pedestrians[i];
          const priA = getPriority(a);
          const aStationary = a.state === 'waiting' || a.state === 'paused';
          for (let j = i + 1; j < this.pedestrians.length; j++) {
            const b = this.pedestrians[j];
            const dx = b.xOffset - a.xOffset;
            const dz = b.z - a.z;
            const dist = Math.hypot(dx, dz);
            if (dist >= minClear) continue;

            const priB = getPriority(b);
            const bStationary = b.state === 'waiting' || b.state === 'paused';
            let nx = dist < 0.001 ? (a.id < b.id ? 1 : -1) : dx / dist;
            let nz = dist < 0.001 ? 0 : dz / dist;

            // Break collinear head-on deadlocks by adding gentle lateral nudge
            if (Math.abs(nz) < 0.25 && (a.state === 'entering' || a.state === 'exiting' || b.state === 'paused' || a.state === 'paused')) {
              nz += (a.detourDir > 0 ? 0.35 : -0.35);
              const nLen = Math.hypot(nx, nz) || 1;
              nx /= nLen;
              nz /= nLen;
            } else if (Math.abs(nx) < 0.25 && a.state === 'crossing' && b.state === 'crossing') {
              nx += (a.detourDir > 0 ? 0.32 : -0.32);
              const nLen = Math.hypot(nx, nz) || 1;
              nx /= nLen;
              nz /= nLen;
            }

            const overlap = minClear - dist;
            let wA = 0.5;
            let wB = 0.5;
            if (aStationary && !bStationary) {
              wA = 0.1;
              wB = 0.9;
            } else if (bStationary && !aStationary) {
              wA = 0.9;
              wB = 0.1;
            } else if (priA > priB) {
              wA = 0.22;
              wB = 0.78;
            } else if (priB > priA) {
              wA = 0.78;
              wB = 0.22;
            }

            a.xOffset -= nx * overlap * wA;
            a.z -= nz * overlap * wA;
            b.xOffset += nx * overlap * wB;
            b.z += nz * overlap * wB;
          }
        }
      }
    }

    // Pass 3: Final obstacle avoidance, deadlock detection, strict boundary clamp & off-screen recycle
    let crossing = 0;
    let waiting = 0;
    let exiting = 0;

    for (let i = this.pedestrians.length - 1; i >= 0; i--) {
      const p = this.pedestrians[i];

      if (p.state === 'waiting') {
        waiting += 1;
        p.xOffset = THREE.MathUtils.clamp(p.xOffset, -walkHalfX, walkHalfX);
        p.z = p.fromSide * THREE.MathUtils.clamp(Math.abs(p.z), curbZ, maxWalkAbsZ);
        p.stuckTimer = 0;
        p.rig.setPose?.(p.pausePose, this.simTime + p.id * 1.7);
        p.rig.setWalkPhase(p.gaitPhase, false);
        p.rig.group.position.set(p.xOffset, 0.14, p.z);
        p.rig.group.rotation.y = p.fromSide > 0 ? Math.PI : 0;
      } else if (p.state === 'paused') {
        waiting += 1;
        const safe = avoidObstacles(p.xOffset, p.z);
        const sideSign = p.prePauseState === 'entering' ? p.fromSide : -p.fromSide;
        p.xOffset = safe.x;
        p.z = sideSign * THREE.MathUtils.clamp(Math.abs(safe.z), minWalkAbsZ, maxWalkAbsZ);
        p.stuckTimer = 0;
        p.rig.setPose?.(p.pausePose, this.simTime + p.id * 2.1);
        p.rig.setWalkPhase(p.gaitPhase, false);
        p.rig.group.position.set(p.xOffset, 0.14, p.z);
        // Face gently toward the roadway while checking phone or looking around
        p.rig.group.rotation.y = sideSign > 0 ? Math.PI + Math.sin(p.id) * 0.45 : Math.sin(p.id) * 0.45;
      } else if (p.state === 'crossing') {
        crossing += 1;
        p.xOffset = THREE.MathUtils.clamp(p.xOffset, -walkHalfX, walkHalfX);
        const moved = Math.hypot(p.xOffset - prevX[i], p.z - prevZ[i]);
        if (moved < 0.005) {
          p.stuckTimer += dt;
          if (p.stuckTimer > 1.15) {
            p.detourDir = (p.detourDir * -1) as 1 | -1;
            p.stuckTimer = 0.45;
          }
        } else {
          p.stuckTimer = Math.max(0, p.stuckTimer - dt * 2.5);
        }
        const onRoad = Math.abs(p.z) < roadHalfW;
        p.rig.setPose?.('walk', this.simTime);
        p.rig.setWalkPhase(p.gaitPhase, true);
        p.rig.group.position.set(p.xOffset, onRoad ? 0.02 : 0.14, p.z);
        const dirZ = -p.fromSide;
        p.rig.group.rotation.y = dirZ > 0 ? 0 : Math.PI;
      } else {
        // Both 'entering' and 'exiting' walk strictly inside sidewalk clear lane (road/guardrail/planters/trees/lights)
        if (p.state === 'exiting') exiting += 1;
        const safe = avoidObstacles(p.xOffset, p.z);
        const sideSign = p.state === 'entering' ? p.fromSide : -p.fromSide;
        p.xOffset = safe.x;
        p.z = sideSign * THREE.MathUtils.clamp(Math.abs(safe.z), minWalkAbsZ, maxWalkAbsZ);

        const moveX = p.xOffset - prevX[i];
        const moveZ = p.z - prevZ[i];
        const moved = Math.hypot(moveX, moveZ);
        if (moved < 0.005) {
          p.stuckTimer += dt;
          if (p.stuckTimer > 1.15) {
            p.detourDir = (p.detourDir * -1) as 1 | -1;
            p.stuckTimer = 0.45;
          }
        } else {
          p.stuckTimer = Math.max(0, p.stuckTimer - dt * 2.5);
        }

        p.rig.setPose?.('walk', this.simTime);
        p.rig.setWalkPhase(p.gaitPhase, true);
        p.rig.group.position.set(p.xOffset, 0.14, p.z);
        if (moved > 0.002) {
          p.rig.group.rotation.y = Math.atan2(moveX, moveZ);
        }

        // Only recycle or despawn once strictly OUTSIDE both the visible viewport AND overscan margin!
        if (p.state === 'exiting' && Math.abs(p.xOffset) > exitOffscreenDist) {
          const isVisible = this.isPedestrianVisible(p.xOffset, p.z);
          if (!isVisible) {
            if (p.retiring) {
              this.pedGroup.remove(p.rig.group);
              p.rig.dispose();
              this.pedestrians.splice(i, 1);
              continue;
            }
            // Re-enter cleanly from guaranteed off-screen upstream sidewalk end with fresh random traits
            const nextSide = (Math.random() > 0.4 ? -p.fromSide : p.fromSide) as 1 | -1;
            const slot = this.assignWaitSlot(i + Math.floor(Math.random() * 5), nextSide, walkHalfX);
            const enterDir: 1 | -1 = this.config.scrollActive ? (Math.random() > 0.32 ? 1 : -1) : Math.random() > 0.5 ? 1 : -1;
            p.laneBiasZ = (Math.random() - 0.5) * 0.95;
            const nextZ = nextSide * THREE.MathUtils.clamp(walkMidAbsZ + p.laneBiasZ * 0.45, minWalkAbsZ, maxWalkAbsZ);
            p.fromSide = nextSide;
            p.waitSlotX = slot.x;
            p.waitRow = slot.row;
            p.baseSpeedFactor = Math.random() * 2 - 1;
            p.walkSpeed = this.rollWalkSpeed(p.baseSpeedFactor);
            p.xOffset = this.findOffscreenSpawnX(enterDir, nextZ, 1.5 + Math.random() * 6.5);
            p.z = nextZ;
            p.waitTimer = 0.25 + Math.random() * 1.8;
            p.pauseTargetX = this.rollPauseTargetX(enterDir, walkHalfX);
            p.pausePose = Math.random() > 0.42 ? 'phone' : 'look';
            p.hasPaused = false;
            p.exitDir = (enterDir * -1) as 1 | -1;
            p.state = 'entering';
            p.stuckTimer = 0;
            p.detourOffset = 0;
            p.rig.group.position.set(p.xOffset, 0.14, p.z);
            p.rig.group.rotation.y = enterDir > 0 ? -Math.PI / 2 : Math.PI / 2;
          }
        }
      }
    }

    return { crossing, waiting, exiting };
  }

  private getGuideWorldDimensions() {
    const c = this.config;
    const { forwardLaneCenterZ } = this.getRoadMetrics();
    const { stopLineOffset } = this.getCrosswalkLayout();
    const len = c.guideLength * c.guideScaleMult;
    const wid = c.guideWidth * c.guideScaleMult;
    const stopLineInitX = CROSSWALK_X + stopLineOffset;
    const stopLineWorldX = this.intersectionX + stopLineOffset;
    // Anchor vehicle nicely behind the dynamic stop line near screen center
    const centerX = c.stopAtLine
      ? THREE.MathUtils.clamp(stopLineInitX + len * 0.5 + 0.72, 1.5, 5.4)
      : 2.0;
    return { centerX, centerZ: forwardLaneCenterZ, len, wid, stopLineX: stopLineWorldX };
  }

  private updateTracksWeather(dt: number, effectiveSpeedMps: number): void {
    const c = this.config;
    const { centerX, centerZ, len, wid } = this.getGuideWorldDimensions();
    const trackScale = c.tireTrackScale * (c.guideLinkedScale ? getGuideLinkedFactor(c) : 1.0);

    // Tire tracks follow guide frame (sunny: none, cloudy: rubber, rain: wet sheen + spray/ripples, snow: ruts + snow dust)
    const showRubber = c.weather === 'cloudy' && effectiveSpeedMps > 0.2;
    const showRuts = c.weather === 'snow' && c.snowAmount > 0.1;
    const showSpray = (c.weather === 'rain' || c.weather === 'snow') && effectiveSpeedMps > 0.4;

    if (showRuts) {
      if (this.trackMat.map !== this.rutTrackTex) {
        this.trackMat.map = this.rutTrackTex;
        this.trackMat.needsUpdate = true;
      }
      this.trackMat.opacity = THREE.MathUtils.clamp(c.snowAmount * 0.85, 0, 0.85);
    } else if (showRubber) {
      if (this.trackMat.map !== this.rubberTrackTex) {
        this.trackMat.map = this.rubberTrackTex;
        this.trackMat.needsUpdate = true;
      }
      this.trackMat.opacity = THREE.MathUtils.clamp(effectiveSpeedMps / 18, 0.12, 0.42);
    } else {
      this.trackMat.opacity = 0;
    }

    const halfTrackZ = wid * 0.36;
    const trackLen = 10.5 * c.tireTrackScale;
    this.trackLeftMesh.scale.set(trackLen / 11, 1, trackScale * 0.92);
    this.trackRightMesh.scale.set(trackLen / 11, 1, trackScale * 0.92);
    this.trackLeftMesh.position.set(centerX + len * 0.25 + trackLen * 0.42, 0.025, centerZ - halfTrackZ);
    this.trackRightMesh.position.set(centerX + len * 0.25 + trackLen * 0.42, 0.025, centerZ + halfTrackZ);

    // Rear-tire spray mist (rain) or snow dust plume (snow)
    const pMul = this.currentParticleLightMul;
    this.trackMat.opacity *= pMul;
    const spMat = this.sprayPoints.material as THREE.PointsMaterial;
    spMat.color.setHex(c.weather === 'snow' ? 0xf6faff : 0xcbe2f5);
    spMat.opacity = showSpray ? (c.weather === 'snow' ? 0.56 : 0.44 * Math.max(0.35, c.precipitation)) * pMul : 0;
    spMat.size = (c.weather === 'snow' ? 0.88 : 0.62) * Math.max(0.6, c.tireTrackScale * 0.85);

    for (let i = 0; i < this.sprayData.length; i++) {
      const p = this.sprayData[i];
      p.life += dt;
      if (showSpray && p.life >= p.maxLife) {
        p.life = 0;
        p.maxLife = 0.35 + Math.random() * 0.48;
        p.x = centerX + len * 0.32 + (Math.random() - 0.5) * 0.5;
        p.y = 0.08 + Math.random() * 0.1;
        p.z = centerZ + p.side * halfTrackZ + (Math.random() - 0.5) * 0.22;
        p.vx = effectiveSpeedMps * (0.45 + Math.random() * 0.35) + 1.8;
        p.vy = 0.35 + Math.random() * 0.85;
        p.vz = p.side * (0.2 + Math.random() * 0.55);
      } else if (showSpray) {
        p.x += p.vx * dt;
        p.y += p.vy * dt;
        p.z += p.vz * dt;
        p.vy -= 1.2 * dt;
      } else {
        p.y = -10;
      }
      this.sprayPositions[i * 3] = p.x;
      this.sprayPositions[i * 3 + 1] = p.y;
      this.sprayPositions[i * 3 + 2] = p.z;
    }
    (this.sprayPoints.geometry.attributes.position as THREE.BufferAttribute).needsUpdate = true;

    // Rain ripples on road surface
    const rainActive = c.weather === 'rain' && c.precipitation > 0.05;
    for (const r of this.ripples) {
      if (!rainActive) {
        r.mat.opacity = 0;
        continue;
      }
      r.age += dt * (0.7 + c.precipitation * 0.8);
      if (r.age >= r.maxAge) {
        r.age = 0;
        r.baseX = (Math.random() - 0.5) * 24;
        r.baseZ = (Math.random() - 0.5) * (this.getRoadMetrics().roadW * 0.9);
      }
      const prog = r.age / r.maxAge;
      const sc = 0.4 + prog * 3.2;
      r.mesh.scale.set(sc, 1, sc);
      const wrapX = (((r.baseX + this.scrollOffset + 12) % 24) + 24) % 24 - 12;
      r.mesh.position.set(wrapX, 0.028, r.baseZ);
      r.mat.opacity = (1 - prog) * 0.42 * c.precipitation * pMul;
    }

    // Precipitation particles (single slider `precipitation` controls intensity)
    const isRain = c.weather === 'rain' && c.precipitation > 0.01;
    const isSnow = c.weather === 'snow' && c.precipitation > 0.01;
    this.rainLines.visible = isRain && pMul > 0.01;
    this.snowPoints.visible = isSnow && pMul > 0.01;
    (this.rainLines.material as THREE.LineBasicMaterial).opacity = 0.34 * pMul;
    (this.snowPoints.material as THREE.PointsMaterial).opacity = 0.85 * pMul;

    if (isRain) {
      const activeCount = Math.floor(this.rainSeeds.length * c.precipitation);
      for (let i = 0; i < this.rainSeeds.length; i++) {
        const s = this.rainSeeds[i];
        if (i < activeCount) {
          s.y -= s.spd * dt;
          s.x += (effectiveSpeedMps * 0.32 + 1.2) * dt;
          if (s.y < 0) {
            s.y = 16 + Math.random() * 6;
            s.x = (Math.random() - 0.5) * 44;
          }
          if (s.x > 24) s.x -= 48;
          const idx = i * 6;
          this.rainPositions[idx] = s.x;
          this.rainPositions[idx + 1] = s.y;
          this.rainPositions[idx + 2] = s.z;
          this.rainPositions[idx + 3] = s.x + 0.18 + effectiveSpeedMps * 0.03;
          this.rainPositions[idx + 4] = s.y + 1.15;
          this.rainPositions[idx + 5] = s.z;
        } else {
          const idx = i * 6;
          this.rainPositions[idx + 1] = -20;
          this.rainPositions[idx + 4] = -20;
        }
      }
      (this.rainLines.geometry.attributes.position as THREE.BufferAttribute).needsUpdate = true;
    }

    if (isSnow) {
      const activeCount = Math.floor(this.snowSeeds.length * c.precipitation);
      for (let i = 0; i < this.snowSeeds.length; i++) {
        const s = this.snowSeeds[i];
        if (i < activeCount) {
          s.y -= s.spd * dt;
          s.x += (Math.sin(this.simTime * 1.1 + s.phase) * 0.9 + effectiveSpeedMps * 0.25) * dt;
          s.z += Math.cos(this.simTime * 0.8 + s.phase) * 0.65 * dt;
          if (s.y < 0) {
            s.y = 15 + Math.random() * 5;
            s.x = (Math.random() - 0.5) * 44;
          }
          if (s.x > 24) s.x -= 48;
          this.snowPositions[i * 3] = s.x;
          this.snowPositions[i * 3 + 1] = s.y;
          this.snowPositions[i * 3 + 2] = s.z;
        } else {
          this.snowPositions[i * 3 + 1] = -20;
        }
      }
      (this.snowPoints.geometry.attributes.position as THREE.BufferAttribute).needsUpdate = true;
    }
  }

  private updateCameraTransform(snap = false): void {
    const dt = 0.016;
    const lambda = snap ? 100 : 10;
    this.camPitchCurrent = THREE.MathUtils.damp(this.camPitchCurrent, this.config.pitchDeg, lambda, dt);
    this.camZoomCurrent = THREE.MathUtils.damp(this.camZoomCurrent, this.config.zoom, lambda, dt);
    this.camPanXCurrent = THREE.MathUtils.damp(this.camPanXCurrent, this.config.panX, lambda, dt);
    this.camPanZCurrent = THREE.MathUtils.damp(this.camPanZCurrent, this.config.panZ, lambda, dt);
    this.camHeadingCurrent = THREE.MathUtils.damp(this.camHeadingCurrent, this.config.headingDeg, lambda, dt);

    this.worldRoot.rotation.y = THREE.MathUtils.degToRad(this.camHeadingCurrent);

    const baseDist = 28 * this.camZoomCurrent;
    const pitchRad = THREE.MathUtils.degToRad(THREE.MathUtils.clamp(this.camPitchCurrent, 28, 89.85));
    const camY = Math.sin(pitchRad) * baseDist;
    const camZ = Math.cos(pitchRad) * baseDist;

    const nextFar = Math.max(380, 340 * this.config.renderMarginScale);
    if (Math.abs(this.camera.far - nextFar) > 1) {
      this.camera.far = nextFar;
      this.camera.updateProjectionMatrix();
    }
    this.outerGround.scale.setScalar(Math.max(1, this.config.renderMarginScale * 0.92));

    this.camera.position.set(this.camPanXCurrent, camY, this.camPanZCurrent + camZ);
    this.camera.up.set(0, 1, 0);
    this.camera.lookAt(this.camPanXCurrent, 0, this.camPanZCurrent);

    this.updateSignalTilt();
  }

  public projectGuideCorners(): GuideCornerScreenPoints | null {
    if (!this.config.guideVisible) return null;
    const { centerX, centerZ, len, wid } = this.getGuideWorldDimensions();
    const w = this.container.clientWidth;
    const h = this.container.clientHeight;
    if (w <= 0 || h <= 0) return null;

    this.worldRoot.updateMatrixWorld(true);
    const project = (lx: number, lz: number) => {
      _vec3.set(lx, 0.04, lz);
      _vec3.applyMatrix4(this.worldRoot.matrixWorld);
      _vec3.project(this.camera);
      return {
        x: (_vec3.x * 0.5 + 0.5) * w,
        y: (-_vec3.y * 0.5 + 0.5) * h,
      };
    };

    const frontLeft = project(centerX - len * 0.5, centerZ + wid * 0.5);
    const frontRight = project(centerX - len * 0.5, centerZ - wid * 0.5);
    const rearRight = project(centerX + len * 0.5, centerZ - wid * 0.5);
    const rearLeft = project(centerX + len * 0.5, centerZ + wid * 0.5);
    const center = project(centerX, centerZ);

    return {
      frontLeft,
      frontRight,
      rearRight,
      rearLeft,
      center,
      widthPx: Math.hypot(frontLeft.x - rearLeft.x, frontLeft.y - rearLeft.y),
      heightPx: Math.hypot(frontLeft.x - frontRight.x, frontLeft.y - frontRight.y),
    };
  }

  /** Converts a screen pointer position to local world (road plane) coords for corner-drag resizing */
  public screenToRoadLocal(clientX: number, clientY: number): { x: number; z: number } | null {
    const rect = this.renderer.domElement.getBoundingClientRect();
    _ndc.x = ((clientX - rect.left) / rect.width) * 2 - 1;
    _ndc.y = -((clientY - rect.top) / rect.height) * 2 + 1;
    _raycaster.setFromCamera(_ndc, this.camera);
    const hit = new THREE.Vector3();
    if (!_raycaster.ray.intersectPlane(_groundPlane, hit)) return null;
    // Transform into worldRoot local coords
    const inv = this.worldRoot.matrixWorld.clone().invert();
    hit.applyMatrix4(inv);
    return { x: hit.x, z: hit.z };
  }

  public getGuideCenterWorld(): { x: number; z: number } {
    const { centerX, centerZ } = this.getGuideWorldDimensions();
    return { x: centerX, z: centerZ };
  }

  public getTextureStatuses(): CustomTextureStatusMap {
    return { ...this.customStatuses };
  }

  public getLoadedTextureKeys(): CustomTextureKey[] {
    return (Object.keys(this.customStatuses) as CustomTextureKey[]).filter(
      (k) => this.customStatuses[k] === 'loaded',
    );
  }

  public resetCamera(): void {
    this.config.pitchDeg = 90;
    this.config.zoom = 1.0;
    this.config.panX = 0;
    this.config.panZ = 0;
    this.config.headingDeg = 0;
  }

  private scheduleNextFrame(): void {
    if (this.isDisposed) return;
    if (this.isSoftwareGl) {
      this.afterDraw(() => this.tick());
    } else {
      this.frameId = requestAnimationFrame(() => this.tick());
    }
  }

  private afterDraw(cb: () => void): void {
    const gl = this.renderer.getContext() as WebGL2RenderingContext;
    if (!gl || !gl.fenceSync) {
      this.frameId = window.setTimeout(cb, 80);
      return;
    }
    const sync = gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0);
    gl.flush();
    const poll = () => {
      if (this.isDisposed) {
        if (sync) gl.deleteSync(sync);
        return;
      }
      const state = sync && gl.getSyncParameter(sync, gl.SYNC_STATUS);
      if (state === gl.UNSIGNALED) {
        this.frameId = window.setTimeout(poll, 5);
      } else {
        if (sync) gl.deleteSync(sync);
        this.frameId = window.setTimeout(cb, 80);
      }
    };
    this.frameId = window.setTimeout(poll, 5);
  }

  private tick(): void {
    if (this.isDisposed) return;
    const now = performance.now();
    const dt = Math.min(0.05, Math.max(0.001, (now - this.lastTime) / 1000));
    this.lastTime = now;
    this.simTime += dt;

    // 1. Update signal & pedestrian state machines
    this.updateSignalStateMachine(dt);
    const pedCounts = this.updatePedestrians(dt);

    // 2. Safety interlock & stop-line approach braking (world moves +X, car faces -X)
    const gNow = this.getGuideWorldDimensions();
    const frontX = gNow.centerX - gNow.len * 0.5;
    const distAhead = frontX - gNow.stopLineX; // > 0 means stop line is ahead to the left
    const redOrYellow = this.currentPhase === 'red' || this.currentPhase === 'yellow';
    const hasCrossingPed = pedCounts.crossing > 0;
    const mustHoldForSignal = this.config.stopAtLine && (redOrYellow || hasCrossingPed);
    const cruiseMps = Math.max(2.0, this.config.speedKmh / 3.6);
    const approachDist = THREE.MathUtils.clamp(cruiseMps * this.config.decelDurationSec * 0.72, 12.0, 34.0);
    const inApproachZone = distAhead > 0.25 && distAhead < approachDist;
    const brakingForStop = this.config.scrollActive && mustHoldForSignal && inApproachZone;

    let stoppedBySafetyInterlock = false;
    let stoppedByRedLight = false;

    if (brakingForStop) {
      this.wasBrakingForStop = true;
      const normDist = THREE.MathUtils.clamp((distAhead - 0.55) / approachDist, 0, 1);
      const spatialTarget =
        distAhead <= 0.72 ? 0 : this.config.speedKmh * this.easeProgress(normDist, this.config.motionEasing);

      // Gentle deceleration cap prevents single-frame snaps on sudden red/pedestrian transitions
      const maxDecelKmhPerSec = Math.max(
        6.0,
        (Math.max(20, this.config.speedKmh) / Math.max(0.8, this.config.decelDurationSec)) * 1.75,
      );
      if (this.effectiveSpeed > spatialTarget) {
        const drop = Math.max(spatialTarget, this.effectiveSpeed - maxDecelKmhPerSec * dt);
        this.effectiveSpeed = distAhead <= 0.72 ? Math.min(this.effectiveSpeed, drop) : drop;
      } else {
        this.effectiveSpeed = spatialTarget;
      }
      if (distAhead <= 0.72 && this.effectiveSpeed < 0.35) {
        this.effectiveSpeed = 0;
      }
      // Keep temporal ramp synced to current speed so departing resumes smoothly from here
      this.speedFrom = this.effectiveSpeed;
      this.speedTo = this.effectiveSpeed;
      this.speedElapsed = 0;
      stoppedBySafetyInterlock = hasCrossingPed && this.effectiveSpeed < 3.5;
      stoppedByRedLight = redOrYellow && !hasCrossingPed && this.effectiveSpeed < 3.5;
    } else {
      const desiredKmh = this.config.scrollActive ? this.config.speedKmh : 0;
      if (this.wasBrakingForStop || Math.abs(desiredKmh - this.speedTo) > 0.05) {
        this.wasBrakingForStop = false;
        this.speedFrom = this.effectiveSpeed;
        this.speedTo = desiredKmh;
        this.speedElapsed = 0;
        this.speedDuration = Math.max(
          0.6,
          desiredKmh >= this.effectiveSpeed ? this.config.accelDurationSec : this.config.decelDurationSec,
        );
      }
      this.speedElapsed = Math.min(this.speedDuration, this.speedElapsed + dt);
      const t = this.speedDuration > 0 ? this.speedElapsed / this.speedDuration : 1;
      const eased = this.easeProgress(t, this.config.motionEasing);
      this.effectiveSpeed = THREE.MathUtils.lerp(this.speedFrom, this.speedTo, eased);
      if (desiredKmh === 0 && this.effectiveSpeed < 0.12) {
        this.effectiveSpeed = 0;
      }
    }
    const speedMps = this.effectiveSpeed / 3.6;

    // 3. Advance world scroll offset & lock ALL layers together in exact 1:1 physical sync
    this.scrollOffset += speedMps * dt;
    this.asphaltUniforms.uTime.value = this.simTime;
    this.asphaltUniforms.uScrollX.value = this.scrollOffset;

    const setUvOffset = (tex: THREE.Texture | null | undefined) => {
      if (!tex) return;
      tex.offset.x = -((this.scrollOffset * tex.repeat.x) / ROAD_LENGTH) % 1;
    };

    // Road pavement
    setUvOffset(this.asphaltMat.map);
    setUvOffset(this.asphaltMat.normalMap);
    setUvOffset(this.asphaltMat.roughnessMap);

    // Sidewalk tiles, curbs, tactile blocks & cast-iron grates
    setUvOffset(this.sidewalkMat.map);
    setUvOffset(this.sidewalkMat.normalMap);
    setUvOffset(this.sidewalkMat.roughnessMap);

    setUvOffset(this.curbMat.map);
    setUvOffset(this.curbMat.normalMap);
    setUvOffset(this.curbMat.roughnessMap);

    setUvOffset(this.tactileMat.map);
    setUvOffset(this.tactileMat.normalMap);
    setUvOffset(this.tactileMat.roughnessMap);

    setUvOffset(this.grateMat.map);
    setUvOffset(this.grateMat.roughnessMap);
    setUvOffset(this.grateMat.normalMap);

    // Periodic roadside props ring buffer (each tile keeps its fixed seed & wraps at ±90m off-screen)
    this.updatePropTilePositions();

    // Intersection (crosswalk twins, stop line, curb aprons, guardrail openings, signals, streetlights & pedestrians) locked together
    const loopMeters = this.getIntersectionLoopMeters();
    this.intersectionX =
      (((CROSSWALK_X + this.scrollOffset + loopMeters * 0.5) % loopMeters) + loopMeters) %
        loopMeters -
      loopMeters * 0.5;
    this.intersectionGroup.position.x = this.intersectionX;
    this.asphaltUniforms.uIntersectionX.value = this.intersectionX;
    this.syncStreetLightSpotPool();

    // Lock scrolling road markings exactly to the 64m marking tile (loopMeters is always a multiple of 64m)
    if (this.markingsMat.map) {
      this.markingsMat.map.offset.x = -(((this.intersectionX + ROAD_LENGTH * 0.5) / MARKING_TILE_LEN) % 1);
    }

    // 4. Weather, tracks, spray, ripples
    this.updateTracksWeather(dt, speedMps);

    // 5. Camera damping
    this.updateCameraTransform(false);

    // 6. Render
    this.renderer.render(this.scene, this.camera);

    // 7. Emit guide frame projection & throttled simulation status
    this.onGuideFrame?.(this.projectGuideCorners());

    this.statusEmitAccum += dt;
    if (this.statusEmitAccum >= 0.16) {
      this.statusEmitAccum = 0;
      const g = this.getGuideWorldDimensions();
      const remainDist = g.centerX - g.len * 0.5 - g.stopLineX;
      this.onStatus?.({
        phase: this.currentPhase,
        pedSignal: this.currentPedSignal,
        crossingPedestrians: pedCounts.crossing,
        waitingPedestrians: pedCounts.waiting,
        exitingPedestrians: pedCounts.exiting,
        effectiveSpeedKmh: Math.round(this.effectiveSpeed),
        stoppedBySafetyInterlock,
        stoppedByRedLight,
        distanceToStopLine: Math.max(0, Number(remainDist.toFixed(2))),
      });
    }

    this.scheduleNextFrame();
  }

  private onPointerDown = (e: PointerEvent) => {
    this.activePointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (this.activePointers.size === 1) {
      this.isDraggingCanvas = true;
      this.lastPanPos = { x: e.clientX, y: e.clientY };
    } else if (this.activePointers.size === 2) {
      const pts = Array.from(this.activePointers.values());
      this.lastPinchDist = Math.hypot(pts[0].x - pts[1].x, pts[0].y - pts[1].y);
    }
  };

  private onPointerMove = (e: PointerEvent) => {
    if (!this.activePointers.has(e.pointerId)) return;
    this.activePointers.set(e.pointerId, { x: e.clientX, y: e.clientY });

    if (this.activePointers.size === 1 && this.isDraggingCanvas) {
      const dx = e.clientX - this.lastPanPos.x;
      const dy = e.clientY - this.lastPanPos.y;
      this.lastPanPos = { x: e.clientX, y: e.clientY };
      const scale = 0.028 * this.config.zoom;
      const panX = THREE.MathUtils.clamp(this.config.panX - dx * scale, -24, 24);
      const panZ = THREE.MathUtils.clamp(this.config.panZ - dy * scale, -24, 24);
      this.config.panX = panX;
      this.config.panZ = panZ;
      this.onCameraGesture?.({ panX, panZ });
    } else if (this.activePointers.size === 2) {
      const pts = Array.from(this.activePointers.values());
      const dist = Math.hypot(pts[0].x - pts[1].x, pts[0].y - pts[1].y);
      if (this.lastPinchDist > 10 && dist > 10) {
        const ratio = this.lastPinchDist / dist;
        const zoom = THREE.MathUtils.clamp(this.config.zoom * ratio, 0.35, 3.0);
        this.config.zoom = zoom;
        this.onCameraGesture?.({ zoom });
      }
      this.lastPinchDist = dist;
    }
  };

  private onPointerUp = (e: PointerEvent) => {
    this.activePointers.delete(e.pointerId);
    if (this.activePointers.size === 0) this.isDraggingCanvas = false;
  };

  private onWheel = (e: WheelEvent) => {
    e.preventDefault();
    const factor = e.deltaY > 0 ? 1.07 : 0.93;
    const zoom = THREE.MathUtils.clamp(this.config.zoom * factor, 0.35, 3.0);
    this.config.zoom = zoom;
    this.onCameraGesture?.({ zoom });
  };

  private onContextLost = (e: Event) => {
    e.preventDefault();
  };

  private onContextRestored = () => {
    this.applyConfig(this.config, true);
  };

  private bindEvents(): void {
    const dom = this.renderer.domElement;
    dom.addEventListener('pointerdown', this.onPointerDown);
    window.addEventListener('pointermove', this.onPointerMove);
    window.addEventListener('pointerup', this.onPointerUp);
    window.addEventListener('pointercancel', this.onPointerUp);
    dom.addEventListener('wheel', this.onWheel, { passive: false });
    dom.addEventListener('webglcontextlost', this.onContextLost);
    dom.addEventListener('webglcontextrestored', this.onContextRestored);
  }

  private handleResize(): void {
    if (this.isDisposed) return;
    const w = Math.max(1, this.container.clientWidth);
    const h = Math.max(1, this.container.clientHeight);
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
    this.renderer.setSize(w, h);
  }

  public dispose(): void {
    this.isDisposed = true;
    cancelAnimationFrame(this.frameId);
    clearTimeout(this.frameId);
    this.resizeObserver.disconnect();

    const dom = this.renderer.domElement;
    dom.removeEventListener('pointerdown', this.onPointerDown);
    window.removeEventListener('pointermove', this.onPointerMove);
    window.removeEventListener('pointerup', this.onPointerUp);
    window.removeEventListener('pointercancel', this.onPointerUp);
    dom.removeEventListener('wheel', this.onWheel);
    dom.removeEventListener('webglcontextlost', this.onContextLost);
    dom.removeEventListener('webglcontextrestored', this.onContextRestored);

    this.clearSignalsAndProps();
    this.pedestrians.forEach((p) => p.rig.dispose());
    this.pedestrians = [];

    this.asphaltTexSet?.dispose();
    this.sidewalkTexSet?.dispose();
    this.tactileTexSet?.dispose();
    this.tactileWarnTexSet?.dispose();
    this.curbTexSet?.dispose();
    this.grateTexSet?.dispose();
    this.markingsTex?.dispose();
    this.crosswalkTex?.dispose();
    this.signalLensTextures.dispose();
    this.barkTexSet.dispose();
    this.foliageDisposables.forEach((t) => t.dispose());
    this.foliageDisposables = [];
    this.foliageCardTex?.dispose();
    this.winterCardTex?.dispose();
    this.winterCardList.forEach((t) => t.dispose());
    this.winterCardList = [];
    this.treePitSoilTex?.dispose();
    this.treeDappledShadowTex?.dispose();
    this.planterCardTex?.dispose();
    this.housingMetalTexSet.dispose();
    this.galvanizedTexSet.dispose();
    this.streetLampOpticTexSet.dispose();
    this.guardrailTexSet?.dispose();
    this.concretePropTexSet.dispose();
    this.planterFrameTexSet?.dispose();
    this.soilTex?.dispose();
    this.externalTex?.dispose();
    this.glowTex.dispose();
    this.cubicleFrontTex.dispose();
    this.rubberTrackTex.dispose();
    this.rutTrackTex.dispose();

    this.envRT?.dispose();
    this.pmremGenerator?.dispose();
    this.renderer.dispose();
    if (dom.parentNode) dom.parentNode.removeChild(dom);
  }
}
