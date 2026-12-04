/* 모임원 토론 질문: 불러오기, 목록, 공감, 쓰기·고치기·지우기, 모임 암호 */
import { $, h, LS, ic, toast, openSheet, confirmBox, promptBox, ago } from './util.js';
import { st, on, emit } from './state.js';
import { API, api, gated } from './api.js';
import { lab, partTitle, inMeet, unlocked, allQuestions, refInfo, uploadLocalNotes } from './book.js';

/* ---------- 불러오기 ---------- */
let lastSig = '';
export async function loadQs(silent) {
  const S = st.S;
  if (!S || !API || S.Q.state === 'loading') return;
  const id = S.id, Q = S.Q;
  const before = Q.state;
  Q.state = 'loading';
  if (!silent) emit('qstate');
  const j = await api('list', { book: id });
  if (!st.S || st.S.id !== id) return;
  if (j.ok) {
    const sig = JSON.stringify([j.items, j.decks, j.recaps, j.notes]);
    const changed = sig !== lastSig || Q.fromCache || before !== 'ok';
    lastSig = sig;
    Q.items = Array.isArray(j.items) ? j.items : [];
    Q.decks = j.decks && typeof j.decks === 'object' ? j.decks : {};
    Q.recaps = Array.isArray(j.recaps) ? j.recaps : [];
    Q.notes = Array.isArray(j.notes) ? j.notes : [];
    Q.v = j.v || 1;
    Q.state = 'ok'; Q.msg = ''; Q.at = Date.now(); Q.fromCache = false;
    saveCache();
    if (changed) { emit('questions'); emit('shared-notes'); } else emit('qstate');
    uploadLocalNotes();
  } else {
    Q.state = j.code === 'BAD_PASS' ? 'gate' : 'error';
    Q.msg = j.message;
    emit('questions');
  }
}
export function saveCache() {
  const S = st.S, Q = S.Q;
  LS.setJ(`bc:${S.id}:qcache`, { at: Q.at, v: Q.v, items: Q.items, decks: Q.decks, recaps: Q.recaps, notes: Q.notes || [] });
}

export function statusText() {
  const Q = st.S.Q;
  if (!API) return '질문 서버가 연결되지 않아 예시 질문만 보여요';
  if (Q.state === 'loading') return '불러오는 중…';
  if (Q.state === 'error') return Q.msg + (Q.items.length ? ' (저장해 둔 목록을 보여드려요)' : '');
  if (Q.state === 'gate' || gated()) return '모임 암호가 필요해요';
  if (Q.at) return `${ago(new Date(Q.at).toISOString())} 불러옴`;
  return '';
}

/* ---------- 준비 화면의 질문 구역 ---------- */
const FILTERS = [
  { id: 'meet', label: '이번 모임' },
  { id: 'all', label: '전체' },
  { id: 'top', label: '공감순' },
  { id: 'mine', label: '내 질문' },
];

export function questionSection() {
  const S = st.S;
  if (!S.qf) S.qf = S.info.past ? 'all' : 'meet';
  if (S.showEx === undefined) S.showEx = !API;
  const head = h('div', { class: 'sech' },
    h('div', null,
      h('p', { class: 'eyebrow', text: 'Questions' }),
      h('h2', null, '토론 질문 ', h('span', { class: 'cnt', id: 'q-cnt' }))),
    h('div', { class: 'row' },
      h('small', { class: 'mute', id: 'q-status' }),
      API ? h('button', { class: 'ibtn', type: 'button', 'aria-label': '새로 고침', onclick: () => loadQs(false) }, ic('refresh')) : null,
      h('button', { class: 'btn', type: 'button', onclick: () => openWrite() }, ic('pen'), '질문 쓰기')));
  const chips = h('div', { class: 'chips', role: 'group', 'aria-label': '질문 걸러 보기' });
  const list = h('div', { id: 'q-list' });
  const sec = h('section', { class: 'sec', id: 's-talk' }, head,
    h('p', { class: 'sub', text: '읽으며 떠오른 물음을 미리 올려 두세요. 공감을 많이 받은 질문부터 모임에서 다뤄요.' }),
    chips, list);

  function paintChips() {
    chips.replaceChildren(
      ...FILTERS.map((f) => h('button', {
        type: 'button', class: 'chip', 'aria-pressed': String(S.qf === f.id),
        onclick: () => { S.qf = f.id; paint(); },
      }, f.label)),
      (S.B.sampleQuestions || []).length ? h('button', {
        type: 'button', class: 'chip alt', 'aria-pressed': String(!!S.showEx),
        onclick: () => { S.showEx = !S.showEx; paint(); },
      }, '예시 질문 함께 보기') : null);
  }
  function paint() {
    paintChips();
    $('#q-status', sec).textContent = statusText();
    const real = S.Q.items.filter((q) => unlocked(q.part));
    $('#q-cnt', sec).textContent = real.length ? `${real.length}` : '';
    list.replaceChildren();
    if (gated() || S.Q.state === 'gate') { list.append(gateCard()); if (!S.showEx) return; }
    list.append(renderList());
  }
  on('questions', paint);
  on('qstate', () => { const s = $('#q-status', sec); if (s) s.textContent = statusText(); });
  on('level', paint);
  paint();
  return sec;
}

