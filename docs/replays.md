# Bước 11 · Lịch sử thi đấu và replay 3D trên PC

## Lưu trận và xem lại

- **LAN** · Khi máy nhận kết quả, game tự lưu một bản theo vị trí của người chơi. Sau trận, mở **Lịch sử** trong phòng chờ. Nếu chủ phòng dừng sớm hoặc bạn rời trận qua menu, game lưu phần đã nhận và đánh dấu **Dừng sớm**. Chỉ đếm ngược rồi hủy sẽ không tạo kết quả.
- **Tập luyện** · Chơi vài giây, nhấn **Esc → Lưu replay**. Khi thấy thông báo đã lưu, chọn **Lịch sử** ngay trong menu. Sân tập giữ nguyên trong lúc xem. Mỗi lần lưu tạo một bản. **B** chỉ đặt lại bóng, **Tập lại** bắt đầu bản ghi mới.
- **Sảnh** · Mở **Lịch sử** để lọc tất cả trận, LAN hoặc tập luyện. Tỉ số luôn theo thứ tự Đỏ – Xanh. Thắng hoặc thua tính từ đội của bạn. H1 là tỉ số sau hiệp đầu. Kết quả cũ không còn replay có nhãn **Chỉ kết quả**.
- **Phòng chờ** · Bạn vẫn kết nối với phòng khi xem. Nếu chủ phòng bắt đầu trận mới, trình phát đóng để đưa bạn vào sân.

![Danh sách trận trên máy tính](../assets/previews/step11-history.png)

[Menu lưu buổi tập](../assets/previews/step11-practice.png) · [Góc máy toàn sân](../assets/previews/step11-wide.png)

## Điều khiển

| Trong replay | Thao tác |
| --- | --- |
| Space | Phát, tạm dừng hoặc phát lại từ đầu khi đã hết |
| ← và → | Lùi hoặc tiến 5 giây |
| Kéo thanh thời gian | Tua đến thời điểm bất kỳ |
| Chấm đỏ hoặc xanh | Xem từ 3 giây trước bàn thắng của đội tương ứng |
| 0,5×, 1×, 2× | Chọn tốc độ phát |
| Toàn sân, Theo bóng, Theo cầu thủ | Chọn góc máy. Cuộn chuột trên sân để điều chỉnh khoảng cách |
| Esc | Trở về lịch sử. Nhấn lần nữa để đóng danh sách |

Trong trận, **Space** vẫn tắc bóng. **D** sút, **S** chuyền hoặc đổi người tùy chế độ, **D + F** PowerShot, **D + Z** cứa lòng và **D + X** lốp bóng. Lựa chọn FO4, WASD và cấu hình phím riêng được giữ qua lần nâng cấp này.

![Trình phát replay 3D](../assets/previews/step11-replay.png)

## Dữ liệu và giới hạn

| Thành phần | Thiết lập hiện tại |
| --- | --- |
| Nhịp trận và nhịp ghi | Mô phỏng 60 Hz, lấy khoảng 20 mẫu/giây. Khi tập, ghi thêm lúc thay đổi tỉ số |
| Lịch sử | Tối đa 50 kết quả theo thời điểm lưu, 5 replay mới nhất có dữ liệu phát |
| Thời lượng | LAN gồm hai hiệp 3 phút, bỏ đếm ngược và thời gian nghỉ. Khi tập, giữ tối đa 6 phút hình ảnh gần nhất. Đồng hồ thống kê buổi tập chỉ tính thời gian bóng sống theo đồng hồ sân tập |
| Nén | Gzip bằng API có sẵn khi trình duyệt hỗ trợ. Nếu không, lưu dữ liệu gốc |
| Mất mạng | Khoảng trống trên 0,5 giây được rút ngắn, ghi chú trong danh sách. Không dựng lại bàn thắng bị bỏ lỡ khi mất mạng |
| Tài nguyên | Cache 4 tệp GLB gồm sân Hà Nội, tiền đạo, hậu vệ và thủ môn theo tên, phiên bản và mã SHA-256 |

Trong một trận mô phỏng đủ 6 phút, hiệp 1 kết thúc 1–2 và tỉ số cuối trận là 5–6. 11 mốc bàn thắng khớp với dữ liệu mô phỏng. Dữ liệu thô chiếm 16.865.915 byte, bản gzip chiếm 3.153.058 byte. Kích thước thực tế phụ thuộc diễn biến trận.

Mỗi trình duyệt giữ dữ liệu riêng theo giao thức, tên máy và cổng. Mở bằng `localhost` và mở bằng IP LAN trên cùng máy sẽ thấy hai kho khác nhau. Không có đồng bộ đám mây. Trên PC dùng chung, người cùng dùng hồ sơ trình duyệt đó có thể thấy tên cầu thủ và các trận đã lưu. Đóng tab giữa trận hoặc trước khi ghi xong có thể làm mất bản ghi.

