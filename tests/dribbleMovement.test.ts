import { describe, expect, it } from 'vitest'
import { inputBuffer } from '../shared/dribble/intent.ts'
import { moveRunner, type Runner } from '../shared/dribble/movement.ts'
import { origin, speed } from '../shared/physics.ts'

const defaults = (wasd = false) => wasd ? {
  left: 'KeyA', up: 'KeyW', down: 'KeyS', right: 'KeyD',
  fast: 'ShiftLeft', shield: 'KeyE', feint: 'KeyV',
} : {
  left: 'ArrowLeft', up: 'ArrowUp', down: 'ArrowDown', right: 'ArrowRight',
  fast: 'KeyE', shield: 'KeyC', feint: 'ShiftLeft',
}

const f = { x: 1, z: 0 }

describe('dribble input', () => {
  it('consumes a relative cut once despite key repeats and changes in facing', () => {
    const b = inputBuffer(defaults())
    b.down('ArrowUp')
    b.down('ShiftLeft')
    b.down('ShiftLeft')
    expect(b.sample(1, f).cut).toBe('L')
    b.down('ShiftLeft')
    expect(b.sample(2, f).cut).toBeUndefined()
    const reverse = { x: -1, z: 0 }
    expect(b.sample(3, reverse).cut).toBeUndefined()
    b.up('ShiftLeft')
    b.down('ShiftRight')
    expect(b.sample(4, reverse).cut).toBe('R')
    b.clear()
    expect(b.sample(5, f)).toEqual({ dir: { x: 0, z: 0 }, mode: 'normal' })
  })

  it('requires a fresh input when a turn alone crosses the lateral threshold', () => {
    const b = inputBuffer(defaults())
    b.down('ShiftLeft')
    b.down('ArrowRight')
    expect(b.sample(1, { x: .8, z: .6 }).cut).toBeUndefined()
    b.down('ArrowRight')
    expect(b.sample(2, { x: 0, z: 1 }).cut).toBeUndefined()
    b.down('ArrowDown')
    const diagonal = b.sample(3, { x: 0, z: 1 })
    expect(diagonal.cut).toBe('L')
    expect(diagonal.dir.x).toBeCloseTo(Math.SQRT1_2)
    expect(diagonal.dir.z).toBeCloseTo(Math.SQRT1_2)
    b.up('ArrowDown')
    expect(b.sample(4, { x: 0, z: 1 }).cut).toBeUndefined()
  })

  it.each([[6, 'R'], [7, undefined]] as const)('buffers a feint tap for at most six ticks (gap %i)', (gap, cut) => {
    const b = inputBuffer(defaults(true))
    b.down('KeyV')
    b.up('KeyV')
    expect(b.sample(10, f).cut).toBeUndefined()
    b.down('KeyS')
    expect(b.sample(10 + gap, f).cut).toBe(cut)
    expect(b.sample(11 + gap, f).cut).toBeUndefined()
  })

  it('drops pending input on focus loss and ignores classic shooting, passing and skill keys', () => {
    const b = inputBuffer(defaults())
    for (const code of ['KeyD', 'KeyS', 'KeyR']) b.down(code)
    expect(b.sample(1, f)).toEqual({ dir: { x: 0, z: 0 }, mode: 'normal' })
    b.down('ShiftLeft')
    b.sample(2, f)
    b.clear()
    b.down('ArrowUp')
    expect(b.sample(3, f).cut).toBeUndefined()
  })

  it('prioritizes close control when both classic modifiers are down', () => {
    const b = inputBuffer(defaults())
    b.down('KeyE')
    expect(b.sample(1, f).mode).toBe('sprint')
    b.down('KeyC')
    expect(b.sample(2, f).mode).toBe('close')
  })

  it('sprints with either Shift key in WASD until both are released', () => {
    const b = inputBuffer(defaults(true))
    b.down('ShiftRight')
    expect(b.sample(1, f).mode).toBe('sprint')
    b.down('ShiftLeft')
    b.up('ShiftRight')
    expect(b.sample(2, f).mode).toBe('sprint')
    b.down('KeyE')
    expect(b.sample(3, f).mode).toBe('close')
    b.up('ShiftLeft')
    b.up('KeyE')
    expect(b.sample(4, f).mode).toBe('normal')
  })

  it('honors a partial remapping and cancels opposite directions', () => {
    const b = inputBuffer({ left: 'KeyJ', right: 'KeyL', fast: 'KeyI', feint: 'KeyU' })
    for (const code of ['ShiftRight', 'ArrowUp', 'KeyJ', 'KeyI', 'KeyU']) b.down(code)
    expect(b.sample(1, { x: 0, z: 1 })).toEqual({ dir: { x: -1, z: 0 }, mode: 'sprint', cut: 'R' })
    b.down('KeyL')
    expect(b.sample(2, f).dir).toEqual({ x: 0, z: 0 })
  })
})

