// app-ai.js - Trợ lý AI (Cloudflare Worker + Gemini) và trang Quản trị > Quản lý AI Assistant.
// Cấu hình dùng chung lưu tại Firestore config/main.aiConfig; Gemini API key lưu tại Cloudflare KV (AI_CONFIG) qua Worker.

const AI_WORKER_URL = 'https://pv-cc-ai.tuan-tt01.workers.dev';
const AI_CONFIG_STORAGE = 'ccAiConfig_v1';
const AI_CHAT_STORAGE = 'ccAiChat_v1';
const AI_MODEL_SUGGESTIONS = [
  { id: 'gemini-3.5-flash-lite', label: 'gemini-3.5-flash-lite' },
  { id: 'gemini-3.1-flash-lite', label: 'gemini-3.1-flash-lite' },
  { id: 'gemini-3.8-flash', label: 'gemini-3.8-flash' }
];
const AI_MODEL_CUSTOM_VALUE = '__custom__';
const AI_MAX_HISTORY = 16;
const AI_MAX_MESSAGE_CHARS = 4000;
const AI_DEFAULT_CONFIG = {
  enabled: true,
  model: 'gemini-3.5-flash-lite',
  workerUrl: AI_WORKER_URL,
  systemPrompt: ''
};

function aiEsc_(value) {
  return String(value == null ? '' : value).replace(/[&<>"']/g, function (ch) {
    return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[ch];
  });
}

function aiNormalizeConfig_(cfg) {
  const src = cfg && typeof cfg === 'object' ? cfg : {};
  let workerUrl = String(src.workerUrl || '').trim().replace(/\/+$/, '');
  if (!/^https?:\/\/[^\s]+$/i.test(workerUrl)) workerUrl = AI_WORKER_URL;
  const modelRaw = String(src.model || '').trim();
  const model = /^[a-zA-Z0-9][a-zA-Z0-9._-]{0,80}$/.test(modelRaw) ? modelRaw : AI_DEFAULT_CONFIG.model;
  return {
    enabled: src.enabled !== false,
    model: model,
    workerUrl: workerUrl,
    systemPrompt: String(src.systemPrompt || '').slice(0, 2000)
  };
}

function readAiConfigFromLocalStorage() {
  try {
    const raw = localStorage.getItem(AI_CONFIG_STORAGE);
    return raw ? JSON.parse(raw) : null;
  } catch (e) {
    return null;
  }
}

function persistAiConfig_(cfg) {
  try {
    localStorage.setItem(AI_CONFIG_STORAGE, JSON.stringify(aiNormalizeConfig_(cfg)));
  } catch (e) { /* bỏ qua nếu trình duyệt chặn localStorage */ }
}

function aiLoadChatHistory_() {
  try {
    const raw = sessionStorage.getItem(AI_CHAT_STORAGE);
    if (!raw) return [];
    const arr = JSON.parse(raw);
    if (!Array.isArray(arr)) return [];
    return arr.filter(function (m) {
      return m && (m.role === 'user' || m.role === 'assistant') && typeof m.text === 'string' && m.text.trim();
    }).map(function (m) {
      return { role: m.role, text: m.text.slice(0, AI_MAX_MESSAGE_CHARS) };
    }).slice(-AI_MAX_HISTORY);
  } catch (e) {
    return [];
  }
}

function aiSaveChatHistory_() {
  try {
    sessionStorage.setItem(AI_CHAT_STORAGE, JSON.stringify(AI_CHAT_HISTORY.slice(-AI_MAX_HISTORY)));
  } catch (e) { /* bỏ qua */ }
}

let AI_CONFIG = aiNormalizeConfig_(readAiConfigFromLocalStorage() || AI_DEFAULT_CONFIG);
let AI_CHAT_HISTORY = aiLoadChatHistory_();
let AI_SENDING = false;
let AI_OPEN = false;
persistAiConfig_(AI_CONFIG);

// =====================================================================
// Cấu hình dùng chung
// =====================================================================
function getAiConfigForSync() {
  return aiNormalizeConfig_(AI_CONFIG);
}

// Áp dụng cấu hình từ Firestore (config/main hoặc trực tiếp object aiConfig).
function applyAiConfigFromServer(cfg) {
  if (!cfg || typeof cfg !== 'object') return;
  const src = cfg.aiConfig && typeof cfg.aiConfig === 'object' ? cfg.aiConfig : cfg;
  if (!('enabled' in src) && !('model' in src) && !('workerUrl' in src) && !('systemPrompt' in src)) return;
  AI_CONFIG = aiNormalizeConfig_(src);
  persistAiConfig_(AI_CONFIG);
  aiFillAdminForm_();
  aiRefreshWidgetVisibility_();
}

function aiWorkerUrl_() {
  return aiNormalizeConfig_(AI_CONFIG).workerUrl || AI_WORKER_URL;
}

function aiAdminWorkerUrl_() {
  const input = document.getElementById('aiCfgWorkerUrl');
  const raw = String((input && input.value) || AI_CONFIG.workerUrl || AI_WORKER_URL).trim().replace(/\/+$/, '');
  return /^https?:\/\/[^\s]+$/i.test(raw) ? raw : '';
}

function aiCurrentUser_() {
  try {
    const fb = window.firebase;
    if (!fb || typeof fb.auth !== 'function') return null;
    return fb.auth().currentUser || null;
  } catch (e) {
    return null;
  }
}

async function aiGetIdToken_() {
  const user = aiCurrentUser_();
  if (!user || typeof user.getIdToken !== 'function') return '';
  try {
    return await user.getIdToken();
  } catch (e) {
    return '';
  }
}

function aiUpdateAdminStateChip_() {
  const chip = document.getElementById('aiCfgStateChip');
  if (chip) {
    const on = AI_CONFIG.enabled !== false;
    chip.className = 'chip ' + (on ? 'chip-ok' : 'chip-danger');
    chip.textContent = on ? '● Trợ lý AI đang bật' : '● Trợ lý AI đang tắt';
  }
  const current = document.getElementById('aiCfgCurrent');
  if (current) {
    const cfg = aiNormalizeConfig_(AI_CONFIG);
    const promptPreview = cfg.systemPrompt
      ? aiEsc_(cfg.systemPrompt.slice(0, 180)) + (cfg.systemPrompt.length > 180 ? '…' : '')
      : '(trống)';
    current.innerHTML =
      '<div><strong>Đang áp dụng:</strong> ' + (cfg.enabled ? 'Bật' : 'Tắt') + '</div>' +
      '<div><strong>Worker URL:</strong> <code>' + aiEsc_(cfg.workerUrl) + '</code></div>' +
      '<div><strong>Model:</strong> <code>' + aiEsc_(cfg.model) + '</code></div>' +
      '<div><strong>Hướng dẫn bổ sung:</strong> ' + promptPreview + '</div>';
  }
}

