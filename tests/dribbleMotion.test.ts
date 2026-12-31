import { describe, expect, it } from 'vitest'
import { parseMotion, phaseOf, type Contact, type Foot, type MotionSet } from '../shared/dribble/motion.ts'

function touch(foot: Foot, phase: number): Contact {
  return { foot, phase, surface: 'inside', shoe: [foot === 'L' ? .12 : -.12, .15, .35] }
}

function lock(foot: Foot, startPhase: number, endPhase: number) {
  return { foot, startPhase, endPhase }
}

function validSet(): MotionSet {
  const base = { schemaVersion: 1, sourceFps: 60, startFrame: 0 } as const
  const once = { ...base, loop: false, referenceSpeedMps: 0, cycleDistanceM: 0 }
  return {
    schemaVersion: 1,
    clips: {
      Idle: {
        ...base, clip: 'Idle', loop: true, endFrame: 120, referenceSpeedMps: 0, cycleDistanceM: 0,
        contacts: [], footLocks: [lock('L', 0, 1), lock('R', 0, 1)],
      },
      Dribble: {
        ...base, clip: 'Dribble', loop: true, endFrame: 44, referenceSpeedMps: 2.1, cycleDistanceM: 1.54,
        contacts: [touch('R', 0), touch('L', .5)], footLocks: [lock('L', 0, 8/44), lock('R', .5, 30/44)],
      },
      SprintStart: {
        ...once, clip: 'SprintStart', endFrame: 30,
        contacts: [touch('R', 12/30)], footLocks: [lock('L', 4/30, 15/30)],
      },
      SprintDribble: {
        ...base, clip: 'SprintDribble', loop: true, endFrame: 60, referenceSpeedMps: 6, cycleDistanceM: 6,
        contacts: [touch('R', 0), touch('L', .5)], footLocks: [lock('L', 0, 6/60), lock('R', .5, 36/60)],
      },
      CutLeft: {
        ...once, clip: 'CutLeft', endFrame: 36,
        contacts: [touch('R', 16/36)], footLocks: [lock('L', 8/36, 22/36)],
      },
      CutRight: {
        ...once, clip: 'CutRight', endFrame: 36,
        contacts: [touch('L', 16/36)], footLocks: [lock('R', 8/36, 22/36)],
      },
    },
    offsets: {
      L: { inside: [-.04, 0, .1], outside: [.04, 0, .1], toe: [0, 0, .18], sole: [0, -.05, 0] },
      R: { inside: [.04, 0, .1], outside: [-.04, 0, .1], toe: [0, 0, .18], sole: [0, -.05, 0] },
    },
  }
}

