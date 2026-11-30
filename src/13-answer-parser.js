// ==== MODULE HEADER ====
// MODULE: 13-answer-parser.js
// Bộ đọc đáp án (QUAN TRỌNG)
// ------------------------------------------------------------
// Biến câu trả lời thô của AI thành đáp án dùng được: khớp nguyên văn lựa chọn, chữ cái A–H, dãy D/S + T/F, nhóm "Đúng: a,c / Sai: b,d", tự luận; KHÔNG tự bịa ý thiếu.
// Điểm vào: parseAiAnswer(), resolveAnswer(), parseTfSequence()
// ==== END MODULE HEADER ====
    // ==========================================
    // 7b. BỘ ĐỌC ĐÁP ÁN (V12.1) — chắc tay hơn, không đoán bừa
    // ==========================================
    function oneLine(s) {
        return String(s == null ? '' : s).replace(/\s+/g, ' ').trim();
    }
    /** Tách câu trả lời AI thành từng dòng, bỏ bullet markdown. */
    function answerLines(text) {
        return String(text || '')
            .replace(/\r/g, '')
            .split('\n')
            .map(l => l.replace(/^[\s>*•\-+]+/, '').trim())
            .filter(Boolean);
    }
    const EXPLAIN_RE = /^(giải\s*thích|giai\s*thich|vì\b|vi\s|do\s+đó|do\s+do|ta\s+có|ta\s+co|suy\s+ra|nhận\s+thấy|nhan\s+thay|phân\s+tích|phan\s+tich|cách\s+giải|cach\s+giai|explanation|lời\s+giải|loi\s+giai|quy\s+đồng|quy\s+dong|tính\b|tinh\s)/i;
    /** Các dòng có khả năng là đáp án (bỏ dòng giải thích dài dòng). */
    function answerLikeLines(text) {
        const all = answerLines(text);
        const keep = all.filter(l => !EXPLAIN_RE.test(l.replace(/[*`#]/g, '').trim()));
        return keep.length ? keep : all;
    }
    /** Bỏ dấu + lowercase, giữ số và phép tính; dùng để so nội dung lựa chọn. */
    function normLoose(s) {
        return String(s == null ? '' : s)
            .replace(/[−–—]/g, '-')
            .toLowerCase()
            .normalize('NFD').replace(/[\u0300-\u036f]/g, '')
            .replace(/đ/g, 'd')
            .replace(/[^0-9a-z+\-*/=.,;:%()^ ]+/g, ' ')
            .replace(/\s+/g, ' ')
            .trim();
    }
    /** Dạng "chặt": bỏ luôn khoảng trắng + dấu câu rườm rà (để so nguyên văn). */
    function normTight(s) {
        return normLoose(s).replace(/[()]/g, '').replace(/[\s.,;:]+/g, '');
    }
    function idOfOptionAt(opts, idx) {
        const o = opts && opts[idx];
        if (!o) return null;
        const idv = Number(o.idOption);
        return Number.isFinite(idv) ? idv : idx + 1;
    }
    /**
     * AI trả về NGUYÊN VĂN nội dung một lựa chọn thay vì chữ cái -> tìm đúng lựa chọn đó.
     * Chỉ nhận khi khớp DUY NHẤT (2 lựa chọn trùng chữ thì bỏ, để nhánh chữ cái quyết).
     */
    function matchOptionIndexByText(rawText, optionTexts) {
        const cands = (optionTexts || []).map(t => String(t || ''));
        if (!cands.length) return -1;
        const whole = normTight(rawText);
        const findUnique = (keys) => {
            const hits = [];
            for (let i = 0; i < cands.length; i++) {
                const t = normTight(cands[i]);
                if (t.length >= 2 && keys.indexOf(t) !== -1) hits.push(i);
            }
            return hits.length === 1 ? hits[0] : -1;
        };
        if (whole.length >= 2) {
            let hit = findUnique([whole]);
            // "B. Hải Phòng" -> bỏ nhãn B. rồi so lại
            if (hit < 0) hit = findUnique([normTight(String(rawText || '').replace(/^\s*[A-Ha-h]\s*[).:\-]\s*/, ''))]);
            if (hit >= 0) return hit;
        }
        const keys = [];
        answerLikeLines(rawText).forEach(l => {
            const t = normTight(l);
            if (t.length >= 2) keys.push(t);
            const stripped = normTight(String(l).replace(/^[A-Ha-h]\s*[).:\-]\s*/, ''));
            if (stripped.length >= 2 && stripped !== t) keys.push(stripped);
        });
        if (keys.length) {
            const hit = findUnique(keys);
            if (hit >= 0) return hit;
        }
        return -1;
    }
    /**
     * Lấy chữ cái lựa chọn (A..H) trong câu trả lời AI. Trả index 0-based, -1 nếu không thấy.
     * Sửa lỗi bản cũ: "Đáp án: C" bị đọc thành chữ "n" (trong "án") -> luôn ra A.
     */
    function pickChoiceLetterIndex(rawText, nOpt) {
        const n = Math.max(1, Math.min(nOpt || 4, 8));
        const letters = 'ABCDEFGH'.slice(0, n);
        const CL = '[' + letters + ']';
        const t = String(rawText || '').replace(/[*`#]/g, '').trim();
        if (!t) return -1;
        // Giữ bản "còn từ khoá" để đọc cụm "đáp án là B" (bản `up` bên dưới đã xoá từ khoá).
        const rawUp = deaccentUpper(t).replace(/\s+/g, ' ').trim();
        const up = deaccentUpper(t)
            .replace(/\b(DAP\s*AN|DAP\s*SO|KET\s*QUA|ANSWER|RESULT|LUA\s*CHON|PHUONG\s*AN|CHON|OPTION|DUNG\s*LA)\b/g, ' ')
            .replace(/\s+/g, ' ')
            .trim();
        const flat = up.replace(/[^A-Z0-9:=]/g, ' ').replace(/\s+/g, ' ').trim();
        const toIdx = (ch) => {
            const i = String(ch || '').toUpperCase().charCodeAt(0) - 65;
            return i >= 0 && i < n ? i : -1;
        };
        const lastLetter = (s) => {
            const mm = String(s || '').toUpperCase().match(new RegExp(CL + '(?![A-Z0-9])', 'g'));
            return mm && mm.length ? mm[mm.length - 1].charAt(0) : '';
        };

        // ① ngay sau ":" hoặc "=" — chắc nhất ("Đáp án: B", "Chọn = C")
        let m = flat.match(new RegExp('[:=]\\s*' + CL + '(?![A-Z0-9])'));
        if (m) { const i = toIdx(lastLetter(m[0])); if (i >= 0) return i; }

        // ①b ngay sau từ khoá "đáp án là / chọn / kết quả" — lấy chữ ĐẦU TIÊN sau từ khoá
        //     ("Đáp án là B (không phải C)" phải ra B; trước đây lấy chữ cuối -> ra C, sai)
        m = rawUp.match(new RegExp('(?:DAP\\s*AN|KET\\s*QUA|ANSWER|LUA\\s*CHON|PHUONG\\s*AN|CHON|DUNG\\s*LA)\\s*(?:DUNG\\s*LA|LA|IS)?[^A-Z0-9]{0,6}' + CL + '(?![A-Z0-9])'));
        if (m) { const i = toIdx(lastLetter(m[0])); if (i >= 0) return i; }

        // ② cả câu chỉ có đúng 1 chữ cái ("B", "B.", "(B)")
        const only = up.replace(/[^A-Z]/g, '');
        if (only.length === 1 && up.replace(/[^A-Z0-9]/g, '').length <= 2) return toIdx(only);

        // ③ chữ cái mở đầu dòng ("B. Hà Nội", "C) 12")
        m = up.match(new RegExp('^' + CL + '\\s*[).:,\\-]'));
        if (m) { const i = toIdx(String(m[0]).replace(/[^A-Z]/g, '').charAt(0)); if (i >= 0) return i; }

        // ④ chữ cái đứng riêng — lấy cái CUỐI ("... => C", "chọn C vì ...")
        const solo = flat.match(new RegExp('(?:^| )' + CL + '(?![A-Z0-9])', 'g'));
        if (solo && solo.length) { const i = toIdx(lastLetter(solo[solo.length - 1])); if (i >= 0) return i; }

        // ⑤ số thứ tự lựa chọn ("1", "2.") — chỉ nhận khi câu trả lời rất ngắn
        const shortNum = oneLine(t).match(/^\(?(\d{1,2})\)?[.)]?$/);
        if (shortNum) {
            const v = Number(shortNum[1]);
            if (v >= 1 && v <= n) return v - 1;
            if (v === 0) return 0;
        }
        return -1;
    }
    /**
     * Làm sạch đáp án TỰ LUẬN trước khi điền/nộp: bỏ markdown, nháy, tiền tố "đáp án:",
     * dấu chấm/phẩy cuối câu (nhưng GIỮ "3.5" / "0,5" vì đó là số thực).
     */
    function sanitizeTextAnswer(raw) {
        let a = String(raw == null ? '' : raw).replace(/\u00a0/g, ' ').replace(/[*`#]/g, '').trim();
        a = a.replace(/^[\s"'\u201c\u201d\u2018\u2019•\-–—]+|[\s"'\u201c\u201d\u2018\u2019•]+$/g, '');
        a = stripAnswerPrefix(a);
        a = a.replace(/^[\s"'「『]+|["'」』]+$/g, '').trim();
        if (/[.;:,]$/.test(a) && !/\d[.,]\d$/.test(a)) a = a.replace(/[.;:,]+$/, '').trim();
        return a;
    }

    /** Lấy dòng nào là đáp án cuối cùng của câu tự luận (bỏ "Đáp án:", bỏ đoạn giải thích). */
    function pickTextAnswer(rawText) {
        const lines = answerLines(rawText).map(l => l.replace(/[*`#]/g, '').trim()).filter(Boolean);
        if (!lines.length) return '';
        const prefRe = /^(vậy\s+|vay\s+)?(đáp\s*án|dap\s*an|kết\s*quả|ket\s*qua|answer|result|giá\s*trị|gia\s*tri)\b/i;
        for (let i = lines.length - 1; i >= 0; i--) {
            if (prefRe.test(lines[i])) {
                const v = stripAnswerPrefix(lines[i]);
                if (v && v.length <= 90) return v;
            }
        }
        for (let i = lines.length - 1; i >= 0; i--) {
            const l = lines[i];
            if (EXPLAIN_RE.test(l)) continue;
            if (l.length > 70) continue;
            if (/[:：]$/.test(l)) continue;
            return l;
        }
        return lines[lines.length - 1];
    }
    /**
     * Đọc dãy Đúng/Sai. Trả { values, partial }.
     * Sửa lỗi bản cũ: regex /true|false|...|t|f/ khớp cả chữ "t"/"f" nằm trong từ khác
     * ("thì", "for") -> đọc sai ý; và khi thiếu ý thì tự điền "false" -> nộp sai âm thầm.
     */
    function parseTfSequence(rawText, n) {
        const need = Math.max(1, n || 1);
        const raw = String(rawText || '').replace(/[*`#]/g, '').trim();
        const lines = answerLines(raw);
        const toVal = (c) => (c === 'D' ? 'true' : 'false');
        // D/S (Đúng/Sai) hoặc T/F (True/False). Chỉ nhận khi CẢ DÒNG đúng bằng số ý,
        // nên chữ "t"/"f" nằm trong từ khác ("thì", "for") vẫn không bị đọc nhầm.
        const seqFromLine = (line) => {
            const up = deaccentUpper(line).replace(/[^DSTF\s,;.\-\/|]/g, '');
            const glued = up.replace(/[\s,;.\-\/|]+/g, '');
            if (glued.length !== need) return null;
            if (/^[DS]+$/.test(glued)) return [...glued].map(toVal);
            if (/^[TF]+$/.test(glued)) return [...glued].map(c => (c === 'T' ? 'true' : 'false'));
            return null;
        };

        // ⓪ nhóm theo chữ cái ý: "Đúng: a, c" + "Sai: b, d" (AI hay trả kiểu này với câu 4 ý)
        const byGroup = new Array(need).fill(null);
        let grouped = false;
        lines.forEach(l => {
            const u = deaccentUpper(l);
            const yes = u.match(/^(?:DAP\s*AN\s*[:\-]?\s*)?(DUNG|TRUE|PHAI|YES)\s*[:\-]\s*(.+)$/);
            const no = u.match(/^(?:DAP\s*AN\s*[:\-]?\s*)?(SAI|FALSE|KHONG|NO)\s*[:\-]\s*(.+)$/);
            if (!yes && !no) return;
            const val = yes ? 'true' : 'false';
            // Chỉ nhận khi phần sau dấu ":" là DANH SÁCH CHỮ CÁI Ý (a, c / b và d),
            // tránh nhầm với câu giải thích "Đúng: ý A và C không liên quan".
            const body = String(yes ? yes[2] : no[2]).trim();
            if (!/^[A-H](?:[\s,;&+.\/]*[A-H])*$/.test(body)) return;
            const letters = body.match(/[A-H]/g) || [];
            if (!letters.length) return;
            grouped = true;
            letters.forEach(ch => {
                const i2 = ch.charCodeAt(0) - 65;
                if (i2 >= 0 && i2 < need) byGroup[i2] = val;
            });
        });
        if (grouped) {
            const filled = byGroup.filter(Boolean).length;
            if (filled === need) return { values: byGroup.slice(), partial: false };
            if (filled > 0) return { values: byGroup.filter(Boolean), partial: true };
        }

        // ① dãy D/S (hoặc T/F) thuần trên 1 dòng ("DSDS", "Đ S Đ S", "T F T F")
        for (let i = lines.length - 1; i >= 0; i--) {
            const s = seqFromLine(lines[i]);
            if (s) return { values: s, partial: false };
        }

        // ② mỗi dòng 1 ý ("a. Đúng" / "b) Sai") — giữ đúng thứ tự a,b,c,d
        const per = [];
        for (const l of lines) {
            const s = seqFromLine(l);
            if (s) { per.push(...s); continue; }
            const u = deaccentUpper(l).replace(/^[A-Z0-9]{1,3}\s*[).:\-]\s*/, '').trim();
            const words1 = u.split(/[\s,;.\-\/|]+/).filter(Boolean);
            const oneWord = words1.length === 1 ? words1[0] : '';
            if (/^(DUNG|TRUE|PHAI|YES)\b/.test(u) || oneWord === 'D' || oneWord === 'T') per.push('true');
            else if (/^(SAI|FALSE|KHONG|NO)\b/.test(u) || oneWord === 'S' || oneWord === 'F') per.push('false');
        }
        if (per.length >= need) return { values: per.slice(0, need), partial: false };

        // ③ theo từ khoá trọn vẹn trong cả câu
        const up = deaccentUpper(raw).replace(/\b(DAP\s*AN|DAP\s*SO|KET\s*QUA|ANSWER|RESULT)\b/g, ' ');
        const words = [];
        const re = /\b(TRUE|FALSE|DUNG|SAI|PHAI|KHONG|YES|NO)\b/g;
        let m;
        while ((m = re.exec(up)) !== null) words.push((m[1] === 'TRUE' || m[1] === 'DUNG' || m[1] === 'PHAI' || m[1] === 'YES') ? 'true' : 'false');
        if (words.length >= need) return { values: words.slice(0, need), partial: false };

        // ④ không đủ -> trả phần đọc được + cờ thiếu (TUYỆT ĐỐI không tự bịa cho đủ)
        const best = per.length >= words.length ? per : words;
        return { values: best.slice(0, need), partial: best.length < need };
    }

    /** Bỏ dấu nháy, markdown, tiền tố "đáp án:"... */
    function stripAnswerPrefix(raw) {
        return String(raw || '')
            .replace(/[*`#]/g, '')
            .trim()
            .replace(/^(đáp\s*án|đáp\s*số|kết\s*quả|answer|result|chọn|đa)\s*[:：=.\-]?\s*/i, '')
            .trim();
    }

    /** Bỏ dấu tiếng Việt + viết hoa: để "Đáp án"/"Dáp án" không bị đọc nhầm thành chữ cái D. */
    function deaccentUpper(s) {
        return String(s || '')
            .replace(/đ/g, 'd').replace(/Đ/g, 'D')
            .normalize('NFD').replace(/[\u0300-\u036f]/g, '')
            .toUpperCase();
    }

    function lastNonEmptyLine(text) {
        const lines = String(text || '').split('\n').map(l => l.trim()).filter(Boolean);
        return lines.length ? lines[lines.length - 1] : String(text || '').trim();
    }

    // Chuỗi Đ/S kiểu "DSĐS" (dài đúng bằng số mệnh đề) = câu Đúng/Sai
    function looksLikeTF(raw, n) {
        const line = lastNonEmptyLine(String(raw || '').replace(/[*`]/g, '')).trim();
        if (!line || !/^[DdSsĐđ\s,;.\-]+$/.test(line)) return false;
        const chars = [...line].filter(c => /[DdSsĐđ]/.test(c));
        return chars.length === n && n >= 2;
    }

    // Đọc đáp án AI; nếu dạng câu bị nhận nhầm thì tự đổi cách đọc (không gửi sai định dạng)
    function resolveAnswer(raw, kind, data) {
        const opts = getOptions(data);
        const n = opts.length;
        let k = kind;
        // Web đang có hàng nút Đúng/Sai -> đó mới là dạng thật (API có thể trả nhầm typeAnswer)
        if (k === 'choice' && tfRowCount() >= 2) {
            try {
                const tf = parseAiAnswer(raw, 'truefalse', opts);
                log('WARN', 'AI', 'Web đang hiện nút Đúng/Sai → đọc đáp án theo dạng Đúng/Sai');
                return { kind: 'truefalse', answer: tf };
            } catch (eTf) { /* không đọc được thì thử kiểu trắc nghiệm bên dưới */ }
        }
        if (k === 'choice' && looksLikeTF(raw, n)) {
            log('WARN', 'AI', 'AI trả về dãy Đ/S → đổi sang dạng Đúng/Sai');
            k = 'truefalse';
        }
        try {
            return { kind: k, answer: parseAiAnswer(raw, k, opts) };
        } catch (e) {
            const alt = k === 'choice' ? 'truefalse' : (k === 'truefalse' ? 'choice' : null);
            if (alt) {
                try {
                    const ans = parseAiAnswer(raw, alt, opts);
                    log('WARN', 'AI', `Đọc lại theo dạng ${alt} → OK`);
                    return { kind: alt, answer: ans };
                } catch (e2) { /* giữ lỗi gốc */ }
            }
            throw e;
        }
    }

    function parseAiAnswer(raw, kind, opts) {
        const text = String(raw || '').replace(/[*`#]/g, '').trim();
        const optList = Array.isArray(opts) ? opts : [];

        if (kind === 'text') {
            const ans = sanitizeTextAnswer(pickTextAnswer(text));
            if (!ans) throw new Error('AI không trả về đáp án');
            return ans;
        }

        if (kind === 'truefalse') {
            const n = tfRowCount() || optList.length || 4;
            const r = parseTfSequence(text, n);
            if (r.values.length === n && !r.partial) return r.values;
            const err = new Error(`AI trả về thiếu ý Đúng/Sai (${r.values.length}/${n}): "${oneLine(text).slice(0, 80)}"`);
            err.partialAnswer = r.values;
            throw err;
        }

        // ---------- TRẮC NGHIỆM ----------
        const optTexts = optList.map(o => optionContent(o));
        const n = optList.length || 4;

        // ① AI trả nguyên văn nội dung lựa chọn -> khớp duy nhất (chính xác nhất)
        let idx = matchOptionIndexByText(text, optTexts);
        if (idx >= 0) return idOfOptionAt(optList, idx);

        // ② chữ cái A..H (bỏ dấu trước để "Đáp án"/"Dáp án" không bị đọc thành chữ D)
        idx = pickChoiceLetterIndex(text, n);
        if (idx >= 0) return idOfOptionAt(optList, idx);

        // ③ ID thật / thứ tự trong câu trả lời ngắn
        const validIds = optList.map(o => Number(o.idOption)).filter(x => Number.isFinite(x));
        const line = lastNonEmptyLine(text);
        const mId = text.match(/id\s*[:=]?\s*(\d+)/i);
        if (mId && validIds.includes(Number(mId[1]))) return Number(mId[1]);
        if (line.length <= 40) {
            const nums = (line.match(/\d+/g) || []).map(Number).filter(x => validIds.includes(x));
            if (nums.length === 1) return nums[0];
        }
        // ④ AI trả về đúng 1 con số = thứ tự đáp án (1 = A, 2 = B...; 0 = A)
        const onlyRaw = (deaccentUpper(line).match(/^\s*\(?(\d{1,2})\)?\s*[.)]?\s*$/) || [])[1];
        if (onlyRaw !== undefined) {
            const v = Number(onlyRaw);
            const byNumber = idOfOptionAt(optList, v === 0 ? 0 : v - 1);
            if (byNumber !== null && byNumber !== undefined) return byNumber;
        }
        throw new Error(`AI trả về không xác định được đáp án: "${oneLine(line).slice(0, 80)}"`);
    }

