import type { StampSpec } from "../types";

export const PRESET_STAMPS: StampSpec[] = [
  {
    id: "india-2027",
    label: "New Year 2027",
    denomination: "₹15",
    kind: "preset",
    accentColor: "#c82e1e",
    bgColor: "#f7ecda",
    postmark: "TAMIL • 2027",
  },
  {
    id: "sakura",
    label: "Sakura Blossom",
    denomination: "10",
    kind: "preset",
    accentColor: "#c83b6d",
    bgColor: "#fceaf1",
    postmark: "NEW YEAR • 27",
  },
  {
    id: "blue-daisy",
    label: "Cobalt Daisy",
    denomination: "15",
    kind: "preset",
    accentColor: "#1d4f91",
    bgColor: "#e6eef8",
    postmark: "AIR MAIL • 27",
  },
  {
    id: "fuji-dawn",
    label: "Mt. Fuji Dawn",
    denomination: "5",
    kind: "preset",
    accentColor: "#b82d4f",
    bgColor: "#f9e3e8",
    postmark: "EXPRESS • 27",
  },
  {
    id: "crimson-temple",
    label: "Crimson Temple",
    denomination: "10",
    kind: "preset",
    accentColor: "#b9382c",
    bgColor: "#faebe5",
    postmark: "FIRST DAY",
  },
  {
    id: "gold-crest",
    label: "Gold Crest",
    denomination: "20",
    kind: "preset",
    accentColor: "#9c6d21",
    bgColor: "#f7eed6",
    postmark: "ROYAL MAIL",
  },
  {
    id: "pine-sea",
    label: "Pine & Sea",
    denomination: "20",
    kind: "preset",
    accentColor: "#1c7c48",
    bgColor: "#e4f2ea",
    postmark: "PRIORITY",
  },
  {
    id: "cranes-ochre",
    label: "Twin Cranes",
    denomination: "100",
    kind: "preset",
    accentColor: "#8f6f36",
    bgColor: "#f5eddc",
    postmark: "REGISTERED",
  },
  {
    id: "cranes-terra",
    label: "Sunset Cranes",
    denomination: "200",
    kind: "preset",
    accentColor: "#c5532c",
    bgColor: "#fbe9df",
    postmark: "SPECIAL",
  },
  {
    id: "cranes-sage",
    label: "Jade Cranes",
    denomination: "100",
    kind: "preset",
    accentColor: "#356d57",
    bgColor: "#e4f0eb",
    postmark: "HERITAGE",
  },
  {
    id: "indigo-wave",
    label: "Indigo Wave",
    denomination: "5",
    kind: "preset",
    accentColor: "#264373",
    bgColor: "#e6ecf5",
    postmark: "SEA MAIL",
  },
  {
    id: "purple-bloom",
    label: "Royal Bloom",
    denomination: "10",
    kind: "preset",
    accentColor: "#752c7a",
    bgColor: "#f3e6f4",
    postmark: "KEEPSAKE",
  },
];

const imageCache = new Map<string, HTMLImageElement>();
const dataUrlCache = new Map<string, string>();

export function getStampDataUrl(stamp: StampSpec): string {
  if (stamp.kind === "scrap" && stamp.imageSrc) {
    return stamp.imageSrc;
  }
  const key =
    stamp.kind === "upload" && stamp.customDataUrl
      ? `${stamp.id}-${stamp.customDataUrl.slice(-24)}-${stamp.denomination}`
      : `${stamp.id}-${stamp.kind}-${stamp.accentColor}-${stamp.bgColor}-${stamp.denomination}-${stamp.icon || ""}-${stamp.caption || ""}`;
  const cached = dataUrlCache.get(key);
  if (cached) return cached;
  const canvas = renderStampToCanvas(stamp, 220, 270, { includeCancel: true });
  const url = canvas.toDataURL("image/png");
  if (stamp.kind !== "upload") dataUrlCache.set(key, url);
  return url;
}