describe('six-action motion data', () => {
  it('normalizes NLA frames and rejects a duplicated end-of-loop marker', () => {
    expect([1, 23, 45].map(f => phaseOf(f, 1, 45))).toEqual([0, .5, 1])
    const set = validSet()
    expect(parseMotion(set).clips.Dribble.cycleDistanceM).toBe(1.54)
    set.clips.Dribble.contacts[1]!.phase = 1
    expect(() => parseMotion(set)).toThrow(/Dribble.*contacts.*phase/)
  })

  it('rejects empty, reversed and non-finite frame ranges', () => {
    expect(() => phaseOf(1, 1, 1)).toThrow()
    expect(() => phaseOf(1, 2, 1)).toThrow()
    expect(() => phaseOf(1, 0, Infinity)).toThrow()
    expect(() => phaseOf(NaN, 0, 44)).toThrow()
    const set = validSet()
    set.clips.CutLeft.endFrame = 0
    expect(() => parseMotion(set)).toThrow(/CutLeft.*endFrame/)
  })

  it('requires exactly six matching action names and versioned 60 fps metadata', () => {
    const set = validSet()
    const clips = set.clips
    expect(() => parseMotion({ ...set, schemaVersion: 2 })).toThrow(/schemaVersion/)
    for (const invalid of [
      { CutLeft: undefined }, { Extra: clips.Idle }, { CutRight: clips.CutLeft },
      { Idle: { ...clips.Idle, sourceFps: 24 } }, { SprintStart: { ...clips.SprintStart, schemaVersion: 2 } },
    ]) expect(() => parseMotion({ ...set, clips: { ...clips, ...invalid } })).toThrow(/clips/)
  })

  it('checks loop mode and requires a positive stride and reference speed for moving loops', () => {
    for (const invalid of [{ loop: false }, { referenceSpeedMps: 0 }, { cycleDistanceM: 0 }]) {
      const set = validSet()
      Object.assign(set.clips.SprintDribble, invalid)
      expect(() => parseMotion(set)).toThrow(/SprintDribble/)
    }
    const set = validSet()
    set.clips.SprintStart.loop = true
    expect(() => parseMotion(set)).toThrow(/SprintStart.*loop/)
  })

  it('requires both feet, every shoe surface and finite triples', () => {
    const set = validSet()
    const { L, R } = set.offsets
    for (const offsets of [{ L }, { L, R: { ...R, toe: undefined } }, { L: { ...L, sole: [0, 0] }, R }]) {
      expect(() => parseMotion({ ...set, offsets })).toThrow(/offsets/)
    }
    set.offsets.L.inside[1] = Infinity
    expect(() => parseMotion(set)).toThrow(/offsets.*L.*inside/)
    const cut = validSet()
    cut.clips.CutRight.contacts[0]!.shoe[2] = NaN
    expect(() => parseMotion(cut)).toThrow(/CutRight.*contacts.*shoe/)
  })

  it.each([[.7, .3], [.5, .5], [-.1, .4]])('rejects invalid contact phases %s, %s', (r, l) => {
    const set = validSet()
    set.clips.Dribble.contacts = [touch('R', r), touch('L', l)]
    expect(() => parseMotion(set)).toThrow(/Dribble.*contacts.*phase/)
  })

  it('requires alternating feet and the correct foot for each cut', () => {
    const set = validSet()
    set.clips.Dribble.contacts.pop()
    expect(() => parseMotion(set)).toThrow(/Dribble.*contacts/)
    set.clips.Dribble.contacts.push(touch('R', .5))
    expect(() => parseMotion(set)).toThrow(/Dribble.*contacts.*foot/)
    const cut = validSet()
    cut.clips.CutRight.contacts[0]!.foot = 'R'
    expect(() => parseMotion(cut)).toThrow(/CutRight.*contacts/)
  })

  it('splits a wrapped plant at the loop seam without changing the source', () => {
    const set = validSet()
    set.clips.Dribble.footLocks[0] = lock('L', .9, .2)
    const parsed = parseMotion(set)
    expect(parsed.clips.Dribble.footLocks.filter(l => l.foot === 'L')).toEqual([
      lock('L', .9, 1), lock('L', 0, .2),
    ])
    expect(set.clips.Dribble.footLocks[0]).toEqual(lock('L', .9, .2))
    expect(parseMotion(parsed)).toEqual(parsed)
    set.clips.Dribble.footLocks[0] = lock('L', .9, 0)
    expect(parseMotion(set).clips.Dribble.footLocks).toEqual([lock('L', .9, 1), lock('R', .5, 30/44)])
  })

  it('rejects unpaired, zero-length, out-of-range and overlapping plants on the same foot', () => {
    const set = validSet()
    const clip = set.clips.Dribble
    for (const invalid of [
      { foot: 'L', startPhase: 0 }, lock('L', .2, .2), lock('L', -.1, .3), lock('L', .9, 1.1),
      lock('L', .1, .3), lock('L', .9, .1),
    ]) {
      const Dribble = { ...clip, footLocks: [...clip.footLocks, invalid] }
      expect(() => parseMotion({ ...set, clips: { ...set.clips, Dribble } })).toThrow(/Dribble.*footLocks/)
    }
  })

  it('requires the support foot and disallows wrapping in a one-shot', () => {
    for (const locks of [[], [lock('R', .2, .6)], [lock('L', .8, .2)]]) {
      const set = validSet()
      set.clips.CutLeft.footLocks = locks
      expect(() => parseMotion(set)).toThrow(/CutLeft.*footLocks/)
    }
  })
})
