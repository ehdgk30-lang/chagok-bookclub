/* 책 화면의 뼈대: 머리말, 모드 탭(준비·토론·기록), 진도 스크러버 */
import { $, $$, h, LS, ic, toast, confirmBox, promptBox, todayKST, meetInfo, whenText, dday, themeButton, transition, reduced } from './util.js';
import { st, emit, clearBus, runCleanups, loadBook } from './state.js';
import { API, api, gated } from './api.js';
import { loadQs } from './questions.js';
import { renderPrep } from './prep.js';
import { renderLive } from './live.js';
import { renderLog } from './log.js';

const MODES = [
  { id: 'prep', label: '준비', hint: '모임 전', icon: 'book' },
  { id: 'live', label: '토론', hint: '모임 당일', icon: 'chat' },
  { id: 'log', label: '기록', hint: '모임 후', icon: 'flag' },
];
const RENDER = { prep: renderPrep, live: renderLive, log: renderLog };
const bookCleanups = [];

/* ---------- 책 데이터 도우미 (다른 화면에서도 쓴다) ---------- */
export const lab = (v) => {
  const p = st.S.B.progress.find((x) => x.v === v);
  return p ? p.label : `${v}`;
};
export const partTitle = (p) => (p === 0 ? '여는 질문' : p === 99 ? '마무리 질문' : lab(p));
/** 그 회차에서 새로 읽는 진도 범위 (lo, hi] */
export function meetRange(no) {
  const ms = st.S.entry.meetings || [];
  const i = ms.findIndex((m) => m.no === no);
  if (i < 0) return [0, st.S.maxV];
  return [i > 0 ? ms[i - 1].upTo : 0, ms[i].upTo];
}
export const inMeet = (part, no) => { const [lo, hi] = meetRange(no); return part > lo && part <= hi; };
export const unlocked = (part) => part === 0 || part === 99 || part <= st.S.L;

/** 예시 질문 + 모임원 질문을 한 목록으로 */
export function allQuestions(withSamples = true) {
  const S = st.S;
  const mine = S.Q.items.map((q) => ({ ...q }));
  if (!withSamples) return mine;
  const ex = (S.B.sampleQuestions || []).map((q, i) => ({ id: `ex-${i}`, sample: true, name: '예시 질문', part: q.part, question: q.text, likes: 0, liked: false, mine: false, ref: '' }));
  return [...mine, ...ex];
}
export function findQuestion(id) { return allQuestions().find((q) => q.id === id) || null; }

/** 자유 메모(책 전체): "n:free" 또는 "n:free:<id>" (서버 v4부터 여러 개) */
export const isFree = (ref) => typeof ref === 'string' && (ref === 'n:free' || ref.startsWith('n:free:'));
export function newFreeRef() {
  return st.S && st.S.Q.v >= 4 ? `n:free:${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}` : 'n:free';
}

/** 연결 대상(ref) 풀이: "s:장면 제목" | "p:인물 id" | "c:개념 id" | 자유 메모 */
export function refInfo(ref) {
  const S = st.S;
  if (isFree(ref)) return { kind: 'n', key: ref, label: '책 전체', sub: '자유 메모', at: 0, icon: 'book' };
  if (!ref || ref.length < 3) return null;
  const kind = ref[0], key = ref.slice(2);
  if (kind === 's') {
    const sc = (S.B.scenes || []).find((x) => x.title === key);
    return sc ? { kind, key, label: sc.title, sub: sc.where, at: sc.at, icon: 'scene' } : { kind, key, label: key, sub: '', at: 0, icon: 'scene' };
  }
  if (kind === 'p') {
    const p = S.byId.get(key);
    return p ? { kind, key, label: p.name, sub: p.short || '', at: p.appear || 1, icon: 'people' } : null;
  }
  if (kind === 'c') {
    const c = S.cById.get(key);
    return c ? { kind, key, label: c.term, sub: c.short || '', at: c.at || 1, icon: 'note' } : null;
  }
  return null;
}

/* ---------- 독서 노트 (이 기기에 저장하고, 서버가 v3이면 모임원과 공유) ---------- */
export const noteOf = (ref) => st.S.notes[ref] || { star: false, memo: '' };
export function setNote(ref, patch, delay) {
  const S = st.S;
  const n = { ...noteOf(ref), ...patch };
  if (!n.star && !n.memo) delete S.notes[ref]; else S.notes[ref] = n;
  LS.setJ(`bc:${S.id}:notes`, S.notes);
  emit('notes', ref);
  queueNoteSync(ref, delay);
}

