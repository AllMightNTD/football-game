# Thiết kế animation rê bóng, tăng tốc và gạt bóng 3D

**Phạm vi** · Game bóng đá 3D trên trình duyệt, điều khiển theo thời gian thực. FIFA Online 4 là tham chiếu về cảm giác điều khiển. Các clip, thuật toán và thông số trong tài liệu là đề xuất cho bản thử nghiệm độc lập.

**Mục tiêu đầu tiên** · Một cầu thủ trên sân phẳng có thể rê sát chân, bứt tốc, gạt trái hoặc phải và mất bóng khi không còn với tới. Dùng sáu clip để kiểm tra trọn vẹn các động tác này trước khi mở rộng thư viện.

> **Nguyên tắc thiết kế**
> Game dự đoán điểm chạm kế tiếp. Animation đưa đúng phần bàn chân tới bóng. Khi tiếp xúc hợp lệ, hệ thống vật lý cập nhật vận tốc bóng đúng một lần. Giữa hai lần chạm, bóng lăn độc lập.

## 1. Ba động tác cần đạt

| Động tác | Chuyển động của cầu thủ | Chuyển động của bóng |
|---|---|---|
| Rê sát chân | Hạ trọng tâm, bước ngắn, luân phiên hai chân | Bóng lăn từng quãng ngắn trong tầm đón của chân kế tiếp |
| Tăng tốc | Nghiêng thân, đạp chân trụ, tăng dần sải chân | Lần chạm hợp lệ tiếp theo đẩy bóng xa hơn để cầu thủ đuổi theo |
| Gạt bóng | Giảm tốc, đặt chân trụ, xoay hông, gạt rồi bước theo hướng mới | Bóng đổi hướng tại điểm tiếp xúc với má trong hoặc má ngoài giày |

**Ví dụ gạt trái bằng má trong chân phải.** Người chơi nhấn sang trái. Bộ điều khiển kiểm tra chân trái có thể làm trụ và chân phải có thể tiếp cận bóng hay không. Nếu có, cầu thủ hạ trọng tâm, mở bàn chân phải, gạt bóng sang trái rồi bước theo. Nếu bóng đã lăn quá xa, cầu thủ phải đuổi bóng hoặc bỏ lỡ động tác.

## 2. Các quyết định sau khi rà soát

| Rủi ro trong phương án ban đầu | Cách xử lý |
|---|---|
| Gắn bóng cố định vào xương chân khiến bóng nhấc lên theo giày | Dùng vật thể vật lý riêng cho bóng. Chỉ dùng xương chân để xác định vùng tiếp xúc |
| Gán cùng một vận tốc bóng ở mọi tốc độ chạy | Tính vận tốc theo vị trí và thời gian dự kiến của lần chạm kế tiếp |
| Đợi đúng một số khung hình mới phát sự kiện | Quét khoảng thời gian clip đã đi qua, kể cả khi đổi tốc độ phát hoặc lặp vòng |
| Hai clip đang trộn cùng kích hoạt một cú chạm | Chỉ định một clip điều khiển sự kiện và đánh dấu lần chạm đã xử lý |
| Cầu thủ trượt chân khi đổi tốc độ | Khớp tốc độ phát với sải chân, đồng bộ pha bước và khóa chân trụ |
| Bóng đổi hướng ngay khi nhấn phím | Cập nhật ý định ngay, chỉ tác động lên bóng khi đã xác nhận tiếp xúc |
| Chân vươn quá xa hoặc bóng tự quay về | Giới hạn tầm với của IK và cho phép mất quyền kiểm soát |
| Tốc độ game thay đổi theo FPS hiển thị | Mô phỏng theo bước thời gian cố định và nội suy hình ảnh khi vẽ |

## 3. Công nghệ và phạm vi bản thử nghiệm

| Công cụ | Công việc |
|---|---|
| Blender | Tạo nhân vật, bộ xương, các Action và mốc tiếp xúc |
| Python trong Blender (`bpy`) | Lấy mẫu chuyển động, trích xuất mốc, kiểm tra dữ liệu, xuất GLB và JSON |
| Node.js và Vite | Chạy môi trường phát triển, đóng gói và kiểm thử |
| TypeScript | Xử lý input, di chuyển, chọn clip, lên kế hoạch chạm và quản lý bóng |
| Three.js | Tải GLB qua `GLTFLoader`, phát và trộn clip qua `AnimationMixer` |
| Rapier 3D | Mô phỏng bóng, mặt sân, lực cản và va chạm. Có thể dùng mô hình lăn đơn giản lúc thử nghiệm |

