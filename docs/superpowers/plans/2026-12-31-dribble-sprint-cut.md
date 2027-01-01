# Rê bóng, tăng tốc và gạt bóng 3D Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Một tiền đạo anime trên sân phẳng có thể rê bóng luân phiên, tăng tốc, gạt hai bên, đuổi theo hoặc mất bóng khi chân không với tới.

**Architecture:** Thử nghiệm độc lập ở `/training?lab=dribble` trên máy phát triển. Một đồng hồ 60 Hz điều phối chuyển động, clip, IK, xác nhận chạm và vật lý theo đúng thứ tự. Bản vẽ chỉ nội suy hai trạng thái đã chốt, còn trận đấu thật tiếp tục dùng đường chạy hiện tại.

**Tech Stack:** Blender và bpy, GLB + JSON, TypeScript, Three.js 0.170.0, Vite, Zod, Vitest và Playwright đã có trong repo. Dùng `stepBall` cho phép thử lăn bóng, chưa cần Rapier.

**Spec:** [Thiết kế animation rê bóng, tăng tốc và gạt bóng 3D](../specs/2026-12-31-dribble-sprint-cut.md). Đọc cả hai tài liệu. Các trị số ghi “đề xuất” dưới đây là lựa chọn để thử, có thể chỉnh theo kết quả đo.

## Global Constraints

- Mốc đầu chỉ một cầu thủ, một bóng, sân phẳng, sáu Action. Dùng bản mẫu `striker` của dự án. Không làm máy chủ mới, Motion Matching hay bộ 35 clip ở mốc này.
- 1 đơn vị bằng 1 mét. Blender 60 FPS. Mô phỏng `1/60 giây`. Chỉ cập nhật `AnimationMixer` một lần cho mỗi bước mô phỏng. Khi vẽ dùng nội suy.
- Animation tại chỗ (in-place). Root không tiến, Hips được dao động. Chỉ TypeScript dịch chuyển và xoay đối tượng cha.
- Mỗi sự kiện hợp lệ chỉ tạo một tác động từ giày. Bóng độc lập, lăn giữa các lần chạm. Không gắn vào `Ball.Anchor`, không hút về chân, không ghi đè vận tốc dọc Y.
- Quét pha lặp trong `[0, 1)` theo khoảng `[from, to)`. Một clip sở hữu sự kiện khi trộn. Mốc 0 được xét khi bắt đầu. Không phát lại mốc ở cuối vòng.
- Giữ bố cục phím FO4 và WASD tùy chỉnh hiện có. Bảo toàn đấu tập, 6 người LAN + 2 thủ môn AI, cú sút, cache và replay cũ. Không đổi gói mạng hoặc tự deploy.
- Mỗi commit dưới đây chỉ chứa đường dẫn của task, dùng `git add -p` với file đã có thay đổi khác. Tách các sửa đổi hiệu năng đang có trong cây làm việc khỏi phần animation.

## Review Focus

1. **Sai bên chân sau xuất GLB** khi đổi trục hoặc Three.js bỏ dấu chấm trong tên xương. Kiểm tra hướng bằng phép đo thế giới ở T2, T7.
2. **Thả phím khi mất focus, nhấn lặp, reset giữa gạt** phải xóa lệnh cũ. T4, T10.
3. **Một khung dài vượt mốc hoặc biên vòng** vẫn phát đúng số cơ hội. Clip đang mờ dần không được đẩy bóng. T3, T8, T11.
4. **Bóng lướt qua chân, bị chặn hoặc ra ngoài tầm giữa chừng** phải hủy kế hoạch, không lập tức nhận lại bóng. T5, T7, T8, T10.
5. **Đổi tốc độ hoặc đổi hướng khi chân trụ đã khóa** không được kéo dài xương, trượt trụ hay bắn thêm bóng. T6, T7, T9, T10.

---

## Quyết định tích hợp và thứ tự

| Hiện trạng trong repo | Quyết định cho bản thử |
| --- | --- |
| `shared/character.ts` và `server/blender/characters.ts` kiểm tra đúng 8 clip chữ thường ở 24 FPS. `tools/blender/motion.py` lặp khung đầu ở cuối mọi Action. | Xuất bộ riêng, kể cả `Idle`. Clip một lần giữ tư thế kết thúc. Không đổi FPS toàn cục hay ghi đè `assets/characters`. |
| `tools/blender/rig.py` đã có Root, Hips, UpperLeg, LowerLeg, Foot, Toe hai bên. `shared/rig.ts` kiểm tra cha con. | Dùng UpperLeg cho Thigh, LowerLeg cho Shin. Điểm tiếp xúc là offset cục bộ, giữ nguyên số xương. |
| `shared/training.ts` có `carry` chỉnh vận tốc từng tick, `drive` tăng tốc tức thời cho feint, `inReach` kiểm tra khoảng cách thân. | Không gọi `stepPractice`, `drive` hay `carry` trong lab. Dùng lại `Controls`, `Point`, `Football`, `HZ`, `DT`, `BALL` và `stepBall`. |
| `client/src/pitch.ts` chạy animation theo nhịp vẽ, có thể bỏ qua người ngoài khung. `client/src/motion.ts` gọi `mixer.update(0)` lúc play. | Controller riêng trong lab. Không phụ thuộc camera, số khung GPU nhận, hoặc clip sút. |
| `client/src/renderBudget.ts` đã giới hạn số pixel và khung đang chờ. | Dùng lại giới hạn khi xem lab, một mặt phẳng đơn sắc, không dựng cỏ bằng Canvas. Kiểm thử 120 Hz bằng đồng hồ tổng hợp độc lập với giới hạn vẽ 60 Hz. |

**Thứ tự thực hiện** · T1–T2 dữ liệu → T3 đồng hồ → T4–T6 di chuyển và dự đoán → T7 khóa trụ → T8 rê thẳng → T9 tăng tốc → T10 gạt → T11 nghiệm thu. T5 kiểm tra toán dự đoán riêng. Đến hết T7 vẫn chỉnh dáng đi không bóng. Chỉ bật tương tác bóng ở T8. Điều kiện mở rộng ở cuối tài liệu.

### Bản đồ file

