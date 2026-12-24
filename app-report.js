// app-report.js - lưu trữ cấu hình, phân tích dữ liệu, vẽ biểu đồ và trang báo cáo.

// =====================================================================
// Hằng số nghiệp vụ
// =====================================================================
const CC_CATEGORIES = ['Máy in', 'Máy bộ PC', 'Laptop', 'PM MS', 'PM Khác', 'Thiết bị mạng', 'Windows', 'Điện gia dụng', 'Máy chấm công', 'Pos Sunmi', 'Camera', 'Máy tính bảng', 'NCC', 'Linh kiện ICT'];
const CAT_OTHER = 'Sai keyword';
const SLA_LABELS = ['< 15 phút', '15–<30 phút', '30–<45 phút', '45 phút–<1h', '1h–<2h', '2h–12h', '> 12h', 'Không xác định'];
const TYPE_COLORS = ['#2563eb', '#0ea5e9', '#7c3aed', '#16a34a', '#d97706', '#dc2626', '#0891b2', '#a855f7', '#f59e0b', '#10b981', '#ef4444', '#6366f1', '#14b8a6', '#f97316', '#8b5cf6'];
const STATUS_META = {
  resolved: { label: 'Đã xử lý', color: '#16a34a', chip: 'chip-ok' },
  processing: { label: 'Đang xử lý', color: '#2563eb', chip: 'chip-brand' },
  pending: { label: 'Chờ xử lý', color: '#d97706', chip: 'chip-warn' },
  overdue: { label: 'Quá hạn', color: '#dc2626', chip: 'chip-danger' }
};

// =====================================================================
// Lưu trữ (localStorage cache + Firestore đồng bộ)
// =====================================================================
function loadStoredArray_(key) { try { const v = JSON.parse(localStorage.getItem(key) || '[]'); return Array.isArray(v) ? v : []; } catch (e) { return []; } }
function loadStoredObject_(key) { try { const v = localStorage.getItem(key); return v ? JSON.parse(v) : {}; } catch (e) { return {}; } }
function storeSet(key, value) { try { localStorage.setItem(key, JSON.stringify(value)); } catch (e) {} }

const KEYWORD_STORAGE = 'ccKeywordLists_v2';
const EMPLOYEE_STORAGE = 'ccEmployees_v2';
const SOURCE_STORAGE = 'ccSourceGroups_v2';
const SETTINGS_STORAGE = 'ccReportSettings_v2';
const EXCLUDE_STORAGE = 'ccErrorExclusions_v2';
const CONDUCT_STORAGE = 'ccConduct_v2';
const LATE_REASON_STORAGE = 'ccLateReasons_v2';
const OVERRIDE_STORAGE = 'ccTicketOverrides_v2';
const EXPLAIN_STORAGE = 'ccExplainEnabled_v2';

// Tăng mỗi khi cấu hình/dữ liệu phân tích thay đổi để cache báo cáo tự hủy.
let REPORT_CONFIG_REV = 1;
function bumpReportConfigRev() { REPORT_CONFIG_REV++; }

function defaultKeywordLists() {
  const open = {}, close = {};
  CC_CATEGORIES.forEach(function (cat) { open[cat] = [cat]; close[cat] = [cat]; });
  return {
    open: open,
    close: close,
    closeStatuses: ['Đã xử lý', 'Không thành công', 'Không liên hệ được', 'Gọi lại sau', 'Khách tự xử lý', 'Chuyển Khiếu nại', 'BHTN', 'NCC xử lý', 'Bổ sung phiếu', 'Khác']
  };
}
let KEYWORD_LISTS = (function () {
  const saved = loadStoredObject_(KEYWORD_STORAGE);
  if (saved && saved.open && saved.close) {
    if (!Array.isArray(saved.closeStatuses)) saved.closeStatuses = defaultKeywordLists().closeStatuses;
    return saved;
  }
  return defaultKeywordLists();
})();
function saveKeywordLists(next) { KEYWORD_LISTS = next; storeSet(KEYWORD_STORAGE, next); bumpReportConfigRev(); scheduleConfigSync(); }

let EMPLOYEES = loadStoredArray_(EMPLOYEE_STORAGE);
function saveEmployees(list) { EMPLOYEES = list; storeSet(EMPLOYEE_STORAGE, list); bumpReportConfigRev(); scheduleConfigSync(); }

let SOURCE_GROUPS = (function () {
  const saved = loadStoredArray_(SOURCE_STORAGE);
  if (saved.length) return saved;
  return [
    { id: 'sr', name: 'SR', keywords: ['sr'] },
    { id: 'chatsale', name: 'ChatSale', keywords: ['chat sale', 'chatsale', 'chatsales'] },
    { id: 'telesale', name: 'TeleSale', keywords: ['tele sale', 'telesale', 'telesales'] },
    { id: 'cskh', name: 'CSKH', keywords: [] }
  ];
})();
function saveSourceGroups(list) { SOURCE_GROUPS = list; storeSet(SOURCE_STORAGE, list); bumpReportConfigRev(); scheduleConfigSync(); }

const DEDUCT_KINDS = [
  { id: 'nghiepvu', label: '1 lỗi nghiệp vụ' },
  { id: 'khieunai', label: '1 lần KH khiếu nại' },
  { id: 'ditre', label: '5 phút đi trễ' }
];
const DEFAULT_SETTINGS = {
  pointsPerTicket: 3,
  pointsTransferred: 1,
  factorA: 1.2, factorB: 1, factorC: 0.8,
  poolPerTicket: 1000,
  lateMinutes: 60,
  deduct: { nghiepvu: 10, khieunai: 20, ditre: 10 }
};
let SETTINGS = (function () {
  const saved = loadStoredObject_(SETTINGS_STORAGE);
  const merged = Object.assign({}, DEFAULT_SETTINGS, saved);
  merged.deduct = Object.assign({}, DEFAULT_SETTINGS.deduct, saved.deduct || {});
  return merged;
})();
function saveSettings(next) { SETTINGS = Object.assign({}, DEFAULT_SETTINGS, next || {}); storeSet(SETTINGS_STORAGE, SETTINGS); bumpReportConfigRev(); scheduleConfigSync(); }

let EXCLUSIONS = loadStoredObject_(EXCLUDE_STORAGE);
function saveExclusions(obj) { EXCLUSIONS = obj; storeSet(EXCLUDE_STORAGE, obj); bumpReportConfigRev(); scheduleConfigSync(); }

let CONDUCT = loadStoredObject_(CONDUCT_STORAGE);
function saveConduct(obj) { CONDUCT = obj; storeSet(CONDUCT_STORAGE, obj); bumpReportConfigRev(); scheduleConfigSync(); }

let LATE_REASONS = loadStoredObject_(LATE_REASON_STORAGE);
function saveLateReasons(obj) { LATE_REASONS = obj; storeSet(LATE_REASON_STORAGE, obj); scheduleConfigSync(); }

let OVERRIDES = loadStoredObject_(OVERRIDE_STORAGE);
function saveOverrides(obj) { OVERRIDES = obj; storeSet(OVERRIDE_STORAGE, obj); bumpReportConfigRev(); scheduleConfigSync(); }

let EXPLAIN_ENABLED = (function () { try { return localStorage.getItem(EXPLAIN_STORAGE) === '1'; } catch (e) { return false; } })();
function saveExplainEnabled(on) { EXPLAIN_ENABLED = !!on; try { localStorage.setItem(EXPLAIN_STORAGE, on ? '1' : '0'); } catch (e) {} scheduleConfigSync(); }

// =====================================================================
// Chuẩn hóa + phân loại
// =====================================================================
function segmentsOf(text) {
  return String(text || '').split(/[|\n;:]+|\s+[-–—]\s+/).map(function (part) { return part.trim(); }).filter(Boolean);
}
function looseNorm(value) {
  return normVi(value).replace(/[^a-z0-9]+/g, ' ').trim();
}
let NORM_RULES_REV = -1;
let NORM_OPEN_MAP = null;
let NORM_CLOSE_MAP = null;
let NORM_CLOSE_STATUSES = [];
let NORM_STATUS_PAIRS = [];
let NORM_SOURCE_GROUPS = [];
let NORM_SOURCE_CSKH = '';
let NORM_CATEGORY_LOOSE = [];
let TEAM_NAMES_REV = -1;
let TEAM_NAMES_CACHE = [];
let CANONICAL_REV = -1;
let CANONICAL_CACHE = new Map();
let IN_TEAM_REV = -1;
let IN_TEAM_CACHE = new Map();
const TICKET_CATEGORY_CACHE = (typeof WeakMap === 'function') ? new WeakMap() : null;
function normKeywordMap_(raw) {
  const out = {};
  CC_CATEGORIES.forEach(function (cat) {
    const rawList = raw ? raw[cat] : null;
    const list = rawList ? (Array.isArray(rawList) ? rawList : [rawList]) : [cat];
    out[cat] = list.map(function (keyword) { return normVi(keyword); }).filter(Boolean);
  });
  return out;
}
function ensureNormRules_() {
  if (NORM_RULES_REV === REPORT_CONFIG_REV && NORM_OPEN_MAP) return;
  NORM_OPEN_MAP = normKeywordMap_(KEYWORD_LISTS.open);
  NORM_CLOSE_MAP = normKeywordMap_(KEYWORD_LISTS.close);
  NORM_CLOSE_STATUSES = (KEYWORD_LISTS.closeStatuses || []).map(function (item) { return normVi(item); }).filter(Boolean);
  NORM_STATUS_PAIRS = (KEYWORD_LISTS.closeStatuses || []).map(function (item) { return { raw: item, norm: normVi(item) }; }).filter(function (item) { return !!item.norm; });
  NORM_SOURCE_GROUPS = (SOURCE_GROUPS || []).map(function (group) {
    return { name: group.name, keywords: (group.keywords || []).map(function (keyword) { return looseNorm(keyword); }).filter(Boolean) };
  });
  const cskh = (SOURCE_GROUPS || []).filter(function (group) { return normVi(group.name).indexOf('cskh') === 0; })[0];
  NORM_SOURCE_CSKH = cskh ? cskh.name : '';
  NORM_CATEGORY_LOOSE = CC_CATEGORIES.map(function (cat) { return looseNorm(cat); });
  NORM_RULES_REV = REPORT_CONFIG_REV;
}
function normalizedKeywordMap_(keywordMap) {
  ensureNormRules_();
  if (keywordMap === KEYWORD_LISTS.open) return NORM_OPEN_MAP;
  if (keywordMap === KEYWORD_LISTS.close) return NORM_CLOSE_MAP;
  return normKeywordMap_(keywordMap);
}
function stripStatusPrefix(normSeg) {
  ensureNormRules_();
  let seg = normSeg;
  let changed = true;
  const prefixes = NORM_CLOSE_STATUSES;
  while (changed) {
    changed = false;
    for (let i = 0; i < prefixes.length; i++) {
      const prefix = prefixes[i];
      if (prefix && seg.indexOf(prefix) === 0) {
        const rest = seg.slice(prefix.length).replace(/^[\s\-–—:;,.]*/, '');
        if (rest !== seg) { seg = rest; changed = true; }
      }
    }
  }
  return seg;
}
function segmentHasKeyword(seg, keywordNorm) {
  if (!keywordNorm || seg.indexOf(keywordNorm) !== 0) return false;
  if (seg.length === keywordNorm.length) return true;
  return !/[a-z0-9]/.test(seg.charAt(keywordNorm.length));
}
// Keyword ngành hàng phải đứng ĐẦU một đoạn (sau khi bỏ tiền tố trạng thái).
function categoryFromText(text, keywordMap) {
  const segments = segmentsOf(text).map(normVi);
  const norms = normalizedKeywordMap_(keywordMap);
  for (let s = 0; s < segments.length; s++) {
    const candidates = [segments[s]];
    const stripped = stripStatusPrefix(segments[s]);
    if (stripped !== segments[s]) candidates.push(stripped);
    for (let c = 0; c < candidates.length; c++) {
      for (let i = 0; i < CC_CATEGORIES.length; i++) {
        const kws = norms[CC_CATEGORIES[i]] || [];
        for (let k = 0; k < kws.length; k++) {
          if (segmentHasKeyword(candidates[c], kws[k])) return i;
        }
      }
    }
  }
  return -1;
}
function effectiveSubject_(ticket) {
  const override = OVERRIDES[ticket.code];
  return (override && override.subject) ? override.subject : ticket.subject;
}
function effectiveSolution_(ticket) {
  const override = OVERRIDES[ticket.code];
  return (override && override.solution) ? override.solution : ticket.solution;
}
function categoryOfTicketRaw_(ticket) {
  const override = OVERRIDES[ticket.code] || {};
  if (override.category) {
    const overrideIdx = CC_CATEGORIES.indexOf(override.category);
    if (overrideIdx >= 0) return { idx: overrideIdx, label: override.category, reflectIdx: overrideIdx, processIdx: overrideIdx, overridden: true };
  }
  const catR = categoryFromText(effectiveSubject_(ticket), KEYWORD_LISTS.open);
  const catP = categoryFromText(effectiveSolution_(ticket), KEYWORD_LISTS.close);
  const idx = catP >= 0 ? catP : catR;
  return { idx: idx, label: idx >= 0 ? CC_CATEGORIES[idx] : CAT_OTHER, reflectIdx: catR, processIdx: catP, overridden: !!(override.subject || override.solution) };
}
function categoryOfTicket(ticket) {
  if (!TICKET_CATEGORY_CACHE || !ticket || typeof ticket !== 'object') return categoryOfTicketRaw_(ticket);
  const hit = TICKET_CATEGORY_CACHE.get(ticket);
  if (hit && hit.rev === REPORT_CONFIG_REV) return hit.value;
  const value = categoryOfTicketRaw_(ticket);
  TICKET_CATEGORY_CACHE.set(ticket, { rev: REPORT_CONFIG_REV, value: value });
  return value;
}
function minutesOf(ticket) {
  if (ticket.durationMinutes !== null && ticket.durationMinutes !== undefined && !isNaN(Number(ticket.durationMinutes))) {
    return Math.round(Number(ticket.durationMinutes));
  }
  const value = Number(ticket.durationHours);
  if (ticket.durationHours === null || ticket.durationHours === undefined || isNaN(value)) return -1;
  return Math.round(value * 60);
}
function lateMinutesThreshold() { return Number(SETTINGS.lateMinutes) || 60; }
function isLateMinutes(minutes) { return minutes >= lateMinutesThreshold(); }
function lateLabel() { const m = lateMinutesThreshold(); return m % 60 === 0 ? (m / 60) + 'h' : m + ' phút'; }
function slaBucketOf(minutes) {
  if (minutes < 0) return 7;
  if (minutes < 15) return 0;
  if (minutes < 30) return 1;
  if (minutes < 45) return 2;
  if (minutes < 60) return 3;
  if (minutes < 120) return 4;
  if (minutes <= 720) return 5;
  return 6;
}
function deductPoints(kind) {
  const table = SETTINGS.deduct || {};
  return Number(table[kind] || 0);
}
function isTransferredTicket(ticket) {
  const first = normVi(segmentsOf(effectiveSolution_(ticket))[0] || '');
  return first.indexOf('chuyen') === 0;
}
function conductMonthOf(item) {
  if (!item) return '';
  if (item.month) return String(item.month);
  const m = String(item.reason || '').match(/(\d{1,2})[\/.-](\d{1,2})[\/.-](\d{4})/);
  if (m) return m[3] + '-' + ('0' + m[2]).slice(-2);
  return String(item.at || '').slice(0, 7);
}
function closeStatusOf(ticket) {
  ensureNormRules_();
  const text = String(effectiveSolution_(ticket) || '');
  const seg = normVi(segmentsOf(text)[0] || '');
  const all = normVi(text);
  const statuses = NORM_STATUS_PAIRS;
  for (let i = 0; i < statuses.length; i++) {
    const ns = statuses[i].norm;
    if (!ns) continue;
    if (seg === ns || seg.indexOf(ns + ' ') === 0 || seg.indexOf(ns + '-') === 0) return statuses[i].raw;
    if (all.indexOf(ns) === 0) return statuses[i].raw;
  }
  return '(khác / không rõ)';
}
function teamNames() {
  if (TEAM_NAMES_REV === REPORT_CONFIG_REV) return TEAM_NAMES_CACHE;
  const hrActive = (typeof HR_EMPLOYEES !== 'undefined' ? HR_EMPLOYEES : [])
    .filter(function (emp) { return emp.status !== 'inactive' && !emp.endDate; })
    .map(function (emp) { return emp.name; }).filter(Boolean);
  TEAM_NAMES_CACHE = hrActive.length ? hrActive : EMPLOYEES.filter(function (emp) { return !emp.endDate; }).map(function (emp) { return emp.name; }).filter(Boolean);
  TEAM_NAMES_REV = REPORT_CONFIG_REV;
  return TEAM_NAMES_CACHE;
}
function canonicalPersonName(name) {
  const raw = String(name || '').trim();
  if (!raw) return raw;
  if (CANONICAL_REV !== REPORT_CONFIG_REV) { CANONICAL_REV = REPORT_CONFIG_REV; CANONICAL_CACHE.clear(); }
  if (CANONICAL_CACHE.has(raw)) return CANONICAL_CACHE.get(raw);
  let result = raw;
  const match = raw.match(/^(.*?)\s*\((\d+)\)\s*$/);
  if (match) {
    const baseNorm = normVi(match[1]);
    const code = match[2];
    const lists = [];
    if (typeof HR_EMPLOYEES !== 'undefined' && HR_EMPLOYEES) lists.push(HR_EMPLOYEES);
    if (EMPLOYEES) lists.push(EMPLOYEES);
    for (let l = 0; l < lists.length && result === raw; l++) {
      const list = lists[l] || [];
      for (let i = 0; i < list.length; i++) {
        const emp = list[i] || {};
        if (normVi(emp.name) !== baseNorm) continue;
        const empCode = String(emp.code || emp.empCode || '').trim();
        if (empCode && empCode === code) { result = String(emp.name || '').trim(); break; }
      }
    }
  }
  CANONICAL_CACHE.set(raw, result);
  return result;
}
function inTeam(name) {
  if (IN_TEAM_REV !== REPORT_CONFIG_REV) { IN_TEAM_REV = REPORT_CONFIG_REV; IN_TEAM_CACHE.clear(); }
  const key = String(name == null ? '' : name);
  if (IN_TEAM_CACHE.has(key)) return IN_TEAM_CACHE.get(key);
  const team = teamNames();
  let result;
  if (!team.length) result = true;
  else {
    const n = normVi(canonicalPersonName(key));
    result = !!n && team.some(function (member) { const m = normVi(member); return !!m && (n === m || n.indexOf(m + ' ') === 0); });
  }
  IN_TEAM_CACHE.set(key, result);
  return result;
}
function isManager(name) {
  const n = normVi(name);
  if (!n) return false;
  const sources = [];
  if (typeof HR_EMPLOYEES !== 'undefined') sources.push(HR_EMPLOYEES);
  sources.push(EMPLOYEES);
  return sources.some(function (list) {
    return list.some(function (emp) {
      const en = normVi(emp.name);
      if (!en || !(n === en || n.indexOf(en + ' ') === 0)) return false;
      const pos = normVi(emp.position);
      return pos.indexOf('quan ly') >= 0 || pos.indexOf('manager') >= 0 || pos.indexOf('truong') >= 0 || pos.indexOf('leader') >= 0 || pos.indexOf('giam doc') >= 0;
    });
  });
}

