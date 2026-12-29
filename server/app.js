import express from "express";
import cookieParser from "cookie-parser";
import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import {
  createPasswordRecord,
  DEFAULT_UNLOCK_AT,
  generateOwnerKey,
  getStore,
  verifyPassword,
} from "./storage.js";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const DIST_DIR = path.resolve(__dirname, "..", "dist");

const SESSION_COOKIE = "postbox_admin_session";
const VISITOR_COOKIE = "pb_vid";
const SESSION_TTL_MS = 24 * 60 * 60 * 1000;

const ALLOWED_INKS = new Set([
  "#1a2847", "#232328", "#2b2118", "#5b1a2a", "#184237",
  "#c42d1e", "#d97706", "#1d4f91", "#752c7a", "#c83b6d",
]);
const ALLOWED_PAPERS = new Set(["#fbf8f1", "#f9f6ee", "#fcfaf5", "#f6efe2", "#ffffff"]);

function safeHex(val, fallback) {
  return typeof val === "string" && /^#[0-9a-fA-F]{6}$/.test(val) ? val : fallback;
}

function isValidImageDataUrl(val, maxLen = 2_000_000) {
  if (typeof val !== "string") return false;
  if (val.length > maxLen) return false;
  return /^data:image\/(png|jpeg|jpg|webp);base64,[A-Za-z0-9+/=]+$/.test(val);
}

function isValidStampSrc(val) {
  return typeof val === "string" && /^\/stamps\/(space|travel|anime|vintage)\/[a-z0-9-]+\.jpg$/.test(val);
}

function sanitizeStamp(stamp) {
  if (!stamp || typeof stamp !== "object") {
    return {
      id: "india-2027",
      label: "New Year 2027",
      denomination: "₹15",
      kind: "preset",
      accentColor: "#c82e1e",
      bgColor: "#f7ecda",
    };
  }
  const kind =
    stamp.kind === "upload"
      ? "upload"
      : stamp.kind === "custom"
        ? "custom"
        : stamp.kind === "scrap"
          ? "scrap"
          : "preset";
  return {
    id: String(stamp.id || "india-2027").slice(0, 64),
    label: String(stamp.label || "Stamp").slice(0, 40),
    denomination: String(stamp.denomination || "₹10").slice(0, 12),
    kind,
    accentColor: safeHex(stamp.accentColor, "#c82e1e"),
    bgColor: safeHex(stamp.bgColor, "#f7ecda"),
    icon: typeof stamp.icon === "string" ? stamp.icon.slice(0, 8) : undefined,
    caption: typeof stamp.caption === "string" ? stamp.caption.slice(0, 32) : undefined,
    postmark: typeof stamp.postmark === "string" ? stamp.postmark.slice(0, 32) : undefined,
    imageSrc: isValidStampSrc(stamp.imageSrc) ? stamp.imageSrc : undefined,
    customDataUrl:
      typeof stamp.customDataUrl === "string" && isValidImageDataUrl(stamp.customDataUrl)
        ? stamp.customDataUrl
        : undefined,
  };
}

function toPublicEnvelope(letter) {
  return {
    id: letter.id,
    boxSlug: letter.boxSlug,
    pageCount: letter.pageCount,
    stamp: sanitizeStamp(letter.stamp),
    inkColor: letter.inkColor,
    paperTint: letter.paperTint,
    dropSeed: letter.dropSeed,
    createdAt: letter.createdAt,
  };
}

function ownerCookieName(slug) {
  return `pb_own_${slug.replace(/[^a-z0-9_]/gi, "_").slice(0, 32)}`;
}

async function signOwnerToken(store, slug) {
  const secret = await store.getSessionSecret();
  const payload = Buffer.from(
    JSON.stringify({ role: "owner", slug, iat: Date.now(), exp: Date.now() + SESSION_TTL_MS }),
    "utf8",
  ).toString("base64url");
  const sig = crypto.createHmac("sha256", secret).update(payload).digest("base64url");
  return `${payload}.${sig}`;
}

