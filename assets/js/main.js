/* 차곡차곡 BOOK CLUB — 시작점과 주소(해시) 라우팅
   #/                     서가(첫 화면)
   #/book/<id>            책 화면 (날짜에 맞는 모드로 열림)
   #/book/<id>/prep|live|log   준비 · 토론 · 기록
   서버·JSON에서 온 문자열은 textContent로만 넣는다. */
import { $, h, applyTheme, transition } from './util.js';
import { st, fetchJSON } from './state.js';
import { openBook, closeBook, setMode } from './book.js';
import { renderHome } from './home.js';

applyTheme();

async function route() {
  const app = $('#app');
  try {
    if (!st.IDX) st.IDX = await fetchJSON('books/index.json');
  } catch (e) {
    app.replaceChildren(h('div', { class: 'band' }, h('div', { class: 'wrap empty-page' },
      h('h1', { text: '불러오지 못했어요' }),
      h('p', { class: 'lede', text: '인터넷 연결을 확인하고 다시 시도해 주세요.' }),
      h('a', { class: 'btn', href: '' }, '새로 고침'))));
    return;
  }
  const m = location.hash.match(/^#\/book\/([^/?#]+?)(?:\/(prep|live|log|talk))?\/?$/);
  if (!m) {
    closeBook();
    document.documentElement.style.removeProperty('--accent-src');
    document.title = st.IDX.club;
    renderHome();
    window.scrollTo(0, 0);
    return;
  }
  const id = decodeURIComponent(m[1]);
  const mode = m[2] === 'talk' ? 'prep' : m[2];
  const anchor = m[2] === 'talk' ? 's-talk' : null;
  if (st.S && st.S.id === id) { if (mode) setMode(mode, anchor); return; }
  closeBook();
  await openBook(id, mode, anchor);
}

window.addEventListener('hashchange', () => {
  // 같은 책 안에서 모드만 바꿀 때는 setMode가 스스로 전환 효과를 준다
  const m = location.hash.match(/^#\/book\/([^/?#]+)/);
  if (st.S && m && decodeURIComponent(m[1]) === st.S.id) route();
  else transition(route);
});
route();
