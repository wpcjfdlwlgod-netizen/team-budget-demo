/**
 * 팀 예산관리 — Apps Script (구글 시트 = DB)
 *
 * ⚠️ 가상 데이터 전용.
 *   이 웹앱은 "실행: 나 / 액세스: 모든 사용자"로 배포되므로
 *   웹앱 주소를 아는 사람은 누구나 읽고 쓸 수 있다. (prd.md 7장)
 */

// ───────────────────────── 설정 ─────────────────────────

const SHEET_BUDGET = '예산';
const SHEET_EXPENSE = '지출';
const SHEET_HISTORY = '변경이력';
const SHEET_USERS = '사용자';

const HEADERS = {
  [SHEET_BUDGET]: ['부서', '항목', '연간예산'],
  [SHEET_EXPENSE]: ['ID', '일자', '부서', '항목', '금액', '내용', '작성자', '상태', '수정일시'],
  [SHEET_HISTORY]: ['일시', '작업', '대상ID', '이전값', '새값'],
  [SHEET_USERS]: ['아이디', '비밀번호해시', '솔트', '부서', '권한', '가입일시'],
};

// ── 로그인 (prd.md 9장)
// ⚠️ admin / admin 은 사용자가 요청한 기본 관리자 계정이다. 공개 저장소에 적혀 있으므로 누구나 아는 값이다 (prd.md 7장 5번).
const ROLE_ADMIN = 'admin';
const ROLE_USER = 'user';
const ADMIN_DEPT = '전체';
const DEFAULT_ADMIN_ID = 'admin';
const DEFAULT_ADMIN_PASSWORD = 'admin';
const SESSION_TTL_SEC = 21600;   // 세션 유지 6시간 (요청마다 연장)
const HASH_ROUNDS = 200;         // 비밀번호 해시 반복 횟수
const LOGIN_MAX_FAIL = 5;        // 같은 아이디 연속 실패 허용 횟수
const LOGIN_LOCK_SEC = 300;      // 초과 시 잠금 시간
const USER_TEXT_COLS = [1, 2, 3, 4, 5, 6];

const STATUS_ACTIVE = '정상';
const STATUS_DELETED = '삭제';

const BUDGET_YEAR = '2026';    // 대상 연도 (prd.md Q3)
const MAX_MEMO = 200;          // 내용 최대 길이
const MAX_AUTHOR = 30;         // 작성자 최대 길이
const MAX_AMOUNT = 9999999999; // 금액 상한 (오타 방지용)
const LOCK_WAIT_MS = 10000;    // 잠금 대기 시간

// 지출 시트 열 서식 (1부터 시작하는 열 번호)
const EXPENSE_TEXT_COLS = [1, 2, 3, 4, 6, 7, 8, 9];
const EXPENSE_MONEY_COLS = [5];
const HISTORY_TEXT_COLS = [1, 2, 3, 4, 5];

// ─────────────────────── 가상 데이터 ───────────────────────

const DEMO_BUDGETS = [
  // 부서, 항목, 연간예산
  ['기획팀', '회의비', 1000000],
  ['기획팀', '출장비', 2000000],
  ['기획팀', '교육비', 1500000],
  ['기획팀', '소모품비', 600000],
  ['개발팀', '회의비', 800000],
  ['개발팀', '출장비', 1500000],
  ['개발팀', '교육비', 3000000],
  ['개발팀', '소모품비', 1000000],
  ['영업팀', '회의비', 1500000],
  ['영업팀', '출장비', 3000000],
  ['영업팀', '교육비', 1000000],
  ['영업팀', '소모품비', 500000],
];

// 일자, 부서, 항목, 금액, 내용, 작성자
// 확인용 설계: 영업팀 출장비 = 3,190,000 (106%, 예산 초과)
//              개발팀 교육비 = 2,800,000 (93%, 주의)
const DEMO_EXPENSES = [
  ['2026-01-08', '기획팀', '회의비', 85000, '신년 기획회의 다과', '가상사용자1'],
  ['2026-01-21', '기획팀', '소모품비', 42000, '사무용품 구입', '가상사용자2'],
  ['2026-02-11', '기획팀', '출장비', 320000, '부산 협력사 방문', '가상사용자1'],
  ['2026-03-05', '기획팀', '교육비', 450000, '기획 역량 교육', '가상사용자3'],
  ['2026-04-16', '기획팀', '회의비', 120000, '분기 전략회의 식대', '가상사용자2'],
  ['2026-05-20', '기획팀', '출장비', 280000, '대전 행사 참석', '가상사용자3'],
  ['2026-06-10', '기획팀', '소모품비', 65000, '프린터 토너', '가상사용자1'],
  ['2026-07-14', '기획팀', '교육비', 380000, '데이터 분석 강의', '가상사용자2'],
  ['2026-09-03', '기획팀', '회의비', 95000, '하반기 워크숍 다과', '가상사용자3'],
  ['2026-10-22', '기획팀', '출장비', 410000, '광주 현장 조사', '가상사용자1'],

  ['2026-01-15', '개발팀', '교육비', 1200000, '클라우드 자격증 과정', '가상사용자4'],
  ['2026-02-03', '개발팀', '소모품비', 180000, '키보드·마우스 교체', '가상사용자5'],
  ['2026-02-25', '개발팀', '회의비', 70000, '스프린트 회고 다과', '가상사용자4'],
  ['2026-03-18', '개발팀', '출장비', 350000, '판교 컨퍼런스 참석', '가상사용자6'],
  ['2026-04-09', '개발팀', '교육비', 990000, '보안 교육', '가상사용자5'],
  ['2026-05-13', '개발팀', '소모품비', 240000, '모니터 케이블·허브', '가상사용자6'],
  ['2026-06-24', '개발팀', '회의비', 110000, '아키텍처 리뷰 식대', '가상사용자4'],
  ['2026-08-06', '개발팀', '교육비', 610000, '온라인 강의 구독', '가상사용자5'],
  ['2026-09-17', '개발팀', '출장비', 290000, '서울 고객사 미팅', '가상사용자6'],
  ['2026-11-05', '개발팀', '소모품비', 130000, '사무용품 구입', '가상사용자4'],

  ['2026-01-12', '영업팀', '출장비', 850000, '제주 거래처 방문', '가상사용자7'],
  ['2026-02-09', '영업팀', '회의비', 230000, '거래처 미팅 식대', '가상사용자8'],
  ['2026-03-11', '영업팀', '출장비', 920000, '해외 전시회 참가', '가상사용자9'],
  ['2026-04-02', '영업팀', '소모품비', 75000, '명함 제작', '가상사용자7'],
  ['2026-05-07', '영업팀', '교육비', 300000, '협상 스킬 교육', '가상사용자8'],
  ['2026-06-18', '영업팀', '출장비', 780000, '부산·울산 순회 영업', '가상사용자9'],
  ['2026-07-23', '영업팀', '회의비', 180000, '분기 실적회의 다과', '가상사용자7'],
  ['2026-08-27', '영업팀', '출장비', 640000, '대구 신규 거래처 방문', '가상사용자8'],
  ['2026-10-08', '영업팀', '소모품비', 98000, '홍보물 인쇄', '가상사용자9'],
  ['2026-11-19', '영업팀', '교육비', 250000, '고객응대 교육', '가상사용자7'],
];

