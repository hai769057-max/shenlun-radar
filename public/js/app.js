const TAB_TITLES = {
  modules: ['申论分模块素材生成', '5大题型 × 8大主题 · 口水话转规范词 · 语音朗读'],
  news: ['联网时政新闻与官方表述', '自动拉取权威公开时政，提取官方热词直通申论答题'],
  meetings: ['最新会议报告与共性解读', '横向梳理近几次重磅会议反复强调的高频议题与演进'],
  provinces: ['全国25省市 + 国考 考情预测', '按考区精准掌握历年特点、地方政策热词与命题趋势'],
  sync: ['我的收藏与多端同步', '安卓 App 与苹果 Safari 浏览器通过同步码实时互通'],
};

const state = {
  tab: 'modules',
  syncCode: (localStorage.getItem('shenlun_sync_code') || 'SHENLUN2027').toUpperCase(),
  themes: [],
  questionTypes: [],
  phrases: [],
  provinces: [],
  regions: [],
  news: [],
  sources: [],
  meetings: [],
  consensus: [],
  consensusRecent: 3,
  selectedTheme: 'rural',
  selectedQType: 'zuowen',
  selectedRegion: 'all',
  currentPack: null,
  syncData: { bookmarks: [], notes: [], profile: {}, checkins: [] },
  lanUrls: [],
};

