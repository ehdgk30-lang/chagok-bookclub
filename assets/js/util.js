/* 공통 도우미: DOM, 저장소, 날짜, 아이콘, 알림, 대화상자 */

export const $ = (sel, root = document) => root.querySelector(sel);
export const $$ = (sel, root = document) => [...root.querySelectorAll(sel)];
export const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
/** <b>만 허용하는 안전한 HTML (책 데이터의 names.intro 용) */
export const bOnly = (s) => esc(s).replace(/&lt;(\/?)b&gt;/g, '<$1b>');

/** 요소 만들기. 서버·JSON에서 온 문자열은 text 또는 자식 문자열(텍스트 노드)로만 넣는다. */
export function h(tag, attrs, ...kids) {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs || {})) {
    if (v == null || v === false) continue;
    if (k === 'class') el.className = v;
    else if (k === 'text') el.textContent = v;
    else if (k === 'html') el.innerHTML = v; // 신뢰할 수 있는 문자열에만 사용
    else if (k === 'style' && typeof v === 'object') Object.assign(el.style, v);
    else if (k.startsWith('on') && typeof v === 'function') el.addEventListener(k.slice(2), v);
    else el.setAttribute(k, v === true ? '' : v);
  }
  for (const c of kids.flat(Infinity)) if (c != null && c !== false) el.append(c instanceof Node ? c : String(c));
  return el;
}

/* 조건부 자식(null·false)을 replaceChildren·append에 넘기면 "null" 글자가 찍힌다.
   화면 곳곳에서 그렇게 쓰므로 여기서 한 번에 걸러 낸다. */
for (const P of [Element.prototype, DocumentFragment.prototype]) {
  for (const k of ['replaceChildren', 'append']) {
    const f = P[k];
    P[k] = function (...a) { return f.apply(this, a.filter((x) => x != null && x !== false)); };
  }
}

export const LS = {
  get(k, d = null) { try { const v = localStorage.getItem(k); return v === null ? d : v; } catch (e) { return d; } },
  set(k, v) { try { localStorage.setItem(k, v); } catch (e) { /* 저장 공간 없음 */ } },
  del(k) { try { localStorage.removeItem(k); } catch (e) { /* 무시 */ } },
  json(k, d) { try { const v = localStorage.getItem(k); return v ? JSON.parse(v) : d; } catch (e) { return d; } },
  setJ(k, v) { this.set(k, JSON.stringify(v)); },
};

export const WIDE = () => window.innerWidth >= 1024;
export const reduced = () => matchMedia('(prefers-reduced-motion: reduce)').matches;

/* ---------- 날짜와 회차 ---------- */
export const todayKST = () => new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Seoul', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date());
export const dayDiff = (a, b) => Math.round((Date.parse(b + 'T00:00:00Z') - Date.parse(a + 'T00:00:00Z')) / 864e5);
const WD = '일월화수목금토';
export function fmtDate(d) {
  const [y, m, dd] = d.split('-').map(Number);
  return `${m}월 ${dd}일(${WD[new Date(Date.UTC(y, m - 1, dd)).getUTCDay()]})`;
}
export function dday(date, t) {
  if (!date) return '미정';
  const n = dayDiff(t, date);
  return n === 0 ? 'D-DAY' : n > 0 ? `D-${n}` : `D+${-n}`;
}
export const whenText = (m) => (m.date ? fmtDate(m.date) + (m.time ? ' ' + m.time : '') : '일정 미정');

/** 오늘 기준으로 "이번 회차"를 고른다. */
export function meetInfo(entry, t) {
  const ms = entry.meetings || [];
  let i = ms.findIndex((m) => m.date && m.date >= t);
  if (i < 0) i = ms.findIndex((m) => !m.date);
  if (i < 0) i = ms.length - 1;
  const m = ms[i] || { no: 1, date: '', upTo: 1, place: '' };
  return {
    i, m, prev: i > 0 ? ms[i - 1].upTo : 0, upTo: m.upTo, total: ms.length,
    past: ms.length > 0 && ms.every((x) => x.date && x.date < t),
    today: !!m.date && m.date === t,
  };
}
export function bookStatuses(books, t) {
  const map = new Map();
  const live = [];
  for (const b of books) {
    const inf = meetInfo(b, t);
    map.set(b.id, { ...inf, status: inf.past ? 'past' : 'upcoming' });
    if (!inf.past) live.push(b);
  }
  if (live.length) {
    const key = (b) => map.get(b.id).m.date || '9999-99-99';
    const cur = [...live].sort((a, b) => (key(a) < key(b) ? -1 : key(a) > key(b) ? 1 : 0))[0];
    map.get(cur.id).status = 'current';
  }
  return map;
}
export const STATUS = { current: '이번 모임', upcoming: '다가오는 모임', past: '지난 모임' };

export function ago(iso) {
  const s = (Date.now() - Date.parse(iso)) / 1000;
  if (!(s >= 0)) return '';
  if (s < 60) return '방금';
  if (s < 3600) return `${Math.floor(s / 60)}분 전`;
  if (s < 86400) return `${Math.floor(s / 3600)}시간 전`;
  if (s < 86400 * 30) return `${Math.floor(s / 86400)}일 전`;
  return iso.slice(0, 10);
}

