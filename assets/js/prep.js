/* 준비 모드: 이번 모임 체크리스트, 인물, 장면, 길잡이, 질문, 내 노트 */
import { $, $$, h, ic, toast, openSheet, copyText, whenText, dday, bOnly, reduced, ago, LS } from './util.js';
import { st, on, emit, onCleanup } from './state.js';
import { lab, inMeet, refInfo, noteOf, setNote, setLevel, scrollToId, isFree, newFreeRef } from './book.js';
import { questionSection, openWrite } from './questions.js';
import { peopleSection } from './map.js';

const isFresh = (at) => { const f = st.S.fresh; return !!f && at > f[0] && at <= f[1]; };

export function renderPrep(root) {
  const S = st.S, B = S.B;
  const secs = [
    { id: 's-meet', label: '모임', icon: 'flag', el: meetSection() },
    (B.people || []).length ? { id: 's-people', label: '인물', icon: 'people', el: peopleSection() } : null,
    (B.chapters || []).length ? { id: 's-chapters', label: '요약', icon: 'list', el: chaptersSection() } : null,
    (B.concepts || []).length ? { id: 's-concepts', label: '개념', icon: 'link', el: conceptsSection() } : null,
    (B.scenes || []).length ? { id: 's-scenes', label: B.type === 'nonfiction' ? '대목' : '장면', icon: 'scene', el: scenesSection() } : null,
    (B.readingGuide || B.names) ? { id: 's-guide', label: '길잡이', icon: 'book', el: guideSection(), minor: true } : null,
    { id: 's-talk', label: '질문', icon: 'chat', el: questionSection() },
    { id: 's-notes', label: '노트', icon: 'star', el: notesSection() },
  ].filter(Boolean);

  const nav = h('nav', { class: 'secnav', 'aria-label': '구역 바로 가기' },
    secs.map((s) => h('button', { type: 'button', 'data-to': s.id, class: s.minor ? 'minor' : '', onclick: () => scrollToId(s.id) }, ic(s.icon), h('span', { text: s.label }))));
  root.append(h('div', { class: 'wrap prep' }, nav, h('div', { class: 'prep-main' }, secs.map((s) => s.el))));

  // 지금 보고 있는 구역 표시
  const io = new IntersectionObserver((ents) => {
    for (const e of ents) {
      if (!e.isIntersecting) continue;
      $$('button', nav).forEach((b) => b.classList.toggle('on', b.dataset.to === e.target.id));
    }
  }, { rootMargin: '-35% 0px -55% 0px' });
  secs.forEach((s) => io.observe(s.el));
  onCleanup(() => io.disconnect());

  on('goref', goRef);
  on('gotalk', () => scrollToId('s-talk'));
}

function goRef(ref) {
  const r = refInfo(ref);
  if (!r) return;
  if (r.kind === 'p') { scrollToId('s-people'); emit('selperson', r.key); }
  else if (r.kind === 's') { emit('showscene', r.key); }
  else if (r.kind === 'c') { openConcept(r.key); }
}

