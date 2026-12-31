import { clamp, DT, speed, type Body, type Point } from '../physics.ts'
import type { Intent } from './intent.ts'

export type Runner = Body & { facing: Point }

const tuning = {
  close: { speedMps: 1.95, degreesPerSecond: 540 },
  normal: { speedMps: 2.5, degreesPerSecond: 360 },
  sprint: { speedMps: 6, degreesPerSecond: 180 },
}

/** Advance the parent transform by one simulation tick, including during a turn. */
export function moveRunner(r: Runner, { dir, mode }: Intent): Runner {
  const { speedMps, degreesPerSecond } = tuning[mode]
  const moving = dir.x !== 0 || dir.z !== 0
  const current = speed(r)
  const target = moving ? speedMps : 0
  const next = current + clamp(target - current, -16 * DT, 12 * DT)

  const f = r.facing
  let angle = Math.atan2(f.z, f.x)
  if (moving) {
    // The signed angle from cross and dot stays on the shortest arc across ±π.
    const turn = Math.atan2(f.x * dir.z - f.z * dir.x, f.x * dir.x + f.z * dir.z)
    const limit = degreesPerSecond * Math.PI / 180 * DT
    angle += clamp(turn, -limit, limit)
  }
  const facing = { x: Math.cos(angle), z: Math.sin(angle) }
  const vx = next * facing.x, vz = next * facing.z
  return { x: r.x + vx * DT, z: r.z + vz * DT, vx, vz, facing }
}
