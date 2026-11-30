// ==UserScript==
// @name         Onluyen Auto Tool V13 — Loader GitHub (tự tải module)
// @namespace    onluyen.vn.tool.loader
// @version      13.0.0
// @description  Bản loader: tải manifest + các module trong src/ từ GitHub rồi chạy. Sửa code trên GitHub là máy tự cập nhật, không cần cài lại userscript. Cần điền GITHUB_USER / REPO / BRANCH ở đầu file.
// @author       you
// @match        https://app.onluyen.vn/practices/*
// @icon         https://www.google.com/s2/favicons?sz=64&domain=onluyen.vn
// @grant        GM_xmlhttpRequest
// @grant        GM_setClipboard
// @grant        GM_getValue
// @grant        GM_setValue
// @connect      raw.githubusercontent.com
// @connect      cdn.jsdelivr.net
// @connect      generativelanguage.googleapis.com
// @connect      api-elb.onluyen.vn
// @run-at       document-idle
// @noframes
// ==/UserScript==

/*
 * ============================================================
 *  CÁCH DÙNG (3 bước)
 *  1. Up thư mục này lên GitHub (xem docs/CAI-DAT-GITHUB.md).
 *  2. Sửa 3 dòng ngay bên dưới: GITHUB_USER, REPO, BRANCH.
 *  3. Dán cả file này vào Tampermonkey -> Save -> mở trang luyện tập.
 *
 *  Nếu repo của bạn để tool trong 1 thư mục con (ví dụ "onluyen-tool/"),
 *  thì REPO vẫn là tên repo, còn SRC_DIR giữ nguyên 'src' — vì file này
 *  nằm trong repo đó. Nếu bạn để src/ nằm trong thư mục con thì đổi SRC_DIR.
 * ============================================================
 */

