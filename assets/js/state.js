/* 화면들이 함께 쓰는 상태와 작은 이벤트 버스 */

export const st = {
  IDX: null,          // books/index.json
  books: new Map(),   // id → Promise<책 데이터>
  S: null,            // 지금 연 책의 상태
};

const bus = new Map();
export function on(evt, fn) {
  if (!bus.has(evt)) bus.set(evt, new Set());
  bus.get(evt).add(fn);
}
export function emit(evt, ...args) {
  for (const fn of [...(bus.get(evt) || [])]) fn(...args);
}
/** 모드가 바뀔 때: 화면에 딸린 구독만 지운다 */
export function clearBus() { bus.clear(); }

const cleanups = [];
export function onCleanup(fn) { cleanups.push(fn); }
export function runCleanups() { while (cleanups.length) { try { cleanups.pop()(); } catch (e) { /* 무시 */ } } }

export async function fetchJSON(url) {
  const r = await fetch(url, { cache: 'no-cache' });
  if (!r.ok) throw new Error(String(r.status));
  return r.json();
}
export async function loadBook(id) {
  if (!st.books.has(id)) st.books.set(id, fetchJSON(`books/${id}.json`));
  try { return await st.books.get(id); } catch (e) { st.books.delete(id); throw e; }
}
