# Test Case: Game đá bóng 3v3 3D phong cách Hà Nội

Tài liệu này bao phủ toàn bộ yêu cầu trong prompt gốc: luật chơi, điều khiển, kỹ năng, đồng bộ LAN, đồ họa, IndexedDB, pipeline Blender, giao diện admin, chất lượng code và tiêu chí nghiệm thu.

## 0. Quy ước

**Mã test case:** `[Nhóm]-[Số]`, ví dụ `PHY-001`.

**Mức ưu tiên:**
- **P0:** Chặn phát hành. Lỗi là không thể chơi hoặc mất dữ liệu.
- **P1:** Lỗi chức năng quan trọng, có workaround.
- **P2:** Lỗi UI, hiệu ứng, tiện ích.

**Môi trường test chuẩn:**
- Server: Node.js LTS (20 trở lên), chạy trên máy host có IP LAN, ví dụ `192.168.1.10`.
- Client: Chrome, Edge, Firefox bản mới nhất, Safari iOS và Chrome Android bản mới nhất.
- Blender: 4.x (phiên bản cụ thể ghi trong biên bản test).
- Mạng LAN: Wi-Fi 5 GHz và Ethernet. Giả lập mạng xấu bằng Chrome DevTools Network Throttling hoặc `tc netem` trên Linux.
- Dữ liệu test: spec nhân vật mẫu `character.spec.json` (3 preset: thủ môn, hậu vệ, tiền đạo).

**Điều kiện hoàn thành một test case:** Ghi kết quả Pass/Fail, kèm ảnh chụp, log server hoặc video nếu Fail.

---

## 1. Test Vật lý bóng (Unit, `/shared/physics`)

| ID | Mô tả | Các bước | Kết quả mong đợi | Ưu tiên |
|---|---|---|---|---|
| PHY-001 | Bóng đứng yên không di chuyển khi không có lực | Khởi tạo bóng vận tốc 0, chạy 60 tick | Vị trí không đổi | P0 |
| PHY-002 | Ma sát giảm vận tốc theo thời gian | Đặt vận tốc 10 m/s, chạy 120 tick, không va chạm | Vận tốc giảm dần, về gần 0, không âm | P0 |
| PHY-003 | Bóng nảy khi chạm tường biên | Bắn bóng vào tường với góc 45 độ | Vận tốc thành phần pháp tuyến đảo dấu, có hệ số nảy | P0 |
| PHY-004 | Bóng nảy khi chạm cột gôn | Bắn bóng vào cột gôn | Bóng nảy ra, không xuyên qua cột | P0 |
| PHY-005 | Bóng không xuyên qua tường ở tốc độ cao | Sút với vận tốc tối đa, nhiều lần | Không có tick nào bóng nằm ngoài sân | P0 |
| PHY-006 | Va chạm cầu thủ đẩy bóng | Cầu thủ chạy vào bóng đứng yên | Bóng nhận vận tốc theo hướng va chạm | P0 |
| PHY-007 | Sút mạnh đạt vận tốc tối đa, không vượt giới hạn | Tích lực đến tối đa | Vận tốc không vượt `MAX_KICK_SPEED` | P1 |
| PHY-008 | Tích lực Power Shot tăng theo thời gian giữ | Giữ nút 0,5 s, 1 s, 2 s | Lực tăng dần, dừng ở mức trần | P1 |
| PHY-009 | Cùng input và cùng trạng thái cho ra cùng kết quả (deterministic) | Chạy 1000 tick hai lần với seed giống nhau | Trạng thái cuối giống hệt nhau | P0 |
| PHY-010 | Bước thời gian cố định | Thay đổi FPS mô phỏng giả | Kết quả vật lý không đổi | P0 |

---

## 2. Phát hiện bàn thắng và luật trận (Unit, `/shared/rules`)