(function () {
    'use strict';

    // ================== SỬA 3 DÒNG NÀY ==================
    const GITHUB_USER = 'YOUR_GITHUB_USER';   // ví dụ: 'nguyenvana'
    const REPO = 'onluyen-tool';              // tên repo trên GitHub
    const BRANCH = 'main';                    // 'main' hoặc 'master'
    // ====================================================

    const SRC_DIR = 'src';                    // thư mục chứa manifest.json + module
    const CACHE_KEY = 'onluyen_loader_cache_v2';
    const CACHE_TTL = 6 * 60 * 60 * 1000;     // 6 giờ (hết hạn thì tải lại; lỗi mạng thì dùng bản cũ)
    const FETCH_TIMEOUT = 20000;
    const CONCURRENCY = 6;

    // 2 nguồn: raw.githubusercontent (chính) + jsDelivr (dự phòng khi raw bị chặn)
    const BASES = [
        'https://raw.githubusercontent.com/' + GITHUB_USER + '/' + REPO + '/' + BRANCH,
        'https://cdn.jsdelivr.net/gh/' + GITHUB_USER + '/' + REPO + '@' + BRANCH
    ];

    // ---------- badge nhỏ cho biết đang tải / lỗi ----------
    const badge = (function () {
        const el = document.createElement('div');
        el.id = 'onluyen-loader-badge';
        el.style.cssText = [
            'position:fixed', 'right:12px', 'bottom:12px', 'z-index:2147483647',
            'font:12px/1.4 -apple-system,Segoe UI,Roboto,Arial,sans-serif',
            'background:#111827', 'color:#e5e7eb', 'padding:6px 10px', 'border-radius:999px',
            'box-shadow:0 4px 14px rgba(0,0,0,.25)', 'max-width:70vw', 'white-space:nowrap',
            'overflow:hidden', 'text-overflow:ellipsis', 'opacity:.95', 'pointer-events:none'
        ].join(';');
        el.textContent = '⏳ Onluyen tool: đang tải module...';
        const add = () => { if (!el.isConnected && document.body) document.body.appendChild(el); };
        add();
        document.addEventListener('DOMContentLoaded', add, { once: true });
        return {
            set(text, color) {
                add();
                el.textContent = text;
                el.style.background = color || '#111827';
            },
            hide(ms) { setTimeout(() => { try { el.remove(); } catch (e) { } }, ms || 3500); }
        };
    })();

    // ---------- tải 1 file text qua GM_xmlhttpRequest ----------
    function gmGet(url) {
        return new Promise((resolve, reject) => {
            try {
                GM_xmlhttpRequest({
                    method: 'GET',
                    url,
                    timeout: FETCH_TIMEOUT,
                    headers: { 'Cache-Control': 'no-cache' },
                    onload: (r) => {
                        if (r.status >= 200 && r.status < 300 && r.responseText) resolve(r.responseText);
                        else reject(new Error('HTTP ' + r.status));
                    },
                    onerror: () => reject(new Error('lỗi mạng')),
                    ontimeout: () => reject(new Error('timeout'))
                });
            } catch (e) { reject(e); }
        });
    }

    const bust = () => '?t=' + Date.now();   // chống cache của CDN

    /** Tải 1 file trong src/, thử lần lượt các base. */
    async function fetchSrc(file) {
        let lastErr = null;
        for (const base of BASES) {
            try {
                const text = await gmGet(base + '/' + SRC_DIR + '/' + file + bust());
                if (!text || !text.trim()) throw new Error('file rỗng');
                return text;
            } catch (e) { lastErr = e; }
        }
        throw new Error(file + ': ' + (lastErr ? lastErr.message : 'không tải được'));
    }

    /** Tải nhiều file, giới hạn số request song song. */
    async function fetchAll(files) {
        const out = new Array(files.length);
        let i = 0;
        const worker = async () => {
            while (i < files.length) {
                const idx = i++;
                out[idx] = await fetchSrc(files[idx]);
            }
        };
        await Promise.all(Array.from({ length: Math.min(CONCURRENCY, files.length) }, worker));
        return out;
    }

    // ---------- cache localStorage (dùng khi GitHub lỗi / mất mạng) ----------
    function readCache() {
        try {
            const raw = localStorage.getItem(CACHE_KEY);
            if (!raw) return null;
            const o = JSON.parse(raw);
            return (o && o.code) ? o : null;
        } catch (e) { return null; }
    }
    function writeCache(version, code) {
        try { localStorage.setItem(CACHE_KEY, JSON.stringify({ v: version, at: Date.now(), code })); } catch (e) { /* ignore */ }
    }

    // ---------- chạy code đã tải ----------
    function runTool(code) {
        // Code của tool KHÔNG dùng ES module; nó là 1 closure hoàn chỉnh.
        // Chạy bằng Function: GM_* được truyền vào làm tham số (vì trong Function
        // không thấy biến của Tampermonkey), document/window/localStorage là của trang.
        const factory = new Function('GM_xmlhttpRequest', 'GM_setClipboard', 'GM_info', code);
        factory(
            typeof GM_xmlhttpRequest === 'function' ? GM_xmlhttpRequest : null,
            typeof GM_setClipboard === 'function' ? GM_setClipboard : null,
            typeof GM_info === 'object' ? GM_info : null
        );
    }

    async function main() {
        if (GITHUB_USER === 'YOUR_GITHUB_USER') {
            badge.set('⚠️ Loader: chưa điền GITHUB_USER / REPO ở đầu file', '#b45309');
            return;
        }

        let code = '';
        let version = '';
        try {
            badge.set('⏳ Onluyen tool: đang tải manifest...');
            const manifest = JSON.parse(await fetchSrc('manifest.json'));
            if (!manifest || !Array.isArray(manifest.modules) || !manifest.modules.length) {
                throw new Error('manifest.json không hợp lệ (thiếu modules[])');
            }
            version = String(manifest.version || '');

            const files = manifest.modules.map(m => m.file);
            badge.set('⏳ Onluyen tool: tải ' + files.length + ' module...');
            const parts = await fetchAll(files);
            code = parts.join('');
            writeCache(version, code);
        } catch (e) {
            const cached = readCache();
            if (cached) {
                code = cached.code;
                version = cached.v;
                badge.set('⚠️ GitHub lỗi (' + e.message + ') → dùng bản lưu ' + (version || ''), '#b45309');
            } else {
                badge.set('❌ Không tải được tool: ' + e.message + ' — kiểm tra GITHUB_USER/REPO/BRANCH', '#b91c1c');
                console.error('[Onluyen loader]', e);
                return;
            }
        }

        try {
            runTool(code);
            badge.set('✅ Onluyen tool ' + (version ? 'v' + version : '') + ' đã chạy', '#065f46');
            badge.hide(3000);
        } catch (e) {
            badge.set('❌ Tool lỗi khi khởi động: ' + e.message, '#b91c1c');
            console.error('[Onluyen loader] chạy tool lỗi:', e);
            console.warn('Nếu lỗi kiểu "Refused to evaluate" / CSP: dùng bản dist (cài trực tiếp file .user.js) thay vì loader.');
        }
    }

    main();
})();
