// Test loader GitHub offline: GM_xmlhttpRequest được stub để đọc file thật trong repo
'use strict';
const fs = require('fs');
const path = require('path');
let JSDOM;
try {
    ({ JSDOM } = require('jsdom'));
} catch (e) {
    console.error('Test này cần jsdom:  npm i jsdom');
    process.exit(2);
}

const ROOT = path.resolve(__dirname, '..');
const loaderPath = path.join(ROOT, 'loader', 'onluyen-loader.user.js');
let loader = fs.readFileSync(loaderPath, 'utf8');
// điền user/repo giả để loader chạy được
loader = loader.replace("const GITHUB_USER = 'YOUR_GITHUB_USER';", "const GITHUB_USER = 'tester';")
               .replace("const REPO = 'onluyen-tool';", "const REPO = 'onluyen-tool';");

const dom = new JSDOM('<!doctype html><html><body><main><div class="question-content">Câu thử</div></main></body></html>', {
    url: 'https://app.onluyen.vn/practices/step/toan/1/2',
    runScripts: 'outside-only',
    pretendToBeVisual: true
});
const w = dom.window;
w.GM_setClipboard = () => { };
w.GM_getValue = (k, d) => d;
w.GM_setValue = () => { };
w.ResizeObserver = class { observe() { } unobserve() { } disconnect() { } };

const served = [];
w.GM_xmlhttpRequest = function (opts) {
    const clean = String(opts.url).split('?')[0];
    served.push(clean);
    // https://raw.githubusercontent.com/tester/onluyen-tool/main/src/xxx.js
    const m = clean.match(/\/tester\/onluyen-tool\/[^/]+\/(.+)$/);
    const rel = m ? m[1] : null;
    const file = rel ? path.join(ROOT, rel) : null;
    setTimeout(() => {
        if (file && fs.existsSync(file)) {
            opts.onload({ status: 200, responseText: fs.readFileSync(file, 'utf8') });
        } else {
            opts.onload({ status: 404, responseText: '' });
        }
    }, 1);
    return { abort() { } };
};

w.eval(loader);

setTimeout(() => {
    const ol = w.OL || null;
    const badge = w.document.getElementById('onluyen-loader-badge');
    const out = {
        served_count: served.length,
        first_served: served.slice(0, 3),
        has_OL: !!ol,
        version: ol && ol.version,
        has_panel: !!w.document.getElementById('zaka-panel'),
        badge: badge ? badge.textContent : null
    };
    console.log(JSON.stringify(out, null, 1));
    const ok = !!ol && ol.version === '13.0' && out.has_panel && served.length >= 27;
    console.log(ok ? 'LOADER OK' : 'LOADER FAIL');
    process.exit(ok ? 0 : 1);
}, 1500);
