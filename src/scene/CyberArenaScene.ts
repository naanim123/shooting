import * as THREE from 'three';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';
import { AppMode, TOTAL_CUPS, VersusPhase, VersusPlayer } from '../types';

interface CupVisual {
  index: number;
  slotGroup: THREE.Group;
  cupPivot: THREE.Group;
  hitMesh: THREE.Mesh;
  padRing: THREE.Mesh<THREE.RingGeometry, THREE.MeshBasicMaterial>;
  knocked: boolean;
  fallProgress: number;
  fallVelocity: number;
  fallYaw: number;
  targetPos: THREE.Vector3;
}

interface Shockwave {
  mesh: THREE.Mesh<THREE.RingGeometry, THREE.MeshBasicMaterial>;
  active: boolean;
  age: number;
  duration: number;
}

interface SparkParticle {
  active: boolean;
  age: number;
  life: number;
  floorY: number;
  pos: THREE.Vector3;
  vel: THREE.Vector3;
}

export interface CyberArenaCallbacks {
  onCupClicked: (cupIndex: number) => void;
  onWebGLContextChanged?: (lost: boolean) => void;
}

const CUP_HEIGHT = 0.4;
const CUP_BOTTOM_RADIUS = 0.11;
const CUP_TOP_RADIUS = 0.154;

const CUPS_PER_SHELF = 10;
const SHELF_SPACING_X = 0.37;
const SHELF_WIDTH = 3.92;
const SHELF_DEPTH = 0.56;
const SHELF_THICKNESS = 0.05;

// 1층(bottom), 2층(middle), 3층(top) — slightly stepped-back for clear front visibility
const SHELF_TIERS = [
  { y: 0.14, z: 0.30, accentColor: 0x3b82f6 },
  { y: 0.76, z: 0.0, accentColor: 0x8b5cf6 },
  { y: 1.38, z: -0.30, accentColor: 0xec4899 },
];

// Pre-allocated math helpers (Zero GC in tick loop)
const _raycaster = new THREE.Raycaster();
const _pointer = new THREE.Vector2();
const _colorBlueViolet = new THREE.Color(0x6366f1);
const _colorPink = new THREE.Color(0xec4899);
const _colorHover = new THREE.Color(0x38bdf8);
const _colorLocked = new THREE.Color(0x475569);
const _colorGold = new THREE.Color(0xfbbf24);
const _colorP1 = new THREE.Color(0x38bdf8);
const _colorP2 = new THREE.Color(0xf472b6);
const _colorMiss = new THREE.Color(0xf43f5e);

function detectSoftwareWebGL(): boolean {
  try {
    const canvas = document.createElement('canvas');
    const gl = canvas.getContext('webgl2');
    if (!gl) return true;
    const ext = gl.getExtension('WEBGL_debug_renderer_info');
    const param = ext ? ext.UNMASKED_RENDERER_WEBGL : gl.RENDERER;
    const gpu = String(gl.getParameter(param));
    gl.getExtension('WEBGL_lose_context')?.loseContext();
    return /SwiftShader|llvmpipe|softpipe|Software|Basic Render/i.test(gpu);
  } catch {
    return true;
  }
}

function createCyberFloorTexture(maxAnisotropy: number): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 512;
  canvas.height = 512;
  const ctx = canvas.getContext('2d')!;

  ctx.fillStyle = '#060714';
  ctx.fillRect(0, 0, 512, 512);

  ctx.strokeStyle = 'rgba(139, 92, 246, 0.12)';
  ctx.lineWidth = 1;
  for (let i = 0; i <= 512; i += 32) {
    ctx.beginPath();
    ctx.moveTo(i, 0);
    ctx.lineTo(i, 512);
    ctx.stroke();

    ctx.beginPath();
    ctx.moveTo(0, i);
    ctx.lineTo(512, i);
    ctx.stroke();
  }

  ctx.strokeStyle = 'rgba(59, 130, 246, 0.3)';
  ctx.lineWidth = 2;
  for (let i = 0; i <= 512; i += 128) {
    ctx.beginPath();
    ctx.moveTo(i, 0);
    ctx.lineTo(i, 512);
    ctx.stroke();

    ctx.beginPath();
    ctx.moveTo(0, i);
    ctx.lineTo(512, i);
    ctx.stroke();
  }

  ctx.fillStyle = 'rgba(236, 72, 153, 0.55)';
  for (let x = 0; x <= 512; x += 128) {
    for (let y = 0; y <= 512; y += 128) {
      ctx.fillRect(x - 2, y - 2, 4, 4);
    }
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(16, 16);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = maxAnisotropy;
  return tex;
}

function createCupSleeveTexture(
  cupNumber: number,
  maxAnisotropy: number,
): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 256;
  canvas.height = 128;
  const ctx = canvas.getContext('2d')!;

  const grad = ctx.createLinearGradient(0, 0, 0, 128);
  grad.addColorStop(0, '#eef2ff');
  grad.addColorStop(0.45, '#f8fafc');
  grad.addColorStop(1, '#c7d2fe');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, 256, 128);

  ctx.fillStyle = '#0b0e21';
  ctx.fillRect(0, 32, 256, 60);

  const topTrim = ctx.createLinearGradient(0, 0, 256, 0);
  topTrim.addColorStop(0, '#8b5cf6');
  topTrim.addColorStop(0.5, '#3b82f6');
  topTrim.addColorStop(1, '#ec4899');
  ctx.fillStyle = topTrim;
  ctx.fillRect(0, 32, 256, 5);

  const bottomTrim = ctx.createLinearGradient(0, 0, 256, 0);
  bottomTrim.addColorStop(0, '#ec4899');
  bottomTrim.addColorStop(0.5, '#8b5cf6');
  bottomTrim.addColorStop(1, '#3b82f6');
  ctx.fillStyle = bottomTrim;
  ctx.fillRect(0, 87, 256, 5);

  ctx.fillStyle = '#f8fafc';
  ctx.font = '700 32px "JetBrains Mono", monospace';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  const label = String(cupNumber).padStart(2, '0');
  ctx.fillText(label, 128, 63);
  ctx.fillText(label, 0, 63);
  ctx.fillText(label, 256, 63);

  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = THREE.RepeatWrapping;
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = maxAnisotropy;
  return tex;
}