/* ---------- 이번 모임 ---------- */
function meetSection() {
  const S = st.S, { info, B } = S, m = info.m;
  const sec = h('section', { class: 'sec', id: 's-meet' });
  function paint() {
    if (info.past) {
      sec.replaceChildren(h('div', { class: 'meet done' },
        h('div', { class: 'meet-l' },
          h('p', { class: 'eyebrow', text: 'Finished' }),
          h('h2', { text: '이 책의 모임은 모두 끝났어요' }),
          h('p', { class: 'sub', text: '나눈 질문과 한줄평은 기록에서 다시 볼 수 있어요.' }),
          h('a', { class: 'btn', href: `#/book/${S.id}/log` }, ic('flag'), '기록 보기'))));
      return;
    }
    const mineQ = S.Q.items.some((q) => q.mine);
    const liked = S.Q.items.some((q) => q.liked);
    const starred = Object.entries(S.notes).some(([k, n]) => n.star || (n.memo && !isFree(k)));
    const items = [
      { ok: S.L >= info.upTo, text: `${lab(info.upTo)}까지 읽기`, hint: m.range || '', act: '다 읽었어요', fn: () => setLevel(info.upTo, true) },
      { ok: starred, text: B.type === 'nonfiction' ? '이야기하고 싶은 대목·개념에 책갈피' : '이야기하고 싶은 장면·인물에 책갈피', hint: '별을 누르거나 메모를 남겨요', act: B.type === 'nonfiction' ? '대목 보기' : '장면 보기', fn: () => scrollToId($('#s-scenes') ? 's-scenes' : 's-people') },
      { ok: mineQ, text: '토론 질문 1개 올리기', hint: '짧은 물음 하나면 충분해요', act: '질문 쓰기', fn: () => openWrite() },
      { ok: liked, text: '다른 사람 질문에 공감 누르기', hint: '공감 많은 질문부터 다뤄요', act: '질문 보기', fn: () => scrollToId('s-talk') },
    ];
    const n = items.filter((x) => x.ok).length;
    const C = 2 * Math.PI * 52;
    sec.replaceChildren(h('div', { class: 'meet' },
      h('div', { class: 'meet-l' },
        h('p', { class: 'eyebrow', text: info.total > 1 ? `Meeting ${m.no} of ${info.total}` : 'This meeting' }),
        h('h2', null, info.today ? '오늘, 모임 날이에요' : info.total > 1 ? `${m.no}회차 모임 준비` : '모임 준비'),
        h('dl', { class: 'facts' },
          h('div', null, h('dt', { text: '언제' }), h('dd', null, whenText(m), m.date ? h('span', { class: 'badge fill', text: dday(m.date, S.t) }) : null)),
          h('div', null, h('dt', { text: '범위' }), h('dd', { text: m.range || `${lab(info.upTo)}까지` })),
          m.place ? h('div', null, h('dt', { text: '어디서' }), h('dd', { text: m.place })) : null),
        info.today ? h('a', { class: 'btn', href: `#/book/${S.id}/live` }, ic('chat'), '토론 화면 열기') : null),
      h('div', { class: 'meet-r' },
        h('div', { class: 'ring' + (n === items.length ? ' full' : ''), role: 'img', 'aria-label': `준비 ${n}/${items.length}` },
          h('div', {
            html: `<svg viewBox="0 0 120 120"><circle class="rt" cx="60" cy="60" r="52"/><circle class="rf" cx="60" cy="60" r="52" stroke-dasharray="${C}" stroke-dashoffset="${C * (1 - n / items.length)}"/></svg>`,
          }),
          h('b', null, String(n), h('small', { text: `/ ${items.length}` })),
          h('span', { text: n === items.length ? '준비 끝!' : '준비 중' })),
        h('ul', { class: 'todo' }, items.map((it) => h('li', { class: it.ok ? 'ok' : '' },
          h('i', { class: 'ck' }, it.ok ? ic('check') : null),
          h('div', null, h('b', { text: it.text }), it.hint ? h('small', { text: it.hint }) : null),
          it.ok ? null : h('button', { class: 'lnk', type: 'button', onclick: it.fn }, it.act, ic('next'))))))));
  }
  on('level', paint); on('questions', paint); on('notes', paint);
  paint();
  return sec;
}

