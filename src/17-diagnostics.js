// ==== MODULE HEADER ====
// MODULE: 17-diagnostics.js
// Tự kiểm tra hệ thống
// ------------------------------------------------------------
// Kiểm tra URL/token/problemId/key/model/ô nhập/nút nộp/payload + tự kiểm tra bộ đọc đáp án; in báo cáo có cách sửa.
// Điểm vào: runDiagnostics() — tab 🧰
// ==== END MODULE HEADER ====
    // ==========================================
    // 9c. KIỂM TRA HỆ THỐNG — chỉ ra chỗ hỏng + cách sửa
    // ==========================================
    let DIAG_LAST = null;
    const DIAG_ICON = { ok: '✔', warn: '!', err: '✕' };

    function diagAdd(rows, level, name, value, fix) {
        rows.push({ level, name, value: String(value == null ? '' : value), fix: fix ? String(fix) : '' });
    }

    function diagCount(rows) {
        return rows.reduce((a, r) => { a[r.level] = (a[r.level] || 0) + 1; a.total++; return a; }, { ok: 0, warn: 0, err: 0, total: 0 });
    }

    function diagReportText(rows) {
        const c = diagCount(rows);
        const body = rows.map(r => `[${DIAG_ICON[r.level] || '?'}] ${r.name}: ${r.value}${r.fix ? '  → ' + r.fix : ''}`).join('\n');
        return `ONLUYEN AI TOOL V13.0 — KIỂM TRA HỆ THỐNG\n${new Date().toLocaleString('vi-VN')}\n\n${body}\n\nKẾT LUẬN: ${c.ok} OK · ${c.warn} cảnh báo · ${c.err} lỗi\nURL: ${location.href}`;
    }

    function diagRender(rows) {
        const c = diagCount(rows);
        const box = document.getElementById('diag-out');
        const sum = document.getElementById('diag-sum');
        const chip = document.getElementById('chip-health');
        const text = `${c.ok} OK · ${c.warn} cảnh báo · ${c.err} lỗi`;
        if (sum) sum.textContent = text;
        if (chip) {
            chip.textContent = c.err ? `🩺 ${c.err} lỗi` : (c.warn ? `🩺 ${c.warn} cảnh báo` : '🩺 OK');
            chip.className = 'zchip ' + (c.err ? 'h-err' : (c.warn ? 'h-warn' : 'h-ok'));
        }
        if (box) {
            box.style.display = 'block';
            const html = rows.map(r => '<div class="zdg ' + r.level + '"><span class="d"></span><div style="flex:1;min-width:0">'
                + '<span class="n">' + esc(r.name) + '</span> <span class="v">' + esc(r.value) + '</span>'
                + (r.fix ? '<div class="f">→ ' + esc(r.fix) + '</div>' : '')
                + '</div></div>').join('');
            if (box.dataset.sig !== String(rows.length) + '|' + text) {
                box.innerHTML = html;
                box.dataset.sig = String(rows.length) + '|' + text;
            }
        }
        return c;
    }

    /** Tự kiểm tra bộ đọc đáp án bằng mẫu cố định (không cần mạng, không đụng web). */
    function selfTestAnswerParsing(rows) {
        const optTexts = ['Hà Nội', 'Hải Phòng', 'Đà Nẵng', 'Cần Thơ'];
        const choiceCases = [
            ['chữ cái sau dấu hai chấm', 'Đáp án: C', 2],
            ['chữ cái mở đầu dòng', 'B. Hải Phòng', 1],
            ['chữ cái đứng riêng', 'Kết quả đúng là D', 3],
            ['chỉ có 1 chữ cái', 'A', 0],
            ['nguyên văn nội dung', 'Đà Nẵng', 2],
            ['có giải thích phía trước', 'Giải thích: vì 5 > 3 nên chọn B', 1],
            ['D. Cần Thơ (có nội dung)', 'D. Cần Thơ', 3],
            ['số thứ tự lựa chọn', '3', 2]
        ];
        let pass = 0;
        const fails = [];
        choiceCases.forEach(([name, raw, want]) => {
            const byLetter = pickChoiceLetterIndex(raw, 4);
            const byText = matchOptionIndexByText(raw, optTexts);
            if (byLetter === want || byText === want) pass++;
            else fails.push(`${name} ("${raw}")`);
        });
        const tfCases = [
            ['mỗi dòng 1 ý', 'a. Đúng\nb. Sai\nc. Đúng', [true, false, true]],
            ['dãy DSDS', 'DSDS', [true, false, true, false]],
            ['dãy T/F', 'T\nF\nT\nF', [true, false, true, false]],
            ['nhóm Đúng/Sai', 'Đúng: a, c\nSai: b, d', [true, false, true, false]],
            ['từ đầy đủ', 'true\nfalse\ntrue', [true, false, true]]
        ];
        tfCases.forEach(([name, raw, want]) => {
            const r = parseTfSequence(raw, want.length);
            if (!r.partial && r.values.join(',') === want.join(',')) pass++;
            else fails.push('Đ/S ' + name);
        });
        // Thiếu ý phải BÁO THIẾU, không được tự điền cho đủ
        const shortTf = parseTfSequence('Đúng\nSai', 4);
        if (shortTf.partial) pass++;
        else fails.push('Đ/S thiếu ý nhưng không báo thiếu');

        const total = choiceCases.length + tfCases.length + 1;
        if (!fails.length) diagAdd(rows, 'ok', 'Bộ đọc đáp án (tự kiểm tra)', pass + '/' + total + ' mẫu đọc đúng');
        else diagAdd(rows, 'err', 'Bộ đọc đáp án (tự kiểm tra)', (total - pass) + '/' + total + ' mẫu SAI', fails.join(' · '));
    }

    /**
     * Kiểm tra toàn bộ: đường dẫn, token, problemId, key/model, thời gian, đọc màn hình,
     * dạng câu, ô nhập, nút nộp, payload (đủ 9 khóa + so với payload thật của web), hook, trạng thái.
     */
    async function runDiagnostics(quiet) {
        const rows = [];
        const ids = parseIdsFromPath();
        const qid = ids ? ids.qid : '';

        // 1) Đường dẫn câu hỏi
        if (qid) diagAdd(rows, 'ok', 'Đường dẫn câu hỏi', 'step ' + String(qid).slice(0, 12) + ' · practice ' + String(ids.pid).slice(0, 10));
        else diagAdd(rows, 'err', 'Đường dẫn câu hỏi', 'URL chưa đúng dạng /practices/step/...', 'Mở một câu hỏi cụ thể rồi chạy lại.');

        // 2) Token
        const token = findBearerToken();
        if (token) diagAdd(rows, 'ok', 'Token đăng nhập', 'đã tìm thấy (…' + token.slice(-8) + ')');
        else diagAdd(rows, 'err', 'Token đăng nhập', 'không thấy JWT trong localStorage', 'F5 trang khi vẫn đang đăng nhập, rồi chạy lại.');

        // 3) problemId
        const pid = qid ? resolveProblemId(qid) : '';
        if (pid) diagAdd(rows, 'ok', 'problemId', String(pid).slice(0, 16));
        else diagAdd(rows, 'warn', 'problemId', 'chưa xác định', 'Bấm tay 1 câu để tool học payload thật; khi gửi JSON tool sẽ tự đọc detail 1 lần.');

        // 4) Gemini key
        const key = (cfgKey && cfgKey.value ? cfgKey.value : '').trim();
        if (key) diagAdd(rows, 'ok', 'Gemini API Key', 'đã nhập (' + key.length + ' ký tự)');
        else diagAdd(rows, 'err', 'Gemini API Key', 'đang trống', 'Tab 🤖 Model → dán key vào ô đầu tiên.');

        // 5) Model
        const on = modelEnabled();
        if (on.length) diagAdd(rows, 'ok', 'Danh sách model', on.length + ' model bật · thử đầu: ' + on[0]);
        else diagAdd(rows, 'err', 'Danh sách model', 'danh sách rỗng', 'Tab 🤖 Model → import list .txt hoặc bấm "↺ Mặc định".');

        // 6) Thời gian
        const ai = getAiTimeout(), budget = getAiBudget();
        if (ai && budget && ai <= budget) diagAdd(rows, 'ok', 'Thời gian chờ AI', ai / 1000 + 's/model · tổng ' + budget / 1000 + 's · song song ' + getParallel());
        else diagAdd(rows, 'warn', 'Thời gian chờ AI', ai / 1000 + 's/model · tổng ' + budget / 1000 + 's', 'Chờ 1 model phải ≤ tổng chờ AI (tab ⚙ Cấu hình).');

        // 7) Đọc màn hình
        let cap = null;
        try { cap = captureScreenQuestion(); } catch (e) { diagAdd(rows, 'err', 'Đọc màn hình', 'lỗi: ' + (e && e.message ? e.message : e)); }
        if (cap) {
            if (cap.stem && cap.stem.length >= 25) diagAdd(rows, 'ok', 'Đọc chữ đề bài', cap.stem.length + ' ký tự · khối ' + cap.root);
            else diagAdd(rows, 'warn', 'Đọc chữ đề bài', (cap.stem || '').length + ' ký tự', 'Cuộn lên đầu câu hỏi rồi chạy lại.');
            diagAdd(rows, 'ok', 'Dạng câu đọc được', kindLabel(cap.kind)
                + (cap.blanks ? ' · ' + cap.blanks + ' ô nhập' : '')
                + (cap.tfRows ? ' · ' + cap.tfRows + ' ý Đúng/Sai' : '')
                + (cap.options.length ? ' · ' + cap.options.length + ' lựa chọn' : ''));
            if (cap.kind === 'text') {
                if (cap.blanks >= 1) diagAdd(rows, 'ok', 'Ô nhập đáp án', cap.blanks + ' ô');
                else diagAdd(rows, 'err', 'Ô nhập đáp án', 'không thấy ô nào', 'Bấm "📸 Soi màn hình" xem tool thấy gì; kiểm tra câu này có đúng là điền đáp án.');
            }
            if (cap.kind === 'choice' && cap.options.length < 2) diagAdd(rows, 'err', 'Lựa chọn trắc nghiệm', 'chỉ thấy ' + cap.options.length, 'Cuộn cho cả 4 lựa chọn hiện ra rồi chạy lại.');
            if (cap.kind === 'truefalse') {
                const r = tfRowCount();
                if (r >= 2) diagAdd(rows, 'ok', 'Nút Đúng/Sai', r + ' hàng');
                else diagAdd(rows, 'err', 'Nút Đúng/Sai', 'không ghép được hàng', 'Bấm "📸 Soi màn hình" xem tool có thấy nút Đúng/Sai.');
            }
        }

        // 8) Payload
        const probeKind = cap ? cap.kind : 'choice';
        const probeAns = probeKind === 'text' ? ['1'] : (probeKind === 'truefalse' ? [true, false, true, false] : 0);
        let payload = null, payloadErr = '';
        try { payload = buildSendPayload(probeKind, probeAns, qid); } catch (e) { payloadErr = e.message; }
        if (payload) {
            const need = ['stepId', 'problemId', 'dataOptionId', 'dataOptionText', 'isSkip', 'lang', 'studentDoRight', 'testId', 'textAnswer'];
            const miss = need.filter(k => !(k in payload));
            const extra = Object.keys(payload).filter(k => need.indexOf(k) === -1);
            if (!miss.length && !extra.length) diagAdd(rows, 'ok', 'Payload JSON', 'đủ 9 khóa như web · ' + kindLabel(probeKind));
            else diagAdd(rows, 'err', 'Payload JSON', 'thiếu [' + (miss.join(',') || '—') + '] · thừa [' + (extra.join(',') || '—') + ']', 'Báo dev phần buildSendPayload.');
            if (realSamples.length) {
                const real = (realSamples[realSamples.length - 1] || {}).body || {};
                const rk = Object.keys(real), tk = Object.keys(payload);
                const onlyReal = rk.filter(k => tk.indexOf(k) === -1);
                const onlyTool = tk.filter(k => rk.indexOf(k) === -1);
                if (!onlyReal.length && !onlyTool.length) diagAdd(rows, 'ok', 'So với payload thật của web', 'khớp 100% (' + rk.length + ' khóa)');
                else diagAdd(rows, 'warn', 'So với payload thật của web', 'web có [' + (onlyReal.join(',') || '—') + '] · tool có [' + (onlyTool.join(',') || '—') + ']', 'Nộp tay 1 câu trên web rồi chạy lại để tool so đúng mẫu mới nhất.');
            } else {
                diagAdd(rows, 'warn', 'Payload thật của web', 'chưa bắt được mẫu nào', 'Nộp tay 1 câu trên web để tool học format thật.');
            }
        } else {
            diagAdd(rows, 'err', 'Payload JSON', 'không dựng được: ' + payloadErr);
        }
        diagAdd(rows, 'ok', 'Câu trả lời ngắn (chụp màn hình)', ocrTextMode() === 'json'
            ? 'gửi JSON dataOptionText (giống web)'
            : 'điền ô trên web rồi bấm TRẢ LỜI');
        selfTestAnswerParsing(rows);

        // 9) Nút
        const sub = findSubmitButton();
        const adv = pickAdvanceButton(0);
        if (sub) {
            const st = buttonState(sub);
            if (st.disabled) diagAdd(rows, 'warn', 'Nút nộp', 'đang khoá: ' + st.why, 'Điền đáp án trước, hoặc dùng chế độ gửi JSON.');
            else diagAdd(rows, 'ok', 'Nút nộp', '"' + txt(sub).slice(0, 22) + '" bấm được');
        } else {
            diagAdd(rows, 'warn', 'Nút nộp', 'không thấy trên màn hình', 'Câu này có thể không có nút nộp — dùng JSON.');
        }
        if (adv) {
            const st2 = adv.st || {};
            diagAdd(rows, st2.disabled ? 'warn' : 'ok', 'Nút chuyển câu', adv.label + (st2.disabled ? ' (khoá: ' + st2.why + ')' : ' · bấm được'));
        } else {
            diagAdd(rows, 'warn', 'Nút chuyển câu', 'không thấy BỎ QUA / CÂU TIẾP THEO', 'Đợi web render xong rồi chạy lại.');
        }

        // 10) Hook + chế độ
        diagAdd(rows, window.__olFetchHook ? 'ok' : 'warn', 'Hook bắt payload web', window.__olFetchHook ? 'đang bật' : 'chưa bật', window.__olFetchHook ? '' : 'F5 lại trang.');
        diagAdd(rows, 'ok', 'Chế độ đang dùng', (sourceMode() === 'ocr' ? '📸 Chụp màn hình' : '📥 API JSON')
            + ' · nộp: ' + (sendMode() === 'api' ? 'REQUEST API' : 'bấm màn hình')
            + ' · chuyển câu: ' + advanceModeLabel());

        // 11) Trạng thái vòng chạy
        const coolLeft = cooldownUntil > Date.now() ? Math.ceil((cooldownUntil - Date.now()) / 1000) : 0;
        diagAdd(rows, (cycleRunning || coolLeft) ? 'warn' : 'ok', 'Trạng thái pipeline',
            (cycleRunning ? 'đang chạy 1 vòng' : 'rảnh') + (coolLeft ? ' · nghỉ còn ' + coolLeft + 's' : ''));

        DIAG_LAST = rows;
        const c = diagRender(rows);
        log(c.err ? 'WARN' : 'OK', 'DIAG', `KẾT LUẬN: ${c.ok} OK · ${c.warn} cảnh báo · ${c.err} lỗi`, {
            chiTiet: rows.filter(r => r.level !== 'ok').map(r => r.name + ': ' + r.value + (r.fix ? ' → ' + r.fix : ''))
        });
        if (!quiet) {
            setStatus(`🩺 ${c.ok} OK · ${c.warn} cảnh báo · ${c.err} lỗi`);
            setStatusSub(c.err ? 'Mở tab 🧰 Tool xem chỗ hỏng + cách sửa' : (c.warn ? 'Có cảnh báo — xem tab 🧰 Tool' : 'Hệ thống ổn'));
            setTab('tool');
        }
        return { rows, counts: c, report: diagReportText(rows) };
    }

