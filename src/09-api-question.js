// ==== MODULE HEADER ====
// MODULE: 09-api-question.js
// API lấy câu hỏi
// ------------------------------------------------------------
// GET /questions/detail/{practiceId}/{qid} + cache câu hỏi + kiểm tra server đã ghi nhận đáp án chưa.
// Dùng bởi 12-question-model.js, 18-pipeline.js, 10-submit-answer.js
// ==== END MODULE HEADER ====
    // ==========================================
    // 5. API ONLUYEN
    // ==========================================
    async function fetchQuestion(qid, force) {
        const id = qid || currentQuestionId;
        const cacheKey = `${currentPracticeId}:${id}`;
        const cached = qCache.get(cacheKey);
        if (!force && cached && Date.now() - cached.at < Q_CACHE_TTL) {
            log('INFO', 'API', `Dùng cache câu ${String(id).slice(0, 8)} (${Date.now() - cached.at}ms)`);
            return cached.data;
        }
        const token = findBearerToken();
        if (!token) throw new Error('Không tìm thấy Token. Hãy F5 trang!');

        const t0 = performance.now();
        const url = `https://api-elb.onluyen.vn/api/practice/v2/questions/detail/${currentPracticeId}/${id}`;
        const { res, body, ms } = await fetchT(url, {
            method: 'GET',
            headers: { 'Accept': 'application/json', 'Authorization': `Bearer ${token}` }
        }, API_TIMEOUT);

        if (res.status === 401 || res.status === 403) {
            tokenCache = { v: null, exp: 0 };
            throw new Error(`Token hết hạn (HTTP ${res.status}) — F5 trang rồi thử lại.`);
        }
        if (!res.ok) throw new Error(`Lỗi HTTP: ${res.status}`);

        let data = null;
        try { data = JSON.parse(body); } catch (e) { throw new Error('API trả về không phải JSON'); }
        if (!data || !data.dataStandard) throw new Error('API không trả về dataStandard (dữ liệu rỗng hoặc sai ID).');

        cacheSet(qCache, cacheKey, { data, at: Date.now() }, 120);
        log('INFO', 'API', 'GET detail', `Câu ${String(id).slice(0, 8)} — ${ms}ms, ${Math.round(body.length / 1024)}KB`, { ms: Math.round(performance.now() - t0) });
        return data;
    }

    const ANSWERED_TTL = 3000;
    async function isAnsweredOnServer(qid, useCache) {
        const id = qid || currentQuestionId;
        if (useCache !== false) {
            const p = pollInfo.get(id);
            if (p && Date.now() - p.at < ANSWERED_TTL) return p.result;
        }
        const t0 = performance.now();
        try {
            const data = await fetchQuestion(id);
            const ds = data.dataStandard || {};
            const status = Number(ds.status);
            const optIds = Array.isArray(ds.userOptionId) ? ds.userOptionId : [];
            const optTexts = Array.isArray(ds.userOptionText) ? ds.userOptionText : [];
            const hasText = optTexts.some(t => String(t === null || t === undefined ? '' : t).trim() !== '');
            let result = false;
            if (status === 2 || status === 3) result = true;
            else if (optIds.length > 0) result = true;
            else if (hasText) result = true;
            pollInfo.set(id, { at: Date.now(), result });
            log('INFO', 'API', `Trạng thái câu ${String(id).slice(0, 8)}: ${result ? 'ĐÃ nộp' : 'CHƯA nộp'} (status=${ds.status}) — ${Math.round(performance.now() - t0)}ms`);
            return result;
        } catch (e) {
            log('WARN', 'API', 'Không kiểm tra được trạng thái: ' + e.message);
            return null;
        }
    }