/* ---------- 장면 타임라인 ---------- */
function scenesSection() {
  const S = st.S, B = S.B;
  const all = B.scenes || [];
  let filter = 'all';
  const title = B.sceneTitle || (B.type === 'nonfiction' ? '핵심 대목' : '명장면 타임라인');
  const chips = h('div', { class: 'chips', role: 'group', 'aria-label': '장면 걸러 보기' });
  const rail = h('div', { class: 'rail', tabindex: '0', 'aria-label': title });
  const pos = h('small', { class: 'mute' });
  const step = (d) => rail.scrollBy({ left: d * Math.max(260, rail.clientWidth * 0.8), behavior: reduced() ? 'auto' : 'smooth' });
  const sec = h('section', { class: 'sec', id: 's-scenes' },
    h('div', { class: 'sech' },
      h('div', null, h('p', { class: 'eyebrow', text: 'Scenes' }), h('h2', { text: title })),
      h('div', { class: 'row' }, pos,
        h('button', { class: 'ibtn', type: 'button', 'aria-label': '앞 장면', onclick: () => step(-1) }, ic('back')),
        h('button', { class: 'ibtn', type: 'button', 'aria-label': '다음 장면', onclick: () => step(1) }, ic('next')))),
    h('p', { class: 'sub', text: B.sceneNote || '옆으로 넘기며 읽은 데까지의 장면을 되짚어 보세요.' }),
    chips, rail);

  function card(sc) {
    const ref = 's:' + sc.title;
    const note = noteOf(ref);
    return h('article', { class: 'scene' + (sc.key ? ' key' : '') + (isFresh(sc.at) ? ' fresh' : '') + (note.star ? ' starred' : ''), 'data-ref': ref },
      h('header', null,
        h('span', { class: 'where', text: sc.where || lab(sc.at) }),
        sc.key ? h('span', { class: 'keytag', text: '토론 추천' }) : null,
        h('button', { class: 'ibtn sm star', type: 'button', 'aria-pressed': String(!!note.star), 'aria-label': '책갈피', onclick: () => setNote(ref, { star: !noteOf(ref).star }) }, ic('star'))),
      h('h3', { text: sc.title }),
      h('p', { class: 'desc', text: sc.desc || '' }),
      (sc.people || []).length ? h('div', { class: 'who' }, sc.people.map((id) => {
        const p = S.byId.get(id);
        return p ? h('button', { type: 'button', class: `pchip ${p.group || 'g3'}`, onclick: () => emit('goref', 'p:' + id) }, p.name) : null;
      })) : null,
      note.memo ? h('p', { class: 'memo', text: note.memo }) : null,
      h('footer', null,
        h('button', { class: 'lnk', type: 'button', onclick: () => openMemo(ref) }, ic('note'), note.memo ? '메모 고치기' : '메모'),
        h('button', { class: 'lnk', type: 'button', onclick: () => openWrite({ ref }) }, ic('pen'), '질문 쓰기')));
  }

  function paint(scrollFresh) {
    const no = S.info.m.no;
    const fs = [
      { id: 'all', label: '전체' },
      { id: 'key', label: '토론 추천만' },
      S.info.past ? null : { id: 'meet', label: '이번 모임 범위' },
      { id: 'star', label: '책갈피' },
    ].filter(Boolean);
    chips.replaceChildren(...fs.map((f) => h('button', { type: 'button', class: 'chip', 'aria-pressed': String(filter === f.id), onclick: () => { filter = f.id; paint(); rail.scrollLeft = 0; } }, f.label)));
    const open = all.filter((s) => s.at <= S.L);
    const shown = open.filter((s) => (filter === 'key' ? s.key : filter === 'meet' ? inMeet(s.at, no) : filter === 'star' ? noteOf('s:' + s.title).star : true));
    const lockedN = all.length - open.length;
    rail.replaceChildren(
      ...shown.map(card),
      !shown.length ? h('div', { class: 'scene ghost' }, h('p', { text: filter === 'star' ? '별을 눌러 이야기하고 싶은 장면을 모아 보세요.' : '이 조건에 맞는 장면이 아직 없어요.' })) : null,
      lockedN ? h('div', { class: 'scene ghost' }, ic('lock'), h('b', { text: `장면 ${lockedN}개가 더 있어요` }), h('p', { text: '진도를 올리면 이어서 열려요.' })) : null);
    pos.textContent = `${shown.length} / ${all.length}`;
    if (scrollFresh) {
      const f = $('.scene.fresh', rail);
      if (f) rail.scrollLeft = Math.max(0, f.offsetLeft - 16);
    }
  }

  on('level', () => paint(true));
  on('notes', (ref) => { if (!ref || ref[0] === 's') { const x = rail.scrollLeft; paint(); rail.scrollLeft = x; } });
  on('showscene', (key) => {
    if (filter !== 'all') { filter = 'all'; paint(); }
    scrollToId('s-scenes');
    const el = $$('.scene', rail).find((c) => c.dataset.ref === 's:' + key);
    if (!el) return;
    rail.scrollLeft = Math.max(0, el.offsetLeft - 16);
    el.classList.remove('flash'); void el.offsetWidth; el.classList.add('flash');
  });
  paint();
  return sec;
}

