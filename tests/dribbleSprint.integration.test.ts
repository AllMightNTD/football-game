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
import { parseMotion, type MotionSet } from '../shared/dribble/motion.ts'
import { chooseTransition } from '../shared/dribble/transitions.ts'
import { BALL, speed, stepBall } from '../shared/physics.ts'

let source: ArrayBuffer, set: MotionSet
beforeAll(async () => {
  const glb = await readFile('assets/cache/dribble/player.glb')
  source = glb.buffer.slice(glb.byteOffset, glb.byteOffset + glb.length)
  set = parseMotion(JSON.parse(await readFile('assets/cache/dribble/motion.json', 'utf8')))
})

const forward = { x: 1, z: 0 }
const normal = { dir: forward, mode: 'normal' } as const
const sprint = { dir: forward, mode: 'sprint' } as const

async function simulation(x = -14, facing = forward) {
  const { scene, animations } = await new GLTFLoader().parseAsync(source, '')
  return createSimulation(scene, animations, set, { start: { x, z: 0, facing } })
}

function advanceToDribbleFrame(sim: ReturnType<typeof createSimulation>, targetFrame: number) {
  // Reach steady Controlled Dribble first (steady 2.5 m/s is reached by tick 15).
  for (let i = 0; i < 22; i++) sim.tick(normal)
  expect(sim.owner).toBe('Controlled')
  expect(sim.cursor.action).toBe('Dribble')
  const targetPhase = targetFrame / 44
  for (let i = 0; i < 60; i++) {
    const phase = sim.cursor.cycles % 1
    if (Math.abs(phase - targetPhase) < .03 || (targetFrame === 0 && phase > .97)) return
    sim.tick(normal)
  }
  throw new Error('Could not reach Dribble frame ' + targetFrame)
}

it.each([0, 11, 21, 22, 33, 43])(
  'pushes once in SprintStart and chases into SprintDribble when pressing sprint at Dribble frame %i',
  async frame => {
    expect(typeof chooseTransition).toBe('function')
    const sim = await simulation()
    advanceToDribbleFrame(sim, frame)
    const keyTick = 0
    let ballAfterKey = { ...sim.ball }
    const freeAfterKey = { ...sim.ball }
    let startEntries = 0, startImpulses = 0
    let firstSprintTouchTick = -1, nextReceptionTick = -1
    let nextReceptionFoot: string | undefined
    let maxLead = 0, maxSlip = 0
    const anchors: Partial<Record<'L' | 'R', Vector3>> = {}
    let prevAction = sim.cursor.action
    let checkedPreMarker = false

    for (let t = 1; t <= 160; t++) {
      const before = { ...sim.ball }, free = { ...before }
      stepBall(free)
      sim.tick(sprint)
      if (sim.cursor.action === 'SprintStart' && prevAction !== 'SprintStart') startEntries++
      prevAction = sim.cursor.action

      if (!checkedPreMarker) {
        if (!sim.hits.length) {
          stepBall(freeAfterKey)
          ballAfterKey = { ...sim.ball }
        } else {
          checkedPreMarker = true
        }
      }

      const hit = sim.hits[0]
      if (hit && sim.ball.vx > free.vx + .01) {
        expect(sim.supportReachable, 'tick ' + t).toBe(true)
        if (sim.cursor.action === 'SprintStart') {
          startImpulses++
          if (firstSprintTouchTick < 0) firstSprintTouchTick = t
        } else if (firstSprintTouchTick > 0 && nextReceptionTick < 0 && sim.cursor.action === 'SprintDribble') {
          nextReceptionTick = t
          nextReceptionFoot = hit.touch.foot
        }
      }
      if (firstSprintTouchTick > 0 && nextReceptionTick < 0) {
        maxLead = Math.max(maxLead, sim.ball.x - sim.runner.x)
      }
      sim.render(1)
      for (const foot of ['L', 'R'] as const) {
        if (sim.isPlanted(foot)) {
          const sole = sim.view.getObjectByName('Foot' + foot)!.localToWorld(new Vector3(...set.offsets[foot].sole))
          const anchor = anchors[foot] ??= sole.clone()
          maxSlip = Math.max(maxSlip, sole.distanceTo(anchor))
        } else delete anchors[foot]
      }
    }

    expect(maxSlip).toBeLessThanOrEqual(.025)

    expect(ballAfterKey).toEqual(freeAfterKey)
    expect(startEntries).toBe(1)
    expect(startImpulses).toBe(1)
    expect(firstSprintTouchTick).toBeGreaterThan(keyTick)
    expect(nextReceptionTick).toBeGreaterThan(firstSprintTouchTick)
    expect(nextReceptionFoot).toBe('L')
    expect(nextReceptionTick - firstSprintTouchTick).toBeGreaterThanOrEqual(24)
    expect(nextReceptionTick - firstSprintTouchTick).toBeLessThanOrEqual(39)
    expect(maxLead).toBeGreaterThanOrEqual(.8)
    expect(maxLead).toBeLessThanOrEqual(1.8)
    expect(sim.cursor.action).toBe('SprintDribble')
    expect(speed(sim.runner)).toBeCloseTo(6, 2)
    sim.dispose()
  },
)

