import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  QUESTION_TYPES,
  SHENLUN_THEMES,
  STANDARD_PHRASES,
  OFFICIAL_TERMS_DICT,
  analyzeTextByRules,
} from '../server/data/modulesData.js';
import { MEETINGS } from '../server/data/meetingsData.js';
import { PROVINCES } from '../server/data/provincesData.js';
import { DEFAULT_NEWS_SOURCES } from '../server/newsSync.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ROOT = path.resolve(__dirname, '..');
const DOCS = path.join(ROOT, 'docs');

fs.mkdirSync(path.join(DOCS, 'css'), { recursive: true });
fs.mkdirSync(path.join(DOCS, 'js'), { recursive: true });
fs.mkdirSync(path.join(DOCS, 'data'), { recursive: true });
fs.mkdirSync(path.join(DOCS, 'download'), { recursive: true });

function stripXml(str = '') {
  return String(str)
    .replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, '$1')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&nbsp;/g, ' ')
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/\s+/g, ' ')
    .trim();
}

function decodeBuf(buf, contentType = '') {
  const head = Buffer.from(buf.slice(0, 220)).toString('ascii').toLowerCase();
  const isGbk = /gbk|gb2312|gb18030/.test(contentType.toLowerCase()) || /encoding=["']?gb(k|2312|18030)/.test(head);
  if (isGbk) {
    try { return new TextDecoder('gb18030').decode(buf); } catch {}
  }
  return new TextDecoder('utf-8').decode(buf);
}

function parseRss(xmlText, sourceName) {
  const items = [];
  const blocks = xmlText.match(/<item\b[\s\S]*?<\/item>/gi) || xmlText.match(/<entry\b[\s\S]*?<\/entry>/gi) || [];
  for (const block of blocks.slice(0, 20)) {
    const tM = block.match(/<title[^>]*>([\s\S]*?)<\/title>/i);
    const lH = block.match(/<link[^>]*href=["']([^"']+)["'][^>]*>/i);
    const lT = block.match(/<link[^>]*>([\s\S]*?)<\/link>/i);
    const dM = block.match(/<description[^>]*>([\s\S]*?)<\/description>/i) || block.match(/<summary[^>]*>([\s\S]*?)<\/summary>/i);
    const pM = block.match(/<pubDate[^>]*>([\s\S]*?)<\/pubDate>/i) || block.match(/<updated[^>]*>([\s\S]*?)<\/updated>/i);
    const title = stripXml(tM ? tM[1] : '');
    const url = stripXml(lH ? lH[1] : lT ? lT[1] : '');
    const summary = stripXml(dM ? dM[1] : '').slice(0, 200);
    if (!title || title.length < 6 || !url) continue;
    let pub = new Date().toISOString().slice(0, 10);
    if (pM) {
      const dt = new Date(stripXml(pM[1]));
      if (!Number.isNaN(dt.getTime())) pub = dt.toISOString().slice(0, 10);
    }
    const analysis = analyzeTextByRules(title, summary);
    items.push({
      id: `cloud-${Buffer.from(title).toString('base64').slice(0, 12)}-${items.length}`,
      title,
      summary: summary || title,
      url,
      source_name: sourceName,
      published_at: pub,
      is_live: 1,
      ...analysis,
    });
  }
  return items;
}

async function fetchLiveCloudNews() {
  const all = [];
  const seen = new Set();
  const sourcesStatus = [];

  for (let i = 0; i < DEFAULT_NEWS_SOURCES.length; i++) {
    const src = DEFAULT_NEWS_SOURCES[i];
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 12000);
    try {
      const resp = await fetch(src.url, {
        headers: { 'User-Agent': 'ShenlunRadar-CloudSync/1.0' },
        signal: controller.signal,
      });
      if (!resp.ok) throw new Error(`HTTP ${resp.status}`);
      const buf = await resp.arrayBuffer();
      const xml = decodeBuf(buf, resp.headers.get('content-type') || '');
      const parsed = parseRss(xml, src.name);
      for (const item of parsed) {
        if (!seen.has(item.title)) {
          seen.add(item.title);
          all.push(item);
        }
      }
      sourcesStatus.push({
        id: i + 1,
        ...src,
        last_status: 'ok',
        items_fetched: parsed.length,
        last_message: `云端自动同步成功（${parsed.length}条）`,
      });
    } catch (err) {
      sourcesStatus.push({
        id: i + 1,
        ...src,
        last_status: 'error',
        items_fetched: 0,
        last_message: `拉取失败：${err.message}`,
      });
    } finally {
      clearTimeout(timer);
    }
  }
  return { updated_at: new Date().toISOString(), items: all.slice(0, 80), sources: sourcesStatus };
}