function aiModelOptionsHtml_(selected) {
  const seen = {};
  let html = '';
  AI_MODEL_SUGGESTIONS.forEach(function (item) {
    seen[item.id] = true;
    html += '<option value="' + aiEsc_(item.id) + '"' + (item.id === selected ? ' selected' : '') + '>' + aiEsc_(item.label) + '</option>';
  });
  if (selected && !seen[selected]) {
    html += '<option value="' + aiEsc_(selected) + '" selected>' + aiEsc_(selected) + ' (đang dùng)</option>';
  }
  html += '<option value="' + AI_MODEL_CUSTOM_VALUE + '">✏️ Khác (tự nhập)…</option>';
  return html;
}

function aiSyncModelCustomVisibility_() {
  const select = document.getElementById('aiCfgModel');
  const customWrap = document.getElementById('aiCfgModelCustomWrap');
  const customInput = document.getElementById('aiCfgModelCustom');
  if (!select || !customWrap) return;
  const isCustom = select.value === AI_MODEL_CUSTOM_VALUE;
  customWrap.hidden = !isCustom;
  if (isCustom && customInput) {
    try { customInput.focus(); } catch (e) {}
  }
}

function aiFillAdminForm_() {
  const cfg = aiNormalizeConfig_(AI_CONFIG);
  const modelSelect = document.getElementById('aiCfgModel');
  if (modelSelect) {
    modelSelect.innerHTML = aiModelOptionsHtml_(cfg.model);
    if (!cfg.model || modelSelect.value !== cfg.model) modelSelect.value = AI_MODEL_SUGGESTIONS[0].id;
  }
  const customWrap = document.getElementById('aiCfgModelCustomWrap');
  if (customWrap) customWrap.hidden = true;
  const customInput = document.getElementById('aiCfgModelCustom');
  if (customInput) customInput.value = '';
  const enabledCheckbox = document.getElementById('aiCfgEnabled');
  if (enabledCheckbox) enabledCheckbox.checked = cfg.enabled;
  const workerUrlInput = document.getElementById('aiCfgWorkerUrl');
  if (workerUrlInput) workerUrlInput.value = cfg.workerUrl;
  const promptInput = document.getElementById('aiCfgPrompt');
  if (promptInput) promptInput.value = cfg.systemPrompt;
  aiUpdateAdminStateChip_();
}

// =====================================================================
// Widget Trợ lý AI
// =====================================================================
function aiWidgetHtml_() {
  return '<button type="button" class="ai-fab" id="aiFab" title="Mở Trợ lý AI" aria-label="Trợ lý AI" aria-expanded="false">' +
      '<span aria-hidden="true">🤖</span><span>Trợ lý AI</span>' +
    '</button>' +
    '<section class="ai-panel" id="aiPanel" role="dialog" aria-label="Trợ lý AI" hidden>' +
      '<div class="ai-head">' +
        '<div class="ai-title">' +
          '<span class="ai-badge" aria-hidden="true">🤖</span>' +
          '<span><strong>Trợ lý AI</strong><span class="ai-sub" id="aiSub">Phân tích báo cáo ticket</span></span>' +
        '</div>' +
        '<div class="ai-head-actions">' +
          '<button type="button" class="ai-icon-btn" id="aiClearBtn" title="Xoá hội thoại" aria-label="Xoá hội thoại">🗑</button>' +
          '<button type="button" class="ai-icon-btn" id="aiCloseBtn" title="Đóng" aria-label="Đóng">✕</button>' +
        '</div>' +
      '</div>' +
      '<div class="ai-messages" id="aiMessages"></div>' +
      '<form class="ai-form" id="aiForm" autocomplete="off">' +
        '<textarea id="aiChatInput" rows="1" maxlength="' + AI_MAX_MESSAGE_CHARS + '" placeholder="Hỏi về báo cáo ticket… (Enter để gửi, Shift+Enter xuống dòng)" aria-label="Câu hỏi cho Trợ lý AI"></textarea>' +
        '<button type="submit" class="btn btn-primary ai-send" id="aiSendBtn">Gửi</button>' +
      '</form>' +
      '<div class="ai-foot">AI có thể sai sót · Chỉ dùng dữ liệu báo cáo đang xem</div>' +
    '</section>';
}

function aiWelcomeHtml_() {
  const chips = [
    'Tóm tắt báo cáo ticket đang xem',
    'Ai có nhiều phiếu trễ nhất?',
    'Giải thích cách tính thưởng tháng này',
    'Lỗi nghiệp vụ nào phổ biến nhất?'
  ];
  return '<div class="ai-welcome">' +
    '<div class="ai-msg ai-msg-assistant">' +
      '<span class="ai-msg-role" aria-hidden="true">🤖</span>' +
      '<div class="ai-msg-body">Xin chào! Tôi là Trợ lý AI. Tôi đọc số liệu báo cáo ticket đang xem (KPI, SLA, phiếu trễ, ngành hàng, lỗi nghiệp vụ, tính thưởng) để trả lời câu hỏi của bạn. Hãy chọn gợi ý hoặc nhập câu hỏi bên dưới.</div>' +
    '</div>' +
    '<div class="ai-suggest">' +
      chips.map(function (text) {
        return '<button type="button" class="ai-chip" data-ai-suggest="' + aiEsc_(text) + '">' + aiEsc_(text) + '</button>';
      }).join('') +
    '</div>' +
  '</div>';
}

function aiEnsureRoot_() {
  let root = document.getElementById('aiRoot');
  if (!root) {
    root = document.createElement('div');
    root.id = 'aiRoot';
    document.body.appendChild(root);
  }
  return root;
}

function aiSetPanelOpen_(open) {
  AI_OPEN = !!open;
  const panel = document.getElementById('aiPanel');
  const fab = document.getElementById('aiFab');
  if (panel) panel.hidden = !AI_OPEN;
  if (fab) {
    fab.classList.toggle('is-open', AI_OPEN);
    fab.setAttribute('aria-expanded', AI_OPEN ? 'true' : 'false');
  }
  if (AI_OPEN) {
    const box = document.getElementById('aiMessages');
    if (box) box.scrollTop = box.scrollHeight;
    setTimeout(function () {
      const input = document.getElementById('aiChatInput');
      if (input) { try { input.focus(); } catch (e) {} }
    }, 60);
  }
}

function hideAiAssistant() {
  const root = document.getElementById('aiRoot');
  if (root) root.style.display = 'none';
  aiSetPanelOpen_(false);
}

function showAiAssistant() {
  if (!AI_CONFIG.enabled) { hideAiAssistant(); return; }
  if (!aiCurrentUser_()) { hideAiAssistant(); return; }
  const root = aiEnsureRoot_();
  if (!root.querySelector('.ai-fab')) { initAiWidget(); return; }
  root.style.display = '';
}

