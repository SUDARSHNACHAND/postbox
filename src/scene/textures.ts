import * as THREE from "three";
import type { StampSpec } from "../types";
import { renderStampToCanvas } from "../stamps/stamps";

export interface RuledPaperRenderResult {
  cursorU: number;
  cursorV: number;
  overflow: boolean;
  lineCount: number;
}

export const PAPER_W = 768;
export const PAPER_H = 990;
const S = PAPER_W / 1024;
const TOP_HEADER = Math.round(152 * S);
const LINE_SPACING = Math.round(52 * S);
const TOTAL_LINES = 21;
const MARGIN_X = Math.round(166 * S);
const TEXT_LEFT = MARGIN_X + Math.round(24 * S);
const TEXT_RIGHT = PAPER_W - Math.round(64 * S);
const MAX_TEXT_W = TEXT_RIGHT - TEXT_LEFT;

/**
 * Draws clean white ruled notebook paper (no watermark), optional typed handwriting,
 * AND optional freehand pen/crayon drawing layer composited cleanly on top!
 */
export function drawRuledPaper(
  canvas: HTMLCanvasElement,
  text: string,
  options: {
    inkColor?: string;
    paperTint?: string;
    pageNumber?: number;
    totalPages?: number;
    showCursorCaret?: boolean;
    drawingCanvas?: HTMLCanvasElement | null;
  } = {},
): RuledPaperRenderResult {
  if (canvas.width !== PAPER_W || canvas.height !== PAPER_H) {
    canvas.width = PAPER_W;
    canvas.height = PAPER_H;
  }
  const ctx = canvas.getContext("2d")!;
  // Always reset composite state so drawing/eraser never leaks into paper rendering!
  ctx.globalCompositeOperation = "source-over";
  ctx.globalAlpha = 1;
  const ink = options.inkColor || "#1a2847";
  const paper = options.paperTint || "#fbf8f1";

  // Base cotton paper fill
  ctx.fillStyle = paper;
  ctx.fillRect(0, 0, PAPER_W, PAPER_H);

  // Warm radial vignette
  const grad = ctx.createRadialGradient(
    PAPER_W * 0.5,
    PAPER_H * 0.45,
    PAPER_W * 0.1,
    PAPER_W * 0.5,
    PAPER_H * 0.5,
    PAPER_H * 0.65,
  );
  grad.addColorStop(0, "rgba(255,255,255,0.25)");
  grad.addColorStop(1, "rgba(130,108,82,0.085)");
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, PAPER_W, PAPER_H);

  // Cotton fiber grain
  ctx.fillStyle = "rgba(120, 96, 70, 0.032)";
  for (let i = 0; i < 420; i++) {
    const gx = (i * 973 + 131) % PAPER_W;
    const gy = (i * 613 + 73) % PAPER_H;
    ctx.fillRect(gx, gy, (i % 5) + 1, 1);
  }

  // Horizontal ruled slate lines
  ctx.strokeStyle = "rgba(56, 62, 72, 0.44)";
  ctx.lineWidth = 1.7;
  for (let i = 0; i <= TOTAL_LINES; i++) {
    const y = TOP_HEADER + i * LINE_SPACING;
    ctx.beginPath();
    ctx.moveTo(0, y);
    ctx.lineTo(PAPER_W, y);
    ctx.stroke();
  }

  // Top header line emphasis
  ctx.strokeStyle = "rgba(42, 48, 58, 0.58)";
  ctx.lineWidth = 2.2;
  ctx.beginPath();
  ctx.moveTo(0, TOP_HEADER);
  ctx.lineTo(PAPER_W, TOP_HEADER);
  ctx.stroke();

  // Vertical left margin line
  ctx.strokeStyle = "rgba(62, 68, 78, 0.5)";
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.moveTo(MARGIN_X, 0);
  ctx.lineTo(MARGIN_X, PAPER_H);
  ctx.stroke();

  // Top header date & page mark
  ctx.fillStyle = "rgba(92, 82, 72, 0.55)";
  ctx.font = `500 ${Math.round(24 * S)}px "Inter", sans-serif`;
  ctx.textAlign = "right";
  ctx.textBaseline = "alphabetic";
  const dateStr = new Date().toLocaleDateString("en-IN", { day: "2-digit", month: "short", year: "numeric" });
  const pgLabel =
    options.totalPages && options.totalPages > 1
      ? `Page ${options.pageNumber || 1} / ${options.totalPages}   •   ${dateStr}`
      : dateStr;
  ctx.fillText(pgLabel, TEXT_RIGHT, TOP_HEADER - Math.round(22 * S));

  // Subtle corner crest (English + Tamil)
  ctx.fillStyle = "rgba(180, 52, 38, 0.36)";
  ctx.font = `600 ${Math.round(18 * S)}px "Playfair Display", Georgia, serif`;
  ctx.textAlign = "left";
  ctx.fillText("POST", Math.round(46 * S), TOP_HEADER - Math.round(22 * S));

  // Faint fold crease indicators
  [PAPER_H / 3, (PAPER_H * 2) / 3].forEach((fy) => {
    const fg = ctx.createLinearGradient(0, fy - 10, 0, fy + 10);
    fg.addColorStop(0, "rgba(0,0,0,0)");
    fg.addColorStop(0.5, "rgba(90,72,50,0.036)");
    fg.addColorStop(1, "rgba(0,0,0,0)");
    ctx.fillStyle = fg;
    ctx.fillRect(0, fy - 10, PAPER_W, 20);
  });

  // Typed handwriting text
  ctx.fillStyle = ink;
  ctx.textAlign = "left";
  ctx.textBaseline = "alphabetic";
  ctx.font = `400 ${Math.round(39 * S)}px "Kalam", "Caveat", "Noto Sans Tamil", cursive, sans-serif`;

  const wrappedLines = wrapLines(ctx, text, MAX_TEXT_W);
  const visibleLines = wrappedLines.slice(0, TOTAL_LINES);
  const overflow = wrappedLines.length > TOTAL_LINES;

  let cursorX = TEXT_LEFT;
  let cursorBaselineY = TOP_HEADER + LINE_SPACING - Math.round(10 * S);

  for (let i = 0; i < visibleLines.length; i++) {
    const line = visibleLines[i];
    const baseline = TOP_HEADER + (i + 1) * LINE_SPACING - Math.round(10 * S);
    ctx.fillText(line, TEXT_LEFT, baseline);
    if (i === visibleLines.length - 1) {
      cursorX = TEXT_LEFT + ctx.measureText(line).width;
      cursorBaselineY = baseline;
    }
  }

  // Composite freehand pen & crayon artwork cleanly over paper!
  if (options.drawingCanvas) {
    ctx.globalCompositeOperation = "source-over";
    ctx.globalAlpha = 1;
    ctx.drawImage(options.drawingCanvas, 0, 0, PAPER_W, PAPER_H);
  }

  // Soft ink caret when typing
  if (options.showCursorCaret && !overflow) {
    ctx.fillStyle = `${ink}b0`;
    ctx.fillRect(cursorX + 2, cursorBaselineY - Math.round(30 * S), 2.5, Math.round(35 * S));
  }

  if (overflow) {
    ctx.fillStyle = "rgba(200, 46, 30, 0.85)";
    ctx.font = `600 ${Math.round(22 * S)}px "Inter", sans-serif`;
    ctx.textAlign = "right";
    ctx.fillText("Page full — click + Add Page to continue →", TEXT_RIGHT, PAPER_H - Math.round(22 * S));
  }

  return {
    cursorU: Math.min(0.95, Math.max(0.05, cursorX / PAPER_W)),
    cursorV: Math.min(0.94, Math.max(0.1, cursorBaselineY / PAPER_H)),
    overflow,
    lineCount: wrappedLines.length,
  };
}