| ID | Mô tả | Các bước | Kết quả mong đợi | Ưu tiên |
|---|---|---|---|---|
| GOL-001 | Bóng hoàn toàn qua vạch gôn được tính bàn | Đặt bóng vượt vạch gôn, toàn thân | Đội đối phương +1 điểm | P0 |
| GOL-002 | Bóng chạm vạch gôn nhưng chưa qua hẳn | Bóng nằm trên vạch | Không tính bàn | P0 |
| GOL-003 | Bóng vào gôn rồi ra ngay | Bóng vào, quay lại trong cùng tick | Chỉ tính một bàn, không tính hai lần | P0 |
| GOL-004 | Sau bàn thắng, reset vị trí | Ghi bàn, quan sát vị trí | Bóng ở giữa sân, cầu thủ về vị trí xuất phát | P0 |
| GOL-005 | Có khoảng dừng sau bàn | Ghi bàn | Không nhận input di chuyển trong 2 giây | P1 |
| GOL-006 | Đồng hồ hiệp 1 chạy đúng 3 phút | Bắt đầu hiệp, đo thời gian | Hết giờ khoảng 180 s, sai số tối đa 0,1 s | P0 |
| GOL-007 | Nghỉ giữa trận 10 giây | Kết thúc hiệp 1 | Nghỉ đúng 10 s, sau đó bắt đầu hiệp 2 | P0 |
| GOL-008 | Đếm ngược 3 giây trước khi bắt đầu | Vào trận | Đếm 3, 2, 1, sau đó bắt đầu | P1 |
| GOL-009 | Kết quả trận đúng | Ghi nhiều bàn, kết thúc trận | Đội thắng, hòa hoặc thua đúng theo tỉ số | P0 |
| GOL-010 | Trận hòa | Tỉ số bằng nhau khi hết hiệp 2 | Hiển thị hòa, không có đội thắng | P1 |

---

## 3. Phòng, lobby và đội hình (Integration, `/server/rooms`)

| ID | Mô tả | Các bước | Kết quả mong đợi | Ưu tiên |
|---|---|---|---|---|
| ROM-001 | Tạo phòng sinh mã 4 chữ số | Host tạo phòng | Nhận mã 4 chữ số, không trùng phòng đang mở | P0 |
| ROM-002 | Tham gia phòng bằng mã | Người chơi nhập mã đúng | Vào được lobby | P0 |
| ROM-003 | Mã phòng sai | Nhập mã không tồn tại | Báo lỗi rõ ràng, không crash | P0 |
| ROM-004 | Phòng đầy (6 người) | Người thứ 7 vào | Từ chối, báo phòng đầy | P0 |
| ROM-005 | Lấp chỗ trống bằng bot | Chỉ có 4 người, bật bot | Đủ 6 vị trí, bot hoạt động | P1 |
| ROM-006 | Chọn đội | Người chơi chọn đội A hoặc B | Hiển thị đúng đội, không vượt quá 3 người mỗi đội | P0 |
| ROM-007 | Chọn kỹ năng trước trận | Mỗi người chọn 1 trong 3 kỹ năng | Lưu lựa chọn, không cho chọn 2 kỹ năng | P0 |
| ROM-008 | Host rời phòng | Host thoát giữa lobby | Chuyển quyền host hoặc giải tán phòng theo quy định | P1 |
| ROM-009 | Người chơi rời giữa trận | Một người thoát khi đang đấu | Bot thay thế hoặc trận tiếp tục, không crash | P0 |
| ROM-010 | Phòng được dọn sau khi kết thúc | Trận xong, mọi người rời | Phòng bị xóa khỏi bộ nhớ server | P1 |

---

## 4. Điều khiển (Client, Desktop)

| ID | Mô tả | Các bước | Kết quả mong đợi | Ưu tiên |
|---|---|---|---|---|
| INP-001 | WASD di chuyển | Nhấn từng phím | Cầu thủ di chuyển đúng hướng | P0 |
| INP-002 | Nhấn nhiều phím cùng lúc | Nhấn W và D | Di chuyển chéo, tốc độ chuẩn hóa | P1 |
| INP-003 | Space sút | Nhấn Space gần bóng | Bóng bay theo hướng nhìn | P0 |
| INP-004 | Shift sprint | Giữ Shift khi chạy | Tốc độ tăng, có hiệu ứng | P0 |
| INP-005 | Q/E/R/F kích hoạt kỹ năng | Nhấn từng phím | Đúng kỹ năng, đúng cooldown | P0 |
| INP-006 | Đổi phím trong menu | Đổi W thành phím khác | Phím mới hoạt động, phím cũ không | P1 |
| INP-007 | Phím đổi được lưu sau reload | Đổi phím, tải lại trang | Giữ nguyên cấu hình | P0 |
| INP-008 | Trùng phím | Gán hai hành động cùng một phím | Cảnh báo và không lưu | P1 |

