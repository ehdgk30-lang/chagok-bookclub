/**
 * 차곡차곡 BOOK CLUB 질문 API (Google Apps Script 웹 앱)
 * 배포 방법은 apps-script/README.md 를 보세요.
 * 모임 암호는 코드에 적지 않고 "프로젝트 설정 → 스크립트 속성"의 CLUB_PASS 에 넣습니다.
 */

var Q_SHEET = 'questions';
var L_SHEET = 'likes';
var Q_HEAD = ['id', 'createdAt', 'book', 'name', 'part', 'question', 'hidden', 'owner', 'discussed'];
var L_HEAD = ['qid', 'owner', 'createdAt'];
var MAX_PER_BOOK = 300;
var FAIL_LIMIT = 30;          // 10분 동안 암호 오류 허용 횟수
var FAIL_WINDOW = 600;        // 초

/** 처음 한 번 실행: 시트와 머리글을 만든다. */
function setup() {
  var ss = SpreadsheetApp.getActiveSpreadsheet();
  ensureSheet_(ss, Q_SHEET, Q_HEAD);
  ensureSheet_(ss, L_SHEET, L_HEAD);
  Logger.log('준비 완료' + (PropertiesService.getScriptProperties().getProperty('CLUB_PASS') ? ' (모임 암호 사용)' : ' (암호 없이 누구나 질문 가능)'));
}

function ensureSheet_(ss, name, head) {
  var sh = ss.getSheetByName(name);
  if (!sh) sh = ss.insertSheet(name);
  if (sh.getLastRow() === 0) {
    sh.getRange(1, 1, 1, head.length).setValues([head]).setFontWeight('bold');
    sh.setFrozenRows(1);
  }
  return sh;
}

function doGet() {
  return json_({ ok: true });
}

function doPost(e) {
  var body;
  try {
    body = JSON.parse((e && e.postData && e.postData.contents) || '{}');
  } catch (err) {
    return json_(fail_('INVALID', '요청 형식이 올바르지 않아요.'));
  }
  try {
    return json_(handle_(body || {}));
  } catch (err) {
    if (err && err.code) return json_(fail_(err.code, err.message));
    console.error(err);
    return json_(fail_('BUSY', '잠시 뒤 다시 시도해 주세요.'));
  }
}

function handle_(b) {
  var cache = CacheService.getScriptCache();
  var fails = +(cache.get('passfail') || 0);
  if (fails >= FAIL_LIMIT) return fail_('BUSY', '암호가 여러 번 틀려서 잠시 막아 두었어요. 10분 뒤 다시 시도해 주세요.');

  // CLUB_PASS를 비워 두면 누구나 바로 질문을 보고 쓸 수 있다. 값을 넣으면 암호를 묻는다.
  var pass = PropertiesService.getScriptProperties().getProperty('CLUB_PASS');
  if (pass && (typeof b.pass !== 'string' || b.pass !== pass)) {
    cache.put('passfail', String(fails + 1), FAIL_WINDOW);
    return fail_('BAD_PASS', '모임 암호가 맞지 않아요.');
  }

  if (typeof b.device !== 'string' || !/^[A-Za-z0-9-]{16,64}$/.test(b.device)) {
    return fail_('INVALID', '기기 정보가 올바르지 않아요. 페이지를 새로 고쳐 주세요.');
  }
  var owner = hash_(b.device);

  switch (b.action) {
    case 'list': return list_(b, owner);
    case 'add':
      // 한 기기에서 10분에 질문 10개까지 (도배 방지)
      var key = 'add:' + owner, n = +(cache.get(key) || 0);
      if (n >= 10) return fail_('BUSY', '질문을 너무 빨리 올리고 있어요. 10분 뒤 다시 올려 주세요.');
      var res = withLock_(function () { return add_(b, owner); });
      if (res.ok) cache.put(key, String(n + 1), 600);
      return res;
    case 'edit': return withLock_(function () { return edit_(b, owner); });
    case 'delete': return withLock_(function () { return del_(b, owner); });
    case 'like': return withLock_(function () { return like_(b, owner); });
  }
  return fail_('INVALID', '알 수 없는 요청이에요.');
}