/* ---------- 메모 ---------- */
export function openMemo(ref) {
  const r = refInfo(ref);
  const ta = h('textarea', { class: 'in', rows: 6, maxlength: 1000, placeholder: '떠오른 생각, 밑줄 친 문장, 모임에서 묻고 싶은 것…' });
  ta.value = noteOf(ref).memo || '';
  const save = () => { setNote(ref, { memo: ta.value.trim() }, 0); };
  const others = (st.S.Q.notes || []).filter((n) => n.ref === ref && !n.mine && n.memo);
  const s = openSheet({
    title: r ? `메모 · ${r.label}` : '메모',
    body: h('form', { class: 'write', onsubmit: (e) => { e.preventDefault(); save(); s.close(); toast(sharing() ? '메모를 모임원과 공유했어요.' : '메모를 이 기기에 저장했어요.'); } },
      ta,
      h('small', { class: 'mute', text: sharing() ? '메모는 이름과 함께 모임원 모두에게 공유돼요.' : '질문 서버가 새 버전이 아니라서 메모는 이 기기에만 저장돼요.' }),
      others.length ? h('div', { class: 'nshared' }, h('b', { text: `다른 모임원 메모 ${others.length}` }),
        others.map((n) => h('p', { class: 'memo' }, h('span', { class: 'nwho', text: n.name }), n.memo))) : null,
      h('div', { class: 'row end' },
        h('button', { class: 'btn ghost', type: 'button', onclick: () => { const text = ta.value.trim(); save(); s.close(); openWrite({ ref: isFree(ref) ? '' : ref, text: text.slice(0, 300) }); } }, ic('pen'), '질문 초안으로'),
        h('button', { class: 'btn', type: 'submit' }, '저장'))),
  });
  ta.focus();
}

/* ---------- 독서 노트 (모임원과 공유) ---------- */
const sharing = () => !!st.S && st.S.Q.v >= 3;

