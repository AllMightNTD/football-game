# Cứa lòng, hỗ trợ ngắm và đồng bộ 3v3

## Thử trên web PC

Trong **Tập tự do**, giao bóng hợp lệ bằng S hoặc D, sau đó đưa bóng vào tầm sút. Khi bóng trong tầm, giữ **D + Z** khoảng **0,64 giây**, chọn ← hoặc → rồi nhả D trong vùng vàng. Dùng cùng một vị trí để so hai phía. Quan sát cú sút ở nửa đường bay. Ở chế độ Đấu với máy, đồng đội AI cũng có thể chạy đón bóng.

| Phím mặc định | Cách đọc |
|---|---|
| Mũi tên khi chạy | Giữ chuyển động theo màn hình của góc nhìn ngang. |
| ↑ / ↓ khi ngắm | [GIẢ ĐỊNH] Theo hướng tấn công của đội. ↑ là +X với đội đỏ, −X với đội xanh. ↓ ngược lại. |
| ← / → khi ngắm | → là +Z với đỏ và −Z với xanh. Hai phím đối nhau triệt tiêu trên cùng trục. Hai trục khác 0 cho hướng chéo chuẩn hóa. |
| S, W, A, Q + W | Chốt đủ hai trục tại lúc nhấn chuyền. Nếu không giữ hướng, lấy hướng nhìn. Tập tự do chỉ chuyển người khi có đích. |
| D | Chốt hướng lúc nhả. D nhanh, volley và D + X giữ cách kích hoạt hiện có. |
| D + Z | Chỉ dùng thành phần ngang để chọn phía cong. [GIẢ ĐỊNH] Mặc định cong phải. Khi đang ngắm D + Z, phím hướng chỉ chọn phía cong để tránh đổi cự ly. |
| D + F | Chốt khi tổ hợp được kích hoạt. Giữ cách kích hoạt PowerShot hiện có. |

Mọi phím trong bảng đi qua cấu hình bàn phím đang chọn. Cấu hình WASD và phím tự gán dùng cùng quy tắc. Cần nhả phím và lấy lực lại nếu mất bóng hoặc đổi cầu thủ khi giữ D. Khi đang khóa giao bóng, hệ thống giữ luật cũ, không nạp thanh lực và không hỗ trợ ngắm. B đưa bóng về trạng thái giao bóng.

## Đối chiếu với mã trước thay đổi

Mốc so sánh là `a726275`. Có thể xem chính xác từng tệp bằng `git show a726275:shared/shots.ts`, thay phần sau dấu hai chấm bằng đường dẫn cần xem.

| Điều tra | Bằng chứng trong mã cũ và kết luận |
|---|---|
| Hệ số bằng 0 hoặc mất khi truyền | [shots.ts](../shared/shots.ts) có `SHOT.curl = .94`. [finish.ts](../shared/finish.ts) chép spin vào bóng khi chạm. Hệ số không bằng 0, nhưng cố định theo loại sút. |
| Độ cong chỉ được tính lúc sút | [physics.ts](../shared/physics.ts) có `angle = ball.spin * DT` trong mỗi nhịp. Cùng lúc, hàm trajectory bù ngược ngay lúc rời chân với `-(.285 + Math.max(0,26-power)*.012)*spin`. Ở lực 28,5, bù khoảng 15,35° trước sai số thanh lực. Cú ngắn có thể kết thúc trước khi đường bóng quay lại. |
| Thiếu xoay hình bóng | [pitch.ts](../client/src/pitch.ts) chỉ gọi `axis.set(b.vz,0,-b.vx)` để lăn bóng. Spin cũ là tốc độ đổi hướng, chưa điều khiển xoay quanh trục đứng của mesh. |
| Sai phím cong | [controls.ts](../client/src/controls.ts) lấy trục Z từ ↓ trừ ↑ khi lấy mẫu. requestShot dùng cmd.z và begin suy từ vị trí nếu không có hướng đó. Thay phím sau nhả có thể ảnh hưởng lệnh chờ lấy mẫu. |
| Ma sát triệt ngay | Giảm `ball.spin * .982` mỗi nhịp và xóa nếu tốc độ dưới 6 m/s. Với cú đủ lực, tick đầu vẫn còn xoáy. Sau 60 nhịp chỉ còn khoảng 34% nếu không va chạm. |
| Chân không liên kết | [shotPose.ts](../shared/shotPose.ts) đã dùng side chung để xoay và nghiêng chân. Giữ rig, sửa dữ liệu đầu vào và kiểm tra chân ở khung 13. |
| Chọn người chuyền | passToMate chấm hướng nhìn trừ khoảng cách × 0,036, luôn chọn một người rồi cộng vận tốc × 0,35 giây. Chưa có nón, kiểm tra vật cản hoặc tính thời gian theo lực. |

