import { HZ, clamp } from '../../shared/physics.ts'
import { liveHalf, matchClock } from '../../shared/rules.ts'
import { practice, predictRunner, type Controls, type Player } from '../../shared/training.ts'
import type { ClientMessage, InputFrame, RoomState, Snapshot } from '../../shared/protocol.ts'

type Pending = { seq: number; controls: Controls }
type Sample = { snapshot: Snapshot; at: number }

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
  online = true
  ready = false
  private history: Pending[] = []
  private samples: Sample[] = []
  private seq = 0
  private tick = 0
  private predicted: Player
  private correction = { x: 0, z: 0 }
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
    this.history.length = this.samples.length = 0
  }

  command(input: Controls) {
    if (!this.running) return
    const frame: InputFrame = {
      type: 'input', seq: this.seq+1, tick: ++this.tick, match: this.match,
      dx: input.x, dz: input.z, sprint: input.sprint, charging: input.charging,
      shoot: input.shoot, pass: input.pass,
      action: input.action, shield: input.shield, press: input.press,
    }
    if (!this.send(frame)) return
    this.seq = frame.seq
    this.history.push({seq: frame.seq, controls: { ...input }})
    if (this.history.length > HZ) this.history.shift()
    if (!this.state.setPiece) predictRunner(this.predicted, input)
  }

  receive(snapshot: Snapshot, at = performance.now()) {
    const last = this.samples.at(-1)?.snapshot
    if (!this.online || snapshot.match !== this.match || (last && snapshot.tick <= last.tick)) return
    const s = snapshot.state
    const reset = !last || !!last.state.pause !== !!s.pause || last.state.setPiece?.kind!==s.setPiece?.kind ||
      last.state.heldBy!==s.heldBy || snapshot.tick - last.tick > HZ/2 ||
      snapshot.clock.phase !== this.clock.phase
    this.clock = snapshot.clock
    const ack = snapshot.ack[this.slot]!
    this.seq = Math.max(this.seq,ack)
    this.tick = Math.max(this.tick,snapshot.tick)
    this.history = reset ? [] : this.history.filter(entry => entry.seq > ack)
    const next = { ...s.players[this.slot]! }
    if (!s.setPiece) for (const entry of this.history) predictRunner(next,entry.controls)
    // Preserve the last visual position at reconciliation, then decay the offset over a few frames.
    this.correction.x = reset ? 0 : this.predicted.x + this.correction.x - next.x
    this.correction.z = reset ? 0 : this.predicted.z + this.correction.z - next.z
    this.predicted = next
    if (reset) {
      this.samples.length = 0
      this.cursor = snapshot.tick
    }
    this.samples.push({snapshot,at})
    if (this.samples.length > 8) this.samples.shift()
    this.state.score = s.score
    this.state.ticks = s.ticks
    this.state.pause = s.pause
    this.state.scorer = s.scorer
    this.state.charge = next.charge
    this.state.fouls=s.fouls
    this.state.setPiece=s.setPiece
    this.state.impact=s.impact
    this.state.dribbler=s.dribbler
    this.state.loose=s.loose
    this.state.restricted=s.restricted
    this.state.heldBy = s.heldBy
    this.state.difficulty = s.difficulty
  }

  sample(dt: number, now = performance.now()) {
    const latest = this.samples.at(-1)
    if (!latest) return
    // Render other runners and the ball ~75 ms behind server time, with no extrapolation on stalls.
    const target = latest.snapshot.tick + (now-latest.at-75)*HZ/1000
    this.cursor = Math.max(this.cursor,Math.min(latest.snapshot.tick,target))
    while (this.samples.length > 2 && this.samples[1]!.snapshot.tick <= this.cursor) this.samples.shift()
    const a = this.samples[0]!.snapshot, b = this.samples[1]?.snapshot ?? a
    const t = clamp((this.cursor-a.tick)/(b.tick-a.tick || 1),0,1)
    const lerp = (x: number, y: number) => x + (y-x)*t
    this.state.ball = {
      ...b.state.ball, x: lerp(a.state.ball.x,b.state.ball.x), z: lerp(a.state.ball.z,b.state.ball.z),
      y: lerp(a.state.ball.y ?? 0,b.state.ball.y ?? 0),
    }
    // A snapshot can straddle the contact frame. Insert the recorded foot event
    // between the samples so the ball cannot fly away during the windup.
    const tick=lerp(a.state.ticks,b.state.ticks)
    this.state.ticks=Math.floor(tick)
    const release=b.state.release
    const crossing=release && release.tick>a.state.ticks && release.tick<=b.state.ticks
    if (crossing) {
      const before=tick<release.tick
      const f=before ? (tick-a.state.ticks)/(release.tick-a.state.ticks)
        : (tick-release.tick)/(b.state.ticks-release.tick||1)
      const left=before?a.state.ball:release, right=before?release:b.state.ball
      for (const key of ['x','z','y'] as const) this.state.ball[key]=(left[key]??0)*(1-f)+(right[key]??0)*f
      if (before) {this.state.ball.vx=a.state.ball.vx;this.state.ball.vz=a.state.ball.vz}
    }
    const visible=crossing && tick<release.tick?a.state:b.state
    this.state.release=visible.release
    this.state.effect = visible.effect
    this.state.lastTouch = visible.lastTouch
    const decay = Math.exp(-17*dt)
    this.correction.x *= decay
    this.correction.z *= decay
    this.state.players = b.state.players.map((player,i) => {
      const prev=a.state.players[i]!
      if (player.swing || prev.swing) {
        const swing=player.swing
        const frame=swing ? swing.frame-(b.state.ticks-tick) : 0
        const earlier=frame<=0 && t<1
        const source=earlier ? prev : player
        const pose=earlier && prev.swing ? {...prev.swing,frame:prev.swing.frame+tick-a.state.ticks}
          : swing && frame>0 ? {...swing,frame}:undefined
        return {...source,x:lerp(prev.x,player.x),z:lerp(prev.z,player.z),swing:pose}
      }
      if (i === this.slot) {
        const p = this.predicted
        return { ...p, x: p.x + this.correction.x, z: p.z + this.correction.z }
      }
      const from = a.state.players[i]!
      return { ...player, x: lerp(from.x,player.x), z: lerp(from.z,player.z) }
    })
  }
}
