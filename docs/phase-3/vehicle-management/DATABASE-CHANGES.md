# Migration Vehicle Module

Migration `202612210003_vehicle_management` bổ sung bốn bảng `vehicle`, `vehicle_media`, `vehicle_event`, `vehicle_price`. FK composite giữ quan hệ Provider, Business, Branch đúng phạm vi. Có unique VIN, partial unique một ảnh đại diện, CHECK trạng thái công khai và trigger bất biến trên event/price. Dùng lại ràng buộc và trigger Prompt 04 cho liên kết vận hành và lịch sử điều chuyển.

Đã áp dụng bằng `npm run db:migrate` trên PostgreSQL local `bonbon_dev` và `bonbon_test`. Migration bổ sung, không có thao tác backfill hay xóa dữ liệu. PostgreSQL không cần extension mới.
