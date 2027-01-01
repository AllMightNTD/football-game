import { AREA_RADIUS, BALL, END, HZ, MOUTH, SIDE, TEAM_OUTFIELD, clamp, distance, keeperIndex, origin, pitch, type Point, type Team } from './physics.ts'
import { POWER_BAR } from './tuning.ts'
import { cancelPowerBar, zoneFor } from './shots.ts'
import { hold, inArea, ownEnd } from './keeper.ts'
import type { Controls, Practice } from './training.ts'

export const calls = {
  direct: 'Đá phạt',
  penalty: 'Phạt đền',
}
export interface SetPiece extends Point {
  kind: keyof typeof calls
  team: Team
  taker: number
  time: number
}
export const other = (team: Team): Team => (team === 1 ? 0 : 1)
export function touch(s: Practice, index: number) {
  s.lastTouch = index
  if (s.restricted !== index) s.restricted = -1
  if (!s.kickoffLocked && s.kickoffTakerId >= 0 && index !== s.kickoffTakerId) s.kickoffTakerId = -1
}

export function award(s: Practice, kind: SetPiece['kind'], team: Team, point: Point) {
  let x = clamp(point.x, -END + 1.2, END - 1.2), z = clamp(point.z, -SIDE + 1.2, SIDE - 1.2)
  const sign = team === 0 ? 1 : -1
  const shot = kind === 'penalty'
  if (shot) { x = sign * (END - AREA_RADIUS); z = 0 }
  s.ball = { ...origin(), x, z }
  s.heldBy = s.dribbler = s.restricted = -1
  s.kickoffLocked = false
  s.kickoffTakerId = -1
  s.loose = 0
  s.effect = undefined
  s.wallTouched = false
  s.lastPasser = -1
  const base = team * TEAM_OUTFIELD
  const candidates = Array.from({ length: TEAM_OUTFIELD }, (_, k) => base + k)
  const taker = candidates.sort((a, b) => distance(s.players[a]!, s.ball) - distance(s.players[b]!, s.ball))[0]!
  s.setPiece = { team, kind, taker, x, z, time: 0 }
  for (const [i, p] of s.players.entries()) {
    cancelPowerBar(p, false)
    p.swing = undefined
    p.charge = p.burst = p.windup = p.recovery = p.vx = p.vz = 0
    p.animation = 'idle'
    if (p.keeper) {
      p.keeper.mode = 'idle'; p.keeper.reaction = 0; p.keeper.timer = 0
      p.x = ownEnd(p.team) + (p.team ? -1 : 1) * (shot ? .12 : .73)
      p.z = 0
    } else if (i === taker) {
      p.x = clamp(x - sign * .76, -END + .45, END - .45)
      p.z = z
      p.facing = { x: sign, z: 0 }
    } else if (shot) {
      p.x = sign * (Math.abs(x) - 4.8)
      p.z = ((i % TEAM_OUTFIELD) - 1.5) * 2.4
    } else if (distance(p, s.ball) < (p.team !== team ? 4.8 : 1.6)) {
      const ux = x > 0 ? -1 : 1, uz = z > 0 ? -1 : 1
      p.x = clamp(x + ux * (4.8 + .35 * (i % TEAM_OUTFIELD)), -END + 1, END - 1)
      p.z = clamp(z + uz * (1 + (i % TEAM_OUTFIELD) * 1.2), -SIDE + 1, SIDE - 1)
    }
  }
}

export function goalClearance(s: Practice, team: Team) {
  const idx = keeperIndex(team)
  const p = s.players[idx]!
  p.x = ownEnd(team) + (team ? -1 : 1) * 1.1
  p.z = 0; p.facing = { x: team ? -1 : 1, z: 0 }
  s.setPiece = undefined
  s.restricted = idx
  hold(s, team)
}

/** Safety clamp only — enclosed Volta walls rebound all balls in stepBall; never block the goal mouth. */
export function boundary(s: Practice) {
  const b = s.ball
  const inMouth = Math.abs(b.z) + BALL <= MOUTH - pitch.post && (b.y ?? 0) + 2 * BALL <= pitch.goalHeight - pitch.post
  if (!inMouth) b.x = clamp(b.x, -END + BALL, END - BALL)
  b.z = clamp(b.z, -SIDE + BALL, SIDE - BALL)
  return false
}

export function foul(s: Practice, offender: Team, point: Point) {
  const kind = inArea(point, offender) ? 'penalty' : 'direct'
  award(s, kind, other(offender), point)
}

// The taker may aim while all other actors wait until the kick.
export function restartCommand(s: Practice, cmd: Controls | undefined, auto: boolean): Controls | undefined {
  const play = s.setPiece!
  const { kind, team } = play
  const shot = kind === 'penalty'
  play.time++
  const p = s.players[play.taker]!
  if (cmd && (cmd.x || cmd.z)) {
    const x = shot ? (team ? -1 : 1) : cmd.x
    const z = shot ? cmd.z * .31 : cmd.z
    const d = Math.hypot(x, z)
    p.facing = { x: x / d, z: z / d }
  }
  if (cmd?.charging) {
    if (POWER_BAR.enabled) {
      const barKind = cmd.action && cmd.action in POWER_BAR.profiles ? cmd.action as keyof typeof POWER_BAR.profiles
        : kind === 'penalty' ? 'penalty' : 'freeKick'
      const profile = POWER_BAR.profiles[barKind]
      p.barState = 'charging'
      p.barKind = barKind
      p.charge = Math.min(POWER_BAR.maxWindupHoldSeconds, p.charge + 1 / HZ)
      p.barValue = clamp(p.charge / profile.fillSeconds, 0, 1)
      p.barZone = zoneFor(barKind, p.barValue)
    } else {
      p.charge = Math.min(1.3, p.charge + 1 / HZ)
      p.barValue = clamp(p.charge / 1.3, 0, 1)
    }
  } else if (!cmd?.charging && !cmd?.shoot && !cmd?.pass) {
    cancelPowerBar(p, false)
  }
  if (play.time >= (shot ? 8 : 5) * HZ) auto = true
  if (auto && play.time >= 40) return { x: 0, z: 0, charging: false, shoot: shot, pass: !shot, sprint: false, change: false }
  if (cmd && (cmd.shoot || (!shot && cmd.pass))) return cmd
}
