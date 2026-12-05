/* 토론 모드: 오늘의 질문 덱, 단계 타이머, 발언자 뽑기, 발표 화면 */
import { $, $$, h, LS, ic, toast, openSheet, promptBox, whenText, reduced } from './util.js';
import { st, on, emit, onCleanup } from './state.js';
import { API, api } from './api.js';
import { lab, partTitle, inMeet, allQuestions, findQuestion, refInfo } from './book.js';
import { saveCache } from './questions.js';

const DEF_STAGES = {
  // 기본 진행표: 모두 2시간(120분)
  fiction: [['여는 이야기', '여는 질문으로 한 바퀴', 15], ['인물 이야기', '관계도 보며 인물 정리', 20], ['주제 토론', '고른 질문으로 토론', 70], ['마무리', '한 사람씩 한마디', 15]],
  nonfiction: [['여는 이야기', '여는 질문으로 한 바퀴', 15], ['핵심 내용 정리', '장별 요약과 개념 정리', 20], ['주제 토론', '고른 질문으로 토론', 70], ['마무리', '한 사람씩 한마디', 15]],
};
const fmt = (sec) => { const s = Math.abs(Math.round(sec)); return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`; };

/* ---------- 덱 데이터 ---------- */
const deckKey = () => `bc:${st.S.id}:deck:${st.S.info.m.no}`;
/** 이 회차에서 다룰 수 있는 질문인가 (여는 질문·마무리 질문 포함) */
const inScope = (q) => q.part === 0 || q.part === 99 || (st.S.info.past ? true : q.part <= st.S.info.upTo);

/** 이야기 순서: 여는 질문 → 1부 → … → 에필로그 → 마무리 질문 */
const storyOrder = (q) => (q.part === 0 ? -1 : q.part === 99 ? 999 : q.part);
/** 덱(ids)에 질문을 이야기 순서 자리에 끼워 넣는다. 같은 부 안에서는 담은 순서대로 뒤에 붙는다. */
function insertByStory(ids, id) {
  const q = findQuestion(id);
  if (!q) return [...ids, id];
  const k = storyOrder(q);
  const at = ids.findIndex((x) => { const o = findQuestion(x); return o && storyOrder(o) > k; });
  return at < 0 ? [...ids, id] : [...ids.slice(0, at), id, ...ids.slice(at)];
}
function sortByStory(ids) {
  return ids.map((id, i) => ({ id, i, k: (findQuestion(id) ? storyOrder(findQuestion(id)) : 1e9) }))
    .sort((a, b) => a.k - b.k || a.i - b.i).map((x) => x.id);
}

function autoDeck() {
  const S = st.S, no = S.info.m.no;
  const fit = (q) => q.part === 0 || q.part === 99 || inMeet(q.part, no);
  const order = storyOrder;
  let pool = allQuestions(false).filter(fit);
  if (!pool.length) pool = allQuestions(true).filter((q) => q.sample && fit(q));
  return pool.sort((a, b) => order(a) - order(b) || b.likes - a.likes).map((q) => q.id);
}
export function getDeck() {
  const S = st.S;
  const srv = S.Q.decks[String(S.info.m.no)];
  const loc = LS.json(deckKey(), null);
  if (loc && Array.isArray(loc.ids) && (loc.dirty || !srv)) return { ids: loc.ids, done: loc.done || [], src: 'local' };
  if (srv && Array.isArray(srv.ids) && srv.ids.length) return { ids: srv.ids, done: srv.done || [], src: 'shared' };
  return { ids: autoDeck(), done: [], src: 'auto' };
}
async function saveDeck(ids, done) {
  const S = st.S;
  done = done.filter((id) => ids.includes(id));
  LS.setJ(deckKey(), { ids, done, dirty: true });
  emit('deck');
  if (!API || S.Q.v < 2) return 'local';
  for (let tries = 0; tries < 2; tries++) {
    const j = await api('deck_save', { book: S.id, meeting: S.info.m.no, ids, done });
    if (!st.S) return 'local';
    if (j.ok) {
      S.Q.decks = j.decks || S.Q.decks;
      LS.setJ(deckKey(), { ids, done, dirty: false });
      saveCache();
      emit('deck');
      return 'shared';
    }
    if (j.code === 'BAD_HOST' && tries === 0) {
      const p = await promptBox('진행자 암호', '덱을 모임원과 공유하려면 진행자 암호가 필요해요.', { type: 'password' });
      if (!p) break;
      LS.set('bc:hostpass', p);
      continue;
    }
    toast(j.message);
    break;
  }
  return 'local';
}

/* ---------- 화면 ---------- */
export function renderLive(root) {
  const S = st.S, B = S.B, m = S.info.m;
  let di = Math.max(0, +(sessionStorage.getItem(`bc:${S.id}:di`) || 0));
  let dir = 1;

  /* ----- 타이머 상태 ----- */
  const stages = (Array.isArray(B.timerStages) && B.timerStages.length ? B.timerStages.map((s) => [s.title, s.desc || '', s.min]) : DEF_STAGES[B.type] || DEF_STAGES.fiction);
  let mins = stages.map((s) => s[2]);
  const sm = LS.json(`bc:${S.id}:mins120`, null);
  if (Array.isArray(sm) && sm.length === stages.length) mins = sm.map((x) => Math.max(1, Math.min(180, Math.round(+x) || 1)));
  const tKey = `bc:${S.id}:timer2`;
  let T = LS.json(tKey, null);
  if (!T || !(T.i >= 0 && T.i < stages.length)) T = { i: 0, run: false, base: 0, t0: 0, rang: false };
  const saveT = () => LS.setJ(tKey, T);
  const elapsed = () => (T.base + (T.run ? Date.now() - T.t0 : 0)) / 1000;
  let sound = LS.get('bc:sound') !== '0';
  let wl = null;

  /* ----- 뼈대 ----- */
  const deckBox = h('section', { class: 'deck', 'aria-label': '질문 덱' });
  const timerBox = h('section', { class: 'card timer', 'aria-label': '진행 타이머' });
  const pickBox = h('section', { class: 'card picker', 'aria-label': '발언자 뽑기' });
  const hostBtn = h('button', { class: 'toggle', type: 'button', 'aria-pressed': String(S.host), onclick: () => { S.host = !S.host; LS.set('bc:host', S.host ? '1' : '0'); hostBtn.setAttribute('aria-pressed', String(S.host)); paintDeck(); if (S.host) toast('진행자 모드예요. 덱을 고르고 나눈 질문을 표시할 수 있어요.'); } },
    h('i'), '진행자 모드');
  root.append(h('div', { class: 'wrap live' },
    h('div', { class: 'live-bar' },
      h('div', null,
        h('p', { class: 'eyebrow', text: S.info.total > 1 ? `Live · Meeting ${m.no}` : 'Live' }),
        h('h2', { text: S.info.today ? '오늘의 토론' : '토론 진행' }),
        h('p', { class: 'sub', text: [whenText(m), m.range || `${lab(S.info.upTo)}까지`, m.place].filter(Boolean).join(' · ') })),
      h('div', { class: 'row' }, hostBtn,
        h('button', { class: 'btn', type: 'button', onclick: () => setPres(true) }, ic('full'), '발표 화면'))),
    h('div', { class: 'live-grid' }, deckBox, h('aside', { class: 'live-side' }, timerBox, pickBox)),
    h('p', { class: 'keys' }, kbd('←'), kbd('→'), ' 질문 넘기기 ', kbd('Space'), ' 타이머 ', kbd('N'), ' 다음 단계 ', kbd('D'), ' 나눔 표시 ', kbd('F'), ' 발표 화면')));
  function kbd(t) { return h('kbd', { text: t }); }

  /* ----- 덱 ----- */
  function deckItems() {
    const d = getDeck();
    const qs = d.ids.map(findQuestion).filter(Boolean);
    return { ...d, qs };
  }
  function go(n) {
    const { qs } = deckItems();
    if (!qs.length) return;
    const next = Math.max(0, Math.min(qs.length - 1, n));
    dir = next >= di ? 1 : -1;
    di = next;
    sessionStorage.setItem(`bc:${S.id}:di`, String(di));
    paintDeck(true);
  }
  function toggleDone() {
    if (!S.host) { toast('진행자 모드에서 표시할 수 있어요.'); return; }
    const d = deckItems();
    const q = d.qs[di];
    if (!q) return;
    const done = d.done.includes(q.id) ? d.done.filter((x) => x !== q.id) : [...d.done, q.id];
    saveDeck(d.qs.map((x) => x.id), done);
  }

  function paintDeck(animate) {
    const d = deckItems();
    if (di >= d.qs.length) di = Math.max(0, d.qs.length - 1);
    const q = d.qs[di];
    const srcText = d.src === 'shared' ? '진행자가 고른 덱' : d.src === 'local' ? (S.Q.v >= 2 || !API ? '이 기기에 저장된 덱' : '이 기기에만 저장된 덱 (서버를 새 버전으로 배포하면 공유돼요)') : '공감순으로 자동 구성한 덱';
    const chip = h('div', { class: 'pres-chip' }, h('b', { class: 'pc-time' }), h('small', { class: 'pc-stage' }),
      h('button', { class: 'ibtn sm', type: 'button', 'aria-label': '타이머 시작·멈춤', onclick: toggleRun }, ic(T.run ? 'pause' : 'play')),
      h('button', { class: 'ibtn sm', type: 'button', 'aria-label': '발표 화면 닫기', onclick: () => setPres(false) }, ic('close')));
    if (!q) {
      deckBox.replaceChildren(chip, h('div', { class: 'dcard empty' },
        h('p', { class: 'dtext', text: '아직 덱에 질문이 없어요' }),
        h('p', { class: 'mute', text: S.host ? '질문을 골라 오늘의 덱을 만들어 보세요.' : '진행자가 질문을 고르면 여기에 나타나요.' }),
        S.host ? h('button', { class: 'btn', type: 'button', onclick: openBuilder }, ic('list'), '질문 고르기') : null));
      paintClock();
      return;
    }
    const isDone = d.done.includes(q.id);
    const ref = refInfo(q.ref);
    const card = h('article', { class: 'dcard' + (isDone ? ' done' : '') + (animate && !reduced() ? (dir > 0 ? ' in-next' : ' in-prev') : '') },
      h('span', { class: 'qmark', 'aria-hidden': 'true', text: '“' }),
      h('p', { class: 'dpart' }, h('b', { text: partTitle(q.part) }), h('span', { text: `${di + 1} / ${d.qs.length}` }), isDone ? h('span', { class: 'badge fill', text: '나눈 질문' }) : null),
      h('p', { class: 'dtext' + (q.question.length > 90 ? ' long' : ''), text: q.question }),
      h('p', { class: 'dmeta' },
        h('span', { text: q.sample ? '예시 질문' : q.name }),
        q.sample ? null : h('span', { class: 'likes' }, ic('heart'), String(q.likes)),
        ref ? h('span', { class: 'refchip on' }, ic(ref.icon), ref.label) : null));
    deckBox.replaceChildren(chip, card,
      h('div', { class: 'dctl' },
        h('button', { class: 'ibtn lg', type: 'button', 'aria-label': '이전 질문', disabled: di === 0, onclick: () => go(di - 1) }, ic('back')),
        h('div', { class: 'dots', role: 'tablist', 'aria-label': '덱 질문' }, d.qs.map((x, i) => h('button', {
          type: 'button', class: (i === di ? 'on' : '') + (d.done.includes(x.id) ? ' done' : ''), 'aria-label': `${i + 1}번 질문`, onclick: () => go(i),
        }))),
        h('button', { class: 'ibtn lg', type: 'button', 'aria-label': '다음 질문', disabled: di >= d.qs.length - 1, onclick: () => go(di + 1) }, ic('next'))),
      h('div', { class: 'dfoot' },
        h('small', { class: 'mute', text: `${srcText} · 나눈 질문 ${d.done.length}/${d.qs.length}` }),
        S.host ? h('div', { class: 'row' },
          h('button', { class: 'btn ghost', type: 'button', onclick: openBuilder }, ic('list'), '질문 고르기'),
          h('button', { class: 'btn' + (isDone ? ' ghost' : ''), type: 'button', onclick: toggleDone }, ic('check'), isDone ? '나눔 표시 취소' : '나눴어요')) : null));
    paintClock();
  }

  /* ----- 덱 고르기 (진행자) ----- */
  function openBuilder() {
    const d = deckItems();
    let ids = d.qs.map((q) => q.id);
    const done = d.done;
    const picked = h('ol', { class: 'bl picked' });
    const pool = h('div', { class: 'bl pool' });
    const count = h('b');
    const order = storyOrder;
    function paint() {
      count.textContent = `${ids.length}개`;
      picked.replaceChildren(...ids.map((id, i) => {
        const q = findQuestion(id);
        if (!q) return null;
        return h('li', null,
          h('div', { class: 'grow' }, h('small', { text: `${partTitle(q.part)} · ${q.sample ? '예시' : q.name}${q.sample ? '' : ` · ♥ ${q.likes}`}` }), h('p', { text: q.question })),
          h('div', { class: 'row' },
            h('button', { class: 'ibtn sm', type: 'button', 'aria-label': '위로', disabled: i === 0, onclick: () => { [ids[i - 1], ids[i]] = [ids[i], ids[i - 1]]; paint(); } }, ic('up')),
            h('button', { class: 'ibtn sm', type: 'button', 'aria-label': '아래로', disabled: i === ids.length - 1, onclick: () => { [ids[i + 1], ids[i]] = [ids[i], ids[i + 1]]; paint(); } }, ic('down')),
            h('button', { class: 'ibtn sm', type: 'button', 'aria-label': '덱에서 빼기', onclick: () => { ids = ids.filter((x) => x !== id); paint(); } }, ic('close'))));
      }));
      if (!ids.length) picked.append(h('li', { class: 'none', text: '아래 목록에서 + 를 눌러 담아 주세요.' }));
      const rest = allQuestions(true).filter((q) => inScope(q) && !ids.includes(q.id))
        .sort((a, b) => (a.sample ? 1 : 0) - (b.sample ? 1 : 0) || order(a) - order(b) || b.likes - a.likes);
      pool.replaceChildren(...rest.map((q) => h('button', { type: 'button', class: 'padd' + (q.sample ? ' sample' : ''), onclick: () => { ids = insertByStory(ids, q.id); paint(); } },
        ic('plus'), h('div', { class: 'grow' }, h('small', { text: `${partTitle(q.part)} · ${q.sample ? '예시' : q.name}${q.sample ? '' : ` · ♥ ${q.likes}`}` }), h('p', { text: q.question })))));
      if (!rest.length) pool.append(h('p', { class: 'mute', text: '담을 수 있는 질문을 모두 담았어요.' }));
    }
    const s = openSheet({
      title: '오늘의 질문 덱', wide: true,
      body: h('div', { class: 'builder' },
        h('div', { class: 'row between' }, h('h4', null, '덱에 담은 질문 ', count),
          h('div', { class: 'row' },
            h('button', { class: 'lnk', type: 'button', onclick: () => { ids = autoDeck(); paint(); } }, ic('shuffle'), '자동으로 채우기'),
            h('button', { class: 'lnk', type: 'button', onclick: () => { ids = sortByStory(ids); paint(); toast('이야기 순서로 정렬했어요.'); } }, ic('list'), '이야기 순서로'),
            h('button', { class: 'lnk', type: 'button', onclick: () => { ids = []; paint(); } }, ic('trash'), '비우기'))),
        picked,
        h('h4', { text: '담을 수 있는 질문' }), pool,
        h('div', { class: 'row end sticky-b' },
          h('button', { class: 'btn ghost', type: 'button', onclick: () => s.close() }, '취소'),
          h('button', { class: 'btn', type: 'button', onclick: async () => {
            s.close();
            di = 0;
            const where = await saveDeck(ids, done);
            toast(where === 'shared' ? '덱을 저장하고 모임원과 공유했어요.' : '덱을 이 기기에 저장했어요.');
          } }, '덱 저장'))),
    });
    paint();
  }

  /* ----- 타이머 ----- */
  function buildTimer() {
    const C = 2 * Math.PI * 54;
    timerBox.replaceChildren(
      h('div', { class: 'row between' },
        h('h3', null, ic('timer'), '진행 타이머'),
        h('button', { class: 'ibtn sm', type: 'button', id: 't-sound', 'aria-label': '종료 알림음', 'aria-pressed': String(sound), onclick: () => { sound = !sound; LS.set('bc:sound', sound ? '1' : '0'); buildTimer(); } }, ic(sound ? 'sound' : 'mute'))),
      h('div', { class: 'clock' },
        h('div', { html: `<svg viewBox="0 0 120 120"><circle class="rt" cx="60" cy="60" r="54"/><circle class="rf" id="t-ring" cx="60" cy="60" r="54" stroke-dasharray="${C}" stroke-dashoffset="0"/></svg>` }),
        h('div', { class: 'clock-in' }, h('b', { id: 't-time' }), h('span', { id: 't-stage' }))),
      h('div', { class: 'row center' },
        h('button', { class: 'ibtn', type: 'button', 'aria-label': '이 단계 처음부터', onclick: () => { T.base = 0; T.t0 = Date.now(); T.rang = false; saveT(); paintClock(); } }, ic('reset')),
        h('button', { class: 'ibtn play', type: 'button', id: 't-run', 'aria-label': '시작·멈춤', onclick: toggleRun }),
        h('button', { class: 'ibtn', type: 'button', 'aria-label': '다음 단계', onclick: nextStage }, ic('skip'))),
      h('ol', { class: 'stages' }, stages.map((s, i) => h('li', { class: i === T.i ? 'on' : i < T.i ? 'past' : '' },
        h('button', { class: 'stg', type: 'button', onclick: () => { T.i = i; T.base = 0; T.t0 = Date.now(); T.rang = false; saveT(); buildTimer(); } },
          h('b', { text: s[0] }), h('small', { text: s[1] })),
        h('div', { class: 'stepper' },
          h('button', { type: 'button', 'aria-label': `${s[0]} 5분 줄이기`, onclick: () => setMin(i, mins[i] - 5) }, ic('minus')),
          h('span', { text: `${mins[i]}분` }),
          h('button', { type: 'button', 'aria-label': `${s[0]} 5분 늘리기`, onclick: () => setMin(i, mins[i] + 5) }, ic('plus')))))),
      h('p', { class: 'mute total', text: `모두 ${mins.reduce((a, b) => a + b, 0)}분` }));
    paintClock();
  }
  function setMin(i, v) {
    mins[i] = Math.max(1, Math.min(180, mins[i] === 1 && v > 1 ? 5 : v));
    LS.setJ(`bc:${S.id}:mins120`, mins);
    T.rang = false;
    buildTimer();
  }
  function toggleRun() {
    if (T.run) { T.base += Date.now() - T.t0; T.run = false; } else { T.t0 = Date.now(); T.run = true; }
    saveT(); paintClock(); wake();
  }
  function nextStage() {
    if (T.i >= stages.length - 1) { toast('마지막 단계예요.'); return; }
    T.i++; T.base = 0; T.t0 = Date.now(); T.rang = false;
    saveT(); buildTimer();
  }
  function paintClock() {
    const total = mins[T.i] * 60;
    const left = total - elapsed();
    const over = left < 0;
    const time = (over ? '+' : '') + fmt(left);
    const tEl = $('#t-time', timerBox);
    if (tEl) {
      tEl.textContent = time;
      $('#t-stage', timerBox).textContent = `${T.i + 1}. ${stages[T.i][0]}`;
      const C = 2 * Math.PI * 54;
      $('#t-ring', timerBox).setAttribute('stroke-dashoffset', String(C * (over ? 0 : 1 - Math.max(0, left) / total)));
      timerBox.classList.toggle('over', over);
      timerBox.classList.toggle('run', T.run);
      $('#t-run', timerBox).replaceChildren(ic(T.run ? 'pause' : 'play'));
    }
    const pc = $('.pres-chip', deckBox);
    if (pc) {
      $('.pc-time', pc).textContent = time;
      $('.pc-stage', pc).textContent = stages[T.i][0];
      pc.classList.toggle('over', over);
      $('button', pc).replaceChildren(ic(T.run ? 'pause' : 'play'));
    }
    if (over && T.run && !T.rang) { T.rang = true; saveT(); chime(); toast(`'${stages[T.i][0]}' 시간이 다 됐어요.`); }
  }
  function chime() {
    if (navigator.vibrate) navigator.vibrate([120, 80, 120]);
    if (!sound) return;
    try {
      const AC = window.AudioContext || window.webkitAudioContext;
      const ac = new AC();
      [[660, 0], [880, 0.22]].forEach(([f, t]) => {
        const o = ac.createOscillator(), g = ac.createGain();
        o.type = 'sine'; o.frequency.value = f;
        g.gain.setValueAtTime(0.0001, ac.currentTime + t);
        g.gain.exponentialRampToValueAtTime(0.18, ac.currentTime + t + 0.03);
        g.gain.exponentialRampToValueAtTime(0.0001, ac.currentTime + t + 0.6);
        o.connect(g).connect(ac.destination);
        o.start(ac.currentTime + t); o.stop(ac.currentTime + t + 0.65);
      });
      setTimeout(() => ac.close(), 1500);
    } catch (e) { /* 소리 없이 진행 */ }
  }
  async function wake() {
    try {
      if ((T.run || document.body.classList.contains('pres')) && 'wakeLock' in navigator && document.visibilityState === 'visible') {
        if (!wl) { wl = await navigator.wakeLock.request('screen'); wl.addEventListener('release', () => { wl = null; }); }
      } else if (wl) { await wl.release(); wl = null; }
    } catch (e) { wl = null; }
  }

  /* ----- 발언자 뽑기 ----- */
  function buildPicker() {
    const names = h('textarea', { class: 'in', rows: 2, placeholder: '참석자 이름을 쉼표로 나눠 적어 주세요', 'aria-label': '참석자' });
    names.value = LS.get('bc:attendees', '');
    const out = h('div', { class: 'pick-out', 'aria-live': 'polite' });
    const said = new Set();
    let rolling = false;
    const list = () => names.value.split(/[,\n]+/).map((s) => s.trim()).filter(Boolean);
    names.addEventListener('input', () => LS.set('bc:attendees', names.value));
    function pickOne() {
      if (rolling) return;
      const all = list();
      if (!all.length) { toast('참석자 이름을 먼저 적어 주세요.'); names.focus(); return; }
      let left = all.filter((n) => !said.has(n));
      if (!left.length) { said.clear(); left = all; toast('한 바퀴 돌았어요. 처음부터 다시 뽑아요.'); }
      const win = left[Math.floor(Math.random() * left.length)];
      const big = h('b', { class: 'pick-name' });
      out.replaceChildren(big, h('small', { class: 'mute', text: `남은 사람 ${left.length - 1}명` }));
      if (reduced() || left.length === 1) { big.textContent = win; big.classList.add('hit'); said.add(win); return; }
      rolling = true;
      let n = 0;
      const spin = setInterval(() => {
        big.textContent = left[n++ % left.length];
        if (n > 12) { clearInterval(spin); big.textContent = win; big.classList.add('hit'); said.add(win); rolling = false; }
      }, 80);
      onCleanup(() => clearInterval(spin));
    }
    function shuffle() {
      const all = list();
      if (!all.length) { toast('참석자 이름을 먼저 적어 주세요.'); names.focus(); return; }
      for (let i = all.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [all[i], all[j]] = [all[j], all[i]]; }
      out.replaceChildren(h('ol', { class: 'order' }, all.map((n) => h('li', { text: n }))));
    }
    pickBox.replaceChildren(
      h('h3', null, ic('dice'), '발언자 뽑기'),
      names,
      h('div', { class: 'row' },
        h('button', { class: 'btn', type: 'button', onclick: pickOne }, ic('dice'), '한 명 뽑기'),
        h('button', { class: 'btn ghost', type: 'button', onclick: shuffle }, ic('shuffle'), '순서 정하기')),
      out);
  }

  /* ----- 발표 화면 ----- */
  function setPres(onNow) {
    document.body.classList.toggle('pres', onNow);
    try {
      if (onNow && document.documentElement.requestFullscreen) document.documentElement.requestFullscreen().catch(() => {});
      else if (!onNow && document.fullscreenElement) document.exitFullscreen().catch(() => {});
    } catch (e) { /* 전체 화면 없이 진행 */ }
    wake();
    window.scrollTo(0, 0);
  }
  const onFs = () => { if (!document.fullscreenElement && document.body.classList.contains('pres') && document.documentElement.requestFullscreen) setPres(false); };
  document.addEventListener('fullscreenchange', onFs);

  const onKey = (e) => {
    if (e.ctrlKey || e.metaKey || e.altKey || $('dialog[open]')) return;
    const tag = (e.target.tagName || '').toLowerCase();
    if (tag === 'input' || tag === 'textarea' || tag === 'select') return;
    const k = e.key.toLowerCase();
    if (e.key === 'ArrowRight') go(di + 1);
    else if (e.key === 'ArrowLeft') go(di - 1);
    else if (e.key === ' ') { if (tag === 'button' || tag === 'a') return; e.preventDefault(); toggleRun(); }
    else if (k === 'n') nextStage();
    else if (k === 'd') toggleDone();
    else if (k === 'f') setPres(!document.body.classList.contains('pres'));
    else if (e.key === 'Escape') setPres(false);
  };
  document.addEventListener('keydown', onKey);
  const onVis = () => wake();
  document.addEventListener('visibilitychange', onVis);
  const tick = setInterval(paintClock, 250);

  onCleanup(() => {
    clearInterval(tick);
    document.removeEventListener('keydown', onKey);
    document.removeEventListener('visibilitychange', onVis);
    document.removeEventListener('fullscreenchange', onFs);
    document.body.classList.remove('pres');
    if (document.fullscreenElement) document.exitFullscreen().catch(() => {});
    if (wl) { wl.release().catch(() => {}); wl = null; }
  });

  on('questions', () => paintDeck());
  on('deck', () => paintDeck());
  buildTimer();
  buildPicker();
  paintDeck();
  wake();
  void $$;
}
