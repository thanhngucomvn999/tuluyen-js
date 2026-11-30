// ==UserScript==
// @name         Onluyen Auto Tool V13 — Loader @require (bản nhẹ, không eval)
// @namespace    onluyen.vn.tool.require
// @version      13.0.0
// @description  Bản loader thay thế: dùng @require để Tampermonkey tự tải file dist từ GitHub. Nhẹ hơn bản fetch+eval (không bị CSP), nhưng muốn cập nhật thì phải tăng số ?v= (hoặc bấm "Check for updates" của script).
// @author       you
// @match        https://app.onluyen.vn/practices/*
// @icon         https://www.google.com/s2/favicons?sz=64&domain=onluyen.vn
// @grant        GM_xmlhttpRequest
// @grant        GM_setClipboard
// @connect      raw.githubusercontent.com
// @connect      generativelanguage.googleapis.com
// @connect      api-elb.onluyen.vn
// @run-at       document-idle
// @noframes
// @require      https://raw.githubusercontent.com/YOUR_GITHUB_USER/onluyen-tool/main/dist/onluyen_auto_tool_v13.0.user.js?v=13.0.0
// ==/UserScript==

/*
 * CÁCH DÙNG
 * 1) Thay YOUR_GITHUB_USER / onluyen-tool / main bằng repo của bạn (dòng @require ở trên).
 * 2) Sau mỗi lần sửa tool: build lại dist (node tools/build.js), push lên GitHub,
 *    rồi tăng ?v=13.0.0 -> ?v=13.0.1 trong dòng @require. Tampermonkey sẽ tải bản mới.
 *
 * So sánh 2 bản loader:
 *  - onluyen-loader.user.js  : tải module lúc chạy, sửa code trên GitHub là máy tự ăn bản mới.
 *  - onluyen-require.user.js : @require tải 1 file dist, ổn định nhất, nhưng phải tự tăng ?v=.
 */

(function () {
    'use strict';
    // Toàn bộ tool đã được @require nạp và tự chạy trước file này.
    // Chỗ này chỉ để kiểm tra nhanh trong Console.
    setTimeout(function () {
        try {
            if (!window.OL) {
                console.warn('[Onluyen] @require chưa nạp được tool — kiểm tra lại URL trong dòng @require (đúng user/repo/branch/đường dẫn dist).');
            } else {
                console.log('[Onluyen] tool đã nạp qua @require, version ' + (window.OL.version || '?'));
            }
        } catch (e) { /* ignore */ }
    }, 1500);
})();