function wrapLines(ctx: CanvasRenderingContext2D, text: string, maxWidth: number): string[] {
  const paragraphs = text.split("\n");
  const lines: string[] = [];

  for (const para of paragraphs) {
    if (para.length === 0) {
      lines.push("");
      continue;
    }
    let current = "";
    const tokens = para.split(/(\s+)/);
    for (const token of tokens) {
      const candidate = current + token;
      if (ctx.measureText(candidate).width <= maxWidth) {
        current = candidate;
      } else {
        if (current.length > 0) {
          lines.push(current.trimEnd());
          current = token.trimStart();
        }
        while (ctx.measureText(current).width > maxWidth && current.length > 1) {
          let cut = current.length - 1;
          while (cut > 1 && ctx.measureText(current.slice(0, cut)).width > maxWidth) {
            cut--;
          }
          lines.push(current.slice(0, cut));
          current = current.slice(cut);
        }
      }
    }
    lines.push(current);
  }
  return lines;
}

/** Outer surface of the folded tri-fold packet (zero Hindi!) */
export function createFoldedPacketTexture(
  paperTint = "#fbf8f1",
  stamp?: StampSpec | null,
  stampImg?: HTMLImageElement,
  withCancel = true,
  includeStampPrinted = true,
): THREE.CanvasTexture {
  const w = 1024;
  const h = 440;
  const canvas = document.createElement("canvas");
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext("2d")!;

  ctx.fillStyle = paperTint;
  ctx.fillRect(0, 0, w, h);

  // Subtle folded edge shading
  const grad = ctx.createLinearGradient(0, 0, 0, h);
  grad.addColorStop(0, "rgba(110,88,62,0.16)");
  grad.addColorStop(0.08, "rgba(255,255,255,0.08)");
  grad.addColorStop(0.92, "rgba(255,255,255,0)");
  grad.addColorStop(1, "rgba(110,88,62,0.18)");
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, w, h);

  // Faint horizontal bleed-through ruled lines
  ctx.strokeStyle = "rgba(80, 92, 110, 0.11)";
  ctx.lineWidth = 1.5;
  for (let y = 52; y < h - 30; y += 44) {
    ctx.beginPath();
    ctx.moveTo(42, y);
    ctx.lineTo(w - 42, y);
    ctx.stroke();
  }

  ctx.strokeStyle = "rgba(92,70,48,0.18)";
  ctx.lineWidth = 2;
  ctx.strokeRect(4, 4, w - 8, h - 8);

  // Header brand in English + Tamil (zero Hindi!)
  ctx.fillStyle = "rgba(155, 42, 32, 0.58)";
  ctx.font = '600 22px "Playfair Display", Georgia, serif';
  ctx.textAlign = "right";
  ctx.fillText("POST BOX  ·  அஞ்சல்", w - 58, 72);

  // Classic address lines
  ctx.strokeStyle = "rgba(70, 62, 54, 0.34)";
  ctx.lineWidth = 1.6;
  [185, 240, 295].forEach((ly) => {
    ctx.beginPath();
    ctx.moveTo(w * 0.42, ly);
    ctx.lineTo(w - 64, ly);
    ctx.stroke();
  });

  ctx.fillStyle = "rgba(70, 58, 46, 0.62)";
  ctx.font = 'italic 28px "Playfair Display", Georgia, serif';
  ctx.textAlign = "left";
  ctx.fillText("To: New Year 2027 Box", w * 0.43, 174);
  ctx.font = '400 24px "Kalam", cursive';
  ctx.fillStyle = "rgba(70, 58, 46, 0.48)";
  ctx.fillText("Sealed until Jan 1, 2027", w * 0.43, 229);

  if (!stamp) {
    ctx.save();
    ctx.setLineDash([8, 6]);
    ctx.strokeStyle = "rgba(200, 46, 30, 0.55)";
    ctx.lineWidth = 2.5;
    ctx.strokeRect(48, 36, 152, 184);
    ctx.fillStyle = "rgba(200, 46, 30, 0.55)";
    ctx.font = '600 18px "Inter", sans-serif';
    ctx.textAlign = "center";
    ctx.fillText("PASTE", 124, 118);
    ctx.fillText("STAMP", 124, 144);
    ctx.restore();
  } else if (includeStampPrinted) {
    const sc = renderStampToCanvas(stamp, 190, 232, {
      includeCancel: false,
      uploadedImg: stampImg,
    });
    ctx.save();
    ctx.translate(128, 134);
    ctx.rotate(-0.04);
    ctx.drawImage(sc, -80, -98, 160, 196);
    ctx.restore();

    if (withCancel) {
      drawPostmark(ctx, 212, 166, stamp.postmark || "TAMIL • 2027");
    }
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 8;
  return tex;
}