async function verifyOwnerToken(store, token, slug) {
  if (!token || typeof token !== "string") return false;
  const parts = token.split(".");
  if (parts.length !== 2) return false;
  const [payload, sig] = parts;
  const secret = await store.getSessionSecret();
  const expected = crypto.createHmac("sha256", secret).update(payload).digest("base64url");
  const a = Buffer.from(sig);
  const b = Buffer.from(expected);
  if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) return false;
  try {
    const parsed = JSON.parse(Buffer.from(payload, "base64url").toString("utf8"));
    return parsed.role === "owner" && parsed.slug === slug && Date.now() < parsed.exp;
  } catch {
    return false;
  }
}

function maskOwnerKeyHint(rawKey) {
  const s = String(rawKey || "").trim();
  if (s.length <= 4) return "••••";
  return `${s.slice(0, 3)}••••${s.slice(-2)}`;
}

function isBoxTimeReached(box) {
  return Boolean(box && Date.now() >= Date.parse(box.unlockAt));
}

function isBoxPubliclyUnlocked(box) {
  if (!box || !box.revealPubliclyOnUnlock) return false;
  return isBoxTimeReached(box);
}

function slugify(input) {
  return String(input || "")
    .toLowerCase()
    .trim()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 36);
}

function detectDevice(ua = "") {
  const s = ua.toLowerCase();
  if (/iphone|ipad|ipod/.test(s)) return "iOS";
  if (/android/.test(s)) return "Android";
  if (/windows/.test(s)) return "Windows";
  if (/mac os x/.test(s)) return "macOS";
  if (/linux/.test(s)) return "Linux";
  return "Browser";
}

// ---- Stateless HMAC-SHA256 Admin Session Tokens (serverless-safe!) ----
async function signAdminToken(store) {
  const secret = await store.getSessionSecret();
  const payload = Buffer.from(
    JSON.stringify({ role: "admin", iat: Date.now(), exp: Date.now() + SESSION_TTL_MS }),
    "utf8",
  ).toString("base64url");
  const sig = crypto.createHmac("sha256", secret).update(payload).digest("base64url");
  return `${payload}.${sig}`;
}

async function verifyAdminToken(store, token) {
  if (!token || typeof token !== "string") return false;
  const parts = token.split(".");
  if (parts.length !== 2) return false;
  const [payload, sig] = parts;
  const secret = await store.getSessionSecret();
  const expected = crypto.createHmac("sha256", secret).update(payload).digest("base64url");
  const a = Buffer.from(sig);
  const b = Buffer.from(expected);
  if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) return false;
  try {
    const parsed = JSON.parse(Buffer.from(payload, "base64url").toString("utf8"));
    return parsed.role === "admin" && typeof parsed.exp === "number" && Date.now() < parsed.exp;
  } catch {
    return false;
  }
}

// Rate limiter for login (best-effort in-memory per instance)
const loginAttempts = new Map();
function checkRateLimit(ip) {
  const now = Date.now();
  const recent = (loginAttempts.get(ip) || []).filter((t) => now - t < 60_000);
  if (recent.length >= 12) return false;
  recent.push(now);
  loginAttempts.set(ip, recent);
  return true;
}

// SSE clients (real-time live drops when running persistent server; Vercel gracefully uses polling fallback)
const sseClients = new Set();
function broadcast(eventName, payload) {
  const msg = `event: ${eventName}\ndata: ${JSON.stringify(payload)}\n\n`;
  for (const client of sseClients) {
    try {
      client.res.write(msg);
    } catch {
      sseClients.delete(client);
    }
  }
}

function getOrSetVisitorId(req, res) {
  let vid = req.cookies?.[VISITOR_COOKIE];
  if (!vid || !/^[a-zA-Z0-9_-]{6,32}$/.test(vid)) {
    vid = crypto.randomBytes(6).toString("hex");
    res.cookie(VISITOR_COOKIE, vid, {
      httpOnly: true,
      sameSite: "lax",
      maxAge: 365 * 24 * 60 * 60 * 1000,
      path: "/",
    });
  }
  return vid;
}