function notesSection() {
  const S = st.S;
  if (!S.nview) S.nview = 'all';
  const list = h('div', { class: 'notes' });
  const chips = h('div', { class: 'chips', role: 'group', 'aria-label': '노트 보기' });
  // 자유 메모(책 전체): 몇 개든 쓸 수 있고, '공유하기'를 누르면 곧바로 모임원 모두에게 보인다.
  // 내 메모의 '고치기'를 누르면 이 칸으로 불러와 고쳐서 다시 공유한다.
  const draftKey = `bc:${S.id}:freedraft`;
  let editing = null; // 고치는 중인 메모의 ref
  const free = h('textarea', { id: 'free-memo', class: 'in free', rows: 3, maxlength: 2000, placeholder: '책 전체에 대한 생각, 인상 깊은 문장, 궁금한 점을 자유롭게 남겨 모임원과 나눠요.' });
  free.value = LS.get(draftKey, '');
  const freeState = h('small', { class: 'mute', 'aria-live': 'polite' });
  const freeBtn = h('button', { class: 'btn', type: 'submit' }, ic('send'), '공유하기');
  const freeCancel = h('button', { class: 'btn ghost sm', type: 'button', onclick: () => { editing = null; free.value = LS.get(draftKey, ''); freeSync(); } }, '취소');
  const freeLabel = h('span');
  function freeSync() {
    const cur = free.value.trim();
    freeBtn.disabled = !cur || (editing && cur === (noteOf(editing).memo || ''));
    freeBtn.lastChild.textContent = editing ? '고쳐서 공유' : '공유하기';
    freeCancel.hidden = !editing;
    freeLabel.textContent = editing ? '자유 메모 고치기' : '자유 메모 · 책 전체에 대해';
    freeState.textContent = cur && sharing() ? '공유하기를 누르면 바로 모두에게 보여요.' : '';
  }
  free.addEventListener('input', () => { if (!editing) LS.set(draftKey, free.value); freeSync(); });
  function editFree(ref) {
    editing = ref; free.value = noteOf(ref).memo || ''; freeSync();
    free.focus(); free.scrollIntoView({ block: 'center', behavior: reduced() ? 'auto' : 'smooth' });
  }
  const freeBox = h('form', { class: 'freebox', onsubmit: (e) => {
    e.preventDefault();
    const v = free.value.trim(); if (!v) return;
    const ref = editing || newFreeRef();
    const wasEdit = !!editing;
    if (!wasEdit) LS.del(draftKey);
    editing = null; free.value = ''; freeSync();
    setNote(ref, { memo: v }, 0);
    if (sharing()) { S.nview = 'all'; paint(); }
    toast(!sharing() ? '자유 메모를 이 기기에 저장했어요.' : wasEdit ? '고친 메모를 공유했어요.' : '모임원 모두와 공유했어요.');
  } },
    h('label', { for: 'free-memo' }, freeLabel), free,
    h('div', { class: 'row free-act' }, freeState, freeCancel, freeBtn));
  freeSync();
  const sub = h('p', { class: 'sub' });
  const sec = h('section', { class: 'sec', id: 's-notes' },
    h('div', { class: 'sech' },
      h('div', null, h('p', { class: 'eyebrow', text: 'Reading notes' }), h('h2', { text: '독서 노트' })),
      h('button', { class: 'btn ghost', type: 'button', onclick: async () => { toast((await copyText(notesText())) ? '노트를 복사했어요.' : '복사하지 못했어요.'); } }, ic('copy'), '노트 복사')),
    sub, freeBox, chips, list);

  function paint() {
    const shared = sharing();
    const notes = S.Q.notes || [];
    const view = shared ? S.nview : 'mine';
    sub.textContent = shared
      ? '남긴 메모와 책갈피는 이름과 함께 바로 모임원 모두에게 공유돼요. 읽은 진도까지의 노트만 보여요.'
      : '책갈피와 메모가 여기 모여요. 질문 서버를 새 버전으로 배포하면 모임원과 공유돼요.';
    chips.hidden = !shared;
    chips.replaceChildren(
      h('button', { type: 'button', class: 'chip', 'aria-pressed': String(view === 'all'), onclick: () => { S.nview = 'all'; paint(); } }, `모두의 노트 ${notes.length || ''}`.trim()),
      h('button', { type: 'button', class: 'chip', 'aria-pressed': String(view === 'mine'), onclick: () => { S.nview = 'mine'; paint(); } }, '내 노트'));
    freeSync();
    list.replaceChildren(view === 'all' ? sharedRows(notes) : myRows());
  }

  // 모두의 노트: 대상(장면·인물·책 전체)별로 모아 보여 준다. 뒤 진도 내용은 가린다.
  function sharedRows(notes) {
    const groups = new Map();
    let locked = 0;
    for (const n of notes) {
      const r = refInfo(n.ref);
      if (!r) continue;
      if (r.at > S.L) { locked++; continue; }
      const g = isFree(n.ref) ? 'n:free' : n.ref; // 자유 메모는 '책 전체' 한 묶음으로
      if (!groups.has(g)) groups.set(g, { r, items: [] });
      groups.get(g).items.push(n);
    }
    const out = h('div', { class: 'notes-g' });
    if (!groups.size) {
      out.append(h('div', { class: 'emptybox' }, h('p', { text: '아직 공유된 노트가 없어요. 장면·인물 카드의 별과 메모 버튼으로 첫 노트를 남겨 보세요.' })));
    }
    [...groups.entries()].sort((a, b) => a[1].r.at - b[1].r.at).forEach(([ref, { r, items }]) => {
      items.sort((a, b) => String(b.updatedAt).localeCompare(String(a.updatedAt)));
      const stars = items.filter((n) => n.star).length;
      out.append(h('article', { class: 'nrow' },
        h('i', { class: 'nicon' }, ic(r.icon)),
        h('div', { class: 'grow' },
          h('button', { class: 'ntitle', type: 'button', disabled: isFree(ref), onclick: () => emit('goref', ref) }, r.label, r.sub ? h('small', { text: r.sub }) : null,
            stars ? h('span', { class: 'nstars' }, ic('star', 'on'), String(stars)) : null),
          items.filter((n) => n.memo).map((n) => h('div', { class: 'memo' + (n.mine ? ' me' : '') },
            h('span', { class: 'nwho', text: n.mine ? `${n.name} (나)` : n.name }), h('p', { text: n.memo }),
            n.updatedAt ? h('time', { text: ago(n.updatedAt) }) : null,
            n.mine ? h('div', { class: 'mact' },
              isFree(n.ref) ? h('button', { class: 'ibtn sm', type: 'button', 'aria-label': '내 메모 고치기', title: '고치기', onclick: () => editFree(n.ref) }, ic('pen')) : null,
              h('button', { class: 'ibtn sm', type: 'button', 'aria-label': '내 메모 지우기', title: '지우기', onclick: () => delMine(n.ref) }, ic('trash'))) : null))),
        isFree(ref) ? null : h('div', { class: 'row' },
          h('button', { class: 'ibtn sm', type: 'button', 'aria-label': '내 메모', onclick: () => openMemo(ref) }, ic('note')))));
    });
    if (locked) out.append(h('div', { class: 'lockbox' }, ic('lock'), `뒤 진도에 노트 ${locked}개가 더 있어요. 진도를 올리면 열려요.`));
    return out;
  }

  // 모두의 노트에서 내 메모 지우기: 화면에서 바로 빼고 서버에도 곧바로 반영한다.
  function delMine(ref) {
    if (!confirm('내 메모를 지울까요? 모임원 화면에서도 사라져요.')) return;
    if (editing === ref) { editing = null; free.value = LS.get(draftKey, ''); freeSync(); }
    S.Q.notes = (S.Q.notes || []).filter((x) => !(x.mine && x.ref === ref));
    setNote(ref, { memo: '' }, 0);
    paint();
    toast('메모를 지웠어요.');
  }

  function myRows() {
    const rows = Object.entries(S.notes).map(([k, n]) => ({ k, n, r: refInfo(k) })).filter((x) => x.r)
      .sort((a, b) => a.r.at - b.r.at);
    if (!rows.length) return h('div', { class: 'emptybox' }, h('p', { text: '아직 책갈피나 메모가 없어요. 장면·인물 카드의 별과 메모 버튼을 눌러 보세요.' }));
    return h('div', null, rows.map(({ k, n, r }) => {
      const hidden = r.at > S.L;
      return h('article', { class: 'nrow' },
        h('i', { class: 'nicon' }, ic(hidden ? 'lock' : r.icon)),
        h('div', { class: 'grow' },
          h('button', { class: 'ntitle', type: 'button', disabled: hidden || isFree(k), onclick: () => emit('goref', k) }, hidden ? '뒤 진도 내용' : r.label, !hidden && r.sub ? h('small', { text: r.sub }) : null, n.star ? ic('star', 'on') : null),
          n.memo ? h('p', { class: 'memo', text: n.memo }) : null),
        h('div', { class: 'row' },
          h('button', { class: 'ibtn sm', type: 'button', 'aria-label': '메모', onclick: () => (isFree(k) ? editFree(k) : openMemo(k)) }, ic('note')),
          h('button', { class: 'ibtn sm', type: 'button', 'aria-label': '질문 쓰기', onclick: () => openWrite({ ref: isFree(k) ? '' : k, text: (n.memo || '').slice(0, 300) }) }, ic('pen')),
          h('button', { class: 'ibtn sm', type: 'button', 'aria-label': '노트 지우기', onclick: () => setNote(k, { star: false, memo: '' }) }, ic('trash'))));
    }));
  }
  function notesText() {
    const out = [`《${S.B.title}》 독서 노트`, ''];
    for (const [k, n] of Object.entries(S.notes)) {
      if (isFree(k)) continue;
      const r = refInfo(k);
      if (!r) continue;
      out.push(`${n.star ? '★' : '·'} ${r.label}${r.sub ? ` (${r.sub})` : ''}`);
      if (n.memo) out.push(`  ${n.memo}`);
    }
    const fs = Object.entries(S.notes).filter(([k, n]) => isFree(k) && n.memo).sort((a, b) => a[0].localeCompare(b[0]));
    if (fs.length) out.push('', '[자유 메모]', ...fs.map(([, n]) => `· ${n.memo}`));
    return out.join('\n');
  }
  on('notes', () => { paint(); });
  on('shared-notes', paint);
  on('level', paint);
  paint();
  return sec;
}

