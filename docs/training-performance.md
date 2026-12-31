# Hiệu năng phút đầu ở sân tập

## Kiểm tra trên máy chơi

1. Dùng một tab Chrome, mở thẳng `/training`. Ghi lại độ phân giải, mức thu phóng và mục **Esc → Đồ họa 3D**. Chọn **Tự động** cho lượt đầu, tải lại nếu vừa đổi mức.
2. Mở trình quản lý tác vụ Chrome bằng **Shift + Esc**. Ghi bộ nhớ của tab sân tập và tiến trình GPU trước, ngay sau khi vào sân và ở giây 15, 30, 60. Tiến trình GPU có thể phục vụ nhiều tab. Có thể đối chiếu riêng RAM toàn máy trong Windows Task Manager.
3. Bật **F3**, quan sát FPS, kích thước bộ đệm 3D, số khối, số texture và bộ nhớ JS nếu trình duyệt cung cấp. Nhấn **S** khi đội đỏ cần giao bóng. Lặp lại với **Ưu tiên FPS** nếu bị khựng.
4. Khi bộ nhớ tăng nhanh đến mức máy gần treo, đóng tab sớm. Không cần chờ hết phút.

Nếu bộ nhớ JS tăng qua nhiều lần vào sân, so sánh các đối tượng còn được giữ sau khi thoát trận. Nếu JS ổn định nhưng bộ nhớ GPU tăng, kiểm tra độ phân giải, thiết bị dựng hình trong `chrome://gpu` và số tài nguyên WebGL. Nếu cả hai đều ổn định, đối chiếu thêm các tiến trình khác trong Windows. Chỉ số RAM toàn máy không đủ để quy toàn bộ phần tăng cho tab game.

## Đối chứng trên Chrome ở 1920×1080

Thử trên Windows với Chrome 159, NVIDIA GeForce GTX 750 Ti, mức Tự động. Mỗi lượt mở một tab với hồ sơ tạm mới. Bản build Cloudflare chạy trên máy cục bộ để loại trừ thời gian tải qua Internet.

- **Bản cũ `352ceed`**. Bộ nhớ riêng của tiến trình GPU tăng từ 79 lên 1.580 MiB trong khoảng 1,8 giây, trước khi sân sẵn sàng. Tổng của trình duyệt, ba tiến trình trang và GPU đạt 1.810 MiB. Công cụ tự dừng ở mẫu này nên chưa biết đỉnh thực tế.
- **Bản đối chứng**. Giữ nguyên bản cũ, chỉ bỏ hai lần gọi `ctx.fill(groups[…])` trong vòng lặp tạo cỏ. Vẫn tạo 225.000 hình lá cỏ, dùng cùng Canvas 4096×2048 và tải cùng ảnh sảnh. Tiến trình GPU dùng 559 MiB ở khoảng 1,8 giây. Game vào sân sau 1.802 ms. Trong 15 giây tiếp theo tổng bộ nhớ riêng đạt đỉnh 913 MiB.
- **Bản tối ưu**. Giao diện sân hiện sau 947 ms. Trong một phút đo, bộ nhớ riêng cao nhất quan sát được của tiến trình GPU là 657 MiB. Tổng của năm tiến trình đạt đỉnh 850 MiB, sau đó giảm còn 617 MiB ở mẫu ghi ra gần cuối lượt. FPS trung bình từng khoảng 5 giây dao động từ 57,6 đến 60. Bộ đệm 3D tăng từ 1306×734 lên 1632×918, còn giao diện dùng khung nhìn 1920×1080. Có 27 texture và 126 bộ đệm WebGL từ giây 15 đến giây 60.

Đối chứng cho thấy thao tác tô các nhóm lá cỏ phân bố khắp mặt sân là nguồn tăng bộ nhớ lớn trên cấu hình này. Bản mới giữ họa tiết cỏ bằng cách tạo ảnh trước. Cả ba lượt đều dùng `PrivateMemorySize64` của các tiến trình được theo dõi. Đây là bộ nhớ riêng đã cấp phát, khác với RAM vật lý toàn máy và VRAM. Thời gian đo của ba lượt khác nhau vì bản cũ chạm ngưỡng dừng. Kết quả không xác định được chính xác mức tăng 6 GB toàn hệ thống.

## Đối chứng bổ sung với GPU phần mềm

Mỗi lượt chạy một tab Chromium mới, Windows, ANGLE SwiftShader, 1280×720, mức Tự động, không giới hạn mạng giả lập. Lượt cũ dùng mã `352ceed`. Lượt sau đo trước khi tinh chỉnh việc làm tròn độ phân giải và cập nhật thanh kỹ năng khi GPU bận. Mốc 60 giây tính từ lúc đã vào sân và nhấn S. Tác vụ khởi động và bộ nhớ được theo dõi ngay từ lúc tải trang.

