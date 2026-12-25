// app-hr.js - Quản lý nhân sự, sắp lịch làm việc, ca làm việc, nghỉ phép, quản trị người dùng.

const HR_PAGE_TITLES = {
  'admin-users': ['Người dùng truy cập', 'Cấp quyền tài khoản sử dụng dashboard'],
  'hr-employees': ['Danh sách nhân viên', 'Thêm / sửa / xóa nhân sự của team'],
  'hr-schedule': ['Sắp lịch làm việc', 'Sắp lịch tự động hoặc thủ công theo ca'],
  'hr-swap': ['Đổi ca', 'Đổi ca làm việc giữa 2 nhân viên trong ngày'],
  'hr-leave': ['Xin nghỉ phép', 'Đăng ký và duyệt nghỉ phép'],
  'hr-shifts': ['Cài đặt ca làm việc', 'Khai báo các ca và khung giờ'],
  'hr-holidays': ['Cài đặt nghỉ phép / nghỉ lễ', 'Số ngày phép năm và các ngày lễ'],
  'hr-rules': ['Quy tắc xếp lịch tự động', 'Tổng hợp mọi quy tắc đang áp dụng cho ⚡ Sắp tự động'],
  'ticket': ['Tổng hợp ticket hỗ trợ kỹ thuật', 'Chọn tháng/năm, loại phiếu rồi tải dữ liệu từ CC']
};

let HR_EMPLOYEES = [];
let HR_EMPLOYEES_SIG = '';
let HR_SHIFTS = [];
let HR_HOLIDAYS = [];
let HR_USERS = [];
let HR_LEAVES = [];
let HR_SCHEDULE_MONTH = new Date().toISOString().slice(0, 7);

// Danh sách nhân sự đổi -> báo cáo ticket cần tính lại tên chuẩn hóa / quản lý.
function hrNoteEmployeesChanged_() {
  let sig = '';
  try { sig = JSON.stringify(HR_EMPLOYEES); } catch (e) { sig = String(Date.now()); }
  if (sig === HR_EMPLOYEES_SIG) return;
  HR_EMPLOYEES_SIG = sig;
  if (typeof bumpReportConfigRev === 'function') bumpReportConfigRev();
}

// Hệ số công của ca: ca thường = 1, ca nửa = 0,5; OFF/P/B/CĐ vẫn tính công; chỉ Không lương mới 0.
function shiftWorkFactor(shift) {
  if (!shift) return 0;
  const name = normVi(shift.short || shift.name).replace(/\s+/g, '');
  if (name.indexOf('kl') === 0 || name.indexOf('khongluong') >= 0 || name.indexOf('unpaid') >= 0) return 0;
  return Number(shift.factor) || (/\/2/.test(String(shift.short || shift.name)) ? 0.5 : 1);
}function hrPageHtml(page) {
  const info = HR_PAGE_TITLES[page] || ['Team kỹ thuật online', ''];
  const head = '<div class="page-head">' +
    '<div><span class="eyebrow">Quản lý</span>' +
      '<h1>' + esc(info[0]) + '</h1>' +
      '<p class="muted small" style="margin:0">' + esc(info[1]) + '</p></div>' +
  '</div>';
  let body = '';
  if (page === 'admin-users') body = hrUsersHtml();
  else if (page === 'hr-employees') body = hrEmployeesPageHtml();
  else if (page === 'hr-shifts') body = hrShiftsPageHtml();
  else if (page === 'hr-holidays') body = hrHolidaysPageHtml();
  else if (page === 'hr-schedule') body = hrSchedulePageHtml();
  else if (page === 'hr-rules') body = '<div id="hrRulesBody" class="panel"><p class="muted small">Đang tải...</p></div>';
  else if (page === 'hr-swap') body = hrSwapPageHtml();
  else if (page === 'hr-leave') body = hrLeavePageHtml();
  else body = '<div class="panel empty-state"><span class="empty-icon">🗂</span><h3>Trang chưa có</h3><p class="small">Mục này sẽ được bổ sung ở bước sau.</p></div>';
  return head + '<div id="hrBody">' + body + '</div>';
}

function hrPageBind(page) {
  if (page === 'admin-users') { hrLoadUsers().then(hrRenderUsers); hrBindUsersPage(); }
  else if (page === 'hr-employees') { hrLoadEmployees().then(hrRenderEmployees); hrBindEmployeesPage(); }
  else if (page === 'hr-shifts') { hrLoadShifts().then(hrRenderShifts); hrBindShiftsPage(); }
  else if (page === 'hr-holidays') { hrLoadHolidays().then(hrRenderHolidays); hrBindHolidaysPage(); }
  else if (page === 'hr-schedule') { hrBindSchedulePage(); }
  else if (page === 'hr-rules') { hrBindRulesPage(); }
  else if (page === 'hr-swap') { hrBindSwapPage(); }
  else if (page === 'hr-leave') { hrBindLeavePage(); }
}

// Quyền theo vai trò (quản trị / quản lý / nhân viên) - chỉnh được ở trang Người dùng truy cập.
const PERMISSION_DEFS = [
  { id: 'schedule_view', label: 'Xem lịch làm việc' },
  { id: 'schedule_edit', label: 'Sửa lịch / sắp lịch tự động' },
  { id: 'swap_request', label: 'Gửi yêu cầu đổi ca' },
  { id: 'leave_request', label: 'Xin nghỉ phép' },
  { id: 'approve', label: 'Duyệt đổi ca / nghỉ phép' },
  { id: 'employees_manage', label: 'Quản lý nhân viên / ca / ngày lễ' },
  { id: 'rules_manage', label: 'Quy tắc xếp lịch & ràng buộc ca' },
  { id: 'ticket_report', label: 'Báo cáo ticket' },
  { id: 'export_report', label: 'Xuất báo cáo (PDF/XLS/JPEG)' },
  { id: 'users_manage', label: 'Quản lý người dùng & phân quyền' }
];
const MENU_PERMISSION_DEFS = [
  { id: 'menu_hr', label: 'Danh mục: Quản lý nhân sự' },
  { id: 'menu_admin', label: 'Danh mục: Quản trị' },
  { id: 'menu_ticket', label: 'Danh mục: Thống kê phiếu xử lý kỹ thuật online' }
];
const DEFAULT_PERMISSIONS = {
  admin: PERMISSION_DEFS.map(function (item) { return item.id; }).concat(MENU_PERMISSION_DEFS.map(function (item) { return item.id; })),
  manager: PERMISSION_DEFS.map(function (item) { return item.id; }).filter(function (id) { return id !== 'users_manage'; })
    .concat(['menu_hr', 'menu_ticket']),
  staff: ['schedule_view', 'swap_request', 'leave_request', 'ticket_report', 'menu_hr', 'menu_ticket']
};
let HR_PERMISSIONS = null;
function setPermissions(matrix) { HR_PERMISSIONS = matrix && typeof matrix === 'object' ? matrix : null; }
function permissionMatrix() { return HR_PERMISSIONS || DEFAULT_PERMISSIONS; }
function sessionRoleKey() {
  const role = (state.session && state.session.role) || 'viewer';
  return role === 'admin' ? 'admin' : role === 'manager' ? 'manager' : 'staff';
}
function canPermission(id) {
  if (state.previewAsStaff) {
    return (DEFAULT_PERMISSIONS.staff).indexOf(id) >= 0;
  }
  const matrix = permissionMatrix();
  return ((matrix[sessionRoleKey()] || []).indexOf(id) >= 0);
}
// Quyền quản lý lịch: theo bảng phân quyền (mặc định quản trị/quản lý).
function canManageSchedule() {
  return canPermission('schedule_edit');
}function hrIsAdmin() {
  return canPermission('users_manage');
}

// =====================================================================
// Người dùng truy cập (Admin)
// =====================================================================
function hrLoadUsers() {
  return db.collection('users').get().then(function (snap) {
    HR_USERS = [];
    snap.forEach(function (docItem) {
      HR_USERS.push(Object.assign({ email: docItem.id }, docItem.data()));
    });
    HR_USERS.sort(function (a, b) { return String(a.email).localeCompare(String(b.email)); });
    state.users = HR_USERS;
    return HR_USERS;
  }).catch(function () { HR_USERS = []; return HR_USERS; });
}
function hrUsersHtml() {
  if (!hrIsAdmin()) return '<div class="panel empty-state"><h3>Không có quyền</h3><p class="small">Chỉ quản trị viên mới xem được mục này.</p></div>';
  return '<div class="panel">' +
    '<div class="panel-head"><h3>Danh sách tài khoản</h3><span class="chip" id="hrUserCount"></span></div>' +
    '<div style="display:grid;grid-template-columns:repeat(auto-fit,minmax(170px,1fr));gap:8px;margin-bottom:10px">' +
      '<div><label class="small" for="hrUserName">Họ tên</label><input id="hrUserName" type="text" style="width:100%"></div>' +
      '<div><label class="small" for="hrUserEmail">Email *</label><input id="hrUserEmail" type="email" placeholder="ten@phongvu-care.vn" style="width:100%"></div>' +
      '<div><label class="small" for="hrUserRole">Vai trò</label><select id="hrUserRole" class="select" style="width:100%"><option value="admin">Quản trị</option><option value="manager">Quản lý</option><option value="staff" selected>Nhân viên</option></select></div>' +
      '<div><label class="small" for="hrUserStatus">Trạng thái</label><select id="hrUserStatus" class="select" style="width:100%"><option value="on">Hoạt động</option><option value="off">Khóa</option></select></div>' +
      '<div style="display:flex;align-items:flex-end;gap:6px"><button type="button" class="btn btn-primary" id="hrUserSave">Lưu</button><button type="button" class="btn btn-secondary" id="hrUserReset">Mới</button></div>' +
    '</div>' +
    '<div class="table-scroll"><table class="data-table"><thead><tr><th>Email</th><th>Họ tên</th><th>Vai trò</th><th>Trạng thái</th><th></th></tr></thead><tbody id="hrUserBody"><tr><td colspan="5">Đang tải...</td></tr></tbody></table></div>' +
    '<h4 style="margin:14px 0 6px">Phân quyền theo vai trò</h4>' +
    '<p class="small muted" style="margin:0 0 6px">Tick chức năng được phép cho từng vai trò rồi bấm Lưu. Thay đổi áp dụng ngay khi tải lại trang.</p>' +
    '<div class="table-scroll"><table class="data-table compact-table"><thead><tr><th>Chức năng</th><th style="text-align:center">Quản trị</th><th style="text-align:center">Quản lý</th><th style="text-align:center">Nhân viên</th></tr></thead><tbody>' +
    PERMISSION_DEFS.concat(MENU_PERMISSION_DEFS).map(function (item) {
      return '<tr><td>' + esc(item.label) + '</td>' +
        ['admin', 'manager', 'staff'].map(function (role) {
          return '<td style="text-align:center"><input type="checkbox" class="perm-check" data-role="' + role + '" data-perm="' + item.id + '"></td>';
        }).join('') + '</tr>';
    }).join('') + '</tbody></table></div>' +
    '<div style="display:flex;justify-content:flex-end;margin-top:8px"><button type="button" class="btn btn-primary" id="hrPermSave">Lưu phân quyền</button></div>' +
  '</div>';
}
function hrRenderUsers() {
  const body = document.getElementById('hrUserBody');
  if (!body) return;
  const count = document.getElementById('hrUserCount');
  if (count) count.textContent = HR_USERS.length + ' tài khoản';
  body.innerHTML = HR_USERS.map(function (user) {
    return '<tr><td>' + esc(user.email) + '</td><td>' + esc(user.name || '') + '</td><td>' + esc(user.role || 'staff') + '</td>' +
      '<td>' + (user.status === 'off' ? '<span class="chip chip-danger">Khóa</span>' : '<span class="chip chip-ok">Hoạt động</span>') + '</td>' +
      '<td class="nowrap"><button type="button" class="btn btn-ghost btn-sm" data-hr-user-edit="' + esc(user.email) + '">Sửa</button>' +
      '<button type="button" class="btn btn-ghost btn-sm" data-hr-user-del="' + esc(user.email) + '">Xóa</button></td></tr>';
  }).join('') || '<tr><td colspan="5" class="muted">Chưa có tài khoản nào - mọi người trong domain đều dùng được.</td></tr>';
  const matrix = permissionMatrix();
  document.querySelectorAll('.perm-check').forEach(function (cb) {
    cb.checked = (matrix[cb.getAttribute('data-role')] || []).indexOf(cb.getAttribute('data-perm')) >= 0;
  });
  body.querySelectorAll('[data-hr-user-edit]').forEach(function (btn) {
    btn.addEventListener('click', function () {
      const user = HR_USERS.filter(function (x) { return x.email === btn.getAttribute('data-hr-user-edit'); })[0];
      if (!user) return;
      document.getElementById('hrUserName').value = user.name || '';
      document.getElementById('hrUserEmail').value = user.email || '';
      document.getElementById('hrUserRole').value = user.role || 'staff';
      document.getElementById('hrUserStatus').value = user.status === 'off' ? 'off' : 'on';
    });
  });
  body.querySelectorAll('[data-hr-user-del]').forEach(function (btn) {
    btn.addEventListener('click', function () {
      const email = btn.getAttribute('data-hr-user-del');
      if (!confirm('Xóa quyền của ' + email + '?')) return;
      db.collection('users').doc(email).delete().then(function () {
        toast('Đã xóa ' + email + '.', 'ok');
        return hrLoadUsers();
      }).then(hrRenderUsers).catch(function (err) { toast(err.message, 'error'); });
    });
  });
}
function hrBindUsersPage() {
  if (!hrIsAdmin()) return;
  const save = document.getElementById('hrUserSave');
  if (!save) return;
  save.addEventListener('click', function () {
    const email = String(document.getElementById('hrUserEmail').value || '').trim().toLowerCase();
    const name = String(document.getElementById('hrUserName').value || '').trim();
    const role = document.getElementById('hrUserRole').value;
    const status = document.getElementById('hrUserStatus').value;
    if (!email || email.indexOf('@') < 0) { toast('Email không hợp lệ.', 'warn'); return; }
    db.collection('users').doc(email).set({ name: name, role: role, status: status, updatedAt: new Date().toISOString() }, { merge: true }).then(function () {
      toast('Đã lưu quyền cho ' + email + '.', 'ok');
      document.getElementById('hrUserEmail').value = '';
      document.getElementById('hrUserName').value = '';
      return hrLoadUsers();
    }).then(hrRenderUsers).catch(function (err) { toast(err.message, 'error'); });
  });
  const permSave = document.getElementById('hrPermSave');
  if (permSave) permSave.addEventListener('click', function () {
    const matrix = { admin: [], manager: [], staff: [] };
    document.querySelectorAll('.perm-check').forEach(function (cb) {
      if (!cb.checked) return;
      matrix[cb.getAttribute('data-role')].push(cb.getAttribute('data-perm'));
    });
    setPermissions(matrix);
    scheduleConfigSync();
    toast('Đã lưu phân quyền.', 'ok');
    renderReport();
  });
  document.getElementById('hrUserReset').addEventListener('click', function () {
    document.getElementById('hrUserEmail').value = '';
    document.getElementById('hrUserName').value = '';
    document.getElementById('hrUserRole').value = 'staff';
    document.getElementById('hrUserStatus').value = 'on';
  });
}

