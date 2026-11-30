// Harness: tách nguyên văn bộ đọc đáp án từ userscript rồi test (không copy tay -> không lệch bản)
'use strict';
const fs = require('fs');
const path = require('path');

const SRC = process.argv[2] || path.join(__dirname, '..', 'dist', 'onluyen_auto_tool_v13.0.user.js');
const raw = fs.readFileSync(SRC, 'utf8');
const lines = raw.split('\n');

function slice(fromMark, toMark) {
    const a = lines.findIndex(l => l.includes(fromMark));
    const b = lines.findIndex((l, i) => i > a && l.includes(toMark));
    if (a < 0 || b < 0) throw new Error('Không tìm thấy mốc: ' + fromMark + ' / ' + toMark);
    return lines.slice(a, b).join('\n');
}

const block = slice('function oneLine(s)', '// 8. GIAO DIỆN NHẬP ĐÁP ÁN');
const helpers = `
    let TFN = 0;
    function tfRowCount() { return TFN; }
    function deaccentUpper(s) {
        return String(s || '').replace(/đ/g,'d').replace(/Đ/g,'D')
            .normalize('NFD').replace(/[\\u0300-\\u036f]/g,'').toUpperCase();
    }
    function getOptions() { return []; }
    function optionContent(o) { return String((o && (o.content !== undefined ? o.content : o.text)) || '').replace(/<[^>]*>/g, ''); }
`;
const code = helpers + '\n' + block + '\nmodule.exports = { oneLine, answerLines, answerLikeLines, normLoose, normTight, idOfOptionAt, matchOptionIndexByText, pickChoiceLetterIndex, pickTextAnswer, parseTfSequence, stripAnswerPrefix, deaccentUpper, looksLikeTF, parseAiAnswer, resolveAnswer, sanitizeTextAnswer, setTF: (n) => { TFN = n; } };';

const m = { exports: {} };
new Function('module', 'exports', code)(m, m.exports);
const P = m.exports;

let pass = 0, fail = 0;
const fails = [];
function eq(name, got, want) {
    const ok = JSON.stringify(got) === JSON.stringify(want);
    if (ok) pass++; else { fail++; fails.push(`FAIL ${name}: got ${JSON.stringify(got)} want ${JSON.stringify(want)}`); }
}

const optTexts = ['Hà Nội', 'Hải Phòng', 'Đà Nẵng', 'Cần Thơ'];
const opts = optTexts.map((t, i) => ({ idOption: i + 1, content: t }));

// ===== 1. chữ cái =====
eq('Đáp án: C', P.pickChoiceLetterIndex('Đáp án: C', 4), 2);
eq('Dáp án: B', P.pickChoiceLetterIndex('Dáp án: B', 4), 1);
eq('B. Hải Phòng', P.pickChoiceLetterIndex('B. Hải Phòng', 4), 1);
eq('chỉ A', P.pickChoiceLetterIndex('A', 4), 0);
eq('(C)', P.pickChoiceLetterIndex('(C)', 4), 2);
eq('dãy -> lấy cuối', P.pickChoiceLetterIndex('A sai, B sai, C đúng', 4), 2);
eq('không có -> -1', P.pickChoiceLetterIndex('Không xác định được', 4), -1);
eq('số 3 -> index 2', P.pickChoiceLetterIndex('3', 4), 2);
eq('số 9 quá số lựa chọn -> -1', P.pickChoiceLetterIndex('9', 4), -1);
eq('chữ ngoài A-D -> -1', P.pickChoiceLetterIndex('Đáp án: Z', 4), -1);
eq('"Đáp án: Đ" không phải chữ cái', P.pickChoiceLetterIndex('Đáp án: Đúng', 4), -1);
eq('8 lựa chọn H', P.pickChoiceLetterIndex('Đáp án: H', 8), 7);
eq('"Đáp án là B (không phải C)" -> B', P.pickChoiceLetterIndex('Đáp án là B (không phải C)', 4), 1);
eq('"Kết quả là D, không phải A" -> D', P.pickChoiceLetterIndex('Kết quả là D, không phải A', 4), 3);
eq('"chọn C vì A sai" -> C', P.pickChoiceLetterIndex('chọn C vì A sai', 4), 2);

