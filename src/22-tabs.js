// ==== MODULE HEADER ====
// MODULE: 22-tabs.js
// Tab UI
// ------------------------------------------------------------
// Định nghĩa 6 tab + chuyển tab + nhớ tab đang mở.
// Gọi 21/23/25
// ==== END MODULE HEADER ====
    // ==========================================
    // 12. TAB UI + MODULE IMPORT V10.0
    // ==========================================
    const TAB_KEY = 'onluyen_active_tab_v11';
    const MIN_KEY = 'onluyen_panel_min_v11';
    const tabBtns = Array.from(panel.querySelectorAll('.ztab'));
    const tabPanes = Array.from(panel.querySelectorAll('.zpane'));
    const zbody = document.getElementById('zbody');
    const ztabsEl = document.getElementById('ztabs');
    let logPreviewTimer = null;
    let mdlTimer = null;

    // Chỉ ghi DOM khi nội dung đổi -> giảm reflow khi quét liên tục
    function setText(el, t) {
        if (!el) return;
        const v = String(t == null ? '' : t);
        if (el.textContent !== v) el.textContent = v;
    }

    function renderLogPreview() {
        const rows = LOGS.slice(-4);
        const html = rows.length
            ? rows.map(e => `<div class="zlogline" style="color:${levelColor(e.level)}">${fmtTime(e.t).slice(0, 8)} [${e.tag}] ${esc(e.msg).slice(0, 80)}</div>`).join('')
            : '<div class="zmuted">Chưa có log.</div>';
        ['log-preview', 'log-preview2'].forEach(id => {
            const box = document.getElementById(id);
            if (box) box.innerHTML = html;
        });
        setText(document.getElementById('log-preview-count'), LOGS.length + ' dòng');
        setText(document.getElementById('log-preview-count2'), LOGS.length + ' dòng · ' + errCount + ' lỗi');
    }

    function renderStats() {
        const el = document.getElementById('zstats');
        if (!el) return;
        const now = Date.now();
        const enabled = modelEnabled();
        const alive = enabled.filter(m => { const h = modelHealth.get(m); return !(h && h.until > now); }).length;
        const html =
            `<span class="zstat">✅ ${answeredQids.size} câu</span>` +
            `<span class="zstat">🤖 ${alive}/${enabled.length} model</span>` +
            `<span class="zstat">📸 OCR ${ocrOk}/${ocrTotal}</span>` +
            `<span class="zstat" style="color:${errCount ? '#dc3545' : '#41586f'}">⚠ ${errCount} lỗi</span>`;
        if (el.innerHTML !== html) el.innerHTML = html;
    }

