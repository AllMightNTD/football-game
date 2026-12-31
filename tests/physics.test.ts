import { timings } from '../shared/shots.ts'
import { describe, expect, it } from 'vitest'
import {
  BALL, DT, END, HZ, MAX_KICK_SPEED, MOUTH, PLAYER, SIDE, fixedClock,
  goal, origin, pitch, shotSpeed, speed, stepBall,
} from '../shared/physics.ts'
import { neutral, practice, stepPractice } from '../shared/training.ts'
import { inspectPitch } from '../server/blender/props.ts'
import { readFile } from 'node:fs/promises'

describe('rolling ball, contact and boundaries', () => {
  it('holds at rest and loses speed monotonically without reversing', () => {
    const ball = origin()
    for (let i = 0; i < HZ; i++) stepBall(ball)
    expect(ball).toEqual(origin())
    ball.vx = 10
    for (let i = 0; i < HZ*2; i++) {
      const before = speed(ball)
      stepBall(ball)
      expect(ball.vx).toBeGreaterThanOrEqual(0)
      expect(speed(ball)).toBeLessThanOrEqual(before)
    }
    expect(speed(ball)).toBe(0)
  })
  it('allows a partial crossing of the touchline without a bounce', () => {
    const ball = { x: 0, z: SIDE - BALL, vx: 12, vz: 12 }
    stepBall(ball)
    expect(ball.vx).toBeGreaterThan(11)
    expect(ball.vz).toBeGreaterThan(0)
    expect(ball.z).toBeLessThan(SIDE+BALL)
  })
  it('reflects maximum shots off all four posts', () => {
    for (const side of [-1,1]) for (const end of [-1,1]) {
      const b = { x: end*(END-.55), z: side*MOUTH, vx: end*MAX_KICK_SPEED, vz: 0 }
      expect(stepBall(b)).toBeUndefined()
      expect(b.vx*end).toBeLessThan(0)
      expect(Math.abs(b.x)).toBeLessThanOrEqual(END-BALL-pitch.post)
    }
  })
  it('detects full crossings within one substep even for fast shots', () => {
    for (let deg=0; deg<360; deg+=3) {
      const b = { x: 7, z: 7, vx: 90*Math.cos(deg), vz: 90*Math.sin(deg) }
      for (let i=0; i<160; i++) {
        if (stepBall(b) !== undefined) break
        if (Math.abs(b.z)>=SIDE+BALL || Math.abs(b.x)>=END+BALL) {
          expect(Math.abs(b.z)).toBeLessThanOrEqual(SIDE+BALL+pitch.post)
          expect(Math.abs(b.x)).toBeLessThanOrEqual(END+BALL+pitch.post)
          break
        }
      }
    }
  })
  it('transfers momentum to a ball and caps charge and shot speed', () => {
    const b = origin()
    stepBall(b,[{ ...origin(), vx: 5, x: -.5 }])
    expect(b.vx).toBeGreaterThan(5)
    expect(b.x).toBeCloseTo(BALL+PLAYER-.5)
    expect(shotSpeed(.5)).toBeLessThan(shotSpeed(1))
    expect(shotSpeed(1)).toBeLessThan(shotSpeed(2))
    expect(shotSpeed(2)).toBe(MAX_KICK_SPEED)
    b.vx = 100
    stepBall(b)
    expect(speed(b)).toBeLessThanOrEqual(MAX_KICK_SPEED)
  })
})

describe('training simulation', () => {
  it('requires a full crossing between the posts at either end', () => {
    expect(goal({ x: END, z: 0 })).toBeUndefined()
    expect(goal({ x: END+BALL-.001, z: 0 })).toBeUndefined()
    expect(goal({ x: END+BALL, z: MOUTH })).toBeUndefined()
    expect(goal({ x: END+BALL, z: 0 })).toBe(0)
    expect(goal({ x: -END-BALL, z: 0 })).toBe(1)
  })
  it('scores once, freezes for two seconds then resets to the centre', () => {
    const state = practice('striker')
    const idle = neutral()
    stepPractice(state, { ...idle, shoot: true })
    expect(state.players[2]!.animation).toBe('kick')
    for(let t=1;t<timings.tap.contact;t++) stepPractice(state,idle)
    expect(state.release?.kind).toBe('tap')
    state.ball.x=END+.1
    for (let i=0; i<180 && !state.pause; i++) stepPractice(state,idle)
    expect(state.score).toEqual([1,0])
    expect(state.pause).toBe(HZ*2)
    const from = state.players[2]!.x
    for (let i=1; i<2*HZ; i++) stepPractice(state, { ...idle, x: 1, shoot: true })
    expect(state.players[2]!.x).toBe(from)
    expect(state.pause).toBe(1)
    stepPractice(state,idle)
    expect(state.score).toEqual([1,0])
    expect(state.ball).toEqual(origin())
    expect(state.players).toEqual(practice('striker').players)
  })
  it('normalizes diagonal movement, sprints and respects player bounds', () => {
    const s = practice('striker')
    s.ball.x=6
    const dir = { ...neutral(), x: -1, z: -1 }
    for (let i=0; i<32; i++) stepPractice(s,dir)
    expect(speed(s.players[2]!)).toBeCloseTo(5.5)
    for (let i=0; i<32; i++) stepPractice(s,{ ...dir,sprint:true })
    expect(speed(s.players[2]!)).toBeCloseTo(7.8)
    for (let i=0; i<360; i++) stepPractice(s,{ ...dir,sprint:true })
    expect(speed(s.players[2]!)).toBe(0)
    expect(s.players[2]!.x).toBe(-END+PLAYER)
    expect(s.players[2]!.z).toBe(-SIDE+PLAYER)
  })
  it('dribbles and passes to a teammate, and cannot shoot remotely', () => {
    const s = practice('defender')
    s.kickoffLocked = false; s.kickoffTakerId = -1
    for (let i=0; i<26; i++) stepPractice(s,{ ...neutral(),x:1 })
    expect(s.ball.x).toBeGreaterThan(1)
    stepPractice(s,{ ...neutral(),pass:true })
    expect(s.ball.vx).toBeLessThan(0)
    expect(s.selected).not.toBe(2)
    s.ball = origin()
    stepPractice(s,{ ...neutral(),shoot:true })
    expect(speed(s.ball)).toBe(0)
  })
  it('runs identical input for 1000 ticks regardless of render frame cadence', () => {
    function play(fps: number) {
      const state = practice('striker', true)
      let count = 0
      const advance = fixedClock(() => {
        stepPractice(state,{...neutral(),x:1,z:Math.sin(count/85),sprint:count%70<35,shoot:count%120===23})
        count++
      })
      for (let i=0; i<fps*1000*DT; i++) advance(1/fps)
      expect(count).toBe(1000)
      return state
    }
    expect(play(30)).toEqual(play(60))
    expect(play(60)).toEqual(play(144))
  })
  it('ships a compressed pitch and instanced scenery that match physics dimensions', async () => {
    const file = await readFile('assets/props/hanoi.glb')
    inspectPitch(file)
    expect(() => inspectPitch(file.subarray(0,file.length-5))).toThrow()
  })
})