// ─────────────────────── 시트 초기화 ───────────────────────

/**
 * 시트 3개를 만들고 가상 데이터를 넣는다.
 * 이미 데이터가 있는 시트가 하나라도 있으면 아무것도 바꾸지 않고 중단한다.
 * (편집기에서 직접 실행하는 함수)
 */
function setupSheets() {
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  const hasData = Object.keys(HEADERS).filter(function (name) {
    const sh = ss.getSheetByName(name);
    return sh && sh.getLastRow() > 1;
  });
  if (hasData.length > 0) {
    const msg = '이미 데이터가 있는 시트가 있어 중단했습니다: ' + hasData.join(', ') +
      '\n처음부터 다시 만들려면 resetSheetsForce 를 실행하세요. (기존 데이터가 모두 지워집니다)';
    Logger.log(msg);
    throw new Error(msg);
  }
  buildSheets_(ss);
}

/**
 * ⚠️ 세 시트의 기존 내용을 모두 지우고 가상 데이터로 다시 만든다.
 */
function resetSheetsForce() {
  buildSheets_(SpreadsheetApp.getActiveSpreadsheet());
}

function buildSheets_(ss) {
  const now = nowString_();

  // 예산
  writeTable_(getOrCreateSheet_(ss, SHEET_BUDGET), HEADERS[SHEET_BUDGET], DEMO_BUDGETS, {
    textCols: [1, 2],
    moneyCols: [3],
  });

  // 지출
  const expenseRows = DEMO_EXPENSES.map(function (e, i) {
    return [makeId_(i + 1), e[0], e[1], e[2], e[3], e[4], e[5], STATUS_ACTIVE, now];
  });
  writeTable_(getOrCreateSheet_(ss, SHEET_EXPENSE), HEADERS[SHEET_EXPENSE], expenseRows, {
    textCols: EXPENSE_TEXT_COLS,
    moneyCols: EXPENSE_MONEY_COLS,
  });

  // 변경이력 (머리글만)
  writeTable_(getOrCreateSheet_(ss, SHEET_HISTORY), HEADERS[SHEET_HISTORY], [], {
    textCols: HISTORY_TEXT_COLS,
    moneyCols: [],
  });

  // 사용자 (기본 관리자만)
  writeTable_(getOrCreateSheet_(ss, SHEET_USERS), HEADERS[SHEET_USERS], [defaultAdminRow_()], {
    textCols: USER_TEXT_COLS,
    moneyCols: [],
  });

  // 시트 순서 정리 + 비어 있는 기본 시트(시트1/Sheet1) 제거
  [SHEET_BUDGET, SHEET_EXPENSE, SHEET_HISTORY, SHEET_USERS].forEach(function (name, i) {
    ss.setActiveSheet(ss.getSheetByName(name));
    ss.moveActiveSheet(i + 1);
  });
  removeEmptyDefaultSheets_(ss);

  Logger.log('초기화 완료 — 예산 %s줄, 지출 %s건, 변경이력 0건, 사용자 1명(admin)', DEMO_BUDGETS.length, expenseRows.length);
}

function writeTable_(sh, headers, rows, opts) {
  sh.clear();
  const width = headers.length;
  const maxRows = sh.getMaxRows();

  // 문자열 칸은 서식을 '일반 텍스트'로 고정 (날짜·ID가 자동 변환되지 않도록)
  opts.textCols.forEach(function (c) {
    sh.getRange(1, c, maxRows, 1).setNumberFormat('@');
  });

  sh.getRange(1, 1, 1, width).setValues([headers])
    .setFontWeight('bold')
    .setBackground('#f1f3f4');
  if (rows.length > 0) {
    sh.getRange(2, 1, rows.length, width).setValues(rows);
  }
  opts.moneyCols.forEach(function (c) {
    sh.getRange(2, c, maxRows - 1, 1).setNumberFormat('#,##0');
  });

  sh.setFrozenRows(1);
  sh.autoResizeColumns(1, width);
}

function getOrCreateSheet_(ss, name) {
  return ss.getSheetByName(name) || ss.insertSheet(name);
}