// Helpers
async function api(path, options = {}) {
  const res = await fetch(path, {
    headers: { 'Content-Type': 'application/json', ...(options.headers || {}) },
    ...options,
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error || `请求失败 (${res.status})`);
  return data;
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

// TTS Bridge (Android Native TextToSpeech OR Browser Web Speech API)
function speakText(text) {
  stopSpeak();
  if (window.AndroidBridge && typeof window.AndroidBridge.speak === 'function') {
    window.AndroidBridge.speak(text);
    document.getElementById('btnStopTts').style.display = 'inline-flex';
    toast('已启动安卓原生语音朗读', 'ok');
    return;
  }
  if ('speechSynthesis' in window) {
    const utter = new SpeechSynthesisUtterance(text);
    utter.lang = 'zh-CN';
    utter.rate = 1.05;
    utter.onend = () => {
      document.getElementById('btnStopTts').style.display = 'none';
    };
    window.speechSynthesis.speak(utter);
    document.getElementById('btnStopTts').style.display = 'inline-flex';
    toast('正在语音朗读（通勤磨耳朵）', 'ok');
  } else {
    toast('当前浏览器暂不支持语音朗读', 'err');
  }
}

function stopSpeak() {
  if (window.AndroidBridge && typeof window.AndroidBridge.stopSpeak === 'function') {
    window.AndroidBridge.stopSpeak();
  }
  if ('speechSynthesis' in window) {
    window.speechSynthesis.cancel();
  }
  document.getElementById('btnStopTts').style.display = 'none';
}

function themeNameById(id) {
  return state.themes.find((t) => t.id === id)?.short || id;
}

// Navigation
function switchTab(tab) {
  state.tab = tab;
  document.querySelectorAll('[data-tab]').forEach((btn) => {
    btn.classList.toggle('active', btn.dataset.tab === tab);
  });
  document.querySelectorAll('.tab-panel').forEach((p) => {
    p.classList.toggle('active', p.id === `tab-${tab}`);
  });
  const [title, sub] = TAB_TITLES[tab] || ['', ''];
  document.getElementById('topTitle').textContent = title;
  document.getElementById('topSub').textContent = sub;

  if (tab === 'news' && state.news.length === 0) loadNews();
  if (tab === 'meetings' && state.meetings.length === 0) loadMeetings();
  if (tab === 'provinces' && state.provinces.length === 0) loadProvinces();
  if (tab === 'sync') renderSyncTab();
  window.scrollTo({ top: 0, behavior: 'smooth' });
}

// 1. Bootstrap & Modules Tab
async function loadBootstrap() {
  const [boot, provData, newsData] = await Promise.all([
    api('/api/bootstrap'),
    api('/api/provinces'),
    api('/api/news'),
  ]);
  state.themes = boot.themes || [];
  state.questionTypes = boot.question_types || [];
  state.phrases = boot.standard_phrases || [];
  state.lanUrls = boot.lan_urls || [];
  state.provinces = provData.provinces || [];
  state.regions = provData.regions || [];
  state.news = newsData.items || [];
  state.sources = newsData.sources || [];

  renderSelectors();
  renderPhrases();
  renderNewsList();
  renderProvinces();
  await loadSyncState();
  await generateCurrentPack();
}

function renderSelectors() {
  // Question Type Chips
  const qWrap = document.getElementById('qTypeChips');
  qWrap.innerHTML = state.questionTypes
    .map(
      (q) => `<button class="chip ${state.selectedQType === q.id ? 'active' : ''}" data-qtype="${q.id}">${esc(q.name)}</button>`
    )
    .join('');
  qWrap.querySelectorAll('.chip').forEach((btn) => {
    btn.addEventListener('click', () => {
      state.selectedQType = btn.dataset.qtype;
      renderSelectors();
      generateCurrentPack();
    });
  });

  // Theme Chips
  const tWrap = document.getElementById('themeChips');
  tWrap.innerHTML = state.themes
    .map(
      (t) => `<button class="chip ${state.selectedTheme === t.id ? 'active' : ''}" data-theme="${t.id}">${esc(t.short)}</button>`
    )
    .join('');
  tWrap.querySelectorAll('.chip').forEach((btn) => {
    btn.addEventListener('click', () => {
      state.selectedTheme = btn.dataset.theme;
      renderSelectors();
      generateCurrentPack();
    });
  });

  // Theme dropdowns
  const themeOpts = `<option value="all">全部8大主题</option>` + state.themes.map((t) => `<option value="${t.id}">${esc(t.name)}</option>`).join('');
  document.getElementById('phraseThemeFilter').innerHTML = themeOpts;
  document.getElementById('newsThemeFilter').innerHTML = themeOpts;

  // Province select in generator
  const provSel = document.getElementById('genProvinceSelect');
  const prevProv = provSel.value;
  provSel.innerHTML =
    `<option value="">不限定具体省份（通用国省考视角）</option>` +
    state.provinces.map((p) => `<option value="${p.id}">${esc(p.name)}（${esc(p.region)}）</option>`).join('');
  if (prevProv) provSel.value = prevProv;

  // News select in generator
  refreshGeneratorNewsSelect();
}

function refreshGeneratorNewsSelect() {
  const newsSel = document.getElementById('genNewsSelect');
  const prevNews = newsSel.value;
  newsSel.innerHTML =
    `<option value="">不绑定单条新闻（按主题综合生成）</option>` +
    state.news
      .slice(0, 25)
      .map((n) => `<option value="${n.id}">[${esc(themeNameById(n.theme))}] ${esc(n.title.slice(0, 36))}</option>`)
      .join('');
  if (prevNews) newsSel.value = prevNews;
}

async function generateCurrentPack() {
  const provinceId = document.getElementById('genProvinceSelect').value || null;
  const newsId = document.getElementById('genNewsSelect').value || null;
  const data = await api('/api/generate', {
    method: 'POST',
    body: JSON.stringify({
      themeId: state.selectedTheme,
      questionTypeId: state.selectedQType,
      provinceId,
      newsId,
    }),
  });
  state.currentPack = data.pack;
  renderPackResult();
}

function renderPackResult() {
  const p = state.currentPack;
  if (!p) return;
  const container = document.getElementById('packResultCard');
  container.innerHTML = `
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
        <button class="btn btn-sm btn-soft" id="btnSavePackBookmark">⭐ 收藏同步</button>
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
        <ul class="pack-list">
          ${p.official_quotes.map((q) => `<li>${esc(q)}</li>`).join('')}
        </ul>
        <div class="muted small" style="margin-top:8px;">政策出处：${esc(p.policy_ref)}</div>
      </div>
      <div class="pack-block">
        <h4>💡 典型基层与地方实践案例</h4>
        <ul class="pack-list">
          ${p.cases.map((c) => `<li>${esc(c)}</li>`).join('')}
        </ul>
      </div>
    </div>
  `;

  document.getElementById('btnSpeakPack').addEventListener('click', () => speakText(p.tts_script));
  document.getElementById('btnCopyPack').addEventListener('click', async () => {
    const full = `${p.title_ideas[0]}\n\n${p.template_body}\n\n【官方原话】\n${p.official_quotes.join('\n')}`;
    await navigator.clipboard.writeText(full).catch(() => {});
    toast('已复制完整申论素材包', 'ok');
  });
  document.getElementById('btnSavePackBookmark').addEventListener('click', async () => {
    const key = `pack-${p.theme.id}-${p.question_type.id}-${p.province?.id || 'all'}`;
    await saveSyncItem('bookmark', key, {
      title: `[${p.question_type.name}] ${p.theme.name}${p.province ? ` · ${p.province.name}` : ''}`,
      content: p.template_body.slice(0, 260),
      tag: '模块素材包',
    });
    toast('已收藏并同步到所有设备', 'ok');
  });
}

function renderPhrases() {
  const themeVal = document.getElementById('phraseThemeFilter').value || 'all';
  const masked = document.getElementById('chkMaskMode').checked;
  const list = themeVal === 'all' ? state.phrases : state.phrases.filter((x) => x.theme === themeVal);
  const grid = document.getElementById('phraseGrid');
  grid.innerHTML = list
    .map(
      (x) => `
      <div class="phrase-card ${masked ? 'masked' : ''}" data-phrase-id="${x.id}">
        <div class="phrase-foot">
          <span class="tag tag-indigo">${esc(themeNameById(x.theme))}</span>
          <span class="tag">${esc(x.tag)}</span>
        </div>
        <div class="phrase-colloquial">大白话：${esc(x.colloquial)}</div>
        <div class="phrase-official">${esc(x.official)}</div>
        <div class="phrase-foot">
          <span class="muted small">${masked ? '点击揭晓规范表述' : '可点击朗读或收藏'}</span>
          <div style="display:flex;gap:4px;">
            <button class="btn btn-sm btn-outline" data-speak-phrase="${x.id}">🔊</button>
            <button class="btn btn-sm btn-soft" data-star-phrase="${x.id}">⭐</button>
          </div>
        </div>
      </div>
    `
    )
    .join('');

  grid.querySelectorAll('.phrase-card').forEach((card) => {
    card.addEventListener('click', (e) => {
      if (e.target.closest('button')) return;
      if (card.classList.contains('masked')) card.classList.toggle('revealed');
    });
  });

  grid.querySelectorAll('[data-speak-phrase]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const p = state.phrases.find((x) => x.id === btn.dataset.speakPhrase);
      if (p) speakText(`规范表述：${p.official}`);
    });
  });

  grid.querySelectorAll('[data-star-phrase]').forEach((btn) => {
    btn.addEventListener('click', async () => {
      const p = state.phrases.find((x) => x.id === btn.dataset.starPhrase);
      if (!p) return;
      await saveSyncItem('bookmark', `phrase-${p.id}`, {
        title: `规范词：${p.colloquial.slice(0, 22)}...`,
        content: p.official,
        tag: themeNameById(p.theme),
      });
      toast('规范表述已收藏并多端同步', 'ok');
    });
  });
}

