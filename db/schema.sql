-- PostgreSQL schema for Open On 2027 · அஞ்சல் பெட்டி
-- Compatible with Supabase, Neon, and Vercel Postgres.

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

-- Safe idempotent migration for existing databases:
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

CREATE INDEX IF NOT EXISTS idx_letters_box_created ON letters(box_slug, created_at DESC);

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

CREATE INDEX IF NOT EXISTS idx_activity_created ON activity_logs(created_at DESC);
