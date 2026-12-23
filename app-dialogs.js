// app-dialogs.js - hộp thoại cấu hình, xuất báo cáo và bookmarklet.

function openModal(id, maxWidth) {
  const existing = document.getElementById(id);
  if (existing) existing.remove();
  const modal = document.createElement('div');
  modal.id = id;
  modal.style.cssText = 'position:fixed;inset:0;background:rgba(15,23,42,.55);z-index:1000;display:flex;align-items:center;justify-content:center;padding:20px;';
  const box = document.createElement('div');
  box.style.cssText = 'background:#fff;border-radius:12px;max-width:' + (maxWidth || 640) + 'px;width:100%;max-height:90vh;overflow:auto;padding:18px;display:flex;flex-direction:column;gap:10px;';
  modal.appendChild(box);
  modal.addEventListener('click', function (ev) { if (ev.target === modal) modal.remove(); });
  document.body.appendChild(modal);
  return { modal: modal, box: box };
}

// =====================================================================
// Từ khóa mở/đóng phiếu
// =====================================================================
function openKeywordEditor(kind) {
  const isOpen = kind === 'open';
  const title = isOpen ? 'Từ khóa mở phiếu (Nội dung phản ánh)' : 'Từ khóa đóng phiếu (Nội dung xử lý)';
  const list = KEYWORD_LISTS[kind] || {};
  const ui = openModal('kwModal', 860);
  ui.box.innerHTML =
    '<div style="display:flex;align-items:center;gap:10px"><h3 style="margin:0;flex:1">' + esc(title) + '</h3>' +
    '<button type="button" class="btn btn-ghost btn-sm" id="kwClose">Đóng</button></div>' +
    '<p class="small muted" style="margin:0">Mỗi ngành hàng một dòng, các từ khóa cách nhau bằng dấu phẩy. Từ khóa phải đứng đầu một đoạn của nội dung (tách theo | : ; xuống dòng hoặc “ - ”), không phân biệt hoa/thường.</p>' +
    '<table class="data-table compact-table"><thead><tr><th style="width:170px">Ngành hàng</th><th>Từ khóa</th></tr></thead><tbody>' +
    CC_CATEGORIES.map(function (cat) {
      return '<tr><td><strong>' + esc(cat) + '</strong></td><td><input type="text" class="kw-input" data-cat="' + esc(cat) + '" value="' + esc((list[cat] || []).join(', ')) + '" style="width:100%"></td></tr>';
    }).join('') + '</tbody></table>' +
    (isOpen ? '' :
      '<h4 style="margin:12px 0 4px">Trạng thái đóng phiếu (keyword đầu Nội dung xử lý)</h4>' +
      '<p class="small muted" style="margin:0">Cú pháp đóng phiếu: <b>Keyword trạng thái - Ngành hàng - Nội dung đã xử lý</b>. Mỗi dòng một trạng thái.</p>' +
      '<textarea id="closeStatusInput" rows="6" style="width:100%">' + esc((KEYWORD_LISTS.closeStatuses || []).join('\n')) + '</textarea>') +
    '<div style="display:flex;gap:8px;justify-content:flex-end">' +
      '<button type="button" class="btn btn-secondary" id="kwReset">Khôi phục mặc định</button>' +
      '<button type="button" class="btn btn-primary" id="kwSave">Lưu từ khóa</button>' +
    '</div>';
  document.getElementById('kwClose').onclick = function () { ui.modal.remove(); };
  document.getElementById('kwReset').onclick = function () {
    KEYWORD_LISTS[kind] = defaultKeywordLists()[kind];
    if (!isOpen) KEYWORD_LISTS.closeStatuses = defaultKeywordLists().closeStatuses;
    ui.modal.remove();
    openKeywordEditor(kind);
  };
  document.getElementById('kwSave').onclick = function () {
    const next = JSON.parse(JSON.stringify(KEYWORD_LISTS));
    next[kind] = {};
    ui.box.querySelectorAll('.kw-input').forEach(function (input) {
      next[kind][input.getAttribute('data-cat')] = input.value.split(',').map(function (part) { return part.trim(); }).filter(Boolean);
    });
    if (!isOpen) {
      const statusInput = ui.box.querySelector('#closeStatusInput');
      if (statusInput) next.closeStatuses = String(statusInput.value || '').split('\n').map(function (line) { return line.trim(); }).filter(Boolean);
    }
    saveKeywordLists(next);
    ui.modal.remove();
    renderReportBody();
    toast('Đã lưu từ khóa ' + (isOpen ? 'mở' : 'đóng') + ' phiếu.', 'ok');
  };
}

// =====================================================================
// Nhân viên team
// =====================================================================
function workDuration(startDate, endDate) {
  if (!startDate) return '—';
  const start = new Date(startDate + 'T00:00:00');
  const end = endDate ? new Date(endDate + 'T00:00:00') : new Date();
  if (isNaN(start.getTime()) || isNaN(end.getTime()) || end < start) return '—';
  let years = end.getFullYear() - start.getFullYear();
  let months = end.getMonth() - start.getMonth();
  let days = end.getDate() - start.getDate();
  if (days < 0) { months--; days += new Date(end.getFullYear(), end.getMonth(), 0).getDate(); }
  if (months < 0) { years--; months += 12; }
  const parts = [];
  if (years) parts.push(years + ' năm');
  if (months || years) parts.push(months + ' tháng');
  parts.push(days + ' ngày');
  return parts.join(' ');
}