export class CyberArenaScene {
  private container: HTMLElement;
  private callbacks: CyberArenaCallbacks;
  private isSoftwareGl: boolean;
  private renderer: THREE.WebGLRenderer;
  private scene: THREE.Scene;
  private camera: THREE.PerspectiveCamera;
  private envTexture: THREE.Texture;

  private cups: CupVisual[] = [];
  private hitMeshes: THREE.Mesh[] = [];
  private hoveredCupIndex = -1;
  private interactionLocked = false;

  private mode: AppMode = 'solo';
  private versusPhase: VersusPhase = 'idle';
  private versusTargetIndex: number | null = null;
  private versusRoundWinner: VersusPlayer | null = null;
  private versusMissSet = new Set<number>();
  private missFlashTimers = new Float32Array(TOTAL_CUPS);
  private targetBeaconGroup!: THREE.Group;
  private targetHaloMesh!: THREE.Mesh<THREE.TorusGeometry, THREE.MeshBasicMaterial>;
  private targetBeamMesh!: THREE.Mesh<THREE.CylinderGeometry, THREE.MeshBasicMaterial>;
  private targetBaseRing!: THREE.Mesh<THREE.RingGeometry, THREE.MeshBasicMaterial>;

  private scannerBars: THREE.Mesh[] = [];
  private impactLight!: THREE.PointLight;
  private impactLightIntensity = 0;

  private shockwaves: Shockwave[] = [];
  private sparks: SparkParticle[] = [];
  private sparkGeometry!: THREE.BufferGeometry;
  private sparkPositions!: Float32Array;
  private sparkPoints!: THREE.Points;

  private sharedGeometries: THREE.BufferGeometry[] = [];
  private sharedMaterials: THREE.Material[] = [];
  private ownedTextures: THREE.Texture[] = [];

  private frameId = 0;
  private lastTime = performance.now();
  private disposed = false;
  private resizeObserver: ResizeObserver;
  private camTargetPos = new THREE.Vector3(0, 1.32, 3.6);
  private camTargetLook = new THREE.Vector3(0, 0.94, 0);
  private camCurrentLook = new THREE.Vector3(0, 0.94, 0);
  private cameraShake = 0;

  constructor(container: HTMLElement, callbacks: CyberArenaCallbacks) {
    this.container = container;
    this.callbacks = callbacks;
    this.isSoftwareGl = detectSoftwareWebGL();

    this.renderer = new THREE.WebGLRenderer({
      antialias: !this.isSoftwareGl,
      powerPreference: 'high-performance',
    });
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.18;
    this.renderer.setPixelRatio(
      this.isSoftwareGl ? 1 : Math.min(window.devicePixelRatio || 1, 2),
    );
    this.renderer.shadowMap.enabled = !this.isSoftwareGl;
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    this.renderer.domElement.className = 'block w-full h-full outline-none';
    this.container.appendChild(this.renderer.domElement);

    this.scene = new THREE.Scene();
    this.scene.background = new THREE.Color(0x060714);
    this.scene.fog = new THREE.FogExp2(0x060714, 0.042);

    const width = Math.max(1, container.clientWidth);
    const height = Math.max(1, container.clientHeight);
    this.camera = new THREE.PerspectiveCamera(38, width / height, 0.1, 80);
    this.camera.position.copy(this.camTargetPos);
    this.camera.lookAt(this.camCurrentLook);

    const pmrem = new THREE.PMREMGenerator(this.renderer);
    this.envTexture = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
    this.scene.environment = this.envTexture;
    pmrem.dispose();

    this.setupLighting();
    this.setupFloorAndShelfRack();
    this.setupCups();
    this.setupTargetBeacon();
    this.setupVfxPools();
    this.bindEvents();
    this.updateCameraFraming(width, height, true);

    if (!this.isSoftwareGl) {
      this.renderer.compile(this.scene, this.camera);
    }

    this.resizeObserver = new ResizeObserver(() => {
      this.handleResize();
    });
    this.resizeObserver.observe(this.container);

    this.startLoop();
  }

  private setupLighting(): void {
    const hemi = new THREE.HemisphereLight(0xc7d2fe, 0x090b1d, 1.1);
    this.scene.add(hemi);

    const keyLight = new THREE.DirectionalLight(0xfff5f7, 2.2);
    keyLight.position.set(3.8, 7.5, 6.5);
    if (!this.isSoftwareGl) {
      keyLight.castShadow = true;
      keyLight.shadow.mapSize.set(1024, 1024);
      keyLight.shadow.camera.near = 1;
      keyLight.shadow.camera.far = 22;
      keyLight.shadow.camera.left = -4.5;
      keyLight.shadow.camera.right = 4.5;
      keyLight.shadow.camera.top = 4;
      keyLight.shadow.camera.bottom = -2;
      keyLight.shadow.bias = -0.0005;
      keyLight.shadow.normalBias = 0.02;
    }
    this.scene.add(keyLight);

    const purpleRim = new THREE.PointLight(0x8b5cf6, 5.5, 16, 1.4);
    purpleRim.position.set(-4.2, 2.5, 2.5);
    this.scene.add(purpleRim);

    const blueRim = new THREE.PointLight(0x3b82f6, 5.0, 16, 1.4);
    blueRim.position.set(0, 3.2, -2.5);
    this.scene.add(blueRim);

    const pinkRim = new THREE.PointLight(0xec4899, 5.5, 16, 1.4);
    pinkRim.position.set(4.2, 2.5, 2.5);
    this.scene.add(pinkRim);

    this.impactLight = new THREE.PointLight(0xec4899, 0, 6, 1.8);
    this.impactLight.position.set(0, 1.2, 1.2);
    this.scene.add(this.impactLight);
  }