// =====================================================================
// Tính toán tổng hợp
// =====================================================================
function computeAutoAnalysis(tickets) {
  const employeeNames = {};
  tickets.forEach(function (ticket) { const name = canonicalPersonName(ticket.assignee); if (name) employeeNames[name] = true; });

  const catCount = CC_CATEGORIES.map(function () { return { total: 0, late: 0 }; });
  catCount.push({ total: 0, late: 0 });
  const sla = [0, 0, 0, 0, 0, 0, 0, 0];
  const errors = [];
  const people = {};
  const excludedList = [];
  const counted = { total: 0, late: 0, under1h: 0, unknown: 0, minutesSum: 0, minutesCnt: 0 };

  tickets.forEach(function (ticket) {
    const person = canonicalPersonName(ticket.assignee) || '(không rõ)';
    const ex = EXCLUSIONS[ticket.code];
    if (ex) { excludedList.push({ code: ticket.code, person: person, reason: ex.reason || '' }); return; }
    const personInTeam = inTeam(person);
    if (personInTeam) {
      if (!people[person]) people[person] = { name: person, tickets: 0, base: 0, errors: 0, deduct: 0, errorList: [] };
      people[person].tickets++;
      people[person].base += isTransferredTicket(ticket) ? Number(SETTINGS.pointsTransferred || 0) : Number(SETTINGS.pointsPerTicket || 0);
    }
    const cat = categoryOfTicket(ticket);
    const minutes = minutesOf(ticket);
    sla[slaBucketOf(minutes)]++;
    counted.total++;
    if (minutes < 0) counted.unknown++;
    else {
      counted.minutesSum += minutes;
      counted.minutesCnt++;
      if (isLateMinutes(minutes)) counted.late++; else counted.under1h++;
    }
    const late = isLateMinutes(minutes);
    const catEntry = catCount[cat.idx >= 0 ? cat.idx : CC_CATEGORIES.length];
    catEntry.total++;
    if (late) catEntry.late++;

    const creator = canonicalPersonName(ticket.creator);
    const subjectText = String(effectiveSubject_(ticket) || '').trim();
    if (cat.reflectIdx < 0 && creator && employeeNames[creator] && inTeam(creator) && subjectText) {
      const pts = deductPoints('nghiepvu');
      errors.push({ code: ticket.code, person: creator, side: 'Người tạo', reason: 'Người tạo thiếu kw ngành hàng', field: 'Nội dung phản ánh', raw: effectiveSubject_(ticket) });
      if (people[creator]) { people[creator].errors++; people[creator].deduct += pts; people[creator].errorList.push({ code: ticket.code, reason: 'Người tạo thiếu kw ngành hàng', pts: pts }); }
    }
    if (cat.processIdx < 0 && personInTeam) {
      const pts = deductPoints('nghiepvu');
      errors.push({ code: ticket.code, person: person, side: 'Người xử lý', reason: 'Người xử lý thiếu kw ngành hàng', field: 'Nội dung xử lý', raw: effectiveSolution_(ticket) });
      people[person].errors++;
      people[person].deduct += pts;
      people[person].errorList.push({ code: ticket.code, reason: 'Người xử lý thiếu kw ngành hàng', pts: pts });
    }
  });

  const rows = Object.keys(people).map(function (key) {
    const p = people[key];
    const monthFilter = state.filters.month || 'all';
    const conductItems = (CONDUCT[p.name] || []).filter(function (item) {
      const itemMonth = conductMonthOf(item);
      if (!itemMonth) return true;
      if (monthFilter === 'all') return true;
      if (/^[0-9]{4}$/.test(monthFilter)) return itemMonth.slice(0, 4) === monthFilter;
      return itemMonth === monthFilter;
    }).map(function (item) {
      return { label: String(item.reason || '') + (conductMonthOf(item) ? ' (' + conductMonthOf(item) + ')' : ''), pts: deductPoints(item.kind || 'nghiepvu') };
    }).filter(function (item) { return item.label; });
    const kwTru = p.deduct;
    const conductTru = conductItems.reduce(function (sum, item) { return sum + item.pts; }, 0);
    const tru = kwTru + conductTru;
    const detail = ['Nghiệp vụ: ' + p.errors + ' lỗi = ' + kwTru + 'đ'];
    p.errorList.slice(0, 12).forEach(function (item) { detail.push('· ' + item.code + ' - ' + item.reason + ' (' + item.pts + 'đ)'); });
    if (p.errorList.length > 12) detail.push('· ... và ' + (p.errorList.length - 12) + ' lỗi nữa');
    detail.push('Tác phong: ' + conductItems.length + ' lỗi = ' + conductTru + 'đ');
    conductItems.slice(0, 8).forEach(function (item) { detail.push('· ' + item.label + ' (' + item.pts + 'đ)'); });
    detail.push('Tổng trừ: ' + tru + 'đ');
    return { name: p.name, tickets: p.tickets, base: p.base, errors: p.errors, conductCount: conductItems.length, tru: tru, xet: p.base - tru, detail: detail.join('\n') };
  }).sort(function (a, b) { return b.xet - a.xet; });
  const managerRows = rows.filter(function (row) { return isManager(row.name); });
  const bonusRows = rows.filter(function (row) { return !isManager(row.name); });

  const max = bonusRows.length ? bonusRows[0].xet : 0;
  const min = bonusRows.length ? bonusRows[bonusRows.length - 1].xet : 0;
  bonusRows.forEach(function (row) {
    row.rank = row.xet === max ? 'A' : (row.xet === min ? 'C' : 'B');
    row.he = row.rank === 'A' ? Number(SETTINGS.factorA) : (row.rank === 'C' ? Number(SETTINGS.factorC) : Number(SETTINGS.factorB));
    row.diemThuong = row.xet * row.he;
  });
  const totalDiem = bonusRows.reduce(function (sum, row) { return sum + row.diemThuong; }, 0);
  const totalTickets = bonusRows.reduce(function (sum, row) { return sum + row.tickets; }, 0);
  const pool = totalTickets * Number(SETTINGS.poolPerTicket);
  bonusRows.forEach(function (row) { row.tien = totalDiem ? pool * row.diemThuong / totalDiem : 0; });

  const overrideList = Object.keys(OVERRIDES).map(function (code) {
    const item = OVERRIDES[code] || {};
    const parts = [];
    if (item.subject) { const i = categoryFromText(item.subject, KEYWORD_LISTS.open); parts.push('Mở: ' + (i >= 0 ? CC_CATEGORIES[i] : '(chưa khớp)')); }
    if (item.solution) { const i = categoryFromText(item.solution, KEYWORD_LISTS.close); parts.push('Đóng: ' + (i >= 0 ? CC_CATEGORIES[i] : '(chưa khớp)')); }
    return { code: code, category: parts.join(' · '), note: String(item.subject || item.solution || '').slice(0, 140) };
  });

  return { catCount: catCount, sla: sla, errors: errors, counted: counted, excludedList: excludedList, overrideList: overrideList, bonusRows: bonusRows, managerRows: managerRows, totalDiem: totalDiem, pool: pool };
}

function computeSourceStats(tickets) {
  const groups = SOURCE_GROUPS.map(function (group) { return { name: group.name, total: 0 }; });
  const unmatched = { name: '(không khớp nguồn)', total: 0 };
  tickets.forEach(function (ticket) {
    const source = sourceOfTicket(ticket);
    const target = source ? groups.filter(function (g) { return g.name === source; })[0] : unmatched;
    if (target) target.total++;
  });
  return { groups: groups.concat([unmatched]) };
}
function sourceOfTicket(ticket) {
  ensureNormRules_();
  const text = looseNorm(ticket.subject);
  const padded = ' ' + text + ' ';
  let best = '';
  let bestLen = 0;
  for (let g = 0; g < NORM_SOURCE_GROUPS.length; g++) {
    const group = NORM_SOURCE_GROUPS[g];
    const kws = group.keywords || [];
    for (let k = 0; k < kws.length; k++) {
      const nk = kws[k];
      if (nk && nk.length > bestLen && padded.indexOf(' ' + nk + ' ') >= 0) {
        best = group.name;
        bestLen = nk.length;
      }
    }
  }
  if (best) return best;
  if (!NORM_SOURCE_CSKH) return '';
  const startText = text;
  for (let i = 0; i < NORM_CATEGORY_LOOSE.length; i++) {
    const nc = NORM_CATEGORY_LOOSE[i];
    if (nc && (startText === nc || startText.indexOf(nc + ' ') === 0)) return NORM_SOURCE_CSKH;
  }
  return '';
}

// =====================================================================
// Bộ lọc + phân trang + ẩn/hiện chi tiết
// =====================================================================
const PAGE_SIZE = 20;
const PAGE_STATE = {};
const DETAIL_STATE = {};
function detailOpen(key) { return !!DETAIL_STATE[key]; }
function detailToggleHtml(key, label) {
  const open = detailOpen(key);
  return '<button type="button" class="btn btn-ghost btn-sm" data-detail-key="' + esc(key) + '">' + (open ? '▾ Ẩn chi tiết' : '▸ Xem chi tiết') + (label ? ' ' + esc(label) : '') + '</button>';
}
function pagedSlice(key, list) {
  const totalPages = Math.max(1, Math.ceil(list.length / PAGE_SIZE));
  let page = PAGE_STATE[key] || 1;
  if (page > totalPages) page = totalPages;
  PAGE_STATE[key] = page;
  const start = (page - 1) * PAGE_SIZE;
  return { rows: list.slice(start, start + PAGE_SIZE), page: page, totalPages: totalPages, total: list.length };
}
function pagerHtml(key, info) {
  if (info.totalPages <= 1) return '';
  return '<div class="small" style="display:flex;gap:8px;align-items:center;justify-content:flex-end;margin-top:8px">' +
    '<button type="button" class="btn btn-ghost btn-sm" data-page-key="' + esc(key) + '" data-page-delta="-1"' + (info.page <= 1 ? ' disabled' : '') + '>← Trước</button>' +
    '<span>Trang ' + info.page + ' / ' + info.totalPages + ' · ' + info.total.toLocaleString('vi-VN') + ' dòng</span>' +
    '<button type="button" class="btn btn-ghost btn-sm" data-page-key="' + esc(key) + '" data-page-delta="1"' + (info.page >= info.totalPages ? ' disabled' : '') + '>Sau →</button>' +
  '</div>';
}