// 2. Live News Tab
async function loadNews() {
  const theme = document.getElementById('newsThemeFilter').value || 'all';
  const q = document.getElementById('newsSearchInput').value.trim();
  const params = new URLSearchParams();
  if (theme !== 'all') params.set('theme', theme);
  if (q) params.set('q', q);

  const data = await api(`/api/news?${params.toString()}`);
  state.news = data.items || [];
  state.sources = data.sources || [];
  refreshGeneratorNewsSelect();
  renderNewsList();
}

function renderNewsList() {
  const strip = document.getElementById('sourceStatusStrip');
  strip.innerHTML = state.sources
    .map(
      (s) => `<span class="tag ${s.last_status === 'ok' ? 'tag-green' : s.last_status === 'error' ? 'tag-red' : ''}" title="${esc(s.last_message)}">
        ${esc(s.name)}：${esc(s.last_status === 'ok' ? `正常(${s.items_fetched}条)` : s.last_status === 'error' ? '待重试' : '待同步')}
      </span>`
    )
    .join('');

  const list = document.getElementById('newsList');
  if (!state.news.length) {
    list.innerHTML = `<div class="card muted" style="text-align:center;">暂无匹配时政新闻，请点击右上角「立即联网拉取」。</div>`;
    return;
  }

  list.innerHTML = state.news
    .map(
      (n) => `
      <article class="news-card">
        <div class="news-head">
          <div class="news-title">${esc(n.title)}</div>
          <span class="tag ${n.is_live ? 'tag-green' : 'tag-indigo'}">${n.is_live ? '联网实时' : '精选母源'}</span>
        </div>
        <div class="news-summary">${esc(n.summary)}</div>
        <div class="news-terms">
          <span class="tag tag-red">主题：${esc(themeNameById(n.theme))}</span>
          <span class="tag">${esc(n.question_types)}</span>
          ${(n.official_terms || []).map((t) => `<span class="tag tag-amber">热词：${esc(t)}</span>`).join('')}
        </div>
        <div class="news-angle">💡 ${esc(n.shenlun_angle)}</div>
        <div class="news-foot">
          <span class="muted small">${esc(n.source_name)} · ${esc(String(n.published_at || '').slice(0, 10))}</span>
          <div style="display:flex;gap:6px;flex-wrap:wrap;">
            <button class="btn btn-sm btn-primary" data-news-to-gen="${n.id}">✨ 带入模块生成</button>
            <button class="btn btn-sm btn-outline" data-news-save="${n.id}">⭐ 收藏</button>
            <a class="btn btn-sm btn-outline" href="${esc(n.url)}" target="_blank" rel="noopener">原文 ↗</a>
          </div>
        </div>
      </article>
    `
    )
    .join('');

  list.querySelectorAll('[data-news-to-gen]').forEach((btn) => {
    btn.addEventListener('click', async () => {
      const n = state.news.find((x) => x.id === Number(btn.dataset.newsToGen));
      if (!n) return;
      state.selectedTheme = n.theme;
      renderSelectors();
      document.getElementById('genNewsSelect').value = String(n.id);
      switchTab('modules');
      await generateCurrentPack();
      toast('已结合该条最新时政生成申论素材包', 'ok');
    });
  });

  list.querySelectorAll('[data-news-save]').forEach((btn) => {
    btn.addEventListener('click', async () => {
      const n = state.news.find((x) => x.id === Number(btn.dataset.newsSave));
      if (!n) return;
      await saveSyncItem('bookmark', `news-${n.id}`, {
        title: n.title,
        content: `热词：${(n.official_terms || []).join('、')} | ${n.shenlun_angle}`,
        tag: '时政热词',
      });
      toast('已收藏到多端素材本', 'ok');
    });
  });
}

