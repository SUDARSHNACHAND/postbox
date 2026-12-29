import * as THREE from "three";
import type { StampSpec } from "../types";
import { createFoldedPacketTexture } from "./textures";
import { renderStampToCanvas } from "../stamps/stamps";

/** Flat writing paper world dimensions on the desk */
export const WRITING_PAPER = {
  width: 1.48,
  height: 1.92,
  panelHeight: 1.92 / 3, // 0.64 each tri-fold panel!
};

/** Compact folded letter packet dimensions (fits smoothly inside slot & glass jar!) */
export const PACKET_DIMS = {
  width: 0.64,
  height: 0.052, // slightly thicker with more pages
  depth: 0.30,
};

export interface FoldableLetterRig {
  root: THREE.Group;
  centerPanel: THREE.Group;
  bottomPivot: THREE.Group;
  topPivot: THREE.Group;
  outerEnvelopeMesh: THREE.Mesh;
  outerEnvelopeMat: THREE.MeshStandardMaterial;
  pastedStampMesh: THREE.Mesh;
  pastedStampMat: THREE.MeshStandardMaterial;
  /** Updates folded flap progress: 0 = flat open, 1 = completely folded top+bottom */
  setFoldProgress: (bottomProgress: number, topProgress: number) => void;
  /** Converts normalized canvas UV (cursorU: 0..1, cursorV: 0..1 top->bottom) into world point on the active sheet */
  uvToWorld: (u: number, v: number, target: THREE.Vector3) => THREE.Vector3;
  setOuterStampTexture: (tex: THREE.CanvasTexture) => void;
  setStampOverlay: (stamp: StampSpec | null, uploadedImg?: HTMLImageElement) => void;
}

/**
 * Helper to remap a PlaneGeometry's V coordinate to a vertical third slice:
 *   sliceIndex = 0 -> bottom third (v: 0..1/3)
 *   sliceIndex = 1 -> center third (v: 1/3..2/3)
 *   sliceIndex = 2 -> top third    (v: 2/3..1)
 */
function createPanelGeometry(w: number, h: number, sliceIndex: 0 | 1 | 2): THREE.PlaneGeometry {
  const geo = new THREE.PlaneGeometry(w, h, 8, 4);
  const uv = geo.attributes.uv;
  const vMin = sliceIndex / 3;
  const vSpan = 1 / 3;
  for (let i = 0; i < uv.count; i++) {
    const oldV = uv.getY(i);
    uv.setY(i, vMin + oldV * vSpan);
  }
  uv.needsUpdate = true;
  return geo;
}

/**
 * Builds the articulated 3-panel tri-fold letter paper lying flat on the desk (XZ plane, face +Y).
 * - Bottom panel folds UP around bottom crease (positive X rotation -> lifts +Z edge up and flips over center? Wait: let's verify right-hand rule!)
 * Let's double check right-hand rule in Three.js!
 *   Local X points RIGHT (+x), Local Y points UP (+y), Local Z points TOWARD VIEWER / BOTTOM of paper (+z).
 *   Thumb along +X: fingers curl from +Y toward +Z!
 *   - Bottom panel extends from pivot (z = +panelH/2) toward +Z (mesh center at z = +panelH/2).
 *     To lift +Z UP toward +Y and fold BACK over center (-Z): rotate NEGATIVE X (`rotation.x = -angle`, 0 -> -Math.PI)!
 *   - Top panel extends from pivot (z = -panelH/2) toward -Z (mesh center at z = -panelH/2).
 *     To lift -Z UP toward +Y and fold FORWARD over center (+Z): rotate POSITIVE X (`rotation.x = +angle`, 0 -> +Math.PI)!
 */
