/* 인물관계도: 진도만큼 열리는 지도, 인물 초점, 확대·이동, 인물 설명 */
import { $, $$, h, LS, ic, WIDE, openSheet } from './util.js';
import { st, on, emit } from './state.js';
import { lab, noteOf, setNote } from './book.js';
import { openWrite } from './questions.js';
import { openMemo } from './prep.js';

const SVG = 'http://www.w3.org/2000/svg';
const sv = (tag, attrs) => { const e = document.createElementNS(SVG, tag); for (const [k, v] of Object.entries(attrs)) e.setAttribute(k, v); return e; };
const isFresh = (at) => { const f = st.S.fresh; return !!f && at > f[0] && at <= f[1]; };

export function peopleSection() {
  const S = st.S, B = S.B;
  const people = B.people || [];
  const onMap = people.filter((p) => p.x !== undefined && p.y !== undefined);
  const extras = people.filter((p) => p.x === undefined || p.y === undefined);
  const hasMap = onMap.length > 0;
  let view = hasMap && LS.get('bc:view') !== 'cards' ? 'map' : 'cards';
  let zoom = { s: 1, x: 0, y: 0 };
  let sheet = null;

  const main = h('div', { class: 'pmain' });
  const detail = h('aside', { class: 'pdetail', id: 'pdetail', 'aria-live': 'polite' });
  const toggle = hasMap ? h('div', { class: 'switch', role: 'group', 'aria-label': '보기 방식' },
    h('button', { type: 'button', 'data-v': 'map', onclick: () => setView('map') }, ic('map'), '관계도'),
    h('button', { type: 'button', 'data-v': 'cards', onclick: () => setView('cards') }, ic('list'), '목록')) : null;

  const sec = h('section', { class: 'sec', id: 's-people' },
    h('div', { class: 'sech' },
      h('div', null,
        h('p', { class: 'eyebrow', text: 'Characters' }),
        h('h2', { text: hasMap ? '인물관계도' : '등장인물' })),
      toggle),
    h('p', { class: 'sub', text: '인물을 누르면 연결된 관계만 밝아져요. 아직 읽지 않은 부분의 이야기는 잠겨 있어요.' }),
    h('div', { class: 'pgrid' }, main, detail));

  function setView(v) { view = v; LS.set('bc:view', v); build(); }

  /* ----- 그리기 ----- */
  function build() {
    if (toggle) $$('button', toggle).forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.v === view)));
    main.replaceChildren(view === 'map' ? buildMap() : buildCards());
    paint();
  }

  function nodeBtn(p, positioned) {
    return h('button', {
      type: 'button', class: `node ${p.group || 'g3'}`, 'data-id': p.id,
      style: positioned ? `left:${p.x}%;top:${p.y}%` : null,
      onclick: (e) => { e.stopPropagation(); select(p.id); },
    }, h('b', { text: p.name }), h('small'));
  }

  function buildMap() {
    const stage = h('div', { class: 'map-stage' });
    const svg = sv('svg', { viewBox: '0 0 100 100', preserveAspectRatio: 'none', class: 'edges', 'aria-hidden': 'true' });
    for (const e of B.edges || []) {
      const a = S.byId.get(e.a), b = S.byId.get(e.b);
      if (!a || !b || a.x === undefined || b.x === undefined) continue;
      const line = sv('line', { x1: a.x, y1: a.y, x2: b.x, y2: b.y, class: `e ${e.style || 'normal'}`, 'data-a': e.a, 'data-b': e.b, 'data-at': e.at || 1, pathLength: 1 });
      svg.append(line);
    }
    stage.append(svg, h('div', { class: 'elabels' }), ...onMap.map((p) => nodeBtn(p, true)));
    const view = h('div', { class: 'map-view', onclick: () => select(null) }, stage);
    enablePan(view, stage);
    const tools = h('div', { class: 'map-tools' },
      h('button', { class: 'ibtn sm', type: 'button', 'aria-label': '확대', onclick: () => setZoom(zoom.s + 0.35) }, ic('plus')),
      h('button', { class: 'ibtn sm', type: 'button', 'aria-label': '축소', onclick: () => setZoom(zoom.s - 0.35) }, ic('minus')),
      h('button', { class: 'ibtn sm', type: 'button', 'aria-label': '처음 크기로', onclick: () => { zoom = { s: 1, x: 0, y: 0 }; applyZoom(); } }, ic('reset')));
    const legend = h('div', { class: 'legend' },
      Object.entries(B.groups || {}).map(([k, v]) => h('span', { class: `lg ${k}` }, h('i'), v)),
      B.legend && B.legend.strong ? h('span', { class: 'lg ln strong' }, h('i'), B.legend.strong) : null,
      B.legend && B.legend.conflict ? h('span', { class: 'lg ln conflict' }, h('i'), B.legend.conflict) : null);
    return h('div', { class: 'map' },
      h('div', { class: 'map-frame' }, view, tools),
      legend,
      extras.length ? h('div', { class: 'extras' }, h('b', { text: '그 밖의 인물' }),
        h('div', { class: 'chips' }, extras.map((p) => h('button', { type: 'button', class: `chip node-chip ${p.group || 'g3'}`, 'data-id': p.id, onclick: () => select(p.id) }, p.name)))) : null);
  }

  function buildCards() {
    const groups = Object.entries(B.groups || { g3: '등장인물' });
    return h('div', { class: 'pcards' }, groups.map(([k, name]) => {
      const list = people.filter((p) => (p.group || 'g3') === k);
      if (!list.length) return null;
      return h('div', { class: 'pgroup' }, h('h3', { class: `gname ${k}` }, h('i'), name),
        h('div', { class: 'pgroup-g' }, list.map((p) => nodeBtn(p, false))));
    }));
  }

  /* ----- 상태 반영 ----- */
  function linked(id) {
    const set = new Set([id]);
    for (const e of B.edges || []) {
      if ((e.at || 1) > S.L) continue;
      if (e.a === id) set.add(e.b);
      if (e.b === id) set.add(e.a);
    }
    const p = S.byId.get(id);
    for (const r of (p && p.relations) || []) if ((r.at || 1) <= S.L) set.add(r.id);
    return set;
  }
  function relLabel(a, b) {
    const pick = (x, y) => ((S.byId.get(x) || {}).relations || []).find((r) => r.id === y && (r.at || 1) <= S.L);
    const r = pick(a, b) || pick(b, a);
    return r ? r.label : '';
  }

  function paint() {
    const near = S.sel ? linked(S.sel) : null;
    $$('.node, .node-chip', sec).forEach((n) => {
      const p = S.byId.get(n.dataset.id);
      const locked = (p.appear || 1) > S.L;
      n.classList.toggle('locked', locked);
      n.classList.toggle('fresh', isFresh(p.appear || 1));
      n.classList.toggle('sel', S.sel === p.id);
      n.classList.toggle('dim', !!near && !near.has(p.id));
      n.classList.toggle('starred', !!noteOf('p:' + p.id).star);
      const sm = $('small', n);
      if (sm) sm.textContent = locked ? `${lab(p.appear)}부터 등장` : (p.short || '');
    });
    const labels = $('.elabels', sec);
    if (labels) labels.replaceChildren();
    $$('line.e', sec).forEach((l) => {
      const at = +l.dataset.at, a = l.dataset.a, b = l.dataset.b;
      const hidden = at > S.L;
      const touch = S.sel && (a === S.sel || b === S.sel);
      l.classList.toggle('off', hidden);
      l.classList.toggle('fresh', !hidden && isFresh(at));
      l.classList.toggle('on', !hidden && !!touch);
      l.classList.toggle('dim', !hidden && !!S.sel && !touch);
      if (!hidden && touch && labels) {
        const text = relLabel(S.sel, a === S.sel ? b : a);
        if (text) {
          labels.append(h('span', {
            class: 'elabel', text,
            style: `left:${(+l.getAttribute('x1') + +l.getAttribute('x2')) / 2}%;top:${(+l.getAttribute('y1') + +l.getAttribute('y2')) / 2}%`,
          }));
        }
      }
    });
    paintDetail();
  }

  function select(id) {
    if (S.sel === id) id = null;
    S.sel = id;
    paint();
    if (id && !WIDE()) {
      if (sheet) sheet.close();
      const s = openSheet({ title: '인물', body: personDetail(S.byId.get(id)), onClose: () => { if (sheet === s) { sheet = null; if (S.sel === id) { S.sel = null; paint(); } } } });
      sheet = s;
    }
  }

  function paintDetail() {
    const p = S.sel && S.byId.get(S.sel);
    if (!p) {
      detail.replaceChildren(h('div', { class: 'pd-empty' },
        ic('people'), h('b', { text: '인물을 골라 보세요' }),
        h('p', { text: `지금은 ${lab(S.L)}까지의 이야기만 보여요. 진도를 올리면 새 인물과 뒷이야기가 열려요.` })));
      return;
    }
    detail.replaceChildren(personDetail(p));
    if (sheet) $('.sheet-b', sheet.el).replaceChildren(personDetail(p));
  }

  function personDetail(p) {
    const locked = (p.appear || 1) > S.L;
    const ref = 'p:' + p.id;
    const note = noteOf(ref);
    const head = h('header', { class: 'pd-h' },
      h('span', { class: `gtag ${p.group || 'g3'}`, text: (B.groups || {})[p.group] || '인물' }),
      h('h3', { text: p.name }),
      p.full && !locked ? h('p', { class: 'full', text: p.full }) : null,
      h('button', {
        class: 'ibtn star', type: 'button', 'aria-pressed': String(!!note.star), 'aria-label': '책갈피',
        onclick: () => setNote(ref, { star: !noteOf(ref).star }),
      }, ic('star')));
    if (locked) {
      return h('div', { class: `pd ${p.group || 'g3'}` }, head,
        h('div', { class: 'lockbox' }, ic('lock'), `${lab(p.appear)}부터 본격적으로 등장해요. 거기까지 읽으면 설명이 열려요.`));
    }
    const revs = p.reveals || [];
    const open = revs.filter((r) => r.at <= S.L);
    const rels = (p.relations || []).filter((r) => (r.at || 1) <= S.L && S.byId.has(r.id));
    const scenes = (B.scenes || []).filter((s) => s.at <= S.L && (s.people || []).includes(p.id));
    return h('div', { class: `pd ${p.group || 'g3'}` }, head,
      h('p', { class: 'desc', text: p.desc || '' }),
      revs.length ? h('div', { class: 'reveals' },
        h('h4', { text: '읽을수록 열리는 이야기' }),
        h('ol', null, open.map((r) => h('li', { class: isFresh(r.at) ? 'fresh' : '' }, h('span', { class: 'at', text: lab(r.at) }), h('span', { text: r.text })))),
        revs.length > open.length ? h('div', { class: 'lockbox sm' }, ic('lock'), `뒤 진도에 이야기 ${revs.length - open.length}개가 더 있어요.`) : null) : null,
      rels.length ? h('div', { class: 'rels' }, h('h4', { text: '관계' }),
        h('div', { class: 'chips' }, rels.map((r) => h('button', { type: 'button', class: 'chip', onclick: () => select(r.id) },
          h('small', { text: r.label }), S.byId.get(r.id).name)))) : null,
      scenes.length ? h('div', { class: 'rels' }, h('h4', { text: `나오는 장면 ${scenes.length}` }),
        h('div', { class: 'chips' }, scenes.map((s) => h('button', { type: 'button', class: 'chip' + (s.key ? ' key' : ''), onclick: () => { if (sheet) sheet.close(); emit('goref', 's:' + s.title); } }, s.title)))) : null,
      note.memo ? h('p', { class: 'memo', text: note.memo }) : null,
      h('div', { class: 'row pd-a' },
        h('button', { class: 'btn ghost', type: 'button', onclick: () => openMemo(ref) }, ic('note'), note.memo ? '메모 고치기' : '메모'),
        h('button', { class: 'btn ghost', type: 'button', onclick: () => { if (sheet) sheet.close(); openWrite({ ref }); } }, ic('pen'), '이 인물로 질문 쓰기')));
  }

  /* ----- 확대·이동 ----- */
  function setZoom(s) {
    zoom.s = Math.max(1, Math.min(2.4, s));
    if (zoom.s === 1) { zoom.x = 0; zoom.y = 0; }
    applyZoom();
  }
  function applyZoom() {
    const stage = $('.map-stage', sec), view = $('.map-view', sec);
    if (!stage) return;
    const mx = (view.clientWidth * (zoom.s - 1)) / 2, my = (view.clientHeight * (zoom.s - 1)) / 2;
    zoom.x = Math.max(-mx, Math.min(mx, zoom.x));
    zoom.y = Math.max(-my, Math.min(my, zoom.y));
    stage.style.transform = `translate(${zoom.x}px,${zoom.y}px) scale(${zoom.s})`;
    view.classList.toggle('zoomed', zoom.s > 1);
  }
  function enablePan(view, stage) {
    let start = null, moved = false;
    view.addEventListener('pointerdown', (e) => {
      if (zoom.s <= 1 || e.button) return;
      start = { x: e.clientX - zoom.x, y: e.clientY - zoom.y, cx: e.clientX, cy: e.clientY };
      moved = false;
    });
    view.addEventListener('pointermove', (e) => {
      if (!start) return;
      if (!moved && Math.hypot(e.clientX - start.cx, e.clientY - start.cy) < 6) return;
      if (!moved) { moved = true; view.setPointerCapture(e.pointerId); stage.classList.add('drag'); }
      zoom.x = e.clientX - start.x; zoom.y = e.clientY - start.y;
      applyZoom();
    });
    const end = () => { start = null; stage.classList.remove('drag'); };
    view.addEventListener('pointerup', end);
    view.addEventListener('pointercancel', end);
    // 끌어서 옮긴 직후의 클릭은 인물 선택으로 치지 않는다
    view.addEventListener('click', (e) => { if (moved) { e.stopPropagation(); e.preventDefault(); moved = false; } }, true);
  }

  on('level', paint);
  on('notes', paint);
  on('selperson', (id) => {
    if (!S.byId.has(id)) return;
    if (S.sel !== id) select(id);
  });
  build();
  return sec;
}
