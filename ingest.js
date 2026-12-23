// ingest.js - nhận dữ liệu phiếu từ bookmarklet (trang CC) và lưu vào Firestore.
(function () {
  'use strict';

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

  const CC_ORIGIN = 'https://cc.phongvu.vn';
  const ALLOWED_DOMAINS = ['phongvu-care.vn', 'phongvu.vn'];
  const YEAR_CHUNK_SIZE = 400000;

  const $ = (id) => document.getElementById(id);
  let buffer = [];
  let totalExpected = 0;
  let saving = false;

  function notifyReady() {
    if (window.opener) window.opener.postMessage({ type: 'pv-ready' }, CC_ORIGIN);
  }

  auth.onAuthStateChanged(function (user) {
    const email = ((user && user.email) || '').toLowerCase();
    const domain = email.indexOf('@') >= 0 ? email.split('@').pop() : '';
    if (user && ALLOWED_DOMAINS.indexOf(domain) >= 0) {
      $('loginBox').classList.add('hidden');
      $('status').textContent = 'Sẵn sàng nhận dữ liệu...';
      notifyReady();
    } else if (user) {
      $('status').textContent = 'Tài khoản ' + email + ' không được phép. Hãy đăng nhập tài khoản công ty.';
      $('loginBox').classList.remove('hidden');
    } else {
      $('status').textContent = 'Cần đăng nhập để lưu dữ liệu.';
      $('loginBox').classList.remove('hidden');
    }
  });

  $('loginBtn').addEventListener('click', function () {
    const provider = new firebase.auth.GoogleAuthProvider();
    auth.signInWithPopup(provider).catch(function (err) {
      $('status').textContent = 'Lỗi đăng nhập: ' + err.message;
    });
  });

  window.addEventListener('message', async function (event) {
    if (event.origin !== CC_ORIGIN) return;
    const data = event.data || {};
    if (data.type === 'pv-ping') { notifyReady(); return; }
  if (data.type !== 'pv-data') return;
    if (Array.isArray(data.tickets)) buffer = buffer.concat(data.tickets);
    if (data.total) totalExpected = Number(data.total) || 0;
    $('status').textContent = 'Đã nhận ' + buffer.length.toLocaleString('vi-VN') +
      (totalExpected ? ' / ' + totalExpected.toLocaleString('vi-VN') : '') + ' phiếu...';
    $('bar').style.width = (totalExpected ? Math.min(100, buffer.length / totalExpected * 100) : 40) + '%';
    if (data.done && !saving) {
      saving = true;
      try {
        await saveAll();
        if (window.opener) window.opener.postMessage({ type: 'pv-saved', count: buffer.length }, CC_ORIGIN);
        $('status').textContent = 'Đã lưu xong ' + buffer.length.toLocaleString('vi-VN') + ' phiếu. Có thể đóng tab này.';
        $('bar').style.width = '100%';
      } catch (err) {
        saving = false;
        $('status').textContent = 'Lỗi lưu dữ liệu: ' + err.message;
      }
    }
  });

  function readYearTickets(year) {
    const metaRef = db.collection('dataYears').doc(year);
    return metaRef.get().then(function (meta) {
      if (!meta.exists) return [];
      const count = Number(meta.data().chunks || 0);
      const parts = [];
      let chain = Promise.resolve();
      for (let i = 0; i < count; i++) {
        (function (index) {
          chain = chain.then(function () {
            return metaRef.collection('chunks').doc(String(index)).get().then(function (chunk) {
              if (chunk.exists) parts.push(chunk.data().data || '');
            });
          });
        })(i);
      }
      return chain.then(function () {
        try { return (JSON.parse(parts.join('') || '{}').tickets) || []; } catch (e) { return []; }
      });
    });
  }

  function saveAll() {
    const byYear = {};
    buffer.forEach(function (ticket) {
      const year = String(ticket.resolvedAt || ticket.createdAt || '').slice(0, 4);
      if (!/^[0-9]{4}$/.test(year)) return;
      (byYear[year] = byYear[year] || []).push(ticket);
    });
    const years = Object.keys(byYear).sort();
    if (!years.length) return Promise.reject(new Error('Không xác định được năm của dữ liệu.'));
    let chain = Promise.resolve();
    years.forEach(function (year) {
      chain = chain.then(function () {
        $('status').textContent = 'Đang lưu năm ' + year + ' (' + byYear[year].length.toLocaleString('vi-VN') + ' phiếu)...';
        return readYearTickets(year).then(function (existing) {
          const map = {};
          existing.forEach(function (ticket) { if (ticket && ticket.code) map[ticket.code] = ticket; });
          byYear[year].forEach(function (ticket) { if (ticket && ticket.code) map[ticket.code] = ticket; });
          const merged = Object.keys(map).map(function (key) { return map[key]; });
          const text = JSON.stringify({ year: year, savedAt: new Date().toISOString(), tickets: merged });
          const chunks = [];
          for (let i = 0; i < text.length; i += YEAR_CHUNK_SIZE) chunks.push(text.slice(i, i + YEAR_CHUNK_SIZE));
          const metaRef = db.collection('dataYears').doc(year);
          return metaRef.get().then(function (oldMeta) {
            const oldCount = oldMeta.exists ? Number(oldMeta.data().chunks || 0) : 0;
            let writeChain = Promise.resolve();
            chunks.forEach(function (chunk, index) {
              writeChain = writeChain.then(function () {
                return metaRef.collection('chunks').doc(String(index)).set({ data: chunk }).then(function () {
                  $('bar').style.width = Math.round((index + 1) / chunks.length * 100) + '%';
                  $('status').textContent = 'Đang lưu năm ' + year + ': ' + (index + 1) + ' / ' + chunks.length + ' khúc...';
                });
              });
            });
            for (let i = chunks.length; i < oldCount; i++) {
              writeChain = writeChain.then(function () { return metaRef.collection('chunks').doc(String(i)).delete().catch(function () {}); });
            }
            return writeChain.then(function () {
              return metaRef.set({ year: year, count: merged.length, chunks: chunks.length, size: text.length, updated: new Date().toISOString() });
            }).then(function () {
              $('log').textContent = 'Đã lưu năm ' + year + ': ' + merged.length.toLocaleString('vi-VN') + ' phiếu.';
            });
          });
        });
      });
    });
    return chain;
  }
})();