| Đường dẫn | Trách nhiệm |
| --- | --- |
| `shared/dribble/motion.ts`, `shared/dribble/events.ts` | Hợp đồng metadata và quét mốc thuần TypeScript. |
| `tools/blender/dribble.py`, `dribble_actions.py`, `scripts/build-dribble.ts` | Dựng, bake, đọc marker, xuất cặp dữ liệu riêng. |
| `shared/dribble/intent.ts`, `movement.ts`, `prediction.ts`, `planner.ts`, `contact.ts` | Lệnh, vận động, quỹ đạo, kế hoạch, xét chạm và chuyển quyền. Không import DOM hoặc Three.js. |
| `client/src/dribble/animation.ts`, `feet.ts`, `simulation.ts` | Một mixer và rig mô phỏng, khóa chân, IK, điều phối một tick. |
| `client/src/dribble/lab.ts`, `debug.ts` | Nạp model, camera, nội suy, chẩn đoán, dọn tài nguyên. |
| `client/src/main.ts`, `server/http.ts`, `package.json` | Chỉ thêm điểm vào lab khi dev, hai tài nguyên trong danh sách cho phép và lệnh dựng. |
| `tests/dribble*.test.ts`, `tests/dribble*.spec.ts` | Kiểm tra thuần, round-trip GLB, hành vi thực tế và hồi quy. Mỗi task ghi rõ file. |

### Mốc khởi điểm để dựng và đo

| Action | Khung đầu–cuối ở 60 FPS | Mốc Touch đề xuất | Khoảng Plant đề xuất, gồm đầu bỏ cuối |
| --- | --- | --- | --- |
| Idle, lặp | 0–120 | Không | Hai chân 0–120, giữ nguyên neo khi qua vòng |
| Dribble, lặp | 0–44 | R.Inside 0, L.Inside 22 | L 0–8, R 22–30 |
| SprintStart, một lần | 0–30 | R.Inside 12 | L 4–15 |
| SprintDribble, lặp | 0–60 | R.Inside 0, L.Inside 30 | L 0–6, R 30–36 |
| CutLeft, một lần | 0–36 | R.Inside 16 | L 8–22 |
| CutRight, một lần | 0–36 | L.Inside 16 | R 8–22 |

Giữ đúng ví dụ Dribble 44/60 s, tốc độ tham chiếu 2,1 m/s, sải 1,54 m. Mốc trụ mẫu 0,18 và 0,68 trong spec là gần đúng. Khi dùng frame nguyên, xuất đúng 8/44 và 30/44. Đo tốc độ từ quãng lùi chân trụ trong hệ thân trước IK. SprintDribble thử 6 m/s, sải 6 m. Các clip một lần không lặp frame đầu. Không tự thêm bản gương thứ bảy. SprintStart bên R chỉ được đẩy nếu trụ L khả thi.

| Thông số, giá trị chọn nằm trong ngoặc | Rê sát | Rê thường | Rê tăng tốc |
| --- | --- | --- | --- |
| m/s | 1–2 (1,95) | 2–4 (2,5) | 5–8 (6) |
| Giây giữa hai chạm | 0,25–0,40 (≈0,395) | 0,30–0,50 (≈0,308) | 0,40–0,65 (0,50) |
| Khoảng dẫn trước, m | 0,2–0,5 (0,40) | 0,4–0,9 (0,55) | 0,8–1,8 (1,00) |
| Xoay tối đa | 540°/s | 360°/s | 180°/s |
| Trộn clip | 80–120 ms (100) | 100–180 ms (140) | 150–250 ms (200) |

Nhịp đo từ `cycleDistanceM / (2 × speed)` với hai chạm đều. Khoảng dẫn là mục tiêu đo dọc hướng chạy, có thể đạt cực đại giữa hai lần chạm. Điểm đón phải nằm trên bề mặt bóng mà giày thực sự với tới. Nếu rig cho thấy tổ hợp bất khả thi, ghi số đo và chỉnh pose hoặc tốc độ trong dải trước khi tăng độ hỗ trợ.

## Giai đoạn 1 · Dữ liệu

### Task 1 · Chuẩn hóa hợp đồng chuyển động

**Files** · Tạo `shared/dribble/motion.ts` và `tests/dribbleMotion.test.ts`.

**Interfaces** · Dùng Zod đang có ở shared. Xuất `Foot = 'L'|'R'`, `Surface = 'inside'|'outside'|'toe'|'sole'`, `Vec3 = [number,number,number]`, `ActionId` là hợp sáu tên trong bảng. `Contact = {phase:number,foot:Foot,surface:Surface,shoe:Vec3}` với `shoe` là điểm chạm trong hệ nhân vật đã xuất. `ClipMeta` gồm các trường của JSON mục 4.3, `clip:ActionId`, `contacts:Contact[]`, `footLocks:{foot:Foot,startPhase:number,endPhase:number}[]`. `MotionSet = {schemaVersion:1,clips:Record<ActionId,ClipMeta>,offsets:Record<Foot,Record<Surface,Vec3>>}`. Xuất `phaseOf(frame:number,start:number,end:number):number` và `parseMotion(value:unknown):MotionSet`.

- [x] **1. Viết test**. Tạo `validSet():MotionSet` trong file test từ bảng sáu Action, tọa độ mẫu hữu hạn. Đặt thêm ca sai thứ tự marker và khóa không có End.

```ts
it('chuẩn hóa NLA và loại mốc trùng vòng',()=>{
  expect([1,23,45].map(f=>phaseOf(f,1,45))).toEqual([0,.5,1])
  const set=validSet()
  expect(parseMotion(set).clips.Dribble.cycleDistanceM).toBe(1.54)
  set.clips.Dribble.contacts[1]!.phase=1
  expect(()=>parseMotion(set)).toThrow()
})
```

- [x] **2. Đỏ**. `npm test -- tests/dribbleMotion.test.ts` phải lỗi thiếu module mới.
- [x] **3. Cài hợp đồng**. Tính `(frame-start)/(end-start)`. Kiểm tra 60 FPS, sáu tên duy nhất đúng key, số hữu hạn, đúng loop, thứ tự contact tăng nghiêm ngặt, `0 ≤ startPhase < endPhase ≤ 1`. Tách khóa qua vòng ở 1/0. Cho phép tốc độ bằng 0 ở Idle, không chia cho 0 với clip một lần. Thông báo lỗi chỉ đúng clip và trường.
- [x] **4. Xanh**. Chạy lại lệnh bước 2, mọi ca phải qua, gồm thiếu một chân, trùng pha và khoảng frame rỗng.
- [x] **5. Commit**. `git add shared/dribble/motion.ts tests/dribbleMotion.test.ts` rồi `git commit -m "Define the six-action motion contract"`.

### Task 2 · Dựng sáu Action, bake và đối chiếu GLB

**Files** · Tạo `tools/blender/dribble.py`, `tools/blender/dribble_actions.py`, `scripts/build-dribble.ts`, `tests/dribbleAssets.integration.test.ts`. Sửa `package.json`. Sinh `assets/cache/dribble/{player.blend,player.glb,motion.json}` ngoài Git.

