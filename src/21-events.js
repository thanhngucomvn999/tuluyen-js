// ==== MODULE HEADER ====
// MODULE: 21-events.js
// Sự kiện nút trên panel
// ------------------------------------------------------------
// Gắn sự kiện cho các nút: Import, Chạy, Tự động, Kiểm tra, Copy log, lưu cấu hình...
// Gọi 18/17/16 module
// ==== END MODULE HEADER ====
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
