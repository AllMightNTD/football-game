import { BALL, END, HZ, MOUTH, PLAYER, SIDE, clamp, distance, keeperIndex, pitch, stepBall, type Point } from './physics.ts'
import { ASSIST, draw } from './tuning.ts'
import type { Swing } from './shots.ts'
import type { Pass, Player, Practice } from './training.ts'

export type Receiver = Point & { slot: number; blocked: boolean; until: number; wallBank?: boolean }
export const passReach = BALL + PLAYER + .13
const unit = (x: number, z: number) => {
  const d = Math.hypot(x, z) || 1
  return { x: x / d, z: z / d }
}
function degrees(a: Point, b: Point) {
  return Math.acos(clamp(a.x * b.x + a.z * b.z, -1, 1)) * 180 / Math.PI
}
function mix(a: Point, b: Point, weight: number) {
  return unit(a.x + (b.x - a.x) * weight, a.z + (b.z - a.z) * weight)
}
function obstructed(s: Practice, p: Player, end: Point, start: Point = p) {
  const dx = end.x - start.x, dz = end.z - start.z
  const lenSq = dx * dx + dz * dz
  if (lenSq < 1e-6) return false
  return s.players.some(o => {
    if (o.team === p.team) return false
    const t = ((o.x - start.x) * dx + (o.z - start.z) * dz) / lenSq
    return t > 0 && t <= 1 && Math.hypot(start.x + dx * t - o.x, start.z + dz * t - o.z) < ASSIST.laneRadius
  })
}

// Use the real drag and bounce law on a copy. No lookahead during flight.
function arrival(range: number, power: number, lift: number) {
  const sim = { x: -END + 2, z: 0, vx: power, vz: 0, y: 0, vy: lift }
  const line = -END + 2 + Math.max(0, range - passReach)
  for (let i = 0; i < HZ * ASSIST.maxFlight && sim.vx > 0; i++) {
    const from = sim.x
    stepBall(sim)
    if (sim.x >= line && sim.x > from) return (i + (line - from) / (sim.x - from)) / HZ
  }
}

/** Compute an unobstructed Volta sidewall bank pass when direct lane near a wall is blocked. */
function wallBankDirection(s: Practice, p: Player, target: Point): Point | undefined {
  const side = Math.abs(p.z) >= Math.abs(target.z) ? (p.z >= 0 ? 1 : -1) : (target.z >= 0 ? 1 : -1)
  const wallZ = side * (SIDE - BALL)
  if (Math.abs(wallZ - p.z) > ASSIST.wallBankMargin || Math.abs(wallZ - target.z) > ASSIST.wallBankMargin) return undefined
  // Account for wall restitution (~0.72) on reflected Z distance so rebound lands on target.
  const dzIn = Math.abs(wallZ - p.z)
  const dzOut = Math.abs(wallZ - target.z) / pitch.wallBounce
  const totalDz = dzIn + dzOut
  if (totalDz < .3) return undefined
  const bounceX = p.x + (target.x - p.x) * (dzIn / totalDz)
  if (Math.abs(bounceX) > END - 1.5) return undefined
  const bounce = { x: bounceX, z: wallZ }
  if (obstructed(s, p, bounce, p) || obstructed(s, p, target, bounce)) return undefined
  return unit(bounce.x - p.x, bounce.z - p.z)
}

// Run once on the simulation that owns the ball. Slot order breaks exact ties.
export function assistPass(
  s: Practice,
  index: number,
  kind: Pass,
  aim: Point,
  strength: number,
  power: number,
  lift: number,
  lead: number,
  gauge?: number,
) {
  const p = s.players[index]!, held = !!(aim.x || aim.z)
  const raw = held ? unit(aim.x, aim.z) : p.facing
  const modeScale = ASSIST.passScale[ASSIST.passMode]
  const coneScale = ASSIST.passConeScale[ASSIST.passMode]
  const effectiveStrength = strength * modeScale
  if (!effectiveStrength || !coneScale) return { direction: raw, receiver: undefined }

  const cone = (held ? ASSIST.keyCone : ASSIST.facingCone) * coneScale
  const maxRange = pitch.length * ASSIST.radius[kind]
  const desiredDist = gauge !== undefined ? maxRange * clamp(.16 + gauge * .84, .16, 1) : undefined
  let best = Infinity, direction = raw, receiver: Receiver | undefined

  for (const [slot, mate] of s.players.entries()) {
    if (mate === p || mate.team !== p.team || mate.keeper || mate.recovery || mate.swing || mate.windup ||
        slot === s.restricted || slot === s.kickoffTakerId) continue
    const d = distance(p, mate)
    if (!d || d > maxRange) continue
    const angle = degrees(raw, unit(mate.x - p.x, mate.z - p.z))
    if (angle > cone + 1e-9) continue
    const base = mix(raw, unit(mate.x - p.x, mate.z - p.z), effectiveStrength)
    const vx = ASSIST.lead ? mate.vx : 0, vz = ASSIST.lead ? mate.vz : 0
    let t = 0, x = 0, z = 0
    for (let n = 0; n < 4; n++) {
      x = p.x + base.x * (d + lead) + vx * t
      z = p.z + base.z * (d + lead) + vz * t
      const eta = arrival(Math.hypot(x - p.x, z - p.z), power, lift)
      if (eta === undefined) { t = 0; break }
      if (Math.abs(t - eta) < 1 / HZ) break
      t = eta
    }
    if (!t || Math.abs(mate.x + vx * t) > END - BALL || Math.abs(mate.z + vz * t) > SIDE - BALL) continue
    if (Math.abs(x) > END - BALL || Math.abs(z) > SIDE - BALL) continue
    let dir = unit(x - p.x, z - p.z)
    let blocked = obstructed(s, p, { x, z })
    let wallBank = false
    // In Auto mode on grounded passes, bank off the Volta sidewall if direct line is blocked.
    if (blocked && ASSIST.passMode === 'auto' && lift === 0) {
      const banked = wallBankDirection(s, p, { x, z })
      if (banked) {
        dir = banked
        blocked = false
        wallBank = true
      }
    }
    const distScore = desiredDist !== undefined ? Math.abs(d - desiredDist) * 1.65 : d * ASSIST.distancePenalty
    const score = angle + distScore + (blocked ? ASSIST.blockedPenalty : 0) + (wallBank ? 8 : 0)
    if (score >= best) continue
    best = score
    direction = dir
    receiver = { slot, x, z, blocked, wallBank, until: s.ticks + Math.ceil((t + ASSIST.receiveGrace) * HZ) }
  }
  return { direction, receiver }
}