---

## 5. Điều khiển (Client, Mobile)

| ID | Mô tả | Các bước | Kết quả mong đợi | Ưu tiên |
|---|---|---|---|---|
| MOB-001 | Joystick ảo di chuyển | Kéo joystick bên trái | Cầu thủ đi đúng hướng, tốc độ theo độ lệch | P0 |
| MOB-002 | Nút Sút, Chuyền, Tranh bóng, Sprint | Chạm từng nút | Đúng hành động, không kích hoạt nhầm | P0 |
| MOB-003 | Kích thước nút tối thiểu 56 px | Đo nút trên thiết bị thật | Đạt kích thước tối thiểu | P1 |
| MOB-004 | Chạm đồng thời joystick và nút | Dùng hai ngón | Cả hai hoạt động độc lập | P0 |
| MOB-005 | Rung khi kích hoạt kỹ năng | Dùng kỹ năng trên Android | Có rung nhẹ | P2 |
| MOB-006 | Không rung trên iOS (Vibration API không hỗ trợ) | Dùng kỹ năng trên iPhone | Không lỗi, bỏ qua rung | P1 |
| MOB-007 | Xoay ngang và dọc | Xoay thiết bị | Layout điều chỉnh, nút không bị che | P1 |
| MOB-008 | Chế độ chất lượng thấp trên mobile | Mở game trên điện thoại cấu hình thấp | Giảm shadow và particle, vẫn chơi được | P1 |

---

## 6. Kỹ năng và hiệu ứng (Client + Server)

| ID | Mô tả | Các bước | Kết quả mong đợi | Ưu tiên |
|---|---|---|---|---|
| SKL-001 | Sút xa: tích lực | Giữ nút sút | Bóng có vệt sáng, lực tăng | P0 |
| SKL-002 | Sút xa: rung màn hình | Sút mạnh | Màn hình rung nhẹ | P1 |
| SKL-003 | Lướt bóng: bóng dính chân 1,5 s | Kích hoạt, chạm bóng | Bóng dính đúng 1,5 s, vầng sáng hiển thị | P0 |
| SKL-004 | Lướt bóng: hết thời gian | Chờ hết 1,5 s | Bóng tự rời chân, vầng sáng tắt | P0 |
| SKL-005 | Bay người: lao tới | Kích hoạt khi bóng gần | Cầu thủ lao tới, có bụi và vòng sóng | P0 |
| SKL-006 | Bay người: tranh bóng thành công | Va chạm bóng khi bay | Bóng đổi chủ hoặc văng ra | P0 |
| SKL-007 | Tăng tốc: 2 giây | Kích hoạt, chạy | Tốc độ tăng trong 2 s, có vệt chuyển động | P0 |
| SKL-008 | Tăng tốc: hết thời gian | Chờ hết 2 s | Trở về tốc độ bình thường | P0 |
| SKL-009 | Cooldown hiển thị đúng | Dùng kỹ năng, quan sát vòng tròn | Vòng tròn quay về 0 đúng thời gian cooldown | P0 |
| SKL-010 | Không kích hoạt khi đang cooldown | Nhấn lại khi chưa hết cooldown | Không có tác dụng, có phản hồi hợp lý | P0 |
| SKL-011 | Âm thanh khi kích hoạt | Dùng từng kỹ năng | Có âm thanh tương ứng | P1 |
| SKL-012 | Kỹ năng được đồng bộ | Người A dùng kỹ năng, người B quan sát | Người B thấy hiệu ứng đúng vị trí | P0 |
| SKL-013 | Server từ chối kỹ năng không hợp lệ | Client gửi kỹ năng đang cooldown | Server bỏ qua, không đồng bộ sai | P0 |

---

## 7. Đồng bộ mạng LAN (Integration)

