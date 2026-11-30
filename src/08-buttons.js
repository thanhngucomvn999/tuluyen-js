// ==== MODULE HEADER ====
// MODULE: 08-buttons.js
// Nút & tương tác DOM
// ------------------------------------------------------------
// Tìm nút NEXT/BỎ QUA/TRẢ LỜI, đọc trạng thái nút (disabled/loading), phát hiện chuyển câu, xử lý hộp thoại, điền ô đáp án, các kiểu bấm (click/pointer/keyboard), công cụ soi nút.
// Dùng bởi 14-answer-ui.js, 15-advance.js, 16-ocr-mode.js, 18-pipeline.js
// ==== END MODULE HEADER ====
    // ==========================================
    // 4. TÌM NÚT (NEXT / SKIP)
    // ==========================================
    const FAST_BTN_SEL = 'button, a, [role="button"], .btn, input[type="button"], input[type="submit"]';

    // Cache danh sách nút: watchdog chạy mỗi vòng mà quét cả DOM thì trang rất giật
    let btnCache = { at: 0, items: [] };
    function invalidateBtnCache() { btnCache = { at: 0, items: [] }; }

    function collectButtonCandidates() {
        const now = Date.now();
        if (now - btnCache.at < BTN_CACHE_MS) return btnCache.items;
        const items = [];
        const fast = document.querySelectorAll(FAST_BTN_SEL);
        for (let i = 0; i < fast.length; i++) {
            const el = fast[i];
            if (panel.contains(el)) continue;
            if (logPanelEl && logPanelEl.contains(el)) continue;
            if (el.children.length > 3) continue;
            if (!isVisible(el)) continue;
            const t = txt(el);
            if (t) items.push({ el, t });
        }
        btnCache = { at: now, items };
        return items;
    }

    function findButtonByText(list) {
        const items = collectButtonCandidates();
        // khớp tuyệt đối trước
        for (const it of items) for (const key of list) if (it.t === key) return it.el;
        // rồi mới khớp mềm
        for (const it of items) {
            if (it.t.length > 30) continue;
            for (const key of list) if (it.t.includes(key)) return it.el;
        }
        // vòng cuối: span/div bọc chữ (giới hạn để không treo trang)
        const slow = document.querySelectorAll('span, div');
        const limit = Math.min(slow.length, 2500);
        for (let i = 0; i < limit; i++) {
            const el = slow[i];
            if (panel.contains(el)) continue;
            if (logPanelEl && logPanelEl.contains(el)) continue;
            if (el.children.length > 1) continue;
            const t = txt(el);
            if (!t || t.length > 30) continue;
            for (const key of list) {
                if (t === key || t.includes(key)) {
                    if (isVisible(el)) return el;
                }
            }
        }
        return null;
    }

    const findNextButton = () => findButtonByText(NEXT_TEXTS);
    const findSkipButton = () => findButtonByText(SKIP_TEXTS);

    /**
     * Nút TRẢ LỜI — nút duy nhất để nộp + sang câu của dạng ĐIỀN ĐÁP ÁN.
     * Loại trừ "XEM TRẢ LỜI" / "XEM ĐÁP ÁN" (đó là nút xem lời giải, bấm vào là sai việc).
     */
    function findSubmitButton() {
        const items = collectButtonCandidates();
        // Loại "XEM TRẢ LỜI / XEM ĐÁP ÁN / HƯỚNG DẪN / GIẢI THÍCH", nhưng KHÔNG loại "GỬI ĐÁP ÁN"
        const isBad = (t) => /XEM |HƯỚNG DẪN|GIẢI THÍCH|CÂU TRẢ LỜI|^ĐÁP ÁN|^LỜI GIẢI/.test(t);
        const exact = items.filter(it => it.t && it.t.length <= 24 && !isBad(it.t) && SUBMIT_TEXTS.indexOf(it.t) >= 0);
        if (exact.length) return exact[exact.length - 1].el;   // nút nộp thật thường nằm cuối trang
        const soft = items.filter(it => {
            const t = it.t;
            if (!t || t.length > 24 || isBad(t)) return false;
            return SUBMIT_TEXTS.some(k => k.length > 4 && t.indexOf(k) === 0);
        });
        return soft.length ? soft[soft.length - 1].el : null;
    }

    // ---------- NHẬN DIỆN TRẠNG THÁI NÚT ----------
    function closestClickable(el) {
        if (!el) return null;
        return el.closest('button, [role="button"], a, label, input[type="submit"], input[type="button"]') || el;
    }

    /** Nút có thật sự bấm được không? (đây là gốc của lỗi "báo đã bấm mà web không chuyển") */
    function buttonState(el) {
        const t = closestClickable(el);
        if (!t) return { target: null, disabled: true, pe: 'none', cls: '', why: 'không có phần tử' };
        const cls = String(t.className || '');
        const style = window.getComputedStyle(t);
        let why = '';
        let disabled = false;
        if (t.disabled) { disabled = true; why = 'thuộc tính disabled'; }
        if (!disabled && t.getAttribute('aria-disabled') === 'true') { disabled = true; why = 'aria-disabled=true'; }
        if (!disabled && /(^|[\s-])(disabled|is-disabled|Mui-disabled|ant-btn-disabled)([\s-]|$)/i.test(cls)) { disabled = true; why = 'class disabled'; }
        if (!disabled && style.pointerEvents === 'none') { disabled = true; why = 'pointer-events:none'; }
        if (!disabled && style.opacity !== '' && Number(style.opacity) < 0.4) { disabled = true; why = 'opacity thấp (nút mờ)'; }
        // Nút có hiện nhưng bị lớp khác (loading mask / popup) phủ lên -> bấm vào là bấm trúng lớp đó
        if (!disabled && typeof document.elementFromPoint === 'function') {
            const b = t.getBoundingClientRect();
            if (b.width > 0 && b.height > 0) {
                let onTop = null;
                try { onTop = document.elementFromPoint(b.left + b.width / 2, b.top + b.height / 2); } catch (e) { onTop = null; }
                if (onTop && onTop !== t && !t.contains(onTop) && !onTop.contains(t)) {
                    disabled = true;
                    why = 'bị che bởi ' + String(onTop.tagName || '').toLowerCase() + (onTop.className ? '.' + String(onTop.className).split(' ')[0].slice(0, 30) : '');
                }
            }
        }
        return { target: t, disabled, pe: style.pointerEvents, cls: cls.slice(0, 100), why };
    }

    // ---------- DẤU HIỆU CHUYỂN CÂU THẬT ----------
    function parseIdsFromPath() {
        const parts = location.pathname.split('/').filter(Boolean);
        if (parts.length >= 5 && parts[0] === 'practices' && parts[1] === 'step') {
            return { subject: parts[2], pid: parts[3], qid: parts[4] };
        }
        if (parts.length === 4 && parts[0] === 'practices' && parts[1] === 'step') {
            return { subject: null, pid: parts[2], qid: parts[3] };
        }
        return null;
    }

    function hashStr(s) {
        let h = 0;
        for (let i = 0; i < s.length; i++) { h = (h * 31 + s.charCodeAt(i)) | 0; }
        return h;
    }

    /** Số câu đang hiển thị trên web ("Câu 3/10"). Đổi câu là số này đổi -> tín hiệu mạnh nhất. */
    function questionIndexText() {
        const areas = [document.querySelector('main'), document.querySelector('#root'), document.querySelector('[class*="question"]'), document.body];
        for (let i = 0; i < areas.length; i++) {
            const el = areas[i];
            if (!el || panel.contains(el)) continue;
            const t = el.innerText || '';
            const m = t.match(/C[ÂA]U\s*(\d+)\s*\/\s*(\d+)/i);
            if (m) return m[1] + '/' + m[2];
        }
        return '';
    }

    /** Vân tay câu đang hiển thị. head = 200 ký tự đầu của khối nội dung lớn nhất:
     *  khi web chỉ thêm phần "đúng/sai" hoặc giải thích bên dưới thì head không đổi,
     *  còn khi sang câu mới thì head đổi -> không báo "đã chuyển câu" sai. */
    function pageSignature() {
        const ids = parseIdsFromPath();
        const sels = '[class*="question"], [class*="Question"], [class*="content"], [class*="Content"], main, article';
        let best = '';
        const list = document.querySelectorAll(sels);
        for (let i = 0; i < list.length; i++) {
            const el = list[i];
            if (el === document.body) continue;
            if (panel.contains(el) || (logPanelEl && logPanelEl.contains(el))) continue;
            if (el.contains(panel) || (logPanelEl && el.contains(logPanelEl))) continue;
            const r = el.getBoundingClientRect();
            if (r.width < 200 || r.height < 40) continue;
            const t = (el.innerText || '').replace(/\s+/g, ' ').trim();
            if (t.length > best.length && t.length < 5000) best = t;
        }
        if (!best) best = (document.body.innerText || '').replace(/\s+/g, ' ').slice(0, 1200);
        return {
            qid: ids ? ids.qid : '',
            href: location.href,
            idx: questionIndexText(),
            hash: hashStr(best.slice(0, 900)),
            head: best.slice(0, 200)
        };
    }

    async function waitForQuestionChange(prev, ms) {
        const end = Date.now() + ms;
        let tick = 0;
        let urlChanged = false;
        while (Date.now() < end) {
            await sleep(120);
            const ids = parseIdsFromPath();
            const urlNow = location.href !== prev.href || (ids && ids.qid !== prev.qid);
            if (urlNow) urlChanged = true;
            if (tick % 3 === 2 || urlChanged) {
                const sig = pageSignature();
                // Có số câu ở cả 2 bên -> chỉ tin số câu (web thêm giải thích/đáp án không tính là chuyển câu)
                if (prev.idx && sig.idx) {
                    if (sig.idx !== prev.idx) return urlChanged ? 'idx+url' : 'idx';
                } else if (sig.head !== prev.head && (prev.qid === sig.qid || urlChanged)) {
                    // URL đổi mà nội dung KHÔNG đổi -> chỉ là đổi URL suông (router không render) -> không tính
                    return urlChanged ? 'dom+url' : 'dom';
                }
            }
            tick++;
        }
        return null;
    }

    // ---------- HỘP THOẠI / TOAST CHẶN ----------
    const DIALOG_SEL = '[role="dialog"], [role="alertdialog"], .modal, [class*="modal"], [class*="Modal"], [class*="popup"], [class*="Popup"], [class*="confirm"]';
    const CONFIRM_TEXTS = ['ĐỒNG Ý', 'XÁC NHẬN', 'OK', 'CÓ', 'TIẾP TỤC', 'CHUYỂN CÂU', 'VẪN CHUYỂN', 'ĐÚNG'];

    function findBlockingDialog() {
        const list = document.querySelectorAll(DIALOG_SEL);
        for (let i = 0; i < list.length; i++) {
            const el = list[i];
            if (panel.contains(el) || (logPanelEl && logPanelEl.contains(el))) continue;
            if (!isVisible(el)) continue;
            const t = (el.innerText || '').replace(/\s+/g, ' ').trim();
            if (!t || t.length > 400) continue;
            return { el, text: t };
        }
        return null;
    }

    function handleDialog() {
        const dlg = findBlockingDialog();
        if (!dlg) return null;
        const risky = /chưa|chuyển|tiếp|trả lời|hoàn thành|xác nhận|đồng ý/i.test(dlg.text);
        if (risky) {
            const btns = dlg.el.querySelectorAll('button, [role="button"], a');
            for (let i = 0; i < btns.length; i++) {
                const t = txt(btns[i]);
                if (!t || t.length > 24) continue;
                if (CONFIRM_TEXTS.some(k => t === k || t.includes(k))) {
                    const target = closestClickable(btns[i]);
                    log('INFO', 'CLICK', `Hộp thoại web: "${dlg.text.slice(0, 90)}" → bấm "${t}"`);
                    nativeClick(target);
                    invalidateBtnCache();
                    return 'confirmed';
                }
            }
        }
        log('WARN', 'CLICK', `Web đang hiện thông báo: "${dlg.text.slice(0, 140)}"`);
        return 'dialog';
    }

    // ---------- ĐỒNG BỘ ĐÁP ÁN LÊN UI ----------
    function normVi(s) {
        return String(s || '').toUpperCase().replace(/[.,;:!?"'`]/g, ' ').replace(/\s+/g, ' ').trim();
    }

    /** Ghi giá trị vào input/select theo đúng cách React nghe được (không dùng .value trơn). */
    function nativeSetValue(el, val) {
        if (!el) return false;
        try {
            const proto = el instanceof window.HTMLTextAreaElement
                ? window.HTMLTextAreaElement.prototype
                : (el instanceof window.HTMLSelectElement ? window.HTMLSelectElement.prototype : window.HTMLInputElement.prototype);
            const desc = Object.getOwnPropertyDescriptor(proto, 'value');
            if (desc && desc.set) desc.set.call(el, val); else el.value = val;
        } catch (e) { try { el.value = val; } catch (e2) { return false; } }
        try { el.focus({ preventScroll: true }); } catch (e) { /* ignore */ }
        ['input', 'change', 'keyup', 'blur'].forEach(t => {
            try { el.dispatchEvent(new Event(t, { bubbles: true })); } catch (e) { /* ignore */ }
        });
        return true;
    }

    /** Gom các nút nhỏ trên trang (loại trừ panel của tool) theo thứ tự xuất hiện. */
    function smallVisibleCandidates(sel) {
        const out = [];
        const list = document.querySelectorAll(sel);
        for (let i = 0; i < list.length; i++) {
            const el = list[i];
            if (panel.contains(el) || (logPanelEl && logPanelEl.contains(el))) continue;
            if (!isVisible(el)) continue;
            if (el.children.length > 4) continue;
            out.push(el);
        }
        return out;
    }

    // ---------- Ô NHẬP ĐÁP ÁN (câu ĐIỀN ĐÁP ÁN) ----------
    // V11.1: ô đáp án của onluyen rất nhỏ (60–90px) và có khi nằm trong MathQuill (opacity 0),
    // nên KHÔNG được lọc theo "ô to" như bản cũ — lọc kiểu đó làm câu nhập bị nhận thành trắc nghiệm.
    const INPUT_SKIP_TYPE = /^(search|email|password|hidden|checkbox|radio|file|button|submit|reset|range|color|date|time|url|tel)$/;
    const INPUT_SKIP_WORD = /tìm kiếm|tim kiem|search|keyword|từ khoá|tu khoa|email|ghi chú|ghi chu|bình luận|binh luan|comment|tin nhắn|tin nhan|message|chat/i;
    const INPUT_NEAR_ANSWER = /đáp án|dap an|trả lời|tra loi|nhập|nhap|answer|kết quả|ket qua|điền|dien/i;

    /** Chữ ở các khối cha gần ô nhập (để biết ô nào là ô đáp án). */
    function nearLabel(el) {
        const bits = [];
        let cur = el;
        for (let i = 0; i < 3 && cur; i++) {
            const p = cur.parentElement;
            if (!p) break;
            const t = (p.innerText || '').replace(/\s+/g, ' ').trim();
            if (t) bits.push(t.slice(0, 140));
            cur = p;
        }
        return bits.join(' | ');
    }

    /**
     * Quét mọi ô có thể là ô đáp án (kể cả ô nhỏ / contenteditable / MathQuill), chấm điểm rồi xếp.
     * @param scope  giới hạn vùng quét (mặc định cả trang)
     * @param withRoot  có ưu tiên ô nằm trong khối đề bài không (tắt đi khi chỉ cần "có ô nhập không")
     */
    function answerInputCandidates(scope, withRoot) {
        const root = scope || document;
        const list = root.querySelectorAll('input, textarea, [contenteditable="true"], [contenteditable=""]');
        const qRoot = withRoot === false ? null : pickScreenRoot();
        const out = [];
        for (let i = 0; i < list.length; i++) {
            const el = list[i];
            if (!el || !el.isConnected) continue;
            if (panel.contains(el) || (logPanelEl && logPanelEl.contains(el))) continue;
            if (el.disabled || el.readOnly) continue;
            const tag = String(el.tagName || '').toUpperCase();
            const type = (el.getAttribute('type') || 'text').toLowerCase();
            if (tag === 'INPUT' && INPUT_SKIP_TYPE.test(type)) continue;
            const meta = [el.getAttribute('placeholder') || '', el.getAttribute('aria-label') || '',
                el.getAttribute('name') || '', el.getAttribute('id') || '', el.getAttribute('class') || ''].join(' ');
            if (INPUT_SKIP_WORD.test(meta)) continue;
            // ô chat / bình luận / menu của trang thì bỏ
            let box = null;
            try { box = el.closest('[class*="chat" i], [class*="comment" i], [class*="Comment"], header, nav, [class*="header"]'); } catch (e) { box = null; }
            if (box && !isToolElement(box)) continue;
            const r = el.getBoundingClientRect();
            if (r.width < 8 || r.height < 8) continue;
            const st = window.getComputedStyle(el);
            if (st.display === 'none' || st.visibility === 'hidden') continue;
            let score = 0;
            if (r.width >= 40 && r.height >= 18) score += 40;              // ô nhìn thấy rõ
            if (tag === 'INPUT' && type === 'number') score += 30;
            if (qRoot && qRoot.contains(el)) score += 60;                   // nằm trong khối đề
            const near = nearLabel(el);
            if (INPUT_NEAR_ANSWER.test(near)) score += 70;                  // cạnh chữ "Đáp án:"
            if (el.getAttribute('contenteditable') === 'true') score += 10;
            if (meta) score += 5;
            if (st.opacity === '0' && !/mathquill|mq-|katex/i.test(meta)) score -= 15;
            out.push({
                el,
                score,
                rect: `${Math.round(r.left)},${Math.round(r.top)} ${Math.round(r.width)}x${Math.round(r.height)}`,
                tag, type,
                near: near.slice(0, 120),
                html: String(el.outerHTML || '').slice(0, 200)
            });
        }
        out.sort((a, b) => b.score - a.score);
        return out;
    }

    /**
     * Tìm ô nhập đáp án của web (dạng ĐIỀN ĐÁP ÁN).
     * Ưu tiên ô ghi rõ "Đáp án / Nhập / Trả lời / Answer", bỏ qua ô tìm kiếm / chat của trang.
     */
    function findAnswerInputBox() {
        const out = answerInputCandidates(null, true);
        return out.length ? out[0].el : null;
    }

    /** Tất cả ô đáp án đang hiện (câu có nhiều ô trống). */
    function findAnswerInputs() {
        const out = answerInputCandidates(null, true);
        if (!out.length) return [];
        const best = out[0].score;
        return out.filter(x => x.score >= Math.max(60, best - 40)).map(x => x.el);
    }

    /** Điền 1 giá trị vào ô nhập, kiểm tra lại xem web có nhận không. */
    function fillAnswerInput(el, val) {
        if (!el) return false;
        const v = String(val == null ? '' : val);
        try { el.scrollIntoView({ block: 'center' }); } catch (e) { /* ignore */ }
        try { el.focus({ preventScroll: true }); } catch (e) { /* ignore */ }
        if (el.getAttribute('contenteditable') === 'true') {
            try {
                const sel = window.getSelection();
                const range = document.createRange();
                range.selectNodeContents(el);
                sel.removeAllRanges();
                sel.addRange(range);
                document.execCommand('insertText', false, v);
            } catch (e) { /* ignore */ }
            if (!String(el.textContent || '').trim()) el.textContent = v;
            ['input', 'change', 'keyup', 'blur'].forEach(t => {
                try { el.dispatchEvent(new Event(t, { bubbles: true })); } catch (e) { /* ignore */ }
            });
            return String(el.textContent || '').trim() === v.trim();
        }
        nativeSetValue(el, v);
        let ok = String(el.value == null ? '' : el.value) === v;
        if (!ok) {
            // React/ông lớn nào đó chặn value -> gõ từng ký tự như người thật
            try {
                el.value = '';
                for (let i = 0; i < v.length; i++) {
                    const ch = v[i];
                    el.dispatchEvent(new KeyboardEvent('keydown', { key: ch, bubbles: true }));
                    el.dispatchEvent(new KeyboardEvent('keypress', { key: ch, bubbles: true }));
                    try { document.execCommand('insertText', false, ch); } catch (e) { /* ignore */ }
                    if (String(el.value || '') !== v.slice(0, i + 1)) el.value = v.slice(0, i + 1);
                    el.dispatchEvent(new Event('input', { bubbles: true }));
                    el.dispatchEvent(new KeyboardEvent('keyup', { key: ch, bubbles: true }));
                }
            } catch (e) { /* ignore */ }
            nativeSetValue(el, v);
            ok = String(el.value == null ? '' : el.value) === v;
        }
        return ok;
    }

    /** Ô nhập kiểu MathQuill (không phải input thật) — dùng khi không tìm được ô input nào. */
    function mathFieldCandidates() {
        const out = [];
        const list = document.querySelectorAll('[class*="mathquill"], .mq-editable-field, [class*="mq-editable"]');
        for (let i = 0; i < list.length; i++) {
            const el = list[i];
            if (!el || !el.isConnected) continue;
            if (panel.contains(el) || (logPanelEl && logPanelEl.contains(el)) || isToolElement(el)) continue;
            const r = el.getBoundingClientRect();
            if (r.width < 24 || r.height < 12) continue;
            if (!isVisible(el)) continue;
            out.push(el);
        }
        return out;
    }

    /** Ô đáp án đã có chữ chưa (dùng để biết câu này có thể đã được nộp trước đó). */
    function answerInputHasValue() {
        const el = findAnswerInputBox();
        if (!el) return false;
        const v = el.getAttribute('contenteditable') === 'true' ? el.textContent : el.value;
        return !!String(v || '').trim();
    }

    /**
     * Đồng bộ đáp án lên web bằng cách BẤM (dùng khi nút chuyển câu bị khoá).
     * Toàn bộ logic bấm nằm ở applyAnswerOnPage() để chỉ có 1 chỗ duy nhất.
     */
    async function uiSyncAnswer() {
        const s = lastSubmitted;
        if (!s || s.qid !== currentQuestionId) {
            log('WARN', 'CLICK', 'Không có đáp án vừa nộp để đồng bộ lên web');
            return false;
        }
        const r = await applyAnswerOnPage(s.kind, s.answer);
        await sleep(400);
        invalidateBtnCache();
        return !!r.ok;
    }

    // ---------- CÁC KIỂU BẤM ----------
    function nativeClick(el) {
        if (!el) return false;
        try { el.scrollIntoView({ block: 'center', inline: 'center' }); } catch (e) { /* ignore */ }
        try { el.focus({ preventScroll: true }); } catch (e) { /* ignore */ }
        try { el.click(); return true; } catch (e) { log('WARN', 'CLICK', 'click() lỗi: ' + e.message); return false; }
    }

    function firePointer(el, type, x, y, buttons) {
        const usePointer = typeof window.PointerEvent === 'function';
        const Ctor = (usePointer && type.indexOf('pointer') === 0) ? window.PointerEvent : window.MouseEvent;
        const init = {
            bubbles: true, cancelable: true, composed: true, view: window,
            clientX: x, clientY: y, screenX: x, screenY: y, button: 0, buttons: buttons || 0
        };
        if (Ctor === window.PointerEvent) { init.pointerId = 1; init.pointerType = 'mouse'; init.isPrimary = true; }
        el.dispatchEvent(new Ctor(type, init));
    }

    function pointerSequence(el) {
        const r = el.getBoundingClientRect();
        const x = Math.round(r.left + r.width / 2);
        const y = Math.round(r.top + r.height / 2);
        try { el.scrollIntoView({ block: 'center' }); } catch (e) { /* ignore */ }
        try { el.focus({ preventScroll: true }); } catch (e) { /* ignore */ }
        ['pointerover', 'pointerenter', 'pointermove', 'pointerdown', 'mousedown', 'pointerup', 'mouseup', 'click'].forEach(t => {
            const isDown = t === 'pointerdown' || t === 'mousedown';
            firePointer(el, t, x, y, isDown ? 1 : 0);
        });
        return true;
    }

    function keyboardActivate(el) {
        try { el.focus({ preventScroll: true }); } catch (e) { /* ignore */ }
        ['keydown', 'keypress', 'keyup'].forEach(t => {
            el.dispatchEvent(new KeyboardEvent(t, { key: 'Enter', code: 'Enter', keyCode: 13, which: 13, bubbles: true, cancelable: true }));
        });
        return true;
    }

    // ĐÃ XOÁ hàm formSubmit(): nó gọi form.requestSubmit()/form.submit() -> trình duyệt gửi form
    // thật, bay sang trang khác = reload mất panel/state. Không bao giờ dùng lại.
    // ⚠️ KHÔNG có chiến lược "formSubmit" nữa: đây là 1 trong 2 nguyên nhân gây
    // "reload mỗi lần gửi đáp án" (cái còn lại là location.assign).
    const CLICK_STRATEGIES = [
        { id: 'native', run: (t) => nativeClick(t) },
        { id: 'pointer', run: (t) => pointerSequence(t) },
        {
            id: 'dispatch',
            run: (t) => {
                ['pointerdown', 'mousedown', 'pointerup', 'mouseup', 'click'].forEach(type => {
                    const Ctor = (type.indexOf('pointer') === 0 && typeof window.PointerEvent === 'function') ? window.PointerEvent : window.MouseEvent;
                    t.dispatchEvent(new Ctor(type, { bubbles: true, cancelable: true, composed: true, view: window, button: 0 }));
                });
                return true;
            }
        },
        { id: 'keyboard', run: (t) => (/^(INPUT|TEXTAREA)$/.test(t.tagName) ? false : keyboardActivate(t)) }
    ];

    // ---------- SOI NÚT (debug) ----------
    function inspectNextButton() {
        const pick = pickAdvanceButton(0);
        const nextBtn = findNextButton();
        const skipBtn = findSkipButton();
        const submitBtn = findSubmitButton();
        if (!pick) {
            log('WARN', 'CLICK', 'Soi nút: KHÔNG tìm thấy nút nào (TRẢ LỜI / BỎ QUA / CÂU TIẾP THEO)', {
                coNutNext: !!nextBtn,
                coNutBoQua: !!skipBtn,
                coNutTraLoi: !!submitBtn,
                cheDo: advanceMode()
            });
            return;
        }
        const btn = pick.el;
        const st = pick.st;
        const chain = [];
        let cur = btn;
        for (let i = 0; i < 4 && cur; i++) { chain.push(cur.tagName + (cur.id ? '#' + cur.id : '') + (cur.className ? '.' + String(cur.className).split(' ').slice(0, 2).join('.') : '')); cur = cur.parentElement; }
        const r = st.target.getBoundingClientRect();
        log('INFO', 'CLICK', `Soi nút ${pick.label} (chế độ ${advanceModeLabel()}): ` + (st.disabled ? 'ĐANG BỊ KHOÁ (' + st.why + ')' : 'bấm được'), {
            cheDo: advanceMode(),
            coNutNext: !!nextBtn,
            coNutBoQua: !!skipBtn,
            coNutTraLoi: !!submitBtn,
            tag: st.target.tagName,
            disabled: st.disabled,
            why: st.why,
            pointerEvents: st.pe,
            class: st.cls,
            text: txt(st.target).slice(0, 60),
            rect: `${Math.round(r.left)},${Math.round(r.top)} ${Math.round(r.width)}x${Math.round(r.height)}`,
            parentChain: chain.join(' < '),
            outerHTML: String(st.target.outerHTML || '').slice(0, 400)
        });
    }

    /** Soi chế độ đọc màn hình: đọc thử và in ra tool "nhìn" thấy gì (debug câu nhập). */
    function inspectScreenCapture() {
        try {
            const cap = captureScreenQuestion();
            const ungVien = answerInputCandidates(null, true).slice(0, 8);
            const dump = [
                'kind=' + cap.kind,
                'blanks=' + cap.blanks,
                'digitOnly=' + cap.digitOnly,
                'root=' + cap.root,
                'stem=' + JSON.stringify(cap.stem.slice(0, 400)),
                'options=' + JSON.stringify(cap.options.map(o => o.text.slice(0, 60))),
                'inputs=' + JSON.stringify(ungVien.map(u => ({ rect: u.rect, near: u.near.slice(0, 60), html: u.html.slice(0, 120) })))
            ].join('\n');
            log('INFO', 'OCR', `Soi màn hình: ${kindLabel(cap.kind)} | ${cap.blanks} ô nhập | ${cap.stem.length} ký tự`, {
                kind: cap.kind,
                blanks: cap.blanks,
                blanksInfo: cap.blanksInfo,
                digitOnly: cap.digitOnly,
                khoi: cap.root,
                de: cap.stem.slice(0, 900),
                luaChon: cap.options.map(o => o.text.slice(0, 120)),
                oNhapUngVien: ungVien
            });
            try {
                GM_setClipboard(dump, 'text');
                log('INFO', 'OCR', 'Đã copy bản soi màn hình vào clipboard — cần thì dán gửi cho dev');
            } catch (e) { /* ignore */ }
            setStatus(`📸 Soi màn hình: ${kindLabel(cap.kind)} · ${cap.blanks} ô nhập · ${cap.stem.length} ký tự`);
        } catch (e) {
            log('ERR', 'OCR', 'Soi màn hình lỗi: ' + (e && e.message ? e.message : e));
            setStatus('❌ Soi màn hình lỗi: ' + (e && e.message ? e.message : e));
        }
    }