function openEmployeeDialog() {
  let editingId = '';
  const ui = openModal('teamModal', 1000);
  function field(id, label, type) {
    return '<div><label class="small" for="' + id + '">' + label + '</label>' +
      '<input id="' + id + '" type="' + type + '" style="width:100%"></div>';
  }
  ui.box.innerHTML =
    '<div style="display:flex;align-items:center;gap:10px"><h3 style="margin:0">Quản lý nhân viên</h3>' +
    '<span class="chip" id="empCount"></span>' +
    '<button type="button" class="btn btn-ghost btn-sm" id="empClose" style="margin-left:auto">Đóng</button></div>' +
    '<div style="display:grid;grid-template-columns:repeat(auto-fit,minmax(150px,1fr));gap:8px">' +
      field('empCode', 'MSNV', 'text') + field('empName', 'Họ tên *', 'text') + field('empPhone', 'SĐT', 'text') +
      field('empEmail', 'Mail', 'email') + field('empPosition', 'Chức vụ', 'text') +
      field('empStart', 'Bắt đầu làm việc', 'date') + field('empEnd', 'Nghỉ việc', 'date') +
      '<div style="display:flex;align-items:flex-end;gap:6px"><button type="button" class="btn btn-primary" id="empSave">Lưu</button>' +
      '<button type="button" class="btn btn-secondary" id="empReset">Mới</button></div>' +
    '</div>' +
    '<div class="table-scroll"><table class="data-table"><thead><tr><th>MSNV</th><th>Họ tên</th><th>SĐT</th><th>Mail</th><th>Chức vụ</th><th>Bắt đầu</th><th>Nghỉ</th><th>Thời gian làm việc</th><th></th></tr></thead><tbody id="empBody"></tbody></table></div>';
  document.getElementById('empClose').onclick = function () { ui.modal.remove(); };
  const inputIds = ['empCode', 'empName', 'empPhone', 'empEmail', 'empPosition', 'empStart', 'empEnd'];
  function clearForm() {
    editingId = '';
    inputIds.forEach(function (id) { const el = document.getElementById(id); if (el) el.value = ''; });
  }
  function renderEmpRows() {
    document.getElementById('empCount').textContent = EMPLOYEES.length + ' nhân viên · ' + teamNames().length + ' đang làm';
    document.getElementById('empBody').innerHTML = EMPLOYEES.map(function (emp) {
      return '<tr><td>' + esc(emp.code || '') + '</td><td><strong>' + esc(emp.name || '') + '</strong></td><td>' + esc(emp.phone || '') + '</td><td>' + esc(emp.email || '') + '</td>' +
        '<td>' + esc(emp.position || '') + '</td><td class="nowrap">' + esc(emp.startDate || '') + '</td><td class="nowrap">' + esc(emp.endDate || '') + '</td>' +
        '<td class="nowrap">' + esc(workDuration(emp.startDate, emp.endDate)) + (emp.endDate ? ' <span class="chip chip-warn">đã nghỉ</span>' : '') + '</td>' +
        '<td class="nowrap"><button type="button" class="btn btn-ghost btn-sm" data-emp-edit="' + esc(emp.id) + '">Sửa</button>' +
        '<button type="button" class="btn btn-ghost btn-sm" data-emp-del="' + esc(emp.id) + '">Xóa</button></td></tr>';
    }).join('') || '<tr><td colspan="9" class="muted">Chưa có nhân viên nào.</td></tr>';
    ui.box.querySelectorAll('[data-emp-edit]').forEach(function (btn) {
      btn.addEventListener('click', function () {
        const emp = EMPLOYEES.filter(function (e) { return e.id === btn.getAttribute('data-emp-edit'); })[0];
        if (!emp) return;
        editingId = emp.id;
        document.getElementById('empCode').value = emp.code || '';
        document.getElementById('empName').value = emp.name || '';
        document.getElementById('empPhone').value = emp.phone || '';
        document.getElementById('empEmail').value = emp.email || '';
        document.getElementById('empPosition').value = emp.position || '';
        document.getElementById('empStart').value = emp.startDate || '';
        document.getElementById('empEnd').value = emp.endDate || '';
        document.getElementById('empName').focus();
      });
    });
    ui.box.querySelectorAll('[data-emp-del]').forEach(function (btn) {
      btn.addEventListener('click', function () {
        const id = btn.getAttribute('data-emp-del');
        const emp = EMPLOYEES.filter(function (e) { return e.id === id; })[0];
        saveEmployees(EMPLOYEES.filter(function (e) { return e.id !== id; }));
        renderEmpRows();
        renderReportBody();
        toast('Đã xóa ' + ((emp && emp.name) || 'nhân viên') + '.', 'ok');
      });
    });
  }
  document.getElementById('empSave').onclick = function () {
    const name = String(document.getElementById('empName').value || '').trim();
    if (!name) { toast('Hãy nhập họ tên.', 'warn'); return; }
    const data = {
      code: String(document.getElementById('empCode').value || '').trim(),
      name: name,
      phone: String(document.getElementById('empPhone').value || '').trim(),
      email: String(document.getElementById('empEmail').value || '').trim(),
      position: String(document.getElementById('empPosition').value || '').trim(),
      startDate: String(document.getElementById('empStart').value || ''),
      endDate: String(document.getElementById('empEnd').value || '')
    };
    let next;
    if (editingId) next = EMPLOYEES.map(function (emp) { return emp.id === editingId ? Object.assign({}, emp, data) : emp; });
    else { data.id = 'emp-' + Date.now(); next = EMPLOYEES.concat([data]); }
    saveEmployees(next);
    clearForm();
    renderEmpRows();
    renderReportBody();
    toast('Đã lưu nhân viên ' + name + '.', 'ok');
  };
  document.getElementById('empReset').onclick = clearForm;
  renderEmpRows();
}

