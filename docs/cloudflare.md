# Sân phủi Hà Nội trên Cloudflare

[Chơi trực tuyến](https://san-phui-ha-noi-3v3.dungtiennguyen140602.workers.dev/) · [Tập luyện](https://san-phui-ha-noi-3v3.dungtiennguyen140602.workers.dev/training) · [Đội hình](https://san-phui-ha-noi-3v3.dungtiennguyen140602.workers.dev/characters)

## Chơi qua Internet

1. Mở game trên PC, chọn tên rồi bấm **Tạo phòng**.
2. Chọn **Mời bạn** để gửi liên kết hoặc mã QR. Người chơi cũng có thể chọn **Vào phòng** rồi nhập mã 4 số. Mỗi phòng có tối đa 6 người. Không cần cùng Wi-Fi.
3. Chọn vị trí và kỹ năng, bấm **Sẵn sàng**. Chủ phòng bấm **Bắt đầu**. Máy điều khiển thủ môn và các chỗ còn trống.
4. Dùng phím mũi tên, E, S, D và các tổ hợp sút như bản LAN. Nhấn **F3** để xem FPS và độ trễ. Mở **Lịch sử** sau trận để xem replay.

Game công khai trên `workers.dev`. Mã phòng chỉ dùng để vào phòng. Bất kỳ ai biết mã đều có thể vào khi còn chỗ và trận chưa bắt đầu. Không dùng thông tin riêng tư làm tên cầu thủ.

## Kiến trúc

- [Cấu hình Wrangler](../wrangler.jsonc) triển khai một Worker tên `san-phui-ha-noi-3v3` với [Workers Static Assets](https://developers.cloudflare.com/workers/static-assets/binding/). Giao diện và WebSocket dùng chung tên miền. Mỗi phòng có một [Durable Object](https://developers.cloudflare.com/durable-objects/examples/websocket-server/) mang tên lớp `FootballRoom`. Không cần dự án Pages riêng.
- [Worker](../cloudflare/worker.ts) nhận kết nối WSS cùng nguồn qua `/ws?room=1234` và định tuyến theo mã phòng. Mô phỏng chạy theo đồng hồ máy chủ với nhịp mục tiêu 60 Hz, gửi trạng thái 20 Hz. Khi chỉ xem sảnh chính hoặc tập luyện, trình duyệt không mở kết nối phòng.
- [Máy chủ chung](../server/rooms.ts) xử lý vào phòng, đổi vị trí, kỹ năng, sẵn sàng, trận đấu và giữ chỗ 15 giây khi mất mạng. Phòng nằm trong RAM, có thể mất khi Worker khởi động lại hoặc triển khai bản mới. Nên cập nhật khi không có trận đang chơi.
- Lịch sử, replay, thiết lập và cache mô hình lưu trong trình duyệt, riêng từng địa chỉ web. Bản trực tuyến không đọc dữ liệu của `localhost` hoặc địa chỉ IP LAN.
- [Bước chuẩn bị tài nguyên](../scripts/cloudflare-assets.ts) kiểm tra SHA-256 của ba cầu thủ, sao chép sân Hà Nội, danh mục và Draco vào `dist/cloudflare`. Chỉ triển khai bản web và các GLB đã dựng. Chạy Blender trên PC khi cần thay đổi tài nguyên. Các đường dẫn `/admin`, `/api/lan` và `/api/blender` công khai trả về 404.
- [Định mức Durable Objects](https://developers.cloudflare.com/durable-objects/platform/pricing/) phụ thuộc gói Cloudflare. WebSocket đang mở trong phòng giữ đối tượng hoạt động. Khi chơi xong hãy rời phòng hoặc đóng tab. Theo dõi mức sử dụng trong Workers & Pages trên Cloudflare Dashboard.

## Tự động triển khai từ GitHub

Cấu hình [Workers Builds](https://developers.cloudflare.com/workers/ci-cd/builds/configuration/) trong **Settings → Build** của Worker `san-phui-ha-noi-3v3`. Thiết lập này nằm trên Cloudflare và chỉ hoạt động sau khi kết nối kho GitHub.

| Thiết lập | Giá trị |
| --- | --- |
| Repository | [AllMightNTD/football-game](https://github.com/AllMightNTD/football-game) |
| Production branch | `main` |
| Root directory | `/` |
| Build command | `npm run cf:build` |
| Deploy command | `npx wrangler deploy` |
| Non-production branch builds | Tắt |

Mỗi lần push hoặc merge vào `main` sẽ kích hoạt build sau khi kết nối. Cloudflare cài thư viện từ lockfile. Lệnh build kiểm tra TypeScript, dựng giao diện và đối chiếu các mô hình với danh mục. Nếu build lỗi, kiểm tra nhật ký trong **Deployments** trước khi thử lại. Không cần cài Blender trong CI.

Để kiểm tra sau khi triển khai, so sánh trường `commit` ở [release.json](https://san-phui-ha-noi-3v3.dungtiennguyen140602.workers.dev/release.json) với `git rev-parse origin/main` sau khi chạy `git fetch origin main`. Tệp này chỉ ghi mã Git mà môi trường CI cung cấp. Bản dựng thủ công không có mã CI sẽ không tạo tệp.

## Cập nhật thủ công và kiểm thử

Từ thư mục gốc, dùng Node.js tương thích với [package.json](../package.json). Trên máy mới, chạy `npm ci` rồi đăng nhập tài khoản có quyền quản lý Worker. Không đưa token hoặc thư mục `.wrangler` vào Git.

```powershell
npx wrangler whoami
# Nếu chưa có phiên đăng nhập
npx wrangler login --device --scopes account:read user:read workers_scripts:write
```

Chạy thử cục bộ trong hai cửa sổ PowerShell. Cửa sổ thứ nhất dùng `npm run cf:dev`. Cửa sổ thứ hai dùng `npm run cf:test`. Mở [127.0.0.1:8787](http://127.0.0.1:8787) để chơi thử. Dừng Wrangler bằng Ctrl+C.

```powershell
npm run cf:check
npm run cf:deploy
npm run cf:test -- https://san-phui-ha-noi-3v3.dungtiennguyen140602.workers.dev
```

- `cf:check` kiểm tra TypeScript và đóng gói thử. `cf:deploy` dựng lại bản online và triển khai lên Cloudflare. Chỉ dùng triển khai thủ công khi cần cập nhật ngoài luồng Git.
- [Bài kiểm thử](../scripts/test-cloudflare.ts) xác minh các trang, mã kiểm tra tài nguyên, chặn trang quản trị, sáu kết nối thật trong một phòng thử, lệnh điều khiển, đồng bộ, nối lại và dừng trận. Bài thử này chạy từ một máy.
- Xem lịch sử triển khai bằng `npx wrangler deployments list`. Có thể dùng mục Deployments trong Cloudflare Dashboard để quay lại phiên bản tương thích trước đó nếu đã có nhiều bản.
- Bản LAN tiếp tục dùng `npm run build` và `npm start`. Thư mục build LAN là `dist/client` và `dist/server`, tách khỏi bản online.
