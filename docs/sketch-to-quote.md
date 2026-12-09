# Phác Thảo Nhanh → Báo Giá Nhanh

Chỉ chuyển một bản nháp, không gửi Công Nợ, không gán giá/vật liệu, không ghi đè báo giá đã lưu. Mở một liên kết HTTPS có fragment (thông tin không nằm trong query hoặc request). Bản đang nhập có dữ liệu thì đợi người dùng xác nhận thay bản nháp.

Nguồn tạo nút tải `bao-gia/sketch-quote.js` và sử dụng:

```js
const draft = { v:1, b:'Phòng thờ 2440 × 3250 mm', i:[
  {n:'Vách CNC hai bên',t:'m2',w:450,h:3250,q:2},
  {n:'Vách giữa',t:'m2',w:1540,h:2800,q:1},
  {n:'CNC ngang trên',t:'m2',w:1540,h:450,q:1}
] };
// Chỉ chuyển các cấu kiện đã chốt số đo; bàn thờ đối chiếu tỷ lệ không tự thêm.
const link = QUOTE_APP_URL + TGSketchQuote.encode(draft);
```

Thông số dùng mm. Kiểu tính giá chỉ là đề xuất và vẫn sửa được tại Báo Giá Nhanh. Không đưa tên khách, điện thoại hoặc giá vào liên kết. Không lấy số đo giả định từ ảnh làm số đã chốt. Các số trong ví dụ là phương án nháp mẫu 09.