function aiRefreshWidgetVisibility_() {
  const root = document.getElementById('aiRoot');
  if (!root) return;
  if (!AI_CONFIG.enabled || !aiCurrentUser_()) {
    hideAiAssistant();
    return;
  }
  root.style.display = '';
}

function aiRenderChatHistory_() {
  const box = document.getElementById('aiMessages');
  if (!box) return;
  box.innerHTML = '';
  if (!AI_CHAT_HISTORY.length) {
    box.innerHTML = aiWelcomeHtml_();
    return;
  }
  AI_CHAT_HISTORY.forEach(function (msg) { aiAppendMessage_(msg.role, msg.text); });
}

function aiAppendMessage_(role, text) {
  const box = document.getElementById('aiMessages');
  if (!box) return null;
  const welcome = box.querySelector('.ai-welcome');
  if (welcome) welcome.remove();
  const wrap = document.createElement('div');
  wrap.className = 'ai-msg ' + (role === 'user' ? 'ai-msg-user' : 'ai-msg-assistant');
  const roleEl = document.createElement('span');
  roleEl.className = 'ai-msg-role';
  roleEl.setAttribute('aria-hidden', 'true');
  roleEl.textContent = role === 'user' ? '🧑' : '🤖';
  const body = document.createElement('div');
  body.className = 'ai-msg-body';
  body.textContent = String(text == null ? '' : text);
  wrap.appendChild(roleEl);
  wrap.appendChild(body);
  box.appendChild(wrap);
  box.scrollTop = box.scrollHeight;
  return wrap;
}

function aiShowTyping_() {
  const box = document.getElementById('aiMessages');
  if (!box) return;
  const wrap = document.createElement('div');
  wrap.className = 'ai-msg ai-msg-assistant ai-typing';
  wrap.id = 'aiTyping';
  wrap.innerHTML = '<span class="ai-msg-role" aria-hidden="true">🤖</span>' +
    '<div class="ai-msg-body"><span class="ai-dots" aria-hidden="true"><span></span><span></span><span></span></span><span>Đang suy nghĩ…</span></div>';
  box.appendChild(wrap);
  box.scrollTop = box.scrollHeight;
}

function aiRemoveTyping_() {
  const el = document.getElementById('aiTyping');
  if (el) el.remove();
}

function aiShowError_(text) {
  const box = document.getElementById('aiMessages');
  if (!box) return;
  const el = document.createElement('div');
  el.className = 'ai-error';
  el.textContent = String(text == null ? '' : text);
  box.appendChild(el);
  box.scrollTop = box.scrollHeight;
}

function aiPushHistory_(role, text) {
  AI_CHAT_HISTORY.push({ role: role, text: String(text || '') });
  if (AI_CHAT_HISTORY.length > AI_MAX_HISTORY) AI_CHAT_HISTORY = AI_CHAT_HISTORY.slice(-AI_MAX_HISTORY);
  aiSaveChatHistory_();
}

function aiClearChat_() {
  AI_CHAT_HISTORY = [];
  try { sessionStorage.removeItem(AI_CHAT_STORAGE); } catch (e) {}
  const box = document.getElementById('aiMessages');
  if (box) { box.innerHTML = aiWelcomeHtml_(); box.scrollTop = 0; }
}

function aiUpdateInputHeight_() {
  const input = document.getElementById('aiChatInput');
  if (!input) return;
  input.style.height = 'auto';
  input.style.height = Math.min(110, Math.max(42, input.scrollHeight || 42)) + 'px';
}

// Khởi tạo widget AI (gọi sau khi đăng nhập / vào dashboard).
function initAiWidget() {
  const root = aiEnsureRoot_();
  root.innerHTML = aiWidgetHtml_();
  root.style.display = '';

  const fab = document.getElementById('aiFab');
  const panel = document.getElementById('aiPanel');
  const messagesBox = document.getElementById('aiMessages');
  const form = document.getElementById('aiForm');
  const input = document.getElementById('aiChatInput');
  const closeBtn = document.getElementById('aiCloseBtn');
  const clearBtn = document.getElementById('aiClearBtn');

  if (fab) fab.addEventListener('click', function () { aiSetPanelOpen_(!AI_OPEN); });
  if (closeBtn) closeBtn.addEventListener('click', function () { aiSetPanelOpen_(false); });
  if (clearBtn) clearBtn.addEventListener('click', function () { aiClearChat_(); });
  if (form) form.addEventListener('submit', function (event) { aiSendMessage_(event); });
  if (input) {
    input.addEventListener('keydown', function (event) {
      if (event.key === 'Enter' && !event.shiftKey) {
        event.preventDefault();
        aiSendMessage_(event);
      }
    });
    input.addEventListener('input', aiUpdateInputHeight_);
  }
  if (messagesBox) {
    messagesBox.addEventListener('click', function (event) {
      const target = event.target;
      const chip = target && target.closest ? target.closest('[data-ai-suggest]') : null;
      if (!chip) return;
      const text = chip.getAttribute('data-ai-suggest') || '';
      if (!text || !input) return;
      input.value = text;
      aiUpdateInputHeight_();
      aiSendMessage_();
    });
  }
  if (panel) panel.hidden = !AI_OPEN;
  aiRenderChatHistory_();
  aiRefreshWidgetVisibility_();
  return root;
}

// =====================================================================
// Gửi / nhận chat với Worker
// =====================================================================
async function aiRequestChat_(messages, context, workerUrlOverride) {
  const workerUrl = workerUrlOverride || aiWorkerUrl_();
  const idToken = await aiGetIdToken_();
  if (!idToken) {
    return { ok: false, code: 'not_signed_in', message: 'Bạn cần đăng nhập Firebase trước khi dùng Trợ lý AI.' };
  }
  const controller = typeof AbortController === 'function' ? new AbortController() : null;
  const timer = controller ? setTimeout(function () { controller.abort(); }, 60000) : null;
  try {
    const resp = await fetch(workerUrl + '/api/chat', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'Authorization': 'Bearer ' + idToken
      },
      body: JSON.stringify({ messages: messages || [], context: context || {} }),
      signal: controller ? controller.signal : undefined
    });
    let data = null;
    try { data = await resp.json(); } catch (e) { data = null; }
    if (!resp.ok) {
      return {
        ok: false,
        code: (data && (data.error || data.code)) || ('http_' + resp.status),
        status: resp.status,
        message: (data && (data.message || data.error)) || ('Worker báo lỗi HTTP ' + resp.status + '.')
      };
    }
    if (data && data.ok && data.reply) {
      return { ok: true, reply: String(data.reply), model: String(data.model || '') };
    }
    return {
      ok: false,
      code: 'empty_reply',
      message: (data && (data.message || data.error)) || 'AI không trả lời được.'
    };
  } catch (err) {
    if (err && err.name === 'AbortError') {
      return { ok: false, code: 'timeout', message: 'AI phản hồi quá 60 giây. Vui lòng thử lại.' };
    }
    return {
      ok: false,
      code: 'network',
      message: 'Không kết nối được Worker: ' + (err && err.message ? err.message : 'lỗi mạng')
    };
  } finally {
    if (timer) clearTimeout(timer);
  }
}