| ID | Mô tả | Các bước | Kết quả mong đợi | Ưu tiên |
|---|---|---|---|---|
| NET-001 | Server tick 60 Hz | Đo khoảng cách giữa các tick | Trung bình 16,67 ms, sai số dưới 2 ms | P0 |
| NET-002 | Snapshot gửi 20 Hz | Đo tần suất snapshot | Trung bình 50 ms | P0 |
| NET-003 | Client gửi input có seq tăng dần | Ghi log input | Seq tăng liên tục, không trùng | P0 |
| NET-004 | Server chỉ nhận input, không nhận vị trí | Thử gửi trực tiếp tọa độ từ client | Server bỏ qua, không đổi trạng thái | P0 |
| NET-005 | Prediction cho cầu thủ của mình | Di chuyển với độ trễ 100 ms | Nhân vật phản hồi tức thì | P0 |
| NET-006 | Reconcile khi snapshot lệch | Ép server đặt vị trí khác | Client điều chỉnh mượt, không teleport | P0 |
| NET-007 | Interpolation cho người khác | Quan sát đối thủ | Chuyển động mượt, không giật | P0 |
| NET-008 | Heartbeat | Ngắt kết nối 10 s | Server nhận biết trạng thái, client thấy cảnh báo | P1 |
| NET-009 | Tự động reconnect trong 15 giây | Ngắt Wi-Fi 5 s rồi bật lại | Client tự kết nối lại, vào lại đúng trận | P0 |
| NET-010 | Quá 15 giây không reconnect | Ngắt Wi-Fi 20 s | Client thoát về màn hình chính, thông báo rõ | P0 |
| NET-011 | Độ trễ cảm nhận dưới 100 ms trong LAN | Đo RTT từ client | RTT trung bình dưới 10 ms trong LAN, cảm nhận dưới 100 ms | P0 |
| NET-012 | Mất gói 5% | Dùng `tc netem loss 5%` | Trận vẫn chơi được, không bị đứng hình lâu | P1 |
| NET-013 | Mất gói 20% | Dùng `tc netem loss 20%` | Có cảnh báo, game không crash | P1 |
| NET-014 | Jitter 50 ms | Dùng `tc netem delay 50ms 20ms` | Interpolation giữ mượt | P1 |
| NET-015 | Server in địa chỉ LAN khi khởi động | Chạy server | Hiển thị `http://192.168.x.x:3000` đúng IP LAN | P0 |
| NET-016 | Máy khác trong LAN truy cập được | Mở địa chỉ trên điện thoại cùng Wi-Fi | Vào được trang game | P0 |
| NET-017 | Không truy cập được từ mạng ngoài | Thử từ mạng 4G | Không kết nối được (server chỉ phục vụ LAN) | P0 |

---

## 8. Đồng bộ nhiều người chơi (6 client)

| ID | Mô tả | Các bước | Kết quả mong đợi | Ưu tiên |
|---|---|---|---|---|
| MUL-001 | 6 người vào một phòng | Lần lượt 6 client join | Cả 6 thấy đủ 6 người | P0 |
| MUL-002 | Trận đủ 2 hiệp | Chơi trọn trận 6 người | Hoàn tất hai hiệp, không mất đồng bộ đáng kể | P0 |
| MUL-003 | Sai số vị trí giữa các client | So sánh vị trí bóng trên 6 máy | Lệch dưới 0,1 m | P0 |
| MUL-004 | Tỉ số đồng bộ | Ghi bàn | Cả 6 máy hiển thị cùng tỉ số trong 100 ms | P0 |
| MUL-005 | Đồng hồ đồng bộ | So sánh đồng hồ | Lệch dưới 100 ms | P0 |
| MUL-006 | Một người rớt mạng giữa trận | Ngắt một client | Các máy khác không bị ảnh hưởng | P0 |
| MUL-007 | Nhiều bàn liên tiếp | Ghi 5 bàn trong 1 phút | Reset đúng, tỉ số đúng | P1 |
| MUL-008 | Hai phòng cùng lúc | Tạo 2 phòng, mỗi phòng 6 người | Trạng thái không lẫn giữa hai phòng | P0 |

---

## 9. Đồ họa và render (Client)

