import { describe, expect, it } from 'vitest'
import { advanceCursor, scanTouches, selectCursor, type Cursor, type Hit } from '../shared/dribble/events.ts'
import type { ClipMeta, Contact } from '../shared/dribble/motion.ts'

const right: Contact = { phase: 0, foot: 'R', surface: 'inside', shoe: [-.12, .15, .35] }
const left: Contact = { phase: .5, foot: 'L', surface: 'inside', shoe: [.12, .15, .35] }
const contacts = [right, left]

describe('scanTouches', () => {
  it.each([30, 60, 120].flatMap(hz => [1, 1.25].map(rate => ({ hz, rate }))))(
    'finds each marker once over ten cycles at $hz Hz and $rate×', ({ hz, rate }) => {
      const step = rate * 60 / (44 * hz)
      const hits: Hit[] = []
      for (let i = 0; i * step < 10; i++) {
        hits.push(...scanTouches(i * step, Math.min(10, (i + 1) * step), contacts, true))
      }
      expect(hits.map(h => h.at)).toEqual(Array.from({ length: 20 }, (_, i) => i / 2))
    },
  )

  it('ignores later cycles in a one-shot', () => {
    expect(scanTouches(.5, 2.1, contacts, false).map(h => h.at)).toEqual([.5])
    expect(scanTouches(1, 2, contacts, false)).toEqual([])
  })

  it('includes the start, defers the end and crosses a seam in a long frame', () => {
    expect(scanTouches(0, .5, contacts, true).map(h => h.at)).toEqual([0])
    expect(scanTouches(.5, 1, contacts, true).map(h => h.at)).toEqual([.5])
    expect(scanTouches(.49, 1.01, contacts, true).map(h => h.at)).toEqual([.5, 1])
    expect(scanTouches(.5, .5, contacts, true)).toEqual([])
  })

  it('orders hits by time while preserving source indices and cycle numbers', () => {
    expect(scanTouches(.9, 2.1, [left, right], true)).toEqual([
      { cycle: 1, index: 1, at: 1, touch: right },
      { cycle: 1, index: 0, at: 1.5, touch: left },
      { cycle: 2, index: 1, at: 2, touch: right },
    ])
  })

  it('rejects loop windows outside a safe iteration range', () => {
    expect(() => scanTouches(0, Infinity, contacts, true)).toThrow(RangeError)
    expect(() => scanTouches(0, 1e12, contacts, true)).toThrow(RangeError)
  })
})

const dribble: ClipMeta = {
  schemaVersion: 1, clip: 'Dribble', loop: true, sourceFps: 60, startFrame: 0, endFrame: 44,
  referenceSpeedMps: 2.1, cycleDistanceM: 1.54, contacts,
  footLocks: [{ foot: 'L', startPhase: 0, endPhase: 8/44 }, { foot: 'R', startPhase: .5, endPhase: 30/44 }],
}
const sprintStart: ClipMeta = {
  ...dribble, clip: 'SprintStart', loop: false, endFrame: 30, referenceSpeedMps: 0, cycleDistanceM: 0,
  contacts: [{ ...right, phase: 12/30 }], footLocks: [{ foot: 'L', startPhase: 4/30, endPhase: 15/30 }],
}
const start: Cursor = { action: 'Dribble', epoch: 4, cycles: 0 }

describe('action cursor', () => {
  it.each([[1, 440], [1.25, 352]])('defers exact markers to the next 60 Hz tick at %s×', (rate, ticks) => {
    let cursor = start
    const times: number[] = []
    for (let i = 0; i < ticks; i++) {
      const { next, hits } = advanceCursor(cursor, 1/60, 44/60, rate, dribble)
      cursor = next
      for (const hit of hits) times.push(i)
    }
    expect(times).toEqual(Array.from({ length: 20 }, (_, i) => Math.floor(i * ticks / 20)))
    expect(cursor.cycles).toBe(10)
  })

  it('retains the elapsed cycles and epoch on rate changes', () => {
    const { next } = advanceCursor(start, 55/60, 44/60, 1, dribble)
    const current = selectCursor(next, 'Dribble', 0)
    expect(current.cycles).toBeCloseTo(1.25)
    const step = advanceCursor(current, 11/60, 44/60, 1.25, dribble)
    expect(step.next.epoch).toBe(4)
    expect(step.next.cycles).toBeCloseTo(1.5625)
    expect(step.hits.map(h => h.at)).toEqual([1.5])
  })

  it('leaves the initial marker pending while paused', () => {
    expect(advanceCursor(start, 1/60, 44/60, 0, dribble)).toEqual({ next: start, hits: [] })
    expect(advanceCursor(start, 0, 44/60, 1, dribble)).toEqual({ next: start, hits: [] })
    expect(advanceCursor(start, 1/60, 44/60, 1, dribble).hits.map(h => h.at)).toEqual([0])
  })

  it('transfers ownership at the chosen phase without replaying earlier touches', () => {
    const selected = selectCursor({ action: 'SprintStart', epoch: 5, cycles: .4 }, 'Dribble', .49)
    expect(selected).toEqual({ action: 'Dribble', epoch: 6, cycles: .49 })
    expect(() => advanceCursor(selected, 1/60, .5, 1, sprintStart)).toThrow()
    const { hits } = advanceCursor(selected, 1/60, 44/60, 1, dribble)
    expect(hits.map(h => h.touch.foot)).toEqual(['L'])
  })

  it('holds a one-shot at its end after a single contact', () => {
    let cursor = selectCursor(start, 'SprintStart', 0)
    for (let i = 0; i < 12; i++) {
      const step = advanceCursor(cursor, 1/60, .5, 1, sprintStart)
      expect(step.hits).toEqual([])
      cursor = step.next
    }
    expect(cursor.cycles).toBe(.4)
    const last = advanceCursor(cursor, 1, .5, 1, sprintStart)
    expect(last.hits.map(h => h.at)).toEqual([.4])
    expect(last.next).toEqual({ action: 'SprintStart', epoch: 5, cycles: 1 })
    expect(advanceCursor(last.next, .5, .5, 1, sprintStart)).toEqual({ next: last.next, hits: [] })
  })

  it('rejects invalid entry phases and invalid clip durations', () => {
    expect(() => selectCursor(start, 'SprintStart', 1)).toThrow(RangeError)
    expect(() => advanceCursor(start, 1/60, 0, 1, dribble)).toThrow(RangeError)
  })
})