## Cách tính mới

**[GIẢ ĐỊNH]** Trục đứng là Y. Trong tích có hướng, trục vừa nằm ngang vừa vuông góc hướng sút sẽ tạo thành phần lực thẳng đứng. Để đẩy sang bên, dùng vectơ vận tốc góc **ω = (0, −spin, 0)**. Dạng lưu gọn chỉ cần một số có dấu. Với hướng +X và spin dương, **ω × v** chỉ về +Z, tức bên phải người sút. Khi đổi đội cả hướng tiến và phía phải cùng đảo.

```ts
// shared/physics.ts, tích phân vận tốc góc trên một nhịp
const decay = Math.exp(-k * DT)
const turn = CURL.magnus * spin * (k ? (1 - decay) / k : DT)
const angle = clamp(turn, -bound, bound)
ball.vx = vx * Math.cos(angle) - vz * Math.sin(angle)
ball.vz = vz * Math.cos(angle) + vx * Math.sin(angle)
```

Phép quay vận tốc là nghiệm của gia tốc Magnus trong mặt phẳng ngang, giữ độ lớn vận tốc ngang sau ma sát. Tại spin bằng 0, bỏ qua hoàn toàn phép quay. Mô phỏng vẫn chạy 60 Hz. Thủ môn dự báo bằng cách chạy cùng hàm stepBall trên bản sao tới mặt phẳng cản và nội suy điểm cắt. Phản xạ và sai số theo độ khó vẫn được áp dụng riêng. Dự báo không biết trước va chạm với cầu thủ khác.

**Cách đo**. D là cự ly từ điểm chạm đến vạch cầu môn dọc trục tấn công. Nội suy vị trí khi tổng quãng đường ngang đạt D/2. Chia độ lệch vuông góc với tiếp tuyến lúc rời chân cho D để đo riêng tác dụng của xoáy. Trần áp dụng cho phần cong này. Báo cáo thêm độ lệch theo hướng tấn công để kiểm tra bên trái, phải sau sai số thanh lực. Giới hạn tốc độ đổi hướng trên mỗi mét xuất phát từ cận độ lệch tại D/2 bằng độ cong trên mét × D²/8, có bù một nhịp rời rạc. Không tính quãng sau khi bóng đổi hướng do đập người hoặc khung gỗ.

| Đội, seed 97, cầu thủ ở X = ±6 m, Z = 0, thanh 80% | D | ω có dấu theo người sút | Lệch theo hướng tấn công | Phần cong so với tiếp tuyến |
|---|---:|---:|---:|---:|
| Đỏ hoặc xanh, ← | 13,208 m | −17,10 rad/s | −4,280% | −5,007% |
| Đỏ hoặc xanh, → | 13,268 m | +17,10 rad/s | +4,301% | +5,028% |

Chênh lệch độ lớn hai phía theo hướng tấn công khoảng 0,49%. Vị trí mũi chân khi tiếp xúc khác nhau theo phía cong.

## Tham số

Chỉnh tại [shared/tuning.ts](../shared/tuning.ts). Các giá trị [GIẢ ĐỊNH] là lựa chọn ban đầu để thử cảm giác điều khiển.

| CURL | Trước | Hiện dùng | Đơn vị / ý nghĩa |
|---|---|---|---|
| spinPerPower | Đổi hướng cố định 0,94 rad/s | 0,6 | rad/s trên mỗi đơn vị lực |
| maxSpin | Chưa có | [GIẢ ĐỊNH] 18 | rad/s |
| magnus | Chưa có | [GIẢ ĐỊNH] 0,05 | Hệ số trong khoảng 0,02–0,05 |
| decay | ×0,982 mỗi tick | 0,8 | 1/s, trong không khí |
| groundDecay | Ngắt dưới 6 m/s | [GIẢ ĐỊNH] +1,7 | 1/s, cộng khi lăn |
| bounceRetention / impactRetention | Chưa tách | [GIẢ ĐỊNH] 82% / 28% | Phần còn lại sau nảy sân / va người hoặc khung |
| maxMidpointRatio | Chưa có | 8% | Phần cong tại nửa cự ly |
| defaultSide / trail | Theo vị trí / luôn có vệt | +1 / bật | +1 phải, −1 trái. Vệt có thể tắt. |

