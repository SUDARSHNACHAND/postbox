import * as THREE from "three";

/**
 * Models the uploaded luxury black-and-gold rollerball/fountain pen.
 * Origin (0, 0, 0) sits EXACTLY at the nib writing tip so positioning the group
 * places the ink point directly on the ruled paper line.
 */
export function buildLuxuryPen(): THREE.Group {
  const pen = new THREE.Group();
  pen.name = "luxury-pen";

  const blackLacquer = new THREE.MeshPhysicalMaterial({
    color: 0x151618,
    roughness: 0.14,
    metalness: 0.12,
    clearcoat: 1.0,
    clearcoatRoughness: 0.06,
  });

  const chromeMat = new THREE.MeshStandardMaterial({
    color: 0xd9dde2,
    roughness: 0.14,
    metalness: 0.96,
  });

  const goldMat = new THREE.MeshStandardMaterial({
    color: 0xd8b158,
    roughness: 0.24,
    metalness: 0.94,
  });

  // 1. Dark nib ball at (0,0,0)
  const nibTip = new THREE.Mesh(
    new THREE.SphereGeometry(0.0085, 16, 12),
    new THREE.MeshStandardMaterial({ color: 0x0b0c10, roughness: 0.25, metalness: 0.6 }),
  );
  nibTip.position.y = 0.006;
  pen.add(nibTip);

  // 2. Stepped silver nib cone
  const conePts = [
    new THREE.Vector2(0.007, 0.01),
    new THREE.Vector2(0.013, 0.042),
    new THREE.Vector2(0.016, 0.048),
    new THREE.Vector2(0.036, 0.138),
    new THREE.Vector2(0.041, 0.155),
  ];
  const nibCone = new THREE.Mesh(new THREE.LatheGeometry(conePts, 28), chromeMat);
  nibCone.castShadow = true;
  pen.add(nibCone);

  // 3. Matte black tapered grip section
  const gripPts = [
    new THREE.Vector2(0.041, 0.155),
    new THREE.Vector2(0.049, 0.28),
    new THREE.Vector2(0.052, 0.30),
  ];
  const grip = new THREE.Mesh(new THREE.LatheGeometry(gripPts, 28), blackLacquer);
  grip.castShadow = true;
  pen.add(grip);

  // 4. Ribbed chrome grip collar band
  const silverCollar = new THREE.Mesh(new THREE.CylinderGeometry(0.0535, 0.052, 0.046, 28), chromeMat);
  silverCollar.position.y = 0.323;
  silverCollar.castShadow = true;
  pen.add(silverCollar);

  for (let i = 0; i < 4; i++) {
    const groove = new THREE.Mesh(
      new THREE.TorusGeometry(0.054, 0.0022, 8, 28),
      new THREE.MeshStandardMaterial({ color: 0x565a61, roughness: 0.4, metalness: 0.8 }),
    );
    groove.rotation.x = Math.PI / 2;
    groove.position.y = 0.306 + i * 0.011;
    pen.add(groove);
  }

  // 5. Lower glossy black barrel
  const barrel = new THREE.Mesh(new THREE.CylinderGeometry(0.062, 0.0535, 0.56, 32), blackLacquer);
  barrel.position.y = 0.626;
  barrel.castShadow = true;
  pen.add(barrel);

  // 6. Iconic fluted gold center band
  const goldBand = new THREE.Mesh(new THREE.CylinderGeometry(0.066, 0.065, 0.11, 32), goldMat);
  goldBand.position.y = 0.96;
  goldBand.castShadow = true;
  pen.add(goldBand);

  [-0.046, -0.022, 0.022, 0.046].forEach((off) => {
    const ring = new THREE.Mesh(new THREE.TorusGeometry(0.0665, 0.0038, 10, 32), goldMat);
    ring.rotation.x = Math.PI / 2;
    ring.position.y = 0.96 + off;
    pen.add(ring);
  });
  for (let i = 0; i < 16; i++) {
    const ang = (i / 16) * Math.PI * 2;
    const rib = new THREE.Mesh(new THREE.BoxGeometry(0.004, 0.088, 0.004), goldMat);
    rib.position.set(Math.cos(ang) * 0.0665, 0.96, Math.sin(ang) * 0.0665);
    rib.rotation.y = -ang;
    pen.add(rib);
  }

  // 7. Upper glossy black cap body
  const capPts = [
    new THREE.Vector2(0.065, 1.015),
    new THREE.Vector2(0.068, 1.24),
    new THREE.Vector2(0.062, 1.48),
    new THREE.Vector2(0.048, 1.54),
    new THREE.Vector2(0.0, 1.56),
  ];
  const cap = new THREE.Mesh(new THREE.LatheGeometry(capPts, 32), blackLacquer);
  cap.castShadow = true;
  pen.add(cap);

  const finialRing = new THREE.Mesh(new THREE.TorusGeometry(0.052, 0.005, 10, 28), chromeMat);
  finialRing.rotation.x = Math.PI / 2;
  finialRing.position.y = 1.505;
  pen.add(finialRing);

  // 8. Sleek curved chrome pocket clip
  const clipCurve = new THREE.CatmullRomCurve3([
    new THREE.Vector3(0, 1.495, 0.05),
    new THREE.Vector3(0, 1.48, 0.086),
    new THREE.Vector3(0, 1.32, 0.094),
    new THREE.Vector3(0, 1.12, 0.088),
    new THREE.Vector3(0, 1.09, 0.072),
  ]);
  const clip = new THREE.Mesh(new THREE.TubeGeometry(clipCurve, 24, 0.009, 10, false), chromeMat);
  clip.scale.set(1.4, 1, 0.6);
  clip.castShadow = true;
  pen.add(clip);

  return pen;
}

