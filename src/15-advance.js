// ==== MODULE HEADER ====
// MODULE: 15-advance.js
// Chuyển câu
// ------------------------------------------------------------
// Chọn & bấm nút chuyển câu, chặn bấm BỎ QUA khi chưa nộp, đồng bộ đáp án trước khi bấm, kết luận khi web không chịu chuyển.
// Điểm vào: clickNextQuestionButton()
// ==== END MODULE HEADER ====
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