/* ---------- 비소설: 장별 요약, 핵심 개념 ---------- */
function chaptersSection() {
  const S = st.S;
  const box = h('div', { class: 'chapters' });
  const sec = h('section', { class: 'sec', id: 's-chapters' },
    h('div', { class: 'sech' }, h('div', null, h('p', { class: 'eyebrow', text: 'Chapters' }), h('h2', { text: '장별 요약' }))),
    box);
  function paint() {
    box.replaceChildren(...(S.B.chapters || []).map((c) => {
      const locked = c.at > S.L;
      return h('details', { class: 'chap' + (locked ? ' locked' : '') + (isFresh(c.at) ? ' fresh' : ''), open: !locked && (isFresh(c.at) || inMeet(c.at, S.info.m.no)) },
        h('summary', { onclick: (e) => { if (locked) e.preventDefault(); } }, h('span', { class: 'at', text: lab(c.at) }), h('b', { text: c.title }), ic(locked ? 'lock' : 'down', 'chev')),
        locked ? null : h('div', { class: 'chap-b' }, h('p', { text: c.summary || '' }),
          (c.points || []).length ? h('ul', null, c.points.map((p) => h('li', { text: p }))) : null));
    }));
  }
  on('level', paint);
  paint();
  return sec;
}

function conceptsSection() {
  const S = st.S;
  const box = h('div', { class: 'concepts' });
  const sec = h('section', { class: 'sec', id: 's-concepts' },
    h('div', { class: 'sech' }, h('div', null, h('p', { class: 'eyebrow', text: 'Concepts' }), h('h2', { text: '핵심 개념' }))),
    box);
  function paint() {
    box.replaceChildren(...(S.B.concepts || []).map((c) => {
      const locked = c.at > S.L;
      return h('button', { type: 'button', class: 'concept' + (locked ? ' locked' : '') + (isFresh(c.at) ? ' fresh' : ''), disabled: locked, onclick: () => openConcept(c.id) },
        h('b', { text: c.term }), h('small', { text: locked ? `${lab(c.at)}에서 열려요` : c.short || '' }));
    }));
  }
  on('level', paint);
  paint();
  return sec;
}