// =====================================================================
// Nguồn nhận phiếu
// =====================================================================
function openSourceEditor() {
  const EOL = String.fromCharCode(10);
  const BOM = String.fromCharCode(0xFEFF);
  let draft = JSON.parse(JSON.stringify(SOURCE_GROUPS));
  const ui = openModal('sourceModal', 820);
  ui.box.innerHTML =
    '<div style="display:flex;align-items:center;gap:10px"><h3 style="margin:0;flex:1">Nguồn nhận phiếu</h3>' +
    '<button type="button" class="btn btn-ghost btn-sm" id="srcCloseTop">Đóng</button></div>' +
    '<p class="small muted" style="margin:0">Mỗi dòng: tên nguồn + các từ khóa (cách nhau dấu phẩy) để dò trong Nội dung phản ánh. Cụm cụ thể nhất thắng. Có thể xuất mẫu, sửa bằng Excel rồi nhập lại.</p>' +
    '<div style="display:flex;gap:8px;flex-wrap:wrap">' +
      '<button type="button" class="btn btn-secondary" id="srcExport">⬇ Xuất mẫu (CSV mở bằng Excel)</button>' +
      '<button type="button" class="btn btn-secondary" id="srcImportBtn">⬆ Nhập từ file (CSV/TSV/JSON)</button>' +
      '<input type="file" id="srcImportFile" accept=".csv,.tsv,.txt,.json" class="hidden">' +
    '</div>' +
    '<div class="table-scroll"><table class="data-table compact-table"><thead><tr><th>Tên nguồn</th><th>Từ khóa</th><th></th></tr></thead><tbody id="srcBody"></tbody></table></div>' +
    '<div style="display:flex;gap:8px;align-items:center">' +
      '<input id="srcNewName" placeholder="Nguồn mới (vd: Email)" style="width:160px">' +
      '<input id="srcNewKw" placeholder="Từ khóa (vd: email, mail)" style="flex:1">' +
      '<button type="button" class="btn btn-secondary" id="srcAdd">Thêm</button>' +
    '</div>' +
    '<div style="display:flex;gap:8px;justify-content:flex-end">' +
      '<button type="button" class="btn btn-ghost" id="srcReset">Khôi phục mặc định</button>' +
      '<button type="button" class="btn btn-primary" id="srcSave">Lưu</button>' +
    '</div>';
  function rowsHtml() {
    return draft.map(function (group, index) {
      return '<tr data-src-row="' + index + '">' +
        '<td><input class="src-name" value="' + esc(group.name) + '" style="width:150px"></td>' +
        '<td><input class="src-kw" value="' + esc((group.keywords || []).join(', ')) + '" style="width:100%"></td>' +
        '<td><button type="button" class="btn btn-ghost btn-sm" data-src-del="' + index + '">Xóa</button></td></tr>';
    }).join('') || '<tr><td colspan="3" class="muted">Chưa có nguồn nào.</td></tr>';
  }
  function readInputs() {
    const out = [];
    ui.box.querySelectorAll('[data-src-row]').forEach(function (tr) {
      const name = String(tr.querySelector('.src-name').value || '').trim();
      const keywords = String(tr.querySelector('.src-kw').value || '').split(',').map(function (part) { return part.trim(); }).filter(Boolean);
      if (name) out.push({ id: 'src-' + out.length, name: name, keywords: keywords });
    });
    return out;
  }
  function rerender() {
    ui.box.querySelector('#srcBody').innerHTML = rowsHtml();
    ui.box.querySelectorAll('[data-src-del]').forEach(function (btn) {
      btn.addEventListener('click', function () {
        draft = readInputs();
        draft.splice(Number(btn.getAttribute('data-src-del')), 1);
        rerender();
      });
    });
  }
  document.getElementById('srcCloseTop').onclick = function () { ui.modal.remove(); };
  document.getElementById('srcAdd').onclick = function () {
    draft = readInputs();
    const name = String(document.getElementById('srcNewName').value || '').trim();
    if (!name) { toast('Hãy nhập tên nguồn.', 'warn'); return; }
    const keywords = String(document.getElementById('srcNewKw').value || '').split(',').map(function (part) { return part.trim(); }).filter(Boolean);
    draft.push({ id: 'src-' + Date.now(), name: name, keywords: keywords.length ? keywords : [name] });
    document.getElementById('srcNewName').value = '';
    document.getElementById('srcNewKw').value = '';
    rerender();
  };
  document.getElementById('srcExport').onclick = function () {
    draft = readInputs();
    const lines = ['Tên nguồn;Từ khóa'].concat(draft.map(function (group) { return group.name + ';' + (group.keywords || []).join(', '); }));
    downloadTextFile('nguon-nhan.csv', 'text/csv;charset=utf-8', BOM + lines.join(EOL));
    toast('Đã xuất file mẫu nguon-nhan.csv.', 'ok');
  };
  document.getElementById('srcImportBtn').onclick = function () { document.getElementById('srcImportFile').click(); };
  document.getElementById('srcImportFile').addEventListener('change', async function (event) {
    const file = event.target.files && event.target.files[0];
    event.target.value = '';
    if (!file) return;
    try {
      const text = await file.text();
      let parsed;
      if (/[.]json$/i.test(file.name)) {
        const data = JSON.parse(text);
        const list = Array.isArray(data) ? data : (data.sourceGroups || []);
        parsed = list.map(function (item) { return { name: String(item.name || '').trim(), keywords: (item.keywords || []).map(function (k) { return String(k).trim(); }).filter(Boolean) }; }).filter(function (item) { return item.name; });
      } else {
        parsed = String(text).split(EOL).map(function (line) { return line.replace(BOM, '').trim(); }).filter(Boolean).map(function (line) {
          const sep = line.indexOf(';') >= 0 ? ';' : (line.indexOf(String.fromCharCode(9)) >= 0 ? String.fromCharCode(9) : ',');
          const parts = line.split(sep);
          return { name: String(parts[0] || '').trim(), keywords: parts.slice(1).join(',').split(/[,;]/).map(function (part) { return part.trim(); }).filter(Boolean) };
        }).filter(function (item) { return item.name && normVi(item.name) !== 'ten nguon'; });
      }
      if (!parsed.length) { toast('File không có dữ liệu nguồn.', 'warn'); return; }
      draft = parsed.map(function (item, index) { return { id: 'src-' + index, name: item.name, keywords: item.keywords.length ? item.keywords : [item.name] }; });
      rerender();
      toast('Đã nhập ' + parsed.length + ' nguồn từ file - bấm Lưu để áp dụng.', 'ok');
    } catch (err) {
      toast('Không đọc được file: ' + err.message, 'error');
    }
  });
  document.getElementById('srcReset').onclick = function () {
    draft = [
      { id: 'sr', name: 'SR', keywords: ['sr'] },
      { id: 'chatsale', name: 'ChatSale', keywords: ['chat sale', 'chatsale', 'chatsales'] },
      { id: 'telesale', name: 'TeleSale', keywords: ['tele sale', 'telesale', 'telesales'] },
      { id: 'cskh', name: 'CSKH', keywords: [] }
    ];
    rerender();
  };
  document.getElementById('srcSave').onclick = function () {
    draft = readInputs();
    saveSourceGroups(draft);
    ui.modal.remove();
    renderReportBody();
    toast('Đã lưu danh mục nguồn nhận.', 'ok');
  };
  rerender();
}

// =====================================================================
// Công cụ báo cáo (tham số tính toán)
// =====================================================================
function openSettingsDialog() {
  const S = SETTINGS;
  const fields = [
    ['stPoints', 'Điểm xử lý phiếu', S.pointsPerTicket],
    ['stPointsTransfer', 'Điểm phiếu chuyển', S.pointsTransferred],
    ['stFactorA', 'Hệ số hạng A', S.factorA],
    ['stFactorB', 'Hệ số hạng B', S.factorB],
    ['stFactorC', 'Hệ số hạng C', S.factorC],
    ['stPool', 'Quỹ mỗi phiếu (đ)', S.poolPerTicket],
    ['stLate', 'Ngưỡng trễ (phút)', S.lateMinutes]
  ];
  const ui = openModal('settingsModal', 680);
  ui.box.innerHTML =
    '<div style="display:flex;align-items:center;gap:10px"><h3 style="margin:0;flex:1">Công cụ báo cáo</h3>' +
    '<button type="button" class="btn btn-ghost btn-sm" id="stCloseTop">Đóng</button></div>' +
    '<p class="small muted" style="margin:0">Chỉnh các thông số dùng để tính điểm thưởng, xếp hạng và ngưỡng trễ. Thay đổi áp dụng ngay và được lưu cùng file JSON xuất/nhập.</p>' +
    '<div style="display:grid;grid-template-columns:repeat(auto-fit,minmax(180px,1fr));gap:10px">' +
    fields.map(function (f) {
      return '<div><label class="small" for="' + f[0] + '">' + f[1] + '</label>' +
        '<input id="' + f[0] + '" type="number" step="any" value="' + esc(String(f[2])) + '" style="width:100%"></div>';
    }).join('') + '</div>' +
    '<h4 style="margin:6px 0 0">Điểm trừ vi phạm</h4>' +
    '<div class="table-scroll"><table class="data-table compact-table"><thead><tr><th>Lỗi vi phạm</th><th>Điểm trừ</th></tr></thead><tbody>' +
    DEDUCT_KINDS.map(function (kind) {
      return '<tr><td>' + esc(kind.label) + '</td>' +
        '<td><input id="dd_' + kind.id + '" type="number" step="any" value="' + esc(String(S.deduct[kind.id])) + '" style="width:90px"></td></tr>';
    }).join('') + '</tbody></table></div>' +
    '<div style="display:flex;gap:8px;justify-content:flex-end">' +
      '<button type="button" class="btn btn-ghost" id="stReset">Khôi phục mặc định</button>' +
      '<button type="button" class="btn btn-primary" id="stSave">Lưu</button>' +
    '</div>';
  document.getElementById('stCloseTop').onclick = function () { ui.modal.remove(); };
  document.getElementById('stReset').onclick = function () {
    const defaults = [DEFAULT_SETTINGS.pointsPerTicket, DEFAULT_SETTINGS.pointsTransferred, DEFAULT_SETTINGS.factorA, DEFAULT_SETTINGS.factorB, DEFAULT_SETTINGS.factorC, DEFAULT_SETTINGS.poolPerTicket, DEFAULT_SETTINGS.lateMinutes];
    fields.forEach(function (f, i) { document.getElementById(f[0]).value = defaults[i]; });
    DEDUCT_KINDS.forEach(function (kind) { const input = document.getElementById('dd_' + kind.id); if (input) input.value = DEFAULT_SETTINGS.deduct[kind.id]; });
  };
  document.getElementById('stSave').onclick = function () {
    function num(id, label) {
      const value = Number(String(document.getElementById(id).value || '').replace(',', '.'));
      if (isNaN(value)) throw new Error('Giá trị "' + label + '" không hợp lệ.');
      return value;
    }
    try {
      const deduct = {};
      DEDUCT_KINDS.forEach(function (kind) { deduct[kind.id] = num('dd_' + kind.id, kind.label); });
      saveSettings({
        pointsPerTicket: num('stPoints', 'Điểm xử lý phiếu'),
        pointsTransferred: num('stPointsTransfer', 'Điểm phiếu chuyển'),
        factorA: num('stFactorA', 'Hệ số A'),
        factorB: num('stFactorB', 'Hệ số B'),
        factorC: num('stFactorC', 'Hệ số C'),
        poolPerTicket: num('stPool', 'Quỹ mỗi phiếu'),
        lateMinutes: num('stLate', 'Ngưỡng trễ'),
        deduct: deduct
      });
      ui.modal.remove();
      renderReport();
      renderReportBody();
      toast('Đã lưu thông số báo cáo.', 'ok');
    } catch (err) {
      toast(err.message, 'error');
    }
  };
}