// Gửi tin nhắn người dùng (từ form hoặc chip gợi ý).
async function aiSendMessage_(event) {
  if (event && typeof event.preventDefault === 'function') event.preventDefault();
  if (AI_SENDING) return;
  const input = document.getElementById('aiChatInput');
  const text = String((input && input.value) || '').trim().slice(0, AI_MAX_MESSAGE_CHARS);
  if (!text) { if (input) input.focus(); return; }
  if (!AI_CONFIG.enabled) {
    aiShowError_('Trợ lý AI đang tắt trong cấu hình quản trị.');
    return;
  }
  if (!aiCurrentUser_()) {
    aiShowError_('Bạn cần đăng nhập trước khi dùng Trợ lý AI.');
    return;
  }

  AI_SENDING = true;
  const sendBtn = document.getElementById('aiSendBtn');
  if (sendBtn) sendBtn.disabled = true;
  if (input) { input.value = ''; aiUpdateInputHeight_(); }

  aiAppendMessage_('user', text);
  aiPushHistory_('user', text);
  aiShowTyping_();

  const context = buildAiReportContext_();
  const messages = AI_CHAT_HISTORY.slice(-AI_MAX_HISTORY);
  const result = await aiRequestChat_(messages, context);
  aiRemoveTyping_();

  if (result.ok) {
    const reply = String(result.reply || '').trim();
    aiAppendMessage_('assistant', reply);
    aiPushHistory_('assistant', reply);
    const sub = document.getElementById('aiSub');
    if (sub && result.model) sub.textContent = 'Model: ' + result.model;
  } else {
    aiShowError_(result.message || 'Không gửi được câu hỏi tới Trợ lý AI.');
  }

  AI_SENDING = false;
  if (sendBtn) sendBtn.disabled = false;
  if (input) input.focus();
}

// Tóm tắt số liệu báo cáo đang xem (compact - không gửi toàn bộ ticket thô).
function buildAiReportContext_() {
  const context = { generatedAt: new Date().toISOString(), filters: {}, dataReady: false };
  try {
    const st = (typeof state !== 'undefined' && state) ? state : {};
    const filters = st.filters || {};
    const monthFilter = filters.month || 'all';
    context.filters = {
      month: monthFilter,
      monthLabel: (typeof filterLabel === 'function') ? filterLabel(monthFilter) : monthFilter,
      type: filters.type && filters.type !== 'all' ? filters.type : 'all',
      sla: filters.sla && filters.sla !== 'all' ? filters.sla : 'all'
    };
    if (!st.data || !Array.isArray(st.data.tickets) || !st.data.tickets.length) {
      context.note = 'Dashboard chưa có dữ liệu ticket nào được tải.';
      return context;
    }
    const model = (typeof getReportModel === 'function') ? getReportModel() : null;
    if (!model) {
      context.note = 'Chưa dựng được mô hình báo cáo.';
      return context;
    }
    const analysis = model.analysis || {};
    const counted = analysis.counted || {};
    const errors = Array.isArray(analysis.errors) ? analysis.errors : [];
    const errorSummary = {};
    errors.forEach(function (e) {
      const key = String((e && e.side) || 'Khác') + ' - ' + String((e && e.reason) || 'Không rõ');
      errorSummary[key] = (errorSummary[key] || 0) + 1;
    });
    const slaLabels = (typeof SLA_LABELS !== 'undefined' && Array.isArray(SLA_LABELS)) ? SLA_LABELS : [];
    const settings = (typeof SETTINGS !== 'undefined' && SETTINGS) ? SETTINGS : {};

    context.dataReady = true;
    context.summary = {
      totalRows: (model.tickets || []).length,
      activeTickets: (model.activeTickets || []).length,
      metrics: model.metrics || {},
      slaThreshold: (typeof lateLabel === 'function') ? lateLabel() : '',
      counted: {
        total: Number(counted.total) || 0,
        late: Number(counted.late) || 0,
        onTimeUnder1h: Number(counted.under1h) || 0,
        unknown: Number(counted.unknown) || 0,
        lateRatePercent: counted.total ? Math.round((Number(counted.late) || 0) / Number(counted.total) * 1000) / 10 : 0
      },
      byStatus: (model.byStatus || []).map(function (s) {
        return { status: s.label || s.id || '', count: Number(s.value) || 0 };
      }),
      slaBuckets: slaLabels.map(function (label, i) {
        return { bucket: label, count: Number((analysis.sla || [])[i]) || 0 };
      }),
      categories: (model.catGroups || []).map(function (g) {
        return { category: g.label || g.category || '', total: Number((g.values || [])[0]) || 0, late: Number((g.values || [])[1]) || 0 };
      }),
      sources: ((model.sourceStats && model.sourceStats.groups) || []).filter(function (g) {
        return Number(g.total) > 0;
      }).map(function (g) {
        return { source: g.name, total: Number(g.total) || 0 };
      }),
      closeStatuses: (model.closeGroups || []).map(function (g) {
        return { status: g.label || '', total: Number((g.values || [])[0]) || 0, late: Number((g.values || [])[1]) || 0 };
      }),
      monthlyTrend: (model.comboGroups || []).map(function (g) {
        return { month: g.label || '', tickets: Number(g.count) || 0, lateRatePercent: Number(g.rate) || 0 };
      }),
      errorsTotal: errors.length,
      errorsByType: Object.keys(errorSummary).map(function (k) { return { type: k, count: errorSummary[k] }; }),
      errorsSample: errors.slice(0, 8).map(function (e) {
        return { code: e.code, person: e.person, side: e.side, reason: e.reason };
      }),
      excludedCount: (analysis.excludedList || []).length,
      overriddenCount: (analysis.overrideList || []).length,
      lateTicketsTotal: (model.lateTickets || []).length,
      lateTicketsTop: (model.lateTickets || []).slice(0, 10).map(function (t) {
        return { code: t.code, assignee: t.assignee, durationHours: typeof t.durationHours === 'number' ? t.durationHours : null, status: t.status };
      }),
      bonusPoolTotal: Number(analysis.pool) || 0,
      bonusRows: (analysis.bonusRows || []).map(function (r) {
        return {
          name: r.name, tickets: r.tickets, basePoints: r.base, keywordErrors: r.errors, conductCount: r.conductCount,
          deductPoints: r.tru, netPoints: r.xet, rank: r.rank, factor: r.he, bonusPoints: r.diemThuong, bonusMoney: r.tien
        };
      }),
      managerRows: (analysis.managerRows || []).map(function (r) {
        return { name: r.name, tickets: r.tickets, basePoints: r.base, keywordErrors: r.errors, conductCount: r.conductCount, deductPoints: r.tru, netPoints: r.xet };
      })
    };
    context.settings = {
      lateThresholdMinutes: (typeof lateMinutesThreshold === 'function') ? lateMinutesThreshold() : null,
      pointsPerTicket: settings.pointsPerTicket,
      pointsTransferred: settings.pointsTransferred,
      poolPerTicket: settings.poolPerTicket,
      factorA: settings.factorA,
      factorB: settings.factorB,
      factorC: settings.factorC
    };
  } catch (err) {
    context.note = 'Không đọc được dữ liệu báo cáo: ' + (err && err.message ? err.message : 'lỗi không xác định');
  }
  return context;
}