function filteredTickets() {
  if (!state.data) return [];
  let tickets = state.data.tickets || [];
  const monthFilter = state.filters.month || 'all';
  if (monthFilter !== 'all') {
    tickets = tickets.filter(function (ticket) {
      const iso = String(ticket.resolvedAt || ticket.createdAt || '');
      if (/^[0-9]{4}$/.test(monthFilter)) return iso.slice(0, 4) === monthFilter;
      return iso.slice(0, 7) === monthFilter;
    });
  }
  if (state.filters.type !== 'all') {
    tickets = tickets.filter(function (ticket) { return ticket.type === state.filters.type; });
  }
  const slaFilter = state.filters.sla || 'all';
  if (slaFilter !== 'all') {
    tickets = tickets.filter(function (ticket) {
      const minutes = minutesOf(ticket);
      if (slaFilter === 'late') return isLateMinutes(minutes);
      if (slaFilter === 'ontime') return minutes >= 0 && !isLateMinutes(minutes);
      if (slaFilter === 'unknown') return minutes < 0;
      return true;
    });
  }
  return tickets;
}
function latestMonthOfData() {
  const months = dataMonths();
  return months[0] || 'all';
}function filterLabel(value) {
  if (!value || value === 'all') return 'Tất cả';
  if (/^[0-9]{4}$/.test(value)) return 'Năm ' + value;
  return monthLabel(value);
}
let DATA_MONTHS_KEY = '';
let DATA_MONTHS_CACHE = [];
function dataMonths() {
  const key = reportDataKey();
  if (key === DATA_MONTHS_KEY) return DATA_MONTHS_CACHE.slice();
  const seen = {};
  (state.data ? state.data.tickets : []).forEach(function (ticket) {
    const monthKey = String(ticket.resolvedAt || ticket.createdAt || '').slice(0, 7);
    if (/^[0-9]{4}-[0-9]{2}$/.test(monthKey)) seen[monthKey] = true;
  });
  DATA_MONTHS_CACHE = Object.keys(seen).sort().reverse();
  DATA_MONTHS_KEY = key;
  return DATA_MONTHS_CACHE.slice();
}
function monthOptions(selected) {
  const values = [{ value: 'all', label: 'Tất cả' }];
  if (state.data) {
    dataMonths().forEach(function (m) { values.push({ value: m, label: monthLabel(m) }); });
  } else {
    values[0].label = 'Nhập file để chọn tháng';
  }
  return values.map(function (option) {
    return '<option value="' + esc(option.value) + '"' + (option.value === selected ? ' selected' : '') + '>' + esc(option.label) + '</option>';
  }).join('');
}
function typeOptionsHtml() {
  const opts = [{ id: 'all', label: 'Tất cả loại phiếu' }];
  if (state.data) {
    const seen = {};
    (state.data.tickets || []).forEach(function (ticket) {
      const label = String(ticket.type || '').trim();
      if (label && !seen[label]) { seen[label] = true; opts.push({ id: label, label: label }); }
    });
  }
  return opts.map(function (option) {
    return '<option value="' + esc(option.id) + '"' + (state.filters.type === option.id ? ' selected' : '') + '>' + esc(option.label) + '</option>';
  }).join('');
}

// =====================================================================
// Biểu đồ SVG
// =====================================================================
function barChartSvg(items) {
  const width = 680, height = 230;
  const pad = { left: 34, right: 10, top: 14, bottom: 26 };
  const innerW = width - pad.left - pad.right;
  const innerH = height - pad.top - pad.bottom;
  const max = Math.max(1, Math.max.apply(null, items.map(function (item) { return item.count; }).concat([1])));
  const barW = innerW / Math.max(1, items.length);
  let grid = '';
  for (let i = 0; i <= 4; i++) {
    const y = pad.top + innerH * (i / 4);
    const value = Math.round(max * (1 - i / 4));
    grid += '<line x1="' + pad.left + '" y1="' + y + '" x2="' + (width - pad.right) + '" y2="' + y + '" stroke="#e2e8f0" stroke-dasharray="4 4"/>' +
      '<text x="' + (pad.left - 6) + '" y="' + (y + 3) + '" text-anchor="end" class="chart-axis">' + value + '</text>';
  }
  let bars = '', labels = '';
  items.forEach(function (item, index) {
    const h = innerH * (item.count / max);
    const x = pad.left + index * barW;
    const y = pad.top + innerH - h;
    bars += '<rect x="' + (x + barW * 0.18) + '" y="' + y + '" rx="3" width="' + (barW * 0.64) + '" height="' + Math.max(1, h) + '" fill="url(#barGrad)">' +
      '<title>' + esc(item.label) + ': ' + item.count + ' phiếu</title></rect>';
    labels += '<text x="' + (x + barW / 2) + '" y="' + (height - 7) + '" text-anchor="middle" class="chart-axis">' + esc(item.label) + '</text>';
  });
  return '<svg class="chart-svg" viewBox="0 0 ' + width + ' ' + height + '" role="img">' +
    '<defs><linearGradient id="barGrad" x1="0" y1="0" x2="0" y2="1"><stop offset="0%" stop-color="#3b82f6"/><stop offset="100%" stop-color="#93c5fd"/></linearGradient></defs>' +
    grid + bars + labels + '</svg>';
}

function columnChartSvg(groups, series) {
  const width = 680, height = 310;
  const pad = { left: 40, right: 10, top: 22, bottom: 100 };
  const innerW = width - pad.left - pad.right;
  const innerH = height - pad.top - pad.bottom;
  const max = Math.max(1, Math.max.apply(null, groups.map(function (g) { return Math.max.apply(null, g.values); }).concat([1])));
  const groupW = innerW / Math.max(1, groups.length);
  const barW = Math.min(20, (groupW * 0.72) / Math.max(1, series.length));
  let grid = '';
  for (let i = 0; i <= 4; i++) {
    const y = pad.top + innerH * (i / 4);
    const value = Math.round(max * (1 - i / 4));
    grid += '<line x1="' + pad.left + '" y1="' + y + '" x2="' + (width - pad.right) + '" y2="' + y + '" stroke="#e2e8f0" stroke-dasharray="4 4"/>' +
      '<text x="' + (pad.left - 6) + '" y="' + (y + 3) + '" text-anchor="end" class="chart-axis">' + value + '</text>';
  }
  const defs = '<defs>' + series.map(function (item, index) {
    return '<linearGradient id="colGrad' + index + '" x1="0" y1="0" x2="0" y2="1">' +
      '<stop offset="0%" stop-color="' + item.color + '"/><stop offset="100%" stop-color="' + item.color + '99"/></linearGradient>';
  }).join('') + '</defs>';
  let bars = '', labels = '';
  groups.forEach(function (group, gi) {
    const gx = pad.left + gi * groupW;
    group.values.forEach(function (value, si) {
      const h = innerH * (value / max);
      const x = gx + groupW / 2 - (series.length * barW) / 2 + si * barW;
      const y = pad.top + innerH - h;
      bars += '<rect x="' + x + '" y="' + y + '" rx="3" width="' + Math.max(2, barW - 1.5) + '" height="' + Math.max(1, h) + '" fill="url(#colGrad' + si + ')">' +
        '<title>' + esc(group.label) + ' - ' + esc(series[si].name) + ': ' + value + '</title></rect>';
    });
    const lx = gx + groupW / 2;
    const ly = height - 92;
    const short = group.label.length > 20 ? group.label.slice(0, 19) + '…' : group.label;
    labels += '<text x="' + lx + '" y="' + ly + '" transform="rotate(-32 ' + lx + ' ' + ly + ')" text-anchor="end" class="chart-axis">' + esc(short) + '</text>';
  });
  const legend = series.map(function (item, index) {
    const lx = width - pad.right - (series.length - index) * 110;
    return '<g transform="translate(' + lx + ', 8)"><rect width="10" height="10" rx="2" fill="' + item.color + '"/>' +
      '<text x="14" y="9" class="chart-axis">' + esc(item.name) + '</text></g>';
  }).join('');
  return '<svg class="chart-svg" viewBox="0 0 ' + width + ' ' + height + '" role="img">' + grid + defs + bars + labels + legend + '</svg>';
}

function comboChartSvg(groups) {
  const width = 680, height = 280;
  const pad = { left: 42, right: 46, top: 22, bottom: 62 };
  const innerW = width - pad.left - pad.right;
  const innerH = height - pad.top - pad.bottom;
  const maxCount = Math.max(1, Math.max.apply(null, groups.map(function (g) { return g.count; }).concat([1])));
  const maxRate = Math.max(1, Math.max.apply(null, groups.map(function (g) { return g.rate; }).concat([1])));
  const groupW = innerW / Math.max(1, groups.length);
  const barW = Math.min(30, groupW * 0.5);
  let grid = '';
  for (let i = 0; i <= 4; i++) {
    const y = pad.top + innerH * (i / 4);
    const value = Math.round(maxCount * (1 - i / 4));
    const rateValue = Math.round(maxRate * (1 - i / 4) * 10) / 10;
    grid += '<line x1="' + pad.left + '" y1="' + y + '" x2="' + (width - pad.right) + '" y2="' + y + '" stroke="#e2e8f0" stroke-dasharray="4 4"/>' +
      '<text x="' + (pad.left - 6) + '" y="' + (y + 3) + '" text-anchor="end" class="chart-axis">' + value + '</text>' +
      '<text x="' + (width - pad.right + 6) + '" y="' + (y + 3) + '" class="chart-axis">' + rateValue + '%</text>';
  }
  let bars = '', labels = '';
  const points = [];
  groups.forEach(function (group, gi) {
    const centerX = pad.left + gi * groupW + groupW / 2;
    const h = innerH * (group.count / maxCount);
    const y = pad.top + innerH - h;
    bars += '<rect x="' + (centerX - barW / 2) + '" y="' + y + '" rx="3" width="' + barW + '" height="' + Math.max(1, h) + '" fill="url(#comboGrad)">' +
      '<title>' + esc(group.label) + ': ' + group.count + ' phiếu</title></rect>';
    points.push([centerX, pad.top + innerH - innerH * (group.rate / maxRate)]);
    const ly = height - 18;
    labels += '<text x="' + centerX + '" y="' + ly + '" transform="rotate(-30 ' + centerX + ' ' + ly + ')" text-anchor="end" class="chart-axis">' + esc(group.label.length > 20 ? group.label.slice(0, 19) + '…' : group.label) + '</text>';
  });
  const line = points.map(function (p, i) { return (i ? 'L' : 'M') + p[0].toFixed(1) + ' ' + p[1].toFixed(1); }).join(' ');
  const dots = points.map(function (p, i) {
    return '<circle cx="' + p[0].toFixed(1) + '" cy="' + p[1].toFixed(1) + '" r="4" fill="#f59e0b"><title>' + esc(groups[i].label) + ': ' + groups[i].rate + '% trễ</title></circle>';
  }).join('');
  const defs = '<defs><linearGradient id="comboGrad" x1="0" y1="0" x2="0" y2="1"><stop offset="0%" stop-color="#3b82f6"/><stop offset="100%" stop-color="#93c5fd"/></linearGradient></defs>';
  const legend = '<g transform="translate(10,6)"><rect width="10" height="10" rx="2" fill="#3b82f6"/><text x="14" y="9" class="chart-axis">Phiếu</text></g>' +
    '<g transform="translate(78,6)"><rect width="10" height="10" rx="5" fill="#f59e0b"/><text x="14" y="9" class="chart-axis">% trễ</text></g>';
  return '<svg class="chart-svg" viewBox="0 0 ' + width + ' ' + height + '" role="img">' + defs + grid + bars +
    '<path d="' + line + '" fill="none" stroke="#f59e0b" stroke-width="2.5"/>' + dots + labels + legend + '</svg>';
}

function donutChartSvg(segments) {
  const total = segments.reduce(function (sum, item) { return sum + item.value; }, 0);
  const radius = 62;
  const circumference = 2 * Math.PI * radius;
  let offset = 0;
  const circles = segments.filter(function (item) { return item.value > 0; }).map(function (item) {
    const length = circumference * (item.value / Math.max(1, total));
    const circle = '<circle cx="90" cy="90" r="' + radius + '" fill="none" stroke="' + item.color + '" stroke-width="20" ' +
      'stroke-dasharray="' + length + ' ' + (circumference - length) + '" stroke-dashoffset="' + (-offset) + '" ' +
      'transform="rotate(-90 90 90)"><title>' + esc(item.label) + ': ' + item.value + '</title></circle>';
    offset += length;
    return circle;
  }).join('');
  return '<svg class="donut-svg" viewBox="0 0 180 180" role="img">' +
    '<circle cx="90" cy="90" r="' + radius + '" fill="none" stroke="#f1f5f9" stroke-width="20"/>' + circles +
    '<text x="90" y="86" text-anchor="middle" class="donut-total">' + total.toLocaleString('vi-VN') + '</text>' +
    '<text x="90" y="104" text-anchor="middle" class="chart-axis">phiếu</text></svg>';
}

function statusLegendHtml(segments) {
  const total = segments.reduce(function (sum, item) { return sum + item.value; }, 0) || 1;
  return '<div class="legend">' + segments.map(function (item) {
    return '<div class="legend-row"><span class="legend-dot" style="background:' + item.color + '"></span>' +
      '<span class="legend-label">' + esc(item.label) + '</span>' +
      '<span class="legend-value">' + item.value.toLocaleString('vi-VN') + ' <span class="muted small">(' + fmtPctText(item.value, total) + ')</span></span></div>';
  }).join('') + '</div>';
}

function radarChartSvg(items, color) {
  const size = 340;
  const cx = size / 2;
  const cy = size / 2 + 8;
  const radius = 110;
  const n = Math.max(3, items.length);
  const max = Math.max(1, Math.max.apply(null, items.map(function (item) { return item.value; })));
  let rings = '';
  for (let ring = 1; ring <= 4; ring++) {
    const rr = radius * ring / 4;
    const pts = [];
    for (let i = 0; i < n; i++) {
      const ang = -Math.PI / 2 + i * 2 * Math.PI / n;
      pts.push((cx + rr * Math.cos(ang)).toFixed(1) + ',' + (cy + rr * Math.sin(ang)).toFixed(1));
    }
    rings += '<polygon points="' + pts.join(' ') + '" fill="none" stroke="#e2e8f0"/>';
  }
  let spokes = '', labels = '';
  const dataPts = [];
  items.forEach(function (item, i) {
    const ang = -Math.PI / 2 + i * 2 * Math.PI / n;
    const x = cx + radius * Math.cos(ang);
    const y = cy + radius * Math.sin(ang);
    spokes += '<line x1="' + cx + '" y1="' + cy + '" x2="' + x.toFixed(1) + '" y2="' + y.toFixed(1) + '" stroke="#e2e8f0"/>';
    const lx = cx + (radius + 22) * Math.cos(ang);
    const ly = cy + (radius + 22) * Math.sin(ang);
    labels += '<text x="' + lx.toFixed(1) + '" y="' + ly.toFixed(1) + '" text-anchor="middle" class="chart-axis">' + esc(item.label.length > 14 ? item.label.slice(0, 13) + '…' : item.label) + '</text>';
    const rr = radius * (item.value / max);
    dataPts.push((cx + rr * Math.cos(ang)).toFixed(1) + ',' + (cy + rr * Math.sin(ang)).toFixed(1));
  });
  return '<svg viewBox="0 0 ' + size + ' ' + (size + 14) + '" style="max-width:380px;width:100%" role="img">' + rings + spokes +
    '<polygon points="' + dataPts.join(' ') + '" fill="rgba(124,58,237,.16)" stroke="' + (color || '#7c3aed') + '" stroke-width="2"/>' + labels + '</svg>';
}

