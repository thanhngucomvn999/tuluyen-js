// ==UserScript==
// @name         Onluyen Auto Tool V13.0 (modular + GitHub loader)
// @namespace    http://tampermonkey.net/
// @version      13.0
// @description V13.0: bản tách module (src/ + build.js) chạy được qua loader GitHub; đọc đáp án: thêm dãy T/F, nhóm "Đúng: a,c / Sai: b,d"; bấm lựa chọn có ĐỐI CHIẾU đúng lựa chọn đã chọn (không chỉ so đổi trạng thái), Đúng/Sai bấm có xác minh từng hàng + bấm lại hàng chưa ăn; làm sạch đáp án tự luận trước khi điền; cache có giới hạn (chạy hàng nghìn câu không phình RAM); giữ nguyên toàn bộ V12.1: khớp nguyên văn + chữ cái A–H, không tự bịa ý thiếu, không nộp khi chưa chắc, JSON dataOptionText, tự kiểm tra hệ thống.
// @author       Assistant
// @match        https://app.onluyen.vn/practices/*
// @icon         https://www.google.com/s2/favicons?sz=64&domain=onluyen.vn
// @grant        GM_xmlhttpRequest
// @grant        GM_setClipboard
// @connect      generativelanguage.googleapis.com
// @connect      api-elb.onluyen.vn
// @run-at       document-idle
// ==/UserScript==

(function () {
    'use strict';

    // ==========================================
    // CẤU HÌNH
    // ==========================================
    // ==========================================
    // DANH SÁCH MODEL — import .txt, tự lưu localStorage
    // ==========================================
    // Bộ mặc định: ưu tiên dòng *-flash-lite (quota free/ngày rộng nhất, trả lời nhanh),
    // sau đó mới tới flash thường và model mạnh (dễ 503 high demand / hết quota).
    // Người dùng import list .txt ở tab 🤖 Model — list đó thay thế bộ này.
    // V12.1: bộ mặc định phải là model CÓ THẬT (bản 12.0 để tên không tồn tại kiểu
    // "gemini-3.5-flash-lite"/"gemini-4-hydrogen" -> mỗi lần chạy đều 404, chậm mà không ra đáp án).
    const SEED_MODELS = [
        'gemini-2.5-flash-lite',
        'gemini-2.0-flash-lite',
        'gemini-2.5-flash',
        'gemini-2.0-flash'
    ];
    const SEED_LAST = ['gemini-1.5-flash-8b', 'gemini-1.5-flash'];
    const LS_MODELS = 'onluyen_models_v11';
    const LS_DEAD = 'onluyen_dead_models_v121';   // model 404 -> tự loại 7 ngày (không thử lại vô ích)
    const DEAD_TTL = 7 * 24 * 3600 * 1000;
    const DEAD_MODELS = new Map((function () {
        try {
            const arr = JSON.parse(localStorage.getItem(LS_DEAD) || '[]');
            const now = Date.now();
            return (Array.isArray(arr) ? arr : [])
                .filter(it => it && it.n && Number(it.until) > now)
                .map(it => [String(it.n), Number(it.until)]);
        } catch (e) { return []; }
    })());
    function saveDeadModels() {
        try { localStorage.setItem(LS_DEAD, JSON.stringify([...DEAD_MODELS.entries()].map(([n, until]) => ({ n, until })))); } catch (e) { /* ignore */ }
    }
    function isDeadModel(name) {
        const until = DEAD_MODELS.get(String(name));
        return !!until && until > Date.now();
    }
    const FREE_POOL_SIZE = 3;       // xoay vòng giữa 3 model bật đầu tiên để chia đều quota/ngày

    // Giữ tên cũ làm alias — chỗ nào còn dùng vẫn chạy
    const DEFAULT_MODELS = SEED_MODELS;
    const LAST_RESORT_MODELS = SEED_LAST;

    const MODEL_RE = /^[a-zA-Z0-9][a-zA-Z0-9._-]{1,60}$/;
    const modelSeed = () => [...new Set([...SEED_MODELS, ...SEED_LAST])];

    let MODEL_STORE = (function () {
        try {
            const raw = localStorage.getItem(LS_MODELS);
            if (raw) {
                const arr = JSON.parse(raw);
                const seen = new Set(), out = [];
                (Array.isArray(arr) ? arr : []).forEach(it => {
                    const n = String((it && it.n) || it || '').trim().replace(/^models\//i, '');
                    if (!n || seen.has(n) || !MODEL_RE.test(n)) return;
                    seen.add(n);
                    out.push({ n, on: !(it && it.on === false) });
                });
                if (out.length) return out;
            }
        } catch (e) { /* ignore */ }
        return modelSeed().map(n => ({ n, on: true }));
    })();
    let mdlDirty = true;

    function saveModels() {
        try { localStorage.setItem(LS_MODELS, JSON.stringify(MODEL_STORE)); } catch (e) { /* ignore */ }
    }
    /** Tên tất cả model trong list (cả đang tắt). */
    function modelAll() { return MODEL_STORE.map(m => m.n); }
    /** Model đang bật, giữ đúng thứ tự người dùng xếp; list trống -> bộ mặc định. */
    function modelEnabled() {
        const on = MODEL_STORE.filter(m => m && m.on && m.n).map(m => m.n);
        return on.length ? on : modelSeed();
    }
    /** Đọc list .txt: mỗi dòng 1 model, bỏ số thứ tự / dấu đầu dòng / ghi chú sau # | ; */
    function parseModelText(text) {
        const out = [];
        String(text || '').split(/\r?\n/).forEach(raw => {
            let line = raw.replace(/^\uFEFF/, '').trim();
            if (!line || /^(#|\/\/)/.test(line)) return;
            line = line.replace(/^\s*(?:[-*•+]|\d+[.)])\s*/, '');       // "- model" / "1. model"
            line = line.split(/[|;#\t]/)[0].trim();                      // bỏ ghi chú phía sau
            if (/\s/.test(line)) return;                                 // còn khoảng trắng = rác, bỏ cả dòng
            const token = line.replace(/^["']+|["',]+$/g, '').replace(/^models\//i, '');
            if (!token || !MODEL_RE.test(token)) return;
            out.push(token);
        });
        return [...new Set(out)];
    }
    /** Thêm model mới vào list, giữ thứ tự import. Trả về số model thêm được. */
    function addModels(names) {
        const have = new Set(MODEL_STORE.map(m => m.n));
        let added = 0;
        (names || []).forEach(n => {
            const name = String(n || '').trim();
            if (!name || have.has(name) || !MODEL_RE.test(name)) return;
            have.add(name);
            MODEL_STORE.push({ n: name, on: true });
            added++;
        });
        return added;
    }
    const LS_KEY = 'onluyen_gemini_key';
    const LS_MODEL = 'onluyen_gemini_model';
    const LS_AUTO = 'onluyen_auto_mode';
    const LS_SCAN = 'onluyen_scan_seconds';
    const LS_ADVANCE = 'onluyen_advance_mode';   // 'skip' | 'next' | 'auto'
    const LS_SRC = 'onluyen_source_mode';        // 'api' = import JSON | 'ocr' = chụp màn hình
    const LS_SEND = 'onluyen_send_mode';         // 'click' = bấm trên web | 'api' = gửi request
    const LS_OCR_TEXT = 'onluyen_ocr_text_mode'; // câu trả lời ngắn: 'json' = gửi JSON | 'dom' = điền ô
    const LS_T_AI = 'onluyen_t_ai';              // chờ 1 model (ms)
    const LS_T_BUDGET = 'onluyen_t_budget';      // tổng chờ AI (ms)
    const LS_T_HEDGE = 'onluyen_t_hedge';        // bắn thêm model song song sau (ms)
    const LS_T_CLICK = 'onluyen_t_click';        // chờ web phản hồi sau khi bấm (ms)
    const LS_T_PAR = 'onluyen_t_par';            // số model chạy song song tối đa
    const LS_T_AUTO = 'onluyen_t_auto_model';    // 1 = tự co giãn thời gian theo từng model
    const LS_PRESET = 'onluyen_t_preset';
    const LS_LOG_GEOM = 'onluyen_log_geom';      // vị trí/kích thước bảng log

    /** 'api' = lấy câu hỏi bằng request API (JSON) | 'ocr' = đọc chữ đang hiện trên màn hình. */
    function sourceMode() { return localStorage.getItem(LS_SRC) === 'ocr' ? 'ocr' : 'api'; }
    /** 'click' = bấm đáp án trên màn hình | 'api' = gửi đáp án bằng request API. */
    function sendMode() { return localStorage.getItem(LS_SEND) === 'api' ? 'api' : 'click'; }
    /** Câu TRẢ LỜI NGẮN ở chế độ chụp màn hình: 'json' = gửi payload như web | 'dom' = gõ vào ô. */
    function ocrTextMode() { return localStorage.getItem(LS_OCR_TEXT) === 'dom' ? 'dom' : 'json'; }

    function lnum(key, def, min, max) {
        const v = Number(localStorage.getItem(key));
        if (!Number.isFinite(v) || v <= 0) return def;
        return Math.min(Math.max(Math.round(v), min), max);
    }
    // Thời gian chỉnh được ngay trên panel — vì mỗi model free có độ trễ/hạn mức khác nhau
    const getAiTimeout = () => lnum(LS_T_AI, 30000, 5000, 180000);
    const getAiBudget = () => lnum(LS_T_BUDGET, 45000, 8000, 300000);
    const getHedgeMs = () => lnum(LS_T_HEDGE, 1200, 300, 20000);
    const getClickWait = () => lnum(LS_T_CLICK, 2500, 800, 30000);
    const getParallel = () => lnum(LS_T_PAR, 2, 1, 4);
    // Tự co giãn thời gian chờ theo từng model free (lite trả lời nhanh -> chờ ngắn; pro/thinking -> chờ dài)
    const isModelAutoTime = () => localStorage.getItem(LS_T_AUTO) !== '0';
    const MODEL_TIME_FACTOR = [
        [/think|reason|deep/i, 2.0],
        [/pro/i, 1.8],
        [/lite/i, 0.7],
        [/flash/i, 1.0]
    ];
    function modelTimeFactor(model) {
        if (!isModelAutoTime()) return 1;
        const m = String(model || '');
        for (const pair of MODEL_TIME_FACTOR) { if (pair[0].test(m)) return pair[1]; }
        return 1;
    }
    /** Thời gian chờ riêng của 1 model: đã nhân hệ số + không vượt tổng ngân sách. */
    function modelTimeout(model) {
        const base = getAiTimeout();
        const ms = Math.round(base * modelTimeFactor(model));
        return Math.max(4000, Math.min(ms, getAiBudget()));
    }

    // Giới hạn dữ liệu gửi đi (càng ngắn -> Gemini trả càng nhanh)
    const MAX_Q_CHARS = 1600;      // đề bài tối đa
    const MAX_OPT_CHARS = 180;     // mỗi lựa chọn tối đa
    const API_TIMEOUT = 12000;     // timeout gọi API onluyen (ms)
    const AI_TIMEOUT_DEF = 12000;  // (tuong thich) - thuc te dung getAiTimeout()
    const AI_BUDGET_DEF = 22000;   // (tuong thich) - thuc te dung getAiBudget()
    const HEDGE_MS_DEF = 1800;     // (tuong thich) - thuc te dung getHedgeMs()
    const PIPELINE_TIMEOUT = 95000;// chot cung 1 vong pipeline (ms) - nang len vi cho AI lau hon duoc
    const STALE_LOCK_MS = 130000;   // pipeline chạy quá lâu -> tự mở khoá
    const Q_CACHE_TTL = 5 * 60 * 1000;
    const A_CACHE_TTL = 30 * 60 * 1000;
    const MODEL_BAN_MS = 90000;    // model lỗi 400/429 bị nghỉ 90s để khỏi phí thời gian
    const CLICK_STEP_WAIT_DEF = 3500; // (tuong thich) - thuc te dung getClickWait()
    const BTN_CACHE_MS = 600;      // cache danh sách nút để không quét DOM liên tục

    const SUBJECT_MAP = {
        'TOANTHPT': 'Toán',
        'NGUVANTHPT': 'Ngữ văn',
        'TIENGANHTHPT2': 'Tiếng Anh',
        'VATLITHPT2': 'Vật lí',
        'HOATHPT2': 'Hóa học',
        'SINHTHPT2': 'Sinh học',
        'LICHSUTHPT': 'Lịch sử',
        'DIALITHPT': 'Địa lí',
        'GDCDTHPT2': 'GDCD',
        'GDQPAN': 'GDQP',
        'CONGNGHETHPT2': 'Công nghệ',
        'TINHOCTHPT3': 'Tin học',
        'GDTCTHPT': 'GDTC',
        'HDTNHN1': 'HĐTN'
    };

    const NEXT_TEXTS = ['CÂU TIẾP THEO', 'TIẾP THEO', 'NEXT', 'CÂU TIẾP', 'TIẾP'];
    const SKIP_TEXTS = ['BỎ QUA', 'BỎ QUA CÂU NÀY', 'BỎ QUA CÂU HỎI', 'SKIP'];
    // Câu ĐIỀN ĐÁP ÁN: web KHÔNG có BỎ QUA / CÂU TIẾP THEO, chỉ có nút TRẢ LỜI để nộp bài.
    // Đây là nút "chuyển câu" duy nhất của dạng này -> phải nhận diện riêng.
    const SUBMIT_TEXTS = ['TRẢ LỜI', 'TRẢ LỜI CÂU NÀY', 'GỬI ĐÁP ÁN', 'GỬI BÀI', 'NỘP BÀI', 'HOÀN THÀNH', 'SUBMIT'];

    // ==========================================
    // STATE
    // ==========================================
    let currentQuestionData = null;
    let currentQuestionId = null;
    let currentPracticeId = null;
    let currentSubjectCode = null;

    let autoMode = localStorage.getItem(LS_AUTO) === '1';
    let pipelineToken = 0;
    let cycleRunning = false;
    let cycleStartedAt = 0;
    let answeredQids = new Set();
    let lastNextClickAt = 0;
    let failCount = {};
    let cooldownUntil = 0;
    let lastQuestionSeen = null;
    let watchdogTimer = null;
    let scanBusy = false;
    let scanStartedAt = 0;
    let tokenCache = { v: null, exp: 0 };
    const qCache = new Map();       // qid -> { data, at }
    const aCache = new Map();       // qid -> { kind, answer, at }
    const pollInfo = new Map();     // qid -> { at, result }
    const ocrCache = new Map();     // hash(chữ trên màn hình) -> { answer, at }
    const ocrAnswered = new Set();  // qid đã nộp đáp án ở chế độ chụp màn hình
    let ocrTotal = 0;               // số lần đọc màn hình
    let ocrOk = 0;                  // số câu nộp thành công ở chế độ đọc màn hình
    const modelHealth = new Map();  // model -> { until, fails, lastErr }
    let lastSubmitted = null;       // { qid, kind, answer, text } — để đồng bộ lại UI khi nút Next bị disabled
    let lastSyncedQid = '';         // câu đã đồng bộ đáp án lên web (tránh bấm lại nhiều lần)
    let uiSubmittedQid = '';        // câu đã bấm đáp án TRÊN WEB (không bấm lại lần 2 -> tránh nộp trùng)
    let modelRR = 0;                // con trỏ xoay vòng model free
    let manualDirty = false;        // người dùng đã sửa tay đáp án trên form

    /**
     * Ghi cache có giới hạn (LRU thô): chạy cả nghìn câu cũng không phình RAM.
     * Bản cũ để Map phình mãi -> treo tab sau ~vài trăm câu.
     */
    const CACHE_MAX = 500;
    function cacheSet(map, key, val, max) {
        try {
            if (map.has(key)) map.delete(key);
            map.set(key, val);
            const lim = Math.max(20, Number(max) || CACHE_MAX);
            while (map.size > lim) {
                const first = map.keys().next();
                if (first.done) break;
                map.delete(first.value);
            }
        } catch (e) { /* ignore */ }
    }

    /** 'auto' = Next nếu bấm được, không thì BỎ QUA (mặc định); 'next' = luôn CÂU TIẾP THEO; 'skip' = luôn BỎ QUA. */
    function advanceMode() {
        return localStorage.getItem(LS_ADVANCE) || 'auto';
    }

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

    // ==========================================
    // 1. GIAO DIỆN (UI)
    // ==========================================
    const panel = document.createElement('div');
    panel.style.cssText = `
        position: fixed; top: 64px; right: 18px; width: 380px; max-width: calc(100vw - 20px);
        background: #f8fafc; border: 1px solid #e2e8f0; border-radius: 14px;
        box-shadow: 0 18px 44px rgba(15,23,42,.18), 0 2px 8px rgba(15,23,42,.06); z-index: 99999;
        font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, "Helvetica Neue", Arial, sans-serif;
        font-size: 12px; line-height: 1.45; color: #0f172a; overflow: hidden;
        display: flex; flex-direction: column;
    `;

    // CSS dùng chung — gom 1 lần, dùng class thay vì inline style (nhẹ DOM, đổi giao diện nhanh)
    if (!document.getElementById('zaka-ui-style')) {
        const st = document.createElement('style');
        st.id = 'zaka-ui-style';
        st.textContent = `
            /* ===== V12.0 — giao diện sạch: nền sáng, viền mảnh, chữ rõ ===== */
            #zaka-panel .zhead{background:linear-gradient(135deg,#4f46e5 0%,#6366f1 100%);color:#fff;padding:10px 12px;display:flex;align-items:center;gap:8px;cursor:move;user-select:none}
            #zaka-panel .zhead .zt{flex:1;min-width:0;font-size:12px;font-weight:700;letter-spacing:.2px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
            #zaka-panel .zhead .zver{font:700 9px/1 -apple-system,"Segoe UI",Arial;background:rgba(255,255,255,.2);border-radius:20px;padding:2px 7px;margin-left:6px;vertical-align:1px}
            #zaka-panel .zhead button{background:rgba(255,255,255,.16);color:#fff;border:0;border-radius:7px;width:26px;height:24px;cursor:pointer;font-weight:700;font-size:14px;line-height:1}
            #zaka-panel .zhead button:hover{background:rgba(255,255,255,.32)}

            #ztabs{display:flex;gap:2px;padding:6px 6px 0;background:#fff;border-bottom:1px solid #e2e8f0}
            #zaka-panel .ztab{flex:1;padding:7px 2px;border:0;border-radius:8px 8px 0 0;background:transparent;color:#64748b;font:600 10px/1.2 -apple-system,"Segoe UI",Arial;cursor:pointer;white-space:nowrap;transition:background .15s,color .15s}
            #zaka-panel .ztab:hover{background:#f1f5f9;color:#334155}
            #zaka-panel .ztab.on{background:#eef2ff;color:#4f46e5;box-shadow:inset 0 -2px 0 #4f46e5}
            #zaka-panel .zpane{display:none}
            #zaka-panel .zpane.on{display:block}

            #zaka-panel .zb{width:100%;padding:8px;border:0;border-radius:9px;color:#fff;background:#64748b;font:600 11.5px/1.25 -apple-system,"Segoe UI",Arial;cursor:pointer;transition:filter .15s,transform .05s,background .15s}
            #zaka-panel .zb:hover:not(:disabled){filter:brightness(1.07)}
            #zaka-panel .zb:active:not(:disabled){transform:translateY(1px)}
            #zaka-panel .zb:disabled{opacity:.45;cursor:not-allowed}
            #zaka-panel .b-pri{background:#4f46e5}
            #zaka-panel .b-ok{background:#059669}
            #zaka-panel .b-info{background:#0891b2}
            #zaka-panel .b-warn{background:#d97706}
            #zaka-panel .b-danger{background:#dc2626}
            #zaka-panel .b-dark{background:#334155}
            #zaka-panel .b-alt{background:#7c3aed}
            #zaka-panel .b-ghost{background:#f1f5f9;color:#334155;border:1px solid #e2e8f0}
            #zaka-panel .b-ghost:hover:not(:disabled){background:#e2e8f0}

            #zaka-panel .zg{display:flex;gap:6px;margin-bottom:6px}
            #zaka-panel .zg>.zb{flex:1}
            #zaka-panel .zcard{background:#fff;border:1px solid #e2e8f0;border-radius:11px;padding:10px;margin-bottom:8px;box-shadow:0 1px 2px rgba(15,23,42,.04)}
            #zaka-panel .zcard>b{display:block;font-size:11.5px;font-weight:700;color:#0f172a;margin-bottom:2px}
            #zaka-panel .zcard-info{background:#f5f7ff;border-color:#dbe3fe}
            #zaka-panel .zcard-warn{background:#fffbeb;border-color:#fde68a}

            #zaka-panel .zmt{display:block;margin:8px 0 3px;font-size:11px;font-weight:600;color:#334155}
            #zaka-panel .zlbl{font-size:11px;font-weight:600;color:#475569;margin-bottom:4px}
            #zaka-panel .zrow{display:flex;align-items:center;gap:6px;justify-content:space-between;margin-bottom:5px}
            #zaka-panel .zsub{font-size:11.5px;color:#334155;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
            #zaka-panel .zqid{font-size:9px;color:#94a3b8;max-width:48%;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
            #zaka-panel .zsmall{font-size:10.5px;color:#64748b;justify-content:flex-start;flex-wrap:wrap;gap:4px}
            #zaka-panel .zchips{display:flex;gap:5px;align-items:center;margin-bottom:7px;flex-wrap:wrap}
            #zaka-panel .zchip{background:#f1f5f9;color:#475569;border:1px solid #e2e8f0;border-radius:20px;padding:2px 8px;font:600 10px/1.5 -apple-system,"Segoe UI",Arial;cursor:default}
            #zaka-panel .zchip.h-ok{background:#ecfdf5;color:#047857;border-color:#a7f3d0}
            #zaka-panel .zchip.h-warn{background:#fffbeb;color:#b45309;border-color:#fcd34d}
            #zaka-panel .zchip.h-err{background:#fef2f2;color:#b91c1c;border-color:#fecaca}
            #zaka-panel .zlink{margin-left:auto;background:none;border:0;color:#4f46e5;font:700 10px -apple-system,"Segoe UI",Arial;cursor:pointer;padding:0}
            #zaka-panel .zmode{flex:1;padding:8px 6px;border:1.5px solid #e2e8f0;border-radius:10px;cursor:pointer;font:700 11px/1.3 -apple-system,"Segoe UI",Arial;background:#fff;color:#475569;transition:border-color .15s,background .15s,color .15s}
            #zaka-panel .zmode:hover{border-color:#c7d2fe}
            #zaka-panel .zmode.on{background:#4f46e5;color:#fff;border-color:#4f46e5}
            #zaka-panel .zmode span{font-weight:400;font-size:9px;opacity:.85}
            #zaka-panel .zgrid{display:grid;grid-template-columns:1fr 1fr;gap:6px;font-size:10px;color:#475569}
            #zaka-panel .zgrid label{display:block}
            #zaka-panel .znum{width:100%;padding:4px 5px;border:1px solid #cbd5e1;border-radius:7px;font-size:11px;margin-top:2px}

            #zaka-panel input:not([type="checkbox"]):not([type="radio"]):not([type="file"]),
            #zaka-panel select,#zaka-panel textarea{background:#fff;border:1px solid #cbd5e1!important;border-radius:8px!important;padding:6px 7px!important;font:11.5px -apple-system,"Segoe UI",Arial;color:#0f172a;outline:none;transition:border-color .15s,box-shadow .15s}
            #zaka-panel input:focus,#zaka-panel select:focus,#zaka-panel textarea:focus{border-color:#818cf8!important;box-shadow:0 0 0 3px rgba(99,102,241,.14)}

            #zaka-panel .zlist{max-height:220px;overflow:auto;border:1px solid #e2e8f0;border-radius:9px;background:#fff}
            #zaka-panel .zitem{padding:6px 8px;border-bottom:1px solid #f1f5f9;cursor:pointer;font-size:11px;line-height:1.35}
            #zaka-panel .zitem:hover{background:#f8fafc}
            #zaka-panel .zitem.sel{background:#eef2ff;box-shadow:inset 3px 0 0 #4f46e5}
            #zaka-panel .zitem .t{color:#1e293b;word-break:break-word}
            #zaka-panel .zmitem{display:flex;align-items:center;gap:5px;padding:4px 6px;border-bottom:1px solid #f1f5f9;font-size:11px}
            #zaka-panel .zmitem.off{opacity:.45}
            #zaka-panel .zmn{flex:1;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;color:#1e293b}
            #zaka-panel .zmb{font-size:8px;font-weight:700;color:#fff;background:#4f46e5;border-radius:4px;padding:1px 4px;white-space:nowrap}
            #zaka-panel .zmb.warn{background:#d97706}
            #zaka-panel .zmico{background:#fff;border:1px solid #e2e8f0;border-radius:6px;font:10px -apple-system,"Segoe UI",Arial;padding:1px 4px;cursor:pointer;color:#475569}
            #zaka-panel .zmico:hover{background:#eef2ff;border-color:#c7d2fe}
            #zaka-panel .zbadge{display:inline-block;padding:0 4px;border-radius:4px;font-size:9px;font-weight:700;color:#fff;margin-right:4px}
            #zaka-panel .zmuted{font-size:10px;color:#94a3b8;line-height:1.4}
            #zaka-panel .zstats{display:flex;gap:5px;flex-wrap:wrap;font-size:10px;color:#475569;margin-top:3px}
            #zaka-panel .zstat{background:#f1f5f9;border-radius:6px;padding:2px 6px}
            #zaka-panel .zlogline{padding:2px 0;border-bottom:1px solid #f8fafc;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;font:10px Consolas,Menlo,monospace}
            #zaka-panel details>summary{cursor:pointer;font-size:11px;font-weight:600;color:#334155;outline:none}
            #zaka-panel code{background:#f1f5f9;border-radius:4px;padding:0 3px;font-size:9.5px}

            /* ===== báo cáo kiểm tra ===== */
            #zaka-panel .zdg{display:flex;gap:7px;padding:6px 8px;border-bottom:1px solid #f1f5f9;font-size:10.5px;line-height:1.4}
            #zaka-panel .zdg:last-child{border-bottom:0}
            #zaka-panel .zdg .d{width:7px;height:7px;border-radius:50%;margin-top:5px;flex:none;background:#cbd5e1}
            #zaka-panel .zdg.ok .d{background:#10b981}
            #zaka-panel .zdg.warn .d{background:#f59e0b}
            #zaka-panel .zdg.err .d{background:#ef4444}
            #zaka-panel .zdg .n{font-weight:700;color:#0f172a}
            #zaka-panel .zdg .v{color:#475569;word-break:break-word}
            #zaka-panel .zdg .f{color:#94a3b8;font-size:9.5px;margin-top:2px}

            /* ===== thanh trạng thái ===== */
            #zaka-panel .zstat-bar{border-top:1px solid #e2e8f0;padding:6px 10px;background:#fff}
            #zaka-panel .zstat-bar #status-msg{font-size:11px;text-align:center;color:#334155;word-wrap:break-word;min-height:14px}
            #zaka-panel .zstat-bar #status-sub{font-size:10px;text-align:center;color:#94a3b8;word-wrap:break-word;min-height:12px}
        `;
        document.head.appendChild(st);
    }
    panel.id = 'zaka-panel';

    panel.innerHTML = `
        <div id="drag-header" class="zhead">
            <span class="zt">⚡ ONLUYEN AI TOOL<span class="zver">V13.0</span></span>
            <button id="zmin" title="Thu gọn / mở rộng">–</button>
        </div>
        <div id="ztabs">
            <button class="ztab on" data-tab="run">📊 Tổng</button>
            <button class="ztab" data-tab="config">⚙ Cấu hình</button>
            <button class="ztab" data-tab="model">🤖 Model</button>
            <button class="ztab" data-tab="import">📥 Import</button>
            <button class="ztab" data-tab="tool">🧰 Tool</button>
            <button class="ztab" data-tab="log">📋 Log</button>
        </div>
        <div id="zbody" style="padding:9px;overflow-y:auto;max-height:74vh;">

            <!-- ============ TAB 1: TỔNG QUAN ============ -->
            <div class="zpane on" data-pane="run">
                <div class="zrow">
                    <div class="zsub">Môn: <b id="display-subject" style="color:#0056b3;">Đang tải...</b></div>
                    <div id="display-qid" class="zqid">—</div>
                </div>

                <div class="zchips">
                    <span class="zchip" id="chip-src">📥 API JSON</span>
                    <span class="zchip" id="chip-send">🖱 Bấm màn hình</span>
                    <span class="zchip" id="chip-health" title="Bấm để kiểm tra hệ thống">🩺 Chưa kiểm tra</span>
                    <button class="zlink" id="chip-cfg">Đổi ›</button>
                </div>

                <button id="btn-auto" class="zb" style="padding:10px;font-size:12.5px;margin-bottom:8px;background:${autoMode ? '#059669' : '#64748b'};">
                    ${autoMode ? '⏸ Tự động: BẬT (bấm để tắt)' : '▶ Tự động: TẮT (bấm để bật)'}
                </button>

                <div class="zrow zsmall">
                    <span>Quét</span>
                    <input type="number" id="cfg-scan" value="3" min="1" max="30" style="width:42px;padding:2px;border:1px solid #ccc;border-radius:3px;">
                    <span>giây · chờ sau khi gửi</span>
                    <input type="number" id="cfg-delay" value="0" min="0" max="30" style="width:38px;padding:2px;border:1px solid #ccc;border-radius:3px;">
                    <span>giây</span>
                </div>

                <button id="btn-import" class="zb b-info" style="padding:9px;font-size:12px;margin-bottom:7px;">📥 Tải &amp; Phân Tích (Bước 1)</button>

                <div id="answer-section" style="display:none;">
                    <div style="font-weight:bold;margin-bottom:5px;font-size:12px;">Trả lời thủ công (tuỳ chọn):</div>
                    <div id="answer-input-container" style="margin-bottom:8px;"></div>
                    <button id="btn-advance" class="zb b-danger" style="padding:10px;font-size:13px;margin-bottom:5px;">🚀 Giải &amp; Chuyển Câu</button>
                    <div id="advance-hint" class="zmuted" style="text-align:center;">Tự giải → nộp đáp án → Next (khoá thì Bỏ qua)</div>
                </div>

                <div id="zstats" class="zstats"></div>

                <details class="zcard" style="margin-top:7px;padding:5px 7px;">
                    <summary>📋 Log gần đây <span id="log-preview-count" class="zmuted" style="font-weight:normal;"></span></summary>
                    <div id="log-preview" style="margin-top:4px;"></div>
                </details>
            </div>

            <!-- ============ TAB 2: CẤU HÌNH ============ -->
            <div class="zpane" data-pane="config">
                <div class="zcard zcard-info" style="border-color:#b9d2f7;">
                    <div class="zlbl">① Nguồn câu hỏi</div>
                    <div class="zg" style="margin-bottom:7px;">
                        <button id="src-api" class="zmode">📥 API JSON<br><span>import câu hỏi</span></button>
                        <button id="src-ocr" class="zmode">📸 CHỤP MÀN HÌNH<br><span>đọc chữ → AI</span></button>
                    </div>
                    <div class="zlbl">② Cách nộp đáp án</div>
                    <div class="zg" style="margin-bottom:6px;">
                        <button id="send-click" class="zmode">🖱 BẤM MÀN HÌNH<br><span>tool tự quét &amp; bấm</span></button>
                        <button id="send-api" class="zmode">📡 REQUEST API<br><span>không cần nút web</span></button>
                    </div>
                    <div id="mode-hint" style="font-size:10px;color:#64748b;line-height:1.45;background:#fff;border:1px solid #e2e8f0;border-radius:8px;padding:6px 7px;"></div>
                </div>

                <div class="zcard">
                    <b>③ Chuyển câu</b>
                    <select id="cfg-advance" style="width:100%;margin:5px 0 0;padding:4px;border:1px solid #ccc;border-radius:3px;font-size:12px;">
                        <option value="auto">Tự động: Next / TRẢ LỜI trước, khoá thì Bỏ qua</option>
                        <option value="next">Luôn bấm CÂU TIẾP THEO</option>
                        <option value="skip">Luôn bấm BỎ QUA</option>
                    </select>
                    <div class="zmuted" style="margin-top:4px;">Câu điền đáp án: web không có BỎ QUA — tool tự chọn nút phù hợp.</div>
                </div>

                <div class="zcard">
                    <b>④ Câu trả lời ngắn (chế độ 📸 chụp màn hình)</b>
                    <select id="cfg-ocr-text" style="width:100%;margin-top:6px;">
                        <option value="json">📡 Gửi JSON (giống web) — khuyến nghị</option>
                        <option value="dom">🖱 Điền ô web + bấm TRẢ LỜI</option>
                    </select>
                    <div class="zmuted" style="margin-top:5px;">
                        Gửi JSON gửi đúng payload web dùng: 1 ô → <code>["đáp án"]</code>, nhiều ô → mỗi ô một phần tử. Không cần gõ vào ô, không phụ thuộc nút web.<br>
                        Tool luôn kiểm tra lại với server; JSON không nhận mới tự điền ô.
                    </div>
                </div>

                <div class="zcard zcard-warn" style="border-color:#e6d9a2;">
                    <b style="color:#7a5b00;">⏱ THỜI GIAN CHO MODEL FREE</b>
                    <select id="cfg-preset" style="width:100%;padding:4px;border:1px solid #ccc;border-radius:3px;font-size:11px;margin:5px 0;">
                        <option value="fast">⚡ Nhanh: 20s/model · 32s tổng · 0.9s · 2s</option>
                        <option value="balanced">⚖️ Cân bằng: 30s · 45s · 1.2s · 2.5s (khuyến nghị)</option>
                        <option value="stable">🛡 Ổn định: 45s · 70s · 2s · 4s</option>
                        <option value="custom">✍️ Tuỳ chỉnh (sửa ô bên dưới)</option>
                    </select>
                    <div class="zgrid">
                        <label>Chờ 1 model (giây)<input id="cfg-t-ai" type="number" min="5" max="180" step="1" class="znum"></label>
                        <label>Tổng chờ AI (giây)<input id="cfg-t-budget" type="number" min="8" max="300" step="1" class="znum"></label>
                        <label>Bắn thêm model (ms)<input id="cfg-t-hedge" type="number" min="300" max="20000" step="100" class="znum"></label>
                        <label>Chờ web sau bấm (ms)<input id="cfg-t-click" type="number" min="800" max="30000" step="100" class="znum"></label>
                        <label>Model song song (1-4)<input id="cfg-t-par" type="number" min="1" max="4" step="1" class="znum"></label>
                    </div>
                    <label style="display:flex;align-items:flex-start;gap:5px;font-size:10px;color:#5a4a00;margin-top:6px;cursor:pointer;">
                        <input id="cfg-t-auto" type="checkbox" style="margin:2px 0 0;cursor:pointer;">
                        <span>Tự co giãn theo model <b>(lite 0.7× · flash 1× · pro 1.8×)</b></span>
                    </label>
                    <div class="zmuted" style="color:#8a7a30;margin-top:4px;">Giảm "Chờ 1 model" + tăng song song = nhanh hơn nhưng tốn quota free.</div>
                </div>
            </div>

            <!-- ============ TAB 3: MODEL AI ============ -->
            <div class="zpane" data-pane="model">
                <div class="zcard">
                    <b>🔑 Gemini API Key</b>
                    <input type="password" id="cfg-key" placeholder="Dán API key..." style="width:100%;padding:5px;margin:5px 0 0;border:1px solid #ccc;border-radius:3px;font-size:12px;">
                    <b class="zmt">Model chính (tuỳ chọn)</b>
                    <input type="text" id="cfg-model" placeholder="trống = dùng thứ tự list bên dưới" style="width:100%;padding:5px;border:1px solid #ccc;border-radius:3px;font-size:12px;">
                </div>

                <div class="zcard">
                    <b>📄 Import list model (.txt)</b>
                    <div class="zmuted" style="margin:3px 0 5px;">Mỗi dòng 1 model, ví dụ <code>gemini-2.5-flash-lite</code>. Dòng <code>#</code> là ghi chú. Tự lưu.</div>
                    <div class="zg">
                        <button id="mdl-file-btn" class="zb b-ok">📄 File .txt</button>
                        <button id="mdl-paste-btn" class="zb b-warn">📋 Dán list</button>
                    </div>
                    <label style="display:flex;align-items:center;gap:4px;font-size:10px;color:#41586f;margin-top:5px;cursor:pointer;">
                        <input type="checkbox" id="mdl-replace" checked style="margin:0;cursor:pointer;">
                        Thay thế list cũ (bỏ tick = thêm vào list đang có)
                    </label>
                    <input id="mdl-file" type="file" accept=".txt,text/plain" multiple style="display:none;">
                    <div id="mdl-paste-wrap" style="display:none;margin-top:5px;">
                        <textarea id="mdl-paste" placeholder="gemini-3.5-flash-lite&#10;gemini-2.5-flash-lite&#10;..." style="width:100%;height:72px;font-size:11px;padding:5px;border:1px solid #ccc;border-radius:4px;"></textarea>
                        <div class="zg" style="margin-top:5px;">
                            <button id="mdl-paste-ok" class="zb b-ok">Nhập</button>
                            <button id="mdl-paste-cancel" class="zb b-ghost">Huỷ</button>
                        </div>
                    </div>
                    <div id="mdl-msg" class="zmuted" style="margin-top:4px;"></div>
                </div>

                <div class="zcard" style="padding:6px;">
                    <div class="zrow" style="margin-bottom:5px;">
                        <b>🤖 Danh sách model</b>
                        <span id="mdl-count" class="zmuted">0</span>
                    </div>
                    <div id="mdl-list" class="zlist" style="max-height:200px;"></div>
                    <div class="zg" style="margin-top:6px;">
                        <button id="btn-testmodel" class="zb b-warn">🧪 Test tất cả</button>
                        <button id="mdl-export" class="zb b-dark">💾 Xuất .txt</button>
                    </div>
                    <div class="zg">
                        <button id="mdl-reset" class="zb b-ghost" style="color:#212529;">↺ Mặc định</button>
                        <button id="mdl-clear" class="zb b-ghost" style="color:#212529;">🗑 Xoá hết</button>
                    </div>
                    <div class="zmuted">Thứ tự trên = thứ tự thử. Tick = bật. Hết quota tự khoá đúng thời gian Google báo.</div>
                </div>
            </div>

            <!-- ============ TAB 4: IMPORT CÂU HỎI ============ -->
            <div class="zpane" data-pane="import">
                <div class="zcard">
                    <b>📥 IMPORT CÂU HỎI</b>
                    <div class="zmuted" style="margin:3px 0 6px;">Chọn 1 nguồn — mọi nguồn đều đổ vào cùng 1 danh sách bên dưới.</div>
                    <div class="zg">
                        <button id="imp-api" class="zb b-pri">📡 API trang</button>
                        <button id="imp-page" class="zb b-alt">🗂 Dữ liệu trang</button>
                    </div>
                    <div class="zg">
                        <button id="imp-file-btn" class="zb b-ok">📄 File .json</button>
                        <button id="imp-paste-btn" class="zb b-warn">📋 Dán JSON</button>
                    </div>
                    <div class="zg">
                        <button id="imp-ocr" class="zb b-info">📸 Chụp màn hình (OCR)</button>
                    </div>
                    <input id="imp-file" type="file" accept=".json,application/json,text/plain" multiple style="display:none;">
                    <div id="imp-paste-wrap" style="display:none;margin-top:6px;">
                        <textarea id="imp-paste" placeholder="Dán JSON (1 câu, mảng câu hỏi, hoặc nguyên payload API)..." style="width:100%;height:80px;font-size:11px;padding:5px;border:1px solid #ccc;border-radius:4px;"></textarea>
                        <div class="zg" style="margin-top:5px;">
                            <button id="imp-paste-ok" class="zb b-ok">Nhập</button>
                            <button id="imp-paste-cancel" class="zb b-ghost">Huỷ</button>
                        </div>
                    </div>
                    <div id="imp-msg" class="zmuted" style="margin-top:5px;"></div>
                </div>

                <div class="zcard">
                    <div style="display:flex;gap:6px;align-items:center;">
                        <input id="imp-search" type="text" placeholder="Tìm trong danh sách..." style="flex:1;padding:4px 6px;border:1px solid #ccc;border-radius:4px;font-size:11px;">
                        <span id="imp-count" class="zmuted">0 câu</span>
                    </div>
                    <div id="imp-list" class="zlist" style="margin-top:6px;"></div>
                    <div id="imp-detail" class="zmuted" style="margin-top:5px;">Chưa chọn câu nào.</div>
                    <div class="zg" style="margin-top:6px;">
                        <button id="imp-solve" class="zb b-danger">🤖 Giải câu chọn</button>
                        <button id="imp-submit" class="zb b-pri" disabled>📤 Nộp lên web</button>
                    </div>
                    <div class="zg">
                        <button id="imp-copy" class="zb b-dark">📋 Copy đáp án</button>
                        <button id="imp-export" class="zb b-ghost">💾 Xuất JSON</button>
                    </div>
                    <div class="zg">
                        <button id="imp-del" class="zb b-ghost">🗑 Xoá câu chọn</button>
                        <button id="imp-clear" class="zb b-ghost">🧹 Xoá tất cả</button>
                    </div>
                </div>

                <div id="download-section" class="zcard" style="display:none;">
                    <div class="zmuted" style="margin-bottom:5px;">Đã import câu đang mở! Tải về:</div>
                    <div class="zg">
                        <button id="btn-download-raw" class="zb b-info">Raw JSON</button>
                        <button id="btn-download-clean" class="zb b-ghost">Clean JSON</button>
                    </div>
                </div>
            </div>

            <!-- ============ TAB 5: CÔNG CỤ ============ -->
            <div class="zpane" data-pane="tool">
                <div class="zcard">
                    <div class="zrow" style="margin-bottom:4px;">
                        <b>🩺 Kiểm tra hệ thống</b>
                        <span id="diag-sum" class="zmuted">chưa chạy</span>
                    </div>
                    <div class="zg" style="margin-top:4px;margin-bottom:0;">
                        <button id="btn-diag" class="zb b-pri">🩺 Chạy kiểm tra</button>
                        <button id="btn-diag-copy" class="zb b-ghost">📋 Copy</button>
                    </div>
                    <div id="diag-out" class="zlist" style="max-height:250px;display:none;margin-top:7px;"></div>
                    <div id="diag-hint" class="zmuted" style="margin-top:5px;">Quét: token · problemId · Gemini key · model · đọc màn hình · dạng câu · ô nhập · nút nộp · payload so với payload thật của web. Mục nào lỗi sẽ ghi cách sửa.</div>
                </div>

                <div class="zcard">
                    <b>KIỂM TRA / SỬA LỖI</b>
                    <div class="zg" style="margin-top:6px;">
                        <button id="btn-check" class="zb b-ghost">🔍 Đã nộp chưa?</button>
                        <button id="btn-unstick" class="zb b-ok">🔧 Gỡ kẹt</button>
                    </div>
                    <div class="zg">
                        <button id="btn-inspect" class="zb b-warn">🔎 Soi nút chuyển câu</button>
                        <button id="btn-payload" class="zb b-info">📡 Payload Đúng/Sai</button>
                    </div>
                    <div class="zg">
                        <button id="btn-scan" class="zb b-alt">📸 Soi màn hình (OCR)</button>
                    </div>
                    <div class="zmuted">Câu điền đáp án: chế độ chụp màn hình mặc định gửi JSON (giống web); nếu JSON không nhận mới điền ô rồi bấm TRẢ LỜI.</div>
                </div>
            </div>

            <!-- ============ TAB 6: LOG ============ -->
            <div class="zpane" data-pane="log">
                <button id="btn-logs" class="zb b-dark" style="padding:9px;margin-bottom:8px;">📋 Mở bảng Logs chi tiết (kéo thả)</button>
                <div class="zcard" style="padding:6px 8px;">
                    <div style="display:flex;justify-content:space-between;font-size:10px;color:#6c757d;margin-bottom:3px;">
                        <span>Dòng mới nhất</span><span id="log-preview-count2"></span>
                    </div>
                    <div id="log-preview2" style="max-height:190px;overflow:hidden;"></div>
                </div>
            </div>

        </div>
        <div class="zstat-bar">
            <div id="status-msg"></div>
            <div id="status-sub"></div>
        </div>
    `;
    document.body.appendChild(panel);

    // ===== Bảng logs =====
    logPanelEl = document.createElement('div');
    logPanelEl.id = 'log-panel';
    logPanelEl.style.cssText = `
        position: fixed; left: 16px; bottom: 16px; width: 700px; max-width: 92vw;
        height: 460px; max-height: 80vh; background: #fff; border: 2px solid #343a40;
        border-radius: 8px; box-shadow: 0 8px 24px rgba(0,0,0,0.28); z-index: 100000;
        font-family: Consolas, Menlo, monospace; font-size: 12px; display: none;
        flex-direction: column; overflow: hidden;
    `;
    logPanelEl.innerHTML = `
        <div id="log-drag" title="Giữ chuột và kéo để di chuyển · đúp chuột để về góc mặc định" style="background:#343a40;color:#fff;padding:8px 10px;display:flex;align-items:center;gap:8px;cursor:move;user-select:none;">
            <span style="font-weight:bold;font-family:Arial;">⠿ 📋 LOGS CHI TIẾT</span>
            <span id="log-count" style="font-size:11px;color:#adb5bd;font-family:Arial;">0 dòng</span>
            <span style="flex:1"></span>
            <button id="log-copy" style="background:#495057;color:#fff;border:none;border-radius:3px;padding:4px 8px;cursor:pointer;font-size:11px;">Copy</button>
            <button id="log-export" style="background:#495057;color:#fff;border:none;border-radius:3px;padding:4px 8px;cursor:pointer;font-size:11px;">Tải .txt</button>
            <button id="log-clear" style="background:#a71d2a;color:#fff;border:none;border-radius:3px;padding:4px 8px;cursor:pointer;font-size:11px;">Xoá</button>
            <button id="log-close" style="background:#dc3545;color:#fff;border:none;border-radius:3px;padding:4px 8px;cursor:pointer;font-size:11px;font-weight:bold;">✕</button>
        </div>
        <div style="display:flex;gap:6px;padding:6px 8px;background:#f8f9fa;border-bottom:1px solid #ddd;align-items:center;flex-wrap:wrap;font-family:Arial;">
            <button class="log-flt" data-flt="ALL" style="padding:3px 8px;border:1px solid #ccc;border-radius:3px;background:#fff;cursor:pointer;font-size:11px;">Tất cả</button>
            <button class="log-flt" data-flt="ERR" style="padding:3px 8px;border:1px solid #ccc;border-radius:3px;background:#fff;cursor:pointer;font-size:11px;">Lỗi</button>
            <button class="log-flt" data-flt="AI" style="padding:3px 8px;border:1px solid #ccc;border-radius:3px;background:#fff;cursor:pointer;font-size:11px;">AI</button>
            <button class="log-flt" data-flt="API" style="padding:3px 8px;border:1px solid #ccc;border-radius:3px;background:#fff;cursor:pointer;font-size:11px;">API</button>
            <button class="log-flt" data-flt="OCR" style="padding:3px 8px;border:1px solid #ccc;border-radius:3px;background:#fff;cursor:pointer;font-size:11px;">📸 OCR</button>
            <button class="log-flt" data-flt="SEND" style="padding:3px 8px;border:1px solid #ccc;border-radius:3px;background:#fff;cursor:pointer;font-size:11px;">Nộp bài</button>
            <button class="log-flt" data-flt="NEXT" style="padding:3px 8px;border:1px solid #ccc;border-radius:3px;background:#fff;cursor:pointer;font-size:11px;">Chuyển câu</button>
            <input id="log-search" type="text" placeholder="Lọc theo từ khoá..." style="flex:1;min-width:120px;padding:3px 6px;border:1px solid #ccc;border-radius:3px;font-size:11px;box-sizing:border-box;">
        </div>
        <div id="log-body-wrap" style="flex:1;overflow:auto;background:#fff;">
            <table style="width:100%;border-collapse:collapse;table-layout:fixed;">
                <colgroup><col style="width:42px"><col style="width:74px"><col style="width:38px"><col style="width:56px"><col style="width:58px"><col></colgroup>
                <thead>
                    <tr style="position:sticky;top:0;background:#e9ecef;z-index:2;">
                        <th style="padding:3px 4px;text-align:left;font-size:10px;color:#495057;">#</th>
                        <th style="padding:3px 4px;text-align:left;font-size:10px;color:#495057;">Giờ</th>
                        <th style="padding:3px 4px;text-align:left;font-size:10px;color:#495057;">Lvl</th>
                        <th style="padding:3px 4px;text-align:left;font-size:10px;color:#495057;">Tag</th>
                        <th style="padding:3px 4px;text-align:right;font-size:10px;color:#495057;" title="Thời gian so với dòng trước">Δt</th>
                        <th style="padding:3px 4px;text-align:left;font-size:10px;color:#495057;">Nội dung</th>
                    </tr>
                </thead>
                <tbody id="log-body"></tbody>
            </table>
        </div>
        <div style="border-top:1px solid #ddd;background:#f8f9fa;padding:6px 8px;max-height:130px;overflow:auto;">
            <div style="font-size:10px;color:#868e96;font-family:Arial;margin-bottom:3px;">Chi tiết dòng được chọn (bấm vào 1 dòng ở trên):</div>
            <pre id="log-detail" style="margin:0;white-space:pre-wrap;word-break:break-word;font-size:11px;color:#212529;font-family:Consolas,Menlo,monospace;">—</pre>
        </div>
        <div id="log-resize" title="Kéo để đổi kích thước" style="position:absolute;right:0;bottom:0;width:18px;height:18px;cursor:nwse-resize;background:linear-gradient(135deg,rgba(0,0,0,0) 48%,#868e96 48%);"></div>
    `;
    document.body.appendChild(logPanelEl);

    logBodyEl = document.getElementById('log-body');
    logDetailEl = document.getElementById('log-detail');
    logCountEl = document.getElementById('log-count');

    logBodyEl.addEventListener('click', (e) => {
        const tr = e.target.closest('tr[data-logid]');
        if (!tr) return;
        const id = Number(tr.dataset.logid);
        logSelectedId = id;
        const entry = LOGS.find(x => x.id === id);
        if (entry && logDetailEl) {
            logDetailEl.innerText = `#${entry.id}  ${fmtTime(entry.t)}  [${entry.level}] [${entry.tag}]\n${entry.msg}` +
                (entry.meta !== null ? `\n\n${fmtMeta(entry.meta)}` : '');
        }
        renderLogs();
    });

    document.querySelectorAll('.log-flt').forEach(btn => {
        btn.addEventListener('click', () => {
            logFilter = btn.dataset.flt;
            document.querySelectorAll('.log-flt').forEach(b => {
                const on = b.dataset.flt === logFilter;
                b.style.background = on ? '#0056b3' : '#fff';
                b.style.color = on ? '#fff' : '#212529';
                b.style.borderColor = on ? '#0056b3' : '#ccc';
            });
            renderLogs();
        });
    });

    document.getElementById('log-search').addEventListener('input', (e) => {
        logQuery = e.target.value.trim();
        renderLogs();
    });

    document.getElementById('log-close').addEventListener('click', () => toggleLogPanel(false));
    document.getElementById('log-clear').addEventListener('click', () => {
        LOGS.length = 0; errCount = 0; logSelectedId = null;
        if (logDetailEl) logDetailEl.innerText = '—';
        log('INFO', 'LOG', 'Đã xoá toàn bộ log');
        renderLogs();
    });
    document.getElementById('log-copy').addEventListener('click', async () => {
        const txt = logToText() || '(trống)';
        try {
            if (typeof GM_setClipboard === 'function') GM_setClipboard(txt, 'text');
            else await navigator.clipboard.writeText(txt);
            setStatus('📋 Đã copy log vào clipboard.');
        } catch (err) {
            const ta = document.createElement('textarea');
            ta.value = txt; document.body.appendChild(ta); ta.select();
            try { document.execCommand('copy'); } catch (e) { /* ignore */ }
            document.body.removeChild(ta);
            setStatus('📋 Đã copy log.');
        }
    });
    document.getElementById('log-export').addEventListener('click', () => {
        const d = new Date();
        const name = `onluyen_logs_${d.getFullYear()}${pad2(d.getMonth() + 1)}${pad2(d.getDate())}_${pad2(d.getHours())}${pad2(d.getMinutes())}.txt`;
        const blob = new Blob([logToText() || '(trống)'], { type: 'text/plain;charset=utf-8' });
        const url = URL.createObjectURL(blob);
        const a = document.createElement('a');
        a.href = url; a.download = name;
        document.body.appendChild(a); a.click(); document.body.removeChild(a);
        URL.revokeObjectURL(url);
        log('INFO', 'LOG', `Đã tải file log: ${name}`);
    });

    // Kéo thả panel chính
    const dragHeader = document.getElementById('drag-header');
    let isDragging = false, offsetX = 0, offsetY = 0;
    dragHeader.addEventListener('mousedown', (e) => {
        isDragging = true;
        offsetX = e.clientX - panel.getBoundingClientRect().left;
        offsetY = e.clientY - panel.getBoundingClientRect().top;
    });
    document.addEventListener('mousemove', (e) => {
        if (isDragging) {
            panel.style.left = (e.clientX - offsetX) + 'px';
            panel.style.top = (e.clientY - offsetY) + 'px';
            panel.style.right = 'auto';
        }
    });
    document.addEventListener('mouseup', () => { isDragging = false; });

    // ===== Bảng log: kéo di chuyển + kéo góc để đổi kích thước =====
    (function initLogWindow() {
        const head = document.getElementById('log-drag');
        const grip = document.getElementById('log-resize');
        try {
            const saved = JSON.parse(localStorage.getItem(LS_LOG_GEOM) || 'null');
            if (saved && Number.isFinite(saved.left)) {
                logPanelEl.style.left = saved.left + 'px';
                logPanelEl.style.top = saved.top + 'px';
                logPanelEl.style.bottom = 'auto';
                if (saved.w) logPanelEl.style.width = saved.w + 'px';
                if (saved.h) logPanelEl.style.height = saved.h + 'px';
            }
        } catch (e) { /* ignore */ }

        let drag = null, resizing = null;
        if (head) {
            head.addEventListener('mousedown', (e) => {
                if (e.target.closest('button') || e.target.closest('select')) return;
                const r = logPanelEl.getBoundingClientRect();
                drag = { dx: e.clientX - r.left, dy: e.clientY - r.top };
                logPanelEl.style.bottom = 'auto';
                e.preventDefault();
            });
        }
        if (grip) {
            grip.addEventListener('mousedown', (e) => {
                const r = logPanelEl.getBoundingClientRect();
                resizing = { x: e.clientX, y: e.clientY, w: r.width, h: r.height };
                e.preventDefault();
                e.stopPropagation();
            });
        }
        document.addEventListener('mousemove', (e) => {
            if (drag) {
                const left = Math.min(Math.max(e.clientX - drag.dx, 0), Math.max(0, window.innerWidth - 140));
                const top = Math.min(Math.max(e.clientY - drag.dy, 0), Math.max(0, window.innerHeight - 60));
                logPanelEl.style.left = left + 'px';
                logPanelEl.style.top = top + 'px';
            } else if (resizing) {
                const w = Math.min(Math.max(380, resizing.w + (e.clientX - resizing.x)), window.innerWidth - 20);
                const h = Math.min(Math.max(180, resizing.h + (e.clientY - resizing.y)), window.innerHeight - 20);
                logPanelEl.style.width = w + 'px';
                logPanelEl.style.height = h + 'px';
            }
        });
        document.addEventListener('mouseup', () => {
            if (!drag && !resizing) return;
            drag = null; resizing = null;
            try {
                localStorage.setItem(LS_LOG_GEOM, JSON.stringify({
                    left: parseInt(logPanelEl.style.left, 10) || 0,
                    top: parseInt(logPanelEl.style.top, 10) || 0,
                    w: logPanelEl.offsetWidth, h: logPanelEl.offsetHeight
                }));
            } catch (e) { /* ignore */ }
        });
        if (head) head.addEventListener('dblclick', () => {
            logPanelEl.style.left = '16px';
            logPanelEl.style.top = 'auto';
            logPanelEl.style.bottom = '16px';
            logPanelEl.style.width = '700px';
            logPanelEl.style.height = '460px';
            try { localStorage.removeItem(LS_LOG_GEOM); } catch (e) { /* ignore */ }
        });
    })();

    // ==========================================
    // 2. THAM CHIẾU DOM
    // ==========================================
    const cfgKey = document.getElementById('cfg-key');
    const cfgModel = document.getElementById('cfg-model');
    const cfgScan = document.getElementById('cfg-scan');
    const cfgDelay = document.getElementById('cfg-delay');
    const statusMsg = document.getElementById('status-msg');
    const statusSub = document.getElementById('status-sub');
    const btnImport = document.getElementById('btn-import');
    const btnAuto = document.getElementById('btn-auto');
    const btnCheck = document.getElementById('btn-check');
    const btnLogs = document.getElementById('btn-logs');
    const downloadSection = document.getElementById('download-section');
    const answerSection = document.getElementById('answer-section');
    const answerInputContainer = document.getElementById('answer-input-container');
    const displaySubject = document.getElementById('display-subject');
    const displayQid = document.getElementById('display-qid');

    const btnAdvance = document.getElementById('btn-advance');
    const cfgAdvance = document.getElementById('cfg-advance');

    cfgKey.value = localStorage.getItem(LS_KEY) || '';
    // Model cũ (4-hydrogen / 3.8-flash) hay chết quota -> bỏ, để trống = tự ưu tiên model free
    (function migrateModel() {
        const saved = (localStorage.getItem(LS_MODEL) || '').trim();
        const known = modelAll();
        // Model đã lưu mà không còn trong list -> để trống, dùng đúng thứ tự list
        if (saved && known.includes(saved) && !/gemini-4-|gemini-3\.8-/.test(saved)) {
            cfgModel.value = saved;
        } else {
            if (saved) localStorage.removeItem(LS_MODEL);
            cfgModel.value = '';
        }
    })();
    cfgScan.value = localStorage.getItem(LS_SCAN) || '3';
    cfgAdvance.value = advanceMode();

    cfgKey.addEventListener('input', () => localStorage.setItem(LS_KEY, cfgKey.value.trim()));
    cfgModel.addEventListener('input', () => {
        const v = cfgModel.value.trim();
        if (v) localStorage.setItem(LS_MODEL, v); else localStorage.removeItem(LS_MODEL);
    });
    cfgAdvance.addEventListener('change', () => {
        localStorage.setItem(LS_ADVANCE, cfgAdvance.value);
        const hint = document.getElementById('advance-hint');
        if (hint) hint.innerText = cfgAdvance.value === 'skip'
            ? 'Tự giải → nộp → bấm BỎ QUA để sang câu'
            : (cfgAdvance.value === 'next' ? 'Tự giải → nộp → bấm CÂU TIẾP THEO' : 'Thử Next trước, không được thì bấm BỎ QUA');
        log('INFO', 'APP', 'Chuyển câu bằng: ' + cfgAdvance.options[cfgAdvance.selectedIndex].text);
    });
    cfgScan.addEventListener('change', () => {
        const v = parseInt(cfgScan.value, 10);
        cfgScan.value = isNaN(v) ? 3 : Math.min(Math.max(v, 1), 30);
        localStorage.setItem(LS_SCAN, cfgScan.value);
        startWatchdog();
    });

    // ==========================================
    // 1b. CHẾ ĐỘ CHẠY + THỜI GIAN CHO MODEL FREE
    // ==========================================
    const cfgT = {
        ai: document.getElementById('cfg-t-ai'),
        budget: document.getElementById('cfg-t-budget'),
        hedge: document.getElementById('cfg-t-hedge'),
        click: document.getElementById('cfg-t-click'),
        par: document.getElementById('cfg-t-par')
    };
    const cfgPreset = document.getElementById('cfg-preset');
    const cfgTAuto = document.getElementById('cfg-t-auto');
    const btnSrcApi = document.getElementById('src-api');
    const btnSrcOcr = document.getElementById('src-ocr');
    const btnSendClick = document.getElementById('send-click');
    const btnSendApi = document.getElementById('send-api');
    const modeHint = document.getElementById('mode-hint');

    const PRESETS = {
        fast:     { ai: 20000, budget: 32000, hedge: 900,   click: 2000, par: 3 },
        balanced: { ai: 30000, budget: 45000, hedge: 1200,  click: 2500, par: 2 },
        stable:   { ai: 45000, budget: 70000, hedge: 2000,  click: 4000, par: 2 }
    };

    function applyPreset(name) {
        const p = PRESETS[name];
        if (!p) return;
        [['ai', LS_T_AI], ['budget', LS_T_BUDGET], ['hedge', LS_T_HEDGE], ['click', LS_T_CLICK], ['par', LS_T_PAR]].forEach(([k, key]) => {
            localStorage.setItem(key, String(p[k]));
        });
        localStorage.setItem(LS_PRESET, name);
        syncTimingInputs();
        log('INFO', 'APP', `Đặt thời gian: ${name}`, p);
    }

    // Ô "giây" hiển thị theo giây (giá trị lưu vẫn là ms) — trước đây hiện 30000 vào ô ghi "(giây)",
    // người dùng sửa thành 30 lại bị kẹp về 5s -> sai thời gian chờ.
    const TIME_FIELDS = [
        { k: 'ai', key: LS_T_AI, unit: 1000, min: 5, max: 180 },      // giây
        { k: 'budget', key: LS_T_BUDGET, unit: 1000, min: 8, max: 300 },// giây
        { k: 'hedge', key: LS_T_HEDGE, unit: 1, min: 300, max: 20000 }, // ms
        { k: 'click', key: LS_T_CLICK, unit: 1, min: 800, max: 30000 }, // ms
        { k: 'par', key: LS_T_PAR, unit: 1, min: 1, max: 4 }            // model song song
    ];

    function syncTimingInputs() {
        cfgT.ai.value = Math.round(getAiTimeout() / 1000);
        cfgT.budget.value = Math.round(getAiBudget() / 1000);
        cfgT.hedge.value = getHedgeMs();
        cfgT.click.value = getClickWait();
        cfgT.par.value = getParallel();
        cfgTAuto.checked = isModelAutoTime();
        const saved = localStorage.getItem(LS_PRESET) || 'balanced';
        cfgPreset.value = PRESETS[saved] ? saved : 'custom';
    }

    function styleModeBtn(btn, on) {
        // Dùng class thay vì ghi 4 thuộc tính style mỗi lần đổi chế độ
        if (btn) btn.classList.toggle('on', !!on);
    }

    function updateModeUI() {
        const src = sourceMode(), snd = sendMode();
        styleModeBtn(btnSrcApi, src === 'api');
        styleModeBtn(btnSrcOcr, src === 'ocr');
        styleModeBtn(btnSendClick, snd === 'click');
        styleModeBtn(btnSendApi, snd === 'api');
        const chipSrc = document.getElementById('chip-src');
        const chipSend = document.getElementById('chip-send');
        if (chipSrc) chipSrc.textContent = src === 'ocr' ? '📸 Chụp màn hình' : '📥 API JSON';
        if (chipSend) chipSend.textContent = snd === 'api' ? '📡 Request API' : '🖱 Bấm màn hình';
        // Bật cái này thì tắt cái kia (mỗi nhóm chỉ 1 chế độ)
        if (modeHint) {
            modeHint.innerHTML = src === 'ocr'
                ? `📸 <b>Chụp màn hình:</b> tool tự đọc chữ đang hiện trên đề → gửi AI → nộp. Không cần API onluyen, dùng được cả khi import JSON lỗi. <br>Nộp: <b>${snd === 'click' ? 'tự bấm trên màn hình' : 'request API (riêng trắc nghiệm vẫn phải bấm vì không có idOption)'}</b>. Câu trả lời ngắn luôn gửi JSON như web (đổi ở mục ④).`
                : `📥 <b>API JSON:</b> tải đề bằng request API rồi lọc dữ liệu gửi AI (nhanh và chính xác nhất). <br>Nộp: <b>${snd === 'click' ? 'tự quét &amp; bấm nút trên màn hình' : 'request API, không cần bấm nút web'}</b>.`;
        }
        if (btnImport) btnImport.innerHTML = src === 'ocr' ? '📸 Chụp &amp; Giải' : '📥 Tải &amp; Phân Tích (Bước 1)';
        if (displayQid) displayQid.title = src === 'ocr' ? 'chế độ đọc màn hình' : 'chế độ API';
    }

    function setSourceMode(m) {
        localStorage.setItem(LS_SRC, m === 'ocr' ? 'ocr' : 'api');
        currentQuestionData = null;
        if (answerInputContainer) answerInputContainer.innerHTML = '';
        updateModeUI();
        log('INFO', 'APP', m === 'ocr' ? 'Chế độ 2: CHỤP MÀN HÌNH → OCR → AI' : 'Chế độ 1: IMPORT JSON → lọc → AI');
        setStatus(m === 'ocr' ? '📸 Đã bật đọc màn hình.' : '📥 Đã bật import JSON.');
    }

    function setSendMode(m) {
        localStorage.setItem(LS_SEND, m === 'api' ? 'api' : 'click');
        updateModeUI();
        log('INFO', 'APP', m === 'api' ? 'Nộp bài: REQUEST API' : 'Nộp bài: BẤM TRÊN MÀN HÌNH');
        setStatus(m === 'api' ? '📡 Nộp bằng request API.' : '🖱 Nộp bằng bấm màn hình.');
    }

    if (btnSrcApi) btnSrcApi.addEventListener('click', () => setSourceMode('api'));
    if (btnSrcOcr) btnSrcOcr.addEventListener('click', () => setSourceMode('ocr'));
    if (btnSendClick) btnSendClick.addEventListener('click', () => setSendMode('click'));
    if (btnSendApi) btnSendApi.addEventListener('click', () => setSendMode('api'));

    if (cfgPreset) cfgPreset.addEventListener('change', () => {
        const v = cfgPreset.value;
        if (v === 'custom') { localStorage.setItem(LS_PRESET, 'custom'); return; }
        applyPreset(v);
    });
    cfgTAuto.addEventListener('change', () => {
        localStorage.setItem(LS_T_AUTO, cfgTAuto.checked ? '1' : '0');
        log('INFO', 'CFG', `Tự co giãn thời gian theo model: ${cfgTAuto.checked ? 'BẬT' : 'TẮT'}`, {
            viDu: { 'flash-lite': modelTimeout('gemini-3.1-flash-lite'), 'flash': modelTimeout('gemini-3.6-flash'), 'pro': modelTimeout('gemini-2.5-pro') }
        });
    });

    TIME_FIELDS.forEach((f) => {
        const el = cfgT[f.k];
        if (!el) return;
        el.addEventListener('change', () => {
            const raw = parseFloat(el.value);
            const v = isNaN(raw) ? f.min : Math.min(Math.max(raw, f.min), f.max);
            el.value = v;
            localStorage.setItem(f.key, String(Math.round(v * f.unit)));
            localStorage.setItem(LS_PRESET, 'custom');
            if (cfgPreset) cfgPreset.value = 'custom';
            log('INFO', 'APP', `Thời gian đổi: ${f.k} = ${v}${f.unit === 1000 ? 's' : (f.k === 'par' ? '' : 'ms')}`);
        });
    });
    syncTimingInputs();
    updateModeUI();

    // Người dùng sửa tay trên form -> nút Giải & Chuyển Câu sẽ nộp đúng giá trị đã sửa
    answerInputContainer.addEventListener('input', () => { manualDirty = true; });
    answerInputContainer.addEventListener('change', () => { manualDirty = true; });

    // Chỉ ghi khi đổi nội dung — vòng quét gọi rất nhiều lần, tránh reflow vô ích
    const setStatus = (t) => {
        const v = String(t == null ? '' : t);
        if (statusMsg.textContent !== v) statusMsg.textContent = v;
    };
    const setStatusSub = (t) => {
        const v = String(t == null ? '' : t);
        if (statusSub.textContent !== v) statusSub.textContent = v;
    };
    const getDelay = () => {
        const v = parseInt(cfgDelay.value, 10);
        return (isNaN(v) ? 0 : v) * 1000;
    };
    const getScanMs = () => {
        const v = parseInt(cfgScan.value, 10);
        return (isNaN(v) ? 3 : Math.min(Math.max(v, 1), 30)) * 1000;
    };
    const sleep = (ms) => new Promise(r => setTimeout(r, ms));

    // ==========================================
    // 3. TIỆN ÍCH
    // ==========================================
    function getIdsFromUrl() {
        const parts = window.location.pathname.split('/').filter(Boolean);
        if (parts.length >= 5 && parts[0] === 'practices' && parts[1] === 'step') {
            currentSubjectCode = parts[2];
            currentPracticeId = parts[3];
            currentQuestionId = parts[4];
            displaySubject.innerText = SUBJECT_MAP[currentSubjectCode] || currentSubjectCode;
            displaySubject.style.color = '#0056b3';
            displayQid.innerText = `practiceId: ${currentPracticeId} | questionId: ${currentQuestionId}`;
            return true;
        }
        if (parts.length === 4 && parts[0] === 'practices' && parts[1] === 'step') {
            currentSubjectCode = null;
            currentPracticeId = parts[2];
            currentQuestionId = parts[3];
            displaySubject.innerText = 'Không xác định (URL cũ)';
            displaySubject.style.color = '#dc3545';
            displayQid.innerText = `practiceId: ${currentPracticeId} | questionId: ${currentQuestionId}`;
            return true;
        }
        displaySubject.innerText = 'Chưa vào câu hỏi';
        displaySubject.style.color = '#888';
        displayQid.innerText = '—';
        return false;
    }

    /** Token JWT lấy 1 lần, cache 60s (trước đây quét toàn bộ storage mỗi lần gọi -> chậm). */
    function findBearerToken(force) {
        if (!force && tokenCache.v && Date.now() < tokenCache.exp) return tokenCache.v;
        const found = scanTokenInStorage();
        if (found) tokenCache = { v: found, exp: Date.now() + 60000 };
        return found;
    }

    function scanTokenInStorage() {
        const storages = [window.localStorage, window.sessionStorage];
        for (const storage of storages) {
            for (let i = 0; i < storage.length; i++) {
                const val = storage.getItem(storage.key(i));
                if (val && typeof val === 'string') {
                    if (val.startsWith('eyJ') && val.split('.').length === 3) return val;
                    if (val.indexOf('eyJ') === -1) continue;
                    try {
                        const parsed = JSON.parse(val);
                        const findInObj = (obj, depth) => {
                            if (!obj || typeof obj !== 'object' || depth > 6) return null;
                            for (const k in obj) {
                                if (typeof obj[k] === 'string' && obj[k].startsWith('eyJ')) return obj[k];
                                if (typeof obj[k] === 'object' && obj[k] !== null) {
                                    const res = findInObj(obj[k], depth + 1);
                                    if (res) return res;
                                }
                            }
                            return null;
                        };
                        const res = findInObj(parsed, 0);
                        if (res) return res;
                    } catch (e) { /* bỏ qua */ }
                }
            }
        }
        return null;
    }

    function downloadJSON(data, filename) {
        const blob = new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' });
        const url = URL.createObjectURL(blob);
        const a = document.createElement('a');
        a.href = url; a.download = filename;
        document.body.appendChild(a); a.click();
        document.body.removeChild(a); URL.revokeObjectURL(url);
    }

    function cleanData(data) {
        const clone = JSON.parse(JSON.stringify(data));
        const sanitize = (html) => html && html.replace(/src="data:image\/[^;]+;base64,[^"]+"/g, 'src="[ẢNH_BASE64_ĐÃ_XÓA]"');
        const langs = clone.dataStandard && clone.dataStandard.languagesData;
        if (langs) {
            for (const lang in langs) {
                if (langs[lang].content) langs[lang].content = sanitize(langs[lang].content);
                if (Array.isArray(langs[lang].options)) {
                    langs[lang].options.forEach(opt => { if (opt.content) opt.content = sanitize(opt.content); });
                }
            }
        }
        return clone;
    }

    /** Kiểm tra hiển thị: ưu tiên getBoundingClientRect (rẻ) trước getComputedStyle (đắt). */
    function isVisible(el) {
        if (!el || !el.isConnected) return false;
        if (panel.contains(el)) return false;
        if (logPanelEl && logPanelEl.contains(el)) return false;
        const rect = el.getBoundingClientRect();
        if (rect.width <= 0 || rect.height <= 0) return false;
        const style = window.getComputedStyle(el);
        return style.display !== 'none' && style.visibility !== 'hidden' && style.opacity !== '0';
    }

    function txt(el) {
        return ((el && (el.innerText || el.textContent)) || '').replace(/\s+/g, ' ').trim().toUpperCase();
    }

    /** fetch có timeout — chống treo vĩnh viễn khi mạng lag. */
    async function fetchT(url, opts, timeoutMs) {
        const ctrl = new AbortController();
        const timer = setTimeout(() => ctrl.abort(), timeoutMs || API_TIMEOUT);
        const t0 = performance.now();
        try {
            const res = await fetch(url, Object.assign({}, opts, { signal: ctrl.signal }));
            const body = await res.text();
            return { res, body, ms: Math.round(performance.now() - t0) };
        } catch (e) {
            if (e && e.name === 'AbortError') throw new Error(`Quá thời gian chờ (${timeoutMs || API_TIMEOUT}ms)`);
            throw e;
        } finally {
            clearTimeout(timer);
        }
    }

    /** Chốt cứng thời gian cho 1 promise. */
    function withTimeout(promise, ms, label) {
        let timer = null;
        const timeout = new Promise((_, reject) => {
            timer = setTimeout(() => reject(new Error(`Timeout ${label} (${ms}ms)`)), ms);
        });
        return Promise.race([promise, timeout]).finally(() => clearTimeout(timer));
    }

    // ==========================================
    // 4. TÌM NÚT (NEXT / SKIP)
    // ==========================================
    const FAST_BTN_SEL = 'button, a, [role="button"], .btn, input[type="button"], input[type="submit"]';

    // Cache danh sách nút: watchdog chạy mỗi vòng mà quét cả DOM thì trang rất giật
    let btnCache = { at: 0, items: [] };
    function invalidateBtnCache() { btnCache = { at: 0, items: [] }; }

    function collectButtonCandidates() {
        const now = Date.now();
        if (now - btnCache.at < BTN_CACHE_MS) return btnCache.items;
        const items = [];
        const fast = document.querySelectorAll(FAST_BTN_SEL);
        for (let i = 0; i < fast.length; i++) {
            const el = fast[i];
            if (panel.contains(el)) continue;
            if (logPanelEl && logPanelEl.contains(el)) continue;
            if (el.children.length > 3) continue;
            if (!isVisible(el)) continue;
            const t = txt(el);
            if (t) items.push({ el, t });
        }
        btnCache = { at: now, items };
        return items;
    }

    function findButtonByText(list) {
        const items = collectButtonCandidates();
        // khớp tuyệt đối trước
        for (const it of items) for (const key of list) if (it.t === key) return it.el;
        // rồi mới khớp mềm
        for (const it of items) {
            if (it.t.length > 30) continue;
            for (const key of list) if (it.t.includes(key)) return it.el;
        }
        // vòng cuối: span/div bọc chữ (giới hạn để không treo trang)
        const slow = document.querySelectorAll('span, div');
        const limit = Math.min(slow.length, 2500);
        for (let i = 0; i < limit; i++) {
            const el = slow[i];
            if (panel.contains(el)) continue;
            if (logPanelEl && logPanelEl.contains(el)) continue;
            if (el.children.length > 1) continue;
            const t = txt(el);
            if (!t || t.length > 30) continue;
            for (const key of list) {
                if (t === key || t.includes(key)) {
                    if (isVisible(el)) return el;
                }
            }
        }
        return null;
    }

    const findNextButton = () => findButtonByText(NEXT_TEXTS);
    const findSkipButton = () => findButtonByText(SKIP_TEXTS);

    /**
     * Nút TRẢ LỜI — nút duy nhất để nộp + sang câu của dạng ĐIỀN ĐÁP ÁN.
     * Loại trừ "XEM TRẢ LỜI" / "XEM ĐÁP ÁN" (đó là nút xem lời giải, bấm vào là sai việc).
     */
    function findSubmitButton() {
        const items = collectButtonCandidates();
        // Loại "XEM TRẢ LỜI / XEM ĐÁP ÁN / HƯỚNG DẪN / GIẢI THÍCH", nhưng KHÔNG loại "GỬI ĐÁP ÁN"
        const isBad = (t) => /XEM |HƯỚNG DẪN|GIẢI THÍCH|CÂU TRẢ LỜI|^ĐÁP ÁN|^LỜI GIẢI/.test(t);
        const exact = items.filter(it => it.t && it.t.length <= 24 && !isBad(it.t) && SUBMIT_TEXTS.indexOf(it.t) >= 0);
        if (exact.length) return exact[exact.length - 1].el;   // nút nộp thật thường nằm cuối trang
        const soft = items.filter(it => {
            const t = it.t;
            if (!t || t.length > 24 || isBad(t)) return false;
            return SUBMIT_TEXTS.some(k => k.length > 4 && t.indexOf(k) === 0);
        });
        return soft.length ? soft[soft.length - 1].el : null;
    }

    // ---------- NHẬN DIỆN TRẠNG THÁI NÚT ----------
    function closestClickable(el) {
        if (!el) return null;
        return el.closest('button, [role="button"], a, label, input[type="submit"], input[type="button"]') || el;
    }

    /** Nút có thật sự bấm được không? (đây là gốc của lỗi "báo đã bấm mà web không chuyển") */
    function buttonState(el) {
        const t = closestClickable(el);
        if (!t) return { target: null, disabled: true, pe: 'none', cls: '', why: 'không có phần tử' };
        const cls = String(t.className || '');
        const style = window.getComputedStyle(t);
        let why = '';
        let disabled = false;
        if (t.disabled) { disabled = true; why = 'thuộc tính disabled'; }
        if (!disabled && t.getAttribute('aria-disabled') === 'true') { disabled = true; why = 'aria-disabled=true'; }
        if (!disabled && /(^|[\s-])(disabled|is-disabled|Mui-disabled|ant-btn-disabled)([\s-]|$)/i.test(cls)) { disabled = true; why = 'class disabled'; }
        if (!disabled && style.pointerEvents === 'none') { disabled = true; why = 'pointer-events:none'; }
        if (!disabled && style.opacity !== '' && Number(style.opacity) < 0.4) { disabled = true; why = 'opacity thấp (nút mờ)'; }
        // Nút có hiện nhưng bị lớp khác (loading mask / popup) phủ lên -> bấm vào là bấm trúng lớp đó
        if (!disabled && typeof document.elementFromPoint === 'function') {
            const b = t.getBoundingClientRect();
            if (b.width > 0 && b.height > 0) {
                let onTop = null;
                try { onTop = document.elementFromPoint(b.left + b.width / 2, b.top + b.height / 2); } catch (e) { onTop = null; }
                if (onTop && onTop !== t && !t.contains(onTop) && !onTop.contains(t)) {
                    disabled = true;
                    why = 'bị che bởi ' + String(onTop.tagName || '').toLowerCase() + (onTop.className ? '.' + String(onTop.className).split(' ')[0].slice(0, 30) : '');
                }
            }
        }
        return { target: t, disabled, pe: style.pointerEvents, cls: cls.slice(0, 100), why };
    }

    // ---------- DẤU HIỆU CHUYỂN CÂU THẬT ----------
    function parseIdsFromPath() {
        const parts = location.pathname.split('/').filter(Boolean);
        if (parts.length >= 5 && parts[0] === 'practices' && parts[1] === 'step') {
            return { subject: parts[2], pid: parts[3], qid: parts[4] };
        }
        if (parts.length === 4 && parts[0] === 'practices' && parts[1] === 'step') {
            return { subject: null, pid: parts[2], qid: parts[3] };
        }
        return null;
    }

    function hashStr(s) {
        let h = 0;
        for (let i = 0; i < s.length; i++) { h = (h * 31 + s.charCodeAt(i)) | 0; }
        return h;
    }

    /** Số câu đang hiển thị trên web ("Câu 3/10"). Đổi câu là số này đổi -> tín hiệu mạnh nhất. */
    function questionIndexText() {
        const areas = [document.querySelector('main'), document.querySelector('#root'), document.querySelector('[class*="question"]'), document.body];
        for (let i = 0; i < areas.length; i++) {
            const el = areas[i];
            if (!el || panel.contains(el)) continue;
            const t = el.innerText || '';
            const m = t.match(/C[ÂA]U\s*(\d+)\s*\/\s*(\d+)/i);
            if (m) return m[1] + '/' + m[2];
        }
        return '';
    }

    /** Vân tay câu đang hiển thị. head = 200 ký tự đầu của khối nội dung lớn nhất:
     *  khi web chỉ thêm phần "đúng/sai" hoặc giải thích bên dưới thì head không đổi,
     *  còn khi sang câu mới thì head đổi -> không báo "đã chuyển câu" sai. */
    function pageSignature() {
        const ids = parseIdsFromPath();
        const sels = '[class*="question"], [class*="Question"], [class*="content"], [class*="Content"], main, article';
        let best = '';
        const list = document.querySelectorAll(sels);
        for (let i = 0; i < list.length; i++) {
            const el = list[i];
            if (el === document.body) continue;
            if (panel.contains(el) || (logPanelEl && logPanelEl.contains(el))) continue;
            if (el.contains(panel) || (logPanelEl && el.contains(logPanelEl))) continue;
            const r = el.getBoundingClientRect();
            if (r.width < 200 || r.height < 40) continue;
            const t = (el.innerText || '').replace(/\s+/g, ' ').trim();
            if (t.length > best.length && t.length < 5000) best = t;
        }
        if (!best) best = (document.body.innerText || '').replace(/\s+/g, ' ').slice(0, 1200);
        return {
            qid: ids ? ids.qid : '',
            href: location.href,
            idx: questionIndexText(),
            hash: hashStr(best.slice(0, 900)),
            head: best.slice(0, 200)
        };
    }

    async function waitForQuestionChange(prev, ms) {
        const end = Date.now() + ms;
        let tick = 0;
        let urlChanged = false;
        while (Date.now() < end) {
            await sleep(120);
            const ids = parseIdsFromPath();
            const urlNow = location.href !== prev.href || (ids && ids.qid !== prev.qid);
            if (urlNow) urlChanged = true;
            if (tick % 3 === 2 || urlChanged) {
                const sig = pageSignature();
                // Có số câu ở cả 2 bên -> chỉ tin số câu (web thêm giải thích/đáp án không tính là chuyển câu)
                if (prev.idx && sig.idx) {
                    if (sig.idx !== prev.idx) return urlChanged ? 'idx+url' : 'idx';
                } else if (sig.head !== prev.head && (prev.qid === sig.qid || urlChanged)) {
                    // URL đổi mà nội dung KHÔNG đổi -> chỉ là đổi URL suông (router không render) -> không tính
                    return urlChanged ? 'dom+url' : 'dom';
                }
            }
            tick++;
        }
        return null;
    }

    // ---------- HỘP THOẠI / TOAST CHẶN ----------
    const DIALOG_SEL = '[role="dialog"], [role="alertdialog"], .modal, [class*="modal"], [class*="Modal"], [class*="popup"], [class*="Popup"], [class*="confirm"]';
    const CONFIRM_TEXTS = ['ĐỒNG Ý', 'XÁC NHẬN', 'OK', 'CÓ', 'TIẾP TỤC', 'CHUYỂN CÂU', 'VẪN CHUYỂN', 'ĐÚNG'];

    function findBlockingDialog() {
        const list = document.querySelectorAll(DIALOG_SEL);
        for (let i = 0; i < list.length; i++) {
            const el = list[i];
            if (panel.contains(el) || (logPanelEl && logPanelEl.contains(el))) continue;
            if (!isVisible(el)) continue;
            const t = (el.innerText || '').replace(/\s+/g, ' ').trim();
            if (!t || t.length > 400) continue;
            return { el, text: t };
        }
        return null;
    }

    function handleDialog() {
        const dlg = findBlockingDialog();
        if (!dlg) return null;
        const risky = /chưa|chuyển|tiếp|trả lời|hoàn thành|xác nhận|đồng ý/i.test(dlg.text);
        if (risky) {
            const btns = dlg.el.querySelectorAll('button, [role="button"], a');
            for (let i = 0; i < btns.length; i++) {
                const t = txt(btns[i]);
                if (!t || t.length > 24) continue;
                if (CONFIRM_TEXTS.some(k => t === k || t.includes(k))) {
                    const target = closestClickable(btns[i]);
                    log('INFO', 'CLICK', `Hộp thoại web: "${dlg.text.slice(0, 90)}" → bấm "${t}"`);
                    nativeClick(target);
                    invalidateBtnCache();
                    return 'confirmed';
                }
            }
        }
        log('WARN', 'CLICK', `Web đang hiện thông báo: "${dlg.text.slice(0, 140)}"`);
        return 'dialog';
    }

    // ---------- ĐỒNG BỘ ĐÁP ÁN LÊN UI ----------
    function normVi(s) {
        return String(s || '').toUpperCase().replace(/[.,;:!?"'`]/g, ' ').replace(/\s+/g, ' ').trim();
    }

    /** Ghi giá trị vào input/select theo đúng cách React nghe được (không dùng .value trơn). */
    function nativeSetValue(el, val) {
        if (!el) return false;
        try {
            const proto = el instanceof window.HTMLTextAreaElement
                ? window.HTMLTextAreaElement.prototype
                : (el instanceof window.HTMLSelectElement ? window.HTMLSelectElement.prototype : window.HTMLInputElement.prototype);
            const desc = Object.getOwnPropertyDescriptor(proto, 'value');
            if (desc && desc.set) desc.set.call(el, val); else el.value = val;
        } catch (e) { try { el.value = val; } catch (e2) { return false; } }
        try { el.focus({ preventScroll: true }); } catch (e) { /* ignore */ }
        ['input', 'change', 'keyup', 'blur'].forEach(t => {
            try { el.dispatchEvent(new Event(t, { bubbles: true })); } catch (e) { /* ignore */ }
        });
        return true;
    }

    /** Gom các nút nhỏ trên trang (loại trừ panel của tool) theo thứ tự xuất hiện. */
    function smallVisibleCandidates(sel) {
        const out = [];
        const list = document.querySelectorAll(sel);
        for (let i = 0; i < list.length; i++) {
            const el = list[i];
            if (panel.contains(el) || (logPanelEl && logPanelEl.contains(el))) continue;
            if (!isVisible(el)) continue;
            if (el.children.length > 4) continue;
            out.push(el);
        }
        return out;
    }

    // ---------- Ô NHẬP ĐÁP ÁN (câu ĐIỀN ĐÁP ÁN) ----------
    // V11.1: ô đáp án của onluyen rất nhỏ (60–90px) và có khi nằm trong MathQuill (opacity 0),
    // nên KHÔNG được lọc theo "ô to" như bản cũ — lọc kiểu đó làm câu nhập bị nhận thành trắc nghiệm.
    const INPUT_SKIP_TYPE = /^(search|email|password|hidden|checkbox|radio|file|button|submit|reset|range|color|date|time|url|tel)$/;
    const INPUT_SKIP_WORD = /tìm kiếm|tim kiem|search|keyword|từ khoá|tu khoa|email|ghi chú|ghi chu|bình luận|binh luan|comment|tin nhắn|tin nhan|message|chat/i;
    const INPUT_NEAR_ANSWER = /đáp án|dap an|trả lời|tra loi|nhập|nhap|answer|kết quả|ket qua|điền|dien/i;

    /** Chữ ở các khối cha gần ô nhập (để biết ô nào là ô đáp án). */
    function nearLabel(el) {
        const bits = [];
        let cur = el;
        for (let i = 0; i < 3 && cur; i++) {
            const p = cur.parentElement;
            if (!p) break;
            const t = (p.innerText || '').replace(/\s+/g, ' ').trim();
            if (t) bits.push(t.slice(0, 140));
            cur = p;
        }
        return bits.join(' | ');
    }

    /**
     * Quét mọi ô có thể là ô đáp án (kể cả ô nhỏ / contenteditable / MathQuill), chấm điểm rồi xếp.
     * @param scope  giới hạn vùng quét (mặc định cả trang)
     * @param withRoot  có ưu tiên ô nằm trong khối đề bài không (tắt đi khi chỉ cần "có ô nhập không")
     */
    function answerInputCandidates(scope, withRoot) {
        const root = scope || document;
        const list = root.querySelectorAll('input, textarea, [contenteditable="true"], [contenteditable=""]');
        const qRoot = withRoot === false ? null : pickScreenRoot();
        const out = [];
        for (let i = 0; i < list.length; i++) {
            const el = list[i];
            if (!el || !el.isConnected) continue;
            if (panel.contains(el) || (logPanelEl && logPanelEl.contains(el))) continue;
            if (el.disabled || el.readOnly) continue;
            const tag = String(el.tagName || '').toUpperCase();
            const type = (el.getAttribute('type') || 'text').toLowerCase();
            if (tag === 'INPUT' && INPUT_SKIP_TYPE.test(type)) continue;
            const meta = [el.getAttribute('placeholder') || '', el.getAttribute('aria-label') || '',
                el.getAttribute('name') || '', el.getAttribute('id') || '', el.getAttribute('class') || ''].join(' ');
            if (INPUT_SKIP_WORD.test(meta)) continue;
            // ô chat / bình luận / menu của trang thì bỏ
            let box = null;
            try { box = el.closest('[class*="chat" i], [class*="comment" i], [class*="Comment"], header, nav, [class*="header"]'); } catch (e) { box = null; }
            if (box && !isToolElement(box)) continue;
            const r = el.getBoundingClientRect();
            if (r.width < 8 || r.height < 8) continue;
            const st = window.getComputedStyle(el);
            if (st.display === 'none' || st.visibility === 'hidden') continue;
            let score = 0;
            if (r.width >= 40 && r.height >= 18) score += 40;              // ô nhìn thấy rõ
            if (tag === 'INPUT' && type === 'number') score += 30;
            if (qRoot && qRoot.contains(el)) score += 60;                   // nằm trong khối đề
            const near = nearLabel(el);
            if (INPUT_NEAR_ANSWER.test(near)) score += 70;                  // cạnh chữ "Đáp án:"
            if (el.getAttribute('contenteditable') === 'true') score += 10;
            if (meta) score += 5;
            if (st.opacity === '0' && !/mathquill|mq-|katex/i.test(meta)) score -= 15;
            out.push({
                el,
                score,
                rect: `${Math.round(r.left)},${Math.round(r.top)} ${Math.round(r.width)}x${Math.round(r.height)}`,
                tag, type,
                near: near.slice(0, 120),
                html: String(el.outerHTML || '').slice(0, 200)
            });
        }
        out.sort((a, b) => b.score - a.score);
        return out;
    }

    /**
     * Tìm ô nhập đáp án của web (dạng ĐIỀN ĐÁP ÁN).
     * Ưu tiên ô ghi rõ "Đáp án / Nhập / Trả lời / Answer", bỏ qua ô tìm kiếm / chat của trang.
     */
    function findAnswerInputBox() {
        const out = answerInputCandidates(null, true);
        return out.length ? out[0].el : null;
    }

    /** Tất cả ô đáp án đang hiện (câu có nhiều ô trống). */
    function findAnswerInputs() {
        const out = answerInputCandidates(null, true);
        if (!out.length) return [];
        const best = out[0].score;
        return out.filter(x => x.score >= Math.max(60, best - 40)).map(x => x.el);
    }

    /** Điền 1 giá trị vào ô nhập, kiểm tra lại xem web có nhận không. */
    function fillAnswerInput(el, val) {
        if (!el) return false;
        const v = String(val == null ? '' : val);
        try { el.scrollIntoView({ block: 'center' }); } catch (e) { /* ignore */ }
        try { el.focus({ preventScroll: true }); } catch (e) { /* ignore */ }
        if (el.getAttribute('contenteditable') === 'true') {
            try {
                const sel = window.getSelection();
                const range = document.createRange();
                range.selectNodeContents(el);
                sel.removeAllRanges();
                sel.addRange(range);
                document.execCommand('insertText', false, v);
            } catch (e) { /* ignore */ }
            if (!String(el.textContent || '').trim()) el.textContent = v;
            ['input', 'change', 'keyup', 'blur'].forEach(t => {
                try { el.dispatchEvent(new Event(t, { bubbles: true })); } catch (e) { /* ignore */ }
            });
            return String(el.textContent || '').trim() === v.trim();
        }
        nativeSetValue(el, v);
        let ok = String(el.value == null ? '' : el.value) === v;
        if (!ok) {
            // React/ông lớn nào đó chặn value -> gõ từng ký tự như người thật
            try {
                el.value = '';
                for (let i = 0; i < v.length; i++) {
                    const ch = v[i];
                    el.dispatchEvent(new KeyboardEvent('keydown', { key: ch, bubbles: true }));
                    el.dispatchEvent(new KeyboardEvent('keypress', { key: ch, bubbles: true }));
                    try { document.execCommand('insertText', false, ch); } catch (e) { /* ignore */ }
                    if (String(el.value || '') !== v.slice(0, i + 1)) el.value = v.slice(0, i + 1);
                    el.dispatchEvent(new Event('input', { bubbles: true }));
                    el.dispatchEvent(new KeyboardEvent('keyup', { key: ch, bubbles: true }));
                }
            } catch (e) { /* ignore */ }
            nativeSetValue(el, v);
            ok = String(el.value == null ? '' : el.value) === v;
        }
        return ok;
    }

    /** Ô nhập kiểu MathQuill (không phải input thật) — dùng khi không tìm được ô input nào. */
    function mathFieldCandidates() {
        const out = [];
        const list = document.querySelectorAll('[class*="mathquill"], .mq-editable-field, [class*="mq-editable"]');
        for (let i = 0; i < list.length; i++) {
            const el = list[i];
            if (!el || !el.isConnected) continue;
            if (panel.contains(el) || (logPanelEl && logPanelEl.contains(el)) || isToolElement(el)) continue;
            const r = el.getBoundingClientRect();
            if (r.width < 24 || r.height < 12) continue;
            if (!isVisible(el)) continue;
            out.push(el);
        }
        return out;
    }

    /** Ô đáp án đã có chữ chưa (dùng để biết câu này có thể đã được nộp trước đó). */
    function answerInputHasValue() {
        const el = findAnswerInputBox();
        if (!el) return false;
        const v = el.getAttribute('contenteditable') === 'true' ? el.textContent : el.value;
        return !!String(v || '').trim();
    }

    /**
     * Đồng bộ đáp án lên web bằng cách BẤM (dùng khi nút chuyển câu bị khoá).
     * Toàn bộ logic bấm nằm ở applyAnswerOnPage() để chỉ có 1 chỗ duy nhất.
     */
    async function uiSyncAnswer() {
        const s = lastSubmitted;
        if (!s || s.qid !== currentQuestionId) {
            log('WARN', 'CLICK', 'Không có đáp án vừa nộp để đồng bộ lên web');
            return false;
        }
        const r = await applyAnswerOnPage(s.kind, s.answer);
        await sleep(400);
        invalidateBtnCache();
        return !!r.ok;
    }

    // ---------- CÁC KIỂU BẤM ----------
    function nativeClick(el) {
        if (!el) return false;
        try { el.scrollIntoView({ block: 'center', inline: 'center' }); } catch (e) { /* ignore */ }
        try { el.focus({ preventScroll: true }); } catch (e) { /* ignore */ }
        try { el.click(); return true; } catch (e) { log('WARN', 'CLICK', 'click() lỗi: ' + e.message); return false; }
    }

    function firePointer(el, type, x, y, buttons) {
        const usePointer = typeof window.PointerEvent === 'function';
        const Ctor = (usePointer && type.indexOf('pointer') === 0) ? window.PointerEvent : window.MouseEvent;
        const init = {
            bubbles: true, cancelable: true, composed: true, view: window,
            clientX: x, clientY: y, screenX: x, screenY: y, button: 0, buttons: buttons || 0
        };
        if (Ctor === window.PointerEvent) { init.pointerId = 1; init.pointerType = 'mouse'; init.isPrimary = true; }
        el.dispatchEvent(new Ctor(type, init));
    }

    function pointerSequence(el) {
        const r = el.getBoundingClientRect();
        const x = Math.round(r.left + r.width / 2);
        const y = Math.round(r.top + r.height / 2);
        try { el.scrollIntoView({ block: 'center' }); } catch (e) { /* ignore */ }
        try { el.focus({ preventScroll: true }); } catch (e) { /* ignore */ }
        ['pointerover', 'pointerenter', 'pointermove', 'pointerdown', 'mousedown', 'pointerup', 'mouseup', 'click'].forEach(t => {
            const isDown = t === 'pointerdown' || t === 'mousedown';
            firePointer(el, t, x, y, isDown ? 1 : 0);
        });
        return true;
    }

    function keyboardActivate(el) {
        try { el.focus({ preventScroll: true }); } catch (e) { /* ignore */ }
        ['keydown', 'keypress', 'keyup'].forEach(t => {
            el.dispatchEvent(new KeyboardEvent(t, { key: 'Enter', code: 'Enter', keyCode: 13, which: 13, bubbles: true, cancelable: true }));
        });
        return true;
    }

    // ĐÃ XOÁ hàm formSubmit(): nó gọi form.requestSubmit()/form.submit() -> trình duyệt gửi form
    // thật, bay sang trang khác = reload mất panel/state. Không bao giờ dùng lại.
    // ⚠️ KHÔNG có chiến lược "formSubmit" nữa: đây là 1 trong 2 nguyên nhân gây
    // "reload mỗi lần gửi đáp án" (cái còn lại là location.assign).
    const CLICK_STRATEGIES = [
        { id: 'native', run: (t) => nativeClick(t) },
        { id: 'pointer', run: (t) => pointerSequence(t) },
        {
            id: 'dispatch',
            run: (t) => {
                ['pointerdown', 'mousedown', 'pointerup', 'mouseup', 'click'].forEach(type => {
                    const Ctor = (type.indexOf('pointer') === 0 && typeof window.PointerEvent === 'function') ? window.PointerEvent : window.MouseEvent;
                    t.dispatchEvent(new Ctor(type, { bubbles: true, cancelable: true, composed: true, view: window, button: 0 }));
                });
                return true;
            }
        },
        { id: 'keyboard', run: (t) => (/^(INPUT|TEXTAREA)$/.test(t.tagName) ? false : keyboardActivate(t)) }
    ];

    // ---------- SOI NÚT (debug) ----------
    function inspectNextButton() {
        const pick = pickAdvanceButton(0);
        const nextBtn = findNextButton();
        const skipBtn = findSkipButton();
        const submitBtn = findSubmitButton();
        if (!pick) {
            log('WARN', 'CLICK', 'Soi nút: KHÔNG tìm thấy nút nào (TRẢ LỜI / BỎ QUA / CÂU TIẾP THEO)', {
                coNutNext: !!nextBtn,
                coNutBoQua: !!skipBtn,
                coNutTraLoi: !!submitBtn,
                cheDo: advanceMode()
            });
            return;
        }
        const btn = pick.el;
        const st = pick.st;
        const chain = [];
        let cur = btn;
        for (let i = 0; i < 4 && cur; i++) { chain.push(cur.tagName + (cur.id ? '#' + cur.id : '') + (cur.className ? '.' + String(cur.className).split(' ').slice(0, 2).join('.') : '')); cur = cur.parentElement; }
        const r = st.target.getBoundingClientRect();
        log('INFO', 'CLICK', `Soi nút ${pick.label} (chế độ ${advanceModeLabel()}): ` + (st.disabled ? 'ĐANG BỊ KHOÁ (' + st.why + ')' : 'bấm được'), {
            cheDo: advanceMode(),
            coNutNext: !!nextBtn,
            coNutBoQua: !!skipBtn,
            coNutTraLoi: !!submitBtn,
            tag: st.target.tagName,
            disabled: st.disabled,
            why: st.why,
            pointerEvents: st.pe,
            class: st.cls,
            text: txt(st.target).slice(0, 60),
            rect: `${Math.round(r.left)},${Math.round(r.top)} ${Math.round(r.width)}x${Math.round(r.height)}`,
            parentChain: chain.join(' < '),
            outerHTML: String(st.target.outerHTML || '').slice(0, 400)
        });
    }

    /** Soi chế độ đọc màn hình: đọc thử và in ra tool "nhìn" thấy gì (debug câu nhập). */
    function inspectScreenCapture() {
        try {
            const cap = captureScreenQuestion();
            const ungVien = answerInputCandidates(null, true).slice(0, 8);
            const dump = [
                'kind=' + cap.kind,
                'blanks=' + cap.blanks,
                'digitOnly=' + cap.digitOnly,
                'root=' + cap.root,
                'stem=' + JSON.stringify(cap.stem.slice(0, 400)),
                'options=' + JSON.stringify(cap.options.map(o => o.text.slice(0, 60))),
                'inputs=' + JSON.stringify(ungVien.map(u => ({ rect: u.rect, near: u.near.slice(0, 60), html: u.html.slice(0, 120) })))
            ].join('\n');
            log('INFO', 'OCR', `Soi màn hình: ${kindLabel(cap.kind)} | ${cap.blanks} ô nhập | ${cap.stem.length} ký tự`, {
                kind: cap.kind,
                blanks: cap.blanks,
                blanksInfo: cap.blanksInfo,
                digitOnly: cap.digitOnly,
                khoi: cap.root,
                de: cap.stem.slice(0, 900),
                luaChon: cap.options.map(o => o.text.slice(0, 120)),
                oNhapUngVien: ungVien
            });
            try {
                GM_setClipboard(dump, 'text');
                log('INFO', 'OCR', 'Đã copy bản soi màn hình vào clipboard — cần thì dán gửi cho dev');
            } catch (e) { /* ignore */ }
            setStatus(`📸 Soi màn hình: ${kindLabel(cap.kind)} · ${cap.blanks} ô nhập · ${cap.stem.length} ký tự`);
        } catch (e) {
            log('ERR', 'OCR', 'Soi màn hình lỗi: ' + (e && e.message ? e.message : e));
            setStatus('❌ Soi màn hình lỗi: ' + (e && e.message ? e.message : e));
        }
    }

    // ==========================================
    // 5. API ONLUYEN
    // ==========================================
    async function fetchQuestion(qid, force) {
        const id = qid || currentQuestionId;
        const cacheKey = `${currentPracticeId}:${id}`;
        const cached = qCache.get(cacheKey);
        if (!force && cached && Date.now() - cached.at < Q_CACHE_TTL) {
            log('INFO', 'API', `Dùng cache câu ${String(id).slice(0, 8)} (${Date.now() - cached.at}ms)`);
            return cached.data;
        }
        const token = findBearerToken();
        if (!token) throw new Error('Không tìm thấy Token. Hãy F5 trang!');

        const t0 = performance.now();
        const url = `https://api-elb.onluyen.vn/api/practice/v2/questions/detail/${currentPracticeId}/${id}`;
        const { res, body, ms } = await fetchT(url, {
            method: 'GET',
            headers: { 'Accept': 'application/json', 'Authorization': `Bearer ${token}` }
        }, API_TIMEOUT);

        if (res.status === 401 || res.status === 403) {
            tokenCache = { v: null, exp: 0 };
            throw new Error(`Token hết hạn (HTTP ${res.status}) — F5 trang rồi thử lại.`);
        }
        if (!res.ok) throw new Error(`Lỗi HTTP: ${res.status}`);

        let data = null;
        try { data = JSON.parse(body); } catch (e) { throw new Error('API trả về không phải JSON'); }
        if (!data || !data.dataStandard) throw new Error('API không trả về dataStandard (dữ liệu rỗng hoặc sai ID).');

        cacheSet(qCache, cacheKey, { data, at: Date.now() }, 120);
        log('INFO', 'API', 'GET detail', `Câu ${String(id).slice(0, 8)} — ${ms}ms, ${Math.round(body.length / 1024)}KB`, { ms: Math.round(performance.now() - t0) });
        return data;
    }

    const ANSWERED_TTL = 3000;
    async function isAnsweredOnServer(qid, useCache) {
        const id = qid || currentQuestionId;
        if (useCache !== false) {
            const p = pollInfo.get(id);
            if (p && Date.now() - p.at < ANSWERED_TTL) return p.result;
        }
        const t0 = performance.now();
        try {
            const data = await fetchQuestion(id);
            const ds = data.dataStandard || {};
            const status = Number(ds.status);
            const optIds = Array.isArray(ds.userOptionId) ? ds.userOptionId : [];
            const optTexts = Array.isArray(ds.userOptionText) ? ds.userOptionText : [];
            const hasText = optTexts.some(t => String(t === null || t === undefined ? '' : t).trim() !== '');
            let result = false;
            if (status === 2 || status === 3) result = true;
            else if (optIds.length > 0) result = true;
            else if (hasText) result = true;
            pollInfo.set(id, { at: Date.now(), result });
            log('INFO', 'API', `Trạng thái câu ${String(id).slice(0, 8)}: ${result ? 'ĐÃ nộp' : 'CHƯA nộp'} (status=${ds.status}) — ${Math.round(performance.now() - t0)}ms`);
            return result;
        } catch (e) {
            log('WARN', 'API', 'Không kiểm tra được trạng thái: ' + e.message);
            return null;
        }
    }

    // ==========================================
    // 5b. GỬI ĐÁP ÁN — ĐÚNG payload web thật gửi (chụp từ Network)
    // ==========================================
    // app.onluyen.vn POST /api/practice/v2/questions/sendanswer với ĐÚNG 9 khóa:
    // {
    //   stepId: "<id câu hiện tại — đoạn cuối URL>",
    //   problemId: "<id đề>",
    //   dataOptionId: [1],          // TRẮC NGHIỆM: id lựa chọn      | dataOptionText: []
    //   dataOptionText: [],         // ĐÚNG/SAI: ["true","false","true","true"] (đúng thứ tự từng ý)
    //                               // ĐIỀN ĐÁP ÁN: ["2"]            (textAnswer vẫn để "")
    //   isSkip: false,
    //   lang: "vi",
    //   studentDoRight: null,
    //   testId: "",
    //   textAnswer: ""
    // }
    // Server trả: status 1, isAccessStepNext: true, nextStepId: "..." + practice.correctAnswer tăng.
    // => Nộp thẳng bằng API (không cần bấm nút web), sang câu bằng nextStepId.
    const SENDANSWER_URL = 'https://api-elb.onluyen.vn/api/practice/v2/questions/sendanswer';

    let pendingNext = null;              // { qid, nextStepId } — server trả về sau khi nhận đáp án
    const realSamples = [];              // payload THẬT của web (học format + problemId)
    const problemIdByStep = new Map();   // stepId -> problemId (học từ API / payload thật / DOM)

    /** problemId của câu đang mở: API detail -> payload web bắt được -> DOM data-*. */
    function resolveProblemId(qid) {
        const stepId = String(qid || currentQuestionId || '');
        const isCurrent = stepId === String(currentQuestionId || '');
        // ① Dữ liệu câu đang mở (chỉ dùng khi hỏi đúng câu hiện tại)
        if (isCurrent && currentQuestionData) {
            const data = currentQuestionData;
            const ds = data.dataStandard || {};
            const candidates = [
                ds.problemId, ds.idProblem, ds.problem_id,
                ds.problem && (ds.problem.id || ds.problem._id),
                data.problemId, data.idProblem,
                data.data && data.data.problemId
            ];
            for (const c of candidates) {
                if (c !== undefined && c !== null && String(c).trim() !== '') {
                    problemIdByStep.set(stepId, String(c));
                    return String(c);
                }
            }
        }
        // ② Đã học được từ payload thật của web
        for (let i = realSamples.length - 1; i >= 0; i--) {
            const b = realSamples[i] && realSamples[i].body;
            if (b && b.problemId && String(b.stepId || '') === stepId) {
                problemIdByStep.set(stepId, String(b.problemId));
                return String(b.problemId);
            }
        }
        if (problemIdByStep.has(stepId)) return problemIdByStep.get(stepId);
        for (const sel of ['[data-problem-id]', '[data-problemid]', '[data-problem]']) {
            const el = document.querySelector(sel);
            if (!el) continue;
            const v = el.getAttribute('data-problem-id') || el.getAttribute('data-problemid') || el.getAttribute('data-problem');
            if (v) { problemIdByStep.set(stepId, String(v)); return String(v); }
        }
        return '';
    }

    /** Học problemId từ payload thật của web (hook bắt được) để lần sau khỏi đoán. */
    function learnFromPayload(p) {
        try {
            if (p && p.stepId && p.problemId) problemIdByStep.set(String(p.stepId), String(p.problemId));
        } catch (e) { /* ignore */ }
    }

    /**
     * Chỉ khi THIẾU problemId mới đọc detail 1 lần để lấy — payload JSON bắt buộc phải có.
     * (chế độ chụp màn hình không gọi API onluyen, nhưng riêng khóa này thiếu thì server từ chối)
     */
    async function ensureProblemId(qid) {
        const stepId = String(qid || currentQuestionId || '');
        const had = resolveProblemId(stepId);
        if (had) return had;
        if (!findBearerToken()) return '';
        try {
            log('INFO', 'SEND', 'Chưa có problemId → đọc detail 1 lần (cần cho payload JSON)');
            const data = await fetchQuestion(stepId, true);
            const ds = (data && data.dataStandard) || {};
            const cand = [ds.problemId, ds.idProblem, ds.problem && (ds.problem.id || ds.problem._id), data.problemId];
            for (const c of cand) {
                if (c !== undefined && c !== null && String(c).trim() !== '') {
                    problemIdByStep.set(stepId, String(c));
                    log('OK', 'SEND', 'Đã lấy problemId: ' + String(c).slice(0, 14));
                    break;
                }
            }
        } catch (e) {
            log('WARN', 'SEND', 'Không đọc được detail để lấy problemId: ' + e.message);
        }
        return resolveProblemId(stepId) || '';
    }

    /**
     * Kiểm tra TRƯỚC khi nộp: payload có đúng 9 khóa, có stepId/problemId, đáp án có ruột không.
     * Trả { ok, issues[], payload, problemId, stepId } — issues rỗng = nộp được.
     */
    function preflightSubmit(kind, answer, qid) {
        const issues = [];
        const stepId = String(qid || currentQuestionId || '');
        if (!stepId) issues.push('thiếu stepId (URL chưa đúng dạng /practices/step/...)');
        if (!findBearerToken()) issues.push('không thấy token đăng nhập — F5 trang');
        let payload = null;
        try {
            payload = buildSendPayload(kind, answer, stepId);
        } catch (e) {
            issues.push(e.message);
        }
        if (payload) {
            const keys = Object.keys(payload);
            if (keys.length !== 9) issues.push('payload có ' + keys.length + ' khóa (web gửi 9)');
            if (kind === 'text' && !payload.dataOptionText.some(v => String(v).trim() !== '')) issues.push('đáp án điền đang trống');
            if (kind === 'truefalse') {
                const need = tfRowCount();
                if (!payload.dataOptionText.length) issues.push('chưa có đáp án Đúng/Sai');
                else if (need >= 2 && payload.dataOptionText.length !== need) issues.push(`đáp án Đúng/Sai có ${payload.dataOptionText.length} ý nhưng web có ${need} hàng`);
            }
            if (kind === 'choice' && !payload.dataOptionId.length) issues.push('không có idOption cho trắc nghiệm');
            if (!payload.problemId) issues.push('chưa có problemId');
        }
        return { ok: !issues.length, issues, payload, problemId: resolveProblemId(stepId), stepId };
    }

    /**
     * CÂU TRẢ LỜI NGẮN — gửi y như web: dataOptionText = ["đáp án"] (nhiều ô -> nhiều phần tử).
     * Dùng chung submitAnswerToServer + verifyRecordedOnServer (gửi lỗi thì gửi lại 1 lần).
     */
    async function sendTextAnswerViaJson(answers, qid) {
        const list = (Array.isArray(answers) ? answers : [answers])
            .map(v => String(v == null ? '' : v).trim());
        if (!list.some(Boolean)) return { ok: false, why: 'đáp án rỗng' };
        await ensureProblemId(qid);
        const pf = preflightSubmit('text', list, qid);
        if (pf.issues.length) log('WARN', 'SEND', 'Trước khi nộp: ' + pf.issues.join(' · '), { issues: pf.issues, payload: pf.payload });
        if (!findBearerToken()) return { ok: false, why: 'không thấy token đăng nhập' };
        const r = await sendAnswerSmart('text', list, qid);
        if (!r || !r.ok) return { ok: false, why: (r && r.error) || 'server không nhận' };
        return { ok: true, payload: r.payload, nextStepId: r.nextStepId, verify: r.verify };
    }

    /**
     * Dựng payload ĐÚNG format web:
     *  - choice    -> dataOptionId: [id], dataOptionText: []
     *  - truefalse -> dataOptionId: [],   dataOptionText: ["true","false",...]
     *  - text      -> dataOptionId: [],   dataOptionText: ["<đáp án>"]
     */
    function buildSendPayload(kind, answer, qid) {
        const stepId = String(qid || currentQuestionId || '');
        const payload = {
            stepId,
            problemId: resolveProblemId(stepId),
            dataOptionId: [],
            dataOptionText: [],
            isSkip: false,
            lang: 'vi',
            studentDoRight: null,
            testId: '',
            textAnswer: ''
        };

        if (kind === 'truefalse') {
            const list = Array.isArray(answer) ? answer : [answer];
            payload.dataOptionText = list.map(v => {
                const s = String(v == null ? '' : v).trim().toLowerCase();
                return (s === 'true' || s === 'đ' || s === 'đúng' || s === 'd' || s === 't') ? 'true' : 'false';
            });
        } else if (kind === 'text') {
            // Gửi y như web: 1 ô -> ["đáp án"], nhiều ô -> mỗi ô một phần tử.
            const list = (Array.isArray(answer) ? answer : [answer])
                .map(v => String(v == null ? '' : v).trim());
            payload.dataOptionText = list.length ? list : [''];
        } else {
            const ids = toOptionIds(answer);
            if (!ids.length) throw new Error('Đáp án trắc nghiệm không có id lựa chọn');
            payload.dataOptionId = ids;
        }
        return payload;
    }

    /**
     * Quy đáp án trắc nghiệm về ĐÚNG id lựa chọn (dataOptionId của web là idOption, vd [1]).
     *  - value đã là idOption  -> dùng luôn
     *  - value là chỉ số 0-based (A=0) -> đổi sang idOption
     *  - API không có idOption -> lấy chỉ số + 1
     */
    function toOptionIds(answer) {
        const opts = getOptions(currentQuestionData);
        const valid = opts.map(o => Number(o.idOption)).filter(n => Number.isFinite(n));
        const raw = Array.isArray(answer) ? answer : [answer];

        const asIds = raw.map(v => Number(v)).filter(n => Number.isFinite(n) && valid.indexOf(n) !== -1);
        if (asIds.length) return asIds;

        const first = Number(raw[0]);
        if (!Number.isFinite(first)) return [];
        if (opts[first]) {
            const idv = Number(opts[first].idOption);
            return [Number.isFinite(idv) ? idv : first + 1];
        }
        return [valid.length ? first : first + 1];
    }

    /** POST đáp án lên /sendanswer. Trả { ok, json, nextStepId, payload }; ném lỗi khi server KHÔNG nhận. */
    async function submitAnswerToServer(kind, answer, qid) {
        const stepId = String(qid || currentQuestionId || '');
        const payload = buildSendPayload(kind, answer, stepId);

        const token = findBearerToken();
        if (!token) throw new Error('Không tìm thấy Token. Hãy F5 trang!');
        if (!payload.problemId) log('WARN', 'SEND', 'Không thấy problemId của câu này — vẫn gửi (server có thể từ chối).');

        const { res, body, ms } = await fetchT(SENDANSWER_URL, {
            method: 'POST',
            headers: {
                'Accept': 'application/json, text/plain, */*',
                'Content-Type': 'application/json',
                'Authorization': `Bearer ${token}`
            },
            body: JSON.stringify(payload)
        }, API_TIMEOUT);

        let json = null;
        try { json = JSON.parse(body); } catch (e) { json = null; }

        const nextStepId = (json && (json.nextStepId || (json.dataStandard && json.dataStandard.nextStepId))) || '';
        if (nextStepId) pendingNext = { qid: stepId, nextStepId };

        const accepted = !!(res.ok && json && !json.error &&
            (Number(json.status) === 1 || nextStepId || json.isAccessStepNext === true));

        const pretty = kind === 'truefalse'
            ? (payload.dataOptionText.map(v => v === 'true' ? 'Đ' : 'S').join('') || '(rỗng)')
            : (kind === 'text' ? payload.dataOptionText.map(v => '"' + v + '"').join(' + ') : 'ID ' + payload.dataOptionId.join(', '));

        if (!accepted) {
            log('ERR', 'SEND', `Server KHÔNG nhận đáp án (HTTP ${res.status}) — ${ms}ms`, {
                payload, response: json || String(body || '').slice(0, 500)
            });
            throw new Error(`Server không nhận đáp án: ${(json && (json.message || json.messageCode)) || ('HTTP ' + res.status)}`);
        }

        log('OK', 'SEND', `Server ĐÃ nhận ${kindLabel(kind)} ${pretty} — ${ms}ms` +
            (nextStepId ? ` | nextStepId=${String(nextStepId).slice(0, 12)}` : ' | (không có nextStepId)'), {
            payload,
            nextStepId: nextStepId || null,
            status: json && json.status,
            choPhepChuyen: json && json.isAccessStepNext,
            practice: json && json.practice ? {
                correct: json.practice.correctAnswer,
                wrong: json.practice.inCorrectAnswer,
                total: json.practice.totalQuestion,
                percent: json.practice.percentComplete
            } : null
        });
        return { ok: true, json, nextStepId: nextStepId || null, payload };
    }

    /** Đọc lại detail để xác nhận server ĐÃ ghi nhận (status 2/3, hoặc có userOptionId / userOptionText). */
    async function verifyRecordedOnServer(stepId) {
        try {
            const data = await fetchQuestion(stepId, true);
            const ds = (data && data.dataStandard) || {};
            const status = Number(ds.status);
            const ids = Array.isArray(ds.userOptionId) ? ds.userOptionId : [];
            const texts = Array.isArray(ds.userOptionText) ? ds.userOptionText : [];
            const answered = status === 2 || status === 3 || ids.length > 0 ||
                texts.some(t => String(t == null ? '' : t).trim() !== '');
            return { answered, status, ids, texts };
        } catch (e) {
            return { answered: null, error: e.message };
        }
    }

    /**
     * Nộp đáp án cho CẢ 3 dạng câu bằng API (trắc nghiệm dùng dataOptionId).
     * Có xác minh lại với server: trả OK mà detail chưa ghi nhận -> gửi lại 1 lần, vẫn không được thì báo lỗi.
     */
    async function sendAnswerSmart(kind, answer, qid) {
        const stepId = String(qid || currentQuestionId || '');
        try {
            const r = await submitAnswerToServer(kind, answer, stepId);
            const v = await verifyRecordedOnServer(stepId);
            if (v.answered === false) {
                log('WARN', 'SEND', 'Server trả OK nhưng detail CHƯA ghi nhận đáp án — gửi lại 1 lần...', { verify: v });
                await sleep(600);
                const r2 = await submitAnswerToServer(kind, answer, stepId);
                const v2 = await verifyRecordedOnServer(stepId);
                if (v2.answered === false) {
                    throw new Error('Server trả OK nhưng chưa ghi nhận đáp án — kiểm tra câu này bằng tay');
                }
                return Object.assign({}, r2, { verify: v2 });
            }
            if (v.answered === true) log('OK', 'SEND', `Xác nhận server đã ghi nhận đáp án (status=${v.status})`);
            return Object.assign({}, r, { verify: v });
        } catch (e) {
            log('WARN', 'SEND', `Gửi API lỗi (${e.message}) — chuyển sang nộp bằng nút trên web`);
            return { ok: false, via: 'ui', error: e.message };
        }
    }

    // Dùng tay trong Console khi cần kiểm tra:
    //   OL.info()                                     -> câu hiện tại, stepId, problemId, dạng câu
    //   OL.payload('choice', 2)                       -> xem payload sẽ gửi
    //   OL.send('choice', 2)
    //   OL.send('truefalse', ['true','false','true','true'])
    //   OL.send('text', '2')
    window.OL = {
        info() {
            const opts = getOptions(currentQuestionData);
            return {
                practiceId: currentPracticeId,
                stepId: currentQuestionId,
                problemId: resolveProblemId(currentQuestionId),
                kind: currentQuestionData ? detectKind(currentQuestionData) : null,
                options: opts.map((o, i) => ({ index: i, idOption: o.idOption, text: optionContent(o).slice(0, 60) })),
                lastPayloadFromWeb: realSamples.length ? realSamples[realSamples.length - 1].body : null
            };
        },
        payload(kind, answer) { return buildSendPayload(kind, answer, currentQuestionId); },
        post(kind, answer) { return submitAnswerToServer(kind, answer, currentQuestionId); },
        send(kind, answer) { return sendAnswerSmart(kind, answer, currentQuestionId); },
        verify() { return verifyRecordedOnServer(currentQuestionId); }
    };

    /**
     * Sang câu kế tiếp theo nextStepId — DÙNG SPA (pushState + popstate), KHÔNG reload trang.
     * Tuyệt đối không dùng location.assign / location.reload / location.href = ... nữa:
     * mỗi lần reload là mất panel, mất log, mất state và script phải khởi động lại từ đầu.
     */
    function spaGotoStep(stepId) {
        if (!stepId) return false;
        const parts = location.pathname.split('/').filter(Boolean);
        if (parts[0] !== 'practices' || parts[1] !== 'step') return false;
        if (parts[parts.length - 1] === String(stepId)) return false;
        parts[parts.length - 1] = String(stepId);
        const url = '/' + parts.join('/') + location.search;
        log('INFO', 'NEXT', 'Chuyển câu bằng SPA (không reload): ' + String(stepId).slice(0, 12));
        try {
            history.pushState({}, '', url);
        } catch (e) {
            log('WARN', 'NEXT', 'pushState lỗi: ' + e.message);
            return false;
        }
        // React Router nghe popstate -> tự render câu mới (không tải lại trang)
        try { window.dispatchEvent(new PopStateEvent('popstate', { state: {} })); } catch (e) { /* ignore */ }
        try { window.dispatchEvent(new Event('popstate')); } catch (e) { /* ignore */ }
        return true;
    }

    /**
     * Chốt chặn reload #2: link nội bộ dạng <a href="/practices/..."> khi bấm sẽ khiến trình duyệt
     * tải lại cả trang. Bắt ở capture, chặn mặc định rồi tự đổi URL bằng SPA (pushState).
     * Chỉ áp dụng cho link cùng origin + đường dẫn /practices/..., bấm chuột trái, không giữ phím phụ.
     */
    function installReloadGuard() {
        if (window.__olNavGuard) return;
        window.__olNavGuard = true;
        document.addEventListener('click', (ev) => {
            try {
                if (ev.defaultPrevented || ev.button !== 0 || ev.metaKey || ev.ctrlKey || ev.shiftKey || ev.altKey) return;
                const a = ev.target && ev.target.closest ? ev.target.closest('a[href]') : null;
                if (!a) return;
                const u = new URL(a.getAttribute('href'), location.href);
                if (u.origin !== location.origin) return;
                if (!/^\/practices\//.test(u.pathname)) return;
                if (u.pathname === location.pathname && u.search === location.search) return;
                ev.preventDefault();
                ev.stopPropagation();
                log('INFO', 'NEXT', 'Chặn link gây reload → chuyển câu bằng SPA: ' + u.pathname.slice(0, 60));
                history.pushState({}, '', u.pathname + u.search);
                try { window.dispatchEvent(new PopStateEvent('popstate', { state: {} })); } catch (e) { /* ignore */ }
            } catch (e) { /* ignore */ }
        }, true);
    }

    /** Bấm 1 phần tử trên trang: click chuẩn (React nghe được), trả về phần tử đã bấm. */
    function clickOnPage(el) {
        const target = closestClickable(el) || el;
        if (!target) return null;
        nativeClick(target);
        return target;
    }

    // ---------- BẤM CÓ KIỂM TRA (V12.1) ----------
    const SELECTED_HINT = /(selected|checked|active|chosen|is-checked|is-selected|ant-radio-checked|Mui-checked|highlight|focus)/i;

    /** "Dấu vết đã chọn" của 1 lựa chọn — so trước/sau khi bấm để biết cú bấm có ăn không. */
    function choiceState(el) {
        if (!el) return '';
        const bits = [];
        let cur = el;
        for (let i = 0; i < 3 && cur; i++) {
            if (cur.getAttribute) {
                bits.push(cur.getAttribute('aria-checked') || '');
                bits.push(cur.getAttribute('aria-selected') || '');
                bits.push(cur.getAttribute('data-checked') || '');
                bits.push(cur.getAttribute('data-selected') || '');
            }
            const cls = String(cur.className || '');
            if (cls) bits.push((cls.match(SELECTED_HINT) || ['']).join(','));
            const inp = cur.querySelector && cur.querySelector('input[type="radio"], input[type="checkbox"]');
            if (inp) bits.push(inp.checked ? 'checked' : 'unchecked');
            cur = cur.parentElement;
        }
        return bits.join('|');
    }

    /**
     * Lựa chọn nào ĐANG được chọn trên web (0-based, đúng thứ tự option của API)?
     * -1 = không đọc được (không có radio chuẩn) -> chỉ so được "có đổi trạng thái hay chưa".
     */
    function selectedChoiceIndex(nOpt) {
        const n = Number(nOpt) || 0;
        if (n <= 0) return -1;
        const radios = [];
        const rl = document.querySelectorAll('input[type="radio"], input[type="checkbox"]');
        for (let i = 0; i < rl.length; i++) {
            const el = rl[i];
            if (panel.contains(el) || (logPanelEl && logPanelEl.contains(el))) continue;
            if (!isVisible(el)) continue;
            radios.push(el);
        }
        if (radios.length !== n) return -1;
        for (let i = 0; i < radios.length; i++) if (radios[i].checked) return i;
        return -1;
    }

    /** Bấm lựa chọn + xác minh web đã nhận; không ăn thì bấm lại bằng chuột thật + Enter. */
    async function clickChoiceVerified(el) {
        if (!el) return { ok: false, verified: false };
        const before = choiceState(el);
        clickOnPage(el);
        await sleep(200);
        if (choiceState(el) !== before) return { ok: true, verified: true };
        try { pointerSequence(el); } catch (e) { /* ignore */ }
        try { keyboardActivate(el); } catch (e) { /* ignore */ }
        await sleep(220);
        return { ok: true, verified: choiceState(el) !== before };
    }

    /** Chờ nút nộp mở khoá rồi bấm (web thường mất 100–800ms mới bật nút sau khi chọn đáp án). */
    async function clickSubmitWhenReady(maxMs) {
        const end = Date.now() + (maxMs || 1500);
        const ids0 = parseIdsFromPath();
        const qid0 = ids0 ? ids0.qid : '';
        invalidateBtnCache();
        let sub = null, st = null;
        while (Date.now() < end) {
            // Web có thể đã TỰ sang câu mới sau khi chọn đáp án -> bấm nút của câu sau là nộp sai
            const idsNow = parseIdsFromPath();
            if (qid0 && idsNow && idsNow.qid !== qid0) return { clicked: false, why: 'web đã tự sang câu mới', moved: true };
            sub = findSubmitButton();
            if (sub) {
                st = buttonState(sub);
                if (!st.disabled) break;
            }
            await sleep(150);
            invalidateBtnCache();
        }
        if (sub) st = buttonState(sub);        // trạng thái mới nhất
        if (sub && st && !st.disabled) {
            clickOnPage(sub);
            return { clicked: true, why: '' };
        }
        return { clicked: false, why: st ? st.why : 'không thấy nút nộp' };
    }

    /** Tìm phần tử lựa chọn (trắc nghiệm) trên web ứng với idOption của đáp án AI. */
    function findChoiceElementOnPage(answer) {
        const opts = getOptions(currentQuestionData || {});
        const ids = toOptionIds(answer);
        const idx = opts.findIndex(o => Number(o.idOption) === Number(ids[0]));

        // ① radio theo đúng thứ tự option của API (nhanh + chắc)
        const radios = [];
        const rl = document.querySelectorAll('input[type="radio"]');
        for (let i = 0; i < rl.length; i++) {
            const el = rl[i];
            if (panel.contains(el) || (logPanelEl && logPanelEl.contains(el))) continue;
            if (!isVisible(el)) continue;
            radios.push(el);
        }
        if (radios.length && radios.length === opts.length && idx >= 0) {
            return { el: radios[idx], how: 'radio#' + idx, idx };
        }

        // ② khớp chữ của lựa chọn (lấy phần tử NHỎ NHẤT khớp, tránh bấm cả khối)
        const needle = normVi(String(idx >= 0 ? optionContent(opts[idx]) : '').slice(0, 120));
        if (!needle) return null;
        const probe = needle.slice(0, 40);
        const list = smallVisibleCandidates('label, li, [role="radio"], [role="option"], [class*="option"], [class*="Option"], [class*="answer"], [class*="Answer"], [class*="choice"], button, div, span');
        let hit = null, hitScore = 1e9;
        for (let i = 0; i < list.length; i++) {
            const el = list[i];
            const t = normVi(txt(el));
            if (!t) continue;
            if (!(t === needle || (t.length <= needle.length + 20 && t.indexOf(probe) === 0) || (t.length <= needle.length + 20 && t.indexOf(probe) !== -1))) continue;
            let nested = false;
            for (let j = 0; j < list.length && !nested; j++) {
                if (j !== i && el.contains(list[j])) {
                    const tj = normVi(txt(list[j]));
                    if (tj && (tj === needle || tj.indexOf(probe) !== -1)) nested = true;
                }
            }
            if (nested) continue;
            const score = (t === needle ? 0 : 1000) + t.length;
            if (score < hitScore) { hitScore = score; hit = el; }
        }
        return hit ? { el: hit, how: 'text', idx } : null;
    }

    /**
     * NỘP BÀI BẰNG CÁCH BẤM TRÊN MÀN HÌNH (không gửi API, không reload).
     * Trả { ok, clicked, why } — ok=true nghĩa là đã bấm được đáp án trên web.
     */
    async function applyAnswerOnPage(kind, answer) {
        try {
            // ---------- ĐIỀN ĐÁP ÁN ----------
            if (kind === 'text') {
                let el = findAnswerInputBox();
                if (!el) {
                    log('WARN', 'UI', 'Không thấy ô nhập đáp án trên web');
                    return { ok: false, clicked: 0, why: 'không thấy ô nhập đáp án' };
                }
                const val = String(answer == null ? '' : answer);
                if (el.getAttribute('contenteditable') === 'true') {
                    try { el.focus({ preventScroll: true }); } catch (e) { /* ignore */ }
                    el.textContent = val;
                    ['input', 'change', 'keyup'].forEach(t => { try { el.dispatchEvent(new Event(t, { bubbles: true })); } catch (e) { } });
                } else {
                    nativeSetValue(el, val);
                }
                try { el.blur(); } catch (e) { /* ignore */ }
                await sleep(140);

                let clicked = 0;
                const sb = await clickSubmitWhenReady(1500);
                if (sb.clicked) { clicked++; log('INFO', 'UI', 'Đã bấm nút nộp sau khi điền đáp án'); }
                else log('WARN', 'UI', 'Nút nộp đang khoá (' + sb.why + ') — để web tự ghi nhận khi rời ô');
                log('INFO', 'UI', 'Đã điền đáp án vào ô của web: "' + val.slice(0, 60) + '"');
                if (currentQuestionId) uiSubmittedQid = currentQuestionId;
                return { ok: true, clicked, why: '' };
            }

            // ---------- ĐÚNG / SAI ----------
            if (kind === 'truefalse') {
                const arr = Array.isArray(answer) ? answer : [];
                let rows = tfRows();
                if (!rows.length) {
                    // Có trang đặt nút lệch trục Y -> ghép cặp theo thứ tự xuất hiện
                    const flat = tfButtonList().sort((a, b) => (a.y - b.y) || (a.x - b.x));
                    for (let i = 0; i + 1 < flat.length; i += 2) {
                        const p = flat[i], q = flat[i + 1];
                        rows.push({ y: p.y, yes: p.val === 'true' ? p : q, no: p.val === 'false' ? p : q });
                    }
                    rows = rows.filter(r => r.yes && r.no);
                }
                if (!rows.length) {
                    log('WARN', 'UI', 'Không thấy hàng nút Đúng/Sai trên web');
                    return { ok: false, clicked: 0, why: 'không thấy hàng nút Đúng/Sai' };
                }
                if (arr.length < rows.length) {
                    log('ERR', 'UI', `AI trả ${arr.length}/${rows.length} ý Đúng/Sai — KHÔNG bấm để tránh nộp sai`);
                    return { ok: false, clicked: 0, why: `thiếu ý Đúng/Sai (${arr.length}/${rows.length})` };
                }
                const n = rows.length;
                const targets = [];
                for (let i = 0; i < n; i++) {
                    const wantYes = String(arr[i]).toLowerCase() === 'true';
                    const btn = wantYes ? rows[i].yes : rows[i].no;
                    targets.push({ i, btn, before: btn ? choiceState(btn.el) : '', ok: false });
                }
                let clicked = 0;
                for (const t of targets) {
                    if (!t.btn) continue;
                    const cv = await clickChoiceVerified(t.btn.el);
                    clicked++;
                    t.ok = cv.verified;
                    t.after = choiceState(t.btn.el);
                    await sleep(110);
                }
                // Hàng nào web CHƯA đổi trạng thái -> bấm lại 1 lần (web hay render lại nút giữa chừng)
                let retry = 0;
                for (const t of targets) {
                    if (!t.btn || t.ok) continue;
                    if (choiceState(t.btn.el) !== t.after) { t.ok = true; continue; }
                    try { pointerSequence(t.btn.el); keyboardActivate(t.btn.el); } catch (e) { /* ignore */ }
                    retry++;
                    await sleep(150);
                    t.ok = choiceState(t.btn.el) !== t.after;
                }
                const okCount = targets.filter(t => t.ok).length;
                const tfStr = arr.map(v => String(v).toLowerCase() === 'true' ? 'Đ' : 'S').join('');
                log(okCount === n ? 'OK' : 'WARN', 'UI',
                    `Đã bấm ${clicked}/${n} nút Đúng/Sai (${tfStr}) — web xác nhận ${okCount}/${n}` +
                    (retry ? ` · bấm lại ${retry} hàng` : ''), {
                        dapAn: tfStr, xacNhan: okCount + '/' + n,
                        hangChuaAn: targets.filter(t => !t.ok).map(t => t.i + 1)
                    });
                if (okCount > 0 && currentQuestionId) uiSubmittedQid = currentQuestionId;
                if (okCount === 0) {
                    return { ok: false, clicked, why: `bấm ${clicked} nút nhưng web không đổi trạng thái (0/${n})` };
                }
                return { ok: true, clicked, why: '' };
            }

            // ---------- TRẮC NGHIỆM ----------
            const found = findChoiceElementOnPage(answer);
            if (!found) {
                log('WARN', 'UI', 'Không tìm thấy lựa chọn tương ứng trên web', { answer: answer });
                return { ok: false, clicked: 0, why: 'không tìm thấy lựa chọn trên web' };
            }
            const cv = await clickChoiceVerified(found.el);
            await sleep(120);
            let clicked = 1;

            // ĐỐI CHIẾU: không chỉ "có đổi trạng thái", mà phải đúng lựa chọn mình muốn.
            // (Có trang bấm A lại nhảy sang B do label lệch trục / có sẵn đáp án cũ.)
            const optsNow = getOptions(currentQuestionData || {});
            const ansIds = toOptionIds(answer);
            const wantIdx = (found.idx >= 0 ? found.idx : optsNow.findIndex(o => Number(o.idOption) === Number(ansIds[0])));
            let picked = selectedChoiceIndex(optsNow.length);
            if (wantIdx >= 0 && picked >= 0 && picked !== wantIdx) {
                log('WARN', 'UI', `Bấm xong web đang chọn lựa chọn #${picked + 1} chứ không phải #${wantIdx + 1} → bấm lại`);
                await clickChoiceVerified(found.el);
                await sleep(150);
                picked = selectedChoiceIndex(optsNow.length);
            }
            if (wantIdx >= 0 && picked >= 0 && picked !== wantIdx) {
                log('ERR', 'UI', `KHÔNG chọn đúng lựa chọn #${wantIdx + 1} (web đang ở #${picked + 1}) — KHÔNG nộp để tránh sai`);
                return { ok: false, clicked, why: `web chọn lệch lựa chọn (#${picked + 1} thay vì #${wantIdx + 1})` };
            }

            // một số đề phải bấm thêm nút nộp (chờ nút mở khoá rồi mới bấm)
            const sb = await clickSubmitWhenReady(1200);
            if (sb.clicked) clicked++;
            log('INFO', 'UI', 'Đã bấm lựa chọn trên web (' + found.how + ')' +
                (cv.verified ? ' — web đã nhận (đổi trạng thái)' : ' — KHÔNG thấy đổi trạng thái, đã bấm lại bằng chuột thật') +
                (picked >= 0 ? ` — đang chọn đúng #${picked + 1}` : ''), {
                daChon: cv.verified, nutNop: sb.clicked, viTriChon: picked
            });
            if (currentQuestionId) uiSubmittedQid = currentQuestionId;
            return { ok: true, clicked, why: '' };
        } catch (e) {
            log('WARN', 'UI', 'Bấm trên web lỗi: ' + e.message);
            return { ok: false, clicked: 0, why: e.message };
        }
    }

    // ---------- HOOK: bắt payload thật web gửi lên /sendanswer ----------
    function safeParseBody(b) {
        if (!b) return null;
        try { return JSON.parse(b); } catch (e) { return String(b).slice(0, 800); }
    }

    function captureServerAnswer(json) {
        if (!json || typeof json !== 'object' || Array.isArray(json)) return;
        const nextStepId = json.nextStepId || (json.dataStandard && json.dataStandard.nextStepId) || '';
        if (nextStepId) {
            pendingNext = { qid: currentQuestionId, nextStepId };
            log('OK', 'SRV', `Web báo đã nộp — nextStepId ${String(nextStepId).slice(0, 12)}`, {
                status: json.status, choPhepChuyen: json.isAccessStepNext
            });
        } else {
            log('INFO', 'SRV', 'Phản hồi sendanswer (không có nextStepId)', { status: json.status });
        }
    }

    function installSendAnswerHook() {
        const hit = (u) => String(u || '').indexOf('/questions/sendanswer') !== -1;

        if (typeof window.fetch === 'function' && !window.__olFetchHook) {
            window.__olFetchHook = true;
            const origFetch = window.fetch;
            window.fetch = function (input, init) {
                let url = '';
                try { url = typeof input === 'string' ? input : ((input && input.url) || ''); } catch (e) { /* ignore */ }
                try {
                    if (hit(url) && init && init.body) {
                        const parsed = safeParseBody(init.body);
                        if (parsed && typeof parsed === 'object') {
                            realSamples.push({ at: Date.now(), url, body: parsed });
                            if (realSamples.length > 5) realSamples.shift();
                            learnFromPayload(parsed);
                            log('INFO', 'SRV', 'Payload THẬT web tự gửi: ' + JSON.stringify(parsed).slice(0, 240), { payload: parsed });
                        }
                    }
                } catch (e) { /* ignore */ }
                return origFetch.apply(this, arguments).then((res) => {
                    try {
                        if (hit(url) && res && typeof res.clone === 'function') {
                            res.clone().json().then(j => captureServerAnswer(j)).catch(() => { });
                        }
                    } catch (e) { /* ignore */ }
                    return res;
                });
            };
        }

        if (window.XMLHttpRequest && !XMLHttpRequest.prototype.__olHook) {
            XMLHttpRequest.prototype.__olHook = true;
            const origOpen = XMLHttpRequest.prototype.open;
            const origSend = XMLHttpRequest.prototype.send;
            XMLHttpRequest.prototype.open = function (method, url) {
                try { this.__olUrl = url; } catch (e) { /* ignore */ }
                return origOpen.apply(this, arguments);
            };
            XMLHttpRequest.prototype.send = function (body) {
                try {
                    if (hit(this.__olUrl) && body) {
                        const parsed = safeParseBody(body);
                        if (parsed && typeof parsed === 'object') {
                            realSamples.push({ at: Date.now(), url: this.__olUrl, body: parsed });
                            if (realSamples.length > 5) realSamples.shift();
                            learnFromPayload(parsed);
                            log('INFO', 'SRV', 'Payload THẬT web tự gửi: ' + JSON.stringify(parsed).slice(0, 240), { payload: parsed });
                        }
                    }
                } catch (e) { /* ignore */ }
                this.addEventListener('load', function () {
                    try {
                        if (hit(this.__olUrl)) captureServerAnswer(JSON.parse(this.responseText));
                    } catch (e) { /* ignore */ }
                });
                return origSend.apply(this, arguments);
            };
        }
    }

    // ==========================================
    // 6. GEMINI AI (tối ưu tốc độ)
    // ==========================================
    function gmRequestAbortable(url, body, timeoutMs) {
        let req = null;
        const promise = new Promise((resolve, reject) => {
            const t0 = performance.now();
            req = GM_xmlhttpRequest({
                method: 'POST',
                url,
                headers: { 'Content-Type': 'application/json' },
                data: JSON.stringify(body),
                timeout: timeoutMs,
                onload: (r) => {
                    const ms = Math.round(performance.now() - t0);
                    let data = null;
                    try { data = JSON.parse(r.responseText); } catch (e) { data = null; }
                    if (r.status >= 200 && r.status < 300) {
                        resolve({ data, ms, status: r.status });
                        return;
                    }
                    const er = (data && data.error) || {};
                    const msg = er.message || `HTTP ${r.status}`;
                    const err = new Error(msg);
                    err.status = r.status;
                    err.ms = ms;
                    err.apiStatus = er.status || '';
                    err.detail = JSON.stringify(er).slice(0, 600);
                    reject(err);
                },
                onerror: () => reject(new Error('Lỗi mạng khi gọi Gemini')),
                ontimeout: () => reject(new Error(`Gemini timeout ${timeoutMs}ms`)),
                onabort: () => { const e = new Error('Huỷ (model khác trả lời trước)'); e.aborted = true; reject(e); }
            });
        });
        return { promise, abort() { try { if (req) req.abort(); } catch (e) { /* ignore */ } } };
    }

    function modelUrl(model, apiKey) {
        return `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent?key=${apiKey}`;
    }

    // KHÔNG để async: nơi gọi cần object { promise, abort } ngay lập tức để còn huỷ được request.
    // (Bản trước để async khiến mọi lần gọi trả về undefined -> cả dàn model báo lỗi vô cớ.)
    function callModelOnce(model, apiKey, body) {
        return gmRequestAbortable(modelUrl(model, apiKey), body, modelTimeout(model));
    }

    // Bộ tham số gửi Gemini, từ "tối ưu" đến "tối giản".
    // Model mới ăn thinkingConfig, model cũ trả 400 INVALID_ARGUMENT -> tự hạ cấp thay vì chết.
    const AI_PARAM_TIERS = [
        { id: 'think0', cfg: (n) => ({ temperature: 0.05, maxOutputTokens: n, candidateCount: 1, thinkingConfig: { thinkingBudget: 0 } }) },
        { id: 'plain', cfg: (n) => ({ temperature: 0.05, maxOutputTokens: n }) },
        { id: 'nohint', cfg: (n) => ({ maxOutputTokens: n }) },
        { id: 'bare', cfg: () => ({}) }
    ];

    function buildAiBody(prompt, maxTok, tier) {
        const t = AI_PARAM_TIERS[Math.min(tier || 0, AI_PARAM_TIERS.length - 1)];
        return {
            contents: [{ role: 'user', parts: [{ text: prompt }] }],
            generationConfig: t.cfg(maxTok)
        };
    }

    /** Ghép chữ trong candidates[0]; bỏ part "thought" (phần suy nghĩ nội bộ) để không lấy nhầm. */
    function extractText(cand) {
        if (!cand || !cand.content || !Array.isArray(cand.content.parts)) return '';
        return cand.content.parts
            .filter(p => p && !p.thought && typeof p.text === 'string')
            .map(p => p.text)
            .join('')
            .trim();
    }

    function firstCandidate(r) {
        return (r && r.data && r.data.candidates && r.data.candidates[0]) || null;
    }

    /**
     * Gọi 1 model, tự cứu các lỗi hay gặp (đúng mấy lỗi trong ảnh logs):
     *  - 400 INVALID_ARGUMENT   -> hạ cấp bộ tham số (bỏ thinkingConfig -> bỏ temperature -> body trần)
     *  - 429/500/503 high demand -> chờ 700ms rồi thử lại chính model đó 1 lần
     *  - rỗng + finish=MAX_TOKENS -> tăng hạn mức token (256 -> 1024) vì "thinking" ăn hết token
     *  - model chỉ trả phần "thought" -> bỏ qua, coi như rỗng
     */
    async function tryModelOnce(model, apiKey, prompt, maxTok, holder) {
        const t0 = performance.now();
        const call = (body) => {
            const req = callModelOnce(model, apiKey, body);
            holder.abort = req.abort;
            return req.promise;
        };
        const post = async (body) => {
            try {
                return await call(body);
            } catch (e) {
                if (e.aborted) throw e;
                const transient = e.status === 429 || e.status === 500 || e.status === 503 ||
                    /high demand|overload|unavailable|try again/i.test(e.message || '');
                if (!transient) throw e;
                log('WARN', 'AI', `${model}: ${e.status || ''} ${e.message} → chờ 700ms thử lại`);
                await sleep(700);
                return await call(body);
            }
        };

        let tier = 0;
        let r = null;
        while (tier < AI_PARAM_TIERS.length) {
            try {
                r = await post(buildAiBody(prompt, maxTok, tier));
                break;
            } catch (e) {
                if (e.aborted) throw e;
                if (e.status === 400 && tier < AI_PARAM_TIERS.length - 1) {
                    log('WARN', 'AI', `${model}: 400 ${e.apiStatus || ''} với bộ tham số "${AI_PARAM_TIERS[tier].id}" → hạ cấp`, { msg: e.message });
                    tier++;
                    continue;
                }
                throw e;
            }
        }
        if (!r) throw new Error('Không gọi được model');

        let cand = firstCandidate(r);
        let text = extractText(cand);

        // Rỗng vì MAX_TOKENS: token bị phần "suy nghĩ" ăn hết -> nới hạn mức rồi gọi lại
        const budgets = [Math.max(maxTok * 4, 256), 1024];
        for (let k = 0; k < budgets.length && !text; k++) {
            if (!cand || !/MAX_TOKENS/i.test(String(cand.finishReason || ''))) break;
            const bigger = budgets[k];
            log('WARN', 'AI', `${model}: rỗng do MAX_TOKENS (${maxTok}) → gọi lại với maxOutputTokens ${bigger}`);
            // bỏ thinkingConfig (tier 1) để phần suy nghĩ không chiếm hết token
            r = await post(buildAiBody(prompt, bigger, Math.max(tier, 1)));
            cand = firstCandidate(r);
            text = extractText(cand);
        }

        if (!cand) {
            const blocked = r && r.data && r.data.promptFeedback && r.data.promptFeedback.blockReason;
            throw new Error(blocked ? `Bị chặn nội dung (${blocked})` : 'Model trả về rỗng (không có candidates)');
        }
        if (!text) {
            const onlyThought = !!(cand.content && Array.isArray(cand.content.parts) && cand.content.parts.some(p => p && p.thought && p.text));
            throw new Error(onlyThought
                ? `Model chỉ trả phần suy nghĩ (finish=${cand.finishReason || '?'}), chưa ra đáp án`
                : `Model trả về rỗng (finish=${cand.finishReason || '?'})`);
        }

        const um = (r && r.data && r.data.usageMetadata) || {};
        const ms = Math.round(performance.now() - t0);
        return {
            text,
            model,
            ms,
            meta: {
                ms,
                promptChars: prompt.length,
                promptTokens: um.promptTokenCount,
                outTokens: um.candidatesTokenCount,
                totalTokens: um.totalTokenCount,
                finish: cand.finishReason
            }
        };
    }

    function orderedModels() {
        const manual = cfgModel.value.trim();
        // Danh sách người dùng import (tab Model) — thay cho bộ hard-code
        const base = [...new Set([...(manual ? [manual] : []), ...modelEnabled()])];
        const now = Date.now();
        const alive = base.filter(m => {
            const h = modelHealth.get(m);
            return !(h && h.until > now) && !isDeadModel(m);
        });
        const list = alive.length ? alive : base.slice();   // tất cả đều bị ban -> thử lại từ đầu

        // Xoay vòng giữa các model free đầu bảng để chia đều quota/ngày:
        // mỗi câu dùng 1 model khác nhau thay vì dồn hết vào model đầu rồi chết 429.
        if (!manual && list.length > 1) {
            const pool = Math.min(FREE_POOL_SIZE, list.length);
            const rot = modelRR++ % pool;
            if (rot > 0) list.push(...list.splice(0, rot));
        }
        return list;
    }

    /** Đọc "Please retry in 16h19m32.9s" trong lỗi 429 -> ms cần nghỉ. */
    function parseRetryMs(msg) {
        const s = String(msg || '');
        let ms = 0;
        const hms = s.match(/retry in\s+(?:(\d+)h)?(?:(\d+)m)?(?:([\d.]+)s)?/i);
        if (hms && (hms[1] || hms[2] || hms[3])) {
            ms = (Number(hms[1] || 0) * 3600 + Number(hms[2] || 0) * 60 + Number(hms[3] || 0)) * 1000;
        }
        if (!ms) {
            const sec = s.match(/"retryDelay"\s*:\s*"?(\d+(?:\.\d+)?)s/i);
            if (sec) ms = Number(sec[1]) * 1000;
        }
        return ms > 0 ? ms : 0;
    }

    function markModelFail(model, err) {
        const prev = modelHealth.get(model) || { fails: 0 };
        const fails = prev.fails + 1;
        const msg = (err && err.message) || '';
        let ban = 0;
        let why = '';

        const quota = err && err.status === 429 && /quota|exceeded|resource_exhausted|requests per/i.test(msg);
        if (quota) {
            // Hết quota free: Google báo chính xác khi nào có lại -> khoá đúng chừng đó,
            // không thử lại vô ích (bản cũ nghỉ 90s rồi thử lại, spam 429 liên tục).
            const wait = parseRetryMs(msg);
            ban = Math.min(Math.max(wait || 6 * 3600 * 1000, 5 * 60 * 1000), 24 * 3600 * 1000);
            why = 'hết quota, chờ ' + fmtDur(ban);
        } else if (err && err.status === 429) {
            ban = MODEL_BAN_MS;
            why = 'bị giới hạn tần suất';
        } else if (err && err.status === 503) {
            ban = 45 * 1000;
            why = 'quá tải (high demand)';
        } else if (err && err.status === 404) {
            ban = 24 * 3600 * 1000;
            why = 'model không tồn tại với key này';
            // Nhớ luôn 7 ngày: model "ma" trong list (tên sai/đã khai tử) không thử lại nữa.
            DEAD_MODELS.set(model, Date.now() + DEAD_TTL);
            saveDeadModels();
        } else if (err && err.status === 400) {
            ban = 30 * 60 * 1000;
            why = 'tham số không hợp lệ';
        } else if (/timeout/i.test(msg)) {
            // Quá thời gian chờ chưa chắc model chết (model free lúc cao điểm rất chậm)
            // -> chỉ nghỉ ngắn để nhường lượt cho model khác, không đánh chết cả phút.
            ban = 15000;
            why = 'quá thời gian chờ';
        } else if (/MAX_TOKENS|suy nghĩ/i.test(msg)) {
            ban = MODEL_BAN_MS * 2;
            why = 'token bị phần suy nghĩ ăn hết';
        }

        modelHealth.set(model, { fails, until: ban ? Date.now() + ban : 0, lastErr: msg });
        if (ban) log('WARN', 'AI', `Nghỉ ${model}: ${why} (${fmtDur(ban)}) — ${msg.slice(0, 140)}`);
    }

    function fmtDur(ms) {
        const s = Math.round(ms / 1000);
        if (s < 60) return s + 's';
        if (s < 3600) return Math.round(s / 60) + ' phút';
        return (s / 3600).toFixed(1) + ' giờ';
    }

    /** Model đang dùng được tiếp theo (để hiện lên panel cho dễ nhìn). */
    function currentModelHint() {
        const list = orderedModels();
        const down = [...modelHealth.entries()].filter(([, h]) => h.until > Date.now());
        return { first: list[0], downCount: down.length };
    }

    /**
     * Gọi AI: model 1 chạy trước, sau HEDGE_MS mà chưa xong thì bắn thêm model 2 song song.
     * Model nào trả lời trước thì lấy, huỷ cái còn lại -> không phải chờ 5 model nối tiếp như bản cũ.
     */
    async function askGemini(prompt, kind) {
        const apiKey = cfgKey.value.trim();
        if (!apiKey) throw new Error('Chưa nhập Gemini API Key!');

        // Trắc nghiệm chỉ cần 1 chữ cái, nhưng để 128 vì model đời mới có thể "nghĩ" trước khi trả lời
        const maxTok = kind === 'choice' ? 128 : (kind === 'truefalse' ? 200 : 512);
        const models = orderedModels();
        let nextIdx = 0;
        let done = false;
        let lastErr = null;
        const inflight = new Map();
        let hedgeTimer = null;
        let budgetTimer = null;

        return new Promise((resolve, reject) => {
            const cleanup = () => {
                if (hedgeTimer) { clearInterval(hedgeTimer); hedgeTimer = null; }
                if (budgetTimer) { clearTimeout(budgetTimer); budgetTimer = null; }
            };
            const abortAll = () => {
                for (const [, h] of inflight) { try { if (h.abort) h.abort(); } catch (e) { /* ignore */ } }
                inflight.clear();
            };
            const finishOk = (res) => {
                if (done) return;
                done = true;
                cleanup();
                abortAll();
                log('OK', 'AI', `${res.model} → ${res.text.replace(/\s+/g, ' ').slice(0, 60)}`, res.meta);
                resolve(res);
            };
            const finishFail = (err) => {
                if (done) return;
                done = true;
                cleanup();
                abortAll();
                reject(err || new Error('Tất cả model đều thất bại'));
            };

            const launch = () => {
                if (done || nextIdx >= models.length) return;
                const model = models[nextIdx++];
                if (inflight.has(model)) return;
                const holder = { abort: null };
                inflight.set(model, holder);
                setStatusSub(`⏳ ${model}...`);

                tryModelOnce(model, apiKey, prompt, maxTok, holder).then(res => {
                    inflight.delete(model);
                    modelHealth.delete(model);
                    finishOk(res);
                }).catch(err => {
                    inflight.delete(model);
                    if (done) return;
                    lastErr = err;
                    if (!err.aborted) markModelFail(model, err);
                    log('ERR', 'AI', `${model} lỗi: ${err.message}`, {
                        status: err.status || null,
                        api: err.apiStatus || null,
                        ms: err.ms || null,
                        detail: err.detail || null
                    });
                    if (nextIdx >= models.length && inflight.size === 0) finishFail(lastErr);
                    else launch();
                });
            };

            launch();
            hedgeTimer = setInterval(() => {
                if (done) return;
                if (inflight.size < getParallel() && nextIdx < models.length) launch();
            }, getHedgeMs());
            budgetTimer = setTimeout(() => finishFail(lastErr || new Error('Hết thời gian chờ AI')), getAiBudget());
        });
    }

    // ==========================================
    // 7. XỬ LÝ JSON & PHÂN LOẠI CÂU HỎI
    // ==========================================
    function cleanHtml(rawHtml) {
        if (!rawHtml) return '';
        let html = String(rawHtml);
        html = html.replace(/<img[^>]*>/gi, ' [hình] ');
        html = html.replace(/<br\s*\/?>/gi, '\n');
        html = html.replace(/<\/(p|div|li|tr)>/gi, '\n');
        html = html.replace(/<[^>]+>/g, ' ');
        html = html
            .replace(/&nbsp;/g, ' ')
            .replace(/&lt;/g, '<')
            .replace(/&gt;/g, '>')
            .replace(/&quot;/g, '"')
            .replace(/&#39;|&apos;/g, "'")
            .replace(/&amp;/g, '&');
        return html.split('\n')
            .map(line => line.replace(/[ \t]+/g, ' ').trim())
            .filter(line => line.length > 0)
            .join('\n');
    }

    function getLangData(data) {
        const ds = (data && data.dataStandard) || {};
        const langs = ds.languagesData || {};
        return langs[ds.currentLang] || langs.vi || Object.values(langs)[0] || { content: '', options: [] };
    }

    function getOptions(data) {
        const lang = getLangData(data);
        return (lang.options || []).filter(o => o && typeof o === 'object');
    }

    function optionContent(opt) {
        return cleanHtml(opt && (opt.content || opt.contentHtml || ''));
    }

    /** Có ô nhập text đang hiện không? (dùng chung bộ quét với findAnswerInputBox) */
    function hasVisibleTextInput() {
        return answerInputCandidates(null, false).length > 0;
    }

    // ---------- NHẬN DIỆN CÂU ĐÚNG/SAI TRÊN WEB ----------
    // Web vẽ mỗi ý 1 hàng gồm 2 nút "Đúng" | "Sai". Đây là bằng chứng chắc nhất,
    // vì API có thể trả typeAnswer = 1 cho CẢ câu Đúng/Sai lẫn trắc nghiệm.
    const TF_YES = ['ĐÚNG', 'SAI', 'TRUE', 'FALSE', 'PHẢI', 'KHÔNG', 'YES', 'NO', 'Đ', 'S', 'T', 'F'];

    function normTf(t) {
        return String(t == null ? '' : t)
            .normalize('NFC').toUpperCase()
            .replace(/[.,;:!?()\[\]"'`~*_\-–—/\\|]+/g, ' ')
            .replace(/\s+/g, ' ').trim();
    }

    /** Tìm các nút Đúng / Sai đang hiện trên web (bỏ phần tử lồng nhau, giữ phần tử trong cùng). */
    function tfButtonList() {
        const cands = smallVisibleCandidates('button, [role="radio"], [role="button"], label, span, div, li, a');
        const raw = [];
        for (let i = 0; i < cands.length; i++) {
            const el = cands[i];
            if (panel.contains(el) || (logPanelEl && logPanelEl.contains(el))) continue;
            const t = normTf(txt(el));
            if (!t || t.length > 12) continue;
            let val = null;
            if (t === 'ĐÚNG' || t === 'TRUE' || t === 'PHẢI' || t === 'YES') val = 'true';
            else if (t === 'SAI' || t === 'FALSE' || t === 'KHÔNG' || t === 'NO') val = 'false';
            else if (t === 'Đ' || t === 'T') val = 'true';
            else if (t === 'S' || t === 'F') val = 'false';
            if (!val) continue;
            // chữ 1 ký tự: chỉ nhận nếu là nút thật (tránh nhặt ký tự rác trên trang)
            if (t.length === 1 && !isRealButton(el)) continue;
            const r = el.getBoundingClientRect();
            if (r.width < 8 || r.height < 8) continue;
            raw.push({ el, val, x: Math.round(r.left + r.width / 2), y: Math.round(r.top + r.height / 2) });
        }
        // giữ phần tử trong cùng nhất (tránh 1 nút bị tính 2 lần do thẻ cha cũng có chữ)
        return raw.filter(a => !raw.some(b => b !== a && a.el.contains(b.el)));
    }

    /** Ghép nút Đúng/Sai thành từng hàng theo trục Y -> [{yes, no, y}] sắp trên -> dưới. */
    function tfRows() {
        const list = tfButtonList();
        if (list.length < 4) return [];
        const rows = [];
        list.sort((a, b) => (a.y - b.y) || (a.x - b.x));
        for (let i = 0; i < list.length; i++) {
            const b = list[i];
            let row = rows.find(r => Math.abs(r.y - b.y) <= 16);
            if (!row) { row = { y: b.y, yes: null, no: null }; rows.push(row); }
            if (b.val === 'true' && !row.yes) row.yes = b;
            if (b.val === 'false' && !row.no) row.no = b;
        }
        return rows.filter(r => r.yes && r.no).sort((a, b) => a.y - b.y);
    }

    /** Số ý Đúng/Sai đang hiện trên web (0 = không phải câu Đúng/Sai). */
    function tfRowCount() {
        const rows = tfRows();
        if (rows.length >= 2) return rows.length;
        const n = Math.floor(tfButtonList().length / 2);
        return n >= 2 ? n : 0;
    }

    function detectKindFromDom() {
        const nodes = document.querySelectorAll('button, [role="button"], label');
        let hasDung = false, hasSai = false;
        for (const el of nodes) {
            if (panel.contains(el)) continue;
            if (!isVisible(el)) continue;
            const t = txt(el);
            if (!t || t.length > 6) continue;
            if (/^(Đ|ĐÚNG|TRUE|T)$/.test(t)) hasDung = true;
            if (/^(S|SAI|FALSE|F)$/.test(t)) hasSai = true;
            if (hasDung && hasSai) return 'truefalse';
        }
        const radios = document.querySelectorAll('input[type="radio"], input[type="checkbox"]');
        for (const el of radios) {
            if (panel.contains(el)) continue;
            if (isVisible(el)) return 'choice';
        }
        return null;
    }

    /**
     * Nhận diện dạng câu — ưu tiên dữ liệu API (rẻ), chỉ soi DOM khi mơ hồ.
     * - 'text'      : điền đáp án
     * - 'truefalse' : Đúng/Sai
     * - 'choice'    : trắc nghiệm
     */
    function detectKind(data) {
        const ds = (data && data.dataStandard) || {};
        const ta = Number(ds.typeAnswer);
        const template = Number(ds.template);
        const opts = getOptions(data);
        const withText = opts.filter(o => optionContent(o).length > 0);

        // ① Bằng chứng mạnh nhất: trên web đang có từng hàng nút Đúng / Sai.
        //    (API trả typeAnswer = 1 cho câu Đúng/Sai nên tin API là sai dạng câu.)
        const tfN = tfRowCount();
        if (tfN >= 2) return 'truefalse';

        // ② Ô nhập đáp án đang hiện -> điền đáp án
        if (hasVisibleTextInput() && withText.length < 2) return 'text';
        if (template === 23) return 'text';
        if (ta === 3 || ta === 5) return 'text';

        // ③ Còn lại: trắc nghiệm
        if (withText.length >= 2) return 'choice';
        if (ta === 2) return 'truefalse';
        const dom = detectKindFromDom();
        if (dom === 'truefalse') return 'truefalse';
        if (dom === 'choice') return 'choice';
        return 'choice';
    }

    function kindLabel(kind) {
        if (kind === 'text') return 'Điền đáp án';
        if (kind === 'truefalse') return 'Đúng/Sai';
        return 'Trắc nghiệm';
    }

    function subjectName() {
        return SUBJECT_MAP[currentSubjectCode] || 'THPT';
    }

    /** Cắt gọn văn bản: giảm token gửi đi -> Gemini trả lời nhanh hơn. */
    function compact(s, max) {
        const t = String(s || '').replace(/\s+/g, ' ').trim();
        return t.length > max ? t.slice(0, max) + '…' : t;
    }

    /**
     * PROMPT TỐI ƯU:
     * - 1 dòng lệnh ngắn, không giải thích, không ví dụ dài
     * - Yêu cầu trả về đúng 1 ký tự (A/B/C/D) hoặc 1 chuỗi D/S -> ít token ra -> nhanh
     * - Đề bài + lựa chọn bị cắt gọn
     */
    function buildPrompt(data, kind) {
        const lang = getLangData(data);
        const q = compact(cleanHtml(lang.content), MAX_Q_CHARS);
        const opts = getOptions(data);
        const sub = subjectName();

        if (kind === 'text') {
            return `Môn ${sub}. Chỉ ghi đáp án cuối (nếu là số thì chỉ ghi số, không kèm đơn vị), không giải thích.\n${q}\nĐA:`;
        }

        if (kind === 'truefalse') {
            const list = opts.map((o, i) => `${String.fromCharCode(65 + i)}. ${compact(optionContent(o), MAX_OPT_CHARS)}`).join('\n');
            // số ý lấy theo số hàng nút Đúng/Sai đang hiện trên web (dataStandard có thể thiếu)
            const nTf = tfRowCount() || opts.length || 4;
            return `Môn ${sub}. Xét ${nTf} mệnh đề đúng(D)/sai(S). Chỉ trả về ${nTf} ký tự D hoặc S liền nhau.\n${q}\n${list}\nĐA:`;
        }

        const list = opts.map((o, i) => `${String.fromCharCode(65 + i)}. ${compact(optionContent(o), MAX_OPT_CHARS)}`).join('\n');
        return `Môn ${sub}. Chọn 1 đáp án đúng. Chỉ trả về 1 chữ cái A/B/C/D.\n${q}\n${list}\nĐA:`;
    }

    // ==========================================
    // 7b. BỘ ĐỌC ĐÁP ÁN (V12.1) — chắc tay hơn, không đoán bừa
    // ==========================================
    function oneLine(s) {
        return String(s == null ? '' : s).replace(/\s+/g, ' ').trim();
    }
    /** Tách câu trả lời AI thành từng dòng, bỏ bullet markdown. */
    function answerLines(text) {
        return String(text || '')
            .replace(/\r/g, '')
            .split('\n')
            .map(l => l.replace(/^[\s>*•\-+]+/, '').trim())
            .filter(Boolean);
    }
    const EXPLAIN_RE = /^(giải\s*thích|giai\s*thich|vì\b|vi\s|do\s+đó|do\s+do|ta\s+có|ta\s+co|suy\s+ra|nhận\s+thấy|nhan\s+thay|phân\s+tích|phan\s+tich|cách\s+giải|cach\s+giai|explanation|lời\s+giải|loi\s+giai|quy\s+đồng|quy\s+dong|tính\b|tinh\s)/i;
    /** Các dòng có khả năng là đáp án (bỏ dòng giải thích dài dòng). */
    function answerLikeLines(text) {
        const all = answerLines(text);
        const keep = all.filter(l => !EXPLAIN_RE.test(l.replace(/[*`#]/g, '').trim()));
        return keep.length ? keep : all;
    }
    /** Bỏ dấu + lowercase, giữ số và phép tính; dùng để so nội dung lựa chọn. */
    function normLoose(s) {
        return String(s == null ? '' : s)
            .replace(/[−–—]/g, '-')
            .toLowerCase()
            .normalize('NFD').replace(/[\u0300-\u036f]/g, '')
            .replace(/đ/g, 'd')
            .replace(/[^0-9a-z+\-*/=.,;:%()^ ]+/g, ' ')
            .replace(/\s+/g, ' ')
            .trim();
    }
    /** Dạng "chặt": bỏ luôn khoảng trắng + dấu câu rườm rà (để so nguyên văn). */
    function normTight(s) {
        return normLoose(s).replace(/[()]/g, '').replace(/[\s.,;:]+/g, '');
    }
    function idOfOptionAt(opts, idx) {
        const o = opts && opts[idx];
        if (!o) return null;
        const idv = Number(o.idOption);
        return Number.isFinite(idv) ? idv : idx + 1;
    }
    /**
     * AI trả về NGUYÊN VĂN nội dung một lựa chọn thay vì chữ cái -> tìm đúng lựa chọn đó.
     * Chỉ nhận khi khớp DUY NHẤT (2 lựa chọn trùng chữ thì bỏ, để nhánh chữ cái quyết).
     */
    function matchOptionIndexByText(rawText, optionTexts) {
        const cands = (optionTexts || []).map(t => String(t || ''));
        if (!cands.length) return -1;
        const whole = normTight(rawText);
        const findUnique = (keys) => {
            const hits = [];
            for (let i = 0; i < cands.length; i++) {
                const t = normTight(cands[i]);
                if (t.length >= 2 && keys.indexOf(t) !== -1) hits.push(i);
            }
            return hits.length === 1 ? hits[0] : -1;
        };
        if (whole.length >= 2) {
            let hit = findUnique([whole]);
            // "B. Hải Phòng" -> bỏ nhãn B. rồi so lại
            if (hit < 0) hit = findUnique([normTight(String(rawText || '').replace(/^\s*[A-Ha-h]\s*[).:\-]\s*/, ''))]);
            if (hit >= 0) return hit;
        }
        const keys = [];
        answerLikeLines(rawText).forEach(l => {
            const t = normTight(l);
            if (t.length >= 2) keys.push(t);
            const stripped = normTight(String(l).replace(/^[A-Ha-h]\s*[).:\-]\s*/, ''));
            if (stripped.length >= 2 && stripped !== t) keys.push(stripped);
        });
        if (keys.length) {
            const hit = findUnique(keys);
            if (hit >= 0) return hit;
        }
        return -1;
    }
    /**
     * Lấy chữ cái lựa chọn (A..H) trong câu trả lời AI. Trả index 0-based, -1 nếu không thấy.
     * Sửa lỗi bản cũ: "Đáp án: C" bị đọc thành chữ "n" (trong "án") -> luôn ra A.
     */
    function pickChoiceLetterIndex(rawText, nOpt) {
        const n = Math.max(1, Math.min(nOpt || 4, 8));
        const letters = 'ABCDEFGH'.slice(0, n);
        const CL = '[' + letters + ']';
        const t = String(rawText || '').replace(/[*`#]/g, '').trim();
        if (!t) return -1;
        // Giữ bản "còn từ khoá" để đọc cụm "đáp án là B" (bản `up` bên dưới đã xoá từ khoá).
        const rawUp = deaccentUpper(t).replace(/\s+/g, ' ').trim();
        const up = deaccentUpper(t)
            .replace(/\b(DAP\s*AN|DAP\s*SO|KET\s*QUA|ANSWER|RESULT|LUA\s*CHON|PHUONG\s*AN|CHON|OPTION|DUNG\s*LA)\b/g, ' ')
            .replace(/\s+/g, ' ')
            .trim();
        const flat = up.replace(/[^A-Z0-9:=]/g, ' ').replace(/\s+/g, ' ').trim();
        const toIdx = (ch) => {
            const i = String(ch || '').toUpperCase().charCodeAt(0) - 65;
            return i >= 0 && i < n ? i : -1;
        };
        const lastLetter = (s) => {
            const mm = String(s || '').toUpperCase().match(new RegExp(CL + '(?![A-Z0-9])', 'g'));
            return mm && mm.length ? mm[mm.length - 1].charAt(0) : '';
        };

        // ① ngay sau ":" hoặc "=" — chắc nhất ("Đáp án: B", "Chọn = C")
        let m = flat.match(new RegExp('[:=]\\s*' + CL + '(?![A-Z0-9])'));
        if (m) { const i = toIdx(lastLetter(m[0])); if (i >= 0) return i; }

        // ①b ngay sau từ khoá "đáp án là / chọn / kết quả" — lấy chữ ĐẦU TIÊN sau từ khoá
        //     ("Đáp án là B (không phải C)" phải ra B; trước đây lấy chữ cuối -> ra C, sai)
        m = rawUp.match(new RegExp('(?:DAP\\s*AN|KET\\s*QUA|ANSWER|LUA\\s*CHON|PHUONG\\s*AN|CHON|DUNG\\s*LA)\\s*(?:DUNG\\s*LA|LA|IS)?[^A-Z0-9]{0,6}' + CL + '(?![A-Z0-9])'));
        if (m) { const i = toIdx(lastLetter(m[0])); if (i >= 0) return i; }

        // ② cả câu chỉ có đúng 1 chữ cái ("B", "B.", "(B)")
        const only = up.replace(/[^A-Z]/g, '');
        if (only.length === 1 && up.replace(/[^A-Z0-9]/g, '').length <= 2) return toIdx(only);

        // ③ chữ cái mở đầu dòng ("B. Hà Nội", "C) 12")
        m = up.match(new RegExp('^' + CL + '\\s*[).:,\\-]'));
        if (m) { const i = toIdx(String(m[0]).replace(/[^A-Z]/g, '').charAt(0)); if (i >= 0) return i; }

        // ④ chữ cái đứng riêng — lấy cái CUỐI ("... => C", "chọn C vì ...")
        const solo = flat.match(new RegExp('(?:^| )' + CL + '(?![A-Z0-9])', 'g'));
        if (solo && solo.length) { const i = toIdx(lastLetter(solo[solo.length - 1])); if (i >= 0) return i; }

        // ⑤ số thứ tự lựa chọn ("1", "2.") — chỉ nhận khi câu trả lời rất ngắn
        const shortNum = oneLine(t).match(/^\(?(\d{1,2})\)?[.)]?$/);
        if (shortNum) {
            const v = Number(shortNum[1]);
            if (v >= 1 && v <= n) return v - 1;
            if (v === 0) return 0;
        }
        return -1;
    }
    /**
     * Làm sạch đáp án TỰ LUẬN trước khi điền/nộp: bỏ markdown, nháy, tiền tố "đáp án:",
     * dấu chấm/phẩy cuối câu (nhưng GIỮ "3.5" / "0,5" vì đó là số thực).
     */
    function sanitizeTextAnswer(raw) {
        let a = String(raw == null ? '' : raw).replace(/\u00a0/g, ' ').replace(/[*`#]/g, '').trim();
        a = a.replace(/^[\s"'\u201c\u201d\u2018\u2019•\-–—]+|[\s"'\u201c\u201d\u2018\u2019•]+$/g, '');
        a = stripAnswerPrefix(a);
        a = a.replace(/^[\s"'「『]+|["'」』]+$/g, '').trim();
        if (/[.;:,]$/.test(a) && !/\d[.,]\d$/.test(a)) a = a.replace(/[.;:,]+$/, '').trim();
        return a;
    }

    /** Lấy dòng nào là đáp án cuối cùng của câu tự luận (bỏ "Đáp án:", bỏ đoạn giải thích). */
    function pickTextAnswer(rawText) {
        const lines = answerLines(rawText).map(l => l.replace(/[*`#]/g, '').trim()).filter(Boolean);
        if (!lines.length) return '';
        const prefRe = /^(vậy\s+|vay\s+)?(đáp\s*án|dap\s*an|kết\s*quả|ket\s*qua|answer|result|giá\s*trị|gia\s*tri)\b/i;
        for (let i = lines.length - 1; i >= 0; i--) {
            if (prefRe.test(lines[i])) {
                const v = stripAnswerPrefix(lines[i]);
                if (v && v.length <= 90) return v;
            }
        }
        for (let i = lines.length - 1; i >= 0; i--) {
            const l = lines[i];
            if (EXPLAIN_RE.test(l)) continue;
            if (l.length > 70) continue;
            if (/[:：]$/.test(l)) continue;
            return l;
        }
        return lines[lines.length - 1];
    }
    /**
     * Đọc dãy Đúng/Sai. Trả { values, partial }.
     * Sửa lỗi bản cũ: regex /true|false|...|t|f/ khớp cả chữ "t"/"f" nằm trong từ khác
     * ("thì", "for") -> đọc sai ý; và khi thiếu ý thì tự điền "false" -> nộp sai âm thầm.
     */
    function parseTfSequence(rawText, n) {
        const need = Math.max(1, n || 1);
        const raw = String(rawText || '').replace(/[*`#]/g, '').trim();
        const lines = answerLines(raw);
        const toVal = (c) => (c === 'D' ? 'true' : 'false');
        // D/S (Đúng/Sai) hoặc T/F (True/False). Chỉ nhận khi CẢ DÒNG đúng bằng số ý,
        // nên chữ "t"/"f" nằm trong từ khác ("thì", "for") vẫn không bị đọc nhầm.
        const seqFromLine = (line) => {
            const up = deaccentUpper(line).replace(/[^DSTF\s,;.\-\/|]/g, '');
            const glued = up.replace(/[\s,;.\-\/|]+/g, '');
            if (glued.length !== need) return null;
            if (/^[DS]+$/.test(glued)) return [...glued].map(toVal);
            if (/^[TF]+$/.test(glued)) return [...glued].map(c => (c === 'T' ? 'true' : 'false'));
            return null;
        };

        // ⓪ nhóm theo chữ cái ý: "Đúng: a, c" + "Sai: b, d" (AI hay trả kiểu này với câu 4 ý)
        const byGroup = new Array(need).fill(null);
        let grouped = false;
        lines.forEach(l => {
            const u = deaccentUpper(l);
            const yes = u.match(/^(?:DAP\s*AN\s*[:\-]?\s*)?(DUNG|TRUE|PHAI|YES)\s*[:\-]\s*(.+)$/);
            const no = u.match(/^(?:DAP\s*AN\s*[:\-]?\s*)?(SAI|FALSE|KHONG|NO)\s*[:\-]\s*(.+)$/);
            if (!yes && !no) return;
            const val = yes ? 'true' : 'false';
            // Chỉ nhận khi phần sau dấu ":" là DANH SÁCH CHỮ CÁI Ý (a, c / b và d),
            // tránh nhầm với câu giải thích "Đúng: ý A và C không liên quan".
            const body = String(yes ? yes[2] : no[2]).trim();
            if (!/^[A-H](?:[\s,;&+.\/]*[A-H])*$/.test(body)) return;
            const letters = body.match(/[A-H]/g) || [];
            if (!letters.length) return;
            grouped = true;
            letters.forEach(ch => {
                const i2 = ch.charCodeAt(0) - 65;
                if (i2 >= 0 && i2 < need) byGroup[i2] = val;
            });
        });
        if (grouped) {
            const filled = byGroup.filter(Boolean).length;
            if (filled === need) return { values: byGroup.slice(), partial: false };
            if (filled > 0) return { values: byGroup.filter(Boolean), partial: true };
        }

        // ① dãy D/S (hoặc T/F) thuần trên 1 dòng ("DSDS", "Đ S Đ S", "T F T F")
        for (let i = lines.length - 1; i >= 0; i--) {
            const s = seqFromLine(lines[i]);
            if (s) return { values: s, partial: false };
        }

        // ② mỗi dòng 1 ý ("a. Đúng" / "b) Sai") — giữ đúng thứ tự a,b,c,d
        const per = [];
        for (const l of lines) {
            const s = seqFromLine(l);
            if (s) { per.push(...s); continue; }
            const u = deaccentUpper(l).replace(/^[A-Z0-9]{1,3}\s*[).:\-]\s*/, '').trim();
            const words1 = u.split(/[\s,;.\-\/|]+/).filter(Boolean);
            const oneWord = words1.length === 1 ? words1[0] : '';
            if (/^(DUNG|TRUE|PHAI|YES)\b/.test(u) || oneWord === 'D' || oneWord === 'T') per.push('true');
            else if (/^(SAI|FALSE|KHONG|NO)\b/.test(u) || oneWord === 'S' || oneWord === 'F') per.push('false');
        }
        if (per.length >= need) return { values: per.slice(0, need), partial: false };

        // ③ theo từ khoá trọn vẹn trong cả câu
        const up = deaccentUpper(raw).replace(/\b(DAP\s*AN|DAP\s*SO|KET\s*QUA|ANSWER|RESULT)\b/g, ' ');
        const words = [];
        const re = /\b(TRUE|FALSE|DUNG|SAI|PHAI|KHONG|YES|NO)\b/g;
        let m;
        while ((m = re.exec(up)) !== null) words.push((m[1] === 'TRUE' || m[1] === 'DUNG' || m[1] === 'PHAI' || m[1] === 'YES') ? 'true' : 'false');
        if (words.length >= need) return { values: words.slice(0, need), partial: false };

        // ④ không đủ -> trả phần đọc được + cờ thiếu (TUYỆT ĐỐI không tự bịa cho đủ)
        const best = per.length >= words.length ? per : words;
        return { values: best.slice(0, need), partial: best.length < need };
    }

    /** Bỏ dấu nháy, markdown, tiền tố "đáp án:"... */
    function stripAnswerPrefix(raw) {
        return String(raw || '')
            .replace(/[*`#]/g, '')
            .trim()
            .replace(/^(đáp\s*án|đáp\s*số|kết\s*quả|answer|result|chọn|đa)\s*[:：=.\-]?\s*/i, '')
            .trim();
    }

    /** Bỏ dấu tiếng Việt + viết hoa: để "Đáp án"/"Dáp án" không bị đọc nhầm thành chữ cái D. */
    function deaccentUpper(s) {
        return String(s || '')
            .replace(/đ/g, 'd').replace(/Đ/g, 'D')
            .normalize('NFD').replace(/[\u0300-\u036f]/g, '')
            .toUpperCase();
    }

    function lastNonEmptyLine(text) {
        const lines = String(text || '').split('\n').map(l => l.trim()).filter(Boolean);
        return lines.length ? lines[lines.length - 1] : String(text || '').trim();
    }

    // Chuỗi Đ/S kiểu "DSĐS" (dài đúng bằng số mệnh đề) = câu Đúng/Sai
    function looksLikeTF(raw, n) {
        const line = lastNonEmptyLine(String(raw || '').replace(/[*`]/g, '')).trim();
        if (!line || !/^[DdSsĐđ\s,;.\-]+$/.test(line)) return false;
        const chars = [...line].filter(c => /[DdSsĐđ]/.test(c));
        return chars.length === n && n >= 2;
    }

    // Đọc đáp án AI; nếu dạng câu bị nhận nhầm thì tự đổi cách đọc (không gửi sai định dạng)
    function resolveAnswer(raw, kind, data) {
        const opts = getOptions(data);
        const n = opts.length;
        let k = kind;
        // Web đang có hàng nút Đúng/Sai -> đó mới là dạng thật (API có thể trả nhầm typeAnswer)
        if (k === 'choice' && tfRowCount() >= 2) {
            try {
                const tf = parseAiAnswer(raw, 'truefalse', opts);
                log('WARN', 'AI', 'Web đang hiện nút Đúng/Sai → đọc đáp án theo dạng Đúng/Sai');
                return { kind: 'truefalse', answer: tf };
            } catch (eTf) { /* không đọc được thì thử kiểu trắc nghiệm bên dưới */ }
        }
        if (k === 'choice' && looksLikeTF(raw, n)) {
            log('WARN', 'AI', 'AI trả về dãy Đ/S → đổi sang dạng Đúng/Sai');
            k = 'truefalse';
        }
        try {
            return { kind: k, answer: parseAiAnswer(raw, k, opts) };
        } catch (e) {
            const alt = k === 'choice' ? 'truefalse' : (k === 'truefalse' ? 'choice' : null);
            if (alt) {
                try {
                    const ans = parseAiAnswer(raw, alt, opts);
                    log('WARN', 'AI', `Đọc lại theo dạng ${alt} → OK`);
                    return { kind: alt, answer: ans };
                } catch (e2) { /* giữ lỗi gốc */ }
            }
            throw e;
        }
    }

    function parseAiAnswer(raw, kind, opts) {
        const text = String(raw || '').replace(/[*`#]/g, '').trim();
        const optList = Array.isArray(opts) ? opts : [];

        if (kind === 'text') {
            const ans = sanitizeTextAnswer(pickTextAnswer(text));
            if (!ans) throw new Error('AI không trả về đáp án');
            return ans;
        }

        if (kind === 'truefalse') {
            const n = tfRowCount() || optList.length || 4;
            const r = parseTfSequence(text, n);
            if (r.values.length === n && !r.partial) return r.values;
            const err = new Error(`AI trả về thiếu ý Đúng/Sai (${r.values.length}/${n}): "${oneLine(text).slice(0, 80)}"`);
            err.partialAnswer = r.values;
            throw err;
        }

        // ---------- TRẮC NGHIỆM ----------
        const optTexts = optList.map(o => optionContent(o));
        const n = optList.length || 4;

        // ① AI trả nguyên văn nội dung lựa chọn -> khớp duy nhất (chính xác nhất)
        let idx = matchOptionIndexByText(text, optTexts);
        if (idx >= 0) return idOfOptionAt(optList, idx);

        // ② chữ cái A..H (bỏ dấu trước để "Đáp án"/"Dáp án" không bị đọc thành chữ D)
        idx = pickChoiceLetterIndex(text, n);
        if (idx >= 0) return idOfOptionAt(optList, idx);

        // ③ ID thật / thứ tự trong câu trả lời ngắn
        const validIds = optList.map(o => Number(o.idOption)).filter(x => Number.isFinite(x));
        const line = lastNonEmptyLine(text);
        const mId = text.match(/id\s*[:=]?\s*(\d+)/i);
        if (mId && validIds.includes(Number(mId[1]))) return Number(mId[1]);
        if (line.length <= 40) {
            const nums = (line.match(/\d+/g) || []).map(Number).filter(x => validIds.includes(x));
            if (nums.length === 1) return nums[0];
        }
        // ④ AI trả về đúng 1 con số = thứ tự đáp án (1 = A, 2 = B...; 0 = A)
        const onlyRaw = (deaccentUpper(line).match(/^\s*\(?(\d{1,2})\)?\s*[.)]?\s*$/) || [])[1];
        if (onlyRaw !== undefined) {
            const v = Number(onlyRaw);
            const byNumber = idOfOptionAt(optList, v === 0 ? 0 : v - 1);
            if (byNumber !== null && byNumber !== undefined) return byNumber;
        }
        throw new Error(`AI trả về không xác định được đáp án: "${oneLine(line).slice(0, 80)}"`);
    }

    // ==========================================
    // 8. GIAO DIỆN NHẬP ĐÁP ÁN
    // ==========================================
    function renderAnswerInput(data, kind) {
        answerInputContainer.innerHTML = '';
        manualDirty = false;
        const opts = getOptions(data);

        if (kind === 'text') {
            answerInputContainer.innerHTML = `<input type="text" id="input-text-answer" placeholder="Nhập đáp án..." style="width: 100%; padding: 8px; border: 1px solid #ccc; border-radius: 4px; box-sizing: border-box;">`;
            return;
        }

        if (kind === 'truefalse') {
            let html = `<div style="max-height: 200px; overflow-y: auto; border: 1px solid #ccc; padding: 5px; border-radius: 4px; background: #fff;">`;
            opts.forEach((opt, index) => {
                html += `
                <div style="margin-bottom: 8px; font-size: 12px; border-bottom: 1px dashed #eee; padding-bottom: 5px;">
                    <div style="margin-bottom: 4px;">${String.fromCharCode(65 + index)}) ${esc(optionContent(opt))}</div>
                    <select id="select-tf-${opt.idOption}" style="width: 100%; padding: 4px; border-radius: 3px; border: 1px solid #ccc;">
                        <option value="true">Đúng</option>
                        <option value="false">Sai</option>
                    </select>
                </div>`;
            });
            html += `</div>`;
            answerInputContainer.innerHTML = html;
            return;
        }

        answerInputContainer.innerHTML = `<select id="select-option-answer" style="width: 100%; padding: 8px; border: 1px solid #ccc; border-radius: 4px;">${
            opts.map((o, i) => `<option value="${o.idOption}">${String.fromCharCode(65 + i)} — ID ${o.idOption}: ${esc(optionContent(o).slice(0, 60))}</option>`).join('')
        }</select>`;
    }

    // ==========================================
    // 9. CHUYỂN CÂU (BỎ QUA / Next)
    // ==========================================
    function advanceModeLabel() {
        const m = advanceMode();
        return m === 'next' ? 'CÂU TIẾP THEO' : (m === 'auto' ? 'Next/Bỏ qua' : 'BỎ QUA');
    }

    /** Phần tử có phải nút thật (bấm được) hay chỉ là chữ trang trí? */
    function isRealButton(el) {
        const t = closestClickable(el);
        if (!t) return false;
        const tag = t.tagName;
        if (tag === 'BUTTON' || tag === 'A' || tag === 'INPUT' || tag === 'LABEL') return true;
        return !!(t.getAttribute && String(t.getAttribute('role') || '').toLowerCase() === 'button');
    }

    /**
     * Chọn nút để sang câu theo chế độ người dùng đã chọn.
     * 'skip'  -> BỎ QUA trước (mặc định, vì Next hay bị khoá), không có thì Next
     * 'next'  -> Next trước
     * 'auto'  -> 2 lần đầu thử Next, sau đó BỎ QUA
     */
    const ADV_LABEL = { next: 'CÂU TIẾP THEO', skip: 'BỎ QUA', submit: 'TRẢ LỜI' };

    function pickAdvanceButton(attempt) {
        const next = findNextButton();
        const skip = findSkipButton();
        const wrap = (el, kind) => {
            if (!el) return null;
            return { el, st: buttonState(el), kind, real: isRealButton(el), label: ADV_LABEL[kind] || kind.toUpperCase() };
        };
        const nw = wrap(next, 'next');
        const sw = wrap(skip, 'skip');
        // Ưu tiên: nút thật + bấm được > nút bấm được > nút thật > cái có
        const rank = (w) => !w ? -1 : (w.real && !w.st.disabled ? 3 : (!w.st.disabled ? 2 : (w.real ? 1 : 0)));
        const pick = (a, b) => (rank(a) >= rank(b) ? (a || b) : b);
        const mode = advanceMode();
        let chosen;
        if (mode === 'next') chosen = pick(nw, sw);
        else if (mode === 'auto') chosen = attempt < 2 ? pick(nw, sw) : pick(sw, nw);
        else chosen = pick(sw, nw);

        // Câu ĐIỀN ĐÁP ÁN: web chỉ có nút TRẢ LỜI, không render BỎ QUA / CÂU TIẾP THEO.
        // Chỉ dùng TRẢ LỜI khi không có nút chuyển câu, hoặc nút chuyển câu đang bị khoá.
        const subEl = findSubmitButton();
        if (subEl) {
            const subW = wrap(subEl, 'submit');
            if (!chosen || (chosen.st.disabled && !subW.st.disabled)) chosen = subW;
        }
        return chosen;
    }

    async function clickNextQuestionButton(maxWaitMs) {
        const waitMs = maxWaitMs || 12000;
        const startedAt = Date.now();
        const deadline = startedAt + waitMs;
        const before = pageSignature();
        const mode = advanceMode();
        let attempt = 0;
        let synced = false;
        let clicked = 0;

        // BỎ QUA chỉ được bấm khi đáp án đã nộp — bấm bừa là mất điểm oan
        const submitted = !!(lastSubmitted && lastSubmitted.qid === currentQuestionId) ||
            answeredQids.has(currentQuestionId) || aCache.has(currentQuestionId);
        if (mode === 'skip' && !submitted) {
            setStatus('⚠️ Chưa nộp đáp án — không bấm BỎ QUA (bấm là mất điểm). Giải & gửi trước đã.');
            log('WARN', 'NEXT', 'Chặn bấm BỎ QUA: câu này chưa nộp đáp án');
            return false;
        }

        // BỎ QUA an toàn: đẩy đáp án lên đúng ô trên web trước, để trang biết câu này đã trả lời
        if (mode !== 'next' && lastSyncedQid !== currentQuestionId && submitted && uiSubmittedQid !== currentQuestionId) {
            lastSyncedQid = currentQuestionId;
            try {
                const okSync = await uiSyncAnswer();
                log('INFO', 'NEXT', 'Đồng bộ đáp án lên web trước khi bấm ' + advanceModeLabel(), { ok: okSync });
            } catch (e) {
                log('WARN', 'NEXT', 'Đồng bộ UI lỗi: ' + e.message);
            }
            await sleep(250);
            invalidateBtnCache();
            const c0 = await waitForQuestionChange(before, 1200);
            if (c0) {
                setStatus('➡️ Web tự sang câu mới sau khi điền đáp án.');
                log('OK', 'NEXT', `Sang câu mới (${c0}) ngay sau khi đồng bộ đáp án`);
                return true;
            }
        }

        let submitClicks = 0;
        while (Date.now() < deadline) {
            let pick = pickAdvanceButton(attempt);

            if (!pick) {
                setStatus('⏳ Chưa thấy nút TRẢ LỜI / BỎ QUA / CÂU TIẾP THEO trên trang...');
                handleDialog();
                await sleep(350);
                continue;
            }

            // ---- Dạng ĐIỀN ĐÁP ÁN: nút TRẢ LỜI ----
            // Chỉ bấm khi ô trên web ĐÃ có đáp án; bấm lúc ô trống = nộp bài trống, mất điểm oan.
            if (pick.kind === 'submit') {
                if (!submitted) {
                    setStatus('⚠️ Chưa có đáp án để nộp — không bấm TRẢ LỜI (bấm là nộp bài trống).');
                    log('WARN', 'NEXT', 'Chặn bấm TRẢ LỜI: câu này chưa nộp đáp án');
                    return false;
                }
                if (!synced) {
                    synced = true;
                    if (uiSubmittedQid !== currentQuestionId) {
                        try { await uiSyncAnswer(); } catch (e) { log('WARN', 'NEXT', 'Đồng bộ UI lỗi: ' + e.message); }
                    }
                    await sleep(400);
                    invalidateBtnCache();
                    const c1 = await waitForQuestionChange(before, 1000);
                    if (c1) {
                        setStatus('➡️ Web tự sang câu mới sau khi điền đáp án.');
                        log('OK', 'NEXT', `Sang câu mới (${c1}) ngay sau khi điền đáp án (dạng TRẢ LỜI)`);
                        return true;
                    }
                    const re = pickAdvanceButton(attempt);
                    if (re) pick = re;          // web có thể đã đổi sang CÂU TIẾP THEO
                }
                if (pick.kind === 'submit') {
                    if (pick.st.disabled) {
                        setStatus(`⏳ Nút TRẢ LỜI đang bị khoá (${pick.st.why}) — chờ web mở khoá...`);
                        log('WARN', 'NEXT', 'Nút TRẢ LỜI bị khoá: ' + pick.st.why, { class: pick.st.cls, pointerEvents: pick.st.pe });
                        handleDialog();
                        await sleep(500);
                        attempt++;
                        continue;
                    }
                    // Đã bấm TRẢ LỜI 1 lần lúc điền đáp án (applyAnswerOnPage) -> chỉ cho bấm thêm 1 lần,
                    // tránh nộp trùng cùng một đáp án lên server.
                    const maxSubmitClicks = (uiSubmittedQid === currentQuestionId) ? 1 : 3;
                    if (submitClicks >= maxSubmitClicks) {
                        setStatus(`⚠️ Đã bấm TRẢ LỜI ${submitClicks} lần mà web chưa đổi câu — xem kết luận trong Logs.`);
                        log('WARN', 'NEXT', `Bấm TRẢ LỜI ${submitClicks} lần không có phản hồi → dừng để không nộp lặp`);
                        break;
                    }
                }
            }

            if (pick.st.disabled) {
                setStatus(`⏳ Nút ${pick.label} đang bị khoá (${pick.st.why})`);
                log('WARN', 'NEXT', `Nút ${pick.label} bị khoá: ${pick.st.why} → chờ web mở khoá`, { class: pick.st.cls, pointerEvents: pick.st.pe });
                if (!synced) {
                    synced = true;
                    await uiSyncAnswer();
                }
                handleDialog();
                await sleep(450);
                attempt++;
                continue;
            }

            const strat = CLICK_STRATEGIES[Math.min(attempt, CLICK_STRATEGIES.length - 1)];
            try {
                strat.run(pick.st.target);
            } catch (e) {
                log('WARN', 'NEXT', `Cách bấm "${strat.id}" lỗi: ${e.message}`);
            }
            clicked++;
            if (pick.kind === 'submit') submitClicks++;
            lastNextClickAt = Date.now();
            invalidateBtnCache();
            setStatus(`🖱 Đã bấm ${pick.label} (cách "${strat.id}"), kiểm tra web có chuyển câu...`);
            log('INFO', 'NEXT', `Bấm ${pick.label} lần ${clicked} bằng "${strat.id}"`, {
                tag: pick.st.target.tagName, class: pick.st.cls
            });

            // Nhiều trang bật confirm "Bạn có chắc muốn bỏ qua?" ngay sau khi bấm -> phải bấm Đồng ý
            handleDialog();
            const changed = await waitForQuestionChange(before, getClickWait());
            if (changed) {
                setStatus('➡️ Đã sang câu mới.');
                log('OK', 'NEXT', `Sang câu mới (${changed}) sau ${Date.now() - startedAt}ms`);
                return true;
            }
            handleDialog();

            log('WARN', 'NEXT', `Bấm "${strat.id}" (${pick.label}) nhưng web KHÔNG chuyển câu (URL và nội dung không đổi)`);

            attempt++;
            if (attempt >= CLICK_STRATEGIES.length) {
                attempt = 0;
                if (!synced) {
                    synced = true;
                    await uiSyncAnswer();
                } else {
                    await sleep(500);
                }
            }
        }

        // Kết luận rõ ràng: server đã nhận đáp án chưa? Nút bị khoá vì web hay vì server?
        let verdict = 'không rõ';
        try {
            const onServer = await isAnsweredOnServer(currentQuestionId, false);
            const pick = pickAdvanceButton(attempt);
            const st = pick ? pick.st : { disabled: true, why: 'không thấy nút' };
            if (onServer === true) verdict = 'server ĐÃ nhận đáp án, nhưng web không chịu đổi câu (nút ' + (st.disabled ? 'vẫn bị khoá: ' + st.why : 'bấm được nhưng không phản hồi') + ')';
            else if (onServer === false) verdict = 'server CHƯA nhận đáp án → web khoá nút là đúng, cần gửi lại đáp án';
            else verdict = 'không kiểm tra được trạng thái trên server';
        } catch (e) { verdict = 'không kiểm tra được trạng thái: ' + e.message; }

        setStatus('⚠️ Web không chuyển câu — xem kết luận trong bảng Logs.');
        log('WARN', 'NEXT', `Hết ${waitMs}ms vẫn chưa chuyển được câu (đã bấm ${clicked} lần, chế độ ${advanceModeLabel()}). KẾT LUẬN: ${verdict}`, {
            clickedTimes: clicked,
            submitClicks,
            mode: advanceMode(),
            url: location.href,
            button: (function () { const p = pickAdvanceButton(attempt); return p && p.st.target ? { kind: p.kind, tag: p.st.target.tagName, disabled: p.st.disabled, why: p.st.why, class: p.st.cls } : null; })(),
            goiY: 'Câu điền đáp án phải dùng nút TRẢ LỜI (không có BỎ QUA). Bấm "Soi nút" để xem ô đáp án / nút có bị loading mask che không.'
        });
        return false;
    }

    // ==========================================
    // 9b. CHẾ ĐỘ 2 — ĐỌC CHỮ TRÊN MÀN HÌNH (OCR) → AI
    // ==========================================
    // Không gọi API onluyen: lấy đúng chữ đang hiển thị (đề + lựa chọn), gửi AI, rồi nộp.
    const OCR_JUNK_LINE = /^(bỏ qua|bo qua|câu tiếp theo|cau tiep theo|tiếp theo|tiep theo|trả lời|tra loi|nộp bài|nop bai|gửi đáp án|gui dap an|gửi bài|gui bai|xem đáp án|xem loi giai|xem lời giải|giải thích|giai thich|hướng dẫn|huong dan|đăng xuất|dang xuat|trang chủ|trang chu|tài khoản|tai khoan|thông báo|thong bao|quay lại|quay lai|tiếp|tiep|next|skip|submit|đúng|dung|sai|lưu|luu|\d{1,2}:\d{2}(:\d{2})?)$/i;
    // V13.0: mở tới A-H (đề có 5-8 lựa chọn trước đây bị cắt mất E,F,G,H -> đọc sai đáp án)
    const OCR_OPT_MARK = /^\s*([A-HĐa-hđ]\s*[).:\-]|\d{1,2}\s*[).:])\s*/;
    const OCR_STEM_LIMIT = 2000;

    function isToolElement(el) {
        return !!((panel && panel.contains(el)) || (logPanelEl && logPanelEl.contains(el)));
    }

    function cleanScreenText(raw, maxChars) {
        const lines = String(raw || '').replace(/\r/g, '').split('\n')
            .map(l => l.replace(/[ \t\u00a0]+/g, ' ').trim())
            .filter(Boolean)
            .filter(l => !OCR_JUNK_LINE.test(l))
            .filter(l => !/^câu\s*\d+\s*(\/\s*\d+)?$/i.test(l))
            .filter(l => !/^(cau|Câu)\s*\d+\s*(\/\s*\d+)?$/i.test(l))
            .filter(l => !/^\d+\s*\/\s*\d+$/.test(l))
            // dòng ngắn kiểu "A. đáp án" bị loại khỏi phần đề (lựa chọn đã lấy riêng)
            .filter(l => !(OCR_OPT_MARK.test(l) && l.length <= 45));
        let out = lines.join('\n');
        if (maxChars && out.length > maxChars) out = out.slice(0, maxChars);
        return out.trim();
    }

    /** Bỏ khỏi đề những dòng trùng y nguyên nội dung một lựa chọn (đã gửi riêng ở mục LỰA CHỌN). */
    function stripOptionLines(text, optionTexts) {
        const set = new Set((optionTexts || []).map(t => normTight(t)).filter(t => t.length >= 2));
        if (!set.size) return text;
        return String(text || '').split('\n').filter(l => {
            const t = normTight(l.replace(/^[A-Ha-h]\s*[).:\-]\s*/, ''));
            if (!t) return false;
            if (/^[A-Ha-h]\s*[).:\-]?$/.test(oneLine(l))) return false;   // dòng chỉ có "A." / "B)"
            return !set.has(t);
        }).join('\n');
    }

    /** Bỏ nhãn nút Đúng/Sai bị dính vào đề khi đọc màn hình (giảm token, tránh AI nhầm ý). */
    function stripTfNoise(text) {
        return String(text || '')
            .split('\n')
            .map(l => l.trim())
            .filter(l => l && !/^(?:ĐÚNG|SAI|Đ|S)(?:\s+(?:ĐÚNG|SAI|Đ|S))*$/i.test(l))
            .map(l => l.replace(/(?:\s+(?:ĐÚNG|SAI)){1,6}\s*$/i, ''))
            .join('\n');
    }

    /** Khối DOM nhỏ nhất nhưng vẫn đủ dài = khối chứa đề bài (không lấy cả trang). */
    function pickScreenRoot() {
        const sels = [
            '[class*="question-content"]', '[class*="questionContent"]', '[class*="question"]',
            '[class*="Question"]', '[class*="exam"]', '[class*="practice"]', '[class*="content"]',
            'main', 'form'
        ];
        for (const sel of sels) {
            let best = null, bestLen = 0;
            const list = document.querySelectorAll(sel);
            for (let i = 0; i < list.length; i++) {
                const el = list[i];
                if (isToolElement(el) || el.contains(panel)) continue;
                const r = el.getBoundingClientRect();
                if (r.width < 240 || r.height < 70) continue;
                const t = (el.innerText || '').trim();
                if (t.length < 40 || t.length > 8000) continue;
                if (t.length > bestLen) { bestLen = t.length; best = el; }
            }
            if (best) return best;
        }
        return document.querySelector('main') || document.body;
    }

    /** Đọc các lựa chọn A/B/C/D đang hiện trên màn hình. */
    function screenOptions() {
        const sel = '[class*="answer"], [class*="option"], [class*="choice"], [class*="Answer"], [class*="Option"], li, label, [role="radio"], [role="option"]';
        const cands = Array.from(document.querySelectorAll(sel)).filter(el => {
            if (isToolElement(el)) return false;
            const r = el.getBoundingClientRect();
            if (r.width < 40 || r.height < 12 || r.height > 260) return false;
            const t = (el.innerText || '').trim();
            if (!t || t.length > 220) return false;
            if (el.querySelector('input[type="radio"], input[type="checkbox"]')) return true;
            if (!OCR_OPT_MARK.test(t)) return false;
            if (/^\s*(bỏ qua|trả lời|nộp bài|tiếp theo)/i.test(t)) return false;
            return true;
        });
        // bỏ khối cha chứa khối con trong cùng danh sách (giữ khối "lá" sát chữ nhất)
        const leaves = cands.filter(el => !cands.some(o => o !== el && el.contains(o)));
        const items = leaves.map((el, i) => {
            const r = el.getBoundingClientRect();
            let text = (el.innerText || '').replace(/\s+/g, ' ').trim();
            let label = '';
            const m = text.match(/^([A-HĐa-hđ])\s*[).:\-]\s*(.*)$/);
            if (m) { label = m[1].toUpperCase(); text = m[2]; }
            else {
                const m2 = text.match(/^(\d{1,2})\s*[).:]\s*(.*)$/);
                if (m2) { label = m2[1]; text = m2[2]; }
            }
            return { text: text.trim(), label, el, y: Math.round(r.top), x: Math.round(r.left) };
        }).filter(it => it.text);
        // sắp theo vị trí trên màn hình rồi gộp trùng
        items.sort((a, b) => (Math.abs(a.y - b.y) > 14 ? a.y - b.y : a.x - b.x));
        const uniq = [];
        const seen = new Set();
        for (const it of items) {
            const k = it.text.toLowerCase().slice(0, 80);
            if (seen.has(k)) continue;
            seen.add(k);
            uniq.push(it);
            if (uniq.length >= 8) break;
        }
        if (uniq.length >= 2) return uniq.map((it, i) => ({ text: it.text, label: it.label || String.fromCharCode(65 + i), el: it.el }));

        // Dự phòng: nhóm các khối cùng cha, cùng bề rộng, chữ ngắn -> coi là danh sách lựa chọn.
        // V11.1: chỉ nhận khi có >= 3 khối và bên trong KHÔNG có ô nhập đáp án
        //         (trước đây 2 khối kiểu "Đáp án: [___]" bị nhận nhầm thành 2 lựa chọn A/B
        //          -> câu ĐIỀN ĐÁP ÁN bị đem đi trả lời như trắc nghiệm).
        const root = pickScreenRoot();
        const parents = Array.from(root.querySelectorAll('*')).filter(el => el.children.length >= 3 && el.children.length <= 8 && !isToolElement(el));
        let best = null, bestScore = 0;
        for (const p of parents) {
            const kids = Array.from(p.children).filter(k => {
                const t = (k.innerText || '').trim();
                const r = k.getBoundingClientRect();
                if (!t || t.length > 220 || r.width <= 40 || r.height <= 12 || isToolElement(k)) return false;
                if (k.querySelector('input[type="text"], input[type="number"], textarea, [contenteditable="true"]')) return false;
                return true;
            });
            if (kids.length < 3) continue;
            const widths = kids.map(k => k.getBoundingClientRect().width);
            const wMax = Math.max.apply(null, widths), wMin = Math.min.apply(null, widths);
            const sameW = wMin / Math.max(wMax, 1) > 0.72;
            const score = kids.length * (sameW ? 3 : 1);
            if (score > bestScore) { bestScore = score; best = kids; }
        }
        return (best || []).map((k, i) => ({ text: (k.innerText || '').replace(/\s+/g, ' ').trim(), label: String.fromCharCode(65 + i), el: k, weak: true }));
    }

    /** Khối đề bài suy ra từ 1 phần tử (dùng khi pickScreenRoot chọn sai khối). */
    function questionRootFor(el) {
        let cur = el, best = null;
        for (let i = 0; i < 8 && cur; i++) {
            const p = cur.parentElement;
            if (!p) break;
            const t = (p.innerText || '').trim();
            const r = p.getBoundingClientRect();
            if (t.length >= 40 && t.length <= 8000 && r.width >= 200) {
                best = p;
                if (t.length >= 120) break;
            }
            cur = p;
        }
        return best;
    }

    /** Chụp "màn hình" = đọc chữ đang render (nhanh, không cần quyền chụp ảnh). */
    function captureScreenQuestion() {
        const t0 = performance.now();
        let root = pickScreenRoot();
        const inputsAll = answerInputCandidates(null, true);
        const tfN = tfRowCount();
        const optsAll = screenOptions();
        const strongOpts = optsAll.filter(o => !o.weak);

        // Ô nhập đáp án = bằng chứng mạnh nhất của câu ĐIỀN ĐÁP ÁN.
        // Nếu khối đề đang chọn không chứa ô nhập -> đổi sang khối cha của ô nhập.
        let blankInputs = inputsAll.filter(x => root.contains(x.el));
        if (!blankInputs.length && inputsAll.length) {
            const alt = questionRootFor(inputsAll[0].el);
            if (alt) { root = alt; blankInputs = inputsAll.filter(x => root.contains(x.el)); }
            if (!blankInputs.length) blankInputs = [inputsAll[0]];
        }
        // Web dùng MathQuill (ô nhập không phải <input>) -> nhận theo khối .mq-editable-field
        if (!blankInputs.length) {
            const mq = mathFieldCandidates();
            if (mq.length) {
                blankInputs = mq.slice(0, 6).map((el, i) => ({
                    el, rect: 'mq' + i, tag: 'MQ', type: 'field',
                    near: String(el.className || '').slice(0, 80)
                }));
            }
        }

        let stem = cleanScreenText(root.innerText, OCR_STEM_LIMIT);
        if (stem.length < 25) {
            stem = cleanScreenText((document.querySelector('main') || document.body).innerText, OCR_STEM_LIMIT);
        }

        const opts = strongOpts.length >= 2 ? strongOpts : optsAll;
        let kind;
        if (tfN >= 2) kind = 'truefalse';
        else if (blankInputs.length) kind = 'text';   // có ô nhập -> điền đáp án (không đoán thành trắc nghiệm nữa)
        else if (opts.length >= 2) kind = 'choice';
        else kind = 'text';

        // Dọn chữ thừa khỏi đề (nội dung lựa chọn + nhãn nút Đúng/Sai):
        // prompt ngắn hơn -> AI trả lời nhanh hơn và ít bị lẫn.
        if (kind === 'choice' && opts.length) stem = stripOptionLines(stem, opts.map(o => o.text));
        if (kind === 'truefalse') stem = stripTfNoise(stem);
        stem = stem.trim() || stem;

        return {
            stem: stem.slice(0, OCR_STEM_LIMIT),
            options: kind === 'choice' ? opts : [],
            kind,
            tfRows: tfN,
            blanks: kind === 'text' ? blankInputs.length : 0,
            blanksInfo: blankInputs.slice(0, 4).map(b => ({ rect: b.rect, tag: b.tag, near: String(b.near || '').slice(0, 70) })),
            digitOnly: /CHI\s+(SU\s+DUNG|DUNG|NHAP|DIEN)\s+(CAC\s+)?(CHU\s+SO|SO)|CHI\s+NHAP\s+SO|DIEN\s+SO/.test(deaccentUpper(stem)),
            sig: pageSignature(),
            ms: Math.round(performance.now() - t0),
            root: root.tagName + (root.className ? '.' + String(root.className).slice(0, 40) : '')
        };
    }

    function buildScreenPrompt(cap) {
        const head = 'Bạn là hệ thống giải đề thi. Đọc đề dưới đây (vừa trích từ màn hình, có thể lẫn chữ thừa) rồi trả lời.';
        const tail = 'CHỈ in ra đáp án, không giải thích, không thêm chữ nào khác.';
        if (cap.kind === 'choice') {
            const list = cap.options.map((o, i) => `${String.fromCharCode(65 + i)}. ${compact(o.text, MAX_OPT_CHARS)}`).join('\n');
            return `${head}\n\nĐỀ:\n${cap.stem}\n\nLỰA CHỌN:\n${list}\n\n${tail} In ra đúng 1 chữ cái A/B/C/D (hoặc chữ cái đúng nếu đề đánh số).`;
        }
        if (cap.kind === 'truefalse') {
            return `${head}\n\nĐỀ:\n${cap.stem}\n\nĐây là câu ĐÚNG/SAI gồm ${cap.tfRows || 'nhiều'} ý (a, b, c, d...).\n${tail} In ra ${cap.tfRows || 'số ý'} giá trị, mỗi dòng một ý, đúng thì "true", sai thì "false".`;
        }
        // ĐIỀN ĐÁP ÁN (câu nhập): trả lời đúng thứ tự các ô trống, mỗi ô 1 dòng
        const nBlank = cap.blanks || 1;
        const rules = [
            tail,
            'In ra đáp án ngắn gọn (số hoặc cụm từ), đúng như đề yêu cầu.',
            'Không ghi "Đáp án:", "Kết quả:", không đơn vị thừa, không giải thích các bước.',
            cap.digitOnly ? 'Đề yêu cầu CHỈ DÙNG CHỮ SỐ -> chỉ in số (không chữ, không đơn vị).' : '',
            nBlank > 1
                ? `Đề có ${nBlank} ô trống -> in đúng ${nBlank} dòng, mỗi dòng 1 đáp án theo đúng thứ tự ô trống trên đề.`
                : 'Chỉ in 1 dòng duy nhất là đáp án.'
        ].filter(Boolean).join('\n');
        return `${head}\n\nĐỀ (chữ đọc từ màn hình):\n${cap.stem}\n\n${rules}`;
    }

    /** Prompt "làm lại" khi AI trả lời không đọc được — đòi đúng định dạng, không giải thích. */
    function buildStrictPrompt(cap, prev) {
        const base = buildScreenPrompt(cap);
        let ask;
        if (cap.kind === 'choice') ask = 'CHỈ in ra đúng 1 chữ cái của lựa chọn đúng (A, B, C hoặc D). Không giải thích, không viết lại đề.';
        else if (cap.kind === 'truefalse') ask = `In ra đúng ${cap.tfRows || 4} dòng, mỗi dòng chỉ 1 ký tự: D (đúng) hoặc S (sai). Không thêm chữ nào khác.`;
        else if ((cap.blanks || 1) > 1) ask = `In ra đúng ${cap.blanks} dòng, mỗi dòng đúng 1 đáp án ngắn (số hoặc cụm từ), không giải thích.`;
        else ask = 'In ra đúng 1 dòng là đáp án ngắn (số hoặc cụm từ), không giải thích.';
        return `${base}\n\nCÂU TRẢ LỜI TRƯỚC KHÔNG ĐỌC ĐƯỢC: "${String((prev && prev.raw) || '').slice(0, 120)}"\n${ask}`;
    }

    /** Làm sạch 1 dòng đáp án tự luận: bỏ "Đáp án:", "S =", dấu nháy, dấu chấm cuối. */
    function cleanTextAnswer(s) {
        let a = String(s == null ? '' : s).replace(/\s+/g, ' ').trim();
        a = a.replace(/^[\s"'`*•\-\u2022]+/, '');
        for (let i = 0; i < 3; i++) {
            const before = a;
            a = a.replace(/^(vậy\s+|vay\s+)?(đáp án|dap an|answer|kết quả|ket qua|giá trị|gia tri|lời giải|loi giai)\s*(là|la)?\s*[:：\-]?\s*/i, '');
            a = a.replace(/^[A-Za-zÀ-ỹ]{1,12}\s*=\s*/, '');   // "S = ", "x = "
            a = a.replace(/^[\s"'`*•]+|[\s"'.。,;]+$/g, '');
            if (a === before) break;
        }
        if (/=/.test(a)) {
            const parts = a.split('=').map(x => x.trim()).filter(Boolean);
            if (parts.length && parts[parts.length - 1].length <= 40) a = parts[parts.length - 1];
        }
        return a.trim();
    }

    /** Tách đáp án tự luận: 1 ô -> 1 giá trị, nhiều ô -> nhiều dòng (hoặc "a; b"). */
    function screenTextAnswers(text, cap) {
        const n = Math.max(1, (cap && cap.blanks) || 1);
        let lines = String(text || '').split('\n').map(l => l.trim()).filter(Boolean);
        if (n > 1 && lines.length === 1 && /[;|]/.test(lines[0])) {
            lines = lines[0].split(/[;|]/).map(x => x.trim()).filter(Boolean);
        }
        const finish = (v) => {
            let x = cleanTextAnswer(v);
            if (cap && cap.digitOnly) {
                const d = x.replace(/[^0-9,.\-\/]/g, '');
                if (d) x = d;
            }
            return x;
        };
        lines = lines.map(finish).filter(Boolean);
        if (n === 1) {
            const picked = finish(pickTextAnswer(String(text || ''))) || (lines.length ? lines[lines.length - 1] : finish(text));
            return [picked];
        }
        const out = lines.slice(0, n);
        while (out.length < n) out.push('');
        return out;
    }

    function resolveScreenAnswer(raw, cap) {
        const text = String(raw == null ? '' : raw).trim();
        const opts = cap.options || [];
        if (cap.kind === 'choice') {
            // ① AI trả nguyên văn nội dung lựa chọn -> khớp duy nhất
            let idx = matchOptionIndexByText(text, opts.map(o => o.text));
            // ② chữ cái A..H (bản cũ: "Đáp án: C" bị đọc thành chữ "n" trong "án" -> luôn ra A)
            if (idx < 0) idx = pickChoiceLetterIndex(text, opts.length);
            if (idx < 0 || idx >= opts.length) idx = -1;
            return { kind: 'choice', answer: idx, raw: text, guessed: idx < 0 };
        }
        if (cap.kind === 'truefalse') {
            const rows = Math.max(2, cap.tfRows || 0);
            const r = parseTfSequence(text, rows);
            return {
                kind: 'truefalse', answer: r.values, raw: text,
                guessed: !r.values.length, partial: r.partial
            };
        }
        const answers = screenTextAnswers(text, cap);
        return { kind: 'text', answer: answers[0] || '', answers, raw: text, guessed: !answers.some(Boolean) };
    }

    function showScreenAnswer(cap, resolved, model) {
        let label;
        if (resolved.kind === 'text') {
            const arr = (Array.isArray(resolved.answers) && resolved.answers.length ? resolved.answers : [resolved.answer])
                .map(v => String(v == null ? '' : v));
            label = arr.length > 1
                ? arr.map((v, i) => `ô ${i + 1}: "${v}"`).join(' · ')
                : `"${arr[0] || ''}"`;
        }
        else if (resolved.kind === 'truefalse') label = (Array.isArray(resolved.answer) ? resolved.answer : []).map(v => String(v).toLowerCase() === 'true' ? 'Đ' : 'S').join(' ');
        else label = `${String.fromCharCode(65 + resolved.answer)}. ${compact((cap.options[resolved.answer] || {}).text || '', 70)}`;
        answerSection.style.display = 'block';
        downloadSection.style.display = 'none';
        answerInputContainer.innerHTML = `<div style="background:#ecfdf5;border:1px solid #a7f3d0;border-radius:9px;padding:8px 9px;font-size:12px;color:#047857;line-height:1.45;">
            <b>📸 Đọc từ màn hình</b> (${kindLabel(cap.kind)}${cap.options.length ? ' · ' + cap.options.length + ' lựa chọn' : ''})<br>
            <span style="color:#333;">🤖 ${esc(model)}: <b>${esc(label)}</b></span>
        </div>`;
        setStatus(`🤖 ${model}: ${label}`);
    }

    /** Nộp đáp án cho chế độ đọc màn hình. */
    async function submitScreenAnswer(cap, resolved, qid) {
        // (a) TRẮC NGHIỆM: màn hình không có idOption -> buộc bấm trên web
        if (resolved.kind === 'choice') {
            if (resolved.answer < 0) return { ok: false, via: 'none', clicked: 0, why: 'AI không đọc được đáp án' };
            if (sendMode() === 'api') log('INFO', 'SEND', 'OCR + trắc nghiệm: không có idOption → nộp bằng bấm trên màn hình');
            const opt = cap.options[resolved.answer];
            let el = opt && opt.el;
            if (!el || (el.isConnected === false)) {
                // web có thể vừa render lại (mất tham chiếu cũ) -> tìm lại theo đúng nội dung lựa chọn
                const again = screenOptions();
                const i2 = again.findIndex(o => normTight(o.text) === normTight(opt && opt.text));
                if (i2 >= 0) el = again[i2].el;
            }
            if (!el) return { ok: false, via: 'none', clicked: 0, why: 'không thấy lựa chọn tương ứng trên màn hình' };
            const cv = await clickChoiceVerified(el);
            await sleep(120);
            let clicked = 1;
            const sb = await clickSubmitWhenReady(1200);
            if (sb.clicked) clicked++;
            if (qid) uiSubmittedQid = qid;
            if (!cv.verified) log('WARN', 'SEND', 'Bấm lựa chọn nhưng không thấy web đổi trạng thái — nên kiểm tra tay câu này', { answer: resolved.answer });
            return { ok: true, via: 'bấm màn hình', clicked, why: '' };
        }
        // (b) ĐÚNG-SAI: ưu tiên request API nếu người dùng chọn.
        //     Câu ĐIỀN ĐÁP ÁN xử lý riêng bên dưới: mặc định gửi JSON y như web.
        if (resolved.kind === 'truefalse' && sendMode() === 'api') {
            try {
                const r = await sendAnswerSmart(resolved.kind, resolved.answer, qid);
                if (r && r.ok) { uiSubmittedQid = qid; return { ok: true, via: 'request API', clicked: 0, why: '' }; }
                log('WARN', 'SEND', 'Request API không nhận (OCR) → bấm trên màn hình');
            } catch (e) {
                log('WARN', 'SEND', 'Request API lỗi (OCR): ' + e.message + ' → bấm trên màn hình');
            }
        }
        if (resolved.kind === 'text') {
            const answers = (Array.isArray(resolved.answers) && resolved.answers.length ? resolved.answers : [resolved.answer])
                .map(v => String(v == null ? '' : v).trim());

            // ---- (1) GỬI JSON giống hệt web: dataOptionText [...] — không cần gõ vào ô ----
            if (ocrTextMode() === 'json') {
                setStatus('📡 Gửi câu trả lời ngắn bằng JSON (giống web)...');
                const rj = await sendTextAnswerViaJson(answers, qid);
                if (rj.ok) {
                    if (qid) uiSubmittedQid = qid;
                    const payload = rj.payload || {};
                    log('OK', 'SEND', `Nộp câu ngắn bằng JSON: ${(payload.dataOptionText || answers).map(v => '"' + v + '"').join(' + ')}`, {
                        payload, soONhap: answers.length, nextStepId: rj.nextStepId || null
                    });
                    return { ok: true, via: 'JSON dataOptionText', clicked: 0, why: '' };
                }
                log('WARN', 'SEND', `JSON không nhận (${rj.why || 'không rõ'}) → chuyển sang điền ô trên web`);
                setStatus('⌨️ JSON không nhận — điền ô trên web...');
            }

            let boxes = findAnswerInputs();
            if (!boxes.length) {
                const one = findAnswerInputBox();
                if (one) boxes = [one];
            }
            if (!boxes.length) {
                const mq = mathFieldCandidates();
                if (mq.length) {
                    let mqFilled = 0;
                    const n2 = Math.min(mq.length, answers.length);
                    for (let i = 0; i < n2; i++) {
                        if (!answers[i]) continue;
                        try {
                            mq[i].scrollIntoView({ block: 'center' });
                            clickOnPage(mq[i]);
                            const inner = mq[i].querySelector('textarea, input[type="text"], input:not([type])');
                            if (inner) {
                                if (fillAnswerInput(inner, answers[i])) mqFilled++;
                            } else {
                                const sel = window.getSelection();
                                const range = document.createRange();
                                range.selectNodeContents(mq[i]);
                                sel.removeAllRanges();
                                sel.addRange(range);
                                document.execCommand('insertText', false, answers[i]);
                                if (String(mq[i].textContent || '').indexOf(answers[i]) >= 0) mqFilled++;
                            }
                            ['input', 'change', 'keyup', 'blur'].forEach(t => mq[i].dispatchEvent(new Event(t, { bubbles: true })));
                        } catch (e) { /* ignore */ }
                        await sleep(120);
                    }
                    await sleep(160);
                    let mqClicked = 0;
                    const mqSb = await clickSubmitWhenReady(1500);
                    if (mqSb.clicked) mqClicked++;
                    if (qid) uiSubmittedQid = qid;
                    log('OK', 'SEND', `Đã điền ${mqFilled}/${n2} ô MathQuill: ${answers.slice(0, n2).map(v => '"' + v + '"').join(', ')}`, { bamNut: mqClicked });
                    return { ok: mqFilled > 0, via: 'bấm màn hình', clicked: mqClicked, why: mqFilled ? '' : 'không ghi được vào ô MathQuill' };
                }
            }
            if (!boxes.length) {
                log('WARN', 'SEND', 'Không thấy ô nhập đáp án trên màn hình — danh sách ô ứng viên bên dưới', {
                    ungVien: answerInputCandidates(null, true).slice(0, 6)
                });
                return { ok: false, via: 'none', clicked: 0, why: 'không thấy ô nhập đáp án trên màn hình' };
            }
            const n = Math.min(boxes.length, answers.length);
            let filled = 0;
            for (let i = 0; i < n; i++) {
                if (!answers[i]) continue;
                if (fillAnswerInput(boxes[i], answers[i])) filled++;
                await sleep(80);
            }
            try { boxes[Math.max(0, n - 1)].blur(); } catch (e) { /* ignore */ }
            await sleep(180);
            let clicked = 0;
            const sb2 = await clickSubmitWhenReady(1500);
            if (sb2.clicked) clicked++;
            else log('WARN', 'SEND', 'Nút nộp đang khoá (' + sb2.why + ') — thử Enter trong ô đáp án');
            if (!clicked) {
                try {
                    const el = boxes[0];
                    el.focus({ preventScroll: true });
                    ['keydown', 'keypress', 'keyup'].forEach(t => {
                        el.dispatchEvent(new KeyboardEvent(t, { key: 'Enter', code: 'Enter', keyCode: 13, which: 13, bubbles: true, cancelable: true }));
                    });
                } catch (e) { /* ignore */ }
            }
            if (qid) uiSubmittedQid = qid;
            log('OK', 'SEND', `Đã điền ${filled}/${n} ô đáp án: ${answers.slice(0, n).map(v => '"' + v + '"').join(', ')}`, {
                soONhap: boxes.length, daDien: filled, bamNut: clicked
            });
            return { ok: filled > 0, via: 'bấm màn hình', clicked, why: filled ? '' : 'không ghi được chữ vào ô đáp án' };
        }
        const rows = tfRows();
        if (!rows.length) return { ok: false, via: 'none', clicked: 0, why: 'không thấy hàng nút Đúng/Sai' };
        const arr = Array.isArray(resolved.answer) ? resolved.answer : [];
        if (arr.length < rows.length) {
            return { ok: false, via: 'none', clicked: 0, why: `thiếu ý Đúng/Sai (${arr.length}/${rows.length})` };
        }
        const n = rows.length;
        let clicked = 0, verified = 0;
        for (let i = 0; i < n; i++) {
            const btn = String(arr[i]).toLowerCase() === 'true' ? rows[i].yes : rows[i].no;
            if (!btn) continue;
            const cv = await clickChoiceVerified(btn.el);
            clicked++;
            if (cv.verified) verified++;
            await sleep(110);
        }
        if (verified < clicked) {
            // thử lại đúng những hàng chưa đổi trạng thái
            for (let i = 0; i < n; i++) {
                const btn = String(arr[i]).toLowerCase() === 'true' ? rows[i].yes : rows[i].no;
                if (!btn) continue;
                const st = choiceState(btn.el);
                try { pointerSequence(btn.el); keyboardActivate(btn.el); } catch (e) { /* ignore */ }
                await sleep(130);
                if (choiceState(btn.el) !== st) verified++;
            }
        }
        if (clicked) log(verified >= clicked ? 'OK' : 'WARN', 'SEND', `Đúng/Sai: bấm ${clicked} nút — web xác nhận ${verified}/${clicked}`);
        if (qid) uiSubmittedQid = qid;
        return { ok: clicked > 0, via: 'bấm màn hình', clicked, why: clicked ? '' : 'không bấm được nút Đúng/Sai' };
    }

    async function runPipelineOCR(reason) {
        if (cycleRunning) return false;
        if (!getIdsFromUrl()) {
            setStatus('⏸ Vui lòng mở một câu hỏi cụ thể.');
            return false;
        }
        const qid = currentQuestionId;
        cycleRunning = true;
        cycleStartedAt = Date.now();
        const token = ++pipelineToken;
        const aborted = () => token !== pipelineToken;
        const tAll = performance.now();

        try {
            return await withTimeout((async () => {
                setStatus(`📸 [${reason || 'auto'}] Đang đọc màn hình câu ${String(qid).slice(0, 8)}...`);
                ocrTotal++;
                let cap;
                try {
                    cap = captureScreenQuestion();
                } catch (e) {
                    throw new Error('Lỗi khi đọc màn hình: ' + (e && e.message ? e.message : e));
                }
                if (aborted()) return false;
                if (!cap.stem || cap.stem.length < 10) throw new Error(`Không đọc được chữ trên màn hình (khối ${cap.root}) — cuộn lên đầu đề rồi thử lại`);
                log('INFO', 'OCR', `Đọc màn hình ${cap.ms}ms → ${kindLabel(cap.kind)} | ${cap.stem.length} ký tự`
                    + (cap.options.length ? ' | ' + cap.options.length + ' lựa chọn' : '')
                    + (cap.blanks ? ' | ' + cap.blanks + ' ô nhập' : '')
                    + (cap.digitOnly ? ' | chỉ chữ số' : ''), {
                    khoi: cap.root,
                    de: cap.stem.slice(0, 700),
                    luaChon: cap.options.map(o => o.text.slice(0, 120)),
                    oNhap: cap.blanksInfo,
                    tfRows: cap.tfRows
                });

                const cacheKey = 'ocr:' + hashStr(cap.stem + '|' + cap.options.map(o => o.text).join('|'));
                const cached = ocrCache.get(cacheKey);
                let resolved, usedModel = 'cache', aiMs = 0;
                if (cached && Date.now() - cached.at < A_CACHE_TTL) {
                    resolved = cached.answer;
                    log('INFO', 'OCR', 'Màn hình này đã giải trước đó → dùng lại đáp án, không gọi AI');
                } else {
                    const r = await askGemini(buildScreenPrompt(cap), cap.kind);
                    if (aborted()) return false;
                    aiMs = r.ms;
                    usedModel = r.model;
                    resolved = resolveScreenAnswer(r.text, cap);

                    // Chưa chắc chắn -> hỏi lại AI 1 lần với yêu cầu chặt hơn (chỉ khi còn thời gian)
                    if ((resolved.guessed || resolved.partial) && (performance.now() - tAll) < 8000) {
                        log('WARN', 'OCR', 'AI trả lời chưa rõ → hỏi lại 1 lần, đòi đúng định dạng', { raw: String(r.text || '').slice(0, 200) });
                        try {
                            const r2 = await askGemini(buildStrictPrompt(cap, resolved), cap.kind);
                            if (aborted()) return false;
                            const res2 = resolveScreenAnswer(r2.text, cap);
                            aiMs += r2.ms;
                            if (!res2.guessed && !res2.partial) usedModel = r2.model;
                            resolved = res2;
                        } catch (e2) {
                            log('WARN', 'OCR', 'Hỏi lại không được: ' + e2.message);
                        }
                    }
                    // Không chắc thì KHÔNG nộp: thà chậm 1 nhịp còn hơn nộp sai đáp án.
                    if (resolved.guessed || resolved.partial) {
                        throw new Error(resolved.partial
                            ? 'AI trả thiếu ý Đúng/Sai — không nộp để tránh sai (sẽ thử lại với model khác)'
                            : 'AI không trả về đáp án rõ ràng — không nộp để tránh sai (sẽ thử lại với model khác)');
                    }
                    cacheSet(ocrCache, cacheKey, { answer: resolved, at: Date.now() });
                }
                showScreenAnswer(cap, resolved, usedModel);

                const sigBefore = cap.sig;
                const sendRes = await submitScreenAnswer(cap, resolved, qid);
                if (aborted()) return false;

                if (!sendRes.ok) {
                    log('WARN', 'SEND', `Không nộp được ở chế độ OCR: ${sendRes.why}`);
                    throw new Error('Không nộp được đáp án: ' + sendRes.why);
                }
                log('OK', 'SEND', `Đã nộp ở chế độ OCR bằng ${sendRes.via} (${kindLabel(resolved.kind)})`, { answer: resolved.answer, clicked: sendRes.clicked });

                answeredQids.add(qid);
                ocrAnswered.add(qid);
                pollInfo.set(qid, { at: Date.now(), result: true });
                failCount[qid] = 0;
                ocrOk++;

                setStatus('📸 Đã nộp — chờ web ghi nhận...');
                // Gửi bằng JSON thì màn hình không đổi gì -> không cần chờ lâu như khi bấm tay
                const viaJson = sendRes.via === 'JSON dataOptionText';
                const waitMs = viaJson
                    ? Math.min(1200, getClickWait())
                    : (resolved.kind === 'text' ? getClickWait() * 3 : getClickWait() * 2);
                const moved = await waitForQuestionChange(sigBefore, waitMs);
                if (aborted()) return false;
                if (moved) {
                    const totalMs = Math.round(performance.now() - tAll);
                    setStatus('➡️ Web đã sang câu mới (không reload).');
                    log('OK', 'PIPE', `[OCR] Xong câu ${String(qid).slice(0, 8)} — tổng ${totalMs}ms (đọc ${cap.ms}ms + AI ${aiMs}ms)`, {
                        model: usedModel, answer: resolved.answer, totalMs, chuyenCau: 'web tự sang'
                    });
                    return true;
                }

                if (getDelay()) { await sleep(getDelay()); if (aborted()) return false; }
                setStatus('➡️ Bấm nút chuyển câu trên màn hình...');
                if (await clickNextQuestionButton(resolved.kind === 'truefalse' ? 9000 : 12000)) {
                    const totalMs = Math.round(performance.now() - tAll);
                    log('OK', 'PIPE', `[OCR] Xong câu ${String(qid).slice(0, 8)} — tổng ${totalMs}ms`, {
                        model: usedModel, answer: resolved.answer, totalMs, chuyenCau: 'bấm nút'
                    });
                    return true;
                }
                if (pendingNext && pendingNext.qid === qid && pendingNext.nextStepId) {
                    if (spaGotoStep(pendingNext.nextStepId) && await waitForQuestionChange(sigBefore, 3000)) return true;
                }
                throw new Error('Đã nộp nhưng web không chuyển câu (xem Logs)');
            })(), PIPELINE_TIMEOUT, 'pipeline-ocr');

        } catch (e) {
            failCount[qid] = (failCount[qid] || 0) + 1;
            const cool = Math.min(5 * failCount[qid], 60);
            cooldownUntil = Date.now() + cool * 1000;
            setStatus(`❌ ${e.message}`);
            setStatusSub(`Lỗi lần ${failCount[qid]} — nghỉ ${cool}s`);
            log('ERR', 'OCR', `Lỗi đọc màn hình câu ${String(qid).slice(0, 8)}: ${e.message}`, { failCount: failCount[qid], cooldownSec: cool });
            if (failCount[qid] >= 3) {
                log('ERR', 'OCR', `Câu ${String(qid).slice(0, 8)} hỏng ${failCount[qid]} lần — tool KHÔNG tự bịa đáp án. Chọn tay trên web rồi bấm câu tiếp theo.`, null);
                setStatus('⚠️ Câu này tool không đọc chắc được — chọn tay 1 lần nhé');
            }
            return false;
        } finally {
            cycleRunning = false;
            cycleStartedAt = 0;
            if (token === pipelineToken) btnImport.disabled = false;
        }
    }

    // ==========================================
    // 9c. KIỂM TRA HỆ THỐNG — chỉ ra chỗ hỏng + cách sửa
    // ==========================================
    let DIAG_LAST = null;
    const DIAG_ICON = { ok: '✔', warn: '!', err: '✕' };

    function diagAdd(rows, level, name, value, fix) {
        rows.push({ level, name, value: String(value == null ? '' : value), fix: fix ? String(fix) : '' });
    }

    function diagCount(rows) {
        return rows.reduce((a, r) => { a[r.level] = (a[r.level] || 0) + 1; a.total++; return a; }, { ok: 0, warn: 0, err: 0, total: 0 });
    }

    function diagReportText(rows) {
        const c = diagCount(rows);
        const body = rows.map(r => `[${DIAG_ICON[r.level] || '?'}] ${r.name}: ${r.value}${r.fix ? '  → ' + r.fix : ''}`).join('\n');
        return `ONLUYEN AI TOOL V13.0 — KIỂM TRA HỆ THỐNG\n${new Date().toLocaleString('vi-VN')}\n\n${body}\n\nKẾT LUẬN: ${c.ok} OK · ${c.warn} cảnh báo · ${c.err} lỗi\nURL: ${location.href}`;
    }

    function diagRender(rows) {
        const c = diagCount(rows);
        const box = document.getElementById('diag-out');
        const sum = document.getElementById('diag-sum');
        const chip = document.getElementById('chip-health');
        const text = `${c.ok} OK · ${c.warn} cảnh báo · ${c.err} lỗi`;
        if (sum) sum.textContent = text;
        if (chip) {
            chip.textContent = c.err ? `🩺 ${c.err} lỗi` : (c.warn ? `🩺 ${c.warn} cảnh báo` : '🩺 OK');
            chip.className = 'zchip ' + (c.err ? 'h-err' : (c.warn ? 'h-warn' : 'h-ok'));
        }
        if (box) {
            box.style.display = 'block';
            const html = rows.map(r => '<div class="zdg ' + r.level + '"><span class="d"></span><div style="flex:1;min-width:0">'
                + '<span class="n">' + esc(r.name) + '</span> <span class="v">' + esc(r.value) + '</span>'
                + (r.fix ? '<div class="f">→ ' + esc(r.fix) + '</div>' : '')
                + '</div></div>').join('');
            if (box.dataset.sig !== String(rows.length) + '|' + text) {
                box.innerHTML = html;
                box.dataset.sig = String(rows.length) + '|' + text;
            }
        }
        return c;
    }

    /** Tự kiểm tra bộ đọc đáp án bằng mẫu cố định (không cần mạng, không đụng web). */
    function selfTestAnswerParsing(rows) {
        const optTexts = ['Hà Nội', 'Hải Phòng', 'Đà Nẵng', 'Cần Thơ'];
        const choiceCases = [
            ['chữ cái sau dấu hai chấm', 'Đáp án: C', 2],
            ['chữ cái mở đầu dòng', 'B. Hải Phòng', 1],
            ['chữ cái đứng riêng', 'Kết quả đúng là D', 3],
            ['chỉ có 1 chữ cái', 'A', 0],
            ['nguyên văn nội dung', 'Đà Nẵng', 2],
            ['có giải thích phía trước', 'Giải thích: vì 5 > 3 nên chọn B', 1],
            ['D. Cần Thơ (có nội dung)', 'D. Cần Thơ', 3],
            ['số thứ tự lựa chọn', '3', 2]
        ];
        let pass = 0;
        const fails = [];
        choiceCases.forEach(([name, raw, want]) => {
            const byLetter = pickChoiceLetterIndex(raw, 4);
            const byText = matchOptionIndexByText(raw, optTexts);
            if (byLetter === want || byText === want) pass++;
            else fails.push(`${name} ("${raw}")`);
        });
        const tfCases = [
            ['mỗi dòng 1 ý', 'a. Đúng\nb. Sai\nc. Đúng', [true, false, true]],
            ['dãy DSDS', 'DSDS', [true, false, true, false]],
            ['dãy T/F', 'T\nF\nT\nF', [true, false, true, false]],
            ['nhóm Đúng/Sai', 'Đúng: a, c\nSai: b, d', [true, false, true, false]],
            ['từ đầy đủ', 'true\nfalse\ntrue', [true, false, true]]
        ];
        tfCases.forEach(([name, raw, want]) => {
            const r = parseTfSequence(raw, want.length);
            if (!r.partial && r.values.join(',') === want.join(',')) pass++;
            else fails.push('Đ/S ' + name);
        });
        // Thiếu ý phải BÁO THIẾU, không được tự điền cho đủ
        const shortTf = parseTfSequence('Đúng\nSai', 4);
        if (shortTf.partial) pass++;
        else fails.push('Đ/S thiếu ý nhưng không báo thiếu');

        const total = choiceCases.length + tfCases.length + 1;
        if (!fails.length) diagAdd(rows, 'ok', 'Bộ đọc đáp án (tự kiểm tra)', pass + '/' + total + ' mẫu đọc đúng');
        else diagAdd(rows, 'err', 'Bộ đọc đáp án (tự kiểm tra)', (total - pass) + '/' + total + ' mẫu SAI', fails.join(' · '));
    }

    /**
     * Kiểm tra toàn bộ: đường dẫn, token, problemId, key/model, thời gian, đọc màn hình,
     * dạng câu, ô nhập, nút nộp, payload (đủ 9 khóa + so với payload thật của web), hook, trạng thái.
     */
    async function runDiagnostics(quiet) {
        const rows = [];
        const ids = parseIdsFromPath();
        const qid = ids ? ids.qid : '';

        // 1) Đường dẫn câu hỏi
        if (qid) diagAdd(rows, 'ok', 'Đường dẫn câu hỏi', 'step ' + String(qid).slice(0, 12) + ' · practice ' + String(ids.pid).slice(0, 10));
        else diagAdd(rows, 'err', 'Đường dẫn câu hỏi', 'URL chưa đúng dạng /practices/step/...', 'Mở một câu hỏi cụ thể rồi chạy lại.');

        // 2) Token
        const token = findBearerToken();
        if (token) diagAdd(rows, 'ok', 'Token đăng nhập', 'đã tìm thấy (…' + token.slice(-8) + ')');
        else diagAdd(rows, 'err', 'Token đăng nhập', 'không thấy JWT trong localStorage', 'F5 trang khi vẫn đang đăng nhập, rồi chạy lại.');

        // 3) problemId
        const pid = qid ? resolveProblemId(qid) : '';
        if (pid) diagAdd(rows, 'ok', 'problemId', String(pid).slice(0, 16));
        else diagAdd(rows, 'warn', 'problemId', 'chưa xác định', 'Bấm tay 1 câu để tool học payload thật; khi gửi JSON tool sẽ tự đọc detail 1 lần.');

        // 4) Gemini key
        const key = (cfgKey && cfgKey.value ? cfgKey.value : '').trim();
        if (key) diagAdd(rows, 'ok', 'Gemini API Key', 'đã nhập (' + key.length + ' ký tự)');
        else diagAdd(rows, 'err', 'Gemini API Key', 'đang trống', 'Tab 🤖 Model → dán key vào ô đầu tiên.');

        // 5) Model
        const on = modelEnabled();
        if (on.length) diagAdd(rows, 'ok', 'Danh sách model', on.length + ' model bật · thử đầu: ' + on[0]);
        else diagAdd(rows, 'err', 'Danh sách model', 'danh sách rỗng', 'Tab 🤖 Model → import list .txt hoặc bấm "↺ Mặc định".');

        // 6) Thời gian
        const ai = getAiTimeout(), budget = getAiBudget();
        if (ai && budget && ai <= budget) diagAdd(rows, 'ok', 'Thời gian chờ AI', ai / 1000 + 's/model · tổng ' + budget / 1000 + 's · song song ' + getParallel());
        else diagAdd(rows, 'warn', 'Thời gian chờ AI', ai / 1000 + 's/model · tổng ' + budget / 1000 + 's', 'Chờ 1 model phải ≤ tổng chờ AI (tab ⚙ Cấu hình).');

        // 7) Đọc màn hình
        let cap = null;
        try { cap = captureScreenQuestion(); } catch (e) { diagAdd(rows, 'err', 'Đọc màn hình', 'lỗi: ' + (e && e.message ? e.message : e)); }
        if (cap) {
            if (cap.stem && cap.stem.length >= 25) diagAdd(rows, 'ok', 'Đọc chữ đề bài', cap.stem.length + ' ký tự · khối ' + cap.root);
            else diagAdd(rows, 'warn', 'Đọc chữ đề bài', (cap.stem || '').length + ' ký tự', 'Cuộn lên đầu câu hỏi rồi chạy lại.');
            diagAdd(rows, 'ok', 'Dạng câu đọc được', kindLabel(cap.kind)
                + (cap.blanks ? ' · ' + cap.blanks + ' ô nhập' : '')
                + (cap.tfRows ? ' · ' + cap.tfRows + ' ý Đúng/Sai' : '')
                + (cap.options.length ? ' · ' + cap.options.length + ' lựa chọn' : ''));
            if (cap.kind === 'text') {
                if (cap.blanks >= 1) diagAdd(rows, 'ok', 'Ô nhập đáp án', cap.blanks + ' ô');
                else diagAdd(rows, 'err', 'Ô nhập đáp án', 'không thấy ô nào', 'Bấm "📸 Soi màn hình" xem tool thấy gì; kiểm tra câu này có đúng là điền đáp án.');
            }
            if (cap.kind === 'choice' && cap.options.length < 2) diagAdd(rows, 'err', 'Lựa chọn trắc nghiệm', 'chỉ thấy ' + cap.options.length, 'Cuộn cho cả 4 lựa chọn hiện ra rồi chạy lại.');
            if (cap.kind === 'truefalse') {
                const r = tfRowCount();
                if (r >= 2) diagAdd(rows, 'ok', 'Nút Đúng/Sai', r + ' hàng');
                else diagAdd(rows, 'err', 'Nút Đúng/Sai', 'không ghép được hàng', 'Bấm "📸 Soi màn hình" xem tool có thấy nút Đúng/Sai.');
            }
        }

        // 8) Payload
        const probeKind = cap ? cap.kind : 'choice';
        const probeAns = probeKind === 'text' ? ['1'] : (probeKind === 'truefalse' ? [true, false, true, false] : 0);
        let payload = null, payloadErr = '';
        try { payload = buildSendPayload(probeKind, probeAns, qid); } catch (e) { payloadErr = e.message; }
        if (payload) {
            const need = ['stepId', 'problemId', 'dataOptionId', 'dataOptionText', 'isSkip', 'lang', 'studentDoRight', 'testId', 'textAnswer'];
            const miss = need.filter(k => !(k in payload));
            const extra = Object.keys(payload).filter(k => need.indexOf(k) === -1);
            if (!miss.length && !extra.length) diagAdd(rows, 'ok', 'Payload JSON', 'đủ 9 khóa như web · ' + kindLabel(probeKind));
            else diagAdd(rows, 'err', 'Payload JSON', 'thiếu [' + (miss.join(',') || '—') + '] · thừa [' + (extra.join(',') || '—') + ']', 'Báo dev phần buildSendPayload.');
            if (realSamples.length) {
                const real = (realSamples[realSamples.length - 1] || {}).body || {};
                const rk = Object.keys(real), tk = Object.keys(payload);
                const onlyReal = rk.filter(k => tk.indexOf(k) === -1);
                const onlyTool = tk.filter(k => rk.indexOf(k) === -1);
                if (!onlyReal.length && !onlyTool.length) diagAdd(rows, 'ok', 'So với payload thật của web', 'khớp 100% (' + rk.length + ' khóa)');
                else diagAdd(rows, 'warn', 'So với payload thật của web', 'web có [' + (onlyReal.join(',') || '—') + '] · tool có [' + (onlyTool.join(',') || '—') + ']', 'Nộp tay 1 câu trên web rồi chạy lại để tool so đúng mẫu mới nhất.');
            } else {
                diagAdd(rows, 'warn', 'Payload thật của web', 'chưa bắt được mẫu nào', 'Nộp tay 1 câu trên web để tool học format thật.');
            }
        } else {
            diagAdd(rows, 'err', 'Payload JSON', 'không dựng được: ' + payloadErr);
        }
        diagAdd(rows, 'ok', 'Câu trả lời ngắn (chụp màn hình)', ocrTextMode() === 'json'
            ? 'gửi JSON dataOptionText (giống web)'
            : 'điền ô trên web rồi bấm TRẢ LỜI');
        selfTestAnswerParsing(rows);

        // 9) Nút
        const sub = findSubmitButton();
        const adv = pickAdvanceButton(0);
        if (sub) {
            const st = buttonState(sub);
            if (st.disabled) diagAdd(rows, 'warn', 'Nút nộp', 'đang khoá: ' + st.why, 'Điền đáp án trước, hoặc dùng chế độ gửi JSON.');
            else diagAdd(rows, 'ok', 'Nút nộp', '"' + txt(sub).slice(0, 22) + '" bấm được');
        } else {
            diagAdd(rows, 'warn', 'Nút nộp', 'không thấy trên màn hình', 'Câu này có thể không có nút nộp — dùng JSON.');
        }
        if (adv) {
            const st2 = adv.st || {};
            diagAdd(rows, st2.disabled ? 'warn' : 'ok', 'Nút chuyển câu', adv.label + (st2.disabled ? ' (khoá: ' + st2.why + ')' : ' · bấm được'));
        } else {
            diagAdd(rows, 'warn', 'Nút chuyển câu', 'không thấy BỎ QUA / CÂU TIẾP THEO', 'Đợi web render xong rồi chạy lại.');
        }

        // 10) Hook + chế độ
        diagAdd(rows, window.__olFetchHook ? 'ok' : 'warn', 'Hook bắt payload web', window.__olFetchHook ? 'đang bật' : 'chưa bật', window.__olFetchHook ? '' : 'F5 lại trang.');
        diagAdd(rows, 'ok', 'Chế độ đang dùng', (sourceMode() === 'ocr' ? '📸 Chụp màn hình' : '📥 API JSON')
            + ' · nộp: ' + (sendMode() === 'api' ? 'REQUEST API' : 'bấm màn hình')
            + ' · chuyển câu: ' + advanceModeLabel());

        // 11) Trạng thái vòng chạy
        const coolLeft = cooldownUntil > Date.now() ? Math.ceil((cooldownUntil - Date.now()) / 1000) : 0;
        diagAdd(rows, (cycleRunning || coolLeft) ? 'warn' : 'ok', 'Trạng thái pipeline',
            (cycleRunning ? 'đang chạy 1 vòng' : 'rảnh') + (coolLeft ? ' · nghỉ còn ' + coolLeft + 's' : ''));

        DIAG_LAST = rows;
        const c = diagRender(rows);
        log(c.err ? 'WARN' : 'OK', 'DIAG', `KẾT LUẬN: ${c.ok} OK · ${c.warn} cảnh báo · ${c.err} lỗi`, {
            chiTiet: rows.filter(r => r.level !== 'ok').map(r => r.name + ': ' + r.value + (r.fix ? ' → ' + r.fix : ''))
        });
        if (!quiet) {
            setStatus(`🩺 ${c.ok} OK · ${c.warn} cảnh báo · ${c.err} lỗi`);
            setStatusSub(c.err ? 'Mở tab 🧰 Tool xem chỗ hỏng + cách sửa' : (c.warn ? 'Có cảnh báo — xem tab 🧰 Tool' : 'Hệ thống ổn'));
            setTab('tool');
        }
        return { rows, counts: c, report: diagReportText(rows) };
    }

    // ==========================================
    // 10. PIPELINE
    // ==========================================
    function unlockIfStale() {
        if (cycleRunning && cycleStartedAt && Date.now() - cycleStartedAt > STALE_LOCK_MS) {
            log('WARN', 'LOCK', `Pipeline chạy >${Math.round(STALE_LOCK_MS / 1000)}s → tự mở khoá để không treo`);
            cycleRunning = false;
            pipelineToken++;
        }
        if (scanBusy && scanStartedAt && Date.now() - scanStartedAt > 30000) {
            log('WARN', 'LOCK', 'Watchdog kẹt >30s → tự mở khoá');
            scanBusy = false;
        }
    }

    async function runPipeline(reason) {
        if (cycleRunning) return false;
        if (!getIdsFromUrl()) {
            setStatus('⏸ Vui lòng mở một câu hỏi cụ thể.');
            return false;
        }

        // CHẾ ĐỘ 2: đọc chữ ngay trên màn hình, không cần API onluyen
        if (sourceMode() === 'ocr') return runPipelineOCR(reason);

        const qid = currentQuestionId;
        cycleRunning = true;
        cycleStartedAt = Date.now();
        const token = ++pipelineToken;
        const aborted = () => token !== pipelineToken;
        const tAll = performance.now();

        try {
            return await withTimeout((async () => {
                setStatus(`⏳ [${reason || 'auto'}] Đang import câu ${String(qid).slice(0, 8)}...`);

                const tFetch = performance.now();
                currentQuestionData = await fetchQuestion(qid);
                if (aborted()) return false;
                const fetchMs = Math.round(performance.now() - tFetch);

                const kind = detectKind(currentQuestionData);
                renderAnswerInput(currentQuestionData, kind);
                downloadSection.style.display = 'block';
                answerSection.style.display = 'block';

                const idx = currentQuestionData.dataStandard.index;
                setStatus(`✅ Import câu ${idx !== undefined ? idx : ''} — ${kindLabel(kind)}`);
                setStatusSub(`tải ${fetchMs}ms`);

                // Dùng lại đáp án cũ nếu quay lại câu này (không gọi AI lần nữa)
                const cachedAns = aCache.get(qid);
                let aiAnswer, usedModel = 'cache', aiMs = 0;
                let kindUse = kind;
                if (cachedAns && cachedAns.kind === kind && Date.now() - cachedAns.at < A_CACHE_TTL && !(failCount[qid] > 0)) {
                    aiAnswer = cachedAns.answer;
                    log('INFO', 'PIPE', `Dùng lại đáp án đã giải cho câu ${String(qid).slice(0, 8)}`);
                } else {
                    const prompt = buildPrompt(currentQuestionData, kind);
                    const r = await askGemini(prompt, kind);
                    if (aborted()) return false;
                    aiMs = r.ms;
                    usedModel = r.model;
                    let resolved;
                    try {
                        resolved = resolveAnswer(r.text, kind, currentQuestionData);
                    } catch (eParse) {
                        // AI trả lời kiểu không đọc được -> hỏi lại 1 lần, đừng bỏ trắng cả câu
                        log('WARN', 'AI', 'Đọc đáp án lỗi (' + eParse.message + ') → hỏi lại 1 lần');
                        const r2 = await askGemini(prompt + '\n\nTRẢ LỜI LẠI: chỉ đúng 1 dòng đáp án, đúng định dạng đã yêu cầu, không giải thích.', kind);
                        if (aborted()) return false;
                        aiMs += r2.ms;
                        usedModel = r2.model;
                        resolved = resolveAnswer(r2.text, kind, currentQuestionData);
                    }
                    kindUse = resolved.kind;
                    aiAnswer = resolved.answer;
                    cacheSet(aCache, qid, { kind: kindUse, answer: aiAnswer, at: Date.now() });
                }

                const sigBeforeSubmit = pageSignature();

                // ===== 1) NỘP BẰNG CÁCH BẤM TRÊN MÀN HÌNH (không gửi API, không reload) =====
                // Panel chỉ hiển thị đáp án để bạn nhìn, còn thao tác thật là bấm trên web.
                if (kindUse === 'text') {
                    const input = document.getElementById('input-text-answer');
                    if (input) input.value = aiAnswer;
                    setStatus(`🤖 ${usedModel}: "${aiAnswer}" — điền vào ô đáp án trên web...`);
                } else if (kindUse === 'truefalse') {
                    getOptions(currentQuestionData).forEach((opt, i) => {
                        const sel = document.getElementById(`select-tf-${opt.idOption}`);
                        if (sel) sel.value = aiAnswer[i];
                    });
                    const tfText = (Array.isArray(aiAnswer) ? aiAnswer : []).map(v => String(v).toLowerCase() === 'true' ? 'Đ' : 'S').join('');
                    setStatus(`🤖 ${usedModel}: ${tfText} — bấm nút Đúng/Sai trên web...`);
                    log('INFO', 'UI', `Câu Đúng/Sai ${aiAnswer.length} ý — web hiện ${tfRowCount()} hàng nút Đúng/Sai`, { answer: aiAnswer, rows: tfRowCount() });
                } else {
                    const sel = document.getElementById('select-option-answer');
                    if (sel) sel.value = String(aiAnswer);
                    setStatus(`🤖 ${usedModel}: ID ${aiAnswer} — bấm lựa chọn trên web...`);
                }

                // Cách nộp do người dùng chọn: "bấm màn hình" (tool tự quét & bấm) hoặc "request API"
                let uiRes = { ok: false, clicked: 0, why: '' };
                if (sendMode() === 'api') {
                    try {
                        const r = await sendAnswerSmart(kindUse, aiAnswer, qid);
                        if (r && r.ok) {
                            uiSubmittedQid = qid;
                            uiRes = { ok: true, clicked: 0, why: '', via: 'api' };
                            log('OK', 'SEND', `Nộp bằng REQUEST API (${kindLabel(kindUse)}) — không cần bấm nút web`);
                            setStatus('📡 Đã gửi đáp án bằng request API...');
                        } else {
                            log('WARN', 'SEND', 'Request API không nhận đáp án → bấm trên màn hình');
                        }
                    } catch (e) {
                        log('WARN', 'SEND', 'Request API lỗi (' + e.message + ') → bấm trên màn hình');
                    }
                    if (!uiRes.ok) {
                        if (aborted()) return false;
                        uiRes = await applyAnswerOnPage(kindUse, aiAnswer);
                    }
                } else {
                    uiRes = await applyAnswerOnPage(kindUse, aiAnswer);
                    if (uiRes.ok) {
                        log('OK', 'UI', `Nộp bằng BẤM TRÊN MÀN HÌNH (${kindLabel(kindUse)}) — không gửi API`);
                        setStatus('🖱 Đã bấm đáp án trên màn hình, chờ web ghi nhận...');
                    } else {
                        log('WARN', 'UI', `Không bấm được trên màn hình (${uiRes.why}) — thử REQUEST API dự phòng`);
                        setStatus('⚠️ Không bấm được trên màn hình — thử API dự phòng...');
                        try {
                            const r = await sendAnswerSmart(kindUse, aiAnswer, qid);
                            if (r && r.ok) { uiSubmittedQid = qid; uiRes = { ok: true, clicked: 0, why: '', via: 'api-fallback' }; }
                        } catch (e) { /* ignore */ }
                    }
                }
                if (aborted()) return false;

                if (kindUse === 'choice') {
                    const opt = getOptions(currentQuestionData).find(o => Number(o.idOption) === Number(aiAnswer));
                    lastSubmitted = { qid, kind: kindUse, answer: aiAnswer, text: opt ? optionContent(opt) : '' };
                } else if (kindUse === 'text') {
                    lastSubmitted = { qid, kind: kindUse, answer: aiAnswer, text: aiAnswer };
                } else {
                    lastSubmitted = { qid, kind: kindUse, answer: aiAnswer, text: '' };
                }

                failCount[qid] = 0;

                const totalMs = Math.round(performance.now() - tAll);
                setStatusSub(`tổng ${totalMs}ms (tải ${fetchMs}ms + AI ${aiMs}ms)`);
                log('OK', 'PIPE', `Xong câu ${String(qid).slice(0, 8)} — tổng ${totalMs}ms`, {
                    kind: kindUse, answer: aiAnswer, model: usedModel, fetchMs, aiMs, totalMs, via: uiRes.ok ? 'click' : 'api-fallback'
                });

                // ===== 2) Chờ web TỰ sang câu (web tự nộp khi ta bấm đáp án) =====
                if (uiRes.ok && uiRes.clicked) {
                    const moved = await waitForQuestionChange(sigBeforeSubmit, kindUse === 'text' ? 8000 : 6000);
                    if (aborted()) return false;
                    if (moved) {
                        answeredQids.add(qid);
                        pollInfo.set(qid, { at: Date.now(), result: true });
                        setStatus('➡️ Web đã sang câu mới (không reload).');
                        log('OK', 'NEXT', `Web tự sang câu mới (${moved}) sau khi bấm đáp án — KHÔNG reload trang`);
                        return true;
                    }
                    log('WARN', 'NEXT', 'Web chưa tự sang câu — bấm nút chuyển câu trên web');
                }

                if (getDelay()) { await sleep(getDelay()); if (aborted()) return false; }

                // ===== 3) Bấm CÂU TIẾP THEO / TRẢ LỜI trên web =====
                setStatus('➡️ Bấm nút chuyển câu trên web...');
                if (await clickNextQuestionButton(kindUse === 'truefalse' ? 9000 : 12000)) {
                    answeredQids.add(qid);
                    pollInfo.set(qid, { at: Date.now(), result: true });
                    return true;
                }

                // ===== 4) Nút web không nhả: hỏi server, CHỈ khi server chưa nhận mới gửi API dự phòng =====
                let recorded = null;
                try {
                    const v = await verifyRecordedOnServer(qid);
                    recorded = v.answered;
                } catch (e) { recorded = null; }

                if (recorded === false) {
                    log('WARN', 'SEND', 'Server chưa ghi nhận đáp án — gửi API dự phòng (vẫn KHÔNG reload trang)');
                    setStatus('📡 Bấm trên web không ăn — gửi đáp án bằng API dự phòng...');
                    try {
                        await sendAnswerSmart(kindUse, aiAnswer, qid);
                    } catch (e) {
                        log('WARN', 'SEND', 'API dự phòng lỗi: ' + e.message);
                    }
                    await sleep(500);
                    if (aborted()) return false;
                    if (await clickNextQuestionButton(8000)) return true;
                } else if (recorded === true) {
                    answeredQids.add(qid);
                    pollInfo.set(qid, { at: Date.now(), result: true });
                    log('INFO', 'SEND', 'Server ĐÃ ghi nhận đáp án — chỉ còn kẹt nút chuyển câu của web');
                }

                // ===== 5) Cuối cùng: đổi câu bằng SPA (pushState) — KHÔNG reload trang =====
                if (pendingNext && pendingNext.qid === qid && pendingNext.nextStepId) {
                    if (spaGotoStep(pendingNext.nextStepId)) {
                        const moved = await waitForQuestionChange(sigBeforeSubmit, 3000);
                        if (moved) {
                            answeredQids.add(qid);
                            pollInfo.set(qid, { at: Date.now(), result: true });
                            setStatus('➡️ Đã sang câu mới (SPA, không reload).');
                            return true;
                        }
                        log('WARN', 'NEXT', 'SPA đổi URL nhưng web không render câu mới — trả URL về câu cũ để không làm lệch trang');
                        try { history.replaceState({}, '', sigBeforeSubmit.href); } catch (e) { /* ignore */ }
                    }
                }
                throw new Error('Nộp xong nhưng web không chuyển câu — xem KẾT LUẬN trong Logs (tool KHÔNG reload trang)');
            })(), PIPELINE_TIMEOUT, 'pipeline');

        } catch (e) {
            failCount[qid] = (failCount[qid] || 0) + 1;
            const cool = Math.min(5 * failCount[qid], 60);
            cooldownUntil = Date.now() + cool * 1000;
            setStatus(`❌ ${e.message}`);
            setStatusSub(`Lỗi lần ${failCount[qid]} — nghỉ ${cool}s`);
            log('ERR', 'PIPE', `Lỗi câu ${String(qid).slice(0, 8)}: ${e.message}`, {
                failCount: failCount[qid], cooldownSec: cool, stack: String(e && e.stack || '').slice(0, 600)
            });
            return false;
        } finally {
            cycleRunning = false;
            cycleStartedAt = 0;
            if (token === pipelineToken) btnImport.disabled = false;
        }
    }

    // ==========================================
    // 11. WATCHDOG — QUÉT MÀN HÌNH
    // ==========================================
    async function watchdogCycle() {
        if (!autoMode) return;
        if (scanBusy) return;                 // không cho các vòng chồng lên nhau (nguyên nhân treo cũ)
        unlockIfStale();
        if (cycleRunning) return;
        if (Date.now() < cooldownUntil) return;
        if (!getIdsFromUrl()) return;

        scanBusy = true;
        scanStartedAt = Date.now();
        try {
            const qid = currentQuestionId;
            if (qid !== lastQuestionSeen) {
                lastQuestionSeen = qid;
                lastNextClickAt = 0;
                log('INFO', 'WD', `Câu mới: ${String(qid).slice(0, 8)}`);
            }

            const advBtn = pickAdvanceButton(0);
            const nextBtn = findNextButton();
            const skipBtn = findSkipButton();
            const submitBtn = findSubmitButton();
            const localAnswered = answeredQids.has(qid) || aCache.has(qid) || ocrAnswered.has(qid);

            // (1) Đã trả lời (theo dữ liệu local) -> chỉ chờ / bấm nút chuyển câu, KHÔNG gọi API nữa
            if (localAnswered) {
                if (advBtn) {
                    if (Date.now() - lastNextClickAt < 4000) return;
                    setStatus(`➡️ Thấy nút ${advBtn.label}, chuyển câu...`);
                    await clickNextQuestionButton(10000);
                } else {
                    setStatus('⏳ Đã nộp đáp án, chờ nút TRẢ LỜI / BỎ QUA / CÂU TIẾP THEO...');
                }
                return;
            }

            // (2) Có nút chuyển câu mà local chưa có đáp án -> có thể phiên trước đã nộp, hỏi server 1 lần
            //     Riêng dạng ĐIỀN ĐÁP ÁN: ô đáp án còn trống thì chắc chắn chưa nộp -> khỏi hỏi, giải luôn cho nhanh
            const maybeSubmitted = sourceMode() === 'api' && !!(nextBtn || skipBtn || (submitBtn && answerInputHasValue()));
            if (maybeSubmitted) {
                setStatus('🔎 Câu này đã nộp trước đó? Đang hỏi server 1 lần...');
                const answered = await isAnsweredOnServer(qid, true);
                if (answered) {
                    answeredQids.add(qid);
                    setStatus('✅ Server đã có đáp án → chuyển câu.');
                    await clickNextQuestionButton(10000);
                    return;
                }
            }

            // (3) Chưa nộp -> giải & gửi (KHÔNG bỏ qua câu chưa làm)
            if (skipBtn) {
                setStatusSub('Có nút BỎ QUA nhưng chưa nộp → giải và gửi trước.');
            } else if (submitBtn) {
                setStatusSub('Câu điền đáp án (chỉ có nút TRẢ LỜI) → giải, điền ô rồi bấm TRẢ LỜI.');
            }
            await runPipeline(advBtn ? 'server chưa nhận' : 'câu mới');
        } catch (e) {
            log('ERR', 'WD', 'Watchdog lỗi: ' + e.message);
        } finally {
            scanBusy = false;
            scanStartedAt = 0;
        }
    }

    function startWatchdog() {
        if (watchdogTimer) { clearInterval(watchdogTimer); watchdogTimer = null; }
        if (!autoMode) return;
        watchdogTimer = setInterval(() => {
            watchdogCycle().catch(e => log('ERR', 'WD', 'Watchdog: ' + e.message));
        }, getScanMs());
        log('INFO', 'WD', `Bắt đầu quét mỗi ${getScanMs() / 1000}s`);
    }

    // ==========================================
    // 12. THEO DÕI URL (SPA)
    // ==========================================
    let lastUrl = location.href;
    let lastQid = (function () { const p = parseIdsFromPath(); return p ? p.qid : ''; })();

    function onUrlChange() {
        const ids = parseIdsFromPath();
        const qidNow = ids ? ids.qid : '';
        // URL có thể không đổi mà câu vẫn đổi (SPA) -> phải so cả questionId
        if (location.href === lastUrl && qidNow === lastQid) return;
        lastUrl = location.href;
        lastQid = qidNow;
        getIdsFromUrl();
        invalidateBtnCache();
        log('INFO', 'URL', 'Đổi câu → ' + location.pathname);

        currentQuestionData = null;
        downloadSection.style.display = 'none';
        answerSection.style.display = 'none';
        answerInputContainer.innerHTML = '';
        pipelineToken++;
        cycleRunning = false;
        cycleStartedAt = 0;
        scanBusy = false;
        scanStartedAt = 0;
        lastNextClickAt = 0;
        lastQuestionSeen = currentQuestionId;

        if (currentQuestionId) {
            if (autoMode) {
                setStatus('🔄 Sang câu mới, tự import...');
                setTimeout(() => { if (autoMode && !cycleRunning) watchdogCycle(); }, 300);
            } else {
                setStatus('🔀 Đã chuyển câu. Bấm Import để tải câu mới.');
            }
        } else {
            setStatus('⏸ Đang ở trang chọn môn/chọn câu.');
        }
    }

    const _push = history.pushState, _replace = history.replaceState;
    history.pushState = function (...a) { _push.apply(this, a); setTimeout(onUrlChange, 0); };
    history.replaceState = function (...a) { _replace.apply(this, a); setTimeout(onUrlChange, 0); };
    window.addEventListener('popstate', () => setTimeout(onUrlChange, 0));
    window.addEventListener('hashchange', () => setTimeout(onUrlChange, 0));
    setInterval(onUrlChange, 600);

    // ==========================================
    // 13. SỰ KIỆN NÚT
    // ==========================================
    btnAuto.addEventListener('click', () => {
        autoMode = !autoMode;
        localStorage.setItem(LS_AUTO, autoMode ? '1' : '0');
        btnAuto.style.background = autoMode ? '#059669' : '#64748b';
        btnAuto.innerText = autoMode ? '⏸ Tự động: BẬT (bấm để tắt)' : '▶ Tự động: TẮT (bấm để bật)';
        if (autoMode) {
            setStatus('▶ Đã bật tự động. Bắt đầu quét...');
            log('INFO', 'APP', 'Bật tự động');
            startWatchdog();
        } else {
            setStatus('⏸ Đã tắt tự động.');
            log('INFO', 'APP', 'Tắt tự động');
            startWatchdog();
        }
    });

    btnLogs.addEventListener('click', () => toggleLogPanel());

    btnImport.addEventListener('click', async () => {
        if (cycleRunning) return;
        if (sourceMode() === 'ocr') {
            // CHẾ ĐỘ 2: chỉ cần chụp màn hình, không gọi API onluyen
            return runPipelineOCR('nút Chụp & Giải');
        }
        if (!getIdsFromUrl()) return setStatus('❌ Vui lòng mở một câu hỏi cụ thể!');

        const token = ++pipelineToken;
        btnImport.disabled = true;
        try {
            setStatus('⏳ Đang tải dữ liệu...');
            const t0 = performance.now();
            currentQuestionData = await fetchQuestion(currentQuestionId, true);
            const kind = detectKind(currentQuestionData);
            renderAnswerInput(currentQuestionData, kind);
            downloadSection.style.display = 'block';
            answerSection.style.display = 'block';
            setStatus(`✅ Import xong — ${kindLabel(kind)}`);
            setStatusSub(`${Math.round(performance.now() - t0)}ms`);
            log('OK', 'IMPORT', `Import thủ công — ${kindLabel(kind)}`);
        } catch (e) {
            setStatus(`❌ ${e.message}`);
            log('ERR', 'IMPORT', e.message);
        } finally {
            if (token === pipelineToken) btnImport.disabled = false;
        }
    });

    btnCheck.addEventListener('click', async () => {
        if (!getIdsFromUrl()) return setStatus('❌ Chưa vào câu hỏi nào.');
        setStatus('🔍 Đang hỏi server...');
        const answered = await isAnsweredOnServer(currentQuestionId, false);
        if (answered === null) return setStatus('⚠️ Không kiểm tra được (mất mạng / token).');
        if (answered) {
            answeredQids.add(currentQuestionId);
            setStatus('✅ Server ĐÃ nhận đáp án cho câu này.');
        } else {
            setStatus('⭕ Server CHƯA nhận đáp án cho câu này.');
        }
    });

    // ---- Câu trả lời ngắn (chế độ chụp màn hình) ----
    (function initOcrTextMode() {
        const sel = document.getElementById('cfg-ocr-text');
        if (!sel) return;
        sel.value = ocrTextMode();
        sel.addEventListener('change', () => {
            const v = sel.value === 'dom' ? 'dom' : 'json';
            localStorage.setItem(LS_OCR_TEXT, v);
            log('INFO', 'APP', 'Câu trả lời ngắn (chụp màn hình): ' + (v === 'json' ? 'GỬI JSON dataOptionText' : 'ĐIỀN Ô trên web'));
            setStatus(v === 'json' ? '📡 Câu ngắn: gửi JSON giống web.' : '⌨️ Câu ngắn: điền ô trên web.');
        });
    })();

    // ---- Kiểm tra hệ thống ----
    (function initDiag() {
        const btn = document.getElementById('btn-diag');
        const copy = document.getElementById('btn-diag-copy');
        const chip = document.getElementById('chip-health');
        const run = async () => {
            if (btn) { btn.disabled = true; btn.textContent = '⏳ Đang kiểm tra...'; }
            setStatus('🩺 Đang kiểm tra hệ thống...');
            try {
                await runDiagnostics(false);
            } catch (e) {
                log('ERR', 'DIAG', 'Kiểm tra lỗi: ' + (e && e.message ? e.message : e));
                setStatus('❌ Kiểm tra lỗi: ' + (e && e.message ? e.message : e));
            } finally {
                if (btn) { btn.disabled = false; btn.textContent = '🩺 Chạy kiểm tra'; }
            }
        };
        if (btn) btn.addEventListener('click', run);
        if (chip) chip.addEventListener('click', run);
        if (copy) copy.addEventListener('click', async () => {
            if (!DIAG_LAST) {
                setStatus('🩺 Chưa có kết quả — bấm "Chạy kiểm tra" trước.');
                return;
            }
            const txt = diagReportText(DIAG_LAST);
            try {
                if (typeof GM_setClipboard === 'function') GM_setClipboard(txt, 'text');
                else await navigator.clipboard.writeText(txt);
                setStatus('📋 Đã copy báo cáo kiểm tra.');
            } catch (e) {
                const ta = document.createElement('textarea');
                ta.value = txt; document.body.appendChild(ta); ta.select();
                try { document.execCommand('copy'); } catch (e2) { /* ignore */ }
                document.body.removeChild(ta);
                setStatus('📋 Đã copy báo cáo kiểm tra.');
            }
        });
    })();

    document.getElementById('btn-inspect').addEventListener('click', () => inspectNextButton());
    document.getElementById('btn-scan').addEventListener('click', () => inspectScreenCapture());

    document.getElementById('btn-unstick').addEventListener('click', () => {
        cycleRunning = false;
        scanBusy = false;
        cycleStartedAt = 0;
        scanStartedAt = 0;
        lastNextClickAt = 0;
        cooldownUntil = 0;
        pipelineToken++;
        invalidateBtnCache();
        setStatus('🔧 Đã gỡ kẹt: mở khoá pipeline, xoá cooldown, làm mới cache nút.');
        log('WARN', 'LOCK', 'Bấm Gỡ kẹt: cycleRunning=false, scanBusy=false, cooldown=0, pipelineToken++');
        if (autoMode) setTimeout(() => { watchdogCycle(); }, 300);
    });

    document.getElementById('btn-testmodel').addEventListener('click', async () => {
        const btn = document.getElementById('btn-testmodel');
        const apiKey = cfgKey.value.trim();
        if (!apiKey) return setStatus('❌ Chưa nhập Gemini API Key!');
        btn.disabled = true;
        setStatus('🧪 Đang test từng model (xem cái nào còn sống)...');
        const models = [...new Set([cfgModel.value.trim(), ...modelEnabled()].filter(Boolean))];
        const prompt = 'Trả lời đúng 1 ký tự. 2+2=? A)3 B)4 C)5.';
        const okList = [], failList = [];
        for (const model of models) {
            setStatusSub(`test ${model}...`);
            const holder = { abort: null };
            const t0 = performance.now();
            try {
                const r = await tryModelOnce(model, apiKey, prompt, 128, holder);
                okList.push(model);
                log('OK', 'AI', `TEST ${model}: OK ${Math.round(performance.now() - t0)}ms → "${r.text.replace(/\s+/g, ' ').slice(0, 20)}"`, r.meta);
                modelHealth.delete(model);
            } catch (e) {
                failList.push(model);
                log('ERR', 'AI', `TEST ${model}: FAIL ${Math.round(performance.now() - t0)}ms — ${e.message}`, {
                    status: e.status || null, api: e.apiStatus || null, detail: e.detail || null
                });
                modelHealth.delete(model);
            }
        }
        log('INFO', 'AI', `TỔNG KẾT TEST: sống ${okList.length}/${models.length} — ${okList.join(', ') || 'không có'}${failList.length ? ' | chết: ' + failList.join(', ') : ''}`);
        setStatus(`🧪 Test xong: ${okList.length}/${models.length} model sống${okList.length ? ' — dùng ' + okList[0] : ''}. Chi tiết trong Bảng Logs.`);
        setStatusSub('');
        btn.disabled = false;
    });

    document.getElementById('btn-payload').addEventListener('click', () => {
        const kind = currentQuestionData ? detectKind(currentQuestionData) : 'truefalse';
        const ans = lastSubmitted ? lastSubmitted.answer : null;
        const opts = getOptions(currentQuestionData);
        let sample;
        if (kind === 'truefalse') {
            sample = (Array.isArray(ans) && ans.length) ? ans : ['true', 'false'];
        } else if (kind === 'text') {
            sample = (ans === null || ans === undefined || ans === '') ? '0' : ans;
        } else {
            sample = Number(Array.isArray(ans) && ans.length ? ans[0] : (opts[0] ? opts[0].idOption : 1));
        }
        let payload;
        try {
            payload = buildSendPayload(kind, sample, currentQuestionId);
        } catch (e) {
            setStatus('❌ ' + e.message);
            return;
        }
        log('INFO', 'SEND', `Payload TOOL sẽ gửi (${kindLabel(kind)}): ` + JSON.stringify(payload), { payload });
        log('INFO', 'SEND', `stepId=${String(payload.stepId).slice(0, 12)} | problemId=${payload.problemId ? String(payload.problemId).slice(0, 12) : '(KHÔNG TÌM THẤY)'} | ${tfRowCount()} hàng nút Đúng/Sai`, {
            stepId: payload.stepId, problemId: payload.problemId, rows: tfRowCount(), answer: ans
        });
        if (realSamples.length) {
            const lastSample = realSamples[realSamples.length - 1];
            log('INFO', 'SEND', 'Payload THẬT của web (mẫu gần nhất): ' + JSON.stringify(lastSample.body).slice(0, 320), { payload: lastSample.body });
        } else {
            log('WARN', 'SEND', 'Chưa bắt được payload thật nào của web — bấm tay 1 câu để tool học format.');
        }
        toggleLogPanel(true);
    });

    document.getElementById('btn-download-raw').addEventListener('click', () => {
        if (currentQuestionData) downloadJSON(currentQuestionData, `question_${currentQuestionId}_raw.json`);
    });
    document.getElementById('btn-download-clean').addEventListener('click', () => {
        if (currentQuestionData) downloadJSON(cleanData(currentQuestionData), `question_${currentQuestionId}_clean.json`);
    });

    /** API không nhận -> bấm lựa chọn tương ứng trên web (dự phòng cho câu trắc nghiệm). */
    function clickChoiceOnWeb(answer) {
        try {
            const opts = getOptions(currentQuestionData);
            const ids = toOptionIds(answer);
            if (!opts.length || !ids.length) return false;
            const target = opts.find(o => Number(o.idOption) === Number(ids[0]));
            if (!target) return false;
            const wanted = optionContent(target).replace(/\s+/g, ' ').trim().toLowerCase();
            if (!wanted) return false;
            const cands = Array.from(document.querySelectorAll('button, [role="button"], li, label, [class*="answer"], [class*="option"], [class*="choice"]'));
            let best = null;
            for (const el of cands) {
                if (el.disabled) continue;
                const t = txt(el).toLowerCase();
                if (!t) continue;
                if (t === wanted || (t.indexOf(wanted) !== -1 && t.length <= wanted.length + 12)) { best = el; break; }
            }
            if (!best) return false;
            best.scrollIntoView({ block: 'center' });
            closestClickable(best).click();
            log('INFO', 'SEND', 'Bấm lựa chọn trên web: ' + wanted.slice(0, 40));
            return true;
        } catch (e) { return false; }
    }

    /** Nộp đúng đáp án đang có trên form (khi người dùng sửa tay) — bấm trên web, không reload. */
    async function submitFromUI() {
        const kind = detectKind(currentQuestionData);
        const sig = pageSignature();
        setStatus('⏳ Đang bấm đáp án trên web...');
        try {
            let val;
            if (kind === 'text') {
                val = document.getElementById('input-text-answer').value.trim();
                if (!val) return setStatus('❌ Vui lòng nhập đáp án!');
                lastSubmitted = { qid: currentQuestionId, kind, answer: val, text: val };
            } else if (kind === 'truefalse') {
                val = getOptions(currentQuestionData).map(opt => {
                    const sel = document.getElementById(`select-tf-${opt.idOption}`);
                    return sel ? sel.value : 'true';
                });
                lastSubmitted = { qid: currentQuestionId, kind, answer: val, text: '' };
            } else {
                val = parseInt(document.getElementById('select-option-answer').value, 10);
                const opt = getOptions(currentQuestionData).find(o => Number(o.idOption) === Number(val));
                lastSubmitted = { qid: currentQuestionId, kind, answer: val, text: opt ? optionContent(opt) : '' };
            }

            const uiRes = await applyAnswerOnPage(kind, val);
            manualDirty = false;
            if (uiRes.ok) {
                answeredQids.add(currentQuestionId);
                setStatus('🖱 Đã bấm trên web, chờ web ghi nhận...');
                const moved = await waitForQuestionChange(sig, 7000);
                if (moved) {
                    pollInfo.set(currentQuestionId, { at: Date.now(), result: true });
                    setStatus('➡️ Web đã sang câu mới (không reload).');
                    return true;
                }
            } else {
                log('WARN', 'UI', 'Không bấm được trên web (' + uiRes.why + ') — gửi API dự phòng');
                await sendAnswerSmart(kind, val, currentQuestionId);
                answeredQids.add(currentQuestionId);
            }
            if (getDelay()) await sleep(getDelay());
            if (await clickNextQuestionButton(15000)) return true;
            if (pendingNext && pendingNext.qid === currentQuestionId && pendingNext.nextStepId) {
                if (spaGotoStep(pendingNext.nextStepId) && await waitForQuestionChange(sig, 3000)) return true;
            }
            setStatus('⚠️ Chưa chuyển được câu — xem Logs.');
            return false;
        } catch (e) {
            setStatus(`❌ ${e.message}`);
            log('ERR', 'SEND', e.message);
            return false;
        }
    }

    // Nút duy nhất: Giải (nếu cần) → nộp → chuyển câu bằng BỎ QUA / Next
    btnAdvance.addEventListener('click', async () => {
        if (btnAdvance.disabled) return;
        btnAdvance.disabled = true;
        try {
            if (!currentQuestionData) {
                setStatus('⬇️ Chưa có dữ liệu câu — tự tải rồi giải...');
                await runPipeline('nút Giải & Chuyển Câu');
            } else if (manualDirty) {
                await submitFromUI();
            } else {
                await runPipeline('nút Giải & Chuyển Câu');
            }
        } catch (e) {
            setStatus(`❌ ${e.message}`);
            log('ERR', 'APP', 'Nút Giải & Chuyển Câu: ' + e.message);
        } finally {
            btnAdvance.disabled = false;
        }
    });

    installSendAnswerHook();
    installReloadGuard();
    log('OK', 'APP', `Onluyen Tool V13.0 khởi động — nguồn: ${sourceMode() === 'ocr' ? 'CHỤP MÀN HÌNH' : 'API JSON'} | nộp: ${sendMode() === 'api' ? 'REQUEST API' : 'BẤM MÀN HÌNH'}`, {
        url: location.pathname,
        chuyenCauBang: advanceModeLabel(),
        thuTuModel: orderedModels().join(' → '),
        thoiGian: { choModel: getAiTimeout(), tongChoAI: getAiBudget(), banThem: getHedgeMs(), choWeb: getClickWait(), songSong: getParallel() }
    });
    getIdsFromUrl();
    startWatchdog();

    // Tự kiểm tra 1 lần cho có tín hiệu trên chip 🩺 (im lặng: không đổi tab, không đổi status)
    setTimeout(() => {
        try { runDiagnostics(true); } catch (e) { /* ignore */ }
    }, 2500);

    // Tiện kiểm tra: gõ OL.capture() trong Console để xem tool đọc được gì trên màn hình
    try {
        // Gộp vào OL sẵn có (trước đây gán đè -> mất OL.info/payload/send/verify)
        window.OL = Object.assign(window.OL || {}, {
            version: '13.0',
            capture: () => captureScreenQuestion(),
            resolve: (raw) => resolveScreenAnswer(raw, captureScreenQuestion()),
            /** OL.testParse() -> tự kiểm tra bộ đọc đáp án ngay trong Console. */
            testParse: () => {
                const rows = [];
                selfTestAnswerParsing(rows);
                console.table(rows);
                return rows;
            },
            resolveAnswer, modelTimeout, modelTimeFactor,
            run: (why) => runPipeline(why || 'console'),
            runOCR: (why) => runPipelineOCR(why || 'console'),
            sourceMode, sendMode, ocrTextMode,
            diagnose: () => runDiagnostics(false),
            preflight: (kind, answer) => preflightSubmit(kind, answer, currentQuestionId),
            textPayload: (answers) => buildSendPayload('text', answers, currentQuestionId),
            models: () => modelEnabled(),
            modelStore: () => MODEL_STORE.map(m => ({ n: m.n, on: m.on })),
            setModels: (list) => { MODEL_STORE = []; addModels(list); saveModels(); mdlDirty = true; mdlRender(true); return modelEnabled(); },
            stats: () => ({ ocrTotal, ocrOk, aiTimeout: getAiTimeout(), budget: getAiBudget(), parallel: getParallel() }),
            /** OL.apply('choice', 3) — bấm thử 1 đáp án lên web (để kiểm tra tay, không gọi AI). */
            apply: (kind, answer) => applyAnswerOnPage(kind, answer),
            /** OL.selected() — lựa chọn nào đang được chọn trên web (0-based, -1 = không đọc được). */
            selected: () => selectedChoiceIndex(getOptions(currentQuestionData || {}).length),
            /** OL.tf() — số hàng nút Đúng/Sai đang thấy. */
            tf: () => ({ rows: tfRowCount(), detail: tfRows().map(r => ({ y: r.y, yes: !!r.yes, no: !!r.no })) })
        });
        log('INFO', 'APP', 'Console: OL.diagnose() · OL.textPayload(["2"]) · OL.info() · OL.send("text", ["2"])');
    } catch (e) { /* ignore */ }

    if (currentQuestionId) {
        if (autoMode) setTimeout(() => watchdogCycle(), 800);
    } else {
        setStatus('⏸ Đang ở trang chọn môn. Hãy vào một câu hỏi để bắt đầu.');
    }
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

    // ==========================================
    // MODEL LIST UI: import .txt, sắp xếp, bật/tắt, tự lưu
    // ==========================================
    const mdlBox = document.getElementById('mdl-list');
    const mdlFile = document.getElementById('mdl-file');
    const mdlPasteWrap = document.getElementById('mdl-paste-wrap');

    function mdlMsg(t) { setText(document.getElementById('mdl-msg'), t); }
    function isReplace() {
        const cb = document.getElementById('mdl-replace');
        return !cb || cb.checked;
    }

    function mdlRender(force) {
        if (!mdlBox || (!mdlDirty && !force)) return;
        mdlDirty = false;
        const manual = (cfgModel.value || '').trim();
        const now = Date.now();
        const frag = document.createDocumentFragment();
        MODEL_STORE.forEach((m, i) => {
            const row = document.createElement('div');
            row.className = 'zmitem' + (m.on ? '' : ' off');
            row.dataset.i = String(i);
            const h = modelHealth.get(m.n);
            const dead = h && h.until > now;
            let badge = '', bcls = '';
            if (manual && manual === m.n) badge = 'CHÍNH';
            else if (dead) { badge = 'NGHỈ ' + fmtDur(h.until - now); bcls = ' warn'; }
            row.innerHTML =
                `<input type="checkbox" class="zmon" style="margin:0" ${m.on ? 'checked' : ''}>` +
                `<span class="zmn" title="${esc(m.n)}">${esc(m.n)}</span>` +
                (badge ? `<span class="zmb${bcls}">${badge}</span>` : '') +
                `<button class="zmico" data-a="up" title="Lên">↑</button>` +
                `<button class="zmico" data-a="dn" title="Xuống">↓</button>` +
                `<button class="zmico" data-a="test" title="Test model này">🧪</button>` +
                `<button class="zmico" data-a="del" title="Xoá">✕</button>`;
            frag.appendChild(row);
        });
        mdlBox.innerHTML = '';
        if (!MODEL_STORE.length) {
            mdlBox.innerHTML = '<div class="zmuted" style="padding:8px;text-align:center;">Danh sách trống — tool dùng bộ mặc định.</div>';
        } else {
            mdlBox.appendChild(frag);
        }
        setText(document.getElementById('mdl-count'), `${MODEL_STORE.filter(m => m.on).length}/${MODEL_STORE.length} bật`);
    }

    function mdlAdd(names, srcLabel, replace) {
        if (replace) { MODEL_STORE = []; }
        const added = addModels(names);
        saveModels();
        mdlDirty = true;
        mdlRender(true);
        mdlMsg(added
            ? `✅ Thêm ${added} model${srcLabel ? ' (' + srcLabel + ')' : ''} — đã tự lưu, tổng ${MODEL_STORE.length}.`
            : 'ℹ️ Không có model mới (trùng hoặc sai định dạng).');
        log('OK', 'MODEL', `Import model${srcLabel ? ' từ ' + srcLabel : ''}: +${added}, tổng ${MODEL_STORE.length}`, {
            bat: MODEL_STORE.filter(m => m.on).map(m => m.n)
        });
        renderStats();
    }

    async function mdlTestOne(name, btn) {
        const key = cfgKey.value.trim();
        if (!key) { mdlMsg('❌ Chưa nhập Gemini API Key.'); return; }
        if (btn) btn.disabled = true;
        mdlMsg('🧪 Đang test ' + name + '...');
        try {
            const r = await tryModelOnce(name, key, 'Trả lời đúng 1 ký tự: 2+2=? A)3 B)4', 64, { abort: null });
            modelHealth.delete(name);
            mdlMsg(`✅ ${name}: sống (${r.ms}ms) → "${String(r.text).replace(/\s+/g, ' ').slice(0, 30)}"`);
            log('OK', 'AI', `TEST ${name}: OK ${r.ms}ms`, r.meta);
        } catch (e) {
            markModelFail(name, e);
            mdlMsg(`❌ ${name}: ${e.message}`);
            log('ERR', 'AI', `TEST ${name}: FAIL — ${e.message}`, { status: e.status || null, api: e.apiStatus || null });
        }
        if (btn) btn.disabled = false;
        mdlDirty = true;
        mdlRender(true);
    }

    if (mdlBox) {
        mdlBox.addEventListener('click', async (e) => {
            const btn = e.target.closest('button[data-a]');
            if (!btn) return;
            const rowEl = btn.closest('.zmitem');
            const i = Number(rowEl && rowEl.dataset.i);
            const m = MODEL_STORE[i];
            if (!m) return;
            const a = btn.dataset.a;
            if (a === 'test') { await mdlTestOne(m.n, btn); return; }
            if (a === 'up' && i > 0) MODEL_STORE.splice(i - 1, 0, MODEL_STORE.splice(i, 1)[0]);
            else if (a === 'dn' && i < MODEL_STORE.length - 1) MODEL_STORE.splice(i + 1, 0, MODEL_STORE.splice(i, 1)[0]);
            else if (a === 'del') MODEL_STORE.splice(i, 1);
            else return;
            saveModels();
            mdlDirty = true;
            mdlRender(true);
            log('INFO', 'MODEL', `${a === 'del' ? 'Xoá' : 'Đổi thứ tự'} model ${m.n}`);
        });
        mdlBox.addEventListener('change', (e) => {
            if (!e.target.classList.contains('zmon')) return;
            const rowEl = e.target.closest('.zmitem');
            const i = Number(rowEl && rowEl.dataset.i);
            const m = MODEL_STORE[i];
            if (!m) return;
            m.on = !!e.target.checked;
            saveModels();
            mdlDirty = true;
            mdlRender(true);
            log('INFO', 'MODEL', `${m.on ? 'Bật' : 'Tắt'} model ${m.n}`, { bat: MODEL_STORE.filter(x => x.on).length });
            renderStats();
        });
    }

    document.getElementById('mdl-file-btn').addEventListener('click', () => mdlFile.click());
    mdlFile.addEventListener('change', async (e) => {
        const files = Array.from(e.target.files || []);
        const names = [];
        for (const f of files) {
            try {
                const txt = await f.text();
                names.push(...parseModelText(txt));
            } catch (err) { mdlMsg('❌ Không đọc được ' + f.name); }
        }
        mdlAdd(names, files.length === 1 ? files[0].name : files.length + ' file', isReplace());
        e.target.value = '';
    });

    document.getElementById('mdl-paste-btn').addEventListener('click', () => {
        const show = mdlPasteWrap.style.display === 'none' || !mdlPasteWrap.style.display;
        mdlPasteWrap.style.display = show ? 'block' : 'none';
        if (show) document.getElementById('mdl-paste').focus();
    });
    document.getElementById('mdl-paste-ok').addEventListener('click', () => {
        const txt = (document.getElementById('mdl-paste').value || '').trim();
        if (!txt) return mdlMsg('❌ Chưa dán gì.');
        mdlAdd(parseModelText(txt), 'dán tay', isReplace());
        document.getElementById('mdl-paste').value = '';
        mdlPasteWrap.style.display = 'none';
    });
    document.getElementById('mdl-paste-cancel').addEventListener('click', () => { mdlPasteWrap.style.display = 'none'; });

    document.getElementById('mdl-export').addEventListener('click', () => {
        const txt = MODEL_STORE.length ? MODEL_STORE.map(m => (m.on ? '' : '# ') + m.n).join('\n') : '# (trống)';
        const blob = new Blob([txt + '\n'], { type: 'text/plain;charset=utf-8' });
        const url = URL.createObjectURL(blob);
        const a = document.createElement('a');
        a.href = url;
        a.download = 'onluyen_models.txt';
        document.body.appendChild(a); a.click(); document.body.removeChild(a);
        URL.revokeObjectURL(url);
        mdlMsg('💾 Đã xuất onluyen_models.txt');
        log('INFO', 'MODEL', 'Xuất danh sách model ra .txt');
    });
    document.getElementById('mdl-reset').addEventListener('click', () => {
        if (!confirm('Đưa danh sách model về mặc định?')) return;
        MODEL_STORE = modelSeed().map(n => ({ n, on: true }));
        saveModels();
        mdlDirty = true;
        mdlRender(true);
        mdlMsg('↺ Đã về danh sách mặc định.');
        log('INFO', 'MODEL', 'Reset danh sách model về mặc định', { models: MODEL_STORE.map(m => m.n) });
        renderStats();
    });
    document.getElementById('mdl-clear').addEventListener('click', () => {
        if (!MODEL_STORE.length) return;
        if (!confirm(`Xoá toàn bộ ${MODEL_STORE.length} model? (tool sẽ dùng bộ mặc định khi giải)`)) return;
        MODEL_STORE = [];
        saveModels();
        mdlDirty = true;
        mdlRender(true);
        mdlMsg('🗑 Đã xoá — tool dùng bộ mặc định khi giải.');
        log('WARN', 'MODEL', 'Xoá toàn bộ danh sách model');
        renderStats();
    });

    // ==========================================
    // TAB SWITCH — render lười: chỉ vẽ tab đang mở
    // ==========================================
    function setTab(name, save) {
        const ok = tabPanes.some(p => p.dataset.pane === name) ? name : 'run';
        uiTab = ok;
        tabPanes.forEach(p => p.classList.toggle('on', p.dataset.pane === ok));
        tabBtns.forEach(b => b.classList.toggle('on', b.dataset.tab === ok));
        if (zbody) zbody.scrollTop = 0;
        if (save !== false) { try { localStorage.setItem(TAB_KEY, ok); } catch (e) { /* ignore */ } }

        // Dừng mọi vòng lặp của tab cũ trước khi mở tab mới (tiết kiệm CPU)
        if (logPreviewTimer) { clearInterval(logPreviewTimer); logPreviewTimer = null; }
        if (mdlTimer) { clearInterval(mdlTimer); mdlTimer = null; }

        if (ok === 'import') {
            impScheduleRender();
        } else if (ok === 'model') {
            mdlDirty = true;
            mdlRender(true);
            mdlTimer = setInterval(() => {
                if (document.hidden) return;
                mdlDirty = true;
                mdlRender(true);
            }, 4000);
        } else if (ok === 'log') {
            renderLogPreview();
            logPreviewTimer = setInterval(() => { if (!document.hidden) renderLogPreview(); }, 1500);
        } else if (ok === 'run') {
            renderStats();
            renderLogPreview();
        }
    }

    tabBtns.forEach(b => b.addEventListener('click', () => setTab(b.dataset.tab)));
    const chipCfg = document.getElementById('chip-cfg');
    if (chipCfg) chipCfg.addEventListener('click', () => setTab('config'));

    // Thu gọn / mở rộng panel
    (function initCollapse() {
        const btn = document.getElementById('zmin');
        const key = MIN_KEY;
        const apply = (min) => {
            zbody.style.display = min ? 'none' : '';
            ztabsEl.style.display = min ? 'none' : 'flex';
            btn.textContent = min ? '+' : '–';
        };
        apply(localStorage.getItem(key) === '1');
        if (btn) {
            btn.addEventListener('mousedown', (e) => e.stopPropagation());
            btn.addEventListener('click', (e) => {
                e.stopPropagation();
                const min = zbody.style.display !== 'none';
                apply(min);
                try { localStorage.setItem(key, min ? '1' : '0'); } catch (err) { /* ignore */ }
            });
        }
    })();

    // ==========================================
    // MODULE IMPORT: 5 nguồn, 1 danh sách chung
    //  - API trang (như cũ: request API onluyen)
    //  - Dữ liệu trang (localStorage / sessionStorage / __NEXT_DATA__)  [MỚI]
    //  - File .json (nhiều file, mảng / object đơn / payload API)       [MỚI]
    //  - Dán JSON trực tiếp                                             [MỚI]
    //  - Chụp màn hình OCR (giữ nguyên pipeline cũ)                     [CŨ]
    // ==========================================
    const IMP_KEY = 'onluyen_import_db_v2';
    const IMP_MAX = 300;
    const IMP_SHOW = 60;
    let impStore = [];
    let impSelKey = null;
    let impQuery = '';
    let impRaf = 0;
    let impSaveTimer = null;
    let impSearchTimer = null;

    (function impLoad() {
        try {
            const raw = localStorage.getItem(IMP_KEY);
            if (!raw) return;
            const arr = JSON.parse(raw);
            if (Array.isArray(arr)) impStore = arr.filter(e => e && e.data && e.data.dataStandard);
        } catch (e) { impStore = []; }
    })();

    function impPersist() {
        if (impSaveTimer) clearTimeout(impSaveTimer);
        impSaveTimer = setTimeout(() => {
            try {
                localStorage.setItem(IMP_KEY, JSON.stringify(impStore.slice(-IMP_MAX)));
            } catch (e) {
                // Hết dung lượng: bỏ bớt ảnh base64 rồi lưu lại
                try {
                    impStore = impStore.map(it => ({ ...it, data: cleanData(it.data) }));
                    localStorage.setItem(IMP_KEY, JSON.stringify(impStore.slice(-IMP_MAX)));
                } catch (e2) {
                    log('WARN', 'IMPORT', 'Không lưu được danh sách import (localStorage đầy)');
                }
            }
        }, 700);
    }

    function impMsg(t) {
        const el = document.getElementById('imp-msg');
        if (el) el.textContent = t;
    }

    /** Dữ liệu câu hỏi nằm ở nhiều dạng: object gốc, {data:...}, {question:...}. */
    function impAsQuestion(o) {
        if (!o || typeof o !== 'object' || Array.isArray(o)) return null;
        if (o.dataStandard && typeof o.dataStandard === 'object') return o;
        if (o.data && o.data.dataStandard) return o.data;
        if (o.question && o.question.dataStandard) return o.question;
        if (o.detail && o.detail.dataStandard) return o.detail;
        return null;
    }

    /** Bóc mọi câu hỏi có trong 1 payload bất kỳ (mảng, object, payload API lồng nhau). */
    function impCollect(payload, out, depth) {
        out = out || [];
        depth = depth || 0;
        if (payload === null || payload === undefined || depth > 5 || out.length >= IMP_MAX) return out;
        if (typeof payload === 'string') {
            const s = payload.trim();
            if (s.length > 2 && (s[0] === '{' || s[0] === '[')) {
                try { impCollect(JSON.parse(s), out, depth + 1); } catch (e) { /* ignore */ }
            }
            return out;
        }
        if (typeof payload !== 'object') return out;
        const q = impAsQuestion(payload);
        if (q) { out.push(q); return out; }
        if (Array.isArray(payload)) {
            for (const it of payload) { if (out.length >= IMP_MAX) break; impCollect(it, out, depth + 1); }
            return out;
        }
        const keys = ['questions', 'items', 'list', 'data', 'result', 'results', 'steps', 'question', 'detail', 'payload', 'records'];
        for (const k of keys) {
            const v = payload[k];
            if (v && typeof v === 'object') { impCollect(v, out, depth + 1); if (out.length >= IMP_MAX) break; }
        }
        return out;
    }

    function impMeta(data) {
        const ds = (data && data.dataStandard) || {};
        const lang = getLangData(data);
        const opts = getOptions(data);
        const kind = detectKind(data);
        const content = cleanHtml(lang.content || '').replace(/\s+/g, ' ').trim();
        const pid = String(ds.practiceId || currentPracticeId || '');
        const qid = String(ds.stepId || ds.id || ds.questionId || ds.idStep || '');
        const key = qid ? `q:${pid}:${qid}` : `h:${hashStr(content + '|' + opts.map(optionContent).join('|'))}`;
        return {
            key, qid, pid, kind,
            idx: ds.index,
            subject: SUBJECT_MAP[ds.subjectCode] || '',
            label: content.slice(0, 110) || '(không có nội dung)',
            nOpt: opts.length
        };
    }

    function impKindColor(kind) {
        if (kind === 'text') return '#0d6efd';
        if (kind === 'truefalse') return '#198754';
        return '#e8590c';
    }

    /** Đổ danh sách câu vào kho (dedupe theo qid/nội dung), trả về số câu thêm mới. */
    function impAdd(list, srcName) {
        let added = 0;
        for (const data of list) {
            if (!data || !data.dataStandard) continue;
            const m = impMeta(data);
            const i = impStore.findIndex(e => e.k === m.key);
            const rec = {
                k: m.key, at: Date.now(), label: m.label, kind: m.kind, idx: m.idx,
                qid: m.qid, pid: m.pid, subject: m.subject, nOpt: m.nOpt,
                src: srcName || '', data: cleanData(data)
            };
            if (i >= 0) {
                rec.ans = impStore[i].ans;
                rec.ansKind = impStore[i].ansKind;
                rec.ansAt = impStore[i].ansAt;
                rec.ansModel = impStore[i].ansModel;
                impStore[i] = rec;
            } else {
                impStore.push(rec);
                added++;
            }
        }
        while (impStore.length > IMP_MAX) impStore.shift();
        if (added) { impPersist(); impScheduleRender(); }
        return added;
    }

    function impAnsText(rec) {
        if (!rec || rec.ans === undefined || rec.ans === null || rec.ans === '') return '';
        const kind = rec.ansKind || rec.kind;
        const ans = rec.ans;
        if (kind === 'text') return String(ans);
        if (kind === 'truefalse') {
            return (Array.isArray(ans) ? ans : []).map(v => String(v).toLowerCase() === 'true' ? 'Đ' : 'S').join(' ');
        }
        const opt = getOptions(rec.data).find(o => Number(o.idOption) === Number(ans));
        return opt ? `ID ${ans}: ${optionContent(opt).slice(0, 70)}` : `ID ${ans}`;
    }

    function impScheduleRender() {
        if (impRaf) return;
        // Gộp nhiều lần gọi liên tiếp thành 1 lần vẽ (60ms) — nhẹ hơn vẽ lại mỗi lần import
        impRaf = setTimeout(() => { impRaf = 0; impRender(); }, 60);
    }

    function impRender() {
        const listEl = document.getElementById('imp-list');
        if (!listEl) return;
        const q = impQuery.trim().toLowerCase();
        const rows = impStore.filter(e => {
            if (!q) return true;
            return (e.label + ' ' + (e.subject || '') + ' ' + kindLabel(e.kind)).toLowerCase().indexOf(q) >= 0;
        });
        const cnt = document.getElementById('imp-count');
        if (cnt) cnt.textContent = `${rows.length}/${impStore.length} câu`;

        const frag = document.createDocumentFragment();
        if (!rows.length) {
            const d = document.createElement('div');
            d.className = 'zmuted';
            d.style.padding = '8px';
            d.textContent = impStore.length ? 'Không khớp từ khoá.' : 'Chưa có câu nào — bấm 1 nguồn ở trên để import.';
            frag.appendChild(d);
        } else {
            rows.slice(0, IMP_SHOW).forEach((e) => {
                const row = document.createElement('div');
                row.className = 'zitem' + (e.k === impSelKey ? ' sel' : '');
                row.dataset.k = e.k;
                const ans = impAnsText(e);
                row.innerHTML =
                    `<span class="zbadge" style="background:${impKindColor(e.kind)}">${esc(kindLabel(e.kind))}</span>` +
                    `<span class="t">${esc(e.label.slice(0, 84))}</span>` +
                    `<div class="zmuted">${e.idx !== undefined && e.idx !== null ? '#' + esc(e.idx) + ' · ' : ''}${esc(e.subject || e.src || '')}` +
                    (ans ? ` · <b style="color:#1e7e34">${esc(ans.slice(0, 46))}</b>` : '') + `</div>`;
                row.addEventListener('click', () => impSelect(e.k));
                frag.appendChild(row);
            });
            if (rows.length > IMP_SHOW) {
                const more = document.createElement('div');
                more.className = 'zmuted';
                more.style.padding = '6px';
                more.textContent = `… còn ${rows.length - IMP_SHOW} câu (dùng ô tìm để lọc)`;
                frag.appendChild(more);
            }
        }
        listEl.innerHTML = '';
        listEl.appendChild(frag);
        impDetail();
    }

    function impSelect(key) {
        impSelKey = key;
        const rec = impStore.find(e => e.k === key);
        if (rec) currentQuestionData = rec.data;
        impScheduleRender();
        const canSubmit = rec && rec.qid && rec.qid === String(currentQuestionId || '');
        const btn = document.getElementById('imp-submit');
        if (btn) btn.disabled = !(canSubmit && impAnsText(rec));
    }

    function impDetail() {
        const el = document.getElementById('imp-detail');
        if (!el) return;
        const rec = impStore.find(e => e.k === impSelKey);
        if (!rec) { el.textContent = 'Chưa chọn câu nào.'; return; }
        const ans = impAnsText(rec);
        el.innerHTML = `<b>Đang chọn:</b> #${esc(rec.idx !== undefined && rec.idx !== null ? rec.idx : '?')} · ${esc(kindLabel(rec.kind))}` +
            ` · ${esc(rec.subject || '')}${rec.qid ? ' · qid ' + esc(String(rec.qid).slice(0, 10)) : ''}<br>` +
            `<b>Đáp án:</b> ${ans ? esc(ans) : '<span style="color:#b8860b">chưa giải</span>'}` +
            (rec.ansModel ? ` <span class="zmuted">(${esc(rec.ansModel)})</span>` : '');
    }

    async function impSolve() {
        const rec = impStore.find(e => e.k === impSelKey);
        if (!rec) return setStatus('❌ Chọn 1 câu trong danh sách trước.');
        if (!cfgKey.value.trim()) { setTab('model'); return setStatus('❌ Nhập Gemini API Key ở tab 🤖 Model.'); }
        const btn = document.getElementById('imp-solve');
        if (btn) btn.disabled = true;
        try {
            setStatus('🤖 Đang giải câu đã import...');
            const kind0 = detectKind(rec.data);
            const prompt = buildPrompt(rec.data, kind0);
            const r = await askGemini(prompt, kind0);
            const res = resolveAnswer(r.text, kind0, rec.data);
            rec.ans = res.answer;
            rec.ansKind = res.kind;
            rec.ansAt = Date.now();
            rec.ansModel = r.model;
            impPersist();
            impScheduleRender();
            setStatus(`✅ ${r.model}: ${impAnsText(rec)}`);
            log('OK', 'IMPORT', `Giải câu import (${kindLabel(res.kind)}): ${impAnsText(rec)}`, { model: r.model, ms: r.ms });
        } catch (e) {
            setStatus('❌ ' + e.message);
            log('ERR', 'IMPORT', 'Giải câu import lỗi: ' + e.message);
        } finally {
            if (btn) btn.disabled = false;
            impSelect(impSelKey);
        }
    }

    async function impSubmit() {
        const rec = impStore.find(e => e.k === impSelKey);
        if (!rec) return setStatus('⚠️ Chọn 1 câu trước.');
        if (!rec.qid || rec.qid !== String(currentQuestionId || '')) {
            return setStatus('⚠️ Câu này không phải câu đang mở trên web — chỉ giải & copy được.');
        }
        if (rec.ans === undefined || rec.ans === null || rec.ans === '') return setStatus('⚠️ Chưa có đáp án — bấm 🤖 Giải câu chọn.');
        const kind = rec.ansKind || rec.kind;
        try {
            let ok = false;
            if (sendMode() === 'api') {
                const r = await sendAnswerSmart(kind, rec.ans, rec.qid);
                ok = !!(r && r.ok);
                if (ok) log('OK', 'SEND', 'Nộp đáp án import bằng REQUEST API');
            }
            if (!ok) {
                const ui = await applyAnswerOnPage(kind, rec.ans);
                ok = !!(ui && ui.ok);
                if (ok) log('OK', 'UI', 'Nộp đáp án import bằng BẤM TRÊN MÀN HÌNH');
                else log('WARN', 'UI', 'Không nộp được: ' + (ui && ui.why));
            }
            setStatus(ok ? '✅ Đã nộp đáp án lên web.' : '⚠️ Nộp không thành công — xem tab Log.');
        } catch (e) {
            setStatus('❌ ' + e.message);
            log('ERR', 'SEND', 'Nộp đáp án import lỗi: ' + e.message);
        }
    }

    async function impFromApi() {
        if (!getIdsFromUrl()) return impMsg('❌ Mở 1 câu hỏi trên web trước (URL .../practices/step/...).');
        impMsg('⏳ Đang lấy câu hỏi từ API trang...');
        try {
            const d = await fetchQuestion(currentQuestionId, true);
            const n = impAdd([d], 'API trang');
            currentQuestionData = d;
            const ds = document.getElementById('download-section');
            if (ds) ds.style.display = 'block';
            impMsg(n ? `✅ Đã thêm ${n} câu từ API trang.` : 'ℹ️ Câu này đã có trong danh sách.');
            log('OK', 'IMPORT', `Import từ API trang: +${n} câu`);
        } catch (e) {
            impMsg('❌ ' + e.message);
            log('ERR', 'IMPORT', 'Import API lỗi: ' + e.message);
        }
    }

    function impScanPageData() {
        const payloads = [];
        const seen = new Set();
        const take = (s, tag) => {
            if (!s || typeof s !== 'string' || s.length < 40 || s.length > 4e6) return;
            if (s.indexOf('dataStandard') < 0) return;
            if (seen.has(s)) return;
            seen.add(s);
            try { payloads.push({ tag, data: JSON.parse(s) }); } catch (e) { /* ignore */ }
        };
        try {
            for (let i = 0; i < sessionStorage.length; i++) {
                const k = sessionStorage.key(i);
                take(sessionStorage.getItem(k), 'session:' + k);
            }
        } catch (e) { /* ignore */ }
        try {
            for (let i = 0; i < localStorage.length; i++) {
                const k = localStorage.key(i);
                if (/^onluyen_/i.test(k)) continue;
                take(localStorage.getItem(k), 'local:' + k);
            }
        } catch (e) { /* ignore */ }
        const nd = document.getElementById('__NEXT_DATA__');
        if (nd && nd.textContent) take(nd.textContent, '__NEXT_DATA__');
        try { if (window.__NEXT_DATA__) payloads.push({ tag: 'window.__NEXT_DATA__', data: window.__NEXT_DATA__ }); } catch (e) { /* ignore */ }
        return payloads;
    }

    function impFromPage() {
        impMsg('⏳ Đang quét dữ liệu trang...');
        const payloads = impScanPageData();
        let all = [];
        for (const p of payloads) all = all.concat(impCollect(p.data));
        if (!all.length) {
            impMsg('❌ Không thấy câu hỏi nào trong dữ liệu trang. Thử 📡 API trang hoặc 📄 File .json.');
            log('WARN', 'IMPORT', `Quét dữ liệu trang: ${payloads.length} nguồn, 0 câu`);
            return;
        }
        const n = impAdd(all, 'Dữ liệu trang');
        impMsg(`✅ Quét ${payloads.length} nguồn — thêm ${n}/${all.length} câu.`);
        log('OK', 'IMPORT', `Quét dữ liệu trang: ${payloads.length} nguồn, ${all.length} câu, thêm ${n}`);
    }

    function impReadFile(file) {
        return new Promise((resolve, reject) => {
            const fr = new FileReader();
            fr.onload = () => resolve(String(fr.result || ''));
            fr.onerror = () => reject(new Error('Không đọc được file ' + file.name));
            fr.readAsText(file);
        });
    }

    async function impFromFiles(fileList) {
        const files = Array.from(fileList || []);
        if (!files.length) return;
        impMsg(`⏳ Đọc ${files.length} file...`);
        let all = [];
        let bad = 0;
        for (const f of files) {
            try {
                const text = await impReadFile(f);
                const json = JSON.parse(text);
                all = all.concat(impCollect(json));
            } catch (e) {
                bad++;
                log('WARN', 'IMPORT', `File ${f.name} lỗi: ${e.message}`);
            }
        }
        if (!all.length) { impMsg('❌ Không có câu hỏi hợp lệ trong file (cần JSON có dataStandard).'); return; }
        const n = impAdd(all, 'File JSON');
        impMsg(`✅ ${files.length} file — thêm ${n}/${all.length} câu${bad ? ` (${bad} file lỗi)` : ''}.`);
        log('OK', 'IMPORT', `Import file JSON: ${files.length} file, +${n} câu`);
    }

    function impFromPaste() {
        const ta = document.getElementById('imp-paste');
        const text = (ta && ta.value || '').trim();
        if (!text) return impMsg('❌ Chưa dán gì.');
        let json = null;
        try { json = JSON.parse(text); } catch (e) { return impMsg('❌ JSON không hợp lệ: ' + e.message); }
        const all = impCollect(json);
        if (!all.length) return impMsg('❌ JSON không chứa câu hỏi (cần dataStandard).');
        const n = impAdd(all, 'Dán JSON');
        impMsg(`✅ Đã thêm ${n}/${all.length} câu từ JSON dán vào.`);
        log('OK', 'IMPORT', `Import dán JSON: +${n} câu`);
    }

    function impExport() {
        if (!impStore.length) return impMsg('❌ Danh sách trống.');
        const items = impStore.map(e => ({
            index: e.idx, subject: e.subject, kind: e.kind, qid: e.qid,
            question: e.label, answer: impAnsText(e), answerRaw: e.ans === undefined ? null : e.ans,
            solvedAt: e.ansAt || null, source: e.src, data: e.data
        }));
        downloadJSON({ exportedAt: new Date().toISOString(), count: items.length, items }, `onluyen_import_${Date.now()}.json`);
        impMsg(`💾 Đã xuất ${items.length} câu.`);
    }

    // ---------- Gắn sự kiện ----------
    document.getElementById('imp-api').addEventListener('click', impFromApi);
    document.getElementById('imp-page').addEventListener('click', impFromPage);
    document.getElementById('imp-ocr').addEventListener('click', () => {
        setSourceMode('ocr');
        setTab('run');
        setStatus('📸 Đã chuyển sang chế độ chụp màn hình.');
        runPipelineOCR('tab Import');
    });
    document.getElementById('imp-file-btn').addEventListener('click', () => document.getElementById('imp-file').click());
    document.getElementById('imp-file').addEventListener('change', (e) => {
        impFromFiles(e.target.files);
        e.target.value = '';
    });
    document.getElementById('imp-paste-btn').addEventListener('click', () => {
        const w = document.getElementById('imp-paste-wrap');
        w.style.display = w.style.display === 'none' ? 'block' : 'none';
        if (w.style.display === 'block') document.getElementById('imp-paste').focus();
    });
    document.getElementById('imp-paste-ok').addEventListener('click', impFromPaste);
    document.getElementById('imp-paste-cancel').addEventListener('click', () => {
        document.getElementById('imp-paste-wrap').style.display = 'none';
    });
    document.getElementById('imp-solve').addEventListener('click', impSolve);
    document.getElementById('imp-submit').addEventListener('click', impSubmit);
    document.getElementById('imp-copy').addEventListener('click', async () => {
        const rec = impStore.find(e => e.k === impSelKey);
        if (!rec) return impMsg('❌ Chọn 1 câu trước.');
        const t = impAnsText(rec);
        if (!t) return impMsg('❌ Câu này chưa giải.');
        try {
            if (typeof GM_setClipboard === 'function') GM_setClipboard(t, 'text');
            else await navigator.clipboard.writeText(t);
        } catch (e) { /* ignore */ }
        impMsg('📋 Đã copy: ' + t.slice(0, 60));
    });
    document.getElementById('imp-export').addEventListener('click', impExport);
    document.getElementById('imp-del').addEventListener('click', () => {
        if (!impSelKey) return impMsg('❌ Chọn 1 câu trước.');
        impStore = impStore.filter(e => e.k !== impSelKey);
        impSelKey = null;
        impPersist();
        impScheduleRender();
        impMsg('🗑 Đã xoá câu đang chọn.');
    });
    document.getElementById('imp-clear').addEventListener('click', () => {
        if (!impStore.length) return;
        if (!confirm(`Xoá toàn bộ ${impStore.length} câu đã import?`)) return;
        impStore = [];
        impSelKey = null;
        impPersist();
        impScheduleRender();
        impMsg('🧹 Đã xoá toàn bộ danh sách.');
    });
    document.getElementById('imp-search').addEventListener('input', (e) => {
        const v = e.target.value;
        if (impSearchTimer) clearTimeout(impSearchTimer);
        impSearchTimer = setTimeout(() => { impQuery = v; impScheduleRender(); }, 180);
    });

    // Khôi phục tab đang dùng + render danh sách lần đầu
    setTab(localStorage.getItem(TAB_KEY) || 'run', false);
    impRender();
    log('INFO', 'APP', 'V11.1: 6 tab · model list .txt · import 5 nguồn · render lười + log 300 dòng');
})();