export function buildFoldableLetterRig(sharedPaperTexture: THREE.CanvasTexture): FoldableLetterRig {
  const root = new THREE.Group();
  root.name = "foldable-letter-rig";

  const W = WRITING_PAPER.width;
  const PH = WRITING_PAPER.panelHeight;

  const writingFrontMat = new THREE.MeshStandardMaterial({
    map: sharedPaperTexture,
    roughness: 0.9,
    metalness: 0.0,
    side: THREE.FrontSide,
  });

  const plainBackMat = new THREE.MeshStandardMaterial({
    color: 0xf6f1e6,
    roughness: 0.92,
    metalness: 0.0,
    side: THREE.FrontSide,
  });

  // 1. Center panel
  const centerPanel = new THREE.Group();
  root.add(centerPanel);

  const centerFront = new THREE.Mesh(createPanelGeometry(W, PH, 1), writingFrontMat);
  centerFront.rotation.x = -Math.PI / 2;
  centerFront.receiveShadow = true;
  centerFront.castShadow = true;
  centerPanel.add(centerFront);

  const centerBack = new THREE.Mesh(new THREE.PlaneGeometry(W, PH), plainBackMat);
  centerBack.rotation.x = Math.PI / 2;
  centerBack.position.y = -0.002;
  centerPanel.add(centerBack);

  // 2. Bottom panel — hinged at z = +PH/2 (slight +Y offset avoids z-fighting when folded flat!)
  const bottomPivot = new THREE.Group();
  bottomPivot.position.set(0, 0.004, PH / 2);
  centerPanel.add(bottomPivot);

  const bottomFront = new THREE.Mesh(createPanelGeometry(W, PH, 0), writingFrontMat);
  bottomFront.rotation.x = -Math.PI / 2;
  bottomFront.position.set(0, 0, PH / 2);
  bottomFront.receiveShadow = true;
  bottomFront.castShadow = true;
  bottomPivot.add(bottomFront);

  const bottomBack = new THREE.Mesh(new THREE.PlaneGeometry(W, PH), plainBackMat);
  bottomBack.rotation.x = Math.PI / 2;
  bottomBack.position.set(0, -0.002, PH / 2);
  bottomPivot.add(bottomBack);

  // 3. Top panel — hinged at z = -PH/2 (slightly higher Y offset so top flap rests OVER bottom flap!)
  const topPivot = new THREE.Group();
  topPivot.position.set(0, 0.011, -PH / 2);
  centerPanel.add(topPivot);

  const topFront = new THREE.Mesh(createPanelGeometry(W, PH, 2), writingFrontMat);
  topFront.rotation.x = -Math.PI / 2;
  topFront.position.set(0, 0, -PH / 2);
  topFront.receiveShadow = true;
  topFront.castShadow = true;
  topPivot.add(topFront);

  // OUTER ENVELOPE FACE sits on the back of the top flap!
  // When top flap folds down (+PI rotation.x), its back (-Y) flips UP to face +Y toward the viewer!
  // Rotate PlaneGeometry(W, PH) by +PI/2 around X? Let's orient it carefully so TOP-LEFT reads right-side-up!
  const outerEnvelopeMat = new THREE.MeshStandardMaterial({
    map: createFoldedPacketTexture("#fbf8f1", null, undefined, false, false),
    roughness: 0.9,
    metalness: 0.0,
    side: THREE.FrontSide,
  });
  const outerEnvelopeMesh = new THREE.Mesh(new THREE.PlaneGeometry(W, PH), outerEnvelopeMat);
  // Rotate so normal points -Y AND canvas top (+Y before rot) maps toward +Z when flat (which becomes -Z = TOP after +PI X flip!)
  outerEnvelopeMesh.rotation.order = "XYZ";
  outerEnvelopeMesh.rotation.x = Math.PI / 2;
  outerEnvelopeMesh.position.set(0, -0.003, -PH / 2);
  outerEnvelopeMesh.receiveShadow = true;
  outerEnvelopeMesh.castShadow = true;
  topPivot.add(outerEnvelopeMesh);

  // Separate raised 3D perforated stamp mesh floating onto the TOP-LEFT corner during stamping!
  const pastedStampMat = new THREE.MeshStandardMaterial({
    transparent: true,
    alphaTest: 0.08,
    roughness: 0.85,
    metalness: 0.0,
    side: THREE.DoubleSide,
  });
  const pastedStampMesh = new THREE.Mesh(new THREE.PlaneGeometry(0.24, 0.295), pastedStampMat);
  pastedStampMesh.visible = false;
  // On the outer face (pointing -Y relative to topPivot, so facing +Y when folded closed!)
  pastedStampMesh.rotation.x = Math.PI / 2;
  // Left = -X, Top (after fold) = +Z in flat topPivot local space!
  pastedStampMesh.position.set(-W * 0.37, -0.009, -PH * 0.5 + PH * 0.19);
  pastedStampMesh.castShadow = true;
  topPivot.add(pastedStampMesh);

  const setFoldProgress = (bottomProgress: number, topProgress: number) => {
    const bp = Math.max(0, Math.min(1, bottomProgress));
    const tp = Math.max(0, Math.min(1, topProgress));
    // Slight real-world paper bend offset so folds look crisp & physical, not flat-compressed
    bottomPivot.rotation.x = -bp * (Math.PI - 0.025);
    bottomPivot.position.y = 0.004 + bp * 0.008;
    topPivot.rotation.x = tp * (Math.PI - 0.02);
    topPivot.position.y = 0.011 + tp * 0.018;
  };

  const uvToWorld = (u: number, v: number, target: THREE.Vector3) => {
    // u: 0 (left) .. 1 (right), v: 0 (top) .. 1 (bottom)
    const localX = (u - 0.5) * W;
    const localZ = (v - 0.5) * WRITING_PAPER.height;
    target.set(localX, 0.012, localZ);
    root.localToWorld(target);
    return target;
  };

  const setOuterStampTexture = (tex: THREE.CanvasTexture) => {
    if (outerEnvelopeMat.map) outerEnvelopeMat.map.dispose();
    outerEnvelopeMat.map = tex;
    outerEnvelopeMat.needsUpdate = true;
  };

  const setStampOverlay = (stamp: StampSpec | null, uploadedImg?: HTMLImageElement) => {
    if (!stamp) {
      pastedStampMesh.visible = false;
      return;
    }
    const canvas = renderStampToCanvas(stamp, 256, 312, { includeCancel: false, uploadedImg });
    if (pastedStampMat.map) pastedStampMat.map.dispose();
    const tex = new THREE.CanvasTexture(canvas);
    tex.colorSpace = THREE.SRGBColorSpace;
    tex.anisotropy = 8;
    pastedStampMat.map = tex;
    pastedStampMat.needsUpdate = true;
    pastedStampMesh.visible = true;
  };

  return {
    root,
    centerPanel,
    bottomPivot,
    topPivot,
    outerEnvelopeMesh,
    outerEnvelopeMat,
    pastedStampMesh,
    pastedStampMat,
    setFoldProgress,
    uvToWorld,
    setOuterStampTexture,
    setStampOverlay,
  };
}

