# Kiểm kê Agent Skills của BonBon

Ngày 21/12/2026. Môi trường được kiểm tra bằng Codex CLI `0.179.0-alpha.5.1` đi kèm Codex Desktop trên Windows.

## Định dạng và phạm vi

Codex hỗ trợ Agent Skills dưới dạng thư mục có `SKILL.md`, YAML frontmatter với `name` và `description`, nội dung Markdown và tài nguyên đi kèm. Đường dẫn dò tìm theo dự án là `.agents/skills`. [Tài liệu Codex](https://learn.chatgpt.com/docs/build-skills) · [Đặc tả Agent Skills](https://agentskills.io/specification)

Bản vật lý nằm ở `C:/Users/Nam/Downloads/ShowroomXe/.agents/skills`, cũng là vị trí 6 skill đã có. `BonBon/.agents/skills` là Windows junction đến thư mục đó để Codex tìm thấy chúng khi mở trực tiếp repo BonBon. Kiểu symlink ban đầu yêu cầu quyền Administrator, nên dùng junction với quyền hiện tại. `BonBon/.agents/.gitignore` loại junction cục bộ khỏi Git. Thiết lập này dùng chung tệp trên máy hiện tại và phụ thuộc vào đường dẫn workspace.

## Danh mục

Đường dẫn trong bảng tính từ workspace `ShowroomXe`. Các bản có sẵn không khai báo phiên bản trong frontmatter. Việc đối chiếu dùng danh mục tệp và nội dung sau khi chuẩn hóa xuống dòng, với commit tham chiếu bên dưới.

| Skill | Nguồn | Đường dẫn | Mục đích | Kết quả |
|---|---|---|---|---|
| `systematic-debugging` | Superpowers | `.agents/skills/systematic-debugging/SKILL.md` | Tìm và kiểm chứng nguyên nhân gốc trước khi sửa lỗi | Giữ bản có sẵn. 3/6 tệp khác nguồn tham chiếu. |
| `test-driven-development` | Superpowers | `.agents/skills/test-driven-development/SKILL.md` | Viết test thất bại trước, sau đó sửa và chạy lại | Giữ bản có sẵn. 2/2 tệp khớp. |
| `verification-before-completion` | Superpowers | `.agents/skills/verification-before-completion/SKILL.md` | Chạy kiểm chứng mới trước khi báo hoàn thành | Giữ bản có sẵn. 1/1 tệp khớp. |
| `writing-plans` | Superpowers | `.agents/skills/writing-plans/SKILL.md` | Chuyển đặc tả thành các bước triển khai và kiểm thử | Giữ bản có sẵn. `SKILL.md` khác nguồn tham chiếu. |
| `executing-plans` | Superpowers | `.agents/skills/executing-plans/SKILL.md` | Thực thi kế hoạch theo từng bước và ghi kết quả kiểm chứng | Giữ bản có sẵn. 3/3 tệp khác nguồn tham chiếu. Có giới hạn runtime bên dưới. |
| `receiving-code-review` | Superpowers | `.agents/skills/receiving-code-review/SKILL.md` | Kiểm tra phản hồi review với codebase trước khi sửa | Cài mới. 1/1 tệp khớp SHA-256 với nguồn. |
| `brainstorming` | Superpowers | `.agents/skills/brainstorming/SKILL.md` | Làm rõ nhu cầu, cân nhắc phương án và thiết kế trước khi triển khai | Cài mới. 8/8 tệp khớp SHA-256 với nguồn. |
| `frontend-design` | Anthropic Skills | `.agents/skills/frontend-design/SKILL.md` | Định hướng thị giác, bố cục, typography và kiểm tra thiết kế UI | Cài mới. 2/2 tệp khớp SHA-256 với nguồn. |
| `webapp-testing` | Anthropic Skills | `.agents/skills/webapp-testing/SKILL.md` | Kiểm thử web cục bộ với Playwright, DOM, ảnh chụp và log | Giữ bản có sẵn. 6/6 tệp khớp. |
| `mcp-builder` | Anthropic Skills | `.agents/skills/mcp-builder/SKILL.md` | Thiết kế tool, xây dựng và đánh giá MCP server | Cài mới. 11/11 tệp khớp SHA-256 với nguồn. |

Superpowers dùng commit `522986dabe61efd8bee711a6ffe30df679cf6195`. Ba bản giữ lại có khác biệt chưa xác định được commit cài ban đầu. [Superpowers · bản đối chiếu](https://github.com/obra/superpowers/tree/522986dabe61efd8bee711a6ffe30df679cf6195/skills)

Anthropic Skills dùng commit `c82f95bc9d46711013adb11f692bcd915f559ce0`. [Anthropic Skills · bản đối chiếu](https://github.com/anthropics/skills/tree/c82f95bc9d46711013adb11f692bcd915f559ce0/skills)

## Kiểm chứng

- Đọc đủ 10 tệp `SKILL.md` từ đường dẫn sau cài đặt. Codex App Server trả về đúng 10 tên, mỗi tên một mục, với `enabled: true`, `scope: repo` và `errors: []` từ cả `ShowroomXe` lẫn `ShowroomXe/BonBon` qua `skills/list` với `forceReload: true`.
- Đối chiếu SHA-256 trước/sau xác nhận 84 tệp BonBon hiện có và 19 tệp skill ban đầu đều giữ nguyên. Bốn skill mới, junction, quy tắc bỏ qua junction và báo cáo là các thay đổi thuộc lần cài này.
- Kiểm tra `node --check` cho hai script JavaScript của `brainstorming` và `bash -n` cho bốn shell script của `brainstorming` và `executing-plans` đều đạt.
- `webapp-testing/scripts/with_server.py --help` chạy được. Python Playwright 1.66.1 khởi động Chromium headless, mở máy chủ visual companion của `brainstorming` trên loopback và xác nhận trang hiển thị.
- `mcp-builder` cài thành công. Script đánh giá đi kèm vướng `ImportError` khi dependency mặc định chọn Python MCP SDK 2.4.0 vì SDK 2 đã bỏ tên hàm `streamablehttp_client`. Cài `mcp==1.30.0` trong virtualenv thử riêng đã xác nhận `evaluation.py --help`, dò tool và gọi một tool MCP stdio cục bộ đều đạt. Thử nghiệm dùng fixture trong thư mục tạm. Bộ skill nguồn và môi trường phụ thuộc BonBon giữ nguyên. Đánh giá qua API Claude chưa chạy. [Hướng dẫn chuyển phiên bản MCP Python SDK](https://github.com/modelcontextprotocol/python-sdk/blob/main/docs/migration.md#streamablehttp_client-removed)
- `executing-plans` được Codex nhận diện. Workflow đầy đủ cần helper `subagent-driven-development/scripts` và các skill Superpowers liên quan ngoài danh sách yêu cầu. Repo BonBon cũng chưa có commit làm mốc `HEAD` cho helper. Phần thực thi workflow đầy đủ chưa đạt điều kiện chạy.

Kết quả cài đặt có 4 skill mới, 6 skill giữ bản đã có và 0 lỗi cài đặt skill. Codex nhận diện đủ 10 skill trong một lần quét mới.