export async function loadStampAssetAsync(stamp: StampSpec): Promise<HTMLImageElement | undefined> {
  const src =
    stamp.kind === "upload" && stamp.customDataUrl
      ? stamp.customDataUrl
      : stamp.kind === "scrap" && stamp.imageSrc
        ? stamp.imageSrc
        : null;
  if (!src) return undefined;
  try {
    return await loadStampImageAsync(src);
  } catch {
    return undefined;
  }
}

export function loadStampImageAsync(dataUrl: string): Promise<HTMLImageElement> {
  const cached = imageCache.get(dataUrl);
  if (cached && cached.complete) return Promise.resolve(cached);
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => {
      imageCache.set(dataUrl, img);
      resolve(img);
    };
    img.onerror = reject;
    img.src = dataUrl;
  });
}

function drawPerforatedPath(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, toothR = 5.5, step = 15) {
  ctx.beginPath();
  // Top edge left->right
  ctx.moveTo(x, y);
  const topCount = Math.max(4, Math.round(w / step));
  const topStep = w / topCount;
  for (let i = 0; i < topCount; i++) {
    const cx = x + (i + 0.5) * topStep;
    ctx.arc(cx, y, toothR, Math.PI, 0, true);
  }
  ctx.lineTo(x + w, y);
  // Right edge top->bottom
  const sideCount = Math.max(4, Math.round(h / step));
  const sideStep = h / sideCount;
  for (let i = 0; i < sideCount; i++) {
    const cy = y + (i + 0.5) * sideStep;
    ctx.arc(x + w, cy, toothR, -Math.PI / 2, Math.PI / 2, true);
  }
  ctx.lineTo(x + w, y + h);
  // Bottom edge right->left
  for (let i = topCount - 1; i >= 0; i--) {
    const cx = x + (i + 0.5) * topStep;
    ctx.arc(cx, y + h, toothR, 0, Math.PI, true);
  }
  ctx.lineTo(x, y + h);
  // Left edge bottom->top
  for (let i = sideCount - 1; i >= 0; i--) {
    const cy = y + (i + 0.5) * sideStep;
    ctx.arc(x, cy, toothR, Math.PI / 2, -Math.PI / 2, true);
  }
  ctx.closePath();
}

