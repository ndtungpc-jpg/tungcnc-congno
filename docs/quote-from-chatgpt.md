# ChatGPT → Báo Giá Nhanh

Bản chính: https://baogia-tungcnc.pages.dev/ (không thêm /bao-gia/). Dùng đúng URL đã kiểm nếu đang thử Preview. Chỉ chuyển các thông số anh đã chốt; không tự đặt giá. Bản nhận được là nháp, không tự gửi Công Nợ.

```json
{"v":2,"b":"Tên bộ","i":[{"n":"Tấm thử","t":"m2","core":"MDF","finish":"Melamine","price":100000,"s":[{"w":300,"h":500,"q":1}]},{"n":"Diềm thử","t":"meter","price":"","s":[{"w":900,"q":2,"desc":"Rộng 100 mm"}]},{"n":"Bộ chỉ thử","t":"set","price":0,"s":[{"q":1}]}]}
```

- `t`: `m2`, `meter`, `frame`, `piece`, `set`; `w` và `h` tính bằng mm, `q` là số lượng nguyên. Với `meter` dùng `w` làm chiều dài và `desc` cho quy cách phụ; `piece` và `set` không bắt buộc có kích thước.
- `price` là số nguyên đồng; `""` nếu chưa chốt, `0` chỉ khi giá thật bằng 0. `core` và `finish` để trống nếu chưa chốt.
- Dùng `TGSketchQuote.encode(payload)` để kiểm và tạo `#phac-thao=…`. Đây là JSON UTF-8 mã hóa base64url không padding, không phải mã hoá bảo mật. Chỉ gửi link có giá trong chat riêng; không đưa thông tin khách và dữ liệu sổ công nợ vào payload.
- Nếu thiếu công cụ tạo link hoặc trình mở làm mất phần sau dấu #, gửi JSON để người dùng dán trong **Nhận báo giá từ ChatGPT → Đọc báo giá**. Không gửi nút trống hoặc đoán slug Preview.
- App hỏi trước khi thay bản đang nhập. Các báo giá đã lưu, form in và Mẫu đồng bộ Công Nợ giữ nguyên.
