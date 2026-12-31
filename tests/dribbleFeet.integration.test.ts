import { readFile } from 'node:fs/promises'
import { AnimationMixer, Vector3, type Object3D } from 'three'
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js'
import { beforeAll, expect, it } from 'vitest'
import { makeFeet } from '../client/src/dribble/feet.ts'
import { createSimulation } from '../client/src/dribble/simulation.ts'
import { parseMotion, type Foot, type MotionSet, type Surface } from '../shared/dribble/motion.ts'

let source: ArrayBuffer, set: MotionSet
const model = () => new GLTFLoader().parseAsync(source, '')
const sides = ['L', 'R'] as const
const forward = { x: 0, z: 1 }

beforeAll(async () => {
  // Use the prebuilt test fixture without competing for the lab's exclusive publication lock.
  const glb = await readFile('assets/cache/dribble/player.glb')
  source = glb.buffer.slice(glb.byteOffset, glb.byteOffset + glb.length)
  set = parseMotion(JSON.parse(await readFile('assets/cache/dribble/motion.json', 'utf8')))
})

function shoe(rig: Object3D, foot: Foot, surface: Surface = 'sole') {
  return rig.getObjectByName('Foot' + foot)!.localToWorld(new Vector3(...set.offsets[foot][surface]))
}

function leg(rig: Object3D, foot: Foot) {
  const position = (name: string) => rig.getObjectByName(name + foot)!.getWorldPosition(new Vector3())
  const hip = position('UpperLeg'), knee = position('LowerLeg'), ankle = position('Foot')
  const axis = ankle.clone().sub(hip).normalize()
  const bend = knee.clone().sub(hip).projectOnPlane(axis).normalize()
  return { thigh: hip.distanceTo(knee), shin: knee.distanceTo(ankle), bend }
}

it('reports the solved plants across a stride boundary and an Idle landing', async () => {
  const { scene, animations } = await model()
  const sim = createSimulation(scene, animations, set)
  const run = { mode: 'normal', dir: forward } as const
  const stop = { mode: 'normal', dir: { x: 0, z: 0 } } as const
  const plants = () => sides.map(foot => sim.isPlanted(foot))
  let ticks = 0
  while (sim.cursor.cycles < 8 / 44 && ticks < 30) {
    sim.tick(run)
    ticks++
  }
  expect(sim.cursor.cycles).toBeGreaterThanOrEqual(8 / 44)
  expect(plants()).toEqual([true, false])
  sim.tick(run)
  expect(plants()).toEqual([false, false])

  for (let i = ticks + 1; i < 31; i++) sim.tick(run)
  for (let i = 0; i < 30 && sim.cursor.action !== 'Idle'; i++) sim.tick(stop)
  expect(sim.cursor.action).toBe('Idle')
  expect(shoe(scene, 'L').y).toBeGreaterThan(.005)
  expect(plants()).toEqual([false, true])
  for (let i = 0; i < 20; i++) sim.tick(stop)
  expect(shoe(scene, 'L').y).toBeCloseTo(0, 4)
  expect(plants()).toEqual([true, true])
  sim.dispose()
})

it.each(['normal', 'close'] as const)('pins both soles through launch and steady %s strides', async mode => {
  const { scene, animations } = await model()
  const sim = createSimulation(scene, animations, set)
  for (let i = 0; i < 125; i++) sim.tick({ mode, dir: { x: 0, z: 0 } })
  const anchors: Partial<Record<Foot, Vector3>> = { L: shoe(scene, 'L') }
  const slips = { L: 0, R: 0 }, plants = { L: 0, R: 0 }, lows = { L: 0, R: 0 }
  for (let i = 0; i < 160; i++) {
    const phase = i === 0 ? 0 : sim.cursor.cycles % 1
    sim.tick({ mode, dir: forward })
    sim.render(.5)
    for (const foot of sides) {
      const p = shoe(scene, foot)
      const drawn = shoe(sim.view, foot)
      lows[foot] = Math.min(lows[foot], p.y, drawn.y)
      const start = foot === 'L' ? 0 : .5
      if (phase >= start && phase < start + 8 / 44) {
        if (!anchors[foot]) plants[foot]++
        const anchor = anchors[foot] ??= p
        slips[foot] = Math.max(slips[foot], p.distanceTo(anchor), Math.abs(p.y))
        expect(leg(scene, foot).bend.z).toBeGreaterThan(0)
      } else delete anchors[foot]
      sim.render(.5)
      expect(shoe(sim.view, foot).distanceTo(drawn)).toBeLessThan(1e-8)
      expect(shoe(scene, foot).distanceTo(p)).toBeLessThan(1e-8)
    }
  }
  for (const foot of sides) {
    expect(plants[foot]).toBeGreaterThanOrEqual(3)
    expect(slips[foot]).toBeLessThanOrEqual(.025)
    expect(lows[foot]).toBeGreaterThanOrEqual(-.005)
  }
  sim.dispose()
})