export function renderStampToCanvas(
  stamp: StampSpec,
  width = 256,
  height = 312,
  options: { includeCancel?: boolean; uploadedImg?: HTMLImageElement } = {},
): HTMLCanvasElement {
  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext("2d")!;

  const pad = Math.round(width * 0.045);
  const w = width - pad * 2;
  const h = height - pad * 2;
  const toothR = width * 0.022;
  const step = width * 0.068;

  ctx.save();
  // Soft drop shadow on the stamp paper
  ctx.shadowColor = "rgba(38,24,14,0.22)";
  ctx.shadowBlur = width * 0.03;
  ctx.shadowOffsetY = width * 0.014;
  drawPerforatedPath(ctx, pad, pad, w, h, toothR, step);
  ctx.fillStyle = "#faf5e9";
  ctx.fill();
  ctx.restore();

  // Clip inside serrated contour for aged paper grain
  ctx.save();
  drawPerforatedPath(ctx, pad, pad, w, h, toothR, step);
  ctx.clip();

  // subtle aged cotton warmth
  const grad = ctx.createLinearGradient(0, pad, width, height - pad);
  grad.addColorStop(0, "#fcf8ee");
  grad.addColorStop(1, "#efe5cf");
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, width, height);

  // Inner printed artwork area
  const mx = pad + w * 0.09;
  const my = pad + h * 0.075;
  const iw = w * 0.82;
  const ih = h * 0.85;

  ctx.fillStyle = stamp.bgColor || "#f7ecda";
  ctx.fillRect(mx, my, iw, ih);

  ctx.strokeStyle = stamp.accentColor || "#c82e1e";
  ctx.lineWidth = Math.max(2, width * 0.012);
  ctx.strokeRect(mx, my, iw, ih);

  ctx.save();
  ctx.beginPath();
  ctx.rect(mx + 2, my + 2, iw - 4, ih - 4);
  ctx.clip();

  const cachedImg =
    options.uploadedImg ||
    (stamp.kind === "upload" && stamp.customDataUrl ? imageCache.get(stamp.customDataUrl) : undefined) ||
    (stamp.kind === "scrap" && stamp.imageSrc ? imageCache.get(stamp.imageSrc) : undefined);

  if ((stamp.kind === "upload" || stamp.kind === "scrap") && cachedImg) {
    const img = cachedImg;
    // cover crop inside inner rectangle
    const scale = Math.max(iw / img.width, ih / img.height);
    const dw = img.width * scale;
    const dh = img.height * scale;
    ctx.drawImage(img, mx + (iw - dw) / 2, my + (ih - dh) / 2, dw, dh);
    // subtle vintage vignette only for user uploads (keep scrap art true to original!)
    if (stamp.kind === "upload") {
      const vg = ctx.createLinearGradient(mx, my, mx, my + ih);
      vg.addColorStop(0, "rgba(0,0,0,0.22)");
      vg.addColorStop(0.25, "rgba(0,0,0,0)");
      vg.addColorStop(0.75, "rgba(0,0,0,0)");
      vg.addColorStop(1, "rgba(0,0,0,0.38)");
      ctx.fillStyle = vg;
      ctx.fillRect(mx, my, iw, ih);
    }
  } else if (stamp.kind === "custom") {
    drawCustomStampArt(ctx, stamp, mx, my, iw, ih);
  } else {
    drawPresetStampArt(ctx, stamp, mx, my, iw, ih);
  }

  ctx.restore();

  // Outer fine rule inside paper margin
  ctx.strokeStyle = `${stamp.accentColor}66`;
  ctx.lineWidth = 1;
  ctx.strokeRect(mx - 4, my - 4, iw + 8, ih + 8);

  // Subtle vintage paper speckles
  ctx.fillStyle = "rgba(90, 62, 34, 0.06)";
  let seed = hashStr(stamp.id);
  for (let i = 0; i < 60; i++) {
    seed = (seed * 16807) % 2147483647;
    const rx = (seed % 1000) / 1000;
    seed = (seed * 16807) % 2147483647;
    const ry = (seed % 1000) / 1000;
    ctx.fillRect(pad + rx * w, pad + ry * h, 1.5, 1.5);
  }

  // Optional ink cancellation postmark lines (subtle diagonal wave)
  if (options.includeCancel) {
    ctx.save();
    ctx.strokeStyle = "rgba(32, 30, 34, 0.42)";
    ctx.lineWidth = width * 0.009;
    ctx.translate(width * 0.82, height * 0.19);
    ctx.rotate(-0.22);
    ctx.beginPath();
    ctx.arc(0, 0, width * 0.25, 0, Math.PI * 2);
    ctx.stroke();
    ctx.beginPath();
    ctx.arc(0, 0, width * 0.18, 0, Math.PI * 2);
    ctx.stroke();
    ctx.fillStyle = "rgba(32, 30, 34, 0.46)";
    ctx.font = `bold ${Math.round(width * 0.048)}px Inter, sans-serif`;
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillText(stamp.denomination.includes("₹") ? "TAMIL POST" : "POSTMARK", 0, -width * 0.02);
    ctx.font = `${Math.round(width * 0.036)}px Inter, sans-serif`;
    ctx.fillText("2027", 0, width * 0.04);
    ctx.restore();
  }

  ctx.restore();

  // subtle dark tooth outline
  ctx.strokeStyle = "rgba(92,70,45,0.2)";
  ctx.lineWidth = 1;
  drawPerforatedPath(ctx, pad, pad, w, h, toothR, step);
  ctx.stroke();

  return canvas;
}

