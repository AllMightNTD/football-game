# Sân phủi Hà Nội · 3v3

[Chơi trực tuyến trên Cloudflare](https://san-phui-ha-noi-3v3.dungtiennguyen140602.workers.dev/) · [Cấu hình, kiểm thử và triển khai](./docs/cloudflare.md)

Bản web **3v3 futsal** chạy trực tiếp trong trình duyệt máy tính có WebGL 2. Mở [sảnh chính](http://localhost:3000) để tạo phòng LAN hoặc [sân tập](http://localhost:3000/training) để tập trên máy này.

[Bước 11 · Lịch sử, replay và cache 3D](./docs/replays.md) · [Bước 10 · LAN và đồ họa PC](./docs/lan-pc.md) · [Hệ thống sút, camera, bảng thông số và checklist](./docs/shots.md) · [Hướng dẫn bản futsal](./docs/futsal.md) · [Ảnh sân PC](./assets/previews/shots-camera.png) · [Kết quả](./assets/previews/futsal-result.png)

Mỗi đội có một cầu thủ cánh, một hậu vệ, một tiền đạo và một thủ môn AI. Trận LAN dùng chung mô phỏng trên máy chủ và hỗ trợ tối đa sáu người. Máy điều khiển những chỗ trống. Trong [Đội hình](http://localhost:3000/characters), bạn có thể chọn mẫu xuất phát cho sân tập. Trong phòng LAN, chọn ô trống hoặc đề nghị đổi vị trí với người chơi khác trước khi sẵn sàng.

## Chạy nhanh trên Windows

Dùng PowerShell tại thư mục gốc. Nếu PowerShell chặn `npm.ps1`, thay `npm` bằng `npm.cmd` trong các lệnh dưới đây.

```powershell
Set-Location C:\FootBall
node --version
npm --version
npm ci
npm run check:blender
npm run dev
```

Chỉ cần `npm ci` sau khi tải mã nguồn hoặc thay đổi tệp khóa. Nếu đã có server trên cổng 3000, mở luôn trang đang chạy. Để phát triển song song, đặt `$env:PORT = '3001'` trước lệnh `npm run dev`. Chạy các lệnh từ thư mục chứa `blender.config.json`.

### Yêu cầu máy host

- Cài [Node.js](https://nodejs.org/) kèm npm. Chọn Node 22 từ 22.18, Node 24 hoặc Node từ 26. Đã kiểm tra trên Node 26.15.0 với npm 11.21.3. Script dev dùng khả năng chạy TypeScript trực tiếp của Node.
- Cài [Blender](https://www.blender.org/download/) từ **4.0.0** để chạy bước 2. Script dùng Python và `bpy` đi kèm Blender. Máy đã thử chạy Windows với Blender 5.3.1. Chưa chạy thử trực tiếp trên 4.x, macOS hoặc Linux.
- Máy khác chỉ cần trình duyệt và cùng mạng với host. Mọi font, hình và mã phía client được phục vụ từ host.

### Thử LAN

1. Trên máy host, mở [sảnh chính](http://localhost:3000). Chờ chỉ báo LAN hiện thời gian khứ hồi, tính bằng ms.
2. Nhấn tên cầu thủ ở góc trái để đổi tên. Chọn **Tạo phòng**. Mã luôn có bốn chữ số, kể cả số 0 ở đầu.
3. Chọn **Mời bạn**. Trên thiết bị thứ hai, quét mã QR để mở liên kết có dạng `http://<IPv4>:3000/?room=0123`. Nhập tên rồi chọn **Vào phòng**. Có thể mở địa chỉ LAN do terminal in ra và nhập mã thủ công. Nếu host có nhiều card mạng, chọn địa chỉ cùng mạng với người chơi trong hộp mã QR.
4. Chọn đội và vị trí. Mỗi người nhấn **Sẵn sàng**, kể cả chủ phòng. Chủ phòng nhấn **Bắt đầu** khi đủ người mong muốn. Máy chơi ở các vị trí còn trống. Sau khi bắt đầu, chỉ người vừa mất kết nối có thể trở lại trận hiện tại.
5. Nếu máy khác không mở được trang, kiểm tra cùng Wi-Fi hoặc Ethernet, chế độ cách ly thiết bị của mạng khách và quyền nhận kết nối TCP của Node trên mạng riêng. Địa chỉ `localhost` trên điện thoại trỏ về chính điện thoại. Dùng IPv4 mà host in ra. IP có thể thay đổi sau khi kết nối lại mạng.

Trang và WebSocket `/ws` dùng chung cổng HTTP. Server lắng nghe trên `0.0.0.0` cho LAN IPv4. Chỉ dùng trong mạng riêng tin cậy. Dữ liệu phòng nằm trong RAM và mất khi dừng server. Trình duyệt lưu hồ sơ, thiết lập, kết quả, replay và mẫu 3D trong IndexedDB. Mỗi nguồn truy cập có vùng lưu riêng. Trình duyệt chặn lưu trữ vẫn vào phòng được nhưng thay đổi chỉ dùng trong phiên đó.

## Xác minh Blender

### 1. Kiểm tra phiên bản bằng dòng lệnh

Khi Blender có trong PATH, chạy lệnh sau.

```powershell
blender --version
```

Nếu PowerShell không tìm thấy lệnh, chạy thẳng file thực thi. Ví dụ trên máy đã kiểm tra, dòng đầu là `Blender 5.3.1`.

```powershell
& 'C:\Program Files\Blender Foundation\Blender 5.3\blender.exe' --version
```

### 2. Kiểm tra phát hiện tự động và chạy Python

```powershell
npm run check:blender
npm run check:blender -- --verbose
npm run --silent check:blender -- --json
```

Chọn một trong ba lệnh tùy mức chi tiết cần xem. Lệnh đầu in nguồn phát hiện, đường dẫn, phiên bản, mức tối thiểu, thông báo và thời gian. Hai lệnh sau trả thêm stdout và stderr. Mã thoát 0 tương ứng với kết quả thành công, mã 1 báo lỗi.

Ví dụ kết quả đạt trên máy host này

```text
Tự phát hiện: C:\Program Files\Blender Foundation\Blender 5.3\blender.exe
Blender 5.3.1 (tối thiểu 4.0.0)
[OK] Headless thành công · bpy tạo khối 8 đỉnh · 24 FPS · có bộ xuất glTF.
```

`server/blender/discover.ts` ưu tiên lần lượt biến môi trường `BLENDER_PATH`, trường `path` trong [blender.config.json](./blender.config.json), các thư mục cài đặt thường gặp theo hệ điều hành rồi PATH. Đường dẫn sai được ghi vào danh sách cảnh báo. Nếu tìm thấy bản thực thi được nhưng quá cũ, hãy trỏ tới bản mới hơn.

Có thể chọn một bản cụ thể cho phiên PowerShell hiện tại bằng lệnh sau.

```powershell
$env:BLENDER_PATH = 'C:\Program Files\Blender Foundation\Blender 5.3\blender.exe'
& $env:BLENDER_PATH --version
npm run check:blender
```

Trên macOS có thể dùng `export BLENDER_PATH="/Applications/Blender.app/Contents/MacOS/Blender"`. Trên Linux có thể dùng `export BLENDER_PATH=/usr/bin/blender`.

Để đặt cố định ở cấp dự án, sửa trường `path` trong cấu hình. Đường dẫn phải đến file thực thi. Để chuỗi rỗng để tự tìm.

```json
{
  "path": "C:/Program Files/Blender Foundation/Blender 5.3/blender.exe",
  "minVersion": "4.0.0",
  "timeoutMs": 60000
}
```

Node dùng `child_process.spawn` với danh sách tham số và giới hạn thời gian cho từng lệnh. Sau khi kiểm tra phiên bản, lệnh tương đương là

```powershell
blender -b --factory-startup --python-exit-code 1 --python tools/blender/probe.py
```

Script tạo một khối trong cảnh tạm theo hệ mét, kiểm tra 8 đỉnh, 24 FPS và khả năng truy cập toán tử xuất glTF. Dòng `PHUI_PROBE=...` chứa JSON để Node đối chiếu phiên bản và kết quả. Không có thao tác lưu cảnh hoặc xuất model trong bước này.

### 3. Kiểm tra khi server chạy

Mở [trang Blender trên máy host](http://localhost:3000/admin) để xem đường dẫn, phiên bản, thời gian, cảnh báo và nhật ký. Nút **Kiểm tra lại** chạy lại toàn bộ phép thử. Trang và API `/api/blender` yêu cầu truy cập qua loopback, kể cả khi đang ngồi trên máy host.

Server tự kiểm tra Blender ở chế độ nền sau khi bắt đầu lắng nghe. Khi không có Blender, sảnh vẫn hoạt động và trang quản trị cho biết trạng thái bộ GLB dự phòng. Để bỏ qua phép thử khi khởi động, chạy `npm run dev -- --skip-blender` hoặc `npm start -- --skip-blender`.

## Bước 3 · Dựng nhân vật

Mở [shared/character.spec.json](./shared/character.spec.json) để chỉnh các mẫu. [shared/character.ts](./shared/character.ts) kiểm tra đầu vào trước khi chạy [build_characters.py](./tools/blender/build_characters.py). Các giá trị chiều dài dùng mét. `height` tính từ mặt đất đến đỉnh tóc, không tính nón. `headRatio` là tỉ lệ chiều cao đầu so với toàn thân.

| Vị trí | Mẫu | Cao | Trang phục | Tệp |
| --- | --- | --- | --- | --- |
| Thủ môn | Long Biên · 1 | 1,82 m | Áo xanh, găng tay, nón lá | [Blender](./assets/characters/goalkeeper.blend) · [GLB](./assets/characters/goalkeeper.glb) |
| Hậu vệ | Ba Đình · 5 | 1,73 m | Áo ba lỗ, khăn rằn, quần lửng, dép tổ ong | [Blender](./assets/characters/defender.blend) · [GLB](./assets/characters/defender.glb) |
| Tiền đạo | Hồ Tây · 10 | 1,65 m | Áo đỏ, quần short, băng cổ tay | [Blender](./assets/characters/striker.blend) · [GLB](./assets/characters/striker.glb) |

1. Giữ đủ ba vị trí khác nhau. Đổi màu áo, quần và viền bằng tên màu trong `palette`. Sáu màu dùng chung được khai báo dưới dạng `#RRGGBB`. Thay số áo trong `team.number`, từ 1 đến 99. Bật tắt phụ kiện trong `accessories`.
2. Chạy `npm run build:characters` hoặc dùng nút **Dựng lại cầu thủ và sân** trên [trang quản trị](http://localhost:3000/admin). Tải lại trang **Đội hình** sau khi build xong. Kéo ngang để xoay một cầu thủ, kéo dọc để chỉnh góc nhìn, nhấn **Đặt lại** để về mặc định. Điện thoại màn hình dọc hiển thị một cầu thủ và ba nút vị trí.
3. Khi cần bỏ qua cache, chạy `npm run build:characters -- --force-rebuild` hoặc `npm start -- --force-rebuild`. Lệnh `npm run build:characters -- --skip-blender` kiểm tra bộ GLB có sẵn mà không mở Blender.

**Lưu ý khi chỉnh tay** — Các tệp trong `assets/characters` do quy trình tự động quản lý. Hãy dùng Save As để lưu bản chỉnh tay ở thư mục khác vì lần dựng sau ghi đè toàn bộ ba cặp tệp. Bản `.blend` tách các bộ phận theo tên, tâm tại gốc tọa độ, chân chạm Z = 0, mặt hướng về -Y. Bản `.glb` dùng Y hướng lên, gộp các bộ phận theo vật liệu và nén Draco. Các tệp giải nén được phục vụ từ gói `three` trên máy host, không tải qua CDN.

Khi khởi động, server so sánh SHA-256 của spec, script Python, phiên bản Blender và các tệp với `assets/cache/manifest.json`. Nếu có thay đổi hoặc thiếu tệp, server tự dựng lại trong thư mục tạm. Trước khi công bố, Node kiểm tra header GLB 2.0, dữ liệu Draco, vật liệu, số tam giác, chiều cao, số áo và giới hạn dưới 500.000 byte cho mỗi GLB. Nếu spec sai hoặc Blender lỗi, server dùng bộ GLB trước đó khi còn đủ ba tệp hợp lệ. Thông tin công khai cho trình duyệt ở `assets/characters/catalog.json`, còn log build chỉ lưu phía máy host.

## Bước 4 · Khung xương và trọng số

Lệnh dựng nhân vật tự chạy [rig.py](./tools/blender/rig.py) trước khi lưu từng mẫu. Khi khởi động lại, thay đổi trong file này cũng kích hoạt dựng lại. Không cần cài Rigify.

Trên [trang Đội hình](http://localhost:3000/characters), nhấn **Hiện xương** rồi kéo **Thử tư thế** từ 0 đến 100%. Thủ môn đưa tay lên, hậu vệ co gối trái và tiền đạo vung chân phải. Chấm vàng là `Ball.Anchor`. Nhấn **Ẩn xương** để kiểm tra áo và phụ kiện khi đổi tư thế. Nút **Đặt lại** khôi phục tư thế nghỉ và góc nhìn. Các thao tác xem thử không thay đổi tệp trên máy.

Trong Blender, mở tệp `.blend`, chọn đối tượng `Rig` trong Outliner và vào **Pose Mode**. Chọn xương rồi nhấn **R** để xoay, **Alt+R** để đặt lại góc xoay. Các bộ phận cơ thể vẫn là những mesh riêng, dùng chung một armature.

| Nhóm | Xương |
| --- | --- |
| Gốc và thân | `Root → Hips → Spine → Chest → Neck → Head` |
| Hai tay | `Shoulder → UpperArm → LowerArm → Hand`, mỗi bên có hậu tố `.L` hoặc `.R` |
| Hai chân | `UpperLeg → LowerLeg → Foot → Toe` cho cả hai bên |
| Điểm chạm bóng | `Ball.Anchor` là con của `Toe.R`, không làm biến dạng mesh |
| Phụ kiện | `Scarf.Tail` là con của `Chest` khi bật khăn rằn |

Mỗi mẫu có 23 xương, hoặc 24 khi bật khăn. Tên và quan hệ cha con được kiểm tra theo [shared/rig.ts](./shared/rig.ts). Blender dùng `ARMATURE_AUTO` cho tay, chân và ống quần. Script lọc ảnh hưởng sai bên, tính theo khoảng cách tới đoạn xương khi cần, rồi chuẩn hóa tổng trọng số về 1 với tối đa bốn ảnh hưởng mỗi đỉnh. Các chi tiết rời như nón, số áo, găng và dép dùng trọng số theo vùng để bám đúng bộ phận. Node kiểm tra skin, thứ tự cha con, ma trận liên kết và thuộc tính `JOINTS_0`, `WEIGHTS_0` khi xuất.

Để kiểm tra bộ đang dùng mà không dựng lại, chạy `npm run check:rig`. [validate_rig.py](./tools/blender/validate_rig.py) mở độc lập từng file Blender và GLB đã giải nén Draco. Script kiểm tra kích thước, trọng số từng đỉnh, biến dạng cùng bên, độ ổn định phía đối diện, chuyển động điểm chạm bóng và khả năng khôi phục tư thế gốc. Các tư thế kiểm tra chỉ tồn tại trong bộ nhớ.

## Bước 5 · Tám chuyển động

[Xem video cả ba cầu thủ thực hiện tám động tác](./assets/previews/doi-hinh.mp4) · 14,6 giây · 1280 × 720 · 24 FPS. Video được ghi từ bản Đội hình với ba góc xoay khác nhau.

Trên [trang Đội hình](http://localhost:3000/characters), chọn một động tác để phát lặp trên cả ba cầu thủ. Nhấn **1×** để xem chậm ở nửa tốc độ, kéo thanh thời gian để dừng tại một khung hình, nhấn **Phát** để tiếp tục. Có thể xoay từng mẫu và bật **Hiện xương** cả khi đang phát. Thanh **Thử tư thế** chuyển sang điều khiển bằng tay. Nhấn tên động tác để phát lại hoặc **Đặt lại** để về tư thế đứng nghỉ.

| Động tác | Action trong Blender và GLB | Số khung hình mặc định | Thời lượng ở 1× |
| --- | --- | ---: | ---: |
| Đứng nghỉ | `idle` | 72 | 3 giây |
| Chạy | `run` | 24 | 1 giây |
| Nước rút | `sprint` | 16 | 0,67 giây |
| Sút | `kick` | 24 | 1 giây |
| Chuyền | `pass` | 18 | 0,75 giây |
| Bay người | `dive` | 32 | 1,33 giây |
| Ăn mừng | `celebrate` | 36 | 1,5 giây |
| Va chạm | `hit` | 18 | 0,75 giây |

[motion.py](./tools/blender/motion.py) tạo các Action bằng `pose.bones` và `keyframe_insert`. Mỗi chu kỳ dài N khung hình ở 24 FPS, có thêm khóa tại N trùng khóa tại 0 để nội suy qua điểm nối. Trong Blender, chọn `Rig`, mở **Dope Sheet → Action Editor**, chọn Action và đặt khoảng phát từ 0 đến N − 1. Các bước chạy giữ gốc nhân vật tại chỗ để sau này điều khiển vị trí trên sân.

Chỉnh `animations.clips` trong [spec](./shared/character.spec.json) rồi chạy `npm run build:characters`. Trường `frames` quyết định thời lượng xuất. Trường `speed` được ghi vào Action và catalog để Three.js áp dụng một lần khi phát. Thời lượng thực tế tính bằng giây là `frames / (fps × speed)` ở tốc độ xem 1×. [Trình phát](./client/src/motion.ts) dùng một `AnimationMixer` cho mỗi cầu thủ và chuyển dần giữa các động tác.

Trước khi cập nhật bộ mẫu, Node đọc trực tiếp các khóa nhị phân trong GLB để kiểm tra tên, kênh xương, nhịp, tốc độ, hướng xoay, chuyển động và điểm nối vòng. `npm run check:rig` còn mở lại từng BLEND và GLB, so sánh vị trí đỉnh ở đầu và cuối, đồng thời lấy mẫu giữa clip để kiểm tra biến dạng, mặt đất và độ ổn định của chân trụ.

## Bước 6 · Sân tập trên trình duyệt

Chọn **Sân tập 3v3** từ sảnh hoặc trang Đội hình. Bạn điều khiển cầu thủ có vòng vàng của đội đỏ và tấn công sang phải. Sân tập mặc định bật **Đấu với máy**. Hai đồng đội và ba đối thủ máy chạy ngay khi vào sân, sau khi đặt lại bóng và sau bàn thắng. Bạn điều khiển một cầu thủ. Tắt **Đấu với máy** để tập tự do, đổi người hoặc tập volley. Góc máy mặc định bám cầu thủ, mở rộng khi tăng tốc và bám bóng khi bạn sút xa. Cuộn chuột để đổi khoảng cách hoặc nhấn kính lúp để xem toàn sân. Bản đồ nhỏ đánh dấu cầu thủ bạn điều khiển bằng chấm vàng.

![Giao diện máy tính](./assets/previews/san-tap-pc.png)

[Xem ba cầu thủ sau khi dựng lại trong Blender](./assets/previews/futsal-lineup.png) · [Xem video rê bóng, lấy lực, cứa lòng và ghi bàn](./assets/previews/sut-xoay.mp4)

### Điều khiển trên PC

Bộ phím mặc định dùng các thao tác quen thuộc của [FC Online](https://www.thegioididong.com/game-app/tong-hop-cac-nut-da-va-phim-tat-trong-fifa-online-4-day-du-1548632), điều chỉnh cho sân 3v3. **Esc → Điều khiển** cho phép chọn bộ WASD và lưu trên trình duyệt.

| Mặc định | WASD | Thao tác |
| --- | --- | --- |
| ← ↑ ↓ → | W A S D | Chạy theo màn hình. Khi ngắm chuyền hoặc sút, ↑ hướng tới khung đối phương. Hai phím tạo hướng chéo. |
| E | Shift | Tăng tốc. |
| R | Y | Kích hoạt kỹ năng đã chọn trước trận. |
| D + F | Space + P | PowerShot khi kiểm soát bóng. Lấy đà 0,45 giây, hồi 12 giây. |
| D | Space | Nhả trong vùng vàng để sút chính xác. Khi ở xa bóng, giữ để áp sát. |
| D nhanh | Space nhanh | Chạm nhanh dưới 0,15 giây. Khi bóng trên không, nhấn nhả để volley. |
| L | L | Tâng bóng để tập volley trong Tập tự do. |
| D + Z | Space + Z | Cứa lòng. Giữ ← hoặc → lúc nhả D để chọn phía cong. Mặc định cong phải. |
| D + X hoặc Q + D | Q + Space | Lốp bóng. |
| Giữ D rồi nhấn S | Giữ Space rồi nhấn X | Giả sút và đẩy bóng theo hướng di chuyển. |
| S | X | Chuyền sệt. Tập tự do chuyển sang người nhận nếu có đích hợp lệ. |
| W | F | Chọc khe đón đường chạy. |
| Q + W | Q + F | Chọc khe bổng. |
| A | R | Chuyền bổng. |
| C | E | Rê bóng sát chân và che bóng. |
| Shift + hướng | V + hướng | Đảo hướng nhanh. |
| Space | T | Tắc bóng bằng chân. |
| A khi phòng ngự | G | Xoạc bóng. |
| S khi xa bóng | C | Đổi người khi tập tự do. |
| B | B | Đặt lại bóng và hai đội, giữ tỉ số trên sân tập. |
| Esc | Esc | Xem các phím. Trên sân tập có thể tạm dừng và chọn **Tập lại** để xóa tỉ số. |

Xem [hướng ngắm, độ xoáy, hỗ trợ chuyền và đồng bộ LAN](./docs/curl-assist.md) để chỉnh tham số và chạy lại các bài kiểm thử.

![Cú sút trên sân tập](./assets/previews/cu-sut.png)

[Đội hình](http://localhost:3000/characters) dùng cùng ba mẫu Blender với sân đấu. Lớp đổ màu theo mảng và nét viền bám theo khung xương. Vệt bóng và tia sáng tại điểm sút lấy thời gian từ mô phỏng. Có thể giảm hiệu ứng chuyển động bằng cài đặt giảm chuyển động của hệ điều hành.

Trình duyệt dùng chuột và bàn phím hiện các phím điều khiển ở cạnh dưới. Trình duyệt có thiết bị trỏ chính là cảm ứng và không hỗ trợ rê chuột hiện cần di chuyển và các nút chạm ở hai góc. Hai giao diện đều dùng chung trang web và mô phỏng.

Sân 40 × 20 m dùng [thông số vật lý chung](./shared/physics.ts). Bóng có ma sát lăn, độ cao, độ xoáy và độ nảy. Bóng bay cao có thể vượt qua cầu thủ. Cột và xà có thể làm bóng bật lại. Khi bóng ra hết biên, trận đấu tiếp tục bằng đá biên, phạt góc hoặc phát bóng tùy vị trí và người chạm cuối. Mô phỏng chạy 60 lần mỗi giây và chia nhỏ bước khi bóng lăn nhanh. Chỉ tính bàn khi toàn bộ bóng vượt vạch trong khung thành. Hai đội dừng hai giây sau bàn thắng rồi về vị trí xuất phát. [Logic sân tập](./shared/training.ts) quản lý đội hình và hành vi cầu thủ máy.

Chạy `npm run build:props` để dựng [tệp nguồn Blender](./assets/props/hanoi.blend) và [bộ sân Draco](./assets/props/hanoi.glb) bằng [build_props.py](./tools/blender/build_props.py). Chạy `npm run build:assets` để kiểm tra hoặc dựng cả nhân vật và sân. Muốn dựng mới toàn bộ khi khởi động, chạy `npm start -- --force-rebuild` sau khi build production. Server kiểm tra hash cấu hình, script, phiên bản Blender và hai tệp của sân trong `assets/cache/props.json`. Khi bỏ qua Blender, server dùng bộ GLB có sẵn. Three.js vẽ vạch sân, biển hiệu và bố trí các mẫu cây, ghế, cột đèn, xe máy và cờ theo nhóm bằng `InstancedMesh`.

## Bước 7 · Trận LAN trên PC

Ảnh chụp từ hai trình duyệt chạy trên cùng một máy tính cho thấy [phòng chờ](./assets/previews/phong-pc.png) và [màn hình thi đấu](./assets/previews/lan-pc.png). Mã phòng trong ảnh chỉ dùng cho lần kiểm thử đó.

Đội đỏ tấn công sang phải, đội xanh sang trái. Vòng vàng và nhãn tên màu vàng đánh dấu cầu thủ của bạn. Dùng cùng bộ phím và góc máy như sân tập. Mỗi người giữ một vị trí xuyên suốt trận. Chức năng đổi người và đặt lại bóng chỉ dùng ở sân tập.

Nút kính lúp đổi góc nhìn. Nút toàn màn hình mở rộng sân trên PC. **Esc** mở menu và danh sách người chơi trong khi trận vẫn diễn ra. Chủ phòng có thể chọn **Đưa cả phòng về sảnh chờ** để giữ mã phòng và chơi lại. **Rời trận** nhả chỗ ngay cho máy. Nếu chủ phòng rời hẳn, người kế tiếp làm chủ phòng.

Khi rớt mạng, giữ nguyên tab. Trình duyệt thử kết nối lại trong 15 giây, máy chủ giữ chỗ trong 15 giây từ lúc phát hiện ngắt kết nối. Trong lúc đó, cầu thủ ngừng nhận lệnh. Khi nối lại thành công, người chơi nhận lại đúng cầu thủ, tỉ số và trạng thái hiện tại. Tải lại hoặc đóng trang là rời phòng. Máy chủ không lưu trận xuống đĩa.

### Luồng đồng bộ

- [Giao thức](./shared/protocol.ts) dùng JSON qua WebSocket. Mỗi lệnh gắn mã trận, số thứ tự, nhịp mô phỏng, hướng di chuyển và các phím hành động. Máy chủ xác định chỗ ngồi từ kết nối, từ chối dữ liệu tọa độ và bỏ qua lệnh cũ.
- [Máy chủ](./server/match.ts) chờ các trình duyệt tải sân tối đa 30 giây. Mỗi phòng mô phỏng 60 lần mỗi giây, gửi trạng thái 20 lần mỗi giây kèm số lệnh đã xử lý của từng vị trí. Vật lý, va chạm, bàn thắng và khoảng dừng hai giây do máy chủ quyết định.
- [Trình duyệt](./client/src/sync.ts) dự đoán bước chạy của người chơi ngay khi nhận phím. Khi nhận trạng thái mới, trình duyệt tính lại các lệnh chưa được xác nhận và làm mượt phần chênh lệch. Bộ đệm nội suy tự điều chỉnh trong khoảng 55–120 ms. Khi liên tục giữ bóng, máy khách hiển thị bóng theo chân người chơi. Sau bàn thắng và khi kết nối lại, trình duyệt bỏ mẫu cũ để tránh kéo bóng xuyên sân.
- Để kiểm tra nhanh trên một máy, mở hai cửa sổ trình duyệt, tạo phòng ở cửa sổ thứ nhất và nhập mã ở cửa sổ thứ hai. Thử di chuyển ở hai phía, ghi bàn và đối chiếu tỉ số. Kiểm tra qua địa chỉ LAN của host trên máy thứ hai để đánh giá độ trễ mạng thực tế.

## Bước 8 · Chọn đội và thi đấu hai hiệp

Trong [phòng chờ](./assets/previews/futsal-lan-lobby.png), mỗi đội có ba chỗ cho người chơi ở cánh, hậu vệ và tiền đạo. Thủ môn luôn do máy điều khiển. Chủ phòng chọn độ khó thủ môn trước khi cả đội sẵn sàng. Hai người đầu tiên mặc định làm tiền đạo của hai đội. Chọn một ô trống để chuyển vị trí ngay. Chọn tên người chơi khác để đề nghị đổi chỗ. Họ có 15 giây để chấp nhận hoặc từ chối. Mỗi phòng xử lý một đề nghị tại một thời điểm. Sau khi đổi, người chuyển chỗ cần nhấn **Sẵn sàng** lại.

| Giai đoạn | Thời lượng | Diễn biến |
| --- | --- | --- |
| [Đếm ngược](./assets/previews/buoc-8-giao-bong.png) | 3 giây | Hiện đội, vị trí và hướng tấn công của bạn. |
| Hiệp 1 | 3 phút | Đội Đỏ giao bóng, tấn công sang phải. |
| [Giữa hiệp](./assets/previews/buoc-8-nghi.png) | 10 giây | Giữ tỉ số, đưa cầu thủ về đội hình xuất phát. |
| Hiệp 2 | 3 phút | Đội Xanh giao bóng, tấn công sang trái. Hai đội giữ nguyên hướng tấn công. |
| [Kết quả](./assets/previews/buoc-8-ket-qua.png) | 12 giây | Hiện thắng, thua hoặc hòa và số bàn từng hiệp. Chủ phòng có thể đưa cả nhóm về phòng chờ sớm. |

Đồng hồ đếm lùi theo [luật trận trên máy chủ](./shared/rules.ts) và chuyển màu trong 15 giây cuối hiệp. Sau mỗi bàn, người chơi dừng 2 giây trong thời lượng hiệp, sau đó đội vừa thủng lưới giao bóng. Bàn ở nhịp cuối vẫn được tính. Hết hiệp được ưu tiên nếu trùng với thời gian ăn mừng. Hết trận, mã phòng, chủ phòng và vị trí được giữ lại. Mọi người nhấn **Sẵn sàng** để bắt đầu trận mới từ 0–0.

Trình duyệt gửi lệnh LAN độc lập với nhịp vẽ, giới hạn tốc độ vẽ khi nghỉ và tự điều chỉnh độ phân giải cảnh 3D khi máy chậm. Chữ và bảng tỉ số giữ nguyên độ nét. Các phím **↑ ↓ ← →**, **E**, **D**, **S**, **A**, **W** và các tổ hợp của sân tập vẫn dùng được trong hai hiệp. Không nhận lệnh trong thời gian đếm ngược, nghỉ hoặc ăn mừng. Sân tập tiếp tục cho phép chơi tự do.

Chạy `npm run test:match` để mở máy chủ WebSocket tạm trên cổng riêng và chạy sáu kết nối trên cùng máy trong khoảng 6 phút 25 giây. Bài thử so sánh từng bản tin trận đấu, kiểm tra tỉ số hai hiệp và xác nhận cả sáu cùng trở về phòng. Chạy `npm run test:ui -- --workers=1` sau khi build để kiểm tra giao diện Chromium. Bài thử màn hình kết quả tua mô phỏng theo nhịp để giảm thời gian chờ.

## Bước 9 · Kỹ năng và hiệu ứng anime

Ảnh chụp trong trình duyệt PC · [PowerShot](./assets/previews/step9-power.png) · [Tăng tốc](./assets/previews/step9-speed.png) · [Lướt bóng](./assets/previews/step9-magnet.png) · [Bay người](./assets/previews/step9-dive.png)

**D + F** vẫn dùng để sút PowerShot. Mỗi người chọn thêm một kỹ năng từ danh sách **Kỹ năng** ở phòng chờ LAN rồi nhấn **R** trong trận. Đổi lựa chọn sẽ hủy sẵn sàng của riêng bạn. Máy chủ khóa lựa chọn khi bắt đầu và duy trì theo vị trí kể cả khi kết nối lại. Nếu dùng WASD, bấm **Y** để dùng kỹ năng và **Space + P** để sút PowerShot.

Trên sân tập, mở **Esc → Kỹ năng**, chọn rồi nhấn **Tiếp tục**. Trình duyệt lưu lựa chọn tập luyện bằng IndexedDB. Trong thời gian hồi chiêu, dùng **B** đặt lại sân tập trước khi đổi. Thanh kỹ năng ở góc trái hiển thị phím, thời gian còn lại và vòng hồi chiêu.

| Kỹ năng | Khi nào dùng | Tác dụng | Hồi |
|---|---|---|---|
| Tăng tốc | Giữ hướng chạy, nhấn R | Tốc độ tối đa 11,7 m/s trong 2 giây, vệt sáng xanh lam | 10 s |
| Lướt bóng | Kiểm soát bóng thấp, nhấn R | Bóng bám chân 1,5 giây, sáng xanh ngọc. Chuyền, sút hoặc bị đoạt bóng sẽ kết thúc sớm | 8 s |
| Bay người | Bóng thấp trong tầm 4 m, nhấn R | Lao theo hướng bóng trong 0,3 giây, tạo bụi và sóng xung kích. Va vào đối thủ trước bóng có thể bị thổi phạt | 9 s |
| PowerShot | D + F khi có bóng | Lấy đà 0,45 giây, lực ×1,3, sai số ±4°, vệt tím và rung nhẹ khi sút | 12 s |

Thời gian hồi của kỹ năng R tính từ khi kích hoạt. PowerShot bắt đầu hồi khi bóng rời chân. Hai bộ đếm độc lập, giữ qua giao bóng và được đặt lại ở trận mới. Nhấn **R** khi chưa đủ điều kiện sẽ làm ô kỹ năng lóe đỏ. Tùy chọn giảm chuyển động trong hệ điều hành giới hạn hiệu ứng và tắt rung. Công tắc âm thanh ở sảnh áp dụng cho âm thanh kích hoạt. Rung thiết bị phụ thuộc trình duyệt và phần cứng.

[Thông số và điều kiện](./shared/skills.ts) · [Mô phỏng](./shared/training.ts) · [Hiệu ứng sân](./client/src/skillFX.ts) · [HUD](./client/src/skillHud.ts) · [Kiểm thử](./tests/skills.test.ts)

Chạy `npm test -- tests/skills.test.ts` để kiểm tra thời lượng, mất bóng, tắc bóng, khóa lựa chọn và trạng thái gửi tới hai người chơi. Chạy `npm run build` rồi `npm run test:ui -- tests/training.spec.ts tests/lan.spec.ts --workers=1` để kiểm tra điều khiển trực tiếp.

## Cấu trúc dự án

```text
C:\FootBall
├── client/
│   ├── public/              Tranh Hà Nội, logo SVG và bóng dự phòng
│   ├── src/                 Sảnh, đội hình 3D, WebSocket, Canvas, IndexedDB, quản trị
│   ├── index.html
│   └── vite.config.ts
├── server/
│   ├── main.ts              Cổng HTTP, địa chỉ LAN và vòng đời server
│   ├── http.ts              Vite dev, phục vụ production và API host
│   ├── network.ts           WebSocket, heartbeat và kiểm tra thông điệp
│   ├── rooms.ts             Mã phòng, giới hạn 6 người, giữ chỗ khi rớt mạng
│   ├── match.ts             Trận LAN, xử lý lệnh, gửi trạng thái sân
│   └── blender/             Phát hiện, chạy Blender, kiểm tra model và cache
├── shared/                  Luật trận, vật lý, spec nhân vật, schema JSON, kiểu dữ liệu và hằng số
├── tools/blender/           probe.py, build_characters.py, build_props.py, rig.py, motion.py, validate_rig.py
├── scripts/                 Kiểm tra Blender, dựng mẫu và chạy trận LAN thử với sáu kết nối
├── assets/                  characters, props, previews, menu, cache và log cục bộ
├── tests/                   Vitest và Playwright
├── blender.config.json
├── package.json             Điều phối npm workspaces
└── package-lock.json        Phiên bản đã khóa
```

## Package

| Nơi dùng | Package | Vai trò |
| --- | --- | --- |
| Client | `three`, `@types/three` | Quả bóng 3D, GLTFLoader và DRACOLoader cho trang đội hình |
| Client | `idb` | IndexedDB, xử lý khi quyền lưu trữ bị chặn |
| Client | `qrcode`, `@types/qrcode` | Tạo QR từ địa chỉ LAN hoặc liên kết phòng |
| Client | `@fontsource/be-vietnam-pro` | Font tiếng Việt được phục vụ cục bộ |
| Server | `ws`, `@types/ws` | Đồng bộ phòng, heartbeat, khôi phục kết nối |
| Shared | `zod` | Kiểm tra thông điệp, cấu hình và dữ liệu probe |
| Dev và build | `vite`, `typescript`, `@types/node` | Vite, TypeScript strict và biên dịch server |
| Kiểm thử | `vitest`, `@playwright/test` | Unit, integration với Blender và thử giao diện Chromium |

## Build và kiểm thử

```powershell
npm run typecheck
npm test
npm run test:blender
npm run check:rig
npm run build
npx playwright install chromium
npm run test:ui
npm start
```

- `npm test` chạy các bài kiểm thử không cần cài Blender. Các bài WebSocket tạo server tạm trên cổng trống.
- `npm run test:blender` cần Blender thật có bộ nén Draco. Bài thử dựng ba mẫu ở thư mục tạm, mở lại các file Blender, kiểm tra GLB, đổi số áo, thời lượng và tốc độ sút, thử cấu hình lỗi và sửa cache khi một GLB bị hỏng.
- `npm run build` tạo `dist/client`, `dist/server` và `dist/shared`. Cần giữ lại cấu hình, script Blender và các dependency khi chạy server từ thư mục gốc.
- Chỉ cần cài Chromium một lần cho Playwright. `npm run test:ui` chạy bản production trên cổng 3310. Đặt `$env:TEST_DEV='1'` để kiểm tra Vite trên cổng 3311. Đặt `$env:TEST_LAN='1'` để thử qua IP LAN khi có địa chỉ IPv4. Dùng một phiên PowerShell mới để quay về mặc định.
- Đặt `$env:TEST_LAN='1'` rồi chạy `npm test` để đối chiếu sáu kết nối WebSocket, tỉ số, nhịp gửi và khả năng nối lại. Sau khi build, dùng `npm run test:ui -- --workers=1` để kiểm tra trình duyệt. Chạy riêng `npm run test:ui -- tests/lan.spec.ts --workers=1` để kiểm tra hai cửa sổ PC cùng thi đấu. Các lượt chạy trên cùng host chưa đo được chất lượng Wi-Fi hay tường lửa giữa các thiết bị.

Dừng server chạy trong terminal bằng **Ctrl+C**. Nếu server được khởi chạy nền trên Windows, hãy xác định đúng PID trước khi dừng.

```powershell
Get-NetTCPConnection -LocalPort 3000 -State Listen | Select-Object OwningProcess
Get-Process -Id <PID>
Stop-Process -Id <PID>
```

Thay `<PID>` bằng mã tiến trình của server được kiểm tra. Không chạy đồng thời bản dev và production trên cùng cổng.

## Bước 10 · Hiệu năng và trải nghiệm LAN trên PC

Bấm **Esc** để gán phím và chọn mức đồ họa. Bấm **F3** trong trận để xem FPS, độ dao động của mạng, bộ đệm và thời gian xác nhận lệnh. [Máy chủ LAN](http://localhost:3000/admin) hiển thị số kết nối, nhịp mô phỏng và lưu lượng gửi. Xem [hướng dẫn, số đo và checklist sáu PC](./docs/lan-pc.md).

## Bước 11 · Replay và lịch sử thi đấu

Mở **Lịch sử** ở sảnh hoặc phòng chờ để xem lại trận LAN. Trong sân tập, nhấn **Esc → Lưu replay** rồi chọn **Lịch sử**. Trình duyệt giữ 50 kết quả và 5 replay gần nhất. Trong trình phát, nhấn **Space** để phát hoặc dừng, **← / →** để tua 5 giây, chọn chấm đỏ hoặc xanh để xem pha dẫn đến bàn thắng.

Game dùng lại sân và các mẫu cầu thủ đã tải. Nút **Xóa cache 3D** trong Lịch sử chỉ xóa bản sao mô hình trên trình duyệt hiện tại. Xem [hướng dẫn, phím tắt, giới hạn và checklist](./docs/replays.md).

## Tài nguyên

[Tranh menu](./client/public/ha-noi.png) được tạo bằng ImageGen tích hợp. [Prompt gốc](./assets/menu/imagegen.md) được lưu cùng dự án.