// =====================================================================
// Trang báo cáo
// =====================================================================
// =====================================================================
// Trang danh sách toàn bộ phiếu CC (50/trang)
// =====================================================================
function ticketDataPageHtml() {
  const yearPicker = isAdminView()
    ? '<div class="page-head-actions">' +
        '<div class="filter-field"><label for="ticketDataYear">Năm dữ liệu</label>' +
          '<select id="ticketDataYear" class="select" style="min-width:170px"><option value="">(chọn năm)</option></select></div>' +
        '<button type="button" class="btn btn-primary" id="ticketDataYearLoad">📂 Tải năm</button>' +
      '</div>'
    : '';
  return '<div class="page-head"><div><span class="eyebrow">Ticket</span>' +
      '<h1>Danh sách phiếu</h1>' +
      '<p class="muted small" style="margin:0">' + (isAdminView() ? 'Chọn năm để xem danh sách ticket - các chức năng thống kê dựa vào danh sách này' : 'Danh sách ticket năm hiện tại - các chức năng thống kê dựa vào danh sách này') + ' (50 phiếu/trang).</p></div>' +
      yearPicker +
    '</div>' +
    '<div id="ticketDataBody"></div>';
}
function ticketDataPageBind() {
  const yearSelect = document.getElementById('ticketDataYear');
  const loadBtn = document.getElementById('ticketDataYearLoad');
  if (!yearSelect || !loadBtn) {
    renderTicketDataTable();
    return;
  }
  function fillYearOptions() {
    const years = {};
    (DRIVE_YEARS_CACHE || []).forEach(function (item) { years[item.year] = true; });
    ((state.data && state.data.tickets) || []).forEach(function (ticket) {
      const year = String(ticket.resolvedAt || ticket.createdAt || '').slice(0, 4);
      if (/^[0-9]{4}$/.test(year)) years[year] = true;
    });
    const list = Object.keys(years).sort().reverse();
    if (!state.ticketDataYear) state.ticketDataYear = list[0] || '';
    yearSelect.innerHTML = (list.length ? list : ['']).map(function (year) {
      return '<option value="' + esc(year) + '"' + (year === String(state.ticketDataYear) ? ' selected' : '') + '>' + (year ? 'Năm ' + esc(year) : '(chưa có dữ liệu)') + '</option>';
    }).join('');
  }
  listDataYears().then(function (files) { DRIVE_YEARS_CACHE = files || []; fillYearOptions(); }).catch(fillYearOptions);
  fillYearOptions();
  yearSelect.addEventListener('change', function () {
    state.ticketDataYear = yearSelect.value;
    state.filters.month = yearSelect.value || 'all';
    renderTicketDataTable();
  });
  loadBtn.addEventListener('click', function () {
    const year = yearSelect.value;
    if (!year) { toast('Chưa có dữ liệu năm nào.', 'warn'); return; }
    state.ticketDataYear = year;
    state.filters.month = year;
    loadDriveYear(year);
  });
  renderTicketDataTable();
}
function renderTicketDataTable() {
  const body = document.getElementById('ticketDataBody');
  if (!body) return;
  const yearFilter = String(state.ticketDataYear || '');
  const tickets = (state.data ? state.data.tickets : []).filter(function (ticket) {
    if (!yearFilter) return true;
    return String(ticket.resolvedAt || ticket.createdAt || '').slice(0, 4) === yearFilter;
  }).sort(function (a, b) {
    return String(b.resolvedAt || b.createdAt || '').localeCompare(String(a.resolvedAt || a.createdAt || ''));
  });
  const PAGE = 50;
  const totalPages = Math.max(1, Math.ceil(tickets.length / PAGE));
  let page = PAGE_STATE.ticketData || 1;
  if (page > totalPages) page = totalPages;
  PAGE_STATE.ticketData = page;
  const rows = tickets.slice((page - 1) * PAGE, page * PAGE);
  body.innerHTML = '<div class="panel">' +
    '<div class="panel-head"><h3>Phiếu đã nạp</h3><span class="chip">' + tickets.length.toLocaleString('vi-VN') + ' phiếu</span>' +
      '<div style="display:flex;gap:6px;margin-left:auto;align-items:center">' +
        '<button type="button" class="btn btn-ghost btn-sm" data-ticket-page="' + (page - 1) + '"' + (page <= 1 ? ' disabled' : '') + '>← Trước</button>' +
        '<span class="small">Trang ' + page + ' / ' + totalPages + '</span>' +
        '<button type="button" class="btn btn-ghost btn-sm" data-ticket-page="' + (page + 1) + '"' + (page >= totalPages ? ' disabled' : '') + '>Sau →</button>' +
      '</div></div>' +
    '<div class="table-scroll"><table class="data-table"><thead><tr><th>Mã phiếu</th><th>Ngày tiếp nhận</th><th>Ngày xử lý</th><th>Phút</th><th>Ngành hàng</th><th>Nhân viên</th><th>Người tạo</th><th>Nguồn</th><th>Trạng thái</th><th>Nội dung phản ánh</th><th>Nội dung xử lý</th></tr></thead><tbody>' +
    (rows.map(function (ticket) {
      const minutes = minutesOf(ticket);
      return '<tr><td class="ticket-code">' + esc(ticket.code) + '</td>' +
        '<td class="nowrap">' + fmtDateTime(ticket.createdAt) + '</td>' +
        '<td class="nowrap">' + fmtDateTime(ticket.resolvedAt) + '</td>' +
        '<td class="nowrap">' + (minutes < 0 ? '—' : esc(fmtMinutesShort(minutes))) + '</td>' +
        '<td>' + esc(categoryOfTicket(ticket).label) + '</td>' +
        '<td>' + esc(canonicalPersonName(ticket.assignee)) + '</td>' +
        '<td>' + esc(canonicalPersonName(ticket.creator)) + '</td>' +
        '<td>' + esc(sourceOfTicket(ticket) || '') + '</td>' +
        '<td>' + esc((STATUS_META[ticket.status] || {}).label || ticket.status) + '</td>' +
        '<td class="ticket-type" title="' + esc(effectiveSubject_(ticket)) + '">' + esc(effectiveSubject_(ticket) || '') + '</td>' +
        '<td class="ticket-type" title="' + esc(effectiveSolution_(ticket)) + '">' + esc(effectiveSolution_(ticket) || '') + '</td></tr>';
    }).join('') || '<tr><td colspan="11" class="muted">Chưa có dữ liệu - hãy tải ticket trước.</td></tr>') +
    '</tbody></table></div></div>';
  body.querySelectorAll('[data-ticket-page]').forEach(function (btn) {
    btn.addEventListener('click', function () {
      PAGE_STATE.ticketData = Number(btn.getAttribute('data-ticket-page')) || 1;
      renderTicketDataTable();
    });
  });
}
// =====================================================================
// Trang tải dữ liệu ticket từ CC vào hệ thống
// =====================================================================
function ticketLoadStatusHtml() {
  if (!state.data || !state.data.tickets.length) return '<p class="muted" style="margin:0">Chưa có dữ liệu nào trong phiên - hãy tải ở các mục trên.</p>';
  const tickets = state.data.tickets;
  const dates = tickets.map(function (t) { return String(t.resolvedAt || t.createdAt || '').slice(0, 10); }).filter(Boolean).sort();
  return '<p style="margin:0 0 4px"><b>' + tickets.length.toLocaleString('vi-VN') + '</b> phiếu đang mở</p>' +
    '<p class="muted" style="margin:0">Khoảng ngày: ' + esc(dates[0] || '?') + ' → ' + esc(dates[dates.length - 1] || '?') + '</p>' +
    '<div style="margin-top:8px"><button type="button" class="btn btn-secondary btn-sm" id="ticketLoadGoto">📊 Mở báo cáo</button></div>';
}
function ticketLoadPageHtml() {
  return '<div class="page-head"><div><span class="eyebrow">Ticket</span>' +
      '<h1>Tải dữ liệu ticket</h1>' +
      '<p class="muted small" style="margin:0">Nạp ticket từ CC vào hệ thống: trực tiếp từ CC, từ file xuất, hoặc từ dữ liệu đã lưu trên Firebase.</p></div></div>' +
    '<div class="charts-grid">' +
      '<div class="chart-card">' +
        '<div class="chart-head"><h3>1. Tải trực tiếp từ CC</h3></div>' +
        '<p class="small muted" style="margin:0 0 10px">Chạy bookmarklet trên trang CC (dùng phiên đăng nhập của bạn) - dữ liệu tự gửi sang Firebase.</p>' +
        '<button type="button" class="btn btn-primary" id="ticketLoadBookmarklet">⚡ Tạo bookmarklet CC</button>' +
      '</div>' +
      '<div class="chart-card">' +
        '<div class="chart-head"><h3>2. Nhập file CC</h3></div>' +
        '<p class="small muted" style="margin:0 0 10px">Hỗ trợ Excel (.xlsx), CSV, JSON - nạp nhiều file được, dữ liệu gộp theo mã phiếu.</p>' +
        '<button type="button" class="btn btn-secondary" id="ticketLoadFile">⬇ Chọn file...</button>' +
        '<form id="ccFileForm" class="hidden"><input type="file" id="ccFileInput" name="ccFile" accept=".xlsx,.csv,.json"></form>' +
      '</div>' +
      (isAdminView() ? '<div class="chart-card">' +
        '<div class="chart-head"><h3>3. Dữ liệu đã lưu trên Firebase</h3></div>' +
        '<div style="display:flex;gap:8px;flex-wrap:wrap;align-items:flex-end">' +
          '<div class="filter-field" style="flex:1"><label for="driveYearQuick">Năm</label>' +
            '<select id="driveYearQuick" class="select" style="width:100%">' + driveYearOptionsHtml() + '</select></div>' +
          '<button type="button" class="btn btn-primary" id="driveLoadQuick">📂 Tải năm</button>' +
          '<button type="button" class="btn btn-secondary" id="driveSaveQuick">💾 Lưu dữ liệu đang có</button>' +
        '</div>' +
      '</div>' : '') +
      '<div class="chart-card">' +
        '<div class="chart-head"><h3>Dữ liệu đang mở</h3></div>' +
        '<div id="ticketLoadStatus" class="small">' + ticketLoadStatusHtml() + '</div>' +
      '</div>' +
    '</div>';
}
function ticketLoadPageBind() {
  const bm = document.getElementById('ticketLoadBookmarklet');
  if (bm) bm.addEventListener('click', openBookmarkletDialog);
  const fileBtn = document.getElementById('ticketLoadFile');
  if (fileBtn) fileBtn.addEventListener('click', function () { const input = document.getElementById('ccFileInput'); if (input) input.click(); });
  const input = document.getElementById('ccFileInput');
  if (input) input.addEventListener('change', importCcFile);
  const loadBtn = document.getElementById('driveLoadQuick');
  if (loadBtn) loadBtn.addEventListener('click', function () {
    const year = document.getElementById('driveYearQuick').value;
    if (!year) { toast('Chưa có dữ liệu năm nào.', 'warn'); return; }
    loadDriveYear(year);
  });
  const saveBtn = document.getElementById('driveSaveQuick');
  if (saveBtn) saveBtn.addEventListener('click', saveDriveData);
  const goto = document.getElementById('ticketLoadGoto');
  if (goto) goto.addEventListener('click', function () { setPage('ticket'); });
  refreshDriveYearOptions();
}
function homePageHtml() {
  const session = state.session || {};
  const name = session.displayName || session.email || '';
  const hour = new Date().getHours();
  const greeting = hour < 12 ? 'Chào buổi sáng' : hour < 18 ? 'Chào buổi chiều' : 'Chào buổi tối';
  const cards = [
    { icon: '📊', title: 'Báo cáo ticket', note: 'Thống kê phiếu, SLA, lỗi nghiệp vụ, thưởng', action: 'page', target: 'ticket' },
    { icon: '🗓', title: 'Lịch làm việc', note: 'Sắp lịch và xem lịch ca tháng', action: 'page', target: 'hr-schedule' },
    { icon: '🔁', title: 'Đổi ca', note: 'Đổi ca giữa 2 nhân viên', action: 'page', target: 'hr-swap' },
    { icon: '🌴', title: 'Xin nghỉ phép', note: 'Gửi và duyệt đơn nghỉ', action: 'page', target: 'hr-leave' },
    { icon: '👥', title: 'Nhân sự', note: 'Danh sách nhân viên, ca làm việc', action: 'page', target: 'hr-employees' },
    { icon: '⚙', title: 'Công cụ báo cáo', note: 'Điểm thưởng, hệ số, ngưỡng trễ', action: 'settings' }
  ];
  return '<div class="page-head"><div><span class="eyebrow">Tổng quan</span>' +
      '<h1>' + greeting + ', ' + esc(name) + ' 👋</h1>' +
      '<p class="muted small" style="margin:0">Chào mừng bạn đến với Team kỹ thuật online.</p></div></div>' +
    '<div class="kpi-grid">' +
      cards.map(function (card) {
        return '<button type="button" class="kpi-card" style="text-align:left;cursor:pointer;border:1px solid var(--line);background:#fff" data-nav-action="' + esc(card.action) + '"' + (card.target ? ' data-nav-target="' + esc(card.target) + '"' : '') + '>' +
          '<div class="kpi-top"><span class="kpi-icon">' + card.icon + '</span><span>' + esc(card.title) + '</span></div>' +
          '<div class="kpi-note" style="margin-top:6px">' + esc(card.note) + '</div></button>';
      }).join('') +
    '</div>';
}
function ticketPageHtml() {
  return '' +
    '<div class="page-head">' +
      '<div><span class="eyebrow">Báo cáo</span>' +
        '<h1>Tổng hợp ticket hỗ trợ kỹ thuật</h1>' +
        '<p class="muted small" style="margin:0">Chọn tháng/năm, loại phiếu rồi tải dữ liệu từ CC.</p></div>' +
      (isStaffView() ? '' : '<div class="page-head-actions">' +
        '<button type="button" class="btn btn-secondary" id="exportCsvBtn" disabled>⬇ Xuất CSV</button>' +
        '<button type="button" class="btn btn-secondary" id="exportJsonBtn" disabled>⬇ Xuất JSON</button>' +
        '<button type="button" class="btn btn-secondary" id="exportReportBtn">🖨 Xuất báo cáo</button>' +
      '</div>') +
    '</div>' +
    '<section class="filter-card">' +
      '<div class="filter-field"><label for="monthSelect">Tháng dữ liệu</label>' +
        '<select id="monthSelect" class="select">' + monthOptions(state.filters.month) + '</select></div>' +
      '<div class="filter-field"><label for="typeSelect">Loại phiếu</label>' +
        '<select id="typeSelect" class="select">' + typeOptionsHtml() + '</select></div>' +
      '<div class="filter-field"><label for="slaSelect">Thời gian xử lý</label>' +
        '<select id="slaSelect" class="select">' +
          '<option value="all"' + (state.filters.sla === 'all' ? ' selected' : '') + '>Tất cả</option>' +
          '<option value="late"' + (state.filters.sla === 'late' ? ' selected' : '') + '>Trễ &gt;' + esc(lateLabel()) + '</option>' +
          '<option value="ontime"' + (state.filters.sla === 'ontime' ? ' selected' : '') + '>Dưới 1h</option>' +
          '<option value="unknown"' + (state.filters.sla === 'unknown' ? ' selected' : '') + '>Chưa xác định</option>' +
        '</select></div>' +
    '</section>' +
    '<div id="reportBody"></div>';
}
function renderReport() {
  if (typeof isStaffView === 'function' && isStaffView() && state.page === 'ticket-load') {
    state.page = 'home';
    try { localStorage.setItem('ccPage_v2', state.page); } catch (e) {}
  }
  if (state.page === 'admin-ai' && typeof isAdminView === 'function' && !isAdminView()) {
    state.page = 'home';
    try { localStorage.setItem('ccPage_v2', state.page); } catch (e) {}
  }
  const session = state.session || {};
  document.body.classList.toggle('nav-collapsed', !NAV_OPEN);
  $('#app').innerHTML =
    '<div class="app-shell">' +
    '<aside class="side-nav' + (NAV_OPEN ? '' : ' collapsed') + '" id="sideNav">' + sideNavHtml(session) + '</aside>' +
    '<button type="button" class="nav-reopen" id="navReopen" title="Hiện bảng điều khiển">☰</button>' +
    '<div class="app-main">' +
    '<header class="topbar"><div class="topbar-inner">' +
      '<a class="brand" href="#"><span class="brand-mark">PV</span>' +
        '<span>Team kỹ thuật online<span class="brand-sub">Dashboard</span></span></a>' +
      '<div class="topbar-actions">' +
        '<span class="user-chip"><span class="avatar">' + esc(initials(session.displayName || session.email)) + '</span>' +
          '<span>' + esc(session.email || 'Khách') + '</span></span>' +
        '<button type="button" class="btn btn-ghost btn-sm" id="previewStaffBtn">' + (state.previewAsStaff ? '↩ Thoát xem nhân viên' : '👁 Xem như nhân viên') + '</button>' +
        '<span class="chip" id="presenceChip" style="display:none"></span>' +
        '<button type="button" class="btn btn-ghost btn-sm" id="logoutBtn">Đổi tài khoản</button>' +
      '</div>' +
    '</div></header>' +
    '<main class="report-main">' +
      (state.page === 'ticket' ? ticketPageHtml() : state.page === 'ticket-load' ? ticketLoadPageHtml() : state.page === 'ticket-data' ? ticketDataPageHtml() : state.page === 'admin-ai' ? (typeof aiAdminPageHtml === 'function' ? aiAdminPageHtml() : '') : state.page === 'home' ? homePageHtml() : hrPageHtml(state.page)) +
    '</main>' +
    '</div></div>';

  const logoutBtn = $('#logoutBtn');
  if (logoutBtn) logoutBtn.addEventListener('click', signOutGoogle);
    const previewBtn = $('#previewStaffBtn');
    if (previewBtn) previewBtn.addEventListener('click', function () { state.previewAsStaff = !state.previewAsStaff; renderReport(); });
  if (state.page === 'ticket') {
    $('#monthSelect').addEventListener('change', function (event) { state.filters.month = event.target.value; renderReportBody(); });
    $('#typeSelect').addEventListener('change', function (event) { state.filters.type = event.target.value; renderReportBody(); });
    $('#slaSelect').addEventListener('change', function (event) { state.filters.sla = event.target.value; renderReportBody(); });
    if (!isStaffView()) {
      const csvBtn = $('#exportCsvBtn');
      const jsonBtn = $('#exportJsonBtn');
      const reportBtn = $('#exportReportBtn');
      if (csvBtn) csvBtn.addEventListener('click', exportCsv);
      if (jsonBtn) jsonBtn.addEventListener('click', exportJson);
      if (reportBtn) reportBtn.addEventListener('click', openExportDialog);
    }
  }


  if (state.page === 'ticket') {
    renderReportBody();
    updateActionButtons();
    refreshDriveYearOptions();
  } else if (state.page === 'ticket-load') {
    ticketLoadPageBind();
  } else if (state.page === 'ticket-data') {
    ticketDataPageBind();
  } else if (state.page === 'admin-ai') {
    if (typeof aiAdminPageBind === 'function') aiAdminPageBind();
  } else {
    hrPageBind(state.page);
  }
  if (typeof renderAiAssistant === 'function') renderAiAssistant();
}