// The aiming point is safe before the original signed bar error is applied.
// Supports FC Online 4 Auto / Semi / Manual shot assistance and smart chip elevation.
export function assistShot(s: Practice, p: Player, a: Swing, local: boolean) {
  if (!ASSIST.enabled || ASSIST.shotMode === 'manual' || s.kickoffLocked || s.setPiece || !a.controlled ||
      ['volley', 'whiff', 'blocked'].includes(a.kind)) return

  const sign = p.team ? -1 : 1, dx = sign * END - p.x
  const d = Math.hypot(dx, p.z)
  const keeper = s.players[keeperIndex(p.team ? 0 : 1)]!

  // Smart Chip (Q+D): calibrate loft cleanly over an advancing goalkeeper.
  if (a.kind === 'chip') {
    if (a.aim.x * sign > 0 && d <= ASSIST.shotRange && a.lockedLift !== undefined) {
      const keeperAdvance = Math.abs(keeper.x - sign * END)
      if (keeperAdvance > 2.0) a.lockedLift = Math.max(a.lockedLift, 7.8 + clamp(keeperAdvance * .25, 0, 1.4))
    }
    return
  }
  if (a.kind === 'long' && d > ASSIST.shotRange) return

  const cfg = local ? ASSIST.practice : ASSIST.match
  const modeScale = ASSIST.shotScale[ASSIST.shotMode]
  const coneScale = ASSIST.shotConeScale[ASSIST.shotMode]
  const curved = a.kind === 'curl' || a.kind === 'trivela'
  const weight = (curved ? cfg.curl : cfg.shot) * modeScale
  if (!weight || a.aim.x * sign <= 0) return

  const edge = MOUTH - pitch.goalWidth * ASSIST.margin
  if (a.kind === 'curl') {
    const z = Math.sign(a.aim.z) * edge
    a.assist = { x: sign * END, z, weight }
    a.aim = p.facing = unit(dx, z - p.z)
  } else {
    if (d > ASSIST.shotRange || degrees(unit(dx, -p.z), { x: sign, z: 0 }) > ASSIST.goalAngle) return
    const bias = draw({ seed: s.seed })
    const occupied = Math.abs(keeper.z) > ASSIST.keeperOffset
    const explicitVertical = Math.abs(a.aim.z) >= .12
    let side: number
    if (explicitVertical) {
      // Honor explicit ArrowUp / ArrowDown corner selection just like FC Online 4.
      side = Math.sign(a.aim.z)
    } else if (occupied && (Math.abs(keeper.z) >= .75 || bias < ASSIST.oppositeChance[s.difficulty])) {
      // Neutral horizontal shot automatically aims away from the keeper into the open corner.
      side = -Math.sign(keeper.z)
    } else {
      const rawZ = p.z + dx * a.aim.z / a.aim.x
      side = Math.sign(rawZ) || (bias < .5 ? -1 : 1)
    }
    const rawZ = p.z + dx * a.aim.z / a.aim.x
    const z = curved ? clamp(rawZ, -edge, edge) : side * edge
    const ideal = unit(dx, z - p.z)
    if (Math.abs(z) > edge || degrees(a.aim, ideal) > ASSIST.cancelAngle * coneScale) return
    if (!curved) {
      const blended = mix(a.aim, ideal, weight)
      const safeZ = clamp(p.z + dx * blended.z / blended.x, -edge, edge)
      a.aim = p.facing = unit(dx, safeZ - p.z)
    }
    a.assist = { x: sign * END, z, weight }
  }

  // Keep driven shots flat; calibrate normal/curved lift smoothly inside the bar.
  if (d <= ASSIST.shotRange && a.lockedLift !== undefined && a.lockedPower && a.kind !== 'driven') {
    const base = a.kind === 'curl' ? 4.1 + (a.gauge ?? 0) * 1.3 : a.kind === 'trivela' ? 3.2 + (a.gauge ?? 0) * 1.1 :
      .9 + (a.gauge ?? 0) * 1.75
    const flight = Math.abs(dx / a.aim.x) / a.lockedPower
    a.lockedLift += (7.5 * flight - base) * weight
  }
}
