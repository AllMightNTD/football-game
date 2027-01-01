import { HZ, clamp, type Team } from './physics.ts'
import { TEAMWORK } from './tuning.ts'
import type { Practice } from './training.ts'

export function teamworkBoost(s: Practice, team: Team): boolean {
  return s.teamworkActive[team] > 0
}

export function addTeamwork(s: Practice, team: Team, amount: number): void {
  if (amount <= 0 || s.teamworkActive[team] > 0) return
  s.teamwork[team] = clamp(s.teamwork[team] + amount, 0, TEAMWORK.max)
}

export function activateTeamwork(s: Practice, team: Team): boolean {
  if (s.pause || s.setPiece || s.teamworkActive[team] > 0 || s.teamwork[team] < TEAMWORK.max) return false
  s.teamwork[team] = 0
  s.teamworkActive[team] = TEAMWORK.durationSec * HZ
  return true
}

export function stepTeamwork(s: Practice): void {
  if (s.teamworkActive[0] > 0) s.teamworkActive[0]--
  if (s.teamworkActive[1] > 0) s.teamworkActive[1]--
}
