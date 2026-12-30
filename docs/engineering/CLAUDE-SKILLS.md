# Claude Code skills của BonBon

Đường dẫn: `BonBon/.claude/skills/` (cấp dự án). Chuẩn bị ngày 24/12/2026. Claude Code đã nhận diện cả ba skill trong phiên Prompt 13.

| Skill | Nguồn | Mục đích | Kích hoạt | Tham chiếu |
|---|---|---|---|---|
| `webapp-testing` | github.com/anthropics/skills, `skills/webapp-testing/`, commit `719bc4d770751e89b8937629f83a2f87bcdef070` | Kiểm thử web với Playwright | Kiểm thử hoặc debug UI | `scripts/`, `examples/`, `LICENSE.txt` (Apache 2.0) |
| `bonbon-project-guardrails` | Nội bộ | Quy tắc dự án, đọc tiết kiệm | Mọi task trong BonBon | `docs/PHASE-3-PROGRESS.md`, `package.json` |
| `bonbon-incident-ops` | Nội bộ | Quy tắc sự cố và bảo hiểm | Incident, Insurance, Safety, Damage Claim | Open decisions, docs refund/finance/rentals |

## Lưu ý
- `.agents/skills/webapp-testing` (cho Codex) đã có, ghim commit `c82f95bc` theo `AGENT-SKILLS-INVENTORY.md`. Claude Code dùng bản trong `.claude/skills/`; hai bản cập nhật riêng.
- `scripts/with_server.py` chạy lệnh `--server` qua shell và giữ stdout/stderr trong pipe không đọc, nên server in nhiều log có thể treo. Chỉ truyền lệnh tin cậy. E2E của BonBon là Playwright TypeScript (`npm run test:e2e`); skill này viết script Python, dùng để dò UI.

## Cập nhật
Clone repo nguồn ra thư mục tạm ngoài workspace, đọc diff của `skills/webapp-testing/`, chỉ copy thư mục đó, ghi commit mới vào bảng.

## Context
Claude Code nạp `name` và `description` để chọn skill; nội dung `SKILL.md` chỉ nạp khi kích hoạt, file tham chiếu chỉ đọc khi cần. Chưa đo mức tiết kiệm token.