// =====================================================================
// Loại trừ / đối chiếu / giải trình / tác phong
// =====================================================================
function openExcludeDialog(code) {
  const error = ((LAST_ANALYSIS && LAST_ANALYSIS.errors) || []).filter(function (e) { return e.code === code; })[0];
  if (!error) return;
  const ui = openModal('excludeModal', 560);
  ui.box.innerHTML =
    '<h3 style="margin:0">Loại trừ lỗi nghiệp vụ</h3>' +
    '<div class="small">Mã phiếu: <strong>' + esc(error.code) + '</strong> · ' + esc(error.side) + ' · ' + esc(error.person) + '</div>' +
    '<div class="small muted">' + esc(error.reason) + '</div>' +
    '<label class="small" for="excludeReasonInput">Lý do loại trừ</label>' +
    '<input id="excludeReasonInput" type="text" placeholder="VD: phiếu test, đã xử lý bù, không thuộc team...">' +
    '<div style="display:flex;gap:8px;justify-content:flex-end">' +
      '<button type="button" class="btn btn-secondary" id="excludeCancel">Huỷ</button>' +
      '<button type="button" class="btn btn-primary" id="excludeSave">Loại trừ</button>' +
    '</div>';
  document.getElementById('excludeCancel').onclick = function () { ui.modal.remove(); };
  document.getElementById('excludeSave').onclick = function () {
    const reason = String(document.getElementById('excludeReasonInput').value || '').trim();
    if (!reason) { toast('Hãy nhập lý do loại trừ.', 'warn'); return; }
    const next = JSON.parse(JSON.stringify(EXCLUSIONS));
    next[code] = { reason: reason, at: new Date().toISOString() };
    saveExclusions(next);
    ui.modal.remove();
    renderReportBody();
    toast('Đã loại trừ phiếu ' + code + '.', 'ok');
  };
  setTimeout(function () { const inp = document.getElementById('excludeReasonInput'); if (inp) inp.focus(); }, 50);
}

function openOverrideDialog(code) {
  const current = OVERRIDES[code] || null;
  const ticket = ((state.data && state.data.tickets) || []).filter(function (t) { return t.code === code; })[0];
  const error = ((LAST_ANALYSIS && LAST_ANALYSIS.errors) || []).filter(function (e) { return e.code === code; })[0];
  const isOpenSide = !!(error && error.field === 'Nội dung phản ánh');
  const keywordList = isOpenSide ? KEYWORD_LISTS.open : KEYWORD_LISTS.close;
  const fileText = ticket ? (isOpenSide ? ticket.subject : ticket.solution) : '';
  const currentText = current ? (isOpenSide ? current.subject : current.solution) : '';
  const title = isOpenSide ? 'Đối chiếu nội dung phản ánh thực tế' : 'Đối chiếu nội dung xử lý thực tế';
  const ui = openModal('overrideModal', 620);
  ui.box.innerHTML =
    '<h3 style="margin:0">' + esc(title) + '</h3>' +
    '<div class="small">Mã phiếu: <strong>' + esc(code) + '</strong>' + (ticket && ticket.assignee ? ' · ' + esc(ticket.assignee) : '') + (error ? ' · ' + esc(error.side) + ' · ' + esc(error.reason) : '') + '</div>' +
    (fileText ? '<div class="small muted">Nội dung đang có trong file: ' + esc(String(fileText).slice(0, 300)) + '</div>' : '') +
    '<label class="small" for="overrideText">Dán ' + (isOpenSide ? 'nội dung phản ánh' : 'nội dung đã xử lý') + ' thực tế (copy từ phiếu trên CC)</label>' +
    '<textarea id="overrideText" rows="4" placeholder="' + (isOpenSide ? 'VD: Máy in - KH báo lỗi...' : 'VD: Đã xử lý - Máy in - ...') + '">' + esc(currentText || '') + '</textarea>' +
    '<div class="small" id="overridePreview"></div>' +
    '<div style="display:flex;gap:8px;justify-content:flex-end">' +
      (current ? '<button type="button" class="btn btn-ghost" id="overrideDelete">Bỏ đối chiếu</button>' : '') +
      '<button type="button" class="btn btn-secondary" id="overrideCancel">Huỷ</button>' +
      '<button type="button" class="btn btn-primary" id="overrideSave">Lưu</button>' +
    '</div>';
  function updatePreview() {
    const text = String(document.getElementById('overrideText').value || '');
    const idx = categoryFromText(text, keywordList);
    document.getElementById('overridePreview').innerHTML = !text.trim() ? '' :
      idx >= 0 ? 'Nhận diện: <strong style="color:#166534">' + esc(CC_CATEGORIES[idx]) + '</strong>'
        : '<span style="color:#b45309">Chưa nhận diện được ngành hàng - kiểm tra lại nội dung hoặc từ khóa ' + (isOpenSide ? 'mở' : 'đóng') + ' phiếu.</span>';
  }
  document.getElementById('overrideText').addEventListener('input', updatePreview);
  updatePreview();
  document.getElementById('overrideCancel').onclick = function () { ui.modal.remove(); };
  if (current) {
    document.getElementById('overrideDelete').onclick = function () {
      const next = JSON.parse(JSON.stringify(OVERRIDES));
      delete next[code];
      saveOverrides(next);
      ui.modal.remove();
      renderReportBody();
    };
  }
  document.getElementById('overrideSave').onclick = function () {
    const text = String(document.getElementById('overrideText').value || '').trim();
    if (!text) { toast('Hãy dán nội dung thực tế.', 'warn'); return; }
    const next = JSON.parse(JSON.stringify(OVERRIDES));
    const entry = next[code] || {};
    if (isOpenSide) entry.subject = text; else entry.solution = text;
    entry.at = new Date().toISOString();
    next[code] = entry;
    saveOverrides(next);
    ui.modal.remove();
    renderReportBody();
    toast('Đã lưu nội dung thực tế cho phiếu ' + code + '.', 'ok');
  };
}