// =====================================================================
// Danh sách nhân viên
// =====================================================================
function hrIsManager(emp) {
  return normVi((emp && emp.position) || '').indexOf('quan ly') >= 0;
}
function hrLoadEmployees() {
  return db.collection('hrEmployees').get().then(function (snap) {
    HR_EMPLOYEES = [];
    snap.forEach(function (docItem) { HR_EMPLOYEES.push(Object.assign({ id: docItem.id }, docItem.data())); });
    HR_EMPLOYEES.sort(function (a, b) {
      const dateA = String(a.startDate || '9999-99-99');
      const dateB = String(b.startDate || '9999-99-99');
      return dateA.localeCompare(dateB) || String(a.name || '').localeCompare(String(b.name || ''), 'vi');
    });
    hrNoteEmployeesChanged_();
    return HR_EMPLOYEES;
  }).catch(function () { HR_EMPLOYEES = []; hrNoteEmployeesChanged_(); return HR_EMPLOYEES; });
}
const HR_POSITIONS = ['Kỹ thuật viên', 'Trưởng nhóm', 'Quản lý', 'Nhân viên CSKH', 'Thực tập sinh', 'Khác'];
const HR_TEAMS = ['Kỹ thuật online', 'CSKH', 'Bảo hành', 'Khác'];
function hrEmployeesPageHtml() {
  const canManageEmployees = canPermission('employees_manage');
  function field(id, label, type, extra) {
    return '<div><label class="small" for="' + id + '">' + label + '</label><input id="' + id + '" type="' + type + '"' + (extra || '') + ' style="width:100%"></div>';
  }
  return '<div class="panel">' +
    '<div class="panel-head"><h3>Nhân sự team</h3><span class="chip" id="hrEmpCount"></span></div>' +
    (canManageEmployees ? '<div style="display:grid;grid-template-columns:repeat(auto-fit,minmax(160px,1fr));gap:8px;margin-bottom:10px">' +
      field('hrEmpCode', 'MSNV', 'text') + field('hrEmpName', 'Họ tên *', 'text') + field('hrEmpPhone', 'SĐT', 'text') +
      field('hrEmpEmail', 'Email', 'email') +
      '<div><label class="small" for="hrEmpPosition">Chức vụ</label><select id="hrEmpPosition" class="select" style="width:100%">' + HR_POSITIONS.map(function (v) { return '<option value="' + esc(v) + '">' + esc(v) + '</option>'; }).join('') + '</select></div>' +
      '<div><label class="small" for="hrEmpTeam">Nhóm / Team</label><select id="hrEmpTeam" class="select" style="width:100%">' + HR_TEAMS.map(function (v) { return '<option value="' + esc(v) + '">' + esc(v) + '</option>'; }).join('') + '</select></div>' +
      field('hrEmpStart', 'Ngày vào làm', 'date') + field('hrEmpEnd', 'Ngày nghỉ việc', 'date') +
      '<div><label class="small" for="hrEmpStatus">Trạng thái</label><select id="hrEmpStatus" class="select" style="width:100%"><option value="active">Đang làm</option><option value="inactive">Đã nghỉ</option></select></div>' +

      '<div style="display:flex;align-items:flex-end;gap:6px"><button type="button" class="btn btn-primary" id="hrEmpSave">Lưu</button><button type="button" class="btn btn-secondary" id="hrEmpReset">Mới</button></div>' +
    '</div>' : '<p class="small muted">Bạn có quyền xem danh sách, nhưng không được chỉnh sửa thông tin nhân viên.</p>') +
    '<div class="table-scroll"><table class="data-table"><thead><tr><th>MSNV</th><th>Họ tên</th><th>Chức vụ</th><th>Team</th><th>SĐT</th><th>Email</th><th>Vào làm</th><th>Nghỉ việc</th><th>Trạng thái</th>' + (canManageEmployees ? '<th></th>' : '') + '</tr></thead><tbody id="hrEmpBody"><tr><td colspan="' + (canManageEmployees ? '10' : '9') + '">Đang tải...</td></tr></tbody></table></div>' +
  '</div>';
}
function hrRenderEmployees() {
  const body = document.getElementById('hrEmpBody');
  if (!body) return;
  const canManageEmployees = canPermission('employees_manage');
  const colSpan = canManageEmployees ? 10 : 9;
  const count = document.getElementById('hrEmpCount');
  if (count) count.textContent = HR_EMPLOYEES.length + ' nhân viên';
  body.innerHTML = HR_EMPLOYEES.map(function (emp) {
    return '<tr><td>' + esc(emp.code || '') + '</td><td><strong>' + esc(emp.name || '') + '</strong></td>' +
      '<td>' + esc(emp.position || '') + '</td><td>' + esc(emp.team || '') + '</td>' +
      '<td>' + esc(emp.phone || '') + '</td><td>' + esc(emp.email || '') + '</td>' +
      '<td class="nowrap">' + esc(emp.startDate || '') + '</td><td class="nowrap">' + esc(emp.endDate || '') + '</td>' +
      '<td>' + (emp.status === 'inactive' ? '<span class="chip chip-warn">Đã nghỉ</span>' : '<span class="chip chip-ok">Đang làm</span>') +
        (hrIsManager(emp) ? ' <span class="chip chip-brand">Quản lý</span>' : '') + '</td>' +
      (canManageEmployees
        ? '<td class="nowrap"><button type="button" class="btn btn-ghost btn-sm" data-hr-emp-edit="' + esc(emp.id) + '">Sửa</button>' +
          '<button type="button" class="btn btn-ghost btn-sm" data-hr-emp-del="' + esc(emp.id) + '">Xóa</button></td></tr>'
        : '</tr>');
  }).join('') || '<tr><td colspan="' + colSpan + '" class="muted">Chưa có nhân viên nào.</td></tr>';
  if (!canManageEmployees) return;
  body.querySelectorAll('[data-hr-emp-edit]').forEach(function (btn) {
    btn.addEventListener('click', function () {
      const emp = HR_EMPLOYEES.filter(function (x) { return x.id === btn.getAttribute('data-hr-emp-edit'); })[0];
      if (!emp) return;
      document.getElementById('hrEmpCode').value = emp.code || '';
      document.getElementById('hrEmpName').value = emp.name || '';
      document.getElementById('hrEmpPhone').value = emp.phone || '';
      document.getElementById('hrEmpEmail').value = emp.email || '';
      document.getElementById('hrEmpPosition').value = emp.position || '';
      document.getElementById('hrEmpTeam').value = emp.team || '';
      document.getElementById('hrEmpStart').value = emp.startDate || '';
      document.getElementById('hrEmpEnd').value = emp.endDate || '';
      document.getElementById('hrEmpStatus').value = emp.status || 'active';
      document.getElementById('hrEmpSave').setAttribute('data-editing', emp.id);
    });
  });
  body.querySelectorAll('[data-hr-emp-del]').forEach(function (btn) {
    btn.addEventListener('click', function () {
      const id = btn.getAttribute('data-hr-emp-del');
      const emp = HR_EMPLOYEES.filter(function (x) { return x.id === id; })[0];
      if (!confirm('Xóa nhân viên ' + ((emp && emp.name) || id) + '?')) return;
      db.collection('hrEmployees').doc(id).delete().then(function () {
        toast('Đã xóa.', 'ok');
        return hrLoadEmployees();
      }).then(hrRenderEmployees).catch(function (err) { toast(err.message, 'error'); });
    });
  });
}
function hrBindEmployeesPage() {
  if (!canPermission('employees_manage')) return;
  const saveBtn = document.getElementById('hrEmpSave');
  if (!saveBtn) return;
  saveBtn.addEventListener('click', function () {
    const name = String(document.getElementById('hrEmpName').value || '').trim();
    if (!name) { toast('Hãy nhập họ tên.', 'warn'); return; }
    const data = {
      code: String(document.getElementById('hrEmpCode').value || '').trim(),
      name: name,
      phone: String(document.getElementById('hrEmpPhone').value || '').trim(),
      email: String(document.getElementById('hrEmpEmail').value || '').trim(),
      position: String(document.getElementById('hrEmpPosition').value || '').trim(),
      team: String(document.getElementById('hrEmpTeam').value || '').trim(),
      startDate: String(document.getElementById('hrEmpStart').value || ''),
      endDate: String(document.getElementById('hrEmpEnd').value || ''),
      status: document.getElementById('hrEmpStatus').value,
      updatedAt: new Date().toISOString()
    };
    const editingId = saveBtn.getAttribute('data-editing');
    const op = editingId
      ? db.collection('hrEmployees').doc(editingId).set(data, { merge: true })
      : db.collection('hrEmployees').add(data);
    op.then(function () {
      toast('Đã lưu nhân viên ' + name + '.', 'ok');
      saveBtn.removeAttribute('data-editing');
      ['hrEmpCode', 'hrEmpName', 'hrEmpPhone', 'hrEmpEmail', 'hrEmpPosition', 'hrEmpTeam', 'hrEmpStart', 'hrEmpEnd'].forEach(function (id) { document.getElementById(id).value = ''; });
      return hrLoadEmployees();
    }).then(hrRenderEmployees).catch(function (err) { toast(err.message, 'error'); });
  });
  document.getElementById('hrEmpReset').addEventListener('click', function () {
    saveBtn.removeAttribute('data-editing');
    ['hrEmpCode', 'hrEmpName', 'hrEmpPhone', 'hrEmpEmail', 'hrEmpPosition', 'hrEmpTeam', 'hrEmpStart', 'hrEmpEnd'].forEach(function (id) { document.getElementById(id).value = ''; });
  });
}

// =====================================================================
// Cài đặt ca làm việc
// =====================================================================
function hrLoadShifts() {
  return db.collection('shifts').get().then(function (snap) {
    HR_SHIFTS = [];
    snap.forEach(function (docItem) { HR_SHIFTS.push(Object.assign({ id: docItem.id }, docItem.data())); });
    HR_SHIFTS.sort(function (a, b) {
      const byTime = String(a.start || '99:99').localeCompare(String(b.start || '99:99'));
      if (byTime) return byTime;
      return String(a.short || a.name || '').localeCompare(String(b.short || b.name || ''), 'vi');
    });
    return HR_SHIFTS;
  }).catch(function () { HR_SHIFTS = []; return HR_SHIFTS; });
}
function normalizeHexColor(value) {
  let v = String(value || '').trim();
  if (v && v[0] !== '#') v = '#' + v;
  return /^#[0-9a-fA-F]{6}$/.test(v) ? v.toLowerCase() : '';
}function hrShiftsPageHtml() {
  return '<div class="panel">' +
    '<div class="panel-head"><h3>Ca làm việc</h3><span class="chip" id="hrShiftCount"></span></div>' +
    '<div style="display:flex;gap:10px;flex-wrap:wrap;align-items:flex-end;margin-bottom:12px">' +
      '<div style="width:170px"><label class="small" for="hrShiftName">Tên ca *</label><input id="hrShiftName" type="text" placeholder="Ca sáng" style="width:100%"></div>' +
      '<div style="width:110px"><label class="small" for="hrShiftShort">Viết tắt</label><input id="hrShiftShort" type="text" placeholder="CS" style="width:100%"></div>' +
      '<div style="width:110px"><label class="small" for="hrShiftStart">Bắt đầu</label><input id="hrShiftStart" type="time" value="08:00" style="width:100%"></div>' +
      '<div style="width:110px"><label class="small" for="hrShiftEnd">Kết thúc</label><input id="hrShiftEnd" type="time" value="17:00" style="width:100%"></div>' +
      '<div style="width:100px"><label class="small" for="hrShiftCapacity">Tối đa/ngày</label><input id="hrShiftCapacity" type="number" min="0" placeholder="0" style="width:100%"></div>' +
      '<div><label class="small" for="hrShiftColor">Màu</label>' +
        '<div style="display:flex;gap:6px;align-items:center">' +
          '<input id="hrShiftColor" type="color" value="#2563eb" style="width:38px;height:36px;padding:0;border-radius:8px">' +
          '<input id="hrShiftColorHex" type="text" placeholder="#2563eb" style="width:96px">' +
          '<div id="hrColorSwatches" style="display:flex;gap:4px">' +
            ['#2563eb', '#0ea5e9', '#16a34a', '#f59e0b', '#dc2626', '#7c3aed', '#94a3b8', '#e6781e'].map(function (c) {
              return '<button type="button" class="btn" data-swatch="' + c + '" title="' + c + '" style="width:20px;height:20px;padding:0;border-radius:6px;background:' + c + ';border:1px solid rgba(15,23,42,.15)"></button>';
            }).join('') +
          '</div>' +
        '</div></div>' +
      '<div style="display:flex;gap:6px;margin-left:auto"><button type="button" class="btn btn-primary" id="hrShiftSave">Lưu</button><button type="button" class="btn btn-secondary" id="hrShiftReset">Mới</button></div>' +
    '</div>' +
    '<div class="table-scroll"><table class="data-table"><thead><tr><th>Viết tắt</th><th>Tên ca</th><th>Giờ</th><th>Màu</th><th>Tối đa/ngày</th><th></th></tr></thead><tbody id="hrShiftBody"><tr><td colspan="5">Đang tải...</td></tr></tbody></table></div>' +
  '</div>';
}
function hrRenderShifts() {
  const body = document.getElementById('hrShiftBody');
  if (!body) return;
  const count = document.getElementById('hrShiftCount');
  if (count) count.textContent = HR_SHIFTS.length + ' ca';
  const GROUP_ORDER = [
    { key: 'CS', label: 'Nhóm ca sáng (CS)' },
    { key: 'HC', label: 'Nhóm hành chánh (HC)' },
    { key: 'CC', label: 'Nhóm ca chiều (CC)' },
    { key: 'CT', label: 'Nhóm ca tối (CT)' },
    { key: 'NGHI', label: 'Nghỉ / khác' }
  ];
  function groupOf(shift) {
    const shortName = String(shift.short || shift.name || '').toUpperCase();
    const base = shortName.split('/')[0].trim();
    return ['CS', 'HC', 'CC', 'CT'].indexOf(base) >= 0 ? base : 'NGHI';
  }
  let rowsHtml = '';
  GROUP_ORDER.forEach(function (group) {
    const items = HR_SHIFTS.filter(function (shift) { return groupOf(shift) === group.key; });
    if (!items.length) return;
    rowsHtml += '<tr style="background:#f1f5f9"><td colspan="6" style="font-weight:800;color:#334155">' + esc(group.label) + ' <span class="chip">' + items.length + '</span></td></tr>';
    items.forEach(function (shift) {
      rowsHtml += '<tr><td><span class="chip">' + esc(shift.short || shift.name || '') + '</span></td>' +
        '<td><strong>' + esc(shift.name || '') + '</strong></td>' +
        '<td>' + esc(shift.start || '') + ' - ' + esc(shift.end || '') + '</td>' +
        '<td><span style="display:inline-block;width:18px;height:18px;border-radius:5px;background:' + esc(shift.color || '#2563eb') + '"></span> ' + esc(shift.color || '') + '</td>' +
        '<td>' + (shift.capacity ? esc(String(shift.capacity)) : '∞') + '</td>' +
        '<td class="nowrap"><button type="button" class="btn btn-ghost btn-sm" data-hr-shift-edit="' + esc(shift.id) + '">Sửa</button>' +
        '<button type="button" class="btn btn-ghost btn-sm" data-hr-shift-del="' + esc(shift.id) + '">Xóa</button></td></tr>';
    });
  });
  body.innerHTML = rowsHtml || '<tr><td colspan="6" class="muted">Chưa có ca nào.</td></tr>';
  body.querySelectorAll('[data-hr-shift-edit]').forEach(function (btn) {
    btn.addEventListener('click', function () {
      const shift = HR_SHIFTS.filter(function (x) { return x.id === btn.getAttribute('data-hr-shift-edit'); })[0];
      if (!shift) return;
      document.getElementById('hrShiftName').value = shift.name || '';
      document.getElementById('hrShiftShort').value = shift.short || '';
      document.getElementById('hrShiftStart').value = shift.start || '';
      document.getElementById('hrShiftEnd').value = shift.end || '';
      document.getElementById('hrShiftColor').value = shift.color || '#2563eb';
      document.getElementById('hrShiftColorHex').value = shift.color || '';
      document.getElementById('hrShiftCapacity').value = shift.capacity || '';
      document.getElementById('hrShiftSave').setAttribute('data-editing', shift.id);
    });
  });
  body.querySelectorAll('[data-hr-shift-del]').forEach(function (btn) {
    btn.addEventListener('click', function () {
      const id = btn.getAttribute('data-hr-shift-del');
      if (!confirm('Xóa ca này?')) return;
      db.collection('shifts').doc(id).delete().then(function () { toast('Đã xóa ca.', 'ok'); return hrLoadShifts(); }).then(hrRenderShifts).catch(function (err) { toast(err.message, 'error'); });
    });
  });
}
function hrBindShiftsPage() {
  const saveBtn = document.getElementById('hrShiftSave');
  if (!saveBtn) return;
  saveBtn.addEventListener('click', function () {
    const name = String(document.getElementById('hrShiftName').value || '').trim();
    if (!name) { toast('Hãy nhập tên ca.', 'warn'); return; }
    const data = {
      name: name,
      short: String(document.getElementById('hrShiftShort').value || '').trim(),
      start: document.getElementById('hrShiftStart').value || '',
      end: document.getElementById('hrShiftEnd').value || '',
      color: normalizeHexColor(document.getElementById('hrShiftColorHex').value) || document.getElementById('hrShiftColor').value || '#2563eb',
      capacity: Number(document.getElementById('hrShiftCapacity').value || 0),
      updatedAt: new Date().toISOString()
    };
    const editingId = saveBtn.getAttribute('data-editing');
    const op = editingId ? db.collection('shifts').doc(editingId).set(data, { merge: true }) : db.collection('shifts').add(data);
    op.then(function () {
      toast('Đã lưu ca ' + name + '.', 'ok');
      saveBtn.removeAttribute('data-editing');
      document.getElementById('hrShiftName').value = '';
      return hrLoadShifts();
    }).then(hrRenderShifts).catch(function (err) { toast(err.message, 'error'); });
  });
  const colorInput = document.getElementById('hrShiftColor');
  const colorHex = document.getElementById('hrShiftColorHex');
  if (colorInput && colorHex) {
    colorInput.addEventListener('input', function () { colorHex.value = colorInput.value; });
    colorHex.addEventListener('input', function () {
      const normalized = normalizeHexColor(colorHex.value);
      if (normalized) colorInput.value = normalized;
    });
    ui_box_swatches: {
      document.querySelectorAll('[data-swatch]').forEach(function (btn) {
        btn.addEventListener('click', function () {
          const color = btn.getAttribute('data-swatch');
          colorInput.value = color;
          colorHex.value = color;
        });
      });
    }
  }
  document.getElementById('hrShiftReset').addEventListener('click', function () {
    saveBtn.removeAttribute('data-editing');
    document.getElementById('hrShiftName').value = '';
    document.getElementById('hrShiftShort').value = '';
  });
}

