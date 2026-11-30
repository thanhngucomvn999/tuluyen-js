// Smoke test: chạy userscript trong jsdom giả lập trang onluyen, xem có ném lỗi lúc khởi động không.
'use strict';
const fs = require('fs');
const path = require('path');
let JSDOM;
try {
    ({ JSDOM } = require('jsdom'));
} catch (e) {
    console.error('Test này cần jsdom:  npm i jsdom  (hoặc: npm i -g jsdom)');
    process.exit(2);
}

const SRC = process.argv[2] || path.join(__dirname, '..', 'dist', 'onluyen_auto_tool_v13.0.user.js');
const code = fs.readFileSync(SRC, 'utf8');

const html = `<!doctype html><html><head><title>Practices</title></head><body>
<main>
  <div class="question-content">
    <div class="title">Câu 1: Thủ đô của Việt Nam là gì?</div>
    <div class="answers">
      <label class="answer"><input type="radio" name="q" value="1"> A. Hà Nội</label>
      <label class="answer"><input type="radio" name="q" value="2"> B. Hải Phòng</label>
      <label class="answer"><input type="radio" name="q" value="3"> C. Đà Nẵng</label>
      <label class="answer"><input type="radio" name="q" value="4"> D. Cần Thơ</label>
    </div>
    <button class="btn-submit" disabled>TRẢ LỜI</button>
  </div>
</main></body></html>`;

const dom = new JSDOM(html, {
    url: 'https://app.onluyen.vn/practices/123/step/456?x=1',
    runScripts: 'outside-only',
    pretendToBeVisual: true
});
const { window } = dom;

window.GM_xmlhttpRequest = function (opts) {
    // Không gọi mạng thật; trả lỗi để code tự xử lý
    setTimeout(() => { if (opts && opts.onerror) opts.onerror({ status: 0, responseText: '' }); }, 0);
    return { abort() { } };
};
window.GM_setClipboard = function () { };
window.ResizeObserver = class { observe() { } unobserve() { } disconnect() { } };
window.matchMedia = window.matchMedia || function () { return { matches: false, addListener() { }, removeListener() { } }; };
window.scrollTo = window.scrollTo || function () { };
window.URL.createObjectURL = window.URL.createObjectURL || function () { return 'blob:x'; };

const errors = [];
window.addEventListener('error', e => errors.push('window.error: ' + (e.message || e)));
const origErr = console.error;

let threw = null;
try {
    window.eval(code);
} catch (e) {
    threw = e;
}

setTimeout(() => {
    const OL = window.OL || {};
    const panel = window.document.getElementById('ol-panel') || window.document.querySelector('[id*="panel"]');
    const out = {
        threw: threw ? String(threw && threw.stack || threw).slice(0, 800) : null,
        OL_keys: Object.keys(OL),
        version: OL.version || null,
        hasPanel: !!panel,
        panelId: panel ? panel.id : null,
        bodyChildren: window.document.body.children.length,
        errors
    };
    console.log(JSON.stringify(out, null, 2));

    // thử gọi vài API console của tool
    try {
        if (typeof OL.testParse === 'function') {
            const rows = OL.testParse();
            console.log('testParse rows:', Array.isArray(rows) ? rows.length : typeof rows, JSON.stringify(rows && rows[0] || null));
        }
    } catch (e) { console.log('testParse threw:', e.message); }
    try {
        if (typeof OL.info === 'function') console.log('OL.info():', JSON.stringify(OL.info()).slice(0, 300));
    } catch (e) { console.log('OL.info threw:', e.message); }

    process.exit(threw || errors.length ? 1 : 0);
}, 400);
