// app-ai.js - Trợ lý AI (Cloudflare Worker + Gemini) và trang quản lý AI Assistant.
// Worker URL và model dùng chung được cấu hình trong trang Quản trị > Quản lý AI Assistant (Firestore config/main.aiConfig).

const AI_WORKER_URL = 'https://pv-cc-ai.tuan-tt01.workers.dev';
const AI_CONFIG_STORAGE = 'ccAiConfig_v1';

// AI Model suggestions - 2 lựa chọn: gemini-2.5-flash (free tier) và gemini-3.8-flash
const AI_MODEL_SUGGESTIONS = ['gemini-2.5-flash', 'gemini-3.8-flash'];
const AI_MAX_HISTORY = 16;

// Lấy config từ Firestore (sync)
function getAiConfigForSync() {
  return {
    aiConfig: {
      enabled: true,
      model: 'gemini-2.5-flash',
      workerUrl: AI_WORKER_URL,
      systemPrompt: ''
    }
  };
}

// Lưu config vào localStorage
function persistAiConfig_(cfg) {
  try {
    localStorage.setItem(AI_CONFIG_STORAGE, JSON.stringify(cfg));
  } catch (e) {
    console.log('Lưu localStorage thất bại:', e.message);
  }
}

// Áp dụng config từ server
function applyAiConfigFromServer(cfg) {
  if (!cfg || !cfg.aiConfig) return;
  const ac = cfg.aiConfig;
  const modelInput = document.getElementById('aiCfgModel');
  if (modelInput) modelInput.value = ac.model || 'gemini-2.5-flash';
  const enabledCheckbox = document.getElementById('aiCfgEnabled');
  if (enabledCheckbox) enabledCheckbox.checked = ac.enabled !== false;
  const workerUrlInput = document.getElementById('aiCfgWorkerUrl');
  if (workerUrlInput) workerUrlInput.value = ac.workerUrl || '';
  const promptInput = document.getElementById('aiCfgPrompt');
  if (promptInput) promptInput.value = ac.systemPrompt || '';
}

// Doc config từ localStorage
function readAiConfigFromLocalStorage() {
  try {
    const stored = localStorage.getItem(AI_CONFIG_STORAGE);
    return stored ? JSON.parse(stored) : null;
  } catch (e) {
    return null;
  }
}

// Gui y cau ng n Worker
function aiRequestApiKey_() {
  const apiKey = (document.getElementById('aiCfgApiKey') || {}).value?.trim() || '';
  if (apiKey.length < 8 || apiKey.length > 4000) {
    alert('API key Gemini phai dai tu 8 den 4000 ky tu.');
    return;
  }
  const workerUrl = (document.getElementById('aiCfgWorkerUrl') || {}).value?.trim() || AI_WORKER_URL;
  fetch(workerUrl + '/api/config', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ apiKey: apiKey })
  })
    .then(resp => resp.json())
    .then(data => {
      if (data.ok) {
        alert('Da luu Gemini API key len Cloudflare Worker.');
      } else {
        alert('Loi: ' + (data.message || 'Khong xac dinh'));
      }
    })
    .catch(e => alert('Khong ket noi duoc Worker: ' + e.message));
}

// X u i b n g context b ao rp t (compact - chi gui stats, khong raw tickets)
function buildAiReportContext_() {
  const reportData = window.ccReportData || {};
  const stats = reportData.stats || {};
  const metrics = reportData.metrics || {};

  return {
    filters: reportData.filters || {},
    totalTickets: stats?.total || 0,
    openTickets: stats?.open || 0,
    closedTickets: stats?.closed || 0,
    pendingTickets: stats?.pending || 0,
    slaStats: {
      averageSLA: metrics?.averageSLA || '0 ng ay',
      overdueCount: metrics?.overdue || 0,
      onTimeRate: metrics?.onTimeRate || '0%'
    },
    statuses: stats?.statusCounts || {},
    categories: stats?.categoryCounts || {},
    closeStatuses: stats?.closeStatusCounts || {},
    sources: stats?.sourceCounts || {},
    errorsSample: (stats?.errorSamples || []).slice(0, 3),
    excludedSample: (stats?.excludedTickets || []).slice(0, 3),
    overrideCount: stats?.overrideCount || 0,
    bonusRows: (stats?.bonusRows || []).slice(0, 3),
    managerRows: (stats?.managerRows || []).slice(0, 3),
    lateTicketsSample: (stats?.lateTickets || []).slice(0, 3),
    compareMonths: (reportData.compareMonths || ['Thang trc', 'Thang h nti']),
    settings: reportData.settings || {}
  };
}

