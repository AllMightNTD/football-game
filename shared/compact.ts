import type { Snapshot, ServerMessage } from './protocol.ts'
import type { Player } from './training.ts'

// Only negotiated clients use the tuple layout. Each packet is independent, including
// after a reconnect or a skipped send. No quantization of positions, time or aim.
export const COMPACT_PROTOCOL = 'volta.compact.v1'
function pack(p: Player) {
  return [p.x, p.z, p.vx, p.vz, p.facing.x, p.facing.z, p.home.x, p.home.z, p.team, p.role,
    p.animation, p.recovery, p.charge, p.burst, p.cooldown, p.windup,
    p.keeper ?? null, p.swing ?? null,
    p.stamina, p.barState, p.barValue, p.barKind ?? null, p.barZone ?? null, p.barFeedback, p.barReleasedValue, p.barCancelled,
    p.dribbleTimer, p.overlapRun, p.timedGrade ?? null] as const
}
function unpack([x, z, vx, vz, fx, fz, hx, hz, team, role, animation, recovery, charge, burst,
  cooldown, windup, keeper, swing,
  stamina, barState, barValue, barKind, barZone, barFeedback, barReleasedValue, barCancelled,
  dribbleTimer, overlapRun, timedGrade]: ReturnType<typeof pack>): Player {
  return {
    x, z, vx, vz, facing: { x: fx, z: fz }, home: { x: hx, z: hz }, team, role, animation, recovery, charge,
    burst, cooldown, windup, keeper: keeper ?? undefined, swing: swing ?? undefined,
    stamina, barState, barValue, barKind: barKind ?? undefined, barZone: barZone ?? undefined, barFeedback, barReleasedValue, barCancelled,
    dribbleTimer: dribbleTimer ?? 0, overlapRun: overlapRun ?? 0, timedGrade: timedGrade ?? undefined,
  }
}
function encode(frame: Snapshot) {
  return { ...frame, layout: 2 as const, state: { ...frame.state, players: frame.state.players.map(pack) } }
}
export function compactSnapshot(frame: Snapshot) {
  return JSON.stringify(encode(frame))
}
export function readPacket(data: string): ServerMessage {
  const m = JSON.parse(data) as ServerMessage | ReturnType<typeof encode>
  if (m.type !== 'snapshot' || !('layout' in m)) return m
  const { type, match, tick, ack, clock, state } = m
  return { type, match, tick, ack, clock, state: { ...state, players: state.players.map(unpack) } }
}
