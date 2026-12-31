import { choices, type Skill } from './skills.ts'
import { z } from 'zod'
import type { Practice } from './training.ts'
import { techniques } from './training.ts'
import type { MatchClock } from './rules.ts'
import type { Difficulty } from './tuning.ts'

export const CAPACITY = 6
export const SLOT_ORDER = [2,5,1,4,0,3] as const
export const SNAPSHOT_HZ = 20
export const INPUT_WINDOW = 12
const counter = z.number().int().positive().max(2_147_483_647)
const axis = z.number().min(-1).max(1)
const input = z.strictObject({
  type: z.literal('input'), match: z.uuid(), seq: counter, tick: counter,
  dx: axis, dz: axis, sprint: z.boolean(), charging: z.boolean(), shoot: z.boolean(), pass: z.boolean(),
  aim:z.strictObject({x:axis,z:axis}).optional(),
  action: z.enum(techniques).optional(), shield: z.boolean().optional(), press: z.boolean().optional(),
  callPress: z.boolean().optional(),
})
export type InputFrame = z.infer<typeof input>
export interface Snapshot {
  type: 'snapshot'
  match: string
  tick: number
  ack: number[]
  state: Practice
  clock: MatchClock
}
export const RECONNECT_MS = 15_000
export const HEARTBEAT_MS = 3_000
export const ROOM_CODE = /^\d{4}$/
export const playerName = z.string().trim().normalize().min(3).max(12).regex(/^[\p{L}\p{Nd}]+(?: [\p{L}\p{Nd}]+)*$/u)
export const clientMessage = z.discriminatedUnion('type', [
  z.object({ type: z.literal('ping'), at: z.number().nonnegative() }),
  z.object({ type: z.literal('create'), name: playerName }),
  z.object({ type: z.literal('join'), code: z.string().regex(ROOM_CODE), name: playerName }),
  z.object({ type: z.literal('resume'), token: z.uuid() }),
  z.object({ type: z.literal('ready'), value: z.boolean() }),
  z.strictObject({type:z.literal('skill'),value:z.enum(choices)}),
  z.strictObject({type:z.literal('difficulty'), value:z.enum(['easy','normal','hard'])}),
  z.strictObject({ type:z.literal('position'), slot:z.number().int().min(0).max(CAPACITY-1), occupant:z.uuid().optional() }),
  z.strictObject({ type:z.literal('swap'), request:z.uuid(), accept:z.boolean() }),
  z.strictObject({ type: z.literal('start') }),
  z.strictObject({ type: z.literal('loaded'), match: z.uuid() }),
  z.strictObject({ type: z.literal('stop'), match: z.uuid() }),
  input,
  z.object({ type: z.literal('leave') }),
])
export type ClientMessage = z.infer<typeof clientMessage>

export interface Player {
  skill?: Skill
  id: string
  slot: number
  name: string
  ready: boolean
  online: boolean
}

export interface RoomState {
  difficulty?: Difficulty
  code: string
  players: Player[]
  swap?: { id:string; from:string; to:string }
  match?: { id: string; playing: boolean }
}

export type ServerMessage =
  | Snapshot
  | { type: 'welcome'; urls: string[]; local: boolean }
  | { type: 'pong'; at: number }
  | { type: 'joined'; token: string; id: string }
  | { type: 'room'; room: RoomState }
  | { type: 'left' }
  | { type: 'error'; reason: 'invalid' | 'missing' | 'full' | 'expired' | 'busy' | 'playing' | 'notReady' | 'unavailable' }

export function teamNames(room:RoomState,team:number) {
  return room.players.filter(p=>Math.floor(p.slot/3)===team).sort((a,b)=>a.slot-b.slot).map(p=>p.name).join(' · ') || 'Máy'
}