/* 노트를 모임원과 나누기: 적는 동안은 기다렸다가 잠시 멈추면 서버에 저장한다 */
const noteTimers = new Map();
const noteShared = () => !!API && !gated() && st.S && st.S.Q.v >= 3;
export function queueNoteSync(ref, delay = 1200) {
  if (!noteShared()) return;
  clearTimeout(noteTimers.get(ref));
  noteTimers.set(ref, setTimeout(() => { noteTimers.delete(ref); syncNote(ref); }, delay));
}
let askingName = null;
export async function noteName() {
  let nm = LS.get('bc:name', '').trim();
  if (nm) return nm;
  if (!askingName) {
    askingName = promptBox('이름', '노트는 모임원 모두와 공유돼요. 다른 사람에게 보일 이름이나 별명을 적어 주세요.')
      .then((v) => { askingName = null; const x = (v || '').replace(/\s+/g, ' ').trim().slice(0, 20); if (x) LS.set('bc:name', x); return x; });
  }
  return askingName;
}
async function syncNote(ref) {
  const S = st.S;
  if (!S || !noteShared()) return;
  const id = S.id, n = noteOf(ref);
  const empty = !n.star && !n.memo;
  const name = empty ? '' : await noteName();
  if (!st.S || st.S.id !== id) return;
  if (!empty && !name) { toast('이름이 없어서 노트를 이 기기에만 저장했어요.'); return; }
  const j = await api('note_save', { book: id, ref, name, star: !!n.star, memo: n.memo || '' });
  if (!st.S || st.S.id !== id) return;
  if (!j.ok) { toast(j.message); return; }
  const Q = st.S.Q;
  Q.notes = (Q.notes || []).filter((x) => !(x.mine && x.ref === ref));
  if (j.item) Q.notes.push(j.item);
  emit('shared-notes');
}
/** 서버가 노트 공유를 지원하게 된 뒤 한 번: 이 기기에만 있던 노트를 올린다 */
export function uploadLocalNotes() {
  const S = st.S;
  if (!noteShared() || LS.get(`bc:${S.id}:notes-up`) === '1') return;
  const keys = Object.keys(S.notes);
  LS.set(`bc:${S.id}:notes-up`, '1');
  keys.forEach((k, i) => queueNoteSync(k, 300 + i * 400));
}

/* ---------- 책 열기 ---------- */
export function closeBook() {
  runCleanups();
  clearBus();
  while (bookCleanups.length) { try { bookCleanups.pop()(); } catch (e) { /* 무시 */ } }
  document.body.className = '';
  st.S = null;
}

export async function openBook(id, mode, anchor) {
  const app = $('#app');
  const entry = (st.IDX.books || []).find((b) => b.id === id);
  if (!entry) return notFound();
  let B;
  try { B = await loadBook(id); } catch (e) { return notFound('책 정보를 불러오지 못했어요. 잠시 뒤 다시 시도해 주세요.'); }
  if (!B || location.hash.indexOf(id) < 0) return;

  const t = todayKST();
  const info = meetInfo(entry, t);
  const maxV = B.progress.length;
  let L = +LS.get(`bc:${id}:level`, 0);
  if (!(L >= 1 && L <= maxV)) L = info.prev >= 1 ? info.prev : 1;
  const cache = LS.json(`bc:${id}:qcache`, null);
  const okCache = cache && Array.isArray(cache.items);

  st.S = {
    id, entry, B, info, t, L, maxV,
    mode: mode || (info.past ? 'log' : info.today ? 'live' : 'prep'),
    byId: new Map((B.people || []).map((p) => [p.id, p])),
    cById: new Map((B.concepts || []).map((c) => [c.id, c])),
    notes: LS.json(`bc:${id}:notes`, {}) || {},
    host: LS.get('bc:host') === '1',
    sel: null,          // 관계도에서 고른 인물
    fresh: null,        // 방금 올린 진도 범위 [from, to]
    Q: {
      items: okCache ? cache.items : [],
      decks: (okCache && cache.decks) || {},
      recaps: (okCache && cache.recaps) || [],
      notes: (okCache && cache.notes) || [],
      v: (okCache && cache.v) || 0,
      state: 'idle', msg: '', at: okCache ? cache.at : 0, fromCache: !!okCache,
    },
  };
  const S = st.S;
  document.documentElement.style.setProperty('--accent-src', entry.color || '#7d1f1a');
  document.title = `${B.title} · ${st.IDX.club}`;

  // 주소에 모드를 적어 둔다(뒤로 가기·공유할 때 같은 화면이 열리도록). hashchange는 일어나지 않는다.
  try { history.replaceState(null, '', `#/book/${id}/${S.mode}`); } catch (e) { /* 무시 */ }

  app.replaceChildren(shell());
  paintLevel();
  mountMode(anchor);

  // 붙박이 막대 높이 → 스크롤 여백
  const sticky = $('.bk-sticky');
  const ro = new ResizeObserver(() => document.documentElement.style.setProperty('--barh', sticky.offsetHeight + 'px'));
  ro.observe(sticky);
  bookCleanups.push(() => ro.disconnect());

  if (API && !gated()) loadQs(false);
  const poll = setInterval(() => {
    if (document.visibilityState === 'visible' && st.S && !$('dialog[open]')) loadQs(true);
  }, 30000);
  bookCleanups.push(() => clearInterval(poll));
  // 앱으로 돌아오면 다른 모임원의 새 노트·질문을 바로 불러온다
  const onVis = () => { if (document.visibilityState === 'visible' && st.S && API && !gated()) loadQs(true); };
  document.addEventListener('visibilitychange', onVis);
  bookCleanups.push(() => document.removeEventListener('visibilitychange', onVis));
  void S;
}