| ID | Mô tả | Các bước | Kết quả mong đợi | Ưu tiên |
|---|---|---|---|---|
| GFX-001 | Model nhân vật load từ `.glb` | Vào trận | Nhân vật hiển thị đúng, không lỗi texture | P0 |
| GFX-002 | Bảng màu không vượt 6 màu | Kiểm tra palette các preset | Mỗi nhân vật dùng tối đa 6 màu | P1 |
| GFX-003 | Phong cách flat/toon | Quan sát ở nhiều góc | Shading đồng nhất, không có reflection phức tạp | P1 |
| GFX-004 | Shadow mềm cho cầu thủ và bóng | Quan sát dưới ánh sáng | Có bóng đổ, không răng cưa nặng | P1 |
| GFX-005 | Props đường phố hiển thị đúng | Kiểm tra ghế, cột đèn, xe máy, cờ | Hiển thị đầy đủ, vị trí đúng | P1 |
| GFX-006 | InstancedMesh cho props lặp | Đếm draw call | Draw call giảm so với không dùng instancing | P1 |
| GFX-007 | Particle bụi, tia sáng, vệt sút | Thực hiện từng hành động | Hiệu ứng đúng, tự tắt sau khi kết thúc | P1 |
| GFX-008 | Không rò rỉ bộ nhớ GPU | Chơi 3 trận liên tiếp, theo dõi memory | Bộ nhớ không tăng liên tục | P0 |
| GFX-009 | Chất lượng giảm trên mobile | Bật chế độ mobile | Shadow và particle giảm, FPS ổn định hơn | P1 |

---

## 10. HUD Canvas

| ID | Mô tả | Các bước | Kết quả mong đợi | Ưu tiên |
|---|---|---|---|---|
| HUD-001 | Hiển thị tỉ số và đồng hồ | Vào trận | Đúng số liệu, cập nhật đúng | P0 |
| HUD-002 | Minimap góc phải | Di chuyển cầu thủ | Vị trí các cầu thủ và bóng đúng trên minimap | P1 |
| HUD-003 | Vòng cooldown trên nút | Dùng kỹ năng | Vòng tròn khớp cooldown | P0 |
| HUD-004 | Thông báo bàn thắng | Ghi bàn | Thông báo hiển thị và tự ẩn | P1 |
| HUD-005 | Số popup | Thực hiện hành động có điểm | Popup hiển thị, không chồng lên nhau quá mức | P2 |
| HUD-006 | Shake màn hình | Sút mạnh hoặc va chạm mạnh | Rung nhẹ, không gây khó chịu | P2 |
| HUD-007 | HUD không che nút điều khiển | Trên mobile | Không có phần tử nào chồng lên nút | P1 |
| HUD-008 | Canvas giữ đúng tỉ lệ khi resize | Đổi kích thước cửa sổ | Không méo, không mất nội dung | P1 |

---

## 11. Blender pipeline

### 11.1. Phát hiện và chạy Blender

| ID | Mô tả | Các bước | Kết quả mong đợi | Ưu tiên |
|---|---|---|---|---|
| BLD-001 | Phát hiện Blender qua biến `BLENDER_PATH` | Đặt biến, chạy server | Nhận đúng đường dẫn | P0 |
| BLD-002 | Phát hiện qua `blender.config.json` | Ghi đường dẫn vào config, bỏ biến môi trường | Nhận đúng đường dẫn | P0 |
| BLD-003 | Tự tìm vị trí cài đặt phổ biến | Không cấu hình gì, chạy trên Windows, macOS, Linux | Tìm được Blender nếu đã cài | P1 |
| BLD-004 | Không có Blender | Không cài Blender | Không crash, dùng asset dự phòng, admin báo trạng thái | P0 |
| BLD-005 | Kiểm tra phiên bản | Dùng Blender 3.x | Báo lỗi phiên bản không hỗ trợ, hướng dẫn cài 4.x | P0 |
| BLD-006 | Chạy headless thành công | Chạy `build_characters.py` | Exit code 0, trả về đường dẫn `.glb` | P0 |
| BLD-007 | Timeout | Đặt script treo | Process bị dừng sau timeout, báo lỗi | P0 |
| BLD-008 | Thu log stdout/stderr | Script in cảnh báo | Log được trả về Node.js đầy đủ | P1 |
| BLD-009 | Script lỗi giữa chừng | Spec thiếu trường bắt buộc | Lỗi rõ ràng, không ghi file `.glb` nửa vời | P0 |
| BLD-010 | Đường dẫn có khoảng trắng hoặc tiếng Việt | Đặt project ở `D:/Đồ án/game` | Build thành công | P0 |