/* ---------- 기능 ---------- */

function list_(b, owner) {
  var book = checkBook_(b.book);
  var qs = readQuestions_().filter(function (q) { return q.book === book && !q.hidden; });
  var likes = readLikes_();
  return { ok: true, items: qs.map(function (q) { return toItem_(q, likes, owner); }) };
}

function add_(b, owner) {
  var book = checkBook_(b.book);
  var name = checkText_(b.name, 20, '이름');
  var question = checkText_(b.question, 300, '질문');
  var part = checkPart_(b.part);
  var all = readQuestions_().filter(function (q) { return q.book === book && !q.hidden; });
  if (all.length >= MAX_PER_BOOK) return fail_('FULL', '이 책에는 질문을 더 올릴 수 없어요(최대 ' + MAX_PER_BOOK + '개). 진행자에게 알려 주세요.');
  if (all.some(function (q) { return q.name === name && q.question === question; })) {
    return fail_('DUPLICATE', '같은 이름으로 같은 질문이 이미 있어요.');
  }
  var q = {
    id: Utilities.getUuid().replace(/-/g, '').slice(0, 12),
    createdAt: new Date().toISOString(),
    book: book, name: name, part: part, question: question,
    hidden: false, owner: owner, discussed: ''
  };
  sheet_(Q_SHEET).appendRow([q.id, q.createdAt, q.book, safe_(q.name), q.part, safe_(q.question), false, q.owner, '']);
  return { ok: true, item: toItem_(q, [], owner) };
}

function edit_(b, owner) {
  var found = findQuestion_(b.id);
  var q = found.q;
  if (q.owner !== owner) return fail_('NOT_OWNER', '다른 기기에서 쓴 질문은 고칠 수 없어요.');
  var question = checkText_(b.question, 300, '질문');
  var part = checkPart_(b.part);
  var dup = readQuestions_().some(function (x) {
    return x.id !== q.id && x.book === q.book && !x.hidden && x.name === q.name && x.question === question;
  });
  if (dup) return fail_('DUPLICATE', '같은 이름으로 같은 질문이 이미 있어요.');
  var sh = sheet_(Q_SHEET);
  sh.getRange(found.row, 5).setValue(part);
  sh.getRange(found.row, 6).setValue(safe_(question));
  q.part = part; q.question = question;
  return { ok: true, item: toItem_(q, readLikes_(), owner) };
}

function del_(b, owner) {
  var found = findQuestion_(b.id);
  if (found.q.owner !== owner) return fail_('NOT_OWNER', '다른 기기에서 쓴 질문은 지울 수 없어요.');
  sheet_(Q_SHEET).getRange(found.row, 7).setValue(true);
  return { ok: true };
}

function like_(b, owner) {
  var found = findQuestion_(b.id);
  var sh = sheet_(L_SHEET);
  var rows = sh.getLastRow() > 1 ? sh.getRange(2, 1, sh.getLastRow() - 1, 2).getValues() : [];
  var mineRow = -1, count = 0;
  for (var i = 0; i < rows.length; i++) {
    if (String(rows[i][0]) !== found.q.id) continue;
    count++;
    if (String(rows[i][1]) === owner) mineRow = i + 2;
  }
  if (mineRow > 0) {
    sh.deleteRow(mineRow);
    return { ok: true, likes: count - 1, liked: false };
  }
  sh.appendRow([found.q.id, owner, new Date().toISOString()]);
  return { ok: true, likes: count + 1, liked: true };
}

/* ---------- 도우미 ---------- */