it.each([{ x: 1, z: 0 }, { x: -1, z: 0 }, { x: 0, z: -1 }])(
  'chooses a reachable first support while turning towards %o', async dir => {
    const { scene, animations } = await model()
    const sim = createSimulation(scene, animations, set)
    for (const mode of ['normal', 'close'] as const) {
      sim.reset()
      const anchors = { L: shoe(scene, 'L'), R: shoe(scene, 'R') }
      sim.tick({ mode, dir })
      const first = sim.hits[0]!
      const support = first.touch.foot === 'R' ? 'L' : 'R'
      expect(first.fraction).toBe(0)
      while (sim.cursor.cycles < first.at + 8 / 44) {
        sim.tick({ mode, dir })
        expect(shoe(scene, support).distanceTo(anchors[support])).toBeLessThanOrEqual(.025)
      }
    }
    sim.dispose()
  })

it.each(['normal', 'close'] as const)('keeps the %s outer support reachable on a delayed turn', async mode => {
  const { scene, animations } = await model()
  const sim = createSimulation(scene, animations, set)
  for (const delay of [1, 26, 49]) {
    for (const dir of [{ x: -1, z: 0 }, { x: Math.SQRT1_2, z: -Math.SQRT1_2 }]) {
      sim.reset()
      const anchors: Partial<Record<Foot, Vector3>> = { L: shoe(scene, 'L') }
      let slip = 0
      let reachable = true
      for (let i = 0; i < delay + 45; i++) {
        const phase = sim.cursor.cycles % 1
        sim.tick({ mode, dir: i < delay ? forward : dir })
        for (const foot of sides) {
          const start = foot === 'L' ? 0 : .5
          if (phase >= start && phase < start + 8 / 44) {
            const p = shoe(scene, foot)
            const anchor = anchors[foot] ??= p
            slip = Math.max(slip, p.distanceTo(anchor))
            reachable &&= sim.supportReachable
          } else delete anchors[foot]
        }
      }
      expect(slip).toBeLessThanOrEqual(.025)
      expect(reachable).toBe(true)
      expect(sim.runner.facing.x).toBeCloseTo(dir.x, 5)
      expect(sim.runner.facing.z).toBeCloseTo(dir.z, 5)
    }
  }
  sim.dispose()
})

it('keeps a diagonal heading while braking on a planted foot', async () => {
  const { scene, animations } = await model()
  const sim = createSimulation(scene, animations, set)
  for (let i = 0; i < 60; i++) sim.tick({ mode: 'close', dir: { x: -Math.SQRT1_2, z: -Math.SQRT1_2 } })
  const heading = sim.runner.facing
  for (let i = 0; i < 10; i++) sim.tick({ mode: 'close', dir: { x: 0, z: 0 } })
  expect(sim.runner.facing.x).toBeCloseTo(heading.x, 5)
  expect(sim.runner.facing.z).toBeCloseTo(heading.z, 5)
  expect(sim.cursor.action).toBe('Idle')
  sim.dispose()
})

it('solves fractional samples on a copy without moving the anchor or advancing release', async () => {
  const { scene, animations } = await model()
  const reference = await model()
  const probe = structuredClone(set)
  // Probe the locked foot, then the four-tick release, with extra samples inside each tick.
  probe.clips.Dribble.contacts = [.10, .101, .215, .217].map(phase =>
    ({ phase, foot: 'L', surface: 'sole', shoe: [0, 0, 0] }))
  const sim = createSimulation(scene, animations, probe)
  const control = createSimulation(reference.scene, reference.animations, set)
  sim.ball.x = control.ball.x = 2 // Compare unassisted strides with different marker sets.
  const anchor = shoe(scene, 'L')
  let samples = 0
  for (let i = 0; i < 20; i++) {
    const intent = { mode: 'normal', dir: forward } as const
    sim.tick(intent)
    control.tick(intent)
    for (const hit of sim.hits) {
      samples++
      expect(hit.fraction).toBeGreaterThan(0)
      if (hit.at < .18) expect(hit.actual.distanceTo(anchor)).toBeLessThan(.00001)
      else {
        control.render(hit.fraction)
        expect(hit.actual.distanceTo(shoe(control.view, 'L'))).toBeLessThan(.00001)
      }
    }
    expect(shoe(scene, 'L').distanceTo(shoe(reference.scene, 'L'))).toBeLessThan(.00001)
  }
  expect(samples).toBe(4)
  sim.dispose()
  control.dispose()
})