function removeEmptyDefaultSheets_(ss) {
  ss.getSheets().forEach(function (sh) {
    const isOurs = Object.prototype.hasOwnProperty.call(HEADERS, sh.getName());
    const isDefaultName = /^(시트|Sheet)\d+$/.test(sh.getName());
    const isEmpty = sh.getLastRow() === 0 && sh.getLastColumn() === 0;
    if (!isOurs && isDefaultName && isEmpty && ss.getSheets().length > 1) {
      ss.deleteSheet(sh);
    }
  });
}

// ───────────────────────── 웹앱 API ─────────────────────────
//
// 요청: POST, Content-Type: text/plain, 본문 = JSON 문자열 { action, ...인자 }
// 응답: { ok: true, data, warnings } 또는 { ok: false, error }

// access: public = 누구나, user = 로그인 필요, admin = 관리자만
const ACTIONS = {
  depts: { fn: apiDepts_, access: 'public' },
  signup: { fn: apiSignup_, access: 'public' },
  login: { fn: apiLogin_, access: 'public' },
  me: { fn: apiMe_, access: 'user' },
  logout: { fn: apiLogout_, access: 'user' },
  meta: { fn: apiMeta_, access: 'user' },
  list: { fn: apiList_, access: 'user' },
  summary: { fn: apiSummary_, access: 'user' },
  history: { fn: apiHistory_, access: 'user' },
  create: { fn: apiCreate_, access: 'admin' },
  update: { fn: apiUpdate_, access: 'admin' },
  delete: { fn: apiDelete_, access: 'admin' },
};

function doPost(e) {
  let out;
  try {
    const req = parseRequest_(e);
    const def = Object.prototype.hasOwnProperty.call(ACTIONS, req.action) ? ACTIONS[req.action] : null;
    if (!def) throw userError_('알 수 없는 요청입니다: ' + req.action);
    let session = null;
    if (def.access !== 'public') {
      session = getSession_(req.token);
      if (def.access === 'admin' && session.role !== ROLE_ADMIN) throw userError_('관리자만 할 수 있는 작업입니다.');
    }
    const result = def.fn(req, session);
    out = { ok: true, data: result.data, warnings: result.warnings || [] };
  } catch (err) {
    if (!err.isUser) console.error(err && err.stack ? err.stack : err);
    out = { ok: false, error: err.isUser ? err.message : '서버 오류: ' + err.message };
    if (err.code) out.code = err.code;
  }
  return json_(out);
}

// ───────────────────────── 로그인·회원가입 ─────────────────────────

// ── depts: 가입 화면용 부서 목록 (로그인 전)
function apiDepts_() {
  return { data: unique_(readBudgets_().map(function (b) { return b.dept; })) };
}

// ── signup: 아이디·비밀번호·부서로 가입 → 바로 로그인 세션
function apiSignup_(req) {
  const id = cleanText_(req.id).toLowerCase();
  if (!/^[a-z0-9_]{3,20}$/.test(id)) throw userError_('아이디는 영문 소문자·숫자·_ 로 3~20자 입력하세요.');
  const password = typeof req.password === 'string' ? req.password : '';
  if (password.length < 4 || password.length > 64) throw userError_('비밀번호는 4~64자로 입력하세요.');
  const dept = cleanText_(req.dept);
  if (apiDepts_().data.indexOf(dept) < 0) throw userError_('부서를 선택하세요.');

  const sh = ensureUsersSheet_();
  return withLock_(function () {
    if (readUsers_().some(function (u) { return u.id === id; })) throw userError_('이미 사용 중인 아이디입니다.');
    writeRow_(sh, sh.getLastRow() + 1, makeUserRow_(id, password, dept, ROLE_USER), USER_TEXT_COLS, []);
    SpreadsheetApp.flush();
    return { data: createSession_({ id: id, dept: dept, role: ROLE_USER }) };
  });
}

// ── login: 아이디·비밀번호 확인 → 세션 토큰
function apiLogin_(req) {
  const id = cleanText_(req.id).toLowerCase();
  const password = typeof req.password === 'string' ? req.password : '';
  if (!id || !password) throw userError_('아이디와 비밀번호를 입력하세요.');

  const cache = CacheService.getScriptCache();
  const failKey = 'fail:' + id;
  const fails = Number(cache.get(failKey) || 0);
  if (fails >= LOGIN_MAX_FAIL) throw userError_('로그인 실패가 많아 잠시 잠겼습니다. 5분 뒤 다시 시도하세요.');

  ensureUsersSheet_();
  const user = readUsers_().filter(function (u) { return u.id === id; })[0];
  if (!user || hashPassword_(password, user.salt) !== user.hash) {
    cache.put(failKey, String(fails + 1), LOGIN_LOCK_SEC);
    throw userError_('아이디 또는 비밀번호가 올바르지 않습니다.');
  }
  cache.remove(failKey);
  return { data: createSession_(user) };
}

function apiMe_(req, session) {
  return { data: session };
}

function apiLogout_(req) {
  CacheService.getScriptCache().remove('sess:' + req.token);
  return { data: true };
}

/** 세션 만들기: 임의 토큰 → CacheService 에 { id, dept, role } 보관 */
function createSession_(user) {
  const session = { id: user.id, dept: user.dept, role: user.role };
  const token = (Utilities.getUuid() + Utilities.getUuid()).replace(/-/g, '');
  CacheService.getScriptCache().put('sess:' + token, JSON.stringify(session), SESSION_TTL_SEC);
  return Object.assign({ token: token }, session);
}