  private setupFloorAndShelfRack(): void {
    const maxAniso = this.renderer.capabilities.getMaxAnisotropy();

    // Clean dark reflective cyber grid floor (no background buildings)
    const floorTex = createCyberFloorTexture(maxAniso);
    this.ownedTextures.push(floorTex);
    const floorGeo = new THREE.PlaneGeometry(60, 60);
    const floorMat = new THREE.MeshPhysicalMaterial({
      map: floorTex,
      roughness: 0.28,
      metalness: 0.45,
      clearcoat: 0.85,
      clearcoatRoughness: 0.14,
    });
    this.sharedGeometries.push(floorGeo);
    this.sharedMaterials.push(floorMat);

    const floorMesh = new THREE.Mesh(floorGeo, floorMat);
    floorMesh.rotation.x = -Math.PI / 2;
    floorMesh.position.y = 0;
    floorMesh.receiveShadow = !this.isSoftwareGl;
    this.scene.add(floorMesh);

    // 3-Tier Display Shelf Rack (선반 구조)
    const rackGroup = new THREE.Group();
    this.scene.add(rackGroup);

    const shelfGeo = new THREE.BoxGeometry(SHELF_WIDTH, SHELF_THICKNESS, SHELF_DEPTH);
    const shelfMat = new THREE.MeshPhysicalMaterial({
      color: 0x0b0e21,
      roughness: 0.2,
      metalness: 0.82,
      clearcoat: 0.9,
      clearcoatRoughness: 0.12,
    });
    const shelfEdgesGeo = new THREE.EdgesGeometry(shelfGeo);
    const scanGeo = new THREE.PlaneGeometry(0.14, SHELF_DEPTH * 0.92);
    const stripGeo = new THREE.BoxGeometry(SHELF_WIDTH - 0.08, 0.016, 0.018);

    this.sharedGeometries.push(shelfGeo, shelfEdgesGeo, scanGeo, stripGeo);
    this.sharedMaterials.push(shelfMat);

    for (const tier of SHELF_TIERS) {
      const shelfMesh = new THREE.Mesh(shelfGeo, shelfMat);
      shelfMesh.position.set(0, tier.y - SHELF_THICKNESS * 0.5, tier.z);
      shelfMesh.receiveShadow = !this.isSoftwareGl;
      shelfMesh.castShadow = !this.isSoftwareGl;
      rackGroup.add(shelfMesh);

      const edgeMat = new THREE.LineBasicMaterial({
        color: tier.accentColor,
        transparent: true,
        opacity: 0.9,
      });
      this.sharedMaterials.push(edgeMat);
      const edgeLines = new THREE.LineSegments(shelfEdgesGeo, edgeMat);
      shelfMesh.add(edgeLines);

      // Front glowing neon lip rail
      const stripMat = new THREE.MeshBasicMaterial({
        color: tier.accentColor,
      });
      this.sharedMaterials.push(stripMat);
      const stripMesh = new THREE.Mesh(stripGeo, stripMat);
      stripMesh.position.set(0, 0, SHELF_DEPTH * 0.5 + 0.008);
      shelfMesh.add(stripMesh);

      // Subtle sweeping holographic scanner line on each shelf
      const scanMat = new THREE.MeshBasicMaterial({
        color: tier.accentColor,
        transparent: true,
        opacity: 0.25,
        side: THREE.DoubleSide,
        depthWrite: false,
        polygonOffset: true,
        polygonOffsetFactor: -1,
        polygonOffsetUnits: -1,
      });
      this.sharedMaterials.push(scanMat);
      const scanMesh = new THREE.Mesh(scanGeo, scanMat);
      scanMesh.rotation.x = -Math.PI / 2;
      scanMesh.position.set(0, tier.y + 0.003, tier.z);
      this.scene.add(scanMesh);
      this.scannerBars.push(scanMesh);
    }

    // Side structural rack pillars connecting the 3 tiers cleanly
    const pillarMat = new THREE.MeshStandardMaterial({
      color: 0x111536,
      roughness: 0.3,
      metalness: 0.85,
    });
    const pillarGeo = new THREE.BoxGeometry(0.075, 1.55, 0.075);
    const braceGeo = new THREE.BoxGeometry(0.06, 0.055, 1.18);
    this.sharedMaterials.push(pillarMat);
    this.sharedGeometries.push(pillarGeo, braceGeo);

    const sideX = SHELF_WIDTH * 0.5 - 0.04;
    for (const sign of [-1, 1]) {
      // Rear tall pillar
      const rearPillar = new THREE.Mesh(pillarGeo, pillarMat);
      rearPillar.position.set(sign * sideX, 0.78, -0.30);
      rackGroup.add(rearPillar);

      // Mid pillar
      const midPillar = new THREE.Mesh(pillarGeo, pillarMat);
      midPillar.scale.set(1, 0.62, 1);
      midPillar.position.set(sign * sideX, 0.48, 0.0);
      rackGroup.add(midPillar);

      // Base side runner connecting front-to-back along the floor
      const baseRunner = new THREE.Mesh(braceGeo, pillarMat);
      baseRunner.position.set(sign * sideX, 0.028, 0.0);
      rackGroup.add(baseRunner);
    }
  }

