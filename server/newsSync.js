import { db, upsertNewsItem } from './db.js';
import { analyzeTextByRules } from './data/modulesData.js';

const USER_AGENT = 'ShenlunRadar/1.0 (+Public Policy RSS Reader for Civil Service Exam Study)';

export const DEFAULT_NEWS_SOURCES = [
  {
    name: '人民网 · 时政要闻 RSS',
    url: 'http://www.people.com.cn/rss/politics.xml',
    category: '权威时政',
    enabled: 1,
  },
  {
    name: '人民网 · 财经与政策 RSS',
    url: 'http://www.people.com.cn/rss/finance.xml',
    category: '经济民生',
    enabled: 1,
  },
  {
    name: '中国新闻网 · 国内时政 RSS',
    url: 'https://www.chinanews.com.cn/rss/china.xml',
    category: '权威时政',
    enabled: 1,
  },
  {
    name: '中国新闻网 · 财经动态 RSS',
    url: 'https://www.chinanews.com.cn/rss/finance.xml',
    category: '经济民生',
    enabled: 1,
  },
];

// 预置高质量权威时政示范条（确保首次打开或断网时也有丰富、最新的申论官方表述可学习）
const SEED_NEWS_ITEMS = [
  {
    title: '国务院常务会议部署深化“人工智能+”行动 推动大模型赋能制造业、农业与政务服务',
    summary: '会议强调，要坚持因地制宜发展新质生产力，推动人工智能与实体经济深度融合，加快高水平科技自立自强，拓展智慧农业、智能制造和“高效办成一件事”等重点应用场景。',
    url: 'https://www.gov.cn/',
    source_name: '中国政府网 · 精选政策库',
    published_at: new Date(Date.now() - 1 * 86400000).toISOString(),
    is_live: 0,
  },
  {
    title: '农业农村部：深入学习运用“千万工程”经验 加快发展农业新质生产力 拓宽农民增收渠道',
    summary: '围绕守牢国家粮食安全底线，统筹推进高标准农田建设与种业振兴，立足县域资源禀赋做强“土特产”全产业链，推动城乡融合发展与和美乡村建设。',
    url: 'https://www.moa.gov.cn/',
    source_name: '农业农村部 · 精选政策库',
    published_at: new Date(Date.now() - 2 * 86400000).toISOString(),
    is_live: 0,
  },
  {
    title: '中办、国办印发深化整治形式主义为基层减负工作指引：坚决破解“小马拉大车”突出问题',
    summary: '要求全面落实乡镇（街道）履职事项清单，严控督查检查考核总量，整治“指尖上的形式主义”，健全党建引领基层治理与“接诉即办”向“未诉先办”延伸机制。',
    url: 'https://www.gov.cn/',
    source_name: '权威时政 · 精选政策库',
    published_at: new Date(Date.now() - 3 * 86400000).toISOString(),
    is_live: 0,
  },
  {
    title: '多部门联合实施提振消费专项行动：推动资金资源“投资于人” 培育首发经济与银发经济',
    summary: '把促消费和惠民生紧密结合，加力扩围消费品以旧换新，促进高校毕业生等青年高质量充分就业，完善“一老一小”普惠养老托育服务体系，兜牢民生底线。',
    url: 'https://www.gov.cn/',
    source_name: '国家发改委 · 精选政策库',
    published_at: new Date(Date.now() - 4 * 86400000).toISOString(),
    is_live: 0,
  },
  {
    title: '纵深推进全国统一大市场建设 综合整治“内卷式”竞争 持续打造法治化一流营商环境',
    summary: '严格规范涉企行政检查，推行“综合查一次”与惠企政策“免申即享”，破除地方保护和市场壁垒，落实“两个毫不动摇”支持民营经济发展壮大。',
    url: 'https://www.gov.cn/',
    source_name: '市场监管总局 · 精选政策库',
    published_at: new Date(Date.now() - 5 * 86400000).toISOString(),
    is_live: 0,
  },
  {
    title: '健全生态产品价值实现机制 协同推进降碳减污扩绿增长 加快建设美丽中国',
    summary: '践行“绿水青山就是金山银山”理念，深化山水林田湖草沙一体化保护和系统治理，稳妥推进碳达峰碳中和，推动经济社会发展全面绿色低碳转型。',
    url: 'https://www.mee.gov.cn/',
    source_name: '生态环境部 · 精选政策库',
    published_at: new Date(Date.now() - 6 * 86400000).toISOString(),
    is_live: 0,
  },
];

