# FC Online 4 (Volta Live) Parity Audit & Upgrade Plan

**Date:** 2027-01-02
**Scope:** Full audit vs FC Online 4 + design & implementation of:
1. Authentic FC Online 4 Settings (`Cài đặt`)
2. Pass Assist AI (`Tự động / Bán tự động / Thủ công`) + Intelligent Teammate & Opponent AI
3. Shot Assist AI (`Tự động / Bán tự động / Thủ công`) + Keeper-aware Corner Targeting & Chip/Finesse/Driven tuning
4. Pro Match Football (high-res smooth satin sphere)
5. FC Online 4 Volta Floodlit Turf & Realistic Net/LED Street Cage Arena
6. Realistic Proportional Athletic Footballers rebuilt via Blender 5.3 (replacing chibi/anime/Hanoi models)

---

## 1. So sánh Giống & Khác với FC Online 4 (Volta Live)

| Hạng mục | Đã giống FC Online 4 | Điểm còn khác (xử lý trong bản này) |
| --- | --- | --- |
| **Thể thức & Luật** | 5v5 (4 cầu thủ + 1 TM AI), sân quây tường bật bóng, 1 hiệp 4 phút + Bàn thắng vàng, không việt vị, thanh Teamwork `R/Y`. | Đã chuẩn FCO Volta Live. |
| **Điều khiển** | Đủ tổ hợp FO4 (`D`, `Z+D`, `Q+D`, `D+D`, `C+D`, `S`, `Q+S`, `Z+S`, `W`, `Q+W`, `Z+W`, `A`, `A+A`, `D→S`, `C`, `E`, `E×2`, `Shift`, `Space`, `Q`). | Thiếu chế độ **Tự động đổi người (Auto-Switch)** khi mất bóng / bóng tự do trong trận solo. |
| **Cài đặt (Settings)** | Tối giản, không còn 11 tùy chọn thừa. | Mới có bật/tắt FO4/WASD & Âm thanh ở `Esc`; chưa có màn **Cài đặt** mở từ cả Sảnh & `Esc` để chọn **Hỗ trợ chuyền (Auto/Semi/Manual)**, **Hỗ trợ sút (Auto/Semi/Manual)**, **Tự động đổi người**, **Thanh lực trên đầu**. |
| **AI Hỗ trợ chuyền & Đồng đội AI** | Có hỗ trợ hình nón 40°/45°, tính thời gian bóng lăn đón người chạy, chọn gần/xa theo 4 vạch lực. | 1) Cầu thủ AI **không bao giờ chuyền hay rê** — cứ chạm bóng là sút bừa lên gôn.<br>2) Đồng đội không bóng chạy theo công thức cứng, chưa tìm khoảng trống mở góc chuyền.<br>3) Chưa có 3 mức `Auto / Semi / Manual` chuẩn FCO và chuyền bật tường khi đường thẳng bị chặn. |
| **AI Hỗ trợ sút** | Có lề cột dọc, có bù độ xoáy `curlLaunchAim` cho `Z+D`, có thanh lực 4 vạch phạt quá lực. | 1) Chưa phân biệt 3 mức `Auto / Semi / Manual`.<br>2) Chưa đọc hướng giữ phím `↑/↓` kết hợp vị trí thủ môn thực để chọn góc xa thông minh (`auto` vs `semi` vs `manual`).<br>3) Giới hạn `shotRange = 21m` quá ngắn cho cú sút xa, chip `Q+D` chưa tự vồng qua thủ môn lao ra. |
| **Hình dáng bóng** | Có xoay lăn và xoay xoáy theo vận tốc góc vật lý. | Đang là đa diện phẳng màu xanh ngọc + cam (`roughness: 0.82`), chưa giống bóng thi đấu trắng satin pro của FC Online 4. |
| **Mặt sân & Khung thành** | Đã có sân cage tường kính và vạch 48×26m. | Mặt cỏ hơi xỉn, lưới khung thành dùng `wireframe` lộ đường chéo tam giác, tường bao trơn thiếu bảng LED tối màu `FC ONLINE · VOLTA LIVE`. |
| **Hình dáng cầu thủ** | Đã bỏ viền đen cel-shading, có đủ 8 clip animation & khớp `Ball.Anchor`. | Vẫn dùng 3 model GLB **chibi đầu to** (`headRatio 0.248`, cao 1.65m), tóc gai anime, áo ba lỗ, khăn rằn, dép tổ ong, nón lá! Cần dựng lại bằng **Blender 5.3** theo tỉ lệ vận động viên thật (`headRatio 0.138–0.142`, `1.78–1.88m`, tóc ngắn thể thao, áo đấu + quần đùi + tất cao + giày đinh bóng đá). |

---

## 2. Thiết kế chi tiết 5 cơ chế nâng cấp