// =====================================================================
// Cài đặt nghỉ phép / nghỉ lễ
// =====================================================================
function hrLoadHolidays() {
  return Promise.all([
    db.collection('holidays').get(),
    db.collection('config').doc('leaveSettings').get(),
    db.collection('config').doc('workPeriod').get(),
    db.collection('leaveTypes').get()
  ]).then(function (results) {
    HR_HOLIDAYS = [];
    results[0].forEach(function (docItem) { HR_HOLIDAYS.push(Object.assign({ id: docItem.id }, docItem.data())); });
    HR_HOLIDAYS.sort(function (a, b) { return String(a.date || '').localeCompare(String(b.date || '')); });
    HR_LEAVE_SETTINGS = results[1].exists ? results[1].data() : { annualDays: 12 };
    HR_WORK_PERIOD = results[2].exists ? Object.assign({ startDay: 1 }, results[2].data()) : { startDay: 1 };
    HR_LEAVE_TYPES_LIST = [];
    results[3].forEach(function (docItem) { HR_LEAVE_TYPES_LIST.push(Object.assign({ id: docItem.id }, docItem.data())); });
    return HR_HOLIDAYS;
  }).catch(function () { HR_HOLIDAYS = []; HR_LEAVE_SETTINGS = { annualDays: 12 }; return HR_HOLIDAYS; });
}
let HR_LEAVE_SETTINGS = { annualDays: 12 };
let HR_WORK_PERIOD = { startDay: 1 };
// Kỳ tính công chứa ngày d: từ ngày startDay của tháng trước/đầu kỳ tới ngày startDay-1 tháng sau.
function hrPeriodRange(date, startDay) {
  const day = Number(startDay) || 1;
  const d = date || new Date();
  if (d.getDate() >= day) {
    return { from: new Date(d.getFullYear(), d.getMonth(), day), to: new Date(d.getFullYear(), d.getMonth() + 1, day - 1) };
  }
  return { from: new Date(d.getFullYear(), d.getMonth() - 1, day), to: new Date(d.getFullYear(), d.getMonth(), day - 1) };
}
function hrFmtDay(date) {
  return ('0' + date.getDate()).slice(-2) + '/' + ('0' + (date.getMonth() + 1)).slice(-2) + '/' + date.getFullYear();
}
function hrPeriodPreviewText() {
  const startDay = HR_WORK_PERIOD.startDay || 1;
  const current = hrPeriodRange(new Date(), startDay);
  const previous = hrPeriodRange(new Date(current.from.getTime() - 86400000), startDay);
  return 'Kỳ hiện tại: ' + hrFmtDay(current.from) + ' - ' + hrFmtDay(current.to) +
    ' · Kỳ trước: ' + hrFmtDay(previous.from) + ' - ' + hrFmtDay(previous.to);
}
function hrHolidaysPageHtml() {
  return '<div class="panel">' +
    '<div class="panel-head"><h3>Ngày nghỉ lễ</h3><span class="chip" id="hrHolidayCount"></span></div>' +
    '<div style="display:grid;grid-template-columns:repeat(auto-fit,minmax(160px,1fr));gap:8px;margin-bottom:10px">' +
      '<div><label class="small" for="hrHolidayDate">Ngày *</label><input id="hrHolidayDate" type="date" style="width:100%"></div>' +
      '<div><label class="small" for="hrHolidayName">Tên ngày lễ</label><input id="hrHolidayName" type="text" placeholder="Tết dương lịch" style="width:100%"></div>' +
      '<div style="display:flex;align-items:flex-end"><button type="button" class="btn btn-primary" id="hrHolidayAdd">Thêm ngày lễ</button></div>' +
    '</div>' +
    '<div class="table-scroll"><table class="data-table"><thead><tr><th>Ngày</th><th>Tên</th><th></th></tr></thead><tbody id="hrHolidayBody"><tr><td colspan="3">Đang tải...</td></tr></tbody></table></div>' +
  '</div>' +
  '<div class="panel">' +
    '<div class="panel-head"><h3>Cài đặt nghỉ phép</h3></div>' +
    '<div style="display:flex;gap:8px;align-items:flex-end;flex-wrap:wrap">' +
      '<div><label class="small" for="hrAnnualDays">Số ngày phép mỗi năm</label><input id="hrAnnualDays" type="number" min="0" step="0.5" style="width:140px"></div>' +
      '<button type="button" class="btn btn-primary" id="hrSaveLeaveSettings">Lưu cài đặt</button>' +
    '</div>' +
    '<p class="small muted" style="margin:8px 0 0">Ngày lễ được tính là ngày nghỉ khi sắp lịch tự động.</p>' +
  '</div>' +
  '<div class="panel">' +
    '<div class="panel-head"><h3>Kỳ tính công</h3></div>' +
    '<div style="display:flex;gap:8px;align-items:flex-end;flex-wrap:wrap">' +
      '<div><label class="small" for="hrPeriodStartDay">Ngày bắt đầu kỳ công</label>' +
        '<input id="hrPeriodStartDay" type="number" min="1" max="28" style="width:120px"></div>' +
      '<button type="button" class="btn btn-primary" id="hrSavePeriod">Lưu kỳ công</button>' +
    '</div>' +
    '<p class="small muted" style="margin:8px 0 0" id="hrPeriodPreview"></p>' +
  '</div>' +
  '<div class="panel">' +
    '<div class="panel-head"><h3>Danh mục loại nghỉ</h3><span class="chip" id="hrLeaveTypeCount"></span></div>' +
    '<div style="display:flex;gap:8px;margin-bottom:10px">' +
      '<input id="hrLeaveTypeName" type="text" placeholder="Tên loại nghỉ (vd: Nghỉ ốm)" style="flex:1">' +
      '<button type="button" class="btn btn-primary" id="hrLeaveTypeAdd">Thêm</button>' +
    '</div>' +
    '<div class="table-scroll"><table class="data-table"><thead><tr><th>Tên loại nghỉ</th><th></th></tr></thead><tbody id="hrLeaveTypeBody"></tbody></table></div>' +
  '</div>';
}
function hrRenderHolidays() {
  const body = document.getElementById('hrHolidayBody');
  if (body) {
    const count = document.getElementById('hrHolidayCount');
    if (count) count.textContent = HR_HOLIDAYS.length + ' ngày';
    body.innerHTML = HR_HOLIDAYS.map(function (holiday) {
      return '<tr><td>' + esc(holiday.date || '') + '</td><td>' + esc(holiday.name || '') + '</td>' +
        '<td><button type="button" class="btn btn-ghost btn-sm" data-hr-holiday-del="' + esc(holiday.id) + '">Xóa</button></td></tr>';
    }).join('') || '<tr><td colspan="3" class="muted">Chưa có ngày lễ nào.</td></tr>';
    body.querySelectorAll('[data-hr-holiday-del]').forEach(function (btn) {
      btn.addEventListener('click', function () {
        db.collection('holidays').doc(btn.getAttribute('data-hr-holiday-del')).delete().then(function () { toast('Đã xóa ngày lễ.', 'ok'); return hrLoadHolidays(); }).then(hrRenderHolidays).catch(function (err) { toast(err.message, 'error'); });
      });
    });
  }
  const annual = document.getElementById('hrAnnualDays');
  if (annual) annual.value = HR_LEAVE_SETTINGS.annualDays;
  const periodInput = document.getElementById('hrPeriodStartDay');
  if (periodInput) periodInput.value = HR_WORK_PERIOD.startDay || 1;
  const periodPreview = document.getElementById('hrPeriodPreview');
  if (periodPreview) periodPreview.textContent = hrPeriodPreviewText();
  const schedChip = document.getElementById('hrSchedPeriod');
  if (schedChip) {
    const range = hrPeriodRange(new Date(), HR_WORK_PERIOD.startDay || 1);
    schedChip.textContent = 'Kỳ công: ' + hrFmtDay(range.from) + ' - ' + hrFmtDay(range.to);
  }
  const typeBody = document.getElementById('hrLeaveTypeBody');
  if (typeBody) {
    const types = hrLeaveTypes();
    const typeCount = document.getElementById('hrLeaveTypeCount');
    if (typeCount) typeCount.textContent = types.length + ' loại' + (HR_LEAVE_TYPES_LIST.length ? '' : ' (mặc định)');
    typeBody.innerHTML = types.map(function (item) {
      return '<tr><td>' + esc(item.name) + '</td><td class="nowrap">' +
        (HR_LEAVE_TYPES_LIST.length
          ? '<button type="button" class="btn btn-ghost btn-sm" data-lt-edit="' + esc(item.id) + '">Sửa</button>' +
            '<button type="button" class="btn btn-ghost btn-sm" data-lt-del="' + esc(item.id) + '">Xóa</button>'
          : '<span class="chip">mặc định</span>') + '</td></tr>';
    }).join('') || '<tr><td colspan="2" class="muted">Chưa có loại nghỉ.</td></tr>';
    typeBody.querySelectorAll('[data-lt-edit]').forEach(function (btn) {
      btn.addEventListener('click', function () {
        const item = HR_LEAVE_TYPES_LIST.filter(function (x) { return x.id === btn.getAttribute('data-lt-edit'); })[0];
        if (!item) return;
        document.getElementById('hrLeaveTypeName').value = item.name || '';
        const addBtn = document.getElementById('hrLeaveTypeAdd');
        addBtn.setAttribute('data-editing', item.id);
        addBtn.textContent = 'Lưu';
      });
    });
    typeBody.querySelectorAll('[data-lt-del]').forEach(function (btn) {
      btn.addEventListener('click', function () {
        if (!confirm('Xóa loại nghỉ này?')) return;
        db.collection('leaveTypes').doc(btn.getAttribute('data-lt-del')).delete().then(function () { toast('Đã xóa.', 'ok'); return hrLoadHolidays(); }).then(hrRenderHolidays).catch(function (err) { toast(err.message, 'error'); });
      });
    });
  }
}
function hrBindHolidaysPage() {
  const add = document.getElementById('hrHolidayAdd');
  if (!add) return;
  add.addEventListener('click', function () {
    const date = document.getElementById('hrHolidayDate').value;
    if (!date) { toast('Hãy chọn ngày.', 'warn'); return; }
    db.collection('holidays').add({ date: date, name: String(document.getElementById('hrHolidayName').value || '').trim() }).then(function () {
      toast('Đã thêm ngày lễ.', 'ok');
      document.getElementById('hrHolidayDate').value = '';
      document.getElementById('hrHolidayName').value = '';
      return hrLoadHolidays();
    }).then(hrRenderHolidays).catch(function (err) { toast(err.message, 'error'); });
  });
  const typeAdd = document.getElementById('hrLeaveTypeAdd');
  if (typeAdd) typeAdd.addEventListener('click', function () {
    const name = String(document.getElementById('hrLeaveTypeName').value || '').trim();
    if (!name) { toast('Hãy nhập tên loại nghỉ.', 'warn'); return; }
    const editingId = typeAdd.getAttribute('data-editing');
    const op = editingId ? db.collection('leaveTypes').doc(editingId).set({ name: name }, { merge: true }) : db.collection('leaveTypes').add({ name: name });
    op.then(function () {
      toast('Đã lưu loại nghỉ.', 'ok');
      typeAdd.removeAttribute('data-editing');
      typeAdd.textContent = 'Thêm';
      document.getElementById('hrLeaveTypeName').value = '';
      return hrLoadHolidays();
    }).then(hrRenderHolidays).catch(function (err) { toast(err.message, 'error'); });
  });
  const savePeriod = document.getElementById('hrSavePeriod');
  if (savePeriod) savePeriod.addEventListener('click', function () {
    const startDay = Math.min(28, Math.max(1, Number(document.getElementById('hrPeriodStartDay').value) || 1));
    db.collection('config').doc('workPeriod').set({ startDay: startDay }, { merge: true }).then(function () {
      HR_WORK_PERIOD = { startDay: startDay };
      document.getElementById('hrPeriodPreview').textContent = hrPeriodPreviewText();
      toast('Đã lưu kỳ tính công.', 'ok');
    }).catch(function (err) { toast(err.message, 'error'); });
  });
  document.getElementById('hrSaveLeaveSettings').addEventListener('click', function () {
    const annualDays = Number(document.getElementById('hrAnnualDays').value || 0);
    db.collection('config').doc('leaveSettings').set({ annualDays: annualDays }, { merge: true }).then(function () {
      HR_LEAVE_SETTINGS = { annualDays: annualDays };
      toast('Đã lưu cài đặt nghỉ phép.', 'ok');
    }).catch(function (err) { toast(err.message, 'error'); });
  });
}