  private setupCups(): void {
    const maxAniso = this.renderer.capabilities.getMaxAnisotropy();

    const lathePoints = [
      new THREE.Vector2(0.0, 0.015),
      new THREE.Vector2(CUP_BOTTOM_RADIUS * 0.92, 0.015),
      new THREE.Vector2(CUP_BOTTOM_RADIUS, 0.0),
      new THREE.Vector2(CUP_TOP_RADIUS, CUP_HEIGHT - 0.01),
      new THREE.Vector2(CUP_TOP_RADIUS * 0.94, CUP_HEIGHT - 0.01),
      new THREE.Vector2(CUP_BOTTOM_RADIUS * 0.88, 0.025),
      new THREE.Vector2(0.0, 0.025),
    ];
    const bodyGeo = new THREE.LatheGeometry(lathePoints, 28);
    const bodyMat = new THREE.MeshStandardMaterial({
      color: 0xf8fafc,
      roughness: 0.62,
      metalness: 0.05,
    });
    this.sharedGeometries.push(bodyGeo);
    this.sharedMaterials.push(bodyMat);

    const rimGeo = new THREE.TorusGeometry(CUP_TOP_RADIUS, 0.012, 10, 28);
    const rimMat = new THREE.MeshPhysicalMaterial({
      color: 0xffffff,
      roughness: 0.18,
      metalness: 0.1,
      clearcoat: 0.9,
      clearcoatRoughness: 0.1,
    });
    this.sharedGeometries.push(rimGeo);
    this.sharedMaterials.push(rimMat);

    const footGeo = new THREE.TorusGeometry(CUP_BOTTOM_RADIUS * 0.98, 0.008, 8, 24);
    const footMat = new THREE.MeshStandardMaterial({
      color: 0x1e1b4b,
      roughness: 0.3,
      metalness: 0.78,
    });
    this.sharedGeometries.push(footGeo);
    this.sharedMaterials.push(footMat);

    const sleeveGeo = new THREE.CylinderGeometry(
      THREE.MathUtils.lerp(CUP_BOTTOM_RADIUS, CUP_TOP_RADIUS, 0.74) + 0.002,
      THREE.MathUtils.lerp(CUP_BOTTOM_RADIUS, CUP_TOP_RADIUS, 0.26) + 0.002,
      CUP_HEIGHT * 0.46,
      28,
      1,
      true,
    );
    this.sharedGeometries.push(sleeveGeo);

    const hitGeo = new THREE.CylinderGeometry(
      CUP_TOP_RADIUS * 1.25,
      CUP_BOTTOM_RADIUS * 1.25,
      CUP_HEIGHT * 1.12,
      12,
    );
    const hitMat = new THREE.MeshBasicMaterial({
      transparent: true,
      opacity: 0,
      depthWrite: false,
    });
    this.sharedGeometries.push(hitGeo);
    this.sharedMaterials.push(hitMat);

    const padGeo = new THREE.RingGeometry(0.105, 0.15, 28);
    this.sharedGeometries.push(padGeo);

    const rowSpanX = (CUPS_PER_SHELF - 1) * SHELF_SPACING_X;

    for (let i = 0; i < TOTAL_CUPS; i++) {
      // 0..9 -> 1층 (index 0), 10..19 -> 2층 (index 1), 20..29 -> 3층 (index 2)
      const tierIdx = Math.floor(i / CUPS_PER_SHELF);
      const colIdx = i % CUPS_PER_SHELF;
      const tier = SHELF_TIERS[tierIdx];
      const posX = -rowSpanX * 0.5 + colIdx * SHELF_SPACING_X;

      const slotGroup = new THREE.Group();
      slotGroup.position.set(posX, tier.y, tier.z);
      this.scene.add(slotGroup);

      const padMat = new THREE.MeshBasicMaterial({
        color: _colorBlueViolet,
        transparent: true,
        opacity: 0.9,
        side: THREE.DoubleSide,
        depthWrite: false,
        polygonOffset: true,
        polygonOffsetFactor: -1,
        polygonOffsetUnits: -1,
      });
      this.sharedMaterials.push(padMat);
      const padRing = new THREE.Mesh(padGeo, padMat);
      padRing.rotation.x = -Math.PI / 2;
      padRing.position.y = 0.003;
      slotGroup.add(padRing);

      const cupPivot = new THREE.Group();
      slotGroup.add(cupPivot);

      const bodyMesh = new THREE.Mesh(bodyGeo, bodyMat);
      bodyMesh.castShadow = !this.isSoftwareGl;
      bodyMesh.receiveShadow = !this.isSoftwareGl;
      cupPivot.add(bodyMesh);

      const rimMesh = new THREE.Mesh(rimGeo, rimMat);
      rimMesh.rotation.x = Math.PI / 2;
      rimMesh.position.y = CUP_HEIGHT - 0.01;
      cupPivot.add(rimMesh);

      const footMesh = new THREE.Mesh(footGeo, footMat);
      footMesh.rotation.x = Math.PI / 2;
      footMesh.position.y = 0.008;
      cupPivot.add(footMesh);

      const sleeveTex = createCupSleeveTexture(i + 1, maxAniso);
      this.ownedTextures.push(sleeveTex);
      const sleeveMat = new THREE.MeshStandardMaterial({
        map: sleeveTex,
        roughness: 0.45,
        metalness: 0.18,
      });
      this.sharedMaterials.push(sleeveMat);
      const sleeveMesh = new THREE.Mesh(sleeveGeo, sleeveMat);
      sleeveMesh.position.y = CUP_HEIGHT * 0.5;
      sleeveMesh.rotation.y = -Math.PI / 2;
      cupPivot.add(sleeveMesh);

      const hitMesh = new THREE.Mesh(hitGeo, hitMat);
      hitMesh.position.y = CUP_HEIGHT * 0.52;
      hitMesh.userData.cupIndex = i;
      slotGroup.add(hitMesh);
      this.hitMeshes.push(hitMesh);

      const yawPattern = ((i % 5) - 2) * 0.18;

      this.cups.push({
        index: i,
        slotGroup,
        cupPivot,
        hitMesh,
        padRing,
        knocked: false,
        fallProgress: 0,
        fallVelocity: 0,
        fallYaw: yawPattern,
        targetPos: new THREE.Vector3(posX, tier.y, tier.z),
      });
    }
  }

