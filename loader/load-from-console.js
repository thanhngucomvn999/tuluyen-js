/**
 * NẠP TOOL TỪ GITHUB BẰNG CONSOLE (F12) — không cần cài userscript
 * ---------------------------------------------------------------
 * 1) Vào https://app.onluyen.vn/practices/... (mở 1 câu hỏi)
 * 2) F12 -> tab Console -> dán cả file này -> Enter
 * 3) Chờ ~2 giây: panel hiện ra, Console in "✅ OL v13.0"
 *
 * Lưu ý (nói thật):
 *  - Đọc file từ GitHub OK (raw.githubusercontent.com cho phép CORS).
 *  - Gọi Gemini trong Console dùng fetch của trang -> CÓ THỂ bị CORS/ chặn key.
 *    Muốn chạy đầy đủ (gọi AI, GM_xmlhttpRequest) thì cài userscript:
 *    loader/onluyen-loader.user.js hoặc dist/onluyen_auto_tool_v13.0.user.js
 *  - F5 là mất (không tự chạy lại như userscript).
 *
 * Sửa 3 dòng dưới cho đúng repo của bạn.
 */
(async () => {
    const GITHUB_USER = 'YOUR_GITHUB_USER';
    const REPO = 'onluyen-tool';
    const BRANCH = 'main';
    const SRC_DIR = 'src';

    const bases = [
        `https://raw.githubusercontent.com/${GITHUB_USER}/${REPO}/${BRANCH}/${SRC_DIR}`,
        `https://cdn.jsdelivr.net/gh/${GITHUB_USER}/${REPO}@${BRANCH}/${SRC_DIR}`
    ];
    const bust = () => '?t=' + Date.now();
    const getText = async (file) => {
        let err;
        for (const b of bases) {
            try {
                const r = await fetch(b + '/' + file + bust(), { cache: 'no-store' });
                if (!r.ok) throw new Error('HTTP ' + r.status);
                const t = await r.text();
                if (t && t.trim()) return t;
            } catch (e) { err = e; }
        }
        throw new Error(file + ': ' + (err && err.message));
    };

    try {
        const manifest = JSON.parse(await getText('manifest.json'));
        const files = (manifest.modules || []).map(m => m.file);
        console.log('[OL] tải', files.length, 'module...');
        const parts = await Promise.all(files.map(getText));
        const code = parts.join('');

        // Shim GM_xmlhttpRequest bằng fetch (đủ để panel + đọc trang chạy; AI có thể bị CORS)
        const gmShim = (opts) => {
            const ctrl = new AbortController();
            const timer = setTimeout(() => ctrl.abort(), opts.timeout || 30000);
            fetch(opts.url, {
                method: opts.method || 'GET',
                headers: opts.headers || {},
                body: opts.data,
                signal: ctrl.signal
            }).then(async (r) => {
                const text = await r.text();
                (opts.onload || function () { })({ status: r.status, responseText: text, finalUrl: opts.url });
            }).catch((e) => (opts.onerror || function () { })(e))
              .finally(() => clearTimeout(timer));
            return { abort: () => ctrl.abort() };
        };

        new Function('GM_xmlhttpRequest', 'GM_setClipboard', 'GM_info', code)(
            gmShim,
            (t) => navigator.clipboard && navigator.clipboard.writeText(String(t || '')),
            null
        );
        console.log('✅ OL v' + (manifest.version || '?') + ' đã nạp từ GitHub (' + files.length + ' module)');
    } catch (e) {
        console.error('❌ Không nạp được tool:', e.message,
            '\nKiểm tra: GITHUB_USER / REPO / BRANCH, repo public, đã up thư mục src/ chưa.');
    }
})();
