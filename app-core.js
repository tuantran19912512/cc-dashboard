// app-core.js - khung ung dung

  const firebaseConfig = {
    apiKey: "AIzaSyARSou1npiPfh-zaLWyYuvxVyfYefyFg9c",
    authDomain: "bao-cao-tong-hop-phieu.firebaseapp.com",
    projectId: "bao-cao-tong-hop-phieu",
    storageBucket: "bao-cao-tong-hop-phieu.firebasestorage.app",
    messagingSenderId: "542677503983",
    appId: "1:542677503983:web:23bbe22956e4db5c1e701a"
  };
  firebase.initializeApp(firebaseConfig);
  const auth = firebase.auth();
  const db = firebase.firestore();

  const ALLOWED_DOMAINS = ['phongvu-care.vn', 'phongvu.vn'];
  const OWNER_EMAIL = 'tuan.tt01@phongvu-care.vn';

  const state = {
    session: null,
    users: [],
    view: 'login',
    page: 'home',
    previewAsStaff: false,
    ticketDataYear: '',
    filters: { month: 'all', type: 'all', sla: 'all' },
    cmp: { a: '', b: '' },
    data: null,
    loading: false
  };

  const $ = (sel, root) => (root || document).querySelector(sel);
  const $$ = (sel, root) => Array.from((root || document).querySelectorAll(sel));

  function esc(value) {
    return String(value === null || value === undefined ? '' : value)
      .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;').replace(/'/g, '&#39;');
  }

  function normVi(value) {
    return String(value || '').toLowerCase().normalize('NFD').replace(/\p{M}/gu, '').replace(/đ/g, 'd').trim();
  }

  function toast(message, type, timeout) {
    const root = $('#toastRoot');
    if (!root) return;
    const el = document.createElement('div');
    el.className = 'toast' + (type ? ' toast-' + type : '');
    el.textContent = String(message || '');
    root.appendChild(el);
    setTimeout(function () { el.remove(); }, timeout || 4500);
  }

  function fmtDateTime(iso) {
    if (!iso) return '—';
    const date = new Date(iso);
    if (isNaN(date.getTime())) return '—';
    return date.toLocaleDateString('vi-VN', { day: '2-digit', month: '2-digit', year: 'numeric' }) + ' ' +
      date.toLocaleTimeString('vi-VN', { hour: '2-digit', minute: '2-digit' });
  }

  function fmtPctText(part, total) {
    if (!total) return '0%';
    return (Math.round(part / total * 1000) / 10).toLocaleString('vi-VN') + '%';
  }

  function fmtMinutesShort(minutes) {
    const sign = minutes < 0 ? '-' : '';
    const abs = Math.abs(minutes);
    const h = Math.floor(abs / 60);
    const m = abs % 60;
    if (!h) return sign + m + ' phút';
    return sign + h + ' giờ' + (m ? ' ' + m + ' phút' : '');
  }

  function fmtMoney(value) {
    return Math.round(Number(value) || 0).toLocaleString('vi-VN') + 'đ';
  }

  function monthLabel(value) {
    const parts = String(value || '').split('-');
    if (parts.length !== 2) return value;
    return 'Tháng ' + Number(parts[1]) + '/' + parts[0];
  }

  function initials(value) {
    const text = String(value || '').trim();
    if (!text) return '?';
    const words = text.split(/[\s._@-]+/).filter(Boolean);
    if (words.length >= 2) return (words[0][0] + words[1][0]).toUpperCase();
    return text.slice(0, 2).toUpperCase();
  }

  function downloadTextFile(fileName, mimeType, text) {
    const blob = new Blob([text], { type: mimeType });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = fileName;
    document.body.appendChild(link);
    link.click();
    link.remove();
    setTimeout(function () { URL.revokeObjectURL(url); }, 5000);
  }

  // =====================================================================
  // Đăng nhập
  // =====================================================================
  function buildSession(user) {
    const email = String(user.email || '').toLowerCase();
    const domain = email.indexOf('@') >= 0 ? email.split('@').pop() : '';
    const domainOk = ALLOWED_DOMAINS.indexOf(domain) >= 0;
    const users = state.users || [];
    const entry = users.filter(function (item) { return String(item.email || '').toLowerCase() === email; })[0];
    const isOwner = email === OWNER_EMAIL;
    const accessOk = isOwner || (entry && entry.status !== 'off');
    let role = 'viewer';
    if (isOwner || (entry && entry.role === 'admin')) role = 'admin';
    else if (entry && entry.role === 'manager') role = 'manager';
    return {
      email: email,
      domain: domain,
      domainOk: domainOk,
      allowed: domainOk && accessOk,
      role: role,
      displayName: (entry && entry.name) || user.displayName || (email ? email.split('@')[0] : '')
    };
  }

  function signInWithGoogle() {
    const provider = new firebase.auth.GoogleAuthProvider();
    provider.setCustomParameters({ prompt: 'select_account' });
    auth.signInWithPopup(provider).catch(function (err) {
      toast('Không đăng nhập được: ' + (err && err.message ? err.message : err), 'error');
    });
  }

  function signOutGoogle() {
    auth.signOut().catch(function () {});
    state.data = null;
  }

  // Nhận dữ liệu phiếu do bookmarklet (trang CC) gửi sang chính dashboard.
  let INGEST_BUFFER = [];
  let INGEST_SAVING = false;
  function saveIngestBuffer() {
    if (INGEST_SAVING) return;
    INGEST_SAVING = true;
    const byYear = {};
    INGEST_BUFFER.forEach(function (ticket) {
      const year = String(ticket.resolvedAt || ticket.createdAt || '').slice(0, 4);
      if (/^[0-9]{4}$/.test(year)) (byYear[year] = byYear[year] || []).push(ticket);
    });
    const years = Object.keys(byYear).sort();
    const results = [];
    let chain = Promise.resolve();
    years.forEach(function (year) {
      chain = chain.then(function () { return saveYearData(year, byYear[year], null).then(function (result) { results.push(result); }); });
    });
    chain.then(function () {
      toast('Đã lưu dữ liệu từ CC: ' + results.map(function (r) { return r.year + ' (' + r.count + ' phiếu)'; }).join(', '), 'ok');
      refreshDriveYearOptions();
      if (results.length) { state.filters.month = results[0].year; state.ticketDataYear = results[0].year; }
      if (state.page === 'ticket-data' || state.page === 'ticket') renderReport();
      INGEST_BUFFER = [];
    }).catch(function (err) {
      toast('Lỗi lưu dữ liệu từ CC: ' + err.message, 'error');
    }).then(function () { INGEST_SAVING = false; });
  }
  function handleCcMessage(event) {
    if (event.origin !== 'https://cc.phongvu.vn') return;
    const data = event.data || {};
    if (data.type === 'pv-ping') {
      if (event.source) event.source.postMessage({ type: 'pv-ready' }, 'https://cc.phongvu.vn');
      return;
    }
    if (data.type !== 'pv-data') return;
    if (Array.isArray(data.tickets)) INGEST_BUFFER = INGEST_BUFFER.concat(data.tickets);
    if (data.total) toast('Đã nhận ' + INGEST_BUFFER.length.toLocaleString('vi-VN') + ' / ' + Number(data.total).toLocaleString('vi-VN') + ' phiếu từ CC...', 'ok', 2500);
    if (data.done) saveIngestBuffer();
  }
  function init() {
    window.addEventListener('error', function (event) {
      try { document.body.setAttribute('data-last-error', String(event.message) + ' @' + event.lineno); } catch (e) {}
    });
    document.addEventListener('click', function (event) {
      const target = event.target;
      if (!target || !target.closest) return;
      const groupBtn = target.closest('[data-nav-group]');
      if (groupBtn) { toggleNavGroup(groupBtn.getAttribute('data-nav-group')); return; }
      const navBtn = target.closest('[data-nav-action]');
      if (navBtn) { handleNavAction(navBtn.getAttribute('data-nav-action'), navBtn.getAttribute('data-nav-target')); return; }
      if (target.id === 'navToggle' || target.id === 'navReopen') { toggleNav(); return; }
      const detailBtn = target.closest('[data-detail-key]');
      if (detailBtn) {
        const key = detailBtn.getAttribute('data-detail-key');
        if (typeof toggleReportDetail === 'function') { toggleReportDetail(key); return; }
        DETAIL_STATE[key] = !DETAIL_STATE[key];
        renderReportBody();
        return;
      }
      const pageBtn = target.closest('[data-page-key]');
      if (pageBtn) {
        const key = pageBtn.getAttribute('data-page-key');
        const delta = Number(pageBtn.getAttribute('data-page-delta')) || 0;
        if (typeof changeReportPage === 'function') { changeReportPage(key, delta); return; }
        PAGE_STATE[key] = Math.max(1, (PAGE_STATE[key] || 1) + delta);
        renderReportBody();
        return;
      }
    });
    window.addEventListener('message', handleCcMessage);
    renderBoot();
    auth.onAuthStateChanged(function (user) {
      if (!user) { state.session = null; renderLogin(); return; }
      db.collection('users').get().then(function (snap) {
        const list = [];
        snap.forEach(function (docItem) { list.push(Object.assign({ email: docItem.id }, docItem.data())); });
        state.users = list;
        state.session = buildSession(user);
        renderLogin();
      }).catch(function () {
        state.users = [];
        state.session = buildSession(user);
        renderLogin();
      });
    });
  }

  function renderBoot() {
    $('#app').innerHTML = '<div class="boot-screen"><span class="spinner"></span><span>Đang kết nối…</span></div>';
  }

  function renderLogin() {
    const session = state.session || {};
    const allowed = !!session.allowed;
    const email = session.email || '';
    $('#app').innerHTML =
      '<div class="login-page">' +
        '<section class="login-brand">' +
          '<div class="brand"><span class="brand-mark">PV</span><span>Team kỹ thuật online</span></div>' +
          '<div class="login-hero">' +
            '<span class="eyebrow">Báo cáo nội bộ</span>' +
            '<h1>Tổng hợp ticket<br>hỗ trợ kỹ thuật</h1>' +
            '<p>Theo dõi phiếu theo tháng/năm, SLA, lỗi nghiệp vụ và tính thưởng trong một trang.</p>' +
            '<div class="login-chart"><span style="height:38%"></span><span style="height:64%"></span><span style="height:48%"></span><span style="height:82%"></span><span style="height:56%"></span><span style="height:100%"></span><span style="height:72%"></span><span style="height:46%"></span></div>' +
          '</div>' +
          '<div class="login-foot">© ' + new Date().getFullYear() + ' Phong Vũ · Chỉ dành cho tài khoản công ty</div>' +
        '</section>' +
        '<section class="login-card-wrap">' +
          '<div class="login-card">' +
            '<div class="brand-mark big">PV</div>' +
            '<h2>Đăng nhập</h2>' +
            '<p class="muted">Dùng tài khoản Google công ty để tiếp tục.</p>' +
            (email ? '<div class="account-chip"><span class="avatar">' + esc(initials(session.displayName || email)) + '</span>' +
              '<span><strong>' + esc(email) + '</strong><span class="small muted">' + esc(session.domain || '') + '</span></span></div>' : '') +
            (!email
              ? '<button type="button" class="btn btn-primary btn-block" id="loginSignIn">Đăng nhập bằng Google</button>'
              : allowed
                ? '<button type="button" class="btn btn-primary btn-block" id="loginContinue">Tiếp tục vào báo cáo</button>'
                : '<div class="error-box">' + (session.domainOk === false ? 'Tài khoản này không thuộc tổ chức được phép truy cập.' : 'Tài khoản này không có quyền truy cập. Liên hệ quản trị viên để được cấp quyền.') + '</div>' +
                  '<button type="button" class="btn btn-secondary btn-block" id="loginSwitch">Đổi tài khoản Google</button>') +
            '<div class="login-note">Chỉ tài khoản <strong>@phongvu-care.vn hoặc @phongvu.vn</strong> được phép truy cập.</div>' +
          '</div>' +
        '</section>' +
      '</div>';
    if (!email) $('#loginSignIn').addEventListener('click', signInWithGoogle);
    else if (allowed) $('#loginContinue').addEventListener('click', enterReport);
    else $('#loginSwitch').addEventListener('click', signOutGoogle);
    if (typeof hideAiAssistant === 'function') hideAiAssistant();
  }

  // Ai đang truy cập trang: ghi nhịp tim vào Firestore, hiện danh sách người xem gần đây.
  let PRESENCE_TIMER = null;
  function touchPresence() {
    const session = state.session || {};
    if (!session.email || !session.allowed) return;
    db.collection('presence').doc(session.email).set({
      email: session.email,
      name: session.displayName || session.email,
      lastSeen: new Date().toISOString()
    }, { merge: true }).catch(function () {});
  }
  function loadPresence() {
    const cutoff = Date.now() - 3 * 60 * 1000;
    db.collection('presence').get().then(function (snap) {
      const list = [];
      snap.forEach(function (docItem) {
        const value = docItem.data() || {};
        const seen = new Date(value.lastSeen || 0).getTime();
        if (seen >= cutoff) list.push({ email: value.email || docItem.id, name: value.name || '', lastSeen: seen });
      });
      list.sort(function (a, b) { return b.lastSeen - a.lastSeen; });
      renderPresence(list);
    }).catch(function () {});
  }
  function renderPresence(list) {
    const chip = $('#presenceChip');
    if (!chip) return;
    if (!list || !list.length) { chip.style.display = 'none'; return; }
    chip.style.display = '';
    const names = list.map(function (item) { return item.name || item.email; });
    chip.textContent = '👀 ' + names.slice(0, 2).join(', ') + (names.length > 2 ? ' +' + (names.length - 2) : '');
    chip.title = list.map(function (item) {
      const minutesAgo = Math.max(0, Math.round((Date.now() - item.lastSeen) / 60000));
      return item.email + ' - ' + (minutesAgo <= 0 ? 'vừa truy cập' : minutesAgo + ' phút trước');
    }).join('\n');
  }
  function startPresence() {
    if (PRESENCE_TIMER) return;
    touchPresence();
    loadPresence();
    PRESENCE_TIMER = setInterval(function () { touchPresence(); loadPresence(); }, 60000);
  }
  function enterReport() {
    state.view = 'report';
    renderReport();
    if (typeof initAiWidget === 'function') initAiWidget();
    syncConfigFromServer();
    startPresence();
    // Nhân sự team lấy từ Quản lý nhân sự (hrEmployees) dùng chung cho báo cáo ticket.
    if (typeof hrLoadEmployees === 'function') hrLoadEmployees().then(function () { if (state.page === 'ticket') renderReportBody(); }).catch(function () {});
    // Tự động tải dữ liệu năm hiện tại từ Firebase cho mọi tài khoản.
    if (!state.data) window.__autoYearDone = false;
    refreshDriveYearOptions();
  }

  // =====================================================================
  // Bảng điều khiển trái
  // =====================================================================
  let NAV_OPEN = (function () { try { return localStorage.getItem('ccNavOpen_v2') !== '0'; } catch (e) { return true; } })();
  let NAV_GROUPS_OPEN = (function () {
    try {
      const saved = JSON.parse(localStorage.getItem('ccNavGroups_v2') || 'null');
      if (saved && typeof saved === 'object') return saved;
    } catch (e) {}
    return { hr: false };
  })();
  function navGroupOpen(key) { return NAV_GROUPS_OPEN[key] !== false; }
  function toggleNavGroup(key) {
    NAV_GROUPS_OPEN[key] = !navGroupOpen(key);
    try { localStorage.setItem('ccNavGroups_v2', JSON.stringify(NAV_GROUPS_OPEN)); } catch (e) {}
    const group = document.querySelector('[data-group-key="' + key + '"]');
    if (!group) return;
    const items = group.querySelector('.side-nav-items');
    const title = group.querySelector('[data-nav-group]');
    if (items) items.style.display = NAV_GROUPS_OPEN[key] ? '' : 'none';
    if (title) title.textContent = (NAV_GROUPS_OPEN[key] ? '▾ ' : '▸ ') + title.getAttribute('data-group-title');
  }  function toggleNav() {
    NAV_OPEN = !NAV_OPEN;
    try { localStorage.setItem('ccNavOpen_v2', NAV_OPEN ? '1' : '0'); } catch (e) {}
    const nav = $('#sideNav');
    if (nav) nav.classList.toggle('collapsed', !NAV_OPEN);
    document.body.classList.toggle('nav-collapsed', !NAV_OPEN);
  }
  function isAdminView(session) {
    if (state.previewAsStaff) return false;
    const s = session || state.session || {};
    return s.role === 'admin';
  }
  function isStaffView(session) {
    if (state.previewAsStaff) return true;
    const s = session || state.session || {};
    const role = s.role || 'viewer';
    return role !== 'admin' && role !== 'manager';
  }
  function sideNavHtml(session) {
    const staffView = isStaffView(session);
    const hasData = !!(state.data && state.data.tickets && state.data.tickets.length);
    const ticketItems = [
      { subtitle: 'Dữ liệu' },
      { label: '📋 Danh sách phiếu', action: 'page', target: 'ticket-data' }
    ];
    if (!staffView) {
      ticketItems.push(
        { label: '⬇ Nhập file CC (Excel/CSV/JSON)', action: 'cc' },
        { label: '⚡ Bookmarklet CC', action: 'bookmarklet' }
      );
    }
    if (hasData) {
      ticketItems.push({ subtitle: 'Báo cáo' },
        { label: '📊 Báo cáo ticket', action: 'page', target: 'ticket' },
        { label: '⏰ Phiếu trễ', action: 'scroll', target: 'late' },
        { label: '⚠️ Lỗi nghiệp vụ', action: 'scroll', target: 'errors' },
        { label: '🏆 Tính thưởng', action: 'scroll', target: 'bonus' },
        { label: '📈 So sánh 2 tháng', action: 'scroll', target: 'compare' });
    }
    if (!staffView) {
      ticketItems.push({ subtitle: 'Cấu hình' },
        { label: '🔑 Từ khóa mở phiếu', action: 'kwOpen' },
        { label: '🔑 Từ khóa đóng phiếu', action: 'kwClose' },
        { label: '🏷 Nguồn nhận', action: 'sources' },
        { label: '⚙ Công cụ báo cáo', action: 'settings' },
        { label: '🖨 Xuất báo cáo (PDF/XLS/JPEG)', action: 'exportReport' });
    }

    const groups = [
      { title: 'Tổng quan', key: 'home', items: [ { label: '🏠 Trang chủ', action: 'page', target: 'home' } ] },
      { title: 'Quản lý nhân sự', key: 'hr', perm: 'menu_hr', items: (canManageSchedule() ? [
        { label: '👥 Danh sách nhân viên', action: 'page', target: 'hr-employees' },
        { label: '🗓 Sắp lịch làm việc', action: 'page', target: 'hr-schedule' },
        { label: '🔁 Đổi ca', action: 'page', target: 'hr-swap' },
        { label: '🌴 Xin nghỉ phép', action: 'page', target: 'hr-leave' },
        { label: '⏰ Cài đặt ca làm việc', action: 'page', target: 'hr-shifts' },
        { label: '🎉 Cài đặt nghỉ phép / nghỉ lễ', action: 'page', target: 'hr-holidays' },
        { label: '📜 Quy tắc xếp lịch', action: 'page', target: 'hr-rules' }
      ] : [
        { label: '🗓 Lịch làm việc', action: 'page', target: 'hr-schedule' },
        { label: '🔁 Đổi ca', action: 'page', target: 'hr-swap' },
        { label: '🌴 Xin nghỉ phép', action: 'page', target: 'hr-leave' },
        { label: '📜 Quy tắc xếp lịch', action: 'page', target: 'hr-rules' }
      ]) },
      { title: 'Quản trị', key: 'admin', perm: 'menu_admin', items: (session.role === 'admin' ? [
        { label: '🔐 Người dùng truy cập', action: 'page', target: 'admin-users' },
        { label: '🤖 Quản lý AI Assistant', action: 'page', target: 'admin-ai' }
      ] : []) },
      { title: 'Thống kê phiếu KT online', key: 'ticket', perm: 'menu_ticket', items: ticketItems }
    ];
    return '<button type="button" class="side-nav-item side-nav-toggle" id="navToggle">☰ Ẩn bảng điều khiển</button>' +
      groups.filter(function (group) { return group.items.length && (!group.perm || canPermission(group.perm)); }).map(function (group) {
        const key = group.key || '';
        const open = key ? navGroupOpen(key) : true;
        return '<div class="side-nav-group" data-group-key="' + esc(key) + '">' +
          '<button type="button" class="side-nav-title side-nav-group-title" data-nav-group="' + esc(key) + '" data-group-title="' + esc(group.title) + '">' + (key ? (open ? '▾ ' : '▸ ') : '') + esc(group.title) + '</button>' +
          '<div class="side-nav-items"' + (key && !open ? ' style="display:none"' : '') + '>' +
          group.items.map(function (item) {
            if (item.subtitle) return '<div class="side-nav-subtitle">' + esc(item.subtitle) + '</div>';
            return '<button type="button" class="side-nav-item" data-nav-action="' + esc(item.action) + '"' + (item.target ? ' data-nav-target="' + esc(item.target) + '"' : '') + '>' + esc(item.label) + '</button>';
          }).join('') + '</div></div>';
      }).join('');
  }

  function scrollToSection(key) {
    const body = $('#reportBody');
    if (!body) return;
    const target = Array.from(body.children).find(function (child) { return sectionKeyOf(child) === key; });
    if (target) target.scrollIntoView({ behavior: 'smooth', block: 'start' });
  }
  function setPage(page) {
    state.page = page || 'ticket';
    try { localStorage.setItem('ccPage_v2', state.page); } catch (e) {}
    renderReport();
  }
  function handleNavAction(action, target) {
    const staffBlocked = ['cc', 'bookmarklet', 'kwOpen', 'kwClose', 'sources', 'settings', 'exportReport', 'csv', 'jsonExport'];
    if (staffBlocked.indexOf(action) >= 0 && isStaffView()) return;
    if ((action === 'driveLoad' || action === 'driveSave') && !isAdminView()) return;
    if (action === 'page') { setPage(target); return; }
    if (action === 'scroll') {
      // Đang ở trang khác thì mở trang báo cáo trước rồi cuộn tới mục.
      if (state.page !== 'ticket') {
        setPage('ticket');
        setTimeout(function () { scrollToSection(target); }, 400);
      } else {
        scrollToSection(target);
      }
      return;
    }
    const actions = {
      cc: function () {
        if (!$('#ccFileInput')) {
          setPage('ticket-load');
          setTimeout(function () { const input = $('#ccFileInput'); if (input) input.click(); }, 350);
          return;
        }
        $('#ccFileInput').click();
      },
      bookmarklet: openBookmarkletDialog,
      driveLoad: function () { const year = $('#driveYearQuick') ? $('#driveYearQuick').value : ''; if (year) loadDriveYear(year); else toast('Chưa có dữ liệu năm nào trên Firebase.', 'warn'); },
      driveSave: saveDriveData,
      csv: exportCsv,
      jsonExport: exportJson,
      kwOpen: function () { openKeywordEditor('open'); },
      kwClose: function () { openKeywordEditor('close'); },
      sources: openSourceEditor,
      settings: openSettingsDialog,
      exportReport: openExportDialog
    };
    const fn = actions[action];
    if (fn) fn();
  }

  // =====================================================================
  // Đồng bộ cấu hình dùng chung (Firestore config/main)
  // =====================================================================
  let CONFIG_APPLYING = false;
  let CONFIG_SYNC_TIMER = null;
  function scheduleConfigSync() {
    if (CONFIG_APPLYING) return;
    if (CONFIG_SYNC_TIMER) clearTimeout(CONFIG_SYNC_TIMER);
    CONFIG_SYNC_TIMER = setTimeout(function () {
      db.collection('config').doc('main').set(collectConfig()).catch(function () {});
    }, 1500);
  }
  function collectConfig() {
  return {
    keywordLists: KEYWORD_LISTS, employees: EMPLOYEES, sourceGroups: SOURCE_GROUPS, settings: SETTINGS,
    exclusions: EXCLUSIONS, conduct: CONDUCT, lateReasons: LATE_REASONS, explainEnabled: EXPLAIN_ENABLED,
    overrides: OVERRIDES, permissions: (typeof HR_PERMISSIONS !== 'undefined' ? HR_PERMISSIONS : null),
    aiConfig: (typeof getAiConfigForSync === 'function' ? getAiConfigForSync() : undefined),
    savedAt: new Date().toISOString()
    };
  }
  function applyConfig(cfg) {
    if (!cfg || typeof cfg !== 'object') return;
    CONFIG_APPLYING = true;
    try {
      if (cfg.keywordLists && cfg.keywordLists.open) saveKeywordLists(cfg.keywordLists);
      if (Array.isArray(cfg.employees)) saveEmployees(cfg.employees);
      if (Array.isArray(cfg.sourceGroups)) saveSourceGroups(cfg.sourceGroups);
      if (cfg.settings) saveSettings(cfg.settings);
      if (cfg.exclusions) saveExclusions(cfg.exclusions);
      if (cfg.conduct) saveConduct(cfg.conduct);
      if (cfg.lateReasons) saveLateReasons(cfg.lateReasons);
      if (cfg.explainEnabled !== undefined) saveExplainEnabled(!!cfg.explainEnabled);
      if (cfg.overrides) saveOverrides(cfg.overrides);
      if (cfg.permissions && typeof setPermissions === 'function') setPermissions(cfg.permissions);
      if (cfg.aiConfig && typeof applyAiConfigFromServer === 'function') applyAiConfigFromServer(cfg);
      
    } finally { CONFIG_APPLYING = false; }
  }
  function syncConfigFromServer() {
    db.collection('config').doc('main').get().then(function (snap) {
      const cfg = snap.exists ? snap.data() : null;
      if (cfg && Object.keys(cfg).length) {
        applyConfig(cfg);
        renderReport();
        renderReportBody();
      } else {
        scheduleConfigSync();
      }
    }).catch(function () {});
  }

  // =====================================================================
  // Dữ liệu phiếu theo năm trên Firestore
  // =====================================================================
  let DRIVE_YEARS_CACHE = null;
  const YEAR_CHUNK_SIZE = 400000;
  function driveYearOptionsHtml() {
    if (!DRIVE_YEARS_CACHE) return '<option value="">(đang tải...)</option>';
    if (!DRIVE_YEARS_CACHE.length) return '<option value="">(chưa có dữ liệu)</option>';
    return DRIVE_YEARS_CACHE.map(function (file) {
      return '<option value="' + esc(file.year) + '">Năm ' + esc(file.year) + ' · ' + Math.round((file.size || 0) / 1024) + ' KB</option>';
    }).join('');
  }
  function listDataYears() {
    return db.collection('dataYears').get().then(function (snap) {
      const out = [];
      snap.forEach(function (item) {
        const value = item.data() || {};
        if (value.count) out.push({ year: item.id, size: value.size || 0, updated: value.updated || '' });
      });
      out.sort(function (a, b) { return String(b.year).localeCompare(String(a.year)); });
      return out;
    });
  }
  function loadYearData(year, progress) {
    const metaRef = db.collection('dataYears').doc(year);
    return metaRef.get().then(function (meta) {
      if (!meta.exists) throw new Error('Không tìm thấy dữ liệu năm ' + year + '.');
      const chunkCount = Number(meta.data().chunks || 0);
      const parts = new Array(chunkCount);
      if (!chunkCount) return {};
      let done = 0;
      let chain = Promise.resolve();
      const batchSize = 12;
      for (let start = 0; start < chunkCount; start += batchSize) {
        (function (from) {
          chain = chain.then(function () {
            const jobs = [];
            for (let index = from; index < Math.min(from + batchSize, chunkCount); index++) {
              (function (i) {
                jobs.push(metaRef.collection('chunks').doc(String(i)).get().then(function (chunk) {
                  if (chunk.exists) parts[i] = chunk.data().data || '';
                  done++;
                  if (progress) {
                    const pct = Math.round(done / chunkCount * 100);
                    progress.update('Đang tải năm ' + year + ': ' + done + ' / ' + chunkCount + ' khúc (' + pct + '%)...', pct);
                  }
                }));
              })(index);
            }
            return Promise.all(jobs);
          });
        })(start);
      }
      return chain.then(function () { return JSON.parse(parts.join('') || '{}'); });
    });
  }
  function saveYearData(year, tickets, progress) {
    const metaRef = db.collection('dataYears').doc(year);
    let existing = [];
    return loadYearData(year).catch(function () { return { tickets: [] }; }).then(function (old) {
      existing = old.tickets || [];
      const merged = mergeTickets(existing, tickets).tickets;
      const text = JSON.stringify({ year: year, savedAt: new Date().toISOString(), tickets: merged });
      const chunks = [];
      for (let i = 0; i < text.length; i += YEAR_CHUNK_SIZE) chunks.push(text.slice(i, i + YEAR_CHUNK_SIZE));
      return metaRef.get().then(function (oldMeta) {
        const oldCount = oldMeta.exists ? Number(oldMeta.data().chunks || 0) : 0;
        let chain = Promise.resolve();
        chunks.forEach(function (chunk, index) {
          chain = chain.then(function () {
            return metaRef.collection('chunks').doc(String(index)).set({ data: chunk }).then(function () {
              if (progress) {
                const pct = Math.round((index + 1) / chunks.length * 100);
                progress.update('Đang lưu năm ' + year + ': ' + (index + 1) + ' / ' + chunks.length + ' khúc (' + pct + '%)...', pct);
              }
            });
          });
        });
        for (let i = chunks.length; i < oldCount; i++) {
          chain = chain.then(function () { return metaRef.collection('chunks').doc(String(i)).delete().catch(function () {}); });
        }
        return chain.then(function () {
          return metaRef.set({ year: year, count: merged.length, chunks: chunks.length, size: text.length, updated: new Date().toISOString() });
        }).then(function () { return { year: year, count: merged.length }; });
      });
    });
  }
  function refreshDriveYearOptions() {
    listDataYears().then(function (files) {
      DRIVE_YEARS_CACHE = files || [];
      const target = $('#driveYearQuick');
      if (target) {
        const current = target.value;
        target.innerHTML = driveYearOptionsHtml();
        if (current) target.value = current;
      }
      maybeAutoLoadYear();
    }).catch(function () {});
  }
  function maybeAutoLoadYear() {
    if (window.__autoYearDone || state.data) return;
    if (!DRIVE_YEARS_CACHE || !DRIVE_YEARS_CACHE.length) return;
    const currentYear = String(new Date().getFullYear());
    const select = $('#driveYearQuick');
    const found = DRIVE_YEARS_CACHE.filter(function (file) { return String(file.year) === currentYear; })[0] || DRIVE_YEARS_CACHE[0];
    if (found) {
      const year = String(found.year);
      window.__autoYearDone = true;
      if (select) select.value = year;
      loadDriveYear(year);
    } else if (select && !select.value) {
      select.value = DRIVE_YEARS_CACHE[0].year;
    }
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init);
  else init();
