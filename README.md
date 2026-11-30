# Onluyen Auto Tool — V13.0 (bản tách module + loader GitHub)

Userscript hỗ trợ làm bài trên **app.onluyen.vn**: đọc đề (qua API hoặc đọc chữ ngay trên màn hình),
hỏi AI (Gemini) để lấy đáp án, **đọc lại đáp án cho chắc** rồi bấm/nộp đúng đáp án đó, sau đó chuyển câu —
không reload trang.

Bản **13.0** = bản 12.1 đã được **tách thành 27 module** trong `src/`, có `tools/build.js` để gộp lại thành
1 file `.user.js`, kèm **2 bản loader** để chạy trực tiếp từ GitHub.

---

## 1. Có gì mới ở 13.0

**Sửa lỗi đọc đáp án (quan trọng nhất)**

| Trước | Sau |
|---|---|
| AI trả `T/F/T/F` → tool không hiểu, phải hỏi lại AI | nhận cả dãy `D/S`, `Đ/S`, `T/F` và từng dòng `T`, `F` |
| AI trả kiểu nhóm `Đúng: a, c` / `Sai: b, d` → tool bỏ | nhận đúng nhóm, ghép về đúng 4 ý |
| `Đáp án là B (không phải C)` → tool lấy chữ cuối ⇒ ra **C** | ưu tiên chữ **ngay sau từ khoá** "đáp án là / chọn / kết quả" ⇒ ra **B** |
| Đề 5–8 lựa chọn (E, F, G, H) → chế độ đọc màn hình chỉ nhận A–D | nhận tới **A–H** |
| Bấm lựa chọn: chỉ kiểm tra "trạng thái có đổi không" | **đối chiếu đúng lựa chọn** (`input:checked` khớp đáp án); lệch ⇒ bấm lại, vẫn lệch ⇒ **không nộp** |
| Đúng/Sai: bấm rồi thôi, không biết web có ăn | bấm **có xác minh từng hàng**, hàng chưa ăn thì bấm lại, báo `xác nhận 3/4` trong log |
| Cache câu/đáp án phình mãi (chạy vài trăm câu là nặng tab) | cache **có giới hạn** (LRU thô), chạy nghìn câu vẫn nhẹ |
| Đáp án tự luận còn dính `**`, nháy, dấu chấm cuối | `sanitizeTextAnswer()` làm sạch trước khi điền, **giữ** `3.5` / `0,5` |

**Thêm mới**

- `OL.apply(kind, answer)` — bấm thử 1 đáp án lên web (không gọi AI), để kiểm tra tay.
- `OL.selected()` — web đang chọn lựa chọn số mấy.
- `OL.tf()` — đang thấy mấy hàng nút Đúng/Sai.
- Tab 🧰 có thêm 3 mẫu tự kiểm tra bộ đọc đáp án (14/14 mẫu).
- Toàn bộ code tách module + build + loader (bên dưới).

---

## 2. Cấu trúc repo

```
onluyen-github/
├── src/                     ← CODE NGUỒN (sửa ở đây)
│   ├── manifest.json        ← thứ tự nối module (đừng đổi bừa)
│   ├── 00-prelude.js
│   ├── 01-config-models.js
│   ├── ... (27 file)
│   └── 99-footer.js
├── dist/
│   └── onluyen_auto_tool_v13.0.user.js   ← bản build, cài trực tiếp vào Tampermonkey
├── loader/
│   ├── onluyen-loader.user.js    ← loader tải module từ GitHub lúc chạy (tự cập nhật)
│   ├── onluyen-require.user.js   ← loader dùng @require (ổn định nhất, không eval)
│   ├── load-from-console.js      ← dán vào Console (F12) để nạp tool, không cần cài gì
│   └── config.example.json       ← mẫu cấu hình user/repo/branch
├── tools/
│   └── build.js             ← nối src/ → dist/  (node tools/build.js)
├── tests/
│   ├── parse-test.js        ← test bộ đọc đáp án (không cần cài gì)
│   ├── smoke-test.js        ← chạy thử tool trong jsdom
│   ├── capture-test.js      ← test đọc đề/lựa chọn trên DOM giả
│   └── loader-test.js       ← test loader: tải manifest + nối 27 module (giả lập GitHub)
├── docs/
│   └── CAI-DAT-GITHUB.md    ← hướng dẫn up GitHub + cài loader từng bước
└── README.md
```