/* ---------- 아이콘 (24px 선 아이콘) ---------- */
const ICONS = {
  back: '<path d="M15 5l-7 7 7 7"/>',
  next: '<path d="M9 5l7 7-7 7"/>',
  lock: '<rect x="5" y="11" width="14" height="9" rx="2"/><path d="M8 11V8a4 4 0 018 0v3"/>',
  star: '<path d="M12 3.5l2.6 5.4 5.9.8-4.3 4.1 1 5.8L12 16.9l-5.2 2.7 1-5.8L3.5 9.7l5.9-.8z"/>',
  heart: '<path d="M12 21s-8-5.3-8-11a4.5 4.5 0 018-2.8A4.5 4.5 0 0120 10c0 5.7-8 11-8 11z"/>',
  pen: '<path d="M4 20h4L19 9l-4-4L4 16z"/><path d="M13.500 6.500l4 4"/>',
  note: '<path d="M6 4h9l4 4v12H6z"/><path d="M9 12h7M9 16h5"/>',
  play: '<path d="M8 5l11 7-11 7z"/>',
  pause: '<path d="M8 5v14M16 5v14"/>',
  skip: '<path d="M6 5l9 7-9 7z"/><path d="M18 5v14"/>',
  reset: '<path d="M4 12a8 8 0 108-8 8 8 0 00-6 2.700"/><path d="M4 4v5h5"/>',
  full: '<path d="M4 9V4h5M20 9V4h-5M4 15v5h5M20 15v5h-5"/>',
  close: '<path d="M6 6l12 12M18 6L6 18"/>',
  plus: '<path d="M12 5v14M5 12h14"/>',
  minus: '<path d="M5 12h14"/>',
  shuffle: '<path d="M4 7h3c5 0 5 10 10 10h3M4 17h3c2 0 3-1.500 4-3M20 7h-3c-2 0-3 1.500-4 3"/><path d="M17 4l3 3-3 3M17 14l3 3-3 3"/>',
  check: '<path d="M5 12.500l4.500 4.500L19 7.500"/>',
  send: '<path d="M21 3 10 14"/><path d="M21 3 14.500 21l-4.500-7-7-4.500z"/>',
  copy: '<rect x="8" y="8" width="11" height="12" rx="2"/><path d="M5 16V6a2 2 0 012-2h8"/>',
  sun: '<circle cx="12" cy="12" r="4"/><path d="M12 3v2M12 19v2M3 12h2M19 12h2M5.600 5.600l1.400 1.400M17 17l1.400 1.400M5.600 18.400L7 17M17 7l1.400-1.400"/>',
  moon: '<path d="M20 14.500A8 8 0 019.500 4a7 7 0 1010.500 10.500z"/>',
  refresh: '<path d="M20 12a8 8 0 11-2.300-5.700"/><path d="M20 4v5h-5"/>',
  up: '<path d="M6 14l6-6 6 6"/>',
  down: '<path d="M6 10l6 6 6-6"/>',
  link: '<path d="M10 14a4 4 0 005.700 0l3-3a4 4 0 00-5.700-5.700l-1 1"/><path d="M14 10a4 4 0 00-5.700 0l-3 3a4 4 0 005.700 5.700l1-1"/>',
  people: '<circle cx="9" cy="9" r="3.500"/><path d="M3 19c.500-3.500 3-5 6-5s5.500 1.500 6 5"/><circle cx="17" cy="8" r="2.500"/><path d="M16.500 13.200c2.500.300 4 1.800 4.500 4.800"/>',
  scene: '<rect x="4" y="5" width="16" height="14" rx="2"/><path d="M4 10h16M9 5v5M15 5v5"/>',
  chat: '<path d="M5 5h14v11H10l-5 4z"/>',
  flag: '<path d="M6 21V4h11l-2 4 2 4H6"/>',
  book: '<path d="M5 4h6a2 2 0 012 2v14a2 2 0 00-2-2H5z"/><path d="M19 4h-4a2 2 0 00-2 2v14a2 2 0 012-2h4z"/>',
  dice: '<rect x="4" y="4" width="16" height="16" rx="3"/><circle cx="9" cy="9" r="1"/><circle cx="15" cy="15" r="1"/><circle cx="15" cy="9" r="1"/><circle cx="9" cy="15" r="1"/>',
  list: '<path d="M9 6h11M9 12h11M9 18h11M4 6h.010M4 12h.010M4 18h.010"/>',
  map: '<circle cx="6" cy="6" r="2.500"/><circle cx="18" cy="8" r="2.500"/><circle cx="12" cy="18" r="2.500"/><path d="M8.300 7l7.300.700M7.200 8.200l3.800 7.600M16.800 10.200l-3.600 5.800"/>',
  timer: '<circle cx="12" cy="13" r="7.500"/><path d="M12 9v4l2.500 2M9.500 2.500h5"/>',
  trash: '<path d="M5 7h14M10 7V4h4v3M7 7l1 13h8l1-13"/>',
  sound: '<path d="M4 10v4h4l5 4V6L8 10z"/><path d="M16.500 9a4 4 0 010 6"/>',
  mute: '<path d="M4 10v4h4l5 4V6L8 10z"/><path d="M16 10l4 4M20 10l-4 4"/>',
};
export function ic(name, cls = '') {
  const s = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  s.setAttribute('viewBox', '0 0 24 24');
  s.setAttribute('class', 'ic' + (cls ? ' ' + cls : ''));
  s.setAttribute('aria-hidden', 'true');
  s.innerHTML = ICONS[name] || '';
  return s;
}

