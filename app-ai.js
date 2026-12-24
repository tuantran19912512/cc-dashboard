// app-ai.js - Trợ lý AI (Cloudflare Worker + Gemini) và trang quản lý AI Assistant.
// Worker URL và model dùng chung được cấu hình trong trang Quản trị > Quản lý AI Assistant (Firestore config/main.aiConfig).

// Widget AI đã bị vô hiệu hóa - không hiển thị FAB + panel trên dashboard.
// Trang quản trị > Quản lý AI Assistant cũng bị vô hiệu hóa.

// AI Model suggestions (chỉ dùng cho referrence)
const AI_MODEL_SUGGESTIONS = ['gemini-2.5-flash', 'gemini-3.8-flash'];
const AI_MAX_HISTORY = 16;

// Lấy config từ Firestore (sync) - đã vô hiệu hóa
function getAiConfigForSync() {
  return {
    aiConfig: {
      enabled: false,
      model: 'gemini-2.5-flash',
      workerUrl: '',
      systemPrompt: ''
    }
  };
}

// Lưu config vào localStorage (không dùng cho widget)
function persistAiConfig_(cfg) {
  try {
    localStorage.setItem('ccAiConfig_v1', JSON.stringify(cfg));
  } catch (e) {
    console.log('Lưu localStorage thất bại:', e.message);
  }
}

// Áp dụng config từ server (không dùng cho widget)
function applyAiConfigFromServer(cfg) {
  // Vô hiệu hóa - widget không hoạt động
  const enabledCheckbox = document.getElementById('aiCfgEnabled');
  if (enabledCheckbox) enabledCheckbox.checked = false;
}

// Doc config từ localStorage (không dùng cho widget)
function readAiConfigFromLocalStorage() {
  try {
    const stored = localStorage.getItem('ccAiConfig_v1');
    return stored ? JSON.parse(stored) : null;
  } catch (e) {
    return null;
  }
}

// Gui y cau n Worker (khong su dung)
function aiRequestApiKey_() {
  alert('Tính năng AI Assistant đã được tắt. Vui lòng liên hệ quản trị để bật lại nếu cần.');
}

// X u i b n g context b ao rp t (khong gui raw tickets)
function buildAiReportContext_() {
  return {
    filters: {},
    totalTickets: 0,
    openTickets: 0,
    closedTickets: 0,
    pendingTickets: 0,
    slaStats: { averageSLA: '0 ngày', overdueCount: 0, onTimeRate: '0%' },
    statuses: {},
    categories: {},
    closeStatuses: {},
    sources: {},
    errorsSample: [],
    excludedSample: [],
    overrideCount: 0,
    bonusRows: [],
    managerRows: [],
    lateTicketsSample: [],
    compareMonths: ['Tháng trước', 'Tháng hiện tại'],
    settings: {}
  };
}

// Gui tin nhắn chat den Worker (khong su dung)
async function aiRequestChat_(messages, context) {
  alert('Tính năng AI Assistant đã được tắt.');
}

// Gui tin nhắn t i user (khong su dung)
function aiSendMessage_(e) {
  if (e) e.preventDefault();
  alert('Tính năng AI Assistant đã được tắt.');
}

// Render trang admin AI (vô hiệu hóa)
function aiAdminPageHtml() {
  return '<div class="panel empty-state"><h3>Không có quyền</h3><p class="small">Tính năng AI Assistant đã được tắt bởi quản trị viên.</p></div>';
}

function aiAdminPageBind() {
  // Vô hiệu hóa mọi sự kiện
}

// Khởi tạo widget AI (vô hiệu hóa)
function initAiWidget() {
  // Không tạo widget FAB + panel
  return null;
}

// Export functions (không export widget functions)
window.aiRequestChat_ = () => {};
window.aiSendMessage_ = () => {};
window.buildAiReportContext_ = () => {};