### 11.2. Add-on điều khiển trực tiếp (tùy chọn)

| ID | Mô tả | Các bước | Kết quả mong đợi | Ưu tiên |
|---|---|---|---|---|
| BLD-011 | Add-on mở socket trên 127.0.0.1 | Bật add-on, kiểm tra cổng | Chỉ lắng nghe localhost, không lắng nghe IP LAN | P0 |
| BLD-012 | Xác thực bằng token | Gửi lệnh không có token | Từ chối | P0 |
| BLD-013 | Lệnh `generate_character` | Gửi lệnh đúng token | Tạo model, trả kết quả | P1 |
| BLD-014 | Lệnh `export_glb` | Gửi lệnh | File `.glb` được tạo | P1 |
| BLD-015 | Add-on không mở được khi Blender không chạy | Tắt Blender, gọi lệnh | Server báo không kết nối được | P1 |

### 11.3. Tự động build

| ID | Mô tả | Các bước | Kết quả mong đợi | Ưu tiên |
|---|---|---|---|---|
| AUT-001 | Spec không đổi thì không build lại | Khởi động hai lần | Lần hai dùng cache, không gọi Blender | P0 |
| AUT-002 | Spec đổi thì tự build lại | Sửa màu áo, khởi động lại | Blender chạy lại, `.glb` mới | P0 |
| AUT-003 | Cờ `--force-rebuild` | Chạy với cờ | Build lại dù spec không đổi | P1 |
| AUT-004 | Cờ `--skip-blender` | Chạy với cờ | Không gọi Blender, dùng asset có sẵn | P1 |
| AUT-005 | Manifest cache đúng | Kiểm tra `manifest.json` | Có hash spec, phiên bản Blender, thời gian build | P1 |
| AUT-006 | Cache bị hỏng | Sửa tay `manifest.json` sai cú pháp | Bỏ qua cache, build lại, báo cảnh báo | P1 |

### 11.4. Kiểm tra nội dung `.glb`

| ID | Mô tả | Các bước | Kết quả mong đợi | Ưu tiên |
|---|---|---|---|---|
| GLB-001 | Đủ bone theo quy ước đặt tên | Parse glTF, liệt kê joint | Có đủ khoảng 22 bone, đúng tên `Phần.L/R` | P0 |
| GLB-002 | Đủ clip animation | Liệt kê animation | Có idle, run, sprint, kick, pass, dive, celebrate, hit | P0 |
| GLB-003 | Clip loop đúng | So frame đầu và cuối | Khớp nhau trong sai số cho phép | P1 |
| GLB-004 | Tối đa 4 weight mỗi vertex | Kiểm tra vertex attribute | Không vượt quá 4 | P0 |
| GLB-005 | Scale 1 đơn vị = 1 mét | Đo chiều cao nhân vật | Khớp `bodyType.height` trong spec, sai số dưới 2 cm | P0 |
| GLB-006 | Kích thước file dưới 500 KB sau nén | Đo file | Dưới 500 KB | P1 |
| GLB-007 | Transform đã được áp dụng | Kiểm tra node transform | Scale và rotation gốc là đơn vị | P1 |
| GLB-008 | Draco hoặc meshopt hoạt động | Load trên client | Giải nén đúng, không lỗi | P0 |

---

## 12. Lưu trữ IndexedDB

