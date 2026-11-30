// Kiểm tra đọc màn hình (captureScreenQuestion) trên vài trang giả lập: 4 lựa chọn, 6 lựa chọn, Đúng/Sai, điền đáp án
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

function mk(html, url) {
    const dom = new JSDOM(html, { url: url || 'https://app.onluyen.vn/practices/1/step/2', runScripts: 'outside-only', pretendToBeVisual: true });
    const w = dom.window;
    w.GM_xmlhttpRequest = (o) => { setTimeout(() => o.onerror && o.onerror({ status: 0 }), 0); return { abort() { } }; };
    w.GM_setClipboard = () => { };
    w.ResizeObserver = class { observe() { } unobserve() { } disconnect() { } };
    // jsdom không có innerText + không layout -> polyfill để captureScreenQuestion đọc được
    Object.defineProperty(w.Element.prototype, 'innerText', {
        get() { return this.textContent; },
        set(v) { this.textContent = v; },
        configurable: true
    });
    const rectOf = (el) => {
        const t = (el.textContent || '').trim();
        const lines = Math.max(1, Math.ceil(t.length / 60));
        const h = Math.max(18, lines * 20);
        const idx = Array.prototype.indexOf.call(el.parentNode ? el.parentNode.children : [], el);
        return {
            width: 620, height: h, top: Math.max(0, idx) * 34 + 10, left: 20,
            right: 640, bottom: Math.max(0, idx) * 34 + 10 + h, x: 20, y: Math.max(0, idx) * 34 + 10
        };
    };
    w.Element.prototype.getBoundingClientRect = function () { return rectOf(this); };
    w.eval(code);
    return w;
}

const fixture4 = `<!doctype html><html><body><main><div class="question-content">
<div class="title">Câu 1: Thủ đô của Việt Nam là gì?</div>
<div><label class="answer"><input type="radio" name="q"> A. Hà Nội</label></div>
<div><label class="answer"><input type="radio" name="q"> B. Hải Phòng</label></div>
<div><label class="answer"><input type="radio" name="q"> C. Đà Nẵng</label></div>
<div><label class="answer"><input type="radio" name="q"> D. Cần Thơ</label></div>
</div></main></body></html>`;

const fixture6 = `<!doctype html><html><body><main><div class="question-content">
<div class="title">Câu 2: Số nào chia hết cho 3?</div>
<div><label class="answer"><input type="radio" name="q"> A. 10</label></div>
<div><label class="answer"><input type="radio" name="q"> B. 11</label></div>
<div><label class="answer"><input type="radio" name="q"> C. 12</label></div>
<div><label class="answer"><input type="radio" name="q"> D. 13</label></div>
<div><label class="answer"><input type="radio" name="q"> E. 14</label></div>
<div><label class="answer"><input type="radio" name="q"> F. 15</label></div>
</div></main></body></html>`;

const fixtureTF = `<!doctype html><html><body><main><div class="question-content">
<div class="title">Câu 3: Xét tính đúng sai của các mệnh đề sau:</div>
<div><span class="row">a) 2 + 2 = 4</span> <button>Đúng</button><button>Sai</button></div>
<div><span class="row">b) 3 > 5</span> <button>Đúng</button><button>Sai</button></div>
</div></main></body></html>`;

const fixtureText = `<!doctype html><html><body><main><div class="question-content">
<div class="title">Câu 4: Tính 12 x 3 = ?</div>
<div><input type="text" placeholder="Nhập đáp án"></div>
<button class="btn-submit">TRẢ LỜI</button>
</div></main></body></html>`;

let fail = 0;
function show(name, cap) {
    const brief = {
        kind: cap.kind,
        stem: (cap.stem || '').slice(0, 60),
        options: (cap.options || []).map(o => (o.label || '?') + ': ' + o.text.slice(0, 20)),
        tfRows: cap.tfRows,
        blanks: cap.blanks
    };
    console.log('---', name, '---');
    console.log(JSON.stringify(brief, null, 1));
    return cap;
}

try {
    const w4 = mk(fixture4);
    const c4 = show('4 lựa chọn', w4.eval('window.OL.capture()'));
    if (c4.kind !== 'choice' || c4.options.length !== 4) { console.log('FAIL: 4 lựa chọn'); fail++; }

    const w6 = mk(fixture6);
    const c6 = show('6 lựa chọn', w6.eval('window.OL.capture()'));
    if (c6.options.length !== 6) { console.log('FAIL: 6 lựa chọn -> đọc được ' + c6.options.length); fail++; }

    const wTF = mk(fixtureTF);
    const cTF = show('Đúng/Sai', wTF.eval('window.OL.capture()'));
    if (cTF.kind !== 'truefalse') { console.log('WARN/FAIL: Đúng/Sai kind=' + cTF.kind); fail++; }

    const wT = mk(fixtureText);
    const cT = show('Điền đáp án', wT.eval('window.OL.capture()'));
    if (cT.kind !== 'text') { console.log('WARN/FAIL: điền đáp án kind=' + cT.kind); fail++; }
} catch (e) {
    console.log('THREW:', e && e.stack || e);
    fail++;
}
console.log(fail ? `\n${fail} FAIL` : '\nALL OK');
process.exit(fail ? 1 : 0);
