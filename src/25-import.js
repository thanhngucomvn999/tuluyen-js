// ==== MODULE HEADER ====
// MODULE: 25-import.js
// Tab import đề
// ------------------------------------------------------------
// Import đề từ API/trang/file/paste, danh sách câu, giải & nộp hàng loạt, xuất JSON.
// Dùng 09/10/13/18
// ==== END MODULE HEADER ====
    // ==========================================
    // MODULE IMPORT: 5 nguồn, 1 danh sách chung
    //  - API trang (như cũ: request API onluyen)
    //  - Dữ liệu trang (localStorage / sessionStorage / __NEXT_DATA__)  [MỚI]
    //  - File .json (nhiều file, mảng / object đơn / payload API)       [MỚI]
    //  - Dán JSON trực tiếp                                             [MỚI]
    //  - Chụp màn hình OCR (giữ nguyên pipeline cũ)                     [CŨ]
    // ==========================================
    const IMP_KEY = 'onluyen_import_db_v2';
    const IMP_MAX = 300;
    const IMP_SHOW = 60;
    let impStore = [];
    let impSelKey = null;
    let impQuery = '';
    let impRaf = 0;
    let impSaveTimer = null;
    let impSearchTimer = null;

    (function impLoad() {
        try {
            const raw = localStorage.getItem(IMP_KEY);
            if (!raw) return;
            const arr = JSON.parse(raw);
            if (Array.isArray(arr)) impStore = arr.filter(e => e && e.data && e.data.dataStandard);
        } catch (e) { impStore = []; }
    })();

    function impPersist() {
        if (impSaveTimer) clearTimeout(impSaveTimer);
        impSaveTimer = setTimeout(() => {
            try {
                localStorage.setItem(IMP_KEY, JSON.stringify(impStore.slice(-IMP_MAX)));
            } catch (e) {
                // Hết dung lượng: bỏ bớt ảnh base64 rồi lưu lại
                try {
                    impStore = impStore.map(it => ({ ...it, data: cleanData(it.data) }));
                    localStorage.setItem(IMP_KEY, JSON.stringify(impStore.slice(-IMP_MAX)));
                } catch (e2) {
                    log('WARN', 'IMPORT', 'Không lưu được danh sách import (localStorage đầy)');
                }
            }
        }, 700);
    }

    function impMsg(t) {
        const el = document.getElementById('imp-msg');
        if (el) el.textContent = t;
    }

    /** Dữ liệu câu hỏi nằm ở nhiều dạng: object gốc, {data:...}, {question:...}. */
    function impAsQuestion(o) {
        if (!o || typeof o !== 'object' || Array.isArray(o)) return null;
        if (o.dataStandard && typeof o.dataStandard === 'object') return o;
        if (o.data && o.data.dataStandard) return o.data;
        if (o.question && o.question.dataStandard) return o.question;
        if (o.detail && o.detail.dataStandard) return o.detail;
        return null;
    }

    /** Bóc mọi câu hỏi có trong 1 payload bất kỳ (mảng, object, payload API lồng nhau). */
    function impCollect(payload, out, depth) {
        out = out || [];
        depth = depth || 0;
        if (payload === null || payload === undefined || depth > 5 || out.length >= IMP_MAX) return out;
        if (typeof payload === 'string') {
            const s = payload.trim();
            if (s.length > 2 && (s[0] === '{' || s[0] === '[')) {
                try { impCollect(JSON.parse(s), out, depth + 1); } catch (e) { /* ignore */ }
            }
            return out;
        }
        if (typeof payload !== 'object') return out;
        const q = impAsQuestion(payload);
        if (q) { out.push(q); return out; }
        if (Array.isArray(payload)) {
            for (const it of payload) { if (out.length >= IMP_MAX) break; impCollect(it, out, depth + 1); }
            return out;
        }
        const keys = ['questions', 'items', 'list', 'data', 'result', 'results', 'steps', 'question', 'detail', 'payload', 'records'];
        for (const k of keys) {
            const v = payload[k];
            if (v && typeof v === 'object') { impCollect(v, out, depth + 1); if (out.length >= IMP_MAX) break; }
        }
        return out;
    }

    function impMeta(data) {
        const ds = (data && data.dataStandard) || {};
        const lang = getLangData(data);
        const opts = getOptions(data);
        const kind = detectKind(data);
        const content = cleanHtml(lang.content || '').replace(/\s+/g, ' ').trim();
        const pid = String(ds.practiceId || currentPracticeId || '');
        const qid = String(ds.stepId || ds.id || ds.questionId || ds.idStep || '');
        const key = qid ? `q:${pid}:${qid}` : `h:${hashStr(content + '|' + opts.map(optionContent).join('|'))}`;
        return {
            key, qid, pid, kind,
            idx: ds.index,
            subject: SUBJECT_MAP[ds.subjectCode] || '',
            label: content.slice(0, 110) || '(không có nội dung)',
            nOpt: opts.length
        };
    }

    function impKindColor(kind) {
        if (kind === 'text') return '#0d6efd';
        if (kind === 'truefalse') return '#198754';
        return '#e8590c';
    }

    /** Đổ danh sách câu vào kho (dedupe theo qid/nội dung), trả về số câu thêm mới. */
    function impAdd(list, srcName) {
        let added = 0;
        for (const data of list) {
            if (!data || !data.dataStandard) continue;
            const m = impMeta(data);
            const i = impStore.findIndex(e => e.k === m.key);
            const rec = {
                k: m.key, at: Date.now(), label: m.label, kind: m.kind, idx: m.idx,
                qid: m.qid, pid: m.pid, subject: m.subject, nOpt: m.nOpt,
                src: srcName || '', data: cleanData(data)
            };
            if (i >= 0) {
                rec.ans = impStore[i].ans;
                rec.ansKind = impStore[i].ansKind;
                rec.ansAt = impStore[i].ansAt;
                rec.ansModel = impStore[i].ansModel;
                impStore[i] = rec;
            } else {
                impStore.push(rec);
                added++;
            }
        }
        while (impStore.length > IMP_MAX) impStore.shift();
        if (added) { impPersist(); impScheduleRender(); }
        return added;
    }

    function impAnsText(rec) {
        if (!rec || rec.ans === undefined || rec.ans === null || rec.ans === '') return '';
        const kind = rec.ansKind || rec.kind;
        const ans = rec.ans;
        if (kind === 'text') return String(ans);
        if (kind === 'truefalse') {
            return (Array.isArray(ans) ? ans : []).map(v => String(v).toLowerCase() === 'true' ? 'Đ' : 'S').join(' ');
        }
        const opt = getOptions(rec.data).find(o => Number(o.idOption) === Number(ans));
        return opt ? `ID ${ans}: ${optionContent(opt).slice(0, 70)}` : `ID ${ans}`;
    }

    function impScheduleRender() {
        if (impRaf) return;
        // Gộp nhiều lần gọi liên tiếp thành 1 lần vẽ (60ms) — nhẹ hơn vẽ lại mỗi lần import
        impRaf = setTimeout(() => { impRaf = 0; impRender(); }, 60);
    }

    function impRender() {
        const listEl = document.getElementById('imp-list');
        if (!listEl) return;
        const q = impQuery.trim().toLowerCase();
        const rows = impStore.filter(e => {
            if (!q) return true;
            return (e.label + ' ' + (e.subject || '') + ' ' + kindLabel(e.kind)).toLowerCase().indexOf(q) >= 0;
        });
        const cnt = document.getElementById('imp-count');
        if (cnt) cnt.textContent = `${rows.length}/${impStore.length} câu`;

        const frag = document.createDocumentFragment();
        if (!rows.length) {
            const d = document.createElement('div');
            d.className = 'zmuted';
            d.style.padding = '8px';
            d.textContent = impStore.length ? 'Không khớp từ khoá.' : 'Chưa có câu nào — bấm 1 nguồn ở trên để import.';
            frag.appendChild(d);
        } else {
            rows.slice(0, IMP_SHOW).forEach((e) => {
                const row = document.createElement('div');
                row.className = 'zitem' + (e.k === impSelKey ? ' sel' : '');
                row.dataset.k = e.k;
                const ans = impAnsText(e);
                row.innerHTML =
                    `<span class="zbadge" style="background:${impKindColor(e.kind)}">${esc(kindLabel(e.kind))}</span>` +
                    `<span class="t">${esc(e.label.slice(0, 84))}</span>` +
                    `<div class="zmuted">${e.idx !== undefined && e.idx !== null ? '#' + esc(e.idx) + ' · ' : ''}${esc(e.subject || e.src || '')}` +
                    (ans ? ` · <b style="color:#1e7e34">${esc(ans.slice(0, 46))}</b>` : '') + `</div>`;
                row.addEventListener('click', () => impSelect(e.k));
                frag.appendChild(row);
            });
            if (rows.length > IMP_SHOW) {
                const more = document.createElement('div');
                more.className = 'zmuted';
                more.style.padding = '6px';
                more.textContent = `… còn ${rows.length - IMP_SHOW} câu (dùng ô tìm để lọc)`;
                frag.appendChild(more);
            }
        }
        listEl.innerHTML = '';
        listEl.appendChild(frag);
        impDetail();
    }

    function impSelect(key) {
        impSelKey = key;
        const rec = impStore.find(e => e.k === key);
        if (rec) currentQuestionData = rec.data;
        impScheduleRender();
        const canSubmit = rec && rec.qid && rec.qid === String(currentQuestionId || '');
        const btn = document.getElementById('imp-submit');
        if (btn) btn.disabled = !(canSubmit && impAnsText(rec));
    }

    function impDetail() {
        const el = document.getElementById('imp-detail');
        if (!el) return;
        const rec = impStore.find(e => e.k === impSelKey);
        if (!rec) { el.textContent = 'Chưa chọn câu nào.'; return; }
        const ans = impAnsText(rec);
        el.innerHTML = `<b>Đang chọn:</b> #${esc(rec.idx !== undefined && rec.idx !== null ? rec.idx : '?')} · ${esc(kindLabel(rec.kind))}` +
            ` · ${esc(rec.subject || '')}${rec.qid ? ' · qid ' + esc(String(rec.qid).slice(0, 10)) : ''}<br>` +
            `<b>Đáp án:</b> ${ans ? esc(ans) : '<span style="color:#b8860b">chưa giải</span>'}` +
            (rec.ansModel ? ` <span class="zmuted">(${esc(rec.ansModel)})</span>` : '');
    }

    async function impSolve() {
        const rec = impStore.find(e => e.k === impSelKey);
        if (!rec) return setStatus('❌ Chọn 1 câu trong danh sách trước.');
        if (!cfgKey.value.trim()) { setTab('model'); return setStatus('❌ Nhập Gemini API Key ở tab 🤖 Model.'); }
        const btn = document.getElementById('imp-solve');
        if (btn) btn.disabled = true;
        try {
            setStatus('🤖 Đang giải câu đã import...');
            const kind0 = detectKind(rec.data);
            const prompt = buildPrompt(rec.data, kind0);
            const r = await askGemini(prompt, kind0);
            const res = resolveAnswer(r.text, kind0, rec.data);
            rec.ans = res.answer;
            rec.ansKind = res.kind;
            rec.ansAt = Date.now();
            rec.ansModel = r.model;
            impPersist();
            impScheduleRender();
            setStatus(`✅ ${r.model}: ${impAnsText(rec)}`);
            log('OK', 'IMPORT', `Giải câu import (${kindLabel(res.kind)}): ${impAnsText(rec)}`, { model: r.model, ms: r.ms });
        } catch (e) {
            setStatus('❌ ' + e.message);
            log('ERR', 'IMPORT', 'Giải câu import lỗi: ' + e.message);
        } finally {
            if (btn) btn.disabled = false;
            impSelect(impSelKey);
        }
    }

    async function impSubmit() {
        const rec = impStore.find(e => e.k === impSelKey);
        if (!rec) return setStatus('⚠️ Chọn 1 câu trước.');
        if (!rec.qid || rec.qid !== String(currentQuestionId || '')) {
            return setStatus('⚠️ Câu này không phải câu đang mở trên web — chỉ giải & copy được.');
        }
        if (rec.ans === undefined || rec.ans === null || rec.ans === '') return setStatus('⚠️ Chưa có đáp án — bấm 🤖 Giải câu chọn.');
        const kind = rec.ansKind || rec.kind;
        try {
            let ok = false;
            if (sendMode() === 'api') {
                const r = await sendAnswerSmart(kind, rec.ans, rec.qid);
                ok = !!(r && r.ok);
                if (ok) log('OK', 'SEND', 'Nộp đáp án import bằng REQUEST API');
            }
            if (!ok) {
                const ui = await applyAnswerOnPage(kind, rec.ans);
                ok = !!(ui && ui.ok);
                if (ok) log('OK', 'UI', 'Nộp đáp án import bằng BẤM TRÊN MÀN HÌNH');
                else log('WARN', 'UI', 'Không nộp được: ' + (ui && ui.why));
            }
            setStatus(ok ? '✅ Đã nộp đáp án lên web.' : '⚠️ Nộp không thành công — xem tab Log.');
        } catch (e) {
            setStatus('❌ ' + e.message);
            log('ERR', 'SEND', 'Nộp đáp án import lỗi: ' + e.message);
        }
    }

    async function impFromApi() {
        if (!getIdsFromUrl()) return impMsg('❌ Mở 1 câu hỏi trên web trước (URL .../practices/step/...).');
        impMsg('⏳ Đang lấy câu hỏi từ API trang...');
        try {
            const d = await fetchQuestion(currentQuestionId, true);
            const n = impAdd([d], 'API trang');
            currentQuestionData = d;
            const ds = document.getElementById('download-section');
            if (ds) ds.style.display = 'block';
            impMsg(n ? `✅ Đã thêm ${n} câu từ API trang.` : 'ℹ️ Câu này đã có trong danh sách.');
            log('OK', 'IMPORT', `Import từ API trang: +${n} câu`);
        } catch (e) {
            impMsg('❌ ' + e.message);
            log('ERR', 'IMPORT', 'Import API lỗi: ' + e.message);
        }
    }

    function impScanPageData() {
        const payloads = [];
        const seen = new Set();
        const take = (s, tag) => {
            if (!s || typeof s !== 'string' || s.length < 40 || s.length > 4e6) return;
            if (s.indexOf('dataStandard') < 0) return;
            if (seen.has(s)) return;
            seen.add(s);
            try { payloads.push({ tag, data: JSON.parse(s) }); } catch (e) { /* ignore */ }
        };
        try {
            for (let i = 0; i < sessionStorage.length; i++) {
                const k = sessionStorage.key(i);
                take(sessionStorage.getItem(k), 'session:' + k);
            }
        } catch (e) { /* ignore */ }
        try {
            for (let i = 0; i < localStorage.length; i++) {
                const k = localStorage.key(i);
                if (/^onluyen_/i.test(k)) continue;
                take(localStorage.getItem(k), 'local:' + k);
            }
        } catch (e) { /* ignore */ }
        const nd = document.getElementById('__NEXT_DATA__');
        if (nd && nd.textContent) take(nd.textContent, '__NEXT_DATA__');
        try { if (window.__NEXT_DATA__) payloads.push({ tag: 'window.__NEXT_DATA__', data: window.__NEXT_DATA__ }); } catch (e) { /* ignore */ }
        return payloads;
    }

    function impFromPage() {
        impMsg('⏳ Đang quét dữ liệu trang...');
        const payloads = impScanPageData();
        let all = [];
        for (const p of payloads) all = all.concat(impCollect(p.data));
        if (!all.length) {
            impMsg('❌ Không thấy câu hỏi nào trong dữ liệu trang. Thử 📡 API trang hoặc 📄 File .json.');
            log('WARN', 'IMPORT', `Quét dữ liệu trang: ${payloads.length} nguồn, 0 câu`);
            return;
        }
        const n = impAdd(all, 'Dữ liệu trang');
        impMsg(`✅ Quét ${payloads.length} nguồn — thêm ${n}/${all.length} câu.`);
        log('OK', 'IMPORT', `Quét dữ liệu trang: ${payloads.length} nguồn, ${all.length} câu, thêm ${n}`);
    }

    function impReadFile(file) {
        return new Promise((resolve, reject) => {
            const fr = new FileReader();
            fr.onload = () => resolve(String(fr.result || ''));
            fr.onerror = () => reject(new Error('Không đọc được file ' + file.name));
            fr.readAsText(file);
        });
    }

    async function impFromFiles(fileList) {
        const files = Array.from(fileList || []);
        if (!files.length) return;
        impMsg(`⏳ Đọc ${files.length} file...`);
        let all = [];
        let bad = 0;
        for (const f of files) {
            try {
                const text = await impReadFile(f);
                const json = JSON.parse(text);
                all = all.concat(impCollect(json));
            } catch (e) {
                bad++;
                log('WARN', 'IMPORT', `File ${f.name} lỗi: ${e.message}`);
            }
        }
        if (!all.length) { impMsg('❌ Không có câu hỏi hợp lệ trong file (cần JSON có dataStandard).'); return; }
        const n = impAdd(all, 'File JSON');
        impMsg(`✅ ${files.length} file — thêm ${n}/${all.length} câu${bad ? ` (${bad} file lỗi)` : ''}.`);
        log('OK', 'IMPORT', `Import file JSON: ${files.length} file, +${n} câu`);
    }

    function impFromPaste() {
        const ta = document.getElementById('imp-paste');
        const text = (ta && ta.value || '').trim();
        if (!text) return impMsg('❌ Chưa dán gì.');
        let json = null;
        try { json = JSON.parse(text); } catch (e) { return impMsg('❌ JSON không hợp lệ: ' + e.message); }
        const all = impCollect(json);
        if (!all.length) return impMsg('❌ JSON không chứa câu hỏi (cần dataStandard).');
        const n = impAdd(all, 'Dán JSON');
        impMsg(`✅ Đã thêm ${n}/${all.length} câu từ JSON dán vào.`);
        log('OK', 'IMPORT', `Import dán JSON: +${n} câu`);
    }

    function impExport() {
        if (!impStore.length) return impMsg('❌ Danh sách trống.');
        const items = impStore.map(e => ({
            index: e.idx, subject: e.subject, kind: e.kind, qid: e.qid,
            question: e.label, answer: impAnsText(e), answerRaw: e.ans === undefined ? null : e.ans,
            solvedAt: e.ansAt || null, source: e.src, data: e.data
        }));
        downloadJSON({ exportedAt: new Date().toISOString(), count: items.length, items }, `onluyen_import_${Date.now()}.json`);
        impMsg(`💾 Đã xuất ${items.length} câu.`);
    }

    // ---------- Gắn sự kiện ----------
    document.getElementById('imp-api').addEventListener('click', impFromApi);
    document.getElementById('imp-page').addEventListener('click', impFromPage);
    document.getElementById('imp-ocr').addEventListener('click', () => {
        setSourceMode('ocr');
        setTab('run');
        setStatus('📸 Đã chuyển sang chế độ chụp màn hình.');
        runPipelineOCR('tab Import');
    });
    document.getElementById('imp-file-btn').addEventListener('click', () => document.getElementById('imp-file').click());
    document.getElementById('imp-file').addEventListener('change', (e) => {
        impFromFiles(e.target.files);
        e.target.value = '';
    });
    document.getElementById('imp-paste-btn').addEventListener('click', () => {
        const w = document.getElementById('imp-paste-wrap');
        w.style.display = w.style.display === 'none' ? 'block' : 'none';
        if (w.style.display === 'block') document.getElementById('imp-paste').focus();
    });
    document.getElementById('imp-paste-ok').addEventListener('click', impFromPaste);
    document.getElementById('imp-paste-cancel').addEventListener('click', () => {
        document.getElementById('imp-paste-wrap').style.display = 'none';
    });
    document.getElementById('imp-solve').addEventListener('click', impSolve);
    document.getElementById('imp-submit').addEventListener('click', impSubmit);
    document.getElementById('imp-copy').addEventListener('click', async () => {
        const rec = impStore.find(e => e.k === impSelKey);
        if (!rec) return impMsg('❌ Chọn 1 câu trước.');
        const t = impAnsText(rec);
        if (!t) return impMsg('❌ Câu này chưa giải.');
        try {
            if (typeof GM_setClipboard === 'function') GM_setClipboard(t, 'text');
            else await navigator.clipboard.writeText(t);
        } catch (e) { /* ignore */ }
        impMsg('📋 Đã copy: ' + t.slice(0, 60));
    });
    document.getElementById('imp-export').addEventListener('click', impExport);
    document.getElementById('imp-del').addEventListener('click', () => {
        if (!impSelKey) return impMsg('❌ Chọn 1 câu trước.');
        impStore = impStore.filter(e => e.k !== impSelKey);
        impSelKey = null;
        impPersist();
        impScheduleRender();
        impMsg('🗑 Đã xoá câu đang chọn.');
    });
    document.getElementById('imp-clear').addEventListener('click', () => {
        if (!impStore.length) return;
        if (!confirm(`Xoá toàn bộ ${impStore.length} câu đã import?`)) return;
        impStore = [];
        impSelKey = null;
        impPersist();
        impScheduleRender();
        impMsg('🧹 Đã xoá toàn bộ danh sách.');
    });
    document.getElementById('imp-search').addEventListener('input', (e) => {
        const v = e.target.value;
        if (impSearchTimer) clearTimeout(impSearchTimer);
        impSearchTimer = setTimeout(() => { impQuery = v; impScheduleRender(); }, 180);
    });

    // Khôi phục tab đang dùng + render danh sách lần đầu
    setTab(localStorage.getItem(TAB_KEY) || 'run', false);
    impRender();
    log('INFO', 'APP', 'V11.1: 6 tab · model list .txt · import 5 nguồn · render lười + log 300 dòng');
