import { interpolate } from './interpolate.ts'
import { ArrivalClock } from './timing.ts'
import { END, HZ, SIDE, clamp } from '../../shared/physics.ts'
import { liveHalf, matchClock } from '../../shared/rules.ts'
import { practice, predictRunner, type Controls, type Player } from '../../shared/training.ts'
import type { ClientMessage, InputFrame, RoomState, Snapshot } from '../../shared/protocol.ts'

type Pending = { at:number; seq: number; controls: Controls }
type Sample = { snapshot: Snapshot }

/** Holds the server timeline separately from the pose displayed by Three.js. */
export class LanSession {
  readonly abort = new AbortController()
  readonly state = practice('striker')
  clock = matchClock()
  readonly match: string
  readonly slot: number
  readonly send: (message: ClientMessage) => boolean
  room: RoomState
  ping?: number
  ackMs?: number
  online = true
  ready = false
  private history: Pending[] = []
  private samples: Sample[] = []
  private seq = 0
  private tick = 0
  private predicted: Player
  private correction = { x: 0, z: 0 }
  readonly timing = new ArrivalClock()
  private cursor = 0

  constructor(room: RoomState, id: string, send: (message: ClientMessage) => boolean) {
    this.room = room
    this.send = send
    this.match = room.match!.id
    this.slot = room.players.find(p => p.id === id)!.slot
    this.state.selected = this.slot
    this.predicted = { ...this.state.players[this.slot]! }
  }

  get host() { return this.room.players[0]?.slot === this.slot }
  get synced() { return this.online && !!this.samples.length && !!this.room.match?.playing }
  get running() { return this.synced && liveHalf(this.clock) && !this.state.pause }

  loaded() {
    this.ready = true
    if (this.online) this.send({ type: 'loaded', match: this.match })
  }

  disconnect() {
    this.online = false
    this.ackMs=undefined
    this.history.length = this.samples.length = 0
  }

  command(input: Controls) {
    if (!this.running) return
    const frame: InputFrame = {
      type: 'input', seq: this.seq+1, tick: ++this.tick, match: this.match,
      dx: input.x, dz: input.z, sprint: input.sprint, charging: input.charging,
      shoot: input.shoot, pass: input.pass, aim:input.aim,
      action: input.action, shield: input.shield, press: input.press, callPress: input.callPress,
    }
    if (!this.send(frame)) return
    this.seq = frame.seq
    this.history.push({at:performance.now(),seq: frame.seq, controls: { ...input }})
    if (this.history.length > HZ) this.history.shift()
    if (!this.state.setPiece) predictRunner(this.predicted, input, this.state.teamworkActive[this.predicted.team] > 0)
  }

  receive(snapshot: Snapshot, at = performance.now()) {
    const last = this.samples.at(-1)?.snapshot
    if (!this.online || snapshot.match !== this.match || (last && snapshot.tick <= last.tick)) return
    const s = snapshot.state
    const reset = !last || !!last.state.pause !== !!s.pause || last.state.setPiece?.kind!==s.setPiece?.kind ||
      last.state.heldBy!==s.heldBy || snapshot.tick - last.tick > HZ/2 ||
      snapshot.clock.phase !== this.clock.phase
    this.timing.arrive(snapshot.tick,at,reset)
    this.clock = snapshot.clock
    const ack = snapshot.ack[this.slot]!
    const confirmed=this.history.find(entry=>entry.seq===ack)
    if (confirmed && at>=confirmed.at) this.ackMs=at-confirmed.at
    this.seq = Math.max(this.seq,ack)
    this.tick = Math.max(this.tick,snapshot.tick)
    this.history = reset ? [] : this.history.filter(entry => entry.seq > ack)
    const next = { ...s.players[this.slot]! }
    if (!s.setPiece) for (const entry of this.history) predictRunner(next, entry.controls, s.teamworkActive[next.team] > 0)
    // Preserve the last visual position at reconciliation, then decay the offset over a few frames.
    this.correction.x = reset ? 0 : this.predicted.x + this.correction.x - next.x
    this.correction.z = reset ? 0 : this.predicted.z + this.correction.z - next.z
    this.predicted = next
    if (reset) {
      this.samples.length = 0
      this.cursor = snapshot.tick
    }
    this.samples.push({snapshot})
    if (this.samples.length > 8) this.samples.shift()
    this.state.score = s.score
    this.state.ticks = s.ticks
    this.state.pause = s.pause
    this.state.scorer = s.scorer
    this.state.charge = next.charge
    this.state.setPiece=s.setPiece
    this.state.impact=s.impact
    this.state.dribbler=s.dribbler
    this.state.loose=s.loose
    this.state.restricted=s.restricted
    this.state.heldBy = s.heldBy
    this.state.difficulty = s.difficulty
    this.state.kickoffLocked = s.kickoffLocked
    this.state.kickoffTakerId = s.kickoffTakerId
    this.state.kickoffTeam = s.kickoffTeam
    this.state.kickoffTimer = s.kickoffTimer
    this.state.teamwork = s.teamwork
    this.state.teamworkActive = s.teamworkActive
    this.state.wallBounceTick = s.wallBounceTick
    this.state.wallTouched = s.wallTouched
    this.state.lastPasser = s.lastPasser
  }

  sample(dt: number, now = performance.now()) {
    const latest = this.samples.at(-1)
    if (!latest) return
    // Adapt to jitter. Never extrapolate a remote actor past the newest frame.
    const target = this.timing.cursor(now)
    this.cursor = Math.max(this.cursor,Math.min(latest.snapshot.tick,target))
    while (this.samples.length > 2 && this.samples[1]!.snapshot.tick <= this.cursor) this.samples.shift()
    const a = this.samples[0]!.snapshot, b = this.samples[1]?.snapshot ?? a
    const t = clamp((this.cursor-a.tick)/(b.tick-a.tick || 1),0,1)
    const decay = Math.exp(-17*dt)
    this.correction.x *= decay
    this.correction.z *= decay
    const p=this.predicted
    const {lerp,crossing}=interpolate(this.state,a,b,t,{
      slot:this.slot,player:{...p,x:p.x+this.correction.x,z:p.z+this.correction.z},
    })
    // Match the visible ball to the locally predicted runner during continuous
    // possession only. Ball flight, shots and tackles always follow the host.
    const local=this.state.players[this.slot]!
    if (a.state.dribbler===this.slot && b.state.dribbler===this.slot &&
        latest.snapshot.state.dribbler===this.slot && !local.swing && !this.state.setPiece &&
        !this.state.loose && !this.state.pause && !crossing && this.state.heldBy<0) {
      const from=a.state.players[this.slot]!,to=b.state.players[this.slot]!
      const dx=local.x-lerp(from.x,to.x),dz=local.z-lerp(from.z,to.z)
      const factor=Math.min(1,1.15/(Math.hypot(dx,dz)||1))
      this.state.ball.x=clamp(this.state.ball.x+dx*factor,-END,END)
      this.state.ball.z=clamp(this.state.ball.z+dz*factor,-SIDE,SIDE)
    }
  }
}
