import type { Point } from '../physics.ts'

export type Mode = 'close' | 'normal' | 'sprint'
export type Intent = { dir: Point, mode: Mode, cut?: 'L' | 'R' }
export type Layout = Partial<Record<'left' | 'right' | 'up' | 'down' | 'fast' | 'shield' | 'feint', string>>

const normalize = (code?: string) => code === 'ShiftRight' ? 'ShiftLeft' : code

export function inputBuffer(layout: Layout) {
  // Keep physical keys separate so releasing one Shift leaves the other active.
  const keys = new Set<string>()
  const held = (code?: string) => code === 'ShiftLeft' || code === 'ShiftRight'
    ? keys.has('ShiftLeft') || keys.has('ShiftRight')
    : code !== undefined && keys.has(code)
  const directions = [layout.left, layout.right, layout.up, layout.down].map(normalize)
  let feintPressed = false, directionPressed = false
  let expires: number | undefined

  function down(code: string) {
    const repeat = held(code)
    keys.add(code)
    if (repeat) return
    if (normalize(code) === normalize(layout.feint)) feintPressed = true
    if (directions.includes(normalize(code))) directionPressed = true
  }

  function sample(tick: number, facing: Point): Intent {
    const x = Number(held(layout.right)) - Number(held(layout.left))
    const z = Number(held(layout.down)) - Number(held(layout.up))
    const length = Math.hypot(x, z) || 1
    const dir = { x: x / length, z: z / length }
    const mode = held(layout.shield) ? 'close' : held(layout.fast) ? 'sprint' : 'normal'
    const intent: Intent = { dir, mode }

    if (feintPressed) expires = tick + 6
    if (expires !== undefined && tick > expires) expires = undefined
    // Re-evaluate a buffered feint on a new direction, never on body rotation alone.
    if (expires !== undefined && (feintPressed || directionPressed)) {
      const left = dir.x * facing.z - dir.z * facing.x
      if (Math.abs(left) >= .7) {
        intent.cut = left > 0 ? 'L' : 'R'
        expires = undefined
      }
    }
    feintPressed = directionPressed = false
    return intent
  }

  function clear() {
    keys.clear()
    feintPressed = directionPressed = false
    expires = undefined
  }

  return { down, up(code: string) { keys.delete(code) }, sample, clear }
}