// =====================================================================
// Ràng buộc ca làm việc (vd: Tuấn thứ 2 không làm CC)
// =====================================================================
let HR_SHIFT_RULES = [];
let HR_SCHEDULE_SETTINGS = { autoShiftIds: [], sundayWorkers: 2, managerRule: true, dailyCounts: {}, weekdayWorkers: {} };
function openScheduleViewDialog() {
  const grid = document.getElementById('hrSchedGrid');
  if (!grid || !grid.querySelector('table')) { toast('Chưa có bảng lịch để xem.', 'warn'); return; }
  const ui = openModal('schedViewModal', 1600);
  ui.modal.style.padding = '10px';
  ui.box.style.maxWidth = '97vw';
  ui.box.style.width = '97vw';
  ui.box.style.maxHeight = '94vh';
  ui.box.innerHTML =
    '<div style="display:flex;align-items:center;gap:10px"><h3 style="margin:0;flex:1">Toàn bảng ca - ' + esc(HR_SCHEDULE_MONTH) + '</h3>' +
    '<button type="button" class="btn btn-secondary btn-sm" id="svPrint">🖨 In</button>' +
    '<button type="button" class="btn btn-primary btn-sm" id="svClose">Đóng</button></div>' +
    '<div class="table-scroll" id="svBody" style="max-height:80vh;overflow:auto"></div>';
  const clone = grid.querySelector('table').cloneNode(true);
  // Thay dropdown bằng nhãn màu gọn - bỏ mũi tên cho dễ nhìn.
  clone.querySelectorAll('select').forEach(function (select) {
    const value = select.options[select.selectedIndex] ? select.options[select.selectedIndex].textContent : '';
    const label = document.createElement('span');
    label.textContent = value || '·';
    const bg = select.style.background || '';
    const borderLeft = select.style.borderLeft || '';
    label.style.cssText = 'display:inline-block;min-width:40px;text-align:center;padding:2px 6px;border-radius:6px;font-size:12px;font-weight:600;' +
      (bg ? 'background:' + bg + ';' : '') + (borderLeft ? borderLeft + ';' : '');
    select.parentNode.replaceChild(label, select);
  });
  document.getElementById('svBody').appendChild(clone);
  document.getElementById('svClose').onclick = function () { ui.modal.remove(); };
  document.getElementById('svPrint').onclick = function () { window.print(); };
}
function openScheduleSettingsDialog() {
  const ui = openModal('scheduleSettingsModal', 640);
  ui.box.innerHTML =
    '<div style="display:flex;align-items:center;gap:10px"><h3 style="margin:0;flex:1">Quy tắc sắp lịch</h3><button type="button" class="btn btn-ghost btn-sm" id="ssClose">Đóng</button></div>' +
    '<p class="small muted" style="margin:0">Các quy tắc áp dụng khi bấm ⚡ Sắp tự động.</p>' +
    '<div><label class="small"><strong>Ca được dùng để sắp tự động</strong> (chỉ áp dụng ca làm việc thật)</label><div id="ssShifts" style="display:flex;gap:10px;flex-wrap:wrap;margin-top:4px"></div></div>' +
    '<div><label class="small"><strong>Số người mỗi ca mỗi ngày</strong> (0 = không giới hạn - ai dư ra sẽ OFF)</label><div id="ssCounts" style="display:grid;grid-template-columns:repeat(auto-fit,minmax(150px,1fr));gap:8px;margin-top:4px"></div></div>' +
    '<div><label class="small"><strong>Số ca tối đa mỗi người mỗi tuần</strong> (0 = không giới hạn)</label><div id="ssWeekly" style="display:grid;grid-template-columns:repeat(auto-fit,minmax(150px,1fr));gap:8px;margin-top:4px"></div></div>' +
    '<div><label class="small"><strong>Số người làm mỗi ngày trong tuần</strong> (để trống = không giới hạn)</label><div id="ssWeekday" style="display:grid;grid-template-columns:repeat(7,minmax(60px,1fr));gap:6px;margin-top:4px"></div></div>' +
    '<div style="display:grid;grid-template-columns:repeat(auto-fit,minmax(200px,1fr));gap:10px">' +
      '<div><label class="small" for="ssSunday">Số người trực Chủ nhật</label><input id="ssSunday" type="number" min="1" style="width:100%"></div>' +
      '<div style="display:flex;align-items:flex-end"><label class="small" style="display:flex;gap:6px;align-items:center"><input id="ssManager" type="checkbox"> Áp dụng quy tắc quản lý (CS, T7 làm, CN nghỉ)</label></div>' +
    '</div>' +
    '<div style="display:flex;gap:8px;justify-content:flex-end"><button type="button" class="btn btn-primary" id="ssSave">Lưu quy tắc</button></div>';
  document.getElementById('ssClose').onclick = function () { ui.modal.remove(); };
  Promise.all([hrLoadShifts()]).then(function () {
    const configured = Array.isArray(HR_SCHEDULE_SETTINGS.autoShiftIds) ? HR_SCHEDULE_SETTINGS.autoShiftIds : [];
    document.getElementById('ssShifts').innerHTML = HR_SHIFTS.map(function (shift) {
      const key = normVi(shift.short || shift.name).replace(/\s+/g, '');
      const isMain = ['cs', 'hc', 'cc'].indexOf(key) >= 0;
      const checked = configured.length ? configured.indexOf(shift.id) >= 0 : isMain;
      return '<label class="small" style="display:flex;gap:4px;align-items:center"><input type="checkbox" class="ss-shift" value="' + esc(shift.id) + '"' + (checked ? ' checked' : '') + '> ' + esc(shift.short || shift.name) + '</label>';
    }).join('');
    const dailyCounts = HR_SCHEDULE_SETTINGS.dailyCounts || {};
    document.getElementById('ssCounts').innerHTML = HR_SHIFTS.map(function (shift) {
      return '<div style="display:flex;gap:6px;align-items:center"><span class="chip" style="min-width:52px;justify-content:center">' + esc(shift.short || shift.name) + '</span>' +
        '<input type="number" min="0" class="ss-count" data-shift="' + esc(shift.id) + '" value="' + esc(String(dailyCounts[shift.id] || '')) + '" placeholder="0" style="width:80px"></div>';
    }).join('');
    const weekdayNames = [['1', 'T2'], ['2', 'T3'], ['3', 'T4'], ['4', 'T5'], ['5', 'T6'], ['6', 'T7'], ['0', 'CN']];
    const weekdayCfg = HR_SCHEDULE_SETTINGS.weekdayWorkers || {};
    document.getElementById('ssWeekday').innerHTML = weekdayNames.map(function (pair) {
      return '<div><div class="small" style="text-align:center;font-weight:700">' + pair[1] + '</div>' +
        '<input type="number" min="0" class="ss-weekday" data-dow="' + pair[0] + '" value="' + esc(String(weekdayCfg[pair[0]] || '')) + '" placeholder="-" style="width:100%"></div>';
    }).join('');
    const weeklyMax = HR_SCHEDULE_SETTINGS.weeklyShiftMax || {};
    document.getElementById('ssWeekly').innerHTML = HR_SHIFTS.map(function (shift) {
      return '<div style="display:flex;gap:6px;align-items:center"><span class="chip" style="min-width:52px;justify-content:center">' + esc(shift.short || shift.name) + '</span>' +
        '<input type="number" min="0" class="ss-weekly" data-shift="' + esc(shift.id) + '" value="' + esc(String(weeklyMax[shift.id] || '')) + '" placeholder="0" style="width:80px"></div>';
    }).join('');
    document.getElementById('ssSunday').value = HR_SCHEDULE_SETTINGS.sundayWorkers || 2;
    document.getElementById('ssManager').checked = HR_SCHEDULE_SETTINGS.managerRule !== false;
  });
  document.getElementById('ssSave').onclick = function () {
    const ids = Array.from(ui.box.querySelectorAll('.ss-shift')).filter(function (cb) { return cb.checked; }).map(function (cb) { return cb.value; });
    const dailyCounts = {};
    ui.box.querySelectorAll('.ss-count').forEach(function (input) {
      const value = Number(input.value || 0);
      if (value > 0) dailyCounts[input.getAttribute('data-shift')] = value;
    });
    const weekdayWorkers = {};
    ui.box.querySelectorAll('.ss-weekday').forEach(function (input) {
      const value = Number(input.value || 0);
      if (value > 0) weekdayWorkers[input.getAttribute('data-dow')] = value;
    });
    const weeklyShiftMax = {};
    ui.box.querySelectorAll('.ss-weekly').forEach(function (input) {
      const value = Number(input.value || 0);
      if (value > 0) weeklyShiftMax[input.getAttribute('data-shift')] = value;
    });
    const next = {
      autoShiftIds: ids,
      sundayWorkers: Math.max(1, Number(document.getElementById('ssSunday').value) || 2),
      managerRule: document.getElementById('ssManager').checked,
      dailyCounts: dailyCounts,
      weekdayWorkers: weekdayWorkers,
      weeklyShiftMax: weeklyShiftMax
    };
    db.collection('config').doc('scheduleSettings').set(next, { merge: true }).then(function () {
      HR_SCHEDULE_SETTINGS = Object.assign({}, HR_SCHEDULE_SETTINGS, next);
      ui.modal.remove();
      toast('Đã lưu quy tắc sắp lịch.', 'ok');
      hrLoadSchedule(HR_SCHEDULE_MONTH).then(hrRenderScheduleGrid);
    }).catch(function (err) { toast(err.message, 'error'); });
  };
}
function hrLoadShiftRules() {
  return db.collection('shiftRules').get().then(function (snap) {
    HR_SHIFT_RULES = [];
    snap.forEach(function (docItem) { HR_SHIFT_RULES.push(Object.assign({ id: docItem.id }, docItem.data())); });
    return HR_SHIFT_RULES;
  }).catch(function () { HR_SHIFT_RULES = []; return HR_SHIFT_RULES; });
}
function hrForbiddenShifts(empId, dow) {
  const out = [];
  HR_SHIFT_RULES.forEach(function (rule) {
    if (rule.employeeId !== empId || Number(rule.dow) !== Number(dow)) return;
    (rule.forbidden || []).forEach(function (id) { if (out.indexOf(id) < 0) out.push(id); });
  });
  return out;
}
function openShiftRulesDialog() {
  const ui = openModal('shiftRulesModal', 760);
  const dowOptions = [['1', 'Thứ 2'], ['2', 'Thứ 3'], ['3', 'Thứ 4'], ['4', 'Thứ 5'], ['5', 'Thứ 6'], ['6', 'Thứ 7'], ['0', 'Chủ nhật']];
  const dowName = { '0': 'CN', '1': 'T2', '2': 'T3', '3': 'T4', '4': 'T5', '5': 'T6', '6': 'T7' };
  ui.box.innerHTML =
    '<div style="display:flex;align-items:center;gap:10px"><h3 style="margin:0;flex:1">Ràng buộc ca làm việc</h3><button type="button" class="btn btn-ghost btn-sm" id="srClose">Đóng</button></div>' +
    '<p class="small muted" style="margin:0">Ví dụ: Trần Thái Tuấn thứ 2 không làm ca chiều (CC) - khi bấm Sắp tự động sẽ không xếp CC cho người đó vào thứ 2 (các ca khác vẫn xếp bình thường).</p>' +
    '<div style="display:grid;grid-template-columns:repeat(auto-fit,minmax(170px,1fr));gap:8px">' +
      '<div><label class="small" for="srEmp">Nhân viên</label><select id="srEmp" class="select" style="width:100%"></select></div>' +
      '<div><label class="small" for="srDow">Thứ</label><select id="srDow" class="select" style="width:100%">' + dowOptions.map(function (o) { return '<option value="' + o[0] + '">' + o[1] + '</option>'; }).join('') + '</select></div>' +
    '</div>' +
    '<div><label class="small">Ca không được xếp</label><div id="srShifts" style="display:flex;gap:10px;flex-wrap:wrap"></div></div>' +
    '<div style="display:flex;justify-content:flex-end"><button type="button" class="btn btn-primary" id="srAdd">Thêm ràng buộc</button></div>' +
    '<div class="table-scroll"><table class="data-table"><thead><tr><th>Nhân viên</th><th>Thứ</th><th>Ca bị cấm</th><th></th></tr></thead><tbody id="srBody"></tbody></table></div>';
  document.getElementById('srClose').onclick = function () { ui.modal.remove(); };
  function renderRules() {
    document.getElementById('srBody').innerHTML = HR_SHIFT_RULES.map(function (rule) {
      return '<tr><td>' + esc(rule.employeeName || rule.employeeId) + '</td><td>' + esc(dowName[String(rule.dow)] || rule.dow) + '</td>' +
        '<td>' + (rule.forbidden || []).map(function (id) { const sh = HR_SHIFTS.filter(function (x) { return x.id === id; })[0]; return esc(sh ? (sh.short || sh.name) : id); }).join(', ') + '</td>' +
        '<td><button type="button" class="btn btn-ghost btn-sm" data-sr-del="' + esc(rule.id) + '">Xóa</button></td></tr>';
    }).join('') || '<tr><td colspan="4" class="muted">Chưa có ràng buộc nào.</td></tr>';
    ui.box.querySelectorAll('[data-sr-del]').forEach(function (btn) {
      btn.addEventListener('click', function () {
        db.collection('shiftRules').doc(btn.getAttribute('data-sr-del')).delete().then(hrLoadShiftRules).then(renderRules).catch(function (err) { toast(err.message, 'error'); });
      });
    });
  }
  ui.box.querySelector('#srEmp').addEventListener('change', function () {});
  Promise.all([hrLoadEmployees(), hrLoadShifts(), hrLoadShiftRules()]).then(function () {
    document.getElementById('srEmp').innerHTML = HR_EMPLOYEES.filter(function (e) { return e.status !== 'inactive'; }).map(function (e) {
      return '<option value="' + esc(e.id) + '">' + esc(e.name) + '</option>';
    }).join('');
    document.getElementById('srShifts').innerHTML = HR_SHIFTS.map(function (sh) {
      return '<label class="small" style="display:flex;gap:4px;align-items:center"><input type="checkbox" class="sr-shift" value="' + esc(sh.id) + '">' + esc(sh.short || sh.name) + '</label>';
    }).join('');
    renderRules();
  });
  document.getElementById('srAdd').onclick = function () {
    const empId = document.getElementById('srEmp').value;
    const emp = HR_EMPLOYEES.filter(function (e) { return e.id === empId; })[0];
    const dow = document.getElementById('srDow').value;
    const forbidden = Array.from(ui.box.querySelectorAll('.sr-shift')).filter(function (cb) { return cb.checked; }).map(function (cb) { return cb.value; });
    if (!empId || !forbidden.length) { toast('Chọn nhân viên và ít nhất 1 ca bị cấm.', 'warn'); return; }
    db.collection('shiftRules').add({ employeeId: empId, employeeName: emp ? emp.name : '', dow: Number(dow), forbidden: forbidden }).then(hrLoadShiftRules).then(renderRules).catch(function (err) { toast(err.message, 'error'); });
  };
}
// =====================================================================
// Sắp lịch làm việc
// =====================================================================
let HR_SCHEDULE_DRAFT = {};
let HR_SCHEDULE_SAVED = {};
let HR_SCHEDULE_CHANGED = {};
let SCHED_STATS_OPEN = (function () { try { const saved = JSON.parse(localStorage.getItem('ccSchedStatsOpen') || 'null'); return saved && typeof saved === 'object' ? { day: !!saved.day, emp: !!saved.emp } : { day: false, emp: false }; } catch (e) { return { day: false, emp: false }; } })();

function hrSchedulePageHtml() {
  return '<div class="panel">' +
    '<div class="panel-head"><h3>Lịch làm việc tháng</h3><span class="chip" id="hrSchedPeriod"></span>' +
      '<div style="display:flex;gap:8px;align-items:center;margin-left:auto;flex-wrap:wrap">' +
        '<input type="month" id="hrSchedMonth" value="' + esc(HR_SCHEDULE_MONTH) + '">' +
        (canManageSchedule() ? '<button type="button" class="btn btn-primary" id="hrSchedAuto">⚡ Sắp tự động</button>' +
        '<button type="button" class="btn btn-secondary" id="hrSchedRules">🚫 Ràng buộc ca</button>' +
        '<button type="button" class="btn btn-secondary" id="hrSchedSettings">⚙ Quy tắc</button>' +
        '<button type="button" class="btn btn-secondary" id="hrSchedView">🔍 Xem toàn bảng</button>' +
        '<button type="button" class="btn btn-secondary" id="hrSchedClear">Xóa lịch tháng</button>' +
        '<button type="button" class="btn btn-primary" id="hrSchedSave">💾 Lưu lịch</button>' : '') +
      '</div></div>' +
    '<p class="small muted" style="margin:0 0 10px">Chọn ca cho từng nhân viên/ngày (thủ công) hoặc bấm Sắp tự động để chia đều nhân viên vào các ca cho các ngày làm việc. Cuối tuần và ngày lễ được để trống.</p>' +
    '<div class="table-scroll" id="hrSchedGrid"><p class="muted small">Đang tải...</p></div>' +
    '<div id="hrSchedSummary" style="display:flex;gap:6px;flex-wrap:wrap;margin-top:10px"></div>' +
    '<div id="hrSchedStats" style="margin-top:12px"></div>' +
    '<div id="hrSchedHistory"></div>' +
  '</div>';
}

function hrPeriodDates(month) {
  const parts = String(month).split('-').map(Number);
  const startDay = Number(HR_WORK_PERIOD.startDay) || 1;
  const from = new Date(parts[0], parts[1] - 1, startDay);
  const to = new Date(parts[0], parts[1], startDay - 1);
  const out = [];
  for (let d = new Date(from); d <= to; d.setDate(d.getDate() + 1)) {
    out.push(d.getFullYear() + '-' + ('0' + (d.getMonth() + 1)).slice(-2) + '-' + ('0' + d.getDate()).slice(-2));
  }
  return out;
}