async function triggerLiveNewsSync() {
  toast('正在联网拉取权威时政 RSS 并提炼官方表述...', 'info');
  try {
    const res = await api('/api/news/sync', { method: 'POST', body: JSON.stringify({}) });
    await loadNews();
    toast(`联网同步完成：成功 ${res.success_sources}/${res.sources_checked} 源，新增 ${res.total_added} 条最新时政`, 'ok');
  } catch (err) {
    toast(`联网同步失败：${err.message}`, 'err');
  }
}

// 3. Meetings & Cross-Meeting Consensus Tab
async function loadMeetings(recent = state.consensusRecent) {
  state.consensusRecent = recent;
  const data = await api(`/api/meetings?recent=${recent}`);
  state.meetings = data.meetings || [];
  state.consensus = data.consensus || [];
  renderMeetings();
}

function renderMeetings() {
  const cList = document.getElementById('consensusList');
  cList.innerHTML = state.consensus
    .map(
      (c, idx) => `
      <div class="consensus-item">
        <div class="consensus-top" data-toggle-cons="${idx}">
          <div>
            <strong>${idx + 1}. ${esc(c.topic)}</strong>
            <span class="tag tag-red" style="margin-left:6px;">${c.mention_count}/${c.total_meetings} 次会议重点提及</span>
            <span class="tag tag-amber">${esc(c.heat)}</span>
          </div>
          <div style="display:flex;gap:6px;">
            <button class="btn btn-sm btn-soft" data-cons-gen="${esc(c.theme)}">✨ 生成素材</button>
          </div>
        </div>
        <div class="consensus-bar-track"><div class="consensus-bar-fill" style="width:${c.ratio}%"></div></div>
        <div class="muted small">${esc(c.exam_advice)}</div>
        <div class="consensus-mentions" id="cons-detail-${idx}">
          ${c.mentions
            .map(
              (m) => `<div class="mention-row"><strong>【${esc(m.meeting_name)} · ${esc(m.date)}】</strong>${esc(m.phrase)}</div>`
            )
            .join('')}
        </div>
      </div>
    `
    )
    .join('');

  cList.querySelectorAll('[data-cons-gen]').forEach((btn) => {
    btn.addEventListener('click', async (e) => {
      e.stopPropagation();
      state.selectedTheme = btn.dataset.consGen;
      renderSelectors();
      switchTab('modules');
      await generateCurrentPack();
      toast('已切换至该高频共识议题的申论素材包', 'ok');
    });
  });

  const mGrid = document.getElementById('meetingGrid');
  mGrid.innerHTML = state.meetings
    .map(
      (m) => `
      <article class="meeting-card">
        <div style="display:flex;justify-content:space-between;gap:8px;align-items:flex-start;">
          <div>
            <h3 style="font-size:15.5px;font-weight:800;">${esc(m.name)}</h3>
            <div class="muted small">${esc(m.date)} · ${esc(m.level)}</div>
          </div>
          <button class="btn btn-sm btn-outline" data-speak-meeting="${m.id}">🔊 朗读</button>
        </div>
        <div style="font-size:13px;color:var(--text-2);">${esc(m.summary)}</div>
        <div style="display:flex;flex-direction:column;gap:6px;">
          ${m.must_know_quotes.map((q) => `<div class="meeting-quote">“${esc(q)}”</div>`).join('')}
        </div>
        <ul class="pack-list">
          ${m.key_deployments.map((d) => `<li>${esc(d)}</li>`).join('')}
        </ul>
        <div class="news-angle">🎯 考法点拨：${esc(m.exam_focus)}</div>
      </article>
    `
    )
    .join('');

  mGrid.querySelectorAll('[data-speak-meeting]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const m = state.meetings.find((x) => x.id === btn.dataset.speakMeeting);
      if (m) speakText(`${m.name}核心解读。${m.summary}必背原话：${m.must_know_quotes.join('。')}`);
    });
  });
}

