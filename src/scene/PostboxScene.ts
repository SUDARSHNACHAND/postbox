import * as THREE from "three";
import { OrbitControls } from "three/addons/controls/OrbitControls.js";
import { RoomEnvironment } from "three/addons/environments/RoomEnvironment.js";
import RAPIER from "@dimforge/rapier3d-compat";
import type { AppPhase, DrawTool, PublicEnvelope, StampSpec } from "../types";
import { buildTransparentPostbox, POSTBOX_DIMS, type PostboxRig } from "./buildPostbox";
import { buildCrayonHolder, buildLuxuryPen, buildVinylEraser, buildWaxCrayon } from "./buildPen";
import {
  buildDeskPaperStack,
  buildFoldableLetterRig,
  createFoldedLetterPacketMesh,
  PACKET_DIMS,
  WRITING_PAPER,
  type FoldableLetterRig,
} from "./buildPaperAndFold";
import {
  createContactShadowTexture,
  createFoldedPacketTexture,
  createPlasterBackdropTexture,
  createWoodTextures,
  drawRuledPaper,
  PAPER_H,
  PAPER_W,
} from "./textures";
import { loadStampAssetAsync } from "../stamps/stamps";
import { sfx } from "../audio/sfx";

export interface PostboxSceneOptions {
  container: HTMLElement;
  mode: "public" | "admin";
  onPaperClick?: () => void;
  onLockedClick?: () => void;
  onSelectLetter?: (letterId: string) => void;
  onPhaseAnimDone?: (phase: AppPhase) => void;
  onOverflowChange?: (overflow: boolean) => void;
  onBoxDoorChanged?: (open: boolean) => void;
  onDrawingChange?: (pageIdx: number, hasDrawing: boolean) => void;
}

interface DynamicLetterEntry {
  envelope: PublicEnvelope;
  mesh: THREE.Mesh;
  body: RAPIER.RigidBody;
  collider: RAPIER.Collider;
  prevPos: THREE.Vector3;
  prevQuat: THREE.Quaternion;
  currPos: THREE.Vector3;
  currQuat: THREE.Quaternion;
  didThud: boolean;
  dispose: () => void;
}

interface CameraGoal {
  pos: THREE.Vector3;
  target: THREE.Vector3;
  active: boolean;
}

const STEP = 1 / 60;

function easeOutCubic(t: number): number {
  return 1 - Math.pow(1 - t, 3);
}
function easeInOutCubic(t: number): number {
  return t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2;
}
function easeOutBackSoft(t: number): number {
  const c1 = 0.85;
  const c3 = c1 + 1;
  return 1 + c3 * Math.pow(t - 1, 3) + c1 * Math.pow(t - 1, 2);
}

export class PostboxScene {
  private container: HTMLElement;
  private mode: "public" | "admin";
  private opts: PostboxSceneOptions;

  private renderer!: THREE.WebGLRenderer;
  private scene!: THREE.Scene;
  private camera!: THREE.PerspectiveCamera;
  private controls!: OrbitControls;
  private timer!: THREE.Timer;
  private pmremTex: THREE.WebGLRenderTarget | null = null;

  private postbox!: PostboxRig;
  private boxOrigin = new THREE.Vector3(1.22, 0, -0.08);
  private deskPaperOrigin = new THREE.Vector3(-1.18, 0.08, 0.28);

  // Writing / folding / drawing / pen & crayon rig
  private paperCanvas: HTMLCanvasElement;
  private paperTexture: THREE.CanvasTexture;
  private blankRuledCanvas: HTMLCanvasElement;
  private blankRuledTex: THREE.CanvasTexture;
  private paperStack!: THREE.Group;
  private foldableRig!: FoldableLetterRig;
  private penGroup!: THREE.Group;
  private crayonRig!: { group: THREE.Group; setColor: (hex: string) => void };
  private eraserGroup!: THREE.Group;
  private penRestPos = new THREE.Vector3(-0.22, 0.095, 0.78);
  private penTargetPos = new THREE.Vector3(-1.18, 0.14, 0.28);
  private penWritingLift = 0;
  private penScratchPhase = 0;
  private penLastKeyAt = 0;
  private penActiveWriting = false;
  private paperDirty = false;
  private paperDirtyCaret = false;
  private lastCursorV = 0.22;
  private keyboardInsetPx = 0;

  // Direct 3D UV freehand drawing state (per page!)
  private drawTool: DrawTool = "type";
  private drawColor = "#c42d1e";
  private brushSize = 7;
  private isDrawingNow = false;
  private lastDrawPx: { x: number; y: number } | null = null;
  private drawingCanvases = new Map<number, HTMLCanvasElement>();
  private drawingDirty = new Set<number>();
  private undoStacks = new Map<number, ImageData[]>();
  private currentPageIdx = 0;
  private currentPageText = "";
  private currentPageTotal = 1;
  private currentInkColor = "#1a2847";
  private currentPaperTint = "#fbf8f1";
  private drawHitPlane!: THREE.Mesh;

  // Warm ambient tea-light + dust motes
  private dustPoints!: THREE.Points;
  private candleLight!: THREE.PointLight;
  private candleFlame!: THREE.Mesh;

  // Rapier physics
  private world!: RAPIER.World;
  private doorColliderBody: RAPIER.RigidBody | null = null;
  private letterEntries: DynamicLetterEntry[] = [];
  private letterById = new Map<string, DynamicLetterEntry>();
  private physicsAccumulator = 0;

  private camGoal: CameraGoal = {
    pos: new THREE.Vector3(),
    target: new THREE.Vector3(),
    active: false,
  };

  private currentPhase: AppPhase = "idle";
  private publicUnlockAllowed = false;

  private foldState = {
    animating: false,
    direction: 1 as 1 | -1,
    elapsed: 0,
    duration: 1.55,
    bottomP: 0,
    topP: 0,
    folded: false,
  };

  private stampAnim = {
    active: false,
    elapsed: 0,
    duration: 0.52,
    startPos: new THREE.Vector3(),
    endPos: new THREE.Vector3(),
    stamp: null as StampSpec | null,
    uploadedImg: undefined as HTMLImageElement | undefined,
    paperTint: "#fbf8f1",
  };

  private postingAnim: {
    active: boolean;
    elapsed: number;
    duration: number;
    packet: THREE.Mesh | null;
    disposePacket: (() => void) | null;
    envelope: PublicEnvelope | null;
    droppedIntoPhysics: boolean;
    startPos: THREE.Vector3;
    arcApex: THREE.Vector3;
    slotFront: THREE.Vector3;
    slotInside: THREE.Vector3;
  } = {
    active: false,
    elapsed: 0,
    duration: 2.05,
    packet: null,
    disposePacket: null,
    envelope: null,
    droppedIntoPhysics: false,
    startPos: new THREE.Vector3(),
    arcApex: new THREE.Vector3(),
    slotFront: new THREE.Vector3(),
    slotInside: new THREE.Vector3(),
  };

  // Flap spring animation (hinged mail slot)
  private flapAngle = 0;
  private flapVel = 0;
  private flapTarget = 0;

  private lockRattleTime = 0;
  private boxOpenTarget = false;
  private doorAnimProgress = 0;
  private selectedHighlightId: string | null = null;

  private raycaster = new THREE.Raycaster();
  private pointer = new THREE.Vector2();
  private pointerDownXY = { x: 0, y: 0 };

  private ready = false;
  private disposed = false;
  private woodTex!: ReturnType<typeof createWoodTextures>;
  private backdropTex!: THREE.CanvasTexture;
  private shadowTex!: THREE.CanvasTexture;
  private onResizeBound: () => void;

  constructor(opts: PostboxSceneOptions) {
    this.opts = opts;
    this.container = opts.container;
    this.mode = opts.mode;

    if (this.mode === "admin") {
      this.boxOrigin.set(0, 0, 0);
    }

    this.paperCanvas = document.createElement("canvas");
    drawRuledPaper(this.paperCanvas, "", { showCursorCaret: false });
    this.paperTexture = new THREE.CanvasTexture(this.paperCanvas);
    this.paperTexture.colorSpace = THREE.SRGBColorSpace;
    this.paperTexture.anisotropy = 8;

    this.blankRuledCanvas = document.createElement("canvas");
    drawRuledPaper(this.blankRuledCanvas, "", { showCursorCaret: false });
    this.blankRuledTex = new THREE.CanvasTexture(this.blankRuledCanvas);
    this.blankRuledTex.colorSpace = THREE.SRGBColorSpace;
    this.blankRuledTex.anisotropy = 4;

    this.onResizeBound = () => this.handleResize();
  }

  public async init(initialEnvelopes: PublicEnvelope[]) {
    await RAPIER.init();
    if (this.disposed) return;

    this.initRendererAndScene();
    this.initLightingAndEnvironment();
    this.initDeskAndBackdrop();
    this.initPostboxAndPhysics();
    if (this.mode === "public") {
      this.initWritingStation();
    }
    this.initAmbientAtmosphere();
    this.initInteraction();

    // Seed ONLY the actual letters in the box (0 = crystal-clear empty glass jar!)
    await this.seedInitialLetters(initialEnvelopes);
    if (this.disposed) return;

    this.goToHeroView(true);

    this.ready = true;
    this.timer = new THREE.Timer();
    this.timer.connect(document);

    window.addEventListener("resize", this.onResizeBound);
    this.renderer.setAnimationLoop(() => this.tick());
  }

