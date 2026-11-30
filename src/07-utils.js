// ==== MODULE HEADER ====
// MODULE: 07-utils.js
// Tiện ích
// ------------------------------------------------------------
// Đọc practiceId/stepId từ URL, tìm Bearer token, fetch có timeout, sleep, chuẩn hoá chuỗi.
// Nền tảng cho toàn bộ tool.
// ==== END MODULE HEADER ====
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