function readQuestions_() {
  var sh = sheet_(Q_SHEET);
  var n = sh.getLastRow() - 1;
  if (n < 1) return [];
  return sh.getRange(2, 1, n, Q_HEAD.length).getValues().map(function (r, i) {
    return {
      row: i + 2,
      id: String(r[0]),
      createdAt: r[1] instanceof Date ? r[1].toISOString() : String(r[1]),
      book: String(r[2]),
      name: unsafe_(String(r[3])),
      part: Number(r[4]),
      question: unsafe_(String(r[5])),
      hidden: r[6] === true || String(r[6]).toUpperCase() === 'TRUE',
      owner: String(r[7])
    };
  }).filter(function (q) { return q.id; });
}

function readLikes_() {
  var sh = sheet_(L_SHEET);
  var n = sh.getLastRow() - 1;
  if (n < 1) return [];
  return sh.getRange(2, 1, n, 2).getValues().map(function (r) { return { qid: String(r[0]), owner: String(r[1]) }; });
}

function findQuestion_(id) {
  if (typeof id !== 'string' || !/^[A-Za-z0-9_-]{1,40}$/.test(id)) throw err_('INVALID', '질문 번호가 올바르지 않아요.');
  var qs = readQuestions_();
  for (var i = 0; i < qs.length; i++) {
    if (qs[i].id === id && !qs[i].hidden) return { q: qs[i], row: qs[i].row };
  }
  throw err_('NOT_FOUND', '질문을 찾을 수 없어요. 이미 지워졌을 수 있어요.');
}

function toItem_(q, likes, owner) {
  var mine = likes.filter(function (l) { return l.qid === q.id; });
  return {
    id: q.id, createdAt: q.createdAt, name: q.name, part: q.part, question: q.question,
    likes: mine.length,
    liked: mine.some(function (l) { return l.owner === owner; }),
    mine: q.owner === owner
  };
}

function checkBook_(v) {
  if (typeof v !== 'string' || !/^[a-z0-9-]{1,60}$/.test(v)) throw err_('INVALID', '책 정보가 올바르지 않아요.');
  return v;
}

function checkText_(v, max, label) {
  var s = typeof v === 'string' ? v.replace(/\s+/g, ' ').trim() : '';
  if (!s) throw err_('INVALID', label + '을(를) 적어 주세요.');
  if (s.length > max) throw err_('INVALID', label + '은(는) ' + max + '자까지 쓸 수 있어요.');
  return s;
}

function checkPart_(v) {
  var n = Number(v);
  if (!Number.isInteger(n) || n < 0 || n > 99) throw err_('INVALID', '어느 부분 질문인지 골라 주세요.');
  return n;
}

// 수식 주입 방지: = + - @ 로 시작하면 ' 를 붙인다. (시트는 ' 를 표시하지 않고 값에서도 빼서 돌려준다)
function safe_(s) { return /^[=+\-@]/.test(s) ? "'" + s : s; }
function unsafe_(s) { return s; }

function hash_(s) {
  var raw = Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256, s, Utilities.Charset.UTF_8);
  return raw.map(function (b) { return ('0' + (b & 255).toString(16)).slice(-2); }).join('');
}

function withLock_(fn) {
  var lock = LockService.getScriptLock();
  if (!lock.tryLock(10000)) return fail_('BUSY', '사람이 많아요. 잠시 뒤 다시 시도해 주세요.');
  try { return fn(); } finally { lock.releaseLock(); }
}

function sheet_(name) {
  var sh = SpreadsheetApp.getActiveSpreadsheet().getSheetByName(name);
  if (!sh) throw err_('BUSY', '서버 준비가 덜 됐어요. 진행자에게 setup 실행을 부탁해 주세요.');
  return sh;
}

function err_(code, message) { var e = new Error(message); e.code = code; return e; }
function fail_(code, message) { return { ok: false, code: code, message: message }; }

function json_(obj) {
  return ContentService.createTextOutput(JSON.stringify(obj)).setMimeType(ContentService.MimeType.JSON);
}