**Interfaces** · Dùng `checkBlender()`, `runProcess(executable,args,timeoutMs)` từ `server/blender/bridge.ts`, `loadSpec(path)` từ `server/blender/characters.ts`. Tạo `bake_dribble(player, armature) -> dict` trong `dribble_actions.py` và `buildDribble(out:string):Promise<void>`, đầu ra qua `parseMotion(value)`. CLI `npm run build:dribble` gọi `node scripts/build-dribble.ts`. Khi import để test không tự chạy CLI.

- [x] **1. Viết test**. Dựng vào thư mục tạm theo mẫu `tests/blender.integration.test.ts`. Đọc `meta` bằng `parseMotion`, `glb` bằng `GLTFLoader.parseAsync` từ ArrayBuffer chính xác số byte, kiểm thử độc lập với file đã cache.

```ts
expect(glb.animations.map(c=>c.name).sort()).toEqual(Object.keys(meta.clips).sort())
for(const c of glb.animations)
  expect(c.duration).toBeCloseTo(meta.clips[c.name as ActionId].endFrame/60,5) // xuất từ frame 0
expect(meta.clips.CutLeft.contacts[0]).toMatchObject({foot:'R',surface:'inside'})
expect(meta.clips.CutRight.contacts[0]!.foot).toBe('L')
```

- [x] **2. Đỏ**. `npx vitest run tests/dribbleAssets.integration.test.ts` phải thiếu builder hoặc thiếu sáu Action. Đặt timeout 130.000 ms. Dùng Vitest trực tiếp vì `npm test` loại integration.
- [x] **3. Dựng hình**. Tạo scene metric riêng, lấy `Player` từ `build_characters.py`, gọi `torso()`, `face()` và `rig.bind(player)`. Tránh `Player.save` vì hàm đó tự bake bộ cũ. Đặt bóng tham chiếu bán kính 0,215 m trong collection không xuất. Đo bốn điểm từ lưới giày mỗi bên, chuyển về local Foot bằng ma trận nghịch đảo. Ghi cả hai bên vào JSON. Blender +X là trái, −Y tiến, +Z lên. Đổi điểm trong hệ thân sang glTF `(x,z,-y)`, kiểm tra offset cục bộ qua ma trận bind sau xuất.
- [x] **4. Dựng chuyển động**. Tạo Action theo bảng, dùng keyframe pelvis, thân, tay đối pha, gối và cổ chân. Dribble hạ hông, SprintStart đạp trụ và nghiêng thân, SprintDribble kéo dài sải. CutLeft giảm tốc, trụ L, mở má trong R, xoay hông rồi bước theo. Phản chiếu ma trận tư thế qua mặt phẳng giữa thân và đổi L/R cho CutRight. Đặt `Touch.R.Inside`, `Plant.L.Start`, `Plant.L.End` và marker tương ứng vào `action.pose_markers`.
- [x] **5. Xuất**. Bake tư thế đã giải từng frame, kể cả hai đầu, giữ Action bằng fake user. Lấy mẫu trước khi bỏ tiến ngang của Root. Đo quãng lùi Sole trong pha trụ nếu làm in-place từ đầu. Đọc marker thực, quy về frame đầu 0 và tốc độ 1× trước xuất. Chạy Blender nền qua `runProcess` với `-b --factory-startup --python-exit-code 1 --python tools/blender/dribble.py -- --spec shared/character.spec.json --out <out>` và kiểm tra exit code. Dùng `ACTIONS`, Y-up, không Draco cho GLB thử để đọc được bằng Node. Giữ file Blender chỉnh sửa được. Chỉ công bố cặp GLB/JSON khi cả hai hợp lệ.
- [x] **6. Xanh**. Chạy lại bước 2 và `npm run build:dribble`. Khi nạp lại, tìm xương theo `bone.userData.name ?? bone.name`. Test `expect(leftX).toBeGreaterThan(rightX)` ở Idle, mũi hướng +Z, sai số điểm giày JSON so với GLB tại marker ≤ 0,005 m, trôi Root ngang ≤ 0,001 m. So frame đầu/cuối từng loop theo góc ≤ 1°, đo chiều cao theo preset và xác nhận không xuất bóng.
- [x] **7. Commit**. `git add tools/blender/dribble.py tools/blender/dribble_actions.py scripts/build-dribble.ts tests/dribbleAssets.integration.test.ts package.json` rồi `git commit -m "Bake and validate the standalone striker actions"`.

## Giai đoạn 2 · Đồng hồ và di chuyển

### Task 3 · Quét sự kiện và giữ một chủ sở hữu

**Files** · Tạo `shared/dribble/events.ts` và `tests/dribbleEvents.test.ts`.

**Interfaces** · Từ T1 dùng `Contact`, `ActionId`. Xuất `Hit = {cycle:number,index:number,at:number,touch:Contact}`, `scanTouches(from:number,to:number,contacts:readonly Contact[],loop:boolean):Hit[]`. `Cursor = {action:ActionId,epoch:number,cycles:number}`. `advanceCursor(c:Cursor,seconds:number,duration:number,rate:number,meta:ClipMeta):{next:Cursor,hits:Hit[]}`.

- [x] **1. Viết test**. `contacts` có pha 0 R và 0,5 L. Tạo `it.each` cho cả sáu cặp tần số và tốc độ.

```ts
for(const hz of [30,60,120]) for(const rate of [1,1.25]) {
  const step=rate*60/(44*hz), hits:Hit[]=[]
  for(let i=0;i*step<10;i++)
    hits.push(...scanTouches(i*step,Math.min(10,(i+1)*step),contacts,true))
  expect(hits.map(h=>h.at)).toEqual(Array.from({length:20},(_,i)=>i/2))
}
expect(scanTouches(.5,2.1,contacts,false).map(h=>h.at)).toEqual([.5])
```

- [x] **2. Đỏ**. `npm test -- tests/dribbleEvents.test.ts` phải thiếu `scanTouches`.
- [x] **3. Cài quét**. Mỗi vòng từ `floor(from)` đến trước `to`, lấy `from <= cycle+phase < to`, sắp theo thời gian. Clip một lần chỉ vòng 0. Lưu con trỏ tích lũy không modulo, dùng cùng biên cho hai bước liền nhau. Khi đổi clip, tăng epoch và vào ngay pha chọn, chỉ quét action đích. Khi đổi rate giữ con trỏ. Nếu tạm dừng trả danh sách rỗng.
- [x] **4. Xanh**. Lặp bước 2. Thêm `expect(scanTouches(.49,1.01,contacts,true).map(h=>h.at)).toEqual([.5,1])`, biên chính xác, đổi rate giữa vòng và vào giữa clip không trả mốc cũ.
- [x] **5. Commit**. `git add shared/dribble/events.ts tests/dribbleEvents.test.ts` rồi `git commit -m "Scan contact windows on a continuous action clock"`.