### 2.1 Cơ chế Cài đặt chuẩn FC Online 4 (`client/src/profile.ts`, `client/src/lobby.ts`, `client/src/training.ts`)
- Kiểu `AssistLevel = 'auto' | 'semi' | 'manual'`, `AutoSwitchMode = 'auto' | 'manual'`.
- `Profile` lưu gọn trong IndexedDB:
  - `name: string`
  - `wasd: boolean` (`FO4 Mũi tên` | `WASD`)
  - `audio: boolean` (`Bật` | `Tắt`)
  - `passAssist: AssistLevel` (mặc định `'auto'`)
  - `shotAssist: AssistLevel` (mặc định `'auto'`)
  - `autoSwitch: AutoSwitchMode` (mặc định `'auto'`)
  - `overheadBar: boolean` (mặc định `true`)
- Giao diện Cài đặt thống nhất (mở bằng nút **Cài đặt** nhỏ gọn ở góc phải Sảnh hoặc trong menu `Esc` khi đang thi đấu): dùng nhóm nút chọn phân đoạn (segmented pills) tối giản đúng phong cách FC Online 4, lưu tức thì không cần nút Lưu rườm rà.
- Lưu ý đồng bộ mạng: trong trận multiplayer (LAN/Online), `passAssist`/`shotAssist` của người chơi hoặc mức chuẩn trận đấu được áp dụng qua `ASSIST` nhất quán, không phát sinh gian lận tọa độ.

### 2.2 AI Hỗ trợ chuyền & Đồng đội AI (`shared/assist.ts`, `shared/training.ts`, `shared/tuning.ts`)
- **3 chế độ Hỗ trợ chuyền (`passAssist`):**
  - `'auto'`: Góc quét rộng (`48°` có phím / `52°` tự nhiên), trọng số bám mục tiêu `0.85`, tự dẫn đường trước tốc độ chạy của đồng đội (`lead = true`), tự chọn đồng đội gần/xa chuẩn 4 vạch lực, và khi đường thẳng bị đối thủ chắn gần biên tường, tự thử **đường chuyền bật tường Volta** (`wallBankPass`) bật vào biên `z = ±SIDE` tới đúng vị trí đồng đội!
  - `'semi'`: Góc quét hẹp hơn (`32°`), trọng số bám mục tiêu `0.48`, yêu cầu hướng phím chính xác hơn nhưng vẫn giúp nối nhịp mượt.
  - `'manual'`: Trọng số `0`, bóng đi chuẩn `100%` theo vector hướng phím + lực 4 vạch của người chơi.
- **Cải tiến AI Đồng đội & Đối thủ (`computer()` trong `shared/training.ts`):**
  - Khi AI **có bóng**: thay vì sút bừa, đánh giá 3 lựa chọn chuẩn bóng đá:
    1. **Dứt điểm** nếu trong tầm sút tốt (`distToGoal < 16m` và góc sút thoáng).
    2. **Chuyền cho đồng đội thoáng hơn** (ưu tiên người chơi hoặc đồng đội đứng trên không bị chắn lane; nếu bị áp sát sát `< 2.4m`, chuyền nhanh giải vây).
    3. **Rê bóng tiến lên khoảng trống** hướng về cầu môn đối phương, né nhẹ hậu vệ cản mặt!
  - Khi AI **không bóng (tấn công)**: mở góc chuyền thông minh — cánh (`LW/RW`) kéo giãn biên khi bóng ở trung lộ và cắt vào nách khi bóng ở biên đối diện; `ST` giữ chiều sâu phía trước bóng; `DF` giữ vị trí bọc lót tránh bỏ trống sân nhà.
  - **Tự động đổi người (`autoSwitch === 'auto'`)** trong trận Solo: khi bóng tự do hoặc đối thủ đang giữ bóng và cầu thủ đang chọn ở xa hơn đồng đội gần bóng nhất `> 3.5m`, tự động chuyển sang hậu vệ/cầu thủ gần bóng nhất (có cooldown `0.65s` để tránh nhảy liên tục).

### 2.3 AI Hỗ trợ sút (`shared/assist.ts`, `shared/shots.ts`, `shared/finish.ts`)
- **3 chế độ Hỗ trợ sút (`shotAssist`):**
  - `'auto'`: Hỗ trợ ngắm trong phạm vi tới `26m` (`goalAngle 68°`), đọc trực tiếp vị trí thủ môn đối phương (`keeper.z`) + hướng phím dọc người chơi giữ (`↑` → góc trên `-edge`, `↓` → góc dưới `+edge`, giữ ngang/trung tính → tự động chọn góc xa thủ môn!), kéo hướng sút mạnh (`0.72` solo / `0.45` multiplayer) vào trong khung thành sát góc an toàn (cách cột dọc `13%` chiều rộng khung thành), đồng thời cân độ cao sút cho vừa tầm xà ngang (vẫn phạt bóng vọt xà nếu nạp quá lực >3.3 vạch!).
  - `'semi'`: Trọng số trung bình (`0.38` solo / `0.22` match), góc hiệu chỉnh hẹp hơn (`24°`), giữ quyền điều góc chủ động cho người chơi.
  - `'manual'`: Trọng số `0`, không kéo hướng — bóng bay hoàn toàn theo hướng phím + sai số thanh lực.