/** 토큰 확인. 없거나 만료되면 code:'AUTH' 오류 → 화면이 로그인 화면으로 돌아간다 */
function getSession_(token) {
  if (typeof token !== 'string' || !/^[0-9a-f]{64}$/.test(token)) throw authError_('로그인이 필요합니다.');
  const cache = CacheService.getScriptCache();
  const raw = cache.get('sess:' + token);
  if (!raw) throw authError_('로그인이 만료되었습니다. 다시 로그인하세요.');
  cache.put('sess:' + token, raw, SESSION_TTL_SEC); // 사용할 때마다 연장
  return Object.assign({ token: token }, JSON.parse(raw));
}

function isAdmin_(session) {
  return !!session && session.role === ROLE_ADMIN;
}

/** 사용자 시트가 없거나 비어 있으면 만들고 기본 관리자(admin/admin)를 넣는다 */
function ensureUsersSheet_() {
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  const existing = ss.getSheetByName(SHEET_USERS);
  if (existing && existing.getLastRow() >= 2) return existing;
  return withLock_(function () {
    let sh = ss.getSheetByName(SHEET_USERS);
    if (sh && sh.getLastRow() >= 2) return sh;
    sh = sh || ss.insertSheet(SHEET_USERS);
    writeTable_(sh, HEADERS[SHEET_USERS], [defaultAdminRow_()], { textCols: USER_TEXT_COLS, moneyCols: [] });
    SpreadsheetApp.flush();
    return sh;
  });
}

function defaultAdminRow_() {
  return makeUserRow_(DEFAULT_ADMIN_ID, DEFAULT_ADMIN_PASSWORD, ADMIN_DEPT, ROLE_ADMIN);
}

function makeUserRow_(id, password, dept, role) {
  const salt = Utilities.getUuid();
  return [id, hashPassword_(password, salt), salt, dept, role, nowString_()];
}

function readUsers_() {
  const sh = getSheet_(SHEET_USERS);
  if (sh.getLastRow() < 2) return [];
  return sh.getRange(2, 1, sh.getLastRow() - 1, HEADERS[SHEET_USERS].length).getValues()
    .map(function (v, i) {
      return {
        row: i + 2,
        id: String(v[0]).trim().toLowerCase(),
        hash: String(v[1]).trim(),
        salt: String(v[2]).trim(),
        dept: String(v[3]).trim(),
        role: String(v[4]).trim() === ROLE_ADMIN ? ROLE_ADMIN : ROLE_USER,
      };
    })
    .filter(function (u) { return u.id; });
}

/** 비밀번호 해시: SHA-256(솔트:비밀번호) 를 여러 번 반복 */
function hashPassword_(password, salt) {
  let h = salt + ':' + password;
  for (let i = 0; i < HASH_ROUNDS; i++) {
    const bytes = Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256, h, Utilities.Charset.UTF_8);
    h = bytes.map(function (b) { return ('0' + (b & 0xff).toString(16)).slice(-2); }).join('');
  }
  return h;
}

function authError_(message) {
  const err = userError_(message);
  err.code = 'AUTH';
  return err;
}

/** 주소가 살아 있는지 브라우저로 열어 확인하는 용도 */
function doGet() {
  return json_({ ok: true, data: { message: '팀 예산관리 API 입니다. POST 로 요청하세요.' }, warnings: [] });
}

function parseRequest_(e) {
  if (!e || !e.postData || !e.postData.contents) throw userError_('요청 본문이 비어 있습니다.');
  let req;
  try {
    req = JSON.parse(e.postData.contents);
  } catch (err) {
    throw userError_('요청 본문이 올바른 JSON 이 아닙니다.');
  }
  if (!req || typeof req !== 'object' || Array.isArray(req)) throw userError_('요청 형식이 올바르지 않습니다.');
  if (typeof req.action !== 'string' || !req.action) throw userError_('action 이 필요합니다.');
  return req;
}

// ── meta: 부서·항목 목록 (드롭다운용). 일반 사용자는 자기 부서만.
function apiMeta_(req, session) {
  const budgets = readBudgets_();
  const depts = unique_(budgets.map(function (b) { return b.dept; }));
  return {
    data: {
      depts: isAdmin_(session) ? depts : depts.filter(function (d) { return d === session.dept; }),
      items: unique_(budgets.map(function (b) { return b.item; })),
    },
  };
}

// ── list: 지출 목록 (필터: dept, item, from, to, includeDeleted)
function apiList_(req, session) {
  const f = readFilter_(req, session);
  const rows = readExpenses_()
    .filter(function (x) { return matchFilter_(x, f) && (f.includeDeleted || x.status === STATUS_ACTIVE); })
    .sort(function (a, b) {
      if (a.date !== b.date) return a.date < b.date ? 1 : -1;
      return a.id < b.id ? 1 : -1;
    })
    .map(publicExpense_);
  return { data: rows };
}

// ── summary: 항목별 예산 대비 집행률 (필터: dept, item, from, to)
//    예산은 연간 고정값, 기간 필터는 집행액에만 적용한다.
function apiSummary_(req, session) {
  const f = readFilter_(req, session);
  const budgets = readBudgets_().filter(function (b) {
    return (!f.dept || b.dept === f.dept) && (!f.item || b.item === f.item);
  });
  const spentByKey = {}; // '부서|항목' → 집행액
  readExpenses_().forEach(function (x) {
    if (x.status !== STATUS_ACTIVE || !matchFilter_(x, f)) return;
    const key = x.dept + '|' + x.item;
    spentByKey[key] = (spentByKey[key] || 0) + x.amount;
  });

  const items = unique_(budgets.map(function (b) { return b.item; }));
  const rows = items.map(function (item) {
    let budget = 0;
    let spent = 0;
    const overDepts = []; // 이 항목에서 부서 단위로 예산을 넘긴 부서 (전체 합계에 가려지지 않도록)
    budgets.forEach(function (b) {
      if (b.item !== item) return;
      const s = spentByKey[b.dept + '|' + item] || 0;
      budget += b.budget;
      spent += s;
      if (s > b.budget) overDepts.push(b.dept);
    });
    return makeSummaryRow_(item, budget, spent, overDepts);
  });

  const total = makeSummaryRow_('합계',
    rows.reduce(function (s, r) { return s + r.budget; }, 0),
    rows.reduce(function (s, r) { return s + r.spent; }, 0),
    []);

  return { data: { rows: rows, total: total, note: '예산은 연간 기준이며, 기간 필터는 집행액에만 적용됩니다.' } };
}