let HR_SCHEDULE_HISTORY = [];
function hrCurrentPeriodMonth() {
  const range = hrPeriodRange(new Date(), HR_WORK_PERIOD.startDay || 1);
  return range.from.getFullYear() + '-' + ('0' + (range.from.getMonth() + 1)).slice(-2);
}
function hrLoadScheduleHistory() {
  return db.collection('scheduleHistory').get().then(function (snap) {
    HR_SCHEDULE_HISTORY = [];
    snap.forEach(function (docItem) { HR_SCHEDULE_HISTORY.push(Object.assign({ id: docItem.id }, docItem.data())); });
    HR_SCHEDULE_HISTORY.sort(function (a, b) { return String(b.month || '').localeCompare(String(a.month || '')); });
    return HR_SCHEDULE_HISTORY;
  }).catch(function () { HR_SCHEDULE_HISTORY = []; return HR_SCHEDULE_HISTORY; });
}
function hrRenderScheduleHistory() {
  const container = document.getElementById('hrSchedHistory');
  if (!container) return;
  const currentMonth = hrCurrentPeriodMonth();
  const list = canManageSchedule() ? HR_SCHEDULE_HISTORY : HR_SCHEDULE_HISTORY.filter(function (item) { return item.month === currentMonth; });
  container.innerHTML = '<h4 style="margin:12px 0 6px">Lịch đã lưu</h4>' +
    (list.length ? list.map(function (item) {
      return '<div style="display:flex;gap:8px;align-items:center;border-bottom:1px solid #e2e8f0;padding:5px 0">' +
        '<span class="chip">' + esc(item.label || item.month) + '</span>' +
        '<span class="small muted">lưu ' + esc(String(item.savedAt || '').slice(0, 16).replace('T', ' ')) + (item.savedBy ? ' · ' + esc(item.savedBy) : '') + '</span>' +
        (canManageSchedule() ? '<button type="button" class="btn btn-ghost btn-sm" data-history-view="' + esc(item.month) + '">Xem</button>' +
          '<button type="button" class="btn btn-ghost btn-sm" data-history-del="' + esc(item.month) + '">Xóa</button>' : '') +
      '</div>';
    }).join('') : '<p class="muted small" style="margin:0">Chưa có lịch nào được lưu.</p>');
  container.querySelectorAll('[data-history-del]').forEach(function (btn) {
    btn.addEventListener('click', function () {
      const month = btn.getAttribute('data-history-del');
      if (!confirm('Xóa bản lưu lịch ' + month + '?')) return;
      db.collection('scheduleHistory').doc(month).delete().then(hrLoadScheduleHistory).then(hrRenderScheduleHistory).catch(function (err) { toast(err.message, 'error'); });
    });
  });
  container.querySelectorAll('[data-history-view]').forEach(function (btn) {
    btn.addEventListener('click', function () {
      const item = HR_SCHEDULE_HISTORY.filter(function (x) { return x.month === btn.getAttribute('data-history-view'); })[0];
      if (!item) return;
      HR_SCHEDULE_MONTH = item.month;
      const monthInput = document.getElementById('hrSchedMonth');
      if (monthInput) monthInput.value = item.month;
      HR_SCHEDULE_DRAFT = JSON.parse(JSON.stringify(item.assign || {}));
      hrRenderScheduleGrid();
      toast('Đang xem bản đã lưu của ' + (item.label || item.month) + '.', 'ok');
    });
  });
}
function hrSaveScheduleSnapshot() {
  const month = HR_SCHEDULE_MONTH;
  const snapshot = {};
  hrPeriodDates(month).forEach(function (date) { snapshot[date] = HR_SCHEDULE_DRAFT[date] || {}; });
  const label = 'Lịch làm việc Tháng ' + Number(month.slice(5)) + '/' + month.slice(0, 4);
  return db.collection('scheduleHistory').doc(month).set({
    month: month, label: label, savedAt: new Date().toISOString(),
    savedBy: (state.session || {}).email || '', assign: snapshot
  }).then(function () { return hrLoadScheduleHistory(); }).then(hrRenderScheduleHistory);
}
// =====================================================================
// Trang quy tắc xếp lịch tự động (tổng hợp từ cấu hình hiện tại)
// =====================================================================
function hrBindRulesPage() {
  Promise.all([hrLoadShifts(), hrLoadHolidays(), hrLoadEmployees(), hrLoadShiftRules(), db.collection('config').doc('scheduleSettings').get()]).then(function (results) {
    const saved = results[4];
    if (saved && saved.exists) HR_SCHEDULE_SETTINGS = Object.assign({}, HR_SCHEDULE_SETTINGS, saved.data());
    hrRenderRulesPage();
  }).catch(function (err) { toast(err.message, 'error'); });
}
function hrRenderRulesPage() {
  const container = document.getElementById('hrRulesBody');
  if (!container) return;
  const settings = HR_SCHEDULE_SETTINGS || {};
  const shiftName = function (id) { const shift = HR_SHIFTS.filter(function (x) { return x.id === id; })[0]; return shift ? (shift.short || shift.name) : id; };
  const mainIds = Array.isArray(settings.autoShiftIds) && settings.autoShiftIds.length ? settings.autoShiftIds : HR_SHIFTS.filter(function (s) { return ['cs', 'hc', 'cc'].indexOf(normVi(s.short || s.name).replace(/\s+/g, '')) >= 0; }).map(function (s) { return s.id; });
  const weekdayNames = { '1': 'T2', '2': 'T3', '3': 'T4', '4': 'T5', '5': 'T6', '6': 'T7', '0': 'CN' };
  const weekdayText = Object.keys(settings.weekdayWorkers || {}).map(function (k) { return weekdayNames[k] + ': ' + settings.weekdayWorkers[k]; }).join(' · ') || 'không giới hạn';
  const dailyText = Object.keys(settings.dailyCounts || {}).map(function (k) { return shiftName(k) + ': ' + settings.dailyCounts[k]; }).join(' · ') || 'không giới hạn (trừ giới hạn riêng của ca)';
  const weeklyText = Object.keys(settings.weeklyShiftMax || {}).map(function (k) { return shiftName(k) + ': ' + settings.weeklyShiftMax[k] + '/người'; }).join(' · ') || 'không giới hạn';
  const rulesText = HR_SHIFT_RULES.length ? HR_SHIFT_RULES.map(function (rule) {
    return esc(rule.employeeName || rule.employeeId) + ' - ' + esc({ '0': 'CN', '1': 'T2', '2': 'T3', '3': 'T4', '4': 'T5', '5': 'T6', '6': 'T7' }[String(rule.dow)] || rule.dow) + ': cấm ' + esc((rule.forbidden || []).map(shiftName).join(', '));
  }).join('<br>') : 'Chưa có ràng buộc riêng.';
  const tetDays = HR_HOLIDAYS.filter(function (h) { return normVi(h.name || '').indexOf('tet nguyen dan') >= 0; }).map(function (h) { return h.date; });

  function section(title, rows) {
    return '<h4 style="margin:14px 0 6px">' + esc(title) + '</h4><ul style="margin:0;padding-left:20px;font-size:13px;line-height:1.7">' +
      rows.map(function (row) { return '<li>' + row + '</li>'; }).join('') + '</ul>';
  }

  container.innerHTML =
    '<div class="panel-head"><h3>Tổng hợp quy tắc cho ⚡ Sắp tự động</h3><span class="chip">' + esc(monthLabel(HR_SCHEDULE_MONTH)) + '</span></div>' +
    section('Phạm vi & ngày', [
      'Kỳ công: từ <b>ngày ' + esc(String(HR_WORK_PERIOD.startDay || 1)) + '</b> tháng này tới ngày ' + esc(String((HR_WORK_PERIOD.startDay || 1) - 1 || 'cuối tháng')) + ' tháng sau (chỉnh ở Cài đặt nghỉ phép / nghỉ lễ → Kỳ tính công).',
      'Ngày Tết Nguyên đán: <b>nghỉ toàn bộ</b>, không xếp ca' + (tetDays.length ? ' (' + esc(tetDays.join(', ')) + ')' : ' (chưa khai báo ngày Tết)') + '.',
      'Các ngày lễ khác (nghỉ lễ nhà nước): vẫn xếp ca bình thường vì có người đi làm.'
    ]) +
    section('Ca được dùng', [
      'Chỉ xếp các ca: <b>' + esc(mainIds.map(shiftName).join(', ')) + '</b> và OFF (chỉnh ở ⚙ Quy tắc).',
      'Ca nửa ngày (…/2), P, B, CĐ, KL không bị xếp tự động - chỉ chọn tay hoặc qua đơn nghỉ phép.'
    ]) +
    section('Giới hạn số người', [
      'Số người làm mỗi ngày trong tuần: <b>' + esc(weekdayText) + '</b>.',
      'Số người mỗi ca mỗi ngày: <b>' + esc(dailyText) + '</b> (ngoài ra từng ca còn giới hạn "Tối đa/ngày" ở Cài đặt ca, vd CC = 1).',
      'Số ca tối đa mỗi người mỗi tuần: <b>' + esc(weeklyText) + '</b>.',
      'Ai vượt giới hạn người/ngày → gán OFF.'
    ]) +
    section('Xoay ca & OFF', [
      'Mỗi ngày một ca/người; ưu tiên <b>cùng ca 2 ngày liền</b> cho đỡ mệt.',
      'Khi chọn ca: ưu tiên ca ít làm nhất với cá nhân → ca ít người trong ngày → ưu tiên tiếp nối ca hôm qua.',
      'Mỗi người tối đa <b>1 ngày OFF/tuần</b> (trừ quản lý).',
      'Thứ 6 & thứ 7: mỗi ngày <b>1 người OFF</b>, xoay vòng.',
      'Chủ nhật: đúng <b>2 người trực: 1 CS + 1 CC</b> (không HC), còn lại OFF; người làm CC là người <b>ít CC nhất</b> trong tuần.',
      'Sau khi sắp: nếu có người 3 CC và người 0 CC trong tuần → chuyển bớt 1 CC (trừ CN/ngày bị cấm).'
    ]) +
    section('Ràng buộc riêng theo nhân viên', [
      rulesText,
      'Đặt/sửa ở trang Sắp lịch → 🚫 Ràng buộc ca.'
    ]) +
    section('Quản lý / Trưởng bộ phận', [
      'T2 - T6: <b>CS</b>. Chủ nhật: <b>OFF luôn</b>. Thứ 7: <b>một tuần đi làm, một tuần OFF xen kẽ</b>.',
      'Không bao giờ xếp <b>CC</b>. Không bị áp các quy tắc của nhân viên (giới hạn ngày, OFF cuối tuần, CN 2 người...).'
    ]) +
    section('Lưu & phân quyền', [
      '💾 Lưu lịch → lưu bản chụp "Lịch làm việc Tháng M" (xóa được trong mục Lịch đã lưu).',
      'Nhân viên: chỉ xem lịch tháng hiện tại, gửi yêu cầu đổi ca / xin nghỉ phép. Quản lý: sửa lịch, duyệt yêu cầu.'
    ]);
}
function hrLoadSchedule(month) {
  return Promise.all([hrLoadEmployees(), hrLoadShifts(), hrLoadHolidays(), hrLoadShiftRules(), db.collection('config').doc('scheduleSettings').get()]).then(function (results) {
    // Tính khoảng ngày SAU khi đã nạp cấu hình kỳ công (startDay).
    const dates = hrPeriodDates(month);
    const first = dates[0];
    const last = dates[dates.length - 1];
    const savedSettings = results[4];
    if (savedSettings && savedSettings.exists) HR_SCHEDULE_SETTINGS = Object.assign({}, HR_SCHEDULE_SETTINGS, savedSettings.data());
    return db.collection('schedules')
      .where(firebase.firestore.FieldPath.documentId(), '>=', first)
      .where(firebase.firestore.FieldPath.documentId(), '<=', last)
      .get();
  }).then(function (snap) {
    HR_SCHEDULE_SAVED = {};
    HR_SCHEDULE_DRAFT = {};
    HR_SCHEDULE_CHANGED = {};
    snap.forEach(function (docItem) {
      HR_SCHEDULE_SAVED[docItem.id] = (docItem.data() || {}).assign || {};
      HR_SCHEDULE_DRAFT[docItem.id] = Object.assign({}, HR_SCHEDULE_SAVED[docItem.id]);
    });
    return true;
  }).catch(function () { HR_SCHEDULE_SAVED = {}; HR_SCHEDULE_DRAFT = {}; return false; });
}

function hrIsHoliday(dateStr) {
  return HR_HOLIDAYS.some(function (holiday) { return holiday.date === dateStr; });
}
// Chỉ Tết Nguyên đán mới nghỉ toàn bộ - các ngày lễ khác vẫn có thể đi làm và xếp ca.
function hrIsTetHoliday(dateStr) {
  return HR_HOLIDAYS.some(function (holiday) {
    return holiday.date === dateStr && normVi(holiday.name || '').indexOf('tet nguyen dan') >= 0;
  });
}

