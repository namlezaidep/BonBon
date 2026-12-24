# Mô hình dữ liệu xe

| Model Prisma | Trách nhiệm |
|---|---|
| Vehicle | Xe vật lý, VIN duy nhất, số máy, biển số, thông số, nhà cung cấp, chi nhánh, các trạng thái và bản hiện hành. |
| VehicleMedia | Ảnh/tài liệu riêng tư, nội dung PNG, SHA-256, thứ tự, ảnh đại diện, thời điểm gỡ. |
| VehicleEvent | Nhật ký bất biến có người thực hiện, thời điểm, lý do, phiên bản và snapshot xét duyệt. |
| VehiclePrice | Giá VND/ngày chính xác, người ghi, phiên bản và thời điểm hiệu lực. |

Tái dùng VehicleOwnershipEvidence, VehicleOperatorRelationship và BranchTransferHistory. Prompt 07 cần lưu ID VehiclePrice và số tiền đã báo vào snapshot booking trong giao dịch tạo booking. Lấy bản mới nhất chỉ khi tạo snapshot mới. Không liên kết booking cũ với giá hiện hành theo ID xe.

Xem [ERD](../../13-DATABASE-ERD.md).