Nếu đã có dự án Vite + TypeScript, cài các thư viện cho phương án dùng Rapier bằng các lệnh sau.

```bash
npm install three @dimforge/rapier3d-compat
npm install -D @types/three
```

Bản đầu dùng **animation tại chỗ** (in-place). TypeScript chịu trách nhiệm dịch chuyển và xoay đối tượng cha của cầu thủ. Hông vẫn dao động tự nhiên trong clip. Tách chuyển động tiến của xương gốc để tránh cộng quãng đường hai lần. Chưa cần máy chủ nhiều người chơi, bộ ghi chuyển động hay Motion Matching.

## 4. Từ Blender đến dữ liệu game

```mermaid
flowchart TD
    A["Rig và các Action trong Blender"] --> B["Đặt mốc chạm bóng và chân trụ"]
    B --> C["Python lấy mẫu chuyển động gốc"]
    C --> D["Lưu chuyển động xương thành keyframe"]
    D --> E["player.glb"]
    C --> F["motion.json"]
    E --> G["Đối chiếu tên clip, tư thế và thời lượng"]
    F --> G
```

### 4.1. Bộ xương và điểm tiếp xúc

- Quy ước 1 đơn vị bằng 1 mét. Dùng 60 FPS khi dựng các ví dụ bên dưới.
- Tạo xương gốc `Root`, xương hông `Hips`, thân trên, đầu, tay và hai chuỗi chân. Mỗi chân gồm `Thigh → Shin → Foot → Toe`.
- Đặt các điểm mốc ở má trong (`FootInside`), má ngoài (`FootOutside`), mũi (`ToeTip`) và gầm giày (`Sole`). Dùng hậu tố `.L` và `.R` để phân biệt hai chân.
- Dùng xương phụ hoặc Empty gắn vào xương bàn chân. Nếu bộ xuất bỏ qua các điểm này, lưu độ lệch trong hệ tọa độ cục bộ của bàn chân vào JSON và dựng lại trong game.
- Dùng một quả bóng tham chiếu trong Blender để căn tư thế. Bóng vật lý do game quản lý riêng.

### 4.2. Sáu clip đầu tiên

| Tên Action | Chế độ | Điểm cần kiểm tra |
|---|---|---|
| `Idle` | Lặp | Đứng tự nhiên, chân không trượt |
| `Dribble` | Lặp | Chạm phải rồi trái, nối vòng liên tục |
| `SprintStart` | Một lần | Đạp chân trụ, bắt đầu tăng tốc và đẩy bóng |
| `SprintDribble` | Lặp | Sải chân dài hơn, có thời gian đuổi bóng |
| `CutLeft` | Một lần | Chân trái trụ, má trong chân phải gạt trái |
| `CutRight` | Một lần | Chân phải trụ, má trong chân trái gạt phải |

Tạo mỗi clip thành một Action. Trong Action Editor, đặt **Pose Markers** ở các mốc như `Touch.R.Inside`, `Plant.L.Start` và `Plant.L.End`. Mốc chạm bóng và khoảng chân trụ là hai loại dữ liệu riêng.

Trước khi xuất, lưu kết quả của ràng buộc và IK thành keyframe trên các xương cần phát. Giữ các Action cần xuất ở trạng thái được bộ xuất glTF nhận diện. Python đọc marker của từng Action và ghi JSON đi kèm. Mở lại GLB trong Three.js để đối chiếu cả sáu clip, hai bên chân và hướng tiến.

### 4.3. Quy ước thời gian và mẫu dữ liệu

Với Action từ frame 0 đến 44 ở 60 FPS, một chu kỳ dài `44 / 60 ≈ 0,733 giây`. Frame 44 lặp tư thế của frame 0 nên chỉ lưu sự kiện chạm ở frame 0 và 22. Nếu Action bắt đầu ở frame 1, các mốc tương ứng là 1, 23 và 45.