function stripXmlText(str = '') {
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

function decodeResponseBuffer(buf, contentType = '') {
  // Handle GBK / GB2312 feeds (common on some Chinese government/news RSS feeds)
  const previewAscii = Buffer.from(buf.slice(0, 200)).toString('ascii').toLowerCase();
  const isGbk = /gbk|gb2312|gb18030/.test(contentType.toLowerCase()) || /encoding=["']?gb(k|2312|18030)/.test(previewAscii);
  if (isGbk) {
    try {
      return new TextDecoder('gb18030').decode(buf);
    } catch {
      return new TextDecoder('utf-8').decode(buf);
    }
  }
  return new TextDecoder('utf-8').decode(buf);
}

function parseRssXml(xmlText, sourceName) {
  const items = [];
  const itemBlocks = xmlText.match(/<item\b[\s\S]*?<\/item>/gi) || xmlText.match(/<entry\b[\s\S]*?<\/entry>/gi) || [];

  for (const block of itemBlocks.slice(0, 25)) {
    const titleMatch = block.match(/<title[^>]*>([\s\S]*?)<\/title>/i);
    const linkHrefMatch = block.match(/<link[^>]*href=["']([^"']+)["'][^>]*>/i);
    const linkTagMatch = block.match(/<link[^>]*>([\s\S]*?)<\/link>/i);
    const descMatch =
      block.match(/<description[^>]*>([\s\S]*?)<\/description>/i) ||
      block.match(/<summary[^>]*>([\s\S]*?)<\/summary>/i);
    const dateMatch =
      block.match(/<pubDate[^>]*>([\s\S]*?)<\/pubDate>/i) ||
      block.match(/<updated[^>]*>([\s\S]*?)<\/updated>/i) ||
      block.match(/<dc:date[^>]*>([\s\S]*?)<\/dc:date>/i);

    const title = stripXmlText(titleMatch ? titleMatch[1] : '');
    const link = stripXmlText(linkHrefMatch ? linkHrefMatch[1] : linkTagMatch ? linkTagMatch[1] : '');
    const summary = stripXmlText(descMatch ? descMatch[1] : '').slice(0, 220);

    if (!title || title.length < 6 || !link) continue;

    let publishedIso = new Date().toISOString();
    if (dateMatch) {
      const parsedDate = new Date(stripXmlText(dateMatch[1]));
      if (!Number.isNaN(parsedDate.getTime())) {
        publishedIso = parsedDate.toISOString();
      }
    }

    const analysis = analyzeTextByRules(title, summary);
    items.push({
      title,
      summary: summary || title,
      url: link,
      source_name: sourceName,
      published_at: publishedIso,
      theme: analysis.theme,
      question_types: analysis.question_types,
      official_terms: analysis.official_terms,
      shenlun_angle: analysis.shenlun_angle,
      is_live: 1,
    });
  }
  return items;
}

export function seedNewsDatabase() {
  const srcCount = db.prepare('SELECT COUNT(*) as c FROM news_sources').get().c;
  if (srcCount === 0) {
    const ins = db.prepare(`
      INSERT OR IGNORE INTO news_sources (name, url, category, enabled)
      VALUES (?, ?, ?, ?)
    `);
    for (const s of DEFAULT_NEWS_SOURCES) {
      ins.run(s.name, s.url, s.category, s.enabled);
    }
  }

  const newsCount = db.prepare('SELECT COUNT(*) as c FROM news_items').get().c;
  if (newsCount === 0) {
    for (const item of SEED_NEWS_ITEMS) {
      const analysis = analyzeTextByRules(item.title, item.summary);
      upsertNewsItem({
        ...item,
        theme: analysis.theme,
        question_types: analysis.question_types,
        official_terms: analysis.official_terms,
        shenlun_angle: analysis.shenlun_angle,
      });
    }
  }
}

export async function syncOnlineNews(onlySourceId = null) {
  const sources = onlySourceId
    ? db.prepare('SELECT * FROM news_sources WHERE id = ?').all(onlySourceId)
    : db.prepare('SELECT * FROM news_sources WHERE enabled = 1 ORDER BY id ASC').all();

  let totalFound = 0;
  let totalAdded = 0;
  let successSources = 0;
  const details = [];

  for (const src of sources) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 10000);
    const now = new Date().toISOString();

    try {
      const resp = await fetch(src.url, {
        headers: {
          'User-Agent': USER_AGENT,
          Accept: 'application/rss+xml, application/xml, text/xml, */*;q=0.8',
        },
        signal: controller.signal,
      });
      if (!resp.ok) throw new Error(`HTTP ${resp.status}`);

      const arrBuf = await resp.arrayBuffer();
      const xmlText = decodeResponseBuffer(arrBuf, resp.headers.get('content-type') || '');
      const parsed = parseRssXml(xmlText, src.name);

      let added = 0;
      for (const item of parsed) {
        const res = upsertNewsItem(item);
        if (res.inserted) added++;
      }

      totalFound += parsed.length;
      totalAdded += added;
      successSources++;

      db.prepare(`
        UPDATE news_sources
        SET last_run_at = ?, last_status = 'ok', last_message = ?, items_fetched = ?
        WHERE id = ?
      `).run(now, `成功拉取 ${parsed.length} 条（新增 ${added} 条）`, parsed.length, src.id);

      details.push({ source: src.name, ok: true, found: parsed.length, added });
    } catch (err) {
      const msg = err.name === 'AbortError' ? '连接超时（10秒）' : err.message;
      db.prepare(`
        UPDATE news_sources
        SET last_run_at = ?, last_status = 'error', last_message = ?
        WHERE id = ?
      `).run(now, `同步失败：${msg}`, src.id);
      details.push({ source: src.name, ok: false, error: msg });
    } finally {
      clearTimeout(timer);
    }
  }

  return {
    sources_checked: sources.length,
    success_sources: successSources,
    total_found: totalFound,
    total_added: totalAdded,
    synced_at: new Date().toISOString(),
    details,
  };
}