  private setupTargetBeacon(): void {
    this.targetBeaconGroup = new THREE.Group();
    this.targetBeaconGroup.visible = false;
    this.scene.add(this.targetBeaconGroup);

    const haloGeo = new THREE.TorusGeometry(0.18, 0.015, 10, 32);
    const haloMat = new THREE.MeshBasicMaterial({
      color: 0xfbbf24,
      transparent: true,
      opacity: 0.95,
    });
    this.sharedGeometries.push(haloGeo);
    this.sharedMaterials.push(haloMat);
    this.targetHaloMesh = new THREE.Mesh(haloGeo, haloMat);
    this.targetHaloMesh.rotation.x = Math.PI / 2;
    this.targetHaloMesh.position.y = CUP_HEIGHT + 0.14;
    this.targetBeaconGroup.add(this.targetHaloMesh);

    const beamGeo = new THREE.CylinderGeometry(0.145, 0.145, 0.72, 24, 1, true);
    const beamMat = new THREE.MeshBasicMaterial({
      color: 0xfbbf24,
      transparent: true,
      opacity: 0.16,
      side: THREE.DoubleSide,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    });
    this.sharedGeometries.push(beamGeo);
    this.sharedMaterials.push(beamMat);
    this.targetBeamMesh = new THREE.Mesh(beamGeo, beamMat);
    this.targetBeamMesh.position.y = CUP_HEIGHT * 0.86;
    this.targetBeaconGroup.add(this.targetBeamMesh);

    const baseGeo = new THREE.RingGeometry(0.155, 0.21, 32);
    const baseMat = new THREE.MeshBasicMaterial({
      color: 0xfbbf24,
      transparent: true,
      opacity: 0.92,
      side: THREE.DoubleSide,
      depthWrite: false,
      polygonOffset: true,
      polygonOffsetFactor: -2,
      polygonOffsetUnits: -2,
    });
    this.sharedGeometries.push(baseGeo);
    this.sharedMaterials.push(baseMat);
    this.targetBaseRing = new THREE.Mesh(baseGeo, baseMat);
    this.targetBaseRing.rotation.x = -Math.PI / 2;
    this.targetBaseRing.position.y = 0.008;
    this.targetBeaconGroup.add(this.targetBaseRing);
  }

  private setupVfxPools(): void {
    const waveGeo = new THREE.RingGeometry(0.13, 0.21, 32);
    this.sharedGeometries.push(waveGeo);

    for (let i = 0; i < 12; i++) {
      const waveMat = new THREE.MeshBasicMaterial({
        color: 0xec4899,
        transparent: true,
        opacity: 0,
        side: THREE.DoubleSide,
        depthWrite: false,
      });
      this.sharedMaterials.push(waveMat);
      const mesh = new THREE.Mesh(waveGeo, waveMat);
      mesh.rotation.x = -Math.PI / 2;
      mesh.visible = false;
      this.scene.add(mesh);
      this.shockwaves.push({
        mesh,
        active: false,
        age: 0,
        duration: 0.55,
      });
    }

    const maxSparks = 90;
    this.sparkPositions = new Float32Array(maxSparks * 3);
    for (let i = 0; i < maxSparks; i++) {
      this.sparks.push({
        active: false,
        age: 0,
        life: 0.5,
        floorY: 0.16,
        pos: new THREE.Vector3(0, -10, 0),
        vel: new THREE.Vector3(),
      });
      this.sparkPositions[i * 3 + 1] = -10;
    }

    this.sparkGeometry = new THREE.BufferGeometry();
    this.sparkGeometry.setAttribute(
      'position',
      new THREE.BufferAttribute(this.sparkPositions, 3),
    );
    const sparkMat = new THREE.PointsMaterial({
      color: 0xa855f7,
      size: 0.08,
      transparent: true,
      opacity: 0.92,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    });
    this.sharedGeometries.push(this.sparkGeometry);
    this.sharedMaterials.push(sparkMat);
    this.sparkPoints = new THREE.Points(this.sparkGeometry, sparkMat);
    this.sparkPoints.frustumCulled = false;
    this.scene.add(this.sparkPoints);
  }

  private spawnShockwave(x: number, y: number, z: number, colorHex: number): void {
    const wave = this.shockwaves.find((w) => !w.active) ?? this.shockwaves[0];
    wave.active = true;
    wave.age = 0;
    wave.mesh.visible = true;
    wave.mesh.position.set(x, y + 0.005, z);
    wave.mesh.scale.setScalar(1);
    wave.mesh.material.color.setHex(colorHex);
    wave.mesh.material.opacity = 0.92;
  }

  private spawnSparks(x: number, y: number, z: number, count = 12): void {
    let spawned = 0;
    for (let i = 0; i < this.sparks.length && spawned < count; i++) {
      const sp = this.sparks[i];
      if (!sp.active) {
        sp.active = true;
        sp.age = 0;
        sp.life = 0.35 + Math.random() * 0.25;
        sp.floorY = y;
        sp.pos.set(x, y + 0.14, z);
        const angle = Math.random() * Math.PI * 2;
        const speed = 0.9 + Math.random() * 1.4;
        sp.vel.set(
          Math.cos(angle) * speed,
          1.1 + Math.random() * 1.3,
          Math.sin(angle) * speed,
        );
        spawned++;
      }
    }
  }