/** Decorative neat stack of unused ruled paper resting below the active sheet */
export function buildDeskPaperStack(blankRuledTex: THREE.CanvasTexture): THREE.Group {
  const stack = new THREE.Group();
  stack.name = "paper-stack";
  const count = 8;
  const sideMat = new THREE.MeshStandardMaterial({ color: 0xebe4d5, roughness: 0.94 });
  const topMat = new THREE.MeshStandardMaterial({ map: blankRuledTex, roughness: 0.9 });

  for (let i = 0; i < count; i++) {
    const sheet = new THREE.Mesh(
      new THREE.BoxGeometry(WRITING_PAPER.width, 0.008, WRITING_PAPER.height),
      [sideMat, sideMat, i === count - 1 ? topMat : sideMat, sideMat, sideMat, sideMat],
    );
    const jitterAngle = Math.sin(i * 1.9 + 0.4) * 0.018;
    sheet.position.set(
      Math.cos(i * 2.1) * 0.009,
      0.004 + i * 0.0085,
      Math.sin(i * 1.7) * 0.008,
    );
    sheet.rotation.y = jitterAngle;
    sheet.castShadow = true;
    sheet.receiveShadow = true;
    stack.add(sheet);
  }
  return stack;
}

/**
 * Compact opaque folded stamped letter packet used inside the transparent glass
 * post box (for Rapier rigid-body collisions + live display through the glass!).
 */
export function createFoldedLetterPacketMesh(
  paperTint: string,
  stamp: StampSpec,
  pageCount = 1,
  uploadedImg?: HTMLImageElement,
): { mesh: THREE.Mesh; dispose: () => void } {
  const h = PACKET_DIMS.height + Math.min(8, Math.max(0, pageCount - 1)) * 0.009;
  const geo = new THREE.BoxGeometry(PACKET_DIMS.width, h, PACKET_DIMS.depth);

  const outerTex = createFoldedPacketTexture(paperTint, stamp, uploadedImg, true, true);
  const backTex = createFoldedPacketTexture(paperTint, null, undefined, false, false);

  const edgeMat = new THREE.MeshStandardMaterial({
    color: 0xe6ddd0,
    roughness: 0.94,
    metalness: 0.0,
  });
  const topMat = new THREE.MeshStandardMaterial({
    map: outerTex,
    roughness: 0.86,
    metalness: 0.0,
  });
  const bottomMat = new THREE.MeshStandardMaterial({
    map: backTex,
    roughness: 0.9,
    metalness: 0.0,
  });

  // Box faces: +X, -X, +Y (top stamped!), -Y (bottom), +Z, -Z
  const mesh = new THREE.Mesh(geo, [edgeMat, edgeMat, topMat, bottomMat, edgeMat, edgeMat]);
  mesh.castShadow = true;
  mesh.receiveShadow = true;

  const dispose = () => {
    geo.dispose();
    outerTex.dispose();
    backTex.dispose();
    edgeMat.dispose();
    topMat.dispose();
    bottomMat.dispose();
  };

  return { mesh, dispose };
}
