# FC Online 4 — Volta Live (5v5) Redesign Spec

**Date:** 2027-01-02
**Target:** Transform the current `san-phui-ha-noi` 3v3 arcade/futsal prototype into a clean, authentic **FC Online 4 — Volta Live (5v5)** web game.

## 1. Intent & Why

The repository already has a strong FC Online control & gameplay core (arrow-key FO4 controls, 4-bar shot/pass power gauge, curved/driven/trivela/chip shots, 1-2 passing, sprint-cut dribbling, Tele Broadcast camera). However, layers left over from the earlier "Sân phủi Hà Nội 3v3" prototype clash with the target experience:

- **Flashy anime effects:** cel-shading + dark ink outlines (`toon.ts`), radial wedge bursts / 7-layer ribbons / ground charge spikes (`kickFX.ts`), arcade `R` skills with lightning/magnet/dust VFX (`skillFX.ts`, `skillHud.ts`), dramatic PowerShot zoom & screen shake (`pitch.ts`).
- **UI & Settings bloat:** 6 dropdowns, 5 toggles, custom keybinder, F3 telemetry chart, replay/history drawer, `/characters` Blender viewer, `/admin` page, bottom key-hint bar, touch-pad, zoom/fullscreen/reset/bots buttons.
- **Mismatched rules & venue:** 3v3 + GK (4v4 total), 2 × 3 min halves, futsal kick-ins/corners/10m accumulated fouls, and Hanoi street scenery (Phở/Trà đá banners, scooters, plastic stools).

The goal is a **faithful, uncluttered FC Online 4 – Volta Live** experience: crisp realistic visuals, enclosed street cage walls with continuous bounce play, 5v5 squads (4 outfield + 1 AI GK), 4-minute single-period matches + Golden Goal, Teamwork Gauge, and a minimalist broadcast HUD.

## 2. Goals, Non-Goals & Anti-Goals

### Goals
- **Volta Live 5v5 Squad:** 4 outfield players + 1 AI goalkeeper per team (10 actors on pitch, up to 8 human seats per room).
- **Enclosed Volta Cage Physics:** Side walls, end walls (outside the goal mouth), and upper cage mesh physically rebound the ball so play flows non-stop with zero kick-ins, zero corners, and zero offside.
- **Authentic Volta Match Flow:** 1 single 4-minute period (`04:00` countdown) → if tied at `00:00`, immediate **Golden Goal (Bàn thắng vàng)** sudden death → Result summary. Both Solo (vs AI) and Online/LAN rooms use this same match flow.
- **Volta Teamwork Gauge:** Replace the 3 anime `R` skills and anime `PowerShot` with a shared team **Teamwork Gauge (0–100%)** filled by passes, 1-2s, wall-passes, tackles, and skill moves; activating at 100% grants a 15-second subtle team boost (pace/agility/shooting/stamina recovery) with zero cartoon VFX.
- **Realistic Visuals & Cage Arena:** Replace cel-shading/ink outlines with PBR `MeshStandardMaterial` under floodlit evening lighting; replace Hanoi street props (`hanoi.glb` banners/scooters/stools/trees) with a procedural Volta street cage (dark kickboards, tinted glass/mesh walls, steel posts, floodlights, clean synthetic turf).
- **Minimalist FC Online 4 UI:**
  - **Lobby:** Only Player Name, **Đá Volta Live (Với AI)**, **Tạo phòng 5v5**, **Vào phòng**. Room lobby shows 4v4 squad slots (P1–P4 colors, `ST/LW/RW/DF`), copyable 4-digit room code, **Sẵn sàng**, **Bắt đầu**, **Rời phòng**.
  - **In-Match HUD:** Top-left broadcast scoreboard, bottom-center translucent radar/minimap, bottom-corner active player card (name, role, stamina bar, 4-segment power bar, compact Teamwork bar), and clean overhead cursor triangle.
  - **Pause Menu (`Esc`):** Only 4 controls: **Tiếp tục**, **Điều khiển (FO4 / WASD)**, **Âm thanh (Bật / Tắt)**, **Chơi lại / Rời trận**.

### Non-Goals
- No card packs, player transfer market, OVR progression, or cosmetic store.
- No mobile touch-pad controls (PC keyboard-first like FC Online 4).
- No replay recorder/archive UI, F3 telemetry overlay, Blender admin web page, or custom key-remapping UI.
- No new Blender `.glb` prop pipeline — the Volta cage is generated procedurally in Three.js from `shared/physics.ts` constants so visuals and wall physics can never drift.

### Anti-Goals
- **No anime/arcade clutter:** Zero cel-shading, zero outlines, zero fire/lightning trails, zero radial impact bursts, zero screen shake, zero `"GREEN!"`/`"QUÁ LỰC"` arcade popups.
- **No settings creep:** Never re-add quality/camera/bar-position/GK-difficulty/assist/timed-finishing toggles.