// ===== 2. khớp nguyên văn =====
eq('Đà Nẵng', P.matchOptionIndexByText('Đà Nẵng', optTexts), 2);
eq('B. Hải Phòng', P.matchOptionIndexByText('B. Hải Phòng', optTexts), 1);
eq('không khớp', P.matchOptionIndexByText('Không có đáp án đúng', optTexts), -1);
eq('trùng chữ -> bỏ (-1)', P.matchOptionIndexByText('Hà Nội', ['Hà Nội', 'Hà Nội', 'Huế', 'Đà Nẵng']), -1);
eq('số 13 trong options số', P.matchOptionIndexByText('13', ['12', '13', '14', '15']), 1);

// ===== 3. Đúng/Sai =====
P.setTF(0);
eq('mỗi dòng 1 ý', P.parseTfSequence('a. Đúng\nb. Sai\nc. Đúng', 3), { values: ['true', 'false', 'true'], partial: false });
eq('DSDS', P.parseTfSequence('DSDS', 4), { values: ['true', 'false', 'true', 'false'], partial: false });
eq('Đ,S,Đ,S', P.parseTfSequence('Đ, S, Đ, S', 4), { values: ['true', 'false', 'true', 'false'], partial: false });
eq('true/false từng dòng', P.parseTfSequence('true\nfalse\ntrue', 3), { values: ['true', 'false', 'true'], partial: false });
eq('thiếu ý -> partial', P.parseTfSequence('Đúng\nSai', 4), { values: ['true', 'false'], partial: true });
eq('"thì"/"for" không bị đọc nhầm', P.parseTfSequence('Mệnh đề này thì đúng, mệnh đề kia thì sai', 2), { values: ['true', 'false'], partial: false });
eq('T/F/T/F (chưa hỗ trợ?)', P.parseTfSequence('T\nF\nT\nF', 4).values, ['true', 'false', 'true', 'false']);
eq('Đúng/Sai 1 dòng có số', P.parseTfSequence('1. Đúng 2. Sai 3. Đúng 4. Sai', 4), { values: ['true', 'false', 'true', 'false'], partial: false });
eq('True/False viết hoa', P.parseTfSequence('True\nFalse\nTrue', 3), { values: ['true', 'false', 'true'], partial: false });
eq('nhóm Đúng: a,c / Sai: b,d', P.parseTfSequence('Đúng: a, c\nSai: b, d', 4), { values: ['true', 'false', 'true', 'false'], partial: false });
eq('nhóm thiếu -> partial', P.parseTfSequence('Đúng: a\nSai: b', 4).partial, true);
eq('"Đúng: ý A và C không liên quan" không bị nhận là nhóm', P.parseTfSequence('Đúng: ý A và C không liên quan', 4).partial, true);
eq('T/F từng dòng', P.parseTfSequence('T\nF\nT', 3), { values: ['true', 'false', 'true'], partial: false });
eq('t/f thường từng dòng', P.parseTfSequence('t\nf', 2), { values: ['true', 'false'], partial: false });
eq('ĐÚNG/SAI hoa', P.parseTfSequence('ĐÚNG\nSAI', 2), { values: ['true', 'false'], partial: false });

// ===== 4. tự luận =====
eq('pickTextAnswer "Đáp án: 42"', P.pickTextAnswer('Giải thích blah\nĐáp án: 42'), '42');
eq('pickTextAnswer dòng cuối', P.pickTextAnswer('2 + 3 = 5'), '2 + 3 = 5');
eq('sanitize: bỏ dấu chấm cuối', P.sanitizeTextAnswer('Đáp án: 42.'), '42');
eq('sanitize: giữ số thực', P.sanitizeTextAnswer('3.5'), '3.5');
eq('sanitize: giữ phẩy thập phân', P.sanitizeTextAnswer('0,5'), '0,5');
eq('sanitize: bỏ nháy + markdown', P.sanitizeTextAnswer('**"Hà Nội"**'), 'Hà Nội');

// ===== 5. parseAiAnswer trắc nghiệm =====
P.setTF(0);
eq('choice: "Đáp án: C"', P.parseAiAnswer('Đáp án: C', 'choice', opts), 3);
eq('choice: nguyên văn', P.parseAiAnswer('Đà Nẵng', 'choice', opts), 3);
eq('choice: "C. Đà Nẵng"', P.parseAiAnswer('C. Đà Nẵng', 'choice', opts), 3);

// ===== 6. looksLikeTF =====
eq('looksLikeTF DSDS', P.looksLikeTF('DSDS', 4), true);
eq('looksLikeTF chữ thường', P.looksLikeTF('đ s đ s', 4), true);
eq('looksLikeTF không phải', P.looksLikeTF('Đáp án: C', 4), false);

console.log(fails.join('\n'));
console.log(`\nKET QUA: ${pass} pass / ${fail} fail`);
process.exit(fail ? 1 : 0);
