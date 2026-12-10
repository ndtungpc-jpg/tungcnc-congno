# Đồng bộ Excel nguyên tháng: ca sự cố & cổng phát hành

Ngày 09/12/2026. Chỉ ghi ở nhánh thử nghiệm. Không áp dụng SQL, không đổi Worker và không sửa sổ Production.

## Quan sát thực tế

- Ca kiểm thử đại diện: sau khi nhập Excel nguyên tháng, ứng dụng đã lưu local nhưng máy chủ trả lỗi khi nhận đợt gửi. Không coi lưu local là đồng bộ thành công.
- Kiến trúc cũ gom sổ và phiên bản vào một dòng và dừng ở ngưỡng an toàn 1.900.000 byte. Kích thước request không bằng kích thước sổ tăng thêm. Sổ mô phỏng trên SQLite tái hiện việc từ chối tập dữ liệu tương đương vì vượt ngưỡng. HTTP 500 trên Production không tự nó khẳng định chi tiết ngoại lệ.
- Cần có bản sao lưu riêng từ PC. Không xóa hàng đợi, không nhập lại Excel, không phục hồi đè bất kỳ thiết bị nào, không chia thủ công file đã nhập và không chuyển nguồn dữ liệu Production. Nếu cần đối soát, chỉ dùng số liệu tổng và dấu vân tay, không đưa dữ liệu thật vào sổ thử.

## Cầu nối phục hồi ngắn hạn (mã thử)

`sync/schema-paged-ledger.sql` + `sync/worker.js` hỗ trợ chế độ `TG_PAGED_LEDGER=true`, chỉ khi khởi tạo công khai đã tắt. Không thay giao thức thiết bị, xác minh Gmail, cấu trúc IndexedDB hay bản ghi lịch sử. Khi xử lý giao dịch tiếp theo, giữ nguyên bản Cloud cũ trong checkpoint, ghi các phần của sổ + mốc đồng bộ + biên nhận trong cùng giao dịch; kiểm SHA-256 khi đọc lại. Thiết bị gửi lại đúng đợt đang chờ, không nhập lại Excel. Giữ bản hiện tại và bản ngay trước nó trong kho trang; log giao dịch không bị cắt. Code cũ không được xem là lựa chọn rollback tương thích sau khi sổ phân trang đã nhận giao dịch. Không trả trạng thái đồng bộ nếu trang thiếu/sai.

Nghiệm thu nhanh: `node sync/tests/paged-ledger-incident.cjs`. Có thêm `node sync/tests/paged-ledger-workerd.cjs` với Miniflare 3 trong NODE_PATH, chạy Worker + D1 engine cục bộ, không cần thông tin Cloud. Data hoàn toàn giả lập. Bản mới phải nhận đợt > lần lỗi thực tế, khôi phục khi đang ghi bị gián đoạn, tái gửi không trùng, PC/S24 kéo đúng theo sequence, không đọc sổ bị hỏng, cân tiền và khớp dữ liệu Unicode. Đây là mô phỏng Worker + SQLite, không thay cho bài chạy Cloudflare thật hoặc hai thiết bị thật. Giới hạn 5 MB của client và ghi lại sổ mỗi lần vẫn còn: cầu nối không phải thiết kế dài hạn.

## Phòng tái diễn: ghi theo từng bản ghi

1. Cloud lưu riêng khách, đơn, hạng mục (giữ nguyên cấu trúc hiện hành bên trong đơn), thu/chi và nhật ký, cùng nhật ký lượt đồng bộ có ID chống trùng. Đọc theo mốc; checkpoint phân trang dùng cho thiết bị mới. Không phụ thuộc bảng sổ JSON một dòng. Không đổi mã đơn, ngày hay số tiền cũ.
2. Nhập Excel phải kiểm trước số bản ghi, byte thật sau chuyển đổi và nhóm thu tiền; lưu local nguyên tử, tạo đợt đồng bộ có mã cố định, truyền gói có kiểm checksum, chỉ hiện **Đã đồng bộ** sau biên nhận. Lỗi mất mạng tự gửi lại; lỗi dung lượng hiện lý do rõ, không xóa đợt chờ. Không tách một lần thu có nhiều phân bổ thành các lần ghi sổ riêng.
3. Ca bắt buộc trước phát hành: nhập nguyên tháng vào hai bản sổ cô lập giống PC/S24, dùng dữ liệu giả có độ lớn bằng và lớn hơn đợt thực tế; chạy nhiều tháng liên tiếp; ngắt mạng giữa lượt, mất xác nhận, gửi lại, thiết bị cũ online trở lại, 2 thiết bị gửi đồng thời, quá giới hạn. So số khách/đơn/phiếu thu, giá trị đơn/đã thu/còn nợ, mã từng bản ghi và dấu vân tay. Chạy trên môi trường Cloud cô lập và thiết bị thật trước chuyển sổ đang dùng.
4. Chuyển Production sau khi người dùng duyệt phạm vi. Giữ sổ PC + hàng đợi, sao lưu máy chủ/đối soát và chứng minh đường lùi tương thích với các giao dịch mới. Khi xác minh đợt chờ đã được server nhận đúng một lần, điện thoại mới nhận tail; nếu sai dừng gửi tiếp, không phục hồi đè bản mới. Không tự nâng gói.

