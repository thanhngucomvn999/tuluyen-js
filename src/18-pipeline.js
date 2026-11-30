// ==== MODULE HEADER ====
// MODULE: 18-pipeline.js
// Pipeline 1 câu
// ------------------------------------------------------------
// Luồng chính: tải câu → AI → đọc đáp án → bấm/nộp → chờ web sang câu → dự phòng API/SPA; chống chạy chồng, chống nộp trùng.
// Điểm vào: runPipeline()
// ==== END MODULE HEADER ====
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

