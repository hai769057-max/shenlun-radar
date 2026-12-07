import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { DatabaseSync } from 'node:sqlite';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const DATA_DIR = path.resolve(__dirname, '../data');

if (!fs.existsSync(DATA_DIR)) {
  fs.mkdirSync(DATA_DIR, { recursive: true });
}

export const db = new DatabaseSync(path.join(DATA_DIR, 'shenlun_radar.db'));
db.exec('PRAGMA journal_mode = WAL;');
db.exec('PRAGMA foreign_keys = ON;');

export function initSchema() {
  db.exec(`
    CREATE TABLE IF NOT EXISTS news_sources (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      name TEXT NOT NULL,
      url TEXT UNIQUE NOT NULL,
      category TEXT NOT NULL DEFAULT '权威时政',
      enabled INTEGER NOT NULL DEFAULT 1,
      last_run_at TEXT DEFAULT '',
      last_status TEXT DEFAULT 'pending',
      last_message TEXT DEFAULT '尚未同步',
      items_fetched INTEGER DEFAULT 0
    );

    CREATE TABLE IF NOT EXISTS news_items (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      fingerprint TEXT UNIQUE NOT NULL,
      title TEXT NOT NULL,
      summary TEXT NOT NULL DEFAULT '',
      url TEXT NOT NULL,
      source_name TEXT NOT NULL,
      published_at TEXT NOT NULL,
      theme TEXT NOT NULL,
      question_types TEXT NOT NULL,
      official_terms TEXT NOT NULL DEFAULT '[]', -- JSON array
      shenlun_angle TEXT NOT NULL DEFAULT '',
      is_live INTEGER NOT NULL DEFAULT 1,
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS user_sync_state (
      sync_code TEXT NOT NULL,
      item_type TEXT NOT NULL, -- 'bookmark' | 'note' | 'profile' | 'checkin'
      item_key TEXT NOT NULL,
      payload TEXT NOT NULL,
      updated_at TEXT NOT NULL,
      PRIMARY KEY (sync_code, item_type, item_key)
    );

    CREATE INDEX IF NOT EXISTS idx_news_published ON news_items(published_at DESC, id DESC);
    CREATE INDEX IF NOT EXISTS idx_news_theme ON news_items(theme);
    CREATE INDEX IF NOT EXISTS idx_sync_code ON user_sync_state(sync_code);
  `);
}

export function makeNewsFingerprint(title, url = '') {
  const norm = (s) => String(s || '').trim().toLowerCase().replace(/\s+/g, '');
  const base = `${norm(title)}|${norm(url).replace(/^https?:\/\//, '').split('?')[0]}`;
  return crypto.createHash('sha256').update(base).digest('hex').slice(0, 24);
}

export function upsertNewsItem(item) {
  const now = new Date().toISOString();
  const fp = item.fingerprint || makeNewsFingerprint(item.title, item.url);
  const existing = db.prepare('SELECT id FROM news_items WHERE fingerprint = ?').get(fp);
  const termsJson = typeof item.official_terms === 'string'
    ? item.official_terms
    : JSON.stringify(item.official_terms || []);

  if (existing) {
    db.prepare(`
      UPDATE news_items
      SET summary = CASE WHEN ? != '' THEN ? ELSE summary END,
          official_terms = ?,
          theme = ?,
          question_types = ?,
          shenlun_angle = ?
      WHERE id = ?
    `).run(
      item.summary || '',
      item.summary || '',
      termsJson,
      item.theme,
      item.question_types,
      item.shenlun_angle || '',
      existing.id
    );
    return { id: existing.id, inserted: false };
  }

  const res = db.prepare(`
    INSERT INTO news_items (
      fingerprint, title, summary, url, source_name, published_at,
      theme, question_types, official_terms, shenlun_angle, is_live, created_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `).run(
    fp,
    item.title,
    item.summary || '',
    item.url,
    item.source_name,
    item.published_at || now,
    item.theme,
    item.question_types,
    termsJson,
    item.shenlun_angle || '',
    item.is_live ? 1 : 0,
    now
  );
  return { id: Number(res.lastInsertRowid), inserted: true };
}
