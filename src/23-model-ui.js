// ==== MODULE HEADER ====
// MODULE: 23-model-ui.js
// Tab model
// ------------------------------------------------------------
// Bảng model: import .txt, bật/tắt, sắp xếp, test từng model, tự lưu.
// Dùng 01-config-models.js
// ==== END MODULE HEADER ====
    // ==========================================
    // MODEL LIST UI: import .txt, sắp xếp, bật/tắt, tự lưu
    // ==========================================
    const mdlBox = document.getElementById('mdl-list');
    const mdlFile = document.getElementById('mdl-file');
    const mdlPasteWrap = document.getElementById('mdl-paste-wrap');

    function mdlMsg(t) { setText(document.getElementById('mdl-msg'), t); }
    function isReplace() {
        const cb = document.getElementById('mdl-replace');
        return !cb || cb.checked;
    }

    function mdlRender(force) {
        if (!mdlBox || (!mdlDirty && !force)) return;
        mdlDirty = false;
        const manual = (cfgModel.value || '').trim();
        const now = Date.now();
        const frag = document.createDocumentFragment();
        MODEL_STORE.forEach((m, i) => {
            const row = document.createElement('div');
            row.className = 'zmitem' + (m.on ? '' : ' off');
            row.dataset.i = String(i);
            const h = modelHealth.get(m.n);
            const dead = h && h.until > now;
            let badge = '', bcls = '';
            if (manual && manual === m.n) badge = 'CHÍNH';
            else if (dead) { badge = 'NGHỈ ' + fmtDur(h.until - now); bcls = ' warn'; }
            row.innerHTML =
                `<input type="checkbox" class="zmon" style="margin:0" ${m.on ? 'checked' : ''}>` +
                `<span class="zmn" title="${esc(m.n)}">${esc(m.n)}</span>` +
                (badge ? `<span class="zmb${bcls}">${badge}</span>` : '') +
                `<button class="zmico" data-a="up" title="Lên">↑</button>` +
                `<button class="zmico" data-a="dn" title="Xuống">↓</button>` +
                `<button class="zmico" data-a="test" title="Test model này">🧪</button>` +
                `<button class="zmico" data-a="del" title="Xoá">✕</button>`;
            frag.appendChild(row);
        });
        mdlBox.innerHTML = '';
        if (!MODEL_STORE.length) {
            mdlBox.innerHTML = '<div class="zmuted" style="padding:8px;text-align:center;">Danh sách trống — tool dùng bộ mặc định.</div>';
        } else {
            mdlBox.appendChild(frag);
        }
        setText(document.getElementById('mdl-count'), `${MODEL_STORE.filter(m => m.on).length}/${MODEL_STORE.length} bật`);
    }

    function mdlAdd(names, srcLabel, replace) {
        if (replace) { MODEL_STORE = []; }
        const added = addModels(names);
        saveModels();
        mdlDirty = true;
        mdlRender(true);
        mdlMsg(added
            ? `✅ Thêm ${added} model${srcLabel ? ' (' + srcLabel + ')' : ''} — đã tự lưu, tổng ${MODEL_STORE.length}.`
            : 'ℹ️ Không có model mới (trùng hoặc sai định dạng).');
        log('OK', 'MODEL', `Import model${srcLabel ? ' từ ' + srcLabel : ''}: +${added}, tổng ${MODEL_STORE.length}`, {
            bat: MODEL_STORE.filter(m => m.on).map(m => m.n)
        });
        renderStats();
    }

    async function mdlTestOne(name, btn) {
        const key = cfgKey.value.trim();
        if (!key) { mdlMsg('❌ Chưa nhập Gemini API Key.'); return; }
        if (btn) btn.disabled = true;
        mdlMsg('🧪 Đang test ' + name + '...');
        try {
            const r = await tryModelOnce(name, key, 'Trả lời đúng 1 ký tự: 2+2=? A)3 B)4', 64, { abort: null });
            modelHealth.delete(name);
            mdlMsg(`✅ ${name}: sống (${r.ms}ms) → "${String(r.text).replace(/\s+/g, ' ').slice(0, 30)}"`);
            log('OK', 'AI', `TEST ${name}: OK ${r.ms}ms`, r.meta);
        } catch (e) {
            markModelFail(name, e);
            mdlMsg(`❌ ${name}: ${e.message}`);
            log('ERR', 'AI', `TEST ${name}: FAIL — ${e.message}`, { status: e.status || null, api: e.apiStatus || null });
        }
        if (btn) btn.disabled = false;
        mdlDirty = true;
        mdlRender(true);
    }

    if (mdlBox) {
        mdlBox.addEventListener('click', async (e) => {
            const btn = e.target.closest('button[data-a]');
            if (!btn) return;
            const rowEl = btn.closest('.zmitem');
            const i = Number(rowEl && rowEl.dataset.i);
            const m = MODEL_STORE[i];
            if (!m) return;
            const a = btn.dataset.a;
            if (a === 'test') { await mdlTestOne(m.n, btn); return; }
            if (a === 'up' && i > 0) MODEL_STORE.splice(i - 1, 0, MODEL_STORE.splice(i, 1)[0]);
            else if (a === 'dn' && i < MODEL_STORE.length - 1) MODEL_STORE.splice(i + 1, 0, MODEL_STORE.splice(i, 1)[0]);
            else if (a === 'del') MODEL_STORE.splice(i, 1);
            else return;
            saveModels();
            mdlDirty = true;
            mdlRender(true);
            log('INFO', 'MODEL', `${a === 'del' ? 'Xoá' : 'Đổi thứ tự'} model ${m.n}`);
        });
        mdlBox.addEventListener('change', (e) => {
            if (!e.target.classList.contains('zmon')) return;
            const rowEl = e.target.closest('.zmitem');
            const i = Number(rowEl && rowEl.dataset.i);
            const m = MODEL_STORE[i];
            if (!m) return;
            m.on = !!e.target.checked;
            saveModels();
            mdlDirty = true;
            mdlRender(true);
            log('INFO', 'MODEL', `${m.on ? 'Bật' : 'Tắt'} model ${m.n}`, { bat: MODEL_STORE.filter(x => x.on).length });
            renderStats();
        });
    }

    document.getElementById('mdl-file-btn').addEventListener('click', () => mdlFile.click());
    mdlFile.addEventListener('change', async (e) => {
        const files = Array.from(e.target.files || []);
        const names = [];
        for (const f of files) {
            try {
                const txt = await f.text();
                names.push(...parseModelText(txt));
            } catch (err) { mdlMsg('❌ Không đọc được ' + f.name); }
        }
        mdlAdd(names, files.length === 1 ? files[0].name : files.length + ' file', isReplace());
        e.target.value = '';
    });

    document.getElementById('mdl-paste-btn').addEventListener('click', () => {
        const show = mdlPasteWrap.style.display === 'none' || !mdlPasteWrap.style.display;
        mdlPasteWrap.style.display = show ? 'block' : 'none';
        if (show) document.getElementById('mdl-paste').focus();
    });
    document.getElementById('mdl-paste-ok').addEventListener('click', () => {
        const txt = (document.getElementById('mdl-paste').value || '').trim();
        if (!txt) return mdlMsg('❌ Chưa dán gì.');
        mdlAdd(parseModelText(txt), 'dán tay', isReplace());
        document.getElementById('mdl-paste').value = '';
        mdlPasteWrap.style.display = 'none';
    });
    document.getElementById('mdl-paste-cancel').addEventListener('click', () => { mdlPasteWrap.style.display = 'none'; });

    document.getElementById('mdl-export').addEventListener('click', () => {
        const txt = MODEL_STORE.length ? MODEL_STORE.map(m => (m.on ? '' : '# ') + m.n).join('\n') : '# (trống)';
        const blob = new Blob([txt + '\n'], { type: 'text/plain;charset=utf-8' });
        const url = URL.createObjectURL(blob);
        const a = document.createElement('a');
        a.href = url;
        a.download = 'onluyen_models.txt';
        document.body.appendChild(a); a.click(); document.body.removeChild(a);
        URL.revokeObjectURL(url);
        mdlMsg('💾 Đã xuất onluyen_models.txt');
        log('INFO', 'MODEL', 'Xuất danh sách model ra .txt');
    });
    document.getElementById('mdl-reset').addEventListener('click', () => {
        if (!confirm('Đưa danh sách model về mặc định?')) return;
        MODEL_STORE = modelSeed().map(n => ({ n, on: true }));
        saveModels();
        mdlDirty = true;
        mdlRender(true);
        mdlMsg('↺ Đã về danh sách mặc định.');
        log('INFO', 'MODEL', 'Reset danh sách model về mặc định', { models: MODEL_STORE.map(m => m.n) });
        renderStats();
    });
    document.getElementById('mdl-clear').addEventListener('click', () => {
        if (!MODEL_STORE.length) return;
        if (!confirm(`Xoá toàn bộ ${MODEL_STORE.length} model? (tool sẽ dùng bộ mặc định khi giải)`)) return;
        MODEL_STORE = [];
        saveModels();
        mdlDirty = true;
        mdlRender(true);
        mdlMsg('🗑 Đã xoá — tool dùng bộ mặc định khi giải.');
        log('WARN', 'MODEL', 'Xoá toàn bộ danh sách model');
        renderStats();
    });