function renderList() {
  const S = st.S;
  const no = S.info.m.no;
  const pool = allQuestions(S.showEx);
  let locked = 0;
  const shown = pool.filter((q) => {
    if (!unlocked(q.part)) { if (!q.sample) locked++; return false; }
    if (S.qf === 'mine') return q.mine;
    if (S.qf === 'meet') return q.part === 0 || q.part === 99 || inMeet(q.part, no);
    return true;
  });
  const wrap = h('div', { class: 'qs' });
  if (!shown.length) {
    wrap.append(h('div', { class: 'emptybox' },
      h('p', { text: S.Q.state === 'loading' ? '질문을 불러오는 중…' : S.qf === 'mine' ? '아직 올린 질문이 없어요.' : '아직 올라온 질문이 없어요.' }),
      S.Q.state === 'loading' ? null : h('button', { class: 'btn ghost', type: 'button', onclick: () => openWrite() }, ic('pen'), '첫 질문 올리기')));
  } else if (S.qf === 'top') {
    shown.sort((a, b) => b.likes - a.likes || (a.sample ? 1 : 0) - (b.sample ? 1 : 0));
    wrap.append(h('ol', { class: 'ql' }, shown.map((q) => qItem(q, { showPart: true }))));
  } else {
    const parts = [0, ...S.B.progress.map((p) => p.v), 99];
    for (const p of parts) {
      const qs = shown.filter((q) => q.part === p);
      if (!qs.length) continue;
      qs.sort((a, b) => (a.sample ? 1 : 0) - (b.sample ? 1 : 0) || b.likes - a.likes || String(a.createdAt || '').localeCompare(String(b.createdAt || '')));
      const cur = !S.info.past && inMeet(p, no);
      wrap.append(h('details', { class: 'qg' + (cur ? ' cur' : ''), open: S.qf !== 'all' || cur || p === 0 },
        h('summary', null, h('b', { text: partTitle(p) }), h('span', { class: 'n', text: `${qs.length}` }),
          cur ? h('span', { class: 'badge acc', text: '이번 모임' }) : null, ic('down', 'chev')),
        h('ol', { class: 'ql' }, qs.map((q) => qItem(q)))));
    }
  }
  if (locked) wrap.append(h('div', { class: 'lockbox' }, ic('lock'), `뒤 진도에 질문 ${locked}개가 더 있어요. 진도를 올리면 열려요.`));
  return wrap;
}

/** 질문 한 줄. 다른 화면(기록)에서도 쓴다. */
export function qItem(q, { showPart = false, readonly = false } = {}) {
  const S = st.S;
  const ref = refInfo(q.ref);
  const refOpen = ref && ref.at <= S.L;
  const li = h('li', { class: 'q' + (q.mine ? ' mine' : '') + (q.sample ? ' sample' : ''), 'data-id': q.id },
    h('p', { class: 'q-t', text: q.question }),
    h('div', { class: 'q-m' },
      showPart ? h('span', { class: 'tag', text: partTitle(q.part) }) : null,
      h('span', { class: 'who', text: q.sample ? '예시 질문' : q.name }),
      q.createdAt ? h('time', { text: ago(q.createdAt) }) : null,
      q.mine ? h('span', { class: 'tag me', text: '내 질문' }) : null,
      ref ? h('button', {
        type: 'button', class: 'refchip', disabled: !refOpen || readonly,
        onclick: () => emit('goref', q.ref),
      }, ic(refOpen ? ref.icon : 'lock'), refOpen ? ref.label : '뒤 진도 내용') : null),
    readonly ? (q.sample ? null : h('div', { class: 'q-a' }, h('span', { class: 'likes' }, ic('heart'), String(q.likes)))) : h('div', { class: 'q-a' },
      q.sample ? null : likeBtn(q),
      q.mine ? h('button', { class: 'ibtn sm', type: 'button', 'aria-label': '고치기', onclick: () => openWrite({ edit: q }) }, ic('pen')) : null,
      q.mine || q.pw ? h('button', { class: 'ibtn sm', type: 'button', 'aria-label': '지우기', onclick: () => delQ(q) }, ic('trash')) : null));
  return li;
}