function notFound(msg) {
  $('#app').replaceChildren(h('div', { class: 'band' }, h('div', { class: 'wrap empty-page' },
    h('p', { class: 'eyebrow', text: 'Not found' }),
    h('h1', { text: '책을 찾지 못했어요' }),
    h('p', { class: 'lede', text: msg || '주소가 바뀌었거나 아직 준비되지 않은 책이에요.' }),
    h('a', { class: 'btn', href: '#/' }, '서가로 돌아가기'))));
}

function shell() {
  const S = st.S, { B, entry, info } = S;
  const m = info.m;
  return h('div', { class: 'bk' },
    h('header', { class: 'bk-top band' }, h('div', { class: 'wrap' },
      h('div', { class: 'bk-bar' },
        h('a', { class: 'back', href: '#/' }, ic('back'), '서가'),
        h('div', { class: 'row' }, themeButton())),
      h('div', { class: 'bk-head' },
        h('div', { class: 'mini-book', 'aria-hidden': 'true' }, h('span', { text: B.title })),
        h('div', { class: 'bk-title' },
          h('p', { class: 'eyebrow', text: `${entry.authorEn || B.author} · ${info.total > 1 ? `${m.no}회차 / ${info.total}회` : '한 번에 읽는 책'}` }),
          h('h1', null, B.title, B.verified ? null : h('span', { class: 'badge', title: '부·장 표기와 내용을 책과 대조하는 중이에요', text: '검수 중' })),
          h('p', { class: 'bk-sub', text: [B.author, B.edition].filter(Boolean).join(' · ') })),
        h('div', { class: 'bk-when' },
          h('b', { class: 'dd', text: info.past ? '완독' : dday(m.date, S.t) }),
          h('span', { text: info.past ? '모임이 끝났어요' : whenText(m) }))))),
    h('div', { class: 'bk-sticky' }, h('div', { class: 'wrap' },
      h('nav', { class: 'modes', role: 'tablist', 'aria-label': '화면 모드' },
        h('i', { class: 'glider', 'aria-hidden': 'true' }),
        MODES.map((md) => h('a', {
          role: 'tab', href: `#/book/${S.id}/${md.id}`, 'data-mode': md.id, 'aria-selected': String(S.mode === md.id),
        }, ic(md.icon), h('b', { text: md.label }), h('small', { text: md.hint })))),
      scrubber())),
    h('div', { id: 'mode', class: 'band' }));
}

function scrubber() {
  const S = st.S, { B, info } = S;
  return h('div', { class: 'scrub', id: 'scrub' },
    h('div', { class: 'scrub-q' },
      h('b', { text: '어디까지 읽었나요?' }),
      h('small', { id: 'scrub-s' })),
    h('div', { class: 'seg', id: 'seg', style: `--n:${B.progress.length};--mw:${Math.min(80, Math.max(44, Math.max(...B.progress.map((p) => p.label.length)) * 12 + 8))}px`, role: 'group', 'aria-label': '읽은 진도' },
      h('div', { class: 'trk' }, h('div', { class: 'fill' })),
      B.progress.map((p) => h('button', {
        type: 'button', 'data-lv': p.v, class: !info.past && p.v === info.upTo ? 'cur' : '',
        title: !info.past && p.v === info.upTo ? '이번 모임 범위' : null,
        'aria-label': (p.button || p.label) + (!info.past && p.v === info.upTo ? ' (이번 모임 범위)' : ''),
        onclick: () => setLevel(p.v),
      }, h('span', { class: 'dot' }), h('span', { class: 'lb', text: p.label })))));
}

