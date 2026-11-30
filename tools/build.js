#!/usr/bin/env node
/**
 * build.js — nối các module trong src/ thành 1 userscript hoàn chỉnh.
 *
 *   node tools/build.js            # build ra dist/
 *   node tools/build.js --check    # chỉ kiểm tra (không ghi file), exit 1 nếu lệch
 *
 * Quy ước: các file trong src/ là các PHẦN của CÙNG một closure `(function(){...})();`
 * -> phải đọc và nối ĐÚNG THỨ TỰ trong src/manifest.json. Không bọc thêm IIFE, không đổi thứ tự.
 */
'use strict';
const fs = require('fs');
const path = require('path');
const { execFileSync } = require('child_process');

const ROOT = path.resolve(__dirname, '..');
const SRC = path.join(ROOT, 'src');
const manifestPath = path.join(SRC, 'manifest.json');
const manifest = JSON.parse(fs.readFileSync(manifestPath, 'utf8'));

const START = '// ==== MODULE HEADER ====';
const END = '// ==== END MODULE HEADER ====';

function stripHeader(text) {
    const a = text.indexOf(START);
    const b = text.indexOf(END);
    if (a === 0 && b > 0) {
        return text.slice(b + END.length).replace(/^\r?\n/, '');
    }
    return text;
}

function build() {
    const parts = [];
    const missing = [];
    (manifest.modules || []).forEach(m => {
        const file = path.join(SRC, m.file);
        if (!fs.existsSync(file)) { missing.push(m.file); return; }
        const raw = fs.readFileSync(file, 'utf8');
        parts.push(stripHeader(raw));
    });
    if (missing.length) {
        console.error('Thiếu file module: ' + missing.join(', '));
        process.exit(1);
    }
    const out = parts.join('');
    return out;
}

const code = build();
const entry = path.join(ROOT, manifest.entry || 'dist/onluyen_auto_tool_v13.0.user.js');

if (process.argv.includes('--check')) {
    const cur = fs.existsSync(entry) ? fs.readFileSync(entry, 'utf8') : '';
    if (cur !== code) {
        console.error('dist/ KHÔNG khớp src/ — chạy: node tools/build.js');
        process.exit(1);
    }
    console.log('OK: dist khớp src (' + code.split('\n').length + ' dòng, ' + Math.round(code.length / 1024) + ' KB)');
    process.exit(0);
}

fs.mkdirSync(path.dirname(entry), { recursive: true });
fs.writeFileSync(entry, code, 'utf8');

// kiểm tra cú pháp bằng chính Node (nếu có)
try {
    execFileSync(process.execPath, ['--check', entry], { stdio: 'pipe' });
    console.log('Cú pháp: OK');
} catch (e) {
    console.error('LỖI CÚ PHÁP trong bản build:\n' + (e.stderr ? e.stderr.toString() : e.message));
    process.exit(1);
}

const kb = Math.round(fs.statSync(entry).size / 1024);
console.log('Đã build: ' + path.relative(ROOT, entry) + '  (' + kb + ' KB, ' + code.split('\n').length + ' dòng, ' + manifest.modules.length + ' module)');