it.each([0, 11, 21, 22, 33, 43])(
  'releases sprint at frame %i without creating a spurious impulse on returning to Dribble',
  async frame => {
    const sim = await simulation()
    advanceToDribbleFrame(sim, 33)
    // Enter SprintStart and reach SprintDribble.
    for (let t = 0; t < 50 && sim.cursor.action !== 'SprintDribble'; t++) sim.tick(sprint)
    expect(sim.cursor.action).toBe('SprintDribble')
    // Advance to the requested phase within SprintDribble (mapped from 44-frame fraction).
    const releasePhase = frame / 44
    for (let t = 0; t < 80; t++) {
      if (Math.abs((sim.cursor.cycles % 1) - releasePhase) < .03) break
      sim.tick(sprint)
    }
    expect(sim.cursor.action).toBe('SprintDribble')
    // Release sprint back to normal dribble.
    let transitionTick = -1
    for (let t = 0; t < 60; t++) {
      const before = { ...sim.ball }, free = { ...before }
      stepBall(free)
      const prevAction = sim.cursor.action
      sim.tick(normal)
      if (prevAction === 'SprintDribble' && sim.cursor.action === 'Dribble') {
        transitionTick = t
        // No impulse may fire purely because of the SprintDribble -> Dribble transition.
        expect(sim.ball).toEqual(free)
      }
      if (!sim.hits.length) expect(sim.ball).toEqual(free)
    }
    expect(transitionTick).toBeGreaterThanOrEqual(0)
    expect(sim.cursor.action).toBe('Dribble')
    sim.dispose()
  },
)

it('supports WASD + Shift sprint input and allows sprinting without the ball', async () => {
  const sim = await simulation()
  const wasd = inputBuffer(defaults(true))
  wasd.down('KeyD') // +X forward
  for (let t = 0; t < 25; t++) sim.tick(wasd.sample(t, sim.runner.facing))
  expect(sim.owner).toBe('Controlled')
  wasd.down('ShiftLeft')
  let sawStart = false, sawSprint = false, startCount = 0, prev = sim.cursor.action
  for (let t = 25; t < 160; t++) {
    sim.tick(wasd.sample(t, sim.runner.facing))
    if (sim.cursor.action === 'SprintStart' && prev !== 'SprintStart') startCount++
    prev = sim.cursor.action
    sawStart ||= sim.cursor.action === 'SprintStart'
    sawSprint ||= sim.cursor.action === 'SprintDribble'
  }
  expect(sawStart).toBe(true)
  expect(sawSprint).toBe(true)
  expect(startCount).toBe(1)
  expect(speed(sim.runner)).toBeCloseTo(6, 2)

  // Sprinting without the ball (Free) still runs SprintDribble.
  sim.reset()
  sim.ball.z = 5
  for (let t = 0; t < 40; t++) sim.tick(sprint)
  expect(sim.owner).toBe('Free')
  expect(sim.cursor.action).toBe('SprintDribble')
  expect(speed(sim.runner)).toBeCloseTo(6, 2)
  sim.dispose()
})

it('cancels SprintStart before the L plant if sprint is released early, and keeps boot clear of ball', async () => {
  const sim = await simulation()
  advanceToDribbleFrame(sim, 35)
  // Step until SprintStart begins, then immediately release sprint before frame 4 (L plant).
  for (let t = 0; t < 40 && sim.cursor.action !== 'SprintStart'; t++) sim.tick(sprint)
  expect(sim.cursor.action).toBe('SprintStart')
  expect(sim.cursor.cycles).toBeLessThan(4 / 30)
  sim.tick(normal)
  expect(sim.cursor.action).toBe('Dribble')
  // Ball keeps rolling cleanly without clipping inside the boots.
  for (let t = 0; t < 30; t++) {
    sim.tick(normal)
    sim.render(1)
    const end = new Vector3(sim.ball.x, BALL, sim.ball.z)
    for (const foot of ['L', 'R'] as const) {
      const ankle = sim.view.getObjectByName('Foot' + foot)!
      const inside = new Vector3(...set.offsets[foot].inside)
      expect(ankle.localToWorld(inside).distanceTo(end)).toBeGreaterThanOrEqual(BALL - .005)
    }
  }
  sim.dispose()
})
