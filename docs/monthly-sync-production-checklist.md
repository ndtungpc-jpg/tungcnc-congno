# Phiếu chuyển bản Công Nợ — mục tiêu 11/12/2026 (giờ Việt Nam)

**Đây là bảng kiểm, không phải lệnh triển khai.** Trạng thái: đã qua thử tích hợp, chưa đủ điều kiện đổi sổ thật. Không có lệnh ghi Production trong tệp này.

## Phạm vi đã chốt
- PC nhập một file Excel nguyên tháng. Điện thoại nhập đơn lẻ và ghi thu tiền trên sổ đang dùng. Chấp nhận chậm, không chấp nhận mất, trùng hay ghi đè im lặng. Không đổi origin, thiết bị, quyền, hoặc bản ghi cục bộ.
- Số đo từ anh: mốc PC 3, 1 lô 483 mục, 613961 byte, mục lớn nhất 4402 byte. Cloud đọc được gần nhất: mốc/biên nhận cuối 3; 3 biên nhận, 1761360 byte data+versions. Sau đó D1 trả 7500; các số này không phải xác nhận đã gửi.
- Không gộp Bảng cuộn hoặc sửa Báo Giá Nhanh vào lần chuyển.

## Cửa trước khi xin chuyển sổ thật
1. Sau 07:00, một SELECT nhỏ xác nhận mốc, biên nhận cuối và số biên nhận. Dừng nếu hết quota, có chênh, hay mốc đã đổi chưa giải thích được; không retry luồng cũ. Lấy dấu mốc sao lưu Cloud nhất quán ở lúc ngừng nhận, không dùng dấu mốc cũ nếu đầu sổ đã thay đổi. Giữ bản sao độc lập ở PC, không yêu cầu tải sổ lên chat.
2. Chạy lại bài tích hợp 483 mục với điện thoại ghi đơn và khoản thu khi PC cũng có hàng đợi; PC/S24 giả khớp từng ID/tổng tiền; 2 biên nhận; chạy lại mất ACK, tiền lẻ và thử phục hồi để không hồi quy.
3. Dựng riêng schema đích và cổng phases. Đường cũ (kể cả cửa sổ còn cache) phải dừng tại status phù hợp và giữ nguyên mã lô. Cổng D1 phải chặn ghi xuyên pha ở mức giao dịch, không dựa vào giao diện. Khóa nguồn, lấy bản sao, băm bản ghi + phiên bản + các biên nhận cũ, nạp theo phần rồi đối chiếu từ hai cách đọc độc lập. Chưa đủ proofs thì không mở ghi indexed. Không chạy runtime-switch-test.sql trên Production.
4. Cổng Access: qua cùng origin đang dùng; ràng buộc chủ xưởng và thiết bị đã duyệt, sai/thiếu assertion bị chặn. Kiểm bằng phiên đã xác minh của chủ xưởng qua thao tác được duyệt; JWT giả không tính là kiểm thật. Bộ giao thức mới không bắt cập nhật bằng xóa dữ liệu/cài lại. Đảm bảo URL cũ chỉ lối cập nhật ứng dụng, không rơi về push legacy.
5. Khi đủ bước thử chuẩn bị, xin duyệt đúng phạm vi trước khi thay Pages/Worker hoặc chạm sổ Production. Duyệt trang chỉ đọc không phải duyệt chuyển format.

## Nghiệm thu thực tế
- Xác nhận backup và giữ cổng tạm dừng trước thay đổi. PC gửi lại đúng lô đang chờ; một biên nhận khớp mã lô. PC chỉ bỏ lô khỏi hàng đợi sau khi nhận lại biên nhận đã kiểm đủ. Điện thoại kéo đủ, hoạt động phát sinh trên điện thoại được tôn trọng như lô riêng.
- So trên cả hai thiết bị và Cloud ở cùng mốc: số đơn, số khoản thu, tổng giá trị, đã thu, còn nợ, đối chiếu từng mã hoặc fingerprint. Kiểm một đơn lẻ và một lần thu thật do chủ xưởng thao tác khi thuận tiện; không tự chèn dữ liệu giả vào sổ thật.
- Nếu dừng trước khi có ghi mới: chỉ mở đường cũ sau khi xác thực kho cũ vẫn nguyên, không có phiên cũ mới chạy đồng thời. Nếu đã có một biên nhận mới: không đưa Worker cũ lên đọc kho như cũ, không Time Travel đè lịch sử mới; chuyển chỉ đọc rồi phục hồi bằng bản mốc đã kiểm + biên nhận mới, kiểm lại cả 2 máy rồi mới mở ghi.
- Nếu chưa đủ điều kiện trước lịch thu nợ: xuất bảng theo khách từ PC, ưu tiên bản đọc được trên điện thoại; ghi riêng khoản thu theo khách/ngày/số tiền/phương thức để sau đó nhập/đối chiếu đúng một lần. Không lấy dư nợ cũ trên điện thoại làm căn cứ.
