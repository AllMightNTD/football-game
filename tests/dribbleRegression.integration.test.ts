import { readFile } from 'node:fs/promises'
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js'
import { beforeAll, expect, it } from 'vitest'
import { createTraceBuffer, drawDebug } from '../client/src/dribble/debug.ts'
import { clock60, createSimulation, type TraceRow } from '../client/src/dribble/simulation.ts'
import type { Intent } from '../shared/dribble/intent.ts'
import { parseMotion, type MotionSet } from '../shared/dribble/motion.ts'
import { cutExit } from '../shared/dribble/transitions.ts'
import { origin, stepBall } from '../shared/physics.ts'

let source: ArrayBuffer, set: MotionSet
beforeAll(async () => {
  const glb = await readFile('assets/cache/dribble/player.glb')
  source = glb.buffer.slice(glb.byteOffset, glb.byteOffset + glb.length)
  set = parseMotion(JSON.parse(await readFile('assets/cache/dribble/motion.json', 'utf8')))
})

async function makeSim(options?: Parameters<typeof createSimulation>[3]) {
  const { scene, animations } = await new GLTFLoader().parseAsync(source, '')
  return createSimulation(scene, animations, set, options)
}

async function runTrace(hz: 30 | 60 | 120, rate: 1 | 1.25): Promise<TraceRow[]> {
  const sim = await makeSim({
    start: { x: -16, z: 0, facing: { x: 1, z: 0 } },
    fixture: { action: 'Dribble', rate },
  })
  const rows: TraceRow[] = []
  const intent: Intent = { dir: { x: 1, z: 0 }, mode: 'normal' }
  const advance = clock60(() => {
    if (rows.length < 440) rows.push(sim.tick(intent))
  })
  while (rows.length < 440) advance(1 / hz)
  sim.dispose()
  return rows
}

it('produces identical 440-tick traces across 30/60/120 Hz and counts exact 20 markers over 10 Dribble cycles', async () => {
  expect(typeof drawDebug).toBe('function')
  for (const rate of [1, 1.25] as const) {
    const reference = await runTrace(60, rate)
    expect(await runTrace(30, rate)).toEqual(reference)
    expect(await runTrace(120, rate)).toEqual(reference)
    const ten = reference.slice(0, rate === 1 ? 440 : 352)
    expect(ten.reduce((n, r) => n + r.markers, 0)).toBe(20)
    const ids = ten.filter(r => r.impulses).map(r => r.planId)
    expect(new Set(ids).size).toBe(ids.length)
    expect(ten.every(r => r.impulses <= r.markers)).toBe(true)
  }
})

it('matches traces across 30/60/120 Hz and 100 ms long frames on a full unlocked 440-tick sequence', async () => {
  const dir = { x: 1, z: 0 }
  const left = cutExit(dir, 'L')
  const right = cutExit(left, 'R')
  function intentAt(tick: number): Intent {
    if (tick < 60) return { dir, mode: 'close' }
    if (tick < 180) return { dir, mode: 'sprint' }
    if (tick < 240) return { dir: left, mode: 'normal', cut: tick === 180 ? 'L' : undefined }
    if (tick < 300) return { dir: left, mode: 'close' }
    if (tick < 360) return { dir: right, mode: 'normal', cut: tick === 300 ? 'R' : undefined }
    return { dir: { x: 0, z: 0 }, mode: 'normal' }
  }
  async function runSequence(steps: number[]) {
    const sim = await makeSim({ start: { x: -16, z: 0, facing: dir } })
    const rows: TraceRow[] = []
    let t = 0
    const advance = clock60(() => {
      if (t < 440) rows.push(sim.tick(intentAt(t++)))
    })
    let idx = 0
    while (rows.length < 440) advance(steps[idx++ % steps.length]!)
    sim.dispose()
    return rows
  }

  const ref = await runSequence([1 / 60])
  expect(await runSequence([1 / 30])).toEqual(ref)
  expect(await runSequence([1 / 120])).toEqual(ref)
  // Includes 100 ms long frames mixed with normal frames.
  expect(await runSequence([.1, 1 / 60, 1 / 60])).toEqual(ref)

  // Every applied impulse has a unique planId and never exceeds marker count.
  const applied = ref.filter(r => r.impulses > 0)
  expect(applied.length).toBeGreaterThan(0)
  expect(new Set(applied.map(r => r.planId)).size).toBe(applied.length)
  expect(ref.every(r => r.impulses <= r.markers)).toBe(true)
})

it('handles clip switches at -1, 0, +1 ticks around a marker, blend durations 80/140/250 ms, obstacles, and reset/resume', async () => {
  const dir = { x: 1, z: 0 }
  // 1. Switch mode/clip at -1, 0, +1 ticks around frame 22 marker across 80/140/250 ms blends.
  for (const blendSeconds of [.08, .14, .25]) {
    for (const offset of [-1, 0, 1]) {
      const sim = await makeSim({ start: { x: -14, z: 0, facing: dir }, blendSeconds })
      let markerTick = -1
      const rows: TraceRow[] = []
      for (let t = 0; t < 45; t++) {
        const phase = sim.cursor.cycles % 1
        if (markerTick < 0 && t > 10 && phase >= .45) markerTick = t + 1
        const mode = markerTick > 0 && t >= markerTick + offset ? 'sprint' : 'normal'
        rows.push(sim.tick({ dir, mode }))
      }
      const ids = rows.filter(r => r.impulses > 0).map(r => r.planId)
      expect(new Set(ids).size).toBe(ids.length)
      expect(rows.every(r => r.impulses <= 1)).toBe(true)
      sim.dispose()
    }
  }

  // 2. Obstacles cancel cleanly and log reasons without extra impulses.
  const sim = await makeSim({ start: { x: -10, z: 0, facing: dir } })
  for (let t = 0; t < 20; t++) sim.tick({ dir, mode: 'normal' })
  sim.obstacles.push({ ...origin(), x: sim.ball.x + .6, z: 0 })
  const afterBlock = sim.tick({ dir, mode: 'normal' })
  expect(afterBlock.owner).toBe('Free')
  expect(afterBlock.impulses).toBe(0)

  // 3. Reset returns to phase 0 and resuming after idle does not replay an old marker.
  sim.reset()
  expect(sim.cursor.action).toBe('Idle')
  expect(sim.cursor.cycles).toBe(0)
  const pausedRow = sim.tick({ dir: { x: 0, z: 0 }, mode: 'normal' })
  expect(pausedRow.markers).toBe(0)
  expect(pausedRow.impulses).toBe(0)
  const freeBall = { ...sim.ball }
  stepBall(freeBall)
  expect(sim.ball).toEqual(freeBall)
  sim.dispose()

  // 4. Ring buffer caps at 600 rows.
  const ring = createTraceBuffer(600)
  for (let i = 0; i < 750; i++) ring.push({ ...pausedRow, tick: i })
  expect(ring.length).toBe(600)
  expect(ring.latest()?.tick).toBe(749)
  ring.clear()
  expect(ring.length).toBe(0)
})