| ASSIST | Trước | Tập luyện | LAN |
|---|---|---:|---:|
| pass | Tự chọn bắt buộc | 70% | 50% |
| facingCone / keyCone | Không giới hạn | ±45° / ±40° | ±45° / ±40° |
| radius theo chiều dài sân, S / W / A / Q + W | Không giới hạn | [GIẢ ĐỊNH] 45 / 70 / 85 / 100% | Như tập luyện |
| laneRadius / blockedPenalty / distancePenalty | Chỉ phạt cự ly | [GIẢ ĐỊNH] 0,85 m mỗi bên / 60 điểm / 0,15 điểm mỗi mét | Như tập luyện |
| lead / marker | 0,35 s / chưa có | Bật / bật | Bật / bật |
| throughLead / maxFlight / receiveGrace | 3,8 m / chưa có / chưa có | 3,8 m / [GIẢ ĐỊNH] 2,6 s / 0,24 s | Như tập luyện |
| shot / curl | Chưa có | 40% / 15% | 25% / 10% |
| powerFactor | Chưa có | [GIẢ ĐỊNH] ×0,5 nên còn 20% | ×0,5 nên còn 12,5% |
| shotRange / goalAngle | Chưa có | [GIẢ ĐỊNH] 14 m / 60° | Như tập luyện |
| cancelAngle / margin | Chưa có | 35° / 15% chiều rộng mỗi bên | Như tập luyện |
| keeperOffset / oppositeChance | Chưa có | [GIẢ ĐỊNH] 0,35 m / dễ 85%, vừa 65%, khó 45% | Như tập luyện |

**Chuyền**. [GIẢ ĐỊNH] Đồng đội AI được nhận bóng. Bỏ thủ môn, người đang hồi phục, vung chân hoặc bị hạn chế chạm bóng. Mỗi độ lệch tính một điểm, cộng phạt theo cự ly và chắn đường. Chọn tổng thấp nhất. Lực và độ bổng lấy từ công thức trước hỗ trợ, giữ nguyên giữa hai mức. Với đích hợp lệ, pha hướng gốc và hướng đồng đội theo mức hỗ trợ rồi cộng vận tốc người nhận × thời gian bóng đi. Ước lượng lặp trước khi đá bằng ma sát và độ nảy thật. W có thêm khoảng trống chọc khe. Bỏ điểm đón ngoài vạch hoặc xa hơn tầm bóng. Bot chạy tới điểm đã chốt. Vòng xanh ngọc báo đường thoáng, cam báo đường bị chặn. Nếu không có đích, chuyền theo hướng thô và giữ người đang chọn. Hướng thô vẫn có thể đưa bóng ra ngoài nếu người chơi chủ ý hướng ra biên.

**Sút**. Chọn góc theo vị trí thủ môn và một lần lấy số từ bản sao seed. Điểm ngắm trước sai số nằm trong ±1,96 m từ tâm khung 5,6 m. Khi mức sửa quá lớn hoặc điểm ngang của D + Z nằm ngoài biên an toàn thì bỏ hỗ trợ. [GIẢ ĐỊNH] Độ sâu là khoảng tới điểm rơi, điều chỉnh qua vận tốc đứng ban đầu. D + Z giữ nguyên hướng ngang và dấu xoáy. Sút xa tự động, volley, lốp bóng và đá phạt giữ logic riêng. Không sửa lực, sai số hoặc rủi ro sút hụt của thanh lực. Điểm ngắm an toàn không bảo đảm bóng vào lưới.

**Tắt hỗ trợ**. Đặt pass, shot và curl về 0 ở chế độ cần kiểm tra. Chuyền sẽ dùng đúng cơ chế tự chọn cũ. Bàn phím mới gửi vectơ (0,0) khi không giữ phím. Để tương thích, lệnh tập luyện cũ thiếu hẳn trường aim và không có hướng vẫn đi theo hành vi tự chọn cũ.

