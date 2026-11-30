// ==UserScript==
// @name         Onluyen Auto Tool - Single Loader
// @namespace    onluyen.vn.tool.single
// @version      14.0.0
// @description  Loader gọn nhẹ: Chỉ tải 1 file duy nhất từ GitHub và chạy.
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

(function () {
    'use strict';

    // ================== SỬA DUY NHẤT DÒNG NÀY ==================
    // Thay link dưới đây bằng link raw file code đã gộp của bạn.
    // (Nếu có dùng jsDelivr thì đổi thành: https://cdn.jsdelivr.net/gh/thanhngucomvn999/tuluyen-js@main/dist/tool.js)
    const SCRIPT_URL = 'https://raw.githubusercontent.com/thanhngucomvn999/tuluyen-js/main/loader/onluyen-loader.user.js';
    // ===========================================================

    const CACHE_KEY = 'onluyen_single_loader_cache';
    const FETCH_TIMEOUT = 20000;

    // ---------- Badge hiển thị trạng thái ----------
    const badge = (function () {
        const el = document.createElement('div');
        el.id = 'onluyen-loader-badge';
        el.style.cssText = 'position:fixed;right:12px;bottom:12px;z-index:2147483647;font:12px/1.4 -apple-system,Segoe UI,Roboto,Arial,sans-serif;background:#111827;color:#e5e7eb;padding:6px 10px;border-radius:999px;box-shadow:0 4px 14px rgba(0,0,0,.25);max-width:70vw;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;opacity:.95;pointer-events:none;transition:opacity 0.3s ease;';
        el.textContent = '⏳ Onluyen tool: đang tải...';
        
        const add = () => { if (!el.isConnected && document.body) document.body.appendChild(el); };
        add();
        document.addEventListener('DOMContentLoaded', add, { once: true });
        
        return {
            set(text, color) {
                add();
                el.textContent = text;
                el.style.background = color || '#111827';
            },
            hide(ms) {
                setTimeout(() => { 
                    el.style.opacity = '0';
                    setTimeout(() => { try { el.remove(); } catch (e) { } }, 300);
                }, ms || 3000);
            }
        };
    })();

    // ---------- Hàm tải file qua GM_xmlhttpRequest ----------
    function gmGet(url) {
        return new Promise((resolve, reject) => {
            GM_xmlhttpRequest({
                method: 'GET',
                url: url,
                timeout: FETCH_TIMEOUT,
                headers: { 'Cache-Control': 'no-cache' },
                onload: (r) => {
                    if (r.status >= 200 && r.status < 300 && r.responseText) resolve(r.responseText);
                    else reject(new Error('HTTP ' + r.status));
                },
                onerror: () => reject(new Error('Lỗi mạng')),
                ontimeout: () => reject(new Error('Timeout'))
            });
        });
    }

    // ---------- Hàm đọc/ghi Cache (Dự phòng khi GitHub sập) ----------
    function getCache() {
        try {
            const raw = localStorage.getItem(CACHE_KEY);
            return raw ? JSON.parse(raw) : null;
        } catch (e) { return null; }
    }
    function setCache(code) {
        try { localStorage.setItem(CACHE_KEY, JSON.stringify({ at: Date.now(), code })); } catch (e) {}
    }

    // ---------- Khởi chạy ----------
    async function main() {
        let code = '';
        try {
            badge.set('⏳ Onluyen tool: đang tải code từ GitHub...');
            // Thêm ?t=Date.now() để chống cache CDN
            const url = SCRIPT_URL + (SCRIPT_URL.includes('?') ? '&' : '?') + 't=' + Date.now();
            code = await gmGet(url);
            
            if (!code || !code.trim()) throw new Error('File tải về bị rỗng');
            setCache(code); // Lưu lại bản mới nhất
            
        } catch (e) {
            // Nếu tải lỗi, thử dùng bản lưu trong máy
            const cached = getCache();
            if (cached && cached.code) {
                code = cached.code;
                badge.set('⚠️ Mạng lỗi (' + e.message + ') → Dùng bản lưu cũ', '#b45309');
            } else {
                badge.set('❌ Không tải được tool: ' + e.message, '#b91c1c');
                console.error('[Onluyen Loader]', e);
                return;
            }
        }

        try {
            // Khởi chạy code (Truyền các hàm của Tampermonkey vào trong)
            const factory = new Function('GM_xmlhttpRequest', 'GM_setClipboard', 'GM_info', code);
            factory(
                typeof GM_xmlhttpRequest === 'function' ? GM_xmlhttpRequest : null,
                typeof GM_setClipboard === 'function' ? GM_setClipboard : null,
                typeof GM_info === 'object' ? GM_info : null
            );
            
            badge.set('✅ Onluyen tool đã chạy', '#065f46');
            badge.hide(3000);
        } catch (e) {
            badge.set('❌ Tool lỗi khi khởi động: ' + e.message, '#b91c1c');
            console.error('[Onluyen Loader] Chạy tool lỗi:', e);
            console.warn('Nếu lỗi "Refused to evaluate" / CSP: Hãy cài trực tiếp file .user.js (không qua loader).');
        }
    }

    main();
})();