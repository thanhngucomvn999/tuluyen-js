// ==== MODULE HEADER ====
// MODULE: 12-question-model.js
// Phân loại câu hỏi
// ------------------------------------------------------------
// Chuẩn hoá JSON API (content/options), nhận dạng dạng câu: trắc nghiệm / Đúng-Sai / điền đáp án, dựng prompt gửi AI.
// Điểm vào: detectKind(), buildPrompt(), getOptions()
// ==== END MODULE HEADER ====
    // ==========================================
    // 7. XỬ LÝ JSON & PHÂN LOẠI CÂU HỎI
    // ==========================================
    function cleanHtml(rawHtml) {
        if (!rawHtml) return '';
        let html = String(rawHtml);
        html = html.replace(/<img[^>]*>/gi, ' [hình] ');
        html = html.replace(/<br\s*\/?>/gi, '\n');
        html = html.replace(/<\/(p|div|li|tr)>/gi, '\n');
        html = html.replace(/<[^>]+>/g, ' ');
        html = html
            .replace(/&nbsp;/g, ' ')
            .replace(/&lt;/g, '<')
            .replace(/&gt;/g, '>')
            .replace(/&quot;/g, '"')
            .replace(/&#39;|&apos;/g, "'")
            .replace(/&amp;/g, '&');
        return html.split('\n')
            .map(line => line.replace(/[ \t]+/g, ' ').trim())
            .filter(line => line.length > 0)
            .join('\n');
    }

    function getLangData(data) {
        const ds = (data && data.dataStandard) || {};
        const langs = ds.languagesData || {};
        return langs[ds.currentLang] || langs.vi || Object.values(langs)[0] || { content: '', options: [] };
    }

    function getOptions(data) {
        const lang = getLangData(data);
        return (lang.options || []).filter(o => o && typeof o === 'object');
    }

    function optionContent(opt) {
        return cleanHtml(opt && (opt.content || opt.contentHtml || ''));
    }

    /** Có ô nhập text đang hiện không? (dùng chung bộ quét với findAnswerInputBox) */
    function hasVisibleTextInput() {
        return answerInputCandidates(null, false).length > 0;
    }

    // ---------- NHẬN DIỆN CÂU ĐÚNG/SAI TRÊN WEB ----------
    // Web vẽ mỗi ý 1 hàng gồm 2 nút "Đúng" | "Sai". Đây là bằng chứng chắc nhất,
    // vì API có thể trả typeAnswer = 1 cho CẢ câu Đúng/Sai lẫn trắc nghiệm.
    const TF_YES = ['ĐÚNG', 'SAI', 'TRUE', 'FALSE', 'PHẢI', 'KHÔNG', 'YES', 'NO', 'Đ', 'S', 'T', 'F'];

    function normTf(t) {
        return String(t == null ? '' : t)
            .normalize('NFC').toUpperCase()
            .replace(/[.,;:!?()\[\]"'`~*_\-–—/\\|]+/g, ' ')
            .replace(/\s+/g, ' ').trim();
    }

    /** Tìm các nút Đúng / Sai đang hiện trên web (bỏ phần tử lồng nhau, giữ phần tử trong cùng). */
    function tfButtonList() {
        const cands = smallVisibleCandidates('button, [role="radio"], [role="button"], label, span, div, li, a');
        const raw = [];
        for (let i = 0; i < cands.length; i++) {
            const el = cands[i];
            if (panel.contains(el) || (logPanelEl && logPanelEl.contains(el))) continue;
            const t = normTf(txt(el));
            if (!t || t.length > 12) continue;
            let val = null;
            if (t === 'ĐÚNG' || t === 'TRUE' || t === 'PHẢI' || t === 'YES') val = 'true';
            else if (t === 'SAI' || t === 'FALSE' || t === 'KHÔNG' || t === 'NO') val = 'false';
            else if (t === 'Đ' || t === 'T') val = 'true';
            else if (t === 'S' || t === 'F') val = 'false';
            if (!val) continue;
            // chữ 1 ký tự: chỉ nhận nếu là nút thật (tránh nhặt ký tự rác trên trang)
            if (t.length === 1 && !isRealButton(el)) continue;
            const r = el.getBoundingClientRect();
            if (r.width < 8 || r.height < 8) continue;
            raw.push({ el, val, x: Math.round(r.left + r.width / 2), y: Math.round(r.top + r.height / 2) });
        }
        // giữ phần tử trong cùng nhất (tránh 1 nút bị tính 2 lần do thẻ cha cũng có chữ)
        return raw.filter(a => !raw.some(b => b !== a && a.el.contains(b.el)));
    }

    /** Ghép nút Đúng/Sai thành từng hàng theo trục Y -> [{yes, no, y}] sắp trên -> dưới. */
    function tfRows() {
        const list = tfButtonList();
        if (list.length < 4) return [];
        const rows = [];
        list.sort((a, b) => (a.y - b.y) || (a.x - b.x));
        for (let i = 0; i < list.length; i++) {
            const b = list[i];
            let row = rows.find(r => Math.abs(r.y - b.y) <= 16);
            if (!row) { row = { y: b.y, yes: null, no: null }; rows.push(row); }
            if (b.val === 'true' && !row.yes) row.yes = b;
            if (b.val === 'false' && !row.no) row.no = b;
        }
        return rows.filter(r => r.yes && r.no).sort((a, b) => a.y - b.y);
    }

    /** Số ý Đúng/Sai đang hiện trên web (0 = không phải câu Đúng/Sai). */
    function tfRowCount() {
        const rows = tfRows();
        if (rows.length >= 2) return rows.length;
        const n = Math.floor(tfButtonList().length / 2);
        return n >= 2 ? n : 0;
    }

    function detectKindFromDom() {
        const nodes = document.querySelectorAll('button, [role="button"], label');
        let hasDung = false, hasSai = false;
        for (const el of nodes) {
            if (panel.contains(el)) continue;
            if (!isVisible(el)) continue;
            const t = txt(el);
            if (!t || t.length > 6) continue;
            if (/^(Đ|ĐÚNG|TRUE|T)$/.test(t)) hasDung = true;
            if (/^(S|SAI|FALSE|F)$/.test(t)) hasSai = true;
            if (hasDung && hasSai) return 'truefalse';
        }
        const radios = document.querySelectorAll('input[type="radio"], input[type="checkbox"]');
        for (const el of radios) {
            if (panel.contains(el)) continue;
            if (isVisible(el)) return 'choice';
        }
        return null;
    }

    /**
     * Nhận diện dạng câu — ưu tiên dữ liệu API (rẻ), chỉ soi DOM khi mơ hồ.
     * - 'text'      : điền đáp án
     * - 'truefalse' : Đúng/Sai
     * - 'choice'    : trắc nghiệm
     */
    function detectKind(data) {
        const ds = (data && data.dataStandard) || {};
        const ta = Number(ds.typeAnswer);
        const template = Number(ds.template);
        const opts = getOptions(data);
        const withText = opts.filter(o => optionContent(o).length > 0);

        // ① Bằng chứng mạnh nhất: trên web đang có từng hàng nút Đúng / Sai.
        //    (API trả typeAnswer = 1 cho câu Đúng/Sai nên tin API là sai dạng câu.)
        const tfN = tfRowCount();
        if (tfN >= 2) return 'truefalse';

        // ② Ô nhập đáp án đang hiện -> điền đáp án
        if (hasVisibleTextInput() && withText.length < 2) return 'text';
        if (template === 23) return 'text';
        if (ta === 3 || ta === 5) return 'text';

        // ③ Còn lại: trắc nghiệm
        if (withText.length >= 2) return 'choice';
        if (ta === 2) return 'truefalse';
        const dom = detectKindFromDom();
        if (dom === 'truefalse') return 'truefalse';
        if (dom === 'choice') return 'choice';
        return 'choice';
    }

    function kindLabel(kind) {
        if (kind === 'text') return 'Điền đáp án';
        if (kind === 'truefalse') return 'Đúng/Sai';
        return 'Trắc nghiệm';
    }

    function subjectName() {
        return SUBJECT_MAP[currentSubjectCode] || 'THPT';
    }

    /** Cắt gọn văn bản: giảm token gửi đi -> Gemini trả lời nhanh hơn. */
    function compact(s, max) {
        const t = String(s || '').replace(/\s+/g, ' ').trim();
        return t.length > max ? t.slice(0, max) + '…' : t;
    }

    /**
     * PROMPT TỐI ƯU:
     * - 1 dòng lệnh ngắn, không giải thích, không ví dụ dài
     * - Yêu cầu trả về đúng 1 ký tự (A/B/C/D) hoặc 1 chuỗi D/S -> ít token ra -> nhanh
     * - Đề bài + lựa chọn bị cắt gọn
     */
    function buildPrompt(data, kind) {
        const lang = getLangData(data);
        const q = compact(cleanHtml(lang.content), MAX_Q_CHARS);
        const opts = getOptions(data);
        const sub = subjectName();

        if (kind === 'text') {
            return `Môn ${sub}. Chỉ ghi đáp án cuối (nếu là số thì chỉ ghi số, không kèm đơn vị), không giải thích.\n${q}\nĐA:`;
        }

        if (kind === 'truefalse') {
            const list = opts.map((o, i) => `${String.fromCharCode(65 + i)}. ${compact(optionContent(o), MAX_OPT_CHARS)}`).join('\n');
            // số ý lấy theo số hàng nút Đúng/Sai đang hiện trên web (dataStandard có thể thiếu)
            const nTf = tfRowCount() || opts.length || 4;
            return `Môn ${sub}. Xét ${nTf} mệnh đề đúng(D)/sai(S). Chỉ trả về ${nTf} ký tự D hoặc S liền nhau.\n${q}\n${list}\nĐA:`;
        }

        const list = opts.map((o, i) => `${String.fromCharCode(65 + i)}. ${compact(optionContent(o), MAX_OPT_CHARS)}`).join('\n');
        return `Môn ${sub}. Chọn 1 đáp án đúng. Chỉ trả về 1 chữ cái A/B/C/D.\n${q}\n${list}\nĐA:`;
    }

