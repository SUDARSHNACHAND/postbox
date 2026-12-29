import * as THREE from "three";
import {
  createBrassPlaqueTexture,
  createCastIronTextures,
  createGlassSheenTexture,
  createPostboxDecalTexture,
} from "./textures";

/** Shared physical dimensions so Three.js geometry and Rapier colliders match 1:1 */
export const POSTBOX_DIMS = {
  outerRadius: 0.88,
  innerRadius: 0.81,
  baseTopY: 0.22,
  glassBottomY: 0.22,
  glassTopY: 2.58,
  collarTopY: 2.74,
  domePeakY: 3.32,
  slotCenterY: 2.24,
  slotWidth: 0.78,
  slotHeight: 0.17,
  doorBottomY: 0.26,
  doorHeight: 0.72,
  doorWidth: 0.82,
};

export interface PostboxRig {
  root: THREE.Group;
  /** Hinged black mail-slot flap — rotate X inward (negative) to open */
  flapPivot: THREE.Group;
  /** Hinged lower access door pivot (hinges on right edge) */
  doorPivot: THREE.Group;
  /** Left latch hasp pivot */
  haspPivot: THREE.Group;
  /** Entire hanging padlock pivot (rattle when locked / lift off when unlocked) */
  padlockPivot: THREE.Group;
  /** Curved U-shackle inside padlock (slides up & rotates open) */
  shacklePivot: THREE.Group;
  /** Brass key shown during admin unlock animation */
  brassKey: THREE.Group;
  /** Raycast hit targets */
  hitLockTarget: THREE.Mesh;
  hitDoorTarget: THREE.Mesh;
  hitSlotTarget: THREE.Mesh;
  dispose: () => void;
}

/**
 * Builds the iconic cylindrical Post Box (POST / அஞ்சல்) reimagined as a
 * crystal-clear transparent glass cylindrical container with realistic
 * cast-iron matte black dome, red enameled frame rings, hinged mail chute flap,
 * glass-windowed hinged lower door, latch hasp, hanging padlock & brass key.
 */