function drawCustomStampArt(
  ctx: CanvasRenderingContext2D,
  stamp: StampSpec,
  x: number,
  y: number,
  w: number,
  h: number,
) {
  const accent = stamp.accentColor || "#c82e1e";
  // Soft inner radial tint
  const rg = ctx.createRadialGradient(x + w / 2, y + h * 0.48, w * 0.06, x + w / 2, y + h * 0.48, w * 0.65);
  rg.addColorStop(0, "#ffffff");
  rg.addColorStop(1, stamp.bgColor || "#f7ecda");
  ctx.fillStyle = rg;
  ctx.fillRect(x, y, w, h);

  // Decorative inner arch
  ctx.strokeStyle = accent;
  ctx.lineWidth = 1.6;
  ctx.strokeRect(x + w * 0.07, y + h * 0.06, w * 0.86, h * 0.88);

  // Central icon/emblem
  ctx.font = `${Math.round(w * 0.4)}px "Apple Color Emoji", "Segoe UI Emoji", "Noto Color Emoji", sans-serif`;
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.fillText(stamp.icon || "✉", x + w / 2, y + h * 0.46);

  // Header caption
  ctx.fillStyle = accent;
  ctx.font = `700 ${Math.round(w * 0.085)}px "Playfair Display", Georgia, serif`;
  ctx.fillText((stamp.caption || "CUSTOM POST").toUpperCase().slice(0, 14), x + w / 2, y + h * 0.14);

  // Footer band
  ctx.fillStyle = accent;
  ctx.fillRect(x, y + h * 0.78, w, h * 0.22);
  ctx.fillStyle = "#faf5e9";
  ctx.font = `700 ${Math.round(w * 0.17)}px "Playfair Display", Georgia, serif`;
  ctx.textAlign = "left";
  ctx.fillText(stamp.denomination || "₹10", x + w * 0.08, y + h * 0.89);
  ctx.font = `600 ${Math.round(w * 0.075)}px Inter, sans-serif`;
  ctx.textAlign = "right";
  ctx.fillText(stamp.label.toUpperCase().slice(0, 10), x + w * 0.92, y + h * 0.89);
}