function openExplainDialog(code) {
  const ticket = ((state.data && state.data.tickets) || []).filter(function (t) { return t.code === code; })[0];
  const current = LATE_REASONS[code];
  const ui = openModal('explainModal', 560);
  const info = ticket
    ? 'Phiếu <strong>' + esc(ticket.code) + '</strong> · ' + esc(ticket.assignee || '—') + ' · xử lý ' + esc(fmtMinutesShort(minutesOf(ticket))) + (ticket.resolvedAt ? ' (đóng lúc ' + esc(fmtDateTime(ticket.resolvedAt)) + ')' : '')
    : 'Phiếu <strong>' + esc(code) + '</strong>';
  ui.box.innerHTML =
    '<h3 style="margin:0">Giải trình lý do trễ</h3>' +
    '<div class="small">' + info + '</div>' +
    '<label class="small" for="explainReasonInput">Lý do</label>' +
    '<textarea id="explainReasonInput" rows="3" placeholder="VD: chờ khách phản hồi, chuyển NCC xử lý...">' + esc(current ? current.reason : '') + '</textarea>' +
    '<div style="display:flex;gap:8px;justify-content:flex-end">' +
      (current ? '<button type="button" class="btn btn-ghost" id="explainDelete">Xóa lý do</button>' : '') +
      '<button type="button" class="btn btn-secondary" id="explainCancel">Huỷ</button>' +
      '<button type="button" class="btn btn-primary" id="explainSave">Lưu</button>' +
    '</div>';
  document.getElementById('explainCancel').onclick = function () { ui.modal.remove(); };
  if (current) {
    document.getElementById('explainDelete').onclick = function () {
      const next = JSON.parse(JSON.stringify(LATE_REASONS));
      delete next[code];
      saveLateReasons(next);
      ui.modal.remove();
      renderReportBody();
    };
  }
  document.getElementById('explainSave').onclick = function () {
    const reason = String(document.getElementById('explainReasonInput').value || '').trim();
    if (!reason) { toast('Hãy nhập lý do trễ.', 'warn'); return; }
    const next = JSON.parse(JSON.stringify(LATE_REASONS));
    next[code] = { reason: reason, at: new Date().toISOString() };
    saveLateReasons(next);
    ui.modal.remove();
    renderReportBody();
    toast('Đã lưu giải trình cho phiếu ' + code + '.', 'ok');
  };
}

function openConductDialog(name) {
  const ui = openModal('conductModal', 560);
  ui.box.innerHTML =
    '<h3 style="margin:0">Lỗi tác phong - ' + esc(name) + '</h3>' +
    '<p class="small muted" style="margin:0">Điểm trừ theo bảng vi phạm (chỉnh ở ⚙ Công cụ báo cáo). Lỗi chỉ tính cho tháng ghi kèm.</p>' +
    '<div id="conductList"></div>' +
    '<div style="display:flex;gap:8px;flex-wrap:wrap">' +
      '<input id="conductMonth" type="month" value="' + esc(defaultConductMonth()) + '">' +
      '<select id="conductKind" class="select">' + DEDUCT_KINDS.map(function (kind) { return '<option value="' + kind.id + '">' + esc(kind.label) + '</option>'; }).join('') + '</select>' +
      '<input id="conductInput" type="text" placeholder="VD: đi trễ 15 phút..." style="flex:1;min-width:180px">' +
      '<button type="button" class="btn btn-primary" id="conductAdd">Thêm</button>' +
      '<button type="button" class="btn btn-secondary" id="conductClose">Đóng</button>' +
    '</div>';
  document.getElementById('conductClose').onclick = function () { ui.modal.remove(); };
  function renderConductList() {
    const list = CONDUCT[name] || [];
    document.getElementById('conductList').innerHTML = list.length ? list.map(function (item, index) {
      return '<div style="display:flex;gap:8px;align-items:center;border-bottom:1px solid #e2e8f0;padding:4px 0">' +
        '<span style="flex:1">' + esc(item.reason) + '</span>' +
        '<span class="small muted">' + esc(conductMonthOf(item) || 'mọi tháng') + ' · ' + deductPoints(item.kind || 'nghiepvu') + 'đ</span>' +
        '<button type="button" class="btn btn-ghost btn-sm" data-conduct-del="' + index + '">Xóa</button></div>';
    }).join('') : '<p class="muted small" style="margin:0">Chưa có lỗi tác phong.</p>';
    ui.box.querySelectorAll('[data-conduct-del]').forEach(function (btn) {
      btn.addEventListener('click', function () {
        const index = Number(btn.getAttribute('data-conduct-del'));
        const next = JSON.parse(JSON.stringify(CONDUCT));
        (next[name] || []).splice(index, 1);
        if (!(next[name] || []).length) delete next[name];
        saveConduct(next);
        renderConductList();
        renderReportBody();
      });
    });
  }
  document.getElementById('conductAdd').onclick = function () {
    const reason = String(document.getElementById('conductInput').value || '').trim();
    if (!reason) { toast('Hãy nhập lỗi tác phong.', 'warn'); return; }
    const next = JSON.parse(JSON.stringify(CONDUCT));
    if (!next[name]) next[name] = [];
    next[name].push({ reason: reason, month: String(document.getElementById('conductMonth').value || ''), kind: document.getElementById('conductKind').value, at: new Date().toISOString() });
    saveConduct(next);
    document.getElementById('conductInput').value = '';
    renderConductList();
    renderReportBody();
  };
  renderConductList();
}
function defaultConductMonth() {
  const filter = state.filters.month || 'all';
  if (/^[0-9]{4}-[0-9]{2}$/.test(filter)) return filter;
  return new Date().toISOString().slice(0, 7);
}