function likeBtn(q) {
  const b = h('button', { class: 'like', type: 'button', 'aria-pressed': String(!!q.liked), 'aria-label': '공감' },
    ic('heart'), h('span', { text: String(q.likes) }));
  b.addEventListener('click', async () => {
    if (b.disabled) return;
    if (gated()) { toast('모임 암호를 먼저 넣어 주세요.'); return; }
    const S = st.S;
    const item = S.Q.items.find((x) => x.id === q.id);
    if (!item) return;
    b.disabled = true;
    const was = { likes: item.likes, liked: item.liked };
    item.liked = !item.liked; item.likes += item.liked ? 1 : -1;
    b.setAttribute('aria-pressed', String(item.liked));
    b.lastChild.textContent = String(item.likes);
    if (item.liked) { b.classList.remove('pop'); void b.offsetWidth; b.classList.add('pop'); }
    const j = await api('like', { id: q.id });
    b.disabled = false;
    if (!st.S) return;
    if (j.ok) { item.likes = j.likes; item.liked = j.liked; saveCache(); }
    else { item.likes = was.likes; item.liked = was.liked; toast(j.message); }
    b.setAttribute('aria-pressed', String(item.liked));
    b.lastChild.textContent = String(item.likes);
  });
  return b;
}

async function delQ(q) {
  let qpass;
  if (q.pw) {
    // 비밀번호를 건 질문은 올릴 때 정한 비밀번호가 있어야 지울 수 있다
    qpass = await promptBox('질문 지우기', '질문을 올릴 때 정한 비밀번호를 넣어 주세요. 받은 공감도 함께 사라져요.', { type: 'password' });
    if (qpass == null) return;
    if (!qpass) { toast('비밀번호를 넣어 주세요.'); return; }
  } else if (!(await confirmBox('이 질문을 지울까요? 받은 공감도 함께 사라져요.', '지우기'))) return;
  const j = await api('delete', { id: q.id, qpass });
  const S = st.S;
  if (!S) return;
  if (!j.ok) { toast(j.message); return; }
  S.Q.items = S.Q.items.filter((x) => x.id !== q.id);
  saveCache();
  emit('questions');
  toast('질문을 지웠어요.');
}

/* ---------- 모임 암호 ---------- */
function gateCard() {
  const S = st.S;
  const input = h('input', { class: 'in', type: 'password', placeholder: '모임 암호', autocomplete: 'off', 'aria-label': '모임 암호' });
  const msg = h('p', { class: 'err', role: 'alert' });
  return h('form', {
    class: 'gate', onsubmit: async (e) => {
      e.preventDefault();
      const pass = input.value.trim();
      if (!pass) return;
      msg.textContent = '확인하는 중…';
      const j = await api('list', { book: S.id }, pass);
      if (!st.S) return;
      if (j.ok) { LS.set('bc:pass', pass); S.Q.state = 'idle'; loadQs(false); }
      else msg.textContent = j.message;
    },
  },
  ic('lock'),
  h('div', null, h('b', { text: '모임원만 볼 수 있어요' }), h('p', { class: 'mute', text: '카톡 공지에 있는 모임 암호를 넣어 주세요. 한 번만 넣으면 돼요.' })),
  h('div', { class: 'row' }, input, h('button', { class: 'btn', type: 'submit' }, '열기')),
  msg);
}