Nếu IndexedDB bị chặn hoặc hết dung lượng, game giữ bản mới trong bộ nhớ của trang và cảnh báo trong Lịch sử. Hãy xem trước khi chuyển trang, tải lại hoặc đóng tab. Nếu tab cũ chặn nâng cấp, đóng tab cũ rồi tải lại trang sau khi xem xong.

Mỗi lần vào sân, game kiểm tra danh mục mẫu trên máy chủ. Bản trùng khớp lấy từ IndexedDB. Mẫu lỗi khi đọc hoặc giải mã được tải lại một lần. Trên HTTP LAN thiếu Web Crypto, game đối chiếu mã phiên bản từ máy chủ, kiểm tra phần đầu và độ dài GLB rồi thử giải mã. Cần kết nối máy chủ để mở game và lấy danh mục. Cache 3D không cung cấp chế độ ngoại tuyến.

**Xóa cache 3D** trong Lịch sử hoặc [quản trị máy chủ](http://localhost:3000/admin) chỉ xóa mẫu 3D của địa chỉ hiện tại trên trình duyệt này. Hồ sơ, thiết lập, replay, các tệp Blender và dữ liệu máy khác vẫn còn. Mở sân lần sau để nạp lại.

## Mã nguồn

| Hạng mục | Tệp |
| --- | --- |
| Nâng cấp IndexedDB từ v1 lên v2, giới hạn lưu, xử lý thiếu dung lượng | [profile.ts](../client/src/profile.ts), [archive.ts](../client/src/archive.ts) |
| Ghi trạng thái, nén, tìm khung hình theo thời gian, nội suy tiếp xúc bóng | [recording.ts](../client/src/recording.ts), [interpolate.ts](../client/src/interpolate.ts), [sync.ts](../client/src/sync.ts) |
| Sảnh, tập luyện, đăng ký kết quả LAN | [lobby.ts](../client/src/lobby.ts), [training.ts](../client/src/training.ts), [periods.ts](../client/src/periods.ts) |
| Danh sách, trình phát, phím tắt | [library.ts](../client/src/library.ts), [viewer.ts](../client/src/viewer.ts), [library.css](../client/src/library.css), [icons.ts](../client/src/icons.ts), [training.css](../client/src/training.css), [style.css](../client/src/style.css) |
| Góc máy và đặt lại hiệu ứng khi tua | [pitch.ts](../client/src/pitch.ts), [poseLayer.ts](../client/src/poseLayer.ts) |
| Cache và phiên bản mẫu | [modelCache.ts](../client/src/modelCache.ts), [http.ts](../server/http.ts), [characters.ts](../client/src/characters.ts), [admin.ts](../client/src/admin.ts) |
| Kiểm thử | [recording.test.ts](../tests/recording.test.ts), [replay.spec.ts](../tests/replay.spec.ts), [periods.spec.ts](../tests/periods.spec.ts), [lan.spec.ts](../tests/lan.spec.ts) |

Replay dùng trạng thái của máy chủ nhận qua kết nối hiện có, trước dự đoán vị trí trên máy chơi. Bản ghi không kèm mã nối lại, lệnh phím hay thông tin kết nối. Trình phát dùng sân 3D hiện tại và giải mã các mẫu sát vị trí tua. Đồ họa và tư thế có thể khác đôi chút khi đổi phiên bản mẫu hoặc mức chất lượng. Replay không phải tệp video.

## Checklist kiểm thử

```powershell
npm run build
$env:TEST_LAN='1'
npm test -- --maxWorkers=1
npm run test:ui -- --workers=1
```

- [ ] Tập tự do, dùng D + F, B, S rồi lưu. Tua qua điểm đặt lại bóng, kiểm tra bóng, động tác chân và vệt sút. Đóng trình phát, tiếp tục tập và thử lại các phím.
- [ ] Chọn Đấu với máy. Lưu sau hơn 6 phút, kiểm tra phần cuối, tên người chơi, thời lượng và tỉ số. Tập lại và xác nhận bản cũ còn trong danh sách.
- [ ] Kết nối sáu PC theo [hướng dẫn LAN](./lan-pc.md). Chơi đủ hai hiệp, đối chiếu tỉ số H1 và cuối trận, tên cầu thủ, góc nhìn đúng vị trí cùng các mốc bàn thắng trên từng máy.
- [ ] Cho một máy mất mạng vài giây rồi kết nối lại. Kiểm tra replay không kéo cầu thủ xuyên sân. Dừng sớm một trận khác, kiểm tra nhãn và phòng chờ.
- [ ] Mở lại sau khi tải trang. Kiểm tra trận thứ 6 làm bản cũ nhất chỉ còn kết quả, trận thứ 51 thay thế kết quả cũ nhất.
- [ ] Xóa cache, mở sân rồi mở Đội hình. Kiểm tra bốn GLB tải lần đầu và không tải lại nếu mẫu chưa đổi. Xóa riêng cache lần nữa rồi kiểm tra lịch sử và cấu hình phím.
- [ ] Thử khi trình duyệt chặn IndexedDB hoặc đầy bộ nhớ. Kiểm tra thông báo lưu tạm và phát lại trước khi đóng trang.