// 4. 24 Provinces + National Exam Forecasts Tab
async function loadProvinces() {
  const q = document.getElementById('provinceSearchInput').value.trim();
  const params = new URLSearchParams();
  if (state.selectedRegion !== 'all') params.set('region', state.selectedRegion);
  if (q) params.set('q', q);

  const data = await api(`/api/provinces?${params.toString()}`);
  state.provinces = data.provinces || [];
  if (data.regions?.length) state.regions = data.regions;
  renderProvinces();
}

function renderProvinces() {
  const rWrap = document.getElementById('regionFilterChips');
  const regions = ['all', ...state.regions];
  rWrap.innerHTML = regions
    .map(
      (r) => `<button class="chip ${state.selectedRegion === r ? 'active' : ''}" data-region="${esc(r)}">${r === 'all' ? '全部考区(26)' : esc(r)}</button>`
    )
    .join('');
  rWrap.querySelectorAll('.chip').forEach((btn) => {
    btn.addEventListener('click', () => {
      state.selectedRegion = btn.dataset.region;
      loadProvinces();
    });
  });

  const targetIds = new Set(state.syncData.profile?.target_provinces?.ids || ['guokao', 'henan', 'chongqing']);
  const sorted = [...state.provinces].sort((a, b) => Number(targetIds.has(b.id)) - Number(targetIds.has(a.id)));

  const grid = document.getElementById('provinceGrid');
  if (!sorted.length) {
    grid.innerHTML = `<div class="card muted">未找到匹配的省份考情。</div>`;
    return;
  }

  grid.innerHTML = sorted
    .map((p) => {
      const isTarget = targetIds.has(p.id);
      return `
        <article class="province-card ${isTarget ? 'is-target' : ''}">
          <div class="prov-head">
            <div>
              <div class="prov-name">${isTarget ? '🎯 ' : ''}${esc(p.name)}</div>
              <div class="muted small">${esc(p.region)} · ${esc(p.exam_type)}</div>
            </div>
            <button class="btn btn-sm ${isTarget ? 'btn-primary' : 'btn-outline'}" data-toggle-target="${p.id}">
              ${isTarget ? '已设为目标' : '+ 设为目标'}
            </button>
          </div>
          <div style="font-size:12.5px;color:var(--text-2);">${esc(p.paper_style)}</div>
          <div class="news-terms">
            ${p.local_keywords.map((k) => `<span class="tag tag-indigo">${esc(k)}</span>`).join('')}
          </div>
          <div style="display:flex;flex-direction:column;gap:7px;">
            ${p.predictions
              .map(
                (pr) => `
              <div class="pred-item">
                <div class="pred-top">
                  <span>${esc(pr.title)}</span>
                  <span class="stars">${'★'.repeat(pr.probability)}</span>
                </div>
                <div class="muted small">${esc(pr.angle)}</div>
                <div style="display:flex;justify-content:space-between;align-items:center;margin-top:2px;">
                  <span class="tag tag-red">${esc(themeNameById(pr.theme))}</span>
                  <button class="btn btn-sm btn-soft" data-pred-gen="${p.id}|${pr.theme}">✨ 生成本省素材包</button>
                </div>
              </div>
            `
              )
              .join('')}
          </div>
        </article>
      `;
    })
    .join('');

  grid.querySelectorAll('[data-toggle-target]').forEach((btn) => {
    btn.addEventListener('click', async () => {
      const id = btn.dataset.toggleTarget;
      const cur = new Set(state.syncData.profile?.target_provinces?.ids || ['guokao', 'henan', 'chongqing']);
      if (cur.has(id)) cur.delete(id);
      else cur.add(id);
      await saveSyncItem('profile', 'target_provinces', { ids: Array.from(cur) });
      renderProvinces();
      toast('目标考区已同步置顶', 'ok');
    });
  });

  grid.querySelectorAll('[data-pred-gen]').forEach((btn) => {
    btn.addEventListener('click', async () => {
      const [provId, themeId] = btn.dataset.predGen.split('|');
      state.selectedTheme = themeId;
      renderSelectors();
      document.getElementById('genProvinceSelect').value = provId;
      switchTab('modules');
      await generateCurrentPack();
      toast('已按该省考情与预测主题生成申论素材包', 'ok');
    });
  });
}