function updateActionButtons() {
  const hasData = !!state.data;
  ['#exportCsvBtn', '#exportJsonBtn'].forEach(function (selector) {
    const button = $(selector);
    if (button) button.disabled = !hasData;
  });
}

function buildReportModel() {
  const tickets = filteredTickets();
  const activeTickets = tickets.filter(function (ticket) { return !EXCLUSIONS[ticket.code]; });
  const metrics = computeMetrics(activeTickets);
  const monthFilter = state.filters.month || 'all';
  const isMonthView = /^[0-9]{4}-[0-9]{2}$/.test(monthFilter);
  const byDay = isMonthView ? ticketsByDay(activeTickets, daysInMonth(monthFilter)) : ticketsByMonth(activeTickets);
  const statusCounts = {};
  activeTickets.forEach(function (ticket) { statusCounts[ticket.status] = (statusCounts[ticket.status] || 0) + 1; });
  const byStatus = Object.keys(STATUS_META).map(function (key) {
    return { id: key, label: STATUS_META[key].label, color: STATUS_META[key].color, value: statusCounts[key] || 0 };
  });
  const analysis = computeAutoAnalysis(tickets);
  const seriesTwo = [{ name: 'Phiếu', color: '#2563eb' }, { name: 'Trễ >' + lateLabel(), color: '#dc2626' }];
  const catGroups = analysis.catCount.map(function (entry, i) {
    return { label: i < CC_CATEGORIES.length ? CC_CATEGORIES[i] : CAT_OTHER, values: [entry.total, entry.late] };
  }).filter(function (group) { return group.values[0] > 0; }).sort(function (a, b) { return b.values[0] - a.values[0]; });
  const closeGroups = closeStatusGroups(activeTickets);
  const sourceStats = computeSourceStats(activeTickets);
  ensureCmp();
  const trendMap = {};
  activeTickets.forEach(function (ticket) {
    const key = String(ticket.resolvedAt || ticket.createdAt || '').slice(0, 7);
    if (!/^[0-9]{4}-[0-9]{2}$/.test(key)) return;
    if (!trendMap[key]) trendMap[key] = { total: 0, late: 0 };
    trendMap[key].total++;
    if (isLateMinutes(minutesOf(ticket))) trendMap[key].late++;
  });
  const comboGroups = Object.keys(trendMap).sort().map(function (key) {
    return { label: monthLabel(key), count: trendMap[key].total, rate: Math.round(trendMap[key].late / Math.max(1, trendMap[key].total) * 1000) / 10 };
  });
  const catSegments = analysis.catCount.map(function (entry, i) {
    return { label: i < CC_CATEGORIES.length ? CC_CATEGORIES[i] : CAT_OTHER, value: entry.total, color: TYPE_COLORS[i % TYPE_COLORS.length] };
  }).filter(function (segment) { return segment.value > 0; });
  const lateTickets = lateTicketsOf_(activeTickets);
  return {
    tickets: tickets, activeTickets: activeTickets, metrics: metrics, monthFilter: monthFilter,
    isMonthView: isMonthView, byDay: byDay, byStatus: byStatus, analysis: analysis,
    seriesTwo: seriesTwo, catGroups: catGroups, closeGroups: closeGroups, sourceStats: sourceStats,
    comboGroups: comboGroups, catSegments: catSegments, lateTickets: lateTickets
  };
}
function getReportModel() {
  const key = reportModelKey_();
  if (REPORT_MODEL_CACHE.has(key)) {
    const hit = REPORT_MODEL_CACHE.get(key);
    REPORT_MODEL_CACHE.delete(key);
    REPORT_MODEL_CACHE.set(key, hit);
    LAST_ANALYSIS = hit.analysis;
    LAST_REPORT_MODEL = hit;
    return hit;
  }
  const model = buildReportModel();
  REPORT_MODEL_CACHE.set(key, model);
  while (REPORT_MODEL_CACHE.size > REPORT_MODEL_CACHE_MAX) REPORT_MODEL_CACHE.delete(REPORT_MODEL_CACHE.keys().next().value);
  LAST_ANALYSIS = model.analysis;
  LAST_REPORT_MODEL = model;
  return model;
}
function bindReportActions_(root) {
  if (!root) return;
  root.querySelectorAll('[data-exclude-key]').forEach(function (btn) {
    btn.addEventListener('click', function () { openExcludeDialog(btn.getAttribute('data-exclude-key')); });
  });
  root.querySelectorAll('[data-unexclude-key]').forEach(function (btn) {
    btn.addEventListener('click', function () {
      const next = JSON.parse(JSON.stringify(EXCLUSIONS));
      delete next[btn.getAttribute('data-unexclude-key')];
      saveExclusions(next);
      renderReportBody();
    });
  });
  root.querySelectorAll('[data-override-key]').forEach(function (btn) {
    btn.addEventListener('click', function () { openOverrideDialog(btn.getAttribute('data-override-key')); });
  });
  root.querySelectorAll('[data-unoverride-key]').forEach(function (btn) {
    btn.addEventListener('click', function () {
      const next = JSON.parse(JSON.stringify(OVERRIDES));
      delete next[btn.getAttribute('data-unoverride-key')];
      saveOverrides(next);
      renderReportBody();
    });
  });
  root.querySelectorAll('[data-explain-key]').forEach(function (btn) {
    btn.addEventListener('click', function () { openExplainDialog(btn.getAttribute('data-explain-key')); });
  });
  root.querySelectorAll('[data-conduct-key]').forEach(function (btn) {
    btn.addEventListener('click', function () { openConductDialog(btn.getAttribute('data-conduct-key')); });
  });
}
function detailSlotHtml_(key, model) {
  if (!model) return '';
  if (key === 'sla') return slaTableHtml(model.analysis);
  if (key === 'sources') return sourceStatsTableHtml(model.sourceStats);
  if (key === 'errors') return errorsTableHtml(model.analysis.errors);
  if (key === 'excluded') return excludedTableHtml(model.analysis.excludedList);
  if (key === 'overrides') return overrideTableHtml(model.analysis.overrideList);
  if (key === 'bonus') return bonusTableHtml(model.analysis);
  if (key === 'late') return lateTableHtml_(model.lateTickets);
  if (key === 'lateWeek') return lateByWeekHtml(model.activeTickets);
  return '';
}
function refreshReportSlot(key) {
  const slot = document.querySelector('[data-report-slot="' + key + '"]');
  if (!slot) return false;
  const model = LAST_REPORT_MODEL || getReportModel();
  const html = detailSlotHtml_(key, model);
  if (!html) return false;
  slot.innerHTML = html;
  bindReportActions_(slot);
  return true;
}
function toggleReportDetail(key) {
  if (!key) return;
  DETAIL_STATE[key] = !DETAIL_STATE[key];
  if (!refreshReportSlot(key)) renderReportBody();
}
function changeReportPage(key, delta) {
  if (!key) return;
  PAGE_STATE[key] = Math.max(1, (PAGE_STATE[key] || 1) + delta);
  if (!refreshReportSlot(key)) renderReportBody();
}

function renderReportBody() {
  const body = $('#reportBody');
  if (!body) return;
  if (state.loading) {
    LAST_REPORT_MODEL = null;
    body.innerHTML = '<div class="panel empty-state"><span class="spinner"></span><h3>Đang đọc dữ liệu…</h3>' +
      '<p class="small muted" style="margin:0">File lớn có thể mất vài giây, vui lòng chờ.</p></div>';
    return;
  }
  if (!state.data) {
    LAST_REPORT_MODEL = null;
    body.innerHTML = '<div class="panel empty-state"><span class="empty-icon">📊</span>' +
      '<h3>Chưa có dữ liệu</h3>' +
      '<p>Chọn <strong>Dữ liệu năm (Drive) → Tải năm</strong>, hoặc <strong>Tải dữ liệu từ CC</strong> để nhập file Excel/CSV/JSON.</p>' +
      '<p class="small">Lấy nhanh từ CC: bấm <strong>⚡ Lấy nhanh từ CC</strong> để lấy bookmarklet.</p></div>';
    return;
  }

  const model = getReportModel();
  const tickets = model.tickets;
  const activeTickets = model.activeTickets;
  const metrics = model.metrics;
  const monthFilter = model.monthFilter;
  const isMonthView = model.isMonthView;
  const byDay = model.byDay;
  const byStatus = model.byStatus;
  const analysis = model.analysis;
  const seriesTwo = model.seriesTwo;
  const catGroups = model.catGroups;
  const closeGroups = model.closeGroups;
  const sourceStats = model.sourceStats;
  const comboGroups = model.comboGroups;
  const catSegments = model.catSegments;

  body.innerHTML =
    '<div class="kpi-grid">' +
      kpiCard('Tổng phiếu', metrics.total.toLocaleString('vi-VN'), 'trong kỳ ' + filterLabel(monthFilter), '📄', 'blue') +
      kpiCard('Đã xử lý', metrics.resolved.toLocaleString('vi-VN'), 'phiếu đã đóng', '✅', 'green') +
      kpiCard('Trễ >' + lateLabel(), analysis.counted.late.toLocaleString('vi-VN'), fmtPctText(analysis.counted.late, analysis.counted.total) + ' tổng phiếu', '⏰', 'amber') +
      kpiCard('TG xử lý TB', metrics.avgHours ? fmtMinutesShort(Math.round(metrics.avgHours * 60)) : '—', 'phiếu đã xử lý', '⏱', 'violet') +
      kpiCard('Không xác định', analysis.counted.unknown.toLocaleString('vi-VN'), 'thiếu mốc nhận/xử lý', '❓', 'red') +
    '</div>' +
    '<div class="charts-grid">' +
      '<div class="chart-card">' +
        '<div class="chart-head"><h3>' + (isMonthView ? 'Phiếu theo ngày' : 'Phiếu theo tháng') + '</h3><span class="chip">' + esc(filterLabel(monthFilter)) + '</span></div>' +
        barChartSvg(byDay) +
      '</div>' +
      '<div class="chart-card">' +
        '<div class="chart-head"><h3>Theo trạng thái</h3></div>' +
        '<div class="donut-wrap">' + donutChartSvg(byStatus) + statusLegendHtml(byStatus) + '</div>' +
      '</div>' +
      '<div class="chart-card">' +
        '<div class="chart-head"><h3>Phiếu theo tháng &amp; % trễ</h3><span class="chip">cột: phiếu · đường: % trễ</span></div>' +
        comboChartSvg(comboGroups) +
      '</div>' +
      '<div class="chart-card">' +
        '<div class="chart-head"><h3>Tỷ trọng ngành hàng</h3></div>' +
        '<div class="donut-wrap">' + donutChartSvg(catSegments) + statusLegendHtml(catSegments) + '</div>' +
      '</div>' +
      '<div class="chart-card">' +
        '<div class="chart-head"><h3>Ngành hàng</h3><span class="chip">' + tickets.length + ' phiếu</span></div>' +
        columnChartSvg(catGroups, seriesTwo) +
      '</div>' +
      '<div class="chart-card">' +
        '<div class="chart-head"><h3>SLA thời gian xử lý</h3><span class="chip">≤ 45 phút: ' + fmtPctText(analysis.sla[0] + analysis.sla[1] + analysis.sla[2], analysis.sla.reduce(function (sum, value) { return sum + value; }, 0)) + '</span></div>' +
        columnChartSvg(SLA_LABELS.map(function (label, i) { return { label: label, values: [analysis.sla[i]] }; }), [{ name: 'Số phiếu', color: '#2563eb' }]) +
        '<div data-report-slot="sla">' + slaTableHtml(analysis) + '</div>' +
      '</div>' +
    '</div>' +
    '<div class="panel">' +
      '<div class="panel-head"><h3>Kết quả đóng phiếu theo từ khóa</h3><span class="chip">' + activeTickets.length + ' phiếu</span></div>' +
      columnChartSvg(closeGroups, seriesTwo) +
    '</div>' +
    '<div class="panel">' +
      '<div class="panel-head"><h3>Nguồn nhận phiếu (SeaTalk)</h3><span class="chip">theo nội dung phản ánh</span></div>' +
      columnChartSvg(sourceStats.groups.filter(function (group) { return group.total > 0; }).map(function (group) { return { label: group.name, values: [group.total] }; }), [{ name: 'Phiếu', color: '#0ea5e9' }]) +
      '<div data-report-slot="sources">' + sourceStatsTableHtml(sourceStats) + '</div>' +
    '</div>' +
    '<div class="panel">' +
      '<div class="panel-head"><h3>Tính thưởng &amp; xếp hạng</h3><span class="chip">Quỹ ' + fmtMoney(analysis.pool) + '</span></div>' +
      '<p class="small muted" style="margin:0 0 8px">Rule: ' + esc(String(SETTINGS.pointsPerTicket)) + ' điểm/phiếu (phiếu chuyển ' + esc(String(SETTINGS.pointsTransferred)) + ' điểm); trừ điểm theo bảng vi phạm (chỉnh ở ⚙ Công cụ báo cáo; rê chuột vào Điểm trừ để xem chi tiết); xếp hạng A/B/C theo điểm xét cao nhất/thấp nhất; hệ số A ×' + esc(String(SETTINGS.factorA)) + ' · B ×' + esc(String(SETTINGS.factorB)) + ' · C ×' + esc(String(SETTINGS.factorC)) + '; quỹ = tổng phiếu × ' + esc(Number(SETTINGS.poolPerTicket).toLocaleString('vi-VN')) + 'đ.</p>' +
      '<div data-report-slot="bonus">' + bonusTableHtml(analysis) + '</div>' +
      (analysis.bonusRows.length >= 3 ? '<h4 style="margin:12px 0 0">Radar điểm thưởng</h4>' + radarChartSvg(analysis.bonusRows.slice(0, 8).map(function (row) { return { label: row.name, value: Math.max(0, Math.round(row.diemThuong)) }; })) : '') +
      (analysis.managerRows.length ? '<p class="small muted" style="margin:8px 0 0">Quản lý (chỉ thống kê phiếu, không tính thưởng): ' + analysis.managerRows.map(function (row) { return esc(row.name) + ' - ' + row.tickets + ' phiếu'; }).join(' · ') + '</p>' : '') +
    '</div>' +
    '<div class="panel">' +
      '<div class="panel-head"><h3>Lỗi nghiệp vụ (sai / thiếu keyword)</h3><span class="chip">' + analysis.errors.length + ' lỗi</span></div>' +
      '<div data-report-slot="errors">' + errorsTableHtml(analysis.errors) + '</div>' +
    '</div>' +
    (analysis.excludedList.length ? '<div class="panel">' +
      '<div class="panel-head"><h3>Phiếu đã loại trừ</h3><span class="chip chip-warn">' + analysis.excludedList.length + ' phiếu không tính</span></div>' +
      '<div data-report-slot="excluded">' + excludedTableHtml(analysis.excludedList) + '</div>' +
    '</div>' : '') +
    (analysis.overrideList.length ? '<div class="panel">' +
      '<div class="panel-head"><h3>Phiếu đã đối chiếu nội dung xử lý</h3><span class="chip">' + analysis.overrideList.length + ' phiếu</span></div>' +
      '<div data-report-slot="overrides">' + overrideTableHtml(analysis.overrideList) + '</div>' +
    '</div>' : '') +
    latePanelHtml(model.lateTickets) +
    '<div class="panel">' +
      '<div class="panel-head"><h3>Phiếu trễ theo tuần</h3><span class="chip">Tuần bắt đầu thứ 2</span></div>' +
      '<div data-report-slot="lateWeek">' + lateByWeekHtml(activeTickets) + '</div>' +
    '</div>' +
    '<div class="panel">' +
      '<div class="panel-head"><h3>So sánh 2 tháng</h3></div>' +
      '<div style="display:flex;gap:8px;align-items:center;margin-bottom:10px;flex-wrap:wrap">' +
        '<select id="cmpA" class="select" style="min-width:160px">' + cmpMonthOptions(state.cmp.a) + '</select>' +
        '<span class="small">so với</span>' +
        '<select id="cmpB" class="select" style="min-width:160px">' + cmpMonthOptions(state.cmp.b) + '</select>' +
      '</div>' +
      compareChartsHtml() +
    '</div>';

  const cmpA = $('#cmpA');
  if (cmpA) cmpA.addEventListener('change', function (event) { state.cmp.a = event.target.value; renderReportBody(); });
  const cmpB = $('#cmpB');
  if (cmpB) cmpB.addEventListener('change', function (event) { state.cmp.b = event.target.value; renderReportBody(); });
  const explainToggle = $('#explainToggle');
  if (explainToggle) explainToggle.addEventListener('change', function () {
    saveExplainEnabled(explainToggle.checked);
    if (!refreshReportSlot('late')) renderReportBody();
  });
  bindReportActions_(body);
}