### Task 4 · Lệnh một lần và động học người chạy

**Files** · Tạo `shared/dribble/intent.ts`, `shared/dribble/movement.ts`, `tests/dribbleMovement.test.ts`.

**Interfaces** · Dùng `Point`, `Body` từ `shared/physics.ts`. Xuất `Mode='close'|'normal'|'sprint'`, `Intent={dir:Point,mode:Mode,cut?:'L'|'R'}`, `Runner=Body & {facing:Point}`. `inputBuffer(layout:Layout)` có `down(code:string):void`, `up(code:string):void`, `sample(tick:number,facing:Point):Intent`, `clear():void`. Khai báo `type Layout = Partial<Record<'left'|'right'|'up'|'down'|'fast'|'shield'|'feint',string>>`, không import client vào shared. `moveRunner(r:Runner,i:Intent):Runner` trả bản mới mỗi tick.

- [x] **1. Viết test**. Dùng `defaults(false)`, `defaults(true)` từ `client/src/preferences.ts`, hướng đầu `f={x:1,z:0}`.

```ts
const b=inputBuffer(defaults(false))
b.down('ArrowUp'); b.down('ShiftLeft'); b.down('ShiftLeft')
expect(b.sample(1,f).cut).toBe('L')
expect(b.sample(2,f).cut).toBeUndefined()
b.clear()
expect(b.sample(3,f)).toEqual({dir:{x:0,z:0},mode:'normal'})
```

- [x] **2. Đỏ**. `npm test -- tests/dribbleMovement.test.ts` phải thiếu buffer.
- [x] **3. Đọc ý định**. Giữ mũi tên + C rê sát, E tăng tốc, Shift + hướng gạt. WASD dùng E rê sát, Shift tăng tốc, V + hướng gạt. Dùng mapping người chơi đã lưu, chuẩn hóa ShiftRight như ShiftLeft. Ưu tiên rê sát khi giữ cả hai. Trục màn hình phải +X, xuống +Z. Vector trái tương đối `(f.z,-f.x)`. Hướng mới có thành phần ngang ≥ 0,7 kèm feint tạo một lệnh, cho phép nhấn hai phím lệch tối đa 6 tick khi bấm feint trước. Xóa khi tiêu thụ, hết hạn hoặc mất focus. Không gán lại D, S hay R.
- [x] **4. Di chuyển**. Theo bảng tốc độ và góc xoay, đề xuất gia tốc 12 m/s², hãm 16 m/s², chuẩn hóa đường chéo, xoay theo cung ngắn nhất tối đa `turnRate/60` mỗi tick. Không nhân đôi quãng tiến. Không truyền bóng cho hàm này.
- [x] **5. Xanh**. Chạy lại bước 2. Kiểm tra `expect(speed(next)).toBeCloseTo(.2)` sau tick đầu từ nghỉ, góc sprint tối đa 3°/tick, `expect(wasd.sample(1,f).mode).toBe('sprint')` khi giữ Shift, đổi bên khi chạy ngược và phím đã gán lại.
- [x] **6. Commit**. `git add shared/dribble/intent.ts shared/dribble/movement.ts tests/dribbleMovement.test.ts` rồi `git commit -m "Buffer relative cuts and cap running acceleration"`.

### Task 5 · Dự đoán quỹ đạo và lập kế hoạch đón bóng

**Files** · Tạo `shared/dribble/prediction.ts`, `shared/dribble/planner.ts`, `tests/dribblePrediction.test.ts`.

**Interfaces** · `predictBall(b:Football,n:number,obstacles:readonly Body[]):Football`, `solveRoll(b:Football,target:Point,n:number,maxSpeed:number):Point|null`. Kết quả solve là vận tốc XZ. `Plan={id:number,epoch:number,cycle:number,index:number,foot:Foot,surface:Surface,due:number,nextDue:number,target:Point,limit:number}`. `planTouch(id:number,tick:number,r:Runner,i:Intent,b:Football,c:Cursor,set:MotionSet,rates:Record<ActionId,number>,after:ActionId,afterPhase:number,obstacles:readonly Body[]):Plan|null`. `rates` tính bằng chu kỳ/giây. Hai thời điểm là tick tuyệt đối.

- [x] **1. Viết test**. Lập bóng tĩnh `b=origin()`, mục tiêu tâm `target={x:.86,z:0}`.

```ts
const v=solveRoll(b,target,22,8)!
expect(v.x).toBeGreaterThan(.86/(22/60))
expect(distance(predictBall({...b,vx:v.x,vz:v.z},22,[]),target)).toBeLessThan(.02)
expect(b).toEqual(origin())
expect(solveRoll(b,target,0,8)).toBeNull()
expect(solveRoll(b,{x:30,z:0},22,8)).toBeNull()
```

- [x] **2. Đỏ**. `npm test -- tests/dribblePrediction.test.ts` phải thiếu `solveRoll`.
- [x] **3. Dự đoán**. Sao chép bóng, lặp `stepBall` đúng n tick, không truyền người đang rê vào dãy cản. Tính hướng từ tâm bóng đến tâm đón. Khởi đầu `(pNext-pBall)/(n*DT)`, tìm tốc độ ngang bằng chia đôi tối đa 12 lần với cùng lực cản. Chỉ giải bóng lăn thẳng trên sân phẳng. Loại đường không khả thi, bóng bổng, ra biên, đập cột hoặc giao cản trước điểm đón. Không chạy bộ giải mỗi frame vẽ.
- [x] **4. Lập lịch**. Dùng T3 tìm hai mốc tới, nếu hết one-shot lấy mốc clip `after` theo pha vào đã chọn. Đọc `duration` thực từ clip, chia khoảng pha cho `rates` để lấy giây rồi lấy tick chứa mốc theo `[from,to)`. Biên đúng cuối tick thuộc tick tiếp. Dùng số nguyên đơn vị 1/1.000.000 frame ở bước quét hoặc làm tròn phần sai số sát mốc trong phạm vi 1e-9 chu kỳ để tránh lệch mốc 22. Dự phóng `moveRunner`, quay `shoe` sang hướng thân rồi cộng bán kính theo pháp tuyến tiếp xúc, xét chênh cao Y. Chọn chân và mặt giày đúng marker, ưu tiên trụ khả thi và sai số nhỏ nhất. Giới hạn tốc độ ra đề xuất 4/6/10 m/s. Lập lại khi ý định thay đổi trước trụ, va chạm hoặc đến mốc. Hủy nếu không còn nghiệm.
- [x] **5. Xanh**. Lặp bước 2. Test bóng có vật cản `{x:.75,z:0,vx:0,vz:0}` cho kế hoạch xuyên vật trả `null`. Đổi tốc độ người chạy phải đổi cả `nextDue` lẫn `target`. Đo khoảng dẫn riêng với quãng lăn.
- [x] **6. Commit**. `git add shared/dribble/prediction.ts shared/dribble/planner.ts tests/dribblePrediction.test.ts` rồi `git commit -m "Predict reachable ball receptions with the existing rolling model"`.

