/* 차곡차곡 BOOK CLUB 토론 페이지
   책 데이터(books/*.json) → 화면. 질문은 Apps Script 웹 앱(config.js의 API_URL)과 주고받는다.
   서버·JSON에서 온 질문 문자열은 textContent로만 넣는다. */
'use strict';
(() => {
const $ = (id) => document.getElementById(id);
const app = $('app');
const API = (typeof API_URL === 'string' ? API_URL : '').trim();
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const bOnly = (s) => esc(s).replace(/&lt;(\/?)b&gt;/g, '<$1b>');
const LS = {
  get(k, d = null) { try { const v = localStorage.getItem(k); return v === null ? d : v; } catch (e) { return d; } },
  set(k, v) { try { localStorage.setItem(k, v); } catch (e) {} },
  del(k) { try { localStorage.removeItem(k); } catch (e) {} },
  json(k, d) { try { const v = localStorage.getItem(k); return v ? JSON.parse(v) : d; } catch (e) { return d; } },
  setJ(k, v) { this.set(k, JSON.stringify(v)); },
};
const WIDE = () => window.innerWidth >= 1024;
function h(tag, attrs, ...kids) {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs || {})) {
    if (v == null || v === false) continue;
    if (k === 'class') el.className = v;
    else if (k === 'text') el.textContent = v;
    else el.setAttribute(k, v === true ? '' : v);
  }
  for (const c of kids.flat()) if (c != null && c !== false) el.append(c instanceof Node ? c : String(c));
  return el;
}

/* ---------- 날짜와 회차 ---------- */
const todayKST = () => new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Seoul', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date());
const dayDiff = (a, b) => Math.round((Date.parse(b + 'T00:00:00Z') - Date.parse(a + 'T00:00:00Z')) / 864e5);
const WD = '일월화수목금토';
function fmtDate(d) {
  const [y, m, dd] = d.split('-').map(Number);
  return `${m}월 ${dd}일(${WD[new Date(Date.UTC(y, m - 1, dd)).getUTCDay()]})`;
}
function dday(date, t) {
  if (!date) return '일정 미정';
  const n = dayDiff(t, date);
  return n === 0 ? 'D-day' : n > 0 ? `D-${n}` : `${-n}일 전`;
}
function meetInfo(entry, t) {
  const ms = entry.meetings || [];
  let i = ms.findIndex((m) => m.date && m.date >= t);
  if (i < 0) i = ms.findIndex((m) => !m.date);
  if (i < 0) i = ms.length - 1;
  const m = ms[i] || { no: 1, date: '', upTo: 1, place: '' };
  return { i, m, prev: i > 0 ? ms[i - 1].upTo : 0, upTo: m.upTo, total: ms.length, past: ms.length > 0 && ms.every((x) => x.date && x.date < t) };
}
function bookStatuses(books, t) {
  const st = new Map();
  const live = [];
  for (const b of books) {
    const inf = meetInfo(b, t);
    st.set(b.id, { ...inf, status: inf.past ? 'past' : 'upcoming' });
    if (!inf.past) live.push(b);
  }
  if (live.length) {
    const key = (b) => st.get(b.id).m.date || '9999-99-99';
    const cur = live.length === 1 ? live[0] : [...live].sort((a, b) => (key(a) < key(b) ? -1 : key(a) > key(b) ? 1 : 0))[0];
    st.get(cur.id).status = 'current';
  }
  return st;
}
const STATUS = { current: '이번 모임', upcoming: '다가오는 모임', past: '지난 모임' };
function whenText(m) { return m.date ? fmtDate(m.date) + (m.time ? ' ' + m.time : '') : '일정 미정'; }

/* ---------- 공통 상태 ---------- */
let IDX = null;
const BOOKS = new Map();
let S = null; // 지금 연 책 화면의 상태
let HOST = LS.get('bc:host') === '1';
const timers = new Set();
const observers = [];
let wl = null;
function device() {
  let d = LS.get('bc:device');
  if (!d || !/^[A-Za-z0-9-]{16,64}$/.test(d)) {
    d = (crypto.randomUUID ? crypto.randomUUID() : Array.from(crypto.getRandomValues(new Uint8Array(16)), (b) => b.toString(16).padStart(2, '0')).join(''));
    LS.set('bc:device', d);
  }
  return d;
}
async function fetchJSON(url) {
  const r = await fetch(url, { cache: 'no-cache' });
  if (!r.ok) throw new Error(r.status);
  return r.json();
}
// 암호 칸이 필요한가: 서버가 암호를 요구했고 아직 저장된 암호가 없을 때
const gated = () => !!API && LS.get('bc:needpass') === '1' && !LS.get('bc:pass');
async function api(action, data = {}, pass = LS.get('bc:pass', '')) {
  const ctl = new AbortController();
  const t = setTimeout(() => ctl.abort(), 10000);
  try {
    const r = await fetch(API, {
      method: 'POST', redirect: 'follow', signal: ctl.signal,
      headers: { 'Content-Type': 'text/plain;charset=utf-8' },
      body: JSON.stringify({ action, pass, device: device(), ...data }),
    });
    const j = await r.json();
    if (!j || typeof j !== 'object') throw new Error('bad');
    // 서버에 모임 암호가 설정돼 있을 때만 BAD_PASS가 온다. 그때부터 암호 칸을 보여준다.
    if (!j.ok && j.code === 'BAD_PASS') { LS.del('bc:pass'); LS.set('bc:needpass', '1'); }
    else if (j.ok) LS.del('bc:needpass');
    if (!j.ok && typeof j.message !== 'string') j.message = '요청을 처리하지 못했어요.';
    return j;
  } catch (e) {
    return { ok: false, code: 'NET', message: e.name === 'AbortError' ? '서버 응답이 늦어요. 잠시 뒤 다시 시도해 주세요.' : '서버에 연결하지 못했어요. 인터넷 연결을 확인해 주세요.' };
  } finally { clearTimeout(t); }
}

