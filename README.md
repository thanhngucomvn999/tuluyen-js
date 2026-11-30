# 🚀 Onluyen Auto Tool (V13.0)
*Trợ thủ đắc lực tự động giải bài tập trên app.onluyen.vn*

![Built With Gemini AI](https://img.shields.io/badge/AI-Gemini-blue)
![License MIT](https://img.shields.io/badge/License-MIT-green)
![Tampermonkey](https://img.shields.io/badge/Userscript-Tampermonkey-orange)

Một công cụ automation chạy trên trình duyệt, được thiết kế để tự động hóa việc làm bài tập trên các nền tảng giáo dục như **onluyen.vn**. Tool có khả năng đọc đề (qua API hoặc chụp chữ trên màn hình), sử dụng AI (Gemini) để tìm đáp án, **kiểm tra chéo lại đáp án cho chắc chắn**, rồi tự động tương tác (click/nộp) và chuyển câu — hoàn toàn không cần tải lại trang.

---

## ✨ Tính năng nổi bật (Bản V13.0)

- 🧠 **Đọc đáp án thông minh (Điểm nhấn V13.0):** Hiểu được mọi định dạng AI trả về (T/F, Đ/S, D/S, nhóm Đúng/Sai). Tự động bắt đúng chữ cái đáp án ngay cả khi AI trả lời dài dòng (VD: *"Đáp án là B (không phải C)"*).
- 🖱️ **Tương tác có xác minh:** Không bấm "mù". Tool đối chiếu trạng thái `input:checked` xem web đã thực sự ăn đáp án chưa. Nếu chưa, tự động bấm lại; nếu vẫn lỗi sẽ chặn nộp bài để bảo toàn điểm.
- 🖥️ **Đọc đề siêu việt:** Hỗ trợ đọc từ 4 đến 8 lựa chọn (A-H), hỗ trợ cả câu hỏi Đúng/Sai (True/False) và điền đáp án tự luận (giữ nguyên định dạng số như `3.5` hay `0,5`).
- 👁️ **Chế độ OCR (Đọc màn hình):** Tự động trích xuất chữ trực tiếp từ giao diện web nếu không lấy được qua API.
- ⚡ **Tối ưu hiệu năng:** Tích hợp bộ nhớ đệm (Cache) giới hạn (LRU), giúp tool chạy hàng nghìn câu vẫn nhẹ bẫng, không bị treo tab.
- 🎛️ **Giao diện Dashboard tiện lợi:** Bảng điều khiển (Panel) nổi ở góc phải, hiển thị trạng thái trực quan (Đang suy nghĩ..., Đang gõ..., Đã nộp...).

---

## 🔑 Cấu hình AI
Tool sử dụng sức mạnh của **Google Gemini** để xử lý ngôn ngữ và hình ảnh.
- **Lấy API Key miễn phí:** Truy cập [Google AI Studio](https://aistudio.google.com/apikey).
- **Bảo mật:** Key được lưu an toàn trong `localStorage` của trình duyệt bạn, không gửi đi bất cứ đâu ngoài Google.

---

## 📋 Hướng dẫn cài đặt nhanh

Yêu cầu: Cần cài extension **Tampermonkey** (hoặc Violentmonkey) trên trình duyệt.

### Cách 1: Cài đặt trực tiếp qua Tampermonkey (Khuyên dùng)
1. Nhấn vào nút cài đặt bên dưới để mở file script:
   👉 **[CÀI ĐẶT ONLUYEN AUTO TOOL TẠI ĐÂY](https://raw.githubusercontent.com/thanhngucomvn999/tuluyen-js/main/loader/tool.user.js)** 👈
2. Màn hình Tampermonkey sẽ tự động hiện ra bảng cài đặt ➔ Nhấn **Cài đặt (Install)**.
3. Mở trang web `app.onluyen.vn` và bắt đầu làm bài!

*(Lưu ý: Nếu nút trên không hiện bảng cài đặt, bạn có thể vào Tampermonkey ➔ Tạo script mới ➔ Copy toàn bộ nội dung từ [link raw này](https://raw.githubusercontent.com/thanhngucomvn999/tuluyen-js/main/loader/tool.user.js) dán vào và nhấn `Ctrl + S`).*

### Cách 2: Sniper Fetch (Chạy trực tiếp qua Console - Siêu tốc)
Dành cho ai muốn chạy thử nhanh mà không cần cài đặt gì.
1. Mở trang làm bài trên **onluyen.vn**.
2. Nhấn `F12` (hoặc chuột phải chọn **Inspect**) ➔ Chuyển sang tab **Console**.
3. Copy và dán đoạn mã sau vào Console, rồi nhấn `Enter`:

```javascript
fetch('https://raw.githubusercontent.com/thanhngucomvn999/tuluyen-js/main/loader/load-from-console.js').then(r => r.text()).then(eval);
Lưu ý: Giao diện Panel của tool sẽ tự động xuất hiện sau khoảng 2 giây.

🎮 Bảng lệnh điều khiển (Console Commands)
Bạn có thể nhập trực tiếp các lệnh này vào tab Console (F12) để điều khiển tool:

Lệnh	Chức năng
OL.apply(kind, answer)	Ép tool tự bấm/nộp 1 đáp án cụ thể lên web (không cần gọi AI) để test.
OL.selected()	Kiểm tra xem trên web hiện tại đang được chọn đáp án số mấy.
OL.tf()	Kiểm tra xem trên web đang hiển thị mấy hàng nút Đúng/Sai.
🛠️ Kiến trúc hệ thống
Dự án được xây dựng theo kiến trúc Module hóa (được build tự động qua tools/build.js):

Scraper / OCR: Trích xuất đề bài, hình ảnh, và nhận diện các khối câu hỏi.

APIClient: Gọi API Gemini, xử lý lỗi mạng và quản lý context.

Answer Parser: "Trái tim" của bản V13.0, chuyên bóc tách và làm sạch đáp án AI trả về.

UIController: Tương tác DOM, giả lập click, gõ phím và xác minh trạng thái nút.

⚠️ Tuyên bố từ chối trách nhiệm
Mục đích học tập: Công cụ này được phát triển nhằm mục đích nghiên cứu automation và tích hợp AI.

Trách nhiệm: Việc sử dụng tool tự động có thể vi phạm điều khoản của trang web. Vui lòng sử dụng một cách có trách nhiệm. AI có thể đưa ra đáp án sai, hãy luôn kiểm tra lại kết quả.

Bản quyền: Phát hành dưới giấy phép MIT License.

Phát triển với ❤️ dành cho cộng đồng. Chúc bạn làm bài vui vẻ!