function kpiCard(label, value, note, icon, tone) {
  return '<div class="kpi-card kpi-' + tone + '">' +
    '<div class="kpi-top"><span class="kpi-icon">' + icon + '</span><span>' + esc(label) + '</span></div>' +
    '<div class="kpi-value">' + esc(value) + '</div>' +
    '<div class="kpi-note">' + esc(note) + '</div>' +
  '</div>';
}

function computeMetrics(tickets) {
  const resolved = tickets.filter(function (ticket) { return ticket.status === 'resolved'; });
  const processing = tickets.filter(function (ticket) { return ticket.status === 'processing' || ticket.status === 'pending'; });
  const durations = resolved.map(function (ticket) { return Number(ticket.durationHours); }).filter(function (value) { return !isNaN(value); });
  const avgHours = durations.length ? durations.reduce(function (a, b) { return a + b; }, 0) / durations.length : 0;
  return { total: tickets.length, resolved: resolved.length, processing: processing.length, avgHours: Math.round(avgHours * 10) / 10 };
}

function daysInMonth(month) {
  const parts = String(month).split('-').map(Number);
  return new Date(parts[0], parts[1], 0).getDate();
}
function ticketsByDay(tickets, days) {
  const counts = new Array(days).fill(0);
  tickets.forEach(function (ticket) {
    const date = new Date(ticket.resolvedAt || ticket.createdAt);
    if (isNaN(date.getTime())) return;
    const day = date.getDate();
    if (day >= 1 && day <= days) counts[day - 1]++;
  });
  return counts.map(function (count, index) { return { label: String(index + 1), count: count }; });
}
function ticketsByMonth(tickets) {
  const counts = {};
  tickets.forEach(function (ticket) {
    const key = String(ticket.resolvedAt || ticket.createdAt || '').slice(0, 7);
    if (!/^[0-9]{4}-[0-9]{2}$/.test(key)) return;
    counts[key] = (counts[key] || 0) + 1;
  });
  return Object.keys(counts).sort().map(function (key) { return { label: monthLabel(key), count: counts[key] }; });
}

function closeStatusGroups(tickets) {
  const counts = {};
  tickets.forEach(function (ticket) {
    const label = closeStatusOf(ticket);
    if (!counts[label]) counts[label] = { total: 0, late: 0 };
    counts[label].total++;
    if (isLateMinutes(minutesOf(ticket))) counts[label].late++;
  });
  return Object.keys(counts).map(function (label) {
    return { label: label, values: [counts[label].total, counts[label].late] };
  }).sort(function (a, b) { return b.values[0] - a.values[0]; });
}

// =====================================================================
// Các bảng chi tiết
// =====================================================================
function slaTableHtml(analysis) {
  const total = analysis.sla.reduce(function (sum, value) { return sum + value; }, 0);
  const rows = SLA_LABELS.map(function (label, i) {
    return '<tr><td>' + esc(label) + '</td><td>' + analysis.sla[i].toLocaleString('vi-VN') + '</td><td>' + fmtPctText(analysis.sla[i], total) + '</td></tr>';
  }).join('');
  return detailToggleHtml('sla', '(bảng số)') +
    (detailOpen('sla') ? '<div class="table-scroll"><table class="data-table compact-table"><thead><tr><th>Khung thời gian</th><th>Số phiếu</th><th>Tỷ lệ</th></tr></thead><tbody>' + rows + '</tbody></table></div>' : '');
}

function sourceStatsTableHtml(stats) {
  const total = stats.groups.reduce(function (sum, group) { return sum + group.total; }, 0);
  if (!total) return '<p class="muted small" style="margin:0">Chưa có phiếu nào.</p>';
  return detailToggleHtml('sources', '(bảng số)') + (detailOpen('sources') ?
    '<div class="table-scroll"><table class="data-table compact-table"><thead><tr><th>Nguồn nhận</th><th>Số phiếu</th><th>Tỷ lệ</th></tr></thead><tbody>' +
    stats.groups.filter(function (group) { return group.total > 0; }).map(function (group) {
      return '<tr><td><strong>' + esc(group.name) + '</strong></td><td><strong>' + group.total.toLocaleString('vi-VN') + '</strong></td><td><strong>' + fmtPctText(group.total, total) + '</strong></td></tr>';
    }).join('') +
    '<tr style="border-top:2px solid #94a3b8"><td><strong>Tổng cộng</strong></td><td><strong>' + total.toLocaleString('vi-VN') + '</strong></td><td><strong>100%</strong></td></tr>' +
    '</tbody></table></div>' : '');
}

function errorsTableHtml(errors) {
  if (!errors.length) return '<p class="muted small" style="margin:0">Không có lỗi keyword.</p>';
  const info = pagedSlice('errors', errors);
  return detailToggleHtml('errors') + (detailOpen('errors') ?
    '<div class="table-scroll"><table class="data-table"><thead><tr><th>Mã phiếu</th><th>Phía</th><th>Người</th><th>Lý do</th><th>Nội dung gốc (bị lỗi)</th><th>Thao tác</th></tr></thead><tbody>' +
    info.rows.map(function (error) {
      return '<tr><td class="ticket-code">' + esc(error.code) + '</td><td>' + esc(error.side) + '</td><td>' + esc(error.person) + '</td><td>' + esc(error.reason) + '</td>' +
        '<td class="ticket-type" title="' + esc(error.raw) + '"><span class="muted small">' + esc(error.field) + ': </span>' + esc(error.raw || '—') + '</td>' +
        '<td style="min-width:110px"><button type="button" class="btn btn-ghost btn-sm" data-exclude-key="' + esc(error.code) + '">Loại trừ</button>' +
        '<button type="button" class="btn btn-ghost btn-sm" data-override-key="' + esc(error.code) + '">Đối chiếu</button></td></tr>';
    }).join('') + '</tbody></table></div>' + pagerHtml('errors', info) : '');
}

function excludedTableHtml(list) {
  const info = pagedSlice('excluded', list);
  return detailToggleHtml('excluded') + (detailOpen('excluded') ?
    '<div class="table-scroll"><table class="data-table"><thead><tr><th>Mã phiếu</th><th>Nhân viên</th><th>Lý do loại trừ</th><th>Thao tác</th></tr></thead><tbody>' +
    info.rows.map(function (item) {
      return '<tr><td class="ticket-code">' + esc(item.code) + '</td><td>' + esc(item.person) + '</td><td>' + esc(item.reason || '') + '</td>' +
        '<td><button type="button" class="btn btn-ghost btn-sm" data-unexclude-key="' + esc(item.code) + '">Bỏ loại trừ</button></td></tr>';
    }).join('') + '</tbody></table></div>' + pagerHtml('excluded', info) : '');
}

function overrideTableHtml(list) {
  const info = pagedSlice('overrides', list);
  return detailToggleHtml('overrides') + (detailOpen('overrides') ?
    '<div class="table-scroll"><table class="data-table"><thead><tr><th>Mã phiếu</th><th>Ngành hàng</th><th>Ghi chú</th><th></th></tr></thead><tbody>' +
    info.rows.map(function (item) {
      return '<tr><td class="ticket-code">' + esc(item.code) + '</td><td>' + esc(item.category) + '</td><td class="ticket-type" title="' + esc(item.note) + '">' + esc(item.note || '') + '</td>' +
        '<td><button type="button" class="btn btn-ghost btn-sm" data-unoverride-key="' + esc(item.code) + '">Bỏ</button></td></tr>';
    }).join('') + '</tbody></table></div>' + pagerHtml('overrides', info) : '');
}

function bonusTableHtml(analysis) {
  if (!analysis.bonusRows.length) return '<p class="muted small" style="margin:0">Chưa có dữ liệu.</p>';
  const info = pagedSlice('bonus', analysis.bonusRows);
  return detailToggleHtml('bonus', '(bảng điểm)') + (detailOpen('bonus') ?
    '<div class="table-scroll"><table class="data-table"><thead><tr><th>Hạng</th><th>Nhân viên</th><th>Phiếu</th><th>Điểm gốc</th><th>Lỗi</th><th>Lỗi TP</th><th>Điểm trừ</th><th>Điểm xét</th><th>Hệ số</th><th>Điểm thưởng</th><th>Tiền thưởng</th></tr></thead><tbody>' +
    info.rows.map(function (row) {
      return '<tr><td><span class="chip ' + (row.rank === 'A' ? 'chip-ok' : row.rank === 'C' ? 'chip-danger' : 'chip-brand') + '">' + row.rank + '</span></td>' +
        '<td>' + esc(row.name) + '</td><td>' + row.tickets + '</td><td>' + row.base.toLocaleString('vi-VN') + '</td>' +
        '<td>' + row.errors + '</td><td>' + row.conductCount + '</td>' +
        '<td title="' + esc(row.detail) + '" style="cursor:help"><strong>' + row.tru.toLocaleString('vi-VN') + '</strong>' +
        ' <button type="button" class="btn btn-ghost btn-sm" data-conduct-key="' + esc(row.name) + '" title="Thêm lỗi tác phong">＋</button></td>' +
        '<td><strong>' + row.xet.toLocaleString('vi-VN') + '</strong></td><td>×' + String(row.he).replace('.', ',') + '</td>' +
        '<td>' + Math.round(row.diemThuong).toLocaleString('vi-VN') + '</td><td><strong>' + fmtMoney(row.tien) + '</strong></td></tr>';
    }).join('') + '</tbody></table></div>' + pagerHtml('bonus', info) : '');
}