/* ---------- 진도 ---------- */
export async function setLevel(v, skipConfirm) {
  const S = st.S;
  if (!S || v === S.L) return;
  if (!skipConfirm && v > S.info.upTo && v > S.L && !S.info.past) {
    const ok = await confirmBox(`이번 모임은 ${lab(S.info.upTo)}까지예요. 그 뒤 내용까지 열면 스포일러가 보일 수 있어요.`, '그래도 열기', '그만두기');
    if (!ok || !st.S) return;
  }
  const from = S.L;
  S.fresh = v > from ? [from, v] : null;
  S.L = v;
  LS.set(`bc:${S.id}:level`, v);
  paintLevel();
  emit('level', from, v);
  if (v > from) toast(unlockSummary(from, v));
}

function unlockSummary(from, to) {
  const { B } = st.S;
  const inR = (n) => n > from && n <= to;
  const people = (B.people || []).filter((p) => inR(p.appear || 1)).length;
  const reveals = (B.people || []).reduce((n, p) => n + (p.reveals || []).filter((r) => inR(r.at)).length, 0);
  const scenes = (B.scenes || []).filter((s) => inR(s.at)).length;
  const chapters = (B.chapters || []).filter((c) => inR(c.at)).length;
  const concepts = (B.concepts || []).filter((c) => inR(c.at)).length;
  const bits = [
    people && `인물 ${people}`, reveals && `뒷이야기 ${reveals}`, scenes && `장면 ${scenes}`,
    chapters && `장 요약 ${chapters}`, concepts && `개념 ${concepts}`,
  ].filter(Boolean);
  return bits.length ? `새로 열렸어요 · ${bits.join(' · ')}` : `${lab(to)}까지 열었어요`;
}

function paintLevel() {
  const S = st.S;
  const seg = $('#seg');
  if (!seg) return;
  const btns = $$('button', seg);
  btns.forEach((b) => {
    const lv = +b.dataset.lv;
    b.setAttribute('aria-pressed', String(lv === S.L));
    b.classList.toggle('pass', lv < S.L);
  });
  const i = btns.findIndex((b) => +b.dataset.lv === S.L);
  seg.style.setProperty('--f', btns.length > 1 ? i / (btns.length - 1) : 0);
  const on = btns[i];
  if (on) seg.scrollLeft = Math.max(0, on.offsetLeft - seg.clientWidth / 2 + on.clientWidth / 2);
  const s = $('#scrub-s');
  if (s) {
    const gap = S.info.upTo - S.L;
    s.textContent = S.info.past ? `${lab(S.L)}까지 보는 중`
      : gap > 0 ? `이번 모임까지 ${gap}단계 남았어요` : gap === 0 ? '이번 모임 범위를 다 읽었어요' : '모임 범위보다 앞서 읽는 중';
    s.classList.toggle('ok', !S.info.past && gap <= 0);
  }
}

/* ---------- 모드 ---------- */
export function setMode(mode, anchor) {
  const S = st.S;
  if (!S || !RENDER[mode]) return;
  if (S.mode === mode) { if (anchor) scrollToId(anchor); return; }
  S.mode = mode;
  transition(() => { mountMode(anchor); });
}

function mountMode(anchor) {
  const S = st.S;
  runCleanups();
  clearBus();
  S.sel = null;
  document.body.className = `mode-${S.mode}`;
  $$('.modes [role=tab]').forEach((a, i) => {
    const on = a.dataset.mode === S.mode;
    a.setAttribute('aria-selected', String(on));
    if (on) $('.modes').style.setProperty('--i', i);
  });
  const root = $('#mode');
  root.replaceChildren();
  RENDER[S.mode](root);
  if (anchor) requestAnimationFrame(() => scrollToId(anchor));
  else window.scrollTo(0, 0);
}

export function scrollToId(id) {
  const el = document.getElementById(id);
  if (el) el.scrollIntoView({ block: 'start', behavior: reduced() ? 'auto' : 'smooth' });
}
