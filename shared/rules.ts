import { cancelPowerBar } from './shots.ts'
import { HZ, type Team } from './physics.ts'
import { restart, stepSquads, type Controls, type Practice } from './training.ts'

export const MATCH_DURATION = 240 * HZ
export const COUNTDOWN = 3 * HZ
export const RESULTS = 10 * HZ
export type Phase = 'countdown' | 'live' | 'goldenGoal' | 'result'
export interface MatchClock {
  phase: Phase
  remaining: number
  overtimeTicks: number
  kickoff: Team
}

export function matchClock(): MatchClock {
  return { phase: 'countdown', remaining: COUNTDOWN, overtimeTicks: 0, kickoff: 0 }
}

export function liveHalf(clock: MatchClock) {
  return clock.phase === 'live' || clock.phase === 'goldenGoal'
}

export function winner([home, away]: [number, number]): Team | null {
  return home === away ? null : home > away ? 0 : 1
}

function finishMatch(clock: MatchClock, state: Practice) {
  clock.phase = 'result'
  clock.remaining = RESULTS
  state.setPiece = undefined
  state.heldBy = -1
  state.pause = 0
  const won = winner(state.score)
  for (const p of state.players) {
    cancelPowerBar(p, false)
    p.swing = undefined
    p.windup = p.charge = p.vx = p.vz = p.recovery = p.burst = 0
    p.animation = won === p.team ? 'celebrate' : 'idle'
  }
  state.ball.vx = state.ball.vz = 0
  state.effect = undefined
}

/** One authoritative 60 Hz tick. Single 4-minute period followed by Golden Goal if tied. */
export function stepMatch(clock: MatchClock, state: Practice, commands: readonly (Controls | undefined)[]) {
  if (clock.phase === 'result' && clock.remaining === 0) return
  if (liveHalf(clock) && !state.pause) {
    stepSquads(state, commands)
    if (state.scorer !== undefined) clock.kickoff = state.scorer === 0 ? 1 : 0
    if (clock.phase === 'goldenGoal') clock.overtimeTicks++
  } else if (state.pause && --state.pause === 0 && clock.phase !== 'result') {
    if (clock.phase === 'goldenGoal' && state.score[0] !== state.score[1]) {
      finishMatch(clock, state)
      return
    }
    restart(state, clock.kickoff)
  }
  if (clock.phase === 'goldenGoal') return
  if (--clock.remaining) return
  switch (clock.phase) {
    case 'countdown':
      clock.phase = 'live'
      clock.remaining = MATCH_DURATION
      break
    case 'live':
      if (state.score[0] !== state.score[1]) {
        finishMatch(clock, state)
      } else {
        clock.phase = 'goldenGoal'
        clock.remaining = 0
        clock.overtimeTicks = 0
        if (!state.pause) restart(state, clock.kickoff)
      }
      break
  }
}
