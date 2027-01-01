import { clamp } from '../../shared/physics.ts'

// Locked FC Online 4 Volta Broadcast camera (metres, degrees, inverse seconds).
export const CAMERA = {
  distance: 25,
  pitch: 38,
  fov: 28,
  foreground: 1.15,
  pan: 7.5,
  framing: 5.4,
  lookAhead: .11,
  maxLead: 3.2,
  sprintZoom: .018,
  shotZoom: .05,
  zFollow: .50,
} as const

export const damping = (rate: number, dt: number) => (dt > 0 ? -Math.expm1(-rate * dt) : 1)

export function chaseAxis(
  pos: number,
  player: number,
  ball: number,
  v: number,
  runner: number,
  limit: number,
  radius: number,
  flight: number,
  dt: number,
  scale = 1,
) {
  const local = player + clamp((ball - player) * .46 + runner * .14, -radius, radius)
  const lead = clamp(v * CAMERA.lookAhead, -CAMERA.maxLead, CAMERA.maxLead)
  const target = clamp((local + (ball + lead - local) * flight) * scale, -limit, limit)
  return pos + (target - pos) * damping(CAMERA.pan, dt)
}
