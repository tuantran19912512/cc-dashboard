// app-ai.js - Trợ lý AI (Cloudflare Worker + Gemini) và trang quản lý AI Assistant.
// Worker URL và model dùng chung được cấu hình trong trang Quản trị > Quản lý AI Assistant (Firestore config/main.aiConfig).

const AI_WORKER_URL = 'https://pv-cc-ai.tuan-tt01.workers.dev';
const AI_CONFIG_STORAGE = 'ccAiConfig_v1';
const AI_CONFIG_DEFAULTS = {
  enabled: true,
  model: 'gemini-3.8-flash',
  workerUrl: '',
  systemPrompt: ''
};
const AI_MODEL_SUGGESTIONS = ['gemini-3.8-flash', 'gemini-2.5-flash', 'gemini-2.5-flash-lite', 'gemini-2.0-flash'];
const AI_MAX_HISTORY = 16;

function normalizeAiConfig_(raw) {
  const input = raw && typeof raw === 'object' ? raw : {};
  const defaults = AI_CONFIG_DEFAULTS;
  let model = String(input.model != null ? input.model : defaults.model).trim();
  if (!/^[a-zA-Z0-9][a-zA-Z0-9._-]{0,80}$/.test(model)) model = defaults.model;
  let workerUrl = String(input.workerUrl != null ? input.workerUrl : defaults.workerUrl).trim().replace(/\/+$/, '');
  if (workerUrl && !/^https?:\/\//i.test(workerUrl)) workerUrl = '';
  const systemPrompt = String(input.systemPrompt != null ? input.systemPrompt : defaults.systemPrompt).slice(0, 2000);
  return {
    enabled: input.enabled !== false,
    model: model,
    workerUrl: workerUrl,
    systemPrompt: systemPrompt
  };
}

function loadAiConfig_() {
  try {
    const raw = JSON.parse(localStorage.getItem(AI_CONFIG_STORAGE) || 'null');
    const config = normalizeAiConfig_(raw || {});
    if (!config.workerUrl) config.workerUrl = getAiWorkerUrl_();
    return config;
  } catch (e) {
    return normalizeAiConfig_({});
  }
}

let AI_CONFIG = loadAiConfig_();

function getAiConfigForSync() {
  return {
    enabled: AI_CONFIG.enabled,
    model: AI_CONFIG.model,
    workerUrl: AI_CONFIG.workerUrl,
    systemPrompt: AI_CONFIG.systemPrompt
  };
}

function applyAiConfigFromServer(cfg) {
  if (!cfg || typeof cfg !== 'object') return;
  const next = normalizeAiConfig_(Object.assign({}, AI_CONFIG, cfg));
  const changed = JSON.stringify(next) !== JSON.stringify(AI_CONFIG);
  AI_CONFIG = next;
  try { localStorage.setItem(AI_CONFIG_STORAGE, JSON.stringify(AI_CONFIG)); } catch (e) {}
  if (changed && typeof renderAiAssistant === 'function') renderAiAssistant();
}

function persistAiConfig_() {
  try { localStorage.setItem(AI_CONFIG_STORAGE, JSON.stringify(AI_CONFIG)); } catch (e) {}
  if (typeof collectConfig !== 'function' || typeof db === 'undefined') return Promise.resolve();
  return db.collection('config').doc('main').set(collectConfig()).then(function () { return true; });
}

const AI_STATE = {
  open: false,
  busy: false,
  messages: [],
  draft: '',
  error: '',
  adminTesting: false,
  adminResult: null
};

function getAiWorkerUrl_() {
  if (AI_CONFIG.workerUrl) return String(AI_CONFIG.workerUrl).trim().replace(/\/+$/, '');
  try {
    const saved = localStorage.getItem('ccAiWorkerUrl');
    if (saved && saved.trim()) return saved.trim().replace(/\/+$/, '');
  } catch (e) {}
  if (typeof window !== 'undefined' && window.CC_AI_WORKER_URL) {
    return String(window.CC_AI_WORKER_URL).trim().replace(/\/+$/, '');
  }
  return String(AI_WORKER_URL || '').trim().replace(/\/+$/, '');
}

function hideAiAssistant() {
  const root = document.getElementById('aiRoot');
  if (root) root.remove();
}

function aiFormatReply_(text) {
  let html = esc(String(text || ''));
  html = html.replace(/\*\*([^*\n]+)\*\*/g, '<strong>$1</strong>');
  html = html.replace(/`([^`\n]+)`/g, '<code>$1</code>');
  return html;
}

function aiScrollToBottom_() {
  const list = document.getElementById('aiMessages');
  if (list) list.scrollTop = list.scrollHeight;
}

function renderAiAssistant() {
  const session = state.session || {};
  if (state.view !== 'report' || !session.allowed || !AI_CONFIG.enabled) {
    hideAiAssistant();
    return;
  }
  let root = document.getElementById('aiRoot');
  if (!root) {
    root = document.createElement('div');
    root.id = 'aiRoot';
    document.body.appendChild(root);
  }
  const open = !!AI_STATE.open;
  const busy = !!AI_STATE.busy;
  const url = getAiWorkerUrl_();
  const messages = AI_STATE.messages || [];
  const suggestions = [
    'Tóm tắt báo cáo đang xem',
    'Ai bị trừ điểm nhiều nhất?',
    'Danh sách phiếu trễ nổi bật',
    'So sánh 2 tháng đang chọn'
  ];
  const greeting = '<div class="ai-msg ai-msg-assistant">' +
    '<div class="ai-msg-role">🤖</div>' +
    '<div class="ai-msg-body">Xin chào' + (session.displayName ? ' ' + esc(session.displayName) : '') + '! Mình là trợ lý AI nội bộ, đọc bản tóm tắt báo cáo theo bộ lọc bạn đang xem. Hỏi mình về tổng phiếu, SLA, phiếu trễ, lỗi nghiệp vụ hoặc điểm thưởng nhé.</div>' +
    '</div>';
  const messagesHtml = messages.map(function (item) {
    const isUser = item.role === 'user';
    return '<div class="ai-msg ' + (isUser ? 'ai-msg-user' : 'ai-msg-assistant') + '">' +
      '<div class="ai-msg-role">' + (isUser ? '🧑' : '🤖') + '</div>' +
      '<div class="ai-msg-body">' + aiFormatReply_(item.text) + '</div>' +
      '</div>';
  }).join('');
  const suggestHtml = !messages.length ? '<div class="ai-suggest">' + suggestions.map(function (text) {
    return '<button type="button" class="ai-chip" data-ai-suggest="' + esc(text) + '">' + esc(text) + '</button>';
  }).join('') + '</div>' : '';
  const typingHtml = busy ? '<div class="ai-msg ai-msg-assistant ai-typing">' +
    '<div class="ai-msg-role">🤖</div>' +
    '<div class="ai-msg-body"><span class="ai-dots"><span></span><span></span><span></span></span> Đang phân tích số liệu...</div>' +
    '</div>' : '';
  const configWarn = !url ? '<div class="ai-error">Chưa cấu hình URL Cloudflare Worker. Quản trị viên vào <strong>Quản lý AI Assistant</strong> để dán URL Worker sau khi deploy.</div>' : '';
  const errorHtml = AI_STATE.error ? '<div class="ai-error">' + esc(AI_STATE.error) + '</div>' : '';
  const panelHtml = open ? (
    '<section class="ai-panel" aria-label="Trợ lý AI">' +
      '<header class="ai-head">' +
        '<div class="ai-title"><span class="ai-badge">🤖</span><div><strong>Trợ lý AI</strong><span class="ai-sub">Phân tích báo cáo ticket</span></div></div>' +
        '<div class="ai-head-actions">' +
          '<button type="button" class="ai-icon-btn" id="aiClear" title="Xóa hội thoại"' + (messages.length || busy ? '' : ' disabled') + '>🗑</button>' +
          '<button type="button" class="ai-icon-btn" id="aiClose" title="Đóng">✕</button>' +
        '</div>' +
      '</header>' +
      '<div class="ai-messages" id="aiMessages">' +
        greeting + messagesHtml + suggestHtml + typingHtml + configWarn + errorHtml +
      '</div>' +
      '<form class="ai-form" id="aiForm" autocomplete="off">' +
        '<textarea id="aiInput" rows="2" placeholder="Hỏi về báo cáo đang xem..."' + (busy ? ' disabled' : '') + '>' + esc(AI_STATE.draft) + '</textarea>' +
        '<button type="submit" class="btn btn-primary btn-sm ai-send" id="aiSend"' + (busy ? ' disabled' : '') + '>' + (busy ? 'Đang trả lời...' : 'Gửi') + '</button>' +
      '</form>' +
      '<div class="ai-foot">Chỉ gửi bản tóm tắt theo bộ lọc hiện tại · AI có thể sai sót, hãy đối chiếu số liệu.</div>' +
    '</section>'
  ) : '';
  root.innerHTML =
    '<button type="button" class="ai-fab' + (open ? ' is-open' : '') + '" id="aiFab" title="Trợ lý AI" aria-expanded="' + (open ? 'true' : 'false') + '">🤖<span>Trợ lý AI</span></button>' +
    panelHtml;

  const fab = document.getElementById('aiFab');
  if (fab) fab.addEventListener('click', function () {
    AI_STATE.open = !AI_STATE.open;
    renderAiAssistant();
    if (AI_STATE.open) {
      const input = document.getElementById('aiInput');
      if (input) input.focus();
    }
  });
  if (open) {
    const closeBtn = document.getElementById('aiClose');
    if (closeBtn) closeBtn.addEventListener('click', function () {
      AI_STATE.open = false;
      renderAiAssistant();
    });
    const clearBtn = document.getElementById('aiClear');
    if (clearBtn) clearBtn.addEventListener('click', function () {
      if (AI_STATE.busy) return;
      AI_STATE.messages = [];
      AI_STATE.error = '';
      AI_STATE.draft = '';
      renderAiAssistant();
      const input = document.getElementById('aiInput');
      if (input) input.focus();
    });
    const input = document.getElementById('aiInput');
    if (input) {
      input.addEventListener('input', function () {
        AI_STATE.draft = input.value;
      });
      input.addEventListener('keydown', function (event) {
        if (event.key === 'Enter' && !event.shiftKey && !event.isComposing && event.keyCode !== 229) {
          event.preventDefault();
          aiSendMessage_();
        }
      });
    }
    const form = document.getElementById('aiForm');
    if (form) form.addEventListener('submit', function (event) {
      event.preventDefault();
      aiSendMessage_();
    });
    root.querySelectorAll('[data-ai-suggest]').forEach(function (btn) {
      btn.addEventListener('click', function () {
        aiSendMessage_(btn.getAttribute('data-ai-suggest'));
      });
    });
    aiScrollToBottom_();
  }
}

function aiRequestChat_(url, history, context) {
  const currentUser = firebase.auth().currentUser;
  if (!currentUser) return Promise.reject(new Error('Phiên đăng nhập đã hết. Hãy tải lại trang và đăng nhập lại.'));
  return currentUser.getIdToken().then(function (token) {
    const controller = typeof AbortController === 'function' ? new AbortController() : null;
    const timer = controller ? setTimeout(function () { controller.abort(); }, 60000) : null;
    return fetch(url + '/api/chat', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'Authorization': 'Bearer ' + token
      },
      body: JSON.stringify({ messages: history, context: context }),
      signal: controller ? controller.signal : undefined
    }).then(function (res) {
      if (timer) clearTimeout(timer);
      return res.text().then(function (text) {
        let data = {};
        try { data = text ? JSON.parse(text) : {}; } catch (e) { data = {}; }
        if (!res.ok) {
          const err = new Error(data.message || ('Máy chủ AI báo lỗi (' + res.status + ').'));
          err.status = res.status;
          err.code = data.error || '';
          throw err;
        }
        if (!data.reply) throw new Error('Máy chủ AI trả về nội dung rỗng. Thử lại giúp mình.');
        return data;
      });
    }, function (err) {
      if (timer) clearTimeout(timer);
      if (err && err.name === 'AbortError') throw new Error('AI trả lời quá lâu. Thử lại với câu hỏi ngắn hơn.');
      throw new Error('Không kết nối được Cloudflare Worker. Kiểm tra mạng hoặc URL Worker.');
    });
  }, function () {
    throw new Error('Không lấy được phiên đăng nhập. Hãy tải lại trang.');
  });
}

function buildAiReportContext_() {
  const filters = state.filters || {};
  const ctx = {
    page: state.page || '',
    filter: { month: filters.month || 'all', type: filters.type || 'all', sla: filters.sla || 'all' },
    loadedYear: state.ticketDataYear || '',
    totalTicketsLoaded: state.data && state.data.tickets ? state.data.tickets.length : 0
  };
  if (!state.data || typeof getReportModel !== 'function') return ctx;
  try {
    const model = getReportModel();
    const analysis = model.analysis || {};
    const settings = typeof SETTINGS !== 'undefined' ? SETTINGS : {};
    ctx.report = {
      filterLabel: typeof filterLabel === 'function' ? filterLabel(model.monthFilter) : model.monthFilter,
      lateThreshold: typeof lateLabel === 'function' ? ('>' + lateLabel()) : '',
      filteredTickets: (model.tickets || []).length,
      countedTickets: (model.activeTickets || []).length,
      metrics: model.metrics,
      counted: analysis.counted,
      sla: (typeof SLA_LABELS !== 'undefined' ? SLA_LABELS : []).map(function (label, i) {
        return { range: label, tickets: (analysis.sla || [])[i] || 0 };
      }),
      statuses: (model.byStatus || []).map(function (item) { return { label: item.label, tickets: item.value }; }),
      categories: (model.catGroups || []).map(function (group) {
        return { label: group.label, tickets: group.values[0], late: group.values[1] };
      }),
      closeStatuses: (model.closeGroups || []).map(function (group) {
        return { label: group.label, tickets: group.values[0], late: group.values[1] };
      }),
      sources: (model.sourceStats && model.sourceStats.groups ? model.sourceStats.groups : []).map(function (group) {
        return { name: group.name, tickets: group.total };
      }),
      errorsCount: (analysis.errors || []).length,
      errorsSample: (analysis.errors || []).slice(0, 12).map(function (item) {
        return { code: item.code, person: item.person, side: item.side, reason: item.reason };
      }),
      excludedCount: (analysis.excludedList || []).length,
      excludedSample: (analysis.excludedList || []).slice(0, 8).map(function (item) {
        return { code: item.code, person: item.person, reason: item.reason || '' };
      }),
      overrideCount: (analysis.overrideList || []).length,
      bonusPool: analysis.pool,
      totalDiemThuong: analysis.totalDiem,
      bonusRows: (analysis.bonusRows || []).map(function (row) {
        return {
          name: row.name, tickets: row.tickets, basePoints: row.base, errorCount: row.errors,
          conductCount: row.conductCount, deductPoints: row.tru, reviewPoints: row.xet,
          rank: row.rank, factor: row.he, bonusPoints: row.diemThuong, bonusMoney: row.tien,
          detail: String(row.detail || '').slice(0, 320)
        };
      }),
      managerRows: (analysis.managerRows || []).map(function (row) {
        return {
          name: row.name, tickets: row.tickets, basePoints: row.base, errorCount: row.errors,
          conductCount: row.conductCount, deductPoints: row.tru, reviewPoints: row.xet,
          detail: String(row.detail || '').slice(0, 240)
        };
      }),
      lateTicketsCount: (model.lateTickets || []).length,
      lateTicketsSample: (model.lateTickets || []).slice(0, 15).map(function (ticket) {
        return {
          code: ticket.code,
          assignee: typeof canonicalPersonName === 'function' ? canonicalPersonName(ticket.assignee) : ticket.assignee,
          minutes: typeof minutesOf === 'function' ? minutesOf(ticket) : null,
          resolvedAt: ticket.resolvedAt || ticket.createdAt || ''
        };
      })
    };
    if (typeof ensureCmp === 'function' && typeof compareMonthData_ === 'function') {
      ensureCmp();
      const a = state.cmp && state.cmp.a;
      const b = state.cmp && state.cmp.b;
      if (a && b) {
        const dataA = compareMonthData_(a);
        const dataB = compareMonthData_(b);
        ctx.compare = {
          monthA: { month: a, stats: dataA.stats, categories: dataA.cats },
          monthB: { month: b, stats: dataB.stats, categories: dataB.cats }
        };
      }
    }
    ctx.settings = {
      pointsPerTicket: settings.pointsPerTicket,
      pointsTransferred: settings.pointsTransferred,
      lateMinutes: settings.lateMinutes,
      factorA: settings.factorA,
      factorB: settings.factorB,
      factorC: settings.factorC,
      poolPerTicket: settings.poolPerTicket
    };
  } catch (err) {
    ctx.reportError = String((err && err.message) || err);
  }
  return ctx;
}

function aiRunRequest_(url) {
  const history = AI_STATE.messages.slice(-AI_MAX_HISTORY).map(function (item) {
    return { role: item.role, text: item.text };
  });
  let context = {};
  try {
    context = buildAiReportContext_();
  } catch (err) {
    context = { error: String((err && err.message) || err) };
  }
  return aiRequestChat_(url, history, context).then(function (data) {
    AI_STATE.messages.push({ role: 'assistant', text: String(data.reply || '') });
  }).catch(function (err) {
    AI_STATE.error = String((err && err.message) || err || 'Có lỗi xảy ra.');
  }).then(function () {
    AI_STATE.busy = false;
    renderAiAssistant();
    if (AI_STATE.open) {
      const input = document.getElementById('aiInput');
      if (input) input.focus();
    }
  });
}

function aiSendMessage_(presetText) {
  if (AI_STATE.busy) return;
  const input = document.getElementById('aiInput');
  const text = String(presetText != null ? presetText : (input ? input.value : AI_STATE.draft)).trim();
  if (!text) return;
  const url = getAiWorkerUrl_();
  if (!url) {
    AI_STATE.error = 'Chưa cấu hình URL Cloudflare Worker. Quản trị viên vào Quản lý AI Assistant để dán URL Worker sau khi deploy.';
    AI_STATE.draft = text;
    AI_STATE.open = true;
    renderAiAssistant();
    return;
  }
  AI_STATE.messages.push({ role: 'user', text: text.slice(0, 3000) });
  if (AI_STATE.messages.length > 40) AI_STATE.messages = AI_STATE.messages.slice(-40);
  AI_STATE.draft = '';
  AI_STATE.error = '';
  AI_STATE.busy = true;
  AI_STATE.open = true;
  renderAiAssistant();
  // Để trình duyệt kịp vẽ trạng thái "đang phân tích" trước khi tính context.
  setTimeout(function () { aiRunRequest_(url); }, 40);
}

// =====================================================================
// Quản trị > Quản lý AI Assistant
// =====================================================================
function aiIsAdmin_() {
  return typeof isAdminView === 'function' && isAdminView();
}

function aiAdminPageHtml() {
  if (!aiIsAdmin_()) {
    return '<div class="panel empty-state"><h3>Không có quyền</h3><p class="small">Chỉ quản trị viên mới cấu hình được trợ lý AI.</p></div>';
  }
  const cfg = AI_CONFIG;
  const models = AI_MODEL_SUGGESTIONS.slice();
  if (models.indexOf(cfg.model) < 0) models.unshift(cfg.model);
  const stateChip = cfg.enabled
    ? '<span class="chip chip-ok">Đang bật</span>'
    : '<span class="chip chip-warn">Đang tắt</span>';
  return '<div class="page-head">' +
      '<div><span class="eyebrow">Quản trị</span>' +
        '<h1>Quản lý AI Assistant</h1>' +
        '<p class="muted small" style="margin:0">Cấu hình dùng chung cho tất cả người dùng dashboard.</p></div>' +
    '</div>' +
    '<div class="panel">' +
      '<div class="panel-head"><h3>Cấu hình trợ lý AI</h3><span class="chip" id="aiCfgState">' + stateChip + '</span></div>' +
      '<div class="ai-cfg-grid">' +
        '<label class="ai-cfg-check" for="aiCfgEnabled">' +
          '<input type="checkbox" id="aiCfgEnabled"' + (cfg.enabled ? ' checked' : '') + '>' +
          '<span><strong>Bật trợ lý AI</strong><span class="small muted">Hiển thị nút 🤖 Trợ lý AI cho mọi người dùng đã đăng nhập hợp lệ</span></span>' +
        '</label>' +
        '<div class="ai-cfg-field">' +
          '<label class="small" for="aiCfgModel">Model Gemini *</label>' +
          '<input id="aiCfgModel" type="text" list="aiModelList" value="' + esc(cfg.model) + '" placeholder="gemini-3.8-flash" autocomplete="off" style="width:100%">' +
          '<datalist id="aiModelList">' + models.map(function (name) { return '<option value="' + esc(name) + '"></option>'; }).join('') + '</datalist>' +
          '<span class="small muted">Tên model dùng chung cho tất cả người dùng (ví dụ gemini-3.8-flash).</span>' +
        '</div>' +
        '<div class="ai-cfg-field">' +
          '<label class="small" for="aiCfgWorkerUrl">URL Cloudflare Worker *</label>' +
          '<input id="aiCfgWorkerUrl" type="url" value="' + esc(cfg.workerUrl || getAiWorkerUrl_()) + '" placeholder="https://cc-dashboard-ai.&lt;tài-khoản&gt;.workers.dev" autocomplete="off" style="width:100%">' +
          '<span class="small muted">Dán URL Worker sau khi deploy (không có dấu / ở cuối). Người dùng không cần nhập lại.</span>' +
        '</div>' +
        '<div class="ai-cfg-field ai-cfg-full">' +
          '<label class="small" for="aiCfgApiKey">Gemini API key (tùy chọn, chỉ admin)</label>' +
          '<input id="aiCfgApiKey" type="password" value="" placeholder="AIza..." autocomplete="off" style="width:100%">' +
          '<span class="small muted">Dán key Gemini để Worker lưu server-side vào KV. Không lưu ở đây và không gửi qua Firestore.</span>' +
        '</div>' +
        '<div class="ai-cfg-field ai-cfg-full">' +
          '<label class="small" for="aiCfgPrompt">Hướng dẫn bổ sung cho AI (tùy chọn)</label>' +
          '<textarea id="aiCfgPrompt" rows="3" maxlength="2000" placeholder="Ví dụ: Luôn trả lời ngắn gọn, ưu tiên số liệu tháng đang xem..." style="width:100%">' + esc(cfg.systemPrompt) + '</textarea>' +
          '<span class="small muted">Không nhập API key hay thông tin bí mật vào đây — cấu hình này được gửi tới trình duyệt người dùng.</span>' +
        '</div>' +
      '</div>' +
      '<div style="display:flex;gap:8px;flex-wrap:wrap;margin-top:12px">' +
        '<button type="button" class="btn btn-primary" id="aiCfgSave">💾 Lưu cấu hình</button>' +
        '<button type="button" class="btn btn-secondary" id="aiCfgTest">🔌 Lưu &amp; kiểm tra kết nối</button>' +
        '<button type="button" class="btn btn-ghost" id="aiApiKeySave">💾 Lưu API key Gemini</button>' +
      '</div>' +
      '<div id="aiCfgResult" class="small" style="margin-top:10px"></div>' +
    '</div>' +
    '<div class="panel">' +
      '<div class="panel-head"><h3>Cách hoạt động &amp; bảo mật</h3><span class="chip">Dùng chung</span></div>' +
      '<ul class="ai-cfg-notes">' +
        '<li><strong>Mọi người dùng dùng chung:</strong> một Cloudflare Worker, một Gemini API key và cùng model/thiết lập trong trang này. Người dùng khác không cần nhập key hay cấu hình gì thêm.</li>' +
        '<li><strong>API key không lưu ở đây:</strong> key Gemini được nhập ở trường riêng trên trang Quản trị &gt; Quản lý AI Assistant (chỉ admin) và được Worker lưu server-side vào Cloudflare KV. Trang này chỉ lưu cấu hình không bí mật (bật/tắt, model, URL Worker, hướng dẫn thêm).</li>' +
        '<li><strong>Phân quyền sử dụng:</strong> chỉ tài khoản thuộc domain công ty, đã đăng nhập và có trong danh sách người dùng (trạng thái Hoạt động) mới gọi được Worker; owner luôn được phép.</li>' +
        '<li><strong>Lưu ở đâu:</strong> Firestore <code>config/main</code> → <code>aiConfig</code>. Người dùng khác tải lại trang (F5) để nhận thay đổi cấu hình.</li>' +
        '<li><strong>Kiểm tra kết nối:</strong> nút “Lưu &amp; kiểm tra kết nối” lưu cấu hình hiện tại rồi gửi thử 1 câu hỏi ngắn tới Gemini qua Worker (cần bật trợ lý AI và đã đặt <code>GEMINI_API_KEY</code> trên Cloudflare).</li>' +
      '</ul>' +
    '</div>';
}

function aiAdminResultHtml_() {
  const result = AI_STATE.adminResult;
  if (!result) return '';
  const cls = result.type === 'ok' ? 'chip chip-ok' : result.type === 'warn' ? 'chip chip-warn' : 'chip chip-danger';
  return '<div style="display:flex;align-items:flex-start;gap:8px;flex-wrap:wrap"><span class="' + cls + '">' +
    (result.type === 'ok' ? 'Thành công' : result.type === 'warn' ? 'Đang kiểm tra' : 'Lỗi') + '</span>' +
    '<span style="flex:1;min-width:200px">' + esc(result.message || '') + '</span></div>' +
    (result.detail ? '<div class="small muted" style="margin-top:4px;white-space:pre-wrap">' + esc(result.detail) + '</div>' : '');
}

function aiAdminReadForm_() {
  const enabledEl = document.getElementById('aiCfgEnabled');
  const modelEl = document.getElementById('aiCfgModel');
  const urlEl = document.getElementById('aiCfgWorkerUrl');
  const promptEl = document.getElementById('aiCfgPrompt');
  const model = String(modelEl ? modelEl.value : '').trim();
  const workerUrl = String(urlEl ? urlEl.value : '').trim().replace(/\/+$/, '');
  const systemPrompt = String(promptEl ? promptEl.value : '').trim().slice(0, 2000);
  if (!model) return { ok: false, error: 'Hãy nhập tên model Gemini.' };
  if (!/^[a-zA-Z0-9][a-zA-Z0-9._-]{0,80}$/.test(model)) return { ok: false, error: 'Tên model không hợp lệ (chỉ gồm chữ, số, dấu chấm, gạch ngang/gạch dưới).' };
  if (workerUrl && !/^https?:\/\/[^\s]+$/i.test(workerUrl)) return { ok: false, error: 'URL Cloudflare Worker không hợp lệ (phải bắt đầu bằng https://).' };
  return {
    ok: true,
    value: { enabled: !!(enabledEl && enabledEl.checked), model: model, workerUrl: workerUrl, systemPrompt: systemPrompt }
  };
}

function aiTestConnection_(url) {
  return fetch(url + '/health', { method: 'GET' }).then(function (res) {
    return res.text().then(function (text) {
      let health = {};
      try { health = text ? JSON.parse(text) : {}; } catch (e) {}
      if (!res.ok || !health.ok) throw new Error('Worker không phản hồi hợp lệ (' + res.status + '). Kiểm tra lại URL Worker.');
      if (!health.configured) throw new Error('Worker chưa cấu hình đủ biến/secret (GEMINI_API_KEY, FIREBASE_API_KEY, FIREBASE_PROJECT_ID).');
      return aiRequestChat_(url, [{ role: 'user', text: 'Chỉ trả lời đúng một từ: OK' }], { page: 'admin-ai', note: 'Kiểm tra kết nối từ trang quản trị AI Assistant' })
        .then(function (data) {
          return { reply: data.reply, model: data.model || '' };
        });
    });
  });
}

function aiAdminPageBind() {
  if (!aiIsAdmin_()) return;
  const saveBtn = document.getElementById('aiCfgSave');
  const testBtn = document.getElementById('aiCfgTest');
  const resultEl = document.getElementById('aiCfgResult');
  if (!saveBtn || !testBtn) return;

  function showResult(type, message, detail) {
    AI_STATE.adminResult = { type: type, message: message, detail: detail || '' };
    if (resultEl) resultEl.innerHTML = aiAdminResultHtml_();
  }
  function setChip() {
    const chip = document.getElementById('aiCfgState');
    if (chip) chip.innerHTML = AI_CONFIG.enabled ? '<span class="chip chip-ok">Đang bật</span>' : '<span class="chip chip-warn">Đang tắt</span>';
  }
  function aiRequestApiKey_(url, apiKey) {
    const currentUser = firebase.auth().currentUser;
    if (!currentUser) return Promise.reject(new Error('Phiên đăng nhập đã hết. Hãy tải lại trang và đăng nhập lại.'));
    return currentUser.getIdToken().then(function (token) {
      return fetch(url + '/api/config', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Authorization': 'Bearer ' + token
        },
        body: JSON.stringify({ apiKey: apiKey })
      }).then(function (res) {
        return res.text().then(function (text) {
          let data = {};
          try { data = text ? JSON.parse(text) : {}; } catch (e) { data = {}; }
          if (!res.ok) {
            const err = new Error(data.message || ('Không lưu được API key (' + res.status + ').'));
            err.status = res.status;
            throw err;
          }
          if (!data.ok) throw new Error(data.message || 'Không lưu được API key.');
          return data;
        });
      });
    }, function () {
      throw new Error('Không lấy được phiên đăng nhập. Hãy tải lại trang.');
    });
  }
  function saveApiKey() {
    const input = document.getElementById('aiCfgApiKey');
    const urlInput = document.getElementById('aiCfgWorkerUrl');
    const apiKey = String(input ? input.value : '').trim();
    const url = String(urlInput ? urlInput.value : '').trim().replace(/\/+$/, '');
    if (!apiKey) {
      showResult('warn', 'Vui lòng nhập Gemini API key.');
      return;
    }
    if (!url) {
      showResult('warn', 'Vui lòng nhập URL Cloudflare Worker trước khi lưu API key.');
      return;
    }
    if (resultEl) resultEl.innerHTML = '<div class="small">Đang lưu API key trên Cloudflare Worker...</div>';
    return aiRequestApiKey_(url, apiKey).then(function (data) {
      showResult('ok', data.message || 'Đã lưu API key Gemini thành công.', 'API key đã được lưu server-side và dùng cho tất cả người dùng.');
    }).catch(function (err) {
      showResult('error', String((err && err.message) || err || 'Không lưu được API key.'));
    });
  }
  function applyFormAndSave(silent) {
    const parsed = aiAdminReadForm_();
    if (!parsed.ok) {
      showResult('error', parsed.error);
      if (!silent) toast(parsed.error, 'warn');
      return Promise.resolve(false);
    }
    AI_CONFIG = normalizeAiConfig_(parsed.value);
    renderAiAssistant();
    setChip();
    return persistAiConfig_().then(function () {
      if (!silent) {
        toast('Đã lưu cấu hình AI Assistant.', 'ok');
        showResult('ok', 'Đã lưu cấu hình dùng chung. Người dùng khác tải lại trang (F5) để nhận thay đổi.', 'Model: ' + AI_CONFIG.model + ' · Trạng thái: ' + (AI_CONFIG.enabled ? 'Bật' : 'Tắt') + ' · URL Worker: ' + (AI_CONFIG.workerUrl || '(chưa nhập)'));
      }
      return true;
    }).catch(function (err) {
      showResult('error', 'Không lưu được cấu hình lên Firestore: ' + ((err && err.message) || err));
      if (!silent) toast('Không lưu được cấu hình AI.', 'error');
      return false;
    });
  }

  saveBtn.addEventListener('click', function () { applyFormAndSave(false); });
  const apiKeySaveBtn = document.getElementById('aiApiKeySave');
  if (apiKeySaveBtn) apiKeySaveBtn.addEventListener('click', saveApiKey);
  testBtn.addEventListener('click', function () {
    const parsed = aiAdminReadForm_();
    if (!parsed.ok) {
      showResult('error', parsed.error);
      toast(parsed.error, 'warn');
      return;
    }
    const url = String(parsed.value.workerUrl || '').trim().replace(/\/+$/, '');
    if (!url) {
      showResult('error', 'Hãy nhập URL Cloudflare Worker trước khi kiểm tra kết nối.');
      return;
    }
    if (!parsed.value.enabled) {
      showResult('warn', 'Trợ lý AI đang tắt trong biểu mẫu. Hãy tick “Bật trợ lý AI” nếu muốn kiểm tra gửi thử Gemini.');
      return;
    }
    showResult('warn', 'Đang lưu cấu hình và kiểm tra kết nối Worker + Gemini...');
    testBtn.disabled = true;
    applyFormAndSave(true).then(function (saved) {
      if (!saved) return null;
      return aiTestConnection_(url).then(function (data) {
        showResult('ok', 'Kết nối Worker + Gemini thành công!', 'Model phản hồi: ' + (data.model || AI_CONFIG.model) + '\nTrả lời thử: ' + data.reply);
        toast('Kết nối AI Assistant hoạt động.', 'ok');
      });
    }).catch(function (err) {
      const message = String((err && err.message) || err || 'Không kiểm tra được kết nối.');
      showResult('error', message);
      toast(message, 'error');
    }).then(function () {
      testBtn.disabled = false;
    });
  });

  if (resultEl && AI_STATE.adminResult) resultEl.innerHTML = aiAdminResultHtml_();
}
