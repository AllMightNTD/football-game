import { AnimationMixer, Vector3, VectorKeyframeTrack } from 'three'
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js'
import { afterEach, beforeAll, expect, it, vi } from 'vitest'
import { readDribblePair } from '../scripts/build-dribble.ts'
import { parseMotion, type MotionSet } from '../shared/dribble/motion.ts'
import { DT, fixedClock } from '../shared/physics.ts'
import { makeAnimator } from '../client/src/dribble/animation.ts'
import { clock60, createSimulation } from '../client/src/dribble/simulation.ts'

let source: ArrayBuffer, set: MotionSet
const model = () => new GLTFLoader().parseAsync(source, '')
const run = { dir: { x: 0, z: 1 }, mode: 'normal' } as const

beforeAll(async () => {
  const { glb, motion } = await readDribblePair('assets/cache/dribble')
  source = glb.buffer.slice(glb.byteOffset, glb.byteOffset + glb.length)
  set = parseMotion(JSON.parse(motion.toString()))
})
afterEach(() => { vi.restoreAllMocks() })

it('retains fractional ticks and never truncates a long frame', () => {
  let ticks = 0, expected = 0
  const advance = clock60(() => ticks++), reference = fixedClock(() => expected++)
  for (const t of [DT / 2, 1, DT / 6, DT / 3, 1 / 30]) {
    reference(t)
    const alpha = advance(t)
    expect(ticks).toBe(expected)
    expect(alpha).toBeGreaterThanOrEqual(0)
    expect(alpha).toBeLessThan(1)
  }
  expect(advance(DT / 4)).toBeCloseTo(.25)
})

it('runs one update per 60 Hz tick, moving 2.5 m per steady second even when drawing twice', async () => {
  const { scene, animations } = await model()
  const updates = vi.spyOn(AnimationMixer.prototype, 'update')
  const sim = createSimulation(scene, animations, set)
  for (let i = 0; i < 60; i++) {
    sim.tick(run)
    sim.render(.5)
    sim.render(.75)
  }
  expect(updates).toHaveBeenCalledTimes(60)
  const start = sim.runner.z
  for (let i = 0; i < 60; i++) sim.tick(run)
  expect(sim.runner.z - start).toBeCloseTo(2.5, 2)
  sim.render(.5)
  expect(sim.view.position.z).toBeCloseTo(sim.runner.z - 2.5 * DT / 2)
  expect(sim.cursor.epoch).toBe(1)
  sim.reset()
  sim.render(0)
  expect(sim.cursor.action).toBe('Idle')
  expect(sim.view.position.length()).toBe(0)
  expect(updates).toHaveBeenCalledTimes(120)
  sim.dispose()
})

it('prevents external writes from replaying a marker or steering the runner', async () => {
  const { scene, animations } = await model()
  const sim = createSimulation(scene, animations, set)
  sim.ball.x = 2 // Free run, without the preparation for receiving a stationary ball.
  sim.tick(run)
  expect(sim.hits.map(h => h.at)).toEqual([0])
  expect(Reflect.set(sim.cursor, 'cycles', 0)).toBe(false)
  expect(Reflect.set(sim.runner, 'x', 10)).toBe(false)
  expect(Reflect.set(sim.runner.facing, 'x', 1)).toBe(false)
  sim.tick(run)
  expect(sim.hits).toHaveLength(0)
  expect(sim.runner.x).toBeCloseTo(0)
  sim.reset()
  expect(Reflect.set(sim.cursor, 'action', 'CutLeft')).toBe(false)
  expect(Reflect.set(sim.runner.facing, 'z', -1)).toBe(false)
  sim.dispose()
})

it('uses the actual blended foot at the hit fraction and keeps the frame-zero target separate', async () => {
  const { scene, animations } = await model()
  const sim = createSimulation(scene, animations, set)
  sim.ball.x = 2
  sim.tick({ ...run, dir: { x: 0, z: 0 } })
  sim.tick(run)
  const first = sim.hits[0]!
  expect(first.fraction).toBe(0)
  expect(first.target.distanceTo(new Vector3(...set.clips.Dribble.contacts[0]!.shoe))).toBeLessThan(.001)
  expect(first.actual.distanceTo(first.target)).toBeGreaterThan(.05)
  for (let i = 0; i < 40; i++) {
    sim.tick(run)
    if (sim.hits.length) break
  }
  const next = sim.hits[0]!
  expect(next.touch.foot).toBe('L')
  expect(next.fraction).toBeGreaterThan(0)
  expect(next.fraction).toBeLessThan(1)
  sim.render(next.fraction)
  const shoe = sim.view.getObjectByName('FootL')!.localToWorld(new Vector3(...set.offsets.L.inside))
  expect(next.actual.distanceTo(shoe)).toBeLessThan(.00001)
  sim.dispose()
})

it.each([['close', 6], ['normal', 8.4], ['sprint', 12]] as const)(
  'crossfades from the current weights when quickly reversing in %s mode', async (mode, ticks) => {
    const { scene, animations } = await model()
    for (const clip of animations) {
      const y = clip.name === 'Idle' ? 0 : 1
      clip.tracks = [new VectorKeyframeTrack('Hips.position', [0], [0, y, 0])]
    }
    const hips = scene.getObjectByName('Hips')!
    const animator = makeAnimator(scene, animations, set)
    animator.step(0)
    animator.select('Dribble', mode, 0)
    expect(animator.step(2.1)).toHaveLength(1)
    animator.step(2.1)
    expect(hips.position.y).toBeCloseTo(2 / ticks)
    animator.select('Idle', mode, 0)
    expect(animator.step(0)).toHaveLength(0)
    expect(hips.position.y).toBeCloseTo(2 / ticks * (1 - 1 / ticks))
    animator.dispose()
  })

it('uses exported durations for rates, keeps the same stride across speed changes and clamps one-shots', async () => {
  const { scene, animations } = await model()
  const animator = makeAnimator(scene, animations, set)
  const length = animations.find(c => c.name === 'Dribble')!.duration
  animator.select('Dribble', 'normal', .5)
  expect(Reflect.set(animator.cursor, 'cycles', 0)).toBe(false)
  expect(animator.step(2.1)[0]!.touch.foot).toBe('L')
  animator.select('Dribble', 'close', 0)
  animator.step(1.05)
  expect(animator.cursor.cycles).toBeCloseTo(.5 + DT * 1.5 / length, 12)
  expect(animator.rates.Dribble).toBeCloseTo(.5 / length, 12)
  animator.select('SprintStart', 'sprint', 0)
  const hits = Array.from({ length: 70 }, () => animator.step(6)).flat()
  expect(hits.map(h => h.at)).toEqual([.4])
  expect(animator.rates.SprintStart).toBe(2)
  expect(animator.cursor.cycles).toBe(1)
  animator.dispose()
})