function drawPostmark(ctx: CanvasRenderingContext2D, cx: number, cy: number, text: string) {
  ctx.save();
  ctx.translate(cx, cy);
  ctx.rotate(-0.18);
  ctx.strokeStyle = "rgba(182, 34, 28, 0.55)";
  ctx.lineWidth = 2.6;
  ctx.beginPath();
  ctx.arc(0, 0, 56, 0, Math.PI * 2);
  ctx.stroke();
  ctx.lineWidth = 1.6;
  ctx.beginPath();
  ctx.arc(0, 0, 44, 0, Math.PI * 2);
  ctx.stroke();
  ctx.fillStyle = "rgba(182, 34, 28, 0.62)";
  ctx.font = '700 12px "Inter", sans-serif';
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.fillText(text.slice(0, 14), 0, -10);
  const d = new Date();
  ctx.font = '600 11px "Inter", sans-serif';
  ctx.fillText(`${d.getDate().toString().padStart(2, "0")}.${(d.getMonth() + 1).toString().padStart(2, "0")}.${d.getFullYear()}`, 0, 10);
  ctx.strokeStyle = "rgba(182, 34, 28, 0.4)";
  ctx.lineWidth = 2;
  for (let i = -2; i <= 2; i++) {
    ctx.beginPath();
    ctx.moveTo(58, i * 11);
    ctx.bezierCurveTo(84, i * 11 - 6, 106, i * 11 + 6, 134, i * 11);
    ctx.stroke();
  }
  ctx.restore();
}

