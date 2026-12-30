# Phát hiện bảo mật

"Tái hiện" nghĩa là đã gọi API trên `bonbon_test` trước khi sửa và nhận kết quả sai. "Đọc mã" nghĩa là chỉ xác định từ mã nguồn. Test nằm trong `apps/api/test/security.test.cjs` nếu không ghi khác.

## Đã sửa

| ID | Mức | Module | Vấn đề và bằng chứng | Cách sửa | Test xác minh |
|---|---|---|---|---|---|
| SEC01 | HIGH | deposit-deductions, rentals | Tái hiện: HTML khai `image/png`, tệp `MZ` khai PDF đều được lưu (201) | Kiểm tra nội dung, MIME, tên tệp; upload multipart | `SEC01: every P10 and P12…`, `tests/unit/evidence-rules.test.mjs` |
| SEC02 | HIGH | deposit-deductions | Tái hiện: hai khoản khấu trừ, mỗi khoản bằng toàn bộ cọc, cùng được tạo và duyệt | Tổng các khoản trên một thanh toán không vượt tiền cọc đang giữ, kiểm tra dưới khóa dòng | `deductions on one booking never exceed…` |
| SEC03 | HIGH | platform-fees | Tái hiện: `POST finance/platform-fees/recognize` không kiểm tra vai trò, người lạ nhận 409 thay vì 403 | Chỉ FINANCE hoặc ADMIN; Internal Control bị từ chối | `finance: roles on every route…` |
| SEC04 | MEDIUM | deposit-deductions | Tái hiện: khách A gắn tệp vào khiếu nại của khách B qua `disputeId` | `disputeId` phải thuộc đúng khoản khấu trừ | `SEC01: evidence access follows…` |
| SEC05 | MEDIUM | deposit-deductions | Tái hiện: provider thêm bằng chứng sau khi STAFF đã quyết định | 409 sau quyết định, kiểm tra lại dưới khóa dòng | `SEC01: evidence access follows…` |
| SEC06 | MEDIUM | refunds, payments | Tái hiện: refund của thanh toán A gắn exception của thanh toán B. Đọc mã: đối soát A đóng được exception của B | Liên kết phải cùng thanh toán, nếu không trả 404 | `finance: roles on every route…` |
| SEC07 | MEDIUM | rentals | Tái hiện: provider đọc được IP và thiết bị của khách khi chấp thuận hợp đồng | Chỉ trả cho nhân viên BonBon, không trả cho Internal Control | `handover and return…` |
| SEC08 | MEDIUM | rentals | Tái hiện: biên bản bàn giao, trả xe sửa được sau khi provider xác nhận, không có audit | Sửa thì về DRAFT, phải xác nhận lại, có audit giá trị trước và sau | `handover and return…` |
| SEC09 | MEDIUM | web | Đọc mã: web không gửi header bảo vệ, có thể bị nhúng khung | Header trong `next.config.ts` | `tests/e2e/security.spec.ts` |
| SEC10 | LOW | bootstrap, rentals, deposit-deductions, payouts | Tái hiện: đầu vào sai trả 500 (body lớn, UUID sai, loại bằng chứng sai) | Trả 400, 409 hoặc 413; lỗi 500 ghi log mã lỗi, không ghi dữ liệu | `malformed input is a 4xx…` |
| SEC11 | LOW | payments | Đọc mã: IP gửi cổng thanh toán lấy từ `X-Forwarded-For` do client đặt | Dùng `request.ip` | Không có test riêng |
| SEC12 | LOW | rentals, payments | Đọc mã: Internal Control giữ thêm vai trò khác vẫn ghi được hợp đồng và đối soát | Internal Control luôn bị từ chối khi ghi | `finance: roles on every route…` |
| SEC13 | LOW | platform-fees | Đọc mã: điều chỉnh phí nhận số hoàn lớn hơn khoản refund | 409 khi vượt | `apps/api/test/finance-payout.test.cjs` |
| SEC19 | LOW | web | Cải thiện: trang web chưa giới hạn script | CSP có nonce theo từng request trong `proxy.ts`; script chèn vào trang không chạy | `tests/e2e/security.spec.ts` |
| SEC25 | MEDIUM | deposit-deductions | Tái hiện: yêu cầu hoàn cọc tự tạo không trừ phần đã hoàn | Trừ các yêu cầu hoàn cọc còn hiệu lực | `a resolved dispute asks for…` |
| SEC26 | MEDIUM | provider-payouts, rentals, deposit-deductions | Tái hiện: Internal Control thấy tên chủ tài khoản ngân hàng, tên chủ xe trong hợp đồng, ID khách | Che trong mọi màn hình Internal Control đọc được | `rbac-matrix.test.cjs` |
| SEC27 | LOW | rentals | Tái hiện: khách xác nhận bàn giao khi hợp đồng sửa đổi chưa được chấp thuận nhận 500; database đã chặn đúng | Trả 409 | `handover and return…` |