// =====================================================================
// Xuất báo cáo (PDF / XLS / JPEG)
// =====================================================================
const EXPORT_SECTIONS = [
  { id: 'kpi', label: 'KPI tổng quan' },
  { id: 'charts', label: 'Biểu đồ' },
  { id: 'category', label: 'Ngành hàng' },
  { id: 'sla', label: 'SLA thời gian xử lý' },
  { id: 'close', label: 'Kết quả đóng phiếu' },
  { id: 'sources', label: 'Nguồn nhận phiếu' },
  { id: 'bonus', label: 'Tính thưởng & xếp hạng' },
  { id: 'errors', label: 'Lỗi nghiệp vụ' },
  { id: 'excluded', label: 'Phiếu đã loại trừ' },
  { id: 'overrides', label: 'Phiếu đã đối chiếu' },
  { id: 'late', label: 'Phiếu trễ' },
  { id: 'compare', label: 'So sánh 2 tháng' }
];
function sectionKeyOf(el) {
  if (!el) return '';
  if (el.classList && el.classList.contains('kpi-grid')) return 'kpi';
  const heading = el.querySelector ? el.querySelector('h3') : null;
  const title = heading ? (heading.textContent || '').trim() : '';
  const map = [
    ['Ngành hàng', 'category'], ['SLA thời gian xử lý', 'sla'], ['Kết quả đóng phiếu', 'close'],
    ['Tính thưởng', 'bonus'], ['Lỗi nghiệp vụ', 'errors'], ['Phiếu đã loại trừ', 'excluded'],
    ['Phiếu đã đối chiếu', 'overrides'], ['Phiếu trễ', 'late'], ['Nguồn nhận phiếu', 'sources'], ['So sánh 2 tháng', 'compare']
  ];
  for (let i = 0; i < map.length; i++) if (title.indexOf(map[i][0]) >= 0) return map[i][1];
  if (el.classList && el.classList.contains('charts-grid')) return 'charts';
  return '';
}
function openExportDialog() {
  if (!state.data) { toast('Hãy nhập dữ liệu trước khi xuất báo cáo.', 'warn'); return; }
  const ui = openModal('exportModal', 620);
  ui.box.innerHTML =
    '<h3 style="margin:0">Xuất báo cáo</h3>' +
    '<label class="small"><strong>Hạng mục báo cáo</strong></label>' +
    '<div style="display:grid;grid-template-columns:repeat(auto-fit,minmax(240px,1fr));gap:6px">' +
      EXPORT_SECTIONS.map(function (section) {
        return '<label style="display:flex;gap:6px;align-items:center;font-size:13px"><input type="checkbox" class="exp-sec" value="' + section.id + '" checked> ' + esc(section.label) + '</label>';
      }).join('') + '</div>' +
    '<div style="display:flex;gap:10px;align-items:center;flex-wrap:wrap">' +
      '<span class="small"><strong>Định dạng:</strong></span>' +
      '<label style="display:flex;gap:4px;align-items:center;font-size:13px"><input type="radio" name="expFormat" value="pdf" checked> PDF</label>' +
      '<label style="display:flex;gap:4px;align-items:center;font-size:13px"><input type="radio" name="expFormat" value="xls"> Excel (.xls)</label>' +
      '<label style="display:flex;gap:4px;align-items:center;font-size:13px"><input type="radio" name="expFormat" value="jpeg"> JPEG (A4)</label>' +
    '</div>' +
    '<div style="display:flex;gap:8px;justify-content:flex-end">' +
      '<button type="button" class="btn btn-secondary" id="exportCancel">Đóng</button>' +
      '<button type="button" class="btn btn-primary" id="exportRun">Xuất</button>' +
    '</div>';
  document.getElementById('exportCancel').onclick = function () { ui.modal.remove(); };
  document.getElementById('exportRun').onclick = function () {
    const ids = Array.from(ui.box.querySelectorAll('.exp-sec')).filter(function (cb) { return cb.checked; }).map(function (cb) { return cb.value; });
    if (!ids.length) { toast('Hãy chọn ít nhất 1 hạng mục.', 'warn'); return; }
    const format = (ui.box.querySelector('input[name="expFormat"]:checked') || {}).value || 'pdf';
    const sections = Array.from($('#reportBody').children).filter(function (el) { const key = sectionKeyOf(el); return key && ids.indexOf(key) >= 0; });
    if (!sections.length) { toast('Không tìm thấy hạng mục nào để xuất.', 'warn'); return; }
    ui.modal.remove();
    if (format === 'pdf') exportReportPdf(sections);
    else if (format === 'xls') exportReportExcel(sections);
    else exportReportJpeg(sections);
  };
}
function exportReportPdf(sections) {
  const body = $('#reportBody');
  const hidden = [];
  Array.from(body.children).forEach(function (el) {
    if (sections.indexOf(el) < 0) { hidden.push([el, el.style.display]); el.style.display = 'none'; }
  });
  function restore() {
    hidden.forEach(function (pair) { pair[0].style.display = pair[1] || ''; });
    window.onafterprint = null;
  }
  window.onafterprint = restore;
  setTimeout(function () { window.print(); setTimeout(restore, 1500); }, 100);
}
function exportReportExcel(sections) {
  let html = '<html><head><meta charset="utf-8"></head><body>';
  sections.forEach(function (el) {
    const heading = el.querySelector('h3');
    const title = heading ? heading.textContent : '';
    if (title) html += '<h3>' + esc(title) + '</h3>';
    const tables = el.querySelectorAll('table');
    if (tables.length) Array.from(tables).forEach(function (table) { html += table.outerHTML + '<br>'; });
    else html += '<p>' + esc(String(el.innerText || '').slice(0, 5000)).replace(/\n/g, '<br>') + '</p>';
  });
  html += '</body></html>';
  downloadTextFile('bao-cao-' + stamp() + '.xls', 'application/vnd.ms-excel;charset=utf-8', html);
  toast('Đã xuất báo cáo Excel.', 'ok');
}
function exportReportJpeg(sections) {
  const holder = document.createElement('div');
  holder.style.cssText = 'position:absolute;left:-10000px;top:0;width:794px;background:#ffffff;padding:12px;';
  sections.forEach(function (el) { holder.appendChild(el.cloneNode(true)); });
  document.body.appendChild(holder);
  try {
    let css = '';
    for (let i = 0; i < document.styleSheets.length; i++) {
      const sheet = document.styleSheets[i];
      try {
        const rules = sheet.cssRules;
        if (!rules) continue;
        for (let j = 0; j < rules.length; j++) css += rules[j].cssText + ' ';
      } catch (e) {}
    }
    const width = 794;
    const pageHeight = 1123;
    const height = Math.ceil(holder.scrollHeight);
    const holderRect = holder.getBoundingClientRect();
    const candidates = [];
    holder.querySelectorAll('tr, .panel, .chart-card, h3, h4, .kpi-card, .type-row, p').forEach(function (el) {
      const rect = el.getBoundingClientRect();
      if (rect.height < 15) return;
      const top = Math.round(rect.top - holderRect.top);
      if (top > 0 && candidates.indexOf(top) < 0) candidates.push(top);
    });
    candidates.sort(function (a, b) { return a - b; });
    const breaks = [0];
    let pageStart = 0;
    while (pageStart < height) {
      const limit = pageStart + pageHeight;
      let next = limit;
      for (let i = candidates.length - 1; i >= 0; i--) {
        const candidate = candidates[i];
        if (candidate > pageStart + pageHeight * 0.35 && candidate <= limit) { next = candidate; break; }
      }
      if (next >= height) { breaks.push(height); break; }
      breaks.push(next);
      pageStart = next;
    }
    holder.style.position = 'static';
    holder.style.left = '';
    const xhtml = new XMLSerializer().serializeToString(holder);
    const safeCss = String(css).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
    const svg = '<svg xmlns="http://www.w3.org/2000/svg" width="' + width + '" height="' + height + '">' +
      '<foreignObject width="100%" height="100%">' +
      '<div xmlns="http://www.w3.org/1999/xhtml" style="width:' + width + 'px;background:#ffffff;font-family:Arial,sans-serif;">' +
      '<style>' + safeCss + '</style>' + xhtml +
      '</div></foreignObject></svg>';
    const img = new Image();
    img.onload = function () {
      try {
        const scale = 2;
        const full = document.createElement('canvas');
        full.width = width * scale;
        full.height = height * scale;
        const fullCtx = full.getContext('2d');
        fullCtx.fillStyle = '#ffffff';
        fullCtx.fillRect(0, 0, full.width, full.height);
        fullCtx.scale(scale, scale);
        fullCtx.drawImage(img, 0, 0);
        const pages = breaks.length - 1;
        for (let page = 0; page < pages; page++) {
          const canvas = document.createElement('canvas');
          canvas.width = width * scale;
          canvas.height = pageHeight * scale;
          const ctx = canvas.getContext('2d');
          ctx.fillStyle = '#ffffff';
          ctx.fillRect(0, 0, canvas.width, canvas.height);
          const sourceY = breaks[page] * scale;
          const sourceH = Math.min((breaks[page + 1] - breaks[page]) * scale, full.height - sourceY);
          if (sourceH > 0) ctx.drawImage(full, 0, sourceY, width * scale, sourceH, 0, 0, width * scale, sourceH);
          ctx.fillStyle = '#94a3b8';
          ctx.font = '20px Arial';
          ctx.textAlign = 'right';
          ctx.fillText('Trang ' + (page + 1) + ' / ' + pages, canvas.width - 24, canvas.height - 14);
          const link = document.createElement('a');
          link.href = canvas.toDataURL('image/jpeg', 0.92);
          link.download = 'bao-cao-' + stamp() + '-trang-' + (page + 1) + '.jpg';
          document.body.appendChild(link);
          link.click();
          link.remove();
        }
        toast('Đã xuất ' + pages + ' trang ảnh A4 (JPEG).', 'ok');
      } catch (err) {
        toast('Lỗi tạo ảnh: ' + err.message, 'error');
      }
      holder.remove();
    };
    img.onerror = function () { holder.remove(); toast('Không tạo được ảnh báo cáo.', 'error'); };
    img.src = 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(svg);
  } catch (e) {
    holder.remove();
    toast('Lỗi: ' + e.message, 'error');
  }
}