// 5. Multi-Device Sync Tab
async function loadSyncState() {
  document.getElementById('sideSyncChip').textContent = `同步码：${state.syncCode}`;
  document.getElementById('syncCodeInput').value = state.syncCode;
  try {
    state.syncData = await api(`/api/sync/${encodeURIComponent(state.syncCode)}`);
  } catch {
    state.syncData = { bookmarks: [], notes: [], profile: {}, checkins: [] };
  }
  renderSyncTab();
}

async function saveSyncItem(itemType, itemKey, payload) {
  await api(`/api/sync/${encodeURIComponent(state.syncCode)}`, {
    method: 'PUT',
    body: JSON.stringify({ item_type: itemType, item_key: itemKey, payload }),
  });
  await loadSyncState();
}

async function deleteSyncItem(itemType, itemKey) {
  await api(`/api/sync/${encodeURIComponent(state.syncCode)}/${itemType}/${encodeURIComponent(itemKey)}`, {
    method: 'DELETE',
  });
  await loadSyncState();
}

function renderSyncTab() {
  // LAN URLs
  document.getElementById('lanUrlsList').innerHTML = state.lanUrls
    .map((u) => `<div><a href="${esc(u)}" target="_blank">${esc(u)}</a></div>`)
    .join('');

  // Check-ins
  const today = new Date().toISOString().slice(0, 10);
  const checkedToday = state.syncData.checkins?.some((c) => c.key === today);
  document.getElementById('checkinSub').textContent = `同步码「${state.syncCode}」累计已打卡 ${state.syncData.checkins?.length || 0} 天`;
  const btnChk = document.getElementById('btnDailyCheckin');
  btnChk.textContent = checkedToday ? '🎉 今日已打卡' : '✅ 今日打卡';

  // Notes
  const notesWrap = document.getElementById('notesList');
  const notes = state.syncData.notes || [];
  notesWrap.innerHTML = notes.length
    ? notes
        .map(
          (n) => `
        <div class="saved-row">
          <div>
            <strong>${esc(n.title)}</strong>
            <div class="muted small" style="white-space:pre-wrap;margin-top:3px;">${esc(n.content)}</div>
          </div>
          <button class="btn btn-sm btn-outline" data-del-note="${esc(n.key)}">删</button>
        </div>
      `
        )
        .join('')
    : `<div class="muted small">暂无随手记，写一条即可实时同步到安卓 App 和苹果浏览器。</div>`;

  notesWrap.querySelectorAll('[data-del-note]').forEach((b) => {
    b.addEventListener('click', async () => {
      await deleteSyncItem('note', b.dataset.delNote);
      toast('已删除笔记');
    });
  });

  // Bookmarks
  const bms = state.syncData.bookmarks || [];
  document.getElementById('bookmarksCount').textContent = `共 ${bms.length} 条收藏`;
  const bmWrap = document.getElementById('bookmarksList');
  bmWrap.innerHTML = bms.length
    ? bms
        .map(
          (b) => `
        <div class="saved-row">
          <div>
            <div><span class="tag tag-red" style="margin-right:6px;">${esc(b.tag || '收藏')}</span><strong>${esc(b.title)}</strong></div>
            <div class="muted small" style="margin-top:4px;white-space:pre-wrap;">${esc(b.content)}</div>
          </div>
          <button class="btn btn-sm btn-outline" data-del-bm="${esc(b.key)}">移除</button>
        </div>
      `
        )
        .join('')
    : `<div class="muted small">还没有收藏任何素材，去「分模块生成」或「联网时政」点 ⭐ 收藏吧！</div>`;

  bmWrap.querySelectorAll('[data-del-bm]').forEach((b) => {
    b.addEventListener('click', async () => {
      await deleteSyncItem('bookmark', b.dataset.delBm);
      toast('已移除收藏');
    });
  });
}

