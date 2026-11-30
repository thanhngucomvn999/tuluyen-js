// ==== MODULE HEADER ====
// MODULE: 20-url-watch.js
// Theo dõi URL (SPA)
// ------------------------------------------------------------
// Bắt sự kiện đổi URL của SPA để cập nhật câu hiện tại mà không reload trang.
// Gọi 07-utils.js + 19-watchdog.js
// ==== END MODULE HEADER ====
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

