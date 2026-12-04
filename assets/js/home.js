/* 첫 화면: 지금 읽는 책, 모임 일정 책갈피, 서가 */
import { $, h, LS, ic, todayKST, bookStatuses, STATUS, whenText, dday, fmtDate, themeButton, reduced } from './util.js';
import { st, loadBook, onCleanup } from './state.js';

export function renderHome() {
  const IDX = st.IDX;
  const t = todayKST();
  const books = IDX.books || [];
  const stat = bookStatuses(books, t);
  const cur = books.find((b) => stat.get(b.id).status === 'current') || books[books.length - 1];

  const app = $('#app');
  app.replaceChildren(h('div', { class: 'home' },
    h('header', { class: 'home-top band' }, h('div', { class: 'wrap row between' },
      h('a', { class: 'wordmark', href: '#/' }, h('img', { src: 'icons/books.svg', alt: '', width: 34, height: 34 }),
        h('span', null, h('b', { text: IDX.club.replace(/\s*BOOK CLUB\s*/i, '') || IDX.club }), h('small', { text: 'BOOK CLUB' }))),
      themeButton())),
    cur ? hero(cur, stat.get(cur.id), t) : h('div', { class: 'band' }, h('div', { class: 'wrap empty-page' }, h('h1', { text: '아직 책이 없어요' }))),
    cur && (cur.meetings || []).length > 1 ? ribbon(cur, stat.get(cur.id), t) : null,
    shelf(books, stat),
    h('footer', { class: 'home-foot band' }, h('div', { class: 'wrap' },
      h('p', { text: '읽은 만큼만 열리는 독서모임 안내서' }),
      h('small', { text: IDX.club })))));
}

function hero(b, info, t) {
  const m = info.m;
  const past = info.status === 'past';
  const accent = b.color || '#7d1f1a';
  const book = h('a', { class: 'book3d', href: `#/book/${b.id}`, style: `--c:${accent}`, 'aria-label': `${b.title} 열기` },
    h('div', { class: 'b-in' },
      h('div', { class: 'b-front' },
        h('span', { class: 'b-au', text: b.authorEn || b.author }),
        h('strong', { text: b.title }),
        h('span', { class: 'b-rule' }),
        h('span', { class: 'b-club', text: 'Chagok Book Club' })),
      h('div', { class: 'b-pages' }), h('div', { class: 'b-spine' })));
  const mine = h('div', { class: 'myprog', hidden: true });
  const sec = h('section', { class: 'hero band', style: `--accent-src:${accent}` }, h('div', { class: 'wrap hero-g' },
    h('div', { class: 'hero-book' }, book),
    h('div', { class: 'hero-t' },
      h('p', { class: 'eyebrow', text: past ? 'Last read' : 'Now reading' }),
      h('h1', { text: b.title }),
      h('p', { class: 'lede', text: b.author }),
      h('div', { class: 'count' },
        h('b', { class: 'dd', text: past ? '완독' : dday(m.date, t) }),
        h('div', null,
          h('strong', { text: past ? '모든 모임이 끝났어요' : `${info.total > 1 ? `${m.no}회차 · ` : ''}${whenText(m)}` }),
          m.range ? h('span', { text: m.range }) : null,
          m.place ? h('span', { class: 'mute', text: m.place }) : null)),
      past ? null : countdown(m),
      mine,
      h('div', { class: 'row cta' },
        past
          ? h('a', { class: 'btn lg', href: `#/book/${b.id}/log` }, ic('flag'), '기록 보기')
          : info.today
            ? h('a', { class: 'btn lg', href: `#/book/${b.id}/live` }, ic('chat'), '토론 시작하기')
            : h('a', { class: 'btn lg', href: `#/book/${b.id}/prep` }, ic('book'), '모임 준비하기'),
        past ? h('a', { class: 'btn ghost lg', href: `#/book/${b.id}/prep` }, '다시 살펴보기')
          : info.today ? h('a', { class: 'btn ghost lg', href: `#/book/${b.id}/prep` }, '준비 화면')
            : h('a', { class: 'btn ghost lg', href: `#/book/${b.id}/live` }, '토론 화면')))));

  // 내 진도 (책 데이터가 오면 채운다)
  loadBook(b.id).then((B) => {
    if (!mine.isConnected) return;
    const max = B.progress.length;
    let L = +LS.get(`bc:${b.id}:level`, 0);
    if (!(L >= 1 && L <= max)) return;
    const label = (v) => (B.progress.find((p) => p.v === v) || {}).label || v;
    mine.hidden = false;
    mine.append(
      h('div', { class: 'row between' }, h('span', null, '내 진도 ', h('b', { text: String(label(L)) })), past ? null : h('span', { class: 'mute', text: `이번 모임 ${label(info.upTo)}까지` })),
      h('div', { class: 'pbar' }, h('i', { style: `width:${(L / max) * 100}%` }), past ? null : h('em', { style: `left:${(info.upTo / max) * 100}%` })));
  }).catch(() => {});

  // 책 표지 기울임 (마우스가 있는 기기에서만)
  if (!reduced() && matchMedia('(hover:hover) and (pointer:fine)').matches) {
    sec.addEventListener('pointermove', (e) => {
      const r = sec.getBoundingClientRect();
      const x = (e.clientX - r.left) / r.width - 0.5, y = (e.clientY - r.top) / r.height - 0.5;
      book.style.setProperty('--ry', `${-24 + x * 16}deg`);
      book.style.setProperty('--rx', `${4 - y * 10}deg`);
    });
    sec.addEventListener('pointerleave', () => { book.style.removeProperty('--ry'); book.style.removeProperty('--rx'); });
  }
  return sec;
}