// Modal: RSS Sources
function renderModalSources() {
  const wrap = document.getElementById('modalSourcesList');
  wrap.innerHTML = state.sources
    .map(
      (s) => `
      <div class="saved-row">
        <div>
          <strong>${esc(s.name)}</strong>
          <div class="muted small" style="word-break:break-all;">${esc(s.url)}</div>
          <div class="muted small">${esc(s.last_message)}</div>
        </div>
        <button class="btn btn-sm btn-outline" data-del-rss="${s.id}">删除</button>
      </div>
    `
    )
    .join('');
  wrap.querySelectorAll('[data-del-rss]').forEach((b) => {
    b.addEventListener('click', async () => {
      await api(`/api/news/sources/${b.dataset.delRss}`, { method: 'DELETE' });
      await loadNews();
      renderModalSources();
      toast('已删除订阅源');
    });
  });
}

// Wire Events
function bindEvents() {
  document.querySelectorAll('[data-tab]').forEach((btn) => {
    btn.addEventListener('click', () => switchTab(btn.dataset.tab));
  });

  document.getElementById('btnStopTts').addEventListener('click', stopSpeak);
  document.getElementById('btnGeneratePack').addEventListener('click', generateCurrentPack);
  document.getElementById('genProvinceSelect').addEventListener('change', generateCurrentPack);
  document.getElementById('genNewsSelect').addEventListener('change', generateCurrentPack);

  document.getElementById('chkMaskMode').addEventListener('change', renderPhrases);
  document.getElementById('phraseThemeFilter').addEventListener('change', renderPhrases);

  document.getElementById('btnTopSyncNews').addEventListener('click', triggerLiveNewsSync);
  document.getElementById('btnSideSyncNews').addEventListener('click', triggerLiveNewsSync);
  document.getElementById('btnSyncNewsNow').addEventListener('click', triggerLiveNewsSync);

  let newsTimer = null;
  document.getElementById('newsSearchInput').addEventListener('input', () => {
    clearTimeout(newsTimer);
    newsTimer = setTimeout(loadNews, 220);
  });
  document.getElementById('newsThemeFilter').addEventListener('change', loadNews);

  document.querySelectorAll('#consensusRangeBtns .seg-btn').forEach((btn) => {
    btn.addEventListener('click', () => {
      document.querySelectorAll('#consensusRangeBtns .seg-btn').forEach((x) => x.classList.remove('active'));
      btn.classList.add('active');
      loadMeetings(Number(btn.dataset.recent));
    });
  });

  let provTimer = null;
  document.getElementById('provinceSearchInput').addEventListener('input', () => {
    clearTimeout(provTimer);
    provTimer = setTimeout(loadProvinces, 200);
  });

  // Sync tab actions
  document.getElementById('btnSwitchSyncCode').addEventListener('click', async () => {
    const code = document.getElementById('syncCodeInput').value.trim().toUpperCase();
    if (!/^[A-Z0-9_-]{3,32}$/.test(code)) {
      return toast('同步码需为 3-32 位字母、数字、下划线或短横线', 'err');
    }
    state.syncCode = code;
    localStorage.setItem('shenlun_sync_code', code);
    await loadSyncState();
    renderProvinces();
    toast(`已切换至同步码「${code}」并完成同步`, 'ok');
  });

  document.getElementById('btnDailyCheckin').addEventListener('click', async () => {
    const today = new Date().toISOString().slice(0, 10);
    await saveSyncItem('checkin', today, { done: true, date: today });
    toast('今日申论备考打卡成功！', 'ok');
  });

  document.getElementById('btnSaveNote').addEventListener('click', async () => {
    const title = document.getElementById('noteTitleInput').value.trim();
    const content = document.getElementById('noteContentInput').value.trim();
    if (!title || !content) return toast('请填写笔记标题和内容', 'err');
    await saveSyncItem('note', `n-${Date.now()}`, { title, content });
    document.getElementById('noteTitleInput').value = '';
    document.getElementById('noteContentInput').value = '';
    toast('笔记已保存并同步', 'ok');
  });

  // Sources modal
  document.getElementById('btnManageSources').addEventListener('click', () => {
    renderModalSources();
    document.getElementById('sourcesModal').classList.remove('hidden');
  });
  document.getElementById('btnCloseSourcesModal').addEventListener('click', () => {
    document.getElementById('sourcesModal').classList.add('hidden');
  });
  document.getElementById('addSourceForm').addEventListener('submit', async (e) => {
    e.preventDefault();
    try {
      await api('/api/news/sources', {
        method: 'POST',
        body: JSON.stringify({
          name: document.getElementById('newSrcName').value.trim(),
          url: document.getElementById('newSrcUrl').value.trim(),
        }),
      });
      document.getElementById('addSourceForm').reset();
      await loadNews();
      renderModalSources();
      toast('已添加时政订阅源', 'ok');
    } catch (err) {
      toast(err.message, 'err');
    }
  });
}

// Init
bindEvents();
loadBootstrap().catch((err) => toast(`初始化失败：${err.message}`, 'err'));