/* ---------- 알림 ---------- */
let toastTimer = 0;
export function toast(msg, ms = 2600) {
  let t = $('#toast');
  if (!t) { t = h('div', { id: 'toast', role: 'status', 'aria-live': 'polite' }); document.body.append(t); }
  // 열린 대화상자(top layer) 위에서도 보이도록 그 안으로 옮긴다
  const host = $$('dialog[open]').pop() || document.body;
  if (t.parentNode !== host) host.append(t);
  t.textContent = msg;
  t.classList.remove('on');
  void t.offsetWidth;
  t.classList.add('on');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => t.classList.remove('on'), ms);
}

/* ---------- 대화상자 (모바일: 아래에서 올라오는 시트, 데스크톱: 가운데 창) ---------- */
export function openSheet({ title, body, wide = false, onClose } = {}) {
  const d = h('dialog', { class: 'sheet' + (wide ? ' wide' : '') });
  const close = () => { if (d.open) d.close(); };
  d.append(
    h('header', { class: 'sheet-h' },
      h('h3', { text: title || '' }),
      h('button', { class: 'ibtn', type: 'button', 'aria-label': '닫기', onclick: close }, ic('close'))),
    h('div', { class: 'sheet-b' }, body));
  d.addEventListener('click', (e) => { if (e.target === d) close(); });
  d.addEventListener('close', () => {
    const t = $('#toast', d);
    if (t) document.body.append(t); // 알림은 대화상자가 닫혀도 남긴다
    d.remove();
    if (onClose) onClose();
  });
  document.body.append(d);
  d.showModal();
  return { el: d, close };
}

export function confirmBox(message, okText = '확인', cancelText = '취소') {
  return new Promise((resolve) => {
    let result = false;
    const s = openSheet({
      title: '확인',
      body: h('div', { class: 'confirm' },
        h('p', { text: message }),
        h('div', { class: 'row end' },
          h('button', { class: 'btn ghost', type: 'button', onclick: () => s.close() }, cancelText),
          h('button', { class: 'btn', type: 'button', onclick: () => { result = true; s.close(); } }, okText))),
      onClose: () => resolve(result),
    });
  });
}

export function promptBox(title, label, { type = 'text', value = '' } = {}) {
  return new Promise((resolve) => {
    let result = null;
    const input = h('input', { class: 'in', type, value, 'aria-label': label, autocomplete: 'off' });
    const form = h('form', {
      class: 'confirm', onsubmit: (e) => { e.preventDefault(); result = input.value; s.close(); },
    },
    h('p', { text: label }), input,
    h('div', { class: 'row end' },
      h('button', { class: 'btn ghost', type: 'button', onclick: () => s.close() }, '취소'),
      h('button', { class: 'btn', type: 'submit' }, '확인')));
    const s = openSheet({ title, body: form, onClose: () => resolve(result) });
    input.focus();
  });
}

export async function copyText(text) {
  try { await navigator.clipboard.writeText(text); return true; } catch (e) {
    const ta = h('textarea', { style: { position: 'fixed', opacity: '0' } });
    ta.value = text; document.body.append(ta); ta.select();
    let ok = false;
    try { ok = document.execCommand('copy'); } catch (e2) { ok = false; }
    ta.remove();
    return ok;
  }
}

/** 화면 전환: 지원하는 브라우저에서는 부드럽게 넘긴다 */
export function transition(fn) {
  if (document.startViewTransition && !reduced()) {
    const t = document.startViewTransition(fn);
    // 전환이 겹쳐 건너뛰어도 화면 갱신(fn)은 그대로 실행된다
    for (const p of [t.ready, t.finished, t.updateCallbackDone]) if (p) p.catch(() => {});
    return t;
  }
  return fn();
}

/* ---------- 테마 ---------- */
export function applyTheme() {
  const t = LS.get('bc:theme', '');
  if (t === 'light' || t === 'dark') document.documentElement.dataset.theme = t;
  else delete document.documentElement.dataset.theme;
}
export function isDark() {
  const t = document.documentElement.dataset.theme;
  return t ? t === 'dark' : matchMedia('(prefers-color-scheme: dark)').matches;
}
export function themeButton() {
  const b = h('button', { class: 'ibtn', type: 'button', 'aria-label': '밝은 화면·어두운 화면 바꾸기' });
  const paint = () => b.replaceChildren(ic(isDark() ? 'sun' : 'moon'));
  b.addEventListener('click', () => { LS.set('bc:theme', isDark() ? 'light' : 'dark'); applyTheme(); paint(); });
  paint();
  return b;
}