Tính pha bằng `(frame - startFrame) / (endFrame - startFrame)`. Với clip lặp, các sự kiện nằm trong khoảng `[0, 1)`. Khi chạy game, dùng thời lượng thực tế của clip đã xuất để đổi pha sang giây. Nếu có cắt clip hoặc chỉnh tốc độ trong NLA, cần quy đổi lại mốc theo bản đã xuất.

```json
{
  "schemaVersion": 1,
  "clip": "Dribble",
  "loop": true,
  "sourceFps": 60,
  "startFrame": 0,
  "endFrame": 44,
  "referenceSpeedMps": 2.1,
  "cycleDistanceM": 1.54,
  "contacts": [
    { "phase": 0.0, "foot": "R", "surface": "inside" },
    { "phase": 0.5, "foot": "L", "surface": "inside" }
  ],
  "footLocks": [
    { "foot": "L", "startPhase": 0.0, "endPhase": 0.18 },
    { "foot": "R", "startPhase": 0.5, "endPhase": 0.68 }
  ]
}
```

`referenceSpeedMps` là tốc độ tiến tham chiếu trước khi chuyển clip sang tại chỗ. Nếu dựng tại chỗ ngay từ đầu, ước lượng tốc độ từ chuyển động lùi của chân trụ so với hông. Các khoảng khóa chân trong mẫu cần được đo lại trên rig thật.

## 5. Luồng xử lý khi game chạy

```mermaid
flowchart TD
    A["Đọc input và ý định"] --> B["Cập nhật hướng, tốc độ và vị trí cầu thủ"]
    B --> C["Dự đoán chuyển động của cầu thủ và bóng"]
    C --> D["Chọn chân, điểm chạm và clip khả thi"]
    D --> E["Đồng bộ pha, trộn clip và cập nhật xương"]
    E --> F["Khóa chân trụ và hiệu chỉnh chân chạm"]
    F --> G{"Đúng nhịp và đủ gần bóng?"}
    G -->|Có| H["Tác động lên bóng một lần"]
    G -->|Không| I["Để bóng tiếp tục lăn"]
    H --> J["Mô phỏng vật lý"]
    I --> J
    J --> K["Cập nhật quyền kiểm soát"]
    K --> L["Lưu trạng thái cho bước tiếp theo"]
```

### 5.1. Trách nhiệm của các module

| Module | Quyết định chính |
|---|---|
| `InputBuffer` | Lưu hướng di chuyển và yêu cầu bứt tốc hoặc gạt bóng còn hiệu lực. Mỗi lệnh kỹ thuật chỉ được dùng một lần |
| `MovementController` | Giới hạn gia tốc, giảm tốc và tốc độ xoay theo vận tốc hiện tại |
| `BallPrediction` | Dự đoán vị trí bóng theo vận tốc, lực cản và va chạm dự kiến |
| `TouchPlanner` | Chọn chân, bề mặt giày, thời điểm chạm, điểm đón tiếp theo và hướng thoát bóng |
| `AnimationController` | Chọn Action, đồng bộ chân trụ, trộn clip và xác định clip nào được phát sự kiện |
| `FootLock` và `FootIK` | Giữ chân trụ ổn định, hiệu chỉnh chân đang vung trong giới hạn giải phẫu |
| `ContactValidator` | Kiểm tra đúng sự kiện, đúng chân, đúng khoảng cách và lần chạm chưa được xử lý |
| `BallPhysics` | Cập nhật vận tốc hoặc xung lực rồi mô phỏng chuyển động của bóng |
| `PossessionSystem` | Xác định cầu thủ còn có thể kiểm soát bóng sau khi bóng và đối thủ di chuyển hay không |

**Tách trạng thái di chuyển và quyền kiểm soát.** Cầu thủ có thể đang chạy nhanh nhưng đã mất bóng. Dùng một nhóm trạng thái cho di chuyển (`Idle`, `Dribble`, `SprintStart`, `Sprint`, `Cut`) và một nhóm cho bóng (`Free`, `Receiving`, `Controlled`). Khi mất bóng, hủy kế hoạch chạm còn chờ. Động tác cơ thể có thể tiếp tục phần hồi phục.

### 5.2. Đồng bộ bước chân