it('rejects an anatomically unreachable goal inside the correction budget', async () => {
  const { scene } = await model()
  const feet = makeFeet(scene, set)
  const before = shoe(scene, 'R', 'inside')
  // The bind pose is almost straight. A lateral move fits the budget but exceeds chain length.
  const point = before.clone().add(new Vector3(-.07, 0, 0)).toArray()
  const cursor = { action: 'Dribble', epoch: 1, cycles: .3 } as const
  expect(feet.solve(cursor, { foot: 'R', surface: 'inside', point })).toBe(false)
  expect(shoe(scene, 'R', 'inside').distanceTo(before)).toBeLessThan(.00001)
})

it.each([['normal', 31], ['close', 38], ['normal', 9], ['close', 10]] as const)(
  'lands both feet in Idle after %s running for %i ticks', async (mode, steps) => {
    const { scene, animations } = await model()
    const sim = createSimulation(scene, animations, set)
    for (let i = 0; i < steps; i++) sim.tick({ mode, dir: forward })
    const idle = { mode, dir: { x: 0, z: 0 } } as const
    for (let i = 0; i < 30; i++) sim.tick(idle)
    const anchors = { L: shoe(scene, 'L'), R: shoe(scene, 'R') }
    for (let i = 0; i < 125; i++) {
      sim.tick(idle)
      for (const foot of sides) {
        const p = shoe(scene, foot)
        expect(Math.abs(p.y)).toBeLessThan(.005)
        expect(p.distanceTo(anchors[foot])).toBeLessThan(.025)
      }
    }
    sim.dispose()
  })

it.each(sides)('reaches with %s in world space, preserving the support and restoring the unmodified pose', async foot => {
  const { scene, animations } = await model()
  const feet = makeFeet(scene, set)
  const bind = leg(scene, foot)
  const mixer = new AnimationMixer(scene)
  mixer.clipAction(animations.find(c => c.name === 'Dribble')!).play()
  const cycles = foot === 'R' ? 0 : .5
  mixer.setTime(cycles * 44 / 60)
  const cursor = { action: 'Dribble', epoch: 1, cycles } as const
  const support = foot === 'R' ? 'L' : 'R'
  scene.rotation.y = 1.2
  scene.position.set(1, 0, 2)
  const planted = shoe(scene, support)
  feet.solve(cursor)
  feet.restore()
  scene.position.x += .05
  const original = shoe(scene, foot, 'inside')
  const point = original.clone().add(new Vector3(.03, .015, -.02)).toArray()
  expect(feet.solve(cursor, { foot, surface: 'inside', point })).toBe(true)
  expect(shoe(scene, foot, 'inside').distanceTo(new Vector3(...point))).toBeLessThan(.0001)
  expect(shoe(scene, support).distanceTo(planted)).toBeLessThan(.0001)
  const after = leg(scene, foot)
  expect(Math.abs(after.thigh - bind.thigh)).toBeLessThan(.0001)
  expect(Math.abs(after.shin - bind.shin)).toBeLessThan(.0001)
  feet.restore()
  expect(shoe(scene, foot, 'inside').distanceTo(original)).toBeLessThan(.00001)
  for (const dx of [.081, 5]) {
    const goal = original.clone().add(new Vector3(dx, 0, 0))
    expect(feet.solve(cursor, { foot, surface: 'inside', point: goal.toArray() })).toBe(false)
    expect(new Vector3(...feet.read(foot, 'inside')).distanceTo(original)).toBeLessThan(.00001)
    feet.restore()
  }
  expect(feet.solve(cursor, { foot: support, surface: 'sole', point: planted.clone().setY(.02).toArray() })).toBe(false)
  expect(shoe(scene, support).distanceTo(planted)).toBeLessThan(.0001)
})

it('keeps a shared anchor across blend, lets go over four ticks, and discards it on reset', async () => {
  const { scene, animations } = await model()
  const feet = makeFeet(scene, set)
  const mixer = new AnimationMixer(scene)
  mixer.clipAction(animations.find(c => c.name === 'Idle')!).play()
  mixer.setTime(0)
  const plant = { action: 'Dribble', epoch: 1, cycles: 0 } as const
  const start = shoe(scene, 'L')
  feet.solve({ action: 'Idle', epoch: 0, cycles: .99 })
  feet.restore()
  scene.position.z += .04
  feet.solve(plant)
  expect(shoe(scene, 'L').distanceTo(start)).toBeLessThan(.0001)
  for (let i = 1; i <= 4; i++) {
    feet.restore()
    feet.solve({ ...plant, cycles: (7 + i) / 44 })
    expect(shoe(scene, 'L').z - start.z).toBeCloseTo(.01 * i, 4)
  }
  feet.restore()
  feet.solve(plant)
  feet.reset()
  scene.position.z += .02
  feet.solve(plant)
  expect(shoe(scene, 'L').z - start.z).toBeCloseTo(.06, 4)
})
