import { readFile } from 'node:fs/promises'
import { Vector3 } from 'three'
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js'
import { beforeAll, expect, it } from 'vitest'
import { createSimulation } from '../client/src/dribble/simulation.ts'
import { parseMotion, type MotionSet } from '../shared/dribble/motion.ts'
import { BALL, origin, stepBall } from '../shared/physics.ts'

let source: ArrayBuffer, set: MotionSet
beforeAll(async () => {
  const glb = await readFile('assets/cache/dribble/player.glb')
  source = glb.buffer.slice(glb.byteOffset, glb.byteOffset + glb.length)
  set = parseMotion(JSON.parse(await readFile('assets/cache/dribble/motion.json', 'utf8')))
})

const run = { dir: { x: 0, z: 1 }, mode: 'normal' } as const

async function simulation() {
  const { scene, animations } = await new GLTFLoader().parseAsync(source, '')
  return createSimulation(scene, animations, set)
}

it.each(['normal', 'close'] as const)('dribbles from rest with alternating real %s contacts and free rolls', async mode => {
  const sim = await simulation()
  const initial = { ...sim.ball }
  expect(initial.z).toBeCloseTo(.468, 3)
  expect(sim.owner).toBe('Free')
  for (let i = 0; i < 60; i++) sim.tick({ mode, dir: { x: 0, z: 0 } })
  expect(sim.ball).toEqual(initial)
  const pushes = []
  for (let i = 0; i < 210; i++) {
    const before = { ...sim.ball }, free = { ...before }
    stepBall(free)
    sim.tick({ ...run, mode })
    sim.render(1)
    const end = new Vector3(sim.ball.x, BALL, sim.ball.z)
    for (const foot of ['L', 'R'] as const) {
      const ankle = sim.view.getObjectByName('Foot' + foot)!
      // Measured inside and toe-box extremes of the exported boot shell.
      const inside = new Vector3(...set.offsets[foot].inside)
      const toeBox = new Vector3(foot === 'L' ? .047 : -.047, .183, .045)
      for (const p of [inside, toeBox]) {
        expect(ankle.localToWorld(p).distanceTo(end), 'tick ' + i).toBeGreaterThanOrEqual(BALL - .003)
      }
    }
    const hit = sim.hits[0]
    if (hit) {
      expect(sim.hits).toHaveLength(1)
      expect(hit.touch.foot).toBe(pushes.length % 2 ? 'L' : 'R')
      const centre = new Vector3(before.x, BALL, before.z).lerp(new Vector3(free.x, BALL, free.z), hit.fraction)
      expect(Math.abs(hit.actual.distanceTo(centre) - BALL)).toBeLessThanOrEqual(.025)
      expect(sim.ball.vz, 'tick ' + i).toBeGreaterThan(free.vz)
      expect(sim.supportReachable).toBe(true)
      pushes.push(i)
    } else expect(sim.ball).toEqual(free)
    expect(sim.owner, 'tick ' + i).toBe(pushes.length ? 'Controlled' : 'Receiving')
  }
  expect(pushes.length).toBeGreaterThanOrEqual(8)
  expect(pushes[0]).toBeGreaterThan(0)
  expect(pushes[0]).toBeLessThan(12)
  sim.reset()
  expect(sim.owner).toBe('Free')
  expect(sim.ball).toEqual(initial)
  sim.dispose()
})

it('restarts a cancelled preparation without moving the ball or waiting for separation', async () => {
  const sim = await simulation()
  const initial = { ...sim.ball }
  sim.tick(run)
  for (let i = 0; i < 20; i++) sim.tick({ ...run, dir: { x: 0, z: 0 } })
  expect(sim.ball).toEqual(initial)
  for (let i = 0; i < 14; i++) sim.tick(run)
  expect(sim.owner).toBe('Controlled')
  sim.dispose()
})

it('reaches the next reception when easing into close control partway through a stride', async () => {
  const sim = await simulation()
  for (let i = 0; i < 90; i++) {
    const free = { ...sim.ball }
    stepBall(free)
    sim.tick(i < 20 ? run : { ...run, mode: 'close' })
    if (i >= 20) expect(sim.owner, 'tick ' + i).toBe('Controlled')
    if (!sim.hits.length) expect(sim.ball).toEqual(free)
  }
  sim.dispose()
})

it('cancels the approach on obstruction and does not reclaim it as soon as the obstacle disappears', async () => {
  const sim = await simulation()
  for (let i = 0; i < 14; i++) sim.tick(run)
  expect(sim.owner).toBe('Controlled')
  sim.obstacles.push({ ...origin(), z: sim.ball.z + .85 })
  sim.tick(run)
  expect(sim.owner).toBe('Free')
  sim.obstacles.length = 0
  const free = { ...sim.ball }
  for (let i = 0; i < 60; i++) {
    sim.tick(run)
    stepBall(free)
    expect(sim.owner).toBe('Free')
    expect(sim.ball).toEqual(free)
  }
  sim.dispose()
})

it('keeps free flight and obstacle collisions after losing reach', async () => {
  const sim = await simulation()
  for (let i = 0; i < 16; i++) sim.tick(run)
  expect(sim.owner).toBe('Controlled')
  Object.assign(sim.ball, { x: 2, y: .1, vy: 1, vz: 5 })
  sim.obstacles.push({ ...origin(), x: 2, z: sim.ball.z + 1 })
  const free = { ...sim.ball }
  let bounced = false
  for (let i = 0; i < 60; i++) {
    sim.tick(run)
    stepBall(free, sim.obstacles)
    expect(sim.ball).toEqual(free)
    expect(sim.owner).toBe('Free')
    bounced ||= free.vz < 0
  }
  expect(bounced).toBe(true)
  sim.dispose()
})

it.each(['normal', 'close'] as const)('brakes at the touchline during a %s run and lets the ball roll on', async mode => {
  const sim = await simulation()
  let foot: 'L' | 'R' = 'R'
  for (let i = 0; i < 320; i++) {
    const free = { ...sim.ball }
    stepBall(free)
    sim.tick({ ...run, mode })
    if (sim.hits.length) foot = sim.hits[0]!.touch.foot
    if (sim.owner !== 'Free') continue
    expect(sim.ball).toEqual(free)
    expect(sim.ball.z).toBeGreaterThan(9)
    sim.render(1)
    const boot = sim.view.getObjectByName('Foot' + foot)!
    const p = boot.localToWorld(new Vector3(...set.offsets[foot].inside))
    expect(p.distanceTo(new Vector3(free.x, BALL, free.z))).toBeGreaterThanOrEqual(BALL - .003)
  }
  expect(sim.owner).toBe('Free')
  expect(sim.runner.vz).toBe(0)
  const stopped = sim.runner.z
  expect(stopped).toBeLessThan(sim.ball.z - .4)
  for (let i = 0; i < 90; i++) sim.tick({ mode, dir: { x: 0, z: -1 } })
  expect(sim.runner.z).toBeLessThan(stopped)
  sim.dispose()
})