/**
 * Builds a realistic 3D wax crayon (origin at drawing tip 0,0,0) with paper wrapper
 * so switching to Crayon Draw Mode visually swaps the writing instrument in real time!
 */
export function buildWaxCrayon(initialHex = "#c42d1e"): {
  group: THREE.Group;
  setColor: (hex: string) => void;
} {
  const group = new THREE.Group();
  group.name = "wax-crayon";

  const waxMat = new THREE.MeshStandardMaterial({
    color: new THREE.Color(initialHex),
    roughness: 0.62,
    metalness: 0.02,
  });

  const wrapperMat = new THREE.MeshStandardMaterial({
    color: new THREE.Color(initialHex).lerp(new THREE.Color(0xf6efe0), 0.25),
    roughness: 0.85,
    metalness: 0.0,
  });

  const stripeMat = new THREE.MeshStandardMaterial({
    color: 0x1e1d1c,
    roughness: 0.8,
  });

  // Tapered waxy cone tip at origin
  const tipPts = [
    new THREE.Vector2(0.0, 0.0),
    new THREE.Vector2(0.022, 0.015),
    new THREE.Vector2(0.056, 0.14),
    new THREE.Vector2(0.062, 0.2),
  ];
  const tip = new THREE.Mesh(new THREE.LatheGeometry(tipPts, 20), waxMat);
  tip.castShadow = true;
  group.add(tip);

  // Paper wrapper body
  const wrapper = new THREE.Mesh(new THREE.CylinderGeometry(0.064, 0.064, 0.72, 24), wrapperMat);
  wrapper.position.y = 0.56;
  wrapper.castShadow = true;
  group.add(wrapper);

  // Classic double black crayon wrapper stripes
  [0.26, 0.86].forEach((sy) => {
    const band = new THREE.Mesh(new THREE.CylinderGeometry(0.0655, 0.0655, 0.028, 24), stripeMat);
    band.position.y = sy;
    group.add(band);
  });

  // Exposed blunt wax tail end
  const tail = new THREE.Mesh(new THREE.CylinderGeometry(0.061, 0.062, 0.11, 20), waxMat);
  tail.position.y = 0.975;
  tail.castShadow = true;
  group.add(tail);

  const setColor = (hex: string) => {
    waxMat.color.set(hex);
    wrapperMat.color.set(hex).lerp(new THREE.Color(0xf6efe0), 0.25);
  };

  return { group, setColor };
}

