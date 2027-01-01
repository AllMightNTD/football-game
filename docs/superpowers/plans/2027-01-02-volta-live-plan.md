# FC Online 4 — Volta Live (5v5) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Transform the current 3v3 Hanoi street futsal prototype into a clean, realistic **FC Online 4 — Volta Live (5v5)** web game with enclosed wall-bounce physics, 4-minute + Golden Goal matches, Teamwork Gauge, procedural Volta cage arena, PBR players, and a stripped-down broadcast UI.

**Architecture:** Upgrade the shared 60 Hz simulation (`shared/`) to 5v5 (8 outfield + 2 AI GK), physical wall reflections, single-half + Golden Goal clock, and Teamwork Gauge while removing anime skills and PowerShot. Then replace the cel-shader, anime FX, Hanoi street props, and cluttered settings/lobby/HUD in `client/` and `server/`/`cloudflare/` with a procedural Three.js Volta cage, PBR `MeshStandardMaterial` players, locked Broadcast camera, and minimalist FC Online 4 HUD.

**Tech Stack:** TypeScript 5.9 (strict), Vite 8, Three.js, Node.js, `ws`, `zod`, `idb`, Vitest, Playwright, Cloudflare Workers/Durable Objects.

**Spec:** [2027-01-02-volta-live-design.md](file:///c:/FootBall/docs/superpowers/specs/2027-01-02-volta-live-design.md)

## Global Constraints

- Zero new npm dependencies; use only installed packages.
- Keep `npm run typecheck`, `npm test`, `npm run build`, and `npm run cf:build` passing.
- Single source of truth for squad constants: `TEAM_OUTFIELD = 4`, `CAPACITY = 8`, `KEEPER_SLOTS = [8, 9]`, `keeperIndex(team)` — never hardcode `3`, `6`, or `7` for player indices.
- No anime/arcade FX anywhere: delete `toon.ts`, `kickFX.ts`, `skillFX.ts`, `skillHud.ts`, `shared/skills.ts`; no screen shake, no PowerShot zoom, no cel outlines, no arcade popups.
- Minimalist UI only: Lobby = Name + Đá với AI + Tạo phòng + Vào phòng; Pause (`Esc`) = Tiếp tục + FO4/WASD + Âm thanh + Chơi lại/Rời trận; delete `/characters`, `/admin` web UI, replay/library UI, F3 meter, key editor, touch-pad.
- Procedural Volta cage in `client/src/arena.ts` driven directly by `shared/physics.ts` constants; reuse existing character GLBs (`goalkeeper.glb`, `defender.glb`, `striker.glb`).

## Review Focus

1. **Corner wall trap:** Ball driven into `(±END, ±SIDE)` corner with a player pressing against it must stay within `[-END + BALL, END - BALL] × [-SIDE + BALL, SIDE - BALL]` and rebound cleanly without tunneling or hanging (tested in Task 1).
2. **Goal mouth vs. end wall boundary:** Shot passing inside `|z| < MOUTH - post` & `y + 2*BALL < goalHeight - post` must score; shot outside the mouth or above crossbar must rebound off the end wall/upper mesh with zero corner kicks awarded (tested in Task 1).
3. **Golden Goal transition at `00:00`:** Tied score when regulation expires (including while a 2s goal celebration is active) must enter `'goldenGoal'` and end immediately upon the next goal without looping or skipping `'result'` (tested in Task 2).
4. **8-seat multiplayer & compact wire reconnect:** Slot `7` connecting, sending input, disconnecting, and reconnecting over `phui.compact.v1` must preserve slot state, `teamwork`, and `goldenGoal` phase (tested in Task 4).
5. **Solo AI player-switching & pause safety:** Off-ball `S` switches only among Team 0 outfield slots `0..3` (never GK `8` or Away `4..7`); opening `Esc` pauses solo simulation and clears held input/power bar (tested in Task 3 & Task 7).

---

## File Structure Map

### Delete
- `shared/skills.ts` (replaced by `shared/teamwork.ts`)
- `client/src/toon.ts` (replaced by `client/src/playerMaterial.ts`)
- `client/src/kickFX.ts`
- `client/src/skillFX.ts`
- `client/src/skillHud.ts`
- `client/src/meter.ts`
- `client/src/preferences.ts`
- `client/src/characters.ts`, `client/src/characters.css`, `client/src/viewer.ts`
- `client/src/library.ts`, `client/src/library.css`, `client/src/archive.ts`, `client/src/recording.ts`
- `client/src/admin.ts`
- Obsolete tests: `tests/skills.test.ts`, `tests/recording.test.ts`, `tests/characters.spec.ts`, `tests/replay.spec.ts`, `tests/futsal.test.ts` (replaced with `tests/volta.test.ts` & `tests/teamwork.test.ts`)

### Create
- `shared/teamwork.ts` — Volta Teamwork Gauge rules, gain constants, activation, and active stat multipliers.
- `client/src/playerMaterial.ts` — Clean PBR `MeshStandardMaterial` skin/kit applier with geometry merge per role (zero ink pass).
- `tests/volta.test.ts` — Unit tests for 5v5 squad, enclosed wall bounces, corner trap, goal-vs-wall boundary, 4-min + Golden Goal rules.
- `tests/teamwork.test.ts` — Unit tests for Teamwork Gauge gain triggers, activation, duration, stat boost, and reset.

### Modify
- `shared/physics.ts` — Volta 48×26m pitch constants, `TEAM_OUTFIELD = 4`, `keeperIndex()`, enclosed side/end/upper-mesh wall bounce physics.
- `shared/tuning.ts` — Remove `POWER` & `CURL.trail`; add `TEAMWORK` & Volta `OUTFIELD` 4 roles + `PLAYER_COLORS`; update `KICKOFF.circleRadius = 3.8`.
- `shared/shots.ts`, `shared/finish.ts` — Remove `'power'` shot style & `POWER`; apply Teamwork boost to shot power & accuracy.
- `shared/futsal.ts` — Strip `kickIn`, `corner`, `ten`, accumulated fouls; keep only `direct`, `penalty`, and wall-safe `goalClearance`.
- `shared/rules.ts` — Single 4-minute `'live'` half + `'goldenGoal'` sudden death + `'result'` (10s).
- `shared/keeper.ts` — Use `keeperIndex(team)` (`8`/`9`) and `TEAM_OUTFIELD * 2` instead of hardcoded `6`/`7`; auto-distribute at 2.5s without indirect foul.
- `shared/assist.ts` — Use `keeperIndex(team)` instead of hardcoded `6`/`7`; support 4v4 outfield teammates.
- `shared/training.ts` — 10-player 5v5 formation, Teamwork integration, wall-pass tracking, smart solo `S` switch to closest Team 0 defender, remove anime skills & PowerShot.
- `shared/protocol.ts`, `shared/compact.ts` — `CAPACITY = 8`, 8-slot `SLOT_ORDER`, remove `skill`/`difficulty` messages, pack/unpack `teamwork` & `teamworkActive`.
- `server/rooms.ts`, `server/match.ts`, `server/http.ts`, `cloudflare/worker.ts` — 8-seat rooms, remove `skill`/`difficulty` handlers, remove `/characters` & `/admin` routes, drop `hanoi.glb` requirement.
- `client/src/profile.ts` — Simplify storage to `name`, `audio`, `wasd` only (drop `matches`, `replays`, `skill`, `Preferences`).
- `client/src/controls.ts` — Remove `power`, `juggle`, `reset`, `skill`; add `teamwork` (`R`/`Y`); fixed FO4/WASD presets without custom layout editor.
- `client/src/hud.ts` — Remove arcade `skillSound`/`barTickSound`/`barSweetSound`; add subtle realistic `wallSound` and `whistleSound`.
- `client/src/camera.ts` — Single locked Volta Broadcast camera; remove `close`, `wide`, `zoom`, `powerZoom`, `shake`, `traceBall`.
- `client/src/arena.ts`, `scripts/build-turf.ts` — Procedural Volta Live street cage (kickboards, tinted glass walls, steel posts, white goals, floodlights) + clean Volta turf texture.
- `client/src/pitch.ts` — Remove `toon`, `kickFX`, `skillFX`, outlines, shake, zoom, neon glows; render PBR players, Volta cage, overhead P1–P4 cursor, subtle ground ring, and bottom-center FC Online Radar.
- `client/src/sync.ts`, `client/src/interpolate.ts` — Sync `teamwork`, `teamworkActive`, `wallBounceTick`, and 8 outfield + 2 GK players.
- `client/src/periods.ts` — Support `'live'` / `'goldenGoal'` / `'result'` broadcast banners for both Solo and Multiplayer.
- `client/src/training.ts`, `client/src/training.css` — Minimalist FC Online 4 Volta match screen (top-left scoreboard, bottom-center radar, bottom player/stamina/4-bar/teamwork card, 4-item `Esc` menu, solo match clock).
- `client/src/lobby.ts`, `client/src/style.css`, `client/src/main.ts` — Dark FC Online 4 Volta lobby (Name, Đá với AI, Tạo phòng 5v5, Vào phòng, clean 8-slot waiting room); drop `/characters` & `/admin` entry points.

---

### Task 1: Volta Pitch Dimensions, 5v5 Constants & Enclosed Wall Bounce Physics

**Files:**
- Modify: `shared/physics.ts`
- Modify: `shared/tuning.ts`
- Create: `tests/volta.test.ts`

**Interfaces:**
- Produces in `shared/physics.ts`:
  - `export const TEAM_OUTFIELD = 4`
  - `export const OUTFIELD_COUNT = TEAM_OUTFIELD * 2` (`8`)
  - `export const keeperIndex = (team: Team) => OUTFIELD_COUNT + team` (`8` or `9`)
  - `export const pitch = { length: 48, width: 26, goalWidth: 5.4, goalHeight: 2.25, post: .09, depth: 1.6, wallHeight: 2.4, wallBounce: .72, meshBounce: .38, wallSpinDamp: .45 }`
  - `export const AREA_RADIUS = 7.2`
  - `export function stepBall(ball: Football, players?: readonly (Body & {windup?:number})[], intervene?: () => boolean, touch?: (i: number) => void, ignore?: number, onWall?: () => void): Team | undefined`
- Produces in `shared/tuning.ts`:
  - `export const OUTFIELD = ['Hậu vệ', 'Cánh trái', 'Cánh phải', 'Tiền đạo'] as const`
  - `export const ROLE_TAGS = ['DF', 'LW', 'RW', 'ST'] as const`
  - `export const PLAYER_COLORS = ['#30d158', '#0a84ff', '#ffd60a', '#ff3b30'] as const`
  - `export const TEAMWORK = { max: 100, durationSec: 15, passGain: 8, oneTwoGain: 12, wallPassGain: 10, tackleGain: 10, feintGain: 8, concedeGain: 15, speedMult: 1.10, turnMult: 1.12, shotPowerMult: 1.08, shotDevMult: .75, staminaRecoverMult: 1.40 } as const`
  - Removes `POWER` and `CURL.trail`.

- [ ] **Step 1: Write failing wall-bounce, corner-trap, and goal-vs-wall unit tests in `tests/volta.test.ts`**

```ts
import { describe, expect, it } from 'vitest'
import { BALL, END, MOUTH, SIDE, pitch, stepBall, TEAM_OUTFIELD, keeperIndex } from '../shared/physics.ts'

describe('Volta enclosed cage physics', () => {
  it('exposes 5v5 constants', () => {
    expect(TEAM_OUTFIELD).toBe(4)
    expect(keeperIndex(0)).toBe(8)
    expect(keeperIndex(1)).toBe(9)
    expect(pitch.length).toBe(48)
    expect(pitch.width).toBe(26)
  })

  it('rebounds ball off side walls and triggers onWall callback', () => {
    const ball = { x: 0, z: SIDE - BALL - 0.1, vx: 6, vz: 10, y: 0, vy: 0, spin: 8 }
    let bounced = 0
    const scored = stepBall(ball, [], undefined, undefined, -1, () => { bounced++ })
    expect(scored).toBeUndefined()
    expect(bounced).toBeGreaterThan(0)
    expect(ball.vz).toBeLessThan(0)
    expect(Math.abs(ball.z)).toBeLessThanOrEqual(SIDE - BALL + 1e-6)
  })

  it('rebounds off end wall outside goal mouth instead of going out, while scoring inside mouth', () => {
    const wide = { x: END - BALL - 0.05, z: MOUTH + 2.5, vx: 15, vz: 0, y: 0.2, vy: 0 }
    let bounced = 0
    expect(stepBall(wide, [], undefined, undefined, -1, () => { bounced++ })).toBeUndefined()
    expect(bounced).toBeGreaterThan(0)
    expect(wide.vx).toBeLessThan(0)
    expect(wide.x).toBeLessThanOrEqual(END - BALL + 1e-6)

    const onTarget = { x: END - 0.05, z: 0, vx: 18, vz: 0, y: 0.4, vy: 0 }
    let scored: number | undefined
    for (let i = 0; i < 6 && scored === undefined; i++) scored = stepBall(onTarget)
    expect(scored).toBe(0)
  })

  it('prevents corner traps when ball is wedged against (+END, +SIDE) by a player', () => {
    const ball = { x: END - BALL - 0.02, z: SIDE - BALL - 0.02, vx: 12, vz: 12, y: 0, vy: 0 }
    const presser = [{ x: END - 0.7, z: SIDE - 0.7, vx: 5, vz: 5 }]
    for (let i = 0; i < 20; i++) stepBall(ball, presser)
    expect(Number.isFinite(ball.x) && Number.isFinite(ball.z)).toBe(true)
    expect(Math.abs(ball.x)).toBeLessThanOrEqual(END - BALL + 1e-5)
    expect(Math.abs(ball.z)).toBeLessThanOrEqual(SIDE - BALL + 1e-5)
  })
})
```

- [ ] **Step 2: Run test to verify it fails**

Run: `npx vitest run tests/volta.test.ts`
Expected: FAIL (`TEAM_OUTFIELD` not exported; ball exits bounds instead of rebounding).

- [ ] **Step 3: Implement Volta pitch constants & wall bounce physics in `shared/physics.ts` and Volta tuning in `shared/tuning.ts`**

In `shared/physics.ts`:
- Update `pitch`, `AREA_RADIUS`, export `TEAM_OUTFIELD`, `OUTFIELD_COUNT`, `keeperIndex`.
- Remove `POWER.multiplier` cap in `limit()` (cap at `MAX_KICK_SPEED * 1.12` for Teamwork-boosted strikes).
- In `stepBall(...)`: replace `if (Math.abs(ball.z) >= SIDE + BALL) return` and out-of-bounds `END` exit with:
  1. Check goal first when `Math.abs(ball.x) >= END + BALL && goal(ball) !== undefined`.
  2. Reflect off posts & crossbar when near mouth.
  3. If `Math.abs(ball.z) + BALL > SIDE`: clamp `z` to `sign * (SIDE - BALL)`, reflect `vz` by `-(y < pitch.wallHeight ? pitch.wallBounce : pitch.meshBounce)`, damp spin by `pitch.wallSpinDamp`, call `onWall?.()`.
  4. If `Math.abs(ball.x) + BALL > END` and NOT inside goal mouth (`Math.abs(ball.z) + BALL > MOUTH - pitch.post || (ball.y ?? 0) + 2*BALL > pitch.goalHeight - pitch.post`): clamp `x` to `sign * (END - BALL)`, reflect `vx` by `-(y < pitch.wallHeight ? pitch.wallBounce : pitch.meshBounce)`, damp spin by `pitch.wallSpinDamp`, call `onWall?.()`.
In `shared/tuning.ts`:
- Add `TEAMWORK`, `ROLE_TAGS`, `PLAYER_COLORS`, update `OUTFIELD` to 4 roles, update `KICKOFF.circleRadius = 3.8`, remove `POWER` & `POWER_BAR.profiles.power` & `CURL.trail`.

- [ ] **Step 4: Run test to verify it passes**

Run: `npx vitest run tests/volta.test.ts`
Expected: PASS (4 tests).

- [ ] **Step 5: Commit**

```bash
git add shared/physics.ts shared/tuning.ts tests/volta.test.ts
git commit -m "feat(volta): add 5v5 constants and enclosed cage wall bounce physics"
```

---

### Task 2: Single-Period 4-Minute Clock, Golden Goal & Simplified Volta Set Pieces

**Files:**
- Modify: `shared/rules.ts`
- Modify: `shared/futsal.ts`
- Modify: `tests/volta.test.ts`
- Delete: `tests/futsal.test.ts`

**Interfaces:**
- Produces in `shared/rules.ts`:
  - `export const MATCH_DURATION = 240 * HZ`
  - `export const COUNTDOWN = 3 * HZ`
  - `export const RESULTS = 10 * HZ`
  - `export type Phase = 'countdown' | 'live' | 'goldenGoal' | 'result'`
  - `export interface MatchClock { phase: Phase; remaining: number; overtimeTicks: number; kickoff: Team }`
  - `export const liveHalf = (clock: MatchClock) => clock.phase === 'live' || clock.phase === 'goldenGoal'`
  - `export function matchClock(): MatchClock`
  - `export function stepMatch(clock: MatchClock, state: Practice, commands: readonly (Controls | undefined)[]): void`
- Produces in `shared/futsal.ts`:
  - `export const calls = { direct: 'Đá phạt', penalty: 'Phạt đền' }`
  - Removes `kickIn`, `corner`, `ten`, accumulated fouls; `boundary()` is a no-op safety clamp only (walls handle all rebounds).

- [ ] **Step 1: Add failing Golden Goal & single-half rules tests to `tests/volta.test.ts`**

Add tests asserting:
1. `matchClock()` starts at `'countdown'` (3s) → transitions to `'live'` (`240 * HZ`).
2. When `'live'` finishes with `score = [2, 1]`, transitions directly to `'result'` (no `'interval'` or `'second'`).
3. When `'live'` finishes with `score = [2, 2]` (including when `state.pause > 0` during celebration at `remaining = 1`), transitions to `'goldenGoal'` and restarts kickoff; scoring 1 goal during `'goldenGoal'` transitions to `'result'` once the 2s goal celebration ends (or immediately locks winner).
4. `foul()` inside penalty area awards `'penalty'`, outside awards `'direct'` (never `'ten'`).

- [ ] **Step 2: Run test to verify it fails**

Run: `npx vitest run tests/volta.test.ts`
Expected: FAIL (`MATCH_DURATION` missing; `'first'`/`'interval'`/`'second'` phases still active).

- [ ] **Step 3: Implement single-half + Golden Goal in `shared/rules.ts` and simplify `shared/futsal.ts`**

In `shared/rules.ts`:
- Replace `HALF` / `INTERVAL` with `MATCH_DURATION = 240 * HZ`, `RESULTS = 10 * HZ`.
- In `stepMatch`:
  - `'countdown'` → `'live'` (`remaining = MATCH_DURATION`).
  - `'live'`: when `--remaining === 0`: if `score[0] !== score[1]` enter `'result'`; else enter `'goldenGoal'` (`remaining = 1`, `overtimeTicks = 0`, if `!state.pause` `restart(state, clock.kickoff)`).
  - `'goldenGoal'`: increment `overtimeTicks` while `!state.pause`. If a goal was scored (`state.scorer !== undefined`) and `state.pause` reaches 0 (or after celebration), immediately enter `'result'` (`remaining = RESULTS`).
  - `'result'`: decrement `remaining` down to 0, freeze players (`celebrate` for winner).
In `shared/futsal.ts`:
- Strip `kickIn`, `corner`, `ten`, and `s.fouls` accumulation. Keep `award` for `'direct' | 'penalty'`, `goalClearance` using `keeperIndex(team)`, and `foul(s, offender, point)`. Remove kick-in/corner branches in `boundary()`.

- [ ] **Step 4: Run test to verify it passes**

Run: `npx vitest run tests/volta.test.ts tests/rules.test.ts`
Expected: PASS (update `tests/rules.test.ts` expectations to match 4-min + Golden Goal).

- [ ] **Step 5: Commit**

```bash
git rm tests/futsal.test.ts
git add shared/rules.ts shared/futsal.ts tests/volta.test.ts tests/rules.test.ts
git commit -m "feat(volta): switch match clock to 4-min single period with Golden Goal"
```

---

### Task 3: 5v5 Squad Simulation, Teamwork Gauge & Remove Anime Skills / PowerShot

**Files:**
- Create: `shared/teamwork.ts`
- Delete: `shared/skills.ts`
- Delete: `tests/skills.test.ts`
- Modify: `shared/shots.ts`
- Modify: `shared/finish.ts`
- Modify: `shared/keeper.ts`
- Modify: `shared/assist.ts`
- Modify: `shared/training.ts`
- Create: `tests/teamwork.test.ts`

**Interfaces:**
- Produces in `shared/teamwork.ts`:
  - `export function addTeamwork(s: Practice, team: Team, amount: number): void`
  - `export function activateTeamwork(s: Practice, team: Team): boolean`
  - `export function teamworkBoost(s: Practice, team: Team): boolean`
  - `export function stepTeamwork(s: Practice): void`
- Consumes & updates in `shared/training.ts`:
  - `Practice` gains `teamwork: [number, number]`, `teamworkActive: [number, number]`, `wallBounceTick: number`, `wallTouched: boolean`, `lastPasser: number`; removes `fouls`.
  - `Player` removes `skill`, `active`, `rest`, `reload`.
  - `techniques` removes `'power'` and `'skill'`, adds `'teamwork'`.
  - `practice(role, bots)` builds 10 players (Team 0: `0..3`, Team 1: `4..7`, Keepers: `8..9`), default `selected = 3` (Team 0 Striker).
  - Solo off-ball `input.change` switches to closest Team 0 outfield slot in `0..3` (never GK `8` or Away `4..7`).

- [ ] **Step 1: Write failing Teamwork & 5v5 tests in `tests/teamwork.test.ts`**

Test:
1. `practice('striker', true)` creates 10 players: 4 Team 0 outfield (`0..3`), 4 Team 1 outfield (`4..7`), 2 AI GKs (`8, 9`).
2. Completed pass adds `+8` Teamwork (`+12` for `oneTwo`, `+10` when wall-bounced), capped at `100`.
3. `activateTeamwork` fails below `100`, succeeds at `100` (resets gauge to `0`, sets `teamworkActive[team] = 15 * HZ`).
4. While `teamworkActive[team] > 0`, player sprint speed is `× 1.10`, shot power increases, and gauge does not refill until active timer hits `0`.
5. Solo `input.change` switches strictly within slots `0..3` and picks the closest defender to the ball.

- [ ] **Step 2: Run test to verify it fails**

Run: `npx vitest run tests/teamwork.test.ts`
Expected: FAIL (`shared/teamwork.ts` does not exist; `practice()` still returns 8 players).

- [ ] **Step 3: Implement `shared/teamwork.ts` and refactor `shared/training.ts`, `keeper.ts`, `assist.ts`, `shots.ts`, `finish.ts`**

- Create `shared/teamwork.ts` with the exact functions above using `TEAMWORK` from `shared/tuning.ts`.
- In `shared/keeper.ts`: replace every `6+team`, `6`, `7`, and `slice(0,6)` with `keeperIndex(team)` and `slice(0, OUTFIELD_COUNT)`. Remove the 4-second indirect foul on hold; auto-distribute smoothly at `2.5 * HZ`. Remove `dribbleMagnet` cleanup loop.
- In `shared/assist.ts`: replace `s.players[p.team ? 6 : 7]` with `s.players[keeperIndex(p.team ? 0 : 1)]` (opposing keeper).
- In `shared/shots.ts` & `shared/finish.ts`: remove `'power'` style, `POWER`, `p.reload`, `dribbleMagnet`. Apply `TEAMWORK.shotPowerMult` and `TEAMWORK.shotDevMult` in `powerBarEval` when `teamworkBoost(s, p.team)` is active.
- In `shared/training.ts`:
  - Define 10-player Volta 5v5 diamond/box formation (`DF`, `LW`, `RW`, `ST` × 2 + 2 GKs) scaled to 48×26m.
  - Replace all `0..5` / `3` / `6` / `7` assumptions with `TEAM_OUTFIELD` & `OUTFIELD_COUNT` (chasers per team over `team*4 .. team*4+3`, `callPress` over teammates, `field = s.players.slice(0, OUTFIELD_COUNT)`).
  - Pass `onWall` callback to `stepBall` to set `s.wallBounceTick = s.ticks` and `s.wallTouched = true`.
  - Award Teamwork on pass completion (when receiver touches ball after `lastPasser` on same team, checking `wallTouched` and `oneTwo`), clean tackle, feint near opponent, and goal conceded.
  - Trigger `activateTeamwork(s, field[i]!.team)` when `cmd.action === 'teamwork'`.
  - Allow solo off-ball `input.change` even when `s.bots === true` (so solo Volta vs AI lets you press `S` to switch defenders like FC Online 4!).

- [ ] **Step 4: Run tests to verify they pass**

Run: `npx vitest run tests/teamwork.test.ts tests/volta.test.ts tests/fco.test.ts tests/shots.test.ts tests/assist.test.ts tests/curl.test.ts tests/physics.test.ts`
Expected: PASS (update `tests/fco.test.ts` & `tests/shots.test.ts` to drop the removed `PowerShot` assertion while keeping Driven/Curl/Trivela/Chip/1-2/Cross/Dribble assertions intact).

- [ ] **Step 5: Commit**

```bash
git rm shared/skills.ts tests/skills.test.ts
git add shared/teamwork.ts shared/training.ts shared/keeper.ts shared/assist.ts shared/shots.ts shared/finish.ts tests/
git commit -m "feat(volta): implement 5v5 squad, Teamwork Gauge, and remove anime skills/PowerShot"
```

---

### Task 4: 8-Seat Multiplayer Protocol, Server Rooms, Cloudflare Worker & Client Sync

**Files:**
- Modify: `shared/protocol.ts`
- Modify: `shared/compact.ts`
- Modify: `server/rooms.ts`
- Modify: `server/match.ts`
- Modify: `server/http.ts`
- Modify: `cloudflare/worker.ts`
- Modify: `client/src/sync.ts`
- Modify: `client/src/interpolate.ts`
- Modify: `tests/network.test.ts`, `tests/sync.test.ts`

**Interfaces:**
- Produces in `shared/protocol.ts`:
  - `export const CAPACITY = 8`
  - `export const SLOT_ORDER = [3, 7, 1, 5, 2, 6, 0, 4] as const`
  - Removes `skill` & `difficulty` client messages and `Player.skill`, `RoomState.difficulty`.
  - `teamNames(room, team)` filters `Math.floor(p.slot / TEAM_OUTFIELD) === team`.
- Produces in `shared/compact.ts`:
  - `COMPACT_PROTOCOL = 'volta.compact.v1'` (drops removed `skill/active/rest/reload` tuple entries; preserves `teamwork`, `teamworkActive`, `wallBounceTick` in `state`).

- [ ] **Step 1: Write failing 8-slot & compact reconnect test in `tests/network.test.ts` and `tests/sync.test.ts`**

Add tests asserting:
1. Room accepts 8 players filling `SLOT_ORDER` (`[3,7,1,5,2,6,0,4]`) and rejects the 9th with `'full'`.
2. Slot `7` disconnects and resumes via token mid-match, receiving snapshots with `teamwork`, `teamworkActive`, and `goldenGoal` clock intact over `compactSnapshot` / `readPacket`.
3. Removed `skill` and `difficulty` messages are rejected as invalid schema by `clientMessage.safeParse`.

- [ ] **Step 2: Run tests to verify failure**

Run: `npx vitest run tests/network.test.ts tests/sync.test.ts`
Expected: FAIL (`CAPACITY` is still 6; `skill` still accepted).

- [ ] **Step 3: Update protocol, compact codec, server rooms/match/http, Cloudflare worker, and client sync**

- Update `shared/protocol.ts` and `shared/compact.ts`.
- In `server/rooms.ts`: remove `skill` and `difficulty` branches; initialize `Match` with `CAPACITY = 8`.
- In `server/http.ts`: remove `/admin`, `/characters`, `/api/blender`, `/api/lan`, and `hanoi.glb` route/prop build from server startup (only serve `/`, `/training`, `/models/catalog.json`, character `.glb`s, and `/draco/*`).
- In `cloudflare/worker.ts`: update DO namespace key to `'volta:' + code`, raise peer limit to `16`, remove `/characters` route fallback.
- In `client/src/sync.ts`: sync `teamwork`, `teamworkActive`, `wallBounceTick`, `lastPasser`, `wallTouched`; remove `fouls`.

- [ ] **Step 4: Run network, sync, and build checks**

Run: `npx vitest run tests/network.test.ts tests/sync.test.ts tests/kickSync.test.ts`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add shared/protocol.ts shared/compact.ts server/ cloudflare/worker.ts client/src/sync.ts client/src/interpolate.ts tests/
git commit -m "feat(volta): upgrade multiplayer protocol and server to 8-seat 5v5 Volta rooms"
```

---

### Task 5: Delete Anime Visuals, Build Realistic PBR Players, Procedural Volta Cage & Broadcast Camera

**Files:**
- Delete: `client/src/toon.ts`, `client/src/kickFX.ts`, `client/src/skillFX.ts`, `client/src/skillHud.ts`
- Create: `client/src/playerMaterial.ts`
- Modify: `client/src/arena.ts`
- Modify: `client/src/camera.ts`
- Modify: `client/src/hud.ts`
- Modify: `client/src/pitch.ts`
- Modify: `scripts/build-turf.ts`

**Interfaces:**
- Produces in `client/src/playerMaterial.ts`:
  - `export function applyKitMaterial(body: Object3D, shirtMaterialName: string, team: Team, isKeeper: boolean, cache?: Map<BufferGeometry, BufferGeometry>): void`
  - Uses `MeshStandardMaterial` (`roughness: 0.75, metalness: 0.04`) with vertex/attribute kit tinting (no `ShaderMaterial` toon bands, no `BackSide` ink outline mesh).
- Produces in `client/src/arena.ts`:
  - `export function buildVoltaCage(turf: Texture): { arena: Group; goalThreads: BufferAttribute }`
  - Builds enclosed 48×26m Volta cage procedurally (synthetic turf court, dark matte kickboards `0.95m`, tinted upper glass panels `1.45m` with near-side `opacity: 0.06`, steel frame uprights, cylindrical white goals + subdivided net mesh returning `goalThreads` for `netMotion`, concrete surround, 4 floodlight towers). Zero `hanoi.glb` dependency.
- Produces in `client/src/camera.ts`:
  - Single locked Volta Broadcast camera config (`CAMERA = { distance: 25, pitch: 38, fov: 28, foreground: 1.15, pan: 7.5, framing: 5.4, lookAhead: .11, maxLead: 3.2, zFollow: .50 }`). Removes `CameraMode`, `presets`, `widePitch`, `zoomMin/Max`, `powerZoom`, `traceBall`.
- Produces in `client/src/hud.ts`:
  - Exports `clickSound`, `enableEffects`, `kickSound`, `wallSound`, `whistleSound`. Removes `skillSound`, `barTickSound`, `barSweetSound`, `drawSignal`.
- Produces in `client/src/pitch.ts`:
  - `export async function pitchView(canvas: HTMLCanvasElement, overlay: HTMLCanvasElement, state: Practice)` — returns `{ render, resetEffects, models, dispose, adapt, canRender }` (no `setPreset`, `setCameraMode`, `magnify`, `percent`, `calls`, `memory`).
  - `render(dt, room?)`: renders PBR squad + procedural Volta cage + clean overhead P1–P4 cursor + thin ground ellipse + subtle overhead power bar while charging + **bottom-center FC Online translucent radar**. Zero anime trails, zero shake, zero `powerFocus`.

- [ ] **Step 1: Delete anime FX & toon files**

Run: `git rm client/src/toon.ts client/src/kickFX.ts client/src/skillFX.ts client/src/skillHud.ts`

- [ ] **Step 2: Create `client/src/playerMaterial.ts` and update `client/src/camera.ts`, `client/src/hud.ts`**

- Implement `applyKitMaterial` in `client/src/playerMaterial.ts` with clean PBR `MeshStandardMaterial` and realistic kit colors (Home `#d62828` / Away `#1d6fe8`, GK `#16a34a` / `#d97706`).
- Simplify `client/src/camera.ts` to the single locked Volta Broadcast camera.
- Update `client/src/hud.ts` with realistic Web Audio synthesis for `kickSound`, `wallSound` (low muffled board thud), and `whistleSound` (short twin-oscillator referee whistle).

- [ ] **Step 3: Build procedural Volta cage in `client/src/arena.ts` and regenerate Volta turf texture**

- Rewrite `client/src/arena.ts` to export `loadTurf` and `buildVoltaCage(turf)` (pure Three.js geometries: `Court`, `Kickboards`, `GlassPanels`, `CagePosts`, `Goals` + `Net` with `BufferAttribute` positions wired to `netMotion`, `Floodlights`, `ConcreteApron`).
- Update `scripts/build-turf.ts` to paint clean 48×26m Volta synthetic turf (muted dark-emerald stripes, crisp white boundary/midfield/circle/2 penalty arcs, no corner arcs, no star emblem) and run `npm run build:turf`.

- [ ] **Step 4: Rewrite `client/src/pitch.ts` for clean Volta rendering & bottom-center Radar**

- Replace `celShade` with `applyKitMaterial`, `scenery(field.scene, turf)` with `buildVoltaCage(turf)` (remove `hanoi.glb` fetch).
- Use evening floodlight lighting (`0x0d1520` clear color, directional + hemisphere stadium lights).
- Remove all `outlines`, `drawKick`, `drawSkills`, `shake`, `powerFocus`, `wide` camera, `traceBall`, `GREEN!`/`QUÁ LỰC` popups, and glowing pass shadows.
- Draw clean FC Online Volta overlays:
  - Overhead P1–P4 colored triangle cursor (`PLAYER_COLORS[slot % 4]`) + crisp player tag in multiplayer.
  - Subtle `1.8px` ground ring under controlled player & Q-pressing teammate.
  - Subtle thin overhead 4-segment bar while charging (no neon glow).
  - **Bottom-center translucent Radar** (`w = min(176, width * 0.24)`, `h = w * (SIDE / END)`, positioned at `x = (width - w)/2`, `y = height - h - 14`) with crisp white pitch markings, red/blue dots, yellow ring for local player, white dot for ball.

- [ ] **Step 5: Verify TypeScript compilation & render budget tests**

Run: `npm run typecheck` and `npx vitest run tests/renderBudget.test.ts`
Expected: PASS (0 errors in updated modules once Task 6–7 wire up callers, or run typecheck after Task 6–7).

- [ ] **Step 6: Commit**

```bash
git add client/src/playerMaterial.ts client/src/arena.ts client/src/camera.ts client/src/hud.ts client/src/pitch.ts scripts/build-turf.ts client/src/turf-2048.webp client/src/turf-4096.webp
git commit -m "feat(volta): replace cel-shading, anime FX and Hanoi props with PBR players and Volta cage"
```

---

### Task 6: Strip Unnecessary Settings, Pages & Controls → Minimalist FC Online 4 Controls & Profile

**Files:**
- Delete: `client/src/preferences.ts`, `client/src/meter.ts`, `client/src/characters.ts`, `client/src/characters.css`, `client/src/viewer.ts`, `client/src/library.ts`, `client/src/library.css`, `client/src/archive.ts`, `client/src/recording.ts`, `client/src/admin.ts`
- Delete: `tests/recording.test.ts`, `tests/characters.spec.ts`, `tests/replay.spec.ts`
- Modify: `client/src/profile.ts`
- Modify: `client/src/controls.ts`
- Modify: `client/src/main.ts`

**Interfaces:**
- Produces in `client/src/profile.ts`:
  - `export interface Profile { name: string; audio: boolean; wasd: boolean; custom: boolean }`
  - `export function readProfile(): Promise<Profile>`
  - `export function saveProfile(patch: Partial<Profile>): Promise<boolean>`
- Produces in `client/src/controls.ts`:
  - `export function keyboard(state: Practice, lan: boolean, wasd: boolean)` — fixed FO4 (`classic`) or `WASD` bindings, NO `reset`, NO `juggle`, NO `power`, NO custom `Layout` editor; binds `R` (classic) / `Y` (WASD) to `action = 'teamwork'`; `S` (classic) / `C` (WASD) off-ball triggers `input.change = !lan`.

- [ ] **Step 1: Remove obsolete UI pages, settings editor, meter, and replay modules**

Run: `git rm client/src/preferences.ts client/src/meter.ts client/src/characters.ts client/src/characters.css client/src/viewer.ts client/src/library.ts client/src/library.css client/src/archive.ts client/src/recording.ts client/src/admin.ts tests/recording.test.ts tests/characters.spec.ts tests/replay.spec.ts`

- [ ] **Step 2: Simplify `client/src/profile.ts`, `client/src/controls.ts`, and `client/src/main.ts`**

- In `client/src/profile.ts`: keep only `profile` (`name`, `custom`) and `settings` (`audio`, `wasd`) in IndexedDB (`volta-live` or existing `san-phui` v2 store cleanly without breaking existing browser DBs) + `assetCache` for character GLB caching.
- In `client/src/controls.ts`: remove `preferences.ts` import, `reset` callback, `juggle`, `power` finish, `help()` key-panel generator. Keep all authentic FC Online football combos (`D`, `Z+D`, `Q+D`, `D+D`, `C+D`, `S`, `Q+S`, `Z+S`, `W`, `Q+W`, `Z+W`, `A`, `A+A`, `Q+A`, `Z+A`, `D→S`, `A→S`, `E`, `E×2`, `C`, `E+C`, `Shift+dir`, `Space`, `Q` callPress) + `R`/`Y` for `teamwork`.
- In `client/src/main.ts`: route only `/training` (or `?mode=solo`) to `showTraining` and `/` to `showLobby` (remove `/characters` and `/admin` routes).

- [ ] **Step 3: Run control unit tests**

Run: `npx vitest run tests/fco.test.ts`
Expected: PASS.

- [ ] **Step 4: Commit**

```bash
git add client/src/profile.ts client/src/controls.ts client/src/main.ts tests/fco.test.ts
git commit -m "refactor(volta): strip unused pages, settings editor, replays, and simplify controls"
```

---

### Task 7: Minimalist FC Online 4 Volta Live Lobby, Match HUD, Solo Match Clock & Pause Menu

**Files:**
- Modify: `client/src/lobby.ts`
- Modify: `client/src/style.css`
- Modify: `client/src/training.ts`
- Modify: `client/src/training.css`
- Modify: `client/src/periods.ts`
- Modify: `client/index.html`

**Interfaces:**
- `showLobby(root)` renders sleek dark FC Online 4 Volta Live home:
  - Top-left: Player Name button (edit nickname modal).
  - Main menu: **Đá Volta Live (Với AI)**, **Tạo phòng 5v5**, **Vào phòng**.
  - Waiting room (8 slots): 2 columns (4 Home vs 4 Away with `DF/LW/RW/ST` + P1–P4 color badge), copyable room code, **Sẵn sàng**, **Bắt đầu** (host), **Rời phòng**. Zero difficulty/skill dropdowns, zero footer clutter.
- `showTraining(root, lan?)` renders clean broadcast Volta Live match (both Solo vs AI and Multiplayer use `stepMatch` with 4:00 + Golden Goal + Result!):
  - Top-left: Compact FC Online Broadcast Scoreboard (`HOME` | score | `04:00` or `BÀN THẮNG VÀNG` | score | `AWAY`).
  - Bottom-left/right: Active player HUD card (Role badge, Name, Stamina bar, 4-segment Power bar, Teamwork Gauge `0–100%` with crisp `R` badge when ready / gold drain when active).
  - Bottom-center: Radar drawn by `pitchView`.
  - `Esc` Dialog: **Tiếp tục**, **Điều khiển (`FO4` / `WASD`)**, **Âm thanh (`Bật` / `Tắt`)**, **Chơi lại** (solo) / **Rời trận**.
  - Zero `#abilities`, zero `.bindings`, zero `#bots`, zero `#reset-ball`, zero `#zoom`, zero `#expand`, zero `#performance`, zero `.touch-pad`, zero `#match-line`.

- [ ] **Step 1: Redesign `client/src/lobby.ts`, `client/src/style.css`, and `client/index.html`**

- Update `<title>` in `client/index.html` to `Volta Live · 5v5`.
- Replace `/ha-noi.png` street background and `/title.svg` in `style.css` / `lobby.ts` with sleek dark Volta stadium slate (`#0b0f17` + subtle radial vignette + crisp white/lime `#c8ff2e` FC Online Volta typography).
- Remove all footer buttons (`#characters`, `#history`, `#help`, `#lan`, `#admin`), header `#sound`/`#screen` buttons, `#difficulty`, `#room-skill`, and QR modal. Keep concise reconnect notice if offline.
- Render 8-slot 4v4 squad list in `#room` showing `ROLE_TAGS[slot % 4]` and `PLAYER_COLORS[slot % 4]`.

- [ ] **Step 2: Redesign `client/src/periods.ts`, `client/src/training.ts`, and `client/src/training.css`**

- In `client/src/periods.ts`: work with both Solo (`MatchClock` + `Practice`) and Multiplayer (`LanSession`) — render crisp minimal FC Online broadcast banners for `countdown` (`3..2..1`), `goldenGoal` (`BÀN THẮNG VÀNG`), and `result` (Final Score + `Đá lại` / `Về phòng chờ` / `Về sảnh`).
- In `client/src/training.ts`:
  - Wire Solo mode to run `stepMatch(soloClock, state, commands)` so solo Volta matches have real 3s kickoff → 4:00 match → Golden Goal → Fulltime!
  - Strip all removed buttons, touch-pad, F3 listener, wheel zoom, replay recorder, skillHud, and 6+5 settings controls.
  - Render ONLY: top-left `#scoreboard`, subtle `#call` (for `Đá phạt` / `Phạt đền` / `Giao bóng`), `#goal` broadcast banner, bottom player card (`#player-hud` with role, name, stamina fill, 4-segment power fill, Teamwork gauge), and 4-item `Esc` `<dialog>`.
  - Trigger `wallSound()` when `state.wallBounceTick` advances, `whistleSound()` on kickoff/foul/fulltime, and `kickSound()` on strikes (when `profile.audio` is enabled).

- [ ] **Step 3: Full typecheck, unit test, build & Cloudflare build verification**

Run:
```powershell
npm run typecheck; npm test; npm run build; npm run cf:build
```
Expected: All exit code 0 with zero errors.

- [ ] **Step 4: Commit**

```bash
git add client/index.html client/src/lobby.ts client/src/style.css client/src/training.ts client/src/training.css client/src/periods.ts
git commit -m "feat(volta): implement minimalist FC Online 4 Volta Live lobby, HUD, and solo match flow"
```

---

### Task 8: End-to-End Playwright UI Verification & Cleanup

**Files:**
- Modify: `tests/lobby.spec.ts`
- Modify: `tests/training.spec.ts`
- Modify: `tests/lan.spec.ts`
- Modify: `tests/periods.spec.ts`

**Interfaces:**
- Verifies every visible contract in headless Chromium against the production build.

- [ ] **Step 1: Update Playwright specs to pin the new Volta Live UI & absence of removed bloat**

- `tests/lobby.spec.ts`: verify home shows ONLY Name, Đá Volta Live (Với AI), Tạo phòng 5v5, Vào phòng; assert `#characters`, `#history`, `#help`, `#admin`, `#room-skill`, `#difficulty` do NOT exist; create room & verify 8 squad slots (`0..7`).
- `tests/training.spec.ts`: launch solo Volta match, verify top-left scoreboard (`04:00`), bottom player card + Teamwork bar, and assert `#abilities`, `#bots`, `#reset-ball`, `#zoom`, `#expand`, `#performance`, `.bindings`, `.touch-pad` do NOT exist; press `Esc` and verify ONLY 4 controls (Tiếp tục, FO4/WASD, Âm thanh, Chơi lại/Rời trận); verify `Esc` pauses clock & clears input.
- `tests/lan.spec.ts` & `tests/periods.spec.ts`: verify 2-client 5v5 room start, countdown → live → Golden Goal → result flow, and return to lobby.

- [ ] **Step 2: Run full test suite (Unit + Production Build + Playwright UI)**

Run:
```powershell
npm run typecheck; npm test; npm run build; npm run test:ui -- --workers=1
```
Expected: All unit & Playwright specs PASS with zero console/page errors.

- [ ] **Step 3: Commit**

```bash
git add tests/lobby.spec.ts tests/training.spec.ts tests/lan.spec.ts tests/periods.spec.ts
git commit -m "test(volta): update Playwright E2E specs for Volta Live 5v5 UI and match flow"
```

---

## Summary of Removed vs. Kept Elements

| Category | Removed Completely | Kept / Added (FC Online 4 Volta Live) |
| --- | --- | --- |
| **Visual FX** | Cel-shading & ink outlines (`toon.ts`), radial bursts & ribbons (`kickFX.ts`), anime skill trails (`skillFX.ts`), screen shake, PowerShot zoom, `"GREEN!"`/`"QUÁ LỰC"` popups | PBR `MeshStandardMaterial` players, evening floodlit procedural Volta cage (dark kickboards + tinted glass walls), crisp overhead P1–P4 cursor + thin ground ring |
| **Skills / Abilities** | SpeedBurst, DribbleMagnet, DiveTackle (`R`), PowerShot (`D+F`) | Shared **Teamwork Gauge (0–100%)** (`R`/`Y` at 100% → 15s subtle realistic team boost) + all authentic FCO shots/passes/dribbles |
| **Match Rules** | 3v3+GK, 2×3m halves, kick-ins, corners, 10m accumulated fouls | **5v5** (4 outfield + 1 AI GK), **enclosed bounce walls**, **1×4:00 period + Golden Goal**, no offside |
| **In-Match UI** | `#abilities`, `.bindings`, `#bots`, `#reset-ball`, `#zoom`, `#expand`, `#performance` (F3), `.touch-pad`, `#match-line`, `.match-back` | Top-left Broadcast Scoreboard, Bottom-center translucent Radar, Bottom Player Card (Role, Name, Stamina, 4-bar Power, Teamwork), minimal Goal/Overtime banner |
| **Settings & Pages** | 6 dropdowns, 5 checkboxes, keybinder, `/characters`, `/admin`, Replay/History library, QR modal, Hanoi street theme | Lobby: Name, Đá với AI, Tạo phòng 5v5, Vào phòng. Pause (`Esc`): Tiếp tục, FO4/WASD, Âm thanh, Chơi lại/Rời trận |