// =====================================================================
// Trang Quản trị > Quản lý AI Assistant
// =====================================================================
function aiRenderStatus_(containerId, items) {
  const box = document.getElementById(containerId);
  if (!box) return;
  box.innerHTML = (items || []).map(function (item) {
    const tone = item.tone || 'info';
    const chipClass = tone === 'ok' ? 'chip-ok' : tone === 'error' ? 'chip-danger' : tone === 'warn' ? 'chip-warn' : '';
    return '<div class="ai-cfg-status-line">' +
      '<span class="chip ' + chipClass + '">' + aiEsc_(item.label || '') + '</span>' +
      '<div>' + (item.html || aiEsc_(item.text || '')) + '</div>' +
    '</div>';
  }).join('');
}

function aiUpdateHealthChip_(ok, text) {
  const chip = document.getElementById('aiCfgHealthChip');
  if (!chip) return;
  chip.className = 'chip ' + (ok ? 'chip-ok' : 'chip-danger');
  chip.textContent = text || (ok ? '● Worker online' : '● Worker lỗi');
}

function aiAdminPageHtml() {
  const cfg = aiNormalizeConfig_(AI_CONFIG);
  return '<div class="page-head">' +
      '<div><span class="eyebrow">Quản trị</span>' +
        '<h1>Quản lý AI Assistant</h1>' +
        '<p class="muted small" style="margin:0">Cấu hình Trợ lý AI dùng chung cho toàn bộ dashboard: bật/tắt, Cloudflare Worker, model dự phòng, hướng dẫn bổ sung và Gemini API key.</p></div>' +
      '<div class="page-head-actions"><span class="chip ' + (cfg.enabled ? 'chip-ok' : 'chip-danger') + '" id="aiCfgStateChip">' + (cfg.enabled ? '● Trợ lý AI đang bật' : '● Trợ lý AI đang tắt') + '</span></div>' +
    '</div>' +

    '<div class="panel">' +
      '<div class="panel-head"><h3>⚙️ Cấu hình chung</h3><span class="chip">Firestore config/main.aiConfig</span></div>' +
      '<p class="small muted" style="margin:0 0 10px">Cấu hình này áp dụng cho mọi người dùng dashboard. Người dùng khác chỉ cần tải lại trang (F5) sau khi lưu.</p>' +
      '<div class="ai-cfg-grid">' +
        '<div class="ai-cfg-check ai-cfg-full">' +
          '<input type="checkbox" id="aiCfgEnabled"' + (cfg.enabled ? ' checked' : '') + '>' +
          '<label for="aiCfgEnabled" style="cursor:pointer"><strong>Bật Trợ lý AI</strong><br><span class="small muted">Bỏ tick để ẩn nút Trợ lý AI trên dashboard và chặn chat từ Worker.</span></label>' +
        '</div>' +
        '<div class="ai-cfg-field">' +
          '<label class="small" for="aiCfgWorkerUrl">URL Cloudflare Worker</label>' +
          '<input type="text" id="aiCfgWorkerUrl" inputmode="url" autocomplete="off" spellcheck="false" placeholder="' + aiEsc_(AI_WORKER_URL) + '" value="' + aiEsc_(cfg.workerUrl) + '">' +
          '<span class="small muted">VD: ' + aiEsc_(AI_WORKER_URL) + ' (không có dấu / ở cuối)</span>' +
        '</div>' +
        '<div class="ai-cfg-field">' +
          '<span class="small">Model ưu tiên · Cloudflare Workers AI</span>' +
          '<code>@cf/google/gemma-4-26b-a4b-it</code>' +
          '<label class="small" for="aiCfgModel">Model Gemini dự phòng</label>' +
          '<select id="aiCfgModel">' + aiModelOptionsHtml_(cfg.model) + '</select>' +
          '<div id="aiCfgModelCustomWrap" hidden>' +
            '<input type="text" id="aiCfgModelCustom" autocomplete="off" spellcheck="false" placeholder="Nhập tên model khác, VD: gemini-3.8-flash" style="margin-top:6px">' +
          '</div>' +
          '<span class="small muted">Chỉ áp dụng khi Worker dùng Gemini dự phòng. Model thực tế hiển thị trong kết quả thử chat.</span>' +
        '</div>' +
        '<div class="ai-cfg-field ai-cfg-full">' +
          '<label class="small" for="aiCfgPrompt">Hướng dẫn bổ sung (system prompt)</label>' +
          '<textarea id="aiCfgPrompt" rows="4" maxlength="2000" placeholder="VD: Ưu tiên giải thích ngắn gọn, nêu rõ số liệu theo tháng...">' + aiEsc_(cfg.systemPrompt) + '</textarea>' +
          '<span class="small muted">Tối đa 2000 ký tự. Không ghi đè các quy tắc bảo mật mặc định của Worker.</span>' +
        '</div>' +
      '</div>' +
      '<div class="ai-cfg-actions">' +
        '<button type="button" class="btn btn-primary" id="aiCfgSave">💾 Lưu cấu hình</button>' +
        '<button type="button" class="btn btn-secondary" id="aiCfgReload">↻ Tải lại từ máy chủ</button>' +
        '<button type="button" class="btn btn-secondary" id="aiCfgOpenChat">🤖 Mở thử Trợ lý AI</button>' +
        '<span class="small muted" id="aiCfgSaveMsg"></span>' +
      '</div>' +
    '</div>' +

    '<div class="panel">' +
      '<div class="panel-head"><h3>🔑 Gemini API key</h3><span class="chip">Cloudflare KV · AI_CONFIG</span></div>' +
      '<p class="small muted" style="margin:0 0 10px">Dán API key Gemini (dạng <code>AIzaSy…</code>) để Worker dùng gọi Gemini API. Key được lưu trong Cloudflare KV, <strong>không</strong> lưu ở Firestore hay trình duyệt.</p>' +
      '<div class="ai-cfg-field">' +
        '<label class="small" for="aiCfgApiKey">Gemini API key</label>' +
        '<div style="display:flex;gap:8px;align-items:center">' +
          '<input type="password" id="aiCfgApiKey" autocomplete="new-password" spellcheck="false" placeholder="AIzaSy..." style="flex:1;min-width:0">' +
          '<button type="button" class="btn btn-secondary btn-sm" id="aiCfgShowKey">Hiện</button>' +
        '</div>' +
        '<span class="small muted">Chỉ quản trị viên mới lưu được key. Key đã lưu sẽ không hiển thị lại vì lý do bảo mật.</span>' +
      '</div>' +
      '<div class="ai-cfg-actions">' +
        '<button type="button" class="btn btn-primary" id="aiCfgSaveKey">💾 Lưu API key Gemini</button>' +
      '</div>' +
      '<div class="ai-cfg-status" id="aiCfgKeyMsg"></div>' +
    '</div>' +

    '<div class="panel">' +
      '<div class="panel-head"><h3>📡 Trạng thái Worker &amp; kiểm tra</h3><span class="chip" id="aiCfgHealthChip">Chưa kiểm tra</span></div>' +
      '<div class="ai-cfg-notes ai-cfg-current" id="aiCfgCurrent" style="list-style:none;padding-left:0;margin-bottom:10px"></div>' +
      '<div class="ai-cfg-actions">' +
        '<button type="button" class="btn btn-secondary" id="aiCfgTest">🔌 Kiểm tra kết nối &amp; thử chat</button>' +
        '<span class="small muted">Gọi <code>/health</code> rồi thử một câu hỏi ngắn qua <code>/api/chat</code> (tốn 1 lượt giới hạn/phút).</span>' +
      '</div>' +
      '<div class="ai-cfg-status" id="aiCfgTestMsg"></div>' +
    '</div>' +

    '<div class="panel">' +
      '<div class="panel-head"><h3>📘 Hướng dẫn nhanh</h3></div>' +
      '<ol class="ai-cfg-notes">' +
        "<li><strong>Bước 1 - Kiểm tra:</strong> bấm <strong>Kiểm tra kết nối &amp; thử chat</strong>. Kết quả <strong>Chat OK</strong> hiển thị model đang trả lời. Khi dùng Cloudflare Workers AI, model hiện tại là <code>@cf/google/gemma-4-26b-a4b-it</code>.</li>" +
        "<li><strong>Bước 2 - Mở trợ lý:</strong> vào báo cáo cần xem, chọn bộ lọc phù hợp rồi bấm <strong>Trợ lý AI</strong> ở góc dưới bên phải.</li>" +
        "<li><strong>Bước 3 - Đặt câu hỏi:</strong> hỏi về số liệu báo cáo đang xem, ví dụ “Ai có nhiều phiếu trễ nhất?”. Xem lại số liệu gốc khi cần xác nhận.</li>" +
        "<li><strong>Hạn mức:</strong> xem mục bên dưới. Nếu hết hạn mức miễn phí, có thể cần chờ đến 07:00 giờ Việt Nam hôm sau.</li>" +
        "<li><strong>Lưu ý:</strong> dùng tài khoản công ty đã được cấp quyền trong <em>Người dùng truy cập</em>. Nếu trợ lý đã hoạt động, không cần lưu lại cấu hình mỗi lần mở dashboard.</li>" +
      '</ol>' +
    '</div>' +

    "<div class=\"panel\">" +
    "<div class=\"panel-head\"><h3>📊 Hạn mức AI miễn phí mỗi ngày</h3></div>" +
    "<p class=\"small muted\">Khi dùng Cloudflare Workers AI (Gemma), gói miễn phí có 10.000 Neurons/ngày, dùng chung cho tài khoản Cloudflare. Hạn mức đặt lại lúc 07:00 giờ Việt Nam (00:00 UTC).</p>" +
    "<ul class=\"ai-cfg-notes\">" +
    "<li>Chi phí mỗi lượt phụ thuộc số token đầu vào và đầu ra, gồm hướng dẫn, dữ liệu báo cáo và lịch sử chat.</li>" +
    "<li>Ước tính với Gemma: 1.000 token vào + 500 token ra khoảng 440 lượt/ngày; 5.000 + 1.000 khoảng 137 lượt; 10.000 + 1.000 khoảng 84 lượt; 20.000 + 1.600 khoảng 44 lượt.</li>" +
    "<li>Số lượt thực tế có thể thay đổi theo model và mức sử dụng chung. Khi hết hạn mức miễn phí, hãy chờ đến 07:00 hôm sau. Gói trả phí có thể phát sinh phí vượt mức.</li>" +
    "<li>Xem <a href=\"https://developers.cloudflare.com/workers-ai/platform/pricing/\" target=\"_blank\" rel=\"noopener noreferrer\">bảng giá Cloudflare Workers AI</a> để kiểm tra mức hiện hành.</li>" +
    "</ul>" +
    "</div>";
}