## LAN và replay

[GIẢ ĐỊNH] Máy chủ quyết định kết quả. Client chỉ gửi thao tác, số thứ tự, nhịp và hướng đã chốt. Máy chủ chọn đường chuyền từ đội hình khi nhận lệnh, kiểm tra lại quyền đá khi xử lý. Máy chủ dùng thời gian giữ đã quan sát và chặn phần lực cộng dư nếu gói nhả đến trễ. Không đọc lực hay mục tiêu do client tự đặt.

- Thông tin cú sút nằm ở swing rồi release, gồm thao tác, nhịp, seed, phía cong, thanh lực, mục tiêu và trạng thái lúc tiếp xúc. Chuyền dùng effect với hướng, lực, độ bổng và đích đón. Bản tin rút gọn hiện có mang các trường mới.
- Giữ tốc độ truyền 20 Hz và mô phỏng 60 Hz. Không tạo kênh truyền bóng từng khung hình. Client và replay nội suy qua đúng nhịp chạm, tránh xoay bóng sớm.
- Bỏ seq hoặc tick cũ, lặp lại trạng thái giữ trong tối đa 11 nhịp im lặng và trung hòa ở nhịp 12. Một lần nhấn hoặc nhả chỉ được xử lý một lần. Không tua ngược bóng. Mất hẳn gói nhả có thể làm mất cú sút.
- [GIẢ ĐỊNH] Đo trễ 150 ms bằng cách lùi riêng gói nhả 9 nhịp, so vị trí ở cùng tuổi đường bay với người sút đứng yên. Dung sai 1 mm. Thời điểm nhìn thấy cú sút vẫn lùi 9 nhịp. Không suy ra hai máy có cùng hình ở cùng thời gian thực khi đang tranh bóng.

## Kiểm thử và mã nguồn

Mốc gốc có 103 test. Kết quả cuối **137/137 Vitest** trong 15 tệp, gồm 30 mã yêu cầu và 4 ca bổ sung cho thao tác giữ phím, biên dọc, đổi góc khi thủ môn lệch và chọn đích tại máy chủ. Các ca mới dùng seed 97, vị trí và input cố định. Mã nguồn đầy đủ có trong từng liên kết bên dưới.

| Bước | Tệp triển khai | Kiểm thử đã chạy |
|---|---|---|
| A. Điều khiển và vật lý | [controls.ts](../client/src/controls.ts), [shots.ts](../shared/shots.ts), [finish.ts](../shared/finish.ts), [physics.ts](../shared/physics.ts), [keeper.ts](../shared/keeper.ts), [training.ts](../shared/training.ts), [tuning.ts](../shared/tuning.ts) | [curl.test.ts](../tests/curl.test.ts) qua 11 ca trước khi thêm mesh. Lần đầu 113/114, test thời gian mạng qua sau khi chạy lại. |
| B. Hiển thị | [ball.ts](../client/src/ball.ts), [pitch.ts](../client/src/pitch.ts), [kickFX.ts](../client/src/kickFX.ts) | Thêm TC-A-07, nhóm hồi quy 72/72. |
| C. Chọn đích chuyền | [assist.ts](../shared/assist.ts) mới, training.ts, tuning.ts, pitch.ts | [assist.test.ts](../tests/assist.test.ts) mới, TC-B-01 đến 03 và 06 đến 07. Nhóm hồi quy 77/77. |
| D. Đón bóng | assist.ts, training.ts, tuning.ts | TC-B-04 và 05, nhóm hồi quy 79/79. So với thời gian bay thực tế thay cho mốc ước đoán 1,1 giây. |
| E. Hỗ trợ sút | assist.ts, finish.ts, shots.ts, training.ts, tuning.ts | TC-B-08 đến 14, nhóm hồi quy 86/86. |
| F. LAN | [protocol.ts](../shared/protocol.ts), [sync.ts](../client/src/sync.ts), [match.ts](../server/match.ts), [interpolate.ts](../client/src/interpolate.ts), training.ts, finish.ts, shots.ts | [kickSync.test.ts](../tests/kickSync.test.ts) mới, nhóm hồi quy 91/91. Bộ đầy đủ phát hiện lệnh chuyền cũ thiếu aim, đã khôi phục tương thích. |
| Hồi quy web và tài liệu | [replay.spec.ts](../tests/replay.spec.ts), [README](../README.md), [shots.md](./shots.md), tài liệu này | Đặt lại bóng sau khi chạy khỏi tâm sân cho đúng luật giao bóng. Xác nhận phím phải tua tiến, dùng End để thử tới cuối bản ghi có độ dài khác nhau. |