// Màu chữ tương phản với nền màu ca.
function contrastText(hex) {
  const value = String(hex || '').replace('#', '');
  if (value.length !== 6) return '#0f172a';
  const r = parseInt(value.slice(0, 2), 16);
  const g = parseInt(value.slice(2, 4), 16);
  const b = parseInt(value.slice(4, 6), 16);
  const lum = 0.299 * r + 0.587 * g + 0.114 * b;
  return lum > 150 ? '#0f172a' : '#ffffff';
}function hrRenderScheduleGrid() {
  const grid = document.getElementById('hrSchedGrid');
  if (!grid) return;
  const dates = hrPeriodDates(HR_SCHEDULE_MONTH);
  const employees = HR_EMPLOYEES.filter(function (emp) { return emp.status !== 'inactive'; })
    .sort(function (a, b) {
      const managerDiff = (hrIsManager(b) ? 1 : 0) - (hrIsManager(a) ? 1 : 0);
      if (managerDiff) return managerDiff;
      const dateA = String(a.startDate || '9999-99-99');
      const dateB = String(b.startDate || '9999-99-99');
      return dateA.localeCompare(dateB) || String(a.name || '').localeCompare(String(b.name || ''), 'vi');
    });
  if (!employees.length || !HR_SHIFTS.length) {
    grid.innerHTML = '<div class="empty-state" style="padding:20px">' +
      '<p class="muted small" style="margin:0 0 6px">Hiện có ' + employees.length + ' nhân viên, ' + HR_SHIFTS.length + ' ca làm việc.</p>' +
      (!HR_SHIFTS.length ? '<button type="button" class="btn btn-primary btn-sm" id="hrSchedSeedShifts">Tạo ca mặc định (Sáng / Chiều / Tối)</button> ' : '') +
      (!employees.length ? '<button type="button" class="btn btn-secondary btn-sm" id="hrSchedGoEmployees">Thêm nhân viên</button>' : '') +
    '</div>';
    const seedBtn = grid.querySelector('#hrSchedSeedShifts');
    if (seedBtn) {
      seedBtn.addEventListener('click', function () {
        const defaults = [
          { name: 'Ca sáng', short: 'CS', start: '08:00', end: '12:00', color: '#2563eb' },
          { name: 'Ca chiều', short: 'CC', start: '13:00', end: '17:00', color: '#0ea5e9' },
          { name: 'Ca tối', short: 'CT', start: '17:00', end: '21:00', color: '#7c3aed' },
          { name: 'Hành chánh', short: 'HC', start: '08:00', end: '17:00', color: '#16a34a' }
        ];
        Promise.all(defaults.map(function (shift) { return db.collection('shifts').add(shift); })).then(function () {
          toast('Đã tạo 3 ca mặc định.', 'ok');
          return hrLoadShifts();
        }).then(function () { hrLoadSchedule(HR_SCHEDULE_MONTH).then(hrRenderScheduleGrid); }).catch(function (err) { toast(err.message, 'error'); });
      });
    }
    const goBtn = grid.querySelector('#hrSchedGoEmployees');
    if (goBtn) goBtn.addEventListener('click', function () { setPage('hr-employees'); });
    return;
  }
  const segments = [];
  dates.forEach(function (date) {
    const key = date.slice(0, 7);
    if (!segments.length || segments[segments.length - 1].key !== key) segments.push({ key: key, count: 0 });
    segments[segments.length - 1].count++;
  });
  let html = '<table class="data-table"><thead><tr><th rowspan="2" style="min-width:112px">Nhân viên</th>';
  segments.forEach(function (segment) {
    html += '<th colspan="' + segment.count + '" style="text-align:center;background:#eef2ff">Tháng ' + Number(segment.key.slice(5)) + '/' + segment.key.slice(0, 4) + '</th>';
  });
  html += '</tr><tr>';
  dates.forEach(function (date) {
    const day = Number(date.slice(8));
    const dow = new Date(date + 'T00:00:00').getDay();
    const weekend = dow === 0 || dow === 6;
    const holiday = hrIsHoliday(date);
    const thu = ['CN', 'T2', 'T3', 'T4', 'T5', 'T6', 'T7'][dow];
    html += '<th style="min-width:26px;' + (holiday ? 'background:#fecaca;color:#991b1b;' : (weekend ? 'background:#f1f5f9;' : '')) + '">' + day + '<br><span style="font-weight:400;font-size:9px;color:#94a3b8">' + thu + '</span>' + (holiday ? ' 🎉' : '') + '</th>';
  });
  html += '</tr></thead><tbody>';
  employees.forEach(function (emp) {
    const isMe = !!(state.session && emp.email && normVi(emp.email) === normVi(state.session.email));
    html += '<tr' + (isMe ? ' style="background:#eff6ff"' : '') + '><td' + (isMe ? ' style="box-shadow:inset 3px 0 0 #2563eb" title="Tài khoản của bạn"' : '') + '><strong>' + esc(emp.name) + '</strong></td>';
    dates.forEach(function (date) {
      const dow = new Date(date + 'T00:00:00').getDay();
      const weekend = dow === 0 || dow === 6;
      const holiday = hrIsHoliday(date);
      const value = (HR_SCHEDULE_DRAFT[date] || {})[emp.id] || '';
      if (hrIsTetHoliday(date)) {
        html += '<td style="background:#f8fafc;text-align:center" class="muted small">🎉</td>';
      } else {
        const currentShift = HR_SHIFTS.filter(function (x) { return x.id === value; })[0];
        const shiftColor = currentShift && currentShift.color ? currentShift.color : '';
        const tint = shiftColor ? shiftColor + '40' : '';
        const leftBar = shiftColor ? 'border-left:4px solid ' + shiftColor + ';font-weight:600;' : '';
        if (!canManageSchedule()) {
          // Chế độ chỉ xem: hiện nhãn màu gọn, không có mũi tên dropdown.
          const shiftLabel = currentShift ? String(currentShift.short || currentShift.name || '') : '';
          html += '<td style="text-align:center' + (holiday ? ';background:#fff1f2' : '') + '">' +
            (shiftLabel
              ? '<span style="display:inline-block;min-width:36px;padding:1px 6px;border-radius:6px;font-size:11px;font-weight:800;background:' + (shiftColor || '#eef2ff') + ';color:' + contrastText(shiftColor) + '">' + esc(shiftLabel) + '</span>'
              : '<span class="muted">·</span>') +
            '</td>';
        } else {
          html += '<td' + (holiday ? ' style="background:#fff1f2"' : '') + '><select class="sched-cell" data-date="' + date + '" data-emp="' + emp.id + '" style="width:100%;min-width:24px;padding:1px 2px;font-size:10px;font-weight:800;border-radius:5px;border:1px solid rgba(15,23,42,.15);background:' + (shiftColor || '#ffffff') + ';color:' + contrastText(shiftColor) + '">' +
            '<option value=""></option>' +
            HR_SHIFTS.map(function (shift) {
              return '<option value="' + esc(shift.id) + '"' + (value === shift.id ? ' selected' : '') + '>' + esc(shift.short || shift.name) + '</option>';
            }).join('') +
          '</select></td>';
        }
      }
    });
    html += '</tr>';
  });
  html += '</tbody></table>';
  grid.innerHTML = html;
  const periodChip = document.getElementById('hrSchedPeriod');
  if (periodChip) {
    const period = hrPeriodDates(HR_SCHEDULE_MONTH);
    periodChip.textContent = 'Kỳ công: ' + period[0].split('-').reverse().join('/') + ' - ' + period[period.length - 1].split('-').reverse().join('/');
  }
  // Thống kê số ca theo từng loại - ca nửa (/2) tính 0,5 công nhưng vẫn đếm 1 lần ca.
  const summaryEl = document.getElementById('hrSchedSummary');
  if (summaryEl) {
    const counts = {};
    Object.keys(HR_SCHEDULE_DRAFT).forEach(function (date) {
      const assign = HR_SCHEDULE_DRAFT[date] || {};
      Object.keys(assign).forEach(function (empId) {
        const shiftId = assign[empId];
        if (!shiftId) return;
        counts[shiftId] = (counts[shiftId] || 0) + 1;
      });
    });
    const items = HR_SHIFTS.filter(function (shift) { return counts[shift.id]; }).map(function (shift) {
      const shortName = String(shift.short || shift.name || '');
      const factor = shiftWorkFactor(shift);
      const count = counts[shift.id];
      return { label: shortName, count: count, work: count * factor, color: shift.color || '#2563eb' };
    });
    const totalWork = items.reduce(function (sum, item) { return sum + item.work; }, 0);
    summaryEl.innerHTML = items.map(function (item) {
      return '<span class="chip" style="border-color:' + item.color + '55;background:' + item.color + '22">' + esc(item.label) + ': <b>' + item.count + '</b>' +
        (item.work !== item.count ? ' (' + item.work.toLocaleString('vi-VN') + ' công)' : '') + '</span>';
    }).join(' ') + '<span class="chip chip-ok">Tổng công: ' + totalWork.toLocaleString('vi-VN') + '</span>';
  }
  const statsEl = document.getElementById('hrSchedStats');
  if (statsEl) {
    const byEmployee = {};
    const byDay = {};
    const datesForStats = hrPeriodDates(HR_SCHEDULE_MONTH);
    datesForStats.forEach(function (date) {
      byDay[date] = { counts: {} };
      employees.forEach(function (emp) {
        const shiftId = (HR_SCHEDULE_DRAFT[date] || {})[emp.id];
        if (!shiftId) return;
        const shift = HR_SHIFTS.filter(function (x) { return x.id === shiftId; })[0];
        byDay[date].counts[shiftId] = (byDay[date].counts[shiftId] || 0) + 1;
        if (!byEmployee[emp.id]) byEmployee[emp.id] = { name: emp.name, counts: {}, work: 0 };
        byEmployee[emp.id].counts[shiftId] = (byEmployee[emp.id].counts[shiftId] || 0) + 1;
        byEmployee[emp.id].work += shiftWorkFactor(shift);
      });
    });
    const usedShifts = HR_SHIFTS.filter(function (shift) {
      return datesForStats.some(function (date) { return (byDay[date].counts[shift.id] || 0) > 0; }) ||
        employees.some(function (emp) { return ((byEmployee[emp.id] || {}).counts || {})[shift.id]; });
    });
    const dowShort = ['CN', 'T2', 'T3', 'T4', 'T5', 'T6', 'T7'];
    const dayHeader = datesForStats.map(function (date) {
      const d = new Date(date + 'T00:00:00');
      return '<th style="min-width:34px;text-align:center">' + d.getDate() + '<br><span style="font-weight:400;font-size:9px">' + dowShort[d.getDay()] + '</span></th>';
    }).join('');
    const dayMatrixRows = usedShifts.map(function (shift) {
      return '<tr><td><span class="chip">' + esc(shift.short || shift.name) + '</span></td>' +
        datesForStats.map(function (date) {
          const value = byDay[date].counts[shift.id] || 0;
          return '<td style="text-align:center' + (value ? ';font-weight:700' : ';color:#cbd5e1') + '">' + (value || '·') + '</td>';
        }).join('') + '</tr>';
    }).join('');
    const dayWorkRow = '<tr><td><strong>Công</strong></td>' + datesForStats.map(function (date) {
      let work = 0;
      Object.keys(byDay[date].counts).forEach(function (shiftId) {
        const shift = HR_SHIFTS.filter(function (x) { return x.id === shiftId; })[0];
        work += byDay[date].counts[shiftId] * shiftWorkFactor(shift);
      });
      return '<td style="text-align:center"><strong>' + work.toLocaleString('vi-VN') + '</strong></td>';
    }).join('') + '</tr>';
    const empRows = employees.map(function (emp) {
      const info = byEmployee[emp.id] || { counts: {}, work: 0 };
      const parts = HR_SHIFTS.filter(function (shift) { return info.counts[shift.id]; }).map(function (shift) {
        return esc(shift.short || shift.name) + ': ' + info.counts[shift.id];
      }).join(' · ');
      return '<tr><td><strong>' + esc(emp.name) + '</strong></td><td>' + (parts || '—') + '</td><td style="text-align:right"><strong>' + info.work.toLocaleString('vi-VN') + '</strong></td></tr>';
    }).join('');
    function sectionHeader(key, title) {
      const open = !!SCHED_STATS_OPEN[key];
      return '<div style="display:flex;align-items:center;gap:8px;margin:10px 0 6px"><h4 style="margin:0">' + esc(title) + '</h4>' +
        '<button type="button" class="btn btn-ghost btn-sm" data-hr-stats-key="' + key + '">' + (open ? '▾ Thu nhỏ' : '▸ Xem chi tiết') + '</button></div>';
    }
    statsEl.innerHTML =
      sectionHeader('day', 'Số ca theo ngày') +
      (SCHED_STATS_OPEN.day ?
        '<div class="table-scroll"><table class="data-table compact-table"><thead><tr><th>Ca</th>' + dayHeader + '</tr></thead><tbody>' + dayMatrixRows + dayWorkRow + '</tbody></table></div>' : '') +
      sectionHeader('emp', 'Số ca theo nhân viên (trong kỳ)') +
      (SCHED_STATS_OPEN.emp ?
        '<div class="table-scroll"><table class="data-table compact-table"><thead><tr><th>Nhân viên</th><th>Ca</th><th style="text-align:right">Công</th></tr></thead><tbody>' + empRows + '</tbody></table></div>' : '');
    statsEl.querySelectorAll('[data-hr-stats-key]').forEach(function (btn) {
      btn.addEventListener('click', function () {
        const key = btn.getAttribute('data-hr-stats-key');
        SCHED_STATS_OPEN[key] = !SCHED_STATS_OPEN[key];
        try { localStorage.setItem('ccSchedStatsOpen', JSON.stringify(SCHED_STATS_OPEN)); } catch (e) {}
        hrRenderScheduleGrid();
      });
    });
  }
  // Rê chuột: làm sáng hàng nhân viên và cột ngày để không đọc nhầm.
  grid.querySelectorAll('tbody td, tbody th').forEach(function (cell) {
    cell.addEventListener('mouseenter', function () {
      const row = cell.parentElement;
      const colIndex = Array.from(row.children).indexOf(cell);
      grid.querySelectorAll('.hover-cell, .hover-row').forEach(function (el) { el.classList.remove('hover-cell', 'hover-row'); });
      row.classList.add('hover-row');
      row.querySelectorAll('td').forEach(function (td) { td.classList.add('hover-cell'); });
      grid.querySelectorAll('tbody tr').forEach(function (tr) {
        const target = tr.children[colIndex];
        if (target) target.classList.add('hover-cell');
      });
    });
  });
  grid.addEventListener('mouseleave', function () {
    grid.querySelectorAll('.hover-cell, .hover-row').forEach(function (el) { el.classList.remove('hover-cell', 'hover-row'); });
  });
  grid.querySelectorAll('.sched-cell').forEach(function (select) {
    select.addEventListener('change', function () {
      const date = select.getAttribute('data-date');
      const empId = select.getAttribute('data-emp');
      if (!HR_SCHEDULE_DRAFT[date]) HR_SCHEDULE_DRAFT[date] = {};
      const dowSel = new Date(date + 'T00:00:00').getDay();
      const selectedShift = HR_SHIFTS.filter(function (x) { return x.id === select.value; })[0];
      const employeeOfCell = HR_EMPLOYEES.filter(function (x) { return x.id === empId; })[0];
      if (employeeOfCell && hrIsManager(employeeOfCell) && selectedShift && normVi(selectedShift.short || selectedShift.name).replace(/\s+/g, '') === 'cc') {
        toast('Quản lý không đi ca CC.', 'warn');
        select.value = HR_SCHEDULE_DRAFT[date][empId] || '';
        return;
      }
      if (select.value && hrForbiddenShifts(empId, dowSel).indexOf(select.value) >= 0) {
        toast('Ca này đang bị ràng buộc cấm cho nhân viên vào thứ này.', 'warn');
      }
      HR_SCHEDULE_DRAFT[date][empId] = select.value;
      const pickedShift = HR_SHIFTS.filter(function (x) { return x.id === select.value; })[0];
      if (pickedShift && pickedShift.color) {
        select.style.background = pickedShift.color;
        select.style.color = contrastText(pickedShift.color);
        select.style.fontWeight = '800';
      } else {
        select.style.background = '';
        select.style.color = '';
        select.style.fontWeight = '';
      }
      HR_SCHEDULE_CHANGED[date] = true;
    });
  });
}

function hrSaveSchedule() {
  const dates = Object.keys(HR_SCHEDULE_CHANGED);
  if (!dates.length) { toast('Chưa có thay đổi nào cần lưu.', 'warn'); return; }
  let chain = Promise.resolve();
  dates.forEach(function (date) {
    chain = chain.then(function () {
      return db.collection('schedules').doc(date).set({ date: date, assign: HR_SCHEDULE_DRAFT[date] || {}, updatedAt: new Date().toISOString() }, { merge: true });
    });
  });
  chain.then(function () {
    HR_SCHEDULE_CHANGED = {};
    toast('Đã lưu lịch ' + dates.length + ' ngày.', 'ok');
    return hrSaveScheduleSnapshot();
  }).then(function () { return hrLoadSchedule(HR_SCHEDULE_MONTH); }).then(hrRenderScheduleGrid).catch(function (err) { toast(err.message, 'error'); });
}

