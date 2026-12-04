/* 기록 모드: 회차별 질문 모음, 공감 순위, 나눈 질문, 한줄평 */
import { $, h, LS, ic, toast, copyText, confirmBox, whenText, ago } from './util.js';
import { st, on } from './state.js';
import { API, api } from './api.js';
import { lab, meetRange, findQuestion } from './book.js';
import { qItem, saveCache, statusText } from './questions.js';

export function renderLog(root) {
  const S = st.S;
  const ms = S.entry.meetings || [];
  const held = ms.filter((m) => m.date && m.date <= S.t);
  let no = (held.length ? held[held.length - 1] : ms[0] || { no: 1 }).no;
  let form = null, formNo = -1;

  const tabs = h('div', { class: 'chips', role: 'group', 'aria-label': '회차' });
  const body = h('div', { class: 'log-body' });
  root.append(h('div', { class: 'wrap log' },
    h('div', { class: 'sech' },
      h('div', null, h('p', { class: 'eyebrow', text: 'Archive' }), h('h2', { text: '모임 기록' }),
        h('p', { class: 'sub', text: '나눈 질문과 공감, 한줄평이 회차마다 차곡차곡 쌓여요.' })),
      h('div', { class: 'row' }, h('small', { class: 'mute', id: 'log-status' }),
        h('button', { class: 'btn ghost', type: 'button', onclick: async () => { toast((await copyText(summaryText())) ? '기록을 복사했어요. 카톡에 붙여 넣어 보세요.' : '복사하지 못했어요.'); } }, ic('copy'), '기록 복사'))),
    tabs, body));

  const meeting = () => ms.find((m) => m.no === no) || { no: 1, date: '', upTo: S.maxV };
  /** 이 회차에 속한 질문: 범위 안의 부 + (첫 회차) 여는 질문 + (마지막 회차) 마무리 질문 */
  function questionsOf(n) {
    const [lo, hi] = meetRange(n);
    const first = ms.length ? ms[0].no === n : true, last = ms.length ? ms[ms.length - 1].no === n : true;
    return S.Q.items.filter((q) => (q.part > lo && q.part <= hi && q.part !== 99) || (first && q.part === 0) || (last && q.part === 99));
  }
  const recapsOf = (n) => S.Q.recaps.filter((r) => r.meeting === n);
  function deckOf(n) {
    const d = S.Q.decks[String(n)] || LS.json(`bc:${S.id}:deck:${n}`, null);
    if (!d || !Array.isArray(d.ids)) return { qs: [], done: [] };
    const done = (d.done || []).map(findQuestion).filter(Boolean);
    return { qs: d.ids.map(findQuestion).filter(Boolean), done };
  }

  function paint() {
    const m = meeting();
    $('#log-status', root).textContent = statusText();
    tabs.replaceChildren(...ms.map((x) => h('button', {
      type: 'button', class: 'chip', 'aria-pressed': String(x.no === no), onclick: () => { no = x.no; paint(); },
    }, `${x.no}회차`, x.date ? h('small', { text: x.date.slice(5).replace('-', '.') }) : null)));

    const qs = questionsOf(no).sort((a, b) => b.likes - a.likes);
    const deck = deckOf(no);
    const recaps = recapsOf(no);
    const people = new Set([...qs.map((q) => q.name), ...recaps.map((r) => r.name)]);
    const likes = qs.reduce((n, q) => n + q.likes, 0);
    const rated = recaps.filter((r) => r.rating > 0);
    const avg = rated.length ? (rated.reduce((n, r) => n + r.rating, 0) / rated.length).toFixed(1) : '–';
    const upcoming = !m.date || m.date > S.t;
    const top = qs.filter((q) => q.likes > 0).slice(0, 3);

    if (formNo !== no) { form = recapForm(no); formNo = no; }

    body.replaceChildren(
      h('div', { class: 'log-head' },
        h('div', null,
          h('h3', null, `${m.no}회차`, upcoming ? h('span', { class: 'badge', text: '열리기 전' }) : m.date === S.t ? h('span', { class: 'badge fill', text: '오늘' }) : null),
          h('p', { class: 'mute', text: [whenText(m), m.range || `${lab(m.upTo)}까지`, m.place].filter(Boolean).join(' · ') })),
        h('div', { class: 'tiles' },
          tile(qs.length, '질문'), tile(likes, '공감'), tile(people.size, '참여'), tile(deck.done.length || '–', '나눈 질문'), tile(avg, '별점'))),
      top.length ? h('section', { class: 'log-sec' }, h('h4', { text: '가장 공감받은 질문' }),
        h('ol', { class: 'podium' }, top.map((q, i) => h('li', null, h('span', { class: 'rank', text: String(i + 1) }),
          h('div', null, h('p', { text: q.question }), h('small', { class: 'mute' }, q.name, ' · ', h('span', { class: 'likes' }, ic('heart'), String(q.likes))))))) ) : null,
      deck.done.length ? h('section', { class: 'log-sec' }, h('h4', { text: `모임에서 나눈 질문 ${deck.done.length}` }),
        h('ol', { class: 'ql' }, deck.done.map((q) => qItem(q, { showPart: true, readonly: true })))) : null,
      h('section', { class: 'log-sec' }, h('h4', { text: `올라온 질문 ${qs.length}` }),
        qs.length ? h('ol', { class: 'ql' }, qs.map((q) => qItem(q, { showPart: true, readonly: true })))
          : h('div', { class: 'emptybox' }, h('p', { text: API ? '이 회차에 올라온 질문이 없어요.' : '질문 서버가 연결되지 않았어요.' }))),
      h('section', { class: 'log-sec' }, h('h4', null, '한줄평 ', rated.length ? h('small', { class: 'mute', text: `평균 ★ ${avg} · ${recaps.length}명` }) : null),
        recaps.length ? h('ul', { class: 'recaps' }, recaps.map((r) => h('li', { class: r.mine ? 'mine' : '' },
          h('div', { class: 'stars', 'aria-label': `별점 ${r.rating}` }, [1, 2, 3, 4, 5].map((n) => h('i', { class: n <= r.rating ? 'on' : '', text: '★' }))),
          h('p', { text: r.text }),
          h('small', { class: 'mute' }, r.name, r.createdAt ? ` · ${ago(r.createdAt)}` : '',
            r.mine ? h('button', { class: 'lnk', type: 'button', onclick: () => delRecap(r) }, '지우기') : null))))
          : h('p', { class: 'mute', text: upcoming ? '모임이 끝나면 한줄평을 남겨 주세요.' : '첫 한줄평을 남겨 보세요.' }),
        form));
  }
  const tile = (n, label) => h('div', { class: 'tile' }, h('b', { text: String(n) }), h('span', { text: label }));

  function recapForm(n) {
    if (!API) return null;
    if (S.Q.v && S.Q.v < 2) return h('p', { class: 'lockbox' }, ic('lock'), '한줄평은 질문 서버를 새 버전(v2)으로 배포하면 쓸 수 있어요. apps-script/README.md를 참고해 주세요.');
    const mine = recapsOf(n).find((r) => r.mine);
    let rating = mine ? mine.rating : 0;
    const stars = h('div', { class: 'stars pick', role: 'radiogroup', 'aria-label': '별점' });
    const paintStars = () => stars.replaceChildren(...[1, 2, 3, 4, 5].map((k) => h('button', {
      type: 'button', role: 'radio', 'aria-checked': String(k === rating), 'aria-label': `별 ${k}개`, class: k <= rating ? 'on' : '',
      onclick: () => { rating = rating === k ? 0 : k; paintStars(); },
    }, '★')));
    const name = h('input', { class: 'in', type: 'text', maxlength: 20, placeholder: '이름', value: mine ? mine.name : LS.get('bc:name', ''), required: true, 'aria-label': '이름' });
    const text = h('input', { class: 'in grow', type: 'text', maxlength: 200, placeholder: '이번 모임, 한 줄로 남긴다면?', value: mine ? mine.text : '', required: true, 'aria-label': '한줄평' });
    const btn = h('button', { class: 'btn', type: 'submit' }, mine ? '고치기' : '남기기');
    paintStars();
    return h('form', {
      class: 'recap-form', onsubmit: async (e) => {
        e.preventDefault();
        btn.disabled = true;
        const j = await api('recap_save', { book: S.id, meeting: n, name: name.value, rating, text: text.value });
        btn.disabled = false;
        if (!st.S) return;
        if (!j.ok) { toast(j.code === 'INVALID' && /알 수 없는/.test(j.message) ? '질문 서버를 새 버전으로 배포해야 한줄평을 쓸 수 있어요.' : j.message); return; }
        S.Q.recaps = S.Q.recaps.filter((r) => !(r.mine && r.meeting === n)).concat(j.item);
        LS.set('bc:name', name.value.trim());
        saveCache();
        formNo = -1;
        paint();
        toast('한줄평을 남겼어요.');
      },
    }, stars, h('div', { class: 'row' }, name, text, btn));
  }
  async function delRecap(r) {
    if (!(await confirmBox('한줄평을 지울까요?', '지우기'))) return;
    const j = await api('recap_delete', { id: r.id });
    if (!st.S) return;
    if (!j.ok) { toast(j.message); return; }
    S.Q.recaps = S.Q.recaps.filter((x) => x.id !== r.id);
    saveCache(); formNo = -1; paint();
  }

  function summaryText() {
    const m = meeting();
    const qs = questionsOf(no).sort((a, b) => b.likes - a.likes);
    const deck = deckOf(no);
    const out = [`[${st.IDX.club}] 《${S.B.title}》 ${m.no}회차 기록`, [whenText(m), m.range].filter(Boolean).join(' · '), ''];
    if (deck.done.length) { out.push('■ 나눈 질문'); deck.done.forEach((q, i) => out.push(`${i + 1}. ${q.question}${q.sample ? '' : ` (${q.name})`}`)); out.push(''); }
    if (qs.length) { out.push('■ 올라온 질문 (공감순)'); qs.forEach((q) => out.push(`- ${q.question} (${q.name}, ♥${q.likes})`)); out.push(''); }
    const rc = recapsOf(no);
    if (rc.length) { out.push('■ 한줄평'); rc.forEach((r) => out.push(`- ${'★'.repeat(r.rating)} ${r.text} (${r.name})`)); }
    return out.join('\n').trim();
  }

  on('questions', paint);
  on('qstate', () => { const s = $('#log-status', root); if (s) s.textContent = statusText(); });
  paint();
}
