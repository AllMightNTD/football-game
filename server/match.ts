import { randomUUID } from 'node:crypto'
import { HZ } from '../shared/physics.ts'
import { CAPACITY, INPUT_WINDOW, SNAPSHOT_HZ, type InputFrame, type Snapshot } from '../shared/protocol.ts'
import { inReach, neutral, passKind, planPass, practice, type Controls, type Practice } from '../shared/training.ts'
import { liveHalf, matchClock, stepMatch } from '../shared/rules.ts'

/** Each seat owns one bounded queue. The server consumes at most one command per tick. */
class Channel {
  queue: (InputFrame & Pick<Controls,'passPlan'|'stamp'>)[] = []
  chargeStart?:number
  held = neutral()
  ack = 0
  lastSeq = 0
  lastTick = 0
  silent = 0

  push(packet: InputFrame,s:Practice,slot:number) {
    if (packet.seq <= this.lastSeq || packet.tick <= this.lastTick) return
    this.lastSeq = packet.seq
    this.lastTick = packet.tick
    // Server authority: capture the lane at receipt, never from a client roster.
    const aim=packet.aim??{x:packet.dx,z:packet.dz}
    const p=s.players[slot]!
    const passGauge=p.barState==='charging' && p.barValue>0 ? p.barValue : undefined
    const passPlan=packet.pass && !s.kickoffLocked && !s.setPiece && !p.recovery && !p.swing && inReach(p,s.ball)
      ? planPass(s,slot,passKind(packet.action),aim,false,passGauge) : undefined
    const stamp=packet.shoot||packet.pass||packet.action==='power'
      ? {seq:packet.seq,tick:packet.tick,received:s.ticks,seed:s.seed,aim} : undefined
    this.queue.push({...packet,passPlan,stamp})
    // Fold old steering samples during a burst. Preserve one-shot actions and
    // charge timing, and always keep the latest steer/release for this seat.
    if (this.queue.length>3) {
      const old=this.queue.findIndex((f,i)=>i<this.queue.length-1 &&
        !f.action && !f.pass && !f.shoot && !f.charging)
      if (old>=0) this.queue.splice(old,1)
    }
    if (this.queue.length>INPUT_WINDOW) {
      const held=this.queue.findIndex(f=>!f.shoot && !f.pass && !f.action)
      this.queue.splice(Math.max(0,held),1)
    }
  }

  clear() {
    this.queue.length = 0
    this.chargeStart=undefined
    this.held = neutral()
    this.ack = this.lastSeq
  }

  next(): Controls {
    const frame = this.queue.shift()
    if (frame) {
      this.ack = frame.seq
      this.silent = 0
      this.held = {
        x: frame.dx, z: frame.dz, sprint: frame.sprint, charging: frame.charging,
        change: false, shoot: false, pass: false,
        shield: frame.shield, press: frame.press, callPress: frame.callPress,
      }
      const heldTicks=this.chargeStart===undefined?undefined:frame.tick-this.chargeStart
      this.chargeStart=frame.charging?(this.chargeStart??frame.tick):undefined
      return { ...this.held, shoot: frame.shoot, pass: frame.pass, action: frame.action,
        aim:frame.aim,stamp:frame.stamp,passPlan:frame.passPlan,heldTicks }
    }
    if (++this.silent === INPUT_WINDOW) {
      this.chargeStart=undefined
      this.held=neutral()
    }
    return this.held
  }
}

export class Match {
  readonly id = randomUUID()
  readonly state = practice('striker',true)
  readonly clock = matchClock()
  get finished() { return this.clock.phase === 'result' && !this.clock.remaining }
  get active() { return this.playing && liveHalf(this.clock) && !this.state.pause }
  private channels = new Map<number, Channel>()
  private waiting = new Set<number>()
  private frames = 0
  private loading = 0
  playing = false

  constructor(slots: number[]) {
    for (const i of slots) {
      this.channels.set(i,new Channel())
      this.waiting.add(i)
    }
  }

  loaded(slot: number) {
    this.waiting.delete(slot)
  }

  forget(slot: number) {
    this.channels.delete(slot)
    this.waiting.delete(slot)
  }

  disconnect(slot: number) {
    this.channels.get(slot)?.clear()
  }

  submit(slot: number, packet: InputFrame) {
    if (this.active && packet.match === this.id) this.channels.get(slot)?.push(packet,this.state,slot)
  }

  step(): Snapshot | undefined {
    // Don't give a fast-loading machine a head start. A stalled browser cannot hold the room forever.
    if (!this.playing) {
      if (this.waiting.size && ++this.loading < 30*HZ) return
      this.playing = true
    }
    const active = this.active
    const commands = active ? Array.from({length:CAPACITY}, (_,i) => this.channels.get(i)?.next()) : []
    stepMatch(this.clock,this.state,commands)
    if (active && !this.active) for (const channel of this.channels.values()) channel.clear()
    if (++this.frames % (HZ/SNAPSHOT_HZ)) return
    return {
      type: 'snapshot', match: this.id, tick: this.frames, state: structuredClone(this.state),
      clock: structuredClone(this.clock),
      ack: Array.from({length:CAPACITY},(_,i) => this.channels.get(i)?.ack ?? 0),
    }
  }
}
