# Phân bổ thanh toán (Payment Allocation)

Mỗi bản ghi `payment` bắt buộc có đúng hai bản ghi `payment_allocation` (được kiểm soát bởi deferred constraint trigger `payment_allocations_required`):

| `component_type` | Ý nghĩa nghiệp vụ | Nguồn số tiền |
|---|---|---|
| `RENTAL_FEE` | Tiền thuê xe | `booking_price_snapshot.rent_amount` |
| `DEPOSIT` | Tiền đặt cọc do BonBon giữ hộ (không phải doanh thu) | `booking_price_snapshot.deposit_amount` |

## Ràng buộc toàn vẹn

- `expected_amount` của hai allocation là bất biến sau khi tạo (`payment_allocation_immutable_core`).
- Tổng `expected_amount` bắt buộc bằng đúng `payment.total_amount`.
- `paid_amount <= expected_amount`.
- Không được xóa bản ghi allocation.
- `booking` chỉ được chuyển `CONFIRMED` khi **cả hai** allocation `RENTAL_FEE` và `DEPOSIT` đều đạt `status = 'SUCCEEDED'` và `paid_amount = expected_amount`.

## Thanh toán một phần

Nếu chỉ `RENTAL_FEE` thành công (hoặc chỉ `DEPOSIT` thành công):
- Ghi nhận đúng `status` và `paid_amount` cho từng component.
- `payment.status` chuyển `PARTIALLY_PAID`.
- Tạo `payment_exception` loại `PARTIAL_PAYMENT`.
- **Không** chuyển Booking sang `CONFIRMED`.
- **Không** xóa giao dịch thành công; chuyển đối soát cho Finance.