export function buildTransparentPostbox(): PostboxRig {
  const root = new THREE.Group();
  root.name = "india-postbox-transparent";

  const ironTex = createCastIronTextures();
  const decalTex = createPostboxDecalTexture();
  const sheenTex = createGlassSheenTexture();
  const plaqueTex = createBrassPlaqueTexture("UNLOCKS JAN 1 · 2027");

  // Materials — faithful to uploaded Indian Post Box reference
  const redEnamel = new THREE.MeshPhysicalMaterial({
    color: 0xc82e1e,
    roughness: 0.32,
    metalness: 0.12,
    clearcoat: 0.75,
    clearcoatRoughness: 0.24,
    bumpMap: ironTex.bumpMap,
    bumpScale: 0.008,
  });

  const darkRedInterior = new THREE.MeshStandardMaterial({
    color: 0x6e1a12,
    roughness: 0.65,
    metalness: 0.1,
  });

  const castIron = new THREE.MeshStandardMaterial({
    color: 0x222427,
    roughness: 1.0,
    roughnessMap: ironTex.roughnessMap,
    bumpMap: ironTex.bumpMap,
    bumpScale: 0.015,
    metalness: 0.55,
  });

  const steelMat = new THREE.MeshStandardMaterial({
    color: 0xbec5cc,
    roughness: 0.22,
    metalness: 0.92,
  });

  const brassMat = new THREE.MeshStandardMaterial({
    color: 0xd9a841,
    roughness: 0.26,
    metalness: 0.92,
  });

  // Crystal-clear thick blown glass container — refracts opaque letters inside!
  const clearGlass = new THREE.MeshPhysicalMaterial({
    color: 0xf4fbf9,
    metalness: 0.0,
    roughness: 0.055,
    transmission: 0.92,
    ior: 1.48,
    thickness: 0.14,
    attenuationColor: new THREE.Color(0xd7efe8),
    attenuationDistance: 4.8,
    clearcoat: 1.0,
    clearcoatRoughness: 0.03,
    transparent: false,
    side: THREE.FrontSide,
    envMapIntensity: 1.2,
  });

  const R = POSTBOX_DIMS.outerRadius;
  const Ri = POSTBOX_DIMS.innerRadius;

  // ---------------------------------------------------
  // 1. Stepped vermilion-red cast-iron base pedestal
  // ---------------------------------------------------
  const baseProfile = [
    new THREE.Vector2(0, 0),
    new THREE.Vector2(R + 0.085, 0),
    new THREE.Vector2(R + 0.085, 0.055),
    new THREE.Vector2(R + 0.045, 0.09),
    new THREE.Vector2(R + 0.032, 0.19),
    new THREE.Vector2(R + 0.048, 0.225),
    new THREE.Vector2(R + 0.01, 0.245),
    new THREE.Vector2(Ri - 0.02, 0.245),
    new THREE.Vector2(Ri - 0.02, 0.22),
    new THREE.Vector2(0, 0.22),
  ];
  const baseMesh = new THREE.Mesh(new THREE.LatheGeometry(baseProfile, 64), redEnamel);
  baseMesh.castShadow = true;
  baseMesh.receiveShadow = true;
  root.add(baseMesh);

  // Dark felt/wood interior resting floor inside the glass jar
  const interiorFloor = new THREE.Mesh(
    new THREE.CylinderGeometry(Ri + 0.02, Ri + 0.02, 0.03, 48),
    new THREE.MeshStandardMaterial({ color: 0x3b261b, roughness: 0.9, metalness: 0.02 }),
  );
  interiorFloor.position.y = POSTBOX_DIMS.baseTopY + 0.005;
  interiorFloor.receiveShadow = true;
  root.add(interiorFloor);

  // Subtle brass rim accent around floor interior
  const innerFloorRim = new THREE.Mesh(new THREE.TorusGeometry(Ri, 0.014, 10, 64), brassMat);
  innerFloorRim.rotation.x = Math.PI / 2;
  innerFloorRim.position.y = POSTBOX_DIMS.baseTopY + 0.02;
  root.add(innerFloorRim);

  // ---------------------------------------------------
  // 2. Crystal-Clear Transparent Glass Drum Container
  // ---------------------------------------------------
  const glassH = POSTBOX_DIMS.glassTopY - POSTBOX_DIMS.glassBottomY;
  // Open-ended cylinder with a subtle vertical door cutout feel (glass stays crisp & clean all around!)
  const glassDrum = new THREE.Mesh(new THREE.CylinderGeometry(R, R, glassH, 64, 1, true), clearGlass);
  glassDrum.position.y = POSTBOX_DIMS.glassBottomY + glassH / 2;
  glassDrum.name = "glass-container-wall";
  glassDrum.renderOrder = 2;
  root.add(glassDrum);

  // Subtle glass edge thickness rings (gives unmistakable jar-rim refraction cue)
  const rimGlassMat = new THREE.MeshPhysicalMaterial({
    color: 0xdff2ec,
    roughness: 0.12,
    metalness: 0.08,
    transmission: 0.72,
    ior: 1.5,
    thickness: 0.08,
  });
  [0.24, 2.52].forEach((ry) => {
    const rim = new THREE.Mesh(new THREE.TorusGeometry(R - 0.02, 0.026, 12, 64), rimGlassMat);
    rim.rotation.x = Math.PI / 2;
    rim.position.y = ry;
    root.add(rim);
  });

  // Subtle vertical specular softbox sheen cylinder so empty crystal-clear glass reads unmistakably!
  const sheenDrum = new THREE.Mesh(
    new THREE.CylinderGeometry(R + 0.004, R + 0.004, glassH - 0.04, 64, 1, true),
    new THREE.MeshBasicMaterial({
      map: sheenTex,
      transparent: true,
      opacity: 0.52,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    }),
  );
  sheenDrum.position.y = POSTBOX_DIMS.glassBottomY + glassH / 2;
  sheenDrum.renderOrder = 2.5;
  root.add(sheenDrum);

  // Small curved brass nameplate on the red pedestal rim
  const plaque = new THREE.Mesh(
    new THREE.BoxGeometry(0.66, 0.11, 0.025),
    new THREE.MeshStandardMaterial({ map: plaqueTex, roughness: 0.34, metalness: 0.72 }),
  );
  plaque.position.set(0, 0.135, R + 0.055);
  plaque.rotation.x = -0.14;
  root.add(plaque);

  // Subtle vertical specular glass structural seam ribs (back left/right so front stays super open)
  [-2.1, 2.1].forEach((ang) => {
    const rib = new THREE.Mesh(
      new THREE.CylinderGeometry(0.018, 0.018, glassH, 10),
      redEnamel,
    );
    rib.position.set(Math.sin(ang) * (R + 0.005), POSTBOX_DIMS.glassBottomY + glassH / 2, Math.cos(ang) * (R + 0.005));
    rib.castShadow = true;
    root.add(rib);
  });

  // Front curved frosted-enamel "POST + Golden Wings + அஞ்சல்" decal printed on upper glass
  const decalArc = Math.PI * 0.54;
  const decalGeo = new THREE.CylinderGeometry(
    R + 0.012,
    R + 0.012,
    0.92,
    40,
    1,
    true,
    -decalArc / 2,
    decalArc,
  );
  const decalMat = new THREE.MeshStandardMaterial({
    map: decalTex,
    transparent: true,
    opacity: 0.96,
    roughness: 0.35,
    metalness: 0.25,
    depthWrite: false,
  });
  const decalMesh = new THREE.Mesh(decalGeo, decalMat);
  decalMesh.position.y = 1.62;
  decalMesh.renderOrder = 3;
  root.add(decalMesh);

  // ---------------------------------------------------
  // 3. Red Enameled Upper Collar Ring (exact reference lip!)
  // ---------------------------------------------------
  const collarRing = new THREE.Mesh(new THREE.TorusGeometry(R + 0.026, 0.036, 16, 64), redEnamel);
  collarRing.rotation.x = Math.PI / 2;
  collarRing.position.y = 2.08;
  collarRing.castShadow = true;
  root.add(collarRing);

  const upperCollar = new THREE.Mesh(new THREE.CylinderGeometry(R + 0.02, R + 0.02, 0.22, 64), redEnamel);
  upperCollar.position.y = 2.63;
  upperCollar.castShadow = true;
  upperCollar.receiveShadow = true;
  root.add(upperCollar);

  // ---------------------------------------------------
  // 4. Iconic Matte Cast-Iron Black Domed Roof Cap
  // ---------------------------------------------------
  const domeProfile = [
    new THREE.Vector2(R + 0.02, 2.71),
    new THREE.Vector2(R + 0.055, 2.725),
    new THREE.Vector2(R + 0.175, 2.775),
    new THREE.Vector2(R + 0.195, 2.815),
    new THREE.Vector2(R + 0.135, 2.865),
    new THREE.Vector2(R * 0.92, 2.98),
    new THREE.Vector2(R * 0.72, 3.12),
    new THREE.Vector2(R * 0.44, 3.24),
    new THREE.Vector2(R * 0.18, 3.30),
    new THREE.Vector2(0, 3.32),
  ];
  const dome = new THREE.Mesh(new THREE.LatheGeometry(domeProfile, 64), castIron);
  dome.castShadow = true;
  dome.receiveShadow = true;
  root.add(dome);

  // ---------------------------------------------------
  // 5. Real-World Cast-Iron Mail Slot Chute & Hinged Flap
  // ---------------------------------------------------
  const chuteGroup = new THREE.Group();
  chuteGroup.position.set(0, POSTBOX_DIMS.slotCenterY, R - 0.02);
  root.add(chuteGroup);

  // Outer hooded cast-iron frame
  const hoodTop = new THREE.Mesh(new THREE.BoxGeometry(0.92, 0.055, 0.25), castIron);
  hoodTop.position.set(0, 0.11, 0.08);
  hoodTop.rotation.x = 0.22;
  hoodTop.castShadow = true;
  chuteGroup.add(hoodTop);

  const hoodBottom = new THREE.Mesh(new THREE.BoxGeometry(0.92, 0.04, 0.18), castIron);
  hoodBottom.position.set(0, -0.095, 0.05);
  chuteGroup.add(hoodBottom);

  [-0.44, 0.44].forEach((sx) => {
    const side = new THREE.Mesh(new THREE.BoxGeometry(0.055, 0.24, 0.21), castIron);
    side.position.set(sx, 0.0, 0.05);
    side.castShadow = true;
    chuteGroup.add(side);
  });

  // Dark mouth recess plate behind flap
  const mouthBack = new THREE.Mesh(
    new THREE.BoxGeometry(0.84, 0.18, 0.04),
    new THREE.MeshBasicMaterial({ color: 0x0b0b0c }),
  );
  mouthBack.position.set(0, 0.0, -0.04);
  chuteGroup.add(mouthBack);

  // Subtle internal curved metal chute guide ramp leading into the glass jar
  const innerRamp = new THREE.Mesh(new THREE.BoxGeometry(0.76, 0.025, 0.36), darkRedInterior);
  innerRamp.position.set(0, -0.14, -0.18);
  innerRamp.rotation.x = -0.58;
  chuteGroup.add(innerRamp);

  // Hinged mail-slot flap — pivots around TOP hinge axis so negative X swings it INWARD/UP!
  const flapPivot = new THREE.Group();
  flapPivot.position.set(0, 0.085, 0.125);
  chuteGroup.add(flapPivot);

  const flapMesh = new THREE.Mesh(new THREE.BoxGeometry(0.81, 0.175, 0.028), castIron);
  flapMesh.position.set(0, -0.088, 0.0);
  flapMesh.castShadow = true;
  flapPivot.add(flapMesh);

  // Subtle brass grip lip along flap bottom edge
  const flapLip = new THREE.Mesh(new THREE.BoxGeometry(0.32, 0.018, 0.036), brassMat);
  flapLip.position.set(0, -0.165, 0.012);
  flapPivot.add(flapLip);

  // Invisible generous raycast target for mail slot
  const hitSlotTarget = new THREE.Mesh(
    new THREE.BoxGeometry(1.0, 0.34, 0.32),
    new THREE.MeshBasicMaterial({ visible: false }),
  );
  hitSlotTarget.position.set(0, 0, 0.08);
  chuteGroup.add(hitSlotTarget);

  // ---------------------------------------------------
  // 6. Real-World Hinged Lower Door (with transparent glass pane!),
  //    Twin Right Hinges, Left Latch Hasp, Padlock & Brass Key
  // ---------------------------------------------------
  const doorCenterY = POSTBOX_DIMS.doorBottomY + POSTBOX_DIMS.doorHeight / 2;
  const doorZ = R + 0.012;
  const doorHalfW = POSTBOX_DIMS.doorWidth / 2;
  const doorH = POSTBOX_DIMS.doorHeight;

  // Raised molded red door surround frame on the glass cylinder
  const surroundBarT = new THREE.Mesh(new THREE.BoxGeometry(POSTBOX_DIMS.doorWidth + 0.12, 0.06, 0.06), redEnamel);
  surroundBarT.position.set(0, doorCenterY + doorH / 2 + 0.035, doorZ - 0.015);
  root.add(surroundBarT);

  const surroundBarB = new THREE.Mesh(new THREE.BoxGeometry(POSTBOX_DIMS.doorWidth + 0.12, 0.055, 0.06), redEnamel);
  surroundBarB.position.set(0, doorCenterY - doorH / 2 - 0.02, doorZ - 0.015);
  root.add(surroundBarB);

  // Pivot sits strictly at the RIGHT hinge line!
  const doorPivot = new THREE.Group();
  doorPivot.name = "postbox-door-pivot";
  doorPivot.position.set(doorHalfW, doorCenterY, doorZ);
  root.add(doorPivot);

  // Twin right-side barrel hinges (cast iron / red enamel)
  [-doorH * 0.28, doorH * 0.28].forEach((hy) => {
    const barrel = new THREE.Mesh(new THREE.CylinderGeometry(0.036, 0.036, 0.11, 16), redEnamel);
    barrel.position.set(0.015, hy, 0.025);
    barrel.castShadow = true;
    doorPivot.add(barrel);

    const pin = new THREE.Mesh(new THREE.CylinderGeometry(0.016, 0.016, 0.14, 12), steelMat);
    pin.position.set(0.015, hy, 0.025);
    doorPivot.add(pin);
  });

  // Door frame constructed from 4 solid red enameled bars around a CRYSTAL-CLEAR viewing pane
  // so letters resting at the bottom remain visible EVEN when the door is locked!
  const frameThickness = 0.08;
  const frameDepth = 0.052;
  const dOffset = -doorHalfW; // center relative to right hinge

  const dTop = new THREE.Mesh(new THREE.BoxGeometry(POSTBOX_DIMS.doorWidth, frameThickness, frameDepth), redEnamel);
  dTop.position.set(dOffset, doorH / 2 - frameThickness / 2, 0.02);
  dTop.castShadow = true;
  doorPivot.add(dTop);

  const dBottom = new THREE.Mesh(new THREE.BoxGeometry(POSTBOX_DIMS.doorWidth, frameThickness, frameDepth), redEnamel);
  dBottom.position.set(dOffset, -doorH / 2 + frameThickness / 2, 0.02);
  dBottom.castShadow = true;
  doorPivot.add(dBottom);

  const dLeft = new THREE.Mesh(new THREE.BoxGeometry(frameThickness, doorH - frameThickness * 2, frameDepth), redEnamel);
  dLeft.position.set(-POSTBOX_DIMS.doorWidth + frameThickness / 2, 0, 0.02);
  dLeft.castShadow = true;
  doorPivot.add(dLeft);

  const dRight = new THREE.Mesh(new THREE.BoxGeometry(frameThickness, doorH - frameThickness * 2, frameDepth), redEnamel);
  dRight.position.set(-frameThickness / 2, 0, 0.02);
  dRight.castShadow = true;
  doorPivot.add(dRight);

  // Subtle brass corner rivets on door frame
  [
    [-POSTBOX_DIMS.doorWidth + 0.04, doorH / 2 - 0.04],
    [-0.04, doorH / 2 - 0.04],
    [-POSTBOX_DIMS.doorWidth + 0.04, -doorH / 2 + 0.04],
    [-0.04, -doorH / 2 + 0.04],
  ].forEach(([rx, ry]) => {
    const rivet = new THREE.Mesh(new THREE.SphereGeometry(0.012, 10, 8), brassMat);
    rivet.position.set(rx, ry, 0.048);
    doorPivot.add(rivet);
  });

  // Door viewing window pane (thin clear acrylic so lower letters shine through!)
  const paneGeo = new THREE.PlaneGeometry(POSTBOX_DIMS.doorWidth - frameThickness * 2, doorH - frameThickness * 2);
  const paneMat = new THREE.MeshPhysicalMaterial({
    color: 0xf4fbf9,
    transparent: true,
    opacity: 0.14,
    roughness: 0.06,
    metalness: 0.1,
    clearcoat: 1.0,
    side: THREE.DoubleSide,
    depthWrite: false,
  });
  const doorPane = new THREE.Mesh(paneGeo, paneMat);
  doorPane.position.set(dOffset, 0, 0.022);
  doorPivot.add(doorPane);

  // Subtle horizontal black cross-bar latch plate on door left-center
  const haspPivot = new THREE.Group();
  haspPivot.position.set(-POSTBOX_DIMS.doorWidth + 0.03, 0.06, 0.055);
  doorPivot.add(haspPivot);

  const haspBar = new THREE.Mesh(new THREE.BoxGeometry(0.24, 0.085, 0.026), castIron);
  haspBar.position.set(0.07, 0, 0.01);
  haspBar.castShadow = true;
  haspPivot.add(haspBar);

  // Staple loop protruding for padlock shackle
  const stapleLoop = new THREE.Mesh(new THREE.TorusGeometry(0.038, 0.012, 10, 20, Math.PI), castIron);
  stapleLoop.rotation.y = Math.PI / 2;
  stapleLoop.rotation.z = -Math.PI / 2;
  stapleLoop.position.set(0.18, 0, 0.025);
  haspPivot.add(stapleLoop);

  // Hanging Cast-Iron Padlock (mounted right on the door's left latch staple!)
  const padlockPivot = new THREE.Group();
  padlockPivot.name = "postbox-padlock";
  padlockPivot.position.set(-POSTBOX_DIMS.doorWidth + 0.21, 0.025, 0.095);
  doorPivot.add(padlockPivot);

  // Curved steel U-shackle inside padlock
  const shacklePivot = new THREE.Group();
  shacklePivot.position.set(0, -0.02, 0);
  padlockPivot.add(shacklePivot);

  const shackleArc = new THREE.Mesh(new THREE.TorusGeometry(0.058, 0.016, 12, 24, Math.PI), steelMat);
  shackleArc.position.set(0, 0.02, 0);
  shackleArc.castShadow = true;
  shacklePivot.add(shackleArc);

  [-0.058, 0.058].forEach((sx) => {
    const leg = new THREE.Mesh(new THREE.CylinderGeometry(0.016, 0.016, 0.11, 12), steelMat);
    leg.position.set(sx, -0.032, 0);
    leg.castShadow = true;
    shacklePivot.add(leg);
  });

  // Heavy rounded black iron padlock body
  const lockShape = new THREE.Shape();
  const lw = 0.095;
  const lh = 0.105;
  lockShape.moveTo(-lw + 0.02, -lh);
  lockShape.lineTo(lw - 0.02, -lh);
  lockShape.quadraticCurveTo(lw, -lh, lw, -lh + 0.02);
  lockShape.lineTo(lw, lh - 0.02);
  lockShape.quadraticCurveTo(lw, lh, lw - 0.02, lh);
  lockShape.lineTo(-lw + 0.02, lh);
  lockShape.quadraticCurveTo(-lw, lh, -lw, lh - 0.02);
  lockShape.lineTo(-lw, -lh + 0.02);
  lockShape.quadraticCurveTo(-lw, -lh, -lw + 0.02, -lh);

  const lockBodyGeo = new THREE.ExtrudeGeometry(lockShape, {
    depth: 0.075,
    bevelEnabled: true,
    bevelThickness: 0.014,
    bevelSize: 0.012,
    bevelSegments: 3,
  });
  lockBodyGeo.center();
  const lockBody = new THREE.Mesh(lockBodyGeo, castIron);
  lockBody.position.set(0, -0.135, 0);
  lockBody.castShadow = true;
  padlockPivot.add(lockBody);

  // Brass keyhole plate + keyhole cutout recess
  const keyholeCircle = new THREE.Mesh(
    new THREE.CircleGeometry(0.022, 16),
    new THREE.MeshBasicMaterial({ color: 0x090a0c }),
  );
  keyholeCircle.position.set(0, -0.125, 0.054);
  padlockPivot.add(keyholeCircle);

  const keyholeSlot = new THREE.Mesh(
    new THREE.PlaneGeometry(0.017, 0.044),
    new THREE.MeshBasicMaterial({ color: 0x090a0c }),
  );
  keyholeSlot.position.set(0, -0.156, 0.054);
  padlockPivot.add(keyholeSlot);

  // Small brass keyhole collar highlight
  const keyholeRim = new THREE.Mesh(new THREE.TorusGeometry(0.024, 0.004, 8, 20), brassMat);
  keyholeRim.position.set(0, -0.125, 0.053);
  padlockPivot.add(keyholeRim);

  // 3D Vintage Brass Key (appears during Admin unlock animation!)
  const brassKey = new THREE.Group();
  brassKey.name = "admin-brass-key";
  brassKey.visible = false;
  brassKey.position.set(0, -0.135, 0.24);
  padlockPivot.add(brassKey);

  const keyBow = new THREE.Mesh(new THREE.TorusGeometry(0.052, 0.012, 10, 24), brassMat);
  keyBow.position.set(0, 0, 0.14);
  keyBow.rotation.y = Math.PI / 2;
  brassKey.add(keyBow);

  const keyShaft = new THREE.Mesh(new THREE.CylinderGeometry(0.01, 0.01, 0.16, 12), brassMat);
  keyShaft.rotation.x = Math.PI / 2;
  keyShaft.position.set(0, 0, 0.04);
  brassKey.add(keyShaft);

  const keyTeeth = new THREE.Mesh(new THREE.BoxGeometry(0.008, 0.026, 0.045), brassMat);
  keyTeeth.position.set(0, -0.018, -0.02);
  brassKey.add(keyTeeth);

  // Raycast hit targets
  const hitLockTarget = new THREE.Mesh(
    new THREE.BoxGeometry(0.32, 0.36, 0.22),
    new THREE.MeshBasicMaterial({ visible: false }),
  );
  hitLockTarget.position.set(0, -0.09, 0.02);
  padlockPivot.add(hitLockTarget);

  const hitDoorTarget = new THREE.Mesh(
    new THREE.BoxGeometry(POSTBOX_DIMS.doorWidth, doorH, 0.14),
    new THREE.MeshBasicMaterial({ visible: false }),
  );
  hitDoorTarget.position.set(dOffset, 0, 0.02);
  doorPivot.add(hitDoorTarget);

  const dispose = () => {
    ironTex.roughnessMap.dispose();
    ironTex.bumpMap.dispose();
    decalTex.dispose();
    sheenTex.dispose();
    plaqueTex.dispose();
    root.traverse((obj) => {
      if (obj instanceof THREE.Mesh) {
        obj.geometry.dispose();
        const mats = Array.isArray(obj.material) ? obj.material : [obj.material];
        mats.forEach((m) => m.dispose());
      }
    });
  };

  return {
    root,
    flapPivot,
    doorPivot,
    haspPivot,
    padlockPivot,
    shacklePivot,
    brassKey,
    hitLockTarget,
    hitDoorTarget,
    hitSlotTarget,
    dispose,
  };
}
