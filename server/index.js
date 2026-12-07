import http from 'node:http';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { db, initSchema } from './db.js';
import {
  QUESTION_TYPES,
  SHENLUN_THEMES,
  STANDARD_PHRASES,
  generateModulePack,
} from './data/modulesData.js';
import { MEETINGS, computeMeetingConsensus } from './data/meetingsData.js';
import { PROVINCES } from './data/provincesData.js';
import { seedNewsDatabase, syncOnlineNews } from './newsSync.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const PUBLIC_DIR = path.resolve(__dirname, '../public');
const PORT = Number(process.env.PORT) || 3680;
const HOST = process.env.HOST || '0.0.0.0';

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.ico': 'image/x-icon',
};

function getLanUrls() {
  const urls = [`http://127.0.0.1:${PORT}`];
  const nets = os.networkInterfaces();
  for (const list of Object.values(nets)) {
    for (const iface of list || []) {
      if (iface.family === 'IPv4' && !iface.internal) {
        urls.push(`http://${iface.address}:${PORT}`);
      }
    }
  }
  return Array.from(new Set(urls));
}

function sendJson(res, status, payload) {
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store',
    'Access-Control-Allow-Origin': '*',
    'Access-Control-Allow-Methods': 'GET,POST,PUT,DELETE,OPTIONS',
    'Access-Control-Allow-Headers': 'Content-Type',
  });
  res.end(JSON.stringify(payload));
}

async function readJsonBody(req) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    let size = 0;
    req.on('data', (c) => {
      size += c.length;
      if (size > 2 * 1024 * 1024) {
        reject(new Error('请求体过大'));
        req.destroy();
        return;
      }
      chunks.push(c);
    });
    req.on('end', () => {
      const text = Buffer.concat(chunks).toString('utf8');
      if (!text) return resolve({});
      try {
        resolve(JSON.parse(text));
      } catch {
        reject(new Error('无效的 JSON 请求'));
      }
    });
    req.on('error', reject);
  });
}

function serveStatic(reqPath, res) {
  let clean = decodeURIComponent(reqPath.split('?')[0]);
  if (clean === '/') clean = '/index.html';
  const full = path.resolve(PUBLIC_DIR, `.${clean}`);
  if (!full.startsWith(PUBLIC_DIR)) {
    res.writeHead(403);
    return res.end('Forbidden');
  }
  if (!fs.existsSync(full) || fs.statSync(full).isDirectory()) {
    const fallback = path.join(PUBLIC_DIR, 'index.html');
    res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
    return res.end(fs.readFileSync(fallback));
  }
  const ext = path.extname(full).toLowerCase();
  res.writeHead(200, { 'Content-Type': MIME[ext] || 'application/octet-stream' });
  fs.createReadStream(full).pipe(res);
}