  syncCupStates(cupStates: boolean[], triggerIndex = -1): void {
    if (this.mode !== 'solo') return;
    for (let i = 0; i < TOTAL_CUPS; i++) {
      const cup = this.cups[i];
      const nextKnocked = Boolean(cupStates[i]);
      if (cup.knocked !== nextKnocked) {
        cup.knocked = nextKnocked;
        if (i === triggerIndex || triggerIndex === -1) {
          const pos = cup.slotGroup.position;
          if (nextKnocked) {
            cup.fallVelocity = 5.4;
            if (triggerIndex !== -1) {
              this.spawnShockwave(pos.x, pos.y, pos.z, 0xec4899);
              this.spawnSparks(pos.x, pos.y, pos.z, 12);
              (this.sparkPoints.material as THREE.PointsMaterial).color.setHex(0xa855f7);
              this.impactLight.color.setHex(0xec4899);
              this.impactLight.position.set(pos.x, pos.y + 0.65, pos.z + 0.7);
              this.impactLightIntensity = 6.5;
              this.cameraShake = 0.032;
            }
          } else {
            cup.fallVelocity = -3.8;
            if (triggerIndex !== -1) {
              this.spawnShockwave(pos.x, pos.y, pos.z, 0x3b82f6);
            }
          }
        }
      }
    }
  }

  syncVersusState(
    mode: AppMode,
    phase: VersusPhase,
    targetCupIndex: number | null,
    roundMisses: number[],
    roundWinner: VersusPlayer | null,
    soloCupStates: boolean[],
  ): void {
    const modeChanged = this.mode !== mode;
    this.mode = mode;

    if (mode === 'solo') {
      this.targetBeaconGroup.visible = false;
      this.versusTargetIndex = null;
      this.versusRoundWinner = null;
      this.versusMissSet.clear();
      this.missFlashTimers.fill(0);
      if (modeChanged) {
        for (let i = 0; i < TOTAL_CUPS; i++) {
          this.cups[i].knocked = Boolean(soloCupStates[i]);
        }
      }
      return;
    }

    this.versusPhase = phase;
    this.versusTargetIndex = targetCupIndex;
    this.versusRoundWinner = roundWinner;
    this.versusMissSet.clear();
    for (const idx of roundMisses) {
      this.versusMissSet.add(idx);
    }

    const shouldKnockTarget =
      phase === 'awaitingWinner' || phase === 'roundEnd' || phase === 'matchEnd';

    for (let i = 0; i < TOTAL_CUPS; i++) {
      const cup = this.cups[i];
      const nextKnocked = shouldKnockTarget && targetCupIndex === i;
      if (cup.knocked !== nextKnocked) {
        cup.knocked = nextKnocked;
        cup.fallVelocity = nextKnocked ? 5.6 : -4.2;
      }
    }

    if (targetCupIndex !== null && targetCupIndex >= 0 && targetCupIndex < TOTAL_CUPS) {
      const targetPos = this.cups[targetCupIndex].targetPos;
      this.targetBeaconGroup.visible = true;
      this.targetBeaconGroup.position.copy(targetPos);

      const colorHex =
        phase === 'roundEnd' || phase === 'matchEnd'
          ? roundWinner === 1
            ? 0x38bdf8
            : 0xf472b6
          : 0xfbbf24;
      this.targetHaloMesh.material.color.setHex(colorHex);
      this.targetBeamMesh.material.color.setHex(colorHex);
      this.targetBaseRing.material.color.setHex(colorHex);
    } else {
      this.targetBeaconGroup.visible = false;
    }
  }

  triggerVersusScoreFX(cupIndex: number, player: VersusPlayer | 'hit'): void {
    if (cupIndex < 0 || cupIndex >= TOTAL_CUPS) return;
    const pos = this.cups[cupIndex].targetPos;
    const colorHex = player === 1 ? 0x38bdf8 : player === 2 ? 0xf472b6 : 0xfbbf24;
    this.spawnShockwave(pos.x, pos.y, pos.z, colorHex);
    this.spawnSparks(pos.x, pos.y, pos.z, player === 'hit' ? 12 : 20);
    (this.sparkPoints.material as THREE.PointsMaterial).color.setHex(colorHex);
    this.impactLight.color.setHex(colorHex);
    this.impactLight.position.set(pos.x, pos.y + 0.65, pos.z + 0.7);
    this.impactLightIntensity = player === 'hit' ? 6.0 : 8.5;
    this.cameraShake = player === 'hit' ? 0.025 : 0.048;
  }

  triggerVersusMissFX(cupIndex: number): void {
    if (cupIndex < 0 || cupIndex >= TOTAL_CUPS) return;
    this.missFlashTimers[cupIndex] = 0.65;
    const cup = this.cups[cupIndex];
    cup.fallVelocity = 2.6;
    const pos = cup.targetPos;
    this.spawnShockwave(pos.x, pos.y, pos.z, 0xf43f5e);
    this.impactLight.color.setHex(0xf43f5e);
    this.impactLight.position.set(pos.x, pos.y + 0.55, pos.z + 0.65);
    this.impactLightIntensity = 4.5;
    this.cameraShake = 0.024;
  }

  setInteractionLocked(locked: boolean): void {
    this.interactionLocked = locked;
    if (locked && this.hoveredCupIndex !== -1) {
      this.hoveredCupIndex = -1;
    }
    this.renderer.domElement.style.cursor = locked ? 'not-allowed' : 'default';
  }

  private updateCameraFraming(
    width: number,
    height: number,
    immediate = false,
  ): void {
    const aspect = width / Math.max(1, height);
    const vFovRad = THREE.MathUtils.degToRad(this.camera.fov);
    const halfV = Math.tan(vFovRad * 0.5);
    const halfH = halfV * Math.max(0.6, aspect);

    // Frame the 3.92m x 1.75m 3-tier shelf close up so every paper cup is sharp and clickable
    const distByWidth = 2.08 / halfH;
    const distByHeight = 0.98 / halfV;
    const dist = Math.max(3.35, distByWidth, distByHeight);

    this.camTargetPos.set(0, 1.32, dist);
    this.camTargetLook.set(0, 0.94, 0);

    if (immediate) {
      this.camera.position.copy(this.camTargetPos);
      this.camCurrentLook.copy(this.camTargetLook);
      this.camera.lookAt(this.camCurrentLook);
    }
  }

