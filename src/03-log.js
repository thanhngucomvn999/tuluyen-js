// ==== MODULE HEADER ====
// MODULE: 03-log.js
// Log & render log
// ------------------------------------------------------------
// LOG system (tối đa 1200 dòng), lọc theo mức, xuất log ra text, bảng log.
// Hiển thị ở bảng log của panel (04-ui-panel.js).
// ==== END MODULE HEADER ====
    // ==========================================
    // 0. LOG SYSTEM
    // ==========================================
    const LOG_MAX = 1200;
    const LOGS = [];
    let logSeq = 0;
    let errCount = 0;
    let logOpen = false;
    let uiTab = 'run';   // tab đang mở — dùng để bỏ qua render khi không cần
    let logFilter = 'ALL';
    let logQuery = '';
    let logPanelEl = null;
    let logBodyEl = null;
    let logDetailEl = null;
    let logCountEl = null;
    let logSelectedId = null;
    let logPending = false;

    const pad2 = (n) => String(n).padStart(2, '0');
    const pad3 = (n) => String(n).padStart(3, '0');
    function fmtTime(ts) {
        const d = new Date(ts);
        return `${pad2(d.getHours())}:${pad2(d.getMinutes())}:${pad2(d.getSeconds())}.${pad3(d.getMilliseconds())}`;
    }
    function esc(s) {
        return String(s == null ? '' : s)
            .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
            .replace(/"/g, '&quot;');
    }
    function fmtMeta(meta) {
        if (meta === null || meta === undefined) return '';
        try {
            if (typeof meta === 'string') return meta;
            return JSON.stringify(meta, (k, v) => (typeof v === 'string' && v.length > 400 ? v.slice(0, 400) + '…' : v));
        } catch (e) { return String(meta); }
    }

    /**
     * Ghi 1 dòng log.
     * level: OK | INFO | WARN | ERR
     */
    function log(level, tag, msg, meta) {
        const entry = {
            id: ++logSeq,
            t: Date.now(),
            level: level || 'INFO',
            tag: tag || 'APP',
            msg: String(msg == null ? '' : msg),
            meta: meta === undefined ? null : meta
        };
        LOGS.push(entry);
        if (LOGS.length > LOG_MAX) LOGS.shift();
        if (entry.level === 'ERR') errCount++;
        try {
            const line = `[Onluyen][${entry.tag}] ${entry.msg}`;
            if (entry.level === 'ERR') console.error(line, entry.meta || '');
            else if (entry.level === 'WARN') console.warn(line, entry.meta || '');
            else console.log(line, entry.meta || '');
        } catch (e) { /* ignore */ }
        if (logOpen) scheduleLogRender();
        if (uiTab === 'run' || uiTab === 'log') schedulePreview();
        return entry;
    }

    function levelColor(lv) {
        if (lv === 'ERR') return '#dc3545';
        if (lv === 'WARN') return '#b8860b';
        if (lv === 'OK') return '#1e7e34';
        return '#495057';
    }
    function levelBg(lv) {
        if (lv === 'ERR') return '#fdecee';
        if (lv === 'WARN') return '#fff8e1';
        if (lv === 'OK') return '#f1f9f2';
        return '#ffffff';
    }

    function scheduleLogRender() {
        if (!logOpen || logPending) return;
        logPending = true;
        setTimeout(() => { logPending = false; renderLogs(); }, 150);
    }

    // Log gần đây ở tab Tổng / Log: gộp 400ms một lần, không vẽ theo từng dòng log
    let previewPending = false;
    function schedulePreview() {
        if (previewPending) return;
        previewPending = true;
        setTimeout(() => {
            previewPending = false;
            if (uiTab === 'run' || uiTab === 'log') renderLogPreview();
        }, 400);
    }

    function filteredLogs() {
        let rows = LOGS;
        if (logFilter === 'ERR') rows = rows.filter(e => e.level === 'ERR' || e.level === 'WARN');
        else if (logFilter === 'AI') rows = rows.filter(e => e.tag === 'AI');
        else if (logFilter === 'API') rows = rows.filter(e => e.tag === 'API');
        else if (logFilter === 'OCR') rows = rows.filter(e => e.tag === 'OCR');
        else if (logFilter === 'SEND') rows = rows.filter(e => e.tag === 'SEND');
        else if (logFilter === 'NEXT') rows = rows.filter(e => e.tag === 'NEXT' || e.tag === 'UI' || e.tag === 'WD');
        if (logQuery) {
            const q = logQuery.toLowerCase();
            rows = rows.filter(e => (e.msg + ' ' + e.tag + ' ' + e.level + ' ' + fmtMeta(e.meta)).toLowerCase().includes(q));
        }
        return rows;
    }

    function renderLogs() {
        if (!logBodyEl) return;
        const atBottom = logBodyEl.scrollHeight - logBodyEl.scrollTop - logBodyEl.clientHeight < 40;
        const all = filteredLogs();
        const rows = all.slice(-300);   // giới hạn DOM: 300 dòng là đủ đọc, render nhanh hơn

        if (logCountEl) {
            logCountEl.innerText = `${LOGS.length} dòng | ${errCount} lỗi`;
            logCountEl.style.color = errCount > 0 ? '#dc3545' : '#6c757d';
        }

        if (!rows.length) {
            logBodyEl.innerHTML = `<tr><td colspan="6" style="padding:10px;text-align:center;color:#888;">Chưa có log</td></tr>`;
        } else {
            const firstIdx = all.length - rows.length;
            logBodyEl.innerHTML = rows.map((e, i) => {
                const prev = firstIdx + i - 1 >= 0 ? all[firstIdx + i - 1] : null;
                const dt = prev ? (e.t - prev.t) : null;
                const dtTxt = dt === null ? '—' : (dt >= 1000 ? (dt / 1000).toFixed(1) + 's' : dt + 'ms');
                const dtColor = dt === null ? '#adb5bd' : (dt > 5000 ? '#c92a2a' : (dt > 1500 ? '#b8860b' : '#868e96'));
                return `
                <tr data-logid="${e.id}" style="background:${levelBg(e.level)};cursor:pointer;border-bottom:1px solid #eee;">
                    <td style="padding:2px 4px;color:#999;font-size:10px;">${e.id}</td>
                    <td style="padding:2px 4px;color:#666;white-space:nowrap;font-size:10px;">${fmtTime(e.t)}</td>
                    <td style="padding:2px 4px;font-weight:bold;color:${levelColor(e.level)};font-size:10px;">${e.level}</td>
                    <td style="padding:2px 4px;color:#0d6efd;font-size:10px;white-space:nowrap;">${esc(e.tag)}</td>
                    <td style="padding:2px 4px;color:${dtColor};font-size:10px;white-space:nowrap;text-align:right;">${dtTxt}</td>
                    <td style="padding:2px 4px;color:#222;font-size:11px;word-break:break-word;">${esc(e.msg)}</td>
                </tr>`; }).join('');
        }

        if (logSelectedId) {
            const sel = LOGS.find(x => x.id === logSelectedId);
            if (sel && logDetailEl) {
                logDetailEl.innerText = `#${sel.id}  ${fmtTime(sel.t)}  [${sel.level}] [${sel.tag}]\n${sel.msg}` +
                    (sel.meta !== null ? `\n\n${fmtMeta(sel.meta)}` : '');
            }
        }
        if (atBottom) logBodyEl.scrollTop = logBodyEl.scrollHeight;
    }

    function logToText() {
        return filteredLogs().map(e =>
            `#${e.id} ${fmtTime(e.t)} [${e.level}] [${e.tag}] ${e.msg}` + (e.meta !== null ? `  ${fmtMeta(e.meta)}` : '')
        ).join('\n');
    }

    function toggleLogPanel(force) {
        if (!logPanelEl) return;
        const show = force === undefined ? !logOpen : !!force;
        logOpen = show;
        logPanelEl.style.display = show ? 'flex' : 'none';
        if (show) { renderLogs(); logPanelEl.scrollTop = 0; }
    }

