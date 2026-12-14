/* 팀 예산관리 — 화면 스크립트
 *
 * 규칙
 *  - Apps Script 요청은 POST + Content-Type: text/plain (CORS 사전요청을 피하기 위해)
 *  - 서버에서 받은 값은 textContent 로만 화면에 넣는다 (HTML 주입 방지)
 */
(function () {
  'use strict';

  const API_URL = ((window.APP_CONFIG && window.APP_CONFIG.API_URL) || '').trim();
  const money = new Intl.NumberFormat('ko-KR');

  const $ = function (id) { return document.getElementById(id); };
  const ui = {
    message: $('message'),
    form: $('filter-form'),
    dept: $('f-dept'),
    item: $('f-item'),
    from: $('f-from'),
    to: $('f-to'),
    reset: $('f-reset'),
    deleted: $('f-deleted'),
    summaryCard: $('summary-card'),
    summaryBody: $('summary-body'),
    summaryFoot: $('summary-foot'),
    summaryNote: $('summary-note'),
    listCard: $('list-card'),
    listBody: $('list-body'),
    listCount: $('list-count'),
    // 등록 폼
    eForm: $('expense-form'),
    eDate: $('e-date'),
    eDept: $('e-dept'),
    eItem: $('e-item'),
    eAmount: $('e-amount'),
    eMemo: $('e-memo'),
    eAuthor: $('e-author'),
    eSubmit: $('e-submit'),
    eClear: $('e-clear'),
    eCancel: $('e-cancel'),
    eHint: $('e-hint'),
    formCard: $('form-card'),
    formTitle: $('form-title'),
  };

  ui.historyCard = $('history-card');
  ui.historyBody = $('history-body');
  ui.historyScope = $('history-scope');
  ui.historyAll = $('history-all');

  const LIST_COLS = 9;
  const HISTORY_COLS = 4;
  const HISTORY_LIMIT = 50;
  let editing = null;   // 수정 중인 지출 (서버에서 받은 원래 값). null 이면 등록 모드
  let historyId = '';   // 비어 있으면 전체 최근 이력, 아니면 이 지출의 이력만

  const YEAR = '2026';
  const MAX_MEMO = 200;
  const MAX_AUTHOR = 30;
  const AUTHOR_KEY = 'teamBudget.author'; // 작성자 이름만 이 브라우저에 기억 (비밀값 아님)

  // ───────────── API ─────────────

  async function api(action, params) {
    if (!API_URL) {
      throw new Error('docs/config.js 에 웹앱 주소(API_URL)가 없습니다. Apps Script 배포 후 주소를 넣어 주세요.');
    }
    const payload = Object.assign({ action: action }, params || {});
    if (session && session.token) payload.token = session.token; // 로그인 토큰 (서버가 부서·권한을 판단)
    let res;
    try {
      res = await fetch(API_URL, {
        method: 'POST',
        headers: { 'Content-Type': 'text/plain;charset=utf-8' },
        body: JSON.stringify(payload),
      });
    } catch (err) {
      throw new Error('서버에 연결하지 못했습니다. 웹앱 주소와 배포 설정(실행: 나 / 액세스: 모든 사용자)을 확인하세요.');
    }
    if (!res.ok) throw new Error('서버 응답 오류 (HTTP ' + res.status + ')');
    let body;
    try {
      body = await res.json();
    } catch (err) {
      throw new Error('서버 응답을 읽지 못했습니다. 웹앱 주소가 /exec 로 끝나는지, 최신 버전으로 배포했는지 확인하세요.');
    }
    if (!body.ok) {
      // 토큰이 없거나 만료됨 → 로그인 화면으로
      if (body.code === 'AUTH' && session) { clearSession(); showAuth(body.error, 'error'); }
      throw new Error(body.error || '알 수 없는 오류가 발생했습니다.');
    }
    return body;
  }

  // ───────────── 로그인 세션 ─────────────
  // 토큰만 sessionStorage 에 둔다 (탭을 닫으면 사라짐). 부서·권한은 서버가 토큰으로 다시 확인한다.

  const SESSION_KEY = 'teamBudget.session';
  let session = loadSession();

  function loadSession() {
    try { return JSON.parse(sessionStorage.getItem(SESSION_KEY)) || null; } catch (err) { return null; }
  }
  function saveSession(s) {
    session = s;
    try { sessionStorage.setItem(SESSION_KEY, JSON.stringify(s)); } catch (err) { /* 무시 */ }
  }
  function clearSession() {
    session = null;
    try { sessionStorage.removeItem(SESSION_KEY); } catch (err) { /* 무시 */ }
  }
  function isAdmin() {
    return !!session && session.role === 'admin';
  }

  // ───────────── 화면 도우미 ─────────────

  /** 요소 만들기. text 는 textContent 로만 넣는다. */
  function el(tag, opts, children) {
    const node = document.createElement(tag);
    opts = opts || {};
    if (opts.className) node.className = opts.className;
    if (opts.text !== undefined && opts.text !== null) node.textContent = String(opts.text);
    if (opts.title) node.title = opts.title;
    (children || []).forEach(function (c) { if (c) node.appendChild(c); });
    return node;
  }

  function showMessage(text, kind) {
    ui.message.textContent = text || '';
    ui.message.className = text ? (kind || 'info') : '';
  }

  function setLoading(on) {
    [ui.summaryCard, ui.listCard, $('history-card')].forEach(function (c) { c.classList.toggle('loading', on); });
  }

  /** 첫 번째 옵션(전체/선택)만 남기고 다시 채운다 — 다른 계정으로 다시 로그인할 때를 위해 */
  function fillSelect(select, values) {
    while (select.options.length > 1) select.remove(1);
    values.forEach(function (v) {
      const opt = el('option', { text: v });
      opt.value = v;
      select.appendChild(opt);
    });
  }

  function emptyRow(colspan, text) {
    const td = el('td', { className: 'empty', text: text });
    td.colSpan = colspan;
    return el('tr', {}, [td]);
  }

  function currentFilter() {
    return {
      dept: ui.dept.value,
      item: ui.item.value,
      from: ui.from.value,
      to: ui.to.value,
    };
  }

  // ───────────── 집행률 표 ─────────────

  function rateCell(row) {
    const pct = row.rate === null ? null : row.rate;
    const bar = el('div', { className: 'bar' }, [el('span')]);
    bar.firstChild.style.width = Math.min(pct || 0, 100) + '%';
    return el('td', { className: 'num' }, [
      el('div', { className: 'rate' }, [
        bar,
        el('span', { className: 'rate-text', text: pct === null ? '-' : pct.toFixed(1) + '%' }),
      ]),
    ]);
  }

  function summaryRow(row, tag) {
    const note = el('td');
    (row.overDepts || []).forEach(function (d) {
      note.appendChild(el('span', { className: 'badge', text: d + ' 초과' }));
    });
    const tr = el('tr', { className: 'level-' + row.level }, [
      el(tag || 'td', { text: row.item }),
      el('td', { className: 'num', text: money.format(row.budget) }),
      el('td', { className: 'num', text: money.format(row.spent) }),
      el('td', { className: 'num', text: money.format(row.remaining) }),
      rateCell(row),
      note,
    ]);
    return tr;
  }

  function renderSummary(data) {
    ui.summaryBody.replaceChildren();
    ui.summaryFoot.replaceChildren();
    ui.summaryNote.textContent = data.note || '';
    if (!data.rows.length) {
      ui.summaryBody.appendChild(emptyRow(6, '표시할 항목이 없습니다.'));
      return;
    }
    data.rows.forEach(function (r) { ui.summaryBody.appendChild(summaryRow(r)); });
    ui.summaryFoot.appendChild(summaryRow(data.total));
  }

  // ───────────── 지출 목록 ─────────────

  function renderList(rows) {
    ui.listBody.replaceChildren();
    const active = rows.filter(function (r) { return r.status === '정상'; });
    const total = active.reduce(function (s, r) { return s + r.amount; }, 0);
    ui.listCount.textContent = '· ' + active.length + '건, 합계 ' + money.format(total) + '원' +
      (rows.length !== active.length ? ' (삭제 ' + (rows.length - active.length) + '건 제외)' : '');

    if (!rows.length) {
      ui.listBody.appendChild(emptyRow(LIST_COLS, '조건에 맞는 지출이 없습니다.'));
      return;
    }
    rows.forEach(function (r) {
      const buttons = el('div', { className: 'actions' });
      const actions = el('td', {}, [buttons]);
      function addButton(text, cls, onClick) {
        const b = el('button', { className: 'small' + (cls ? ' ' + cls : ''), text: text });
        b.type = 'button';
        b.addEventListener('click', function () { onClick(b); });
        buttons.appendChild(b);
      }
      if (r.status === '정상' && isAdmin()) { // 등록·수정·삭제는 관리자만 (서버도 막는다)
        addButton('수정', '', function () { startEdit(r); });
        addButton('삭제', 'danger', function (b) { deleteExpense(r, b); });
      }
      addButton('이력', '', function () { showHistory(r.id); });
      let cls = r.status === '삭제' ? 'deleted' : '';
      if (editing && editing.id === r.id) cls = 'editing';
      const tr = el('tr', { className: cls }, [
        el('td', { text: r.date }),
        el('td', { text: r.id }),
        el('td', { text: r.dept }),
        el('td', { text: r.item }),
        el('td', { className: 'num', text: money.format(r.amount) }),
        el('td', { className: 'wrap', text: r.memo }),
        el('td', { text: r.author }),
        el('td', { className: 'status', text: r.status, title: '수정일시 ' + r.updatedAt }),
        actions,
      ]);
      tr.dataset.id = r.id;
      ui.listBody.appendChild(tr);
    });
  }

  // ───────────── 삭제 ─────────────

  async function deleteExpense(r, button) {
    const ok = window.confirm(
      r.id + ' (' + r.dept + ' ' + r.item + ' ' + money.format(r.amount) + '원)을 삭제할까요?\n' +
      '시트에서 지워지지 않고 상태만 \'삭제\'로 바뀌며, 변경이력에 남습니다.');
    if (!ok) return;
    button.disabled = true;
    try {
      const res = await api('delete', { id: r.id });
      if (editing && editing.id === r.id) stopEdit();
      showMessage(res.data.id + ' 삭제했습니다. (' + r.dept + ' ' + r.item + ' ' + money.format(r.amount) + '원)', 'success');
      await load({ keepMessage: true });
      refreshHint();
    } catch (err) {
      showMessage(err.message, 'error');
      button.disabled = false;
    }
  }

  // ───────────── 변경이력 ─────────────

  const FIELD_LABELS = { date: '일자', dept: '부서', item: '항목', amount: '금액', memo: '내용', author: '작성자', status: '상태' };

  function fieldText(key, value) {
    if (value === undefined || value === null || value === '') return '(없음)';
    return key === 'amount' ? money.format(value) + '원' : String(value);
  }

  /** 이력 한 줄을 사람이 읽을 수 있는 문장으로 */
  function describeHistory(h) {
    const b = h.before && typeof h.before === 'object' ? h.before : null;
    const a = h.after && typeof h.after === 'object' ? h.after : null;
    if (h.action === '등록' && a) {
      return a.date + ' · ' + a.dept + ' ' + a.item + ' ' + money.format(a.amount) + '원' +
        (a.memo ? ' · ' + a.memo : '') + ' · ' + a.author;
    }
    if (h.action === '삭제' && b) {
      return b.dept + ' ' + b.item + ' ' + money.format(b.amount) + '원 · 상태 정상 → 삭제';
    }
    if (b && a) {
      const changes = Object.keys(FIELD_LABELS).filter(function (k) { return b[k] !== a[k]; })
        .map(function (k) { return FIELD_LABELS[k] + ': ' + fieldText(k, b[k]) + ' → ' + fieldText(k, a[k]); });
      return changes.length ? changes.join(' / ') : '(바뀐 내용 없음)';
    }
    return '';
  }

  function renderHistory(rows) {
    ui.historyBody.replaceChildren();
    ui.historyScope.textContent = historyId ? '· ' + historyId + ' 의 이력' : '· 최근 ' + HISTORY_LIMIT + '건';
    ui.historyAll.hidden = !historyId;
    if (!rows.length) {
      ui.historyBody.appendChild(emptyRow(HISTORY_COLS, '변경이력이 없습니다.'));
      return;
    }
    rows.forEach(function (h) {
      ui.historyBody.appendChild(el('tr', {}, [
        el('td', { text: h.at }),
        el('td', {}, [el('span', { className: 'hist-action ' + h.action, text: h.action })]),
        el('td', { text: h.targetId }),
        el('td', { className: 'wrap', text: describeHistory(h) }),
      ]));
    });
  }

  function historyParams() {
    return historyId ? { id: historyId, limit: 500 } : { limit: HISTORY_LIMIT };
  }

  async function showHistory(id) {
    historyId = id || '';
    ui.historyCard.classList.add('loading');
    try {
      const res = await api('history', historyParams());
      renderHistory(res.data);
      if (id) ui.historyCard.scrollIntoView({ behavior: 'smooth', block: 'start' });
    } catch (err) {
      showMessage(err.message, 'error');
    } finally {
      ui.historyCard.classList.remove('loading');
    }
  }

  // ───────────── 불러오기 ─────────────

  let loadSeq = 0; // 빠르게 필터를 바꿀 때 늦게 도착한 옛 응답이 화면을 덮지 않도록

  async function load(opts) {
    opts = opts && !(opts instanceof Event) ? opts : {};
    const seq = ++loadSeq;
    const f = currentFilter();
    if (f.from && f.to && f.from > f.to) {
      showMessage('시작일이 종료일보다 늦습니다.', 'error');
      return;
    }
    setLoading(true);
    try {
      const results = await Promise.all([
        api('summary', f),
        api('list', Object.assign({ includeDeleted: ui.deleted.checked }, f)),
        api('history', historyParams()),
      ]);
      if (seq !== loadSeq) return;
      renderSummary(results[0].data);
      renderList(results[1].data);
      renderHistory(results[2].data);
      if (!opts.keepMessage) showMessage('');
    } catch (err) {
      if (seq !== loadSeq) return;
      showMessage(err.message, 'error');
    } finally {
      if (seq === loadSeq) setLoading(false);
    }
  }

  // ───────────── 등록 ─────────────

  function todayInYear() {
    const d = new Date();
    const s = d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0');
    return s.slice(0, 4) === YEAR ? s : YEAR + '-12-31';
  }

  function readForm() {
    return {
      date: ui.eDate.value,
      dept: ui.eDept.value,
      item: ui.eItem.value,
      amount: ui.eAmount.value.trim(),
      memo: ui.eMemo.value.trim(),
      author: ui.eAuthor.value.trim(),
    };
  }

  /** 화면 1차 검증 — 최종 판단은 서버가 한다. 문제가 없으면 null. */
  function checkForm(v) {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(v.date)) return '일자를 입력하세요.';
    if (v.date.slice(0, 4) !== YEAR) return YEAR + '년 날짜만 입력할 수 있습니다.';
    if (!v.dept) return '부서를 선택하세요.';
    if (!v.item) return '항목을 선택하세요.';
    if (!/^\d+$/.test(v.amount)) return '금액은 원 단위 정수로 입력하세요.';
    if (Number(v.amount) <= 0) return '금액은 0보다 커야 합니다.';
    if (v.memo.length > MAX_MEMO) return '내용은 ' + MAX_MEMO + '자 이하로 입력하세요.';
    if (!v.author) return '작성자를 입력하세요.';
    if (v.author.length > MAX_AUTHOR) return '작성자는 ' + MAX_AUTHOR + '자 이하로 입력하세요.';
    return null;
  }

  // 선택한 부서·항목의 연간 잔액을 보여주고, 입력 금액이 잔액을 넘으면 미리 경고
  let hintSeq = 0;
  let hintRow = null; // { dept, item, budget, spent }

  async function refreshHint() {
    const seq = ++hintSeq;
    const dept = ui.eDept.value;
    const item = ui.eItem.value;
    hintRow = null;
    if (!dept || !item) { renderHint(); return; }
    try {
      const res = await api('summary', { dept: dept, item: item });
      if (seq !== hintSeq) return;
      const r = res.data.rows[0];
      hintRow = r ? { dept: dept, item: item, budget: r.budget, spent: r.spent } : null;
    } catch (err) {
      if (seq !== hintSeq) return;
      hintRow = null;
    }
    renderHint();
  }

  function renderHint() {
    ui.eHint.className = 'hint';
    if (!hintRow) { ui.eHint.textContent = ''; return; }
    let remaining = hintRow.budget - hintRow.spent;
    // 수정 중이고 같은 부서·항목이면, 원래 금액은 이미 집행액에 들어 있으므로 빼고 계산
    const sameBucket = editing && editing.dept === hintRow.dept && editing.item === hintRow.item;
    if (sameBucket) remaining += editing.amount;
    const amount = /^\d+$/.test(ui.eAmount.value.trim()) ? Number(ui.eAmount.value.trim()) : 0;
    let text = hintRow.dept + ' ' + hintRow.item + ' 연간 잔액 ' + money.format(remaining) + '원' +
      (sameBucket ? ' (이 지출 제외)' : '');
    if (amount > 0 && amount > remaining) {
      text += ' — 이 금액으로 저장하면 예산을 ' + money.format(amount - remaining) + '원 초과합니다';
      ui.eHint.className = 'hint over';
    } else if (remaining < 0) {
      ui.eHint.className = 'hint over';
    }
    ui.eHint.textContent = text;
  }

  function clearForm(keepContext) {
    ui.eAmount.value = '';
    ui.eMemo.value = '';
    if (!keepContext) {
      ui.eDate.value = todayInYear();
      ui.eDept.value = '';
      ui.eItem.value = '';
    }
    refreshHint();
  }

  // ───────────── 수정 모드 ─────────────

  function startEdit(r) {
    editing = r;
    ui.eDate.value = r.date;
    ui.eDept.value = r.dept;
    ui.eItem.value = r.item;
    ui.eAmount.value = String(r.amount);
    ui.eMemo.value = r.memo;
    ui.eAuthor.value = r.author;
    ui.formTitle.textContent = '지출 수정 — ' + r.id;
    ui.eSubmit.textContent = '수정 저장';
    ui.eClear.hidden = true;
    ui.eCancel.hidden = false;
    ui.formCard.classList.add('editing');
    markEditingRow();
    showMessage('');
    refreshHint();
    ui.formCard.scrollIntoView({ behavior: 'smooth', block: 'start' });
    ui.eAmount.focus({ preventScroll: true });
  }

  function stopEdit() {
    editing = null;
    ui.formTitle.textContent = '지출 등록';
    ui.eSubmit.textContent = '등록';
    ui.eClear.hidden = false;
    ui.eCancel.hidden = true;
    ui.formCard.classList.remove('editing');
    try { ui.eAuthor.value = localStorage.getItem(AUTHOR_KEY) || ''; } catch (err) { ui.eAuthor.value = ''; }
    clearForm(false);
    markEditingRow();
  }

  function markEditingRow() {
    Array.prototype.forEach.call(ui.listBody.querySelectorAll('tr'), function (tr) {
      if (tr.classList.contains('deleted')) return;
      tr.className = editing && tr.dataset.id === editing.id ? 'editing' : '';
    });
  }

  function isUnchanged(v) {
    return editing &&
      v.date === editing.date && v.dept === editing.dept && v.item === editing.item &&
      Number(v.amount) === editing.amount && v.memo === editing.memo && v.author === editing.author;
  }

  // ───────────── 저장 (등록·수정 공통) ─────────────

  async function submitForm(e) {
    e.preventDefault();
    const v = readForm();
    const problem = checkForm(v);
    if (problem) { showMessage(problem, 'error'); return; }
    if (isUnchanged(v)) { showMessage('바뀐 내용이 없습니다.', 'info'); return; }

    const isEdit = !!editing;
    ui.eSubmit.disabled = true; // 두 번 눌러 중복 저장되지 않도록
    ui.eSubmit.textContent = '저장 중…';
    try {
      const params = {
        date: v.date, dept: v.dept, item: v.item,
        amount: Number(v.amount), memo: v.memo, author: v.author,
      };
      if (isEdit) params.id = editing.id;
      const res = await api(isEdit ? 'update' : 'create', params);

      const d = res.data;
      const done = d.id + (isEdit ? ' 수정했습니다.' : ' 등록했습니다.') +
        ' (' + d.dept + ' ' + d.item + ' ' + money.format(d.amount) + '원)';
      if (res.warnings && res.warnings.length) {
        showMessage(done + '\n⚠️ ' + res.warnings.join('\n⚠️ '), 'warn');
      } else {
        showMessage(done, 'success');
      }
      if (isEdit) {
        stopEdit();
      } else {
        try { localStorage.setItem(AUTHOR_KEY, v.author); } catch (err) { /* 저장 못 해도 무시 */ }
        clearForm(true);
      }
      await load({ keepMessage: true });
    } catch (err) {
      showMessage(err.message, 'error');
    } finally {
      ui.eSubmit.disabled = false;
      ui.eSubmit.textContent = editing ? '수정 저장' : '등록';
    }
  }

  // ───────────── 로그인·회원가입 화면 ─────────────

  const auth = {
    view: $('auth-view'),
    app: $('app-view'),
    message: $('auth-message'),
    tabLogin: $('tab-login'),
    tabSignup: $('tab-signup'),
    loginForm: $('login-form'),
    loginId: $('login-id'),
    loginPw: $('login-pw'),
    loginSubmit: $('login-submit'),
    signupForm: $('signup-form'),
    signupId: $('signup-id'),
    signupPw: $('signup-pw'),
    signupDept: $('signup-dept'),
    signupSubmit: $('signup-submit'),
    userBar: $('user-bar'),
    userName: $('user-name'),
    userRole: $('user-role'),
    logout: $('logout'),
  };

  function authMessage(text, kind) {
    auth.message.textContent = text || '';
    auth.message.className = text ? (kind || 'info') : '';
  }

  function showAuth(message, kind) {
    auth.app.hidden = true;
    auth.userBar.hidden = true;
    auth.view.hidden = false;
    auth.loginPw.value = '';
    auth.signupPw.value = '';
    authMessage(message, kind);
    switchTab('login');
  }

  function switchTab(which) {
    const signup = which === 'signup';
    auth.tabLogin.classList.toggle('active', !signup);
    auth.tabSignup.classList.toggle('active', signup);
    auth.loginForm.hidden = signup;
    auth.signupForm.hidden = !signup;
    if (signup && auth.signupDept.options.length <= 1) {
      api('depts').then(function (res) { fillSelect(auth.signupDept, res.data); })
        .catch(function (err) { authMessage(err.message, 'error'); });
    }
    (signup ? auth.signupId : auth.loginId).focus();
  }

  async function submitAuth(e, kind) {
    e.preventDefault();
    const isSignup = kind === 'signup';
    const id = (isSignup ? auth.signupId : auth.loginId).value.trim().toLowerCase();
    const pw = (isSignup ? auth.signupPw : auth.loginPw).value;
    if (!id || !pw) { authMessage('아이디와 비밀번호를 입력하세요.', 'error'); return; }
    if (isSignup) {
      if (!/^[a-z0-9_]{3,20}$/.test(id)) { authMessage('아이디는 영문 소문자·숫자·_ 로 3~20자 입력하세요.', 'error'); return; }
      if (pw.length < 4) { authMessage('비밀번호는 4자 이상 입력하세요.', 'error'); return; }
      if (!auth.signupDept.value) { authMessage('부서를 선택하세요.', 'error'); return; }
    }
    const button = isSignup ? auth.signupSubmit : auth.loginSubmit;
    const label = button.textContent;
    button.disabled = true;
    button.textContent = '확인 중…';
    try {
      const res = await api(isSignup ? 'signup' : 'login',
        isSignup ? { id: id, password: pw, dept: auth.signupDept.value } : { id: id, password: pw });
      saveSession(res.data);
      await startApp(isSignup ? id + ' 계정을 만들었습니다. (' + res.data.dept + ')' : '');
    } catch (err) {
      authMessage(err.message, 'error');
    } finally {
      button.disabled = false;
      button.textContent = label;
    }
  }

  async function logout() {
    const token = session && session.token;
    clearSession();
    if (token) {
      fetch(API_URL, { method: 'POST', headers: { 'Content-Type': 'text/plain;charset=utf-8' },
        body: JSON.stringify({ action: 'logout', token: token }) }).catch(function () { /* 무시 */ });
    }
    if (editing) stopEdit();
    historyId = '';
    showAuth('로그아웃했습니다.', 'info');
  }

  /** 권한에 맞게 화면을 바꾼다. 화면에서 숨기는 것은 보조이고, 실제 제한은 서버가 한다. */
  function applyRole() {
    const admin = isAdmin();
    auth.userName.textContent = session.id;
    auth.userRole.textContent = admin ? '관리자 · 전체 부서' : session.dept + ' · 조회 전용';
    auth.userRole.className = 'role-badge' + (admin ? ' admin' : '');
    ui.formCard.hidden = !admin;
    ui.dept.disabled = !admin;
    if (!admin) ui.dept.value = session.dept;
  }

  // ───────────── 시작 ─────────────

  async function startApp(welcome) {
    auth.view.hidden = true;
    auth.app.hidden = false;
    auth.userBar.hidden = false;
    showMessage(welcome || '', 'success');
    ui.summaryBody.replaceChildren(emptyRow(6, '불러오는 중…'));
    ui.listBody.replaceChildren(emptyRow(LIST_COLS, '불러오는 중…'));
    ui.historyBody.replaceChildren(emptyRow(HISTORY_COLS, '불러오는 중…'));
    ui.form.reset();
    ui.deleted.checked = false;
    ui.eDate.value = todayInYear();
    try { ui.eAuthor.value = localStorage.getItem(AUTHOR_KEY) || session.id; } catch (err) { ui.eAuthor.value = session.id; }
    try {
      const meta = await api('meta');
      fillSelect(ui.dept, meta.data.depts);
      fillSelect(ui.item, meta.data.items);
      fillSelect(ui.eDept, meta.data.depts);
      fillSelect(ui.eItem, meta.data.items);
    } catch (err) {
      if (!session) return; // 로그인 만료로 로그인 화면으로 돌아감
      showMessage(err.message, 'error');
      ui.summaryBody.replaceChildren(emptyRow(6, '데이터를 불러오지 못했습니다.'));
      ui.listBody.replaceChildren(emptyRow(LIST_COLS, '데이터를 불러오지 못했습니다.'));
      ui.historyBody.replaceChildren(emptyRow(HISTORY_COLS, '데이터를 불러오지 못했습니다.'));
      return;
    }
    applyRole();
    await load({ keepMessage: true });
  }

  async function init() {
    if (!session) { showAuth(); return; }
    try {
      const me = await api('me'); // 저장된 토큰이 아직 유효한지 서버에 확인
      saveSession(Object.assign({}, session, me.data));
      await startApp();
    } catch (err) {
      if (session) { clearSession(); showAuth(err.message, 'error'); }
    }
  }

  // ───────────── 이벤트 ─────────────

  ui.form.addEventListener('submit', function (e) { e.preventDefault(); load(); });
  [ui.dept, ui.item, ui.from, ui.to].forEach(function (c) { c.addEventListener('change', function () { load(); }); });
  ui.deleted.addEventListener('change', function () { load(); });

  ui.eForm.addEventListener('submit', submitForm);
  ui.eClear.addEventListener('click', function () { clearForm(false); showMessage(''); });
  ui.eCancel.addEventListener('click', function () { stopEdit(); showMessage(''); });
  ui.historyAll.addEventListener('click', function () { showHistory(''); });
  ui.eDept.addEventListener('change', refreshHint);
  ui.eItem.addEventListener('change', refreshHint);
  ui.eAmount.addEventListener('input', renderHint);
  ui.reset.addEventListener('click', function () {
    ui.form.reset();
    ui.deleted.checked = false;
    if (session && !isAdmin()) ui.dept.value = session.dept;
    load();
  });

  auth.tabLogin.addEventListener('click', function () { authMessage(''); switchTab('login'); });
  auth.tabSignup.addEventListener('click', function () { authMessage(''); switchTab('signup'); });
  auth.loginForm.addEventListener('submit', function (e) { submitAuth(e, 'login'); });
  auth.signupForm.addEventListener('submit', function (e) { submitAuth(e, 'signup'); });
  auth.logout.addEventListener('click', logout);

  init();
})();