Các nhóm cũ được chạy lại theo tệp vì một số tên không có tiền tố TC. Đối chiếu TC-8.1-* và TC-8.5-04 với nhóm pha sút, pose, khung tiếp xúc và chuyển trạng thái trong [shots.test.ts](../tests/shots.test.ts). Cùng tệp có nhóm thanh lực mục 9, tám hướng mục 10.1 và giao bóng mục 10.2. Kiểm tra thêm [thủ môn và futsal](../tests/futsal.test.ts), [phím và kỹ thuật](../tests/football.test.ts), [kỹ năng](../tests/skills.test.ts), [đồng bộ](../tests/sync.test.ts) và [vật lý cũ](../tests/physics.test.ts).

| Mã | Kết quả | Tiêu chí |
|---|---|---|
| TC-A-01 | Pass | Hai đội đều cong phải trên ngưỡng [GIẢ ĐỊNH] 1,5% cự ly, spin ban đầu 17,1 rad/s. |
| TC-A-02 | Pass | Cong trái, chênh độ lớn so với phải dưới 5%. Thử thêm giữ phím thật 38 nhịp. |
| TC-A-03 | Pass | Không hướng, ↑ và ↓ cho cùng trạng thái bóng như →. |
| TC-A-04 | Pass | Giữ cả bốn phím cho cùng kết quả với không hướng. |
| TC-A-05 | Pass | Đổi hướng ngay sau khi nhả, 24 nhịp tiếp theo trùng hoàn toàn. |
| TC-A-06 | Pass | Sút đứng 31 m/s và PowerShot 40,3 m/s, spin 0, kiểm tra ma sát và phương vận tốc trong 14 nhịp. |
| TC-A-07 | Pass | Điểm trên mesh xoay đúng dấu và góc sau 1/60 giây, đối chiếu tới 10 chữ số thập phân. |
| TC-A-08 | Pass | 24 nhịp quay liên tục cùng dấu, không vượt tích hệ số Magnus × trần spin × dt. |
| TC-A-09 | Pass | Sau 0,4 s đúng hàm mũ đến 10 chữ số thập phân. Va sân và va người giảm thêm theo cấu hình. |
| TC-A-10 | Pass | Thủ môn dự báo điểm cắt với độ chính xác 8 chữ số thập phân. Dự đoán thẳng sai trên 1 m. Liên hệ nhóm TC-1.1. |
| TC-A-11 | Pass | Khung 13, chân phải nghiêng đúng ±12° theo dấu cong. Liên hệ TC-8.1-03. |
| TC-A-12 | Pass | Thử ±1.000 rad/s ở 2, 6, 12, 20, 30, 39 m. Sau giới hạn, spin không vượt 18 rad/s, độ cong tối đa 8%. |
| TC-B-01 | Pass | Hướng nhìn trước chọn vị trí 0, quay sang hướng trống thì giữ hướng thô. |
| TC-B-02 | Pass | Hướng trái chọn vị trí 1, loại người đang hồi phục và không tự chuyển người nếu mất đích. |
| TC-B-03 | Pass | Đối thủ ở giữa đoạn 8 m khiến đích thoáng lệch khoảng 30° được ưu tiên. Nếu chỉ còn đường bị chắn, cờ cảnh báo bật. |
| TC-B-04 | Pass | Sệt và bổng đều đón trước trên 1 m. Bóng qua điểm đón trong bán kính 0,22 m, lệch thời gian dưới 2 nhịp. |
| TC-B-05 | Pass | Bot thu hẹp khoảng cách đến điểm chọc khe trên 1,5 m trong 24 nhịp. |
| TC-B-06 | Pass | Thủ môn ở cách 5 m không được chọn. Giao bóng khóa không tạo đích hỗ trợ. |
| TC-B-07 | Pass | Hai phím chéo cho hai thành phần vận tốc có độ lớn bằng nhau. Trái và phải triệt tiêu. |
| TC-B-08 | Pass | Từ Z = 3 m, hướng được kéo vào biên an toàn và độ bổng được chỉnh. |
| TC-B-09 | Pass | Quét 45 tổ hợp vị trí và hướng. Mọi đích hợp lệ trước sai số đều trong ±1,96 m. |
| TC-B-10 | Pass | Hủy ở góc lớn hơn 35°, sút xa, volley và giao bóng khóa. |
| TC-B-11 | Pass | Cả hai phía cong giữ đúng trục ngang và thay đổi độ sâu. |
| TC-B-12 | Pass | Thanh lực 42%, 80%, 94% giữ lực và sai số gốc. Nhả quá vùng vàng lệch nhiều hơn ở tâm. |
| TC-B-13 | Pass | Tắt hỗ trợ cho kết quả khớp công thức cũ ở ca sút và chuyền chuẩn. |
| TC-B-14 | Pass | Đối chiếu hai mức ở Tập luyện và LAN cho chuyền, sút thường, D + Z và D + F. |
| TC-C-01 | Pass | Hai mô phỏng cùng seed và input cho đường bay trùng nhau. Tái tạo từ gói rút gọn sai lệch dưới 10⁻⁹ m. |
| TC-C-02 | Pass | Nhả trễ 9 nhịp, giữ nguyên lực và thanh. Sai lệch đường bay ở cùng tuổi cú sút dưới 1 mm. |
| TC-C-03 | Pass | Mất gói giữ, trùng seq, đảo thứ tự. Đúng một lần chạm và dịch chuyển mỗi nhịp không vượt vận tốc × dt + 10⁻⁸ m sau chạm. |
| TC-C-04 | Pass | Đổi người hoặc mất bóng trong lúc nạp, tiếp tục giữ rồi nhả. Lực về 0, không còn cú sút chờ. |