function openConcept(id) {
  const S = st.S;
  const c = S.cById.get(id);
  if (!c || c.at > S.L) return;
  const ref = 'c:' + id;
  const s = openSheet({
    title: '핵심 개념',
    body: h('div', { class: 'pd g1' },
      h('header', { class: 'pd-h' }, h('span', { class: 'gtag g1', text: lab(c.at) }), h('h3', { text: c.term }), c.short ? h('p', { class: 'full', text: c.short }) : null),
      h('p', { class: 'desc', text: c.desc || '' }),
      (c.related || []).filter((r) => S.cById.has(r) && S.cById.get(r).at <= S.L).length ? h('div', { class: 'rels' }, h('h4', { text: '함께 보면 좋은 개념' }),
        h('div', { class: 'chips' }, c.related.filter((r) => S.cById.has(r) && S.cById.get(r).at <= S.L).map((r) => h('button', { type: 'button', class: 'chip', onclick: () => { s.close(); openConcept(r); } }, S.cById.get(r).term)))) : null,
      noteOf(ref).memo ? h('p', { class: 'memo', text: noteOf(ref).memo }) : null,
      h('div', { class: 'row pd-a' },
        h('button', { class: 'btn ghost', type: 'button', onclick: () => { s.close(); openMemo(ref); } }, ic('note'), '메모'),
        h('button', { class: 'btn ghost', type: 'button', onclick: () => { s.close(); openWrite({ ref }); } }, ic('pen'), '이 개념으로 질문 쓰기'))),
  });
}

/* ---------- 읽기 길잡이, 이름 읽는 법 ---------- */
function guideSection() {
  const { B } = st.S;
  const rg = B.readingGuide, nm = B.names;
  return h('section', { class: 'sec', id: 's-guide' },
    h('div', { class: 'sech' }, h('div', null, h('p', { class: 'eyebrow', text: 'Reading guide' }), h('h2', { text: (rg && rg.title) || '읽기 길잡이' }))),
    rg ? h('div', { class: 'guide' }, (rg.items || []).map((it, i) => h('article', null,
      h('span', { class: 'num', text: String(i + 1).padStart(2, '0') }), h('h3', { text: it.h }), h('p', { text: it.t })))) : null,
    rg && rg.foot ? h('p', { class: 'foot', text: rg.foot }) : null,
    nm ? h('details', { class: 'names' },
      h('summary', null, h('b', { text: '이름 읽는 법' }), h('span', { class: 'mute', text: '같은 사람을 여러 이름으로 불러요' }), ic('down', 'chev')),
      nm.intro ? h('p', { html: bOnly(nm.intro) }) : null,
      h('dl', null, (nm.rows || []).map((r) => h('div', null, h('dt', { text: r.who }), h('dd', null, (r.aliases || []).map((a) => h('span', { text: a }))))))) : null);
}