/* ---------- 라우팅 ---------- */
function cleanup() {
  for (const t of timers) clearInterval(t);
  timers.clear();
  while (observers.length) observers.pop().disconnect();
  document.body.className = '';
  if (wl) { wl.release().catch(() => {}); wl = null; }
  S = null;
}
async function route() {
  cleanup();
  try {
    if (!IDX) IDX = await fetchJSON('books/index.json');
  } catch (e) {
    app.innerHTML = '<div class="band"><div class="wrap"><h1>불러오지 못했어요</h1><p class="lede">인터넷 연결을 확인하고 <a href="">새로 고침</a>해 주세요.</p></div></div>';
    return;
  }
  const m = location.hash.match(/^#\/book\/([^/?#]+?)(?:\/(talk))?\/?$/);
  if (m) await openBook(decodeURIComponent(m[1]));
  else renderHome();
  const to = m && m[2] && $(m[2]);
  if (to) to.scrollIntoView({ block: 'start' }); else window.scrollTo(0, 0);
}
// 화면 전환: 지원하는 브라우저에서는 부드럽게 넘긴다
window.addEventListener('hashchange', () => {
  if (document.startViewTransition && !matchMedia('(prefers-reduced-motion: reduce)').matches) document.startViewTransition(route);
  else route();
});

/* ---------- 첫 화면: 모임 현황판 ---------- */
function renderHome() {
  document.documentElement.style.removeProperty('--accent-src');
  document.title = IDX.club || '독서모임';
  const t = todayKST();
  const st = bookStatuses(IDX.books || [], t);
  const byS = (s) => IDX.books.filter((b) => st.get(b.id).status === s);
  const nextKey = (b) => st.get(b.id).m.date || '9999';
  const upcoming = byS('upcoming').sort((a, b) => (nextKey(a) < nextKey(b) ? -1 : 1));
  const past = byS('past').sort((a, b) => ((a.meetings.at(-1).date || '') < (b.meetings.at(-1).date || '') ? 1 : -1));
  const cur = byS('current');
  const rangeTxt = (inf, b) => inf.m.range || `${progressLabel(b, inf.upTo)}까지`;
  const card = (b) => {
    const inf = st.get(b.id);
    return `<a class="bk" href="#/book/${esc(b.id)}" style="--c:${esc(b.color)}">
      <span class="badge">${STATUS[inf.status]}</span>
      <h3 style="margin-top:6px">${esc(b.title)}</h3>
      <p class="au">${esc(b.author)}</p>
      <div class="row"><span><b>${esc(whenText(inf.m))}</b>${inf.m.date ? ' · ' + dday(inf.m.date, t) : ''}</span></div>
      <div class="row"><span>${inf.i + 1}/${inf.total}회차</span><span>이번 범위 <b data-range="${esc(b.id)}">${esc(rangeTxt(inf, b))}</b></span></div>
    </a>`;
  };
  // 이번 모임: 실물 같은 책 표지 + 큰 D-day + 완독 여정
  const hero = (b) => {
    const inf = st.get(b.id), m = inf.m, ms = b.meetings || [];
    const dd = dday(m.date, t);
    const when = m.date ? `${fmtDate(m.date).replace(/\((.)\)/, ' $1요일')}` : '일정 미정';
    const hm = m.time ? (() => { const [H, M] = m.time.split(':').map(Number); return `${H < 12 ? '오전' : '오후'} ${H % 12 || 12}시${M ? ' ' + M + '분' : ''}`; })() : '';
    const sub = [hm, m.place].filter(Boolean).join(' · ');
    const href = `#/book/${esc(b.id)}`;
    const journey = ms.length > 1 ? `<div class="jr">
        <div class="jr-h"><span>${ms.length}회 완독 여정</span><small>회차를 눌러 보세요</small></div>
        <div class="jr-dots" style="--n:${ms.length};--p:${inf.past ? 1 : inf.i / (ms.length - 1)}">
          <i class="jr-trk"><i class="jr-fill"></i></i>
          ${ms.map((x, i) => `<button type="button" data-mi="${i}" class="${i < inf.i || inf.past ? 'done' : i === inf.i ? 'now' : ''}" aria-pressed="${i === inf.i}"><span>${i + 1}</span><small>${x.date ? esc(x.date.slice(5).replace('-', '.')) : '미정'}</small></button>`).join('')}
        </div>
        <div class="jr-sel" aria-live="polite"><b></b><span></span></div>
      </div>` : '';
    return `<section class="hero" style="--c:${esc(b.color)}" data-book="${esc(b.id)}">
      <p class="kick">${STATUS[inf.status]}</p>
      <div class="hero-g">
        <div class="hero-a">
          <a class="cover" href="${href}" aria-label="${esc(b.title)} 토론 페이지 열기">
            <span class="cv-au">${esc(b.authorEn || b.author)}</span>
            <span class="cv-t">${esc(b.title)}</span>
            <span class="cv-ed" data-ed="${esc(b.id)}"></span>
          </a>
          <div class="when">
            <span class="dd">${esc(dd)}</span>
            <b>${esc(when)}</b>
            ${sub ? `<span>${esc(sub)}</span>` : ''}
            <span class="rg">${inf.i + 1}/${inf.total}회차 · <b data-range="${esc(b.id)}">${esc(rangeTxt(inf, b))}</b></span>
          </div>
        </div>
        <div class="hero-b">
          ${m.date && m.time ? `<div class="cd" role="timer" aria-label="모임까지 남은 시간" data-at="${esc(m.date)}T${esc(m.time)}:00+09:00"></div>` : ''}
          ${journey}
          <div class="ctas">
            <a class="cta pri" href="${href}">토론 페이지 열기<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" aria-hidden="true"><path d="M5 12h14M13 6l6 6-6 6"/></svg></a>
            <a class="cta" href="${href}/talk" id="qn-${esc(b.id)}">토론 질문 보러 가기</a>
          </div>
        </div>
      </div>
    </section>`;
  };
  app.innerHTML = `<div class="band home"><div class="wrap">
    ${clubTitle(IDX.club)}
    ${cur.length ? '' : '<p class="lede" style="margin-bottom:24px">읽고 있는 책을 골라 주세요.</p>'}
    ${cur.map(hero).join('')}
    ${upcoming.length ? `<div class="secl">다가오는 모임</div>${upcoming.map(card).join('')}` : ''}
    ${past.length ? `<div class="secl">지난 책</div><div class="pastl">${past.map((b) => `<a class="bk" href="#/book/${esc(b.id)}" style="--c:${esc(b.color)}"><h3>${esc(b.title)}</h3><p class="au">${esc(b.author)}${b.meetings.at(-1).date ? ' · ' + esc(fmtDate(b.meetings.at(-1).date)) : ''}</p></a>`).join('')}</div>` : ''}
    ${!IDX.books.length ? '<p class="empty">아직 등록된 책이 없어요.</p>' : ''}
  </div></div>`;
  // 완독 여정: 회차를 누르면 그 회차 범위를 보여 준다
  for (const b of cur) {
    const box = app.querySelector(`.hero[data-book="${CSS.escape(b.id)}"] .jr`);
    if (!box) continue;
    const inf = st.get(b.id);
    const pick = (i) => {
      const x = b.meetings[i];
      box.querySelectorAll('[data-mi]').forEach((el) => el.setAttribute('aria-pressed', String(+el.dataset.mi === i)));
      const tag = inf.past || i < inf.i ? '지난 모임' : i === inf.i ? '이번 모임' : '다음 모임';
      box.querySelector('.jr-sel b').textContent = `${i + 1}주차 · ${tag}${x.date ? ' · ' + fmtDate(x.date) : ''}`;
      box.querySelector('.jr-sel span').textContent = x.range || '';
      if (!x.range) loadBook(b.id).then((B) => { box.querySelector('.jr-sel span').textContent = `${progressLabel(B, x.upTo)}까지`; }).catch(() => {});
    };
    pick(inf.i);
    box.addEventListener('click', (e) => { const el = e.target.closest('[data-mi]'); if (el) pick(+el.dataset.mi); });
  }
  // 표지의 출판사 이름은 책 파일에서 (책 화면도 미리 받아 둔다)
  for (const b of cur) {
    loadBook(b.id).then((B) => { const el = app.querySelector(`[data-ed="${CSS.escape(b.id)}"]`); if (el && B?.edition) el.textContent = B.edition.split(/\s/)[0]; }).catch(() => {});
  }
  // 범위 문구는 책 파일의 progress 라벨이 필요하다
  for (const b of IDX.books) {
    if (st.get(b.id).m.range) continue;
    loadBook(b.id).then((B) => { const el = app.querySelector(`[data-range="${CSS.escape(b.id)}"]`); if (el && B) el.textContent = `${progressLabel(B, st.get(b.id).upTo)}까지`; }).catch(() => {});
  }
  // 모임 시각까지 실시간 카운트다운 (한국 시간 기준)
  const cds = [...app.querySelectorAll('.cd[data-at]')];
  if (cds.length) {
    const unit = (n, u) => `<span class="cdu"><b>${String(n).padStart(2, '0')}</b><small>${u}</small></span>`;
    const tickCd = () => {
      for (const el of cds) {
        const ms = Date.parse(el.dataset.at) - Date.now();
        if (isNaN(ms)) { el.hidden = true; continue; }
        if (ms <= 0) {
          el.innerHTML = ms > -3 * 3600e3 ? '<span class="cdnow">지금 모임 중이에요</span>' : '';
          el.hidden = ms <= -3 * 3600e3;
          continue;
        }
        const t = Math.floor(ms / 1000);
        const d = Math.floor(t / 86400), hh = Math.floor(t % 86400 / 3600), mm = Math.floor(t % 3600 / 60), ss = t % 60;
        el.innerHTML = '<span class="cdl">모임까지</span>' + (d ? unit(d, '일') : '') + unit(hh, '시간') + unit(mm, '분') + unit(ss, '초');
      }
    };
    tickCd();
    timers.add(setInterval(tickCd, 1000));
  }
  for (const b of cur) {
    const el = $('qn-' + b.id);
    if (!el) continue;
    const c = LS.json(`bc:${b.id}:qcache`, null);
    if (!API || gated()) continue;
    const say = (n) => { el.textContent = n ? `질문 ${n}개 보러 가기` : '첫 질문 올리러 가기'; };
    if (c && Array.isArray(c.items)) say(c.items.length);
    api('list', { book: b.id }).then((j) => { if (j.ok && el.isConnected) { say(j.items.length); LS.setJ(`bc:${b.id}:qcache`, { at: Date.now(), items: j.items }); } });
  }
}
// "차곡차곡 BOOK CLUB" → 작은 영문 BOOK CLUB 위에 큰 차곡차곡
function clubTitle(club) {
  const m = String(club || '').match(/^(.*?)\s*(BOOK CLUB)$/i);
  const img = '<img src="icons/books.svg" alt="" width="64" height="64">';
  if (!m || !m[1]) return `<h1 class="club">${img}${esc(club)}</h1>`;
  return `<h1 class="club">${img}<span><small class="eyebrow">${esc(m[2])}</small>${esc(m[1])}</span></h1>`;
}
function progressLabel(B, v) {
  if (!B || !B.progress) return v + '단계';
  const p = B.progress.find((x) => x.v === v);
  return p ? p.label : '';
}
async function loadBook(id) {
  if (!BOOKS.has(id)) BOOKS.set(id, fetchJSON(`books/${id}.json`));
  try { return await BOOKS.get(id); } catch (e) { BOOKS.delete(id); throw e; }
}

/* ---------- 책 화면 ---------- */
const DEF_STAGES = {
  fiction: [['여는 이야기', '여는 질문으로 한 바퀴', 10], ['인물 이야기', '관계도 보며 인물 정리', 15], ['주제 토론', '고른 질문으로 토론', 45], ['마무리', '한 사람씩 한마디', 10]],
  nonfiction: [['여는 이야기', '여는 질문으로 한 바퀴', 10], ['핵심 내용 정리', '장별 요약과 개념 정리', 15], ['주제 토론', '고른 질문으로 토론', 45], ['마무리', '한 사람씩 한마디', 10]],
};
const EDGE = { normal: '', strong: 's', conflict: 'c', crime: 'k' };

async function openBook(id) {
  const entry = (IDX.books || []).find((b) => b.id === id);
  if (!entry) return notFound();
  let B;
  try { B = await loadBook(id); } catch (e) { return notFound('책 정보를 불러오지 못했어요. 잠시 뒤 다시 시도해 주세요.'); }
  if (!B || location.hash.indexOf(id) < 0) return;
  const t = todayKST();
  const info = meetInfo(entry, t);
  const maxV = B.progress.length;
  let L = +LS.get(`bc:${id}:level`, 0);
  if (!(L >= 1 && L <= maxV)) L = info.prev >= 1 ? info.prev : 1;
  const stages = (Array.isArray(B.timerStages) && B.timerStages.length ? B.timerStages.map((s) => [s.title, s.desc || '', s.min]) : DEF_STAGES[B.type] || DEF_STAGES.fiction);
  let mins = stages.map((s) => s[2]);
  const sm = LS.json(`bc:${id}:mins`, null);
  if (Array.isArray(sm) && sm.length === stages.length) mins = sm.map((x) => Math.max(1, Math.min(180, Math.round(+x) || 1)));
  const cache = LS.json(`bc:${id}:qcache`, null);
  S = {
    id, entry, B, info, t, L, maxV, newRange: null,
    byId: new Map((B.people || []).map((p) => [p.id, p])),
    cById: new Map((B.concepts || []).map((c) => [c.id, c])),
    sel: null, keyOnly: false, view: (B.people || []).some((p) => p.x !== undefined) && LS.get('bc:view') !== 'cards' ? 'map' : 'cards', popId: null,
    QD: cache && Array.isArray(cache.items) ? cache.items : [], fromCache: !!(cache && Array.isArray(cache.items)),
    qState: 'idle', qMsg: '', qAt: cache ? cache.at : 0, gateMsg: '',
    editing: null, AF: '', SEL: new Set(LS.json(`bc:${id}:sel`, [])), open: new Map(), showEx: false,
    prevSeen: LS.get(`bc:${id}:seen`, ''),
    stages, mins, T: restoreTimer(id, stages, mins),
    ORD: [], done: new Set(), lastPick: '', PD: [], pi: 0, presOn: false,
  };
  document.documentElement.style.setProperty('--accent-src', entry.color || '#a8231b');
  document.title = `${B.title} · ${IDX.club}`;
  renderBookShell();
  paintLevel();
  paintClock();
  setupObservers();
  if (API && !gated()) loadQs(false);
  timers.add(setInterval(() => { if (document.visibilityState === 'visible' && S && !S.editing) loadQs(true); }, 60000));
}
function notFound(msg) {
  document.documentElement.style.removeProperty('--accent-src');
  app.innerHTML = `<div class="band"><div class="wrap"><h1>${msg ? '불러오지 못했어요' : '책을 찾을 수 없어요'}</h1><p class="lede">${esc(msg || '주소가 바뀌었거나 목록에서 빠진 책이에요.')}</p><p><a class="back" href="#/">← 책 목록으로 돌아가기</a></p></div></div>`;
}

const lab = (v) => progressLabel(S.B, v);
const partLab = (p) => (p === 0 ? '여는 질문' : p === 99 ? '마무리 질문' : lab(p));
const gTitle = (p) => (p === 0 || p === 99 ? partLab(p) : partLab(p) + '까지 읽고');
const isNew = (at) => !!S.newRange && at > S.newRange[0] && at <= S.newRange[1];
const NEW = (at) => (isNew(at) ? '<span class="new">새로 열림</span>' : '');
const inRange = (p) => p > S.info.prev && p <= S.info.upTo;
const qVisible = (q) => q.part === 0 || q.part === 99 || q.part <= S.L;
const PARTS = () => [0, ...S.B.progress.map((p) => p.v), 99];

function sections() {
  const B = S.B;
  const list = [];
  if (B.people?.length) list.push(['people', '인물', '◎']);
  if (B.chapters?.length) list.push(['chapters', '요약', '≡']);
  if (B.concepts?.length) list.push(['concepts', '개념', '◇']);
  if (B.scenes?.length) list.push(['scenes', B.type === 'nonfiction' ? '대목' : '장면', '✦']);
  list.push(['talk', '질문', '?']);
  list.push(['host', '진행', '◷']);
  if (B.names?.rows?.length || B.readingGuide?.items?.length) list.push(['names-sec', '이름', 'ㄱ']);
  return list;
}

function renderBookShell() {
  const { B, entry, info, t } = S;
  const m = info.m;
  const range = m.range || `${lab(info.upTo)}까지`;
  const groups = B.groups || {};
  const secs = sections();
  const navSecs = secs.filter(([id]) => id !== 'host' || HOST);
  const tabSecs = secs.filter(([id]) => id !== 'names-sec' && (id !== 'host' || HOST));
  const people = B.people || [];
  const sceneTitle = B.sceneTitle || (B.type === 'nonfiction' ? '핵심 대목' : '명장면 타임라인');
  const names = B.names || {};
  const rg = B.readingGuide || {};
  const sel0 = people.find((p) => p.group === 'g0') || people[0];
  S.sel = sel0 ? { k: 'p', id: sel0.id } : B.concepts?.length ? { k: 'c', id: B.concepts[0].id } : null;

  app.innerHTML = `
<header class="band" style="padding-bottom:20px"><div class="wrap">
  <div class="top"><a class="back" href="#/">← 책 목록</a><button class="toggle" id="hostT" aria-pressed="${HOST}"><i></i>진행자 모드</button></div>
  <h1>${esc(B.title)}${B.verified !== true ? '<span class="badge acc">검수 중</span>' : ''}</h1>
  ${B.tagline ? `<p class="lede">${esc(B.tagline)}</p>` : ''}
  <div class="meta"><span>${esc(B.author)}</span>${B.edition ? `<span>번역본 <b>${esc(B.edition)}</b></span>` : ''}${B.verified !== true ? '<span>검수 중: 부·장 표기와 내용을 확인하는 중이에요</span>' : ''}</div>
  <div class="mt">${info.past ? '<span>모든 모임이 끝났어요 ·</span>' : ''}<strong>${info.i + 1}/${info.total}회차</strong><span>${esc(whenText(m))}${m.date ? ' · ' + dday(m.date, t) : ''}</span><span>범위 <b>${esc(range)}</b></span>${m.place ? `<span>장소 ${esc(m.place)}</span>` : ''}</div>
</div></header>

<div class="bar" id="bar"><div class="wrap">
  <span class="q" id="qlab">어디까지 읽었나요?<small>이번 모임 · ${esc(lab(info.upTo))}까지</small></span>
  <div class="seg" id="seg" role="group" aria-labelledby="qlab" style="--n:${B.progress.length}"><i class="trk" aria-hidden="true"><i class="fill"></i></i>${B.progress.map((p) => `<button data-lv="${p.v}" aria-label="${esc(p.button || p.label)}${p.v === info.upTo ? ' (이번 모임)' : ''}"${p.v === info.upTo ? ' class="cur"' : ''}><span class="dot"></span><span class="lb">${esc(p.label)}</span></button>`).join('')}</div>
  <nav class="nav" aria-label="섹션 이동">${navSecs.map(([id, l]) => `<button data-go="${id}">${id === 'names-sec' ? '이름' : id === 'talk' ? '토론 질문' : id === 'host' ? '진행 도구' : esc(l)}</button>`).join('')}</nav>
  <span class="tchip" id="tchip"${HOST ? '' : ' hidden'}><small id="chipStage"></small><b id="chipT">00:00</b><button id="chipGo" aria-label="타이머 시작">▶</button></span>
</div></div>

${people.length ? `<section class="band" id="people" data-sec><div class="wrap">
  <div class="grid">
    <div id="pview" data-view="${S.view}">
      <div class="sech"><h2>${people.some((p) => p.x !== undefined) ? '인물관계도' : '등장인물'}</h2>${people.some((p) => p.x !== undefined) ? `<div class="vt" role="group" aria-label="보기 방식"><button data-view="map" aria-pressed="${S.view === 'map'}">관계도</button><button data-view="cards" aria-pressed="${S.view === 'cards'}">카드</button></div>` : ''}</div>
      <p class="hint">인물을 누르면 아래에서 설명이 올라와요. 점선 카드는 아직 본격적으로 등장하기 전이에요.</p>
      <div class="pcs" id="pcs"></div>
      <div class="map" id="map"><svg viewBox="0 0 100 100" preserveAspectRatio="none" id="lines" aria-hidden="true"></svg>${people.filter((p) => p.x !== undefined).map((p) => `<button class="n ${esc(p.group)}" data-id="${esc(p.id)}" style="left:${+p.x}%;top:${+p.y}%"><span class="mono" aria-hidden="true">${esc([...p.name][0] || '')}</span><span class="nt"><b>${esc(p.name)}</b><small>${esc(p.short)}</small></span></button>`).join('')}</div>
      <div class="legend">${['g1', 'g2', 'g3'].filter((g) => groups[g]).map((g) => `<span class="${g}"><i></i>${esc(groups[g])}</span>`).join('')}${B.legend?.strong ? `<span><i class="lr"></i>${esc(B.legend.strong)}</span>` : ''}${B.legend?.conflict ? `<span><i class="ln"></i>${esc(B.legend.conflict)}</span>` : ''}</div>
      ${people.some((p) => p.x === undefined) ? `<div class="lab minor-l" style="margin-top:22px">그 밖의 인물</div><div class="chips" id="minor">${people.filter((p) => p.x === undefined).map((p) => `<button data-id="${esc(p.id)}">${esc(p.name)} <span style="color:var(--mute)">· ${esc(p.short)}</span></button>`).join('')}</div>` : ''}
    </div>
    <div class="slot" id="slot-people" style="align-self:stretch"></div>
  </div>
</div></section>` : ''}

${B.chapters?.length ? `<section class="band" id="chapters" data-sec${people.length ? ' style="padding-top:0"' : ''}><div class="wrap">
  <h2>장별 요약</h2><p class="sub">장 제목은 늘 보이고, 요약과 논점은 읽은 진도까지만 열려요.</p>
  <div id="chs"></div>
</div></section>` : ''}

${B.concepts?.length ? `<section class="band" id="concepts" data-sec style="padding-top:0"><div class="wrap">
  <h2>핵심 개념</h2><p class="sub">개념을 누르면 설명이 열려요. 점선은 아직 읽지 않은 부분에서 다루는 개념이에요.</p>
  <div class="grid"><div><div class="cg" id="cg"></div></div><div class="slot" id="slot-concepts" style="align-self:stretch"></div></div>
</div></section>` : ''}

${B.scenes?.length ? `<section class="band" id="scenes" data-sec style="padding-top:0"><div class="wrap">
  <h2>${esc(sceneTitle)}</h2>
  ${B.sceneNote ? `<p class="sub">${esc(B.sceneNote)}</p>` : ''}
  <div class="chips filter"><button id="keyOnly" aria-pressed="false">토론 추천만 보기</button></div>
  <ol class="tl" id="tl"></ol>
</div></section>` : ''}

<section class="band" id="talk" data-sec style="padding-top:0"><div class="wrap">
  <h2>모임원 토론 질문</h2>
  <p class="sub" id="talkSub"></p>
  <div id="talkBody"></div>
</div></section>

<section class="band" id="host" data-sec style="padding-top:0"${HOST ? '' : ' hidden'}><div class="wrap">
  <h2>진행 도구</h2>
  <p class="sub">진행자용이에요. 타이머와 발언 순서는 발표 모드 화면에도 함께 보여요. 입력한 내용은 이 기기에만 저장돼요.</p>
  <div class="host">
    <div class="box">
      <h3>진행표와 타이머</h3>
      <p class="sub">단계별 시간(분)을 바꿀 수 있어요. 총 <b id="total"></b>분.</p>
      <div class="clock" id="clock" role="timer">00:00</div>
      <div class="cnt" id="stgname"></div>
      <div class="acts" style="margin:12px 0 0">
        <button class="btn pri" id="tgo">시작</button>
        <button class="btn" id="tnext">다음 단계</button>
        <button class="btn" id="treset">처음부터</button>
      </div>
      <ol class="stg" id="stg"></ol>
    </div>
    <div class="box">
      <h3>발언 순서</h3>
      <p class="sub">참석자 이름을 쉼표나 줄바꿈으로 적어주세요.</p>
      <textarea id="names-in" placeholder="예: 동하, 미담, 다혜, 태우"></textarea>
      <div class="acts" style="margin:12px 0 0">
        <button class="btn pri" id="shuffle">순서 섞기</button>
        <button class="btn" id="pick1">한 명 뽑기</button>
      </div>
      <div class="pick1" id="pick" aria-live="polite"></div>
      <ol class="order" id="order"></ol>
    </div>
  </div>
</div></section>

${names.rows?.length || rg.items?.length ? `<section class="band" id="names-sec" data-sec style="padding-top:0"><div class="wrap cols">
  ${names.rows?.length ? `<div>
    <h2>이름 읽는 법</h2>
    ${names.intro ? `<p>${bOnly(names.intro)}</p>` : ''}
    <div class="nm-h"><span>이렇게도 불려요</span><span>누구?</span></div>
    <ul class="nm">${names.rows.map((r) => `<li><span class="al">${(r.aliases || []).map((a) => `<span>${esc(a)}</span>`).join('')}</span><span class="w">${esc(r.who)}</span></li>`).join('')}</ul>
  </div>` : ''}
  ${rg.items?.length ? `<div>
    <h2>${esc(rg.title || '읽기 길잡이')}</h2>
    ${rg.items.map((it) => `<p><b>${esc(it.h)}:</b> ${esc(it.t)}</p>`).join('')}
    ${rg.foot ? `<p class="foot">${esc(rg.foot)}</p>` : ''}
  </div>` : ''}
</div></section>` : ''}

<article class="card" id="card" aria-live="polite"></article>
<div class="bd" id="bd"></div>
<div class="bd2" id="bd2"></div>

<div class="sheet" id="wsheet" role="dialog" aria-modal="true" aria-labelledby="wtitle">
  <button class="x" id="wx" aria-label="닫기">×</button>
  <h3 id="wtitle">질문 쓰기</h3>
  <form id="wform" novalidate>
    <div class="frm">
      <label class="fl">이름<input type="text" id="wname" maxlength="20" autocomplete="nickname" placeholder="예: 다혜"></label>
      <label class="fl">어느 부분 질문인가요?<select id="wpart">${PARTS().map((p) => `<option value="${p}"${p === info.upTo ? ' selected' : ''}>${esc(partLab(p))}</option>`).join('')}</select></label>
    </div>
    <label class="fl">질문<textarea id="wq" maxlength="300" placeholder="예: 주인공은 왜 그런 선택을 했을까요?"></textarea><span class="c" id="wc"><svg width="24" height="24" viewBox="0 0 36 36" aria-hidden="true"><circle cx="18" cy="18" r="15" class="rg0"/><circle cx="18" cy="18" r="15" class="rg1" id="wring" transform="rotate(-90 18 18)"/></svg><span id="wcn">0 / 300자</span></span></label>
    <p class="err" id="werr" aria-live="polite"></p>
    <div class="acts" style="margin:4px 0 0"><button class="btn pri" type="submit" id="wsend">올리기</button><button class="btn" type="button" id="wcancel">닫기</button></div>
  </form>
</div>

<button class="fab" id="fab"><svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" aria-hidden="true"><path d="M4 20h4L19 9l-4-4L4 16z"/></svg>질문 쓰기</button>
<nav class="tabs" id="tabs" aria-label="섹션">${tabSecs.map(([id, l, ic]) => `<button data-go="${id}"><span aria-hidden="true">${ic}</span>${esc(l)}</button>`).join('')}</nav>

<div id="pres" role="dialog" aria-modal="true" aria-label="발표 모드">
  <div class="ph">
    <div class="pl"><span class="pclub">${esc(String(IDX.club || '').toUpperCase())}</span><span>${esc(B.title)} · ${info.i + 1}회차 · <span id="pcount"></span></span></div>
    <div class="pr"><div><small id="pstage"></small><span class="tm" id="ptm"></span></div>
      <svg class="ring" width="76" height="76" viewBox="0 0 80 80" aria-hidden="true"><circle cx="40" cy="40" r="34" class="r0"/><circle cx="40" cy="40" r="34" class="r1" id="pring" transform="rotate(-90 40 40)"/></svg></div>
  </div>
  <div class="pbar"><i id="pbar"></i></div>
  <div class="pq" id="pq"><div class="grp" id="pgrp"></div><h2 id="ptext"></h2><div class="auth" id="pauth"></div><div class="who" id="pwho"></div></div>
  <div class="pf">
    <div class="gp"><button class="btn big" id="pprev">← 이전</button><button class="btn pri big" id="pnext">다음 →</button></div>
    <span class="swipe">좌우로 밀어서 넘겨도 돼요</span>
    <div class="gp"><button class="btn" id="pspk">발언자 뽑기</button><button class="btn gold" id="ptgo">타이머</button><button class="btn" id="pclose">닫기</button></div>
  </div>
</div>`;
  document.body.classList.add('has-tabs');
  $('wname').value = LS.get('bc:name', '');
  $('names-in').value = LS.get('bc:attendees', '');
  renderStg();
}

/* ---------- 진도 ---------- */
function setLevel(v, skipConfirm) {
  if (v === S.L) return;
  if (!skipConfirm && v > S.info.upTo && v > S.L && !S.info.past) {
    if (!window.confirm(`이번 모임은 ${lab(S.info.upTo)}까지예요. 그 뒤 내용을 열까요?`)) return;
  }
  S.newRange = v > S.L ? [S.L, v] : null;
  S.L = v;
  LS.set(`bc:${S.id}:level`, v);
  paintLevel();
}
function paintLevel() {
  const sb = [...document.querySelectorAll('#seg button')];
  sb.forEach((b) => { b.setAttribute('aria-pressed', +b.dataset.lv === S.L); b.classList.toggle('pass', +b.dataset.lv < S.L); });
  const li = sb.findIndex((b) => +b.dataset.lv === S.L);
  $('seg')?.style.setProperty('--f', sb.length > 1 ? li / (sb.length - 1) : 0);
  const on = document.querySelector('#seg button[aria-pressed=true]');
  if (on && on.scrollIntoView) { const seg = $('seg'); seg.scrollLeft = Math.max(0, on.offsetLeft - seg.clientWidth / 2 + on.clientWidth / 2); }
  drawMap();
  renderChapters();
  renderConcepts();
  renderScenes();
  if (S.sel) { S.sel.k === 'p' ? showPerson(S.sel.id, false) : showConcept(S.sel.id, false); }
  renderTalk();
}
function drawMap() {
  const svg = $('lines');
  if (!svg) return;
  const by = S.byId;
  svg.innerHTML = (S.B.edges || []).filter((e) => e.at <= S.L && by.get(e.a)?.x !== undefined && by.get(e.b)?.x !== undefined)
    .map((e) => `<line data-a="${esc(e.a)}" data-b="${esc(e.b)}" class="${EDGE[e.style] || ''}${isNew(e.at) ? ' nw' : ''}" x1="${+by.get(e.a).x}" y1="${+by.get(e.a).y}" x2="${+by.get(e.b).x}" y2="${+by.get(e.b).y}"/>`).join('');
  document.querySelectorAll('.n').forEach((b) => {
    const p = by.get(b.dataset.id);
    b.classList.toggle('dim', p.appear > S.L);
    b.classList.toggle('fresh', isNew(p.appear));
  });
  const pcs = $('pcs');
  if (pcs) {
    const cid = S.sel?.k === 'p' ? S.sel.id : '';
    pcs.innerHTML = (S.B.people || []).map((p) => `<button class="pc ${esc(p.group)}${p.appear > S.L ? ' dim' : ''}${isNew(p.appear) ? ' fresh' : ''}${p.id === cid ? ' sel' : ''}" data-id="${esc(p.id)}"><span class="mono" aria-hidden="true">${esc([...p.name][0] || '')}</span><b>${esc(p.name)}</b><small>${p.appear > S.L ? esc(lab(p.appear)) + '에서 등장' : esc(p.short)}</small></button>`).join('');
  }
}
function setView(v) {
  S.view = v; LS.set('bc:view', v);
  $('pview').dataset.view = v;
  document.querySelectorAll('[data-view]').forEach((b) => b.tagName === 'BUTTON' && b.setAttribute('aria-pressed', String(b.dataset.view === v)));
}

/* ---------- 설명 카드 (인물·개념) ---------- */
function placeCard(slotId) {
  const card = $('card'), slot = $(slotId);
  if (slot && card.parentNode !== slot) slot.appendChild(card);
}
function showPerson(id, open) {
  const p = S.byId.get(id);
  if (!p) return;
  S.sel = { k: 'p', id };
  placeCard('slot-people');
  const card = $('card');
  const wasOpen = card.classList.contains('open');
  card.className = 'card ' + p.group + (wasOpen ? ' open' : '');
  let body;
  if (p.appear > S.L) {
    body = `<p class="full">${esc(p.full)}</p><div class="lock">${esc(lab(p.appear))}에서 본격적으로 등장해요. 진도를 올리면 설명이 열려요.</div>`;
  } else {
    const rv = p.reveals || [];
    const seen = rv.filter((z) => z.at <= S.L), hid = rv.filter((z) => z.at > S.L);
    const rels = (p.relations || []).filter((r) => r.at <= S.L && S.byId.has(r.id));
    body = `<p class="full">${esc(p.full)}</p><p>${esc(p.desc)}${NEW(p.appear)}</p>
      ${seen.map((z) => `<div class="sp"><strong>${esc(lab(z.at))}${NEW(z.at)}</strong>${esc(z.text)}</div>`).join('')}
      ${hid.length ? `<div class="lock">${esc(lab(hid[0].at))} 이후의 이야기가 ${hid.length}개 더 있어요.</div>` : ''}
      ${rels.length ? `<div class="lab">관계</div><ul class="rels">${rels.map((r) => `<li><button data-id="${esc(r.id)}">${esc(S.byId.get(r.id).name)}<em>${esc(r.label)}</em>${NEW(r.at)}</button></li>`).join('')}</ul>` : ''}`;
  }
  card.innerHTML = `<button class="x" id="x" aria-label="닫기">×</button><span class="pill">${esc((S.B.groups || {})[p.group] || '')}</span><h3>${esc(p.name)}</h3>${body}`;
  card.scrollTop = 0;
  document.querySelectorAll('.n, .pc').forEach((b) => b.classList.toggle('sel', b.dataset.id === id));
  document.querySelectorAll('.cg button').forEach((b) => b.classList.remove('sel'));
  document.querySelectorAll('#lines line').forEach((l) => l.classList.toggle('on', l.dataset.a === id || l.dataset.b === id));
  $('map')?.classList.toggle('focus', p.appear <= S.L);
  if (open && !WIDE()) openSheet();
}
function showConcept(id, open) {
  const c = S.cById.get(id);
  if (!c) return;
  S.sel = { k: 'c', id };
  placeCard('slot-concepts');
  const card = $('card');
  const wasOpen = card.classList.contains('open');
  card.className = 'card' + (wasOpen ? ' open' : '');
  let body;
  if (c.at > S.L) body = `${c.short ? `<p class="full">${esc(c.short)}</p>` : ''}<div class="lock">${esc(lab(c.at))}에서 다뤄요. 진도를 올리면 설명이 열려요.</div>`;
  else {
    const rel = (c.related || []).filter((r) => S.cById.has(r));
    body = `${c.short ? `<p class="full">${esc(c.short)}</p>` : ''}<p>${esc(c.desc)}${NEW(c.at)}</p>
      ${rel.length ? `<div class="lab">관련 개념</div><ul class="rels">${rel.map((r) => `<li><button data-cid="${esc(r)}">${esc(S.cById.get(r).term)}</button></li>`).join('')}</ul>` : ''}`;
  }
  card.innerHTML = `<button class="x" id="x" aria-label="닫기">×</button><span class="pill">핵심 개념 · ${esc(lab(c.at))}</span><h3>${esc(c.term)}</h3>${body}`;
  card.scrollTop = 0;
  document.querySelectorAll('.cg button').forEach((b) => b.classList.toggle('sel', b.dataset.cid === id));
  document.querySelectorAll('.n, .pc').forEach((b) => b.classList.remove('sel'));
  $('map')?.classList.remove('focus');
  if (open && !WIDE()) openSheet();
}
function openSheet() { $('card').classList.add('open'); $('bd').classList.add('open'); document.body.classList.add('locked'); }
function closeSheet() { const c = $('card'); if (!c) return; c.classList.remove('open'); $('bd').classList.remove('open'); if (!$('wsheet').classList.contains('open')) document.body.classList.remove('locked'); }

/* ---------- 요약, 개념, 장면 ---------- */
function renderChapters() {
  const box = $('chs');
  if (!box) return;
  const out = [];
  for (const p of S.B.progress) {
    const chs = S.B.chapters.filter((c) => c.at === p.v);
    if (!chs.length) continue;
    out.push(`<div class="chg"><h3>${esc(p.label)}${inRange(p.v) ? ' <span class="badge acc">이번 모임</span>' : ''}</h3><div class="chl">${chs.map((c) => c.at <= S.L
      ? `<article class="ch"><h4>${esc(c.title)}${NEW(c.at)}</h4><p>${esc(c.summary)}</p>${c.points?.length ? `<ul>${c.points.map((x) => `<li>${esc(x)}</li>`).join('')}</ul>` : ''}</article>`
      : `<article class="ch locked"><h4>${esc(c.title)}</h4><div class="lock">${esc(p.label)}까지 읽으면 요약이 열려요.</div></article>`).join('')}</div></div>`);
  }
  box.innerHTML = out.join('');
}
function renderConcepts() {
  const box = $('cg');
  if (!box) return;
  box.innerHTML = S.B.concepts.map((c) => `<button data-cid="${esc(c.id)}" class="${c.at > S.L ? 'dim' : ''}${S.sel?.k === 'c' && S.sel.id === c.id ? ' sel' : ''}"><b>${esc(c.term)}${NEW(c.at)}</b><small>${c.at > S.L ? esc(lab(c.at)) + '에서 열려요' : esc(c.short || '')}</small></button>`).join('');
}
function renderScenes() {
  const tl = $('tl');
  if (!tl) return;
  const all = S.B.scenes.filter((s) => !S.keyOnly || s.key);
  const vis = all.filter((s) => s.at <= S.L), rest = all.length - vis.length;
  tl.innerHTML = vis.map((s) => `<li class="${s.key ? 'key' : ''}"><span class="at">${esc(s.where)}</span>${NEW(s.at)}<h4>${esc(s.title)}</h4><p>${esc(s.desc)}</p>${(s.people || []).filter((i) => S.byId.has(i)).length ? `<div class="who">${s.people.filter((i) => S.byId.has(i)).map((i) => `<button data-id="${esc(i)}">${esc(S.byId.get(i).name)}</button>`).join('')}</div>` : ''}</li>`).join('')
    + (rest ? `<li class="nodot"><div class="more">다음 ${S.B.type === 'nonfiction' ? '대목' : '장면'} ${rest}개는 진도를 올리면 보여요.</div></li>` : '')
    + (!all.length ? '<li class="nodot"><div class="more">토론 추천으로 표시한 장면이 없어요.</div></li>' : '');
}

/* ---------- 토론 질문 ---------- */
const samples = () => (S.B.sampleQuestions || []).map((q, i) => ({ id: 'ex' + i, part: q.part, question: q.text, name: '', sample: true, likes: 0, createdAt: '' }));
const serverOn = () => !!API && !gated();
function mainList() { return serverOn() && S.QD.length ? S.QD : samples(); }
const sortQ = (a, b) => (b.likes || 0) - (a.likes || 0) || String(a.createdAt).localeCompare(String(b.createdAt));
function deck() {
  const parts = PARTS();
  const all = mainList().filter((q) => qVisible(q) && parts.includes(q.part) && (!S.AF || q.name === S.AF))
    .sort((a, b) => parts.indexOf(a.part) - parts.indexOf(b.part) || sortQ(a, b));
  const sel = all.filter((q) => S.SEL.has(q.id));
  if (sel.length) return sel;
  const cur = all.filter((q) => q.part === 0 || q.part === 99 || inRange(q.part));
  return cur.length ? cur : all; // 이번 범위 질문이 없으면 보이는 질문 전체
}
function statusText() {
  if (S.qState === 'loading') return S.QD.length ? '새 질문을 확인하는 중…' : '질문을 불러오는 중…';
  if (S.qState === 'error') return S.qMsg + (S.QD.length ? ' 마지막으로 받은 목록을 보여 드려요.' : '');
  if (S.qAt) { const d = new Date(S.qAt); return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}에 새로 고쳤어요`; }
  return '';
}
function renderTalk() {
  const body = $('talkBody');
  if (!body) return;
  $('talkSub').textContent = HOST
    ? '모임원들이 올린 질문이에요. 읽은 진도까지의 질문만 보여요. 오늘 쓸 질문에 체크하면 발표 모드와 복사에 그 질문만 쓰여요.'
    : '모임원들이 올린 질문이에요. 읽은 진도까지의 질문만 보여요. 마음에 드는 질문에 공감을 눌러 주세요.';
  // 고치는 중인 칸의 내용은 다시 그려도 유지한다
  const edTa = body.querySelector('.ed [data-f=q]'), edSel = body.querySelector('.ed [data-f=part]');
  const keep = S.editing && edTa ? { q: edTa.value, part: edSel.value, focus: document.activeElement === edTa } : null;
  const frag = document.createDocumentFragment();
  if (gated()) {
    const inp = h('input', { type: 'password', id: 'passIn', autocomplete: 'current-password', 'aria-label': '모임 암호', placeholder: '모임 암호' });
    frag.append(h('div', { class: 'gate' },
      h('h3', { style: 'margin:0;font:700 19px/1.3 "Nanum Myeongjo",serif', text: '모임 암호를 입력하면 질문을 볼 수 있어요' }),
      h('p', { class: 'sub', style: 'margin:4px 0 0', text: '처음 한 번만 입력하면 이 기기에서는 다시 묻지 않아요.' }),
      h('form', { id: 'gate' }, inp, h('button', { class: 'btn pri', type: 'submit', id: 'gateGo', text: '확인' })),
      h('p', { class: 'err', id: 'gateErr', 'aria-live': 'polite', text: S.gateMsg })));
    body.replaceChildren(frag);
    paintFab();
    return;
  }
  if (!API) frag.append(h('p', { class: 'status', text: '질문 서버가 아직 연결되지 않았어요. 예시 질문을 보여 드려요.' }));
  else frag.append(h('p', { class: 'status' + (S.qState === 'error' ? ' bad' : ''), id: 'qstatus', 'aria-live': 'polite', text: statusText() }));

  const list = mainList();
  const usingSamples = !(serverOn() && S.QD.length);
  // 작성자 필터
  const authors = new Map();
  list.filter((q) => !q.sample && q.name && qVisible(q)).forEach((q) => authors.set(q.name, (authors.get(q.name) || 0) + 1));
  if (S.AF && !authors.has(S.AF)) S.AF = '';
  if (authors.size) {
    frag.append(h('div', { class: 'chips authors' },
      h('button', { 'data-af': '', 'aria-pressed': String(!S.AF), text: '모두' }),
      [...authors].map(([a, n]) => h('button', { 'data-af': a, 'aria-pressed': String(S.AF === a), text: `${a} ${n}` }))));
  }
  // 버튼 줄
  const acts = h('div', { class: 'acts' });
  if (API) {
    acts.append(h('button', { class: 'btn pri wbtn', id: 'wbtn', text: '질문 쓰기' }));
    acts.append(h('button', { class: 'btn', id: 'refresh', text: '새로 고침' }));
  }
  if (HOST) {
    acts.append(h('button', { class: 'btn pri', id: 'present', text: '발표 모드로 보기' }),
      h('button', { class: 'btn', id: 'copy', text: '질문 복사하기' }),
      h('button', { class: 'btn', id: 'clear', text: '체크 해제' }),
      h('button', { class: 'btn', id: 'fit', text: '이번 모임 범위로 맞추기', disabled: S.L === S.info.upTo }),
      h('span', { class: 'cnt', id: 'cnt' }));
  }
  if (acts.childNodes.length) frag.append(acts);

  frag.append(questionGroups(list, usingSamples));
  if (!usingSamples && samples().length) {
    const ex = h('div', { class: 'exs' }, h('button', { class: 'btn', id: 'exToggle', 'aria-expanded': String(S.showEx), text: S.showEx ? '예시 질문 접기' : '예시 질문 보기' }));
    if (S.showEx) ex.append(h('div', { style: 'margin-top:12px' }, questionGroups(samples(), true, true)));
    frag.append(ex);
  }
  body.replaceChildren(frag);
  if (keep) {
    const ta = body.querySelector('.ed [data-f=q]'), sel = body.querySelector('.ed [data-f=part]');
    if (ta) { ta.value = keep.q; sel.value = keep.part; if (keep.focus) ta.focus({ preventScroll: true }); }
  }
  updCnt();
  paintFab();
}
function questionGroups(list, isSample, plain) {
  const wrap = h('div', { class: 'qs' });
  const parts = PARTS();
  const shown = list.filter((q) => parts.includes(q.part) && (!S.AF || q.name === S.AF || q.sample));
  if (!shown.length) {
    wrap.append(h('div', { class: 'lockbox', text: S.qState === 'loading' ? '질문을 불러오는 중…' : '아직 올라온 질문이 없어요. "질문 쓰기"로 첫 질문을 올려 주세요.' }));
    return wrap;
  }
  let locked = 0;
  for (const p of parts) {
    const qs = shown.filter((q) => q.part === p);
    if (!qs.length) continue;
    if (!(p === 0 || p === 99 || p <= S.L)) { locked += qs.length; continue; }
    qs.sort(sortQ);
    const key = (plain ? 'ex' : '') + p;
    const open = S.open.has(key) ? S.open.get(key) : (p === 0 || p === 99 || inRange(p) || plain);
    const cur = inRange(p);
    const d = h('details', { class: 'qg' + (cur ? ' cur' : '') + (p === 0 || p === 99 ? ' open0' : ''), open, 'data-key': key },
      h('summary', null, gTitle(p), ' ', h('span', { text: `${qs.length}문항` }), cur ? h('span', { class: 'badge acc', text: '이번 모임' }) : null),
      h('ol', null, qs.map((q) => qItem(q, plain))));
    wrap.append(d);
  }
  if (locked) wrap.append(h('div', { class: 'lockbox', text: `뒤 진도에 질문 ${locked}개가 더 있어요. 진도를 올리면 열려요.` }));
  return wrap;
}
function qItem(q, plain) {
  if (S.editing === q.id) {
    const sel = h('select', { 'data-f': 'part', 'aria-label': '어느 부분' }, PARTS().map((p) => h('option', { value: p, selected: p === q.part, text: partLab(p) })));
    const ta = h('textarea', { 'data-f': 'q', rows: '3', maxlength: '300', 'aria-label': '질문' });
    ta.value = q.question;
    return h('li', { class: 'ed' }, h('div', { class: 'fl' }, sel), ta,
      h('p', { class: 'err', 'data-f': 'err', 'aria-live': 'polite' }),
      h('div', { class: 'acts' }, h('button', { class: 'btn pri', 'data-save': q.id, text: '저장' }), h('button', { class: 'btn', 'data-cancel': '1', text: '취소' })));
  }
  const text = h('span', { class: 'qt', text: q.question });
  const row = HOST && !plain
    ? h('label', { class: 'qrow pick' }, h('input', { type: 'checkbox', 'data-q': q.id, checked: S.SEL.has(q.id) }), text)
    : h('div', { class: 'qrow' }, text);
  const meta = h('div', { class: 'qmeta' });
  if (q.sample) meta.append(h('span', { class: 'by ex', text: '예시 질문' }));
  else if (q.name) meta.append(h('span', { class: 'by', text: q.name }));
  if (q.mine) meta.append(h('span', { class: 'by me', text: '내 질문' }));
  if (!q.sample && !q.mine && S.prevSeen && q.createdAt > S.prevSeen) meta.append(h('span', { class: 'by nw', text: '새 질문' }));
  if (isNew(q.part)) meta.append(h('span', { class: 'new', text: '새로 열림' }));
  if (q.mine) meta.append(h('span', { class: 'tools' }, h('button', { 'data-edit': q.id, text: '수정' }), h('button', { class: 'del', 'data-del': q.id, text: '삭제' })));
  if (!q.sample) {
    const lk = h('button', { class: 'like' + (S.popId === q.id && q.liked ? ' pop' : ''), 'data-like': q.id, 'aria-pressed': String(!!q.liked), 'aria-label': `공감 ${q.likes || 0}` });
    lk.innerHTML = '<svg width="20" height="20" viewBox="0 0 24 24" stroke="currentColor" stroke-width="1.7" aria-hidden="true"><path d="M12 20s-7-4.4-7-10a4 4 0 017-2.6A4 4 0 0119 10c0 5.6-7 10-7 10z"/></svg>';
    lk.append(String(q.likes || 0));
    meta.append(lk);
  }
  return h('li', null, row, meta.childNodes.length ? meta : null);
}
function updCnt() {
  const el = $('cnt');
  if (!el) return;
  const d = deck(), s = d.filter((x) => S.SEL.has(x.id)).length;
  el.textContent = s ? `선택한 질문 ${s}개` : `체크 없음 · 이번 모임 질문 ${d.length}개`;
}
function setStatus(msg, bad) {
  const el = $('qstatus');
  if (el) { el.textContent = msg; el.classList.toggle('bad', !!bad); }
}
async function loadQs(silent) {
  if (!serverOn() || !S) return;
  const id = S.id;
  S.qState = 'loading';
  if (!silent) renderTalk(); else setStatus(statusText());
  const j = await api('list', { book: id });
  if (!S || S.id !== id) return;
  if (j.ok) {
    S.QD = Array.isArray(j.items) ? j.items : [];
    S.qState = 'ok'; S.qAt = Date.now(); S.fromCache = false;
    LS.setJ(`bc:${id}:qcache`, { at: S.qAt, items: S.QD });
    LS.set(`bc:${id}:seen`, new Date().toISOString());
  } else if (j.code === 'BAD_PASS') {
    S.gateMsg = j.message + ' 다시 입력해 주세요.';
    S.qState = 'idle';
  } else { S.qState = 'error'; S.qMsg = j.message; }
  if (S.editing) setStatus(statusText(), S.qState === 'error');
  else renderTalk();
}
function afterBadPass(j) {
  if (j.code === 'BAD_PASS') { S.gateMsg = j.message + ' 다시 입력해 주세요.'; renderTalk(); return true; }
  return false;
}
async function like(id) {
  const q = S.QD.find((x) => x.id === id);
  if (!q) return;
  const before = { likes: q.likes || 0, liked: !!q.liked };
  q.liked = !before.liked; q.likes = before.likes + (q.liked ? 1 : -1);
  S.popId = id;
  renderTalk();
  S.popId = null;
  const j = await api('like', { id });
  if (!S) return;
  if (j.ok) { q.likes = j.likes; q.liked = j.liked; renderTalk(); return; }
  q.likes = before.likes; q.liked = before.liked;
  if (afterBadPass(j)) return;
  renderTalk();
  setStatus(j.message, true);
}
async function saveEdit(btn, id) {
  const li = btn.closest('li');
  const part = +li.querySelector('[data-f=part]').value;
  const text = li.querySelector('[data-f=q]').value.replace(/\s+/g, ' ').trim();
  const err = li.querySelector('[data-f=err]');
  if (!text) { err.textContent = '질문을 적어 주세요.'; return; }
  if (text.length > 300) { err.textContent = '질문은 300자까지 쓸 수 있어요.'; return; }
  btn.disabled = true; btn.textContent = '저장하는 중…';
  const j = await api('edit', { id, part, question: text });
  if (!S) return;
  if (j.ok) {
    const i = S.QD.findIndex((x) => x.id === id);
    if (i >= 0) S.QD[i] = { ...S.QD[i], ...j.item };
    S.editing = null; renderTalk(); setStatus('질문을 고쳤어요.');
    return;
  }
  if (j.code === 'BAD_PASS') { S.editing = null; afterBadPass(j); return; }
  btn.disabled = false; btn.textContent = '저장';
  err.textContent = j.message;
}
async function delQ(btn, id) {
  if (!window.confirm('이 질문을 지울까요?')) return;
  btn.disabled = true;
  const j = await api('delete', { id });
  if (!S) return;
  if (j.ok || j.code === 'NOT_FOUND') {
    S.QD = S.QD.filter((x) => x.id !== id); S.SEL.delete(id); saveSel();
    renderTalk(); setStatus('질문을 지웠어요.');
    return;
  }
  if (afterBadPass(j)) return;
  btn.disabled = false;
  setStatus(j.message, true);
}
const saveSel = () => LS.setJ(`bc:${S.id}:sel`, [...S.SEL]);
async function copyQs(btn) {
  let g = null, n = 0, txt = `《${S.B.title}》 토론 질문\n`;
  for (const q of deck()) {
    if (q.part !== g) { g = q.part; n = 0; txt += `\n[${gTitle(g)}]\n`; }
    txt += `${++n}. ${q.question}${q.name ? ` (${q.name})` : ''}\n`;
  }
  try { await navigator.clipboard.writeText(txt); btn.textContent = '복사했어요'; } catch (e) { btn.textContent = '복사가 막혀 있어요'; }
  setTimeout(() => { btn.textContent = '질문 복사하기'; }, 2000);
}

/* 질문 쓰기 */
function openWrite() {
  if (!API) return;
  if (gated()) { $('talk').scrollIntoView({ block: 'start' }); setTimeout(() => $('passIn')?.focus(), 300); return; }
  closeSheet();
  $('wsheet').classList.add('open'); $('bd2').classList.add('open'); document.body.classList.add('locked');
  $('werr').textContent = '';
  setTimeout(() => ($('wname').value ? $('wq') : $('wname')).focus({ preventScroll: true }), 50);
}
function paintCount(n) {
  const c = 2 * Math.PI * 15;
  $('wcn').textContent = `${n} / 300자`;
  $('wring').setAttribute('stroke-dasharray', `${(c * Math.min(1, n / 300)).toFixed(1)} ${c.toFixed(1)}`);
  $('wc').classList.toggle('full', n >= 280);
}
function closeWrite() {
  const w = $('wsheet');
  if (!w || !w.classList.contains('open')) return;
  w.classList.remove('open'); $('bd2').classList.remove('open');
  if (!$('card').classList.contains('open')) document.body.classList.remove('locked');
}
async function submitWrite() {
  const name = $('wname').value.replace(/\s+/g, ' ').trim();
  const question = $('wq').value.replace(/\s+/g, ' ').trim();
  const part = +$('wpart').value;
  const err = $('werr');
  if (!name) { err.textContent = '이름을 적어 주세요.'; $('wname').focus(); return; }
  if (name.length > 20) { err.textContent = '이름은 20자까지 쓸 수 있어요.'; $('wname').focus(); return; }
  if (!question) { err.textContent = '질문을 적어 주세요.'; $('wq').focus(); return; }
  if (question.length > 300) { err.textContent = '질문은 300자까지 쓸 수 있어요.'; $('wq').focus(); return; }
  const btn = $('wsend');
  btn.disabled = true; btn.textContent = '올리는 중…'; err.textContent = '';
  const j = await api('add', { book: S.id, name, part, question });
  if (!S) return;
  btn.disabled = false; btn.textContent = '올리기';
  if (j.ok) {
    S.QD.push(j.item);
    LS.setJ(`bc:${S.id}:qcache`, { at: Date.now(), items: S.QD });
    $('wq').value = ''; paintCount(0);
    closeWrite();
    S.open.set(String(part), true);
    renderTalk();
    setStatus(part !== 0 && part !== 99 && part > S.L ? `질문을 올렸어요. ${partLab(part)} 질문이라 지금 진도에서는 접혀 있어요.` : '질문을 올렸어요.');
    return;
  }
  if (j.code === 'BAD_PASS') { closeWrite(); afterBadPass(j); return; }
  err.textContent = j.message;
}
async function submitGate() {
  const inp = $('passIn'), v = inp.value.trim();
  const err = $('gateErr');
  if (!v) { err.textContent = '암호를 적어 주세요.'; inp.focus(); return; }
  $('gateGo').disabled = true; err.textContent = '확인하는 중…';
  const j = await api('list', { book: S.id }, v);
  if (!S) return;
  if (j.ok) {
    LS.set('bc:pass', v);
    S.gateMsg = ''; S.QD = j.items; S.qState = 'ok'; S.qAt = Date.now();
    LS.setJ(`bc:${S.id}:qcache`, { at: S.qAt, items: S.QD });
    LS.set(`bc:${S.id}:seen`, new Date().toISOString());
    renderTalk();
    return;
  }
  $('gateGo').disabled = false;
  err.textContent = j.message;
}
let fabVisible = false;
function paintFab() {
  const f = $('fab');
  if (f) f.classList.toggle('show', !!API && fabVisible && !WIDE());
}

/* ---------- 진행자 모드 ---------- */
function setHost(on) {
  HOST = on;
  LS.set('bc:host', on ? '1' : '0');
  $('hostT').setAttribute('aria-pressed', on);
  $('host').hidden = !on;
  $('tchip').hidden = !on;
  const secs = sections();
  $('tabs').innerHTML = secs.filter(([id]) => id !== 'names-sec' && (id !== 'host' || HOST)).map(([id, l, ic]) => `<button data-go="${id}"><span aria-hidden="true">${ic}</span>${esc(l)}</button>`).join('');
  document.querySelector('.nav').innerHTML = secs.filter(([id]) => id !== 'host' || HOST).map(([id, l]) => `<button data-go="${id}">${id === 'names-sec' ? '이름' : id === 'talk' ? '토론 질문' : id === 'host' ? '진행 도구' : esc(l)}</button>`).join('');
  renderTalk();
  paintTabs();
}

/* ---------- 타이머 (끝나는 시각 기준) ---------- */
function restoreTimer(id, stages, mins) {
  try {
    const t = JSON.parse(sessionStorage.getItem(`bc:${id}:timer`) || 'null');
    if (t && t.si >= 0 && t.si < stages.length) return t;
  } catch (e) {}
  return { si: 0, run: false, end: 0, left: mins[0] * 60 };
}
function saveTimer() { try { sessionStorage.setItem(`bc:${S.id}:timer`, JSON.stringify(S.T)); } catch (e) {} }
const remain = () => (S.T.run ? Math.ceil((S.T.end - Date.now()) / 1000) : S.T.left);
const fmt = (s) => { const a = Math.abs(s); return (s < 0 ? '+' : '') + String(Math.floor(a / 60)).padStart(2, '0') + ':' + String(a % 60).padStart(2, '0'); };
let tick = null;
function setRun(r) {
  const T = S.T;
  if (r && !T.run) { T.end = Date.now() + T.left * 1000; T.run = true; }
  else if (!r && T.run) { T.left = remain(); T.run = false; }
  saveTimer(); startTick(); paintClock(); wake();
}
function startTick() {
  if (tick) { clearInterval(tick); timers.delete(tick); tick = null; }
  if (S.T.run) { tick = setInterval(paintClock, 250); timers.add(tick); }
}
function renderStg() {
  $('stg').innerHTML = S.stages.map(([t, d], i) => `<li class="${i === S.T.si ? 'now' : i < S.T.si ? 'done' : ''}"><span>${esc(t)}<small>${esc(d)}</small></span><input type="number" min="1" max="180" inputmode="numeric" value="${S.mins[i]}" data-i="${i}" aria-label="${esc(t)} 분"></li>`).join('');
  $('total').textContent = S.mins.reduce((a, b) => a + b, 0);
}
function paintClock() {
  if (!S || !$('clock')) return;
  const left = remain(), t = fmt(left), over = left < 0;
  const st = S.stages[S.T.si][0];
  $('clock').textContent = t; $('clock').classList.toggle('over', over);
  $('stgname').textContent = `${S.T.si + 1}/${S.stages.length} · ${st}${over ? ' · 시간이 지났어요' : ''}`;
  $('ptm').textContent = t; $('ptm').classList.toggle('over', over);
  $('pstage').textContent = st + (S.T.run ? '' : ' · 멈춤');
  const rc = 2 * Math.PI * 34, fr = Math.max(0, Math.min(1, left / (S.mins[S.T.si] * 60)));
  $('pring').setAttribute('stroke-dasharray', `${(rc * fr).toFixed(1)} ${rc.toFixed(1)}`);
  $('pres').classList.toggle('over', over);
  $('tgo').textContent = S.T.run ? '일시정지' : '시작';
  $('ptgo').textContent = S.T.run ? '타이머 멈춤' : '타이머 시작';
  $('chipT').textContent = t; $('chipStage').textContent = st;
  $('tchip').classList.toggle('over', over);
  $('chipGo').textContent = S.T.run ? '❚❚' : '▶';
  $('chipGo').setAttribute('aria-label', S.T.run ? '타이머 일시정지' : '타이머 시작');
}
function nextStage() {
  const T = S.T;
  if (T.si >= S.stages.length - 1) return;
  T.si++; T.left = S.mins[T.si] * 60;
  if (T.run) T.end = Date.now() + T.left * 1000;
  saveTimer(); renderStg(); paintClock();
}
function resetTimer() {
  Object.assign(S.T, { si: 0, run: false, end: 0, left: S.mins[0] * 60 });
  saveTimer(); startTick(); renderStg(); paintClock(); wake();
}
async function wake() {
  const need = S && (S.T.run || S.presOn) && document.visibilityState === 'visible';
  if (need && !wl && 'wakeLock' in navigator) {
    try { wl = await navigator.wakeLock.request('screen'); wl.addEventListener('release', () => { wl = null; }); } catch (e) { wl = null; }
  } else if (!need && wl) { wl.release().catch(() => {}); wl = null; }
}

/* ---------- 발언 순서 ---------- */
const attendees = () => $('names-in').value.split(/[,\n、]+/).map((s) => s.trim()).filter(Boolean);
const shuf = (a) => { a = [...a]; for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; } return a; };
function renderOrd() { $('order').innerHTML = S.ORD.map((n, i) => `<li class="${S.done.has(i) ? 'done' : ''}" data-o="${i}">${esc(n)}</li>`).join(''); }
function pickOne() {
  const p = attendees();
  if (!p.length) return '';
  let c = p.filter((x) => x !== S.lastPick);
  if (!c.length) c = p;
  S.lastPick = c[Math.floor(Math.random() * c.length)];
  return S.lastPick;
}

/* ---------- 발표 모드 ---------- */
function paintPres() {
  const x = S.PD[S.pi];
  if (!x) { $('pgrp').textContent = ''; $('ptext').textContent = '보여줄 질문이 없어요'; $('pauth').textContent = ''; $('pcount').textContent = ''; $('pbar').style.width = '0'; return; }
  $('pgrp').textContent = gTitle(x.part); $('ptext').textContent = x.question; $('pwho').textContent = '';
  const pq = $('pq'); pq.classList.remove('in', 'back'); void pq.offsetWidth; pq.classList.add('in'); if (S.pdir < 0) pq.classList.add('back');
  $('pauth').textContent = x.name ? `${x.name} 님의 질문` : '';
  $('pcount').textContent = `질문 ${S.pi + 1} / ${S.PD.length}`;
  $('pbar').style.width = ((S.pi + 1) / S.PD.length * 100) + '%';
  $('pprev').disabled = S.pi === 0; $('pnext').textContent = S.pi === S.PD.length - 1 ? '처음으로 ↺' : '다음 →';
}
function openPres() {
  S.PD = deck(); S.pi = 0; S.presOn = true;
  closeSheet(); closeWrite();
  $('pres').classList.add('on'); document.body.classList.add('pres');
  paintPres(); paintClock(); $('pnext').focus(); wake();
}
function closePres() {
  S.presOn = false;
  $('pres').classList.remove('on'); document.body.classList.remove('pres');
  $('present')?.focus(); wake();
}
const presStep = (d) => {
  if (!S.PD.length) return;
  S.pdir = d;
  if (d > 0) S.pi = S.pi < S.PD.length - 1 ? S.pi + 1 : 0;
  else if (S.pi > 0) S.pi--;
  paintPres();
};

/* ---------- 탭 바, 막대 높이, 관찰자 ---------- */
function goSection(id) {
  const el = $(id);
  if (!el) return;
  closeSheet();
  S.tabLock = Date.now() + 1200;
  $('tabs')?.querySelectorAll('button').forEach((b) => b.setAttribute('aria-current', String(b.dataset.go === id)));
  el.scrollIntoView({ behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth', block: 'start' });
}
function paintTabs() {
  const tabs = $('tabs');
  if (!tabs || (S.tabLock && Date.now() < S.tabLock)) return;
  const atEnd = window.innerHeight + window.scrollY >= document.documentElement.scrollHeight - 4;
  const y = atEnd ? window.innerHeight * 0.5 : ($('bar')?.offsetHeight || 60) + 80;
  let cur = null;
  document.querySelectorAll('[data-sec]').forEach((s) => { if (!s.hidden && s.getBoundingClientRect().top <= y) cur = s.id; });
  const btns = [...tabs.querySelectorAll('button')];
  if (!cur) cur = btns[0]?.dataset.go;
  if (!btns.some((b) => b.dataset.go === cur)) cur = btns.at(-1)?.dataset.go;
  tabs.querySelectorAll('button').forEach((b) => b.setAttribute('aria-current', String(b.dataset.go === cur)));
}
let scrollRaf = 0;
window.addEventListener('scroll', () => { if (!S || scrollRaf) return; scrollRaf = requestAnimationFrame(() => { scrollRaf = 0; paintTabs(); }); }, { passive: true });
function setupObservers() {
  const bar = $('bar');
  if (bar && 'ResizeObserver' in window) {
    const ro = new ResizeObserver(() => document.documentElement.style.setProperty('--barh', bar.offsetHeight + 'px'));
    ro.observe(bar); observers.push(ro);
  }
  const talk = $('talk');
  if (talk && 'IntersectionObserver' in window) {
    const io = new IntersectionObserver((es) => { fabVisible = es[0].isIntersecting; paintFab(); }, { rootMargin: '0px 0px -30% 0px' });
    io.observe(talk); observers.push(io);
  }
  paintTabs();
}

/* ---------- 이벤트 ---------- */
app.addEventListener('click', (e) => {
  if (!S) return;
  const t = e.target;
  const c = (sel) => t.closest(sel);
  let b;
  if (c('#x') || t.id === 'bd') { closeSheet(); return; }
  if (c('#wx') || c('#wcancel') || t.id === 'bd2') { closeWrite(); return; }
  if ((b = c('[data-lv]'))) { setLevel(+b.dataset.lv); return; }
  if ((b = c('button[data-view]'))) { setView(b.dataset.view); return; }
  if ((b = c('[data-go]'))) { goSection(b.dataset.go); return; }
  if (c('#hostT')) { setHost(!HOST); return; }
  if ((b = c('[data-af]'))) { S.AF = b.dataset.af; renderTalk(); return; }
  if ((b = c('[data-like]'))) { like(b.dataset.like); return; }
  if ((b = c('[data-edit]'))) { S.editing = b.dataset.edit; renderTalk(); document.querySelector('.ed textarea')?.focus(); return; }
  if (c('[data-cancel]')) { S.editing = null; renderTalk(); return; }
  if ((b = c('[data-save]'))) { saveEdit(b, b.dataset.save); return; }
  if ((b = c('[data-del]'))) { delQ(b, b.dataset.del); return; }
  if ((b = c('[data-cid]'))) { showConcept(b.dataset.cid, true); return; }
  if ((b = c('button[data-id]'))) { showPerson(b.dataset.id, true); return; }
  if ((b = c('[data-o]'))) { const i = +b.dataset.o; S.done.has(i) ? S.done.delete(i) : S.done.add(i); renderOrd(); return; }
  switch (c('button')?.id) {
    case 'keyOnly': S.keyOnly = !S.keyOnly; $('keyOnly').setAttribute('aria-pressed', S.keyOnly); renderScenes(); break;
    case 'fit': setLevel(S.info.upTo, true); break;
    case 'refresh': loadQs(false); break;
    case 'wbtn': case 'fab': openWrite(); break;
    case 'exToggle': S.showEx = !S.showEx; renderTalk(); break;
    case 'present': openPres(); break;
    case 'copy': copyQs(c('button')); break;
    case 'clear': S.SEL.clear(); saveSel(); renderTalk(); break;
    case 'tgo': case 'ptgo': case 'chipGo': setRun(!S.T.run); break;
    case 'tnext': nextStage(); break;
    case 'treset': resetTimer(); break;
    case 'shuffle': { const p = attendees(); if (!p.length) { $('pick').textContent = '이름을 먼저 적어주세요'; break; } S.ORD = shuf(p); S.done.clear(); $('pick').textContent = ''; renderOrd(); break; }
    case 'pick1': { const n = pickOne(); $('pick').textContent = n ? n + ' 님 차례예요' : '이름을 먼저 적어주세요'; break; }
    case 'pclose': closePres(); break;
    case 'pprev': presStep(-1); break;
    case 'pnext': presStep(1); break;
    case 'pspk': {
      const n = pickOne(), w = $('pwho'); w.textContent = '';
      if (!n) { w.textContent = '진행 도구에서 참석자 이름을 먼저 적어주세요'; break; }
      w.append(h('b', { text: n }), ' 님부터 이야기해 볼까요?');
      break;
    }
  }
});
app.addEventListener('toggle', (e) => { const d = e.target; if (S && d.matches?.('details[data-key]')) S.open.set(d.dataset.key, d.open); }, true);
app.addEventListener('change', (e) => {
  if (!S) return;
  const t = e.target;
  if (t.dataset.q) { t.checked ? S.SEL.add(t.dataset.q) : S.SEL.delete(t.dataset.q); saveSel(); updCnt(); return; }
  if (t.closest('#stg')) {
    const i = +t.dataset.i;
    if (isNaN(i)) return;
    S.mins[i] = Math.max(1, Math.min(180, Math.round(+t.value) || 1)); t.value = S.mins[i];
    LS.setJ(`bc:${S.id}:mins`, S.mins);
    if (i === S.T.si && !S.T.run) { S.T.left = S.mins[i] * 60; saveTimer(); }
    $('total').textContent = S.mins.reduce((a, b) => a + b, 0); paintClock();
  }
});
app.addEventListener('input', (e) => {
  if (!S) return;
  const t = e.target;
  if (t.id === 'names-in') LS.set('bc:attendees', t.value);
  else if (t.id === 'wname') { LS.set('bc:name', t.value); $('werr').textContent = ''; }
  else if (t.id === 'wq') { paintCount(t.value.length); $('werr').textContent = ''; }
});
app.addEventListener('submit', (e) => {
  if (!S) return;
  e.preventDefault();
  if (e.target.id === 'gate') submitGate();
  else if (e.target.id === 'wform') submitWrite();
});
document.addEventListener('keydown', (e) => {
  if (!S) return;
  if (S.presOn) {
    if (e.key === 'ArrowRight' || (e.key === ' ' && !e.target.closest('button'))) { e.preventDefault(); presStep(1); }
    else if (e.key === 'ArrowLeft') { e.preventDefault(); presStep(-1); }
    else if (e.key === 'Escape') closePres();
    return;
  }
  if (e.key === 'Escape') { closeSheet(); closeWrite(); }
});
// 하단 시트를 아래로 밀어 닫기
let ty = null;
app.addEventListener('touchstart', (e) => {
  const sh = e.target.closest('#card, #wsheet');
  ty = sh && sh.scrollTop <= 0 ? e.touches[0].clientY : null;
}, { passive: true });
app.addEventListener('touchend', (e) => {
  if (ty === null) return;
  const sh = e.target.closest('#card, #wsheet');
  if (sh && !WIDE() && e.changedTouches[0].clientY - ty > 80) sh.id === 'card' ? closeSheet() : closeWrite();
  ty = null;
}, { passive: true });
// 발표 모드에서 좌우로 밀기
let sx = null, sy = null;
app.addEventListener('touchstart', (e) => { if (S?.presOn && e.target.closest('#pres')) { sx = e.touches[0].clientX; sy = e.touches[0].clientY; } }, { passive: true });
app.addEventListener('touchend', (e) => {
  if (sx === null || !S?.presOn) return;
  const dx = e.changedTouches[0].clientX - sx, dy = e.changedTouches[0].clientY - sy;
  sx = sy = null;
  if (Math.abs(dx) > 60 && Math.abs(dx) > Math.abs(dy) * 1.5) presStep(dx < 0 ? 1 : -1);
}, { passive: true });
window.addEventListener('resize', () => { if (!S) return; if (WIDE()) closeSheet(); paintFab(); });
document.addEventListener('visibilitychange', () => {
  if (!S) return;
  if (document.visibilityState === 'visible') { paintClock(); wake(); if (!S.editing) loadQs(true); }
});

route();
})();
