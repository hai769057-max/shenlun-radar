// Standalone App Engine: works 100% natively inside Android APK (file:///android_asset/www),
// on GitHub Pages (https://.../shenlun-radar/), AND offline!
(function () {
  const DATA = window.SHENLUN_DATA;
  const TAB_TITLES = {
    modules: ['申论分模块素材生成', '5大题型 × 8大主题 · 口水话转规范词 · 语音朗读'],
    news: ['联网时政新闻与官方表述', '自动提炼官方热词与规范表述，一键直通申论答题'],
    meetings: ['最新会议报告与共性解读', '横向梳理近几次重磅会议反复强调的高频议题与演进'],
    provinces: ['全国24省市 + 国考 考情预测', '按考区精准掌握历年特点、地方政策热词与命题趋势'],
    sync: ['我的收藏与离线/云端备份', '支持本地离线保存、导出导入备份及同步码对接'],
  };

  const LS_KEYS = {
    news: 'shenlun_standalone_news_v1',
    sources: 'shenlun_standalone_sources_v1',
    bookmarks: 'shenlun_standalone_bookmarks_v1',
    notes: 'shenlun_standalone_notes_v1',
    targets: 'shenlun_standalone_targets_v1',
    checkins: 'shenlun_standalone_checkins_v1',
    syncCode: 'shenlun_sync_code',
  };

  function readLS(key, fallback) {
    try {
      const raw = localStorage.getItem(key);
      return raw ? JSON.parse(raw) : fallback;
    } catch {
      return fallback;
    }
  }
  function writeLS(key, val) {
    try {
      localStorage.setItem(key, JSON.stringify(val));
    } catch {}
  }

  function esc(str) {
    return String(str ?? '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }

  function toast(msg, kind = 'info') {
    const wrap = document.getElementById('toastWrap');
    const el = document.createElement('div');
    el.className = `toast ${kind}`;
    el.textContent = msg;
    wrap.appendChild(el);
    setTimeout(() => el.remove(), 3000);
  }

  // Rule-based Official Expression Extractor (mirrors backend logic 100%)
  function analyzeTextByRules(title = '', summary = '') {
    const fullText = `${title} ${summary}`;
    const matchedTerms = DATA.OFFICIAL_TERMS_DICT.filter((term) => fullText.includes(term));
    let bestTheme = DATA.SHENLUN_THEMES[0];
    let bestScore = -1;
    for (const theme of DATA.SHENLUN_THEMES) {
      let score = 0;
      for (const kw of theme.keywords) {
        if (title.includes(kw)) score += 3;
        else if (summary.includes(kw)) score += 1;
      }
      if (score > bestScore) {
        bestScore = score;
        bestTheme = theme;
      }
    }
    const extra = [];
    if (matchedTerms.length < 2) {
      if (/就业|招聘|毕业生/.test(fullText)) extra.push('高质量充分就业');
      if (/农业|农村|农民|粮食|耕地/.test(fullText)) extra.push('乡村全面振兴');
      if (/科技|创新|AI|人工智能|算力/.test(fullText)) extra.push('高水平科技自立自强');
      if (/企业|消费|市场|投资|经济/.test(fullText)) extra.push('高质量发展');
      if (/生态|环保|绿色|能源/.test(fullText)) extra.push('绿色低碳转型');
      if (/基层|社区|网格|减负|政务/.test(fullText)) extra.push('基层治理效能');
      if (/文化|文旅|非遗|旅游/.test(fullText)) extra.push('以文塑旅、以旅彰文');
    }
    const finalTerms = Array.from(new Set([...matchedTerms, ...extra])).slice(0, 6);
    if (!finalTerms.length) finalTerms.push('高质量发展', '以人民为中心');

    const qTypes = [];
    if (/部署|意见|举措|行动方案|通知|加快|推进|支持/.test(fullText)) qTypes.push('提出对策', '贯彻执行');
    if (/精神|大会|全会|报告|现代化|战略|时代/.test(fullText)) qTypes.push('大作文论据', '政治理论');
    if (/增长|成效|突破|发布|案例|经验/.test(fullText)) qTypes.push('归纳概括', '综合分析');
    if (!qTypes.length) qTypes.push('综合分析', '大作文论据');

    return {
      theme: bestTheme.id,
      official_terms: finalTerms,
      question_types: Array.from(new Set(qTypes)).slice(0, 3).join(' · '),
      shenlun_angle: `可归入「${bestTheme.name}」模块；建议提炼【${finalTerms.slice(0, 3).join(' / ')}】作为规范表述，用于${qTypes.slice(0, 2).join('、')}作答。`,
    };
  }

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

  function parseRssXml(xmlText, sourceName) {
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
        id: `live-${Math.abs(hashStr(title + url))}`,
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

  function hashStr(s) {
    let h = 0;
    for (let i = 0; i < s.length; i++) h = (Math.imul(31, h) + s.charCodeAt(i)) | 0;
    return h;
  }

  function computeMeetingConsensus(recentCount) {
    const target = recentCount > 0 ? DATA.MEETINGS.slice(0, recentCount) : DATA.MEETINGS;
    const map = new Map();
    for (const m of target) {
      for (const tag of m.consensus_tags) {
        if (!map.has(tag.topic)) {
          map.set(tag.topic, {
            topic: tag.topic,
            theme: tag.theme,
            mention_count: 0,
            total_meetings: target.length,
            mentions: [],
          });
        }
        const e = map.get(tag.topic);
        e.mention_count++;
        e.mentions.push({ meeting_name: m.short_name, date: m.date, phrase: tag.phrase });
      }
    }
    return Array.from(map.values())
      .sort((a, b) => b.mention_count - a.mention_count)
      .map((item) => {
        const ratio = Math.round((item.mention_count / item.total_meetings) * 100);
        const heat = ratio >= 80 ? '超级共识（几乎每次必提）' : ratio >= 60 ? '核心高频（多次重点强调）' : '专项热点';
        return {
          ...item,
          ratio,
          heat,
          exam_advice: `近 ${item.total_meetings} 次重磅会议中有 ${item.mention_count} 次重点强调「${item.topic}」，建议把各次会议的演进提法整合进申论分论点与政治理论复习卡片中。`,
        };
      });
  }

  function generatePack({ themeId, questionTypeId, province, newsItem }) {
    const theme = DATA.SHENLUN_THEMES.find((t) => t.id === themeId) || DATA.SHENLUN_THEMES[0];
    const qType = DATA.QUESTION_TYPES.find((q) => q.id === questionTypeId) || DATA.QUESTION_TYPES[4];
    const phrases = DATA.STANDARD_PHRASES.filter((p) => p.theme === theme.id);
    const provLine = province ? `结合【${province.name}】考情与地方战略（${province.local_keywords.slice(0, 3).join('、')}），` : '';
    const newsLine = newsItem ? `紧扣最新时政热点《${newsItem.title}》中的官方表述（${(newsItem.official_terms || []).slice(0, 3).join('、')}），` : '';

    let titleIdeas = [];
    let templateBody = '';

    if (qType.id === 'zuowen') {
      titleIdeas = [
        `以${theme.short}之笔，绘中国式现代化新画卷`,
        `锚定${theme.short}发力，筑牢高质量发展根基`,
        `守正创新破难题，凝心聚力促${theme.short}`,
      ];
      templateBody = [
        `【凤头·参考开头】`,
        `迈步新征程，${theme.officialQuotes[0]}当前，${provLine}${newsLine}推进${theme.name}已成为衡量治理效能与发展成色的重要标尺。唯有多措并举、久久为功，方能${theme.coreThesis}`,
        ``,
        `【猪肚·三分论点框架】`,
        `分论点一：${theme.subArguments[0]}`,
        `分论点二：${theme.subArguments[1]}`,
        `分论点三：${theme.subArguments[2]}`,
        ``,
        `【豹尾·参考结尾】`,
        `道阻且长，行则将至。站在“十五五”谋篇布局的新起点，我们要把“${theme.officialQuotes[1] || theme.officialQuotes[0]}”落到实处，以钉钉子精神抓好每一项改革举措，让人民群众在${theme.short}进程中拥有实实在在的获得感、幸福感、安全感。`,
      ].join('\n');
    } else if (qType.id === 'gongwen') {
      titleIdeas = [
        `关于进一步推进${theme.short}重点工作的调研报告`,
        `凝聚多方合力 共促${theme.short}——在XX工作推进会上的发言提纲`,
        `关于扎实开展${theme.short}专项行动的倡议书`,
      ];
      templateBody = [
        `【参考标题】${titleIdeas[0]}`,
        `【称谓/主送】各位领导/各有关单位（视具体题干要求确定）：`,
        `【开头定调】近年来，围绕${theme.name}，各地深入贯彻落实中央部署，${provLine}${newsLine}取得了积极进展，但对照高质量发展要求仍存在短板，现就有关情况及下一步举措报告如下：`,
        `【一、主要成效与现实短板】聚焦体制机制、资源保障与群众体验等维度，用规范词高度概括（参考下方对照词库）。`,
        `【二、下一步核心举措】`,
        ...theme.countermeasures.map((c, idx) => `${idx + 1}. ${c}`),
        `【结尾收束】下一步，我们将坚持目标导向与问题导向相统一，压实工作责任，确保各项任务落地见效。`,
      ].join('\n');
    } else if (qType.id === 'duice') {
      titleIdeas = [`围绕「${theme.name}」四维分层对策作答模板`];
      templateBody = [
        `【作答公式】精准定性问题 → 按「主体 + 手段 + 内容 + 目的」分层提出可落地对策：`,
        ...theme.countermeasures.map((c, idx) => `${idx + 1}. ${c}`),
        newsItem ? `\n【结合最新热点补充】针对《${newsItem.title}》涉及的焦点，建议进一步强化政策衔接与督导评估，推动${(newsItem.official_terms || []).slice(0, 2).join('、')}在基层见行见效。` : '',
      ].filter(Boolean).join('\n');
    } else if (qType.id === 'fenxi') {
      titleIdeas = [`「${theme.name}」综合分析三段论高分骨架`];
      templateBody = [
        `【一、亮明观点/破题释义】`,
        `这句话/这一现象深刻揭示了${theme.coreThesis}${newsLine}具有鲜明的时代针对性和实践指导意义。`,
        ``,
        `【二、多维辩证分析】`,
        `一方面（积极价值/必然性）：${theme.subArguments[0]}同时，${theme.subArguments[1]}`,
        `另一方面（现实痛点/掣肘）：当前实践中仍面临部分短板，如${phrases[0]?.official || '体制机制不够顺畅、协同效能有待提升'}。`,
        ``,
        `【三、总结与落实路径】`,
        `因此，必须坚持系统观念：${theme.countermeasures[0]} ${theme.countermeasures[1]}`,
      ].join('\n');
    } else {
      titleIdeas = [`「${theme.name}」归纳概括高频总括词库`];
      templateBody = [
        `【高分总括词速套（前置写在每条最前面）】`,
        `1. 理念引领：${theme.officialQuotes[0]}`,
        `2. 关键维度：制度机制、科技赋能、产业/资源整合、人才保障、监督考核、群众参与。`,
        `3. 常见规范转化示例：`,
        ...phrases.slice(0, 4).map((p, i) => `   (${i + 1}) ${p.tag}：${p.official}`),
      ].join('\n');
    }

    return {
      theme,
      question_type: qType,
      province: province || null,
      news_item: newsItem || null,
      title_ideas: titleIdeas,
      template_body: templateBody,
      official_quotes: theme.officialQuotes,
      cases: theme.cases,
      policy_ref: theme.policyRef,
      tts_script: `申论${qType.name}模块，主题：${theme.name}。核心立意：${theme.coreThesis}。重点规范表述：${theme.officialQuotes.join('。')}。核心对策要点：${theme.countermeasures.join('。')}`,
    };
  }

  // Initial seed news analyzed
  const initialSeedNews = DATA.SEED_NEWS.map((item) => ({
    ...item,
    ...analyzeTextByRules(item.title, item.summary),
  }));

  const state = {
    tab: 'modules',
    selectedTheme: 'rural',
    selectedQType: 'zuowen',
    selectedRegion: 'all',
    consensusRecent: 3,
    syncCode: (localStorage.getItem(LS_KEYS.syncCode) || 'SHENLUN2027').toUpperCase(),
    news: readLS(LS_KEYS.news, initialSeedNews),
    sources: readLS(
      LS_KEYS.sources,
      DATA.DEFAULT_NEWS_SOURCES.map((s, idx) => ({
        id: idx + 1,
        ...s,
        last_status: 'pending',
        last_message: '点击「立即联网拉取」更新最新权威时政',
        items_fetched: 0,
      }))
    ),
    bookmarks: readLS(LS_KEYS.bookmarks, []),
    notes: readLS(LS_KEYS.notes, []),
    targets: readLS(LS_KEYS.targets, ['guokao', 'henan', 'chongqing']),
    checkins: readLS(LS_KEYS.checkins, []),
    regions: ['国考', '华中', '西南', '华东', '华北', '华南', '东北', '西北'],
    currentPack: null,
  };

  function themeShort(id) {
    return DATA.SHENLUN_THEMES.find((t) => t.id === id)?.short || id;
  }

  // TTS (Android Native Bridge or Browser Web Speech)
  function speakText(text) {
    stopSpeak();
    if (window.AndroidBridge && typeof window.AndroidBridge.speak === 'function') {
      window.AndroidBridge.speak(text);
      document.getElementById('btnStopTts').style.display = 'inline-flex';
      toast('已启动安卓原生语音朗读', 'ok');
      return;
    }
    if ('speechSynthesis' in window) {
      const u = new SpeechSynthesisUtterance(text);
      u.lang = 'zh-CN';
      u.rate = 1.05;
      u.onend = () => { document.getElementById('btnStopTts').style.display = 'none'; };
      window.speechSynthesis.speak(u);
      document.getElementById('btnStopTts').style.display = 'inline-flex';
      toast('正在语音朗读（通勤磨耳朵）', 'ok');
    } else {
      toast('当前设备暂不支持语音朗读', 'err');
    }
  }

  function stopSpeak() {
    if (window.AndroidBridge && typeof window.AndroidBridge.stopSpeak === 'function') {
      window.AndroidBridge.stopSpeak();
    }
    if ('speechSynthesis' in window) window.speechSynthesis.cancel();
    document.getElementById('btnStopTts').style.display = 'none';
  }

  // Live News Sync:
  // 1) Inside Android APK -> uses native JavaBridge.fetchUrl(rssUrl) directly over 4G/5G/Wi-Fi (zero CORS!)
  // 2) On GitHub Pages web -> fetches cloud-synced `./data/news-latest.json` updated every 6 hours by GitHub Actions!
  async function syncNewsNow() {
    toast('正在联网更新最新权威时政...', 'info');
    let added = 0;
    let okSources = 0;

    if (window.AndroidBridge && typeof window.AndroidBridge.fetchUrl === 'function') {
      // Native Android direct RSS fetch!
      const merged = [...state.news];
      const existingTitles = new Set(merged.map((x) => x.title));

      for (const src of state.sources) {
        try {
          const xml = window.AndroidBridge.fetchUrl(src.url);
          if (!xml || xml.startsWith('ERROR:')) throw new Error(xml || '拉取失败');
          const parsed = parseRssXml(xml, src.name);
          let srcAdded = 0;
          for (const item of parsed) {
            if (!existingTitles.has(item.title)) {
              existingTitles.add(item.title);
              merged.unshift(item);
              added++;
              srcAdded++;
            }
          }
          src.last_status = 'ok';
          src.items_fetched = parsed.length;
          src.last_message = `成功拉取 ${parsed.length} 条（新增 ${srcAdded} 条）`;
          okSources++;
        } catch (err) {
          src.last_status = 'error';
          src.last_message = `同步失败：${err.message || err}`;
        }
      }

      state.news = merged.slice(0, 120);
      writeLS(LS_KEYS.news, state.news);
      writeLS(LS_KEYS.sources, state.sources);
      refreshNewsSelect();
      renderNews();
      toast(`手机直连同步完成：成功 ${okSources}/${state.sources.length} 源，新增 ${added} 条最新时政`, 'ok');
      return;
    }

    // Cloud GitHub Pages mode: fetch auto-updated JSON snapshot from GitHub Actions!
    try {
      const resp = await fetch(`./data/news-latest.json?t=${Date.now()}`);
      if (!resp.ok) throw new Error(`HTTP ${resp.status}`);
      const payload = await resp.json();
      const cloudItems = payload.items || [];
      const existingTitles = new Set(state.news.map((x) => x.title));
      const merged = [...state.news];
      for (const item of cloudItems) {
        if (!existingTitles.has(item.title)) {
          existingTitles.add(item.title);
          merged.unshift(item);
          added++;
        }
      }
      if (payload.sources?.length) {
        state.sources = payload.sources;
      }
      state.news = merged.slice(0, 120);
      writeLS(LS_KEYS.news, state.news);
      writeLS(LS_KEYS.sources, state.sources);
      refreshNewsSelect();
      renderNews();
      toast(`已从云端同步最新时政（共 ${cloudItems.length} 条，新增 ${added} 条）`, 'ok');
    } catch (err) {
      toast('当前处于离线模式，已展示本地缓存时政库', 'info');
    }
  }

  function switchTab(tab) {
    state.tab = tab;
    document.querySelectorAll('[data-tab]').forEach((b) => b.classList.toggle('active', b.dataset.tab === tab));
    document.querySelectorAll('.tab-panel').forEach((p) => p.classList.toggle('active', p.id === `tab-${tab}`));
    const [t, s] = TAB_TITLES[tab] || ['', ''];
    document.getElementById('topTitle').textContent = t;
    document.getElementById('topSub').textContent = s;
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }

  function renderSelectors() {
    const qWrap = document.getElementById('qTypeChips');
    qWrap.innerHTML = DATA.QUESTION_TYPES.map(
      (q) => `<button class="chip ${state.selectedQType === q.id ? 'active' : ''}" data-qtype="${q.id}">${esc(q.name)}</button>`
    ).join('');
    qWrap.querySelectorAll('.chip').forEach((b) => {
      b.addEventListener('click', () => {
        state.selectedQType = b.dataset.qtype;
        renderSelectors();
        runGenerate();
      });
    });

    const tWrap = document.getElementById('themeChips');
    tWrap.innerHTML = DATA.SHENLUN_THEMES.map(
      (t) => `<button class="chip ${state.selectedTheme === t.id ? 'active' : ''}" data-theme="${t.id}">${esc(t.short)}</button>`
    ).join('');
    tWrap.querySelectorAll('.chip').forEach((b) => {
      b.addEventListener('click', () => {
        state.selectedTheme = b.dataset.theme;
        renderSelectors();
        runGenerate();
      });
    });

    const themeOpts = `<option value="all">全部8大主题</option>` + DATA.SHENLUN_THEMES.map((t) => `<option value="${t.id}">${esc(t.name)}</option>`).join('');
    const ptf = document.getElementById('phraseThemeFilter');
    const ntf = document.getElementById('newsThemeFilter');
    if (ptf.options.length <= 1) ptf.innerHTML = themeOpts;
    if (ntf.options.length <= 1) ntf.innerHTML = themeOpts;

    const ps = document.getElementById('genProvinceSelect');
    if (ps.options.length <= 1) {
      ps.innerHTML = `<option value="">不限定具体省份（通用国省考视角）</option>` +
        DATA.PROVINCES.map((p) => `<option value="${p.id}">${esc(p.name)}（${esc(p.region)}）</option>`).join('');
    }
    refreshNewsSelect();
  }

  function refreshNewsSelect() {
    const ns = document.getElementById('genNewsSelect');
    const prev = ns.value;
    ns.innerHTML = `<option value="">不绑定单条新闻（按主题综合生成）</option>` +
      state.news.slice(0, 25).map((n) => `<option value="${esc(n.id)}">[${esc(themeShort(n.theme))}] ${esc(n.title.slice(0, 34))}</option>`).join('');
    if (prev) ns.value = prev;
  }

  function runGenerate() {
    const provId = document.getElementById('genProvinceSelect').value;
    const newsId = document.getElementById('genNewsSelect').value;
    const province = provId ? DATA.PROVINCES.find((p) => p.id === provId) : null;
    const newsItem = newsId ? state.news.find((n) => String(n.id) === String(newsId)) : null;
    const p = generatePack({ themeId: state.selectedTheme, questionTypeId: state.selectedQType, province, newsItem });
    state.currentPack = p;

    const el = document.getElementById('packResultCard');
    el.innerHTML = `
      <div class="pack-header">
        <div>
          <div style="display:flex;gap:6px;flex-wrap:wrap;margin-bottom:5px;">
            <span class="tag tag-red">${esc(p.question_type.name)}</span>
            <span class="tag tag-indigo">${esc(p.theme.name)}</span>
            ${p.province ? `<span class="tag tag-amber">叠加考情：${esc(p.province.name)}</span>` : ''}
            ${p.news_item ? `<span class="tag tag-green">已结合最新时政</span>` : ''}
          </div>
          <div class="muted small">得分要领：${esc(p.question_type.scoreTip)}</div>
        </div>
        <div class="pack-actions">
          <button class="btn btn-sm btn-outline" id="btnSpeakPack">🔊 朗读背诵</button>
          <button class="btn btn-sm btn-outline" id="btnCopyPack">📋 复制全文</button>
          <button class="btn btn-sm btn-soft" id="btnSavePackBookmark">⭐ 收藏</button>
        </div>
      </div>
      <div class="pack-block">
        <h4>📌 参考拟题与模块作答骨架</h4>
        <div style="display:flex;flex-wrap:wrap;gap:6px;margin-bottom:10px;">
          ${p.title_ideas.map((t) => `<span class="tag">${esc(t)}</span>`).join('')}
        </div>
        <pre class="pack-pre">${esc(p.template_body)}</pre>
      </div>
      <div class="two-col-pack">
        <div class="pack-block">
          <h4>🏛️ 高分官方原话与规范提法</h4>
          <ul class="pack-list">${p.official_quotes.map((q) => `<li>${esc(q)}</li>`).join('')}</ul>
          <div class="muted small" style="margin-top:8px;">政策出处：${esc(p.policy_ref)}</div>
        </div>
        <div class="pack-block">
          <h4>💡 典型基层与地方实践案例</h4>
          <ul class="pack-list">${p.cases.map((c) => `<li>${esc(c)}</li>`).join('')}</ul>
        </div>
      </div>
    `;

    document.getElementById('btnSpeakPack').addEventListener('click', () => speakText(p.tts_script));
    document.getElementById('btnCopyPack').addEventListener('click', async () => {
      const txt = `${p.title_ideas[0]}\n\n${p.template_body}\n\n【官方原话】\n${p.official_quotes.join('\n')}`;
      try { await navigator.clipboard.writeText(txt); } catch {}
      toast('已复制申论素材包', 'ok');
    });
    document.getElementById('btnSavePackBookmark').addEventListener('click', () => {
      addBookmark(`pack-${p.theme.id}-${p.question_type.id}-${p.province?.id || 'all'}`, `[${p.question_type.name}] ${p.theme.name}${p.province ? ` · ${p.province.name}` : ''}`, p.template_body.slice(0, 260), '模块素材包');
    });
  }

  function addBookmark(key, title, content, tag) {
    state.bookmarks = [{ key, title, content, tag }, ...state.bookmarks.filter((b) => b.key !== key)];
    writeLS(LS_KEYS.bookmarks, state.bookmarks);
    renderSync();
    toast('已收藏到素材本', 'ok');
  }

  function renderPhrases() {
    const themeVal = document.getElementById('phraseThemeFilter').value || 'all';
    const masked = document.getElementById('chkMaskMode').checked;
    const list = themeVal === 'all' ? DATA.STANDARD_PHRASES : DATA.STANDARD_PHRASES.filter((x) => x.theme === themeVal);
    const grid = document.getElementById('phraseGrid');
    grid.innerHTML = list.map((x) => `
      <div class="phrase-card ${masked ? 'masked' : ''}" data-pid="${x.id}">
        <div class="phrase-foot">
          <span class="tag tag-indigo">${esc(themeShort(x.theme))}</span>
          <span class="tag">${esc(x.tag)}</span>
        </div>
        <div class="phrase-colloquial">大白话：${esc(x.colloquial)}</div>
        <div class="phrase-official">${esc(x.official)}</div>
        <div class="phrase-foot">
          <span class="muted small">${masked ? '点击揭晓规范表述' : '点击朗读或收藏'}</span>
          <div style="display:flex;gap:4px;">
            <button class="btn btn-sm btn-outline" data-sp="${x.id}">🔊</button>
            <button class="btn btn-sm btn-soft" data-st="${x.id}">⭐</button>
          </div>
        </div>
      </div>
    `).join('');

    grid.querySelectorAll('.phrase-card').forEach((card) => {
      card.addEventListener('click', (e) => {
        if (e.target.closest('button')) return;
        if (card.classList.contains('masked')) card.classList.toggle('revealed');
      });
    });
    grid.querySelectorAll('[data-sp]').forEach((b) => {
      b.addEventListener('click', () => {
        const p = DATA.STANDARD_PHRASES.find((x) => x.id === b.dataset.sp);
        if (p) speakText(`规范表述：${p.official}`);
      });
    });
    grid.querySelectorAll('[data-st]').forEach((b) => {
      b.addEventListener('click', () => {
        const p = DATA.STANDARD_PHRASES.find((x) => x.id === b.dataset.st);
        if (p) addBookmark(`phrase-${p.id}`, `规范词：${p.colloquial.slice(0, 22)}...`, p.official, themeShort(p.theme));
      });
    });
  }

  function renderNews() {
    const theme = document.getElementById('newsThemeFilter').value || 'all';
    const q = document.getElementById('newsSearchInput').value.trim();

    document.getElementById('sourceStatusStrip').innerHTML = state.sources.map((s) => `
      <span class="tag ${s.last_status === 'ok' ? 'tag-green' : s.last_status === 'error' ? 'tag-red' : ''}">
        ${esc(s.name)}：${esc(s.last_status === 'ok' ? `正常(${s.items_fetched}条)` : s.last_status === 'error' ? '待重试' : '云端自动同步')}
      </span>
    `).join('');

    let filtered = state.news;
    if (theme !== 'all') filtered = filtered.filter((n) => n.theme === theme);
    if (q) filtered = filtered.filter((n) => n.title.includes(q) || n.summary.includes(q) || (n.official_terms || []).some((t) => t.includes(q)));

    const list = document.getElementById('newsList');
    list.innerHTML = filtered.slice(0, 80).map((n) => `
      <article class="news-card">
        <div class="news-head">
          <div class="news-title">${esc(n.title)}</div>
          <span class="tag ${n.is_live ? 'tag-green' : 'tag-indigo'}">${n.is_live ? '联网实时' : '精选母源'}</span>
        </div>
        <div class="news-summary">${esc(n.summary)}</div>
        <div class="news-terms">
          <span class="tag tag-red">主题：${esc(themeShort(n.theme))}</span>
          <span class="tag">${esc(n.question_types)}</span>
          ${(n.official_terms || []).map((t) => `<span class="tag tag-amber">热词：${esc(t)}</span>`).join('')}
        </div>
        <div class="news-angle">💡 ${esc(n.shenlun_angle)}</div>
        <div class="news-foot">
          <span class="muted small">${esc(n.source_name)} · ${esc(String(n.published_at || '').slice(0, 10))}</span>
          <div style="display:flex;gap:6px;flex-wrap:wrap;">
            <button class="btn btn-sm btn-primary" data-ntg="${esc(n.id)}">✨ 带入模块生成</button>
            <button class="btn btn-sm btn-outline" data-nsv="${esc(n.id)}">⭐ 收藏</button>
            <a class="btn btn-sm btn-outline" href="${esc(n.url)}" target="_blank" rel="noopener">原文 ↗</a>
          </div>
        </div>
      </article>
    `).join('') || `<div class="card muted" style="text-align:center;">暂无匹配时政新闻</div>`;

    list.querySelectorAll('[data-ntg]').forEach((b) => {
      b.addEventListener('click', () => {
        const n = state.news.find((x) => String(x.id) === b.dataset.ntg);
        if (!n) return;
        state.selectedTheme = n.theme;
        renderSelectors();
        document.getElementById('genNewsSelect').value = String(n.id);
        switchTab('modules');
        runGenerate();
        toast('已结合该条时政生成申论素材包', 'ok');
      });
    });
    list.querySelectorAll('[data-nsv]').forEach((b) => {
      b.addEventListener('click', () => {
        const n = state.news.find((x) => String(x.id) === b.dataset.nsv);
        if (n) addBookmark(`news-${n.id}`, n.title, `热词：${(n.official_terms || []).join('、')} | ${n.shenlun_angle}`, '时政热词');
      });
    });
  }

  function renderMeetings() {
    const consensus = computeMeetingConsensus(state.consensusRecent);
    const cList = document.getElementById('consensusList');
    cList.innerHTML = consensus.map((c, idx) => `
      <div class="consensus-item">
        <div class="consensus-top">
          <div>
            <strong>${idx + 1}. ${esc(c.topic)}</strong>
            <span class="tag tag-red" style="margin-left:6px;">${c.mention_count}/${c.total_meetings} 次会议重点提及</span>
            <span class="tag tag-amber">${esc(c.heat)}</span>
          </div>
          <button class="btn btn-sm btn-soft" data-cg="${esc(c.theme)}">✨ 生成素材</button>
        </div>
        <div class="consensus-bar-track"><div class="consensus-bar-fill" style="width:${c.ratio}%"></div></div>
        <div class="muted small">${esc(c.exam_advice)}</div>
        <div class="consensus-mentions">
          ${c.mentions.map((m) => `<div class="mention-row"><strong>【${esc(m.meeting_name)} · ${esc(m.date)}】</strong>${esc(m.phrase)}</div>`).join('')}
        </div>
      </div>
    `).join('');

    cList.querySelectorAll('[data-cg]').forEach((b) => {
      b.addEventListener('click', () => {
        state.selectedTheme = b.dataset.cg;
        renderSelectors();
        switchTab('modules');
        runGenerate();
      });
    });

    const mGrid = document.getElementById('meetingGrid');
    mGrid.innerHTML = DATA.MEETINGS.map((m) => `
      <article class="meeting-card">
        <div style="display:flex;justify-content:space-between;gap:8px;align-items:flex-start;">
          <div>
            <h3 style="font-size:15.5px;font-weight:800;">${esc(m.name)}</h3>
            <div class="muted small">${esc(m.date)} · ${esc(m.level)}</div>
          </div>
          <button class="btn btn-sm btn-outline" data-sm="${m.id}">🔊 朗读</button>
        </div>
        <div style="font-size:13px;color:var(--text-2);">${esc(m.summary)}</div>
        <div style="display:flex;flex-direction:column;gap:6px;">
          ${m.must_know_quotes.map((q) => `<div class="meeting-quote">“${esc(q)}”</div>`).join('')}
        </div>
        <ul class="pack-list">${m.key_deployments.map((d) => `<li>${esc(d)}</li>`).join('')}</ul>
        <div class="news-angle">🎯 考法点拨：${esc(m.exam_focus)}</div>
      </article>
    `).join('');

    mGrid.querySelectorAll('[data-sm]').forEach((b) => {
      b.addEventListener('click', () => {
        const m = DATA.MEETINGS.find((x) => x.id === b.dataset.sm);
        if (m) speakText(`${m.name}核心解读。${m.summary}必背原话：${m.must_know_quotes.join('。')}`);
      });
    });
  }

  function renderProvinces() {
    const rWrap = document.getElementById('regionFilterChips');
    const regions = ['all', ...state.regions];
    rWrap.innerHTML = regions.map((r) => `
      <button class="chip ${state.selectedRegion === r ? 'active' : ''}" data-reg="${esc(r)}">${r === 'all' ? '全部考区(25)' : esc(r)}</button>
    `).join('');
    rWrap.querySelectorAll('.chip').forEach((b) => {
      b.addEventListener('click', () => {
        state.selectedRegion = b.dataset.reg;
        renderProvinces();
      });
    });

    const q = document.getElementById('provinceSearchInput').value.trim();
    const targetSet = new Set(state.targets);
    let list = DATA.PROVINCES;
    if (state.selectedRegion !== 'all') list = list.filter((p) => p.region === state.selectedRegion);
    if (q) list = list.filter((p) => p.name.includes(q) || p.short.includes(q) || p.local_keywords.some((k) => k.includes(q)) || p.predictions.some((pr) => pr.title.includes(q)));
    list = [...list].sort((a, b) => Number(targetSet.has(b.id)) - Number(targetSet.has(a.id)));

    const grid = document.getElementById('provinceGrid');
    grid.innerHTML = list.map((p) => {
      const isT = targetSet.has(p.id);
      return `
        <article class="province-card ${isT ? 'is-target' : ''}">
          <div class="prov-head">
            <div>
              <div class="prov-name">${isT ? '🎯 ' : ''}${esc(p.name)}</div>
              <div class="muted small">${esc(p.region)} · ${esc(p.exam_type)}</div>
            </div>
            <button class="btn btn-sm ${isT ? 'btn-primary' : 'btn-outline'}" data-tt="${p.id}">
              ${isT ? '已设为目标' : '+ 设为目标'}
            </button>
          </div>
          <div style="font-size:12.5px;color:var(--text-2);">${esc(p.paper_style)}</div>
          <div class="news-terms">${p.local_keywords.map((k) => `<span class="tag tag-indigo">${esc(k)}</span>`).join('')}</div>
          <div style="display:flex;flex-direction:column;gap:7px;">
            ${p.predictions.map((pr) => `
              <div class="pred-item">
                <div class="pred-top">
                  <span>${esc(pr.title)}</span>
                  <span class="stars">${'★'.repeat(pr.probability)}</span>
                </div>
                <div class="muted small">${esc(pr.angle)}</div>
                <div style="display:flex;justify-content:space-between;align-items:center;margin-top:2px;">
                  <span class="tag tag-red">${esc(themeShort(pr.theme))}</span>
                  <button class="btn btn-sm btn-soft" data-pg="${p.id}|${pr.theme}">✨ 生成本省素材包</button>
                </div>
              </div>
            `).join('')}
          </div>
        </article>
      `;
    }).join('') || `<div class="card muted">未找到匹配的省份考情</div>`;

    grid.querySelectorAll('[data-tt]').forEach((b) => {
      b.addEventListener('click', () => {
        const s = new Set(state.targets);
        if (s.has(b.dataset.tt)) s.delete(b.dataset.tt);
        else s.add(b.dataset.tt);
        state.targets = Array.from(s);
        writeLS(LS_KEYS.targets, state.targets);
        renderProvinces();
        toast('已更新目标考区置顶', 'ok');
      });
    });
    grid.querySelectorAll('[data-pg]').forEach((b) => {
      b.addEventListener('click', () => {
        const [pid, tid] = b.dataset.pg.split('|');
        state.selectedTheme = tid;
        renderSelectors();
        document.getElementById('genProvinceSelect').value = pid;
        switchTab('modules');
        runGenerate();
        toast('已按本省考情与预测主题生成素材包', 'ok');
      });
    });
  }

  function renderSync() {
    document.getElementById('sideSyncChip').textContent = window.AndroidBridge ? '安卓独立版 · 离线可用' : '公网云端版 · 自动同步';
    document.getElementById('syncCodeInput').value = state.syncCode;
    const isAndroid = Boolean(window.AndroidBridge);
    document.getElementById('lanUrlsList').innerHTML = isAndroid
      ? `<div>✅ 当前运行在 <strong>安卓原生独立 App</strong> 模式（支持手机 4G/5G 直接拉取人民网/中新网时政，无需电脑开机）</div>`
      : `<div>🌐 当前公网链接：<strong>${esc(location.href.split('#')[0])}</strong></div>`;

    const today = new Date().toISOString().slice(0, 10);
    const doneToday = state.checkins.includes(today);
    document.getElementById('checkinSub').textContent = `累计已坚持打卡 ${state.checkins.length} 天`;
    document.getElementById('btnDailyCheckin').textContent = doneToday ? '🎉 今日已打卡' : '✅ 今日打卡';

    document.getElementById('notesList').innerHTML = state.notes.length
      ? state.notes.map((n) => `
        <div class="saved-row">
          <div><strong>${esc(n.title)}</strong><div class="muted small" style="white-space:pre-wrap;margin-top:3px;">${esc(n.content)}</div></div>
          <button class="btn btn-sm btn-outline" data-dn="${esc(n.key)}">删</button>
        </div>
      `).join('')
      : `<div class="muted small">暂无随手记，记录申论金句与复盘心得吧。</div>`;
    document.querySelectorAll('[data-dn]').forEach((b) => {
      b.addEventListener('click', () => {
        state.notes = state.notes.filter((x) => x.key !== b.dataset.dn);
        writeLS(LS_KEYS.notes, state.notes);
        renderSync();
      });
    });

    document.getElementById('bookmarksCount').textContent = `共 ${state.bookmarks.length} 条收藏`;
    document.getElementById('bookmarksList').innerHTML = state.bookmarks.length
      ? state.bookmarks.map((b) => `
        <div class="saved-row">
          <div><div><span class="tag tag-red" style="margin-right:6px;">${esc(b.tag || '收藏')}</span><strong>${esc(b.title)}</strong></div><div class="muted small" style="margin-top:4px;white-space:pre-wrap;">${esc(b.content)}</div></div>
          <button class="btn btn-sm btn-outline" data-db="${esc(b.key)}">移除</button>
        </div>
      `).join('')
      : `<div class="muted small">还没有收藏任何素材，去「分模块生成」或「联网时政」点 ⭐ 收藏吧！</div>`;
    document.querySelectorAll('[data-db]').forEach((b) => {
      b.addEventListener('click', () => {
        state.bookmarks = state.bookmarks.filter((x) => x.key !== b.dataset.db);
        writeLS(LS_KEYS.bookmarks, state.bookmarks);
        renderSync();
      });
    });
  }

  function renderModalSources() {
    const wrap = document.getElementById('modalSourcesList');
    wrap.innerHTML = state.sources.map((s) => `
      <div class="saved-row">
        <div><strong>${esc(s.name)}</strong><div class="muted small" style="word-break:break-all;">${esc(s.url)}</div></div>
        <button class="btn btn-sm btn-outline" data-dr="${s.id}">删除</button>
      </div>
    `).join('');
    wrap.querySelectorAll('[data-dr]').forEach((b) => {
      b.addEventListener('click', () => {
        state.sources = state.sources.filter((x) => String(x.id) !== b.dataset.dr);
        writeLS(LS_KEYS.sources, state.sources);
        renderModalSources();
        renderNews();
      });
    });
  }

  function bindAll() {
    document.querySelectorAll('[data-tab]').forEach((b) => b.addEventListener('click', () => switchTab(b.dataset.tab)));
    document.getElementById('btnStopTts').addEventListener('click', stopSpeak);
    document.getElementById('btnGeneratePack').addEventListener('click', runGenerate);
    document.getElementById('genProvinceSelect').addEventListener('change', runGenerate);
    document.getElementById('genNewsSelect').addEventListener('change', runGenerate);
    document.getElementById('chkMaskMode').addEventListener('change', renderPhrases);
    document.getElementById('phraseThemeFilter').addEventListener('change', renderPhrases);
    document.getElementById('btnTopSyncNews').addEventListener('click', syncNewsNow);
    document.getElementById('btnSideSyncNews').addEventListener('click', syncNewsNow);
    document.getElementById('btnSyncNewsNow').addEventListener('click', syncNewsNow);
    document.getElementById('newsSearchInput').addEventListener('input', renderNews);
    document.getElementById('newsThemeFilter').addEventListener('change', renderNews);
    document.getElementById('provinceSearchInput').addEventListener('input', renderProvinces);

    document.querySelectorAll('#consensusRangeBtns .seg-btn').forEach((b) => {
      b.addEventListener('click', () => {
        document.querySelectorAll('#consensusRangeBtns .seg-btn').forEach((x) => x.classList.remove('active'));
        b.classList.add('active');
        state.consensusRecent = Number(b.dataset.recent);
        renderMeetings();
      });
    });

    document.getElementById('btnSwitchSyncCode').addEventListener('click', () => {
      const code = document.getElementById('syncCodeInput').value.trim().toUpperCase();
      if (!code) return;
      state.syncCode = code;
      localStorage.setItem(LS_KEYS.syncCode, code);
      toast(`当前标记同步码：${code}`, 'ok');
    });

    document.getElementById('btnDailyCheckin').addEventListener('click', () => {
      const today = new Date().toISOString().slice(0, 10);
      if (!state.checkins.includes(today)) {
        state.checkins.push(today);
        writeLS(LS_KEYS.checkins, state.checkins);
      }
      renderSync();
      toast('今日申论备考打卡成功！', 'ok');
    });

    document.getElementById('btnSaveNote').addEventListener('click', () => {
      const title = document.getElementById('noteTitleInput').value.trim();
      const content = document.getElementById('noteContentInput').value.trim();
      if (!title || !content) return toast('请填写标题和内容', 'err');
      state.notes.unshift({ key: `n-${Date.now()}`, title, content });
      writeLS(LS_KEYS.notes, state.notes);
      document.getElementById('noteTitleInput').value = '';
      document.getElementById('noteContentInput').value = '';
      renderSync();
      toast('笔记已保存', 'ok');
    });

    document.getElementById('btnManageSources').addEventListener('click', () => {
      renderModalSources();
      document.getElementById('sourcesModal').classList.remove('hidden');
    });
    document.getElementById('btnCloseSourcesModal').addEventListener('click', () => {
      document.getElementById('sourcesModal').classList.add('hidden');
    });
    document.getElementById('addSourceForm').addEventListener('submit', (e) => {
      e.preventDefault();
      state.sources.push({
        id: Date.now(),
        name: document.getElementById('newSrcName').value.trim(),
        url: document.getElementById('newSrcUrl').value.trim(),
        category: '自定义时政',
        enabled: 1,
        last_status: 'pending',
        items_fetched: 0,
      });
      writeLS(LS_KEYS.sources, state.sources);
      document.getElementById('addSourceForm').reset();
      renderModalSources();
      renderNews();
      toast('已添加时政订阅源', 'ok');
    });
  }

  bindAll();
  renderSelectors();
  runGenerate();
  renderPhrases();
  renderNews();
  renderMeetings();
  renderProvinces();
  renderSync();

  // Auto-load latest cloud news JSON silently on GitHub Pages!
  if (!window.AndroidBridge && location.protocol.startsWith('http')) {
    fetch(`./data/news-latest.json?t=${Date.now()}`)
      .then((r) => (r.ok ? r.json() : null))
      .then((payload) => {
        if (!payload?.items?.length) return;
        const existing = new Set(state.news.map((x) => x.title));
        const merged = [...state.news];
        for (const item of payload.items) {
          if (!existing.has(item.title)) {
            existing.add(item.title);
            merged.unshift(item);
          }
        }
        state.news = merged.slice(0, 120);
        if (payload.sources?.length) state.sources = payload.sources;
        writeLS(LS_KEYS.news, state.news);
        writeLS(LS_KEYS.sources, state.sources);
        refreshNewsSelect();
        renderNews();
      })
      .catch(() => {});
  }
})();