/** 모임 시각(한국 시간)까지 남은 시간을 초 단위로 보여 준다 */
function countdown(m) {
  if (!m.date || !m.time) return null;
  const at = Date.parse(`${m.date}T${m.time}:00+09:00`);
  if (isNaN(at)) return null;
  const el = h('div', { class: 'cd', role: 'timer', 'aria-label': '모임까지 남은 시간' });
  const unit = (n, u) => h('span', { class: 'cdu' }, h('b', { text: String(n).padStart(2, '0') }), h('small', { text: u }));
  const tick = () => {
    const ms = at - Date.now();
    if (ms <= 0) {
      el.hidden = ms <= -3 * 3600e3;
      el.replaceChildren(h('span', { class: 'cdnow', text: '지금 모임 중이에요' }));
      return;
    }
    const s = Math.floor(ms / 1000), d = Math.floor(s / 86400);
    el.replaceChildren(...[h('span', { class: 'cdl', text: '모임까지' }),
      d ? unit(d, '일') : null, unit(Math.floor(s % 86400 / 3600), '시간'), unit(Math.floor(s % 3600 / 60), '분'), unit(s % 60, '초')].filter(Boolean));
  };
  tick();
  const iv = setInterval(() => { if (!el.isConnected) { clearInterval(iv); return; } tick(); }, 1000);
  onCleanup(() => clearInterval(iv));
  return el;
}

function ribbon(b, info, t) {
  const ms = b.meetings || [];
  return h('section', { class: 'band ribbon-sec', style: `--accent-src:${b.color || '#7d1f1a'}` }, h('div', { class: 'wrap' },
    h('div', { class: 'sech' }, h('div', null, h('p', { class: 'eyebrow', text: 'Schedule' }), h('h2', { text: '모임 일정' }))),
    h('ol', { class: 'ribbon' }, ms.map((m, i) => {
      const state = info.status !== 'past' && i === info.i ? 'now' : m.date && m.date < t ? 'past' : 'next';
      return h('li', { class: state },
        h('a', { href: `#/book/${b.id}/${state === 'past' ? 'log' : state === 'now' && m.date === t ? 'live' : 'prep'}` },
          h('span', { class: 'no', text: String(m.no).padStart(2, '0') }),
          h('b', { text: m.date ? fmtDate(m.date) + (m.time ? ` ${m.time}` : '') : '일정 미정' }),
          h('small', { text: m.range || '' }),
          h('em', { text: state === 'past' ? '지난 모임' : state === 'now' ? dday(m.date, t) : m.date ? dday(m.date, t) : '미정' })));
    }))));
}

function shelf(books, stat) {
  return h('section', { class: 'band shelf-sec' }, h('div', { class: 'wrap' },
    h('div', { class: 'sech' }, h('div', null, h('p', { class: 'eyebrow', text: 'Bookshelf' }), h('h2', { text: '서가' })),
      h('small', { class: 'mute', text: `함께 읽은 책 ${books.length}권` })),
    h('div', { class: 'shelf' },
      books.map((b) => {
        const s = stat.get(b.id);
        return h('a', { class: `spine ${s.status}`, href: `#/book/${b.id}`, style: `--c:${b.color || '#7d1f1a'}` },
          h('span', { class: 'sp-b' }, h('i', { text: b.authorEn || b.author }), h('b', { text: b.title })),
          h('span', { class: 'sp-l' }, h('small', { text: STATUS[s.status] }), h('span', { text: b.type === 'nonfiction' ? '비소설' : '소설' })));
      }),
      h('div', { class: 'spine ghost', 'aria-hidden': 'true' }, h('span', { class: 'sp-b' }, h('b', { text: '다음 책' })), h('span', { class: 'sp-l' }, h('small', { text: '곧 채워져요' }))))));
}
