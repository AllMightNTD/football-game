# Sút bóng và góc nhìn trên PC

[Mở sân tập](http://localhost:3000/training) · [Sảnh LAN](http://localhost:3000) · [Luật, thủ môn, tên cầu thủ và lưới](./futsal.md)

Mỗi đội có ba cầu thủ ngoài sân và một thủ môn AI. Chế độ Đấu với máy giữ cố định cầu thủ của bạn. Tập tự do cho phép đổi người. LAN có sáu vị trí cho người chơi và máy chủ quyết định kết quả của từng cú sút.

![Camera khi giao bóng](../assets/previews/shots-camera.png)

## Thử nhanh trên bàn phím

Bấm **B** trước mỗi bài ở Tập tự do để trả bóng về giữa sân. Thử **L**, đợi khoảng 0,2 giây rồi nhấn nhả **D** để volley. Thử **D + F** để sút mạnh về phía khung thành bên phải. Để thử các cú gần, dẫn bóng qua vòng tròn giữa sân thêm vài mét trước khi sút. Xem phím trong **Esc**.

| Phím PC | Sơ đồ WASD | Điều kiện, động tác và quỹ đạo |
|---|---|---|
| Mũi tên, E | WASD, Shift | Chọn hướng và tăng tốc. Giữ chéo để chạy chéo. |
| D nhanh | Space nhanh | Nhả trước 0,14 s khi bóng thấp trong tầm hoặc sắp tới chân. Chạm nhanh, ít vung hông, bóng đi thấp. |
| Giữ D rồi thả | Giữ Space rồi thả | Lấy lực đến 1,3 s. Trong 15 m, dưới 0,45 m/s là sút đứng, từ 0,45 đến dưới 3 m/s là sút mu chân, từ 3 m/s là sút có bước đệm. |
| D ở xa khung thành | Space | Giữ ít nhất 0,14 s, cách tâm khung thành trên 15 m. Tự lấy đà dài, tăng lực và sai số. |
| D + F | Space + P | Hai phím chồng nhau, thứ tự tùy ý. Khi có bóng, lập tức bắt đầu lấy đà PowerShot. Nhả D sau đó không sút lần hai. |
| D + Z | Space + Z | Nhả D để sút. Giữ ↑ hoặc ↓ đến lúc nhả để bẻ đường bóng về phía tương ứng. Có thể giữ thêm ← hoặc → để chọn trục sút. Bàn chân xoay 36°, thân nghiêng ngược chiều. |
| D + X hoặc Q + D | Q + Space | Lốp bóng. Mũi chân cắt dưới bóng, thân ngả, bóng đi cao và chậm. X trong WASD vẫn là chuyền. |
| D khi bóng bổng | Space | Nhả khi bóng còn trong tầm để bật người quét ngang. Độ cao lúc chạm quyết định hướng đi xuống của bóng. |
| D nhanh khi ngoài tầm | Space nhanh | Vung hụt. Giữ lâu với bóng ở xa để áp sát. |
| S | X | Chuyền sệt, tự chuyển theo đường chuyền trong Tập tự do. Khi ở xa bóng, S đổi người chỉ trong Tập tự do, WASD dùng C để đổi. |
| Giữ D rồi nhấn S | Giữ Space rồi nhấn X | Giả sút trước khi bắt đầu vung chân. |
| W, Q + W, A | F, Q + F, R | Chọc khe, chọc khe bổng, chuyền bổng. X + W không tạo chọc khe bổng. |
| C, Shift + hướng | E, V + hướng | Rê sát chân và đảo hướng. |
| Space, A khi thủ | T, G | Tắc bóng, xoạc. Không có phím đổi sang thủ môn. |
| R | Y | Kỹ năng riêng đã chọn trước trận. |
| L, B, Esc | L, B, Esc | Tâng bóng gần chân để tập volley trong Tập tự do, đặt lại bóng khi tập, mở tùy chọn. LAN không nhận lệnh tâng hay đặt bóng. |
| Con lăn, nút kính lúp | Giống PC | Đổi độ phóng đại, chuyển qua lại giữa góc theo cầu thủ và toàn sân. |

Thứ tự chọn khi nhả D là kiểm tra tầm bóng, volley, tổ hợp có chỉ định, chạm nhanh, sút xa, rồi phân loại theo vận tốc. D + F cần có quyền kiểm soát bóng thấp và còn lượt dùng. Cú đá từ bóng chết dùng động tác đứng, giữ bóng đúng vị trí trọng tài đặt. Quy tắc phím đã được xác nhận với người chơi, **D để sút và S để chuyền hoặc đổi người**.

[Volley](../assets/previews/shots-volley.png) · [Cứa lòng](../assets/previews/shots-curl.png) · [Lốp bóng](../assets/previews/shots-chip.png) · [PowerShot](../assets/previews/shots-power.png) · [Qua vạch cầu môn](../assets/previews/shots-goal.png)

## Thời điểm chạm và điều khiển động tác

Máy chủ LAN và Tập luyện dùng cùng bước mô phỏng 60 Hz. Đánh số khung từ 1. Cột lấy đà tính đến hết khung chạm, khung đó chỉ tạo một xung lực. Thời gian giữ phím chọn lực nằm trước động tác. Mọi thời lượng trong bảng tính bằng giây, làm tròn ba chữ số.

| Kiểu | Lấy đà | Khung chạm | Vung tiếp | Hồi phục | Tổng | Hủy từ khung | Hồi chiêu thêm | Lực | Xoáy rad/s | Lệch ngẫu nhiên | Thể lực | Blend vào / ra | Camera |
|---|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---|---|
| Mu chân | 0,167 | 10 | 0,150 | 0,133 | 0,450 | 20 | 0 | ×1 | 0 | 0 | 0 | 0,10 / 0,10 | Theo bóng |
| Đứng | 0,183 | 11 | 0,150 | 0,133 | 0,467 | 21 | 0 | ×1 | 0 | 0 | 0 | 0,10 / 0,10 | Theo bóng |
| Đang chạy | 0,150 | 9 | 0,167 | 0,133 | 0,450 | 20 | 0 | ×1,04 | 0 | ±1° | 0 | 0,10 / 0,10 | Theo bóng |
| Chạm nhanh | 0,183 | 11 | 0,083 | 0,117 | 0,383 | 17 | 0 | ×0,78 | 0 | 0 | 0 | 0,10 / 0,10 | Theo bóng |
| PowerShot | 0,450 | 27 | 0,150 | 0,100 | 0,700 | 37 | 12 | ×1,30 | 0 | ±4° | 0 | 0,10 / 0,10 | Theo bóng, rung 165 ms |
| Cứa lòng | 0,217 | 13 | 0,183 | 0,133 | 0,533 | 25 | 0 | ×0,92 | ±0,94 | 0 | 0 | 0,10 / 0,10 | Theo cung bóng |
| Lốp | 0,167 | 10 | 0,117 | 0,133 | 0,417 | 18 | 0 | ×0,73 | 0 | 0 | 0 | 0,10 / 0,10 | Theo độ cao |
| Volley | 0,200 | 12 | 0,217 | 0,183 | 0,600 | 26 | 0 | ×1,06 | 0 | ±2° | 0 | 0,10 / 0,10 | Theo độ cao |
| Sút xa | 0,283 | 17 | 0,183 | 0,150 | 0,617 | 29 | 0 | ×1,12 | 0 | ±3° | 0 | 0,10 / 0,10 | Theo bóng |
| Hụt | 0 | Không | 0,150 | 0,150 | 0,300 | Khóa | 0 | 0 | 0 | — | 0 | 0,10 / 0,10 | Giữ cầu thủ |
| Bị cản | 0 | Va chạm | 0,100 | 0,167 | 0,267 | Khóa | 0 | 0 | Theo va chạm | — | 0 | 0,10 / 0,10 | Trở về cầu thủ |

Hai dòng cuối là phản ứng tiếp sau cú đá, không cộng thêm một lần chạm bóng. Khi nhấn hụt từ xa, phản ứng bắt đầu ngay. Hồi phục là phần còn lại của chuyển động, độc lập với hồi chiêu kỹ năng. Giữ phím hướng cho phép chạy từ khung hủy. Nếu đứng yên, cầu thủ kết thúc toàn bộ động tác. Mọi cú sút giữ chân trụ trong khoảng chuẩn bị và vung tiếp. Không trừ thể lực vì game chưa có hệ thống thể lực.

```mermaid
stateDiagram-v2
    [*] --> DiChuyen
    DiChuyen --> LayLuc: Giữ D trên ngưỡng tap (0,15s)
    LayLuc --> DiChuyen: Huy thanh (mất bóng / va chạm / tạm dừng / đổi người / kickoffLocked)
    LayLuc --> LayDa: Nhả phím — chốt lực, vùng và độ lệch
    DiChuyen --> LayDa: Chạm nhanh (<0,15s) / Volley / PowerShot
    DiChuyen --> Hut: Nhấn nhanh ngoài tầm
    LayDa --> LoangChoang: Bị tắc bóng mạnh
    LoangChoang --> DiChuyen: Hết phản ứng
    LayDa --> Hut: Sai thời điểm, mất tầm hoặc quá lực sát mép
    LayDa --> ChamBong: Đến khung chạm và còn trong tầm
    ChamBong --> VungTiep: Ghi lực, vùng thanh và truyền lực
    VungTiep --> BiCan: Đối phương chạm bóng
    VungTiep --> HoiPhuc: Hết đà
    HoiPhuc --> DiChuyen: Có hướng chạy hoặc hết thời gian
    Hut --> DiChuyen: Hết 18 khung
    BiCan --> DiChuyen: Hết 16 khung
```

## Thanh lực sút chuẩn FC Online và khóa giao bóng

```mermaid
stateDiagram-v2
    [*] --> idle
    idle --> charging: Giữ phím sút khi giữ bóng hợp lệ (không kickoffLocked)
    charging --> released: Nhả phím sút (chốt lực, vùng đỏ/vàng/đỏ và độ lệch theo seed)
    charging --> cancelled: Mất bóng / va chạm / tạm dừng / bàn thắng / hết hiệp / đổi người
    released --> idle: Hết tín hiệu phản hồi (26 khung)
    cancelled --> idle: Nhả hết phím (không kích hoạt sút)
```

- **Vị trí thanh lực**: Ngay trên đầu cầu thủ đang điều khiển (3 vùng: đỏ đầu `0–75%`, vàng tối ưu `75–85%`, đỏ cuối `85–100%`, kèm kim chạy đổi màu, tín hiệu `CHUẨN!`, âm tick/nhấn và rung nhẹ trên mobile). Có thể bật/tắt trong **Esc → Thanh lực FC Online** hoặc `POWER_BAR.enabled` trong [tuning.ts](../shared/tuning.ts).
- **Khóa giao bóng (10.2)**: `KICKOFF.enabled` khóa rê bóng và thanh lực tại giao bóng giữa sân (đầu trận, sau bàn thắng, đầu hiệp 2), giữ đối phương ngoài vòng tròn `3 m`, chỉ mở khóa khi có cú chuyền/sút giao bóng hợp lệ và cấm người giao bóng chạm lần 2 trước khi cầu thủ khác chạm.
- **Sút chéo (10.1)**: `SHOT_AIM.enabled` giới hạn xung tiếp tuyến trong `carry()`, bỏ tự va chạm khi đang rê, khóa hướng khi bắt đầu vung chân và xoay mesh ngay theo `swing.aim`.

## Đồng bộ chân, bóng và thủ môn

- **Hướng sút khóa lúc bắt đầu lấy đà.** Lệnh đổi hướng sau đó chỉ có thể dùng để thoát sớm trong hồi phục. Cú sút thường bắt đầu khi nhả D, PowerShot bắt đầu khi phím thứ hai của tổ hợp được nhấn.
- [shotPose.ts](../shared/shotPose.ts) tạo 11 chuyển động bằng góc khớp trên bộ xương Blender hiện có. [poseLayer.ts](../client/src/poseLayer.ts) trộn tư thế vào chuyển động đang phát rồi hoàn nguyên trước khung sau. Đây là các lớp chuyển động chạy trong game. Trình xem mẫu vẫn có các clip Blender gốc.
- Máy chủ dựng vị trí **Ball.Anchor** theo chuỗi hông, đùi phải, cẳng chân, bàn chân và ngón chân. Hướng ngắm được hiệu chỉnh bằng 10% góc ngang của điểm này và sai số từng loại sút. Góc ngẫu nhiên trong bảng chưa bao gồm độ bẻ hướng đầu của cú xoáy. Bóng thấp đang được kiểm soát có thể được chỉnh quanh chân trụ. Đường chuyền tự do tiếp tục di chuyển trong lúc chuẩn bị.
- Ở khung chạm, máy chủ kiểm tra lại cự ly 1,34 m, độ cao và quyền kiểm soát. Ngoài 1,04 m rủi ro hụt tăng dần. Volley chạm khi đáy bóng cao 0,20–1,65 m. Bóng quá xa hoặc quá cao sẽ bị đá hụt. Một cú tắc mạnh ngắt lấy đà và gây loạng choạng 19 khung. PowerShot chỉ bắt đầu hồi chiêu sau khi bóng rời chân. Hậu vệ phản bóng theo pháp tuyến va chạm. Thủ môn có thể bắt dính hoặc đẩy bật ra.
- Bản ghi `release` lưu khung, cầu thủ, kiểu, vị trí và vận tốc ngang. LAN gửi 20 bản trạng thái mỗi giây. Máy khách chèn mốc chạm vào giữa hai mẫu và nội suy tư thế, giữ bóng ở chân trước khi phát lực. Từ [Bước 10](./lan-pc.md), bộ đệm bắt đầu ở 75 ms và thích nghi trong khoảng 55–120 ms. Máy chậm có thể bỏ qua việc vẽ một khung, mô phỏng vẫn phát lực đúng một lần.
- Khi thấy đối thủ chuẩn bị, thủ môn hạ trọng tâm và mở tay. Sau khi bóng rời chân, lần cập nhật thủ môn kế tiếp ghi nhận khung chạm, đặt lại độ trễ và đọc vận tốc, xoáy, độ cao. Thủ môn dùng động tác lao có sẵn, tư thế cúi nhặt, ôm bóng và động tác phát bóng. Xem [sơ đồ thủ môn](./futsal.md#2-thủ-môn-ai).

## Thông số để chỉnh

| Nơi chỉnh | Tham số | Giá trị mặc định |
|---|---|---|
| [camera.ts](../client/src/camera.ts) | distance, pitch, fov | 21 m theo trục nhìn, chúi xuống 35°, FOV dọc 30°. Ở 16∶9, bề ngang tại tâm khoảng 20 m. |
| camera.ts | foreground, widePitch | Dịch tâm tới phía người xem 1,26 m để chừa chỗ HUD. Góc toàn sân 49°. |
| camera.ts | pan, framing | 8 và 5,6 mỗi giây. Hệ số nội suy là 1 − exp(−k × dt). |
| camera.ts | lookAhead, maxLead | Đón trước 0,095 s và giới hạn 2,5 m trên mỗi trục. |
| camera.ts | zoomMin, zoomMax, sprintZoom, shotZoom | 0,68–1,65 lần. Nới tối đa 8% theo tốc độ chạy, 19% khi theo đường bóng. |
| [shots.ts](../shared/shots.ts) | timings, SHOT | Khung chạm, vung tiếp, hồi phục, hệ số lực và độ lệch trong bảng trên. Ngưỡng chạm nhanh 0,14 s, chạy 3 m/s, sút xa 15 m, xoáy đầu 0,94 rad/s. |
| [physics.ts](../shared/physics.ts) | shotSpeed, spin | Tốc độ cơ sở 18–31 m/s. Xoáy còn 98,2% sau mỗi bước, hết khi vận tốc dưới 6 m/s. |
| [tuning.ts](../shared/tuning.ts) | POWER_BAR | Bật/tắt thanh lực FC Online, tap `0,15 s`, hàm tuyến tính/ease-in, vùng vàng mặc định `75–85%` (`center 0,80`, `halfWidth 0,05`), hệ số độ lệch `1,4°`, thể lực `1,0→1,5`, giảm cản thủ môn vùng vàng `24%/16%/10%`. |
| tuning.ts | KICKOFF, SHOT_AIM | Bật/tắt khóa giao bóng (`circleRadius 3 m`, `lockSeconds 0,2 s`, `botDelay 0,65 s`) và giới hạn kéo bóng khi rẽ chéo (`maxCarryPull 9,5 m/s`). |
| tuning.ts | POWER | ×1,3 trên tốc độ tối đa, tức 40,3 m/s. Lệch tối đa ±4°, lấy đà 0,45 s, hồi 12 s, chi phí 0. |
| tuning.ts | NET | Độ cứng 112, giảm chấn 9, biên độ cơ sở 0,64 m, bán kính 1,12 m. [net.ts](../client/src/net.ts) trả đỉnh lưới về gốc sau 1,35 s. |

| Mức thủ môn trong KEEPER | Trễ (s) | Tốc độ (m/s) | Tầm lao (m) | Cản cơ sở | Bắt dính cơ sở | Sai số (m) |
|---|---:|---:|---:|---:|---:|---:|
| Dễ | 0,32 | 3,6 | 1,04 | 68% | 58% | ±0,58 |
| Vừa | 0,21 | 4,8 | 1,32 | 85% | 70% | ±0,34 |
| Khó | 0,13 | 5,8 | 1,52 | 94% | 81% | ±0,17 |

Tỉ lệ thực tế phụ thuộc tốc độ, khoảng cách và phản xạ. Bắt dính là xác suất sau khi cản thành công. Thủ môn giới hạn trong vùng cấm, thường phát sau 1,4 s và có kiểm tra mốc 4 s.

Camera theo bóng khi người đang điều khiển chạm cuối và đường bóng còn nhanh trên 10 m/s. Khi người khác cầm bóng, mỗi máy LAN vẫn theo người của mình. Khi có bàn, máy quay hướng về cầu môn. Vòng trắng và chấm vàng được vẽ sau cảnh 3D ở gần cột, gần biên trước hoặc khi có người chắn. Tùy chọn giảm chuyển động của hệ điều hành tắt rung PowerShot, vệt chân và biến dạng lưới.

## Mã nguồn và kiểm thử theo hạng mục

Đường dẫn trong hai cột giữa trỏ đến mã đầy đủ. Tệp ghi **giữ** là phần hoạt động sẵn được kiểm thử lại.

| Hạng mục | Tạo mới | Cập nhật hoặc giữ | Kiểm tra chính |
|---|---|---|---|
| Camera | [camera.ts](../client/src/camera.ts) | [pitch.ts](../client/src/pitch.ts) | Đảo hướng ở 30 và 144 FPS, cuộn chuột, góc toàn sân và bóng sát cột. |
| Sút, đầu vào, lực | [shots.ts](../shared/shots.ts), [finish.ts](../shared/finish.ts) | [training.ts](../shared/training.ts), [physics.ts](../shared/physics.ts), [controls.ts](../client/src/controls.ts), [training.ts phía web](../client/src/training.ts), [kickFX.ts](../client/src/kickFX.ts) | Thử các phím, lực ở khung chạm, giữ hướng ngược để thử khóa và hủy. |
| LAN, thủ môn, luật | — | [sync.ts](../client/src/sync.ts), [keeper.ts](../shared/keeper.ts), [futsal.ts](../shared/futsal.ts), [rules.ts](../shared/rules.ts) | Đọc bóng sau khung chạm, kiểm tra chặn sút, đá biên, phạt đền và chuyển hiệp. |
| Lưới, tên, hình thể | — | Giữ [net.ts](../client/src/net.ts), [tuning.ts](../shared/tuning.ts), [profile.ts](../client/src/profile.ts), [protocol.ts](../shared/protocol.ts), [character.spec.json](../shared/character.spec.json) | Kiểm tra biến dạng theo hướng và tốc độ. Đổi tên, tải lại, kiểm tra HUD và bảng kết quả. Kiểm tra hai mẫu cầu thủ sân. |
| Xương và động tác | [shotPose.ts](../shared/shotPose.ts), [poseLayer.ts](../client/src/poseLayer.ts) | [tsconfig.json](../tsconfig.json) | So khớp vị trí xương hai tệp GLB với điểm máy chủ tính, ngưỡng 1 mm trong tư thế tiếp xúc. |
| Kiểm thử | [shots.test.ts](../tests/shots.test.ts) | [football](../tests/football.test.ts), [futsal](../tests/futsal.test.ts), [physics](../tests/physics.test.ts), [rules](../tests/rules.test.ts), [sync](../tests/sync.test.ts), [training trên trình duyệt](../tests/training.spec.ts) | Lệnh bên dưới. |
| Hướng dẫn | Tài liệu này và sáu ảnh shots-*.png trong [previews](../assets/previews/) | [README](../README.md), [futsal.md](./futsal.md) | Mở từ README, đối chiếu ảnh và phím. |

```powershell
# Chạy từ thư mục dự án sau khi đã npm ci
$env:TEST_LAN = '1'
npm.cmd test -- --maxWorkers=1
npm.cmd run build
npm.cmd run test:ui -- --workers=1
npm.cmd run test:match
```

## Kết quả chạy trên máy host

| Kiểm tra | Kết quả |
|---|---|
| Biên dịch | TypeScript và Vite thành công. Vite cảnh báo gói Three.js khoảng 529 kB trước khi nén gzip. |
| Mô phỏng và mạng | 88/88 bài đạt ở lần chạy cuối. Từng có một lượt đo 20 bản trạng thái mất 1,945 s, vượt giới hạn 1,4 s. Chạy lại riêng đạt, giữ nguyên giới hạn. |
| Xương Blender | Sáu tệp BLEND và GLB đạt 50 phép thử biến dạng cùng 48 lượt kiểm tra clip. Hai mẫu cầu thủ ngoài sân khớp điểm tiếp xúc trên chín kiểu sút có lực. |
| Chromium | 11/11 bài đạt, gồm tổ hợp PC, màn hình hẹp, hai trình duyệt thi đấu và nối lại trận. Đã mở riêng sân tập trên cổng 3000 để ghi sáu ảnh minh họa. |
| Hai hiệp qua WebSocket | Sáu kết nối trên một máy nhận cùng 7.699 bản trạng thái, tỉ số 1–0, cả phòng trở về sảnh sau 385,04 s. |

## Checklist nghiệm thu

### Tập luyện trên PC

- [ ] Kiểm tra lúc giao bóng trên màn hình 16∶9, thu phóng, chạy nhanh ngược chiều, theo một cú sút xa và xem toàn sân. Quan sát bóng sát thủ môn, sát biên dưới và sau cột ở cả hai đầu sân.
- [ ] Chuyển giữa Tập tự do và Đấu với máy. Xác nhận hai đồng đội máy, ba đối thủ máy và hai thủ môn khi đấu với máy. Thử đổi tên tiếng Việt 3–12 ký tự, tải lại và thử ký tự không hợp lệ.
- [ ] Sút vào hai lưới, đổi lực và hướng. Lưới đúng phía rung, cột đứng yên, lưới về nguyên vị sau 1,35 s. Thử lại khi bật giảm chuyển động.
- [ ] Thử bóng qua một phần và qua hết vạch, đá biên bằng chân, phạt trực tiếp, phạt 6 m và lỗi thứ sáu. Xem [luật áp dụng và giản lược](./futsal.md#3-luật-để-duyệt).
- [ ] Ở mỗi độ khó, đưa bóng chậm vào vùng cấm để thấy thủ môn cúi nhặt. Giữ D rồi sút chếch hoặc lốp để quan sát hạ trọng tâm, lao, ôm hoặc đẩy bóng và đứng dậy. Thử sút bồi. Kiểm tra mốc giữ bóng 4 giây qua mô phỏng.

### Từng động tác ở cả hai chế độ

Ở mỗi dòng, thử một lần không giữ hướng và một lần giữ hướng ngược ngay sau khi bắt đầu động tác. Đối chiếu khung chạm và khung cho phép chạy trong bảng thời gian. Xem khung chính xác qua [kiểm thử mô phỏng](../tests/shots.test.ts), vì tốc độ dựng hình của màn hình có thể khác 60 Hz.

- [ ] Mu chân khi rê chậm, chạm khung 10, chạy từ 20.
- [ ] Đứng gần khung thành, chạm 11, chạy từ 21.
- [ ] Chạy có bước đệm, chạm 9, chạy từ 20.
- [ ] D nhanh, chạm 11, chạy từ 17. Xác nhận lực thấp và hông không xoay.
- [ ] D + F và F + D, chạm 27, chạy từ 37. Thử tắc mạnh trước 27 và thử dùng lại trước, sau 12 s.
- [ ] D + Z với hai hướng ↑ và ↓, chạm 13, chạy từ 25. Kiểm tra độ cong đảo chiều khi đổi đội và đổi phím.
- [ ] D + X rồi Q + D, chạm 10, chạy từ 18. Kiểm tra bóng cao và không phát lệnh chuyền.
- [ ] Volley từ một đường bổng hoặc dùng L khi tập tự do, chạm 12, chạy từ 26. Thử nhả quá muộn để thấy hụt.
- [ ] Giữ D ngoài 15 m, chạm 17, chạy từ 29. Kiểm tra khóa chạy khi lấy đà.
- [ ] Nhấn D nhanh ngoài tầm hoặc đẩy bóng đi trước khi tiếp xúc. Cú hụt khóa 18 khung và không tạo lực.
- [ ] Hậu vệ chắn hoặc thủ môn cản trong lúc vung tiếp. Kiểm tra chân dừng, phản ứng thân người, bóng bật hoặc được bắt và khóa 16 khung.

### LAN 3v3 người thật

- [ ] Sáu PC cùng bản game vào đủ sáu vị trí. Mỗi người chỉ điều khiển một cầu thủ, không đổi sang thủ môn. Kiểm tra tên, tỉ số, kỹ năng và độ khó chung.
- [ ] Lặp lại bảng động tác cho hai màu áo. So sánh thời điểm bóng rời chân, quỹ đạo, hoạt ảnh thủ môn và phản ứng chặn trên máy sút, máy thủ và đồng đội.
- [ ] Người sút thấy camera theo bóng, người ở xa vẫn thấy cầu thủ của mình. Kiểm tra các góc gần cột và sau khi có bàn, kiểm tra lưới chỉ rung một lần.
- [ ] Đổi hiệp, mất mạng rồi vào lại, kiểm tra hồi chiêu, tỉ số, tên ở kết quả và việc cả phòng trở về sảnh.

### Giới hạn cần theo dõi

- Bài thử sáu kết nối trên cùng máy và thử hai cửa sổ Chromium chưa đo được độ trễ giữa sáu máy độc lập. Nên kiểm tra thêm trên Wi-Fi và máy có GPU tích hợp.
- Bộ xương được đọc từ thông số mô hình. Khi đổi chiều dài xương hoặc đổi tên khớp trong Blender, chạy lại phép đối chiếu GLB trước khi phát hành.
- Chưa đo mức giảm FPS trên thiết bị yếu. Lưới chỉ cập nhật khi có sự kiện, vệt chân chỉ tính quanh khung chạm PowerShot. Bản web giữ cơ chế giảm độ phân giải khi tải cao.
- Bóng tự do có thể được chỉnh về điểm chạm trong giới hạn tầm chân. Các pha volley từ đường chuyền ngang nhanh và tranh chấp sát biên cần được chơi thử thêm để cân chỉnh.