// =====================================================================
// Bookmarklet lấy dữ liệu nhanh từ CC
// =====================================================================
function pvCcExport() {
  if (window.__pvCcExportBusy) { alert('Đang chạy rồi, đợi chút nhé.'); return; }
  window.__pvCcExportBusy = true;
  var ingestWin = null;
  try { ingestWin = window.open('https://tuantran19912512.github.io/cc-dashboard/ingest.html', 'ccIngest'); } catch (e) { ingestWin = null; }
  // Tab cũ có thể còn mở - buộc nạp lại trang nhận dữ liệu mới nhất.
  try { if (ingestWin) ingestWin.location.href = 'https://tuantran19912512.github.io/cc-dashboard/ingest.html?v=' + Date.now(); } catch (e) {}
  var overlay = document.createElement('div');
  overlay.style.cssText = 'position:fixed;right:20px;bottom:20px;z-index:999999;background:#0f172a;color:#fff;padding:12px 16px;border-radius:10px;font:13px/1.5 Arial;box-shadow:0 8px 24px rgba(0,0,0,.35);max-width:360px';
  overlay.textContent = 'PV CC Export: đang chờ lệnh tìm kiếm...';
  document.body.appendChild(overlay);
  function say(msg) { overlay.textContent = 'PV CC Export: ' + msg; }
  var calls = [];
  var origFetch = window.fetch;
  window.fetch = function (input, init) {
    try { calls.push({ url: String((input && input.url) || input), body: init && init.body ? String(init.body) : '' }); } catch (e) {}
    return origFetch.apply(this, arguments);
  };
  var OrigXHR = window.XMLHttpRequest;
  function HookXHR() {
    var xhr = new OrigXHR();
    var open = xhr.open, send = xhr.send, info = null;
    xhr.open = function (method, url) { info = { url: url }; return open.apply(xhr, arguments); };
    xhr.send = function (body) {
      try { if (info) calls.push({ url: info.url, body: body ? String(body) : '' }); } catch (e) {}
      return send.apply(xhr, arguments);
    };
    return xhr;
  }
  HookXHR.prototype = OrigXHR.prototype;
  window.XMLHttpRequest = HookXHR;
  function unhook() { window.fetch = origFetch; window.XMLHttpRequest = OrigXHR; }
  function findSearchBtn() {
    var btns = document.querySelectorAll('button');
    for (var i = 0; i < btns.length; i++) {
      if ((btns[i].textContent || '').indexOf('Tìm kiếm') >= 0) return btns[i];
    }
    return null;
  }
  function waitCall() {
    return new Promise(function (resolve, reject) {
      var tries = 0;
      var timer = setInterval(function () {
              try { target.postMessage({ type: 'pv-ping' }, 'https://tuantran19912512.github.io'); } catch (e) {}
        var found = null;
        for (var i = 0; i < calls.length; i++) {
          if (String(calls[i].url).indexOf('ticket/search') >= 0 && calls[i].body) { found = calls[i]; break; }
        }
        if (found) { clearInterval(timer); resolve(found); return; }
        if (++tries > 40) { clearInterval(timer); reject(new Error('không thấy lệnh tìm kiếm nào được gửi')); }
      }, 500);
    });
  }
  function api(token, body) {
    return origFetch.call(window, 'https://cc.tekoapis.com/api/v1/ticket/search', {
      method: 'POST',
      headers: { 'Authorization': 'Bearer ' + token, 'Content-Type': 'application/json' },
      body: JSON.stringify(body)
    }).then(function (r) { return r.json(); });
  }
  function parseCcDate(text) {
    var m = String(text || '').match(/(\d{4})-(\d{2})-(\d{2})[ T](\d{2}):(\d{2})(?::(\d{2}))?/);
    if (!m) return null;
    return new Date(+m[1], +m[2] - 1, +m[3], +m[4], +m[5], +(m[6] || 0));
  }
  function mapStatus(name) {
    var v = String(name || '').toLowerCase();
    if (v.indexOf('đã xử lý') >= 0) return 'resolved';
    if (v.indexOf('đang xử lý') >= 0) return 'processing';
    if (v.indexOf('quá hạn') >= 0 || v.indexOf('trễ') >= 0) return 'overdue';
    return 'pending';
  }
  (async function () {
    try {
      say('bấm Tìm kiếm để lấy bộ lọc hiện tại...');
      var btn = findSearchBtn();
      if (btn) btn.click();
      var call;
      try { call = await waitCall(); }
      catch (e) {
        if (!btn) throw new Error('Không thấy nút Tìm kiếm trên trang.');
        btn.click();
        call = await waitCall();
      }
      var filters = JSON.parse(call.body || '{}');
      var allStatuses = confirm('Xuất TẤT CẢ trạng thái? OK = tất cả trạng thái / Cancel = chỉ giữ bộ lọc trạng thái đang chọn trên trang');
      if (allStatuses) { delete filters.status; delete filters.expired_types; }
      say('đã có bộ lọc, đang tải dữ liệu...');
      var token = window.TekoID && window.TekoID.user ? window.TekoID.user.getAccessToken() : '';
      if (!token) throw new Error('không lấy được token đăng nhập CC');
      var size = 1000, totalPages = 1, rows = [], totalElements = 0;
      var PARALLEL = 5;
      var first = await api(token, Object.assign({}, filters, { page: 0, size: size }));
      if (!first.data) throw new Error('CC trả lỗi: ' + (first.message || 'không rõ'));
      totalPages = first.data.total_pages || 0;
      totalElements = first.data.total_elements || 0;
      rows = first.data.content || [];
      say('đã tải ' + rows.length + ' / ' + totalElements + ' phiếu...');
      for (var batchStart = 1; batchStart < totalPages; batchStart += PARALLEL) {
        var pages = [];
        for (var pg = batchStart; pg < Math.min(batchStart + PARALLEL, totalPages); pg++) pages.push(pg);
        var results = await Promise.all(pages.map(function (pageNumber) {
          return api(token, Object.assign({}, filters, { page: pageNumber, size: size }));
        }));
        results.forEach(function (result) { if (result && result.data) rows = rows.concat(result.data.content || []); });
        say('đã tải ' + rows.length + ' / ' + totalElements + ' phiếu...');
      }
      var seen = {}, tickets = [];
      rows.forEach(function (t) {
        var code = String(t.ticket_code || '');
        if (!code || seen[code]) return;
        seen[code] = true;
        var rec = parseCcDate(t.receive_time);
        var ops = parseCcDate(t.ops_time);
        var mins = (rec && ops) ? Math.round((ops - rec) / 60000) : null;
        if (mins !== null && mins < 0) mins = 0;
        tickets.push({
          code: code,
          type: t.ticket_type_name || 'Khác',
          status: mapStatus(t.status_name),
          assignee: t.assign_person_name || '',
          creator: t.created_full_name || '',
          createdAt: rec ? rec.toISOString() : '',
          resolvedAt: ops ? ops.toISOString() : '',
          durationHours: mins === null ? null : Math.round(mins / 60 * 10) / 10,
          durationMinutes: mins,
          overdue: false,
          customer: t.customer_name || '',
          phone: t.customer_phone || t.phone || '',
          subject: t.note || t.title || '',
          solution: t.last_note || t.process_note || '',
          priority: t.ticket_priority_type_name || '',
          channel: t.receive_channel_name || '',
          area: t.area_name || t.province_name || '',
          branch: t.branch_name || '',
          department: t.assign_department_name || '',
          orderCode: t.so_ct || t.ticket_sale_order_id || '',
          deadline: ''
        });
      });
      var monthCount = {};
      tickets.forEach(function (t) { if (t.resolvedAt) { var k = t.resolvedAt.slice(0, 7); monthCount[k] = (monthCount[k] || 0) + 1; } });
      var month = Object.keys(monthCount).sort(function (a, b) { return monthCount[b] - monthCount[a]; })[0] || '';
      var payload = { month: month, type: 'all', exportedAt: new Date().toISOString(), source: 'cc-api', tickets: tickets };
      var savedToApp = false;
      try {
        var target = ingestWin;
        if (target) {
          say('đang chờ trang lưu dữ liệu sẵn sàng...');
          await new Promise(function (resolve, reject) {
            var tries = 0;
            function onMsg(ev) {
              if (ev.origin !== 'https://tuantran19912512.github.io') return;
              if (ev.data && ev.data.type === 'pv-ready') {
                window.removeEventListener('message', onMsg);
                clearInterval(timer);
                resolve(true);
              }
            }
            window.addEventListener('message', onMsg);
            try { target.postMessage({ type: 'pv-ping' }, 'https://tuantran19912512.github.io'); } catch (e) {}
            var timer = setInterval(function () {
              try { target.postMessage({ type: 'pv-ping' }, 'https://tuantran19912512.github.io'); } catch (e) {}
              if (++tries > 120) { clearInterval(timer); window.removeEventListener('message', onMsg); reject(new Error('trang lưu dữ liệu không phản hồi')); }
            }, 1000);
          });
          var batchSize = 2000;
          for (var off = 0; off < tickets.length; off += batchSize) {
            target.postMessage({ type: 'pv-data', tickets: tickets.slice(off, off + batchSize), total: tickets.length, done: off + batchSize >= tickets.length }, 'https://tuantran19912512.github.io');
            say('đã gửi ' + Math.min(off + batchSize, tickets.length) + ' / ' + tickets.length + ' phiếu sang trang lưu dữ liệu...');
            await new Promise(function (resolve) { setTimeout(resolve, 800); });
          }
          savedToApp = true;
        }
      } catch (e2) {
        savedToApp = false;
      }
      if (savedToApp) {
        say('xong ' + tickets.length + ' phiếu - đã gửi sang Firebase (xem tab vừa mở).');
        return;
      }
      var blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' });
      var a = document.createElement('a');
      a.href = URL.createObjectURL(blob);
      a.download = 'cc-' + (month || 'export') + '.json';
      document.body.appendChild(a);
      a.click();
      a.remove();
      say('xong ' + tickets.length + ' phiếu - đã tải file JSON.');
    } catch (e) {
      say('Lỗi: ' + e.message);
    } finally {
      unhook();
      window.__pvCcExportBusy = false;
      setTimeout(function () { overlay.remove(); }, 10000);
    }
  })();
}

