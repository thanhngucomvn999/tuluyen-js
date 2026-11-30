// ==== MODULE HEADER ====
// MODULE: 00-prelude.js
// Đầu file
// ------------------------------------------------------------
// Userscript metadata (@match/@grant/@connect) + mở closure `(function(){ "use strict";`
// Tất cả các module bên dưới chạy trong CÙNG một closure này.
// ==== END MODULE HEADER ====
// ==UserScript==
// @name         Onluyen Auto Tool V13.0 (modular + GitHub loader)
// @namespace    http://tampermonkey.net/
// @version      13.0
// @description V13.0: bản tách module (src/ + build.js) chạy được qua loader GitHub; đọc đáp án: thêm dãy T/F, nhóm "Đúng: a,c / Sai: b,d"; bấm lựa chọn có ĐỐI CHIẾU đúng lựa chọn đã chọn (không chỉ so đổi trạng thái), Đúng/Sai bấm có xác minh từng hàng + bấm lại hàng chưa ăn; làm sạch đáp án tự luận trước khi điền; cache có giới hạn (chạy hàng nghìn câu không phình RAM); giữ nguyên toàn bộ V12.1: khớp nguyên văn + chữ cái A–H, không tự bịa ý thiếu, không nộp khi chưa chắc, JSON dataOptionText, tự kiểm tra hệ thống.
// @author       Assistant
// @match        https://app.onluyen.vn/practices/*
// @icon         https://www.google.com/s2/favicons?sz=64&domain=onluyen.vn
// @grant        GM_xmlhttpRequest
// @grant        GM_setClipboard
// @connect      generativelanguage.googleapis.com
// @connect      api-elb.onluyen.vn
// @run-at       document-idle
// ==/UserScript==

(function () {
    'use strict';

