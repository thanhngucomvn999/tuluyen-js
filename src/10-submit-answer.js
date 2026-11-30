// ==== MODULE HEADER ====
// MODULE: 10-submit-answer.js
// Nộp đáp án (API) + bấm có kiểm tra
// ------------------------------------------------------------
// Dựng payload đúng 9 khoá như web (dataOptionId / dataOptionText), POST /sendanswer, xác minh lại với server, chuyển câu bằng SPA, bấm lựa chọn/Đúng-Sai CÓ KIỂM TRA (đúng lựa chọn, đúng số hàng), hook bắt payload thật của web.
// Điểm vào: sendAnswerSmart(), applyAnswerOnPage(), clickChoiceVerified()
// ==== END MODULE HEADER ====
    // ==========================================
    // 5b. GỬI ĐÁP ÁN — ĐÚNG payload web thật gửi (chụp từ Network)
    // ==========================================
    // app.onluyen.vn POST /api/practice/v2/questions/sendanswer với ĐÚNG 9 khóa:
    // {
    //   stepId: "<id câu hiện tại — đoạn cuối URL>",
    //   problemId: "<id đề>",
    //   dataOptionId: [1],          // TRẮC NGHIỆM: id lựa chọn      | dataOptionText: []
    //   dataOptionText: [],         // ĐÚNG/SAI: ["true","false","true","true"] (đúng thứ tự từng ý)
    //                               // ĐIỀN ĐÁP ÁN: ["2"]            (textAnswer vẫn để "")
    //   isSkip: false,
    //   lang: "vi",
    //   studentDoRight: null,
    //   testId: "",
    //   textAnswer: ""
    // }
    // Server trả: status 1, isAccessStepNext: true, nextStepId: "..." + practice.correctAnswer tăng.
    // => Nộp thẳng bằng API (không cần bấm nút web), sang câu bằng nextStepId.
    const SENDANSWER_URL = 'https://api-elb.onluyen.vn/api/practice/v2/questions/sendanswer';

    let pendingNext = null;              // { qid, nextStepId } — server trả về sau khi nhận đáp án
    const realSamples = [];              // payload THẬT của web (học format + problemId)
    const problemIdByStep = new Map();   // stepId -> problemId (học từ API / payload thật / DOM)

    /** problemId của câu đang mở: API detail -> payload web bắt được -> DOM data-*. */
    function resolveProblemId(qid) {
        const stepId = String(qid || currentQuestionId || '');
        const isCurrent = stepId === String(currentQuestionId || '');
        // ① Dữ liệu câu đang mở (chỉ dùng khi hỏi đúng câu hiện tại)
        if (isCurrent && currentQuestionData) {
            const data = currentQuestionData;
            const ds = data.dataStandard || {};
            const candidates = [
                ds.problemId, ds.idProblem, ds.problem_id,
                ds.problem && (ds.problem.id || ds.problem._id),
                data.problemId, data.idProblem,
                data.data && data.data.problemId
            ];
            for (const c of candidates) {
                if (c !== undefined && c !== null && String(c).trim() !== '') {
                    problemIdByStep.set(stepId, String(c));
                    return String(c);
                }
            }
        }
        // ② Đã học được từ payload thật của web
        for (let i = realSamples.length - 1; i >= 0; i--) {
            const b = realSamples[i] && realSamples[i].body;
            if (b && b.problemId && String(b.stepId || '') === stepId) {
                problemIdByStep.set(stepId, String(b.problemId));
                return String(b.problemId);
            }
        }
        if (problemIdByStep.has(stepId)) return problemIdByStep.get(stepId);
        for (const sel of ['[data-problem-id]', '[data-problemid]', '[data-problem]']) {
            const el = document.querySelector(sel);
            if (!el) continue;
            const v = el.getAttribute('data-problem-id') || el.getAttribute('data-problemid') || el.getAttribute('data-problem');
            if (v) { problemIdByStep.set(stepId, String(v)); return String(v); }
        }
        return '';
    }

    /** Học problemId từ payload thật của web (hook bắt được) để lần sau khỏi đoán. */
    function learnFromPayload(p) {
        try {
            if (p && p.stepId && p.problemId) problemIdByStep.set(String(p.stepId), String(p.problemId));
        } catch (e) { /* ignore */ }
    }

    /**
     * Chỉ khi THIẾU problemId mới đọc detail 1 lần để lấy — payload JSON bắt buộc phải có.
     * (chế độ chụp màn hình không gọi API onluyen, nhưng riêng khóa này thiếu thì server từ chối)
     */
    async function ensureProblemId(qid) {
        const stepId = String(qid || currentQuestionId || '');
        const had = resolveProblemId(stepId);
        if (had) return had;
        if (!findBearerToken()) return '';
        try {
            log('INFO', 'SEND', 'Chưa có problemId → đọc detail 1 lần (cần cho payload JSON)');
            const data = await fetchQuestion(stepId, true);
            const ds = (data && data.dataStandard) || {};
            const cand = [ds.problemId, ds.idProblem, ds.problem && (ds.problem.id || ds.problem._id), data.problemId];
            for (const c of cand) {
                if (c !== undefined && c !== null && String(c).trim() !== '') {
                    problemIdByStep.set(stepId, String(c));
                    log('OK', 'SEND', 'Đã lấy problemId: ' + String(c).slice(0, 14));
                    break;
                }
            }
        } catch (e) {
            log('WARN', 'SEND', 'Không đọc được detail để lấy problemId: ' + e.message);
        }
        return resolveProblemId(stepId) || '';
    }

    /**
     * Kiểm tra TRƯỚC khi nộp: payload có đúng 9 khóa, có stepId/problemId, đáp án có ruột không.
     * Trả { ok, issues[], payload, problemId, stepId } — issues rỗng = nộp được.
     */
    function preflightSubmit(kind, answer, qid) {
        const issues = [];
        const stepId = String(qid || currentQuestionId || '');
        if (!stepId) issues.push('thiếu stepId (URL chưa đúng dạng /practices/step/...)');
        if (!findBearerToken()) issues.push('không thấy token đăng nhập — F5 trang');
        let payload = null;
        try {
            payload = buildSendPayload(kind, answer, stepId);
        } catch (e) {
            issues.push(e.message);
        }
        if (payload) {
            const keys = Object.keys(payload);
            if (keys.length !== 9) issues.push('payload có ' + keys.length + ' khóa (web gửi 9)');
            if (kind === 'text' && !payload.dataOptionText.some(v => String(v).trim() !== '')) issues.push('đáp án điền đang trống');
            if (kind === 'truefalse') {
                const need = tfRowCount();
                if (!payload.dataOptionText.length) issues.push('chưa có đáp án Đúng/Sai');
                else if (need >= 2 && payload.dataOptionText.length !== need) issues.push(`đáp án Đúng/Sai có ${payload.dataOptionText.length} ý nhưng web có ${need} hàng`);
            }
            if (kind === 'choice' && !payload.dataOptionId.length) issues.push('không có idOption cho trắc nghiệm');
            if (!payload.problemId) issues.push('chưa có problemId');
        }
        return { ok: !issues.length, issues, payload, problemId: resolveProblemId(stepId), stepId };
    }

    /**
     * CÂU TRẢ LỜI NGẮN — gửi y như web: dataOptionText = ["đáp án"] (nhiều ô -> nhiều phần tử).
     * Dùng chung submitAnswerToServer + verifyRecordedOnServer (gửi lỗi thì gửi lại 1 lần).
     */
    async function sendTextAnswerViaJson(answers, qid) {
        const list = (Array.isArray(answers) ? answers : [answers])
            .map(v => String(v == null ? '' : v).trim());
        if (!list.some(Boolean)) return { ok: false, why: 'đáp án rỗng' };
        await ensureProblemId(qid);
        const pf = preflightSubmit('text', list, qid);
        if (pf.issues.length) log('WARN', 'SEND', 'Trước khi nộp: ' + pf.issues.join(' · '), { issues: pf.issues, payload: pf.payload });
        if (!findBearerToken()) return { ok: false, why: 'không thấy token đăng nhập' };
        const r = await sendAnswerSmart('text', list, qid);
        if (!r || !r.ok) return { ok: false, why: (r && r.error) || 'server không nhận' };
        return { ok: true, payload: r.payload, nextStepId: r.nextStepId, verify: r.verify };
    }

    /**
     * Dựng payload ĐÚNG format web:
     *  - choice    -> dataOptionId: [id], dataOptionText: []
     *  - truefalse -> dataOptionId: [],   dataOptionText: ["true","false",...]
     *  - text      -> dataOptionId: [],   dataOptionText: ["<đáp án>"]
     */
    function buildSendPayload(kind, answer, qid) {
        const stepId = String(qid || currentQuestionId || '');
        const payload = {
            stepId,
            problemId: resolveProblemId(stepId),
            dataOptionId: [],
            dataOptionText: [],
            isSkip: false,
            lang: 'vi',
            studentDoRight: null,
            testId: '',
            textAnswer: ''
        };

        if (kind === 'truefalse') {
            const list = Array.isArray(answer) ? answer : [answer];
            payload.dataOptionText = list.map(v => {
                const s = String(v == null ? '' : v).trim().toLowerCase();
                return (s === 'true' || s === 'đ' || s === 'đúng' || s === 'd' || s === 't') ? 'true' : 'false';
            });
        } else if (kind === 'text') {
            // Gửi y như web: 1 ô -> ["đáp án"], nhiều ô -> mỗi ô một phần tử.
            const list = (Array.isArray(answer) ? answer : [answer])
                .map(v => String(v == null ? '' : v).trim());
            payload.dataOptionText = list.length ? list : [''];
        } else {
            const ids = toOptionIds(answer);
            if (!ids.length) throw new Error('Đáp án trắc nghiệm không có id lựa chọn');
            payload.dataOptionId = ids;
        }
        return payload;
    }

    /**
     * Quy đáp án trắc nghiệm về ĐÚNG id lựa chọn (dataOptionId của web là idOption, vd [1]).
     *  - value đã là idOption  -> dùng luôn
     *  - value là chỉ số 0-based (A=0) -> đổi sang idOption
     *  - API không có idOption -> lấy chỉ số + 1
     */
    function toOptionIds(answer) {
        const opts = getOptions(currentQuestionData);
        const valid = opts.map(o => Number(o.idOption)).filter(n => Number.isFinite(n));
        const raw = Array.isArray(answer) ? answer : [answer];

        const asIds = raw.map(v => Number(v)).filter(n => Number.isFinite(n) && valid.indexOf(n) !== -1);
        if (asIds.length) return asIds;

        const first = Number(raw[0]);
        if (!Number.isFinite(first)) return [];
        if (opts[first]) {
            const idv = Number(opts[first].idOption);
            return [Number.isFinite(idv) ? idv : first + 1];
        }
        return [valid.length ? first : first + 1];
    }

    /** POST đáp án lên /sendanswer. Trả { ok, json, nextStepId, payload }; ném lỗi khi server KHÔNG nhận. */
    async function submitAnswerToServer(kind, answer, qid) {
        const stepId = String(qid || currentQuestionId || '');
        const payload = buildSendPayload(kind, answer, stepId);

        const token = findBearerToken();
        if (!token) throw new Error('Không tìm thấy Token. Hãy F5 trang!');
        if (!payload.problemId) log('WARN', 'SEND', 'Không thấy problemId của câu này — vẫn gửi (server có thể từ chối).');

        const { res, body, ms } = await fetchT(SENDANSWER_URL, {
            method: 'POST',
            headers: {
                'Accept': 'application/json, text/plain, */*',
                'Content-Type': 'application/json',
                'Authorization': `Bearer ${token}`
            },
            body: JSON.stringify(payload)
        }, API_TIMEOUT);

        let json = null;
        try { json = JSON.parse(body); } catch (e) { json = null; }

        const nextStepId = (json && (json.nextStepId || (json.dataStandard && json.dataStandard.nextStepId))) || '';
        if (nextStepId) pendingNext = { qid: stepId, nextStepId };

        const accepted = !!(res.ok && json && !json.error &&
            (Number(json.status) === 1 || nextStepId || json.isAccessStepNext === true));

        const pretty = kind === 'truefalse'
            ? (payload.dataOptionText.map(v => v === 'true' ? 'Đ' : 'S').join('') || '(rỗng)')
            : (kind === 'text' ? payload.dataOptionText.map(v => '"' + v + '"').join(' + ') : 'ID ' + payload.dataOptionId.join(', '));

        if (!accepted) {
            log('ERR', 'SEND', `Server KHÔNG nhận đáp án (HTTP ${res.status}) — ${ms}ms`, {
                payload, response: json || String(body || '').slice(0, 500)
            });
            throw new Error(`Server không nhận đáp án: ${(json && (json.message || json.messageCode)) || ('HTTP ' + res.status)}`);
        }

        log('OK', 'SEND', `Server ĐÃ nhận ${kindLabel(kind)} ${pretty} — ${ms}ms` +
            (nextStepId ? ` | nextStepId=${String(nextStepId).slice(0, 12)}` : ' | (không có nextStepId)'), {
            payload,
            nextStepId: nextStepId || null,
            status: json && json.status,
            choPhepChuyen: json && json.isAccessStepNext,
            practice: json && json.practice ? {
                correct: json.practice.correctAnswer,
                wrong: json.practice.inCorrectAnswer,
                total: json.practice.totalQuestion,
                percent: json.practice.percentComplete
            } : null
        });
        return { ok: true, json, nextStepId: nextStepId || null, payload };
    }

    /** Đọc lại detail để xác nhận server ĐÃ ghi nhận (status 2/3, hoặc có userOptionId / userOptionText). */
    async function verifyRecordedOnServer(stepId) {
        try {
            const data = await fetchQuestion(stepId, true);
            const ds = (data && data.dataStandard) || {};
            const status = Number(ds.status);
            const ids = Array.isArray(ds.userOptionId) ? ds.userOptionId : [];
            const texts = Array.isArray(ds.userOptionText) ? ds.userOptionText : [];
            const answered = status === 2 || status === 3 || ids.length > 0 ||
                texts.some(t => String(t == null ? '' : t).trim() !== '');
            return { answered, status, ids, texts };
        } catch (e) {
            return { answered: null, error: e.message };
        }
    }

    /**
     * Nộp đáp án cho CẢ 3 dạng câu bằng API (trắc nghiệm dùng dataOptionId).
     * Có xác minh lại với server: trả OK mà detail chưa ghi nhận -> gửi lại 1 lần, vẫn không được thì báo lỗi.
     */
    async function sendAnswerSmart(kind, answer, qid) {
        const stepId = String(qid || currentQuestionId || '');
        try {
            const r = await submitAnswerToServer(kind, answer, stepId);
            const v = await verifyRecordedOnServer(stepId);
            if (v.answered === false) {
                log('WARN', 'SEND', 'Server trả OK nhưng detail CHƯA ghi nhận đáp án — gửi lại 1 lần...', { verify: v });
                await sleep(600);
                const r2 = await submitAnswerToServer(kind, answer, stepId);
                const v2 = await verifyRecordedOnServer(stepId);
                if (v2.answered === false) {
                    throw new Error('Server trả OK nhưng chưa ghi nhận đáp án — kiểm tra câu này bằng tay');
                }
                return Object.assign({}, r2, { verify: v2 });
            }
            if (v.answered === true) log('OK', 'SEND', `Xác nhận server đã ghi nhận đáp án (status=${v.status})`);
            return Object.assign({}, r, { verify: v });
        } catch (e) {
            log('WARN', 'SEND', `Gửi API lỗi (${e.message}) — chuyển sang nộp bằng nút trên web`);
            return { ok: false, via: 'ui', error: e.message };
        }
    }

    // Dùng tay trong Console khi cần kiểm tra:
    //   OL.info()                                     -> câu hiện tại, stepId, problemId, dạng câu
    //   OL.payload('choice', 2)                       -> xem payload sẽ gửi
    //   OL.send('choice', 2)
    //   OL.send('truefalse', ['true','false','true','true'])
    //   OL.send('text', '2')
    window.OL = {
        info() {
            const opts = getOptions(currentQuestionData);
            return {
                practiceId: currentPracticeId,
                stepId: currentQuestionId,
                problemId: resolveProblemId(currentQuestionId),
                kind: currentQuestionData ? detectKind(currentQuestionData) : null,
                options: opts.map((o, i) => ({ index: i, idOption: o.idOption, text: optionContent(o).slice(0, 60) })),
                lastPayloadFromWeb: realSamples.length ? realSamples[realSamples.length - 1].body : null
            };
        },
        payload(kind, answer) { return buildSendPayload(kind, answer, currentQuestionId); },
        post(kind, answer) { return submitAnswerToServer(kind, answer, currentQuestionId); },
        send(kind, answer) { return sendAnswerSmart(kind, answer, currentQuestionId); },
        verify() { return verifyRecordedOnServer(currentQuestionId); }
    };

    /**
     * Sang câu kế tiếp theo nextStepId — DÙNG SPA (pushState + popstate), KHÔNG reload trang.
     * Tuyệt đối không dùng location.assign / location.reload / location.href = ... nữa:
     * mỗi lần reload là mất panel, mất log, mất state và script phải khởi động lại từ đầu.
     */
    function spaGotoStep(stepId) {
        if (!stepId) return false;
        const parts = location.pathname.split('/').filter(Boolean);
        if (parts[0] !== 'practices' || parts[1] !== 'step') return false;
        if (parts[parts.length - 1] === String(stepId)) return false;
        parts[parts.length - 1] = String(stepId);
        const url = '/' + parts.join('/') + location.search;
        log('INFO', 'NEXT', 'Chuyển câu bằng SPA (không reload): ' + String(stepId).slice(0, 12));
        try {
            history.pushState({}, '', url);
        } catch (e) {
            log('WARN', 'NEXT', 'pushState lỗi: ' + e.message);
            return false;
        }
        // React Router nghe popstate -> tự render câu mới (không tải lại trang)
        try { window.dispatchEvent(new PopStateEvent('popstate', { state: {} })); } catch (e) { /* ignore */ }
        try { window.dispatchEvent(new Event('popstate')); } catch (e) { /* ignore */ }
        return true;
    }

    /**
     * Chốt chặn reload #2: link nội bộ dạng <a href="/practices/..."> khi bấm sẽ khiến trình duyệt
     * tải lại cả trang. Bắt ở capture, chặn mặc định rồi tự đổi URL bằng SPA (pushState).
     * Chỉ áp dụng cho link cùng origin + đường dẫn /practices/..., bấm chuột trái, không giữ phím phụ.
     */
    function installReloadGuard() {
        if (window.__olNavGuard) return;
        window.__olNavGuard = true;
        document.addEventListener('click', (ev) => {
            try {
                if (ev.defaultPrevented || ev.button !== 0 || ev.metaKey || ev.ctrlKey || ev.shiftKey || ev.altKey) return;
                const a = ev.target && ev.target.closest ? ev.target.closest('a[href]') : null;
                if (!a) return;
                const u = new URL(a.getAttribute('href'), location.href);
                if (u.origin !== location.origin) return;
                if (!/^\/practices\//.test(u.pathname)) return;
                if (u.pathname === location.pathname && u.search === location.search) return;
                ev.preventDefault();
                ev.stopPropagation();
                log('INFO', 'NEXT', 'Chặn link gây reload → chuyển câu bằng SPA: ' + u.pathname.slice(0, 60));
                history.pushState({}, '', u.pathname + u.search);
                try { window.dispatchEvent(new PopStateEvent('popstate', { state: {} })); } catch (e) { /* ignore */ }
            } catch (e) { /* ignore */ }
        }, true);
    }

    /** Bấm 1 phần tử trên trang: click chuẩn (React nghe được), trả về phần tử đã bấm. */
    function clickOnPage(el) {
        const target = closestClickable(el) || el;
        if (!target) return null;
        nativeClick(target);
        return target;
    }

    // ---------- BẤM CÓ KIỂM TRA (V12.1) ----------
    const SELECTED_HINT = /(selected|checked|active|chosen|is-checked|is-selected|ant-radio-checked|Mui-checked|highlight|focus)/i;

    /** "Dấu vết đã chọn" của 1 lựa chọn — so trước/sau khi bấm để biết cú bấm có ăn không. */
    function choiceState(el) {
        if (!el) return '';
        const bits = [];
        let cur = el;
        for (let i = 0; i < 3 && cur; i++) {
            if (cur.getAttribute) {
                bits.push(cur.getAttribute('aria-checked') || '');
                bits.push(cur.getAttribute('aria-selected') || '');
                bits.push(cur.getAttribute('data-checked') || '');
                bits.push(cur.getAttribute('data-selected') || '');
            }
            const cls = String(cur.className || '');
            if (cls) bits.push((cls.match(SELECTED_HINT) || ['']).join(','));
            const inp = cur.querySelector && cur.querySelector('input[type="radio"], input[type="checkbox"]');
            if (inp) bits.push(inp.checked ? 'checked' : 'unchecked');
            cur = cur.parentElement;
        }
        return bits.join('|');
    }

    /**
     * Lựa chọn nào ĐANG được chọn trên web (0-based, đúng thứ tự option của API)?
     * -1 = không đọc được (không có radio chuẩn) -> chỉ so được "có đổi trạng thái hay chưa".
     */
    function selectedChoiceIndex(nOpt) {
        const n = Number(nOpt) || 0;
        if (n <= 0) return -1;
        const radios = [];
        const rl = document.querySelectorAll('input[type="radio"], input[type="checkbox"]');
        for (let i = 0; i < rl.length; i++) {
            const el = rl[i];
            if (panel.contains(el) || (logPanelEl && logPanelEl.contains(el))) continue;
            if (!isVisible(el)) continue;
            radios.push(el);
        }
        if (radios.length !== n) return -1;
        for (let i = 0; i < radios.length; i++) if (radios[i].checked) return i;
        return -1;
    }

    /** Bấm lựa chọn + xác minh web đã nhận; không ăn thì bấm lại bằng chuột thật + Enter. */
    async function clickChoiceVerified(el) {
        if (!el) return { ok: false, verified: false };
        const before = choiceState(el);
        clickOnPage(el);
        await sleep(200);
        if (choiceState(el) !== before) return { ok: true, verified: true };
        try { pointerSequence(el); } catch (e) { /* ignore */ }
        try { keyboardActivate(el); } catch (e) { /* ignore */ }
        await sleep(220);
        return { ok: true, verified: choiceState(el) !== before };
    }

    /** Chờ nút nộp mở khoá rồi bấm (web thường mất 100–800ms mới bật nút sau khi chọn đáp án). */
    async function clickSubmitWhenReady(maxMs) {
        const end = Date.now() + (maxMs || 1500);
        const ids0 = parseIdsFromPath();
        const qid0 = ids0 ? ids0.qid : '';
        invalidateBtnCache();
        let sub = null, st = null;
        while (Date.now() < end) {
            // Web có thể đã TỰ sang câu mới sau khi chọn đáp án -> bấm nút của câu sau là nộp sai
            const idsNow = parseIdsFromPath();
            if (qid0 && idsNow && idsNow.qid !== qid0) return { clicked: false, why: 'web đã tự sang câu mới', moved: true };
            sub = findSubmitButton();
            if (sub) {
                st = buttonState(sub);
                if (!st.disabled) break;
            }
            await sleep(150);
            invalidateBtnCache();
        }
        if (sub) st = buttonState(sub);        // trạng thái mới nhất
        if (sub && st && !st.disabled) {
            clickOnPage(sub);
            return { clicked: true, why: '' };
        }
        return { clicked: false, why: st ? st.why : 'không thấy nút nộp' };
    }

    /** Tìm phần tử lựa chọn (trắc nghiệm) trên web ứng với idOption của đáp án AI. */
    function findChoiceElementOnPage(answer) {
        const opts = getOptions(currentQuestionData || {});
        const ids = toOptionIds(answer);
        const idx = opts.findIndex(o => Number(o.idOption) === Number(ids[0]));

        // ① radio theo đúng thứ tự option của API (nhanh + chắc)
        const radios = [];
        const rl = document.querySelectorAll('input[type="radio"]');
        for (let i = 0; i < rl.length; i++) {
            const el = rl[i];
            if (panel.contains(el) || (logPanelEl && logPanelEl.contains(el))) continue;
            if (!isVisible(el)) continue;
            radios.push(el);
        }
        if (radios.length && radios.length === opts.length && idx >= 0) {
            return { el: radios[idx], how: 'radio#' + idx, idx };
        }

        // ② khớp chữ của lựa chọn (lấy phần tử NHỎ NHẤT khớp, tránh bấm cả khối)
        const needle = normVi(String(idx >= 0 ? optionContent(opts[idx]) : '').slice(0, 120));
        if (!needle) return null;
        const probe = needle.slice(0, 40);
        const list = smallVisibleCandidates('label, li, [role="radio"], [role="option"], [class*="option"], [class*="Option"], [class*="answer"], [class*="Answer"], [class*="choice"], button, div, span');
        let hit = null, hitScore = 1e9;
        for (let i = 0; i < list.length; i++) {
            const el = list[i];
            const t = normVi(txt(el));
            if (!t) continue;
            if (!(t === needle || (t.length <= needle.length + 20 && t.indexOf(probe) === 0) || (t.length <= needle.length + 20 && t.indexOf(probe) !== -1))) continue;
            let nested = false;
            for (let j = 0; j < list.length && !nested; j++) {
                if (j !== i && el.contains(list[j])) {
                    const tj = normVi(txt(list[j]));
                    if (tj && (tj === needle || tj.indexOf(probe) !== -1)) nested = true;
                }
            }
            if (nested) continue;
            const score = (t === needle ? 0 : 1000) + t.length;
            if (score < hitScore) { hitScore = score; hit = el; }
        }
        return hit ? { el: hit, how: 'text', idx } : null;
    }

    /**
     * NỘP BÀI BẰNG CÁCH BẤM TRÊN MÀN HÌNH (không gửi API, không reload).
     * Trả { ok, clicked, why } — ok=true nghĩa là đã bấm được đáp án trên web.
     */
    async function applyAnswerOnPage(kind, answer) {
        try {
            // ---------- ĐIỀN ĐÁP ÁN ----------
            if (kind === 'text') {
                let el = findAnswerInputBox();
                if (!el) {
                    log('WARN', 'UI', 'Không thấy ô nhập đáp án trên web');
                    return { ok: false, clicked: 0, why: 'không thấy ô nhập đáp án' };
                }
                const val = String(answer == null ? '' : answer);
                if (el.getAttribute('contenteditable') === 'true') {
                    try { el.focus({ preventScroll: true }); } catch (e) { /* ignore */ }
                    el.textContent = val;
                    ['input', 'change', 'keyup'].forEach(t => { try { el.dispatchEvent(new Event(t, { bubbles: true })); } catch (e) { } });
                } else {
                    nativeSetValue(el, val);
                }
                try { el.blur(); } catch (e) { /* ignore */ }
                await sleep(140);

                let clicked = 0;
                const sb = await clickSubmitWhenReady(1500);
                if (sb.clicked) { clicked++; log('INFO', 'UI', 'Đã bấm nút nộp sau khi điền đáp án'); }
                else log('WARN', 'UI', 'Nút nộp đang khoá (' + sb.why + ') — để web tự ghi nhận khi rời ô');
                log('INFO', 'UI', 'Đã điền đáp án vào ô của web: "' + val.slice(0, 60) + '"');
                if (currentQuestionId) uiSubmittedQid = currentQuestionId;
                return { ok: true, clicked, why: '' };
            }

            // ---------- ĐÚNG / SAI ----------
            if (kind === 'truefalse') {
                const arr = Array.isArray(answer) ? answer : [];
                let rows = tfRows();
                if (!rows.length) {
                    // Có trang đặt nút lệch trục Y -> ghép cặp theo thứ tự xuất hiện
                    const flat = tfButtonList().sort((a, b) => (a.y - b.y) || (a.x - b.x));
                    for (let i = 0; i + 1 < flat.length; i += 2) {
                        const p = flat[i], q = flat[i + 1];
                        rows.push({ y: p.y, yes: p.val === 'true' ? p : q, no: p.val === 'false' ? p : q });
                    }
                    rows = rows.filter(r => r.yes && r.no);
                }
                if (!rows.length) {
                    log('WARN', 'UI', 'Không thấy hàng nút Đúng/Sai trên web');
                    return { ok: false, clicked: 0, why: 'không thấy hàng nút Đúng/Sai' };
                }
                if (arr.length < rows.length) {
                    log('ERR', 'UI', `AI trả ${arr.length}/${rows.length} ý Đúng/Sai — KHÔNG bấm để tránh nộp sai`);
                    return { ok: false, clicked: 0, why: `thiếu ý Đúng/Sai (${arr.length}/${rows.length})` };
                }
                const n = rows.length;
                const targets = [];
                for (let i = 0; i < n; i++) {
                    const wantYes = String(arr[i]).toLowerCase() === 'true';
                    const btn = wantYes ? rows[i].yes : rows[i].no;
                    targets.push({ i, btn, before: btn ? choiceState(btn.el) : '', ok: false });
                }
                let clicked = 0;
                for (const t of targets) {
                    if (!t.btn) continue;
                    const cv = await clickChoiceVerified(t.btn.el);
                    clicked++;
                    t.ok = cv.verified;
                    t.after = choiceState(t.btn.el);
                    await sleep(110);
                }
                // Hàng nào web CHƯA đổi trạng thái -> bấm lại 1 lần (web hay render lại nút giữa chừng)
                let retry = 0;
                for (const t of targets) {
                    if (!t.btn || t.ok) continue;
                    if (choiceState(t.btn.el) !== t.after) { t.ok = true; continue; }
                    try { pointerSequence(t.btn.el); keyboardActivate(t.btn.el); } catch (e) { /* ignore */ }
                    retry++;
                    await sleep(150);
                    t.ok = choiceState(t.btn.el) !== t.after;
                }
                const okCount = targets.filter(t => t.ok).length;
                const tfStr = arr.map(v => String(v).toLowerCase() === 'true' ? 'Đ' : 'S').join('');
                log(okCount === n ? 'OK' : 'WARN', 'UI',
                    `Đã bấm ${clicked}/${n} nút Đúng/Sai (${tfStr}) — web xác nhận ${okCount}/${n}` +
                    (retry ? ` · bấm lại ${retry} hàng` : ''), {
                        dapAn: tfStr, xacNhan: okCount + '/' + n,
                        hangChuaAn: targets.filter(t => !t.ok).map(t => t.i + 1)
                    });
                if (okCount > 0 && currentQuestionId) uiSubmittedQid = currentQuestionId;
                if (okCount === 0) {
                    return { ok: false, clicked, why: `bấm ${clicked} nút nhưng web không đổi trạng thái (0/${n})` };
                }
                return { ok: true, clicked, why: '' };
            }

            // ---------- TRẮC NGHIỆM ----------
            const found = findChoiceElementOnPage(answer);
            if (!found) {
                log('WARN', 'UI', 'Không tìm thấy lựa chọn tương ứng trên web', { answer: answer });
                return { ok: false, clicked: 0, why: 'không tìm thấy lựa chọn trên web' };
            }
            const cv = await clickChoiceVerified(found.el);
            await sleep(120);
            let clicked = 1;

            // ĐỐI CHIẾU: không chỉ "có đổi trạng thái", mà phải đúng lựa chọn mình muốn.
            // (Có trang bấm A lại nhảy sang B do label lệch trục / có sẵn đáp án cũ.)
            const optsNow = getOptions(currentQuestionData || {});
            const ansIds = toOptionIds(answer);
            const wantIdx = (found.idx >= 0 ? found.idx : optsNow.findIndex(o => Number(o.idOption) === Number(ansIds[0])));
            let picked = selectedChoiceIndex(optsNow.length);
            if (wantIdx >= 0 && picked >= 0 && picked !== wantIdx) {
                log('WARN', 'UI', `Bấm xong web đang chọn lựa chọn #${picked + 1} chứ không phải #${wantIdx + 1} → bấm lại`);
                await clickChoiceVerified(found.el);
                await sleep(150);
                picked = selectedChoiceIndex(optsNow.length);
            }
            if (wantIdx >= 0 && picked >= 0 && picked !== wantIdx) {
                log('ERR', 'UI', `KHÔNG chọn đúng lựa chọn #${wantIdx + 1} (web đang ở #${picked + 1}) — KHÔNG nộp để tránh sai`);
                return { ok: false, clicked, why: `web chọn lệch lựa chọn (#${picked + 1} thay vì #${wantIdx + 1})` };
            }

            // một số đề phải bấm thêm nút nộp (chờ nút mở khoá rồi mới bấm)
            const sb = await clickSubmitWhenReady(1200);
            if (sb.clicked) clicked++;
            log('INFO', 'UI', 'Đã bấm lựa chọn trên web (' + found.how + ')' +
                (cv.verified ? ' — web đã nhận (đổi trạng thái)' : ' — KHÔNG thấy đổi trạng thái, đã bấm lại bằng chuột thật') +
                (picked >= 0 ? ` — đang chọn đúng #${picked + 1}` : ''), {
                daChon: cv.verified, nutNop: sb.clicked, viTriChon: picked
            });
            if (currentQuestionId) uiSubmittedQid = currentQuestionId;
            return { ok: true, clicked, why: '' };
        } catch (e) {
            log('WARN', 'UI', 'Bấm trên web lỗi: ' + e.message);
            return { ok: false, clicked: 0, why: e.message };
        }
    }

    // ---------- HOOK: bắt payload thật web gửi lên /sendanswer ----------
    function safeParseBody(b) {
        if (!b) return null;
        try { return JSON.parse(b); } catch (e) { return String(b).slice(0, 800); }
    }

    function captureServerAnswer(json) {
        if (!json || typeof json !== 'object' || Array.isArray(json)) return;
        const nextStepId = json.nextStepId || (json.dataStandard && json.dataStandard.nextStepId) || '';
        if (nextStepId) {
            pendingNext = { qid: currentQuestionId, nextStepId };
            log('OK', 'SRV', `Web báo đã nộp — nextStepId ${String(nextStepId).slice(0, 12)}`, {
                status: json.status, choPhepChuyen: json.isAccessStepNext
            });
        } else {
            log('INFO', 'SRV', 'Phản hồi sendanswer (không có nextStepId)', { status: json.status });
        }
    }

    function installSendAnswerHook() {
        const hit = (u) => String(u || '').indexOf('/questions/sendanswer') !== -1;

        if (typeof window.fetch === 'function' && !window.__olFetchHook) {
            window.__olFetchHook = true;
            const origFetch = window.fetch;
            window.fetch = function (input, init) {
                let url = '';
                try { url = typeof input === 'string' ? input : ((input && input.url) || ''); } catch (e) { /* ignore */ }
                try {
                    if (hit(url) && init && init.body) {
                        const parsed = safeParseBody(init.body);
                        if (parsed && typeof parsed === 'object') {
                            realSamples.push({ at: Date.now(), url, body: parsed });
                            if (realSamples.length > 5) realSamples.shift();
                            learnFromPayload(parsed);
                            log('INFO', 'SRV', 'Payload THẬT web tự gửi: ' + JSON.stringify(parsed).slice(0, 240), { payload: parsed });
                        }
                    }
                } catch (e) { /* ignore */ }
                return origFetch.apply(this, arguments).then((res) => {
                    try {
                        if (hit(url) && res && typeof res.clone === 'function') {
                            res.clone().json().then(j => captureServerAnswer(j)).catch(() => { });
                        }
                    } catch (e) { /* ignore */ }
                    return res;
                });
            };
        }

        if (window.XMLHttpRequest && !XMLHttpRequest.prototype.__olHook) {
            XMLHttpRequest.prototype.__olHook = true;
            const origOpen = XMLHttpRequest.prototype.open;
            const origSend = XMLHttpRequest.prototype.send;
            XMLHttpRequest.prototype.open = function (method, url) {
                try { this.__olUrl = url; } catch (e) { /* ignore */ }
                return origOpen.apply(this, arguments);
            };
            XMLHttpRequest.prototype.send = function (body) {
                try {
                    if (hit(this.__olUrl) && body) {
                        const parsed = safeParseBody(body);
                        if (parsed && typeof parsed === 'object') {
                            realSamples.push({ at: Date.now(), url: this.__olUrl, body: parsed });
                            if (realSamples.length > 5) realSamples.shift();
                            learnFromPayload(parsed);
                            log('INFO', 'SRV', 'Payload THẬT web tự gửi: ' + JSON.stringify(parsed).slice(0, 240), { payload: parsed });
                        }
                    }
                } catch (e) { /* ignore */ }
                this.addEventListener('load', function () {
                    try {
                        if (hit(this.__olUrl)) captureServerAnswer(JSON.parse(this.responseText));
                    } catch (e) { /* ignore */ }
                });
                return origSend.apply(this, arguments);
            };
        }
    }

