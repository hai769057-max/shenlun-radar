import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  QUESTION_TYPES,
  SHENLUN_THEMES,
  STANDARD_PHRASES,
  OFFICIAL_TERMS_DICT,
} from '../server/data/modulesData.js';
import { MEETINGS } from '../server/data/meetingsData.js';
import { PROVINCES } from '../server/data/provincesData.js';
import { DEFAULT_NEWS_SOURCES } from '../server/newsSync.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ROOT = path.resolve(__dirname, '..');
const OUT_WWW = path.join(ROOT, 'android-standalone', 'assets', 'www');

fs.mkdirSync(path.join(OUT_WWW, 'css'), { recursive: true });
fs.mkdirSync(path.join(OUT_WWW, 'js'), { recursive: true });

// 1. Copy CSS and icon
fs.copyFileSync(path.join(ROOT, 'public', 'css', 'app.css'), path.join(OUT_WWW, 'css', 'app.css'));
fs.copyFileSync(path.join(ROOT, 'public', 'icon.svg'), path.join(OUT_WWW, 'icon.svg'));

// 2. Build embedded initial seed news items
const seedNews = [
  {
    id: 1,
    title: '国务院常务会议部署深化“人工智能+”行动 推动大模型赋能制造业、农业与政务服务',
    summary: '会议强调，要坚持因地制宜发展新质生产力，推动人工智能与实体经济深度融合，加快高水平科技自立自强，拓展智慧农业、智能制造和“高效办成一件事”等重点应用场景。',
    url: 'https://www.gov.cn/',
    source_name: '中国政府网 · 精选政策库',
    published_at: '2026-12-06',
    is_live: 0,
  },
  {
    id: 2,
    title: '农业农村部：深入学习运用“千万工程”经验 加快发展农业新质生产力 拓宽农民增收渠道',
    summary: '围绕守牢国家粮食安全底线，统筹推进高标准农田建设与种业振兴，立足县域资源禀赋做强“土特产”全产业链，推动城乡融合发展与和美乡村建设。',
    url: 'https://www.moa.gov.cn/',
    source_name: '农业农村部 · 精选政策库',
    published_at: '2026-12-05',
    is_live: 0,
  },
  {
    id: 3,
    title: '中办、国办印发深化整治形式主义为基层减负工作指引：坚决破解“小马拉大车”突出问题',
    summary: '要求全面落实乡镇（街道）履职事项清单，严控督查检查考核总量，整治“指尖上的形式主义”，健全党建引领基层治理与“接诉即办”向“未诉先办”延伸机制。',
    url: 'https://www.gov.cn/',
    source_name: '权威时政 · 精选政策库',
    published_at: '2026-12-04',
    is_live: 0,
  },
  {
    id: 4,
    title: '多部门联合实施提振消费专项行动：推动资金资源“投资于人” 培育首发经济与银发经济',
    summary: '把促消费和惠民生紧密结合，加力扩围消费品以旧换新，促进高校毕业生等青年高质量充分就业，完善“一老一小”普惠养老托育服务体系，兜牢民生底线。',
    url: 'https://www.gov.cn/',
    source_name: '国家发改委 · 精选政策库',
    published_at: '2026-12-03',
    is_live: 0,
  },
  {
    id: 5,
    title: '纵深推进全国统一大市场建设 综合整治“内卷式”竞争 持续打造法治化一流营商环境',
    summary: '严格规范涉企行政检查，推行“综合查一次”与惠企政策“免申即享”，破除地方保护和市场壁垒，落实“两个毫不动摇”支持民营经济发展壮大。',
    url: 'https://www.gov.cn/',
    source_name: '市场监管总局 · 精选政策库',
    published_at: '2026-12-02',
    is_live: 0,
  },
  {
    id: 6,
    title: '健全生态产品价值实现机制 协同推进降碳减污扩绿增长 加快建设美丽中国',
    summary: '践行“绿水青山就是金山银山”理念，深化山水林田湖草沙一体化保护和系统治理，稳妥推进碳达峰碳中和，推动经济社会发展全面绿色低碳转型。',
    url: 'https://www.mee.gov.cn/',
    source_name: '生态环境部 · 精选政策库',
    published_at: '2026-12-01',
    is_live: 0,
  },
];

// 3. Emit standalone data bundle as plain global JS (works under file:///android_asset without ES module CORS issues!)
const dataPayload = {
  QUESTION_TYPES,
  SHENLUN_THEMES,
  STANDARD_PHRASES,
  OFFICIAL_TERMS_DICT,
  MEETINGS,
  PROVINCES,
  DEFAULT_NEWS_SOURCES,
  SEED_NEWS: seedNews,
};

fs.writeFileSync(
  path.join(OUT_WWW, 'js', 'bundle-data.js'),
  `window.SHENLUN_DATA = ${JSON.stringify(dataPayload)};\n`,
  'utf8'
);

// 4. Write standalone index.html (using classic script tags so file:///android_asset works on every Android WebView!)
let html = fs.readFileSync(path.join(ROOT, 'public', 'index.html'), 'utf8');
html = html
  .replace('href="/css/app.css"', 'href="css/app.css"')
  .replace('href="/manifest.json"', '')
  .replace('href="/icon.svg"', 'href="icon.svg"')
  .replace('<link rel="apple-touch-icon" href="/icon.svg" />', '')
  .replace(
    '<script type="module" src="/js/app.js"></script>',
    '<script src="js/bundle-data.js"></script>\n  <script src="js/standalone-app.js"></script>'
  );

fs.writeFileSync(path.join(OUT_WWW, 'index.html'), html, 'utf8');

console.log('Standalone Android web assets prepared at:', OUT_WWW);
