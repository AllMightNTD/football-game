import { readFile } from 'node:fs/promises'
import { Vector3 } from 'three'
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js'
import { beforeAll, expect, it } from 'vitest'
import { createSimulation } from '../client/src/dribble/simulation.ts'
const defaults = (wasd = false) => wasd ? {
  left: 'KeyA', up: 'KeyW', down: 'KeyS', right: 'KeyD', fast: 'ShiftLeft', shield: 'KeyE', feint: 'KeyV',
} : {
  left: 'ArrowLeft', up: 'ArrowUp', down: 'ArrowDown', right: 'ArrowRight', fast: 'KeyE', shield: 'KeyC', feint: 'ShiftLeft',
}
import { inputBuffer } from '../shared/dribble/intent.ts'
import { parseMotion, type Foot, type MotionSet } from '../shared/dribble/motion.ts'
import { canCut, cutExit } from '../shared/dribble/transitions.ts'
import { BALL, origin, stepBall } from '../shared/physics.ts'

let source: ArrayBuffer, set: MotionSet
beforeAll(async () => {
  const glb = await readFile('assets/cache/dribble/player.glb')
  source = glb.buffer.slice(glb.byteOffset, glb.byteOffset + glb.length)
  set = parseMotion(JSON.parse(await readFile('assets/cache/dribble/motion.json', 'utf8')))
})

async function simulation(x: number, facing: { x: number, z: number }) {
  const { scene, animations } = await new GLTFLoader().parseAsync(source, '')
  return createSimulation(scene, animations, set, { start: { x, z: 0, facing } })
}

function stabilize(sim: ReturnType<typeof createSimulation>, dir: { x: number, z: number }, targetFrame = 28) {
  for (let i = 0; i < 24; i++) sim.tick({ dir, mode: 'normal' })
  expect(sim.owner).toBe('Controlled')
  for (let i = 0; i < 60; i++) {
    if (Math.abs((sim.cursor.cycles % 1) - targetFrame / 44) < .03) return
    sim.tick({ dir, mode: 'normal' })
  }
}

it('computes 90-degree relative cut exits and screens support/reach in canCut', () => {
  expect(cutExit({ x: 1, z: 0 }, 'L')).toEqual({ x: 0, z: -1 })
  expect(cutExit({ x: 1, z: 0 }, 'R')).toEqual({ x: 0, z: 1 })
  expect(cutExit({ x: -1, z: 0 }, 'L')).toEqual({ x: 0, z: 1 })
  expect(cutExit({ x: -1, z: 0 }, 'R')).toEqual({ x: 0, z: -1 })
  expect(canCut('L', 'L', { ...origin(), x: .5 }, [.32, BALL, .12])).toBe(true)
  expect(canCut('L', 'R', { ...origin(), x: .5 }, [.32, BALL, .12])).toBe(false)
  expect(canCut('L', 'L', { ...origin(), x: 2.5 }, [.32, BALL, .12])).toBe(false)
  expect(canCut('L', 'L', { ...origin(), x: .5, y: .2 }, [.32, BALL, .12])).toBe(false)
})

it.each([['L', 'R', -1], ['R', 'L', 1]] as const)(
  'plants %s, cuts with %s inside and exits along sign %i from +X heading',
  async (side, foot, sign) => {
    const dir = { x: 1, z: 0 }
    const sim = await simulation(-8, dir)
    stabilize(sim, dir, side === 'L' ? 28 : 6)
    const cutAction = side === 'L' ? 'CutLeft' : 'CutRight'
    const exitDir = cutExit(dir, side)

    let plant: Foot | undefined
    let contact: { foot: Foot, surface: string } | undefined
    let beforeMarker = { ...sim.ball }
    const freeBeforeMarker = { ...sim.ball }
    let afterMarker = { ...sim.ball }
    let impulses = 0, cutTicks = 0, maxSlip = 0
    let anchor: Vector3 | undefined

    // Send one-shot cut command, then hold exit direction.
    for (let t = 0; t < 80; t++) {
      const before = { ...sim.ball }, free = { ...before }
      stepBall(free)
      sim.tick({ dir: t === 0 ? exitDir : exitDir, mode: 'normal', cut: t === 0 ? side : undefined })
      if (sim.cursor.action === cutAction) {
        cutTicks++
        if (sim.isPlanted(side)) {
          plant = side
          sim.render(1)
          const sole = sim.view.getObjectByName('Foot' + side)!.localToWorld(new Vector3(...set.offsets[side].sole))
          anchor ??= sole.clone()
          maxSlip = Math.max(maxSlip, sole.distanceTo(anchor))
        }
        if (!contact && !sim.hits.length) {
          stepBall(freeBeforeMarker)
          beforeMarker = { ...sim.ball }
        }
        if (sim.hits.length) {
          contact = { foot: sim.hits[0]!.touch.foot, surface: sim.hits[0]!.touch.surface }
          if (Math.hypot(sim.ball.vx - free.vx, sim.ball.vz - free.vz) > .05) {
            impulses++
            afterMarker = { ...sim.ball }
          }
        }
      }
      if (!sim.hits.length) expect(sim.ball).toEqual(free)
    }

    expect(cutTicks).toBeGreaterThanOrEqual(30)
    expect(plant).toBe(side)
    expect(contact).toMatchObject({ foot, surface: 'inside' })
    expect(beforeMarker).toEqual(freeBeforeMarker)
    expect(Math.sign(afterMarker.vz)).toBe(sign)
    expect(impulses).toBe(1)
    expect(maxSlip).toBeLessThanOrEqual(.025)
    expect(sim.cursor.action).toBe('Dribble')
    expect(sim.owner).toBe('Controlled')
    // Runner turned to follow the exit heading.
    expect(sim.runner.facing.z * sign).toBeGreaterThan(.95)
    sim.dispose()
  },
)