/**
 * Iconic Post Box front emblem printed on the clear glass cylinder —
 * ZERO Hindi! Clean bold "POST", golden 3-ribbon swoosh wings, and crisp Tamil "அஞ்சல்" + "2027".
 */
export function createPostboxDecalTexture(): THREE.CanvasTexture {
  const w = 1024;
  const h = 640;
  const canvas = document.createElement("canvas");
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext("2d")!;
  ctx.clearRect(0, 0, w, h);

  ctx.save();
  ctx.shadowColor = "rgba(25, 14, 10, 0.55)";
  ctx.shadowBlur = 14;
  ctx.shadowOffsetY = 3;

  // Bold heritage "POST"
  ctx.fillStyle = "#f7f1e4";
  ctx.font = '800 172px "Inter", "Arial Black", sans-serif';
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.fillText("POST", w * 0.5, h * 0.28);

  // Golden 3-ribbon curved swoosh wings
  ctx.lineCap = "round";
  const ribbons = [
    { color: "#f3c753", width: 22, yOff: 0 },
    { color: "#df9d26", width: 16, yOff: 32 },
    { color: "#f9d674", width: 11, yOff: 58 },
  ];
  for (const r of ribbons) {
    ctx.strokeStyle = r.color;
    ctx.lineWidth = r.width;
    ctx.beginPath();
    ctx.moveTo(w * 0.14, h * 0.49 + r.yOff * 0.5);
    ctx.quadraticCurveTo(w * 0.42, h * 0.73 + r.yOff * 0.65, w * 0.86, h * 0.37 + r.yOff * 0.85);
    ctx.stroke();
  }

  // Clean Tamil word "அஞ்சல்" (Post) + "2027"
  ctx.fillStyle = "#f8dc8d";
  ctx.font = '700 62px "Noto Sans Tamil", sans-serif';
  ctx.textAlign = "right";
  ctx.fillText("அஞ்சல்", w * 0.84, h * 0.74);
  ctx.font = '700 34px "Playfair Display", Georgia, serif';
  ctx.fillStyle = "#f7f1e4";
  ctx.fillText("NEW YEAR 2027", w * 0.84, h * 0.87);

  ctx.restore();

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 8;
  return tex;
}

/** Small engraved brass plaque texture mounted on the red pedestal base */
export function createBrassPlaqueTexture(text = "UNLOCKS JAN 1 · 2027"): THREE.CanvasTexture {
  const w = 512;
  const h = 112;
  const canvas = document.createElement("canvas");
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext("2d")!;

  const g = ctx.createLinearGradient(0, 0, w, h);
  g.addColorStop(0, "#b88934");
  g.addColorStop(0.5, "#e6c36c");
  g.addColorStop(1, "#a27426");
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, w, h);

  ctx.strokeStyle = "#4d340f";
  ctx.lineWidth = 4;
  ctx.strokeRect(8, 8, w - 16, h - 16);

  ctx.fillStyle = "#2b1b08";
  ctx.font = '700 28px "Playfair Display", Georgia, serif';
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.fillText(text, w / 2, h / 2 + 1);

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 8;
  return tex;
}