1. Chọn clip có chân trụ phù hợp với tư thế hiện tại. Khi chuyển clip, căn theo các mốc đặt chân trước khi trộn trọng số.
2. Với clip chạy đều, bắt đầu bằng `timeScale ≈ tốc độ thực / tốc độ tham chiếu`. Khi lệch quá nhiều, chuyển sang clip phù hợp hơn. Dùng clip đứng yên khi tốc độ gần 0.
3. Khi chân bắt đầu trụ, lưu vị trí của nó trong hệ tọa độ thế giới. Giữ vị trí đó đến lúc nhấc chân, sau đó giảm dần trọng số IK.
4. Sau khi cập nhật animation, cập nhật ma trận thế giới của xương. Giải IK, cập nhật lại ma trận rồi đọc vị trí thực của điểm tiếp xúc trên giày.
5. Nếu chân không thể với tới bóng, bỏ qua lần chạm. Tránh kéo giãn chân hoặc dịch chuyển bóng để ép khớp với animation.

### 5.3. Xác định vận tốc sau cú chạm

Tại lần chạm hiện tại, dự đoán **vị trí tâm bóng khi chân tiếp theo đón bóng**. Tính từ vị trí cầu thủ trong tương lai, hướng di chuyển, độ lệch của giày và bán kính bóng. Khoảng cách bóng dẫn trước cơ thể khác với tổng quãng đường bóng lăn giữa hai lần chạm.

Khi bỏ qua lực cản, tính trên mặt phẳng sân với `Δt > 0`.

- Vận tốc đích là `vTarget = (pNext - pBall) / Δt`.
- Nếu dùng xung lực, tính `J = mass × (vTarget - vCurrent)`.
- Khi có lực cản, mô phỏng thử quỹ đạo bằng cùng mô hình vật lý của game rồi hiệu chỉnh vận tốc đích. Giới hạn lực theo loại động tác và giữ riêng thành phần vận tốc thẳng đứng.

**Ví dụ.** Hai lần chạm cách nhau 22 frame ở 60 FPS, tương đương khoảng 0,367 giây khi phát ở tốc độ 1×. Với vận tốc bóng 2,4 m/s và góc lệch 12°, bóng tiến khoảng 0,86 m. Cầu thủ chạy 4 m/s tiến khoảng 1,47 m trong cùng thời gian. Khoảng cách dẫn trước giảm gần 0,61 m chỉ sau một nhịp. Khi tăng tốc, cần cập nhật cả thời điểm đón lẫn vận tốc bóng.

Chọn một cơ chế tạo lực cho mỗi lần chạm. Nếu code chủ động áp dụng xung lực, có thể dùng vùng cảm biến (sensor) trên giày để phát hiện giao nhau và tránh phản lực thứ hai từ cùng cú chạm. Bóng vẫn cần va chạm với sân và các vật cản.

## 6. Vòng lặp và sự kiện tiếp xúc

Chạy mô phỏng theo bước cố định `1/60 giây`. Nếu dùng Rapier, đặt `world.timestep` bằng bước này. Mỗi lượt hiển thị cộng thời gian đã trôi vào bộ tích lũy, chạy đủ số bước mô phỏng cần thiết rồi nội suy hình ảnh. Chỉ cập nhật `AnimationMixer` một lần cho mỗi bước mô phỏng.

### 6.1. Mẫu TypeScript quét mốc chạm của clip lặp

Hàm dưới đây nhận thời gian tính theo **số chu kỳ tích lũy**. Ví dụ `1.25` là đã chạy một vòng và thêm một phần tư vòng. Dùng khoảng nửa mở `[from, to)` để mốc đúng cuối bước được xử lý ở đầu bước tiếp theo. Quy ước này tính mốc 0 ngay khi khởi động.

```ts
type Touch = {
  phase: number
  foot: "L" | "R"
  surface: string
}

function scanTouches(from: number, to: number, contacts: Touch[]) {
  const hits: { cycle: number, index: number, at: number, touch: Touch }[] = []
  for (let cycle = Math.floor(from); cycle < to; cycle++) {
    contacts.forEach((touch, index) => {
      const at = cycle + touch.phase
      if (from <= at && at < to) {
        hits.push({ cycle, index, at, touch })
      }
    })
  }
  return hits.sort((a, b) => a.at - b.at)
}
```

