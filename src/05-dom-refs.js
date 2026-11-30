// ==== MODULE HEADER ====
// MODULE: 05-dom-refs.js
// Tham chiếu DOM
// ------------------------------------------------------------
// Lấy các element của panel (cfgKey, status, answerSection, logPanelEl...).
// Bắt buộc chạy SAU 04-ui-panel.js.
// ==== END MODULE HEADER ====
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