function makeSummaryRow_(item, budget, spent, overDepts) {
  const rate = budget > 0 ? Math.round((spent / budget) * 1000) / 10 : null;
  let level = 'ok';
  if (rate === null ? spent > 0 : rate > 100) level = 'over';
  else if (rate !== null && rate >= 90) level = 'warn';
  return { item: item, budget: budget, spent: spent, remaining: budget - spent, rate: rate, level: level, overDepts: overDepts };
}

// ── history: 변경이력 (필터: id, limit) 최근 순. 일반 사용자는 자기 부서 지출의 이력만.
function apiHistory_(req, session) {
  const ownDept = isAdmin_(session) ? '' : session.dept;
  const id = req.id ? String(req.id).trim() : '';
  let limit = req.limit === undefined ? 50 : Number(req.limit);
  if (!Number.isInteger(limit) || limit < 1) throw userError_('limit 은 1 이상의 정수여야 합니다.');
  limit = Math.min(limit, 500);

  const sh = getSheet_(SHEET_HISTORY);
  const values = sh.getLastRow() > 1 ? sh.getRange(2, 1, sh.getLastRow() - 1, HEADERS[SHEET_HISTORY].length).getValues() : [];
  const rows = [];
  for (let i = values.length - 1; i >= 0 && rows.length < limit; i--) {
    const v = values[i];
    if (id && String(v[2]) !== id) continue;
    const before = parseJsonCell_(v[3]);
    const after = parseJsonCell_(v[4]);
    if (ownDept && !((before && before.dept === ownDept) || (after && after.dept === ownDept))) continue;
    rows.push({
      at: toDateTimeStr_(v[0]),
      action: String(v[1]),
      targetId: String(v[2]),
      before: before,
      after: after,
    });
  }
  return { data: rows };
}

// ── create: 지출 등록
//    검증 → 잠금 → ID 발급 → 지출 추가 → 변경이력 추가 → 예산 초과 경고
function apiCreate_(req) {
  const budgets = readBudgets_();
  const input = validateExpenseInput_(req, budgets);

  return withLock_(function () {
    const sh = getSheet_(SHEET_EXPENSE);
    const expenses = readExpenses_(); // 잠금 안에서 다시 읽어야 ID·합계가 정확하다
    const now = nowString_();
    const rec = {
      id: makeId_(nextIdNumber_(expenses)),
      date: input.date,
      dept: input.dept,
      item: input.item,
      amount: input.amount,
      memo: input.memo,
      author: input.author,
      status: STATUS_ACTIVE,
      updatedAt: now,
    };
    writeRow_(sh, sh.getLastRow() + 1, expenseToRow_(rec), EXPENSE_TEXT_COLS, EXPENSE_MONEY_COLS);
    appendHistory_('등록', rec.id, null, publicExpense_(rec), now);
    SpreadsheetApp.flush();

    return {
      data: publicExpense_(rec),
      warnings: budgetWarnings_(expenses.concat([rec]), budgets, rec.dept, rec.item),
    };
  });
}

// ── update: 지출 수정
//    요청에 모든 필드(date, dept, item, amount, memo, author)를 담아 보낸다. ID·상태·수정일시는 바꿀 수 없다.
//    검증 → 잠금 → 대상 확인(존재·정상 상태) → 행 갱신 → 변경이력(이전값·새값) → 예산 초과 경고
function apiUpdate_(req) {
  const id = cleanText_(req.id);
  if (!id) throw userError_('수정할 지출 ID 가 필요합니다.');
  const budgets = readBudgets_();
  const input = validateExpenseInput_(req, budgets);

  return withLock_(function () {
    const sh = getSheet_(SHEET_EXPENSE);
    const expenses = readExpenses_();
    const old = findExpense_(expenses, id);

    const changed = ['date', 'dept', 'item', 'amount', 'memo', 'author'].some(function (k) {
      return old[k] !== input[k];
    });
    if (!changed) throw userError_('바뀐 내용이 없습니다.');

    const rec = Object.assign({}, old, input, { updatedAt: nowString_() });
    writeRow_(sh, old.row, expenseToRow_(rec), EXPENSE_TEXT_COLS, EXPENSE_MONEY_COLS);
    appendHistory_('수정', id, publicExpense_(old), publicExpense_(rec), rec.updatedAt);
    SpreadsheetApp.flush();

    const after = expenses.map(function (x) { return x.id === id ? rec : x; });
    return {
      data: publicExpense_(rec),
      warnings: budgetWarnings_(after, budgets, rec.dept, rec.item),
    };
  });
}

// ── delete: 지출 삭제 (행을 지우지 않고 상태만 '삭제'로 바꾼다)
//    잠금 → 대상 확인(존재·정상 상태) → 상태·수정일시 갱신 → 변경이력(이전값·새값)
function apiDelete_(req) {
  const id = cleanText_(req.id);
  if (!id) throw userError_('삭제할 지출 ID 가 필요합니다.');

  return withLock_(function () {
    const sh = getSheet_(SHEET_EXPENSE);
    const old = findExpense_(readExpenses_(), id);
    const rec = Object.assign({}, old, { status: STATUS_DELETED, updatedAt: nowString_() });
    writeRow_(sh, old.row, expenseToRow_(rec), EXPENSE_TEXT_COLS, EXPENSE_MONEY_COLS);
    appendHistory_('삭제', id, publicExpense_(old), publicExpense_(rec), rec.updatedAt);
    SpreadsheetApp.flush();
    return { data: publicExpense_(rec) };
  });
}