async function silentLog(store, req, res, eventType, extra = {}) {
  try {
    const vid = getOrSetVisitorId(req, res);
    await store.logActivity({
      id: `act-${Date.now()}-${crypto.randomBytes(3).toString("hex")}`,
      eventType,
      boxSlug: extra.boxSlug || "main",
      visitorId: vid,
      refCode: typeof extra.refCode === "string" ? extra.refCode.slice(0, 32) : undefined,
      device: detectDevice(req.headers["user-agent"] || ""),
      path: req.path,
      detail: typeof extra.detail === "string" ? extra.detail.slice(0, 120) : undefined,
      createdAt: new Date().toISOString(),
    });
  } catch {
    // never disrupt user experience on logging errors
  }
}

export function createApp() {
  const store = getStore();
  const app = express();
  app.disable("x-powered-by");
  app.use(express.json({ limit: "4.5mb" }));
  app.use(cookieParser());

  // Init store on first request (serverless cold-start safe)
  app.use("/api", async (_req, _res, next) => {
    try {
      await store.init();
      next();
    } catch (err) {
      next(err);
    }
  });

  async function requireAdmin(req, res, next) {
    const ok = await verifyAdminToken(store, req.cookies?.[SESSION_COOKIE]);
    if (!ok) return res.status(401).json({ error: "Admin authentication required" });
    next();
  }

  // ---- Server-Sent Events stream (public metadata ONLY) ----
  app.get("/api/events", (req, res) => {
    const boxSlug = typeof req.query.box === "string" ? slugify(req.query.box) || "main" : "main";
    res.writeHead(200, {
      "Content-Type": "text/event-stream",
      "Cache-Control": "no-cache",
      Connection: "keep-alive",
    });
    res.write(`event: connected\ndata: {"box":"${boxSlug}"}\n\n`);
    const client = { res, boxSlug };
    sseClients.add(client);

    const keepAlive = setInterval(() => {
      try {
        res.write(": ping\n\n");
      } catch {
        clearInterval(keepAlive);
        sseClients.delete(client);
      }
    }, 25_000);

    req.on("close", () => {
      clearInterval(keepAlive);
      sseClients.delete(client);
    });
  });

  // ---- PUBLIC: Fetch a Post Box (metadata only while sealed; full letters after Jan 1, 2027!) ----
  app.get("/api/boxes/:slug", async (req, res) => {
    const slug = slugify(req.params.slug) || "main";
    const box = await store.getBox(slug);
    if (!box) return res.status(404).json({ error: "Post box not found" });

    const refCode = typeof req.query.ref === "string" ? req.query.ref.slice(0, 32) : undefined;
    const track = req.query.silent !== "1";
    if (track) {
      await store.incrementBoxCounter(slug, "views");
      await silentLog(store, req, res, "box_view", {
        boxSlug: slug,
        refCode,
        detail: refCode ? `Referral: ${refCode}` : "Direct visit",
      });
    }

    const boxLetters = await store.listLettersByBox(slug);
    const timeReached = isBoxTimeReached(box);
    const isAdmin = await verifyAdminToken(store, req.cookies?.[SESSION_COOKIE]);
    const isOwner = Boolean(
      box.ownerKeyHash && (await verifyOwnerToken(store, req.cookies?.[ownerCookieName(slug)], slug)),
    );
    const canRead = isAdmin || (timeReached && (box.revealPubliclyOnUnlock || isOwner));

    res.json({
      box: {
        slug: box.slug,
        title: box.title,
        creatorName: box.creatorName,
        greeting: box.greeting,
        refCode: box.refCode,
        unlockAt: box.unlockAt,
        revealPubliclyOnUnlock: box.revealPubliclyOnUnlock,
        requiresOwnerKey: !box.revealPubliclyOnUnlock,
        hasOwnerKey: Boolean(box.ownerKeyHash),
        createdAt: box.createdAt,
      },
      timeReached,
      isOwner,
      isUnlocked: canRead,
      serverNow: new Date().toISOString(),
      total: boxLetters.length,
      // STRICT PRIVACY: never leak ANY letter body, drawing, or sender name unless authorized!
      letters: boxLetters.map((l) =>
        canRead
          ? {
              ...toPublicEnvelope(l),
              pages: l.pages,
              drawings: l.drawings,
              senderName: l.senderName,
            }
          : toPublicEnvelope(l),
      ),
    });
  });

  // ---- OWNER KEY UNLOCK: Creator enters their private key to unlock their own box! ----
  app.post("/api/boxes/:slug/unlock", async (req, res) => {
    const ip = req.ip || req.socket?.remoteAddress || "unknown";
    if (!checkRateLimit(ip)) {
      return res.status(429).json({ error: "Too many attempts. Please wait a minute." });
    }
    const slug = slugify(req.params.slug) || "main";
    const box = await store.getBox(slug);
    if (!box) return res.status(404).json({ error: "Post box not found." });

    const rawKey = typeof req.body?.ownerKey === "string" ? req.body.ownerKey.trim() : "";
    if (!rawKey) return res.status(400).json({ error: "Please enter the secret Owner Key." });

    let valid = false;
    if (box.ownerKeyHash && box.ownerKeySalt) {
      valid = verifyPassword(rawKey, box.ownerKeySalt, box.ownerKeyHash);
    } else if (slug === "main") {
      // Main box is owned by Admin password!
      const adminCfg = await store.getAdminConfig();
      valid = Boolean(adminCfg && verifyPassword(rawKey, adminCfg.salt, adminCfg.hash));
    }

    if (!valid) {
      await silentLog(store, req, res, "lock_clicked", {
        boxSlug: slug,
        detail: "Invalid Owner Key attempt",
      });
      return res.status(401).json({ error: "Incorrect Owner Key. Only the box creator can open this box." });
    }

    const token = await signOwnerToken(store, slug);
    const isSecure = req.secure || req.headers["x-forwarded-proto"] === "https";
    res.cookie(ownerCookieName(slug), token, {
      httpOnly: true,
      sameSite: "lax",
      secure: isSecure,
      maxAge: SESSION_TTL_MS,
      path: "/",
    });

    const timeReached = isBoxTimeReached(box);
    if (!timeReached) {
      await silentLog(store, req, res, "owner_verified", {
        boxSlug: slug,
        detail: "Owner key verified before Jan 1, 2027",
      });
      return res.status(403).json({
        keyValid: true,
        unlocked: false,
        error: "Your Owner Key is verified! This box unlocks sharply on Jan 1, 2027 at 12:00 AM IST.",
        unlockAt: box.unlockAt,
        serverNow: new Date().toISOString(),
      });
    }

    await silentLog(store, req, res, "unlock_opened", {
      boxSlug: slug,
      detail: "Box unlocked with Owner Key",
    });

    const boxLetters = await store.listLettersByBox(slug);
    res.json({
      keyValid: true,
      unlocked: true,
      letters: boxLetters.map((l) => ({
        ...toPublicEnvelope(l),
        pages: l.pages,
        drawings: l.drawings,
        senderName: l.senderName,
      })),
    });
  });

  app.post("/api/boxes/:slug/owner-logout", (req, res) => {
    const slug = slugify(req.params.slug) || "main";
    res.clearCookie(ownerCookieName(slug), { path: "/" });
    res.json({ ok: true });
  });

  // ---- PUBLIC: Read single letter (ONLY allowed when Admin OR unlocked public OR valid Owner!) ----
  app.get("/api/boxes/:slug/letters/:id", async (req, res) => {
    const slug = slugify(req.params.slug) || "main";
    const box = await store.getBox(slug);
    if (!box) return res.status(404).json({ error: "Post box not found" });

    const timeReached = isBoxTimeReached(box);
    const isAdmin = await verifyAdminToken(store, req.cookies?.[SESSION_COOKIE]);
    const isOwner = Boolean(
      box.ownerKeyHash && (await verifyOwnerToken(store, req.cookies?.[ownerCookieName(slug)], slug)),
    );
    const canRead = isAdmin || (timeReached && (box.revealPubliclyOnUnlock || isOwner));

    if (!canRead) {
      return res.status(403).json({
        error: timeReached
          ? "Private box — enter the creator's secret Owner Key to read letters."
          : "This post box is sealed until Jan 1, 2027, 12:00 AM IST.",
        unlockAt: box.unlockAt,
        serverNow: new Date().toISOString(),
        requiresOwnerKey: !box.revealPubliclyOnUnlock,
      });
    }
    const letter = await store.getLetter(req.params.id);
    if (!letter || letter.boxSlug !== slug) return res.status(404).json({ error: "Letter not found" });
    res.json({
      letter: {
        ...toPublicEnvelope(letter),
        pages: letter.pages,
        drawings: letter.drawings,
        senderName: letter.senderName,
      },
    });
  });

  // ---- PUBLIC: Submit a new letter (text + optional pen/crayon drawings + stamp) ----
  app.post("/api/boxes/:slug/letters", async (req, res) => {
    const slug = slugify(req.params.slug) || "main";
    const box = await store.getBox(slug);
    if (!box) return res.status(404).json({ error: "Post box not found" });

    const { pages, drawings, stamp, senderName, inkColor, paperTint, refCode } = req.body || {};
    if (!Array.isArray(pages) || pages.length === 0 || pages.length > 20) {
      return res.status(400).json({ error: "Provide 1 to 20 pages." });
    }
    const cleanPages = pages.map((p) => (typeof p === "string" ? p.slice(0, 6000) : ""));
    const rawDrawings = Array.isArray(drawings) ? drawings.slice(0, cleanPages.length) : [];
    const cleanDrawings = [];
    for (const d of rawDrawings) {
      if (!d) {
        cleanDrawings.push("");
      } else if (typeof d === "string" && isValidImageDataUrl(d, 1_100_000)) {
        cleanDrawings.push(d);
      } else {
        return res.status(400).json({ error: "Invalid drawing image data." });
      }
    }

    const hasText = cleanPages.some((p) => p.trim().length > 0);
    const hasDrawing = cleanDrawings.some((d) => d.length > 0);
    if (!hasText && !hasDrawing) {
      return res.status(400).json({ error: "Please write or draw something before posting." });
    }

    if (stamp?.customDataUrl && !isValidImageDataUrl(stamp.customDataUrl)) {
      return res.status(400).json({ error: "Invalid custom stamp image (PNG/JPEG/WebP under 1.5MB only)." });
    }

    const newLetter = {
      id: `ltr-${Date.now()}-${crypto.randomBytes(4).toString("hex")}`,
      boxSlug: slug,
      pages: cleanPages,
      drawings: cleanDrawings,
      pageCount: cleanPages.length,
      senderName:
        typeof senderName === "string" && senderName.trim()
          ? senderName.trim().slice(0, 80)
          : "Anonymous",
      stamp: sanitizeStamp(stamp),
      inkColor: ALLOWED_INKS.has(inkColor) ? inkColor : "#1a2847",
      paperTint: ALLOWED_PAPERS.has(paperTint) ? paperTint : "#fbf8f1",
      dropSeed: crypto.randomInt(1, 100000),
      refCode: typeof refCode === "string" && refCode.trim() ? refCode.trim().slice(0, 32) : undefined,
      createdAt: new Date().toISOString(),
      isRead: false,
    };

    await store.createLetter(newLetter);
    const boxLetters = await store.listLettersByBox(slug);
    const pub = toPublicEnvelope(newLetter);

    await silentLog(store, req, res, "letter_posted", {
      boxSlug: slug,
      refCode: newLetter.refCode,
      detail: `${newLetter.pageCount} pg · Stamp: ${newLetter.stamp.label}${hasDrawing ? " · +Drawing" : ""}`,
    });

    broadcast("new-letter", pub);
    res.status(201).json({ envelope: pub, total: boxLetters.length });
  });

  // ---- PUBLIC: Create your own private shareable Post Box (generates unique Secret Owner Key!) ----
  app.post("/api/boxes", async (req, res) => {
    const { title, creatorName, greeting, preferredSlug, unlockAt, customOwnerKey } = req.body || {};
    const cleanTitle = String(title || "").trim().slice(0, 60);
    if (cleanTitle.length < 2) {
      return res.status(400).json({ error: "Please enter a name for your post box." });
    }
    let slug = slugify(preferredSlug || cleanTitle) || `box-${crypto.randomBytes(3).toString("hex")}`;
    if (slug === "main" || slug === "admin" || slug === "api") {
      slug = `${slug}-${crypto.randomBytes(2).toString("hex")}`;
    }
    if (await store.getBox(slug)) {
      slug = `${slug}-${crypto.randomBytes(2).toString("hex")}`;
    }

    let safeUnlock = DEFAULT_UNLOCK_AT;
    if (typeof unlockAt === "string") {
      const parsed = Date.parse(unlockAt);
      if (!Number.isNaN(parsed)) {
        safeUnlock = new Date(parsed).toISOString();
      }
    }

    const rawOwnerKey = typeof customOwnerKey === "string" ? customOwnerKey.trim() : "";
    if (rawOwnerKey.length < 4 || rawOwnerKey.length > 32) {
      return res.status(400).json({ error: "Please set a Secret PIN / Key (4 to 32 characters) before creating your box." });
    }
    const keyRec = createPasswordRecord(rawOwnerKey);

    const box = {
      slug,
      title: cleanTitle,
      creatorName: String(creatorName || "Friend").trim().slice(0, 40) || "Friend",
      greeting:
        String(greeting || "").trim().slice(0, 180) ||
        "Write or draw anytime — no closing deadline! Only the box creator's Secret PIN opens on Jan 1, 2027.",
      refCode: crypto.randomBytes(3).toString("hex"),
      ownerKeySalt: keyRec.salt,
      ownerKeyHash: keyRec.hash,
      ownerKeyHint: maskOwnerKeyHint(rawOwnerKey),
      unlockAt: safeUnlock,
      revealPubliclyOnUnlock: false, // STRICT PRIVACY: ONLY creator with Secret PIN can ever open!
      viewsCount: 0,
      sharesCount: 0,
      createdAt: new Date().toISOString(),
    };

    await store.createBox(box);
    await silentLog(store, req, res, "box_created", {
      boxSlug: slug,
      refCode: box.refCode,
      detail: `Created "${box.title}" by ${box.creatorName} (Secret PIN locked)`,
    });

    res.status(201).json({
      box: {
        slug: box.slug,
        title: box.title,
        creatorName: box.creatorName,
        greeting: box.greeting,
        refCode: box.refCode,
        unlockAt: box.unlockAt,
        revealPubliclyOnUnlock: false,
        requiresOwnerKey: true,
        hasOwnerKey: true,
        ownerKeyHint: box.ownerKeyHint,
        createdAt: box.createdAt,
      },
      // Do NOT include raw PIN in share response so it never gets accidentally pasted/shared
      sharePath: `/b/${box.slug}?ref=${box.refCode}`,
    });
  });

  // ---- Silent public interaction tracking (Admin Analytics ONLY) ----
  app.post("/api/boxes/:slug/track", async (req, res) => {
    const slug = slugify(req.params.slug) || "main";
    const allowed = new Set(["lock_clicked", "share_copied", "unlock_opened", "write_started"]);
    const event = allowed.has(req.body?.event) ? req.body.event : null;
    if (!event) return res.status(400).json({ ok: false });

    if (event === "share_copied") {
      await store.incrementBoxCounter(slug, "shares");
    }
    await silentLog(store, req, res, event, {
      boxSlug: slug,
      refCode: typeof req.body?.refCode === "string" ? req.body.refCode : undefined,
      detail: typeof req.body?.detail === "string" ? req.body.detail : undefined,
    });
    res.json({ ok: true });
  });

  // Backwards-compatible public letters route (points to "main" box!)
  app.get("/api/letters/public", async (_req, res) => {
    const list = await store.listLettersByBox("main");
    res.json({ letters: list.map(toPublicEnvelope), total: list.length });
  });

  // ---- ADMIN AUTH ----
  app.get("/api/admin/session", async (req, res) => {
    const ok = await verifyAdminToken(store, req.cookies?.[SESSION_COOKIE]);
    res.json({ authenticated: ok });
  });

  app.post("/api/admin/login", async (req, res) => {
    const ip = req.ip || req.socket?.remoteAddress || "unknown";
    if (!checkRateLimit(ip)) {
      return res.status(429).json({ error: "Too many login attempts. Please wait a minute." });
    }
    const password = typeof req.body?.password === "string" ? req.body.password : "";
    const adminCfg = await store.getAdminConfig();
    if (!password || !adminCfg || !verifyPassword(password, adminCfg.salt, adminCfg.hash)) {
      return res.status(401).json({ error: "Incorrect admin password." });
    }
    const token = await signAdminToken(store);
    const isSecure = req.secure || req.headers["x-forwarded-proto"] === "https";
    res.cookie(SESSION_COOKIE, token, {
      httpOnly: true,
      sameSite: "lax",
      secure: isSecure,
      maxAge: SESSION_TTL_MS,
      path: "/",
    });
    res.json({ authenticated: true });
  });

  app.post("/api/admin/logout", (_req, res) => {
    res.clearCookie(SESSION_COOKIE, { path: "/" });
    res.json({ authenticated: false });
  });

  // ---- PROTECTED ADMIN DASHBOARD ROUTES (ALL return 401 when unauthenticated!) ----
  app.get("/api/admin/overview", requireAdmin, async (_req, res) => {
    const [boxes, allLetters, activity] = await Promise.all([
      store.listBoxes(),
      store.listAllLetters(),
      store.listActivity(150),
    ]);

    const boxSummaries = boxes.map((b) => {
      const boxLetters = allLetters.filter((l) => l.boxSlug === b.slug);
      return {
        slug: b.slug,
        title: b.title,
        creatorName: b.creatorName,
        greeting: b.greeting,
        refCode: b.refCode,
        ownerKeyHint: b.ownerKeyHint || (b.slug === "main" ? "Admin Key" : null),
        hasOwnerKey: Boolean(b.ownerKeyHash),
        unlockAt: b.unlockAt,
        revealPubliclyOnUnlock: b.revealPubliclyOnUnlock,
        viewsCount: b.viewsCount || 0,
        sharesCount: b.sharesCount || 0,
        createdAt: b.createdAt,
        isUnlockedForPublic: isBoxPubliclyUnlocked(b),
        timeReached: isBoxTimeReached(b),
        letterCount: boxLetters.length,
        unreadCount: boxLetters.filter((l) => !l.isRead).length,
      };
    });

    res.json({
      storageMode: store.kind,
      serverNow: new Date().toISOString(),
      stats: {
        totalLetters: allLetters.length,
        unreadLetters: allLetters.filter((l) => !l.isRead).length,
        totalPages: allLetters.reduce((s, l) => s + l.pageCount, 0),
        totalBoxes: boxes.length,
        totalViews: boxes.reduce((s, b) => s + (b.viewsCount || 0), 0),
        totalShares: boxes.reduce((s, b) => s + (b.sharesCount || 0), 0),
      },
      boxes: boxSummaries,
      letters: allLetters,
      activity,
    });
  });

  app.get("/api/admin/letters/:id", requireAdmin, async (req, res) => {
    const letter = await store.getLetter(req.params.id);
    if (!letter) return res.status(404).json({ error: "Letter not found" });
    res.json({ letter });
  });

  app.patch("/api/admin/letters/:id/read", requireAdmin, async (req, res) => {
    const updated = await store.setLetterRead(req.params.id, Boolean(req.body?.isRead));
    if (!updated) return res.status(404).json({ error: "Letter not found" });
    res.json({ letter: updated });
  });

  app.delete("/api/admin/letters/:id", requireAdmin, async (req, res) => {
    const removed = await store.deleteLetter(req.params.id);
    if (!removed) return res.status(404).json({ error: "Letter not found" });
    broadcast("letter-removed", { id: removed.id, boxSlug: removed.boxSlug });
    res.json({ removedId: removed.id });
  });

  app.patch("/api/admin/boxes/:slug", requireAdmin, async (req, res) => {
    const slug = slugify(req.params.slug);
    const patch = {};
    if (typeof req.body?.title === "string") patch.title = req.body.title.trim().slice(0, 60);
    if (typeof req.body?.greeting === "string") patch.greeting = req.body.greeting.trim().slice(0, 180);
    if (typeof req.body?.unlockAt === "string") {
      const parsed = Date.parse(req.body.unlockAt);
      if (!Number.isNaN(parsed)) patch.unlockAt = new Date(parsed).toISOString();
    }
    if (typeof req.body?.revealPubliclyOnUnlock === "boolean") {
      patch.revealPubliclyOnUnlock = req.body.revealPubliclyOnUnlock;
    }
    const updated = await store.updateBox(slug, patch);
    if (!updated) return res.status(404).json({ error: "Box not found" });
    broadcast("box-updated", { slug, unlockAt: updated.unlockAt, isUnlocked: isBoxPubliclyUnlocked(updated) });
    res.json({ box: updated, isUnlockedForPublic: isBoxPubliclyUnlocked(updated) });
  });

  app.post("/api/admin/boxes/:slug/reset-owner-key", requireAdmin, async (req, res) => {
    const slug = slugify(req.params.slug);
    const box = await store.getBox(slug);
    if (!box) return res.status(404).json({ error: "Box not found" });
    const requested = typeof req.body?.newKey === "string" ? req.body.newKey.trim() : "";
    const newKey = requested.length >= 4 && requested.length <= 32 ? requested : generateOwnerKey();
    const rec = createPasswordRecord(newKey);
    await store.updateBox(slug, {
      ownerKeySalt: rec.salt,
      ownerKeyHash: rec.hash,
      ownerKeyHint: maskOwnerKeyHint(newKey),
    });
    res.json({ slug, newOwnerKey: newKey, hint: maskOwnerKeyHint(newKey) });
  });

  app.delete("/api/admin/boxes/:slug", requireAdmin, async (req, res) => {
    const slug = slugify(req.params.slug);
    if (slug === "main") return res.status(400).json({ error: "Cannot delete the main post box." });
    const ok = await store.deleteBox(slug);
    if (!ok) return res.status(404).json({ error: "Box not found" });
    res.json({ deleted: slug });
  });

  app.post("/api/admin/change-password", requireAdmin, async (req, res) => {
    const cur = typeof req.body?.currentPassword === "string" ? req.body.currentPassword : "";
    const next = typeof req.body?.newPassword === "string" ? req.body.newPassword : "";
    const adminCfg = await store.getAdminConfig();
    if (!verifyPassword(cur, adminCfg.salt, adminCfg.hash)) {
      return res.status(401).json({ error: "Current password is incorrect." });
    }
    if (next.length < 6) {
      return res.status(400).json({ error: "New password must be at least 6 characters." });
    }
    await store.setAdminConfig(createPasswordRecord(next));
    res.json({ ok: true });
  });

  // ---- Serve static SPA in local production mode ----
  if (fs.existsSync(DIST_DIR) && !process.env.VERCEL) {
    app.use(express.static(DIST_DIR));
    app.get("/{*splat}", (req, res, next) => {
      if (req.path.startsWith("/api/")) return next();
      res.sendFile(path.join(DIST_DIR, "index.html"));
    });
  }

  return app;
}