| ID | Mô tả | Các bước | Kết quả mong đợi | Ưu tiên |
|---|---|---|---|---|
| IDB-001 | Lưu và đọc `profile` | Tạo hồ sơ, reload | Giữ nguyên dữ liệu | P0 |
| IDB-002 | Lưu và đọc `settings` | Đổi âm lượng, reload | Giữ nguyên | P0 |
| IDB-003 | Lưu `matches` sau trận | Hoàn tất trận | Có một bản ghi tóm tắt đúng | P0 |
| IDB-004 | Lưu `replays` | Hoàn tất trận | Có snapshot cuối trận | P1 |
| IDB-005 | Giới hạn số replay | Tạo 15 replay (giới hạn giả sử 10) | Chỉ còn 10, bản cũ bị xóa | P1 |
| IDB-006 | Lưu `assetCache` | Tải model | Có metadata hash và phiên bản | P1 |
| IDB-007 | Trình duyệt chặn storage | Bật chế độ riêng tư chặn IndexedDB | Game vẫn chạy, báo người chơi dữ liệu không lưu được | P0 |
| IDB-008 | Storage đầy | Điền đầy quota | Không crash, báo lỗi rõ ràng | P1 |
| IDB-009 | Ghi lỗi giữa chừng | Ngắt quá trình ghi | Không hỏng dữ liệu cũ (transaction hoạt động đúng) | P1 |
| IDB-010 | Không dùng localStorage cho dữ liệu lớn | Kiểm tra mã nguồn | Không có ghi dữ liệu lớn vào localStorage | P2 |

---

## 13. Giao diện admin

| ID | Mô tả | Các bước | Kết quả mong đợi | Ưu tiên |
|---|---|---|---|---|
| ADM-001 | Chỉ truy cập từ máy host | Mở `/admin` từ máy khác | Từ chối truy cập | P0 |
| ADM-002 | Hiển thị trạng thái Blender | Mở `/admin` | Đúng trạng thái: có/không, phiên bản, đường dẫn | P0 |
| ADM-003 | Hiển thị lần build gần nhất | Build xong | Thời gian và kết quả đúng | P1 |
| ADM-004 | Nút build lại nhân vật | Bấm nút | Build lại, log hiển thị | P0 |
| ADM-005 | Nút xóa cache | Bấm nút | Cache bị xóa, lần sau build lại | P1 |
| ADM-006 | Đổi chế độ Blender | Chọn headless hoặc add-on | Chế độ thay đổi đúng | P1 |
| ADM-007 | Cảnh báo dùng asset dự phòng | Không có Blender | Có cảnh báo rõ ràng | P0 |

---

## 14. Bảo mật và ràng buộc kỹ thuật

| ID | Mô tả | Các bước | Kết quả mong đợi | Ưu tiên |
|---|---|---|---|---|
| SEC-001 | Không có database | Kiểm tra dependency và mã nguồn | Không có driver SQL hoặc NoSQL | P0 |
| SEC-002 | Server không ghi file ngoài log và cache build | Theo dõi file system khi chơi | Chỉ ghi log và `/assets/cache` | P0 |
| SEC-003 | Trạng thái trận chỉ trong bộ nhớ | Tắt server giữa trận | Trận bị hủy, không có file tạm còn lại | P0 |
| SEC-004 | Input bất thường bị từ chối | Gửi gói JSON sai schema | Server bỏ qua, không crash | P0 |
| SEC-005 | Gửi input với tần suất cao (spam) | Gửi 1000 input mỗi giây | Server giới hạn tốc độ, không sập | P0 |
| SEC-006 | Không có API key hoặc secret trong client | Kiểm tra bundle | Không lộ thông tin nhạy cảm | P1 |
| SEC-007 | Token add-on Blender không lộ ra ngoài | Kiểm tra log và phản hồi | Token không xuất hiện trong log | P1 |
| SEC-008 | Đường dẫn file không bị path traversal | Gửi spec với đường dẫn `../../` | Từ chối | P0 |

---

## 15. Hiệu năng

| ID | Mô tả | Các bước | Kết quả mong đợi | Ưu tiên |
|---|---|---|---|---|
| PRF-001 | FPS client trên laptop trung bình | Chơi 5 phút | Trung bình từ 60 FPS, không xuống dưới 45 FPS | P0 |
| PRF-002 | FPS trên mobile với chất lượng thấp | Chơi trên điện thoại cấu hình trung bình | Trên 30 FPS | P1 |
| PRF-003 | CPU server với 6 người | Đo CPU khi trận đang chạy | Dưới 50% một lõi | P1 |
| PRF-004 | Băng thông snapshot | Đo dữ liệu gửi đi | Ước lượng và giữ trong giới hạn LAN hợp lý | P2 |
| PRF-005 | Thời gian khởi động server | Đo từ lúc chạy lệnh đến lúc sẵn sàng | Dưới 5 giây khi không build Blender | P2 |
| PRF-006 | Thời gian build nhân vật bằng Blender | Đo khi build lần đầu | Ghi nhận để so sánh, không có ngưỡng cứng | P2 |

