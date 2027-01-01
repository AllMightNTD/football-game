import {
  BALL, DT, END, MAX_KICK_SPEED, MOUTH, PLAYER, SIDE, clamp, distance, origin, pitch, stepBall,
  type Body, type Football, type Point,
} from '../physics.ts'
import { TEAMWORK } from '../tuning.ts'

export function predictBall(b: Football, n: number, obstacles: readonly Body[]): Football {
  if (!Number.isSafeInteger(n) || n < 0) throw new RangeError('Số bước dự đoán không hợp lệ.')
  const ball = { ...b }
  for (let tick = 0; tick < n; tick++) stepBall(ball, obstacles)
  return ball
}

function onPitch(p: Point) {
  return Math.abs(p.x) < END + BALL && Math.abs(p.z) < SIDE + BALL
}

/** Check the swept ball before a collision can reflect it back into a plausible position. */
function clearPath(from: Point, to: Point, obstacles: readonly Body[]) {
  if (!onPitch(from) || !onPitch(to)) return false
  const dx = to.x - from.x, dz = to.z - from.z
  const squared = dx * dx + dz * dz
  function intersects(x: number, z: number, radius: number) {
    const t = squared ? clamp(((x - from.x) * dx + (z - from.z) * dz) / squared, 0, 1) : 0
    return Math.hypot(x - from.x - t * dx, z - from.z - t * dz) < BALL + radius
  }
  for (const x of [-END, END]) for (const z of [-MOUTH, MOUTH]) {
    if (intersects(x, z, pitch.post)) return false
  }
  return !obstacles.some(p => intersects(p.x, p.z, PLAYER))
}

// Keep trial rolls away from the goal frame and lines. A rebound would break monotonicity.
function rollDistance(speed: number, n: number, powered?: boolean) {
  const probe = { ...origin(), vx: speed, powered }
  let length = 0
  for (let k = 0; k < n && probe.vx > 0; k++) {
    probe.x = 0
    stepBall(probe)
    length += probe.x
  }
  return length
}

function grounded(b: Football) {
  return (b.y ?? 0) === 0 && (b.vy ?? 0) === 0 && (b.spin ?? 0) === 0
}

/** Straight, unobstructed approach only. The runner is never one of the obstacles. */
export function predictRoll(b: Football, n: number, obstacles: readonly Body[]): Football | null {
  if (!grounded(b)) return null
  const speed = Math.hypot(b.vx, b.vz)
  const scale = speed ? rollDistance(speed, n, b.powered) / speed : 0
  const end = { x: b.x + b.vx * scale, z: b.z + b.vz * scale }
  return clearPath(b, end, obstacles) ? predictBall(b, n, obstacles) : null
}

/** Horizontal launch velocity. Keep the last trial that stops on or short of the target. */
export function solveRoll(b: Football, target: Point, n: number, maxSpeed: number,
  obstacles: readonly Body[] = []): Point | null {
  if (!Number.isSafeInteger(n) || n <= 0 || !Number.isFinite(maxSpeed) || maxSpeed <= 0) return null
  if (!grounded(b) || !clearPath(b, target, obstacles)) return null
  const length = distance(b, target)
  if (!length) return { x: 0, z: 0 }
  let low = length / (n * DT), high = Math.min(maxSpeed, MAX_KICK_SPEED * (b.powered ? TEAMWORK.shotPowerMult : 1))
  if (low > high || rollDistance(high, n, b.powered) < length) return null
  for (let i = 0; i < 12; i++) {
    const mid = (low + high) / 2
    if (rollDistance(mid, n, b.powered) <= length) low = mid
    else high = mid
  }
  return { x: (target.x - b.x) * low / length, z: (target.z - b.z) * low / length }
}