  private handleResize(): void {
    if (this.disposed) return;
    const width = Math.max(1, this.container.clientWidth);
    const height = Math.max(1, this.container.clientHeight);
    this.camera.aspect = width / height;
    this.camera.updateProjectionMatrix();
    this.renderer.setSize(width, height, false);
    this.updateCameraFraming(width, height, false);
  }

  private updatePointer(clientX: number, clientY: number): boolean {
    const rect = this.renderer.domElement.getBoundingClientRect();
    if (rect.width <= 0 || rect.height <= 0) return false;
    _pointer.x = ((clientX - rect.left) / rect.width) * 2 - 1;
    _pointer.y = -((clientY - rect.top) / rect.height) * 2 + 1;
    return true;
  }

  private handlePointerMove = (e: PointerEvent): void => {
    if (this.interactionLocked) return;
    if (!this.updatePointer(e.clientX, e.clientY)) return;
    _raycaster.setFromCamera(_pointer, this.camera);
    const hits = _raycaster.intersectObjects(this.hitMeshes, false);
    const nextIdx =
      hits.length > 0 && typeof hits[0].object.userData.cupIndex === 'number'
        ? (hits[0].object.userData.cupIndex as number)
        : -1;
    this.hoveredCupIndex = nextIdx;
    this.renderer.domElement.style.cursor = nextIdx !== -1 ? 'pointer' : 'default';
  };

  private handlePointerLeave = (): void => {
    this.hoveredCupIndex = -1;
    if (!this.interactionLocked) {
      this.renderer.domElement.style.cursor = 'default';
    }
  };

  private handleClick = (e: MouseEvent): void => {
    if (this.interactionLocked) return;
    if (!this.updatePointer(e.clientX, e.clientY)) return;
    _raycaster.setFromCamera(_pointer, this.camera);
    const hits = _raycaster.intersectObjects(this.hitMeshes, false);
    if (hits.length > 0 && typeof hits[0].object.userData.cupIndex === 'number') {
      const idx = hits[0].object.userData.cupIndex as number;
      this.callbacks.onCupClicked(idx);
    }
  };

  private handleContextLost = (e: Event): void => {
    e.preventDefault();
    this.callbacks.onWebGLContextChanged?.(true);
  };

  private handleContextRestored = (): void => {
    this.callbacks.onWebGLContextChanged?.(false);
  };

  private bindEvents(): void {
    const dom = this.renderer.domElement;
    dom.addEventListener('pointermove', this.handlePointerMove);
    dom.addEventListener('pointerleave', this.handlePointerLeave);
    dom.addEventListener('click', this.handleClick);
    dom.addEventListener('webglcontextlost', this.handleContextLost);
    dom.addEventListener('webglcontextrestored', this.handleContextRestored);
    this.handleResize();
  }