/** 수정·삭제 대상 찾기. 없거나 이미 삭제된 건이면 사용자용 오류. */
function findExpense_(expenses, id) {
  const found = expenses.filter(function (x) { return x.id === id; })[0];
  if (!found) throw userError_('지출을 찾을 수 없습니다: ' + id);
  if (found.status === STATUS_DELETED) throw userError_('삭제된 지출은 수정·삭제할 수 없습니다: ' + id);
  return found;
}

// ───────────────────────── 검증 ─────────────────────────

/** 등록·수정 입력 검증. 통과하면 정리된 값을 돌려주고, 아니면 사용자용 오류를 던진다. */
function validateExpenseInput_(req, budgets) {
  const date = cleanText_(req.date);
  if (!isValidDate_(date)) throw userError_('일자를 yyyy-MM-dd 형식으로 입력하세요.');
  if (date.slice(0, 4) !== BUDGET_YEAR) throw userError_(BUDGET_YEAR + '년 날짜만 입력할 수 있습니다.');

  const dept = cleanText_(req.dept);
  const item = cleanText_(req.item);
  if (!dept) throw userError_('부서를 선택하세요.');
  if (!item) throw userError_('항목을 선택하세요.');
  const known = budgets.some(function (b) { return b.dept === dept && b.item === item; });
  if (!known) {
    if (!budgets.some(function (b) { return b.dept === dept; })) throw userError_('등록되지 않은 부서입니다: ' + dept);
    if (!budgets.some(function (b) { return b.item === item; })) throw userError_('등록되지 않은 항목입니다: ' + item);
    throw userError_(dept + '에는 ' + item + ' 예산이 없습니다.');
  }

  const amount = parseAmount_(req.amount);

  const memo = cleanText_(req.memo);
  if (memo.length > MAX_MEMO) throw userError_('내용은 ' + MAX_MEMO + '자 이하로 입력하세요.');

  const author = cleanText_(req.author);
  if (!author) throw userError_('작성자를 입력하세요.');
  if (author.length > MAX_AUTHOR) throw userError_('작성자는 ' + MAX_AUTHOR + '자 이하로 입력하세요.');

  return { date: date, dept: dept, item: item, amount: amount, memo: memo, author: author };
}

/** 금액: 0보다 큰 정수(원 단위)만 받는다. 숫자 또는 숫자만 있는 문자열 허용. */
function parseAmount_(v) {
  let n;
  if (typeof v === 'number') n = v;
  else if (typeof v === 'string' && /^\s*\d+\s*$/.test(v)) n = Number(v);
  else throw userError_('금액은 숫자로 입력하세요.');
  if (!Number.isInteger(n)) throw userError_('금액은 원 단위 정수로 입력하세요.');
  if (n <= 0) throw userError_('금액은 0보다 커야 합니다.');
  if (n > MAX_AMOUNT) throw userError_('금액이 너무 큽니다.');
  return n;
}

/** 문자열로 바꾸고, 제어문자를 지우고, 앞뒤 공백을 없앤다. */
function cleanText_(v) {
  if (v === undefined || v === null) return '';
  return String(v).replace(/[\u0000-\u001f\u007f]/g, ' ').trim();
}

/** 저장 후 해당 부서·항목의 연간 집행액이 예산을 넘으면 경고 문구를 만든다. */
function budgetWarnings_(expenses, budgets, dept, item) {
  const b = budgets.filter(function (x) { return x.dept === dept && x.item === item; })[0];
  if (!b) return [];
  const spent = expenses.reduce(function (s, x) {
    return x.status === STATUS_ACTIVE && x.dept === dept && x.item === item ? s + x.amount : s;
  }, 0);
  if (spent <= b.budget) return [];
  const rate = b.budget > 0 ? ' (' + (Math.round((spent / b.budget) * 1000) / 10).toFixed(1) + '%)' : '';
  return [dept + ' ' + item + ' 예산 초과: 집행 ' + comma_(spent) + '원 / 예산 ' + comma_(b.budget) + '원' + rate +
    ', ' + comma_(spent - b.budget) + '원 초과'];
}

// ───────────────────────── 시트 쓰기 ─────────────────────────

/** 시트 변경은 모두 이 잠금 안에서 한다. 못 얻으면 사용자에게 다시 시도하라고 알린다. */
function withLock_(fn) {
  const lock = LockService.getScriptLock();
  if (!lock.tryLock(LOCK_WAIT_MS)) {
    throw userError_('다른 사람이 저장 중입니다. 잠시 후 다시 시도하세요.');
  }
  try {
    return fn();
  } finally {
    lock.releaseLock();
  }
}

/** 한 줄 쓰기. 서식을 먼저 정해 날짜·ID 가 자동 변환되지 않게 한다. */
function writeRow_(sh, row, values, textCols, moneyCols) {
  if (row > sh.getMaxRows()) sh.insertRowsAfter(sh.getMaxRows(), row - sh.getMaxRows() + 100);
  textCols.forEach(function (c) { sh.getRange(row, c).setNumberFormat('@'); });
  moneyCols.forEach(function (c) { sh.getRange(row, c).setNumberFormat('#,##0'); });
  sh.getRange(row, 1, 1, values.length).setValues([values]);
}

function expenseToRow_(x) {
  return [x.id, x.date, x.dept, x.item, x.amount, sheetSafe_(x.memo), sheetSafe_(x.author), x.status, x.updatedAt];
}