// Gui tin nhắn chat den Worker
async function aiRequestChat_(messages, context) {
  const workerUrl = (document.getElementById('aiCfgWorkerUrl') || {}).value?.trim() || AI_WORKER_URL;
  const idToken = (window.firebase?.auth?.currentUser?.getIdToken) ? window.firebase.auth.currentUser.getIdToken() : '';

  if (!idToken) {
    alert('Ban phai dang nhp Firebase truoc khi dung tro li AI.');
    return;
  }

  // Abort n gu h n 60s
  const abortCtrl = new AbortController();
  setTimeout(() => abortCtrl.abort(), 60000);

  try {
    const resp = await fetch(workerUrl + '/api/chat', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'Authorization': 'Bearer ' + idToken
      },
      body: JSON.stringify({ messages: messages, context: context }),
      signal: abortCtrl.signal
    });

    const data = await resp.json();

    if (!resp.ok) {
      if (resp.status === 401 || resp.status === 403) {
        alert('Phien dang nhp het han hoac khong quy n ch AI. Vui lng dang nhp l i.');
      } else {
        alert('Loi Worker: ' + (data?.message || data?.error?.message || 'Khong xac dinh'));
      }
      return;
    }

    if (data.ok && data.reply) {
      const aiRoot = document.getElementById('aiRoot');
      if (aiRoot) {
        const msgDiv = document.createElement('div');
        msgDiv.className = 'ai-msg ai-msg-ai';
        msgDiv.innerHTML = '<strong>AI:</strong> ' + data.reply;
        aiRoot.appendChild(msgDiv);
        aiRoot.scrollTop = aiRoot.scrollHeight;
      }
    } else if (data.error) {
      alert('AI: ' + data.error);
    } else {
      alert('Khong co ph an h i t AI.');
    }
  } catch (e) {
    if (e.name === 'AbortError') {
      setTimeout(() => alert('AI phan hii qu 60s, vui long thu lai.', 100);
    } else {
      alert('Loi ket noi: ' + e.message);
    }
  }
}

// Gui tin nhắn t i user
function aiSendMessage_(e) {
  if (e) e.preventDefault();

  const input = document.getElementById('aiChatInput');
  if (!input) return;

  const text = input.value?.trim();
  if (!text) return;

  // Hien thi tin nhắn c n gười dùng
  const aiRoot = document.getElementById('aiRoot');
  if (aiRoot) {
    const msgDiv = document.createElement('div');
    msgDiv.className = 'ai-msg ai-msg-user';
    msgDiv.innerHTML = '<strong>B n g:</strong> ' + text;
    aiRoot.appendChild(msgDiv);
    aiRoot.scrollTop = aiRoot.scrollHeight;
  }

  input.value = '';

  // Gui den Worker
  const context = buildAiReportContext_();
  const messages = [{ role: 'user', text: text }];

  // Chỉ gui nki u da dang nh p v AI duoc b t
  if (window.firebase && window.firebase.auth && window.firebase.auth.currentUser) {
    aiRequestChat_(messages, context);
  } else {
    alert('Vui lng dang nh p de dung tro li AI.');
  }
}

// Render trang admin AI
function aiAdminPageHtml() {
  return '
';
}

function aiAdminPageBind() {
}