### Task 6 · Xem bước chạy không bóng trên sân thử

**Files** · Tạo `client/src/dribble/animation.ts`, `client/src/dribble/simulation.ts`, `client/src/dribble/lab.ts`, `tests/dribbleLab.spec.ts`. Sửa `client/src/main.ts`, `server/http.ts`.

**Interfaces** · `showDribbleLab(root:HTMLElement):Promise<()=>void>`, `makeAnimator(rig:Object3D,clips:AnimationClip[],set:MotionSet)` trả `{select(id:ActionId,mode:Mode,phase:number):void,step(speed:number):Hit[],cursor:Cursor,rates:Record<ActionId,number>,dispose():void}`. `createSimulation(rig:Object3D,clips:AnimationClip[],set:MotionSet)` trả `{tick(i:Intent):void,render(alpha:number):void,reset():void,dispose():void,view:Object3D,runner:Runner,cursor:Cursor}`. `view` là rig vẽ, `runner` và `cursor` là trạng thái chỉ đọc từ ngoài. Thêm `clock60(tick:()=>void):(seconds:number)=>number` trả alpha còn dư.

- [x] **1. Viết test Playwright**. Dùng lab với tài nguyên của T2, thông số chẩn đoán đặt ở `#lab`.

```ts
await page.goto('/training?lab=dribble')
const lab=page.locator('#lab')
await expect(lab).toHaveAttribute('data-clip','Idle')
await page.keyboard.down('ArrowRight')
await expect(lab).toHaveAttribute('data-clip','Dribble')
await page.keyboard.up('ArrowRight')
await expect(lab).toHaveAttribute('data-clip','Idle')
```

- [x] **2. Đỏ**. PowerShell `$env:TEST_DEV='1'` rồi `npm run test:ui -- tests/dribbleLab.spec.ts --workers=1 --trace=off` phải thiếu `#lab`. Đặt test chỉ chạy khi `TEST_DEV=1`, kiểm tra thiếu tài nguyên với hướng dẫn `npm run build:dribble`.
- [x] **3. Mở lab**. Chỉ import động khi `import.meta.env.DEV`, pathname `/training`, query `lab=dribble`. Trong `createApp` chỉ phục vụ hai URL chính xác `/lab/player.glb` và `/lab/motion.json` trong dev, `no-store`, không nhận đường dẫn tự do. Đọc một lần bằng `readDribblePair('assets/cache/dribble')` từ `scripts/build-dribble.ts` khi khởi tạo lab. Phục vụ cả hai URL từ cùng cặp buffer `glb` và `motion` trong suốt phiên máy chủ. Nếu thư mục đang khóa, báo chưa sẵn sàng và không nạp riêng từng file. Dùng `GLTFLoader`, `parseMotion`, đối chiếu tên và duration. Đọc `readGameOptions()` và `wasdSetting()`. Nối T4, phím B đặt lại, thoát về sảnh.
- [x] **4. Phát và trộn**. Idle khi tốc độ dưới 0,15 m/s. Dùng tốc độ thực chia tốc độ tham chiếu cho loop chuyển động, 1× cho one-shot. Lấy thời lượng GLB thực. Canh chân trụ gần nhất khi đổi loop. Không khởi động lại clip khi chỉ thay tốc độ. Tạo một action cho mỗi tên, `LoopOnce` và giữ cuối cho clip một lần. Crossfade theo bảng. Chủ sự kiện chuyển đúng ở tick chọn clip. T6 chỉ xử lý Idle và Dribble, từ T9 dùng `chooseTransition`. Trước mỗi bước lưu con trỏ và pose đầu, chạy mixer cho pose cuối, nội suy hai pose tại phần thời gian của hit, không chạy mixer lần hai. Với mốc 0 dùng pose đầu của clip đích làm mục tiêu, luôn xác nhận khoảng cách trên pose trộn thật. Chỉ `mixer.update(DT)` trong tick, không gọi thêm khi chuyển pha.
- [x] **5. Vẽ**. Bộ tích lũy chạy đủ tick, trả phần lẻ, đối chiếu với `fixedClock` hiện tại. Khi tab ẩn thì tạm dừng và xóa mốc thời gian cũ. Lưu pose trước/sau từ rig mô phỏng, dùng `SkeletonUtils.clone` một lần cho rig vẽ. Lerp vị trí và slerp quaternion, kể cả hông. Không gọi mixer trong render. Dùng lại `pixelScales` và `renderQueue`. Khi đóng hủy RAF, listener, mixer, tài nguyên dùng chung đúng một lần.
- [x] **6. Xanh**. Lặp bước 2, kiểm tra 60 tick có đúng 60 lần update, tốc độ đều 2,5 m/s trong 60 tick dịch 2,5 m với dung sai 0,01 m. `npm run cf:build` phải qua và `dist/cloudflare` không chứa cặp tài nguyên lab.
- [x] **7. Commit**. `git add client/src/dribble/animation.ts client/src/dribble/simulation.ts client/src/dribble/lab.ts client/src/main.ts server/http.ts tests/dribbleLab.spec.ts` rồi `git commit -m "Preview fixed-step in-place locomotion in a dev-only lab"`.

## Giai đoạn 3 · Chân trụ và rê thẳng

### Task 7 · Khóa trụ và hiệu chỉnh bàn chân trong giới hạn

**Files** · Tạo `client/src/dribble/feet.ts`, `tests/dribbleFeet.integration.test.ts`. Sửa `client/src/dribble/simulation.ts`.

**Interfaces** · `makeFeet(rig:Object3D,set:MotionSet)` trả `{restore():void,solve(c:Cursor,goal?:{foot:Foot,surface:Surface,point:Vec3}):boolean,read(foot:Foot,surface:Surface):Vec3,reset():void}`. Điểm `goal.point` nằm trên mặt bóng. Phương thức solve trả false khi không thể đạt mục tiêu.

- [x] **1. Viết test trên GLB thật**. Dùng T2 và T6. Chạy một chu kỳ Dribble, đo Sole từ lúc khóa. Đặt mục tiêu ngoài tầm và đo lại độ dài chân. Quy ước một tick khóa tính ở pha đầu bước. Khi giải tại mốc giữa bước dùng bản sao pose đã nội suy, không đổi neo trụ hai lần.