  private stepSimulation(dt: number, elapsed: number): void {
    const dampFactor = 1 - Math.exp(-10 * dt);

    this.camera.position.lerp(this.camTargetPos, dampFactor);
    this.camCurrentLook.lerp(this.camTargetLook, dampFactor);
    if (this.cameraShake > 0.001) {
      this.camera.position.x += (Math.random() - 0.5) * this.cameraShake;
      this.camera.position.y += (Math.random() - 0.5) * this.cameraShake;
      this.cameraShake = THREE.MathUtils.damp(this.cameraShake, 0, 14, dt);
    }
    this.camera.lookAt(this.camCurrentLook);

    const halfShelf = SHELF_WIDTH * 0.46;
    this.scannerBars.forEach((bar, idx) => {
      bar.position.x = Math.sin(elapsed * 0.95 + idx * 0.8) * halfShelf;
    });

    if (this.impactLightIntensity > 0.01) {
      this.impactLightIntensity = THREE.MathUtils.damp(
        this.impactLightIntensity,
        0,
        10,
        dt,
      );
      this.impactLight.intensity = this.impactLightIntensity;
    }

    if (this.targetBeaconGroup.visible) {
      const pulse = 1 + Math.sin(elapsed * 7.5) * 0.1;
      this.targetHaloMesh.position.y = CUP_HEIGHT + 0.15 + Math.sin(elapsed * 5.0) * 0.045;
      this.targetHaloMesh.scale.setScalar(pulse);
      this.targetBaseRing.scale.setScalar(1 + Math.sin(elapsed * 6.5) * 0.08);
      this.targetBeamMesh.material.opacity =
        this.versusPhase === 'active'
          ? 0.14 + Math.sin(elapsed * 6.0) * 0.06
          : 0.2;
    }

    for (let i = 0; i < TOTAL_CUPS; i++) {
      const cup = this.cups[i];
      cup.slotGroup.position.lerp(cup.targetPos, dampFactor);

      if (this.missFlashTimers[i] > 0) {
        this.missFlashTimers[i] = Math.max(0, this.missFlashTimers[i] - dt);
      }

      const target = cup.knocked ? 1 : 0;
      const stiffness = cup.knocked ? 62 : 48;
      const damping = cup.knocked ? 9.5 : 10.5;
      const force = (target - cup.fallProgress) * stiffness;
      cup.fallVelocity += force * dt;
      cup.fallVelocity *= Math.exp(-damping * dt);
      cup.fallProgress = THREE.MathUtils.clamp(
        cup.fallProgress + cup.fallVelocity * dt,
        -0.08,
        1.12,
      );

      const clampedP = Math.max(0, cup.fallProgress);
      const missShake =
        this.missFlashTimers[i] > 0 ? Math.sin(elapsed * 55 + i) * 0.14 * this.missFlashTimers[i] : 0;
      cup.cupPivot.rotation.set(
        clampedP * (Math.PI * 0.47),
        cup.fallYaw * clampedP,
        clampedP * 0.14 * (i % 2 === 0 ? 1 : -1) + missShake,
      );
      cup.cupPivot.position.set(
        0,
        clampedP * (CUP_BOTTOM_RADIUS * 1.15),
        clampedP * 0.06,
      );

      const padMat = cup.padRing.material;
      if (this.mode === 'versus') {
        if (this.versusTargetIndex === i) {
          const targetCol =
            this.versusPhase === 'roundEnd' || this.versusPhase === 'matchEnd'
              ? this.versusRoundWinner === 1
                ? _colorP1
                : _colorP2
              : _colorGold;
          padMat.color.lerp(targetCol, dampFactor * 1.4);
          padMat.opacity = 1.0;
          cup.padRing.scale.setScalar(
            THREE.MathUtils.damp(cup.padRing.scale.x, 1.24, 14, dt),
          );
        } else if (this.missFlashTimers[i] > 0 || this.versusMissSet.has(i)) {
          padMat.color.lerp(_colorMiss, dampFactor * 1.5);
          padMat.opacity = this.missFlashTimers[i] > 0 ? 1.0 : 0.7;
          cup.padRing.scale.setScalar(
            THREE.MathUtils.damp(cup.padRing.scale.x, 1.06, 12, dt),
          );
        } else if (!this.interactionLocked && this.hoveredCupIndex === i) {
          padMat.color.lerp(_colorHover, dampFactor);
          padMat.opacity = 0.95;
          cup.padRing.scale.setScalar(
            THREE.MathUtils.damp(cup.padRing.scale.x, 1.12, 12, dt),
          );
        } else {
          padMat.color.lerp(_colorBlueViolet, dampFactor);
          padMat.opacity = this.versusPhase === 'active' ? 0.55 : 0.75;
          cup.padRing.scale.setScalar(
            THREE.MathUtils.damp(cup.padRing.scale.x, 0.98, 12, dt),
          );
        }
      } else if (this.interactionLocked) {
        padMat.color.lerp(_colorLocked, dampFactor);
        padMat.opacity = 0.4;
      } else if (this.hoveredCupIndex === i) {
        padMat.color.lerp(_colorHover, dampFactor);
        padMat.opacity = 1.0;
        cup.padRing.scale.setScalar(
          THREE.MathUtils.damp(cup.padRing.scale.x, 1.18, 12, dt),
        );
      } else if (cup.knocked) {
        padMat.color.lerp(_colorPink, dampFactor);
        padMat.opacity = 0.8;
        cup.padRing.scale.setScalar(
          THREE.MathUtils.damp(cup.padRing.scale.x, 0.92, 12, dt),
        );
      } else {
        padMat.color.lerp(_colorBlueViolet, dampFactor);
        padMat.opacity = 0.88;
        cup.padRing.scale.setScalar(
          THREE.MathUtils.damp(cup.padRing.scale.x, 1.0, 12, dt),
        );
      }
    }

    for (const wave of this.shockwaves) {
      if (!wave.active) continue;
      wave.age += dt;
      const t = wave.age / wave.duration;
      if (t >= 1) {
        wave.active = false;
        wave.mesh.visible = false;
        continue;
      }
      const easeOut = 1 - Math.pow(1 - t, 3);
      wave.mesh.scale.setScalar(1 + easeOut * 3.2);
      wave.mesh.material.opacity = (1 - t) * 0.88;
    }

    let sparksDirty = false;
    for (let i = 0; i < this.sparks.length; i++) {
      const sp = this.sparks[i];
      if (!sp.active) continue;
      sparksDirty = true;
      sp.age += dt;
      if (sp.age >= sp.life) {
        sp.active = false;
        this.sparkPositions[i * 3 + 1] = -10;
        continue;
      }
      sp.vel.y -= 6.5 * dt;
      sp.pos.addScaledVector(sp.vel, dt);
      if (sp.pos.y < sp.floorY) {
        sp.pos.y = sp.floorY;
        sp.vel.y *= -0.35;
      }
      this.sparkPositions[i * 3] = sp.pos.x;
      this.sparkPositions[i * 3 + 1] = sp.pos.y;
      this.sparkPositions[i * 3 + 2] = sp.pos.z;
    }
    if (sparksDirty) {
      this.sparkGeometry.attributes.position.needsUpdate = true;
    }
  }

  private afterDraw(cb: () => void): void {
    const gl = this.renderer.getContext() as WebGL2RenderingContext;
    if (typeof gl.fenceSync === 'function') {
      const sync = gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0);
      gl.flush();
      const poll = () => {
        if (this.disposed) {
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
    } else {
      this.frameId = window.setTimeout(cb, 80);
    }
  }

  private startLoop(): void {
    const startMs = performance.now();
    const tick = () => {
      if (this.disposed) return;
      const now = performance.now();
      const dt = Math.min(0.05, Math.max(0.001, (now - this.lastTime) / 1000));
      this.lastTime = now;
      const elapsed = (now - startMs) / 1000;

      this.stepSimulation(dt, elapsed);
      this.renderer.render(this.scene, this.camera);

      if (this.isSoftwareGl) {
        this.afterDraw(tick);
      } else {
        this.frameId = requestAnimationFrame(tick);
      }
    };

    if (this.isSoftwareGl) {
      this.afterDraw(tick);
    } else {
      this.frameId = requestAnimationFrame(tick);
    }
  }

  dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    cancelAnimationFrame(this.frameId);
    clearTimeout(this.frameId);
    this.resizeObserver.disconnect();

    const dom = this.renderer.domElement;
    dom.removeEventListener('pointermove', this.handlePointerMove);
    dom.removeEventListener('pointerleave', this.handlePointerLeave);
    dom.removeEventListener('click', this.handleClick);
    dom.removeEventListener('webglcontextlost', this.handleContextLost);
    dom.removeEventListener('webglcontextrestored', this.handleContextRestored);

    this.envTexture.dispose();
    this.sharedGeometries.forEach((g) => g.dispose());
    this.sharedMaterials.forEach((m) => m.dispose());
    this.ownedTextures.forEach((t) => t.dispose());
    this.renderer.dispose();
    if (dom.parentElement === this.container) {
      this.container.removeChild(dom);
    }
  }
}