## 3. Global Constraints

- **Runtime & Stack:** TypeScript strict (`tsc --noEmit`), Vite 8, Three.js, Node 22+/24+/26+, `ws`, `zod`, `idb`, Vitest, Playwright, Cloudflare Workers/Durable Objects (`cloudflare/worker.ts`).
- **Fixed 60 Hz Simulation (`HZ = 60`):** Shared deterministic physics in `shared/` used by both local solo match and authoritative server (`server/match.ts`).
- **Zero New Dependencies:** Use existing packages only.
- **Existing Character Models Reused:** Keep existing `assets/characters/{goalkeeper,defender,striker}.glb` skeletons and animations; only swap their runtime material from cel-shader to `MeshStandardMaterial` with team/GK colors.
- **Single Source of Truth for Squad Size:** Export `TEAM_OUTFIELD = 4`, `CAPACITY = 8`, `KEEPER_SLOTS = [8, 9]`, and `keeperIndex(team)` from `shared/` — never hardcode `3`, `6`, or `7` for player indices.
- **Language:** Clean Vietnamese UI copy matching FC Online 4 Vietnam terminology (`Volta Live`, `Đá với AI`, `Tạo phòng`, `Vào phòng`, `Bàn thắng vàng`, `Đồng đội / Teamwork`, `Tạm dừng`).

## 4. Approaches Considered

| Approach | Summary | Tradeoffs | Decision |
| --- | --- | --- | --- |
| **A. Incremental Volta Redesign (Procedural Cage + 5v5 Core + Minimalist UI)** | Reuse the proven 60 Hz engine, FC Online controls, 4-bar gauge, character GLBs, and WS/Cloudflare sync; upgrade squad to 5v5, add wall physics + Teamwork + 4-min/Golden Goal, delete anime FX/bloat files, and build procedural Volta cage in Three.js. | Fast, zero Blender prop rebuilds, walls always match physics exact to the millimetre, clean deletion of ~10 obsolete files. | **Selected** |
| B. Blender-authored Volta Stadium GLB | Model a full Volta rooftop stadium in `tools/blender/build_props.py` and keep `hanoi.glb` pipeline. | Heavy maintenance, requires Blender installed on host for every pitch dimension tweak, slower client startup. | Rejected |
| C. Keep 3v3+GK (4v4) and only reskin HUD | Avoid changing `CAPACITY = 6` and AI formations; only strip FX and restyle UI. | Doesn't match FC Online 4 Volta Live's authentic 5v5 format or wall-bounce flow. | Rejected |

## 5. Key Gameplay & Visual Specifications

### 5.1 Pitch & Wall Physics (`shared/physics.ts`)
- Pitch dimensions: `length: 48`, `width: 26`, `goalWidth: 5.4`, `goalHeight: 2.25`, `post: 0.09`, `depth: 1.6`, `wallHeight: 2.4`, `wallBounce: 0.72`, `meshBounce: 0.38`, `wallSpinDamp: 0.45`.
- Penalty area radius: `AREA_RADIUS = 7.2`.
- Kickoff circle radius: `KICKOFF.circleRadius = 3.8`.
- **Wall Reflection Rules:**
  - Side walls (`z = ±SIDE`): reflect `vz` by `-wallBounce` if `(ball.y ?? 0) < wallHeight`, else `-meshBounce` (upper cage net). Clamp `z` to `±(SIDE - BALL)`.
  - End walls (`x = ±END`): if ball is inside goal mouth (`|z| + BALL <= MOUTH - post` and `(ball.y ?? 0) + 2*BALL <= goalHeight - post`), trigger `goal(ball)`. Otherwise reflect `vx` by `-wallBounce` (or `-meshBounce` above `wallHeight`) and clamp `x` to `±(END - BALL)`.
  - Keep post & crossbar cylindrical reflection before end-wall reflection so shots off the woodwork still ricochet realistically.

### 5.2 Squad & Formation (`shared/training.ts`, `shared/protocol.ts`)
- **10 players total:**
  - Team 0 (Home, attacks `+X`): slots `0` (`DF`, defender model), `1` (`LW`, striker model), `2` (`RW`, striker model), `3` (`ST`, striker model).
  - Team 1 (Away, attacks `-X`): slots `4` (`DF`), `5` (`LW`), `6` (`RW`), `7` (`ST`).
  - AI Goalkeepers: slot `8` (Team 0 GK), slot `9` (Team 1 GK).
- **Volta Player Cursor Colors (per team slot `slot % 4`):**
  - `0 (DF)`: `#30d158` (Green)
  - `1 (LW)`: `#0a84ff` (Blue)
  - `2 (RW)`: `#ffd60a` (Yellow)
  - `3 (ST)`: `#ff3b30` (Red)