async function main() {
  // 1. Copy assets from android-standalone & public
  fs.copyFileSync(path.join(ROOT, 'public', 'css', 'app.css'), path.join(DOCS, 'css', 'app.css'));
  fs.copyFileSync(path.join(ROOT, 'public', 'icon.svg'), path.join(DOCS, 'icon.svg'));
  fs.copyFileSync(path.join(ROOT, 'android-standalone', 'assets', 'www', 'js', 'standalone-app.js'), path.join(DOCS, 'js', 'standalone-app.js'));

  // PWA manifest with relative paths for GitHub Pages subpath!
  const manifest = {
    name: '申论高分雷达 · ShenlunRadar',
    short_name: '申论雷达',
    description: '考公申论分模块素材生成、联网时政官方表述、重磅会议共性解读与24省市考情预测',
    start_url: './',
    display: 'standalone',
    background_color: '#f6f7fb',
    theme_color: '#b91c1c',
    icons: [{ src: './icon.svg', sizes: 'any', type: 'image/svg+xml' }],
  };
  fs.writeFileSync(path.join(DOCS, 'manifest.json'), JSON.stringify(manifest, null, 2), 'utf8');

  // 2. Write bundle-data.js
  const seedNews = [
    {
      id: 'seed-1',
      title: '国务院常务会议部署深化“人工智能+”行动 推动大模型赋能制造业、农业与政务服务',
      summary: '坚持因地制宜发展新质生产力，推动人工智能与实体经济深度融合，拓展智慧农业、智能制造和“高效办成一件事”等重点场景。',
      url: 'https://www.gov.cn/',
      source_name: '中国政府网 · 精选政策库',
      published_at: '2026-12-06',
      is_live: 0,
    },
    {
      id: 'seed-2',
      title: '农业农村部：深入学习运用“千万工程”经验 加快发展农业新质生产力 拓宽农民增收渠道',
      summary: '守牢国家粮食安全底线，统筹推进高标准农田建设与种业振兴，做强“土特产”全产业链，推动城乡融合发展与和美乡村建设。',
      url: 'https://www.moa.gov.cn/',
      source_name: '农业农村部 · 精选政策库',
      published_at: '2026-12-05',
      is_live: 0,
    },
    {
      id: 'seed-3',
      title: '深化整治形式主义为基层减负工作指引：坚决破解“小马拉大车”突出问题',
      summary: '全面落实乡镇（街道）履职事项清单，整治“指尖上的形式主义”，健全党建引领基层治理与“接诉即办”向“未诉先办”延伸机制。',
      url: 'https://www.gov.cn/',
      source_name: '权威时政 · 精选政策库',
      published_at: '2026-12-04',
      is_live: 0,
    },
  ];

  fs.writeFileSync(
    path.join(DOCS, 'js', 'bundle-data.js'),
    `window.SHENLUN_DATA = ${JSON.stringify({
      QUESTION_TYPES,
      SHENLUN_THEMES,
      STANDARD_PHRASES,
      OFFICIAL_TERMS_DICT,
      MEETINGS,
      PROVINCES,
      DEFAULT_NEWS_SOURCES,
      SEED_NEWS: seedNews,
    })};\n`,
    'utf8'
  );

  // 3. Generate GitHub Pages index.html (with APK download banner in topbar/sync!)
  let html = fs.readFileSync(path.join(ROOT, 'public', 'index.html'), 'utf8');
  html = html
    .replace('href="/css/app.css"', 'href="./css/app.css"')
    .replace('href="/manifest.json"', 'href="./manifest.json"')
    .replace('href="/icon.svg"', 'href="./icon.svg"')
    .replace('href="/icon.svg"', 'href="./icon.svg"')
    .replace(
      '<button class="btn btn-sm btn-primary" id="btnTopSyncNews">🌐 更新时政</button>',
      '<a class="btn btn-sm btn-outline" href="./download/ShenlunRadar.apk" download>📱 下载安卓APK</a>\n          <button class="btn btn-sm btn-primary" id="btnTopSyncNews">🌐 更新时政</button>'
    )
    .replace(
      '<script type="module" src="/js/app.js"></script>',
      '<script src="./js/bundle-data.js"></script>\n  <script src="./js/standalone-app.js"></script>'
    );
  fs.writeFileSync(path.join(DOCS, 'index.html'), html, 'utf8');
  fs.writeFileSync(path.join(DOCS, '.nojekyll'), '', 'utf8');

  // 4. Copy compiled APK into docs/download/ if it exists
  const apkSrc = path.join(ROOT, 'dist', 'ShenlunRadar.apk');
  if (fs.existsSync(apkSrc)) {
    fs.copyFileSync(apkSrc, path.join(DOCS, 'download', 'ShenlunRadar.apk'));
  }

  // 5. Fetch live online news snapshot into docs/data/news-latest.json
  const liveData = await fetchLiveCloudNews();
  fs.writeFileSync(path.join(DOCS, 'data', 'news-latest.json'), JSON.stringify(liveData, null, 2), 'utf8');
  console.log(`GitHub Pages bundle ready in docs/ (${liveData.items.length} live cloud news items synced)`);
}

main();