function hrAutoSchedule() {
  if (!HR_EMPLOYEES.length || !HR_SHIFTS.length) { toast('Cần có nhân viên và ca làm việc.', 'warn'); return; }
  const employees = HR_EMPLOYEES.filter(function (emp) { return emp.status !== 'inactive'; });
  const offPattern = /^(off|p|cd|b)$|\/2/;
  const workShifts = HR_SHIFTS.filter(function (shift) {
    const key = normVi(shift.short || shift.name).replace(/\s+/g, '');
    return !offPattern.test(key);
  });
  if (!workShifts.length) { toast('Chưa có ca làm việc hợp lệ (ngoài OFF/P/CĐ/B/ca nửa).', 'warn'); return; }
  const offShift = HR_SHIFTS.filter(function (shift) { return normVi(shift.short || shift.name).replace(/\s+/g, '') === 'off'; })[0] || null;
  const configuredIds = Array.isArray(HR_SCHEDULE_SETTINGS.autoShiftIds) ? HR_SCHEDULE_SETTINGS.autoShiftIds : [];
  const mainShifts = workShifts.filter(function (shift) {
    if (configuredIds.length) return configuredIds.indexOf(shift.id) >= 0;
    const key = normVi(shift.short || shift.name).replace(/\s+/g, '');
    return ['cs', 'hc', 'cc'].indexOf(key) >= 0;
  });
  const shiftPool = mainShifts.length ? mainShifts : workShifts;
  const dates = hrPeriodDates(HR_SCHEDULE_MONTH).filter(function (date) { return !hrIsTetHoliday(date); });
  // Mỗi nhân viên chỉ OFF tối đa 1 ngày/tuần (trừ quản lý).
  const weekKeyOf = function (date) {
    // Tuần bắt đầu từ thứ 2 - lấy ngày thứ 2 làm khóa tuần.
    const d = new Date(date + 'T00:00:00');
    d.setDate(d.getDate() - ((d.getDay() + 6) % 7));
    return d.getFullYear() + '-' + ('0' + (d.getMonth() + 1)).slice(-2) + '-' + ('0' + d.getDate()).slice(-2);
  };
  const offCount = {};

  // Mỗi nhân viên nghỉ đúng 1 ngày trong cụm cuối tuần (T6, T7, CN), xoay vòng ngày nghỉ.
  const weekendGroups = {};
  dates.forEach(function (date) {
    const d = new Date(date + 'T00:00:00');
    const dow = d.getDay();
    if (dow !== 5 && dow !== 6) return;
    const offset = dow === 5 ? 0 : dow === 6 ? 1 : 2;
    const keyDate = new Date(d.getTime());
    keyDate.setDate(keyDate.getDate() - offset);
    const key = keyDate.getFullYear() + '-' + ('0' + (keyDate.getMonth() + 1)).slice(-2) + '-' + ('0' + keyDate.getDate()).slice(-2);
    (weekendGroups[key] = weekendGroups[key] || []).push(date);
  });
  // Chủ nhật: chỉ 2 người làm (xoay vòng), còn lại OFF. T6/T7 làm bình thường.
  const sundayWorkers = {};
  const weekdayWorkersCfg = HR_SCHEDULE_SETTINGS.weekdayWorkers || {};
  // 3 ngày cuối tuần (T6, T7, CN): mỗi người OFF đúng 1 ngày, chia đều và xoay vòng.
  const weekendOff = {};
  Object.keys(weekendGroups).sort().forEach(function (key, groupIndex) {
    const group = weekendGroups[key];
    if (!group.length) return;
    const rotationPeople = employees.filter(function (emp) { return !(HR_SCHEDULE_SETTINGS.managerRule !== false && hrIsManager(emp)); });
    if (!rotationPeople.length) return;
    // Mỗi ngày T6/T7 chỉ 1 người OFF, xoay vòng qua mọi nhân viên.
    group.forEach(function (day, dayIndex) {
      const person = rotationPeople[(groupIndex * group.length + dayIndex) % rotationPeople.length];
      if (!weekendOff[day]) weekendOff[day] = {};
      weekendOff[day][person.id] = true;
    });
  });
  const sundayCfg = weekdayWorkersCfg[0];
  const sundayWorkerCount = Math.max(0, (sundayCfg !== undefined && sundayCfg !== '' ? Number(sundayCfg) : Number(HR_SCHEDULE_SETTINGS.sundayWorkers)) || 0);
  const useManagerRule = HR_SCHEDULE_SETTINGS.managerRule !== false;
  const sundays = dates.filter(function (date) { return new Date(date + 'T00:00:00').getDay() === 0; });
  const rotationPeople = employees.filter(function (emp) { return !hrIsManager(emp); });
  sundays.forEach(function (date, weekIndex) {
    sundayWorkers[date] = {};
    if (rotationPeople.length <= sundayWorkerCount) {
      rotationPeople.forEach(function (emp) { sundayWorkers[date][emp.id] = true; });
      return;
    }
    for (let k = 0; k < sundayWorkerCount; k++) {
      sundayWorkers[date][rotationPeople[(weekIndex * sundayWorkerCount + k) % rotationPeople.length].id] = true;
    }
  });

  // Đếm số ca mỗi người đã làm từng loại để chia đều, xoay vòng.
  const weeklyShiftMax = HR_SCHEDULE_SETTINGS.weeklyShiftMax || {};
  const empWeekShift = {};
  const empShiftCount = {};
  employees.forEach(function (emp) {
    empShiftCount[emp.id] = {};
    workShifts.forEach(function (shift) { empShiftCount[emp.id][shift.id] = 0; });
  });
  dates.forEach(function (date, dayIndex) {
    if (!HR_SCHEDULE_DRAFT[date]) HR_SCHEDULE_DRAFT[date] = {};
    const prevAssign = dayIndex > 0 ? (HR_SCHEDULE_DRAFT[dates[dayIndex - 1]] || {}) : {};
    const dayCount = {};
    workShifts.forEach(function (shift) { dayCount[shift.id] = 0; });
    const dowOfDay = new Date(date + 'T00:00:00').getDay();
    const weekdayCfg = weekdayWorkersCfg[dowOfDay];
    const maxWorkersToday = (dowOfDay !== 0 && weekdayCfg !== undefined && weekdayCfg !== '') ? Number(weekdayCfg) : 0;
    let workersToday = 0;
    let sundayAssigned = 0;
    let sundayCcEmpId = null;
    if (dowOfDay === 0 && sundayWorkers[date]) {
      const ccShiftRef = shiftPool.filter(function (shift) { return normVi(shift.short || shift.name).replace(/\s+/g, '') === 'cc'; })[0];
      const pairIds = Object.keys(sundayWorkers[date]);
      if (ccShiftRef && pairIds.length >= 2) {
        pairIds.sort(function (a, b) {
          return ((empWeekShift[a + '|' + weekKeyOf(date) + '|' + ccShiftRef.id] || 0) - (empWeekShift[b + '|' + weekKeyOf(date) + '|' + ccShiftRef.id] || 0));
        });
        sundayCcEmpId = pairIds[0];
      }
    }
    // Gán OFF nhưng mỗi người tối đa 1 OFF/tuần - nếu đã OFF thì xếp ca làm thay thế.
    function assignOffOrWork(emp) {
      const key = emp.id + '|' + weekKeyOf(date);
      if ((offCount[key] || 0) >= 1) {
        const dow = new Date(date + 'T00:00:00').getDay();
        const forbidden = hrForbiddenShifts(emp.id, dow);
        let pick = null;
        shiftPool.forEach(function (shift) {
          if (forbidden.indexOf(shift.id) >= 0) return;
          const weeklyLimit = Number(weeklyShiftMax[shift.id] || 0);
        if (weeklyLimit && (empWeekShift[emp.id + '|' + weekKeyOf(date) + '|' + shift.id] || 0) >= weeklyLimit) return;
        const capacity = Number((HR_SCHEDULE_SETTINGS.dailyCounts || {})[shift.id] || 0) || (Number(shift.capacity) || 0);
          const over = capacity && (dayCount[shift.id] || 0) >= capacity;
          const score = (over ? 10000 : 0) + (dayCount[shift.id] || 0) * 10 + (empShiftCount[emp.id][shift.id] || 0);
          if (!pick || score < pick.score) pick = { shift: shift, score: score };
        });
        if (pick) {
          HR_SCHEDULE_DRAFT[date][emp.id] = pick.shift.id;
          dayCount[pick.shift.id] = (dayCount[pick.shift.id] || 0) + 1;
          workersToday++;
          empShiftCount[emp.id][pick.shift.id] = (empShiftCount[emp.id][pick.shift.id] || 0) + 1;
          return;
        }
      } else {
        offCount[key] = (offCount[key] || 0) + 1;
      }
      HR_SCHEDULE_DRAFT[date][emp.id] = offShift ? offShift.id : '';
    }
    const order = employees.map(function (_, index) { return employees[(index + dayIndex) % employees.length]; });
    order.forEach(function (emp) {
      if (useManagerRule && hrIsManager(emp)) {
        // Quản lý/trưởng bộ phận: không áp quy tắc của nhân viên.
        // Ngày thường: full CS. T7/CN: tùy biến (giữ nguyên nếu đã có, không tự xếp).
        const dowManager = new Date(date + 'T00:00:00').getDay();
        const csRefManager = workShifts.filter(function (shift) { return normVi(shift.short || shift.name).replace(/\s+/g, '') === 'cs'; })[0];
        if (dowManager === 0) {
          // Chủ nhật: quản lý luôn OFF.
          HR_SCHEDULE_DRAFT[date][emp.id] = offShift ? offShift.id : '';
          return;
        }
        if (dowManager === 6) {
          // Thứ 7: một tuần đi làm, một tuần OFF xen kẽ.
          const saturday = new Date(date + 'T00:00:00');
          const weekMonday = new Date(saturday.getTime());
          weekMonday.setDate(weekMonday.getDate() - ((weekMonday.getDay() + 6) % 7));
          const weekNumber = Math.floor(weekMonday.getTime() / (7 * 86400000));
          if (weekNumber % 2 === 1) {
            HR_SCHEDULE_DRAFT[date][emp.id] = offShift ? offShift.id : '';
            return;
          }
          HR_SCHEDULE_DRAFT[date][emp.id] = csRefManager ? csRefManager.id : '';
          return;
        }
        const morningShift = workShifts.filter(function (shift) { return normVi(shift.short || shift.name).replace(/\s+/g, '').indexOf('cs') === 0; })[0];
        if (morningShift) HR_SCHEDULE_DRAFT[date][emp.id] = morningShift.id;
        return;
      }
      const dowNow = new Date(date + 'T00:00:00').getDay();
      if (dowNow === 0) {
        if (sundayWorkers[date] && sundayWorkers[date][emp.id]) {
          const csShift = shiftPool.filter(function (shift) { return normVi(shift.short || shift.name).replace(/\s+/g, '') === 'cs'; })[0];
          const ccShift = shiftPool.filter(function (shift) { return normVi(shift.short || shift.name).replace(/\s+/g, '') === 'cc'; })[0];
          const pick = emp.id === sundayCcEmpId ? (ccShift || csShift) : (csShift || ccShift);
          sundayAssigned++;
          HR_SCHEDULE_DRAFT[date][emp.id] = pick ? pick.id : '';
          if (pick) {
            dayCount[pick.id] = (dayCount[pick.id] || 0) + 1;
            workersToday++;
            empShiftCount[emp.id][pick.id] = (empShiftCount[emp.id][pick.id] || 0) + 1;
            const sundayWeekKey = emp.id + '|' + weekKeyOf(date) + '|' + pick.id;
            empWeekShift[sundayWeekKey] = (empWeekShift[sundayWeekKey] || 0) + 1;
          }
          return;
        }
        HR_SCHEDULE_DRAFT[date][emp.id] = offShift ? offShift.id : '';
        return;
      }
      if (weekendOff[date] && weekendOff[date][emp.id]) {
        HR_SCHEDULE_DRAFT[date][emp.id] = offShift ? offShift.id : '';
        return;
      }
      const dowOfDate = new Date(date + 'T00:00:00').getDay();
      const forbidden = hrForbiddenShifts(emp.id, dowOfDate);
      let best = null;
      shiftPool.forEach(function (shift) {
        if (forbidden.indexOf(shift.id) >= 0) return;
        const ruleCap = Number((HR_SCHEDULE_SETTINGS.dailyCounts || {})[shift.id] || 0);
        const capacity = ruleCap || (Number(shift.capacity) || 0);
        if (capacity && (dayCount[shift.id] || 0) >= capacity) return;
        const own = empShiftCount[emp.id][shift.id] || 0;
        const cover = dayCount[shift.id] || 0;
        // Ưu tiên làm cùng ca 2 ngày liền (đỡ mệt hơn ngắt quãng).
        const streakBonus = prevAssign[emp.id] === shift.id ? 150 : 0;
        const score = own * 100 + cover - streakBonus;
        if (!best || score < best.score) best = { shift: shift, score: score };
      });
      if (!best || (maxWorkersToday && workersToday >= maxWorkersToday)) { assignOffOrWork(emp); return; }
      HR_SCHEDULE_DRAFT[date][emp.id] = best.shift.id;
      workersToday++;
      dayCount[best.shift.id]++;
      empShiftCount[emp.id][best.shift.id]++;
      const weekCountKey = emp.id + '|' + weekKeyOf(date) + '|' + best.shift.id;
      empWeekShift[weekCountKey] = (empWeekShift[weekCountKey] || 0) + 1;
    });
    HR_SCHEDULE_CHANGED[date] = true;
  });
  // Cân bằng lại CC theo tuần: chuyển 1 CC từ người 3 ca sang người 0 ca.
  const ccShiftFinal = HR_SHIFTS.filter(function (s) { return normVi(s.short || s.name).replace(/\s+/g, '') === 'cc'; })[0];
  if (ccShiftFinal) {
    const weeks = {};
    dates.forEach(function (date) { (weeks[weekKeyOf(date)] = weeks[weekKeyOf(date)] || []).push(date); });
    Object.keys(weeks).forEach(function (weekKey) {
      const counts = {};
      employees.forEach(function (emp) {
        counts[emp.id] = weeks[weekKey].filter(function (date) { return ((HR_SCHEDULE_DRAFT[date] || {})[emp.id] === ccShiftFinal.id); });
      });
      let guard = 0;
      while (guard++ < 20) {
        const sorted = employees.slice().sort(function (a, b) { return counts[b.id].length - counts[a.id].length; });
        const rich = sorted[0];
        // Người nhận CC không bao giờ là quản lý.
        const poor = sorted.filter(function (emp) { return !hrIsManager(emp); }).pop();
        if (!rich || !poor || rich.id === poor.id) break;
        if (counts[rich.id].length < 3 || counts[poor.id].length > 0) break;
        const moveDate = counts[rich.id].find(function (date) {
          const dow = new Date(date + 'T00:00:00').getDay();
          if (dow === 0) return false;
          const poorAssign = HR_SCHEDULE_DRAFT[date] || {};
          if (poorAssign[poor.id] === 'OFF') return false;
          return hrForbiddenShifts(poor.id, dow).indexOf(ccShiftFinal.id) < 0;
        });
        if (!moveDate) break;
        const dayAssign = HR_SCHEDULE_DRAFT[moveDate];
        const poorOldShift = dayAssign[poor.id] || '';
        dayAssign[poor.id] = ccShiftFinal.id;
        dayAssign[rich.id] = poorOldShift;
        counts[rich.id] = counts[rich.id].filter(function (d) { return d !== moveDate; });
        counts[poor.id].push(moveDate);
      }
    });
  }
  hrRenderScheduleGrid();
  toast('Đã sắp tự động xoay ca - cuối tuần mỗi người nghỉ 1 ngày.', 'ok');
}function hrBindSchedulePage() {
  const monthInput = document.getElementById('hrSchedMonth');
  if (!monthInput) return;
  if (!canManageSchedule()) {
    // Nhân viên chỉ xem lịch của tháng hiện tại.
    HR_SCHEDULE_MONTH = hrCurrentPeriodMonth();
    monthInput.value = HR_SCHEDULE_MONTH;
    monthInput.disabled = true;
  }
  hrLoadSchedule(HR_SCHEDULE_MONTH).then(hrRenderScheduleGrid);
  hrLoadScheduleHistory().then(hrRenderScheduleHistory);
  monthInput.addEventListener('change', function () {
    HR_SCHEDULE_MONTH = monthInput.value;
    hrLoadSchedule(HR_SCHEDULE_MONTH).then(hrRenderScheduleGrid);
  });
  document.getElementById('hrSchedAuto').addEventListener('click', hrAutoSchedule);
  const rulesBtn = document.getElementById('hrSchedRules');
  if (rulesBtn) rulesBtn.addEventListener('click', openShiftRulesDialog);
  const settingsBtn = document.getElementById('hrSchedSettings');
  if (settingsBtn) settingsBtn.addEventListener('click', openScheduleSettingsDialog);
  const viewBtn = document.getElementById('hrSchedView');
  if (viewBtn) viewBtn.addEventListener('click', openScheduleViewDialog);
  document.getElementById('hrSchedSave').addEventListener('click', hrSaveSchedule);
  document.getElementById('hrSchedClear').addEventListener('click', function () {
    if (!confirm('Xóa toàn bộ lịch của tháng ' + HR_SCHEDULE_MONTH + '?')) return;
    hrPeriodDates(HR_SCHEDULE_MONTH).forEach(function (date) {
      HR_SCHEDULE_DRAFT[date] = {};
      HR_SCHEDULE_CHANGED[date] = true;
    });
    hrRenderScheduleGrid();
    toast('Đã xóa lịch trên màn hình - bấm Lưu lịch để ghi lên Firebase.', 'warn');
  });
}