Hàm giả định clip lặp phát xuôi và các mốc có pha từ 0 đến dưới 1. Với clip chỉ phát một lần, dừng ở cuối clip. Theo dõi số vòng và tiến độ thực sự của Action, kể cả khi tốc độ phát thay đổi. Khi vừa chuyển vào giữa một clip, bắt đầu quét tại pha vừa chọn.

**Một mốc chỉ là cơ hội chạm bóng.** Khi trộn clip, chỉ lấy mốc từ clip được chỉ định. Kiểm tra khoảng cách từ điểm trên giày tới bề mặt bóng, hướng tiếp cận và trạng thái kiểm soát. Dùng mã lần chạm trong kế hoạch để ngăn hai clip cùng tạo lực. Với bóng nhanh, kiểm tra cả đường đi giữa hai bước hoặc chia nhỏ bước ở thời điểm tiếp xúc.

### 6.2. Kết quả thử logic thời gian

Với 10 chu kỳ, mỗi chu kỳ 44 frame và hai mốc 0, 22, cần phát đúng 20 sự kiện trong khoảng `[0, 440)`. Bảng mô phỏng trường hợp quét sự kiện theo từng lần cập nhật ở tần số ghi trong cột đầu.

| Tần số cập nhật | Tốc độ phát | So khớp chính xác frame | Quét khoảng đã đi qua |
|---|---:|---:|---:|
| 30, 60 hoặc 120 Hz | 1× | 20/20 | 20/20 |
| 30, 60 hoặc 120 Hz | 1,25× | 4/20 | 20/20 |

Phép thử chỉ kiểm tra thời điểm phát sự kiện. Độ chính xác của tiếp xúc, chuyển động chân và phản ứng vật lý cần được kiểm tra riêng trên model 3D.

## 7. Thông số khởi điểm để tinh chỉnh

Các khoảng sau là giả thuyết cho bản thử nghiệm. Đo lại trên sân theo kích thước nhân vật, clip và mô hình lực cản thực tế. Chọn một tổ hợp khả thi cho mỗi lượt thử.

| Tham số | Rê sát chân | Rê thường | Rê tăng tốc |
|---|---:|---:|---:|
| Tốc độ cầu thủ | 1–2 m/s | 2–4 m/s | 5–8 m/s |
| Thời gian giữa hai lần chạm | 0,25–0,40 s | 0,30–0,50 s | 0,40–0,65 s |
| Khoảng cách bóng dẫn trước cơ thể | 0,2–0,5 m | 0,4–0,9 m | 0,8–1,8 m |
| Tốc độ xoay tối đa | 540°/s | 360°/s | 180°/s |
| Thời gian trộn clip | 80–120 ms | 100–180 ms | 150–250 ms |

**Thứ tự tinh chỉnh.** Khớp sải chân và tốc độ chạy khi chưa có bóng. Sau đó chỉnh nhịp tiếp xúc và vận tốc bóng trên đường thẳng. Cuối cùng thử gạt bóng, đổi hướng liên tiếp, chuyển tốc độ và tình huống mất bóng. Bật hiển thị điểm chạm trên giày, vị trí chân trụ, quỹ đạo dự kiến và vị trí bóng thật để biết sai lệch bắt đầu ở đâu.

## 8. Tổ chức mã nguồn đề xuất

| Thư mục | Nội dung |
|---|---|
| `tools/blender/` | `mirror_animation.py`, `extract_motion.py`, `extract_contacts.py`, `validate_animation.py`, `export_glb.py` |
| `assets/` | `models/player.glb`, `metadata/motion.json`, model bóng và sân |
| `src/core/` và `src/input/` | Vòng lặp cố định, bàn phím hoặc tay cầm, bộ đệm thao tác |
| `src/player/` | Điều khiển vận tốc, hướng, gia tốc, giảm tốc |
| `src/animation/` | Chọn và trộn clip, đồng bộ pha, Foot IK và khóa chân |
| `src/dribbling/` | Lập kế hoạch chạm, xác nhận tiếp xúc và xử lý động tác kỹ thuật |
| `src/ball/` và `src/physics/` | Dự đoán quỹ đạo, quyền kiểm soát, vật lý và va chạm |
| `src/debug/` và `tests/` | Hiển thị trạng thái, kiểm thử mốc chạm, nối vòng và chuyển động |