- **Sút lốp (`Q+D` Chip) thông minh:** Khi thủ môn đang dâng cao (`|keeper.x - ownEnd| > 2.0m`), tự tối ưu vận tốc & độ bổng để bóng vồng qua tầm với thủ môn rơi vào lưới.
- **Cứa lòng (`Z+D`) & Má ngoài (`C+D`) & Sút sệt (`D+D`):** Tôn trọng `shotAssist` (manual tắt kéo góc; auto/semi nhắm sát góc xa có bù xoáy Magnus `curlLaunchAim`).

### 2.4 Hình dáng Bóng, Mặt sân & Khung thành chuẩn FC Online 4
- **Quả bóng (`client/src/ball.ts`):** Thay đa diện phẳng xanh-cam bằng `SphereGeometry(1, 32, 24)` với texture procedural `1024×512` phong cách **EA SPORTS FC / Pro Match Ball** (nền trắng satin sạch, các mảng lục giác/tam giác tốc độ màu xanh đen `#111827` + viền mảnh volt `#c8ff2e` & đỏ thẫm `#dc2626`, đường ghép panel mượt, `roughness: 0.30`, `metalness: 0.06`).
- **Mặt sân (`scripts/build-turf.ts`):** Nâng cấp độ nét cỏ sân đêm đèn floodlight chuẩn FC Online 4 Volta Live — dải cỏ cắt xen kẽ đậm/nhạt sắc nét (`#1b6e3f` / `#227e49`), viền trắng sáng rõ (`#f8fafc`), chấm giữa sân, vòng tròn trung tâm với biểu tượng hình học Volta mảnh tối giản, 2 vòng cấm địa chuẩn sắc nét, độ chuyển sáng đèn sân tập trung ở giữa sân.
- **Sân cage & Lưới khung thành (`client/src/arena.ts`):**
  - Thay lưới `wireframe: true` bằng **lưới khung thành alpha-mapped mắt lưới thực tế** (`CanvasTexture` 128×128 mắt lưới mảnh trắng mờ, vẫn giữ nguyên `BufferAttribute` vị trí để `netMotion` rung lưới vật lý mượt!).
  - Thêm **biển LED bao sân tối màu** dọc tường sau và tường cuối sân (`FC ONLINE  ·  VOLTA LIVE` nền đen than, chữ trắng/lime tinh tế kiểu truyền hình thực tế), tăng chiều sâu khung thép & đèn cao áp sân đêm.

### 2.5 Hình dáng Cầu thủ chuẩn FC Online 4 (Rebuild bằng Blender 5.3)
- Cập nhật `shared/character.ts`: cho phép `headRatio` từ `0.12` đến `0.27` (hỗ trợ tỉ lệ vận động viên thật).
- Cập nhật `shared/character.spec.json`:
  - `goalkeeper`: `height: 1.88, shoulderWidth: 0.48, legLength: 0.90, headRatio: 0.138`, áo dài/ngắn tay `tee`, quần `shorts`, `conicalHat: false, scarf: false, sandals: false, wristband: false, gloves: true`, số `1`.
  - `defender`: `height: 1.83, shoulderWidth: 0.47, legLength: 0.88, headRatio: 0.140`, áo `tee`, quần `shorts`, `conicalHat: false, scarf: false, sandals: false, wristband: false, gloves: false`, số `4`.
  - `striker`: `height: 1.78, shoulderWidth: 0.44, legLength: 0.85, headRatio: 0.142`, áo `tee`, quần `shorts`, `conicalHat: false, scarf: false, sandals: false, wristband: true, gloves: false`, số `9`.
- Cập nhật `tools/blender/build_characters.py`:
  - Tinh chỉnh hình khối thân hình vận động viên (cơ vai/ngực/đùi/bắp chân thon khỏe, quần đùi thể thao gọn, tất cao cổ, giày đinh bóng đá có mũi thuôn).
  - Loại bỏ khuôn mặt mắt anime khổng lồ và tóc gai dựng (`Quiff`/`Fringe` nhọn), thay bằng **đầu tỉ lệ thật, gương mặt gọn thực tế, và kiểu tóc thể thao ngắn hiện đại** (undercut/short crop sát đầu, sạch đẹp ở mọi góc camera Broadcast).
- Chạy `npm.cmd run build:characters -- --force-rebuild`, `npm.cmd run check:rig`, và kiểm thử lại toàn bộ Vitest + Playwright + ảnh chụp màn hình!