function openBookmarkletDialog() {
  const ui = openModal('bookmarkletModal', 680);
  const code = 'javascript:(' + pvCcExport.toString() + ')();';
  ui.box.innerHTML =
    '<div style="display:flex;align-items:center;gap:10px"><h3 style="margin:0;flex:1">Lấy dữ liệu nhanh từ CC</h3>' +
    '<button type="button" class="btn btn-ghost btn-sm" id="bmCloseTop">Đóng</button></div>' +
    '<p class="small muted" style="margin:0">Lưu nút dưới đây thành bookmark (kéo vào thanh dấu trang hoặc chuột phải → Lưu). Mở trang danh sách phiếu trên CC, chọn bộ lọc (khoảng ngày xử lý - cả tháng hoặc cả năm) rồi bấm bookmark: dữ liệu tải 1.000 phiếu/lần, 5 trang song song và gửi thẳng sang Firebase (hoặc tải JSON nếu trình duyệt chặn popup).</p>' +
    '<p style="margin:0"><a class="btn btn-primary" href="' + esc(code) + '">⚡ PV CC Export</a></p>' +
    '<div class="small muted">Hoặc sao chép mã dưới đây để tạo bookmark thủ công:</div>' +
    '<textarea id="bookmarkletCode" rows="6" readonly style="width:100%;font:11px monospace">' + esc(code) + '</textarea>' +
    '<div style="display:flex;gap:8px;justify-content:flex-end">' +
      '<button type="button" class="btn btn-primary" id="bmCopy">Sao chép mã</button>' +
    '</div>';
  document.getElementById('bmCloseTop').onclick = function () { ui.modal.remove(); };
  document.getElementById('bmCopy').onclick = function () {
    const textarea = document.getElementById('bookmarkletCode');
    textarea.select();
    try { document.execCommand('copy'); toast('Đã sao chép mã bookmarklet.', 'ok'); }
    catch (e) { toast('Không sao chép được - hãy copy thủ công.', 'warn'); }
  };
}
