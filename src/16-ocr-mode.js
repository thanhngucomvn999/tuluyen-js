// ==== MODULE HEADER ====
// MODULE: 16-ocr-mode.js
// Chế độ đọc màn hình (OCR)
// ------------------------------------------------------------
// Đọc đề + lựa chọn + ô nhập ngay trên DOM (không gọi API onluyen), dựng prompt, đọc đáp án từ AI, nộp bằng bấm hoặc JSON dataOptionText.
// Điểm vào: captureScreenQuestion(), resolveScreenAnswer(), submitScreenAnswer(), runPipelineOCR()
// ==== END MODULE HEADER ====
    // ==========================================
    // 9b. CHẾ ĐỘ 2 — ĐỌC CHỮ TRÊN MÀN HÌNH (OCR) → AI
    // ==========================================
    // Không gọi API onluyen: lấy đúng chữ đang hiển thị (đề + lựa chọn), gửi AI, rồi nộp.
    const OCR_JUNK_LINE = /^(bỏ qua|bo qua|câu tiếp theo|cau tiep theo|tiếp theo|tiep theo|trả lời|tra loi|nộp bài|nop bai|gửi đáp án|gui dap an|gửi bài|gui bai|xem đáp án|xem loi giai|xem lời giải|giải thích|giai thich|hướng dẫn|huong dan|đăng xuất|dang xuat|trang chủ|trang chu|tài khoản|tai khoan|thông báo|thong bao|quay lại|quay lai|tiếp|tiep|next|skip|submit|đúng|dung|sai|lưu|luu|\d{1,2}:\d{2}(:\d{2})?)$/i;
    // V13.0: mở tới A-H (đề có 5-8 lựa chọn trước đây bị cắt mất E,F,G,H -> đọc sai đáp án)
    const OCR_OPT_MARK = /^\s*([A-HĐa-hđ]\s*[).:\-]|\d{1,2}\s*[).:])\s*/;
    const OCR_STEM_LIMIT = 2000;

    function isToolElement(el) {
        return !!((panel && panel.contains(el)) || (logPanelEl && logPanelEl.contains(el)));
    }

    function cleanScreenText(raw, maxChars) {
        const lines = String(raw || '').replace(/\r/g, '').split('\n')
            .map(l => l.replace(/[ \t\u00a0]+/g, ' ').trim())
            .filter(Boolean)
            .filter(l => !OCR_JUNK_LINE.test(l))
            .filter(l => !/^câu\s*\d+\s*(\/\s*\d+)?$/i.test(l))
            .filter(l => !/^(cau|Câu)\s*\d+\s*(\/\s*\d+)?$/i.test(l))
            .filter(l => !/^\d+\s*\/\s*\d+$/.test(l))
            // dòng ngắn kiểu "A. đáp án" bị loại khỏi phần đề (lựa chọn đã lấy riêng)
            .filter(l => !(OCR_OPT_MARK.test(l) && l.length <= 45));
        let out = lines.join('\n');
        if (maxChars && out.length > maxChars) out = out.slice(0, maxChars);
        return out.trim();
    }

    /** Bỏ khỏi đề những dòng trùng y nguyên nội dung một lựa chọn (đã gửi riêng ở mục LỰA CHỌN). */
    function stripOptionLines(text, optionTexts) {
        const set = new Set((optionTexts || []).map(t => normTight(t)).filter(t => t.length >= 2));
        if (!set.size) return text;
        return String(text || '').split('\n').filter(l => {
            const t = normTight(l.replace(/^[A-Ha-h]\s*[).:\-]\s*/, ''));
            if (!t) return false;
            if (/^[A-Ha-h]\s*[).:\-]?$/.test(oneLine(l))) return false;   // dòng chỉ có "A." / "B)"
            return !set.has(t);
        }).join('\n');
    }

    /** Bỏ nhãn nút Đúng/Sai bị dính vào đề khi đọc màn hình (giảm token, tránh AI nhầm ý). */
    function stripTfNoise(text) {
        return String(text || '')
            .split('\n')
            .map(l => l.trim())
            .filter(l => l && !/^(?:ĐÚNG|SAI|Đ|S)(?:\s+(?:ĐÚNG|SAI|Đ|S))*$/i.test(l))
            .map(l => l.replace(/(?:\s+(?:ĐÚNG|SAI)){1,6}\s*$/i, ''))
            .join('\n');
    }

    /** Khối DOM nhỏ nhất nhưng vẫn đủ dài = khối chứa đề bài (không lấy cả trang). */
    function pickScreenRoot() {
        const sels = [
            '[class*="question-content"]', '[class*="questionContent"]', '[class*="question"]',
            '[class*="Question"]', '[class*="exam"]', '[class*="practice"]', '[class*="content"]',
            'main', 'form'
        ];
        for (const sel of sels) {
            let best = null, bestLen = 0;
            const list = document.querySelectorAll(sel);
            for (let i = 0; i < list.length; i++) {
                const el = list[i];
                if (isToolElement(el) || el.contains(panel)) continue;
                const r = el.getBoundingClientRect();
                if (r.width < 240 || r.height < 70) continue;
                const t = (el.innerText || '').trim();
                if (t.length < 40 || t.length > 8000) continue;
                if (t.length > bestLen) { bestLen = t.length; best = el; }
            }
            if (best) return best;
        }
        return document.querySelector('main') || document.body;
    }

    /** Đọc các lựa chọn A/B/C/D đang hiện trên màn hình. */
    function screenOptions() {
        const sel = '[class*="answer"], [class*="option"], [class*="choice"], [class*="Answer"], [class*="Option"], li, label, [role="radio"], [role="option"]';
        const cands = Array.from(document.querySelectorAll(sel)).filter(el => {
            if (isToolElement(el)) return false;
            const r = el.getBoundingClientRect();
            if (r.width < 40 || r.height < 12 || r.height > 260) return false;
            const t = (el.innerText || '').trim();
            if (!t || t.length > 220) return false;
            if (el.querySelector('input[type="radio"], input[type="checkbox"]')) return true;
            if (!OCR_OPT_MARK.test(t)) return false;
            if (/^\s*(bỏ qua|trả lời|nộp bài|tiếp theo)/i.test(t)) return false;
            return true;
        });
        // bỏ khối cha chứa khối con trong cùng danh sách (giữ khối "lá" sát chữ nhất)
        const leaves = cands.filter(el => !cands.some(o => o !== el && el.contains(o)));
        const items = leaves.map((el, i) => {
            const r = el.getBoundingClientRect();
            let text = (el.innerText || '').replace(/\s+/g, ' ').trim();
            let label = '';
            const m = text.match(/^([A-HĐa-hđ])\s*[).:\-]\s*(.*)$/);
            if (m) { label = m[1].toUpperCase(); text = m[2]; }
            else {
                const m2 = text.match(/^(\d{1,2})\s*[).:]\s*(.*)$/);
                if (m2) { label = m2[1]; text = m2[2]; }
            }
            return { text: text.trim(), label, el, y: Math.round(r.top), x: Math.round(r.left) };
        }).filter(it => it.text);
        // sắp theo vị trí trên màn hình rồi gộp trùng
        items.sort((a, b) => (Math.abs(a.y - b.y) > 14 ? a.y - b.y : a.x - b.x));
        const uniq = [];
        const seen = new Set();
        for (const it of items) {
            const k = it.text.toLowerCase().slice(0, 80);
            if (seen.has(k)) continue;
            seen.add(k);
            uniq.push(it);
            if (uniq.length >= 8) break;
        }
        if (uniq.length >= 2) return uniq.map((it, i) => ({ text: it.text, label: it.label || String.fromCharCode(65 + i), el: it.el }));

        // Dự phòng: nhóm các khối cùng cha, cùng bề rộng, chữ ngắn -> coi là danh sách lựa chọn.
        // V11.1: chỉ nhận khi có >= 3 khối và bên trong KHÔNG có ô nhập đáp án
        //         (trước đây 2 khối kiểu "Đáp án: [___]" bị nhận nhầm thành 2 lựa chọn A/B
        //          -> câu ĐIỀN ĐÁP ÁN bị đem đi trả lời như trắc nghiệm).
        const root = pickScreenRoot();
        const parents = Array.from(root.querySelectorAll('*')).filter(el => el.children.length >= 3 && el.children.length <= 8 && !isToolElement(el));
        let best = null, bestScore = 0;
        for (const p of parents) {
            const kids = Array.from(p.children).filter(k => {
                const t = (k.innerText || '').trim();
                const r = k.getBoundingClientRect();
                if (!t || t.length > 220 || r.width <= 40 || r.height <= 12 || isToolElement(k)) return false;
                if (k.querySelector('input[type="text"], input[type="number"], textarea, [contenteditable="true"]')) return false;
                return true;
            });
            if (kids.length < 3) continue;
            const widths = kids.map(k => k.getBoundingClientRect().width);
            const wMax = Math.max.apply(null, widths), wMin = Math.min.apply(null, widths);
            const sameW = wMin / Math.max(wMax, 1) > 0.72;
            const score = kids.length * (sameW ? 3 : 1);
            if (score > bestScore) { bestScore = score; best = kids; }
        }
        return (best || []).map((k, i) => ({ text: (k.innerText || '').replace(/\s+/g, ' ').trim(), label: String.fromCharCode(65 + i), el: k, weak: true }));
    }

    /** Khối đề bài suy ra từ 1 phần tử (dùng khi pickScreenRoot chọn sai khối). */
    function questionRootFor(el) {
        let cur = el, best = null;
        for (let i = 0; i < 8 && cur; i++) {
            const p = cur.parentElement;
            if (!p) break;
            const t = (p.innerText || '').trim();
            const r = p.getBoundingClientRect();
            if (t.length >= 40 && t.length <= 8000 && r.width >= 200) {
                best = p;
                if (t.length >= 120) break;
            }
            cur = p;
        }
        return best;
    }

    /** Chụp "màn hình" = đọc chữ đang render (nhanh, không cần quyền chụp ảnh). */
    function captureScreenQuestion() {
        const t0 = performance.now();
        let root = pickScreenRoot();
        const inputsAll = answerInputCandidates(null, true);
        const tfN = tfRowCount();
        const optsAll = screenOptions();
        const strongOpts = optsAll.filter(o => !o.weak);

        // Ô nhập đáp án = bằng chứng mạnh nhất của câu ĐIỀN ĐÁP ÁN.
        // Nếu khối đề đang chọn không chứa ô nhập -> đổi sang khối cha của ô nhập.
        let blankInputs = inputsAll.filter(x => root.contains(x.el));
        if (!blankInputs.length && inputsAll.length) {
            const alt = questionRootFor(inputsAll[0].el);
            if (alt) { root = alt; blankInputs = inputsAll.filter(x => root.contains(x.el)); }
            if (!blankInputs.length) blankInputs = [inputsAll[0]];
        }
        // Web dùng MathQuill (ô nhập không phải <input>) -> nhận theo khối .mq-editable-field
        if (!blankInputs.length) {
            const mq = mathFieldCandidates();
            if (mq.length) {
                blankInputs = mq.slice(0, 6).map((el, i) => ({
                    el, rect: 'mq' + i, tag: 'MQ', type: 'field',
                    near: String(el.className || '').slice(0, 80)
                }));
            }
        }

        let stem = cleanScreenText(root.innerText, OCR_STEM_LIMIT);
        if (stem.length < 25) {
            stem = cleanScreenText((document.querySelector('main') || document.body).innerText, OCR_STEM_LIMIT);
        }

        const opts = strongOpts.length >= 2 ? strongOpts : optsAll;
        let kind;
        if (tfN >= 2) kind = 'truefalse';
        else if (blankInputs.length) kind = 'text';   // có ô nhập -> điền đáp án (không đoán thành trắc nghiệm nữa)
        else if (opts.length >= 2) kind = 'choice';
        else kind = 'text';

        // Dọn chữ thừa khỏi đề (nội dung lựa chọn + nhãn nút Đúng/Sai):
        // prompt ngắn hơn -> AI trả lời nhanh hơn và ít bị lẫn.
        if (kind === 'choice' && opts.length) stem = stripOptionLines(stem, opts.map(o => o.text));
        if (kind === 'truefalse') stem = stripTfNoise(stem);
        stem = stem.trim() || stem;

        return {
            stem: stem.slice(0, OCR_STEM_LIMIT),
            options: kind === 'choice' ? opts : [],
            kind,
            tfRows: tfN,
            blanks: kind === 'text' ? blankInputs.length : 0,
            blanksInfo: blankInputs.slice(0, 4).map(b => ({ rect: b.rect, tag: b.tag, near: String(b.near || '').slice(0, 70) })),
            digitOnly: /CHI\s+(SU\s+DUNG|DUNG|NHAP|DIEN)\s+(CAC\s+)?(CHU\s+SO|SO)|CHI\s+NHAP\s+SO|DIEN\s+SO/.test(deaccentUpper(stem)),
            sig: pageSignature(),
            ms: Math.round(performance.now() - t0),
            root: root.tagName + (root.className ? '.' + String(root.className).slice(0, 40) : '')
        };
    }

    function buildScreenPrompt(cap) {
        const head = 'Bạn là hệ thống giải đề thi. Đọc đề dưới đây (vừa trích từ màn hình, có thể lẫn chữ thừa) rồi trả lời.';
        const tail = 'CHỈ in ra đáp án, không giải thích, không thêm chữ nào khác.';
        if (cap.kind === 'choice') {
            const list = cap.options.map((o, i) => `${String.fromCharCode(65 + i)}. ${compact(o.text, MAX_OPT_CHARS)}`).join('\n');
            return `${head}\n\nĐỀ:\n${cap.stem}\n\nLỰA CHỌN:\n${list}\n\n${tail} In ra đúng 1 chữ cái A/B/C/D (hoặc chữ cái đúng nếu đề đánh số).`;
        }
        if (cap.kind === 'truefalse') {
            return `${head}\n\nĐỀ:\n${cap.stem}\n\nĐây là câu ĐÚNG/SAI gồm ${cap.tfRows || 'nhiều'} ý (a, b, c, d...).\n${tail} In ra ${cap.tfRows || 'số ý'} giá trị, mỗi dòng một ý, đúng thì "true", sai thì "false".`;
        }
        // ĐIỀN ĐÁP ÁN (câu nhập): trả lời đúng thứ tự các ô trống, mỗi ô 1 dòng
        const nBlank = cap.blanks || 1;
        const rules = [
            tail,
            'In ra đáp án ngắn gọn (số hoặc cụm từ), đúng như đề yêu cầu.',
            'Không ghi "Đáp án:", "Kết quả:", không đơn vị thừa, không giải thích các bước.',
            cap.digitOnly ? 'Đề yêu cầu CHỈ DÙNG CHỮ SỐ -> chỉ in số (không chữ, không đơn vị).' : '',
            nBlank > 1
                ? `Đề có ${nBlank} ô trống -> in đúng ${nBlank} dòng, mỗi dòng 1 đáp án theo đúng thứ tự ô trống trên đề.`
                : 'Chỉ in 1 dòng duy nhất là đáp án.'
        ].filter(Boolean).join('\n');
        return `${head}\n\nĐỀ (chữ đọc từ màn hình):\n${cap.stem}\n\n${rules}`;
    }

    /** Prompt "làm lại" khi AI trả lời không đọc được — đòi đúng định dạng, không giải thích. */
    function buildStrictPrompt(cap, prev) {
        const base = buildScreenPrompt(cap);
        let ask;
        if (cap.kind === 'choice') ask = 'CHỈ in ra đúng 1 chữ cái của lựa chọn đúng (A, B, C hoặc D). Không giải thích, không viết lại đề.';
        else if (cap.kind === 'truefalse') ask = `In ra đúng ${cap.tfRows || 4} dòng, mỗi dòng chỉ 1 ký tự: D (đúng) hoặc S (sai). Không thêm chữ nào khác.`;
        else if ((cap.blanks || 1) > 1) ask = `In ra đúng ${cap.blanks} dòng, mỗi dòng đúng 1 đáp án ngắn (số hoặc cụm từ), không giải thích.`;
        else ask = 'In ra đúng 1 dòng là đáp án ngắn (số hoặc cụm từ), không giải thích.';
        return `${base}\n\nCÂU TRẢ LỜI TRƯỚC KHÔNG ĐỌC ĐƯỢC: "${String((prev && prev.raw) || '').slice(0, 120)}"\n${ask}`;
    }

    /** Làm sạch 1 dòng đáp án tự luận: bỏ "Đáp án:", "S =", dấu nháy, dấu chấm cuối. */
    function cleanTextAnswer(s) {
        let a = String(s == null ? '' : s).replace(/\s+/g, ' ').trim();
        a = a.replace(/^[\s"'`*•\-\u2022]+/, '');
        for (let i = 0; i < 3; i++) {
            const before = a;
            a = a.replace(/^(vậy\s+|vay\s+)?(đáp án|dap an|answer|kết quả|ket qua|giá trị|gia tri|lời giải|loi giai)\s*(là|la)?\s*[:：\-]?\s*/i, '');
            a = a.replace(/^[A-Za-zÀ-ỹ]{1,12}\s*=\s*/, '');   // "S = ", "x = "
            a = a.replace(/^[\s"'`*•]+|[\s"'.。,;]+$/g, '');
            if (a === before) break;
        }
        if (/=/.test(a)) {
            const parts = a.split('=').map(x => x.trim()).filter(Boolean);
            if (parts.length && parts[parts.length - 1].length <= 40) a = parts[parts.length - 1];
        }
        return a.trim();
    }

    /** Tách đáp án tự luận: 1 ô -> 1 giá trị, nhiều ô -> nhiều dòng (hoặc "a; b"). */
    function screenTextAnswers(text, cap) {
        const n = Math.max(1, (cap && cap.blanks) || 1);
        let lines = String(text || '').split('\n').map(l => l.trim()).filter(Boolean);
        if (n > 1 && lines.length === 1 && /[;|]/.test(lines[0])) {
            lines = lines[0].split(/[;|]/).map(x => x.trim()).filter(Boolean);
        }
        const finish = (v) => {
            let x = cleanTextAnswer(v);
            if (cap && cap.digitOnly) {
                const d = x.replace(/[^0-9,.\-\/]/g, '');
                if (d) x = d;
            }
            return x;
        };
        lines = lines.map(finish).filter(Boolean);
        if (n === 1) {
            const picked = finish(pickTextAnswer(String(text || ''))) || (lines.length ? lines[lines.length - 1] : finish(text));
            return [picked];
        }
        const out = lines.slice(0, n);
        while (out.length < n) out.push('');
        return out;
    }

    function resolveScreenAnswer(raw, cap) {
        const text = String(raw == null ? '' : raw).trim();
        const opts = cap.options || [];
        if (cap.kind === 'choice') {
            // ① AI trả nguyên văn nội dung lựa chọn -> khớp duy nhất
            let idx = matchOptionIndexByText(text, opts.map(o => o.text));
            // ② chữ cái A..H (bản cũ: "Đáp án: C" bị đọc thành chữ "n" trong "án" -> luôn ra A)
            if (idx < 0) idx = pickChoiceLetterIndex(text, opts.length);
            if (idx < 0 || idx >= opts.length) idx = -1;
            return { kind: 'choice', answer: idx, raw: text, guessed: idx < 0 };
        }
        if (cap.kind === 'truefalse') {
            const rows = Math.max(2, cap.tfRows || 0);
            const r = parseTfSequence(text, rows);
            return {
                kind: 'truefalse', answer: r.values, raw: text,
                guessed: !r.values.length, partial: r.partial
            };
        }
        const answers = screenTextAnswers(text, cap);
        return { kind: 'text', answer: answers[0] || '', answers, raw: text, guessed: !answers.some(Boolean) };
    }

    function showScreenAnswer(cap, resolved, model) {
        let label;
        if (resolved.kind === 'text') {
            const arr = (Array.isArray(resolved.answers) && resolved.answers.length ? resolved.answers : [resolved.answer])
                .map(v => String(v == null ? '' : v));
            label = arr.length > 1
                ? arr.map((v, i) => `ô ${i + 1}: "${v}"`).join(' · ')
                : `"${arr[0] || ''}"`;
        }
        else if (resolved.kind === 'truefalse') label = (Array.isArray(resolved.answer) ? resolved.answer : []).map(v => String(v).toLowerCase() === 'true' ? 'Đ' : 'S').join(' ');
        else label = `${String.fromCharCode(65 + resolved.answer)}. ${compact((cap.options[resolved.answer] || {}).text || '', 70)}`;
        answerSection.style.display = 'block';
        downloadSection.style.display = 'none';
        answerInputContainer.innerHTML = `<div style="background:#ecfdf5;border:1px solid #a7f3d0;border-radius:9px;padding:8px 9px;font-size:12px;color:#047857;line-height:1.45;">
            <b>📸 Đọc từ màn hình</b> (${kindLabel(cap.kind)}${cap.options.length ? ' · ' + cap.options.length + ' lựa chọn' : ''})<br>
            <span style="color:#333;">🤖 ${esc(model)}: <b>${esc(label)}</b></span>
        </div>`;
        setStatus(`🤖 ${model}: ${label}`);
    }

    /** Nộp đáp án cho chế độ đọc màn hình. */
    async function submitScreenAnswer(cap, resolved, qid) {
        // (a) TRẮC NGHIỆM: màn hình không có idOption -> buộc bấm trên web
        if (resolved.kind === 'choice') {
            if (resolved.answer < 0) return { ok: false, via: 'none', clicked: 0, why: 'AI không đọc được đáp án' };
            if (sendMode() === 'api') log('INFO', 'SEND', 'OCR + trắc nghiệm: không có idOption → nộp bằng bấm trên màn hình');
            const opt = cap.options[resolved.answer];
            let el = opt && opt.el;
            if (!el || (el.isConnected === false)) {
                // web có thể vừa render lại (mất tham chiếu cũ) -> tìm lại theo đúng nội dung lựa chọn
                const again = screenOptions();
                const i2 = again.findIndex(o => normTight(o.text) === normTight(opt && opt.text));
                if (i2 >= 0) el = again[i2].el;
            }
            if (!el) return { ok: false, via: 'none', clicked: 0, why: 'không thấy lựa chọn tương ứng trên màn hình' };
            const cv = await clickChoiceVerified(el);
            await sleep(120);
            let clicked = 1;
            const sb = await clickSubmitWhenReady(1200);
            if (sb.clicked) clicked++;
            if (qid) uiSubmittedQid = qid;
            if (!cv.verified) log('WARN', 'SEND', 'Bấm lựa chọn nhưng không thấy web đổi trạng thái — nên kiểm tra tay câu này', { answer: resolved.answer });
            return { ok: true, via: 'bấm màn hình', clicked, why: '' };
        }
        // (b) ĐÚNG-SAI: ưu tiên request API nếu người dùng chọn.
        //     Câu ĐIỀN ĐÁP ÁN xử lý riêng bên dưới: mặc định gửi JSON y như web.
        if (resolved.kind === 'truefalse' && sendMode() === 'api') {
            try {
                const r = await sendAnswerSmart(resolved.kind, resolved.answer, qid);
                if (r && r.ok) { uiSubmittedQid = qid; return { ok: true, via: 'request API', clicked: 0, why: '' }; }
                log('WARN', 'SEND', 'Request API không nhận (OCR) → bấm trên màn hình');
            } catch (e) {
                log('WARN', 'SEND', 'Request API lỗi (OCR): ' + e.message + ' → bấm trên màn hình');
            }
        }
        if (resolved.kind === 'text') {
            const answers = (Array.isArray(resolved.answers) && resolved.answers.length ? resolved.answers : [resolved.answer])
                .map(v => String(v == null ? '' : v).trim());

            // ---- (1) GỬI JSON giống hệt web: dataOptionText [...] — không cần gõ vào ô ----
            if (ocrTextMode() === 'json') {
                setStatus('📡 Gửi câu trả lời ngắn bằng JSON (giống web)...');
                const rj = await sendTextAnswerViaJson(answers, qid);
                if (rj.ok) {
                    if (qid) uiSubmittedQid = qid;
                    const payload = rj.payload || {};
                    log('OK', 'SEND', `Nộp câu ngắn bằng JSON: ${(payload.dataOptionText || answers).map(v => '"' + v + '"').join(' + ')}`, {
                        payload, soONhap: answers.length, nextStepId: rj.nextStepId || null
                    });
                    return { ok: true, via: 'JSON dataOptionText', clicked: 0, why: '' };
                }
                log('WARN', 'SEND', `JSON không nhận (${rj.why || 'không rõ'}) → chuyển sang điền ô trên web`);
                setStatus('⌨️ JSON không nhận — điền ô trên web...');
            }

            let boxes = findAnswerInputs();
            if (!boxes.length) {
                const one = findAnswerInputBox();
                if (one) boxes = [one];
            }
            if (!boxes.length) {
                const mq = mathFieldCandidates();
                if (mq.length) {
                    let mqFilled = 0;
                    const n2 = Math.min(mq.length, answers.length);
                    for (let i = 0; i < n2; i++) {
                        if (!answers[i]) continue;
                        try {
                            mq[i].scrollIntoView({ block: 'center' });
                            clickOnPage(mq[i]);
                            const inner = mq[i].querySelector('textarea, input[type="text"], input:not([type])');
                            if (inner) {
                                if (fillAnswerInput(inner, answers[i])) mqFilled++;
                            } else {
                                const sel = window.getSelection();
                                const range = document.createRange();
                                range.selectNodeContents(mq[i]);
                                sel.removeAllRanges();
                                sel.addRange(range);
                                document.execCommand('insertText', false, answers[i]);
                                if (String(mq[i].textContent || '').indexOf(answers[i]) >= 0) mqFilled++;
                            }
                            ['input', 'change', 'keyup', 'blur'].forEach(t => mq[i].dispatchEvent(new Event(t, { bubbles: true })));
                        } catch (e) { /* ignore */ }
                        await sleep(120);
                    }
                    await sleep(160);
                    let mqClicked = 0;
                    const mqSb = await clickSubmitWhenReady(1500);
                    if (mqSb.clicked) mqClicked++;
                    if (qid) uiSubmittedQid = qid;
                    log('OK', 'SEND', `Đã điền ${mqFilled}/${n2} ô MathQuill: ${answers.slice(0, n2).map(v => '"' + v + '"').join(', ')}`, { bamNut: mqClicked });
                    return { ok: mqFilled > 0, via: 'bấm màn hình', clicked: mqClicked, why: mqFilled ? '' : 'không ghi được vào ô MathQuill' };
                }
            }
            if (!boxes.length) {
                log('WARN', 'SEND', 'Không thấy ô nhập đáp án trên màn hình — danh sách ô ứng viên bên dưới', {
                    ungVien: answerInputCandidates(null, true).slice(0, 6)
                });
                return { ok: false, via: 'none', clicked: 0, why: 'không thấy ô nhập đáp án trên màn hình' };
            }
            const n = Math.min(boxes.length, answers.length);
            let filled = 0;
            for (let i = 0; i < n; i++) {
                if (!answers[i]) continue;
                if (fillAnswerInput(boxes[i], answers[i])) filled++;
                await sleep(80);
            }
            try { boxes[Math.max(0, n - 1)].blur(); } catch (e) { /* ignore */ }
            await sleep(180);
            let clicked = 0;
            const sb2 = await clickSubmitWhenReady(1500);
            if (sb2.clicked) clicked++;
            else log('WARN', 'SEND', 'Nút nộp đang khoá (' + sb2.why + ') — thử Enter trong ô đáp án');
            if (!clicked) {
                try {
                    const el = boxes[0];
                    el.focus({ preventScroll: true });
                    ['keydown', 'keypress', 'keyup'].forEach(t => {
                        el.dispatchEvent(new KeyboardEvent(t, { key: 'Enter', code: 'Enter', keyCode: 13, which: 13, bubbles: true, cancelable: true }));
                    });
                } catch (e) { /* ignore */ }
            }
            if (qid) uiSubmittedQid = qid;
            log('OK', 'SEND', `Đã điền ${filled}/${n} ô đáp án: ${answers.slice(0, n).map(v => '"' + v + '"').join(', ')}`, {
                soONhap: boxes.length, daDien: filled, bamNut: clicked
            });
            return { ok: filled > 0, via: 'bấm màn hình', clicked, why: filled ? '' : 'không ghi được chữ vào ô đáp án' };
        }
        const rows = tfRows();
        if (!rows.length) return { ok: false, via: 'none', clicked: 0, why: 'không thấy hàng nút Đúng/Sai' };
        const arr = Array.isArray(resolved.answer) ? resolved.answer : [];
        if (arr.length < rows.length) {
            return { ok: false, via: 'none', clicked: 0, why: `thiếu ý Đúng/Sai (${arr.length}/${rows.length})` };
        }
        const n = rows.length;
        let clicked = 0, verified = 0;
        for (let i = 0; i < n; i++) {
            const btn = String(arr[i]).toLowerCase() === 'true' ? rows[i].yes : rows[i].no;
            if (!btn) continue;
            const cv = await clickChoiceVerified(btn.el);
            clicked++;
            if (cv.verified) verified++;
            await sleep(110);
        }
        if (verified < clicked) {
            // thử lại đúng những hàng chưa đổi trạng thái
            for (let i = 0; i < n; i++) {
                const btn = String(arr[i]).toLowerCase() === 'true' ? rows[i].yes : rows[i].no;
                if (!btn) continue;
                const st = choiceState(btn.el);
                try { pointerSequence(btn.el); keyboardActivate(btn.el); } catch (e) { /* ignore */ }
                await sleep(130);
                if (choiceState(btn.el) !== st) verified++;
            }
        }
        if (clicked) log(verified >= clicked ? 'OK' : 'WARN', 'SEND', `Đúng/Sai: bấm ${clicked} nút — web xác nhận ${verified}/${clicked}`);
        if (qid) uiSubmittedQid = qid;
        return { ok: clicked > 0, via: 'bấm màn hình', clicked, why: clicked ? '' : 'không bấm được nút Đúng/Sai' };
    }

    async function runPipelineOCR(reason) {
        if (cycleRunning) return false;
        if (!getIdsFromUrl()) {
            setStatus('⏸ Vui lòng mở một câu hỏi cụ thể.');
            return false;
        }
        const qid = currentQuestionId;
        cycleRunning = true;
        cycleStartedAt = Date.now();
        const token = ++pipelineToken;
        const aborted = () => token !== pipelineToken;
        const tAll = performance.now();

        try {
            return await withTimeout((async () => {
                setStatus(`📸 [${reason || 'auto'}] Đang đọc màn hình câu ${String(qid).slice(0, 8)}...`);
                ocrTotal++;
                let cap;
                try {
                    cap = captureScreenQuestion();
                } catch (e) {
                    throw new Error('Lỗi khi đọc màn hình: ' + (e && e.message ? e.message : e));
                }
                if (aborted()) return false;
                if (!cap.stem || cap.stem.length < 10) throw new Error(`Không đọc được chữ trên màn hình (khối ${cap.root}) — cuộn lên đầu đề rồi thử lại`);
                log('INFO', 'OCR', `Đọc màn hình ${cap.ms}ms → ${kindLabel(cap.kind)} | ${cap.stem.length} ký tự`
                    + (cap.options.length ? ' | ' + cap.options.length + ' lựa chọn' : '')
                    + (cap.blanks ? ' | ' + cap.blanks + ' ô nhập' : '')
                    + (cap.digitOnly ? ' | chỉ chữ số' : ''), {
                    khoi: cap.root,
                    de: cap.stem.slice(0, 700),
                    luaChon: cap.options.map(o => o.text.slice(0, 120)),
                    oNhap: cap.blanksInfo,
                    tfRows: cap.tfRows
                });

                const cacheKey = 'ocr:' + hashStr(cap.stem + '|' + cap.options.map(o => o.text).join('|'));
                const cached = ocrCache.get(cacheKey);
                let resolved, usedModel = 'cache', aiMs = 0;
                if (cached && Date.now() - cached.at < A_CACHE_TTL) {
                    resolved = cached.answer;
                    log('INFO', 'OCR', 'Màn hình này đã giải trước đó → dùng lại đáp án, không gọi AI');
                } else {
                    const r = await askGemini(buildScreenPrompt(cap), cap.kind);
                    if (aborted()) return false;
                    aiMs = r.ms;
                    usedModel = r.model;
                    resolved = resolveScreenAnswer(r.text, cap);

                    // Chưa chắc chắn -> hỏi lại AI 1 lần với yêu cầu chặt hơn (chỉ khi còn thời gian)
                    if ((resolved.guessed || resolved.partial) && (performance.now() - tAll) < 8000) {
                        log('WARN', 'OCR', 'AI trả lời chưa rõ → hỏi lại 1 lần, đòi đúng định dạng', { raw: String(r.text || '').slice(0, 200) });
                        try {
                            const r2 = await askGemini(buildStrictPrompt(cap, resolved), cap.kind);
                            if (aborted()) return false;
                            const res2 = resolveScreenAnswer(r2.text, cap);
                            aiMs += r2.ms;
                            if (!res2.guessed && !res2.partial) usedModel = r2.model;
                            resolved = res2;
                        } catch (e2) {
                            log('WARN', 'OCR', 'Hỏi lại không được: ' + e2.message);
                        }
                    }
                    // Không chắc thì KHÔNG nộp: thà chậm 1 nhịp còn hơn nộp sai đáp án.
                    if (resolved.guessed || resolved.partial) {
                        throw new Error(resolved.partial
                            ? 'AI trả thiếu ý Đúng/Sai — không nộp để tránh sai (sẽ thử lại với model khác)'
                            : 'AI không trả về đáp án rõ ràng — không nộp để tránh sai (sẽ thử lại với model khác)');
                    }
                    cacheSet(ocrCache, cacheKey, { answer: resolved, at: Date.now() });
                }
                showScreenAnswer(cap, resolved, usedModel);

                const sigBefore = cap.sig;
                const sendRes = await submitScreenAnswer(cap, resolved, qid);
                if (aborted()) return false;

                if (!sendRes.ok) {
                    log('WARN', 'SEND', `Không nộp được ở chế độ OCR: ${sendRes.why}`);
                    throw new Error('Không nộp được đáp án: ' + sendRes.why);
                }
                log('OK', 'SEND', `Đã nộp ở chế độ OCR bằng ${sendRes.via} (${kindLabel(resolved.kind)})`, { answer: resolved.answer, clicked: sendRes.clicked });

                answeredQids.add(qid);
                ocrAnswered.add(qid);
                pollInfo.set(qid, { at: Date.now(), result: true });
                failCount[qid] = 0;
                ocrOk++;

                setStatus('📸 Đã nộp — chờ web ghi nhận...');
                // Gửi bằng JSON thì màn hình không đổi gì -> không cần chờ lâu như khi bấm tay
                const viaJson = sendRes.via === 'JSON dataOptionText';
                const waitMs = viaJson
                    ? Math.min(1200, getClickWait())
                    : (resolved.kind === 'text' ? getClickWait() * 3 : getClickWait() * 2);
                const moved = await waitForQuestionChange(sigBefore, waitMs);
                if (aborted()) return false;
                if (moved) {
                    const totalMs = Math.round(performance.now() - tAll);
                    setStatus('➡️ Web đã sang câu mới (không reload).');
                    log('OK', 'PIPE', `[OCR] Xong câu ${String(qid).slice(0, 8)} — tổng ${totalMs}ms (đọc ${cap.ms}ms + AI ${aiMs}ms)`, {
                        model: usedModel, answer: resolved.answer, totalMs, chuyenCau: 'web tự sang'
                    });
                    return true;
                }

                if (getDelay()) { await sleep(getDelay()); if (aborted()) return false; }
                setStatus('➡️ Bấm nút chuyển câu trên màn hình...');
                if (await clickNextQuestionButton(resolved.kind === 'truefalse' ? 9000 : 12000)) {
                    const totalMs = Math.round(performance.now() - tAll);
                    log('OK', 'PIPE', `[OCR] Xong câu ${String(qid).slice(0, 8)} — tổng ${totalMs}ms`, {
                        model: usedModel, answer: resolved.answer, totalMs, chuyenCau: 'bấm nút'
                    });
                    return true;
                }
                if (pendingNext && pendingNext.qid === qid && pendingNext.nextStepId) {
                    if (spaGotoStep(pendingNext.nextStepId) && await waitForQuestionChange(sigBefore, 3000)) return true;
                }
                throw new Error('Đã nộp nhưng web không chuyển câu (xem Logs)');
            })(), PIPELINE_TIMEOUT, 'pipeline-ocr');

        } catch (e) {
            failCount[qid] = (failCount[qid] || 0) + 1;
            const cool = Math.min(5 * failCount[qid], 60);
            cooldownUntil = Date.now() + cool * 1000;
            setStatus(`❌ ${e.message}`);
            setStatusSub(`Lỗi lần ${failCount[qid]} — nghỉ ${cool}s`);
            log('ERR', 'OCR', `Lỗi đọc màn hình câu ${String(qid).slice(0, 8)}: ${e.message}`, { failCount: failCount[qid], cooldownSec: cool });
            if (failCount[qid] >= 3) {
                log('ERR', 'OCR', `Câu ${String(qid).slice(0, 8)} hỏng ${failCount[qid]} lần — tool KHÔNG tự bịa đáp án. Chọn tay trên web rồi bấm câu tiếp theo.`, null);
                setStatus('⚠️ Câu này tool không đọc chắc được — chọn tay 1 lần nhé');
            }
            return false;
        } finally {
            cycleRunning = false;
            cycleStartedAt = 0;
            if (token === pipelineToken) btnImport.disabled = false;
        }
    }