function drawPresetStampArt(
  ctx: CanvasRenderingContext2D,
  stamp: StampSpec,
  x: number,
  y: number,
  w: number,
  h: number,
) {
  const c = stamp.accentColor;

  // Solid poster fill for certain stamps
  if (["sakura", "blue-daisy", "fuji-dawn", "crimson-temple", "purple-bloom"].includes(stamp.id)) {
    ctx.fillStyle = c;
    ctx.fillRect(x, y, w, h);
  }

  switch (stamp.id) {
    case "india-2027": {
      ctx.fillStyle = "#c82e1e";
      ctx.fillRect(x, y, w, h * 0.2);
      ctx.fillStyle = "#f7ecda";
      ctx.font = `700 ${Math.round(w * 0.105)}px "Playfair Display", Georgia, serif`;
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      ctx.fillText("POST • 2027", x + w / 2, y + h * 0.1);

      // Sunburst
      ctx.save();
      ctx.translate(x + w / 2, y + h * 0.5);
      for (let i = 0; i < 16; i++) {
        ctx.rotate(Math.PI / 8);
        ctx.fillStyle = i % 2 === 0 ? "#d9a43d44" : "transparent";
        ctx.beginPath();
        ctx.moveTo(0, 0);
        ctx.lineTo(-w * 0.07, -h * 0.34);
        ctx.lineTo(w * 0.07, -h * 0.34);
        ctx.closePath();
        ctx.fill();
      }
      ctx.restore();

      // Golden swoosh wings
      ctx.strokeStyle = "#d49c2f";
      ctx.lineCap = "round";
      for (let i = 0; i < 3; i++) {
        ctx.lineWidth = w * (0.045 - i * 0.008);
        ctx.beginPath();
        ctx.moveTo(x + w * 0.12, y + h * (0.55 + i * 0.045));
        ctx.quadraticCurveTo(x + w * 0.42, y + h * (0.7 + i * 0.03), x + w * 0.88, y + h * (0.37 + i * 0.05));
        ctx.stroke();
      }
      // Ashoka chakra-inspired small circle
      ctx.strokeStyle = "#c82e1e";
      ctx.lineWidth = 2.5;
      ctx.beginPath();
      ctx.arc(x + w / 2, y + h * 0.36, w * 0.13, 0, Math.PI * 2);
      ctx.stroke();
      ctx.fillStyle = "#c82e1e";
      ctx.font = `700 ${Math.round(w * 0.14)}px "Playfair Display", Georgia, serif`;
      ctx.fillText("2027", x + w / 2, y + h * 0.78);
      break;
    }

    case "sakura": {
      // Branch
      ctx.strokeStyle = "#4d172c";
      ctx.lineWidth = w * 0.04;
      ctx.lineCap = "round";
      ctx.beginPath();
      ctx.moveTo(x + w * 0.9, y + h * 0.06);
      ctx.bezierCurveTo(x + w * 0.65, y + h * 0.35, x + w * 0.45, y + h * 0.45, x + w * 0.15, y + h * 0.68);
      ctx.stroke();
      // Blossoms
      const blossoms = [
        [0.36, 0.36, 0.13],
        [0.58, 0.25, 0.11],
        [0.24, 0.56, 0.1],
        [0.64, 0.66, 0.14],
        [0.44, 0.75, 0.1],
      ];
      for (const [bx, by, br] of blossoms) {
        drawFlower(ctx, x + w * bx, y + h * by, w * br, 5, "#ffe6ef", "#9e2550");
      }
      break;
    }

    case "blue-daisy": {
      ctx.strokeStyle = "#7ec495";
      ctx.lineWidth = w * 0.032;
      ctx.beginPath();
      ctx.moveTo(x + w * 0.34, y + h * 0.56);
      ctx.quadraticCurveTo(x + w * 0.28, y + h * 0.78, x + w * 0.42, y + h * 0.95);
      ctx.stroke();
      ctx.beginPath();
      ctx.moveTo(x + w * 0.68, y + h * 0.34);
      ctx.quadraticCurveTo(x + w * 0.74, y + h * 0.6, x + w * 0.52, y + h * 0.95);
      ctx.stroke();
      drawFlower(ctx, x + w * 0.36, y + h * 0.52, w * 0.24, 14, "#ffffff", "#d9a23b");
      drawFlower(ctx, x + w * 0.68, y + h * 0.32, w * 0.21, 14, "#f4f8ff", "#d9a23b");
      break;
    }

    case "fuji-dawn": {
      // Sun halo
      ctx.fillStyle = "#fce1e6";
      ctx.beginPath();
      ctx.arc(x + w / 2, y + h * 0.3, w * 0.19, 0, Math.PI * 2);
      ctx.fill();
      // Decorative frame lines
      ctx.strokeStyle = "#fce1e6cc";
      ctx.lineWidth = 2;
      ctx.strokeRect(x + w * 0.07, y + h * 0.07, w * 0.86, h * 0.86);
      // Mountain
      ctx.fillStyle = "#7f1733";
      ctx.beginPath();
      ctx.moveTo(x + w * 0.08, y + h * 0.78);
      ctx.quadraticCurveTo(x + w * 0.4, y + h * 0.58, x + w * 0.44, y + h * 0.46);
      ctx.lineTo(x + w * 0.56, y + h * 0.46);
      ctx.quadraticCurveTo(x + w * 0.6, y + h * 0.58, x + w * 0.92, y + h * 0.78);
      ctx.closePath();
      ctx.fill();
      // Snow cap
      ctx.fillStyle = "#fff5f7";
      ctx.beginPath();
      ctx.moveTo(x + w * 0.44, y + h * 0.46);
      ctx.lineTo(x + w * 0.56, y + h * 0.46);
      ctx.lineTo(x + w * 0.63, y + h * 0.55);
      ctx.lineTo(x + w * 0.55, y + h * 0.53);
      ctx.lineTo(x + w * 0.5, y + h * 0.57);
      ctx.lineTo(x + w * 0.44, y + h * 0.53);
      ctx.lineTo(x + w * 0.37, y + h * 0.55);
      ctx.closePath();
      ctx.fill();
      break;
    }

    case "crimson-temple": {
      ctx.fillStyle = "#f9dcd0";
      ctx.fillRect(x + w * 0.06, y + h * 0.24, w * 0.88, h * 0.5);
      // Pagoda tiers
      ctx.fillStyle = "#912217";
      for (let t = 0; t < 3; t++) {
        const ty = y + h * (0.36 + t * 0.13);
        const tw = w * (0.42 + t * 0.14);
        ctx.beginPath();
        ctx.moveTo(x + w / 2 - tw / 2, ty);
        ctx.lineTo(x + w / 2 + tw / 2, ty);
        ctx.lineTo(x + w / 2 + tw * 0.34, ty - h * 0.06);
        ctx.lineTo(x + w / 2 - tw * 0.34, ty - h * 0.06);
        ctx.closePath();
        ctx.fill();
        ctx.fillRect(x + w / 2 - tw * 0.28, ty, tw * 0.56, h * 0.08);
      }
      break;
    }

    case "gold-crest": {
      ctx.strokeStyle = c;
      ctx.lineWidth = 3;
      ctx.strokeRect(x + w * 0.08, y + h * 0.18, w * 0.84, h * 0.62);
      drawFlower(ctx, x + w / 2, y + h * 0.49, w * 0.24, 16, "#b9862d", "#f7eed6");
      break;
    }

    case "pine-sea": {
      // Sky stripes
      ctx.fillStyle = "#e6f5ed";
      ctx.fillRect(x, y, w, h);
      // Waves
      ctx.fillStyle = "#2b78a4";
      ctx.fillRect(x, y + h * 0.65, w, h * 0.35);
      // Pine trunk & canopy
      ctx.strokeStyle = "#563b29";
      ctx.lineWidth = w * 0.075;
      ctx.lineCap = "round";
      ctx.beginPath();
      ctx.moveTo(x + w * 0.32, y + h * 0.82);
      ctx.quadraticCurveTo(x + w * 0.58, y + h * 0.56, x + w * 0.46, y + h * 0.32);
      ctx.stroke();
      ctx.fillStyle = "#176f40";
      [
        [0.44, 0.26, 0.26],
        [0.28, 0.42, 0.2],
        [0.64, 0.38, 0.2],
        [0.54, 0.52, 0.16],
      ].forEach(([cx, cy, cr]) => {
        ctx.beginPath();
        ctx.ellipse(x + w * cx, y + h * cy, w * cr, h * cr * 0.46, 0, 0, Math.PI * 2);
        ctx.fill();
      });
      break;
    }

    case "cranes-ochre":
    case "cranes-terra":
    case "cranes-sage": {
      ctx.fillStyle = c;
      ctx.fillRect(x, y, w, h);
      // Globe arc
      ctx.strokeStyle = "#f9f1decc";
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.arc(x + w * 0.3, y + h * 0.78, w * 0.32, -Math.PI * 0.6, Math.PI * 0.2);
      ctx.stroke();
      // Stylized twin cranes gliding
      drawCrane(ctx, x + w * 0.54, y + h * 0.36, w * 0.24, "#faf3e4");
      drawCrane(ctx, x + w * 0.36, y + h * 0.54, w * 0.21, "#f2e7ce");
      break;
    }

    case "indigo-wave": {
      ctx.fillStyle = "#e8eef7";
      ctx.fillRect(x, y, w, h);
      ctx.strokeStyle = c;
      ctx.lineWidth = 2.5;
      for (let row = 0; row < 5; row++) {
        const wy = y + h * (0.28 + row * 0.11);
        ctx.beginPath();
        ctx.moveTo(x, wy);
        for (let col = 0; col <= 4; col++) {
          ctx.quadraticCurveTo(x + w * (col * 0.25 + 0.12), wy - h * 0.08, x + w * (col + 1) * 0.25, wy);
        }
        ctx.stroke();
      }
      ctx.fillStyle = c;
      ctx.beginPath();
      ctx.arc(x + w / 2, y + h * 0.44, w * 0.2, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = "#f7f3ea";
      drawFlower(ctx, x + w / 2, y + h * 0.44, w * 0.14, 12, "#f7f3ea", c);
      break;
    }

    case "purple-bloom": {
      for (let i = 0; i < 6; i++) {
        const bx = x + w * (0.22 + (i % 2) * 0.52);
        const by = y + h * (0.24 + Math.floor(i / 2) * 0.22);
        drawFlower(ctx, bx, by, w * 0.15, 8, "#f0d4f2", "#521857");
      }
      drawFlower(ctx, x + w / 2, y + h * 0.48, w * 0.18, 12, "#fff0ff", "#d9a23b");
      break;
    }
  }

  // Denomination + header label (consistent crisp typographic layer)
  const darkBg = ["sakura", "blue-daisy", "fuji-dawn", "crimson-temple", "purple-bloom", "cranes-ochre", "cranes-terra", "cranes-sage"].includes(
    stamp.id,
  );
  ctx.fillStyle = darkBg ? "#fffaf2" : stamp.accentColor;
  ctx.font = `700 ${Math.round(w * 0.18)}px "Playfair Display", Georgia, serif`;
  ctx.textAlign = "left";
  ctx.textBaseline = "bottom";
  ctx.fillText(stamp.denomination, x + w * 0.07, y + h * 0.96);

  if (stamp.id !== "india-2027") {
    ctx.font = `600 ${Math.round(w * 0.072)}px Inter, sans-serif`;
    ctx.textAlign = "right";
    ctx.textBaseline = "top";
    ctx.fillText(stamp.label.toUpperCase().slice(0, 12), x + w * 0.93, y + h * 0.045);
  }
}

function drawFlower(
  ctx: CanvasRenderingContext2D,
  cx: number,
  cy: number,
  r: number,
  petals: number,
  petalColor: string,
  centerColor: string,
) {
  ctx.save();
  ctx.translate(cx, cy);
  ctx.fillStyle = petalColor;
  for (let i = 0; i < petals; i++) {
    ctx.rotate((Math.PI * 2) / petals);
    ctx.beginPath();
    ctx.ellipse(r * 0.56, 0, r * 0.44, r * (petals > 8 ? 0.14 : 0.28), 0, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.fillStyle = centerColor;
  ctx.beginPath();
  ctx.arc(0, 0, r * 0.26, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();
}

function drawCrane(ctx: CanvasRenderingContext2D, x: number, y: number, s: number, color: string) {
  ctx.save();
  ctx.translate(x, y);
  ctx.fillStyle = color;
  ctx.beginPath();
  // body + wings silhouette
  ctx.moveTo(-s * 1.1, 0);
  ctx.quadraticCurveTo(-s * 0.3, -s * 0.18, s * 0.9, -s * 0.1);
  ctx.quadraticCurveTo(s * 0.25, s * 0.18, -s * 0.2, s * 0.12);
  ctx.lineTo(-s * 1.1, 0);
  ctx.fill();
  // raised wing
  ctx.beginPath();
  ctx.moveTo(-s * 0.1, 0);
  ctx.quadraticCurveTo(s * 0.1, -s * 0.9, s * 0.85, -s * 0.68);
  ctx.quadraticCurveTo(s * 0.35, -s * 0.2, s * 0.18, 0);
  ctx.fill();
  ctx.restore();
}

function hashStr(s: string): number {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return Math.abs(h) + 7;
}
