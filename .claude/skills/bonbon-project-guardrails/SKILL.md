---
name: bonbon-project-guardrails
description: Quy tắc bắt buộc và cách đọc tiết kiệm context cho repo BonBon. Dùng khi đọc, sửa, review, migrate hoặc kiểm thử bất kỳ module nào của BonBon (apps/api, apps/web, packages, prisma, tests, docs).
---

# BonBon guardrails

## Bắt buộc
- Chỉ làm trong `BonBon/`. Không sửa dự án ShowroomXe cũ.
- Trước khi sửa: `git status` và `git diff`. Không reset, clean, ghi đè thay đổi chưa commit. Không tự commit.
- Dùng service/module sẵn có, không viết bản trùng.
- Không sửa migration đã áp dụng. Migration mới phải chạy được trên `bonbon_dev` và `bonbon_test`.
- RBAC kiểm tra role, quyền sở hữu resource, Business ID và Branch ID.
- Không tin dữ liệu tài chính, trạng thái, phê duyệt từ client.
- Không đưa secret vào source. Không tự bật tích hợp production.
- Không tự quyết định nội dung pháp lý, tài chính, bảo hiểm chưa duyệt: ghi `OWNER_APPROVAL_REQUIRED` hoặc `LEGAL_REVIEW_REQUIRED`.
- Integration test dùng PostgreSQL thật. Không báo PASS khi chưa có kết quả chạy.

## Tiết kiệm context
1. Đọc `docs/PHASE-3-PROGRESS.md` trước.
2. Chỉ đọc README/tài liệu của module liên quan (`docs/modules/<module>/`).
3. Tìm symbol, API, enum bằng `rg`/`grep`; đọc đúng đoạn cần.
4. Bỏ qua `node_modules`, file generated, build output, lockfile.
5. Không in file dài; dùng diff ngắn và tóm tắt test.
6. Cần ngữ cảnh prompt cũ: đọc `docs/implementation/PROMPT-NN-REPORT.md`, không hỏi lại người dùng.
7. Cuối giai đoạn: cập nhật `docs/PHASE-3-PROGRESS.md` và báo cáo, chỉ ghi phần thay đổi.

## Lệnh (từ `package.json`)
`npm test` · `npm run test:auth:unit` · `npm run test:integration` · `npm run test:e2e` · `npm run build` · `npm run db:validate|db:migrate`