  public setPublicUnlockAllowed(allowed: boolean) {
    this.publicUnlockAllowed = allowed;
  }

  private canOpenBox(): boolean {
    return this.mode === "admin" || this.publicUnlockAllowed;
  }

  private initRendererAndScene() {
    const w = this.container.clientWidth || window.innerWidth;
    const h = this.container.clientHeight || window.innerHeight;

    const isMobile = (this.container.clientWidth || window.innerWidth) < 768;
    this.renderer = new THREE.WebGLRenderer({ antialias: !isMobile || window.devicePixelRatio < 2, powerPreference: "high-performance" });
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio, isMobile ? 1.5 : 2));
    this.renderer.setSize(w, h);
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.05;
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFShadowMap;
    this.renderer.domElement.style.touchAction = "none";
    this.container.appendChild(this.renderer.domElement);

    this.scene = new THREE.Scene();
    this.scene.background = new THREE.Color(0xeae0cf);
    this.scene.fog = new THREE.Fog(0xeae0cf, 12, 26);

    this.camera = new THREE.PerspectiveCamera(36, w / h, 0.1, 60);
    this.camera.position.set(0.4, 2.55, 6.2);

    this.controls = new OrbitControls(this.camera, this.renderer.domElement);
    this.controls.enableDamping = true;
    this.controls.dampingFactor = 0.065;
    this.controls.minDistance = 1.9;
    this.controls.maxDistance = 13.5;
    this.controls.maxPolarAngle = Math.PI * 0.485;
    this.controls.minPolarAngle = 0.1;
    this.controls.addEventListener("start", () => {
      this.camGoal.active = false;
    });
  }

  private initLightingAndEnvironment() {
    const pmrem = new THREE.PMREMGenerator(this.renderer);
    this.pmremTex = pmrem.fromScene(new RoomEnvironment(), 0.035);
    this.scene.environment = this.pmremTex.texture;
    this.scene.environmentIntensity = 0.88;
    pmrem.dispose();

    const keyLight = new THREE.DirectionalLight(0xfff5e4, 2.45);
    keyLight.position.set(4.5, 6.8, 5.2);
    keyLight.castShadow = true;
    const shadowSize = (this.container.clientWidth || window.innerWidth) < 768 ? 1024 : 2048;
    keyLight.shadow.mapSize.set(shadowSize, shadowSize);
    keyLight.shadow.camera.near = 1;
    keyLight.shadow.camera.far = 20;
    keyLight.shadow.camera.left = -4.8;
    keyLight.shadow.camera.right = 4.8;
    keyLight.shadow.camera.top = 4.8;
    keyLight.shadow.camera.bottom = -2.8;
    keyLight.shadow.normalBias = 0.025;
    keyLight.shadow.bias = -0.0002;
    keyLight.shadow.radius = 3;
    this.scene.add(keyLight);

    const rimLight = new THREE.DirectionalLight(0xcde2ff, 1.0);
    rimLight.position.set(-4.5, 4.2, -3.8);
    this.scene.add(rimLight);

    const hemi = new THREE.HemisphereLight(0xfff8eb, 0x7c5c43, 0.65);
    this.scene.add(hemi);
  }

  private initDeskAndBackdrop() {
    this.woodTex = createWoodTextures();
    this.backdropTex = createPlasterBackdropTexture();
    this.shadowTex = createContactShadowTexture();

    const deskMat = new THREE.MeshStandardMaterial({
      map: this.woodTex.map,
      roughnessMap: this.woodTex.roughnessMap,
      bumpMap: this.woodTex.bumpMap,
      bumpScale: 0.016,
      roughness: 0.76,
      metalness: 0.04,
    });
    const desk = new THREE.Mesh(new THREE.BoxGeometry(10.5, 0.28, 5.8), deskMat);
    desk.position.set(0, -0.14, 0.35);
    desk.receiveShadow = true;
    desk.castShadow = true;
    this.scene.add(desk);

    const molding = new THREE.Mesh(
      new THREE.BoxGeometry(10.52, 0.045, 0.04),
      new THREE.MeshStandardMaterial({ color: 0xb58939, roughness: 0.32, metalness: 0.88 }),
    );
    molding.position.set(0, -0.015, 3.25);
    this.scene.add(molding);

    const wall = new THREE.Mesh(
      new THREE.PlaneGeometry(16.5, 11),
      new THREE.MeshStandardMaterial({ map: this.backdropTex, roughness: 0.94, metalness: 0.0 }),
    );
    wall.position.set(0, 3.6, -3.15);
    wall.receiveShadow = true;
    this.scene.add(wall);

    const boxShadow = new THREE.Mesh(
      new THREE.PlaneGeometry(2.65, 2.65),
      new THREE.MeshBasicMaterial({ map: this.shadowTex, transparent: true, opacity: 0.62, depthWrite: false }),
    );
    boxShadow.rotation.x = -Math.PI / 2;
    boxShadow.position.set(this.boxOrigin.x, 0.002, this.boxOrigin.z);
    this.scene.add(boxShadow);

    // Subtle warm festive brass tea-light candle holder in far corner
    const candleGroup = new THREE.Group();
    candleGroup.position.set(this.mode === "admin" ? 1.85 : 2.65, 0, -0.95);
    const holder = new THREE.Mesh(
      new THREE.CylinderGeometry(0.14, 0.12, 0.12, 20),
      new THREE.MeshStandardMaterial({ color: 0xc9963a, roughness: 0.3, metalness: 0.9 }),
    );
    holder.position.y = 0.06;
    holder.castShadow = true;
    candleGroup.add(holder);

    const wax = new THREE.Mesh(
      new THREE.CylinderGeometry(0.115, 0.115, 0.11, 20),
      new THREE.MeshStandardMaterial({ color: 0xf9ebd0, roughness: 0.8 }),
    );
    wax.position.y = 0.085;
    candleGroup.add(wax);

    this.candleFlame = new THREE.Mesh(
      new THREE.ConeGeometry(0.032, 0.095, 10),
      new THREE.MeshBasicMaterial({ color: 0xffd275 }),
    );
    this.candleFlame.position.y = 0.185;
    candleGroup.add(this.candleFlame);

    this.candleLight = new THREE.PointLight(0xffb55c, 2.2, 5.5, 2);
    this.candleLight.position.set(0, 0.32, 0);
    candleGroup.add(this.candleLight);
    this.scene.add(candleGroup);
  }

  private initPostboxAndPhysics() {
    this.postbox = buildTransparentPostbox();
    this.postbox.root.position.copy(this.boxOrigin);
    this.scene.add(this.postbox.root);

    this.world = new RAPIER.World({ x: 0, y: -9.81, z: 0 });

    const bx = this.boxOrigin.x;
    const bz = this.boxOrigin.z;
    const Ri = POSTBOX_DIMS.innerRadius;
    const baseTop = POSTBOX_DIMS.baseTopY;

    this.world.createCollider(
      RAPIER.ColliderDesc.cylinder(0.06, Ri + 0.04)
        .setTranslation(bx, baseTop - 0.055, bz)
        .setFriction(0.85)
        .setRestitution(0.08),
    );

    const wallCount = 16;
    const wallHeight = 2.45;
    const wallHalfH = wallHeight / 2;
    const wallCenterY = baseTop + wallHalfH;
    const segHalfW = (2 * Math.PI * Ri) / wallCount / 2 + 0.04;
    for (let i = 0; i < wallCount; i++) {
      const ang = (i / wallCount) * Math.PI * 2;
      const wx = bx + Math.sin(ang) * (Ri + 0.02);
      const wz = bz + Math.cos(ang) * (Ri + 0.02);
      const quat = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), ang);

      const isFrontDoor = Math.cos(ang) > 0.85;
      if (isFrontDoor) {
        const upperH = 1.55;
        this.world.createCollider(
          RAPIER.ColliderDesc.cuboid(segHalfW, upperH / 2, 0.04)
            .setTranslation(wx, POSTBOX_DIMS.doorBottomY + POSTBOX_DIMS.doorHeight + upperH / 2, wz)
            .setRotation({ x: quat.x, y: quat.y, z: quat.z, w: quat.w })
            .setFriction(0.35)
            .setRestitution(0.1),
        );
      } else {
        this.world.createCollider(
          RAPIER.ColliderDesc.cuboid(segHalfW, wallHalfH, 0.04)
            .setTranslation(wx, wallCenterY, wz)
            .setRotation({ x: quat.x, y: quat.y, z: quat.z, w: quat.w })
            .setFriction(0.35)
            .setRestitution(0.1),
        );
      }
    }

    const doorBody = this.world.createRigidBody(
      RAPIER.RigidBodyDesc.kinematicPositionBased().setTranslation(bx, 0.62, bz + Ri + 0.02),
    );
    this.world.createCollider(
      RAPIER.ColliderDesc.cuboid(0.46, 0.39, 0.04).setFriction(0.4).setRestitution(0.1),
      doorBody,
    );
    this.doorColliderBody = doorBody;

    this.world.createCollider(
      RAPIER.ColliderDesc.cuboid(5.5, 0.1, 3.2).setTranslation(0, -0.1, 0.35).setFriction(0.8),
    );
    this.world.createCollider(
      RAPIER.ColliderDesc.cylinder(0.05, Ri + 0.05).setTranslation(bx, POSTBOX_DIMS.glassTopY, bz),
    );
  }

  private initWritingStation() {
    const stackShadow = new THREE.Mesh(
      new THREE.PlaneGeometry(2.15, 2.55),
      new THREE.MeshBasicMaterial({ map: this.shadowTex, transparent: true, opacity: 0.42, depthWrite: false }),
    );
    stackShadow.rotation.x = -Math.PI / 2;
    stackShadow.position.set(this.deskPaperOrigin.x, 0.002, this.deskPaperOrigin.z);
    this.scene.add(stackShadow);

    this.paperStack = buildDeskPaperStack(this.blankRuledTex);
    this.paperStack.position.set(this.deskPaperOrigin.x, 0, this.deskPaperOrigin.z);
    this.scene.add(this.paperStack);

    this.foldableRig = buildFoldableLetterRig(this.paperTexture);
    this.foldableRig.root.position.set(this.deskPaperOrigin.x, 0.078, this.deskPaperOrigin.z);
    this.scene.add(this.foldableRig.root);

    // Exact UV hit plane sitting flush over the active flat sheet for silky-smooth pen & crayon drawing!
    this.drawHitPlane = new THREE.Mesh(
      new THREE.PlaneGeometry(WRITING_PAPER.width, WRITING_PAPER.height),
      new THREE.MeshBasicMaterial({ visible: false, side: THREE.DoubleSide }),
    );
    this.drawHitPlane.rotation.x = -Math.PI / 2;
    this.drawHitPlane.position.set(this.deskPaperOrigin.x, 0.088, this.deskPaperOrigin.z);
    this.drawHitPlane.name = "draw-uv-plane";
    this.scene.add(this.drawHitPlane);

    // Brass pen rest beside paper stack
    const restBase = new THREE.Mesh(
      new THREE.BoxGeometry(0.16, 0.04, 0.48),
      new THREE.MeshStandardMaterial({ color: 0xc29542, roughness: 0.32, metalness: 0.88 }),
    );
    restBase.position.set(-0.22, 0.02, 0.24);
    restBase.castShadow = true;
    restBase.receiveShadow = true;
    this.scene.add(restBase);

    // Vintage brass cup holding colorful wax crayons right behind inkwell!
    const crayonHolder = buildCrayonHolder();
    crayonHolder.position.set(-0.24, 0, -0.78);
    this.scene.add(crayonHolder);

    // Ink bottle (spaced cleanly behind pen cap!)
    const inkBottle = new THREE.Group();
    inkBottle.position.set(-0.24, 0, -0.52);
    const glassBottle = new THREE.Mesh(
      new THREE.CylinderGeometry(0.13, 0.15, 0.22, 16),
      new THREE.MeshPhysicalMaterial({
        color: 0x162238,
        roughness: 0.08,
        transmission: 0.55,
        ior: 1.5,
        thickness: 0.12,
        clearcoat: 1.0,
      }),
    );
    glassBottle.position.y = 0.11;
    glassBottle.castShadow = true;
    inkBottle.add(glassBottle);
    const bottleNeck = new THREE.Mesh(
      new THREE.CylinderGeometry(0.075, 0.08, 0.085, 20),
      new THREE.MeshStandardMaterial({ color: 0x1b1c20, roughness: 0.38, metalness: 0.3 }),
    );
    bottleNeck.position.y = 0.25;
    inkBottle.add(bottleNeck);
    this.scene.add(inkBottle);

    // Active luxury black-and-gold fountain pen
    this.penGroup = buildLuxuryPen();
    this.penGroup.scale.setScalar(0.84);
    this.penGroup.position.copy(this.penRestPos);
    this.penGroup.rotation.set(-Math.PI / 2, 0, -0.05);
    this.scene.add(this.penGroup);

    // Active 3D Wax Crayon (swaps in visually when user chooses Crayon mode!)
    this.crayonRig = buildWaxCrayon(this.drawColor);
    this.crayonRig.group.scale.setScalar(0.95);
    this.crayonRig.group.visible = false;
    this.scene.add(this.crayonRig.group);

    // Active 3D Vinyl Eraser (swaps in visually when user chooses Eraser mode!)
    this.eraserGroup = buildVinylEraser();
    this.eraserGroup.visible = false;
    this.scene.add(this.eraserGroup);

    // Paper click proxy (for entering Writing View)
    const hitPaper = new THREE.Mesh(
      new THREE.BoxGeometry(WRITING_PAPER.width + 0.16, 0.22, WRITING_PAPER.height + 0.16),
      new THREE.MeshBasicMaterial({ visible: false }),
    );
    hitPaper.position.set(this.deskPaperOrigin.x, 0.1, this.deskPaperOrigin.z);
    hitPaper.name = "hit-paper-stack";
    this.scene.add(hitPaper);
  }

  private initAmbientAtmosphere() {
    const count = 110;
    const positions = new Float32Array(count * 3);
    for (let i = 0; i < count; i++) {
      positions[i * 3] = (Math.random() - 0.5) * 6.8;
      positions[i * 3 + 1] = 0.35 + Math.random() * 4.0;
      positions[i * 3 + 2] = (Math.random() - 0.5) * 3.4;
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute("position", new THREE.BufferAttribute(positions, 3));
    const mat = new THREE.PointsMaterial({
      color: 0xffeec2,
      size: 0.028,
      transparent: true,
      opacity: 0.45,
      depthWrite: false,
    });
    this.dustPoints = new THREE.Points(geo, mat);
    this.scene.add(this.dustPoints);
  }

  // ---- Drawing Layer Management ----
  private ensureDrawingCanvas(pageIdx: number): HTMLCanvasElement {
    let dc = this.drawingCanvases.get(pageIdx);
    if (!dc) {
      dc = document.createElement("canvas");
      dc.width = PAPER_W;
      dc.height = PAPER_H;
      this.drawingCanvases.set(pageIdx, dc);
    }
    return dc;
  }

  private saveUndoSnapshot(pageIdx: number) {
    const dc = this.ensureDrawingCanvas(pageIdx);
    const ctx = dc.getContext("2d")!;
    const snap = ctx.getImageData(0, 0, PAPER_W, PAPER_H);
    const stack = this.undoStacks.get(pageIdx) || [];
    stack.push(snap);
    if (stack.length > 18) stack.shift();
    this.undoStacks.set(pageIdx, stack);
  }

  public setDrawTool(tool: DrawTool) {
    this.drawTool = tool;
    if (this.controls) {
      // Disable orbiting ONLY while actively using pen/crayon/eraser on paper!
      this.controls.enabled = !(this.currentPhase === "writing" && tool !== "type");
    }
    if (this.mode === "public" && this.penGroup && this.crayonRig && this.eraserGroup) {
      const writing = this.currentPhase === "writing";
      const useCrayon = writing && tool === "crayon";
      const useEraser = writing && tool === "eraser";
      this.penGroup.visible = !useCrayon && !useEraser;
      this.crayonRig.group.visible = useCrayon;
      this.eraserGroup.visible = useEraser;
      if (useCrayon) this.crayonRig.setColor(this.drawColor);
    }
  }

  public setKeyboardInset(insetPx: number) {
    this.keyboardInsetPx = Math.max(0, insetPx);
    if (this.currentPhase === "writing") {
      this.goToWritingView();
    }
  }

  public setDrawColor(hex: string) {
    this.drawColor = hex;
    this.crayonRig?.setColor(hex);
  }

  public setBrushSize(size: number) {
    this.brushSize = Math.max(2, Math.min(34, size));
  }

  public undoDrawing(pageIdx: number) {
    const stack = this.undoStacks.get(pageIdx);
    if (!stack || stack.length === 0) return;
    const prev = stack.pop()!;
    const dc = this.ensureDrawingCanvas(pageIdx);
    dc.getContext("2d")!.putImageData(prev, 0, 0);
    this.redrawCurrentPaper(false);
    const hasArt = this.canvasHasPixels(dc);
    if (!hasArt) this.drawingDirty.delete(pageIdx);
    this.opts.onDrawingChange?.(pageIdx, hasArt);
  }

  public clearDrawing(pageIdx: number) {
    const dc = this.drawingCanvases.get(pageIdx);
    if (!dc) return;
    this.saveUndoSnapshot(pageIdx);
    dc.getContext("2d")!.clearRect(0, 0, PAPER_W, PAPER_H);
    this.drawingDirty.delete(pageIdx);
    this.redrawCurrentPaper(false);
    this.opts.onDrawingChange?.(pageIdx, false);
  }

  public resetAllDrawings() {
    this.drawingCanvases.clear();
    this.drawingDirty.clear();
    this.undoStacks.clear();
  }

  public removeDrawingPage(idx: number, totalAfter: number) {
    const nextCanvases = new Map<number, HTMLCanvasElement>();
    const nextDirty = new Set<number>();
    const nextUndo = new Map<number, ImageData[]>();
    for (let i = 0; i <= totalAfter; i++) {
      if (i === idx) continue;
      const target = i > idx ? i - 1 : i;
      const c = this.drawingCanvases.get(i);
      if (c) nextCanvases.set(target, c);
      if (this.drawingDirty.has(i)) nextDirty.add(target);
      const u = this.undoStacks.get(i);
      if (u) nextUndo.set(target, u);
    }
    this.drawingCanvases = nextCanvases;
    this.drawingDirty = nextDirty;
    this.undoStacks = nextUndo;
  }

  private canvasHasPixels(canvas: HTMLCanvasElement): boolean {
    const ctx = canvas.getContext("2d")!;
    const data = ctx.getImageData(0, 0, PAPER_W, PAPER_H).data;
    for (let i = 3; i < data.length; i += 40) {
      if (data[i] > 10) return true;
    }
    return false;
  }

  /** Exports compact PNG dataURL per page (512×660) so Vercel Postgres stays fast & lean! */
  public getDrawingDataUrls(pageCount: number): string[] {
    const out: string[] = [];
    const scaled = document.createElement("canvas");
    scaled.width = 512;
    scaled.height = 660;
    const sCtx = scaled.getContext("2d")!;
    for (let i = 0; i < pageCount; i++) {
      const dc = this.drawingCanvases.get(i);
      if (!dc || !this.drawingDirty.has(i)) {
        out.push("");
      } else {
        sCtx.clearRect(0, 0, 512, 660);
        sCtx.drawImage(dc, 0, 0, 512, 660);
        out.push(scaled.toDataURL("image/png"));
      }
    }
    return out;
  }

  private drawStrokeSegment(
    ctx: CanvasRenderingContext2D,
    from: { x: number; y: number },
    to: { x: number; y: number },
  ) {
    if (this.drawTool === "eraser") {
      ctx.save();
      ctx.globalCompositeOperation = "destination-out";
      ctx.globalAlpha = 1;
      ctx.lineCap = "round";
      ctx.lineJoin = "round";
      ctx.lineWidth = Math.max(18, this.brushSize * 3.8);
      ctx.beginPath();
      ctx.moveTo(from.x, from.y);
      ctx.lineTo(to.x, to.y);
      ctx.stroke();
      ctx.restore();
      return;
    }

    if (this.drawTool === "crayon") {
      const dx = to.x - from.x;
      const dy = to.y - from.y;
      const dist = Math.max(1, Math.hypot(dx, dy));
      const steps = Math.ceil(dist / 2.6);
      ctx.save();
      ctx.globalCompositeOperation = "source-over";
      ctx.fillStyle = this.drawColor;
      const r = this.brushSize * 1.15;
      for (let i = 0; i <= steps; i++) {
        const t = i / steps;
        const cx = from.x + dx * t;
        const cy = from.y + dy * t;
        for (let d = 0; d < 7; d++) {
          const ang = Math.random() * Math.PI * 2;
          const rad = Math.sqrt(Math.random()) * r;
          ctx.globalAlpha = 0.34 + Math.random() * 0.44;
          ctx.fillRect(cx + Math.cos(ang) * rad, cy + Math.sin(ang) * rad, 2.2 + Math.random() * 2, 1.8 + Math.random() * 2);
        }
      }
      ctx.restore();
      return;
    }

    // Smooth solid fountain pen ink stroke (never erases!)
    ctx.save();
    ctx.globalCompositeOperation = "source-over";
    ctx.globalAlpha = 1;
    ctx.strokeStyle = this.drawColor;
    ctx.lineWidth = Math.max(3, this.brushSize * 0.72);
    ctx.lineCap = "round";
    ctx.lineJoin = "round";
    ctx.beginPath();
    ctx.moveTo(from.x, from.y);
    ctx.lineTo(to.x, to.y);
    ctx.stroke();
    ctx.restore();
  }

  private raycastPaperUV(e: PointerEvent): { u: number; v: number; world: THREE.Vector3 } | null {
    const rect = this.renderer.domElement.getBoundingClientRect();
    this.pointer.set(
      ((e.clientX - rect.left) / rect.width) * 2 - 1,
      -((e.clientY - rect.top) / rect.height) * 2 + 1,
    );
    this.raycaster.setFromCamera(this.pointer, this.camera);
    const hits = this.raycaster.intersectObject(this.drawHitPlane, false);
    if (hits.length === 0 || !hits[0].uv) return null;
    // PlaneGeometry UV has v=1 at top, v=0 at bottom -> invert for canvas Y!
    return { u: hits[0].uv.x, v: 1 - hits[0].uv.y, world: hits[0].point };
  }

  private initInteraction() {
    const dom = this.renderer.domElement;

    dom.addEventListener("pointerdown", (e) => {
      sfx.unlock();
      this.pointerDownXY = { x: e.clientX, y: e.clientY };

      // Freehand Drawing Mode (mouse drag OR mobile touch!)
      if (this.mode === "public" && this.currentPhase === "writing" && this.drawTool !== "type") {
        const hit = this.raycastPaperUV(e);
        if (hit) {
          this.isDrawingNow = true;
          this.controls.enabled = false;
          dom.setPointerCapture?.(e.pointerId);
          this.saveUndoSnapshot(this.currentPageIdx);
          const dc = this.ensureDrawingCanvas(this.currentPageIdx);
          const ctx = dc.getContext("2d")!;
          const px = { x: hit.u * PAPER_W, y: hit.v * PAPER_H };
          this.drawStrokeSegment(ctx, px, { x: px.x + 0.5, y: px.y + 0.5 });
          this.lastDrawPx = px;
          this.drawingDirty.add(this.currentPageIdx);
          this.penTargetPos.copy(hit.world);
          this.penLastKeyAt = performance.now();
          this.penScratchPhase += 1.2;
          sfx.penScratch(this.drawTool === "crayon" ? 0.65 : this.drawTool === "eraser" ? 0.45 : 1.0);
          this.paperDirty = true;
          this.paperDirtyCaret = false;
          this.opts.onDrawingChange?.(this.currentPageIdx, this.drawTool !== "eraser" ? true : this.canvasHasPixels(dc));
        }
      }
    });

    dom.addEventListener("pointermove", (e) => {
      if (this.isDrawingNow && this.lastDrawPx) {
        const hit = this.raycastPaperUV(e);
        if (hit) {
          const dc = this.ensureDrawingCanvas(this.currentPageIdx);
          const ctx = dc.getContext("2d")!;
          const px = { x: hit.u * PAPER_W, y: hit.v * PAPER_H };
          this.drawStrokeSegment(ctx, this.lastDrawPx, px);
          this.lastDrawPx = px;
          this.penTargetPos.copy(hit.world);
          this.penLastKeyAt = performance.now();
          this.penScratchPhase += 0.6;
          if (Math.random() < 0.2) {
            sfx.penScratch(this.drawTool === "crayon" ? 0.58 + Math.random() * 0.14 : this.drawTool === "eraser" ? 0.45 : 0.92 + Math.random() * 0.18);
          }
          // Throttle GPU texture uploads cleanly to once per animation frame (zero mobile lag!)
          this.paperDirty = true;
          this.paperDirtyCaret = false;
        }
        return;
      }

      const rect = dom.getBoundingClientRect();
      this.pointer.set(
        ((e.clientX - rect.left) / rect.width) * 2 - 1,
        -((e.clientY - rect.top) / rect.height) * 2 + 1,
      );
      this.raycaster.setFromCamera(this.pointer, this.camera);

      let cursor = "grab";
      if (this.mode === "public" && this.currentPhase === "writing" && this.drawTool !== "type") {
        cursor = "crosshair";
      } else if (this.mode === "public" && (this.currentPhase === "idle" || this.currentPhase === "posted")) {
        const hitPaperProxy = this.scene.getObjectByName("hit-paper-stack");
        const pHit = hitPaperProxy ? this.raycaster.intersectObject(hitPaperProxy, false).length > 0 : false;
        const lHit = this.raycaster.intersectObjects([this.postbox.hitLockTarget, this.postbox.hitDoorTarget], false).length > 0;
        if (pHit || lHit) cursor = "pointer";
      } else if (this.mode === "admin" || this.publicUnlockAllowed) {
        const lHit = this.raycaster.intersectObjects([this.postbox.hitLockTarget], false).length > 0;
        const mHit = this.raycaster.intersectObjects(this.letterEntries.map((le) => le.mesh), false).length > 0;
        if (lHit || mHit) cursor = "pointer";
      }
      dom.style.cursor = cursor;
    });

    const endDraw = () => {
      if (this.isDrawingNow) {
        this.isDrawingNow = false;
        this.lastDrawPx = null;
        if (this.drawTool === "eraser") {
          const dc = this.drawingCanvases.get(this.currentPageIdx);
          const hasArt = dc ? this.canvasHasPixels(dc) : false;
          if (!hasArt) this.drawingDirty.delete(this.currentPageIdx);
          this.opts.onDrawingChange?.(this.currentPageIdx, hasArt);
        }
      }
    };
    dom.addEventListener("pointerup", (e) => {
      if (this.isDrawingNow) {
        endDraw();
        return;
      }

      const dx = e.clientX - this.pointerDownXY.x;
      const dy = e.clientY - this.pointerDownXY.y;
      if (dx * dx + dy * dy > 36) return;

      const rect = dom.getBoundingClientRect();
      this.pointer.set(
        ((e.clientX - rect.left) / rect.width) * 2 - 1,
        -((e.clientY - rect.top) / rect.height) * 2 + 1,
      );
      this.raycaster.setFromCamera(this.pointer, this.camera);

      // 1. Padlock / lower door click
      const lockHits = this.raycaster.intersectObjects(
        [this.postbox.hitLockTarget, this.postbox.hitDoorTarget],
        false,
      );
      if (
        lockHits.length > 0 &&
        this.currentPhase !== "writing" &&
        this.currentPhase !== "folding" &&
        this.currentPhase !== "stamping"
      ) {
        if (!this.canOpenBox()) {
          this.triggerLockRattle();
          this.opts.onLockedClick?.();
          return;
        }
        if (!this.boxOpenTarget) {
          this.setBoxOpen(true);
          return;
        }
      }

      // 2. Clicking a live letter inside the jar (Admin OR unlocked Jan 1 2027+!)
      if (this.canOpenBox() && this.letterEntries.length > 0) {
        const hits = this.raycaster.intersectObjects(
          this.letterEntries.map((le) => le.mesh),
          false,
        );
        if (hits.length > 0) {
          const hitMesh = hits[0].object as THREE.Mesh;
          const entry = this.letterEntries.find((le) => le.mesh === hitMesh);
          if (entry) {
            if (!this.boxOpenTarget) {
              this.setBoxOpen(true);
              this.opts.onLockedClick?.();
            } else {
              this.opts.onSelectLetter?.(entry.envelope.id);
            }
            return;
          }
        }
      }

      // 3. Public: click paper stack to write!
      if (this.mode === "public" && (this.currentPhase === "idle" || this.currentPhase === "posted")) {
        const paperHits = this.raycaster.intersectObject(this.foldableRig.root, true);
        const hitPaperProxy = this.scene.getObjectByName("hit-paper-stack");
        const proxyHits = hitPaperProxy ? this.raycaster.intersectObject(hitPaperProxy, false) : [];
        if (paperHits.length > 0 || proxyHits.length > 0) {
          this.opts.onPaperClick?.();
        }
      }
    });
    dom.addEventListener("pointercancel", endDraw);
  }

  // ---- Letters Inside the Transparent Glass Container ----
  private async seedInitialLetters(envelopes: PublicEnvelope[]) {
    for (let i = 0; i < envelopes.length; i++) {
      await this.spawnLetterBody(envelopes[i], false, i, envelopes.length);
    }
    if (envelopes.length > 0) {
      for (let step = 0; step < 120; step++) {
        this.world.step();
      }
      for (const entry of this.letterEntries) {
        entry.currPos.copy(entry.body.translation() as unknown as THREE.Vector3);
        entry.currQuat.copy(entry.body.rotation() as unknown as THREE.Quaternion);
        entry.prevPos.copy(entry.currPos);
        entry.prevQuat.copy(entry.currQuat);
        entry.mesh.position.copy(entry.currPos);
        entry.mesh.quaternion.copy(entry.currQuat);
      }
    }
  }

  public async replaceLetters(envelopes: PublicEnvelope[]) {
    if (!this.ready) return;
    for (const entry of [...this.letterEntries]) {
      this.scene.remove(entry.mesh);
      entry.dispose();
      this.world.removeRigidBody(entry.body);
    }
    this.letterEntries = [];
    this.letterById.clear();
    this.selectedHighlightId = null;
    await this.seedInitialLetters(envelopes);
  }

  private async spawnLetterBody(
    envelope: PublicEnvelope,
    dropFromChute: boolean,
    index = 0,
    total = 1,
  ): Promise<DynamicLetterEntry> {
    const uploadedImg = await loadStampAssetAsync(envelope.stamp);

    const { mesh, dispose } = createFoldedLetterPacketMesh(
      envelope.paperTint,
      envelope.stamp,
      envelope.pageCount,
      uploadedImg,
    );
    mesh.userData.letterId = envelope.id;

    const s1 = Math.sin(envelope.dropSeed * 1.13 + index * 2.7);
    const s2 = Math.cos(envelope.dropSeed * 0.79 + index * 1.9);
    const s3 = Math.sin(envelope.dropSeed * 2.31 + index * 0.8);

    // If only 1 letter exists, settle it cleanly dead-center at bottom of the glass jar!
    const centerSpread = total <= 1 ? 0.04 : 0.22;
    const startPos = dropFromChute
      ? new THREE.Vector3(this.boxOrigin.x + s1 * 0.07, POSTBOX_DIMS.slotCenterY - 0.16, this.boxOrigin.z + 0.34)
      : new THREE.Vector3(
          this.boxOrigin.x + s1 * centerSpread,
          POSTBOX_DIMS.baseTopY + 0.09 + index * 0.14,
          this.boxOrigin.z + s2 * centerSpread,
        );

    const startQuat = new THREE.Quaternion().setFromEuler(
      dropFromChute
        ? new THREE.Euler(0.32 + s1 * 0.14, s2 * 0.45, s3 * 0.14)
        : new THREE.Euler(0, total <= 1 ? 0.18 : s2 * Math.PI * 0.8, 0),
    );

    const h = PACKET_DIMS.height + Math.min(8, Math.max(0, envelope.pageCount - 1)) * 0.009;
    const body = this.world.createRigidBody(
      RAPIER.RigidBodyDesc.dynamic()
        .setTranslation(startPos.x, startPos.y, startPos.z)
        .setRotation({ x: startQuat.x, y: startQuat.y, z: startQuat.z, w: startQuat.w })
        .setLinearDamping(dropFromChute ? 0.55 : 0.75)
        .setAngularDamping(dropFromChute ? 0.65 : 0.9),
    );
    const collider = this.world.createCollider(
      RAPIER.ColliderDesc.cuboid(PACKET_DIMS.width / 2, h / 2, PACKET_DIMS.depth / 2)
        .setDensity(0.75)
        .setFriction(0.8)
        .setRestitution(0.12),
      body,
    );

    if (dropFromChute) {
      body.setLinvel({ x: s1 * 0.14, y: -0.65, z: -1.08 }, true);
      body.setAngvel({ x: -1.6 + s1 * 0.7, y: s2 * 1.2, z: s3 * 0.9 }, true);
    }

    mesh.position.copy(startPos);
    mesh.quaternion.copy(startQuat);
    this.scene.add(mesh);

    const entry: DynamicLetterEntry = {
      envelope,
      mesh,
      body,
      collider,
      prevPos: startPos.clone(),
      prevQuat: startQuat.clone(),
      currPos: startPos.clone(),
      currQuat: startQuat.clone(),
      didThud: !dropFromChute,
      dispose,
    };
    this.letterEntries.push(entry);
    this.letterById.set(envelope.id, entry);
    return entry;
  }

  public async addRemoteLetter(envelope: PublicEnvelope) {
    if (!this.ready || this.letterById.has(envelope.id)) return;
    this.flapTarget = 0.88;
    sfx.metalFlap(true);
    await this.spawnLetterBody(envelope, true);
    sfx.chime();
    setTimeout(() => {
      this.flapTarget = 0;
      sfx.metalFlap(false);
    }, 480);
  }

  public removeLetter(letterId: string) {
    const entry = this.letterById.get(letterId);
    if (!entry) return;
    this.scene.remove(entry.mesh);
    entry.dispose();
    this.world.removeRigidBody(entry.body);
    this.letterById.delete(letterId);
    this.letterEntries = this.letterEntries.filter((e) => e.envelope.id !== letterId);
    if (this.selectedHighlightId === letterId) this.selectedHighlightId = null;
  }

  public setHighlightedLetter(letterId: string | null) {
    this.selectedHighlightId = letterId;
    for (const entry of this.letterEntries) {
      const mats = Array.isArray(entry.mesh.material) ? entry.mesh.material : [entry.mesh.material];
      const active = entry.envelope.id === letterId;
      mats.forEach((m) => {
        if (m instanceof THREE.MeshStandardMaterial) {
          m.emissive.setHex(active ? 0x614418 : 0x000000);
          m.emissiveIntensity = active ? 0.65 : 0;
        }
      });
    }
  }

  // ---- Camera & Phase Flow ----
  public setPhase(phase: AppPhase) {
    this.currentPhase = phase;
    if (this.mode !== "public") return;

    if (phase === "idle" || phase === "posted") {
      this.penActiveWriting = false;
      this.controls.enabled = true;
      this.penGroup.visible = true;
      this.crayonRig.group.visible = false;
      this.eraserGroup.visible = false;
      this.goToHeroView(false);
    } else if (phase === "writing") {
      if (this.foldState.folded) {
        this.foldState.animating = false;
        this.foldState.folded = false;
        this.foldState.bottomP = 0;
        this.foldState.topP = 0;
        this.foldableRig.setFoldProgress(0, 0);
      }
      this.foldableRig.root.visible = true;
      this.foldableRig.setStampOverlay(null);
      this.penActiveWriting = true;
      this.setDrawTool(this.drawTool);
      this.goToWritingView();
    } else if (phase === "stamping") {
      this.penActiveWriting = false;
      this.controls.enabled = true;
      this.penGroup.visible = true;
      this.crayonRig.group.visible = false;
      this.eraserGroup.visible = false;
      this.goToStampingView();
    }
  }

  public goToHeroView(instant = false) {
    const aspect = (this.container.clientWidth || window.innerWidth) / Math.max(1, this.container.clientHeight || window.innerHeight);
    // Pull camera back gracefully on portrait smartphones so BOTH paper & post box stay framed!
    const mobileScale = aspect < 0.95 ? Math.min(1.92, 1.05 / Math.max(0.45, aspect)) : 1.0;

    const pos =
      this.mode === "admin"
        ? new THREE.Vector3(0.55, 1.85 + (mobileScale - 1) * 0.45, 4.75 * mobileScale)
        : aspect < 0.95
          ? new THREE.Vector3(0.05, 2.55 * Math.min(1.28, mobileScale * 0.85), 6.2 * mobileScale)
          : new THREE.Vector3(0.35, 2.25, 5.95);
    const target =
      this.mode === "admin"
        ? new THREE.Vector3(0, 1.35, 0)
        : aspect < 0.95
          ? new THREE.Vector3(0.02, 1.15, 0.05)
          : new THREE.Vector3(0.18, 1.12, 0.05);

    if (instant) {
      this.camera.position.copy(pos);
      this.controls.target.copy(target);
      this.controls.update();
    } else {
      this.camGoal = { pos, target, active: true };
    }
  }

  public goToWritingView() {
    const w = this.container.clientWidth || window.innerWidth;
    const h = this.container.clientHeight || window.innerHeight;
    const aspect = w / Math.max(1, h);
    const isPortrait = aspect < 0.95;
    // Shift camera target downward when keyboard/dock is up so active paper + pen sit cleanly in upper screen!
    const kbShift = isPortrait ? (this.keyboardInsetPx > 80 ? 0.85 : 0.42) : 0.14;
    const lineFollowZ = (this.lastCursorV - 0.35) * (isPortrait ? 1.1 : 0.35);
    const pull = isPortrait ? Math.min(1.75, 1.02 / Math.max(0.48, aspect)) : 1.0;
    this.camGoal = {
      pos: new THREE.Vector3(
        this.deskPaperOrigin.x,
        (this.keyboardInsetPx > 80 ? 1.98 : 2.52) * pull,
        this.deskPaperOrigin.z + 0.92 * pull + lineFollowZ * 0.55,
      ),
      target: new THREE.Vector3(
        this.deskPaperOrigin.x,
        0.08,
        this.deskPaperOrigin.z + kbShift + lineFollowZ,
      ),
      active: true,
    };
  }

  public goToStampingView() {
    const aspect = (this.container.clientWidth || window.innerWidth) / Math.max(1, this.container.clientHeight || window.innerHeight);
    const pull = aspect < 0.95 ? Math.min(1.55, 0.92 / Math.max(0.48, aspect)) : 1.0;
    this.camGoal = {
      pos: new THREE.Vector3(this.deskPaperOrigin.x, 1.82 * pull, this.deskPaperOrigin.z + 0.85 * pull),
      target: new THREE.Vector3(this.deskPaperOrigin.x, 0.1, this.deskPaperOrigin.z + (aspect < 0.95 ? 0.25 : 0)),
      active: true,
    };
  }

  public goToPostboxCloseView() {
    this.camGoal = {
      pos: new THREE.Vector3(this.boxOrigin.x + 0.72, 1.72, this.boxOrigin.z + 3.6),
      target: new THREE.Vector3(this.boxOrigin.x, 1.35, this.boxOrigin.z),
      active: true,
    };
  }

  public updateWritingPaper(
    text: string,
    pageNumber: number,
    totalPages: number,
    inkColor: string,
    paperTint: string,
    didTypeChar = false,
  ) {
    if (this.mode !== "public") return;
    this.currentPageIdx = pageNumber - 1;
    this.currentPageText = text;
    this.currentPageTotal = totalPages;
    this.currentInkColor = inkColor;
    this.currentPaperTint = paperTint;

    const result = this.redrawCurrentPaper(this.currentPhase === "writing" && this.drawTool === "type");
    this.opts.onOverflowChange?.(result.overflow);
    this.lastCursorV = result.cursorV;

    if (this.drawTool === "type") {
      this.foldableRig.uvToWorld(result.cursorU, result.cursorV, this.penTargetPos);
      if (didTypeChar) {
        this.penLastKeyAt = performance.now();
        this.penScratchPhase += 1.45;
        sfx.penScratch(0.92 + Math.random() * 0.22);
        // Keep active line framed smoothly above keyboard on smartphones!
        if ((this.container.clientWidth || window.innerWidth) < 768) {
          this.goToWritingView();
        }
      }
    }
  }

  private redrawCurrentPaper(showCaret: boolean) {
    const dc = this.drawingCanvases.get(this.currentPageIdx) || null;
    const res = drawRuledPaper(this.paperCanvas, this.currentPageText, {
      inkColor: this.currentInkColor,
      paperTint: this.currentPaperTint,
      pageNumber: this.currentPageIdx + 1,
      totalPages: this.currentPageTotal,
      showCursorCaret: showCaret,
      drawingCanvas: dc,
    });
    this.paperTexture.needsUpdate = true;
    return res;
  }

  public triggerPageFlipCue() {
    sfx.paperRustle(0.24, 0.08);
    if (this.foldableRig) {
      this.foldableRig.root.position.y = 0.125;
      setTimeout(() => {
        if (this.foldableRig && !this.disposed) this.foldableRig.root.position.y = 0.078;
      }, 140);
    }
  }

  public triggerFold(paperTint: string) {
    if (this.mode !== "public") return;
    this.currentPhase = "folding";
    this.penActiveWriting = false;
    this.controls.enabled = true;
    this.penGroup.visible = true;
    this.crayonRig.group.visible = false;
    this.eraserGroup.visible = false;

    this.foldableRig.setOuterStampTexture(createFoldedPacketTexture(paperTint, null, undefined, false, false));
    this.foldableRig.setStampOverlay(null);

    this.foldState.animating = true;
    this.foldState.direction = 1;
    this.foldState.elapsed = 0;
    this.foldState.duration = 1.55;
    sfx.paperRustle(0.45, 0.1);
    this.goToStampingView();
  }

  public triggerUnfold() {
    if (this.mode !== "public") return;
    this.currentPhase = "writing";
    this.foldState.animating = true;
    this.foldState.direction = -1;
    this.foldState.elapsed = 0;
    this.foldState.duration = 1.05;
    this.foldableRig.setStampOverlay(null);
    sfx.paperRustle(0.32, 0.085);
    this.goToWritingView();
  }

  public async applyStamp(stamp: StampSpec, paperTint: string) {
    if (this.mode !== "public") return;
    const uploadedImg = await loadStampAssetAsync(stamp);

    this.foldableRig.setStampOverlay(stamp, uploadedImg);
    this.stampAnim = {
      active: true,
      elapsed: 0,
      duration: 0.52,
      startPos: new THREE.Vector3(-WRITING_PAPER.width * 0.12, -0.32, -WRITING_PAPER.panelHeight * 0.18),
      endPos: new THREE.Vector3(
        -WRITING_PAPER.width * 0.37,
        -0.009,
        -WRITING_PAPER.panelHeight * 0.5 + WRITING_PAPER.panelHeight * 0.19,
      ),
      stamp,
      uploadedImg,
      paperTint,
    };
    this.foldableRig.pastedStampMesh.position.copy(this.stampAnim.startPos);
    this.foldableRig.setOuterStampTexture(createFoldedPacketTexture(paperTint, null, undefined, false, false));
  }

  public async triggerPostAnimation(envelope: PublicEnvelope) {
    if (this.mode !== "public") return;
    this.currentPhase = "posting";
    this.goToPostboxCloseView();

    const uploadedImg = await loadStampAssetAsync(envelope.stamp);

    const { mesh: packet, dispose } = createFoldedLetterPacketMesh(
      envelope.paperTint,
      envelope.stamp,
      envelope.pageCount,
      uploadedImg,
    );

    const startPos = this.deskPaperOrigin.clone().add(new THREE.Vector3(0, 0.12, 0));
    const slotFront = new THREE.Vector3(
      this.boxOrigin.x,
      POSTBOX_DIMS.slotCenterY,
      this.boxOrigin.z + POSTBOX_DIMS.outerRadius + 0.58,
    );
    const slotInside = new THREE.Vector3(
      this.boxOrigin.x,
      POSTBOX_DIMS.slotCenterY - 0.06,
      this.boxOrigin.z + POSTBOX_DIMS.outerRadius - 0.24,
    );
    const arcApex = new THREE.Vector3(
      (startPos.x + slotFront.x) * 0.5,
      Math.max(startPos.y, slotFront.y) + 0.55,
      (startPos.z + slotFront.z) * 0.5 + 0.65,
    );

    packet.position.copy(startPos);
    packet.scale.set(2.1, 1.0, 2.0);
    this.scene.add(packet);

    this.foldableRig.root.visible = false;
    sfx.paperRustle(0.32, 0.09);

    this.postingAnim = {
      active: true,
      elapsed: 0,
      duration: 2.05,
      packet,
      disposePacket: dispose,
      envelope,
      droppedIntoPhysics: false,
      startPos,
      arcApex,
      slotFront,
      slotInside,
    };
  }

  public triggerLockRattle() {
    this.lockRattleTime = 0.45;
    sfx.lockRattle();
  }

  /** Real-world brass key + shackle lift + hinged glass door swing (Admin OR unlocked Jan 1 2027+!) */
  public setBoxOpen(open: boolean) {
    if (!this.canOpenBox()) return;
    if (this.boxOpenTarget === open) return;
    this.boxOpenTarget = open;
    if (open) {
      sfx.unlockDoor();
      this.camGoal = {
        pos: new THREE.Vector3(this.boxOrigin.x - 0.35, 1.32, this.boxOrigin.z + 4.15),
        target: new THREE.Vector3(this.boxOrigin.x + 0.05, 0.86, this.boxOrigin.z + 0.05),
        active: true,
      };
    } else {
      sfx.lockDoor();
      this.goToHeroView(false);
    }
    this.opts.onBoxDoorChanged?.(open);
  }

  public isBoxOpen(): boolean {
    return this.boxOpenTarget;
  }

  private tick() {
    if (this.disposed) return;
    this.timer.update();
    const dt = Math.min(this.timer.getDelta(), 0.05);
    const elapsed = this.timer.getElapsed();

    if (this.camGoal.active) {
      const k = 1 - Math.exp(-dt * 4.4);
      this.camera.position.lerp(this.camGoal.pos, k);
      this.controls.target.lerp(this.camGoal.target, k);
      if (
        this.camera.position.distanceTo(this.camGoal.pos) < 0.015 &&
        this.controls.target.distanceTo(this.camGoal.target) < 0.015
      ) {
        this.camGoal.active = false;
      }
    }
    this.controls.update(dt);

    if (this.dustPoints) {
      this.dustPoints.rotation.y = elapsed * 0.018;
      this.dustPoints.position.y = Math.sin(elapsed * 0.35) * 0.05;
    }

    // Gentle candle flicker
    if (this.candleLight && this.candleFlame) {
      const flicker = 1 + Math.sin(elapsed * 7.3) * 0.09 + Math.cos(elapsed * 13.1) * 0.05;
      this.candleLight.intensity = 2.1 * flicker;
      this.candleFlame.scale.set(1, flicker, 1);
    }

    if (this.paperDirty) {
      this.paperDirty = false;
      this.redrawCurrentPaper(this.paperDirtyCaret);
    }

    if (this.mode === "public" && this.penGroup) {
      this.updateWritingInstrument(dt, elapsed);
    }

    if (this.foldState.animating) {
      this.updateFoldAnimation(dt);
    }
    if (this.stampAnim.active) {
      this.updateStampAnimation(dt);
    }
    if (this.postingAnim.active) {
      this.updatePostingAnimation(dt);
    }

    // Hinged mail-slot flap spring
    const flapStiff = 68;
    const flapDamp = 9.5;
    const flapAcc = (this.flapTarget - this.flapAngle) * flapStiff - this.flapVel * flapDamp;
    this.flapVel += flapAcc * dt;
    this.flapAngle += this.flapVel * dt;
    this.postbox.flapPivot.rotation.x = this.flapAngle;

    if (this.lockRattleTime > 0) {
      this.lockRattleTime = Math.max(0, this.lockRattleTime - dt);
      const decay = this.lockRattleTime / 0.45;
      this.postbox.padlockPivot.rotation.z = Math.sin(this.lockRattleTime * 58) * 0.24 * decay;
      this.postbox.padlockPivot.rotation.x = Math.cos(this.lockRattleTime * 48) * 0.08 * decay;
    } else if (this.doorAnimProgress < 0.02) {
      this.postbox.padlockPivot.rotation.z *= 0.85;
      this.postbox.padlockPivot.rotation.x *= 0.85;
    }

    const targetDoor = this.boxOpenTarget ? 1 : 0;
    const doorSpeed = this.boxOpenTarget ? 0.88 : 1.15;
    if (Math.abs(this.doorAnimProgress - targetDoor) > 0.001) {
      this.doorAnimProgress +=
        Math.sign(targetDoor - this.doorAnimProgress) *
        Math.min(Math.abs(targetDoor - this.doorAnimProgress), dt * doorSpeed);
      this.applyAdminDoorMechanics(this.doorAnimProgress);
    }

    this.physicsAccumulator += Math.min(dt, 0.1);
    while (this.physicsAccumulator >= STEP) {
      this.world.step();
      for (const entry of this.letterEntries) {
        entry.prevPos.copy(entry.currPos);
        entry.prevQuat.copy(entry.currQuat);
        const t = entry.body.translation();
        const r = entry.body.rotation();
        entry.currPos.set(t.x, t.y, t.z);
        entry.currQuat.set(r.x, r.y, r.z, r.w);

        if (!entry.didThud && entry.currPos.y < POSTBOX_DIMS.baseTopY + 0.24) {
          const lv = entry.body.linvel();
          const speed = Math.hypot(lv.x, lv.y, lv.z);
          if (speed > 0.25) {
            sfx.paperDrop(speed);
            entry.didThud = true;
          }
        }
      }
      this.physicsAccumulator -= STEP;
    }

    const alpha = this.physicsAccumulator / STEP;
    for (const entry of this.letterEntries) {
      entry.mesh.position.lerpVectors(entry.prevPos, entry.currPos, alpha);
      entry.mesh.quaternion.slerpQuaternions(entry.prevQuat, entry.currQuat, alpha);
    }

    this.renderer.render(this.scene, this.camera);
  }

  private updateWritingInstrument(dt: number, elapsed: number) {
    const useCrayon = this.currentPhase === "writing" && this.drawTool === "crayon";
    const useEraser = this.currentPhase === "writing" && this.drawTool === "eraser";
    const activeTool = useEraser ? this.eraserGroup : useCrayon ? this.crayonRig.group : this.penGroup;
    const activeRecently = performance.now() - this.penLastKeyAt < 180 || this.isDrawingNow;
    const k = 1 - Math.exp(-dt * (activeRecently ? 26 : 8));

    if (this.penActiveWriting) {
      const targetLift = this.isDrawingNow
        ? 0.0
        : activeRecently
          ? 0.002
          : 0.14 + Math.sin(elapsed * 2.5) * 0.014;
      this.penWritingLift += (targetLift - this.penWritingLift) * (1 - Math.exp(-dt * 15));

      const jitterX = !this.isDrawingNow && activeRecently ? Math.sin(this.penScratchPhase * 2.4) * 0.016 : 0;
      const jitterZ = !this.isDrawingNow && activeRecently ? Math.cos(this.penScratchPhase * 3.1) * 0.014 : 0;

      const desired = new THREE.Vector3(
        this.penTargetPos.x + jitterX,
        this.penTargetPos.y + this.penWritingLift,
        this.penTargetPos.z + jitterZ,
      );
      activeTool.position.lerp(desired, k);

      if (useEraser) {
        activeTool.rotation.x += (0.28 - activeTool.rotation.x) * (1 - Math.exp(-dt * 12));
        activeTool.rotation.y += (0.35 - activeTool.rotation.y) * (1 - Math.exp(-dt * 12));
        activeTool.rotation.z += (-0.18 - activeTool.rotation.z) * (1 - Math.exp(-dt * 12));
      } else {
        const writeTiltX = activeRecently ? 0.38 : 0.44;
        const writeTiltZ = activeRecently ? -0.42 : -0.48;
        activeTool.rotation.x += (writeTiltX - activeTool.rotation.x) * (1 - Math.exp(-dt * 12));
        activeTool.rotation.y += (0.12 - activeTool.rotation.y) * (1 - Math.exp(-dt * 12));
        activeTool.rotation.z += (writeTiltZ - activeTool.rotation.z) * (1 - Math.exp(-dt * 12));
      }
    } else {
      this.penGroup.position.lerp(this.penRestPos, k);
      this.penGroup.rotation.x += (-Math.PI / 2 - this.penGroup.rotation.x) * (1 - Math.exp(-dt * 7));
      this.penGroup.rotation.y += (0 - this.penGroup.rotation.y) * (1 - Math.exp(-dt * 7));
      this.penGroup.rotation.z += (-0.05 - this.penGroup.rotation.z) * (1 - Math.exp(-dt * 7));
    }
  }

  private updateFoldAnimation(dt: number) {
    this.foldState.elapsed += dt;
    const rawT = Math.min(1, this.foldState.elapsed / this.foldState.duration);

    if (this.foldState.direction === 1) {
      const bt = Math.min(1, Math.max(0, rawT / 0.56));
      const tt = Math.min(1, Math.max(0, (rawT - 0.42) / 0.58));
      this.foldState.bottomP = bt < 1 ? easeOutBackSoft(bt) : 1;
      this.foldState.topP = tt < 1 ? easeOutBackSoft(tt) : 1;
      if (tt > 0.02 && tt < 0.06) sfx.paperRustle(0.32, 0.09);
      this.foldableRig.setFoldProgress(
        Math.min(1.015, this.foldState.bottomP),
        Math.min(1.015, this.foldState.topP),
      );
      if (rawT >= 1) {
        this.foldState.animating = false;
        this.foldState.folded = true;
        this.foldableRig.setFoldProgress(1, 1);
        this.currentPhase = "stamping";
        this.opts.onPhaseAnimDone?.("stamping");
      }
    } else {
      const tt = 1 - Math.min(1, Math.max(0, rawT / 0.55));
      const bt = 1 - Math.min(1, Math.max(0, (rawT - 0.4) / 0.6));
      this.foldableRig.setFoldProgress(easeInOutCubic(bt), easeInOutCubic(tt));
      if (rawT >= 1) {
        this.foldState.animating = false;
        this.foldState.folded = false;
        this.foldableRig.setFoldProgress(0, 0);
        this.penActiveWriting = true;
        this.setDrawTool(this.drawTool);
        this.opts.onPhaseAnimDone?.("writing");
      }
    }
  }

  private updateStampAnimation(dt: number) {
    this.stampAnim.elapsed += dt;
    const t = Math.min(1, this.stampAnim.elapsed / this.stampAnim.duration);
    const e = easeOutCubic(t);
    this.foldableRig.pastedStampMesh.position.lerpVectors(this.stampAnim.startPos, this.stampAnim.endPos, e);
    const pressScale = t < 0.8 ? 1.18 - 0.18 * e : 1.0 + Math.sin(((t - 0.8) / 0.2) * Math.PI) * -0.06;
    this.foldableRig.pastedStampMesh.scale.setScalar(pressScale);

    if (t >= 1) {
      this.stampAnim.active = false;
      this.foldableRig.pastedStampMesh.scale.setScalar(1);
      sfx.stampThud();
      if (this.stampAnim.stamp) {
        this.foldableRig.setOuterStampTexture(
          createFoldedPacketTexture(this.stampAnim.paperTint, this.stampAnim.stamp, this.stampAnim.uploadedImg, true, true),
        );
        this.foldableRig.setStampOverlay(null);
      }
    }
  }

  private updatePostingAnimation(dt: number) {
    const pa = this.postingAnim;
    pa.elapsed += dt;
    const t = Math.min(1, pa.elapsed / pa.duration);
    const packet = pa.packet;

    if (t < 0.52 && packet) {
      const u = easeInOutCubic(t / 0.52);
      const inv = 1 - u;
      packet.position.set(
        inv * inv * pa.startPos.x + 2 * inv * u * pa.arcApex.x + u * u * pa.slotFront.x,
        inv * inv * pa.startPos.y + 2 * inv * u * pa.arcApex.y + u * u * pa.slotFront.y,
        inv * inv * pa.startPos.z + 2 * inv * u * pa.arcApex.z + u * u * pa.slotFront.z,
      );
      packet.scale.set(THREE.MathUtils.lerp(2.1, 1.0, u), 1.0, THREE.MathUtils.lerp(2.0, 1.0, u));
      packet.rotation.set(u * 0.25, u * 0.12, Math.sin(u * Math.PI) * 0.14);

      if (t > 0.34 && this.flapTarget === 0) {
        this.flapTarget = 0.92;
        sfx.metalFlap(true);
      }
    } else if (t < 0.78 && packet) {
      const u = easeInOutCubic((t - 0.52) / 0.26);
      packet.position.lerpVectors(pa.slotFront, pa.slotInside, u);
      packet.rotation.set(0.25 + u * 0.3, 0.12 * (1 - u), 0);
      packet.scale.setScalar(1.0);
    } else if (!pa.droppedIntoPhysics) {
      pa.droppedIntoPhysics = true;
      if (packet) {
        this.scene.remove(packet);
        pa.disposePacket?.();
        pa.packet = null;
      }
      if (pa.envelope && !this.letterById.has(pa.envelope.id)) {
        this.spawnLetterBody(pa.envelope, true).catch(() => {});
      }
      this.flapTarget = 0;
      sfx.metalFlap(false);
    }

    if (t >= 1) {
      pa.active = false;
      pa.packet = null;
      pa.disposePacket = null;
      pa.envelope = null;
      this.flapTarget = 0;
      this.currentPhase = "idle";
      this.resetAllDrawings();
      this.currentPageIdx = 0;
      this.currentPageTotal = 1;
      this.currentPageText = "";
      this.redrawCurrentPaper(false);
      this.foldableRig.setFoldProgress(0, 0);
      this.foldState.folded = false;
      this.foldableRig.setStampOverlay(null);
      this.foldableRig.root.visible = true;
      this.goToHeroView(false);
      this.opts.onPhaseAnimDone?.("idle");
    }
  }

  private applyAdminDoorMechanics(p: number) {
    const keyIn = Math.min(1, p / 0.16);
    const keyTurn = Math.min(1, Math.max(0, (p - 0.1) / 0.14));
    this.postbox.brassKey.visible = p > 0.005 && p < 0.85;
    this.postbox.brassKey.position.z = THREE.MathUtils.lerp(0.32, 0.095, easeOutCubic(keyIn));
    this.postbox.brassKey.rotation.z = keyTurn * (Math.PI / 2);

    const shackleT = Math.min(1, Math.max(0, (p - 0.18) / 0.22));
    const se = easeInOutCubic(shackleT);
    this.postbox.shacklePivot.position.y = -0.02 + se * 0.085;
    this.postbox.shacklePivot.rotation.y = se * 0.85;
    this.postbox.padlockPivot.rotation.z = se * 0.28;
    this.postbox.padlockPivot.position.y = 0.025 - se * 0.075;

    const haspT = Math.min(1, Math.max(0, (p - 0.3) / 0.18));
    this.postbox.haspPivot.rotation.y = -easeInOutCubic(haspT) * 1.15;

    const doorT = Math.min(1, Math.max(0, (p - 0.38) / 0.62));
    const doorAngle = easeInOutCubic(doorT) * 1.98;
    this.postbox.doorPivot.rotation.y = doorAngle;

    if (this.doorColliderBody) {
      const hingeX = this.boxOrigin.x + POSTBOX_DIMS.doorWidth / 2;
      const hingeZ = this.boxOrigin.z + POSTBOX_DIMS.outerRadius + 0.012;
      const dOff = -POSTBOX_DIMS.doorWidth / 2;
      const nx = hingeX + Math.cos(doorAngle) * dOff;
      const nz = hingeZ - Math.sin(doorAngle) * dOff;
      const q = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), doorAngle);
      this.doorColliderBody.setNextKinematicTranslation({ x: nx, y: 0.62, z: nz });
      this.doorColliderBody.setNextKinematicRotation({ x: q.x, y: q.y, z: q.z, w: q.w });
    }
  }

  private handleResize() {
    if (this.disposed) return;
    const w = this.container.clientWidth || window.innerWidth;
    const h = this.container.clientHeight || window.innerHeight;
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
    this.renderer.setSize(w, h);
  }

  public dispose() {
    this.disposed = true;
    window.removeEventListener("resize", this.onResizeBound);
    this.renderer?.setAnimationLoop(null);
    this.timer?.dispose();
    this.controls?.dispose();
    this.postbox?.dispose();
    this.letterEntries.forEach((e) => e.dispose());
    this.paperTexture?.dispose();
    this.blankRuledTex?.dispose();
    this.woodTex?.map.dispose();
    this.woodTex?.roughnessMap.dispose();
    this.woodTex?.bumpMap.dispose();
    this.backdropTex?.dispose();
    this.shadowTex?.dispose();
    this.pmremTex?.dispose();
    this.world?.free();
    if (this.renderer?.domElement?.parentNode) {
      this.renderer.domElement.parentNode.removeChild(this.renderer.domElement);
    }
    this.renderer?.dispose();
  }
}
