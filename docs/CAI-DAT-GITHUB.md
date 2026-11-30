# Hướng dẫn up lên GitHub & cài loader (từng bước)

Mục tiêu: đưa thư mục `onluyen-github/` lên GitHub, rồi cài **1 userscript nhỏ** để máy tự tải tool
từ GitHub về chạy. Sửa code trên GitHub → lần sau mở trang là có bản mới.

Thời gian: ~10 phút. Không cần biết git.

---

## Bước 0 — Chuẩn bị

- 1 tài khoản GitHub (miễn phí): https://github.com/signup
- Tampermonkey đã cài trong Chrome/Edge/Cốc Cốc/Firefox
- Thư mục `onluyen-github/` (giải nén từ file zip mình gửi)

---

## Bước 1 — Tạo repo

1. Vào https://github.com → góc phải trên: **+** → **New repository**.
2. Điền:
   - **Repository name**: `onluyen-tool` (đúng tên này cho dễ, hoặc tên khác cũng được — nhớ lúc sửa loader)
   - **Public** (bắt buộc public nếu muốn loader tải không cần token)
   - **KHÔNG** tick "Add a README file" (mình đã có README trong thư mục)
3. Bấm **Create repository**.

---

## Bước 2 — Up thư mục lên

### Cách 1: kéo thả trên web (nhanh nhất)

1. Ở trang repo vừa tạo, bấm **uploading an existing file** (hoặc **Add file → Upload files**).
2. Mở thư mục `onluyen-github/` trên máy, **bôi đen toàn bộ** (README.md, src, dist, loader, tools, tests, docs)
   rồi **kéo thả** vào khung upload.
   - Nếu web không nhận thư mục: kéo từng thư mục một (`src` trước, rồi `dist`, `loader`, ...).
3. Ô commit message: `v13.0` → bấm **Commit changes**.

> Kiểm tra: trang repo phải thấy `README.md`, thư mục `src/` với 27 file `.js` + `manifest.json`.

### Cách 2: GitHub Desktop (nếu kéo thả lỗi)

1. Cài https://desktop.github.com → đăng nhập.
2. **File → Add local repository** → chọn thư mục `onluyen-github`.
3. Bấm **Publish repository**, bỏ tick "Keep this code private".

---

## Bước 3 — Kiểm tra link "raw"

Mở link này trên trình duyệt (thay tên bạn vào):

```
https://raw.githubusercontent.com/TEN_GITHUB/onluyen-tool/main/src/manifest.json
```

- Thấy nội dung JSON (`{"name": "onluyen-auto-tool", ...}`) → OK.
- **404** → xem mục Lỗi thường gặp bên dưới (thường là sai branch: `main` vs `master`).

---

## Bước 4 — Cài loader

1. Mở file `loader/onluyen-loader.user.js` (trong zip) bằng Notepad / VS Code.
2. Sửa **3 dòng** ở đầu:

```js
const GITHUB_USER = 'ten-tai-khoan-github';  // đúng username GitHub của bạn
const REPO = 'onluyen-tool';                 // đúng tên repo
const BRANCH = 'main';                       // 'main' hoặc 'master' (xem ở trang repo)
```

3. Tampermonkey (icon góc phải trình duyệt) → **Tạo script mới** → xoá nội dung mẫu → **dán toàn bộ file** → **Ctrl+S**.
4. Mở `https://app.onluyen.vn/practices/...` (vào 1 câu hỏi cụ thể).
5. Góc phải dưới hiện badge:
   - `⏳ Onluyen tool: tải 27 module...` → `✅ Onluyen tool v13.0.0 đã chạy` = thành công
   - `❌ Không tải được tool: ...` = xem mục lỗi bên dưới.

> Lần đầu chạy sẽ hỏi quyền `GM_xmlhttpRequest` cho `raw.githubusercontent.com` → bấm **Always allow**.

---

## Bước 5 — Dùng

1. Panel nằm góc phải: 6 tab. Vào **⚙️ Cài đặt**, dán **Gemini API key**
   (lấy free ở https://aistudio.google.com/apikey).
2. Tab **🧰** → **🩺 Kiểm tra hệ thống** → xem có mục nào đỏ không.
3. Tab **▶️ Chạy** → **Import câu** (hoặc bật **Tự động**).

---

## Bước 6 — Sửa code & cập nhật

Sửa trực tiếp trên GitHub:

1. Mở file cần sửa, ví dụ `src/13-answer-parser.js` → bấm **bút chì** (Edit).
2. Sửa → **Commit changes**.

Sửa trên máy rồi up:

1. Sửa file trong `src/`.
2. Build lại bản dist (khuyến nghị, để ai cài trực tiếp cũng có bản mới):

```bash
node tools/build.js
```

3. Up lại file đã sửa + `dist/onluyen_auto_tool_v13.0.user.js` lên GitHub.

**Lưu ý quan trọng**: loader lấy module trong `src/` và **nối theo thứ tự `manifest.json`**.
Nếu bạn thêm file mới, phải thêm vào `manifest.json` đúng vị trí; nếu không nó sẽ không được nạp.

Mở lại trang onluyen (F5) sau ~1 phút là bản mới có hiệu lực (loader có cache 6 giờ; muốn ăn ngay
thì xoá cache: Console → `localStorage.removeItem('onluyen_loader_cache_v2')` → F5).

---

## Bước 7 — (Tuỳ chọn) dùng bản `@require`

Nếu mạng hay chặn `raw.githubusercontent.com`, dùng `loader/onluyen-require.user.js`:
sửa dòng `@require` thành

```
https://raw.githubusercontent.com/TEN_GITHUB/onluyen-tool/main/dist/onluyen_auto_tool_v13.0.user.js?v=13.0.0
```

Mỗi lần cập nhật thì tăng `?v=13.0.1`, `?v=13.0.2`... rồi Save lại script.

---

## Lỗi thường gặp

| Badge / hiện tượng | Nguyên nhân | Cách sửa |
|---|---|---|
| `❌ ... HTTP 404` | sai username/repo, sai branch, hoặc chưa up `src/` | mở link raw ở Bước 3 để kiểm tra; branch thường là `main`, repo cũ là `master` |
| `❌ ... lỗi mạng` | mạng chặn raw.githubusercontent | thử `cdn.jsdelivr.net` (loader tự thử), hoặc dùng Cách C, hoặc bật VPN |
| `❌ ... manifest.json không hợp lệ` | file bị up thành `.txt`, hoặc JSON lỗi | sửa trên GitHub: đảm bảo tên đúng `manifest.json`, nội dung không bị cắt |
| `❌ Tool lỗi khi khởi động: Refused to evaluate...` | CSP của trang chặn `new Function` | dùng **Cách A** (cài `dist/*.user.js`) hoặc **Cách C** (`@require`) |
| Badge vàng `GitHub lỗi → dùng bản lưu` | mạng lỗi nhưng đã có cache | vẫn chạy bản cũ, không sao |
| Panel không hiện | chưa vào đúng URL `.../practices/step/...` | vào 1 câu hỏi cụ thể rồi F5 |
| Repo private | loader không đọc được | đổi sang Public (Settings → Danger zone → Change visibility) |

---

## Bảo mật

- **API key Gemini không nằm trong repo** — nó lưu trong `localStorage` của trình duyệt bạn.
  Repo public cũng không lộ key.
- Đừng dán key/token vào file rồi commit. Nếu lỡ commit: xoá file đó, đổi key mới.
- Repo public = ai cũng xem được code. Không có gì bí mật trong đó, nhưng nếu muốn kín thì để private
  và dùng **Cách A** (tải file về cài trực tiếp) thay vì loader.