---

## 16. Chất lượng code và tự động hóa

| ID | Mô tả | Các bước | Kết quả mong đợi | Ưu tiên |
|---|---|---|---|---|
| QLT-001 | TypeScript strict mode | Chạy `tsc --noEmit` | Không lỗi | P0 |
| QLT-002 | Hạn chế `any` | Chạy lint | Không có `any` trái phép, có cảnh báo khi vi phạm | P1 |
| QLT-003 | Test unit pass | Chạy `vitest` hoặc `jest` | Toàn bộ pass | P0 |
| QLT-004 | Test integration pass | Chạy bộ test server | Toàn bộ pass | P0 |
| QLT-005 | Python script có type hint và chạy trên Blender 4.x | Chạy linter Python và Blender headless | Không lỗi | P1 |
| QLT-006 | Tách module đúng | Kiểm tra import giữa `client`, `server`, `shared` | `shared` không import từ `client` hoặc `server` | P1 |

---

## 17. Trải nghiệm đầu cuối (E2E)

| ID | Kịch bản | Các bước | Kết quả mong đợi | Ưu tiên |
|---|---|---|---|---|
| E2E-001 | Chơi trọn một trận từ đầu đến cuối | Tạo phòng, 6 người vào, chọn đội, chơi 2 hiệp | Hoàn tất, hiển thị kết quả, quay về lobby | P0 |
| E2E-002 | Người chơi mới lần đầu mở game | Xóa IndexedDB, mở game | Hiển thị tạo hồ sơ, không lỗi | P0 |
| E2E-003 | Người chơi quay lại sau khi đóng trình duyệt | Đóng và mở lại | Hồ sơ và cài đặt còn nguyên | P0 |
| E2E-004 | Chơi trên điện thoại trong LAN | Quét mã QR hoặc nhập IP trên điện thoại | Vào được và chơi được | P0 |
| E2E-005 | Host trên máy không có Blender | Khởi động server | Game chạy bằng asset dự phòng, admin có cảnh báo | P0 |
| E2E-006 | Thay đổi màu áo và build lại | Sửa spec, khởi động lại | Nhân vật mới xuất hiện trong trận | P0 |
| E2E-007 | Mất kết nối giữa trận rồi quay lại | Ngắt Wi-Fi 5 s | Vào lại đúng trận | P0 |
| E2E-008 | Dùng cả ba kỹ năng trong một trận | Chơi và kích hoạt từng kỹ năng | Đều hoạt động đúng cooldown và hiệu ứng | P1 |

---

## 18. Tiêu chí nghiệm thu tổng hợp

Game được coi là đạt khi thỏa mãn toàn bộ các điều kiện sau:

- Tất cả test P0 đều Pass. Không còn lỗi P0 đang mở.
- Tối thiểu 90% test P1 đạt. Các lỗi P1 còn lại có kế hoạch sửa.
- Test NET-011 và MUL-001 đến MUL-005 đạt trên mạng LAN thật với 6 thiết bị.
- Test BLD-004 và ADM-007 đạt: game vẫn chạy được khi không có Blender.
- Test SEC-001 và SEC-002 đạt: không có database, không ghi file ngoài phạm vi cho phép.
- Test IDB-001 đến IDB-003 đạt sau khi tải lại trình duyệt.

---

## 19. Biên bản kiểm thử (mẫu)

| Mã test | Kết quả (Pass/Fail/Blocked) | Người test | Ngày | Ghi chú, link log hoặc video |
|---|---|---|---|---|
| | | | | |

**Quy trình báo lỗi:** Mỗi lỗi ghi rõ mã test, môi trường (trình duyệt, thiết bị, phiên bản Blender, phiên bản Node.js), các bước tái hiện, kết quả thực tế, kết quả mong đợi, kèm ảnh chụp, log server và video nếu có.
