// ==== MODULE HEADER ====
// MODULE: 19-watchdog.js
// Watchdog tự chạy
// ------------------------------------------------------------
// Vòng quét tự động khi bật "Tự động": phát hiện câu mới, tự giải, tự mở khoá khi kẹt.
// Gọi 18-pipeline.js
// ==== END MODULE HEADER ====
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