/** Subtle vertical studio softbox highlight texture so clear glass reads vividly even when EMPTY */
export function createGlassSheenTexture(): THREE.CanvasTexture {
  const w = 512;
  const h = 256;
  const canvas = document.createElement("canvas");
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext("2d")!;
  ctx.clearRect(0, 0, w, h);

  const drawStreak = (x: number, width: number, alpha: number) => {
    const g = ctx.createLinearGradient(x - width, 0, x + width, 0);
    g.addColorStop(0, "rgba(255,255,255,0)");
    g.addColorStop(0.5, `rgba(255,255,255,${alpha})`);
    g.addColorStop(1, "rgba(255,255,255,0)");
    ctx.fillStyle = g;
    ctx.fillRect(x - width, 0, width * 2, h);
  };

  drawStreak(96, 26, 0.24);
  drawStreak(138, 9, 0.16);
  drawStreak(392, 34, 0.18);
  drawStreak(432, 10, 0.11);

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  return tex;
}

/** Oiled teak wood desk procedural PBR textures */
export function createWoodTextures(): {
  map: THREE.CanvasTexture;
  roughnessMap: THREE.CanvasTexture;
  bumpMap: THREE.CanvasTexture;
} {
  const size = 1024;
  const colorCanvas = document.createElement("canvas");
  const roughCanvas = document.createElement("canvas");
  const bumpCanvas = document.createElement("canvas");
  colorCanvas.width = roughCanvas.width = bumpCanvas.width = size;
  colorCanvas.height = roughCanvas.height = bumpCanvas.height = size;

  const cCtx = colorCanvas.getContext("2d")!;
  const rCtx = roughCanvas.getContext("2d")!;
  const bCtx = bumpCanvas.getContext("2d")!;

  cCtx.fillStyle = "#7a4d2f";
  cCtx.fillRect(0, 0, size, size);
  rCtx.fillStyle = "#929292";
  rCtx.fillRect(0, 0, size, size);
  bCtx.fillStyle = "#808080";
  bCtx.fillRect(0, 0, size, size);

  const planks = 4;
  const plankH = size / planks;
  for (let p = 0; p < planks; p++) {
    const py = p * plankH;
    const toneShift = (p % 2 === 0 ? 1 : -1) * 10;
    const baseR = 114 + toneShift;
    const baseG = 72 + Math.round(toneShift * 0.65);
    const baseB = 45 + Math.round(toneShift * 0.4);
    cCtx.fillStyle = `rgb(${baseR},${baseG},${baseB})`;
    cCtx.fillRect(0, py, size, plankH);

    for (let g = 0; g < 160; g++) {
      const gy = py + (g / 160) * plankH;
      const dark = Math.sin(g * 0.45 + p * 2.3) * 0.5 + 0.5;
      cCtx.strokeStyle =
        dark > 0.5 ? `rgba(54, 28, 14, ${0.15 + dark * 0.14})` : `rgba(166, 114, 72, ${0.09 + (1 - dark) * 0.08})`;
      cCtx.lineWidth = 1.5 + (g % 3);
      cCtx.beginPath();
      for (let x = 0; x <= size; x += 32) {
        const wave = Math.sin((x / size) * Math.PI * 2 * (1 + (g % 2)) + p * 1.9 + g * 0.12) * 3.5;
        if (x === 0) cCtx.moveTo(x, gy + wave);
        else cCtx.lineTo(x, gy + wave);
      }
      cCtx.stroke();

      const rv = Math.round(122 + dark * 48);
      rCtx.strokeStyle = `rgb(${rv},${rv},${rv})`;
      rCtx.lineWidth = 2;
      rCtx.beginPath();
      rCtx.moveTo(0, gy);
      rCtx.lineTo(size, gy);
      rCtx.stroke();

      const bv = Math.round(118 + (1 - dark) * 28);
      bCtx.strokeStyle = `rgb(${bv},${bv},${bv})`;
      bCtx.lineWidth = 1.5;
      bCtx.beginPath();
      bCtx.moveTo(0, gy);
      bCtx.lineTo(size, gy);
      bCtx.stroke();
    }

    cCtx.fillStyle = "rgba(32, 18, 10, 0.55)";
    cCtx.fillRect(0, py, size, 3);
    bCtx.fillStyle = "rgb(45,45,45)";
    bCtx.fillRect(0, py, size, 3);
  }

  const map = new THREE.CanvasTexture(colorCanvas);
  map.colorSpace = THREE.SRGBColorSpace;
  map.wrapS = map.wrapT = THREE.RepeatWrapping;
  map.repeat.set(2.2, 1.8);
  map.anisotropy = 8;

  const roughnessMap = new THREE.CanvasTexture(roughCanvas);
  roughnessMap.wrapS = roughnessMap.wrapT = THREE.RepeatWrapping;
  roughnessMap.repeat.set(2.2, 1.8);

  const bumpMap = new THREE.CanvasTexture(bumpCanvas);
  bumpMap.wrapS = bumpMap.wrapT = THREE.RepeatWrapping;
  bumpMap.repeat.set(2.2, 1.8);

  return { map, roughnessMap, bumpMap };
}

