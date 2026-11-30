// ==== MODULE HEADER ====
// MODULE: 24-tab-switch.js
// Render lười theo tab
// ------------------------------------------------------------
// Chỉ vẽ tab đang mở để panel nhẹ, không lag.
// Gọi 23/25
// ==== END MODULE HEADER ====
    // ==========================================
    // TAB SWITCH — render lười: chỉ vẽ tab đang mở
    // ==========================================
    function setTab(name, save) {
        const ok = tabPanes.some(p => p.dataset.pane === name) ? name : 'run';
        uiTab = ok;
        tabPanes.forEach(p => p.classList.toggle('on', p.dataset.pane === ok));
        tabBtns.forEach(b => b.classList.toggle('on', b.dataset.tab === ok));
        if (zbody) zbody.scrollTop = 0;
        if (save !== false) { try { localStorage.setItem(TAB_KEY, ok); } catch (e) { /* ignore */ } }

        // Dừng mọi vòng lặp của tab cũ trước khi mở tab mới (tiết kiệm CPU)
        if (logPreviewTimer) { clearInterval(logPreviewTimer); logPreviewTimer = null; }
        if (mdlTimer) { clearInterval(mdlTimer); mdlTimer = null; }

        if (ok === 'import') {
            impScheduleRender();
        } else if (ok === 'model') {
            mdlDirty = true;
            mdlRender(true);
            mdlTimer = setInterval(() => {
                if (document.hidden) return;
                mdlDirty = true;
                mdlRender(true);
            }, 4000);
        } else if (ok === 'log') {
            renderLogPreview();
            logPreviewTimer = setInterval(() => { if (!document.hidden) renderLogPreview(); }, 1500);
        } else if (ok === 'run') {
            renderStats();
            renderLogPreview();
        }
    }

    tabBtns.forEach(b => b.addEventListener('click', () => setTab(b.dataset.tab)));
    const chipCfg = document.getElementById('chip-cfg');
    if (chipCfg) chipCfg.addEventListener('click', () => setTab('config'));

    // Thu gọn / mở rộng panel
    (function initCollapse() {
        const btn = document.getElementById('zmin');
        const key = MIN_KEY;
        const apply = (min) => {
            zbody.style.display = min ? 'none' : '';
            ztabsEl.style.display = min ? 'none' : 'flex';
            btn.textContent = min ? '+' : '–';
        };
        apply(localStorage.getItem(key) === '1');
        if (btn) {
            btn.addEventListener('mousedown', (e) => e.stopPropagation());
            btn.addEventListener('click', (e) => {
                e.stopPropagation();
                const min = zbody.style.display !== 'none';
                apply(min);
                try { localStorage.setItem(key, min ? '1' : '0'); } catch (err) { /* ignore */ }
            });
        }
    })();