- **Multiplayer Assignment Order (`SLOT_ORDER`):** `[3, 7, 1, 5, 2, 6, 0, 4]` (Strikers → Left Wings → Right Wings → Defenders).

### 5.3 Match Clock & Rules (`shared/rules.ts`, `shared/futsal.ts`)
- `COUNTDOWN = 3 * HZ` (3s)
- `MATCH_DURATION = 240 * HZ` (4:00 single period)
- `RESULTS = 10 * HZ` (10s)
- `Phase = 'countdown' | 'live' | 'goldenGoal' | 'result'`
- When `'live'` hits `remaining === 0`:
  - If `score[0] !== score[1]` → immediately transition to `'result'`.
  - If `score[0] === score[1]` → transition to `'goldenGoal'` (`remaining = 0` or elapsed counter; next goal immediately ends match after 2s celebration and enters `'result'`).
- Fouls: reckless slide hitting opponent before ball awards `penalty` (if inside penalty area) or `direct` free kick (no accumulated 10m kicks, no kick-ins, no corners).
- Keeper hold: auto-distributes smoothly after `2.5s` if player doesn't throw/punt manually (never awards an indirect foul).

### 5.4 Teamwork Gauge (`shared/teamwork.ts`)
- State on `Practice`: `teamwork: [number, number]` (`0..100`), `teamworkActive: [number, number]` (ticks remaining, `0..900`), `wallBounceTick: number`, `lastPasser: number`, `wallTouched: boolean`.
- Gain triggers (ignored while `teamworkActive[team] > 0`):
  - Completed pass to teammate: `+8` (`+12` for `oneTwo`, `+10` if ball bounced off a wall between passer and receiver).
  - Clean tackle/steal: `+10`.
  - Successful feint (`action === 'feint'`) within `3.5m` of an opponent: `+8`.
  - Goal conceded: `+15` to conceding team.
- Activation: `cmd.action === 'teamwork'` (`R` in FO4, `Y` in WASD) when `teamwork[team] >= 100` and `teamworkActive[team] === 0` → sets `teamwork[team] = 0`, `teamworkActive[team] = 15 * HZ`.
- Active boost effects:
  - Movement & dribble target speed: `× 1.10`, turn rate: `× 1.12`.
  - Shot power: `× 1.08`, shot deviation: `× 0.75`.
  - Stamina recovery: `× 1.40`.

### 5.5 Controls (`client/src/controls.ts`)
- Fixed 2 presets only: **FO4 Classic** (Arrows + `E/D/S/W/A/Q/Z/C/Shift/Space/R`) and **WASD** (`WASD` + `Shift/Space/X/F/R/Q/Z/E/V/T/G/C/Y`).
- Removed actions: `power` (`F`/`P`), `juggle` (`L`), `reset` (`B`), `skill` (replaced by `teamwork` on `R`/`Y`).
- In Solo vs AI mode, pressing `S` (or `C` in WASD) off-ball switches control to the Team 0 outfield player closest to the ball (excluding current player and GK `8`).

### 5.6 Visuals, Lighting & Minimalist HUD
- **Players (`client/src/playerMaterial.ts`):** `MeshStandardMaterial` (`roughness: 0.75, metalness: 0.04`), Home kit (`#d62828` crimson jersey, `#141821` shorts), Away kit (`#1d6fe8` royal blue jersey, `#f1f5f9` shorts), GK kits (distinct emerald `#16a34a` / amber `#d97706`). No ink outlines, no toon shader.
- **Cage Arena (`client/src/arena.ts`):** Procedural `Group` built from `pitch`: dark matte kickboards (`0.95m`), semi-transparent tinted glass upper panels (`1.45m`, near-side `z = +SIDE` panel opacity `0.06` for unobstructed broadcast camera), dark steel frame uprights, cylindrical white goals + animated `netMotion` mesh, concrete urban apron, 4 floodlight poles.
- **Camera (`client/src/camera.ts`):** Single locked Volta Broadcast camera (`distance: 25, pitch: 38, fov: 28, zFollow: 0.50`). No zoom, no shake, no close-up toggle.
- **HUD (`client/src/matchView.ts`, `client/src/training.css`):**
  - Top-left: Broadcast Scoreboard (`HOME` | score | `04:00` or `GOLDEN GOAL` | score | `AWAY`).
  - Bottom-center: Translucent Volta Radar on `#markers` canvas (`168×90` max).
  - Bottom-left/right: Active player plate (Role tag, Player name, Stamina bar, 4-segment Power bar, Teamwork gauge).
  - `Esc` Modal: Tiếp tục, Điều khiển (FO4 / WASD), Âm thanh (Bật / Tắt), Chơi lại / Rời trận.