/** Hammered cast-iron bump & roughness maps */
export function createCastIronTextures(): {
  roughnessMap: THREE.CanvasTexture;
  bumpMap: THREE.CanvasTexture;
} {
  const size = 256;
  const rCanvas = document.createElement("canvas");
  const bCanvas = document.createElement("canvas");
  rCanvas.width = bCanvas.width = size;
  rCanvas.height = bCanvas.height = size;
  const rCtx = rCanvas.getContext("2d")!;
  const bCtx = bCanvas.getContext("2d")!;
  const rImg = rCtx.createImageData(size, size);
  const bImg = bCtx.createImageData(size, size);

  for (let i = 0; i < size * size; i++) {
    const n = (Math.sin(i * 12.9898) * 43758.5453) % 1;
    const v = Math.abs(n);
    const rv = Math.round(145 + v * 65);
    const bv = Math.round(100 + v * 65);
    const idx = i * 4;
    rImg.data[idx] = rImg.data[idx + 1] = rImg.data[idx + 2] = rv;
    rImg.data[idx + 3] = 255;
    bImg.data[idx] = bImg.data[idx + 1] = bImg.data[idx + 2] = bv;
    bImg.data[idx + 3] = 255;
  }
  rCtx.putImageData(rImg, 0, 0);
  bCtx.putImageData(bImg, 0, 0);

  const roughnessMap = new THREE.CanvasTexture(rCanvas);
  roughnessMap.wrapS = roughnessMap.wrapT = THREE.RepeatWrapping;
  roughnessMap.repeat.set(3, 3);

  const bumpMap = new THREE.CanvasTexture(bCanvas);
  bumpMap.wrapS = bumpMap.wrapT = THREE.RepeatWrapping;
  bumpMap.repeat.set(3, 3);

  return { roughnessMap, bumpMap };
}