function aiFetchWorkerHealth_(workerUrl) {
  return fetch(workerUrl + '/health', { method: 'GET' })
    .then(function (resp) {
      return resp.json().catch(function () { return null; }).then(function (data) {
        if (!resp.ok) {
          return { ok: false, status: resp.status, data: data, message: (data && (data.message || data.error)) || ('HTTP ' + resp.status) };
        }
        if (!data || !data.ok) {
          return { ok: false, status: resp.status, data: data, message: 'Phản hồi không hợp lệ.' };
        }
        return { ok: true, status: resp.status, data: data, message: '' };
      });
    })
    .catch(function (err) {
      return {
        ok: false, status: 0, data: null,
        message: 'Không kết nối được Worker: ' + (err && err.message ? err.message : 'lỗi mạng') + ' (kiểm tra URL Worker / mạng / CORS).'
      };
    });
}

async function aiAutoCheckHealth_() {
  const workerUrl = aiAdminWorkerUrl_();
  if (!workerUrl) { aiUpdateHealthChip_(false, '● URL không hợp lệ'); return; }
  const health = await aiFetchWorkerHealth_(workerUrl);
  aiUpdateHealthChip_(!!health.ok);
  const box = document.getElementById('aiCfgTestMsg');
  if (!box || box.innerHTML.trim()) return;
  if (health.ok) {
    const svc = health.data || {};
    aiRenderStatus_('aiCfgTestMsg', [{
      tone: svc.configured ? 'ok' : 'warn',
      label: 'Worker',
      text: 'Kết nối OK (service: ' + (svc.service || '?') + ', configured: ' + (svc.configured ? 'true' : 'false') + '). Bấm "Kiểm tra kết nối & thử chat" để thử hỏi AI.'
    }]);
  } else {
    aiRenderStatus_('aiCfgTestMsg', [{ tone: 'error', label: 'Worker', text: 'Chưa kết nối được: ' + health.message }]);
  }
}

