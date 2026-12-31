# Bước 10 · Trải nghiệm LAN trên PC

[Mở sân tập](http://localhost:3000/training) · [Sảnh](http://localhost:3000) · [Máy chủ](http://localhost:3000/admin) · [Cách sút](./shots.md)

![Menu Esc trên máy tính](../assets/previews/step10-options.png)

[Chỉnh phím](../assets/previews/step10-keys.png) · [Theo dõi máy chủ](../assets/previews/step10-admin.png)

## Chơi trên máy tính

- **Esc** mở cài đặt. Mặc định dùng mũi tên, E tăng tốc, D sút, S chuyền, W chọc khe, A chuyền bổng hoặc xoạc, C rê sát, Space tắc bóng và R dùng kỹ năng. Nhấn D nhanh để chạm nhanh, D lúc bóng bổng để volley. D + F là PowerShot, D + Z cứa lòng và D + X lốp bóng. Trong LAN mỗi người giữ một vị trí, S chỉ đổi người ở Tập tự do.
- Trong **Tùy chỉnh phím**, chọn thao tác rồi nhấn phím thay thế. Chấp nhận A–Z, 0–9, mũi tên, Space và Shift. Bấm Esc để hủy thao tác gán. Để hoán đổi hai phím đang dùng, chuyển một thao tác sang phím trống trước. Mặc định khôi phục sơ đồ đang chọn. Hai sơ đồ lưu riêng trong IndexedDB theo địa chỉ máy chủ.
- **Đồ họa 3D** có ba mức. Tự động bắt đầu ở 80%, giảm độ phân giải 3D khi khung hình chậm và nâng lại khi ổn định. Ưu tiên FPS bắt đầu ở 58%, tắt viền phụ và điều chỉnh trong khoảng 48–67%. Sắc nét giữ 100% độ phân giải mục tiêu. Mỗi mức có [giới hạn số điểm ảnh riêng](./training-performance.md). Văn bản và bảng tỉ số vẫn theo độ phân giải giao diện. Tải lại sân tập hoặc vào trận tiếp theo để áp dụng thay đổi về khử răng cưa và độ phân giải cỏ.
- **F3** hoặc tùy chọn Hiệu năng bật bảng đo tại máy đang chơi. Đồ thị là thời gian dựng hình trung bình từng khoảng 0,25 giây. Cột cao biểu thị khung hình mất nhiều thời gian hơn. Xem [ảnh hai trình duyệt chia sẻ GPU phần mềm](../assets/previews/step10-lan.png). Hai máy trong cùng phòng có thể chọn mức đồ họa khác nhau.
- Mở menu khi chơi LAN sẽ nhả lệnh điều khiển. Trận đấu vẫn chạy. Nếu mất kết nối, giữ trang mở để máy tự vào lại đúng vị trí trong thời gian giữ chỗ.
- Trên màn hình cảm ứng có cần di chuyển, chạy, chuyền, sút, tắc bóng. Chạm vào thẻ kỹ năng hoặc PowerShot để kích hoạt. Bàn phím PC vẫn là cách điều khiển chính.

## Đọc chỉ số

| Chỉ số | Ý nghĩa |
|---|---|
| FPS, 3D, lượt vẽ | Tốc độ hiển thị, tỉ lệ độ phân giải 3D và số lệnh vẽ của WebGL trong khung gần nhất. |
| Kích thước, khối, texture | Kích thước bộ đệm hình 3D theo pixel và số hình học, ảnh bề mặt WebGL đang quản lý. |
| Bộ nhớ JS | Ước lượng vùng nhớ JavaScript nếu trình duyệt hỗ trợ. Số này không bao gồm toàn bộ bộ nhớ của tab, GPU hoặc hệ thống. |
| Ping | Thời gian một gói thăm dò đi và về, cập nhật định kỳ. |
| Dao động | Sai lệch đã làm mượt giữa khoảng cách thời gian nhận và khoảng cách theo nhịp mô phỏng. |
| Đệm | Thời gian trễ để nội suy bóng và cầu thủ từ xa. Khởi đầu 75 ms, thích nghi trong 55–120 ms. |
| Xác nhận | Từ lúc trình duyệt gửi lệnh mới nhất đã được xác nhận đến khi nhận trạng thái có số thứ tự tương ứng. Không bao gồm thời gian hiển thị của màn hình. |
| Trang quản trị | Thống kê tổng hợp phòng, trận, người đã vào phòng, kết nối, nhịp máy chủ, lượng dữ liệu trạng thái và lượt bỏ qua khi nghẽn. Chỉ có trên localhost của máy chủ, cập nhật mỗi 2 giây. |

## Cách đồng bộ

1. Máy chủ chạy 60 bước mỗi giây và gửi 20 trạng thái mỗi giây. Trình duyệt mới chọn giao thức WebSocket `phui.compact.v1`. Mỗi gói giữ đủ dữ liệu của cả tám cầu thủ, dùng mảng theo thứ tự cố định và giữ nguyên số thực. Máy cũ không chọn giao thức tiếp tục nhận JSON dạng đối tượng. Mỗi phòng chỉ mã hóa một lần cho mỗi định dạng có người dùng.
2. Gói tự chứa toàn bộ trạng thái nên kết nối chậm có thể bỏ qua bản cũ khi hàng gửi vượt 8 KiB với định dạng mới. Khi có hơn ba lệnh chờ, máy chủ ưu tiên bỏ lệnh điều hướng cũ, giữ các thao tác dùng một lần và lệnh đang tích lực trong hàng đợi giới hạn 12 lệnh.
3. Trình duyệt dự đoán bước chạy của chính mình, đối chiếu số thứ tự máy chủ đã xử lý và áp dụng lại các lệnh còn chờ. Khi người chơi liên tục giữ bóng, phần hiển thị bù vị trí bóng theo chân với giới hạn 1,15 m. Khi sút, chuyền, tranh chấp hoặc bóng chết, máy chủ quyết định vị trí bóng.
4. Bộ đệm thích nghi theo biến động thời gian gói đến. Không tua ngược khi tăng đệm hoặc dự đoán vượt trạng thái mới nhất của đối phương. Các mốc đổi hiệp, vào lại phòng hoặc chuyển trạng thái thủ môn đặt lại bộ đệm.
5. Những phần cùng khung xương và chỉ khác màu được gộp thành một bề mặt có màu từng đỉnh và một lớp viền. Giữ đường vẽ riêng cho các mẫu không tương thích. Sân cỏ được vẽ theo từng nhóm nét khi khởi tạo.

## Đo trên máy phát triển

| Kịch bản | Kết quả |
|---|---|
| Sáu cầu thủ di chuyển theo cùng một kịch bản trong 30 s | 600 trạng thái, từ 2.182.644 xuống 1.441.495 byte cho mỗi máy. Tổng dữ liệu trạng thái gửi cho sáu máy giảm 34%, từ 426,3 xuống 281,5 KiB/s. Đã đối chiếu toàn bộ các trường sau giải mã. |
| Sáu kết nối gửi 600 lệnh mỗi máy | 3.600 lệnh, trung vị 46,9 ms, phân vị 95 là 64,7 ms, phân vị 99 là 68 ms. Tính đến bản phản hồi đầu tiên đã xác nhận hoặc vượt số thứ tự lệnh. |
| Trận đầy đủ hai hiệp, sáu kết nối | 1–1. Cùng 7.699 bản trạng thái, 46.194 lượt gửi, không có lượt bỏ qua do nghẽn, về sảnh sau 385,06 s. |
| Chromium chạy ẩn, sân tập 1280×720, giữ →, kích hoạt R và lấy mẫu 8 s | FPS trung bình từ 18,45 lên 30,58. Trung vị thời gian khung hình từ 50 xuống 33,3 ms. Phân vị 95 từ 83,4 xuống 66,6 ms. Lần đo lặp lại bằng `npm run bench:render` đạt 30,05 FPS. Các lần đo đều hạ bộ đệm 3D xuống 614×345 vào cuối phép đo. |

Các phép đo mạng trên cùng máy dùng sáu kết nối WebSocket qua địa chỉ LAN. Dữ liệu ghi nhận là số byte nội dung JSON, chưa tính tiêu đề WebSocket, TCP hoặc lưu lượng chiều ngược lại. Phép đo xác nhận lệnh tách riêng khỏi WebGL. Trong quá trình thử hai cửa sổ cùng dùng bộ dựng hình phần mềm khi máy chịu tải, có lúc chỉ số xác nhận trên màn hình vượt 100 ms. Cần đo lại với sáu máy riêng và mạng thực tế để đánh giá độ trễ người chơi cảm nhận. Chưa xác nhận mục tiêu 60 FPS trên laptop.

**Kiểm thử tự động** gồm 94 bài mô phỏng, giao thức và tài nguyên cùng 12 kịch bản trình duyệt. Ở lượt chạy chung cuối, 11 kịch bản qua và một cửa sổ LAN mất kết nối khi máy chịu tải. Chạy riêng kịch bản LAN cùng cấu hình đã qua, bao gồm mất kết nối có chủ đích, nối lại đúng vị trí và trở về sảnh. Nếu máy dùng chung GPU phần mềm cho hai cửa sổ, cần phân biệt tải cục bộ với nghẽn Wi-Fi.

## Chạy kiểm tra

Chạy từng lệnh riêng tại thư mục gốc. Tránh chạy đồng thời bài đo độ trễ với công việc nặng trên cùng máy.

```powershell
npm.cmd run build
npm.cmd run bench:render
npm.cmd run bench:lan
npm.cmd run bench:latency
$env:TEST_LAN = '1'
npm.cmd test -- --maxWorkers=1
npm.cmd run test:ui -- --workers=1
npm.cmd run test:match
```

- [ ] Trên máy chủ, mở localhost và tạo phòng. Trên năm máy khác, mở liên kết phòng cùng địa chỉ LAN, chọn vị trí và sẵn sàng. Kiểm tra mỗi bên có ba cầu thủ người và một thủ môn AI.
- [ ] Trên từng PC, bật F3 sau khi giao bóng. Quan sát FPS, ping, độ dao động và xác nhận khi dẫn bóng, đổi hướng, sút và bị cản. Nếu FPS thấp, thử Ưu tiên FPS. Nếu FPS ổn định nhưng ping và độ dao động cao, kiểm tra đường truyền.
- [ ] Mở Esc khi đang chạy. Cầu thủ nhả lệnh và những người khác tiếp tục thi đấu. Gán thử K thay D, kiểm tra K + F, K + Z, K + X, đổi sơ đồ, tải lại sau khi về sảnh rồi khôi phục phím mặc định.
- [ ] Thử rút mạng một máy trong vài giây, nối lại và kiểm tra vị trí, tỉ số, pha chạm bóng, thời gian hồi kỹ năng, đá biên, giờ nghỉ và màn hình kết quả.
- [ ] Đối chiếu nhịp 60 Hz và số kết nối tại trang quản trị. Thử từ một máy khác và xác nhận trang cùng API thống kê chỉ mở được từ máy chủ.

## Nơi chỉnh mã

| Thành phần | Tệp |
|---|---|
| Định dạng, nhận và gửi gói | [compact](../shared/compact.ts), [network](../server/network.ts), [socket](../client/src/socket.ts) |
| Lệnh và nội suy | [match](../server/match.ts), [timing](../client/src/timing.ts), [sync](../client/src/sync.ts) |
| Phím, hiển thị và lưu | [preferences](../client/src/preferences.ts), [controls](../client/src/controls.ts), [profile](../client/src/profile.ts), [training](../client/src/training.ts), [CSS](../client/src/training.css), [skillHud](../client/src/skillHud.ts), [meter](../client/src/meter.ts) |
| WebGL | [pitch](../client/src/pitch.ts), [toon](../client/src/toon.ts), [arena](../client/src/arena.ts) |
| Theo dõi máy chủ | [admin](../client/src/admin.ts), [style](../client/src/style.css), [http](../server/http.ts), [rooms](../server/rooms.ts) |
| Đo và kiểm thử | [WebGL](../scripts/bench-render.ts), [kích thước](../scripts/bench-lan.ts), [độ trễ](../scripts/test-latency.ts), [hai hiệp](../scripts/test-match.ts), [mô phỏng](../tests/performance.test.ts), [sân tập](../tests/training.spec.ts), [sảnh](../tests/lobby.spec.ts), [LAN](../tests/lan.spec.ts), [lệnh npm](../package.json) |