```ts
expect(maxSlipM).toBeLessThanOrEqual(.025)
expect(feet.solve(cursor,{foot:'R',surface:'inside',point:[5,.1,0]})).toBe(false)
expect(Math.abs(lengthAfter-lengthBefore)).toBeLessThan(.0001)
expect(feet.read('L','sole')[1]).toBeGreaterThanOrEqual(-.005)
```

- [x] **2. Đỏ**. `npx vitest run tests/dribbleFeet.integration.test.ts` phải thiếu `makeFeet`.
- [x] **3. Khóa trụ**. Khôi phục pose gốc trước bước mixer. Sau mixer cập nhật ma trận thế giới. Khi vào khoảng Plant, nhớ vị trí Sole thế giới. Giữ neo nếu cùng chân qua blend, nhả trong 4 tick sau End. Tính mục tiêu cổ chân bằng cách trừ offset đã quay. Chân trụ được ưu tiên trước chân chạm.
- [x] **4. IK hai đoạn**. Đo đùi, cẳng từ bind pose. Dùng định lý cosin và hướng gối từ pose, giữ hướng gần nhất khi gần thẳng. Giới hạn khoảng cách giữa hiệu và tổng chiều dài hai đoạn với biên 0,001 m. Đề xuất hiệu chỉnh tối đa 0,08 m mỗi chân chạm. Áp trong hệ local của cha, cập nhật lại world matrix rồi mới đọc giày. Không scale xương. Trả false nếu vượt ngưỡng.
- [x] **5. Xanh**. Lặp bước 2. Đo cả hai bên, kiểm tra gối không đảo, sai lệch đế trụ ≤ 2,5 cm, xuyên sân ≤ 5 mm, pose không tích lũy khi vẽ hai lần. Chỉ sang T8 sau khi đi không bóng đạt.
- [x] **6. Commit**. `git add client/src/dribble/feet.ts client/src/dribble/simulation.ts tests/dribbleFeet.integration.test.ts` rồi `git commit -m "Pin the support sole and bound two-bone foot correction"`.

### Task 8 · Một lần chạm, một thay đổi vận tốc

**Files** · Tạo `shared/dribble/contact.ts`, `tests/dribbleContact.test.ts`. Sửa `client/src/dribble/simulation.ts`, `client/src/dribble/lab.ts`.

**Interfaces** · `Possession='Free'|'Receiving'|'Controlled'`. `Attempt={tick:number,epoch:number,hit:Hit,from:Vec3,to:Vec3,reachable:boolean,blocked:boolean}`. `resolveTouch(plan:Plan|null,a:Attempt,b:Football,lastId:number):{consumed:number,applied:boolean}`. `possessionAfter(canReach:boolean,applied:boolean,previous:Possession):Possession`. Dùng `planTouch`, `solveRoll`, `makeFeet`. T8 bổ sung `ball:Football`, `owner:Possession`, `obstacles:Body[]` vào kết quả `createSimulation`. Khởi tạo `obstacles=[]`, chỉ thêm cản tĩnh trong test. Bóng thật truyền bằng tham chiếu, resolver chỉ được sửa vx/vz.

- [x] **1. Viết test**. Dùng `b={...origin(),y:0,vy:0}`, plan id 7, epoch 1, tick 0, target `{x:.86,z:0}` sau 22 tick, R inside, cycle và index 0. Lấy đường giày từ `[-.24,BALL,0]` đến `[-BALL,BALL,0]`.

```ts
const hit=resolveTouch(plan,a,b,-1)
expect(hit).toEqual({consumed:7,applied:true})
const once={...b}
expect(resolveTouch(plan,a,b,hit.consumed).applied).toBe(false)
expect(b).toEqual(once)
expect([b.y,b.vy]).toEqual([0,0])
```

- [x] **2. Đỏ**. `npm test -- tests/dribbleContact.test.ts` phải thiếu resolver.
- [x] **3. Xét chạm**. Chỉ nhận plan còn hiệu lực đúng tick, epoch, cycle, index, foot, surface và id tăng đơn điệu. Dùng tâm `[b.x,BALL+(b.y??0),b.z]`. Đo khoảng cách nhỏ nhất đoạn chuyển động tương đối giữa giày và tâm bóng trong tick, chỉ nhận khi tiếp cận từ ngoài trong cửa sổ marker, sai số mặt cầu đề xuất ≤ 0,025 m. Loại giao nhau từ phía sau khi đang rời xa. Đối chiếu thời điểm gần nhất với pha marker trong một tick. Đã xét đúng mốc thì tiêu thụ cả khi hụt.
- [x] **4. Ghép tick**. Đọc lệnh → di chuyển → dự đoán → chọn kế hoạch/clip → quét, mixer → khóa trụ, IK, đọc giày → resolve → `stepBall` đúng một lần → cập nhật quyền → lưu pose. Khi hợp lệ gán vận tốc đích đã tính. Cấm cộng thêm xung hoặc va chạm với capsule của chính người rê. Va chạm sân, cột và vật cản vẫn hoạt động. Bóng vẽ là mesh riêng. Chỉ khi khởi tạo hoặc nhấn B mới đặt tâm bóng ở điểm đón đầu tiên của Dribble. Không dịch bóng khi vào clip.
- [x] **5. Quyền kiểm soát**. Free sang Receiving nếu dự báo chân có thể đón. Receiving chỉ thành Controlled sau chạm hợp lệ. Duy trì Controlled nếu còn điểm đón khả thi. Khi hụt, bị cản, ra biên hoặc quá tầm, chuyển Free, hủy plan và lệnh kỹ thuật, đợi lần tiếp cận mới. Cơ thể được hoàn tất hồi phục.
- [x] **6. Xanh**. Chạy lại bước 2. Ca sai chân, clip cũ, giày rời xa, bóng cao hoặc xa 2 m cho `applied=false`. Đường giày cắt mặt cầu giữa hai mẫu phải được phát hiện. Giữa hai chạm, so từng tick với bản sao chỉ chạy `stepBall`. So sau 60 tick với bóng tự do khi mất bóng.
- [x] **7. Commit**. `git add shared/dribble/contact.ts client/src/dribble/simulation.ts client/src/dribble/lab.ts tests/dribbleContact.test.ts` rồi `git commit -m "Resolve one validated dribble touch and release unreachable balls"`.

## Giai đoạn 4 · Tăng tốc

### Task 9 · Đạp trụ, đẩy xa rồi đuổi theo

**Files** · Tạo `shared/dribble/transitions.ts` và `tests/dribbleSprint.integration.test.ts`. Sửa `shared/dribble/planner.ts`, `client/src/dribble/simulation.ts`.

