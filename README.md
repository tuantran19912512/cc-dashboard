# CC Dashboard

Web app báo cáo hỗ trợ kỹ thuật CC, dùng Firebase và GitHub Pages.

## Trợ lý AI

- Dashboard gọi Cloudflare Worker `pv-cc-ai` qua `/api/chat`.
- Khi Worker có binding `AI`, trợ lý dùng Cloudflare Workers AI với model `@cf/google/gemma-4-26b-a4b-it`. Nếu chưa có binding, mã hiện tại dùng luồng Gemini cũ.
- Giao diện quản trị vẫn hiển thị lựa chọn Gemini cũ. Model thực tế được hiển thị trong kết quả **Kiểm tra kết nối & thử chat** hoặc dưới câu trả lời trong cửa sổ chat.
- Workers AI Free có 10.000 Neurons/ngày, đặt lại lúc 00:00 UTC. Số lượt hỏi phụ thuộc model và độ dài dữ liệu. Xem [bảng giá Cloudflare](https://developers.cloudflare.com/workers-ai/platform/pricing/).

## Vị trí mã

- `app-ai.js` — giao diện chat và trang quản lý AI.
- `worker/src/index.js` — mã Worker, gồm luồng Workers AI và Gemini dự phòng khi chưa có binding.
- `worker_src_index.js` — bản cũ ở thư mục gốc; khi cập nhật Worker, dùng `worker/src/index.js`.
- `app-report.js`, `app-core.js`, `app-hr.js` — dữ liệu và báo cáo Dashboard.

## Vận hành và kiểm thử

1. Mở **Quản trị → Quản lý AI Assistant**.
2. Kiểm tra URL Worker và bấm **Kiểm tra kết nối & thử chat**.
3. Kết quả mong đợi là **Chat OK** với model `@cf/google/gemma-4-26b-a4b-it`.
4. Mở **Trợ lý AI** và thử một câu hỏi về báo cáo đang xem.

## Khi cập nhật Worker

- Dùng mã tại `worker/src/index.js` và triển khai lên Worker `pv-cc-ai`.
- Bản triển khai cần giữ binding Workers AI tên `AI`. Nếu dùng Wrangler, cấu hình tương ứng là:

```toml
[ai]
binding = "AI"
```

- Giữ các cấu hình hiện có của Worker khi cập nhật manifest. Commit GitHub và triển khai Cloudflare là hai bước riêng.
- Sau khi triển khai, chạy lại kiểm tra trên Dashboard và xác nhận model trả lời.

## Ghi chú xử lý lỗi

- **Gemini 400 – User location is not supported**: đã gặp khi gọi từ Cloudflare Worker. Workers AI là đường gọi thay thế hiện đang dùng khi có binding `AI`.
- **429 / hết hạn mức**: kiểm tra mức sử dụng Workers AI trong Cloudflare. Hạn mức Free tính theo Neurons, không theo số câu hỏi cố định.
- **Vẫn hiện Gemini trong kết quả chat**: kiểm tra bản Worker đang chạy và binding `AI` của bản triển khai.
- **Worker online nhưng chat lỗi**: kiểm tra kết quả thử chat; trạng thái online chỉ xác nhận Worker phản hồi.