it.each([['L', 'R', 1], ['R', 'L', -1]] as const)(
  'mirrors Z velocity sign when cutting %s from -X heading',
  async (side, foot, sign) => {
    const dir = { x: -1, z: 0 }
    const sim = await simulation(8, dir)
    stabilize(sim, dir, side === 'L' ? 28 : 6)
    const cutAction = side === 'L' ? 'CutLeft' : 'CutRight'
    const exitDir = cutExit(dir, side)
    let impulses = 0, vzAfter = 0, touchedFoot: Foot | undefined

    for (let t = 0; t < 60; t++) {
      const free = { ...sim.ball }
      stepBall(free)
      sim.tick({ dir: exitDir, mode: 'normal', cut: t === 0 ? side : undefined })
      if (sim.cursor.action === cutAction && sim.hits.length) {
        touchedFoot = sim.hits[0]!.touch.foot
        if (Math.hypot(sim.ball.vx - free.vx, sim.ball.vz - free.vz) > .05) {
          impulses++
          vzAfter = sim.ball.vz
        }
      }
    }
    expect(touchedFoot).toBe(foot)
    expect(impulses).toBe(1)
    expect(Math.sign(vzAfter)).toBe(sign)
    sim.dispose()
  },
)

it('allows cancelling before frame 8, locks cut from frame 8, and misses cleanly if ball moves away at frame 15', async () => {
  const dir = { x: 1, z: 0 }
  // 1. Cancel before frame 8 (at frame 7) by reversing direction.
  const simCancel = await simulation(-8, dir)
  stabilize(simCancel, dir, 28)
  const leftDir = cutExit(dir, 'L')
  const rightDir = cutExit(dir, 'R')
  simCancel.tick({ dir: leftDir, mode: 'normal', cut: 'L' })
  expect(simCancel.cursor.action).toBe('CutLeft')
  for (let t = 1; t < 7; t++) simCancel.tick({ dir: leftDir, mode: 'normal' })
  expect(simCancel.cursor.action).toBe('CutLeft')
  // Frame 7 (< 8): switch direction -> cancels CutLeft before plant lock.
  simCancel.tick({ dir: rightDir, mode: 'normal' })
  expect(simCancel.cursor.action).not.toBe('CutLeft')
  simCancel.dispose()

  // 2. Lock from frame 8: switching directions at frames 8 & 9 cannot cancel or re-trigger cut.
  const simLock = await simulation(-8, dir)
  stabilize(simLock, dir, 28)
  simLock.tick({ dir: leftDir, mode: 'normal', cut: 'L' })
  for (let t = 1; t < 8; t++) simLock.tick({ dir: leftDir, mode: 'normal' })
  expect(simLock.cursor.action).toBe('CutLeft')
  simLock.tick({ dir: rightDir, mode: 'normal', cut: 'R' })
  expect(simLock.cursor.action).toBe('CutLeft')
  simLock.tick({ dir: rightDir, mode: 'normal', cut: 'R' })
  expect(simLock.cursor.action).toBe('CutLeft')
  simLock.dispose()

  // 3. Move ball 2m away at frame 15 -> 0 impulses, loses control, body finishes recovery.
  const simMiss = await simulation(-8, dir)
  stabilize(simMiss, dir, 28)
  simMiss.tick({ dir: leftDir, mode: 'normal', cut: 'L' })
  for (let t = 1; t < 15; t++) simMiss.tick({ dir: leftDir, mode: 'normal' })
  simMiss.ball.x += 2
  let impulses = 0
  for (let t = 15; t < 40; t++) {
    const free = { ...simMiss.ball }
    stepBall(free)
    simMiss.tick({ dir: leftDir, mode: 'normal' })
    if (simMiss.cursor.action === 'CutLeft' && Math.hypot(simMiss.ball.vx - free.vx, simMiss.ball.vz - free.vz) > .01) {
      impulses++
    }
  }
  expect(impulses).toBe(0)
  expect(simMiss.owner).toBe('Free')
  expect(simMiss.cursor.action).toBe('Dribble')

  // 4. Reset / blur leaves no buffered cut command.
  const buf = inputBuffer(defaults(false))
  buf.down('ShiftLeft')
  buf.down('ArrowUp')
  buf.clear()
  simMiss.reset()
  const intent = buf.sample(1, simMiss.runner.facing)
  expect(intent.cut).toBeUndefined()
  expect(simMiss.cursor.action).toBe('Idle')
  simMiss.dispose()
})