## Còn mở (cập nhật Prompt 14.1)

"Lỗi" là hành vi sai hoặc rủi ro đã thấy; "cải thiện" là lớp bảo vệ thêm.

| ID | Mức | Loại, tái hiện | Vấn đề | Trạng thái | Việc cần để đóng |
|---|---|---|---|---|---|
| SEC14 | MEDIUM | Lỗi khi triển khai; đọc mã và Playwright | Mọi người dùng web chung một IP ở API, nên chung giới hạn đăng nhập | BLOCKED_EXTERNAL_DEPENDENCY | Chọn proxy khi triển khai. Tin `X-Forwarded-For` trước đó sẽ cho phép giả IP |
| SEC15 | MEDIUM | Lỗi; đọc mã | Người ngoài có thể khóa tạm tài khoản của người khác; bộ đếm nằm trong một tiến trình. **Đã giảm:** bảng đếm tăng từ 2.048 lên 100.000 định danh để không dễ làm đầy; ghi audit `LOGIN_THROTTLED` | PENDING_OWNER_APPROVAL | [Phương án](AUTHENTICATION-SESSION.md) |
| SEC16 | MEDIUM | Lỗi; tái hiện chỉ đọc: 3/3 bản ghi `bonbon_dev` phụ thuộc `JWT_SECRET` | Chưa có khóa riêng và mã khóa. **Đã thêm** cảnh báo khi khởi động | PENDING_OWNER_APPROVAL | [Thiết kế](BANK-KEY-MANAGEMENT.md); bắt buộc trước production |
| SEC17 | LOW | Cải thiện; tái hiện: mỗi IPN sai chữ ký thêm 1 dòng khoảng 1 kB | Với 60 request/phút mỗi IP, tối đa khoảng 90 MB/ngày mỗi IP | BLOCKED_EXTERNAL_DEPENDENCY, PENDING_OWNER_APPROVAL | Giới hạn IP cổng thanh toán ở proxy; thời hạn lưu |
| SEC18 | LOW | Lỗi; tái hiện: đăng ký và thêm liên hệ trả 409 khi đã tồn tại | Dò được liên hệ tồn tại | PENDING_OWNER_APPROVAL | [Phương án](AUTHENTICATION-SESSION.md) |
| SEC20 | MEDIUM | Cải thiện | Không quét virus | PENDING_OWNER_APPROVAL, PENDING_LEGAL_REVIEW, BLOCKED_EXTERNAL_DEPENDENCY | [Thiết kế](VIRUS-SCANNING.md) |
| SEC21 | LOW | Đã kiểm kê | Tệp lưu trước Prompt 14: `bonbon_dev` có 1 tệp, là dữ liệu thử | PENDING_OWNER_APPROVAL | [Kiểm kê](FILE-UPLOAD-SECURITY.md) |
| SEC22 | MEDIUM | Lỗi; tái hiện | Khấu trừ sau khi hoàn cọc; hoàn cọc vượt tiền cọc | PENDING_OWNER_APPROVAL | [Rà soát](REFUND-DEDUCTION-REVIEW.md) |
| SEC23 | LOW | Cải thiện; tái hiện | Một người tự tạo, duyệt, chạy refund | PENDING_OWNER_APPROVAL | Như trên |
| SEC24 | HIGH khi nối cổng thật | Lỗi; tái hiện | Refund chưa rõ kết quả chạy lại được, có thể trả hai lần | PENDING_OWNER_APPROVAL | Như trên |
| SEC28 | MEDIUM | Thiếu chức năng; đọc mã | Sổ cái chưa ghi thu tiền, cọc, khấu trừ, hoàn tiền | PENDING_OWNER_APPROVAL | Như trên |
| SEC29 | LOW | Thiếu chức năng; tái hiện | HANDOVER_STAFF ghi được bàn giao nhưng không mở được trang chi tiết chuyến (404) | PENDING_OWNER_APPROVAL | Xác nhận quyền xem; chưa mở rộng quyền |

## Tổng hợp trạng thái

| Trạng thái | Mục |
|---|---|
| RESOLVED | SEC01–SEC13, SEC19, SEC25, SEC26, SEC27 |
| OPEN, không chờ ai | Không có |
| PENDING_OWNER_APPROVAL | SEC15, SEC16, SEC17, SEC18, SEC20, SEC21, SEC22, SEC23, SEC24, SEC28, SEC29 |
| PENDING_LEGAL_REVIEW | SEC20 |
| BLOCKED_EXTERNAL_DEPENDENCY | SEC14, SEC17, SEC20 |
