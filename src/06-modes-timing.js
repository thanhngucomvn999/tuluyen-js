// ==== MODULE HEADER ====
// MODULE: 06-modes-timing.js
// Chế độ & thời gian
// ------------------------------------------------------------
// Chế độ nguồn (API/OCR), chế độ nộp (bấm/API), preset thời gian, số model song song, timeout.
// Dùng bởi 11-ai-gemini.js, 18-pipeline.js, 16-ocr-mode.js
// ==== END MODULE HEADER ====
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

