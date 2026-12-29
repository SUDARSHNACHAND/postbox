import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import pg from "pg";

const { Pool } = pg;

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const DATA_DIR = path.join(__dirname, "data");
const STORE_FILE = path.join(DATA_DIR, "store.json");

// Default unlock: January 1, 2027 00:00:00 IST (+05:30)
export const DEFAULT_UNLOCK_AT = process.env.DEFAULT_UNLOCK_AT || "2026-12-31T18:30:00.000Z";

function hashPassword(password, saltHex) {
  const salt = saltHex ? Buffer.from(saltHex, "hex") : crypto.randomBytes(16);
  const derived = crypto.scryptSync(password, salt, 64);
  return { salt: salt.toString("hex"), hash: derived.toString("hex") };
}

export function verifyPassword(password, saltHex, expectedHex) {
  const derived = crypto.scryptSync(password, Buffer.from(saltHex, "hex"), 64);
  const expected = Buffer.from(expectedHex, "hex");
  if (derived.length !== expected.length) return false;
  return crypto.timingSafeEqual(derived, expected);
}

export function createPasswordRecord(password) {
  const { salt, hash } = hashPassword(password);
  return { salt, hash, updatedAt: new Date().toISOString() };
}

export function generateOwnerKey() {
  const chars = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
  const bytes = crypto.randomBytes(8);
  let out = "";
  for (let i = 0; i < 8; i++) out += chars[bytes[i] % chars.length];
  return `PB-${out.slice(0, 4)}-${out.slice(4)}`;
}

function defaultMainBox() {
  return {
    slug: "main",
    title: "Open On 2027 Post Box",
    creatorName: "Host",
    greeting:
      "Write or draw a wish anytime — no closing deadline! Only the box owner with the secret key can open & read starting Jan 1, 2027, 12:00 AM IST.",
    refCode: "open2027",
    ownerKeySalt: null,
    ownerKeyHash: null,
    ownerKeyHint: "Admin Vault Only",
    unlockAt: DEFAULT_UNLOCK_AT,
    revealPubliclyOnUnlock: false,
    viewsCount: 0,
    sharesCount: 0,
    createdAt: new Date().toISOString(),
  };
}

// ============================================================
// LOCAL JSON STORAGE (zero-config local dev / single server)
// ============================================================
function createLocalStore() {
  fs.mkdirSync(DATA_DIR, { recursive: true });

  function atomicWrite(data) {
    const tmp = `${STORE_FILE}.${crypto.randomBytes(6).toString("hex")}.tmp`;
    fs.writeFileSync(tmp, JSON.stringify(data, null, 2), "utf8");
    fs.renameSync(tmp, STORE_FILE);
  }

  let state;
  if (fs.existsSync(STORE_FILE)) {
    try {
      state = JSON.parse(fs.readFileSync(STORE_FILE, "utf8"));
    } catch {
      state = null;
    }
  }
  if (!state) {
    const initialPw = process.env.ADMIN_PASSWORD || "postbox2027";
    state = {
      adminConfig: createPasswordRecord(initialPw),
      sessionSecret: process.env.SESSION_SECRET || crypto.randomBytes(32).toString("hex"),
      boxes: [defaultMainBox()],
      letters: [], // STARTS 100% EMPTY!
      activity: [],
    };
    atomicWrite(state);
  }

  const persist = () => atomicWrite(state);

  return {
    kind: "local-json",
    async init() {},
    async getAdminConfig() {
      return state.adminConfig;
    },
    async setAdminConfig(cfg) {
      state.adminConfig = cfg;
      persist();
    },
    async getSessionSecret() {
      if (process.env.SESSION_SECRET) return process.env.SESSION_SECRET;
      if (!state.sessionSecret) {
        state.sessionSecret = crypto.randomBytes(32).toString("hex");
        persist();
      }
      return state.sessionSecret;
    },
    async getBox(slug) {
      return state.boxes.find((b) => b.slug === slug) || null;
    },
    async listBoxes() {
      return [...state.boxes].sort((a, b) => {
        if (a.slug === "main") return -1;
        if (b.slug === "main") return 1;
        return Date.parse(b.createdAt) - Date.parse(a.createdAt);
      });
    },
    async createBox(box) {
      state.boxes.push(box);
      persist();
      return box;
    },
    async updateBox(slug, patch) {
      const box = state.boxes.find((b) => b.slug === slug);
      if (!box) return null;
      if (typeof patch.title === "string") box.title = patch.title;
      if (typeof patch.greeting === "string") box.greeting = patch.greeting;
      if (typeof patch.unlockAt === "string") box.unlockAt = patch.unlockAt;
      if (typeof patch.revealPubliclyOnUnlock === "boolean") {
        box.revealPubliclyOnUnlock = patch.revealPubliclyOnUnlock;
      }
      if (patch.ownerKeySalt !== undefined) box.ownerKeySalt = patch.ownerKeySalt;
      if (patch.ownerKeyHash !== undefined) box.ownerKeyHash = patch.ownerKeyHash;
      if (patch.ownerKeyHint !== undefined) box.ownerKeyHint = patch.ownerKeyHint;
      persist();
      return box;
    },
    async deleteBox(slug) {
      if (slug === "main") return false;
      const before = state.boxes.length;
      state.boxes = state.boxes.filter((b) => b.slug !== slug);
      state.letters = state.letters.filter((l) => l.boxSlug !== slug);
      persist();
      return state.boxes.length < before;
    },
    async incrementBoxCounter(slug, field) {
      const box = state.boxes.find((b) => b.slug === slug);
      if (!box) return;
      if (field === "views") box.viewsCount = (box.viewsCount || 0) + 1;
      if (field === "shares") box.sharesCount = (box.sharesCount || 0) + 1;
      persist();
    },
    async listLettersByBox(slug) {
      return state.letters.filter((l) => l.boxSlug === slug);
    },
    async listAllLetters() {
      return [...state.letters].sort((a, b) => Date.parse(b.createdAt) - Date.parse(a.createdAt));
    },
    async getLetter(id) {
      return state.letters.find((l) => l.id === id) || null;
    },
    async createLetter(letter) {
      state.letters.push(letter);
      persist();
      return letter;
    },
    async setLetterRead(id, isRead) {
      const ltr = state.letters.find((l) => l.id === id);
      if (!ltr) return null;
      ltr.isRead = Boolean(isRead);
      persist();
      return ltr;
    },
    async deleteLetter(id) {
      const idx = state.letters.findIndex((l) => l.id === id);
      if (idx === -1) return null;
      const [removed] = state.letters.splice(idx, 1);
      persist();
      return removed;
    },
    async logActivity(entry) {
      state.activity.unshift(entry);
      if (state.activity.length > 400) state.activity.length = 400;
      persist();
    },
    async listActivity(limit = 150) {
      return state.activity.slice(0, limit);
    },
  };
}