**Interfaces** · `Locomotion='Idle'|'Dribble'|'SprintStart'|'Sprint'|'Cut'` độc lập với `Possession`. `Transition={state:Locomotion,action:ActionId,phase:number,after:ActionId,afterPhase:number,committed:boolean}`. `chooseTransition(c:Cursor,i:Intent,r:Runner,p:Possession,set:MotionSet,previous:Transition):Transition`. Truyền `after` và `afterPhase` của transition vào `planTouch`.

- [x] **1. Viết test tích hợp**. Dùng rig T2, trạng thái Controlled đang rê thẳng. Tạo `it.each([0,11,21,22,33,43])` theo frame Dribble lúc nhấn và lúc thả E. So với bản sao bóng lăn tự do tới mốc hợp lệ.

```ts
expect(ballAfterKey).toEqual(freeAfterKey)
expect(startImpulses).toBeLessThanOrEqual(1)
expect(firstSprintTouchTick).toBeGreaterThan(keyTick)
expect(nextReceptionTick-firstSprintTouchTick).toBeGreaterThanOrEqual(24)
expect(nextReceptionTick-firstSprintTouchTick).toBeLessThanOrEqual(39)
```

- [x] **2. Đỏ**. `npx vitest run tests/dribbleSprint.integration.test.ts` phải thiếu SprintStart hoặc điểm đón. Phân biệt ca không đủ điều kiện với ca chắc chắn đón được. Chỉ xét kiểm tra tick ở ca khả thi, tránh loại chạm đã được lên lịch trước khi nhấn.
- [x] **3. Chọn pha**. Chỉ vào start khi dự báo đón được mốc frame 12. Từ Dribble, khi yêu cầu nhanh và còn kiểm soát, đợi trụ L khả thi rồi vào SprintStart. Trước khi trụ có thể hủy. Nếu lệch chân giữ nhịp tự nhiên, không ép đẩy. Khi kết thúc ở frame 30, vào SprintDribble ở frame 18 để mốc L tại 30 đến sau 12 tick ở 1×. Như vậy hai lần chạm cách 18 + 12 = 30 tick. Nếu tốc độ thay đổi, tính lại bằng thời gian clip thật. Khi không có bóng vẫn có thể chạy Sprint.
- [x] **4. Thực hiện**. Giữ hướng và lực cũ của bóng tới mốc. Cho phép tăng sải và tốc độ cơ thể trước mốc. Khi nhả sau lúc đẩy, tiếp tục mô phỏng bóng đã đi, chọn chân đón khả thi hoặc để mất bóng. Không phát sinh lần đẩy khi chuyển về Dribble.
- [x] **5. Xanh**. Lặp bước 2 và kiểm tra lại với WASD + Shift. Với tư thế chuẩn, `expect(startImpulses).toBe(1)`, chạm kế tiếp L, khoảng dẫn cực đại 0,8–1,8 m. Giữ phím qua nhiều vòng chỉ vào SprintStart một lần.
- [x] **6. Commit**. `git add shared/dribble/transitions.ts shared/dribble/planner.ts client/src/dribble/simulation.ts tests/dribbleSprint.integration.test.ts` rồi `git commit -m "Time the sprint push to the next reachable stride"`.

## Giai đoạn 5 · Gạt bóng

### Task 10 · Chọn chân, gạt hai phía và hủy đúng lúc

**Files** · Sửa `shared/dribble/transitions.ts`, `shared/dribble/planner.ts`, `client/src/dribble/simulation.ts`. Tạo `tests/dribbleCut.integration.test.ts`.

**Interfaces** · Mở rộng `chooseTransition` của T9. Thêm `cutExit(facing:Point,side:Foot):Point` quay 90° tương đối theo hướng trước khi gạt. `canCut(side:Foot,plant:Foot,ball:Football,shoe:Vec3):boolean` sàng lọc khả năng đặt trụ và tới bóng dự đoán, T7–T8 vẫn quyết định tiếp xúc thật.

- [x] **1. Viết test**. Ở hướng +X, dùng `it.each([['L','R',-1],['R','L',1]] as const)` cho phía muốn gạt, chân chạm và dấu vận tốc Z. Chạy cùng fixture phản chiếu.

```ts
expect(plant).toBe(side)
expect(contact).toMatchObject({foot,surface:'inside'})
expect(beforeMarker).toEqual(freeBeforeMarker)
expect(Math.sign(afterMarker.vz)).toBe(sign)
expect(impulses).toBe(1)
```

- [x] **2. Đỏ**. `npx vitest run tests/dribbleCut.integration.test.ts` phải thiếu clip gạt, hoặc bóng đổi hướng sai.
- [x] **3. Vào và khóa hướng**. Chỉ nhận yêu cầu khi Controlled, có trụ cùng phía và chân đối diện trong tầm. Giảm tốc về mức rê sát khi chuẩn bị. Trước frame 8, thả hướng hoặc đổi phía được hủy và lập lại. Từ frame 8 khóa chân trụ, lưu hướng ra, bỏ lệnh gạt mới tới hết phục hồi. Không sửa bóng lúc khóa.
- [x] **4. Chạm và theo bóng**. Frame 16 dùng má trong chân đối diện. Tính điểm đón bằng hướng ra và clip tiếp theo. Sau frame 22 nhả trụ, bước theo. Sang Dribble ở pha tương thích với chân tiếp nhận. Nếu có cản giữa 8 và 16 thì hủy plan, vẫn hoàn tất hồi phục. Tối đa một id được áp dụng qua blend.
- [x] **5. Xanh**. Lặp bước 2. Đổi hướng liên tục ở frame 7/8/9, đưa bóng xa thêm 2 m ở frame 15, yêu cầu `expect(impulses).toBe(0)` khi hụt. Đối chiếu B, mất focus và reset không còn lệnh. Chạy lại khi hướng đầu −X phải đảo dấu Z.
- [x] **6. Commit**. `git add shared/dribble/transitions.ts shared/dribble/planner.ts client/src/dribble/simulation.ts tests/dribbleCut.integration.test.ts` rồi `git commit -m "Plant the support foot and cut on validated inside contact"`.

## Giai đoạn 6 · Hồi quy và nghiệm thu

### Task 11 · Nhật ký từng tick, góc xem chậm và kiểm thử chéo

**Files** · Tạo `client/src/dribble/debug.ts`, `tests/dribbleRegression.integration.test.ts`, `docs/dribble-lab.md`. Sửa `client/src/dribble/lab.ts`, `client/src/dribble/simulation.ts`, `tests/dribbleLab.spec.ts`.