### Bảng module

Các file trong `src/` **không phải ES module**. Chúng là **các phần của CÙNG MỘT closure**
(`(function(){ 'use strict'; ... })();`) — giống như cắt một file dài thành nhiều khúc,
nên **thứ tự nối là bắt buộc**. `manifest.json` giữ thứ tự đó, `build.js` nối lại y nguyên.

| # | File | Nội dung | Dòng |
|---|---|---|---|
| 01 | `src/00-prelude.js` | Đầu file | 18 |
| 02 | `src/01-config-models.js` | Danh sách model | 197 |
| 03 | `src/02-state.js` | Trạng thái dùng chung | 58 |
| 04 | `src/03-log.js` | Log & render log | 164 |
| 05 | `src/04-ui-panel.js` | Giao diện panel | 599 |
| 06 | `src/05-dom-refs.js` | Tham chiếu DOM | 58 |
| 07 | `src/06-modes-timing.js` | Chế độ & thời gian | 153 |
| 08 | `src/07-utils.js` | Tiện ích | 132 |
| 09 | `src/08-buttons.js` | Nút & tương tác DOM | 573 |
| 10 | `src/09-api-question.js` | API lấy câu hỏi | 64 |
| 11 | `src/10-submit-answer.js` | Nộp đáp án (API) + bấm có kiểm tra | 733 |
| 12 | `src/11-ai-gemini.js` | Gọi Gemini | 341 |
| 13 | `src/12-question-model.js` | Phân loại câu hỏi | 199 |
| 14 | `src/13-answer-parser.js` | **Bộ đọc đáp án** (quan trọng) | 358 |
| 15 | `src/14-answer-ui.js` | Hiện đáp án lên panel | 35 |
| 16 | `src/15-advance.js` | Chuyển câu | 221 |
| 17 | `src/16-ocr-mode.js` | Chế độ đọc màn hình (OCR) | 639 |
| 18 | `src/17-diagnostics.js` | Tự kiểm tra hệ thống | 218 |
| 19 | `src/18-pipeline.js` | Pipeline 1 câu | 237 |
| 20 | `src/19-watchdog.js` | Watchdog tự chạy | 77 |
| 21 | `src/20-url-watch.js` | Theo dõi URL (SPA) | 48 |
| 22 | `src/21-events.js` | Sự kiện nút trên panel | 359 |
| 23 | `src/22-tabs.js` | Tab UI | 46 |
| 24 | `src/23-model-ui.js` | Tab model | 178 |
| 25 | `src/24-tab-switch.js` | Render lười theo tab | 59 |
| 26 | `src/25-import.js` | Tab import đề | 460 |
| 27 | `src/99-footer.js` | Kết thúc closure | 1 |

Muốn biết 1 module định nghĩa gì: mở file, đọc khối `// ==== MODULE HEADER ====` ở đầu
(có ghi "nội dung" + "dùng bởi").

---

## 3. Ba cách chạy

### Cách A — Cài trực tiếp (khuyến nghị, ổn định nhất)

