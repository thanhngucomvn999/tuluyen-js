// ==== MODULE HEADER ====
// MODULE: 02-state.js
// Trạng thái dùng chung
// ------------------------------------------------------------
// Biến trạng thái: câu đang mở, cache câu/đáp án (có giới hạn), failCount, cờ pipeline, cooldown, modelHealth...
// Mọi module đọc/ghi các biến này.
// ==== END MODULE HEADER ====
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