// =====================================================================
// Đổi ca
// =====================================================================
let HR_SWAP_REQUESTS = [];
function hrSwapPageHtml() {
  const today = new Date().toISOString().slice(0, 10);
  return '<div class="panel">' +
    '<div class="panel-head"><h3>Đổi ca</h3></div>' +
    '<div style="display:grid;grid-template-columns:repeat(auto-fit,minmax(170px,1fr));gap:8px;margin-bottom:10px">' +
      '<div><label class="small" for="hrSwapDate">Ngày</label><input id="hrSwapDate" type="date" value="' + today + '" style="width:100%"></div>' +
      '<div><label class="small" for="hrSwapEmp">Nhân viên</label><select id="hrSwapEmp" class="select" style="width:100%"></select></div>' +
      '<div><label class="small" for="hrSwapWith">Đổi với nhân viên *</label><select id="hrSwapWith" class="select" style="width:100%"></select></div>' +
      '<div><label class="small" for="hrSwapFrom">Ca hiện tại</label><select id="hrSwapFrom" class="select" style="width:100%"></select></div>' +
      '<div><label class="small" for="hrSwapTo">Ca của người đổi cùng</label><select id="hrSwapTo" class="select" disabled style="width:100%;background:#f8fafc"></select></div>' +
      '<div><label class="small" for="hrSwapNote">Ghi chú</label><input id="hrSwapNote" type="text" style="width:100%"></div>' +
      '<div style="display:flex;align-items:flex-end;gap:6px"><button type="button" class="btn btn-primary" id="hrSwapRun">' + (canManageSchedule() ? '🔁 Đổi ca ngay' : '📨 Gửi yêu cầu đổi ca') + '</button></div>' +
    '</div>' +
    '<div id="hrSwapInfo" class="small muted"></div>' +
    '<h4 style="margin:14px 0 6px">Yêu cầu đổi ca</h4>' +
    '<div class="table-scroll"><table class="data-table"><thead><tr><th>Ngày</th><th>Nhân viên</th><th>Từ ca</th><th>Sang ca</th><th>Ghi chú</th><th>Trạng thái</th><th></th></tr></thead><tbody id="hrSwapBody"><tr><td colspan="7">Đang tải...</td></tr></tbody></table></div>' +
  '</div>';
}
function hrShiftLabel(shiftId) {
  const shift = HR_SHIFTS.filter(function (x) { return x.id === shiftId; })[0];
  return shift ? String(shift.short || shift.name || '') : '';
}
function hrLoadSwapRequests() {
  return db.collection('swapRequests').get().then(function (snap) {
    HR_SWAP_REQUESTS = [];
    snap.forEach(function (docItem) { HR_SWAP_REQUESTS.push(Object.assign({ id: docItem.id }, docItem.data())); });
    HR_SWAP_REQUESTS.sort(function (a, b) { return String(b.createdAt || '').localeCompare(String(a.createdAt || '')); });
    return HR_SWAP_REQUESTS;
  }).catch(function () { HR_SWAP_REQUESTS = []; return HR_SWAP_REQUESTS; });
}
function hrApplySwap(date, employeeA, employeeB) {
  const ref = db.collection('schedules').doc(date);
  return ref.get().then(function (snap) {
    const assign = (snap.exists && snap.data().assign) || {};
    const shiftA = assign[employeeA] || '';
    const shiftB = assign[employeeB] || '';
    assign[employeeA] = shiftB;
    assign[employeeB] = shiftA;
    return ref.set({ date: date, assign: assign, updatedAt: new Date().toISOString() }, { merge: true });
  });
}function hrApplyShiftChange(date, employeeId, toShiftId) {
  const ref = db.collection('schedules').doc(date);
  return ref.get().then(function (snap) {
    const assign = (snap.exists && snap.data().assign) || {};
    assign[employeeId] = toShiftId;
    return ref.set({ date: date, assign: assign, updatedAt: new Date().toISOString() }, { merge: true });
  });
}
function hrRenderSwapRequests() {
  const body = document.getElementById('hrSwapBody');
  if (!body) return;
  const canManage = canManageSchedule();
  body.innerHTML = HR_SWAP_REQUESTS.map(function (item) {
    return '<tr><td class="nowrap">' + esc(item.date || '') + '</td><td>' + esc(item.employeeName || '') + '</td>' +
      '<td>' + esc(item.fromShiftName || '') + '</td><td><strong>' + esc(item.toShiftName || '') + '</strong></td>' +
      '<td>' + esc(item.note || '') + '</td>' +
      '<td>' + (item.status === 'approved' ? '<span class="chip chip-ok">Đã duyệt</span>' : item.status === 'rejected' ? '<span class="chip chip-danger">Từ chối</span>' : '<span class="chip chip-warn">Chờ duyệt</span>') + '</td>' +
      '<td class="nowrap">' +
        (canManage && item.status === 'pending'
          ? '<button type="button" class="btn btn-ghost btn-sm" data-swap-ok="' + esc(item.id) + '">Duyệt</button>' +
            '<button type="button" class="btn btn-ghost btn-sm" data-swap-no="' + esc(item.id) + '">Từ chối</button>'
          : '') +
        (canManage ? '<button type="button" class="btn btn-ghost btn-sm" data-swap-del="' + esc(item.id) + '">Xóa</button>' : '') +
      '</td></tr>';
  }).join('') || '<tr><td colspan="7" class="muted">Chưa có yêu cầu nào.</td></tr>';
  body.querySelectorAll('[data-swap-ok]').forEach(function (btn) {
    btn.addEventListener('click', function () {
      const item = HR_SWAP_REQUESTS.filter(function (x) { return x.id === btn.getAttribute('data-swap-ok'); })[0];
      if (!item) return;
      const applyPromise = item.withEmployeeId
        ? hrApplySwap(item.date, item.employeeId, item.withEmployeeId)
        : hrApplyShiftChange(item.date, item.employeeId, item.toShiftId);
      applyPromise.then(function () {
        return db.collection('swapRequests').doc(item.id).set({ status: 'approved', decidedAt: new Date().toISOString() }, { merge: true });
      }).then(hrLoadSwapRequests).then(hrRenderSwapRequests).then(function () {
        toast('Đã duyệt và cập nhật ca.', 'ok');
        return hrLoadSchedule(item.date.slice(0, 7));
      }).catch(function (err) { toast(err.message, 'error'); });
    });
  });
  body.querySelectorAll('[data-swap-no]').forEach(function (btn) {
    btn.addEventListener('click', function () {
      db.collection('swapRequests').doc(btn.getAttribute('data-swap-no')).set({ status: 'rejected', decidedAt: new Date().toISOString() }, { merge: true })
        .then(hrLoadSwapRequests).then(hrRenderSwapRequests).catch(function (err) { toast(err.message, 'error'); });
    });
  });
  body.querySelectorAll('[data-swap-del]').forEach(function (btn) {
    btn.addEventListener('click', function () {
      if (!confirm('Xóa yêu cầu này?')) return;
      db.collection('swapRequests').doc(btn.getAttribute('data-swap-del')).delete().then(hrLoadSwapRequests).then(hrRenderSwapRequests).catch(function (err) { toast(err.message, 'error'); });
    });
  });
}
function hrBindSwapPage() {
  const empSelect = document.getElementById('hrSwapEmp');
  if (!empSelect) return;
  Promise.all([hrLoadEmployees(), hrLoadShifts()]).then(function () {
    empSelect.innerHTML = HR_EMPLOYEES.filter(function (emp) { return emp.status !== 'inactive'; }).map(function (emp) {
      return '<option value="' + esc(emp.id) + '">' + esc(emp.name) + '</option>';
    }).join('');
    const shiftOptions = HR_SHIFTS.map(function (shift) {
      return '<option value="' + esc(shift.id) + '">' + esc(shift.short || shift.name) + '</option>';
    }).join('');
    document.getElementById('hrSwapFrom').innerHTML = '<option value="">(chưa có ca)</option>' + shiftOptions;
    document.getElementById('hrSwapTo').innerHTML = shiftOptions;
    document.getElementById('hrSwapWith').innerHTML = '<option value="">(chọn nhân viên đổi cùng)</option>' +
      HR_EMPLOYEES.filter(function (emp2) { return emp2.status !== 'inactive'; }).map(function (emp2) {
        return '<option value="' + esc(emp2.id) + '">' + esc(emp2.name) + '</option>';
      }).join('');
    hrFillCurrentShift();
  });
  hrLoadSwapRequests().then(hrRenderSwapRequests);

  function hrFillCurrentShift() {
    const date = document.getElementById('hrSwapDate').value;
    const empId = empSelect.value;
    if (!date || !empId) return;
    db.collection('schedules').doc(date).get().then(function (snap) {
      const assign = (snap.exists && snap.data().assign) || {};
      const fromSelect = document.getElementById('hrSwapFrom');
      if (fromSelect) fromSelect.value = assign[empId] || '';
      const withId = document.getElementById('hrSwapWith') ? document.getElementById('hrSwapWith').value : '';
      if (withId) {
        const toSelect = document.getElementById('hrSwapTo');
        if (toSelect) toSelect.value = assign[withId] || '';
      }
    }).catch(function () {});
  }
  document.getElementById('hrSwapDate').addEventListener('change', hrFillCurrentShift);
  empSelect.addEventListener('change', hrFillCurrentShift);
  document.getElementById('hrSwapWith').addEventListener('change', hrFillCurrentShift);

  document.getElementById('hrSwapRun').addEventListener('click', function () {
    const date = document.getElementById('hrSwapDate').value;
    const empId = empSelect.value;
    const emp = HR_EMPLOYEES.filter(function (x) { return x.id === empId; })[0];
    const fromShift = document.getElementById('hrSwapFrom').value;
    const toShift = document.getElementById('hrSwapTo').value;
    const note = String(document.getElementById('hrSwapNote').value || '').trim();
    const withId = document.getElementById('hrSwapWith').value;
    const withEmp = HR_EMPLOYEES.filter(function (x) { return x.id === withId; })[0];
    if (!date || !empId || !withId) { toast('Chọn đủ ngày và 2 nhân viên đổi ca cho nhau.', 'warn'); return; }
    if (empId === withId) { toast('Chọn 2 nhân viên khác nhau.', 'warn'); return; }
    const toShiftReal = document.getElementById('hrSwapTo').value;
    if (fromShift === toShiftReal) { toast('Hai người đang cùng ca - không cần đổi.', 'warn'); return; }
    if (canManageSchedule()) {
      hrApplySwap(date, empId, withId).then(function () {
        document.getElementById('hrSwapInfo').textContent = 'Đã đổi ca ' + date + ': ' + (emp ? emp.name : '') + ' ↔ ' + (withEmp ? withEmp.name : '') + '.';
        toast('Đã đổi ca thành công.', 'ok');
        return hrLoadSchedule(date.slice(0, 7));
      }).catch(function (err) { toast(err.message, 'error'); });
      return;
    }
    db.collection('swapRequests').add({
      date: date,
      employeeId: empId,
      employeeName: emp ? emp.name : '',
      fromShiftId: fromShift,
      fromShiftName: hrShiftLabel(fromShift) || '(trống)',
      withEmployeeId: withId,
      withEmployeeName: withEmp ? withEmp.name : '',
      toShiftId: toShiftReal,
      toShiftName: hrShiftLabel(toShiftReal) || '(trống)',
      note: note,
      status: 'pending',
      requesterEmail: (state.session || {}).email || '',
      createdAt: new Date().toISOString()
    }).then(function () { toast('Đã gửi yêu cầu đổi ca - chờ quản lý duyệt.', 'ok'); return hrLoadSwapRequests(); })
      .then(hrRenderSwapRequests).catch(function (err) { toast(err.message, 'error'); });
  });
}
// =====================================================================
// Xin nghỉ phép
// =====================================================================
function hrLeavePageHtml() {
  return '<div class="panel">' +
    '<div class="panel-head"><h3>Đăng ký nghỉ phép</h3></div>' +
    '<div style="display:grid;grid-template-columns:repeat(auto-fit,minmax(170px,1fr));gap:8px;margin-bottom:10px">' +
      '<div><label class="small" for="hrLeaveEmp">Nhân viên *</label><select id="hrLeaveEmp" class="select" style="width:100%"></select></div>' +
      '<div><label class="small" for="hrLeaveType">Loại nghỉ</label><select id="hrLeaveType" class="select" style="width:100%">' + hrLeaveTypes().map(function (item) { return '<option value="' + esc(item.id) + '">' + esc(item.name) + '</option>'; }).join('') + '</select></div>' +
      '<div><label class="small" for="hrLeaveFrom">Từ ngày</label><input id="hrLeaveFrom" type="date" style="width:100%"></div>' +
      '<div><label class="small" for="hrLeaveTo">Đến ngày</label><input id="hrLeaveTo" type="date" style="width:100%"></div>' +
      '<div><label class="small" for="hrLeaveReason">Lý do</label><input id="hrLeaveReason" type="text" style="width:100%"></div>' +
      '<div style="display:flex;align-items:flex-end"><button type="button" class="btn btn-primary" id="hrLeaveSubmit">Gửi đơn</button></div>' +
    '</div>' +
    '<div class="table-scroll"><table class="data-table"><thead><tr><th>Nhân viên</th><th>Loại</th><th>Từ</th><th>Đến</th><th>Lý do</th><th>Trạng thái</th><th></th></tr></thead><tbody id="hrLeaveBody"><tr><td colspan="7">Đang tải...</td></tr></tbody></table></div>' +
  '</div>';
}
let HR_LEAVE_TYPES_LIST = [];
const HR_LEAVE_TYPES_DEFAULT = [{ id: 'annual', name: 'Phép năm' }, { id: 'unpaid', name: 'Không lương' }, { id: 'holiday', name: 'Nghỉ lễ' }, { id: 'other', name: 'Khác' }];
function hrLeaveTypes() {
  return HR_LEAVE_TYPES_LIST.length ? HR_LEAVE_TYPES_LIST : HR_LEAVE_TYPES_DEFAULT;
}
function hrLeaveTypeName(id) {
  const found = hrLeaveTypes().filter(function (item) { return item.id === id; })[0];
  return found ? found.name : (id || '');
}
function hrLoadLeaves() {
  return db.collection('leaves').get().then(function (snap) {
    HR_LEAVES = [];
    snap.forEach(function (docItem) { HR_LEAVES.push(Object.assign({ id: docItem.id }, docItem.data())); });
    HR_LEAVES.sort(function (a, b) { return String(b.from || '').localeCompare(String(a.from || '')); });
    return HR_LEAVES;
  }).catch(function () { HR_LEAVES = []; return HR_LEAVES; });
}
function hrRenderLeaves() {
  const body = document.getElementById('hrLeaveBody');
  if (!body) return;
  body.innerHTML = HR_LEAVES.map(function (leave) {
    return '<tr><td><strong>' + esc(leave.employeeName || '') + '</strong></td>' +
      '<td>' + esc(leave.typeName || hrLeaveTypeName(leave.type)) + '</td>' +
      '<td class="nowrap">' + esc(leave.from || '') + '</td><td class="nowrap">' + esc(leave.to || '') + '</td>' +
      '<td>' + esc(leave.reason || '') + '</td>' +
      '<td>' + (leave.status === 'approved' ? '<span class="chip chip-ok">Đã duyệt</span>' : leave.status === 'rejected' ? '<span class="chip chip-danger">Từ chối</span>' : '<span class="chip chip-warn">Chờ duyệt</span>') + '</td>' +
      '<td class="nowrap">' +
        (canManageSchedule() && leave.status === 'pending' ? '<button type="button" class="btn btn-ghost btn-sm" data-hr-leave-ok="' + esc(leave.id) + '">Duyệt</button>' +
        '<button type="button" class="btn btn-ghost btn-sm" data-hr-leave-no="' + esc(leave.id) + '">Từ chối</button>' : '') +
        (canManageSchedule() ? '<button type="button" class="btn btn-ghost btn-sm" data-hr-leave-del="' + esc(leave.id) + '">Xóa</button>' : '') + '</td></tr>';
  }).join('') || '<tr><td colspan="7" class="muted">Chưa có đơn nghỉ phép nào.</td></tr>';
  const setStatus = function (id, status) {
    db.collection('leaves').doc(id).set({ status: status, decidedAt: new Date().toISOString() }, { merge: true }).then(function () { return hrLoadLeaves(); }).then(hrRenderLeaves).catch(function (err) { toast(err.message, 'error'); });
  };
  body.querySelectorAll('[data-hr-leave-ok]').forEach(function (btn) { btn.addEventListener('click', function () { setStatus(btn.getAttribute('data-hr-leave-ok'), 'approved'); }); });
  body.querySelectorAll('[data-hr-leave-no]').forEach(function (btn) { btn.addEventListener('click', function () { setStatus(btn.getAttribute('data-hr-leave-no'), 'rejected'); }); });
  body.querySelectorAll('[data-hr-leave-del]').forEach(function (btn) {
    btn.addEventListener('click', function () {
      if (!confirm('Xóa đơn nghỉ này?')) return;
      db.collection('leaves').doc(btn.getAttribute('data-hr-leave-del')).delete().then(function () { return hrLoadLeaves(); }).then(hrRenderLeaves).catch(function (err) { toast(err.message, 'error'); });
    });
  });
}
function hrBindLeavePage() {
  const emp = document.getElementById('hrLeaveEmp');
  if (!emp) return;
  hrLoadEmployees().then(function (employees) {
    emp.innerHTML = employees.filter(function (e) { return e.status !== 'inactive'; }).map(function (e) {
      return '<option value="' + esc(e.id) + '">' + esc(e.name) + '</option>';
    }).join('');
  });
  hrLoadLeaves().then(hrRenderLeaves);
  document.getElementById('hrLeaveSubmit').addEventListener('click', function () {
    const employeeId = emp.value;
    const employee = HR_EMPLOYEES.filter(function (e) { return e.id === employeeId; })[0];
    const from = document.getElementById('hrLeaveFrom').value;
    const to = document.getElementById('hrLeaveTo').value || from;
    if (!employeeId || !from) { toast('Chọn nhân viên và ngày bắt đầu.', 'warn'); return; }
    db.collection('leaves').add({
      employeeId: employeeId,
      employeeName: employee ? employee.name : '',
      type: document.getElementById('hrLeaveType').value,
      typeName: document.getElementById('hrLeaveType').options[document.getElementById('hrLeaveType').selectedIndex] ? document.getElementById('hrLeaveType').options[document.getElementById('hrLeaveType').selectedIndex].textContent : '',
      from: from,
      to: to,
      reason: String(document.getElementById('hrLeaveReason').value || '').trim(),
      status: 'pending',
      createdAt: new Date().toISOString()
    }).then(function () {
      toast('Đã gửi đơn nghỉ phép.', 'ok');
      document.getElementById('hrLeaveReason').value = '';
      return hrLoadLeaves();
    }).then(hrRenderLeaves).catch(function (err) { toast(err.message, 'error'); });
  });
}