/** Warm ivory plaster studio backdrop texture with elegant "WELCOME 2027" festive gold embossing */
export function createPlasterBackdropTexture(): THREE.CanvasTexture {
  const w = 1536;
  const h = 1024;
  const canvas = document.createElement("canvas");
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext("2d")!;
  const g = ctx.createRadialGradient(w * 0.5, h * 0.36, 40, w * 0.5, h * 0.5, w * 0.65);
  g.addColorStop(0, "#f9f2e4");
  g.addColorStop(0.55, "#ebe0cc");
  g.addColorStop(1, "#d1c0a5");
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, w, h);

  // Subtle plaster mottling
  for (let i = 0; i < 620; i++) {
    const px = (i * 811) % w;
    const py = (i * 577) % h;
    ctx.fillStyle = i % 2 === 0 ? "rgba(255,255,255,0.065)" : "rgba(130,108,82,0.036)";
    ctx.beginPath();
    ctx.arc(px, py, 12 + (i % 24), 0, Math.PI * 2);
    ctx.fill();
  }

  // Delicate festive golden bokeh sparkle arcs across upper backdrop
  const bokeh = [
    [0.14, 0.2, 18], [0.22, 0.14, 11], [0.3, 0.24, 15], [0.42, 0.12, 9],
    [0.58, 0.14, 12], [0.71, 0.22, 17], [0.81, 0.15, 13], [0.88, 0.26, 20],
    [0.19, 0.34, 8], [0.76, 0.33, 9],
  ];
  bokeh.forEach(([bx, by, r]) => {
    const bg = ctx.createRadialGradient(w * bx, h * by, 0, w * bx, h * by, r * 2.4);
    bg.addColorStop(0, "rgba(255, 224, 138, 0.42)");
    bg.addColorStop(0.5, "rgba(232, 184, 78, 0.16)");
    bg.addColorStop(1, "rgba(232, 184, 78, 0)");
    ctx.fillStyle = bg;
    ctx.beginPath();
    ctx.arc(w * bx, h * by, r * 2.4, 0, Math.PI * 2);
    ctx.fill();
  });

  // Elegant golden curved garland string with tiny warm bulbs
  ctx.strokeStyle = "rgba(150, 108, 42, 0.35)";
  ctx.lineWidth = 2.2;
  ctx.beginPath();
  ctx.moveTo(w * 0.04, h * 0.08);
  ctx.quadraticCurveTo(w * 0.5, h * 0.21, w * 0.96, h * 0.08);
  ctx.stroke();

  for (let i = 1; i <= 17; i++) {
    const t = i / 18;
    const inv = 1 - t;
    const bx = inv * inv * (w * 0.04) + 2 * inv * t * (w * 0.5) + t * t * (w * 0.96);
    const by = inv * inv * (h * 0.08) + 2 * inv * t * (h * 0.21) + t * t * (h * 0.08);
    const lg = ctx.createRadialGradient(bx, by + 5, 1, bx, by + 5, 18);
    lg.addColorStop(0, "rgba(255, 240, 185, 0.95)");
    lg.addColorStop(0.35, "rgba(245, 194, 88, 0.45)");
    lg.addColorStop(1, "rgba(245, 194, 88, 0)");
    ctx.fillStyle = lg;
    ctx.beginPath();
    ctx.arc(bx, by + 5, 18, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = "#fff4cf";
    ctx.beginPath();
    ctx.arc(bx, by + 5, 4.2, 0, Math.PI * 2);
    ctx.fill();
  }

  // Subtle heritage embossed "WELCOME" + giant golden "2027" watermark behind the post box!
  ctx.save();
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.fillStyle = "rgba(182, 128, 42, 0.28)";
  ctx.font = '600 32px "Inter", sans-serif';
  ctx.fillText("W E L C O M E   T O", w * 0.5, h * 0.285);

  const yg = ctx.createLinearGradient(w * 0.3, h * 0.3, w * 0.7, h * 0.46);
  yg.addColorStop(0, "rgba(196, 138, 42, 0.28)");
  yg.addColorStop(0.5, "rgba(222, 174, 72, 0.38)");
  yg.addColorStop(1, "rgba(180, 122, 34, 0.26)");
  ctx.fillStyle = yg;
  ctx.font = '700 220px "Playfair Display", Georgia, serif';
  ctx.fillText("2027", w * 0.5, h * 0.405);

  ctx.fillStyle = "rgba(145, 92, 48, 0.34)";
  ctx.font = '600 26px "Noto Sans Tamil", sans-serif';
  ctx.fillText("இனிய புத்தாண்டு நல்வாழ்த்துக்கள்  ·  Happy New Year", w * 0.5, h * 0.515);
  ctx.restore();

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

/** Soft contact shadow blob texture */
export function createContactShadowTexture(): THREE.CanvasTexture {
  const size = 256;
  const canvas = document.createElement("canvas");
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext("2d")!;
  const g = ctx.createRadialGradient(size / 2, size / 2, size * 0.08, size / 2, size / 2, size * 0.5);
  g.addColorStop(0, "rgba(24, 14, 8, 0.5)");
  g.addColorStop(0.55, "rgba(24, 14, 8, 0.22)");
  g.addColorStop(1, "rgba(24, 14, 8, 0)");
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, size, size);
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}
