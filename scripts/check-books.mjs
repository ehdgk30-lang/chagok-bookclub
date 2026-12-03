#!/usr/bin/env node
// 책 데이터 검사: node scripts/check-books.mjs
// books/index.json 과 books/<id>.json 의 형식, id 참조, 진도 잠금 규칙을 확인한다.
import { readFileSync, existsSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const errors = [];
const warns = [];
const err = (where, msg) => errors.push(`✗ ${where}: ${msg}`);
const warn = (where, msg) => warns.push(`△ ${where}: ${msg}`);
const load = (rel) => {
  try { return JSON.parse(readFileSync(join(root, rel), 'utf8')); }
  catch (e) { err(rel, `JSON을 읽을 수 없어요 (${e.message})`); return null; }
};
const isStr = (v) => typeof v === 'string' && v.trim() !== '';
const ID_RE = /^[a-z0-9-]{1,60}$/;
const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const STYLES = ['normal', 'strong', 'conflict', 'crime'];

// 흰 글자와의 명도 대비(WCAG). 포인트 색 위에 흰 글자를 올리기 때문에 확인한다.
function contrastWithWhite(hex) {
  const n = hex.slice(1).match(/../g).map((h) => parseInt(h, 16) / 255)
    .map((c) => (c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4));
  const lum = 0.2126 * n[0] + 0.7152 * n[1] + 0.0722 * n[2];
  return 1.05 / (lum + 0.05);
}

const index = load('books/index.json');
if (index) {
  if (!isStr(index.club)) err('index.json', 'club(모임 이름)이 없어요');
  if (!Array.isArray(index.books) || !index.books.length) err('index.json', 'books 배열이 비어 있어요');
  const seen = new Set();
  for (const b of index.books || []) {
    const w = `index.json › ${b.id || '(id 없음)'}`;
    if (!ID_RE.test(b.id || '')) err(w, 'id는 영문 소문자·숫자·하이픈이어야 해요');
    if (seen.has(b.id)) err(w, 'id가 중복돼요');
    seen.add(b.id);
    for (const k of ['title', 'author']) if (!isStr(b[k])) err(w, `${k}이(가) 없어요`);
    if (!['fiction', 'nonfiction'].includes(b.type)) err(w, 'type은 fiction 또는 nonfiction이어야 해요');
    if (!/^#[0-9a-fA-F]{6}$/.test(b.color || '')) err(w, 'color는 #rrggbb 형식이어야 해요');
    else if (contrastWithWhite(b.color) < 4.5) warn(w, `color ${b.color}는 흰 글자와 대비가 낮아요(4.5 미만). 더 진한 색을 권해요`);
    if ('meetingDate' in b || 'status' in b) err(w, 'meetingDate·status는 더 이상 쓰지 않아요. meetings로 옮겨주세요');
    if (!existsSync(join(root, 'books', `${b.id}.json`))) { err(w, `books/${b.id}.json 파일이 없어요`); continue; }
    const book = load(`books/${b.id}.json`);
    if (book) checkBook(b, book);
  }
}

function checkBook(entry, d) {
  const w = `${entry.id}.json`;
  if (d.id !== entry.id) err(w, `id("${d.id}")가 파일 이름과 달라요`);
  for (const k of ['title', 'author']) {
    if (!isStr(d[k])) err(w, `${k}이(가) 없어요`);
    else if (d[k] !== entry[k]) warn(w, `${k}이(가) index.json과 달라요`);
  }
  if (d.type !== entry.type) err(w, `type("${d.type}")이 index.json("${entry.type}")과 달라요`);
  if (d.verified !== true) warn(w, 'verified가 true가 아니에요. 화면에 "검수 중" 배지가 떠요');

  // 진도
  const prog = Array.isArray(d.progress) ? d.progress : [];
  if (!prog.length) err(w, 'progress가 비어 있어요');
  prog.forEach((p, i) => {
    if (p.v !== i + 1) err(w, `progress[${i}].v는 ${i + 1}이어야 해요(1부터 1씩 커지는 정수)`);
    if (!isStr(p.label)) err(w, `progress[${i}].label이 없어요`);
  });
  const maxV = prog.length;
  const okV = (v) => Number.isInteger(v) && v >= 1 && v <= maxV;

  // 회차
  const ms = Array.isArray(entry.meetings) ? entry.meetings : [];
  if (!ms.length) err(`index.json › ${entry.id}`, 'meetings가 비어 있어요');
  ms.forEach((m, i) => {
    const mw = `index.json › ${entry.id} › meetings[${i}]`;
    if (m.no !== i + 1) err(mw, `no는 ${i + 1}이어야 해요`);
    if (m.date !== '' && !DATE_RE.test(m.date || '')) err(mw, 'date는 YYYY-MM-DD 또는 빈 문자열이어야 해요');
    if (!okV(m.upTo)) err(mw, `upTo(${m.upTo})가 progress 범위(1~${maxV})에 없어요`);
    if (i > 0) {
      if (okV(m.upTo) && m.upTo <= ms[i - 1].upTo) err(mw, 'upTo는 앞 회차보다 커야 해요');
      if (m.date && ms[i - 1].date && m.date < ms[i - 1].date) err(mw, 'date가 앞 회차보다 빨라요');
    }
    if (m.time !== undefined && m.time !== '' && !/^([01]\d|2[0-3]):[0-5]\d$/.test(m.time)) err(mw, 'time은 HH:MM(24시간) 또는 빈 문자열이어야 해요');
    if (m.range !== undefined && typeof m.range !== 'string') err(mw, 'range는 문자열이어야 해요');
    if (m.place !== undefined && typeof m.place !== 'string') err(mw, 'place는 문자열이어야 해요');
    if (m.date === '') warn(mw, '날짜가 비어 있어요(화면에 "일정 미정"으로 표시)');
  });
  if (ms.length && okV(ms.at(-1).upTo) && ms.at(-1).upTo !== maxV) warn(`index.json › ${entry.id}`, '마지막 회차 upTo가 완독 단계가 아니에요');

  // 유형별 필수
  const people = Array.isArray(d.people) ? d.people : [];
  const concepts = Array.isArray(d.concepts) ? d.concepts : [];
  const chapters = Array.isArray(d.chapters) ? d.chapters : [];
  if (d.type === 'fiction' && !people.length) err(w, 'fiction은 people이 필요해요');
  if (d.type === 'nonfiction' && !chapters.length && !concepts.length) err(w, 'nonfiction은 chapters나 concepts 중 하나가 필요해요');

  // 인물
  const byId = new Map();
  for (const p of people) {
    const pw = `${w} › people.${p.id}`;
    if (!isStr(p.id)) { err(w, 'id 없는 인물이 있어요'); continue; }
    if (byId.has(p.id)) err(pw, 'id가 중복돼요');
    byId.set(p.id, p);
    if (!/^g[0-3]$/.test(p.group || '')) err(pw, 'group은 g0~g3이어야 해요');
    else if (!d.groups || !isStr(d.groups[p.group])) err(pw, `groups.${p.group} 이름이 없어요`);
    for (const k of ['name', 'short', 'desc']) if (!isStr(p[k])) err(pw, `${k}이(가) 없어요`);
    if (!okV(p.appear)) err(pw, `appear(${p.appear})가 progress에 없어요`);
    if (('x' in p) !== ('y' in p)) err(pw, 'x와 y는 둘 다 쓰거나 둘 다 생략해야 해요');
    if ('x' in p && !(p.x >= 0 && p.x <= 100 && p.y >= 0 && p.y <= 100)) err(pw, 'x, y는 0~100이어야 해요');
  }
  const onMap = people.filter((p) => 'x' in p);
  if (onMap.length > 12) err(w, `관계도 인물이 ${onMap.length}명이에요(12명 이하)`);
  const spots = new Map();
  for (const p of onMap) {
    const k = `${p.x},${p.y}`;
    if (spots.has(k)) err(w, `${spots.get(k)}와 ${p.id}의 관계도 좌표가 같아요`);
    spots.set(k, p.id);
  }
  for (const p of people) {
    const pw = `${w} › people.${p.id}`;
    for (const r of p.reveals || []) {
      if (!okV(r.at)) err(pw, `reveals.at(${r.at})이 progress에 없어요`);
      else if (r.at <= p.appear) err(pw, `reveals.at(${r.at})은 appear(${p.appear})보다 커야 해요. 같은 진도면 desc에 합쳐요`);
      if (!isStr(r.text)) err(pw, 'reveals.text가 비어 있어요');
    }
    for (const r of p.relations || []) {
      const t = byId.get(r.id);
      if (!t) { err(pw, `relations의 "${r.id}"는 없는 인물이에요`); continue; }
      if (!okV(r.at)) err(pw, `relations(${r.id}).at(${r.at})이 progress에 없어요`);
      else if (r.at < Math.max(p.appear, t.appear)) err(pw, `relations(${r.id}).at(${r.at})이 두 인물의 등장 진도(${Math.max(p.appear, t.appear)})보다 빨라요`);
    }
  }
  for (const [i, e] of (d.edges || []).entries()) {
    const ew = `${w} › edges[${i}]`;
    const a = byId.get(e.a), b = byId.get(e.b);
    if (!a || !b) { err(ew, `"${e.a}"–"${e.b}" 중 없는 인물이 있어요`); continue; }
    if (!('x' in a) || !('x' in b)) err(ew, '관계도에 없는 인물(x, y 생략)에는 선을 그을 수 없어요');
    if (!STYLES.includes(e.style)) err(ew, `style은 ${STYLES.join(', ')} 중 하나여야 해요`);
    if (!okV(e.at)) err(ew, `at(${e.at})이 progress에 없어요`);
    else if (e.at < Math.max(a.appear, b.appear)) err(ew, `at(${e.at})이 두 인물의 등장 진도(${Math.max(a.appear, b.appear)})보다 빨라요`);
  }

  // 장면
  let prevAt = 0;
  for (const [i, s] of (d.scenes || []).entries()) {
    const sw = `${w} › scenes[${i}]`;
    if (!okV(s.at)) err(sw, `at(${s.at})이 progress에 없어요`);
    else { if (s.at < prevAt) warn(sw, '진도 순서가 뒤바뀌어 있어요'); prevAt = s.at; }
    for (const k of ['where', 'title', 'desc']) if (!isStr(s[k])) err(sw, `${k}이(가) 없어요`);
    for (const id of s.people || []) {
      const t = byId.get(id);
      if (!t) err(sw, `people의 "${id}"는 없는 인물이에요`);
      else if (okV(s.at) && s.at < t.appear) err(sw, `${id}는 ${t.appear}단계에 등장하는데 장면은 ${s.at}단계예요`);
    }
  }

  // 비소설: 장별 요약, 핵심 개념
  for (const [i, c] of chapters.entries()) {
    const cw = `${w} › chapters[${i}]`;
    if (!okV(c.at)) err(cw, `at(${c.at})이 progress에 없어요`);
    for (const k of ['title', 'summary']) if (!isStr(c[k])) err(cw, `${k}이(가) 없어요`);
    if ('points' in c && !Array.isArray(c.points)) err(cw, 'points는 배열이어야 해요');
  }
  const cById = new Map();
  for (const c of concepts) {
    const cw = `${w} › concepts.${c.id}`;
    if (!isStr(c.id)) { err(w, 'id 없는 개념이 있어요'); continue; }
    if (cById.has(c.id)) err(cw, 'id가 중복돼요');
    cById.set(c.id, c);
    if (!okV(c.at)) err(cw, `at(${c.at})이 progress에 없어요`);
    for (const k of ['term', 'desc']) if (!isStr(c[k])) err(cw, `${k}이(가) 없어요`);
  }
  for (const c of concepts) for (const id of c.related || []) {
    if (!cById.has(id)) err(`${w} › concepts.${c.id}`, `related의 "${id}"는 없는 개념이에요`);
  }

  // 예시 질문, 타이머
  for (const [i, q] of (d.sampleQuestions || []).entries()) {
    if (!(q.part === 0 || q.part === 99 || okV(q.part))) err(`${w} › sampleQuestions[${i}]`, `part(${q.part})는 0, 99 또는 progress의 v여야 해요`);
    if (!isStr(q.text)) err(`${w} › sampleQuestions[${i}]`, 'text가 비어 있어요');
  }
  for (const [i, s] of (d.timerStages || []).entries()) {
    if (!isStr(s.title) || !(Number.isInteger(s.min) && s.min >= 1 && s.min <= 180)) err(`${w} › timerStages[${i}]`, 'title과 min(1~180 정수)이 필요해요');
  }
}

for (const m of warns) console.log(m);
for (const m of errors) console.log(m);
console.log(errors.length ? `\n오류 ${errors.length}건, 확인 ${warns.length}건` : `\n통과 (확인 ${warns.length}건)`);
process.exit(errors.length ? 1 : 0);
