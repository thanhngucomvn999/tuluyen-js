// ==== MODULE HEADER ====
// MODULE: 11-ai-gemini.js
// Gọi Gemini
// ------------------------------------------------------------
// Gọi model song song (hedge), hạ cấp tham số khi 400, xử lý 429/503/quota, cắt model 404, đo thời gian.
// Điểm vào: askGemini(prompt, kind) → { text, model, ms }
// ==== END MODULE HEADER ====
    // ==========================================
    // 6. GEMINI AI (tối ưu tốc độ)
    // ==========================================
    function gmRequestAbortable(url, body, timeoutMs) {
        let req = null;
        const promise = new Promise((resolve, reject) => {
            const t0 = performance.now();
            req = GM_xmlhttpRequest({
                method: 'POST',
                url,
                headers: { 'Content-Type': 'application/json' },
                data: JSON.stringify(body),
                timeout: timeoutMs,
                onload: (r) => {
                    const ms = Math.round(performance.now() - t0);
                    let data = null;
                    try { data = JSON.parse(r.responseText); } catch (e) { data = null; }
                    if (r.status >= 200 && r.status < 300) {
                        resolve({ data, ms, status: r.status });
                        return;
                    }
                    const er = (data && data.error) || {};
                    const msg = er.message || `HTTP ${r.status}`;
                    const err = new Error(msg);
                    err.status = r.status;
                    err.ms = ms;
                    err.apiStatus = er.status || '';
                    err.detail = JSON.stringify(er).slice(0, 600);
                    reject(err);
                },
                onerror: () => reject(new Error('Lỗi mạng khi gọi Gemini')),
                ontimeout: () => reject(new Error(`Gemini timeout ${timeoutMs}ms`)),
                onabort: () => { const e = new Error('Huỷ (model khác trả lời trước)'); e.aborted = true; reject(e); }
            });
        });
        return { promise, abort() { try { if (req) req.abort(); } catch (e) { /* ignore */ } } };
    }

    function modelUrl(model, apiKey) {
        return `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent?key=${apiKey}`;
    }

    // KHÔNG để async: nơi gọi cần object { promise, abort } ngay lập tức để còn huỷ được request.
    // (Bản trước để async khiến mọi lần gọi trả về undefined -> cả dàn model báo lỗi vô cớ.)
    function callModelOnce(model, apiKey, body) {
        return gmRequestAbortable(modelUrl(model, apiKey), body, modelTimeout(model));
    }

    // Bộ tham số gửi Gemini, từ "tối ưu" đến "tối giản".
    // Model mới ăn thinkingConfig, model cũ trả 400 INVALID_ARGUMENT -> tự hạ cấp thay vì chết.
    const AI_PARAM_TIERS = [
        { id: 'think0', cfg: (n) => ({ temperature: 0.05, maxOutputTokens: n, candidateCount: 1, thinkingConfig: { thinkingBudget: 0 } }) },
        { id: 'plain', cfg: (n) => ({ temperature: 0.05, maxOutputTokens: n }) },
        { id: 'nohint', cfg: (n) => ({ maxOutputTokens: n }) },
        { id: 'bare', cfg: () => ({}) }
    ];

    function buildAiBody(prompt, maxTok, tier) {
        const t = AI_PARAM_TIERS[Math.min(tier || 0, AI_PARAM_TIERS.length - 1)];
        return {
            contents: [{ role: 'user', parts: [{ text: prompt }] }],
            generationConfig: t.cfg(maxTok)
        };
    }

    /** Ghép chữ trong candidates[0]; bỏ part "thought" (phần suy nghĩ nội bộ) để không lấy nhầm. */
    function extractText(cand) {
        if (!cand || !cand.content || !Array.isArray(cand.content.parts)) return '';
        return cand.content.parts
            .filter(p => p && !p.thought && typeof p.text === 'string')
            .map(p => p.text)
            .join('')
            .trim();
    }

    function firstCandidate(r) {
        return (r && r.data && r.data.candidates && r.data.candidates[0]) || null;
    }

    /**
     * Gọi 1 model, tự cứu các lỗi hay gặp (đúng mấy lỗi trong ảnh logs):
     *  - 400 INVALID_ARGUMENT   -> hạ cấp bộ tham số (bỏ thinkingConfig -> bỏ temperature -> body trần)
     *  - 429/500/503 high demand -> chờ 700ms rồi thử lại chính model đó 1 lần
     *  - rỗng + finish=MAX_TOKENS -> tăng hạn mức token (256 -> 1024) vì "thinking" ăn hết token
     *  - model chỉ trả phần "thought" -> bỏ qua, coi như rỗng
     */
    async function tryModelOnce(model, apiKey, prompt, maxTok, holder) {
        const t0 = performance.now();
        const call = (body) => {
            const req = callModelOnce(model, apiKey, body);
            holder.abort = req.abort;
            return req.promise;
        };
        const post = async (body) => {
            try {
                return await call(body);
            } catch (e) {
                if (e.aborted) throw e;
                const transient = e.status === 429 || e.status === 500 || e.status === 503 ||
                    /high demand|overload|unavailable|try again/i.test(e.message || '');
                if (!transient) throw e;
                log('WARN', 'AI', `${model}: ${e.status || ''} ${e.message} → chờ 700ms thử lại`);
                await sleep(700);
                return await call(body);
            }
        };

        let tier = 0;
        let r = null;
        while (tier < AI_PARAM_TIERS.length) {
            try {
                r = await post(buildAiBody(prompt, maxTok, tier));
                break;
            } catch (e) {
                if (e.aborted) throw e;
                if (e.status === 400 && tier < AI_PARAM_TIERS.length - 1) {
                    log('WARN', 'AI', `${model}: 400 ${e.apiStatus || ''} với bộ tham số "${AI_PARAM_TIERS[tier].id}" → hạ cấp`, { msg: e.message });
                    tier++;
                    continue;
                }
                throw e;
            }
        }
        if (!r) throw new Error('Không gọi được model');

        let cand = firstCandidate(r);
        let text = extractText(cand);

        // Rỗng vì MAX_TOKENS: token bị phần "suy nghĩ" ăn hết -> nới hạn mức rồi gọi lại
        const budgets = [Math.max(maxTok * 4, 256), 1024];
        for (let k = 0; k < budgets.length && !text; k++) {
            if (!cand || !/MAX_TOKENS/i.test(String(cand.finishReason || ''))) break;
            const bigger = budgets[k];
            log('WARN', 'AI', `${model}: rỗng do MAX_TOKENS (${maxTok}) → gọi lại với maxOutputTokens ${bigger}`);
            // bỏ thinkingConfig (tier 1) để phần suy nghĩ không chiếm hết token
            r = await post(buildAiBody(prompt, bigger, Math.max(tier, 1)));
            cand = firstCandidate(r);
            text = extractText(cand);
        }

        if (!cand) {
            const blocked = r && r.data && r.data.promptFeedback && r.data.promptFeedback.blockReason;
            throw new Error(blocked ? `Bị chặn nội dung (${blocked})` : 'Model trả về rỗng (không có candidates)');
        }
        if (!text) {
            const onlyThought = !!(cand.content && Array.isArray(cand.content.parts) && cand.content.parts.some(p => p && p.thought && p.text));
            throw new Error(onlyThought
                ? `Model chỉ trả phần suy nghĩ (finish=${cand.finishReason || '?'}), chưa ra đáp án`
                : `Model trả về rỗng (finish=${cand.finishReason || '?'})`);
        }

        const um = (r && r.data && r.data.usageMetadata) || {};
        const ms = Math.round(performance.now() - t0);
        return {
            text,
            model,
            ms,
            meta: {
                ms,
                promptChars: prompt.length,
                promptTokens: um.promptTokenCount,
                outTokens: um.candidatesTokenCount,
                totalTokens: um.totalTokenCount,
                finish: cand.finishReason
            }
        };
    }

    function orderedModels() {
        const manual = cfgModel.value.trim();
        // Danh sách người dùng import (tab Model) — thay cho bộ hard-code
        const base = [...new Set([...(manual ? [manual] : []), ...modelEnabled()])];
        const now = Date.now();
        const alive = base.filter(m => {
            const h = modelHealth.get(m);
            return !(h && h.until > now) && !isDeadModel(m);
        });
        const list = alive.length ? alive : base.slice();   // tất cả đều bị ban -> thử lại từ đầu

        // Xoay vòng giữa các model free đầu bảng để chia đều quota/ngày:
        // mỗi câu dùng 1 model khác nhau thay vì dồn hết vào model đầu rồi chết 429.
        if (!manual && list.length > 1) {
            const pool = Math.min(FREE_POOL_SIZE, list.length);
            const rot = modelRR++ % pool;
            if (rot > 0) list.push(...list.splice(0, rot));
        }
        return list;
    }

    /** Đọc "Please retry in 16h19m32.9s" trong lỗi 429 -> ms cần nghỉ. */
    function parseRetryMs(msg) {
        const s = String(msg || '');
        let ms = 0;
        const hms = s.match(/retry in\s+(?:(\d+)h)?(?:(\d+)m)?(?:([\d.]+)s)?/i);
        if (hms && (hms[1] || hms[2] || hms[3])) {
            ms = (Number(hms[1] || 0) * 3600 + Number(hms[2] || 0) * 60 + Number(hms[3] || 0)) * 1000;
        }
        if (!ms) {
            const sec = s.match(/"retryDelay"\s*:\s*"?(\d+(?:\.\d+)?)s/i);
            if (sec) ms = Number(sec[1]) * 1000;
        }
        return ms > 0 ? ms : 0;
    }

    function markModelFail(model, err) {
        const prev = modelHealth.get(model) || { fails: 0 };
        const fails = prev.fails + 1;
        const msg = (err && err.message) || '';
        let ban = 0;
        let why = '';

        const quota = err && err.status === 429 && /quota|exceeded|resource_exhausted|requests per/i.test(msg);
        if (quota) {
            // Hết quota free: Google báo chính xác khi nào có lại -> khoá đúng chừng đó,
            // không thử lại vô ích (bản cũ nghỉ 90s rồi thử lại, spam 429 liên tục).
            const wait = parseRetryMs(msg);
            ban = Math.min(Math.max(wait || 6 * 3600 * 1000, 5 * 60 * 1000), 24 * 3600 * 1000);
            why = 'hết quota, chờ ' + fmtDur(ban);
        } else if (err && err.status === 429) {
            ban = MODEL_BAN_MS;
            why = 'bị giới hạn tần suất';
        } else if (err && err.status === 503) {
            ban = 45 * 1000;
            why = 'quá tải (high demand)';
        } else if (err && err.status === 404) {
            ban = 24 * 3600 * 1000;
            why = 'model không tồn tại với key này';
            // Nhớ luôn 7 ngày: model "ma" trong list (tên sai/đã khai tử) không thử lại nữa.
            DEAD_MODELS.set(model, Date.now() + DEAD_TTL);
            saveDeadModels();
        } else if (err && err.status === 400) {
            ban = 30 * 60 * 1000;
            why = 'tham số không hợp lệ';
        } else if (/timeout/i.test(msg)) {
            // Quá thời gian chờ chưa chắc model chết (model free lúc cao điểm rất chậm)
            // -> chỉ nghỉ ngắn để nhường lượt cho model khác, không đánh chết cả phút.
            ban = 15000;
            why = 'quá thời gian chờ';
        } else if (/MAX_TOKENS|suy nghĩ/i.test(msg)) {
            ban = MODEL_BAN_MS * 2;
            why = 'token bị phần suy nghĩ ăn hết';
        }

        modelHealth.set(model, { fails, until: ban ? Date.now() + ban : 0, lastErr: msg });
        if (ban) log('WARN', 'AI', `Nghỉ ${model}: ${why} (${fmtDur(ban)}) — ${msg.slice(0, 140)}`);
    }

    function fmtDur(ms) {
        const s = Math.round(ms / 1000);
        if (s < 60) return s + 's';
        if (s < 3600) return Math.round(s / 60) + ' phút';
        return (s / 3600).toFixed(1) + ' giờ';
    }

    /** Model đang dùng được tiếp theo (để hiện lên panel cho dễ nhìn). */
    function currentModelHint() {
        const list = orderedModels();
        const down = [...modelHealth.entries()].filter(([, h]) => h.until > Date.now());
        return { first: list[0], downCount: down.length };
    }

    /**
     * Gọi AI: model 1 chạy trước, sau HEDGE_MS mà chưa xong thì bắn thêm model 2 song song.
     * Model nào trả lời trước thì lấy, huỷ cái còn lại -> không phải chờ 5 model nối tiếp như bản cũ.
     */
    async function askGemini(prompt, kind) {
        const apiKey = cfgKey.value.trim();
        if (!apiKey) throw new Error('Chưa nhập Gemini API Key!');

        // Trắc nghiệm chỉ cần 1 chữ cái, nhưng để 128 vì model đời mới có thể "nghĩ" trước khi trả lời
        const maxTok = kind === 'choice' ? 128 : (kind === 'truefalse' ? 200 : 512);
        const models = orderedModels();
        let nextIdx = 0;
        let done = false;
        let lastErr = null;
        const inflight = new Map();
        let hedgeTimer = null;
        let budgetTimer = null;

        return new Promise((resolve, reject) => {
            const cleanup = () => {
                if (hedgeTimer) { clearInterval(hedgeTimer); hedgeTimer = null; }
                if (budgetTimer) { clearTimeout(budgetTimer); budgetTimer = null; }
            };
            const abortAll = () => {
                for (const [, h] of inflight) { try { if (h.abort) h.abort(); } catch (e) { /* ignore */ } }
                inflight.clear();
            };
            const finishOk = (res) => {
                if (done) return;
                done = true;
                cleanup();
                abortAll();
                log('OK', 'AI', `${res.model} → ${res.text.replace(/\s+/g, ' ').slice(0, 60)}`, res.meta);
                resolve(res);
            };
            const finishFail = (err) => {
                if (done) return;
                done = true;
                cleanup();
                abortAll();
                reject(err || new Error('Tất cả model đều thất bại'));
            };

            const launch = () => {
                if (done || nextIdx >= models.length) return;
                const model = models[nextIdx++];
                if (inflight.has(model)) return;
                const holder = { abort: null };
                inflight.set(model, holder);
                setStatusSub(`⏳ ${model}...`);

                tryModelOnce(model, apiKey, prompt, maxTok, holder).then(res => {
                    inflight.delete(model);
                    modelHealth.delete(model);
                    finishOk(res);
                }).catch(err => {
                    inflight.delete(model);
                    if (done) return;
                    lastErr = err;
                    if (!err.aborted) markModelFail(model, err);
                    log('ERR', 'AI', `${model} lỗi: ${err.message}`, {
                        status: err.status || null,
                        api: err.apiStatus || null,
                        ms: err.ms || null,
                        detail: err.detail || null
                    });
                    if (nextIdx >= models.length && inflight.size === 0) finishFail(lastErr);
                    else launch();
                });
            };

            launch();
            hedgeTimer = setInterval(() => {
                if (done) return;
                if (inflight.size < getParallel() && nextIdx < models.length) launch();
            }, getHedgeMs());
            budgetTimer = setTimeout(() => finishFail(lastErr || new Error('Hết thời gian chờ AI')), getAiBudget());
        });
    }

