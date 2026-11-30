// ==== MODULE HEADER ====
// MODULE: 01-config-models.js
// Danh sách model
// ------------------------------------------------------------
// Bộ model mặc định (SEED_MODELS), lưu/đọc list model trong localStorage, bộ lọc model "chết" (404) 7 ngày, xoay vòng quota.
// Dùng bởi: 11-ai-gemini.js, 23-model-ui.js
// ==== END MODULE HEADER ====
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