// Thống kê phiếu trễ theo tuần (tuần bắt đầu thứ 2).
function lateByWeekHtml(tickets) {
  const late = tickets.filter(function (ticket) { return isLateMinutes(minutesOf(ticket)); });
  const weeks = {};
  late.forEach(function (ticket) {
    const raw = String(ticket.resolvedAt || ticket.createdAt || '');
    const date = new Date(raw);
    if (isNaN(date.getTime())) return;
    const monday = new Date(date.getTime());
    monday.setDate(monday.getDate() - ((monday.getDay() + 6) % 7));
    const key = monday.getFullYear() + '-' + ('0' + (monday.getMonth() + 1)).slice(-2) + '-' + ('0' + monday.getDate()).slice(-2);
    if (!weeks[key]) weeks[key] = { count: 0, minutesSum: 0, minutesCnt: 0 };
    weeks[key].count++;
    const minutes = minutesOf(ticket);
    if (minutes > 0) { weeks[key].minutesSum += minutes; weeks[key].minutesCnt++; }
  });
  const list = Object.keys(weeks).sort().reverse().map(function (key) {
    const monday = new Date(key + 'T00:00:00');
    const sunday = new Date(monday.getTime());
    sunday.setDate(sunday.getDate() + 6);
    return {
      week: key,
      range: ('0' + monday.getDate()).slice(-2) + '/' + ('0' + (monday.getMonth() + 1)).slice(-2) + ' - ' + ('0' + sunday.getDate()).slice(-2) + '/' + ('0' + (sunday.getMonth() + 1)).slice(-2),
      count: weeks[key].count,
      avg: weeks[key].minutesCnt ? Math.round(weeks[key].minutesSum / weeks[key].minutesCnt) : 0
    };
  });
  const info = pagedSlice('lateWeek', list);
  return detailToggleHtml('lateWeek', '(bảng tuần)') + (detailOpen('lateWeek') ?
    '<div class="table-scroll"><table class="data-table compact-table"><thead><tr><th>Tuần</th><th>Khoảng ngày</th><th>Số phiếu trễ</th><th>TB xử lý</th></tr></thead><tbody>' +
    (info.rows.map(function (row) {
      return '<tr><td><strong>' + esc(row.week) + '</strong></td><td>' + esc(row.range) + '</td>' +
        '<td><strong style="color:#dc2626">' + row.count + '</strong></td><td>' + (row.avg ? esc(fmtMinutesShort(row.avg)) : '—') + '</td></tr>';
    }).join('') || '<tr><td colspan="4" class="muted">Chưa có phiếu trễ.</td></tr>') +
    '</tbody></table></div>' + pagerHtml('lateWeek', info) : '');
}
function lateTicketsOf_(tickets) {
  return tickets.filter(function (ticket) { return isLateMinutes(minutesOf(ticket)); })
    .sort(function (a, b) { return minutesOf(b) - minutesOf(a); });
}
function lateTableHtml_(late) {
  const showExplain = EXPLAIN_ENABLED || late.some(function (ticket) { return LATE_REASONS[ticket.code]; });
  if (!late.length) return '<p class="muted small" style="margin:0">Không có phiếu trễ.</p>';
  const info = pagedSlice('late', late);
  return detailToggleHtml('late') + (detailOpen('late') ?
    '<div class="table-scroll"><table class="data-table"><thead><tr><th>Mã phiếu</th><th>Nhân viên</th><th>Ngày xử lý</th><th>Thời gian xử lý</th><th>Ngành hàng</th><th>Nội dung phản ánh</th><th>Nội dung xử lý</th>' +
    (showExplain ? '<th style="min-width:170px">Giải trình</th>' : '') + '</tr></thead><tbody>' +
    info.rows.map(function (ticket) {
      const reason = LATE_REASONS[ticket.code];
      return '<tr><td class="ticket-code">' + esc(ticket.code) + '</td><td>' + esc(canonicalPersonName(ticket.assignee) || '-') + '</td>' +
        '<td class="nowrap">' + fmtDateTime(ticket.resolvedAt || ticket.createdAt) + '</td>' +
        '<td class="nowrap"><strong style="color:#dc2626">' + fmtMinutesShort(minutesOf(ticket)) + '</strong></td>' +
        '<td>' + esc(categoryOfTicket(ticket).label) + '</td>' +
        '<td class="ticket-type" title="' + esc(effectiveSubject_(ticket)) + '">' + esc(effectiveSubject_(ticket) || '—') + '</td>' +
        '<td class="ticket-type" title="' + esc(effectiveSolution_(ticket)) + '">' + esc(effectiveSolution_(ticket) || '—') + '</td>' +
        (showExplain ? '<td>' +
          (reason ? '<div class="small" style="color:#166534;margin-bottom:4px">' + esc(reason.reason) + '</div>' : '') +
          '<button type="button" class="btn btn-ghost btn-sm" data-explain-key="' + esc(ticket.code) + '">' + (reason ? 'Sửa' : 'Giải trình') + '</button>' +
        '</td>' : '') +
      '</tr>';
    }).join('') + '</tbody></table></div>' + pagerHtml('late', info) : '');
}
function latePanelHtml(late) {
  return '<div class="panel">' +
    '<div class="panel-head"><h3>Phiếu trễ &gt;' + esc(lateLabel()) + '</h3><span class="chip">' + late.length + ' phiếu</span>' +
    '<label class="small" style="margin-left:auto;display:flex;align-items:center;gap:6px;cursor:pointer"><input type="checkbox" id="explainToggle"' + (EXPLAIN_ENABLED ? ' checked' : '') + '> Bật giải trình</label></div>' +
    '<div data-report-slot="late">' + lateTableHtml_(late) + '</div>' +
  '</div>';
}

// =====================================================================
// So sánh 2 tháng
// =====================================================================
function cmpMonthOptions(selected) {
  return dataMonths().map(function (month) {
    return '<option value="' + esc(month) + '"' + (month === selected ? ' selected' : '') + '>' + esc(monthLabel(month)) + '</option>';
  }).join('');
}
function ensureCmp() {
  const months = dataMonths();
  if (!state.cmp) state.cmp = { a: '', b: '' };
  if (months.indexOf(state.cmp.a) < 0) state.cmp.a = months[0] || '';
  if (months.indexOf(state.cmp.b) < 0) state.cmp.b = months[1] || months[0] || '';
  if (months.length > 1 && state.cmp.a === state.cmp.b) { state.cmp.a = months[0]; state.cmp.b = months[1]; }
}
let LAST_ANALYSIS = null;
let LAST_REPORT_MODEL = null;
let REPORT_DATA_REV = 1;
let REPORT_DATA_TAG = '';
function reportDataKey() {
  const data = state.data;
  if (!data || !Array.isArray(data.tickets)) return 'nodata';
  if (!data.__reportTag) {
    try {
      Object.defineProperty(data, '__reportTag', { value: REPORT_DATA_REV + ':' + String(data.loadedAt || '') + ':' + String(data.source || '') + ':' + data.tickets.length, enumerable: false, configurable: true });
      REPORT_DATA_REV++;
    } catch (e) {
      return String(data.loadedAt || '') + ':' + String(data.source || '') + ':' + data.tickets.length;
    }
  }
  return data.__reportTag;
}
function reportModelKey_() {
  const filters = state.filters || {};
  return [reportDataKey(), REPORT_CONFIG_REV, filters.month || 'all', filters.type || 'all', filters.sla || 'all'].join('|');
}
const REPORT_MODEL_CACHE = new Map();
const REPORT_MODEL_CACHE_MAX = 4;
const COMPARE_CACHE = { key: '', html: '' };
const COMPARE_MONTH_CACHE = new Map();
function compareMonthData_(month) {
  const key = reportDataKey() + '|' + REPORT_CONFIG_REV + '|' + month;
  if (COMPARE_MONTH_CACHE.has(key)) {
    const hit = COMPARE_MONTH_CACHE.get(key);
    COMPARE_MONTH_CACHE.delete(key);
    COMPARE_MONTH_CACHE.set(key, hit);
    return hit;
  }
  const list = (state.data && state.data.tickets) || [];
  let total = 0, late = 0, under = 0, unknown = 0, minSum = 0, minCnt = 0;
  const cats = {};
  for (let i = 0; i < list.length; i++) {
    const ticket = list[i];
    const ticketMonth = String(ticket.resolvedAt || ticket.createdAt || '').slice(0, 7);
    if (ticketMonth !== month) continue;
    if (EXCLUSIONS[ticket.code]) continue;
    total++;
    const minutes = minutesOf(ticket);
    if (minutes < 0) unknown++;
    else {
      minSum += minutes;
      minCnt++;
      if (isLateMinutes(minutes)) late++; else under++;
    }
    const label = categoryOfTicket(ticket).label;
    cats[label] = (cats[label] || 0) + 1;
  }
  const result = {
    stats: { total: total, late: late, under: under, unknown: unknown, avg: minCnt ? Math.round(minSum / minCnt) : 0 },
    cats: cats
  };
  COMPARE_MONTH_CACHE.set(key, result);
  while (COMPARE_MONTH_CACHE.size > 24) COMPARE_MONTH_CACHE.delete(COMPARE_MONTH_CACHE.keys().next().value);
  return result;
}
function compareStats(month) {
  return compareMonthData_(month).stats;
}
function compareChartsHtml() {
  const a = state.cmp.a, b = state.cmp.b;
  if (!a || !b) return '<p class="muted small" style="margin:0">Cần dữ liệu để so sánh.</p>';
  const cacheKey = reportDataKey() + '|' + REPORT_CONFIG_REV + '|' + a + '|' + b;
  if (COMPARE_CACHE.key === cacheKey) return COMPARE_CACHE.html;
  const dataA = compareMonthData_(a);
  const dataB = compareMonthData_(b);
  const A = dataA.stats;
  const B = dataB.stats;
  const series = [{ name: monthLabel(a), color: '#2563eb' }, { name: monthLabel(b), color: '#f59e0b' }];
  const metricGroups = [
    { label: 'Tổng phiếu', values: [A.total, B.total] },
    { label: 'Dưới ' + lateLabel(), values: [A.under, B.under] },
    { label: 'Trễ >' + lateLabel(), values: [A.late, B.late] },
    { label: 'Không xác định', values: [A.unknown, B.unknown] },
    { label: 'TB phút', values: [A.avg, B.avg] }
  ];
  const catA = dataA.cats, catB = dataB.cats;
  const catGroups = Object.keys(Object.assign({}, catA, catB))
    .map(function (name) { return { label: name, values: [catA[name] || 0, catB[name] || 0] }; })
    .filter(function (group) { return group.values[0] + group.values[1] > 0; })
    .sort(function (x, y) { return (y.values[0] + y.values[1]) - (x.values[0] + x.values[1]); });
  const summary = monthLabel(a) + ': ' + A.total.toLocaleString('vi-VN') + ' phiếu · TB ' + fmtMinutesShort(A.avg) + ' · trễ ' + A.late +
    '  —  ' + monthLabel(b) + ': ' + B.total.toLocaleString('vi-VN') + ' phiếu · TB ' + fmtMinutesShort(B.avg) + ' · trễ ' + B.late;
  const html = '<div class="charts-grid" style="margin-bottom:0">' +
    '<div><h4>Chỉ số chung</h4>' + columnChartSvg(metricGroups, series) + '<p class="small muted" style="margin:4px 0 0">' + esc(summary) + '</p></div>' +
    '<div><h4>Ngành hàng</h4>' + columnChartSvg(catGroups, series) + '</div>' +
  '</div>';
  COMPARE_CACHE.key = cacheKey;
  COMPARE_CACHE.html = html;
  return html;
}

// =====================================================================
// Nhập dữ liệu (Excel/CSV/JSON) + xuất CSV/JSON
// =====================================================================
function normalizeTicket(raw) {
  if (!raw || typeof raw !== 'object') return null;
  const status = STATUS_META[raw.status] ? raw.status : 'pending';
  return {
    code: String(raw.code || ''),
    type: String(raw.type || 'Khác'),
    status: status,
    assignee: String(raw.assignee || ''),
    creator: String(raw.creator || ''),
    createdAt: raw.createdAt || new Date().toISOString(),
    resolvedAt: raw.resolvedAt || '',
    durationHours: raw.durationHours === undefined ? null : Number(raw.durationHours),
    durationMinutes: raw.durationMinutes === undefined ? null : Number(raw.durationMinutes),
    overdue: !!raw.overdue,
    customer: String(raw.customer || ''),
    subject: String(raw.subject || ''),
    solution: String(raw.solution || ''),
    priority: String(raw.priority || ''),
    channel: String(raw.channel || ''),
    area: String(raw.area || ''),
    branch: String(raw.branch || ''),
    department: String(raw.department || ''),
    orderCode: String(raw.orderCode || ''),
    phone: String(raw.phone || ''),
    deadline: raw.deadline || ''
  };
}
function mergeTickets(existing, incoming) {
  const map = {};
  const noCode = [];
  (existing || []).forEach(function (ticket) { if (ticket.code) map[ticket.code] = ticket; else noCode.push(ticket); });
  let added = 0;
  (incoming || []).forEach(function (ticket) {
    if (!ticket.code) { noCode.push(ticket); added++; return; }
    if (!map[ticket.code]) added++;
    map[ticket.code] = ticket;
  });
  return { tickets: Object.keys(map).map(function (key) { return map[key]; }).concat(noCode), added: added };
}

async function importCcFile(event) {
  const input = event.target;
  if (!input.files || !input.files.length) return;
  const file = input.files[0];
  const name = String(file.name || '').toLowerCase();
  input.value = '';
  if (name.endsWith('.json')) { await importJsonData(file); return; }
  const previous = state.data ? state.data.tickets : [];
  state.loading = true;
  renderReportBody();
  updateActionButtons();
  try {
    const result = name.endsWith('.csv')
      ? buildTicketsFromRows(csvRowsToSheetObjects_(parseCsvText_(await file.text())))
      : await parseCcFileClient(file);
    const incoming = (result.tickets || []).map(normalizeTicket).filter(Boolean);
    const merged = mergeTickets(previous, incoming);
    state.data = { loadedAt: new Date().toISOString(), source: 'cc-export', tickets: merged.tickets };
    state.filters.month = latestMonthOfData();
    state.filters.type = 'all';
    const monthSelect = $('#monthSelect');
    if (monthSelect) monthSelect.innerHTML = monthOptions(state.filters.month);
    const typeSelect = $('#typeSelect');
    if (typeSelect) typeSelect.innerHTML = typeOptionsHtml();
    toast('Đã gộp ' + incoming.length + ' phiếu từ file CC (' + merged.added + ' phiếu mới) · tổng ' + merged.tickets.length + ' phiếu.', 'ok');
  } catch (err) {
    toast(err.message, 'error');
  } finally {
    state.loading = false;
    renderReportBody();
    updateActionButtons();
  }
}

async function importJsonData(file) {
  state.loading = true;
  renderReportBody();
  try {
    await new Promise(function (resolve) { setTimeout(resolve, 60); });
    const text = await file.text();
    const parsed = JSON.parse(text);
    const tickets = Array.isArray(parsed) ? parsed : parsed.tickets;
    if (!Array.isArray(tickets)) throw new Error('File JSON không có mảng tickets.');
    const incoming = tickets.map(normalizeTicket).filter(Boolean);
    const merged = mergeTickets(state.data ? state.data.tickets : [], incoming);
    state.data = { loadedAt: parsed.exportedAt || new Date().toISOString(), source: 'import', tickets: merged.tickets };
    if (parsed.keywordLists && parsed.keywordLists.open && parsed.keywordLists.close) saveKeywordLists(parsed.keywordLists);
    if (Array.isArray(parsed.employees)) saveEmployees(parsed.employees);
    if (parsed.exclusions && typeof parsed.exclusions === 'object') saveExclusions(parsed.exclusions);
    if (parsed.lateReasons && typeof parsed.lateReasons === 'object') saveLateReasons(parsed.lateReasons);
    if (parsed.explainEnabled !== undefined) saveExplainEnabled(!!parsed.explainEnabled);
    if (parsed.conduct && typeof parsed.conduct === 'object') saveConduct(parsed.conduct);
    if (parsed.overrides && typeof parsed.overrides === 'object') saveOverrides(parsed.overrides);
    if (parsed.settings && typeof parsed.settings === 'object') saveSettings(parsed.settings);
    if (Array.isArray(parsed.sourceGroups) && parsed.sourceGroups.length) saveSourceGroups(parsed.sourceGroups);
    state.filters.month = latestMonthOfData();
    state.filters.type = 'all';
    const monthSelect = $('#monthSelect');
    if (monthSelect) monthSelect.innerHTML = monthOptions(state.filters.month);
    const typeSelect = $('#typeSelect');
    if (typeSelect) typeSelect.innerHTML = typeOptionsHtml();
    toast('Đã gộp ' + incoming.length + ' phiếu từ JSON (' + merged.added + ' phiếu mới) · tổng ' + merged.tickets.length + ' phiếu.', 'ok');
  } catch (err) {
    toast('Không đọc được JSON: ' + err.message, 'error');
  } finally {
    state.loading = false;
    renderReportBody();
    updateActionButtons();
  }
}
async function importJsonFile(event) {
  const file = event.target.files && event.target.files[0];
  if (file) await importJsonData(file);
  event.target.value = '';
}

