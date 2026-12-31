import { cancelPowerBar } from './shots.ts'
import { HZ, type Team } from './physics.ts'
import { restart, stepSquads, type Controls, type Practice } from './training.ts'

export const HALF = 180 * HZ
export const COUNTDOWN = 3 * HZ
export const INTERVAL = 10 * HZ
export const RESULTS = 12 * HZ
export type Phase = 'countdown' | 'first' | 'interval' | 'second' | 'result'
export interface MatchClock {
  phase: Phase
  remaining: number
  firstHalf: [number, number]
  kickoff: Team
}

export function matchClock(): MatchClock {
  return { phase:'countdown', remaining:COUNTDOWN, firstHalf:[0,0], kickoff:0 }
}

export function liveHalf(clock: MatchClock) {
  return clock.phase === 'first' || clock.phase === 'second'
}

export function winner([red,blue]: [number,number]): Team | null {
  return red === blue ? null : red > blue ? 0 : 1
}

/** One authoritative 60 Hz tick. Celebrations count towards regulation time. */
export function stepMatch(clock: MatchClock, state: Practice, commands: readonly (Controls | undefined)[]) {
  if (clock.remaining === 0) return
  if (liveHalf(clock) && !state.pause) {
    stepSquads(state,commands)
    if (state.scorer !== undefined) clock.kickoff = state.scorer === 0 ? 1 : 0
  } else if (state.pause && --state.pause === 0 && clock.phase !== 'result') {
    restart(state,clock.kickoff)
  }
  if (--clock.remaining) return
  switch (clock.phase) {
    case 'countdown':
      clock.phase = 'first'
      clock.remaining = HALF
      break
    case 'first':
      clock.firstHalf = [...state.score]
      clock.phase = 'interval'
      clock.remaining = INTERVAL
      clock.kickoff = 1
      if (!state.pause) restart(state,1)
      break
    case 'interval':
      clock.phase = 'second'
      state.fouls=[0,0]
      clock.remaining = HALF
      break
    case 'second': {
      clock.phase = 'result'
      clock.remaining = RESULTS
      state.setPiece=undefined
      state.heldBy=-1
      const won = winner(state.score)
      for (const p of state.players) {
        cancelPowerBar(p, false)
        p.swing=undefined
        p.active = p.windup = p.charge = p.vx = p.vz = p.recovery = p.burst = 0
        p.animation = won === p.team ? 'celebrate' : 'idle'
      }
      state.ball.vx = state.ball.vz = 0
      state.effect = undefined
      break
    }
  }
}