1. Tampermonkey → **Tạo script mới** → dán toàn bộ `dist/onluyen_auto_tool_v13.0.user.js` → Save.
2. Mở `https://app.onluyen.vn/practices/...` → panel hiện góc phải.
3. Tab ⚙️ dán **Gemini API key** (lấy ở https://aistudio.google.com/apikey — miễn phí).

> Không cần GitHub, không cần build. Bản này **không tự cập nhật** — muốn bản mới thì cài lại file.

### Cách B — Loader tải module từ GitHub (tự cập nhật)

1. Up repo này lên GitHub (xem `docs/CAI-DAT-GITHUB.md`).
2. Mở `loader/onluyen-loader.user.js`, sửa 3 dòng đầu:

```js
const GITHUB_USER = 'ten-tai-khoan-github';
const REPO = 'onluyen-tool';
const BRANCH = 'main';
```

3. Dán cả file vào Tampermonkey → Save.
4. Mở trang luyện tập. Badge góc phải báo `⏳ đang tải 27 module...` → `✅ đã chạy`.

Sau này sửa file trong `src/` trên GitHub là **máy tự ăn bản mới** khi mở trang (cache 6 giờ,
mất mạng thì dùng bản lưu gần nhất).

### Cách C — `@require` (nhẹ, không eval)

Dùng `loader/onluyen-require.user.js`, sửa dòng `@require` thành repo của bạn. Tampermonkey tự tải
`dist/...user.js` về và chạy trước. Muốn cập nhật thì tăng `?v=13.0.0` → `13.0.1`.

### Cách D — Dán vào Console (thử nhanh, không cài gì)

Mở trang luyện tập → F12 → Console → dán `loader/load-from-console.js` (sửa 3 dòng user/repo/branch)
→ Enter. Panel hiện ra sau ~2 giây.

Hạn chế: F5 là mất, và gọi Gemini bằng `fetch` của trang có thể bị CORS → muốn chạy đầy đủ thì dùng A/B/C.

| | Cách A | Cách B | Cách C |
|---|---|---|---|
| Tự cập nhật | không | **có** | phải tăng `?v=` |
| Bị chặn CSP | không | hiếm (báo lỗi rõ) | không |
| Số request | 0 | 28 file | 1 file |
| Khuyến nghị | dùng hằng ngày | dev/sửa nhiều | mạng yếu |

---

## 4. Sửa code & build

```bash
# sửa file trong src/ ...
node tools/build.js          # nối src/ -> dist/ + kiểm tra cú pháp
node tools/build.js --check  # chỉ kiểm tra dist có khớp src không (dùng trong CI)
```

Quy tắc khi sửa:

1. **Không đổi thứ tự** trong `manifest.json` (trừ khi bạn hiểu rõ phụ thuộc).
2. **Không bọc thêm** `(function(){...})()` cho từng file — cả bộ đã nằm trong 1 closure.
3. Biến khai báo ở module trước dùng được ở module sau (cùng scope), nhưng **không** dùng trước khi khai báo.
4. File mới: thêm vào `manifest.json` đúng vị trí, rồi build.
5. `00-prelude.js` chứa khối `==UserScript==` — sửa `@version` ở đây khi phát hành bản mới.

---

## 5. Test

```bash
node tests/parse-test.js      # 47 mẫu bộ đọc đáp án (không cần cài gì)
npm i jsdom                   # tuỳ chọn, cho 2 test dưới
node tests/smoke-test.js      # chạy tool trong jsdom: panel dựng được, OL.* có mặt, self-test 14/14
node tests/capture-test.js    # đọc đề: 4 lựa chọn / 6 lựa chọn (A-F) / Đúng-Sai / điền đáp án
node tests/loader-test.js     # giả lập GitHub: loader tải manifest + 27 module rồi chạy
```

Kết quả mong đợi: `47 pass / 0 fail`, `ALL OK`.

Lưu ý: test chạy trong DOM giả nên **không** kiểm tra được hành vi thật của web onluyen
(nút bị khoá, toast, chuyển câu...). Trên trang thật, bấm **🩺 Kiểm tra hệ thống** trong tab 🧰.

---

## 6. An toàn & riêng tư

- **Gemini API key** lưu trong `localStorage` của chính trang onluyen (không nằm trong code, không gửi đi đâu
  ngoài `generativelanguage.googleapis.com`).
- Repo để **public** cũng không lộ key. Nhưng nếu bạn dán key vào file rồi commit → **lộ thật**, đừng làm vậy.
- Token đăng nhập onluyen chỉ đọc từ storage của trang để gọi API, không gửi ra ngoài.

## 7. Gặp lỗi?

| Hiện tượng | Xử lý |
|---|---|
| `❌ Không tải được tool` | sai `GITHUB_USER`/`REPO`/`BRANCH`, hoặc repo private, hoặc chưa up `src/` |
| `Refused to evaluate` / CSP | dùng Cách A hoặc Cách C |
| Panel không hiện | kiểm tra URL đúng dạng `app.onluyen.vn/practices/step/...`; F5 |
| Đọc đáp án sai | tab 🧰 → "Bộ đọc đáp án (tự kiểm tra)"; log tab 📜 xem `AI` trả gì |
| Nộp mà web không sang câu | xem `KẾT LUẬN` trong log; tool đã chặn nộp trùng |

---

MIT License. Dùng cho mục đích học tập/cá nhân.