/** 변경이력은 추가만 한다. before/after 는 지출 한 건(객체) 또는 null. */
function appendHistory_(action, id, before, after, now) {
  const sh = getSheet_(SHEET_HISTORY);
  writeRow_(sh, sh.getLastRow() + 1, [
    now,
    action,
    id,
    before ? JSON.stringify(before) : '',
    after ? JSON.stringify(after) : '',
  ], HISTORY_TEXT_COLS, []);
}

function nextIdNumber_(expenses) {
  return expenses.reduce(function (max, x) {
    const m = /^E(\d+)$/.exec(x.id);
    return m ? Math.max(max, Number(m[1])) : max;
  }, 0) + 1;
}

/**
 * 수식 주입 방지: = + - @ 로 시작하는 문자열은 시트가 수식으로 해석할 수 있으므로 앞에 ' 를 붙인다.
 * 읽을 때는 sheetUnsafe_ 로 되돌린다.
 */
function sheetSafe_(s) {
  return /^[=+\-@]/.test(s) ? "'" + s : s;
}

function sheetUnsafe_(s) {
  return /^'[=+\-@]/.test(s) ? s.slice(1) : s;
}

// ───────────────────────── 시트 읽기 ─────────────────────────

function readBudgets_() {
  const sh = getSheet_(SHEET_BUDGET);
  if (sh.getLastRow() < 2) return [];
  return sh.getRange(2, 1, sh.getLastRow() - 1, 3).getValues()
    .filter(function (v) { return String(v[0]).trim() && String(v[1]).trim(); })
    .map(function (v) {
      return { dept: String(v[0]).trim(), item: String(v[1]).trim(), budget: Number(v[2]) || 0 };
    });
}

/** 지출 시트 전체. row 는 시트의 실제 행 번호 (수정·삭제 단계에서 사용) */
function readExpenses_() {
  const sh = getSheet_(SHEET_EXPENSE);
  if (sh.getLastRow() < 2) return [];
  return sh.getRange(2, 1, sh.getLastRow() - 1, HEADERS[SHEET_EXPENSE].length).getValues()
    .map(function (v, i) {
      return {
        row: i + 2,
        id: String(v[0]).trim(),
        date: toDateStr_(v[1]),
        dept: String(v[2]).trim(),
        item: String(v[3]).trim(),
        amount: Number(v[4]) || 0,
        memo: sheetUnsafe_(String(v[5])),
        author: sheetUnsafe_(String(v[6])),
        status: String(v[7]).trim(),
        updatedAt: toDateTimeStr_(v[8]),
      };
    })
    .filter(function (x) { return x.id; });
}

function publicExpense_(x) {
  return {
    id: x.id, date: x.date, dept: x.dept, item: x.item, amount: x.amount,
    memo: x.memo, author: x.author, status: x.status, updatedAt: x.updatedAt,
  };
}

// ───────────────────────── 필터 ─────────────────────────

/** 조회 필터. 일반 사용자는 요청한 부서를 무시하고 자기 부서로 고정한다 (서버에서 강제). */
function readFilter_(req, session) {
  const f = {
    dept: session && !isAdmin_(session) ? session.dept : (req.dept ? String(req.dept).trim() : ''),
    item: req.item ? String(req.item).trim() : '',
    from: req.from ? String(req.from).trim() : '',
    to: req.to ? String(req.to).trim() : '',
    includeDeleted: req.includeDeleted === true,
  };
  if (f.from && !isValidDate_(f.from)) throw userError_('시작일 형식이 올바르지 않습니다 (yyyy-MM-dd).');
  if (f.to && !isValidDate_(f.to)) throw userError_('종료일 형식이 올바르지 않습니다 (yyyy-MM-dd).');
  if (f.from && f.to && f.from > f.to) throw userError_('시작일이 종료일보다 늦습니다.');
  return f;
}

function matchFilter_(x, f) {
  return (!f.dept || x.dept === f.dept) &&
    (!f.item || x.item === f.item) &&
    (!f.from || x.date >= f.from) &&
    (!f.to || x.date <= f.to);
}

// ───────────────────── 편집기 테스트용 ─────────────────────
// 편집기에서 실행 → 실행 로그 확인. doPost 를 그대로 거치므로 웹앱 요청과 같은 경로를 탄다.

function testMeta() { logApi_({ action: 'meta' }); }
function testList() {
  logApi_({ action: 'list', dept: '영업팀', item: '출장비' });           // 4건
  logApi_({ action: 'list', from: '2026-01-01', to: '2026-01-31' });   // 1월 4건
}
function testSummary() {
  logApi_({ action: 'summary' });                    // 전체: 출장비 overDepts = ['영업팀']
  logApi_({ action: 'summary', dept: '영업팀' });    // 출장비 106.3% over
  logApi_({ action: 'summary', dept: '개발팀' });    // 교육비 93.3% warn
}
function testHistory() { logApi_({ action: 'history', limit: 10 }); }
function testErrors() {
  logApi_({ action: 'nope' });                             // 알 수 없는 요청
  logApi_({ action: 'list', from: '2026-13-01' });         // 날짜 형식 오류
}

// ⚠️ testCreate 는 실제로 지출 2건을 등록한다 (가상 데이터).
function testCreate() {
  logApi_({ action: 'create', date: '2026-12-01', dept: '기획팀', item: '소모품비', amount: 30000, memo: '테스트 등록', author: '가상테스터' });
  logApi_({ action: 'create', date: '2026-12-02', dept: '영업팀', item: '출장비', amount: 100000, memo: '테스트 - 예산 초과 경고', author: '가상테스터' });
}
// 저장하지 않고 거부되어야 하는 요청들
function testCreateInvalid() {
  const base = { action: 'create', date: '2026-12-01', dept: '기획팀', item: '회의비', amount: 1000, memo: '', author: '가상테스터' };
  [
    { amount: 0 }, { amount: -500 }, { amount: 12.5 }, { amount: 'abc' },
    { dept: '없는팀' }, { item: '없는항목' }, { date: '2026-02-30' }, { date: '2025-12-01' },
    { author: '' }, { memo: new Array(MAX_MEMO + 2).join('가') },
  ].forEach(function (patch) { logApi_(Object.assign({}, base, patch)); });
}