// ============================================================
// POSTGRES STORAGE (Vercel + Neon / Supabase / Vercel Postgres)
// ============================================================
function createPostgresStore(connectionString) {
  const pool = new Pool({
    connectionString,
    ssl: connectionString.includes("localhost") || connectionString.includes("127.0.0.1")
      ? false
      : { rejectUnauthorized: false },
    max: 5,
  });

  function mapBox(row) {
    if (!row) return null;
    return {
      slug: row.slug,
      title: row.title,
      creatorName: row.creator_name,
      greeting: row.greeting,
      refCode: row.ref_code,
      ownerKeySalt: row.owner_key_salt || null,
      ownerKeyHash: row.owner_key_hash || null,
      ownerKeyHint: row.owner_key_hint || null,
      unlockAt: new Date(row.unlock_at).toISOString(),
      revealPubliclyOnUnlock: Boolean(row.reveal_publicly),
      viewsCount: Number(row.views_count || 0),
      sharesCount: Number(row.shares_count || 0),
      createdAt: new Date(row.created_at).toISOString(),
    };
  }

  function mapLetter(row) {
    if (!row) return null;
    return {
      id: row.id,
      boxSlug: row.box_slug,
      pages: Array.isArray(row.pages) ? row.pages : [],
      drawings: Array.isArray(row.drawings) ? row.drawings : [],
      pageCount: Number(row.page_count || 1),
      senderName: row.sender_name,
      stamp: row.stamp,
      inkColor: row.ink_color,
      paperTint: row.paper_tint,
      dropSeed: Number(row.drop_seed || 1),
      refCode: row.ref_code || undefined,
      isRead: Boolean(row.is_read),
      createdAt: new Date(row.created_at).toISOString(),
    };
  }

  let initialized = false;

  async function init() {
    if (initialized) return;
    await pool.query(`
      CREATE TABLE IF NOT EXISTS app_config (
        key TEXT PRIMARY KEY,
        value JSONB NOT NULL,
        updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
      );
      CREATE TABLE IF NOT EXISTS boxes (
        slug TEXT PRIMARY KEY,
        title TEXT NOT NULL,
        creator_name TEXT NOT NULL DEFAULT 'Host',
        greeting TEXT NOT NULL DEFAULT '',
        ref_code TEXT NOT NULL,
        owner_key_salt TEXT,
        owner_key_hash TEXT,
        owner_key_hint TEXT,
        unlock_at TIMESTAMPTZ NOT NULL,
        reveal_publicly BOOLEAN NOT NULL DEFAULT FALSE,
        views_count INTEGER NOT NULL DEFAULT 0,
        shares_count INTEGER NOT NULL DEFAULT 0,
        created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
      );
      ALTER TABLE boxes ADD COLUMN IF NOT EXISTS owner_key_salt TEXT;
      ALTER TABLE boxes ADD COLUMN IF NOT EXISTS owner_key_hash TEXT;
      ALTER TABLE boxes ADD COLUMN IF NOT EXISTS owner_key_hint TEXT;
      CREATE TABLE IF NOT EXISTS letters (
        id TEXT PRIMARY KEY,
        box_slug TEXT NOT NULL REFERENCES boxes(slug) ON DELETE CASCADE,
        pages JSONB NOT NULL DEFAULT '[]'::jsonb,
        drawings JSONB NOT NULL DEFAULT '[]'::jsonb,
        page_count INTEGER NOT NULL DEFAULT 1,
        sender_name TEXT NOT NULL DEFAULT 'Anonymous',
        stamp JSONB NOT NULL,
        ink_color TEXT NOT NULL DEFAULT '#1a2847',
        paper_tint TEXT NOT NULL DEFAULT '#fbf8f1',
        drop_seed INTEGER NOT NULL,
        ref_code TEXT,
        is_read BOOLEAN NOT NULL DEFAULT FALSE,
        created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
      );
      CREATE TABLE IF NOT EXISTS activity_logs (
        id TEXT PRIMARY KEY,
        event_type TEXT NOT NULL,
        box_slug TEXT,
        visitor_id TEXT,
        ref_code TEXT,
        device TEXT,
        path TEXT,
        detail TEXT,
        created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
      );
    `);

    // Ensure default empty "main" box exists
    const main = defaultMainBox();
    await pool.query(
      `INSERT INTO boxes (slug, title, creator_name, greeting, ref_code, unlock_at, reveal_publicly)
       VALUES ($1,$2,$3,$4,$5,$6,$7)
       ON CONFLICT (slug) DO NOTHING`,
      [main.slug, main.title, main.creatorName, main.greeting, main.refCode, main.unlockAt, main.revealPubliclyOnUnlock],
    );

    // Ensure admin config exists
    const existingCfg = await pool.query(`SELECT value FROM app_config WHERE key = 'admin'`);
    if (existingCfg.rowCount === 0) {
      const cfg = createPasswordRecord(process.env.ADMIN_PASSWORD || "postbox2027");
      await pool.query(`INSERT INTO app_config (key, value) VALUES ('admin', $1::jsonb)`, [JSON.stringify(cfg)]);
    }

    initialized = true;
  }

  return {
    kind: "postgres",
    init,
    async getAdminConfig() {
      await init();
      const res = await pool.query(`SELECT value FROM app_config WHERE key = 'admin'`);
      return res.rows[0]?.value;
    },
    async setAdminConfig(cfg) {
      await init();
      await pool.query(
        `INSERT INTO app_config (key, value, updated_at) VALUES ('admin', $1::jsonb, NOW())
         ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value, updated_at = NOW()`,
        [JSON.stringify(cfg)],
      );
    },
    async getSessionSecret() {
      if (process.env.SESSION_SECRET) return process.env.SESSION_SECRET;
      await init();
      const res = await pool.query(`SELECT value FROM app_config WHERE key = 'session_secret'`);
      if (res.rows[0]?.value?.secret) return res.rows[0].value.secret;
      const secret = crypto.randomBytes(32).toString("hex");
      await pool.query(
        `INSERT INTO app_config (key, value) VALUES ('session_secret', $1::jsonb)
         ON CONFLICT (key) DO NOTHING`,
        [JSON.stringify({ secret })],
      );
      return secret;
    },
    async getBox(slug) {
      await init();
      const res = await pool.query(`SELECT * FROM boxes WHERE slug = $1`, [slug]);
      return mapBox(res.rows[0]);
    },
    async listBoxes() {
      await init();
      const res = await pool.query(
        `SELECT * FROM boxes ORDER BY (slug = 'main') DESC, created_at DESC`,
      );
      return res.rows.map(mapBox);
    },
    async createBox(box) {
      await init();
      const res = await pool.query(
        `INSERT INTO boxes (slug, title, creator_name, greeting, ref_code, owner_key_salt, owner_key_hash, owner_key_hint, unlock_at, reveal_publicly)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10) RETURNING *`,
        [
          box.slug,
          box.title,
          box.creatorName,
          box.greeting,
          box.refCode,
          box.ownerKeySalt || null,
          box.ownerKeyHash || null,
          box.ownerKeyHint || null,
          box.unlockAt,
          Boolean(box.revealPubliclyOnUnlock),
        ],
      );
      return mapBox(res.rows[0]);
    },
    async updateBox(slug, patch) {
      await init();
      const cur = await this.getBox(slug);
      if (!cur) return null;
      const res = await pool.query(
        `UPDATE boxes SET title=$2, greeting=$3, unlock_at=$4, reveal_publicly=$5, owner_key_salt=$6, owner_key_hash=$7, owner_key_hint=$8 WHERE slug=$1 RETURNING *`,
        [
          slug,
          patch.title ?? cur.title,
          patch.greeting ?? cur.greeting,
          patch.unlockAt ?? cur.unlockAt,
          patch.revealPubliclyOnUnlock ?? cur.revealPubliclyOnUnlock,
          patch.ownerKeySalt !== undefined ? patch.ownerKeySalt : cur.ownerKeySalt,
          patch.ownerKeyHash !== undefined ? patch.ownerKeyHash : cur.ownerKeyHash,
          patch.ownerKeyHint !== undefined ? patch.ownerKeyHint : cur.ownerKeyHint,
        ],
      );
      return mapBox(res.rows[0]);
    },
    async deleteBox(slug) {
      if (slug === "main") return false;
      await init();
      const res = await pool.query(`DELETE FROM boxes WHERE slug = $1`, [slug]);
      return (res.rowCount || 0) > 0;
    },
    async incrementBoxCounter(slug, field) {
      await init();
      const col = field === "shares" ? "shares_count" : "views_count";
      await pool.query(`UPDATE boxes SET ${col} = ${col} + 1 WHERE slug = $1`, [slug]);
    },
    async listLettersByBox(slug) {
      await init();
      const res = await pool.query(
        `SELECT * FROM letters WHERE box_slug = $1 ORDER BY created_at ASC`,
        [slug],
      );
      return res.rows.map(mapLetter);
    },
    async listAllLetters() {
      await init();
      const res = await pool.query(`SELECT * FROM letters ORDER BY created_at DESC`);
      return res.rows.map(mapLetter);
    },
    async getLetter(id) {
      await init();
      const res = await pool.query(`SELECT * FROM letters WHERE id = $1`, [id]);
      return mapLetter(res.rows[0]);
    },
    async createLetter(letter) {
      await init();
      const res = await pool.query(
        `INSERT INTO letters (id, box_slug, pages, drawings, page_count, sender_name, stamp, ink_color, paper_tint, drop_seed, ref_code, is_read)
         VALUES ($1,$2,$3::jsonb,$4::jsonb,$5,$6,$7::jsonb,$8,$9,$10,$11,$12) RETURNING *`,
        [
          letter.id,
          letter.boxSlug,
          JSON.stringify(letter.pages),
          JSON.stringify(letter.drawings),
          letter.pageCount,
          letter.senderName,
          JSON.stringify(letter.stamp),
          letter.inkColor,
          letter.paperTint,
          letter.dropSeed,
          letter.refCode || null,
          Boolean(letter.isRead),
        ],
      );
      return mapLetter(res.rows[0]);
    },
    async setLetterRead(id, isRead) {
      await init();
      const res = await pool.query(
        `UPDATE letters SET is_read = $2 WHERE id = $1 RETURNING *`,
        [id, Boolean(isRead)],
      );
      return mapLetter(res.rows[0]);
    },
    async deleteLetter(id) {
      await init();
      const res = await pool.query(`DELETE FROM letters WHERE id = $1 RETURNING *`, [id]);
      return mapLetter(res.rows[0]);
    },
    async logActivity(entry) {
      await init();
      await pool.query(
        `INSERT INTO activity_logs (id, event_type, box_slug, visitor_id, ref_code, device, path, detail)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8)`,
        [entry.id, entry.eventType, entry.boxSlug || null, entry.visitorId || null, entry.refCode || null, entry.device || null, entry.path || null, entry.detail || null],
      );
    },
    async listActivity(limit = 150) {
      await init();
      const res = await pool.query(
        `SELECT * FROM activity_logs ORDER BY created_at DESC LIMIT $1`,
        [Math.min(500, Math.max(1, limit))],
      );
      return res.rows.map((r) => ({
        id: r.id,
        eventType: r.event_type,
        boxSlug: r.box_slug,
        visitorId: r.visitor_id,
        refCode: r.ref_code,
        device: r.device,
        path: r.path,
        detail: r.detail,
        createdAt: new Date(r.created_at).toISOString(),
      }));
    },
  };
}

let cachedStore = null;
export function getStore() {
  if (cachedStore) return cachedStore;
  const dbUrl = process.env.DATABASE_URL || process.env.POSTGRES_URL;
  cachedStore = dbUrl ? createPostgresStore(dbUrl) : createLocalStore();
  return cachedStore;
}