Thử mô hình nhiều tháng: `node sync/experiments/a03/monthly-incident.cjs`. Ca năm thử 12 đợt, tổng 4.200 đơn, phục hồi 2 bản giống dấu vân tay. Lượt nhập lớn được chia phần ở tệp checkpoint kỹ thuật, nhưng khi phục hồi vẫn đối soát nguyên lượt và biên nhận. Mô hình A03 vẫn là bản thiết kế cục bộ; không phải tích hợp D1/Cloud Access đang chạy.

### Chạy lại sau hạn mức

- Chưa chạy được D1 thật: API từ chối tạo kho mới (7406, đã đủ 10 cơ sở dữ liệu) và từ chối DDL bảng thử (7500, hạn mức số dòng đọc của gói Free). Vì truy vấn mốc đơn giản trên Production vẫn trả mốc 3 nên không kết luận 7500 là nguyên nhân của HTTP 500 ban đầu. Không xóa kho để lấy chỗ, không nâng gói. Nếu kho diễn tập nguyên bản không dùng được, chỉ tạo bảng **mới** có tiền tố thử riêng trong kho diễn tập phục hồi, tuyệt đối không thay bảng đang có.
- Client thử nghiệm giữ nguyên ID lô và hàng đợi khi mạng hoặc máy chủ lỗi tạm thời; giãn các lần gửi tự động, giữ mốc thử lại khi tải lại app, tôn trọng Retry-After, không biến 409/413 thành hết hạn tạm thời. Hiển thị “Chờ gửi lại”, chỉ báo “Đã đồng bộ” sau khi nhận được biên nhận qua luồng pull. Chạy `node sync/tests/retry-backoff.cjs`. Không đưa thay đổi này vào bản chính riêng lẻ.

### Kết quả diễn tập Cloudflare ngày 10/12/2026 — CHƯA PHÁT HÀNH

- D1 hết lỗi hạn mức sau giờ làm mới. Diễn tập trên Worker có khóa riêng và các bảng thử mới, không đổi bảng có sẵn. Chỉ dùng dữ liệu giả, hai khóa thiết bị giả.
- Lô 711.224 byte vào sổ cũ cỡ 1,83 MB. Một lỗi được tạo chủ động giữa batch D1 không đổi mốc, không để sót trang hay biên nhận. Lượt thành công trả 201: 23 dòng đọc, 39 ghi theo D1 meta. Gửi lại cùng mã trả duplicate, chỉ một biên nhận. Thiết bị thứ hai kéo đúng lượt và khớp snapshot, phiên bản, số đơn, tổng đã thu và số còn nợ. Sổ sau thử 2.467.409 byte.
- Kiểm tra khôi phục chỉ đọc thành công: tái dựng sổ từ checkpoint cũ và biên nhận tiếp theo, xác thực SHA-256, mốc, phiên bản từng bản ghi; dữ liệu và versions khớp với snapshot đã ghi. Đây không phải quyền hồi mốc trên kho chính. Tuyệt đối không cài lại Worker cũ khi đã xuất hiện marker sổ phân trang.
- Chặn phát hành: GraphQL Workers ghi nhận 5 lượt phút đầu, CPU P50 112,390 ms và P99 161,596 ms (telemetry theo lô, gồm cả chuẩn bị mẫu; không coi là CPU riêng của push). Workers Free công bố 10 ms/lượt HTTP và có dung sai giới hạn. Các lượt thử trả kết quả không chứng minh đường nóng ổn định. Không triển khai cầu nối chưa đo CPU từng loại lượt; không tăng plan.
- Production chỉ đọc: head và biên nhận cuối vẫn cùng mốc 3, chưa có lượt tiếp sau; đã xác nhận binding và lấy bookmark. Giữ nguyên sổ PC, hàng đợi, cơ chế xác thực, Pages và bản cuộn Preview. Không nhập lại Excel, không dùng SQL cũ thử thêm.
- Bước tiếp theo: tách tải theo giới hạn **cả byte lẫn số bản ghi**, lưu ở vùng đệm theo mã gốc; chưa đổi mốc/biên nhận/sổ khi nhận từng phần. Commit một lần bằng truy vấn tập hợp và chỉ mục có CAS, giữ nguyên nguyên tử của tổng thể và nhóm thanh toán; không tái quét lịch sử cho từng hạng mục. Bằng chứng phát hành phải gồm kiểm CPU theo đường ghi, đọc/khởi tạo và xác nhận retry, kiểm tra dấu vân tay, replay biên nhận, và xác thực giống Production. Không công bố mốc khôi phục tới người dùng cho đến khi đủ điều kiện.