// ⚠️ testUpdate 는 실제로 E0001 의 금액을 바꾼다 (가상 데이터). 두 번째 호출로 원래 값으로 되돌린다.
function testUpdate() {
  const base = { action: 'update', id: 'E0001', date: '2026-01-08', dept: '기획팀', item: '회의비', memo: '신년 기획회의 다과', author: '가상사용자1' };
  logApi_(Object.assign({}, base, { amount: 90000 }));  // 85,000 → 90,000
  logApi_(Object.assign({}, base, { amount: 85000 }));  // 되돌리기
}
// 저장하지 않고 거부되어야 하는 요청들
function testUpdateInvalid() {
  const base = { action: 'update', id: 'E0001', date: '2026-01-08', dept: '기획팀', item: '회의비', amount: 85000, memo: '신년 기획회의 다과', author: '가상사용자1' };
  logApi_(Object.assign({}, base, { id: '' }));        // ID 없음
  logApi_(Object.assign({}, base, { id: 'E9999' }));   // 없는 ID
  logApi_(Object.assign({}, base, { amount: -1 }));    // 금액 오류
  logApi_(base);                                       // 바뀐 내용 없음 (E0001 이 원래 값일 때)
}

// 저장하지 않고 거부되어야 하는 요청들
function testDeleteInvalid() {
  logApi_({ action: 'delete' });                // ID 없음
  logApi_({ action: 'delete', id: 'E9999' });   // 없는 ID
}

// 로그인·권한 확인 (시트를 바꾸지 않는다)
function testAuth() {
  logApi_({ action: 'list' }, null);                                         // 토큰 없음 → AUTH
  logApi_({ action: 'login', id: 'admin', password: 'wrong' }, null);        // 비밀번호 틀림
  logApi_({ action: 'login', id: 'admin', password: DEFAULT_ADMIN_PASSWORD }, null); // 성공
  logApi_({ action: 'signup', id: 'A!', password: '1234', dept: '기획팀' }, null);  // 아이디 형식 오류
  logApi_({ action: 'signup', id: 'admin', password: '1234', dept: '기획팀' }, null); // 중복 아이디
}
// 일반 사용자 범위: 영업팀 사용자 세션을 직접 만들어 확인 (시트를 바꾸지 않는다)
function testUserScope() {
  const token = createSession_({ id: 'scope_test', dept: '영업팀', role: ROLE_USER }).token;
  logApi_({ action: 'summary', dept: '기획팀' }, token);   // 기획팀을 요청해도 영업팀만
  logApi_({ action: 'meta' }, token);                       // 부서 목록에 영업팀만
  logApi_({ action: 'create', date: '2026-12-01', dept: '영업팀', item: '회의비', amount: 1000, memo: '', author: 'x' }, token); // 관리자 전용
}

/** 편집기 테스트용 요청. token 을 생략하면 관리자 세션을 만들어 쓴다. null 이면 토큰 없이 보낸다. */
function logApi_(payload, token) {
  if (token === undefined) token = createSession_({ id: DEFAULT_ADMIN_ID, dept: ADMIN_DEPT, role: ROLE_ADMIN }).token;
  const body = token ? Object.assign({ token: token }, payload) : payload;
  const res = doPost({ postData: { contents: JSON.stringify(body) } });
  Logger.log('%s\n%s', JSON.stringify(payload), res.getContent());
}

// ───────────────────────── 공통 ─────────────────────────

function getSheet_(name) {
  const sh = SpreadsheetApp.getActiveSpreadsheet().getSheetByName(name);
  if (!sh) throw new Error('"' + name + '" 시트가 없습니다. setupSheets 를 먼저 실행하세요.');
  return sh;
}

function json_(obj) {
  return ContentService.createTextOutput(JSON.stringify(obj)).setMimeType(ContentService.MimeType.JSON);
}

function userError_(message) {
  const err = new Error(message);
  err.isUser = true;
  return err;
}

function unique_(arr) {
  return arr.filter(function (v, i) { return arr.indexOf(v) === i; });
}

function isValidDate_(s) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(s)) return false;
  const p = s.split('-').map(Number);
  const d = new Date(Date.UTC(p[0], p[1] - 1, p[2]));
  return d.getUTCFullYear() === p[0] && d.getUTCMonth() === p[1] - 1 && d.getUTCDate() === p[2];
}

/** 시트 값 → 'yyyy-MM-dd' (누가 시트에서 직접 날짜로 입력했어도 맞춰 준다) */
function toDateStr_(v) {
  if (v instanceof Date) return Utilities.formatDate(v, Session.getScriptTimeZone(), 'yyyy-MM-dd');
  return String(v).trim();
}

function toDateTimeStr_(v) {
  if (v instanceof Date) return Utilities.formatDate(v, Session.getScriptTimeZone(), 'yyyy-MM-dd HH:mm:ss');
  return String(v).trim();
}

function parseJsonCell_(v) {
  const s = String(v);
  if (!s) return null;
  try { return JSON.parse(s); } catch (err) { return s; }
}

function makeId_(n) {
  return 'E' + String(n).padStart(4, '0');
}

function comma_(n) {
  return String(n).replace(/\B(?=(\d{3})+(?!\d))/g, ',');
}

function nowString_() {
  return Utilities.formatDate(new Date(), Session.getScriptTimeZone(), 'yyyy-MM-dd HH:mm:ss');
}
