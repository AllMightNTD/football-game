# Sân phủi Hà Nội · Bản futsal trên PC

[Mở sảnh](http://localhost:3000) · [Sân tập](http://localhost:3000/training) · [Xem mẫu 3D](http://localhost:3000/characters) · [Hướng dẫn chạy dự án](../README.md)

Mỗi đội có **3 cầu thủ sân và 1 thủ môn máy**. Sáu người chơi LAN giữ sáu vị trí riêng. Chỗ trống lúc bắt đầu được giao cho máy. Chế độ **Đấu với máy** giữ một người do bạn điều khiển, hai đồng đội máy, ba đối thủ máy và hai thủ môn máy. Khi tập tự do, bạn có thể đổi người trong ba cầu thủ sân và hai thủ môn vẫn hoạt động.

![Sân tập PC](../assets/previews/shots-camera.png)

[Xem bảng thời gian 11 động tác sút, phím và camera](./shots.md)

## 1. PowerShot và điều khiển

Dùng phím mũi tên, **E** tăng tốc, **S** chuyền, **W** chọc khe, **A** chuyền bổng hoặc xoạc khi phòng thủ, **D** sút hoặc áp sát, **Space** tắc bóng và **C** rê sát chân. **D + Z** cứa lòng, **D + X** hoặc **Q + D** lốp bóng. Nhấn nhanh **D** để chạm nhanh, nhấn **D** khi bóng bổng để volley. Xem các tổ hợp còn lại trong **Esc**. Chỉ khi tập tự do mới có đổi người.

Nhấn đồng thời **D + F** lúc kiểm soát bóng. Có thể giữ phím nào trước cũng được. Hướng sút khóa khi bắt đầu lấy đà. Vòng tím báo đối phương sắp sút. Đối thủ có thể đoạt bóng trong khoảng này. Thả D sau khi kích hoạt sẽ không tạo cú sút thứ hai. Với sơ đồ WASD, dùng **Space + P**. PowerShot chỉ dùng khi bóng sống.

| Thông số trong [POWER](../shared/tuning.ts) | Mặc định | Ý nghĩa |
|---|---:|---|
| multiplier | 1,30 | Tốc độ đầu 40,3 m/s so với cú sút tối đa 31 m/s |
| degrees | ±4° | Góc lệch ngẫu nhiên trong mặt sân |
| windup | 0,45 s | 27 bước mô phỏng ở 60 Hz |
| cooldown | 12 s | 720 bước thi đấu sau khi sút, giữ qua lần giao bóng tiếp theo |
| stamina | 0 | Game chưa có thanh thể lực. Đây là giá trị dự phòng, chưa có cơ chế trừ thể lực |

**Kiểm thử** trong sân tập bằng D rồi F, F rồi D và thử khi xa bóng. Kiểm tra thanh hồi chiêu, vệt tím và một lần ra chân. **B** đặt lại bóng, lỗi và thời gian hồi kỹ năng trong sân tập. Chọn **Tập lại** để xóa cả tỉ số.

## 2. Thủ môn AI

Trong sân tập, bấm **Esc → Thủ môn AI**. Trong LAN, chủ phòng chọn độ khó trước trận. Đổi mức sẽ hủy trạng thái sẵn sàng của cả phòng để mọi người thấy thiết lập mới.

```mermaid
stateDiagram-v2
    [*] --> Idle
    Idle --> Track: Bóng đến gần
    Track --> Idle: Bóng ở xa
    Track --> Ready: Đối thủ lấy đà hoặc có cú sút tới
    Ready --> Track: Hết nguy hiểm
    Ready --> Dive: Đã phản ứng và cần với xa
    Track --> Collect: Bóng chậm trong vùng cấm
    Collect --> Track: Đối thủ lấy bóng
    Collect --> Hold: Nhặt được bóng
    Ready --> Hold: Bắt dính
    Ready --> Recover: Đẩy bóng hoặc bắt hụt
    Dive --> Hold: Bắt dính
    Dive --> Recover: Đẩy bóng, hụt hoặc hết đà
    Hold --> Recover: Phát bóng
    Hold --> Idle: Quá 4 giây, đối phương hưởng phạt gián tiếp
    Recover --> Track: Trở lại vị trí
```

Thủ môn đứng chờ, dịch ngang và tiến lên khép góc theo vị trí bóng. Lúc đối phương lấy đà, thủ môn vào tư thế chuẩn bị. Sau khi bóng rời chân, AI xét tốc độ, thời gian bóng đến, hướng, xoáy và sai số phán đoán. Khi bóng còn dưới 0,32 giây để tới thủ môn và lệch đủ xa hoặc bay cao, thủ môn có thể lao cản. Kiểm tra va chạm ở từng bước con giúp nhận ra cú sút nhanh. Sau lần thử cản, thủ môn phải hồi phục, tránh thử lại liên tục trên cùng quỹ đạo. Bóng bật ra vẫn có thể bị đá bồi.

| [KEEPER](../shared/tuning.ts) | Dễ | Vừa | Khó |
|---|---:|---:|---:|
| Độ trễ delay (s) | 0,32 | 0,21 | 0,13 |
| Di chuyển pace (m/s) | 3,6 | 4,8 | 5,8 |
| Tầm lao reach (m) | 1,04 | 1,32 | 1,52 |
| Cản cơ sở save | 68% | 85% | 94% |
| Bắt dính cơ sở catch sau khi cản | 58% | 70% | 81% |
| Sai số hướng error (m) | ±0,58 | ±0,34 | ±0,17 |

Các xác suất trên được điều chỉnh theo lực, khoảng cách với bóng và việc phản ứng muộn. Tầm đứng là 0,62 m, tốc độ khi lao bằng 1,37 lần tốc độ thường. Thủ môn tự phát bóng sau 1,4 giây và có kiểm tra riêng ở giây thứ tư. Các ngưỡng này nằm trong [keeper.ts](../shared/keeper.ts) và [training.ts](../shared/training.ts).

**Kiểm thử** bằng bộ 400 cú sút lặp lại cho từng mức trong [futsal.test.ts](../tests/futsal.test.ts). Sút từ 8, 11 và 14 m, tốc độ 19, 25, 31 và 40 m/s, thay đổi điểm xuất phát ngang và đích ngắm. Đây là kịch bản kiểm soát, không dự báo tỉ lệ của người chơi thật.

| Mức | Bắt dính | Đẩy ra | Vào lưới | Tỉ lệ cản |
|---|---:|---:|---:|---:|
| Dễ | 56 | 96 | 248 | 38,0% |
| Vừa | 118 | 152 | 130 | 67,5% |
| Khó | 163 | 151 | 86 | 78,5% |

## 3. Luật để duyệt

Đối chiếu [FIFA Futsal Laws of the Game 2025–26, luật 1, 9–17](https://org.football.ch/portaldata/28/Resources/dokumente/de/10_futsal/10.1.1_FIFA_Futsal_Laws_of_the_Game-2025-2026_EN.pdf?v=1763351417) và [hướng dẫn luật của UEFA](https://www.uefa.com/futsaleuro/news/0262-1083b0377aa6-a225624d90ad-1000--what-is-futsal-a-beginner-s-guide/). Cú đá 10 m có giới hạn 4 giây theo [luật 13](https://org.football.ch/portaldata/28/Resources/dokumente/de/10_futsal/10.1.1_FIFA_Futsal_Laws_of_the_Game-2025-2026_EN.pdf?v=1763351417#page=97).

| Hạng mục | Cách xử lý trong game |
|---|---|
| Áp dụng | Sân 40 × 20 m, vùng cấm theo hai cung 6 m tính từ cột, bóng nảy thấp, không việt vị. Hệ số nảy dọc 0,26 là lựa chọn vật lý của game. |
| Áp dụng | Chỉ xử lý khi toàn bộ bóng vượt vạch. Biên dọc cho đội đối phương đá bằng chân. Biên ngang cho phát bóng hoặc phạt góc tùy lần chạm cuối, kể cả pha đẩy của thủ môn. Cột và xà vẫn gây bật bóng. |
| Áp dụng | Đá biên, góc và phạt thông thường trong 4 giây. Quá thời gian sẽ đổi quyền đá biên, chuyển sang phát bóng hoặc phạt gián tiếp. Không công nhận bàn thẳng từ đá biên, phạt gián tiếp và phát bóng từ cầu môn. |
| Áp dụng | Thủ môn cầm bóng quá hạn bị phạt gián tiếp. Lỗi trực tiếp cộng dồn theo từng đội, xóa ở hiệp hai. Lỗi trong vùng cấm của đội phạm lỗi cho đá 6 m. |
| Giản lược | Phát hiện xoạc chạm người gần bóng trước khi đoạt bóng. Từ lỗi thứ sáu ngoài vùng cấm luôn đá 10 m, không có hàng rào. Bỏ tùy chọn đá tại điểm phạm lỗi gần cầu môn hơn. |
| Giản lược | Chọn cầu thủ gần điểm đá, đưa các cầu thủ sân đối phương ra cách tối thiểu 5 m và cố định vị trí đến khi đá. Dùng mũi tên để ngắm, S để chuyền, D để sút. Phạt 6 m và 10 m bắt buộc sút. AI đá sau khoảng 0,67 giây. Riêng phạt 6 m có tự sút sau 10 giây để phòng mất kết nối. |
| Quy ước 3v3 | Bo góc ở hàng chắn phía ngoài. Mỗi đội 3 cầu thủ sân và 1 thủ môn AI, giữ gôn 5,6 × 2,25 m và bán kính bóng 0,215 m của game. Gôn chuẩn futsal là 3 × 2 m. |
| Quy ước 3v3 | Khóa thủ môn trong vùng cấm. Futsal cho phép thủ môn rời vùng cấm. Đội đỏ luôn công sang phải. Hai hiệp LAN 3 phút theo đồng hồ chạy liên tục, nghỉ 10 giây. Tập luyện không giới hạn thời gian. |
| Chưa áp dụng | 5v5, thay người, hội ý, thẻ và truất quyền, lợi thế, lỗi dùng tay, kiểm soát mọi trường hợp chạm hai lần hoặc chuyền về, kéo dài hiệp để thực hiện phạt, luân lưu và VAR. Không mô phỏng trọng tài hay mọi thủ tục đặt bóng. |

**Kiểm thử** bằng cách đưa bóng qua từng biên, chờ hết 4 giây, thử đá vào gôn trực tiếp, xoạc trễ trong và ngoài vùng cấm. Các ca tự động đặt tình huống lỗi thứ sáu, chạm bóng thứ hai của cầu thủ khác, đổi hiệp và thủ môn chậm phát.

## 4. Lưới rung

[Xem bàn thắng trên bản web PC](../assets/previews/futsal-goal.png)

[net.ts](../client/src/net.ts) sử dụng vị trí, vận tốc và thời điểm bóng qua vạch do mô phỏng cung cấp. Biến dạng cục bộ theo hướng sút, ghim khung và đáy, rồi trả các đỉnh về vị trí gốc. Chỉ cập nhật khi có va chạm. Máy khách tự vẽ từ cùng sự kiện, không truyền vị trí từng đỉnh qua LAN. Tùy chọn giảm chuyển động của hệ thống tắt rung. Không thêm âm thanh hay rung máy quay.

| Thông số [NET](../shared/tuning.ts) | Giá trị | Tác dụng |
|---|---:|---|
| spring | 112 | Độ cứng trên đơn vị khối lượng |
| damping | 9 | Mức tiêu hao dao động |
| amplitude | 0,64 m | Hệ số biên độ trước suy giảm cho cú 31 m/s |
| radius | 1,12 m | Độ rộng vùng biến dạng |
| Thời lượng trong net.ts | 1,35 s | Ngừng cập nhật và khôi phục tọa độ |

**Kiểm thử** bằng cú thường và PowerShot về hai đầu sân. Kiểm tra phần lưới gần bóng, khung cố định và lưới đứng yên trước giao bóng. Bài thử tự động đối chiếu vị trí từng đỉnh trên lưới mẫu sau khi rung. Cần đo FPS trên GPU yếu thực tế.

## 5. Tên và lưu trữ

Bấm tên ở góc trái sảnh, nhập 3–12 ký tự chữ, số và khoảng trắng đơn giữa các từ. Cả trình duyệt và máy chủ chuẩn hóa Unicode NFC, loại ký tự đặc biệt. Tên lưu trong IndexedDB của địa chỉ web đang dùng. Nếu trình duyệt chặn lưu trữ, sảnh cảnh báo. Tên hiển thị trên HUD, hàng dưới tỉ số, đội hình trong Esc, cuối hiệp và kết quả LAN. Sân tập vẫn giữ tên mẫu khi chưa đặt tên riêng. Tên cũ ngoài giới hạn sẽ dùng tên dự phòng.

**Kiểm thử** bằng “Hà Nội 7”, tải lại, vào sân rồi kết thúc trận. Thử tên quá ngắn, có dấu # và có hai dấu cách liền nhau. Dùng cùng địa chỉ máy chủ khi kiểm tra lưu qua lần tải lại.

## 6. Tạo hình và chuyển động

[Ba mẫu sau khi dựng](../assets/previews/futsal-lineup.png) giữ chất liệu hoạt hình, viền mực và dáng cách điệu. Thêm tiết diện tại vai, khuỷu, hông và gối, làm mượt pháp tuyến cạnh bên, giữ mặt cắt và chi tiết trang trí. Tỉ lệ đầu lần lượt 23,5%, 24,5% và 24,8% cho thủ môn, hậu vệ và tiền đạo. Cánh dùng lại mẫu tiền đạo với tông nâu để phân biệt, còn dùng chung số áo 10. Tên cánh mặc định là Trúc Bạch.

Bộ trộn xương chuyển động trong 0,14 giây khi đổi nhịp chạy và 0,075 giây khi vào tư thế sút, chuyền hoặc lao. Tư thế lấy đà dùng lại clip đang phát. Trang Đội hình vẫn cho dừng chính xác tại khung được chọn.

**Kiểm thử** ở [trang Đội hình](http://localhost:3000/characters) bằng xoay mẫu, tua từng clip và bật bộ xương. Trên sân, chạy, dừng, xoay, chuyền rồi sút liên tiếp. Đã kiểm tra 6 tệp nguồn và xuất, 50 phép thử biến dạng và 48 lượt kiểm tra clip.

## Tệp và mã nguồn

Mã hoàn chỉnh nằm trong các tệp dưới đây. Giữ nguyên Three.js, Zod, idb, WebSocket và Blender của dự án. Không thêm gói phụ thuộc.

| Phần | Tệp mới | Tệp cập nhật |
|---|---|---|
| Cấu hình và AI | [shared/tuning.ts](../shared/tuning.ts), [shared/keeper.ts](../shared/keeper.ts) | [shared/training.ts](../shared/training.ts), [shared/physics.ts](../shared/physics.ts) |
| Luật, phòng và mạng | [shared/futsal.ts](../shared/futsal.ts) | [shared/rules.ts](../shared/rules.ts), [shared/protocol.ts](../shared/protocol.ts), [server/rooms.ts](../server/rooms.ts), [client/src/sync.ts](../client/src/sync.ts) |
| Phím, HUD, tên | | [controls.ts](../client/src/controls.ts), [training.ts](../client/src/training.ts), [training.css](../client/src/training.css), [profile.ts](../client/src/profile.ts), [lobby.ts](../client/src/lobby.ts), [style.css](../client/src/style.css), [periods.ts](../client/src/periods.ts) |
| Sân, hiệu ứng, lưới | [client/src/net.ts](../client/src/net.ts) | [arena.ts](../client/src/arena.ts), [pitch.ts](../client/src/pitch.ts), [kickFX.ts](../client/src/kickFX.ts), [build_props.py](../tools/blender/build_props.py), [hanoi.blend và hanoi.glb](../assets/props/) |
| Nhân vật | | [character.spec.json](../shared/character.spec.json), [build_characters.py](../tools/blender/build_characters.py), [characters.ts](../client/src/characters.ts), [motion.ts](../client/src/motion.ts), [toon.ts](../client/src/toon.ts), [catalog.json, goalkeeper, defender, striker dạng blend và glb](../assets/characters/) |
| Kiểm thử và tài liệu | [tests/futsal.test.ts](../tests/futsal.test.ts), tài liệu này, ảnh futsal trong [previews](../assets/previews/) | [README](../README.md), [test-match.ts](../scripts/test-match.ts), [football](../tests/football.test.ts), [physics](../tests/physics.test.ts), [rules](../tests/rules.test.ts), [network](../tests/network.test.ts), [training](../tests/training.spec.ts), [LAN](../tests/lan.spec.ts), [lobby](../tests/lobby.spec.ts), [periods](../tests/periods.spec.ts) |

## Lệnh kiểm tra trên Windows

Chạy trong thư mục dự án với Node và Blender đã cấu hình. Hai lệnh dựng chỉ cần khi thay đổi nguồn mô hình. Sao lưu các mẫu đã sửa trực tiếp trong Blender trước khi ép dựng lại.

```powershell
npm.cmd run build:props -- --force-rebuild
npm.cmd run build:characters -- --force-rebuild
npm.cmd run check:rig
$env:TEST_LAN='1'
npm.cmd test -- --maxWorkers=1
npm.cmd run build
npm.cmd run test:ui -- --workers=1
npm.cmd run test:match
```

## Checklist nghiệm thu

### Tập luyện trên PC

- [ ] Mở sân bằng chuột và bàn phím. Kiểm tra dải phím, góc gần, lăn chuột, toàn sân và bản đồ tám cầu thủ.
- [ ] Bật Đấu với máy. Chuyền và thử đổi người, kiểm tra bạn vẫn giữ một người.
- [ ] Thử D + F ở cả hai thứ tự, mất bóng lúc lấy đà, thả D và dùng lại trước hoặc sau 12 giây.
- [ ] Thử ba mức thủ môn, sút gần, sút góc và đá bồi sau khi bóng bật ra.
- [ ] Thử đá biên, phạt góc, phát bóng, các cú phạt và thời hạn 4 giây.
- [ ] Xem lưới hai phía, kiểm tra chuyển động tay chân, giảm chuyển động và FPS trên máy yếu.
- [ ] Đổi tên, tải lại cùng địa chỉ, xác nhận HUD và tỉ số.

### Sáu người chơi LAN thực tế

[Xem sảnh LAN](../assets/previews/futsal-lan-lobby.png) · [Xem góc máy khi thi đấu](../assets/previews/futsal-lan-pitch.png) · [Xem bảng kết quả](../assets/previews/futsal-result.png)

- [ ] Mở cùng địa chỉ LAN từ sáu PC. Mỗi người đặt tên riêng và chọn một trong sáu vị trí. Thủ môn là AI.
- [ ] Chủ phòng đổi mức khó. Khách thấy đúng mức, không tự sửa được. Cả sáu sẵn sàng lại.
- [ ] So sánh tên, đồng hồ, hướng tấn công, số lỗi, người đá và tỉ số trên cả hai đội.
- [ ] Thử hai người tranh bóng trong lúc PowerShot lấy đà. Kiểm tra một cú sút, một lần trừ hồi chiêu và một sự kiện lưới nếu có bàn.
- [ ] Ngắt và nối lại một máy, kiểm tra vị trí cũ, tiếp tục hai hiệp và xem tên ở bảng kết quả.
- [ ] Đối chiếu độ trễ khi có tải Wi-Fi, FPS và việc cùng về phòng chờ.

Đã chạy thử hai phiên Chromium và sáu kết nối WebSocket trên một máy. Trận đủ 385 giây cho 7.699 bản cập nhật giống nhau trên cả sáu kết nối. Checklist phần cứng trên dành cho buổi thử sáu người thật.

Khi hai cửa sổ dùng chung bộ dựng WebGL phần mềm và máy chịu tải cao, đã có lần trình duyệt tự kết nối lại giữa lúc gửi lệnh. Game giảm độ phân giải của riêng cảnh 3D và tạm ẩn lớp viền khi tốc độ khung hình xuống rất thấp. HUD vẫn giữ độ nét. Bài thử kết nối lại chủ động bằng hai cửa sổ đã đạt sau điều chỉnh. Cần chú ý hiện tượng mất thao tác trong lúc nối lại khi thử trên máy yếu.