### Chạy lại trong PowerShell

```powershell
$env:TEST_LAN='1'
npm.cmd test -- --maxWorkers=1
npm.cmd run cf:build
$env:TEST_DEV='1'
npm.cmd run test:ui -- tests/training.spec.ts tests/replay.spec.ts tests/lan.spec.ts --workers=1 --trace=off
```

TypeScript và build Cloudflare cục bộ đã qua. Vite cảnh báo gói Three.js sau thu gọn khoảng 529 kB, gzip khoảng 132 kB. Không thêm thư viện. Chưa cập nhật bản công khai.

Trong các lượt chạy Chromium, 4 ca [tập luyện](../tests/training.spec.ts), 3 ca [replay](../tests/replay.spec.ts) và 1 ca [LAN](../tests/lan.spec.ts) đều đã qua, gồm hai cửa sổ điều khiển hai đội và kết nối lại. Có lần bài cảm ứng vượt 55 giây và bài hai cửa sổ vượt 150 giây. Chạy lại riêng lần lượt qua sau 16,1 giây và khoảng 2,1 phút. [Test sáu WebSocket](../tests/network.test.ts) có lần nhận 20 bản tin trong 1,81–1,83 giây, quá ngưỡng 1,4 giây. Lần chạy toàn bộ cuối qua với ngưỡng gốc. Chưa xác định nguyên nhân dao động trên máy thử.

### Kiểm tra thực tế còn nên làm

- [ ] Tập luyện có máy. Giao bóng, thử S, W, A và Q + W với đường thoáng rồi có đối phương chắn. Quan sát vòng chỉ báo, đồng đội chạy đón và thủ môn di chuyển.
- [ ] Tập tự do. So hai hướng D + Z tại vùng vàng, thử đổi phía sau khi nhả, đổi người lúc nạp và nhả quá vùng vàng.
- [ ] 3v3. Sáu người trên sáu máy kiểm tra phía cong cho cả hai đội, độ trễ thực khi tranh bóng và lúc có người kết nối lại. Test sáu socket cục bộ không đo được trải nghiệm này.
- [ ] So tỉ lệ chuyền trúng và trúng khung theo trình độ. Nếu hỗ trợ quá mạnh, giảm pass và shot trước khi đổi sai số thanh lực. Nếu khó chuyền, tách nguyên nhân do nón chọn, lực cũ không đủ tới đích hoặc độ trễ phản ứng của bot.