async function handleApi(req, res, urlObj) {
  const pathname = urlObj.pathname;
  const method = req.method.toUpperCase();

  if (method === 'OPTIONS') {
    return sendJson(res, 200, { ok: true });
  }

  try {
    // 1. Bootstrap metadata
    if (method === 'GET' && pathname === '/api/bootstrap') {
      const newsCount = db.prepare('SELECT COUNT(*) as c FROM news_items').get().c;
      const liveNewsCount = db.prepare('SELECT COUNT(*) as c FROM news_items WHERE is_live = 1').get().c;
      return sendJson(res, 200, {
        app_name: '申论高分雷达',
        question_types: QUESTION_TYPES,
        themes: SHENLUN_THEMES,
        standard_phrases: STANDARD_PHRASES,
        stats: {
          themes_count: SHENLUN_THEMES.length,
          phrases_count: STANDARD_PHRASES.length,
          meetings_count: MEETINGS.length,
          provinces_count: PROVINCES.length,
          news_count: newsCount,
          live_news_count: liveNewsCount,
        },
        lan_urls: getLanUrls(),
      });
    }

    // 2. Generate Shenlun module pack (zero-AI rule-based composition)
    if (method === 'POST' && pathname === '/api/generate') {
      const body = await readJsonBody(req);
      const province = body.provinceId ? PROVINCES.find((p) => p.id === body.provinceId) : null;
      let newsItem = null;
      if (body.newsId) {
        const row = db.prepare('SELECT * FROM news_items WHERE id = ?').get(Number(body.newsId));
        if (row) {
          newsItem = {
            ...row,
            official_terms: JSON.parse(row.official_terms || '[]'),
          };
        }
      }
      const pack = generateModulePack({
        themeId: body.themeId || 'rural',
        questionTypeId: body.questionTypeId || 'zuowen',
        province,
        newsItem,
      });
      return sendJson(res, 200, { pack });
    }

    // 3. News feed & live online RSS sync
    if (method === 'GET' && pathname === '/api/news') {
      const theme = (urlObj.searchParams.get('theme') || '').trim();
      const q = (urlObj.searchParams.get('q') || '').trim();
      const where = [];
      const params = [];

      if (theme && theme !== 'all') {
        where.push('theme = ?');
        params.push(theme);
      }
      if (q) {
        where.push('(title LIKE ? OR summary LIKE ? OR official_terms LIKE ?)');
        const like = `%${q}%`;
        params.push(like, like, like);
      }

      const rows = db
        .prepare(`SELECT * FROM news_items ${where.length ? `WHERE ${where.join(' AND ')}` : ''} ORDER BY published_at DESC, id DESC LIMIT 80`)
        .all(...params)
        .map((r) => ({
          ...r,
          official_terms: JSON.parse(r.official_terms || '[]'),
        }));

      const sources = db.prepare('SELECT * FROM news_sources ORDER BY id ASC').all();
      return sendJson(res, 200, { items: rows, sources });
    }

    if (method === 'POST' && pathname === '/api/news/sync') {
      const body = await readJsonBody(req);
      const result = await syncOnlineNews(body.sourceId ? Number(body.sourceId) : null);
      return sendJson(res, 200, result);
    }

    if (method === 'POST' && pathname === '/api/news/sources') {
      const body = await readJsonBody(req);
      const name = String(body.name || '').trim();
      const url = String(body.url || '').trim();
      if (!name || !/^https?:\/\//i.test(url)) {
        return sendJson(res, 400, { error: '请输入有效的 RSS 名称和 http(s) 地址' });
      }
      db.prepare('INSERT OR IGNORE INTO news_sources (name, url, category, enabled) VALUES (?, ?, ?, 1)').run(
        name,
        url,
        body.category || '自定义时政'
      );
      return sendJson(res, 201, { ok: true });
    }

    const srcDelMatch = pathname.match(/^\/api\/news\/sources\/(\d+)$/);
    if (srcDelMatch && method === 'DELETE') {
      db.prepare('DELETE FROM news_sources WHERE id = ?').run(Number(srcDelMatch[1]));
      return sendJson(res, 200, { ok: true });
    }

    // 4. Meetings & cross-meeting consensus
    if (method === 'GET' && pathname === '/api/meetings') {
      const recent = Number(urlObj.searchParams.get('recent') || 0);
      return sendJson(res, 200, {
        meetings: MEETINGS,
        consensus: computeMeetingConsensus(recent),
      });
    }

    // 5. 24 Provinces + National Exam forecasts
    if (method === 'GET' && pathname === '/api/provinces') {
      const region = (urlObj.searchParams.get('region') || '').trim();
      const q = (urlObj.searchParams.get('q') || '').trim();
      let list = PROVINCES;
      if (region && region !== 'all') {
        list = list.filter((p) => p.region === region);
      }
      if (q) {
        list = list.filter(
          (p) =>
            p.name.includes(q) ||
            p.short.includes(q) ||
            p.local_keywords.some((k) => k.includes(q)) ||
            p.predictions.some((pr) => pr.title.includes(q))
        );
      }
      const regions = ['国考', '华中', '西南', '华东', '华北', '华南', '东北', '西北'];
      return sendJson(res, 200, { provinces: list, regions, total: PROVINCES.length });
    }

    // 6. Multi-device Sync (Android App <-> iPhone Safari <-> Desktop)
    const syncMatch = pathname.match(/^\/api\/sync\/([a-zA-Z0-9_-]{3,32})$/);
    if (syncMatch) {
      const syncCode = syncMatch[1].toUpperCase();
      if (method === 'GET') {
        const rows = db
          .prepare('SELECT item_type, item_key, payload, updated_at FROM user_sync_state WHERE sync_code = ? ORDER BY updated_at DESC')
          .all(syncCode);
        const grouped = { bookmarks: [], notes: [], profile: {}, checkins: [] };
        for (const r of rows) {
          const data = JSON.parse(r.payload);
          if (r.item_type === 'bookmark') grouped.bookmarks.push({ key: r.item_key, ...data, updated_at: r.updated_at });
          else if (r.item_type === 'note') grouped.notes.push({ key: r.item_key, ...data, updated_at: r.updated_at });
          else if (r.item_type === 'profile') grouped.profile[r.item_key] = data;
          else if (r.item_type === 'checkin') grouped.checkins.push({ key: r.item_key, ...data });
        }
        return sendJson(res, 200, { sync_code: syncCode, ...grouped });
      }

      if (method === 'PUT') {
        const body = await readJsonBody(req);
        const itemType = String(body.item_type || '').trim();
        const itemKey = String(body.item_key || '').trim();
        if (!['bookmark', 'note', 'profile', 'checkin'].includes(itemType) || !itemKey) {
          return sendJson(res, 400, { error: '同步参数无效' });
        }
        const now = new Date().toISOString();
        db.prepare(`
          INSERT INTO user_sync_state (sync_code, item_type, item_key, payload, updated_at)
          VALUES (?, ?, ?, ?, ?)
          ON CONFLICT(sync_code, item_type, item_key) DO UPDATE SET
            payload = excluded.payload,
            updated_at = excluded.updated_at
        `).run(syncCode, itemType, itemKey, JSON.stringify(body.payload ?? {}), now);
        return sendJson(res, 200, { ok: true, sync_code: syncCode, updated_at: now });
      }
    }

    const syncDelMatch = pathname.match(/^\/api\/sync\/([a-zA-Z0-9_-]{3,32})\/([a-z]+)\/(.+)$/);
    if (syncDelMatch && method === 'DELETE') {
      const syncCode = syncDelMatch[1].toUpperCase();
      const itemType = syncDelMatch[2];
      const itemKey = decodeURIComponent(syncDelMatch[3]);
      db.prepare('DELETE FROM user_sync_state WHERE sync_code = ? AND item_type = ? AND item_key = ?').run(
        syncCode,
        itemType,
        itemKey
      );
      return sendJson(res, 200, { ok: true });
    }

    return sendJson(res, 404, { error: 'API 未找到' });
  } catch (err) {
    console.error('[ShenlunRadar API Error]', pathname, err);
    return sendJson(res, 500, { error: err.message || '服务器错误' });
  }
}

// Init DB & Seed
initSchema();
seedNewsDatabase();

const server = http.createServer(async (req, res) => {
  const urlObj = new URL(req.url, `http://${req.headers.host || `127.0.0.1:${PORT}`}`);
  if (urlObj.pathname.startsWith('/api/')) {
    return handleApi(req, res, urlObj);
  }
  return serveStatic(urlObj.pathname, res);
});

server.listen(PORT, HOST, () => {
  console.log(`ShenlunRadar server running on port ${PORT}`);
  for (const u of getLanUrls()) {
    console.log(`  -> ${u}`);
  }
});
