# Sân thử animation rê bóng, tăng tốc và gạt bóng 3D (`/training?lab=dribble`)

Tài liệu nghiệm thu bản thử nghiệm độc lập cho 6 Action in-place (`Idle`, `Dribble`, `SprintStart`, `SprintDribble`, `CutLeft`, `CutRight`) trên mẫu `striker` ở bước mô phỏng cố định 60 Hz (`DT = 1/60 s`).

## 1. Cách mở và công cụ chẩn đoán

```powershell
npm run build:dribble
npm run dev -- --skip-blender
```

Mở `http://localhost:3000/training?lab=dribble` (chỉ hoạt động ở chế độ phát triển `DEV`, không đóng gói vào `dist/cloudflare`).

| Phím / Nút | Tác dụng |
| --- | --- |
| Mũi tên / `WASD` | Di chuyển, đổi hướng |
| `C` (FO4) / `E` (WASD) | Rê sát chân (`1,95 m/s`) |
| `E` (FO4) / `Shift` (WASD) | Tăng tốc (`SprintStart` → `SprintDribble` `6,00 m/s`) |
| `Shift` + hướng (FO4) / `V` + hướng (WASD) | Gạt bóng 90° (`CutLeft` / `CutRight`) |
| `B` | Đặt lại bóng, trạng thái, bộ đệm trace |
| `F3` | Bật/tắt lớp chẩn đoán 2D (giày, chân trụ, đường dự đoán, bóng thật) và bảng điều khiển |
| `Góc ngang` / `Từ trên` | Đổi góc máy ngang và góc nhìn từ trên xuống |
| `1×` / `0,25×` | Làm chậm đồng hồ hiển thị, giữ nguyên `DT = 1/60 s` của vật lý |
| `Tạm dừng` / `+1 tick` | Dừng và bước từng tick vật lý, lưu tối đa 600 tick trong bộ đệm vòng |

## 2. Kết quả đo nghiệm thu trên rig GLB thật (`assets/cache/dribble/player.glb`)

| Chế độ | Tốc độ (m/s) | Trượt chân trụ tối đa (mm) | Sai số tiếp xúc tối đa (mm) | Nhịp chạm thực (s) | Khoảng dẫn tối đa (m) | Mất bóng (thẳng không cản) |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| Rê sát (`close`) | 1,95 | 0,0 (≤ 25) | 21,0 (≤ 25) | 0,394 | 0,686 | 0 / 10 chạm |
| Rê thường (`normal`) | 2,50 | 0,0 (≤ 25) | 20,1 (≤ 25) | 0,308 | 0,700 | 0 / 13 chạm |
| Tăng tốc (`SprintStart` → `SprintDribble`) | 6,00 | 3,3 (≤ 25) | ≤ 25,0 | 0,500 | 1,059 (dải 0,8–1,8) | 0 / 5 chạm |
| Gạt trái (`CutLeft`, trụ `L`, chạm `R.inside`) | 1,95 → 2,50 | 0,0 (≤ 25) | ≤ 25,0 | 1 cú đẩy / nhịp | Thoát 90° trái (`-Z` từ `+X`, `+Z` từ `-X`) | 0 (duy trì `Controlled` sang `Dribble`) |
| Gạt phải (`CutRight`, trụ `R`, chạm `L.inside`) | 1,95 → 2,50 | 0,0 (≤ 25) | ≤ 25,0 | 1 cú đẩy / nhịp | Thoát 90° phải (`+Z` từ `+X`, `-Z` từ `-X`) | 0 (duy trì `Controlled` sang `Dribble`) |

## 3. Kiểm thử chéo và tính bất biến theo tần số

- **Đồng hồ 30 / 60 / 120 Hz & khung dài 100 ms** ([dribbleRegression.integration.test.ts](../tests/dribbleRegression.integration.test.ts)): chuỗi 440 tick cho ra `TraceRow[]` trùng khớp tuyệt đối giữa 30 Hz, 60 Hz, 120 Hz và khung dài 100 ms.
- **10 vòng `Dribble` ở `1×` (440 tick) và `1,25×` (352 tick)**: phát đúng `20/20` mốc, mọi cú đẩy đều có `planId` duy nhất và thỏa mãn `impulses <= markers`.
- **Chuyển clip sát mốc (`-1`, `0`, `+1` tick) và độ dài trộn `80 / 140 / 250 ms`**: không tạo lực kép, không nhân đôi `planId`.
- **Hủy và mất bóng thật**:
  - Hủy `SprintStart` trước khung 4 (`L` trụ) và hủy `CutLeft`/`CutRight` trước khung 8 (`L`/`R` trụ) khi đổi hướng/nhả phím.
  - Khóa hướng thoát từ khung 8 đến hết phục hồi khung 36 ở `CutLeft`/`CutRight`; khi bóng bị đẩy xa 2 m ở khung 15 hoặc bị vật cản chắn, số xung lực bằng `0`, chuyển `Free` và không kéo chân vượt quá ngân sách IK `0,08 m`.
  - Nhấn `B` hoặc mất focus (`blur`) xóa toàn bộ lệnh đang đệm và đưa clip về pha `0`.

## 4. Đường dẫn kiểm thử & đối chiếu

- Tài nguyên dựng từ Blender: `assets/cache/dribble/player.glb`, `assets/cache/dribble/motion.json` (tách biệt với `dist/cloudflare`).
- Bộ kiểm thử tự động:
  - Đơn vị: `tests/dribbleMotion.test.ts`, `tests/dribbleEvents.test.ts`, `tests/dribbleMovement.test.ts`, `tests/dribblePrediction.test.ts`, `tests/dribbleContact.test.ts`
  - Tích hợp trên GLB thật: `tests/dribbleAssets.integration.test.ts`, `tests/dribbleFeet.integration.test.ts`, `tests/dribbleContact.integration.test.ts`, `tests/dribbleSimulation.integration.test.ts`, `tests/dribbleSprint.integration.test.ts`, `tests/dribbleCut.integration.test.ts`, `tests/dribbleRegression.integration.test.ts`
  - Trình duyệt (Playwright): `tests/dribbleLab.spec.ts`