/* ---------- 질문 쓰기·고치기 ---------- */
export function openWrite({ ref = '', text = '', edit = null } = {}) {
  const S = st.S;
  if (!API) { toast('질문 서버가 연결되지 않았어요. 진행자에게 알려 주세요.'); return; }
  if (gated() || S.Q.state === 'gate') { toast('모임 암호를 먼저 넣어 주세요.'); emit('gotalk'); return; }
  const draftKey = `bc:${S.id}:draft`;
  const draft = !edit && !text ? LS.json(draftKey, null) : null;
  let curRef = edit ? (edit.ref || '') : ref || (draft && draft.ref) || '';
  const refAt = (refInfo(curRef) || {}).at;
  const defPart = edit ? edit.part : (draft && draft.part != null ? draft.part : refAt || Math.min(S.L, S.info.upTo));

  const name = h('input', { class: 'in', type: 'text', maxlength: 20, placeholder: '이름 또는 별명', value: edit ? edit.name : LS.get('bc:name', ''), disabled: !!edit, required: true, autocomplete: 'nickname' });
  const part = h('select', { class: 'in' },
    [0, ...S.B.progress.filter((p) => p.v <= S.L).map((p) => p.v), 99].map((v) => h('option', { value: v, selected: v === defPart }, partTitle(v))));
  const ta = h('textarea', { class: 'in', rows: 5, maxlength: 300, placeholder: '읽으며 떠오른 물음을 적어 주세요.', required: true });
  ta.value = edit ? edit.question : text || (draft && draft.text) || '';
  const cnt = h('small', { class: 'mute' });
  const refBox = h('div', { class: 'refrow' });
  const pw = edit ? null : h('input', { class: 'in', type: 'password', minlength: 4, maxlength: 20, placeholder: '4~20자', autocomplete: 'new-password', required: true });
  const msg = h('p', { class: 'err', role: 'alert' });
  const submit = h('button', { class: 'btn', type: 'submit' }, edit ? '고친 내용 저장' : '질문 올리기');

  const paintCnt = () => { cnt.textContent = `${ta.value.length} / 300`; };
  const paintRef = () => {
    const r = refInfo(curRef);
    refBox.replaceChildren(r
      ? h('span', { class: 'refchip on' }, ic(r.icon), `${r.label}${r.sub ? ' · ' + r.sub : ''}`,
        h('button', { type: 'button', 'aria-label': '연결 지우기', onclick: () => { curRef = ''; paintRef(); saveDraft(); } }, ic('close')))
      : h('small', { class: 'mute', text: '장면·인물 카드의 "질문 쓰기"로 열면 그 장면과 연결돼요.' }));
  };
  const saveDraft = () => { if (!edit) LS.setJ(draftKey, { text: ta.value, part: +part.value, ref: curRef }); };
  ta.addEventListener('input', () => { paintCnt(); saveDraft(); });
  part.addEventListener('change', saveDraft);

  const form = h('form', {
    class: 'write', onsubmit: async (e) => {
      e.preventDefault();
      const q = ta.value.replace(/\s+/g, ' ').trim();
      const nm = name.value.replace(/\s+/g, ' ').trim();
      if (!nm) { msg.textContent = '이름을 적어 주세요.'; name.focus(); return; }
      if (q.length < 5) { msg.textContent = '질문을 조금 더 자세히 적어 주세요.'; ta.focus(); return; }
      if (pw && (pw.value.length < 4 || pw.value.length > 20)) { msg.textContent = '비밀번호를 4~20자로 정해 주세요. 질문을 지울 때 필요해요.'; pw.focus(); return; }
      submit.disabled = true; msg.textContent = '';
      submit.textContent = '보내는 중…';
      const j = edit
        ? await api('edit', { id: edit.id, question: q, part: +part.value, ref: curRef })
        : await api('add', { book: S.id, name: nm, question: q, part: +part.value, ref: curRef, qpass: pw.value });
      if (!st.S) return;
      if (!j.ok) {
        submit.disabled = false; submit.textContent = edit ? '고친 내용 저장' : '질문 올리기';
        msg.textContent = j.message;
        if (j.code === 'BAD_PASS') { sheet.close(); emit('questions'); }
        return;
      }
      if (edit) {
        const i = S.Q.items.findIndex((x) => x.id === edit.id);
        if (i >= 0) S.Q.items[i] = { ...S.Q.items[i], ...j.item };
      } else {
        S.Q.items.push(j.item);
        // 지금 고른 보기에서 새 질문이 안 보이면 '내 질문'으로 바꿔 보여 준다
        const p = +part.value;
        if (S.qf === 'meet' && !(p === 0 || p === 99 || inMeet(p, S.info.m.no))) S.qf = 'mine';
        LS.set('bc:name', nm);
        LS.del(draftKey);
      }
      // 서버가 아직 v1이면 연결 정보가 저장되지 않는다
      if (curRef && j.item && !j.item.ref) toast('질문은 올라갔어요. 장면 연결은 서버를 새 버전으로 배포하면 저장돼요.', 4200);
      else toast(edit ? '질문을 고쳤어요.' : '질문을 올렸어요.');
      saveCache();
      sheet.close();
      emit('questions');
    },
  },
  h('div', { class: 'f2' },
    h('label', null, h('span', { text: '이름' }), name),
    h('label', null, h('span', { text: '어느 부분 질문인가요?' }), part)),
  h('label', null, h('span', { class: 'row between' }, '질문', cnt), ta),
  pw ? h('label', null, h('span', { class: 'row between' }, '비밀번호', h('small', { class: 'mute', text: '질문을 지울 때 필요해요' })), pw) : null,
  refBox, msg,
  h('div', { class: 'row end' }, draft && draft.text ? h('small', { class: 'mute grow', text: '쓰다 만 질문을 불러왔어요.' }) : null, submit));

  const sheet = openSheet({ title: edit ? '질문 고치기' : '질문 쓰기', body: form });
  paintCnt(); paintRef();
  (name.value || edit ? ta : name).focus();
  void lab;
}
