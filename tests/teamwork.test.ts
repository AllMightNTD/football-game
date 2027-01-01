import { describe, expect, it } from 'vitest'
import { HZ, OUTFIELD_COUNT, TEAM_OUTFIELD, keeperIndex, speed } from '../shared/physics.ts'
import { TEAMWORK } from '../shared/tuning.ts'
import { addTeamwork, activateTeamwork, stepTeamwork, teamworkBoost } from '../shared/teamwork.ts'
import { neutral, practice, stepPractice } from '../shared/training.ts'

describe('Volta 5v5 squad and Teamwork Gauge', () => {
  it('initializes 10 players (4v4 outfield + 2 AI keepers) with default Home ST slot 3', () => {
    const s = practice('striker', true)
    expect(s.players).toHaveLength(10)
    expect(s.players.slice(0, TEAM_OUTFIELD).every(p => p.team === 0 && !p.keeper)).toBe(true)
    expect(s.players.slice(TEAM_OUTFIELD, OUTFIELD_COUNT).every(p => p.team === 1 && !p.keeper)).toBe(true)
    expect(s.players[keeperIndex(0)]!.keeper).toBeDefined()
    expect(s.players[keeperIndex(0)]!.team).toBe(0)
    expect(s.players[keeperIndex(1)]!.keeper).toBeDefined()
    expect(s.players[keeperIndex(1)]!.team).toBe(1)
    expect(s.selected).toBe(3)
    expect(s.teamwork).toEqual([0, 0])
    expect(s.teamworkActive).toEqual([0, 0])
  })

  it('caps Teamwork at 100, activates for 15s, blocks refill while active, and expires cleanly', () => {
    const s = practice('striker', false)
    addTeamwork(s, 0, 60)
    expect(s.teamwork[0]).toBe(60)
    expect(activateTeamwork(s, 0)).toBe(false)
    expect(teamworkBoost(s, 0)).toBe(false)

    addTeamwork(s, 0, 80)
    expect(s.teamwork[0]).toBe(TEAMWORK.max)
    expect(activateTeamwork(s, 0)).toBe(true)
    expect(s.teamwork[0]).toBe(0)
    expect(s.teamworkActive[0]).toBe(TEAMWORK.durationSec * HZ)
    expect(teamworkBoost(s, 0)).toBe(true)

    // Cannot gain while active
    addTeamwork(s, 0, 50)
    expect(s.teamwork[0]).toBe(0)

    for (let i = 0; i < TEAMWORK.durationSec * HZ; i++) stepTeamwork(s)
    expect(s.teamworkActive[0]).toBe(0)
    expect(teamworkBoost(s, 0)).toBe(false)
  })

  it('boosts sprint speed when Teamwork is active and triggers via cmd.action = teamwork', () => {
    const normal = practice('striker', false)
    const boosted = practice('striker', false)
    normal.kickoffLocked = boosted.kickoffLocked = false
    boosted.teamwork[0] = TEAMWORK.max

    stepPractice(boosted, { ...neutral(), action: 'teamwork' })
    expect(teamworkBoost(boosted, 0)).toBe(true)

    const sprint = { ...neutral(), x: 1, sprint: true }
    for (let i = 0; i < 45; i++) {
      stepPractice(normal, sprint)
      stepPractice(boosted, sprint)
    }
    expect(speed(boosted.players[3]!)).toBeGreaterThan(speed(normal.players[3]!) * 1.07)
  })

  it('switches solo player only among Team 0 outfield slots 0..3 and picks closest to ball', () => {
    const s = practice('striker', true)
    s.kickoffLocked = false
    s.selected = 3
    // Put ball right next to slot 0 (Home DF)
    Object.assign(s.players[0]!, { x: -10, z: 0 })
    Object.assign(s.players[1]!, { x: 5, z: -6 })
    Object.assign(s.players[2]!, { x: 5, z: 6 })
    Object.assign(s.players[3]!, { x: 12, z: 0 })
    Object.assign(s.ball, { x: -9.2, z: 0, vx: 0, vz: 0 })

    stepPractice(s, { ...neutral(), change: true })
    expect(s.selected).toBe(0)
    expect(s.selected).toBeLessThan(TEAM_OUTFIELD)
    expect(s.players[s.selected]!.keeper).toBeUndefined()
  })
})