function aiSaveAdminConfig_() {
  const enabled = !!(document.getElementById('aiCfgEnabled') || {}).checked;
  const rawUrl = String((document.getElementById('aiCfgWorkerUrl') || {}).value || '').trim().replace(/\/+$/, '');
  const modelSelect = document.getElementById('aiCfgModel');
  const selectedModel = String((modelSelect && modelSelect.value) || '').trim();
  const model = (selectedModel === AI_MODEL_CUSTOM_VALUE
    ? String((document.getElementById('aiCfgModelCustom') || {}).value || '')
    : selectedModel).trim();
  const systemPrompt = String((document.getElementById('aiCfgPrompt') || {}).value || '').trim().slice(0, 2000);
  const msg = document.getElementById('aiCfgSaveMsg');
  const setMsg = function (text, isError) {
    if (!msg) return;
    msg.textContent = text || '';
    msg.style.color = isError ? '#b91c1c' : '#166534';
  };

  if (!/^https?:\/\/[^\s]+$/i.test(rawUrl)) {
    setMsg('URL Worker không hợp lệ. VD: ' + AI_WORKER_URL, true);
    return;
  }
  try {
    const parsed = new URL(rawUrl);
    if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') throw new Error('protocol');
  } catch (e) {
    setMsg('URL Worker không hợp lệ. VD: ' + AI_WORKER_URL, true);
    return;
  }
  if (!/^[a-zA-Z0-9][a-zA-Z0-9._-]{0,80}$/.test(model)) {
    setMsg(selectedModel === AI_MODEL_CUSTOM_VALUE
      ? 'Hãy nhập tên model hợp lệ (chỉ chữ, số, dấu . _ -).'
      : 'Tên model không hợp lệ (chỉ chữ, số, dấu . _ -).', true);
    if (selectedModel === AI_MODEL_CUSTOM_VALUE) {
      const customInput = document.getElementById('aiCfgModelCustom');
      if (customInput) { try { customInput.focus(); } catch (e) {} }
    }
    return;
  }

  const next = aiNormalizeConfig_({ enabled: enabled, model: model, workerUrl: rawUrl, systemPrompt: systemPrompt });
  const btn = document.getElementById('aiCfgSave');
  if (btn) btn.disabled = true;
  setMsg('Đang lưu...', false);

  const database = (typeof db !== 'undefined' && db) ? db : firebase.firestore();
  return database.collection('config').doc('main').set({
    aiConfig: next,
    savedAt: new Date().toISOString()
  }, { merge: true }).then(function () {
    AI_CONFIG = next;
    persistAiConfig_(next);
    aiFillAdminForm_();
    aiRefreshWidgetVisibility_();
    setMsg('✅ Đã lưu cấu hình lúc ' + new Date().toLocaleTimeString('vi-VN') + '.', false);
    if (typeof toast === 'function') toast('Đã lưu cấu hình AI Assistant.', 'ok');
  }).catch(function (err) {
    setMsg('Lỗi lưu Firestore: ' + (err && err.message ? err.message : 'không xác định'), true);
    if (typeof toast === 'function') toast('Không lưu được cấu hình AI Assistant.', 'error');
  }).then(function () {
    if (btn) btn.disabled = false;
  });
}

function aiReloadAdminConfig_() {
  const msg = document.getElementById('aiCfgSaveMsg');
  if (msg) { msg.style.color = ''; msg.textContent = 'Đang tải lại từ Firestore...'; }
  const database = (typeof db !== 'undefined' && db) ? db : firebase.firestore();
  return database.collection('config').doc('main').get().then(function (snap) {
    const data = snap.exists ? snap.data() : null;
    if (data && data.aiConfig) {
      applyAiConfigFromServer(data);
      if (msg) { msg.style.color = '#166534'; msg.textContent = '✅ Đã tải cấu hình từ Firestore.'; }
    } else {
      aiFillAdminForm_();
      if (msg) { msg.style.color = ''; msg.textContent = 'Chưa có aiConfig trên Firestore - đang dùng mặc định.'; }
    }
  }).catch(function (err) {
    if (msg) { msg.style.color = '#b91c1c'; msg.textContent = 'Không đọc được Firestore: ' + (err && err.message ? err.message : 'lỗi'); }
  });
}

async function aiSaveApiKey_() {
  const keyInput = document.getElementById('aiCfgApiKey');
  const key = String((keyInput && keyInput.value) || '').trim();
  const btn = document.getElementById('aiCfgSaveKey');
  if (!key) {
    aiRenderStatus_('aiCfgKeyMsg', [{ tone: 'warn', label: 'Thiếu key', text: 'Hãy dán Gemini API key vào ô trên.' }]);
    return;
  }
  if (key.length < 8 || key.length > 4000 || /\s/.test(key)) {
    aiRenderStatus_('aiCfgKeyMsg', [{ tone: 'error', label: 'Không hợp lệ', text: 'API key phải dài 8-4000 ký tự và không chứa khoảng trắng.' }]);
    return;
  }
  const workerUrl = aiAdminWorkerUrl_();
  if (!workerUrl) {
    aiRenderStatus_('aiCfgKeyMsg', [{ tone: 'error', label: 'Thiếu URL', text: 'Chưa có URL Cloudflare Worker hợp lệ trong Cấu hình chung.' }]);
    return;
  }
  if (btn) btn.disabled = true;
  aiRenderStatus_('aiCfgKeyMsg', [{ tone: 'info', label: 'Đang lưu', text: 'Đang gửi API key tới Worker...' }]);
  try {
    const idToken = await aiGetIdToken_();
    if (!idToken) {
      aiRenderStatus_('aiCfgKeyMsg', [{ tone: 'error', label: 'Chưa đăng nhập', text: 'Phiên đăng nhập Firebase không hợp lệ. Hãy tải lại trang và đăng nhập lại.' }]);
      return;
    }
    const resp = await fetch(workerUrl + '/api/config', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'Authorization': 'Bearer ' + idToken },
      body: JSON.stringify({ apiKey: key })
    });
    let data = null;
    try { data = await resp.json(); } catch (e) { data = null; }
    if (resp.ok && data && data.ok) {
      if (keyInput) keyInput.value = '';
      aiRenderStatus_('aiCfgKeyMsg', [{ tone: 'ok', label: 'Thành công', text: 'Đã lưu Gemini API key trên Cloudflare Worker (KV AI_CONFIG). Bấm "Kiểm tra kết nối & thử chat" để xác nhận.' }]);
      if (typeof toast === 'function') toast('Đã lưu API key Gemini.', 'ok');
    } else {
      const message = (data && (data.message || data.error)) || ('Worker phản hồi HTTP ' + resp.status + '.');
      aiRenderStatus_('aiCfgKeyMsg', [{ tone: 'error', label: 'Thất bại (' + resp.status + ')', text: message }]);
    }
  } catch (err) {
    aiRenderStatus_('aiCfgKeyMsg', [{
      tone: 'error', label: 'Lỗi kết nối',
      html: 'Không gọi được Worker: ' + aiEsc_(err && err.message ? err.message : 'lỗi mạng') + '. Kiểm tra URL Worker, mạng và cấu hình CORS (origin GitHub Pages).'
    }]);
  } finally {
    if (btn) btn.disabled = false;
  }
}