describe('runner kinematics', () => {
  it('accelerates by 0.2 m/s and integrates once, keeping the original state for interpolation', () => {
    const start: Runner = { ...origin(), facing: { x: 1, z: 0 } }
    const next = moveRunner(start, { dir: f, mode: 'normal' })
    expect(speed(next)).toBeCloseTo(.2)
    expect(next.x).toBeCloseTo(1 / 300, 8)
    expect(next.z).toBe(0)
    expect(start).toEqual({ ...origin(), facing: f })
  })

  it.each([
    ['close', 1.95, 9],
    ['normal', 2.5, 6],
    ['sprint', 6, 3],
  ] as const)('caps diagonal speed and turns velocity with the body in %s mode', (mode, target, degrees) => {
    let runner: Runner = { ...origin(), facing: f }
    const dir = { x: 1, z: 1 }
    for (let n = 0; n < 60; n++) runner = moveRunner(runner, { dir, mode })
    expect(speed(runner)).toBeCloseTo(target, 8)
    expect(runner.vx).toBeCloseTo(target * Math.SQRT1_2, 8)
    expect(runner.vz).toBeCloseTo(target * Math.SQRT1_2, 8)
    const next = moveRunner(runner, { dir: { x: 0, z: -1 }, mode })
    const angle = (45 - degrees) * Math.PI / 180
    expect(next.facing.x).toBeCloseTo(Math.cos(angle), 8)
    expect(next.facing.z).toBeCloseTo(Math.sin(angle), 8)
    expect(next.vx).toBeCloseTo(target * Math.cos(angle), 8)
    expect(next.vz).toBeCloseTo(target * Math.sin(angle), 8)
    expect(runner.facing.z).toBeCloseTo(Math.SQRT1_2, 8)
  })

  it('takes the short arc across ±180 degrees without overshooting', () => {
    const start = { ...origin(), facing: { x: -1, z: .01 } }
    const next = moveRunner(start, { dir: { x: -1, z: -.01 }, mode: 'sprint' })
    expect(Math.atan2(next.facing.z, next.facing.x)).toBeCloseTo(Math.atan2(-.01, -1), 8)
  })

  it('brakes at 16 m/s² on a mode change or release, stopping without reversing or turning', () => {
    const start = { ...origin(), vz: 2.3, facing: { x: 0, z: 1 } }
    let runner = moveRunner(start, { dir: start.facing, mode: 'close' })
    expect(speed(runner)).toBeCloseTo(2.03333333, 6)
    const idle = { dir: { x: 0, z: 0 }, mode: 'normal' } as const
    runner = moveRunner(runner, idle)
    expect(speed(runner)).toBeCloseTo(1.76666667, 6)
    for (let n = 0; n < 7; n++) runner = moveRunner(runner, idle)
    expect(speed(runner)).toBe(0)
    expect(runner.facing.z).toBeCloseTo(1)
    expect(runner.x).toBeCloseTo(0)
  })
})