// Khởi tạo widget AI
function initAiWidget() {
  let aiRoot = document.getElementById('aiRoot');
  if (!aiRoot) {
    aiRoot = document.createElement('div');
    aiRoot.id = 'aiRoot';
    aiRoot.style.cssText = 'position: fixed; bottom: 20px; right: 20px; z-index: 9999; font-family: sans-serif;';
    document.body.appendChild(aiRoot);
  }

  let aiFab = document.getElementById('aiFab');
  if (!aiFab) {
    aiFab = document.createElement('button');
    aiFab.id = 'aiFab';
    aiFab.className = 'ai-fab';
    aiFab.title = 'Tro li AI';
    aiFab.innerHTML = '🤖<span>Tro li AI</span>';
    aiFab.style.cssText = 'position: fixed; bottom: 20px; right: 20px; width: 60px; height: 60px; border-radius: 50%; background: #1976d2; color: white; border: none; font-size: 24px; cursor: pointer; box-shadow: 0 4px 12px rgba(0,0,0,0.15); z-index: 9999; display: flex; align-items: center; justify-content: center;';
    aiFab.querySelector('span')?.style.cssText = 'position: absolute; opacity: 0; transition: opacity 0.2s;';
  }

  aiRoot.innerHTML = '';
  aiRoot.appendChild(aiFab);

  // Sự kiên click FAB
  let isExpanded = false;
  aiFab.addEventListener('click', function () {
    isExpanded = !isExpanded;
    aiFab.style.borderRadius = isExpanded ? '12px' : '50%';
    aiFab.style.background = isExpanded ? '#673ab7' : '#1976d2';

    if (isExpanded) {
      const panel = document.createElement('div');
      panel.style.cssText = 'width: 320px; background: white; border-radius: 12px; box-shadow: 0 4px 12px rgba(0,0,0,0.15); overflow: hidden; max-height: 400px; font-family: sans-serif; display: none;';

      const header = document.createElement('div');
      header.style.cssText = 'background: #1976d2; color: white; padding: 12px; font-size: 14px;';
      header.innerHTML = '🤖 Tro li AI';

      const messages = document.createElement('div');
      messages.style.cssText = 'padding: 12px; height: 250px; overflow-y: auto; background: #fafafa;';
      messages.id = 'aiMessages';

      const inputDiv = document.createElement('div');
      inputDiv.style.cssText = 'padding: 8px 12px; border-top: 1px solid #eee; display: flex;';

      const input = document.createElement('input');
      input.type = 'text';
      input.placeholder = 'Nhap tin nhắn...';
      input.style.cssText = 'flex: 1; padding: 8px; border: 1px solid #ddd; border-radius: 4px 0 0 4px;';

      const sendBtn = document.createElement('button');
      sendBtn.innerText = 'Gửi';
      sendBtn.style.cssText = 'padding: 8px 16px; background: #1976d2; color: white; border: none; border-radius: 0 4px 4px 0; cursor: pointer;';

      inputDiv.appendChild(input);
      inputDiv.appendChild(sendBtn);

      panel.appendChild(header);
      panel.appendChild(messages);
      panel.appendChild(inputDiv);
      aiRoot.appendChild(panel);
      panel.style.display = 'block';

      sendBtn.onclick = function () {
        const text = input.value?.trim();
        if (!text) return;

        const userMsg = document.createElement('div');
        userMsg.className = 'ai-msg ai-msg-user';
        userMsg.innerHTML = '<strong>B n g:</strong> ' + text;
        messages.appendChild(userMsg);
        input.value = '';
        messages.scrollTop = messages.scrollHeight;

        const context = buildAiReportContext_();
        const messagesData = [{ role: 'user', text: text }];

        if (window.firebase && window.firebase.auth && window.firebase.auth.currentUser) {
          const idToken = window.firebase.auth.currentUser.getIdToken?.();
          if (idToken) {
            const workerUrl = (document.getElementById('aiCfgWorkerUrl') || {}).value?.trim() || AI_WORKER_URL;
            fetch(workerUrl + '/api/chat', {
              method: 'POST',
              headers: {
                'Content-Type': 'application/json',
                'Authorization': 'Bearer ' + idToken
              },
              body: JSON.stringify({ messages: messagesData, context: context })
            })
              .then(resp => resp.json())
              .then(data => {
                if (resp.ok && data.ok && data.reply) {
                  const aiMsg = document.createElement('div');
                  aiMsg.className = 'ai-msg ai-msg-ai';
                  aiMsg.innerHTML = '<strong>AI:</strong> ' + data.reply;
                  messages.appendChild(aiMsg);
                  messages.scrollTop = messages.scrollHeight;
                } else if (data.error) {
                  const errMsg = document.createElement('div');
                  errMsg.className = 'ai-msg ai-msg-error';
                  errMsg.innerHTML = '<strong>Lỗi:</strong> ' + data.error;
                  messages.appendChild(errMsg);
                }
              });
          }
        }
      };

      // Enter to send
      input.addEventListener('keydown', function (e) {
        if (e.key === 'Enter') {
          sendBtn.onclick();
        }
      });
    } else {
      aiRoot.innerHTML = '';
      aiRoot.appendChild(aiFab);
    }
  });

  return aiRoot;
}

// Export functions for global use
window.aiRequestChat_ = aiRequestChat_;
window.aiSendMessage_ = aiSendMessage_;
window.buildAiReportContext_ = buildAiReportContext_;
window.aiAdminPageHtml = aiAdminPageHtml;
window.aiAdminPageBind = aiAdminPageBind;
window.initAiWidget = initAiWidget;