/** Decorative vintage brass cup holding colorful wax crayons on the teak desk */
export function buildCrayonHolder(): THREE.Group {
  const holder = new THREE.Group();
  holder.name = "crayon-holder";

  const brassMat = new THREE.MeshStandardMaterial({
    color: 0xc29542,
    roughness: 0.34,
    metalness: 0.85,
  });
  const darkInner = new THREE.MeshStandardMaterial({ color: 0x2b1e14, roughness: 0.9 });

  const cupOuter = new THREE.Mesh(new THREE.CylinderGeometry(0.16, 0.14, 0.24, 24, 1, true), brassMat);
  cupOuter.position.y = 0.12;
  cupOuter.castShadow = true;
  holder.add(cupOuter);

  const cupBase = new THREE.Mesh(new THREE.CylinderGeometry(0.14, 0.14, 0.03, 24), brassMat);
  cupBase.position.y = 0.015;
  holder.add(cupBase);

  const cupInner = new THREE.Mesh(new THREE.CylinderGeometry(0.15, 0.13, 0.22, 24), darkInner);
  cupInner.position.y = 0.11;
  holder.add(cupInner);

  const cupRim = new THREE.Mesh(new THREE.TorusGeometry(0.16, 0.012, 10, 24), brassMat);
  cupRim.rotation.x = Math.PI / 2;
  cupRim.position.y = 0.24;
  holder.add(cupRim);

  // 5 colorful peeking wax crayons
  const colors = ["#c42d1e", "#d97706", "#1d4f91", "#184237", "#c83b6d"];
  colors.forEach((col, i) => {
    const ang = (i / colors.length) * Math.PI * 2 + 0.3;
    const { group: c } = buildWaxCrayon(col);
    c.scale.setScalar(0.38);
    // Invert so tips poke UP out of cup
    c.position.set(Math.cos(ang) * 0.068, 0.44 + (i % 2) * 0.035, Math.sin(ang) * 0.068);
    c.rotation.set(Math.PI + Math.sin(ang) * 0.18, ang, Math.cos(ang) * 0.16);
    holder.add(c);
  });

  return holder;
}

/** Realistic 3D white/crimson vinyl eraser block (origin at bottom rubbing edge) */
export function buildVinylEraser(): THREE.Group {
  const group = new THREE.Group();
  group.name = "vinyl-eraser";

  const rubberMat = new THREE.MeshStandardMaterial({
    color: 0xf7f2e8,
    roughness: 0.88,
    metalness: 0.0,
  });
  const sleeveRed = new THREE.MeshStandardMaterial({
    color: 0xc42d1e,
    roughness: 0.72,
    metalness: 0.04,
  });
  const sleeveBlue = new THREE.MeshStandardMaterial({
    color: 0x1d4f91,
    roughness: 0.72,
    metalness: 0.04,
  });

  // White rubber body protruding from sleeve
  const rubber = new THREE.Mesh(new THREE.BoxGeometry(0.18, 0.36, 0.095), rubberMat);
  rubber.position.set(0, 0.18, 0);
  rubber.castShadow = true;
  group.add(rubber);

  // Paper sleeve covering upper half
  const sleeve = new THREE.Mesh(new THREE.BoxGeometry(0.19, 0.24, 0.104), sleeveBlue);
  sleeve.position.set(0, 0.28, 0);
  sleeve.castShadow = true;
  group.add(sleeve);

  const stripe = new THREE.Mesh(new THREE.BoxGeometry(0.192, 0.055, 0.106), sleeveRed);
  stripe.position.set(0, 0.19, 0);
  group.add(stripe);

  return group;
}