| Chỉ số | Trước | Sau |
| --- | ---: | ---: |
| Đỉnh tổng bộ nhớ riêng của trình duyệt, tiến trình trang và GPU | 443 MiB | 294 MiB |
| Thời điểm gửi khung 3D đầu tiên khi bảng điều khiển đã hiện | 1.462 ms | 712 ms |
| Tác vụ dài nhất trên luồng chính khi vào sân | 1.093 ms | 644 ms |
| Thời gian đến khi Playwright xác nhận giao diện hiện | 2.775 ms | 2.014 ms |
| Số lần gán chiều rộng cho hai canvas sau 60 giây | 9 | 4 |
| Bộ nhớ JS còn lại sau thu gom cuối lượt | 11,1 MiB | 11,5 MiB |
| Bộ nhớ dữ liệu nền của JS sau thu gom | 13,6 MiB | 10,4 MiB |

Bộ nhớ riêng đo qua `PrivateMemorySize64`, lấy mẫu khoảng 250 ms một lần trên ba PID của phiên Chromium thử nghiệm. Đỉnh có thể rơi giữa hai mẫu. Phép đo không bao gồm toàn bộ bộ nhớ chia sẻ, VRAM hoặc RAM vật lý của Windows. Thời điểm gửi khung lấy ở đầu bước vẽ lớp chỉ báo sau WebGL, trước khi màn hình thực sự hiển thị. Mỗi bản được đo một lượt đối chứng, diễn biến bot và thời gian thu gom bộ nhớ có thể khác nhau. Chưa tái hiện được mức tăng RAM toàn máy từ 6 lên 12 GB.

## Thay đổi

- Tạo sẵn ảnh cỏ và vạch sân WebP. Tránh dựng đến 225.000 lá cỏ bằng Canvas khi vào trận và bỏ tải ảnh nền sảnh khi mở thẳng sân tập.
- Dùng chung dữ liệu hình học của cùng mẫu cầu thủ. Tách màu áo, xương và hoạt ảnh từng người. Chia nhỏ việc khởi tạo đội hình, giới hạn một worker giải nén Draco.
- Giới hạn vòng vẽ ở 60 Hz, tối đa hai khung đang chờ GPU trong vòng lặp. Vẫn lấy lệnh và chạy mô phỏng khi phải bỏ khung. Chỉ lưu nền sân sau khi camera ổn định. Giải phóng bộ đệm cũ khi đổi kích thước.
- Lưu replay thành các đoạn 100 mẫu, giữ định dạng cũ, tần số 20 Hz và cửa sổ 6 phút.

| Mức | Tỉ lệ khởi điểm trên mỗi chiều | Trần số pixel 3D trước khi nhân tỉ lệ | Trần pixel lớp chỉ báo | Ảnh cỏ trên PC ở DPR ≥ 1 |
| --- | ---: | ---: | ---: | --- |
| Ưu tiên FPS | 58% | 1,25 triệu | 1,5 triệu | 2048×1024 |
| Tự động | 80% | 1,5 triệu | 2,1 triệu | 2048×1024 |
| Sắc nét | 100% | 3,6 triệu | 3,6 triệu | 4096×2048 |

Các ngưỡng nằm trong [renderBudget.ts](../client/src/renderBudget.ts). Chế độ Tự động có thể hơi mềm hình lúc đầu. Khi FPS ổn định, game tăng dần độ phân giải. Mức Sắc nét tốn bộ nhớ hơn. Đổi mức có hiệu lực ngay với tỉ lệ dựng hình, tải lại sân để thay đổi khử răng cưa và ảnh cỏ.

## Chạy lại

Chạy từ thư mục gốc với Google Chrome hoặc Chromium của Playwright đã cài trong môi trường kiểm thử.

```sh
npm run cf:build
npm run bench:training -- 60 1920 chrome
npm run bench:training -- 60 1280
```

Hai tham số đầu là số giây và chiều rộng khung nhìn 16:9. Tham số `chrome` chọn bản Google Chrome đã cài. Nếu bỏ qua, công cụ dùng Chromium của Playwright. Trên Windows công cụ dừng phiên đo nếu tổng bộ nhớ riêng vượt 1.500 MiB hoặc máy còn dưới 240 MiB RAM trống. Chỉ chạy `npm run build:turf` khi thay đổi hoa văn hoặc vạch sân. Lưu cả hai ảnh WebP cùng mã nguồn để Cloudflare build trực tiếp.