**Interfaces** · `TraceRow={tick:number,action:ActionId,phase:number,foot?:Foot,planId?:number,markers:number,impulses:number,reason:string,owner:Possession,ball:Vec3,shoe?:Vec3,plant?:Vec3,predicted?:Vec3}`. `tick(i:Intent):TraceRow` trả dữ liệu sau bước. `drawDebug(ctx:CanvasRenderingContext2D,camera:Camera,row:TraceRow):void`. Trong test `runTrace(hz:30|60|120,rate:1|1.25):TraceRow[]` phát cùng ý định đánh số theo tick trong 440 tick với cùng trạng thái ban đầu.

- [x] **1. Viết test**. Dùng 440 tick vật lý cho đối chiếu cùng rate. Thêm tùy chọn `fixture?:{action:ActionId,rate:number}` cuối chữ ký `createSimulation` chỉ để cố định clip và tốc độ lúc chạy test. Dùng cùng `clock60` cho cả ba tần số, cắt trace sau tick 440. Riêng phép đếm 10 vòng dừng ở 440 tick tại 1× và 352 tick tại 1,25×. Khóa Dribble trong phép đếm, tách fixture chơi tự do cho kiểm tra vật lý.

```ts
for(const rate of [1,1.25] as const) {
  const reference=runTrace(60,rate)
  expect(runTrace(30,rate)).toEqual(reference)
  expect(runTrace(120,rate)).toEqual(reference)
  const ten=reference.slice(0,rate===1?440:352)
  expect(ten.reduce((n,r)=>n+r.markers,0)).toBe(20)
  const ids=ten.filter(r=>r.impulses).map(r=>r.planId)
  expect(new Set(ids).size).toBe(ids.length)
  expect(ten.every(r=>r.impulses<=r.markers)).toBe(true)
}
```

- [x] **2. Đỏ**. `npx vitest run tests/dribbleRegression.integration.test.ts` phải thiếu trace. Test browser phải thiếu lớp chẩn đoán trước khi cài.
- [x] **3. Hiển thị**. Trong lab dùng F3 bật chẩn đoán, nút Góc ngang / Từ trên, tốc độ xem 1× / 0,25× và nút tiến một tick khi dừng. Làm chậm đồng hồ xem, giữ DT vật lý. Hiện điểm giày, neo Sole, đường dự đoán và bóng thật với màu khác nhau. Ghi tối đa 600 tick trong bộ đệm vòng, tái dùng canvas. Không log vô hạn mỗi frame.
- [x] **4. Ma trận bắt buộc**. Kiểm thử chuyển clip ở một tick trước, đúng mốc và một tick sau. Thử blend 80/140/250 ms, va cản, đồng hồ 30/60/120 Hz, frame dài 100 ms, mất focus, B và vòng lặp nhiều lần. Cùng một plan chỉ được tạo một lực. Đếm riêng cơ hội, thành công, hụt, lý do. Kiểm tra phase 0 sau reset và không phát lại khi resume. Thêm một lượt không khóa clip với 60 tick rê sát, 120 tick sprint, 60 tick gạt trái, 60 tick giảm tốc, 60 tick gạt phải và 80 tick thả phím. So trace giữa các tần số. Kiểm tra clip chuyển bằng fixture khả thi riêng nếu chuỗi dài đã mất bóng.
- [x] **5. Chạy đầy đủ**. Từ gốc dự án trong PowerShell, các lệnh dưới phải có exit code 0. Trong môi trường sạch cần cài Chromium của Playwright và có Blender theo `blender.config.json`.

```powershell
npm run check:blender
npm run build:dribble
npm run typecheck
npm test -- --maxWorkers=1
npx vitest run tests/dribbleAssets.integration.test.ts tests/dribbleFeet.integration.test.ts tests/dribbleSprint.integration.test.ts tests/dribbleCut.integration.test.ts tests/dribbleRegression.integration.test.ts --maxWorkers=1
$env:TEST_DEV='1'
npm run test:ui -- tests/dribbleLab.spec.ts tests/training.spec.ts tests/lan.spec.ts tests/replay.spec.ts --workers=1 --trace=off
npm run cf:build
npm run bench:training -- 60 1920 chrome
```

- [x] **6. Nghiệm thu bằng mắt**. Chạy `npm run dev -- --skip-blender` và mở `http://localhost:3000/training?lab=dribble` nếu dùng cổng mặc định. Xem chậm cả hai góc, thử rê thẳng, tăng tốc, gạt, mất bóng. Ghi bảng đo vào `docs/dribble-lab.md` gồm độ trượt trụ, sai số mốc, nhịp thực, khoảng dẫn, số lần mất bóng và đường dẫn ảnh hoặc trace. Kiểm tra không xuyên bóng, không giật hông, không kéo chân khi hụt.
- [x] **7. Kiểm tra phạm vi**. Mở `/training` thường, bot tự chạy và D + F, D + Z, D + X hoạt động. LAN đồng bộ và xem lại replay cũ. Network của trận thường không tải lab. Dùng cùng GPU và độ phân giải khi đối chiếu [mốc hiệu năng](../../training-performance.md). Không kết luận từ RAM toàn máy.
- [x] **8. Commit**. `git add client/src/dribble/debug.ts client/src/dribble/lab.ts client/src/dribble/simulation.ts tests/dribbleRegression.integration.test.ts tests/dribbleLab.spec.ts docs/dribble-lab.md` rồi `git commit -m "Verify dribble traces across frame rates and record acceptance"`.

## Điều kiện mở rộng

- Chốt T1–T11 khi đủ sáu clip, đúng tỷ lệ, đủ 20 mốc, không trùng lực, không trượt quá ngưỡng đã chọn và có ca mất bóng thật. Không tuyên bố hoàn thành chỉ vì đã đủ mốc.
- Bước kế tiếp đề xuất một kế hoạch riêng tích hợp vào Tập tự do có cờ bật/tắt. Thay đúng nhánh `carry` của người điều khiển, định nghĩa ưu tiên sút, chuyền, tackle, bóng chết, `dribbleMagnet` và `speedBurst`, rồi mới thử với bot. Không cho hai cơ chế cùng điều khiển bóng.
- Trước LAN cần dữ liệu chuyển động mẫu và kiểm tra tiếp xúc xác định được phía máy chủ, tách khỏi rig Three.js. Xem lại `shared/compact.ts`, `shared/protocol.ts`, `client/src/sync.ts` và `client/src/recording.ts` để đồng bộ pha, id và phát lại tương thích. Không dùng dữ liệu chạm do client tự khai làm kết quả có thẩm quyền.
- Chỉ thêm clip theo lỗi đo được. Ưu tiên rê chậm, hãm sprint, đa hướng, gạt 45°/90°/135°, quay 180°, Ball Roll và đón bóng. Ball Roll cần khoảng tiếp xúc liên tục thay vì một marker. Mốc khoảng 35 clip là hướng mở rộng sau đó.