function csvCell(value) {
  return '"' + String(value === null || value === undefined ? '' : value).replace(/"/g, '""') + '"';
}
function exportCsv() {
  if (isStaffView()) return;
  const tickets = filteredTickets();
  const rows = [['Mã phiếu', 'Loại phiếu', 'Ngành hàng', 'Trạng thái', 'Nhân viên', 'Ngày tạo', 'Thời gian xử lý (h)']]
    .concat(tickets.map(function (ticket) {
      return [ticket.code, ticket.type, categoryOfTicket(ticket).label, (STATUS_META[ticket.status] || {}).label || ticket.status,
        ticket.assignee, fmtDateTime(ticket.createdAt), ticket.durationHours === null ? '' : ticket.durationHours];
    }));
  downloadTextFile('bao-cao-cc-' + stamp() + '.csv', 'text/csv;charset=utf-8',
    '\ufeff' + rows.map(function (row) { return row.map(csvCell).join(','); }).join('\r\n'));
  toast('Đã xuất CSV.', 'ok');
}
function exportJson() {
  if (isStaffView()) return;
  const payload = { month: state.filters.month, type: state.filters.type, exportedAt: new Date().toISOString(), tickets: filteredTickets() };
  downloadTextFile('bao-cao-cc-' + stamp() + '.json', 'application/json;charset=utf-8', JSON.stringify(payload, null, 2));
  toast('Đã xuất JSON.', 'ok');
}
function stamp() {
  const month = state.filters.month || 'all';
  return /^[0-9]{4}-[0-9]{2}$/.test(month) ? month : new Date().toISOString().slice(0, 10);
}

// =====================================================================
// Đọc Excel/CSV trên trình duyệt
// =====================================================================
async function unzipXlsx(bytes) {
  let eocd = -1;
  for (let p = bytes.length - 22; p >= Math.max(0, bytes.length - 66000); p--) {
    if (bytes[p] === 0x50 && bytes[p + 1] === 0x4b && bytes[p + 2] === 0x05 && bytes[p + 3] === 0x06) { eocd = p; break; }
  }
  if (eocd < 0) throw new Error('File không phải XLSX hợp lệ.');
  const total = bytes[eocd + 10] | (bytes[eocd + 11] << 8);
  const cdOffset = bytes[eocd + 16] | (bytes[eocd + 17] << 8) | (bytes[eocd + 18] << 16) | (bytes[eocd + 19] << 24);
  const out = {};
  let p = cdOffset;
  for (let n = 0; n < total; n++) {
    if (!(bytes[p] === 0x50 && bytes[p + 1] === 0x4b && bytes[p + 2] === 0x01 && bytes[p + 3] === 0x02)) break;
    const method = bytes[p + 10] | (bytes[p + 11] << 8);
    const compSize = bytes[p + 20] | (bytes[p + 21] << 8) | (bytes[p + 22] << 16) | (bytes[p + 23] << 24);
    const nameLen = bytes[p + 28] | (bytes[p + 29] << 8);
    const extraLen = bytes[p + 30] | (bytes[p + 31] << 8);
    const commentLen = bytes[p + 32] | (bytes[p + 33] << 8);
    const localOffset = bytes[p + 42] | (bytes[p + 43] << 8) | (bytes[p + 44] << 16) | (bytes[p + 45] << 24);
    const name = new TextDecoder().decode(bytes.slice(p + 46, p + 46 + nameLen));
    const lNameLen = bytes[localOffset + 26] | (bytes[localOffset + 27] << 8);
    const lExtraLen = bytes[localOffset + 28] | (bytes[localOffset + 29] << 8);
    const dataStart = localOffset + 30 + lNameLen + lExtraLen;
    const data = bytes.slice(dataStart, dataStart + compSize);
    if (method === 0) {
      out[name] = data;
    } else if (method === 8) {
      const stream = new Blob([data]).stream().pipeThrough(new DecompressionStream('deflate-raw'));
      out[name] = new Uint8Array(await new Response(stream).arrayBuffer());
    }
    p += 46 + nameLen + extraLen + commentLen;
  }
  return out;
}
function decodeXml_(value) {
  return String(value == null ? '' : value)
    .replace(/&#x([0-9a-f]+);/gi, function (_, hex) { return String.fromCodePoint(parseInt(hex, 16)); })
    .replace(/&#(\d+);/g, function (_, dec) { return String.fromCodePoint(parseInt(dec, 10)); })
    .replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&amp;/g, '&');
}
function collectTextRegex_(xml) {
  let text = '';
  const re = /<t[^>]*>([\s\S]*?)<\/t>/g;
  let match;
  while ((match = re.exec(xml)) !== null) text += match[1];
  return decodeXml_(text);
}
function parseSharedStringsText_(xml) {
  const out = [];
  const re = /<si>([\s\S]*?)<\/si>/g;
  let match;
  while ((match = re.exec(xml)) !== null) out.push(collectTextRegex_(match[1]));
  return out;
}
function parseSheetText_(xml, shared) {
  const rows = [];
  const rowRe = /<row[^>]*>([\s\S]*?)<\/row>/g;
  let rowMatch;
  while ((rowMatch = rowRe.exec(xml)) !== null) {
    const row = {};
    const cellRe = /<c r="([A-Z]+)\d+"([^>]*?)(?:\/>|>([\s\S]*?)<\/c>)/g;
    let cellMatch;
    while ((cellMatch = cellRe.exec(rowMatch[1])) !== null) {
      const col = cellMatch[1];
      const attrs = cellMatch[2];
      const inner = cellMatch[3] || '';
      const typeMatch = /t="([^"]+)"/.exec(attrs);
      const type = typeMatch ? typeMatch[1] : '';
      const valueMatch = /<v>([\s\S]*?)<\/v>/.exec(inner);
      const raw = valueMatch ? valueMatch[1] : '';
      let value = '';
      if (type === 'inlineStr') value = collectTextRegex_(inner);
      else if (type === 's') { const index = parseInt(raw, 10); value = isNaN(index) ? '' : (shared[index] || ''); }
      else if (type === 'b') value = raw === '1' ? 'TRUE' : 'FALSE';
      else value = decodeXml_(raw);
      row[col] = value;
    }
    rows.push(row);
  }
  return rows;
}
async function readXlsxRowsClient(file) {
  const bytes = new Uint8Array(await file.arrayBuffer());
  const files = await unzipXlsx(bytes);
  const decoder = new TextDecoder('utf-8');
  const shared = files['xl/sharedStrings.xml'] ? parseSharedStringsText_(decoder.decode(files['xl/sharedStrings.xml'])) : [];
  const sheetNames = Object.keys(files).filter(function (name) { return /^xl\/worksheets\/sheet\d+\.xml$/.test(name); })
    .sort(function (a, b) { return parseInt(a.replace(/\D+/g, ''), 10) - parseInt(b.replace(/\D+/g, ''), 10); });
  if (!sheetNames.length) throw new Error('File Excel không có worksheet.');
  let rows = [];
  for (const name of sheetNames) rows = rows.concat(parseSheetText_(decoder.decode(files[name]), shared));
  return rows;
}
function parseCsvText_(text) {
  const rows = [];
  let row = [], field = '', inQuotes = false;
  const source = String(text || '').replace(/^\ufeff/, '');
  for (let i = 0; i < source.length; i++) {
    const ch = source[i];
    if (inQuotes) {
      if (ch === '"') { if (source[i + 1] === '"') { field += '"'; i++; } else inQuotes = false; }
      else field += ch;
    } else if (ch === '"') inQuotes = true;
    else if (ch === ',') { row.push(field); field = ''; }
    else if (ch === '\n') { row.push(field); rows.push(row); row = []; field = ''; }
    else if (ch !== '\r') field += ch;
  }
  if (field.length || row.length) { row.push(field); rows.push(row); }
  return rows;
}
function colLetter_(index) {
  let n = index + 1, out = '';
  while (n > 0) { const m = (n - 1) % 26; out = String.fromCharCode(65 + m) + out; n = Math.floor((n - 1) / 26); }
  return out;
}
function csvRowsToSheetObjects_(rows) {
  return (rows || []).map(function (cells) {
    const row = {};
    (cells || []).forEach(function (value, index) { row[colLetter_(index)] = value; });
    return row;
  });
}
function parseCcDate_(text) {
  const match = String(text || '').match(/(\d{1,2})\/(\d{1,2})\/(\d{4})(?:\s+(\d{1,2}):(\d{2})(?::(\d{2}))?)?/);
  if (!match) return null;
  const date = new Date(+match[3], +match[2] - 1, +match[1], +(match[4] || 0), +(match[5] || 0), +(match[6] || 0));
  return isNaN(date.getTime()) ? null : date;
}
function mapCcStatus_(text) {
  const value = String(text || '').toLowerCase();
  if (value.indexOf('đã xử lý') !== -1) return 'resolved';
  if (value.indexOf('đang xử lý') !== -1) return 'processing';
  if (value.indexOf('chờ') !== -1) return 'pending';
  if (value.indexOf('quá hạn') !== -1 || value.indexOf('trễ') !== -1) return 'overdue';
  return 'pending';
}
async function parseCcFileClient(file) {
  return buildTicketsFromRows(await readXlsxRowsClient(file));
}
function buildTicketsFromRows(rows) {
  const headerIndex = rows.findIndex(function (row) {
    return Object.keys(row).some(function (col) { return String(row[col] == null ? '' : row[col]).trim() === 'Mã phiếu'; });
  });
  if (headerIndex === -1) throw new Error('Không tìm thấy bảng dữ liệu ticket trong file. Hãy dùng nút Xuất Excel trên CC.');
  const header = rows[headerIndex];
  const colOf = {};
  Object.keys(header).forEach(function (col) { colOf[String(header[col]).trim()] = col; });
  const cell = function (row, name) { const col = colOf[name]; return col ? String(row[col] == null ? '' : row[col]).trim() : ''; };
  const tickets = [];
  const seen = {};
  for (let i = headerIndex + 1; i < rows.length; i++) {
    const row = rows[i];
    const code = cell(row, 'Mã phiếu');
    if (!code || seen[code]) continue;
    seen[code] = true;
    const createdAt = parseCcDate_(cell(row, 'Ngày tiếp nhận'));
    const resolvedAt = parseCcDate_(cell(row, 'Ngày xử lý'));
    const deadline = parseCcDate_(cell(row, 'Hạn xử lý'));
    const status = mapCcStatus_(cell(row, 'Trạng thái phiếu'));
    let durationHours = null;
    let durationMinutes = null;
    if (createdAt && resolvedAt) {
      durationMinutes = Math.round((resolvedAt.getTime() - createdAt.getTime()) / 60000);
      if (durationMinutes < 0) durationMinutes = 0;
      durationHours = Math.round(durationMinutes / 60 * 10) / 10;
    }
    const overdue = !!(deadline && ((resolvedAt && resolvedAt > deadline) || (!resolvedAt && new Date() > deadline))) || status === 'overdue';
    tickets.push({
      code: code,
      type: cell(row, 'Loại phiếu') || 'Khác',
      status: status,
      assignee: cell(row, 'Người xử lý') || cell(row, 'Bộ phận xử lý'),
      creator: cell(row, 'Người tạo') || cell(row, 'Người tạo phiếu') || cell(row, 'Nhân viên tạo'),
      createdAt: createdAt ? createdAt.toISOString() : '',
      resolvedAt: resolvedAt ? resolvedAt.toISOString() : '',
      durationHours: durationHours,
      durationMinutes: durationMinutes,
      overdue: overdue,
      customer: cell(row, 'Tên khách hàng'),
      phone: cell(row, 'Số điện thoại khách hàng'),
      subject: cell(row, 'Nội dung phản ánh'),
      solution: cell(row, 'Nội dung xử lý gần nhất'),
      priority: cell(row, 'Độ ưu tiên'),
      channel: cell(row, 'Kênh tiếp nhận'),
      area: cell(row, 'Khu vực hỗ trợ') || cell(row, 'Tỉnh hỗ trợ'),
      branch: cell(row, 'Chi nhánh bán hàng'),
      department: cell(row, 'Bộ phận xử lý'),
      orderCode: cell(row, 'Mã đơn hàng'),
      deadline: deadline ? deadline.toISOString() : ''
    });
  }
  return { tickets: tickets, totalRows: rows.length };
}

// =====================================================================
// Tải/lưu dữ liệu năm (Firestore) cho trang báo cáo
// =====================================================================
function showProgress(title) {
  const existing = $('#progressModal');
  if (existing) existing.remove();
  const modal = document.createElement('div');
  modal.id = 'progressModal';
  modal.style.cssText = 'position:fixed;inset:0;background:rgba(15,23,42,.45);z-index:1100;display:flex;align-items:center;justify-content:center;padding:20px;';
  const box = document.createElement('div');
  box.style.cssText = 'background:#fff;border-radius:12px;max-width:440px;width:100%;padding:18px;display:flex;flex-direction:column;gap:10px;';
  box.innerHTML = '<h3 style="margin:0;font-size:16px">' + esc(title) + '</h3>' +
    '<div class="small muted" id="progressText">Đang chuẩn bị...</div>' +
    '<div style="height:10px;background:#e2e8f0;border-radius:6px;overflow:hidden"><div id="progressBar" style="height:100%;width:0%;background:#2563eb;transition:width .3s"></div></div>';
  modal.appendChild(box);
  document.body.appendChild(modal);
  return {
    update: function (text, pct) {
      const label = $('#progressText');
      if (label) label.textContent = text;
      const bar = $('#progressBar');
      if (bar) {
        const current = parseFloat(bar.style.width) || 0;
        bar.style.width = Math.max(current, Math.min(100, Number(pct) || 0)) + '%';
      }
    },
    close: function () { modal.remove(); }
  };
}
function loadDriveYear(year) {
  const progress = showProgress('Tải dữ liệu năm ' + year);
  progress.update('Đang lấy thông tin dữ liệu...', 2);
  loadYearData(year, progress).then(function (payload) {
    progress.update('Đang xử lý dữ liệu...', 100);
    const incoming = (payload.tickets || []).map(normalizeTicket).filter(Boolean);
    const merged = mergeTickets(state.data ? state.data.tickets : [], incoming);
    state.data = { loadedAt: new Date().toISOString(), source: 'drive', tickets: merged.tickets };
    if (!state.ticketDataYear) state.ticketDataYear = year;
    state.filters.month = latestMonthOfData();
    state.filters.type = 'all';
    const monthSelect = $('#monthSelect');
    if (monthSelect) monthSelect.innerHTML = monthOptions(state.filters.month);
    const typeSelect = $('#typeSelect');
    if (typeSelect) typeSelect.innerHTML = typeOptionsHtml();
    const nav = $('#sideNav');
    if (nav && typeof sideNavHtml === 'function') nav.innerHTML = sideNavHtml(state.session || {});
    renderReportBody();
    updateActionButtons();
    progress.close();
    toast('Đã tải ' + incoming.length + ' phiếu của năm ' + year + '.', 'ok');
    if (state.page === 'ticket-data') renderReport();
  }).catch(function (err) {
    progress.close();
    toast('Lỗi tải dữ liệu: ' + err.message, 'error');
  });
}
function saveDriveData() {
  if (!state.data || !state.data.tickets.length) { toast('Chưa có dữ liệu để lưu.', 'warn'); return; }
  const byYear = {};
  state.data.tickets.forEach(function (ticket) {
    const year = String(ticket.resolvedAt || ticket.createdAt || '').slice(0, 4);
    if (!/^[0-9]{4}$/.test(year)) return;
    (byYear[year] = byYear[year] || []).push(ticket);
  });
  const years = Object.keys(byYear).sort();
  if (!years.length) { toast('Không xác định được năm của dữ liệu.', 'warn'); return; }
  const progress = showProgress('Lưu dữ liệu');
  progress.update('Chuẩn bị lưu...', 1);
  let chain = Promise.resolve();
  const results = [];
  years.forEach(function (year) {
    chain = chain.then(function () {
      return saveYearData(year, byYear[year], progress).then(function (result) { results.push(result); });
    });
  });
  chain.then(function () {
    progress.close();
    toast('Đã lưu: ' + results.map(function (result) { return result.year + ' (' + result.count + ' phiếu)'; }).join(', ') + '.', 'ok');
    refreshDriveYearOptions();
  }).catch(function (err) {
    progress.close();
    toast('Lỗi lưu dữ liệu: ' + err.message, 'error');
  });
}