## 9. Lộ trình và tiêu chí nghiệm thu

| Giai đoạn | Việc cần làm | Dấu hiệu hoàn thành |
|---|---|---|
| 1. Dữ liệu | Rig, sáu Action, xuất GLB và JSON | Tải đủ clip, đúng tỷ lệ, đúng chân, đúng mốc và thời lượng |
| 2. Di chuyển | Điều khiển WASD, xoay, tăng giảm tốc và trộn clip | Chân trụ đứng yên tương đối với mặt sân, nhân vật không bị dịch chuyển hai lần |
| 3. Rê thẳng | Bóng lăn tự do, bộ quét mốc và kiểm tra tiếp xúc | Từng lần chạm hợp lệ chỉ tạo một tác động. Bóng ngoài tầm không tự quay về |
| 4. Tăng tốc | Nhấn và thả Shift tại nhiều pha bước | Cầu thủ đẩy bóng rồi đuổi kịp. Không đổi vận tốc bóng ngay khi nhấn phím |
| 5. Gạt trái và phải | Chọn chân, giới hạn tầm với, hiệu chỉnh IK | Có chân trụ đúng, bóng đổi hướng khi tiếp xúc, nhân vật bước theo hướng mới |
| 6. Kiểm thử hồi quy | Đổi FPS, thay tốc độ clip, trộn sát mốc, chen vật cản | Không bỏ hoặc nhân đôi sự kiện. Mất bóng sẽ hủy kế hoạch chạm cũ |

### Danh sách kiểm tra trước khi mở rộng

- [ ] Xem chậm từ góc ngang và từ trên xuống để kiểm tra chân trượt, xuyên bóng và giật hông.
- [ ] Chạy 10 vòng `Dribble`, thu đủ 20 mốc ở 1× và 1,25×. Đếm riêng mốc phát ra và cú chạm vật lý hợp lệ.
- [ ] Lặp lại cùng chuỗi input với hiển thị 30, 60 và 120 FPS, giữ vật lý ở 60 Hz và đối chiếu nhật ký theo từng bước.
- [ ] Chuyển clip ngay trước, đúng lúc và ngay sau mốc chạm. Kiểm tra chỉ có một cú đẩy cho cùng một lần chạm.
- [ ] Đẩy bóng ra ngoài tầm chân giữa động tác gạt. Kiểm tra chân không vươn quá giới hạn và bóng không đổi hướng vô cớ.
- [ ] Thử đổi hướng liên tục khi đang bứt tốc. Kiểm tra người chơi có thể hủy ý định trước khi đặt chân trụ và không còn lệnh cũ sau khi mất bóng.

**Mở rộng sau bản thử nghiệm.** Ưu tiên thêm rê chậm, dừng tăng tốc, rê đa hướng, gạt 45°/90°/135°, quay 180°, kéo bóng bằng gầm giày (Ball Roll) và đón bóng. Với Ball Roll, cần mô tả cả khoảng đế giày tiếp xúc với bóng vì bàn chân dẫn bóng qua nhiều khung hình. Có thể tăng thư viện lên khoảng 35 clip khi đã xác định được các chuyển động còn thiếu qua kiểm thử.

## 10. Tài liệu kỹ thuật

- [Blender – Markers](https://docs.blender.org/manual/en/latest/animation/markers.html) và [xuất glTF 2.0](https://docs.blender.org/manual/en/latest/addons/scene_gltf2.html).
- [Three.js – Animation System](https://threejs.org/manual/pages/animation-system.html), [AnimationAction](https://threejs.org/docs/pages/AnimationAction.html) và [AnimationMixer](https://threejs.org/docs/pages/AnimationMixer.html).
- [Rapier – Rigid-body velocity](https://rapier.rs/docs/user_guides/javascript/rigid_body_velocity/), [Forces and impulses](https://rapier.rs/docs/user_guides/javascript/rigid_body_forces_and_impulses/) và [Colliders](https://rapier.rs/docs/user_guides/javascript/colliders/).