async function aiTestConnection_() {
  const btn = document.getElementById('aiCfgTest');
  const workerUrl = aiAdminWorkerUrl_();
  if (!workerUrl) {
    aiRenderStatus_('aiCfgTestMsg', [{ tone: 'error', label: 'URL không hợp lệ', text: 'Kiểm tra lại URL Cloudflare Worker trong mục Cấu hình chung.' }]);
    return;
  }
  if (btn) btn.disabled = true;
  const items = [];
  aiUpdateHealthChip_(false, '● Đang kiểm tra…');
  aiRenderStatus_('aiCfgTestMsg', [{ tone: 'info', label: 'Đang kiểm tra', text: 'Đang gọi ' + workerUrl + '/health ...' }]);
  try {
    const health = await aiFetchWorkerHealth_(workerUrl);
    if (!health.ok) {
      items.push({ tone: 'error', label: 'Worker', text: 'Không phản hồi hợp lệ: ' + health.message });
      aiRenderStatus_('aiCfgTestMsg', items);
      aiUpdateHealthChip_(false);
      return;
    }
    const svc = health.data || {};
    items.push({ tone: 'ok', label: 'Worker', text: 'Kết nối OK (service: ' + (svc.service || '?') + ').' });
    items.push({
      tone: svc.configured ? 'ok' : 'warn',
      label: 'Cấu hình',
      text: svc.configured ? 'Worker đã có đủ biến môi trường/KV cần thiết.' : 'Worker chưa cấu hình đủ (kiểm tra secret GEMINI_API_KEY / FIREBASE_API_KEY / KV AI_CONFIG).'
    });
    aiRenderStatus_('aiCfgTestMsg', items.concat([{ tone: 'info', label: 'Thử chat', text: 'Đang gửi một câu hỏi ngắn tới /api/chat...' }]));
    const result = await aiRequestChat_([{ role: 'user', text: 'Xin chào, hãy trả lời ngắn gọn: OK' }], { test: true }, workerUrl);
    if (result.ok) {
      items.push({
        tone: 'ok', label: 'Chat OK',
        html: 'Model <code>' + aiEsc_(result.model || AI_CONFIG.model) + '</code> trả lời: "' + aiEsc_(String(result.reply).slice(0, 200)) + '"'
      });
      aiUpdateHealthChip_(true, '● Worker online');
    } else {
      items.push({ tone: 'error', label: 'Chat lỗi', text: result.message || 'Không rõ lỗi' });
      aiUpdateHealthChip_(true, '● Worker online (chat lỗi)');
    }
    aiRenderStatus_('aiCfgTestMsg', items);
  } catch (err) {
    items.push({ tone: 'error', label: 'Lỗi', text: err && err.message ? err.message : 'không xác định' });
    aiRenderStatus_('aiCfgTestMsg', items);
    aiUpdateHealthChip_(false);
  } finally {
    if (btn) btn.disabled = false;
  }
}

function aiAdminPageBind() {
  if (!document.getElementById('aiCfgSave')) return;
  aiFillAdminForm_();

  const saveBtn = document.getElementById('aiCfgSave');
  if (saveBtn) saveBtn.addEventListener('click', function () { aiSaveAdminConfig_(); });

  const reloadBtn = document.getElementById('aiCfgReload');
  if (reloadBtn) reloadBtn.addEventListener('click', function () { aiReloadAdminConfig_(); });

  const modelSelect = document.getElementById('aiCfgModel');
  if (modelSelect) modelSelect.addEventListener('change', aiSyncModelCustomVisibility_);
  const modelCustom = document.getElementById('aiCfgModelCustom');
  if (modelCustom) modelCustom.addEventListener('keydown', function (event) {
    if (event.key === 'Enter') { event.preventDefault(); aiSaveAdminConfig_(); }
  });

  const openChatBtn = document.getElementById('aiCfgOpenChat');
  if (openChatBtn) openChatBtn.addEventListener('click', function () {
    if (!AI_CONFIG.enabled) {
      if (typeof toast === 'function') toast('Trợ lý AI đang tắt. Hãy tick "Bật Trợ lý AI" và bấm Lưu cấu hình trước.', 'warn');
      return;
    }
    if (!document.getElementById('aiPanel')) initAiWidget();
    aiRefreshWidgetVisibility_();
    aiSetPanelOpen_(true);
  });

  const saveKeyBtn = document.getElementById('aiCfgSaveKey');
  if (saveKeyBtn) saveKeyBtn.addEventListener('click', function () { aiSaveApiKey_(); });

  const showKeyBtn = document.getElementById('aiCfgShowKey');
  if (showKeyBtn) showKeyBtn.addEventListener('click', function () {
    const keyInput = document.getElementById('aiCfgApiKey');
    if (!keyInput) return;
    const showing = keyInput.type === 'text';
    keyInput.type = showing ? 'password' : 'text';
    showKeyBtn.textContent = showing ? 'Hiện' : 'Ẩn';
  });

  const keyInput = document.getElementById('aiCfgApiKey');
  if (keyInput) keyInput.addEventListener('keydown', function (event) {
    if (event.key === 'Enter') { event.preventDefault(); aiSaveApiKey_(); }
  });

  const testBtn = document.getElementById('aiCfgTest');
  if (testBtn) testBtn.addEventListener('click', function () { aiTestConnection_(); });

  aiAutoCheckHealth_();
}

// Xuất ra window cho các file script khác dùng.
window.initAiWidget = initAiWidget;
window.hideAiAssistant = hideAiAssistant;
window.showAiAssistant = showAiAssistant;
window.applyAiConfigFromServer = applyAiConfigFromServer;
window.getAiConfigForSync = getAiConfigForSync;
window.aiAdminPageHtml = aiAdminPageHtml;
window.aiAdminPageBind = aiAdminPageBind;
window.aiRequestChat_ = aiRequestChat_;
window.aiSendMessage_ = aiSendMessage_;
window.buildAiReportContext_ = buildAiReportContext_;
