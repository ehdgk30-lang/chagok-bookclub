/* 질문 서버(Apps Script 웹 앱)와 주고받기. 주소는 assets/config.js 의 API_URL */
import { LS } from './util.js';

/* global API_URL */
export const API = (typeof API_URL === 'string' ? API_URL : '').trim();

export function device() {
  let d = LS.get('bc:device');
  if (!d || !/^[A-Za-z0-9-]{16,64}$/.test(d)) {
    d = (crypto.randomUUID ? crypto.randomUUID() : Array.from(crypto.getRandomValues(new Uint8Array(16)), (b) => b.toString(16).padStart(2, '0')).join(''));
    LS.set('bc:device', d);
  }
  return d;
}

/** 암호 칸이 필요한가: 서버가 암호를 요구했고 아직 저장된 암호가 없을 때 */
export const gated = () => !!API && LS.get('bc:needpass') === '1' && !LS.get('bc:pass');

export async function api(action, data = {}, pass = LS.get('bc:pass', '')) {
  if (!API) return { ok: false, code: 'NOAPI', message: '질문 서버가 연결되어 있지 않아요.' };
  const ctl = new AbortController();
  const t = setTimeout(() => ctl.abort(), 12000);
  try {
    const r = await fetch(API, {
      method: 'POST', redirect: 'follow', signal: ctl.signal,
      headers: { 'Content-Type': 'text/plain;charset=utf-8' },
      body: JSON.stringify({ action, pass, device: device(), hostPass: LS.get('bc:hostpass', ''), ...data }),
    });
    const j = await r.json();
    if (!j || typeof j !== 'object') throw new Error('bad');
    // 서버에 모임 암호가 설정돼 있을 때만 BAD_PASS가 온다. 그때부터 암호 칸을 보여준다.
    if (!j.ok && j.code === 'BAD_PASS') { LS.del('bc:pass'); LS.set('bc:needpass', '1'); }
    else if (j.ok) LS.del('bc:needpass');
    if (!j.ok && j.code === 'BAD_HOST') LS.del('bc:hostpass');
    if (!j.ok && typeof j.message !== 'string') j.message = '요청을 처리하지 못했어요.';
    return j;
  } catch (e) {
    return { ok: false, code: 'NET', message: e.name === 'AbortError' ? '서버 응답이 늦어요. 잠시 뒤 다시 시도해 주세요.' : '서버에 연결하지 못했어요. 인터넷 연결을 확인해 주세요.' };
  } finally { clearTimeout(t); }
}
