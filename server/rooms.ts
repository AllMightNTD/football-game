import { randomInt, randomUUID } from 'node:crypto'
import { CAPACITY, RECONNECT_MS, SLOT_ORDER, type ClientMessage, type Player, type RoomState, type ServerMessage } from '../shared/protocol.ts'
import { Match } from './match.ts'

export interface Peer {
  send: (message: ServerMessage) => void
  close: () => void
}
interface Seat {
  player: Player
  peer?: Peer
  room: Room
  token: string
  expiry?: NodeJS.Timeout
}
interface Room {
  difficulty?: RoomState['difficulty']
  code: string
  seats: Seat[]
  match?: Match
  swap?: RoomState['swap']
  swapTimeout?: NodeJS.Timeout
}

export class Rooms {
  // LAN owns many codes. A Cloudflare Durable Object only owns its assigned code.
  private readonly fixedCode?: string
  constructor(fixedCode?:string) { this.fixedCode=fixedCode }
  private rooms = new Map<string, Room>()
  private sessions = new Map<string, Seat>()
  private peers = new Map<Peer, Seat>()

  private broadcast(room: Room) {
    const state = {
      code: room.code, players: room.seats.map(seat => seat.player),
      swap: room.swap,
      difficulty: room.difficulty ?? 'normal',
      match: room.match && { id: room.match.id, playing: room.match.playing },
    }
    for (const seat of room.seats) seat.peer?.send({ type: 'room', room: state })
  }

  counts() {
    let matches=0
    for (const room of this.rooms.values()) if (room.match) matches++
    return {rooms:this.rooms.size,matches,seats:this.peers.size}
  }

  tick() {
    for (const room of this.rooms.values()) {
      if (!room.match || !room.seats.some(s => s.peer)) continue
      const playing = room.match.playing
      const snapshot = room.match.step()
      if (room.match.finished) {
        this.reset(room)
        this.broadcast(room)
        continue
      }
      if (playing !== room.match.playing) this.broadcast(room)
      if (snapshot) for (const seat of room.seats) seat.peer?.send(snapshot)
    }
  }

  private reset(room: Room) {
    room.match = undefined
    for (const seat of room.seats) seat.player.ready = false
  }

  private clearSwap(room: Room, player?: Player) {
    const swap = room.swap
    if (!swap || (player && swap.from !== player.id && swap.to !== player.id)) return
    clearTimeout(room.swapTimeout)
    room.swap = undefined
    room.swapTimeout = undefined
  }

  private position(seat: Seat, message: Extract<ClientMessage, {type:'position'|'swap'}>) {
    const { room, player } = seat
    const reject = () => seat.peer?.send({type:'error',reason:'unavailable'})
    if (room.match) return reject()
    if (message.type === 'position') {
      const other = room.seats.find(s => s.player.slot === message.slot)
      // Validate the slot against the state the sender saw when clicking it.
      if (room.swap || other === seat || other?.player.id !== message.occupant) return reject()
      if (!other) {
        player.slot = message.slot
        player.ready = false
      } else {
        if (!other.peer) return reject()
        room.swap = { id:randomUUID(), from:player.id, to:other.player.id }
        room.swapTimeout = setTimeout(() => {
          this.clearSwap(room)
          this.broadcast(room)
        },15_000)
        room.swapTimeout.unref?.()
      }
    } else {
      const swap = room.swap
      if (!swap || swap.id !== message.request ||
          (swap.to !== player.id && (swap.from !== player.id || message.accept))) return reject()
      if (message.accept) {
        const sender = room.seats.find(s => s.player.id === swap.from)!.player
        const previous = sender.slot
        sender.slot = player.slot
        player.slot = previous
        sender.ready = player.ready = false
      }
      this.clearSwap(room)
    }
    this.broadcast(room)
  }

  private remove(seat: Seat) {
    const { room, peer } = seat
    this.clearSwap(room,seat.player)
    clearTimeout(seat.expiry)
    if (peer) this.peers.delete(peer)
    this.sessions.delete(seat.token)
    room.match?.forget(seat.player.slot)
    room.seats.splice(room.seats.indexOf(seat), 1)
    if (!room.seats.length) this.rooms.delete(room.code)
    else this.broadcast(room)
  }

  disconnect(peer: Peer) {
    const seat = this.peers.get(peer)
    if (!seat) return
    this.peers.delete(peer)
    seat.peer = undefined
    seat.player.online = false
    this.clearSwap(seat.room,seat.player)
    seat.room.match?.disconnect(seat.player.slot)
    seat.expiry = setTimeout(() => this.remove(seat), RECONNECT_MS)
    seat.expiry.unref?.()
    this.broadcast(seat.room)
  }

  private attach(peer: Peer, seat: Seat) {
    clearTimeout(seat.expiry)
    if (seat.peer) {
      this.peers.delete(seat.peer)
      seat.peer.close()
    }
    seat.peer = peer
    seat.player.online = true
    this.peers.set(peer, seat)
    peer.send({ type: 'joined', id: seat.player.id, token: seat.token })
    this.broadcast(seat.room)
  }

  private createRoom(): Room | undefined {
    if (this.fixedCode) {
      if (this.rooms.size) return
      const room:Room={code:this.fixedCode,seats:[]}
      this.rooms.set(room.code,room)
      return room
    }
    if (this.rooms.size === 10000) return
    let index = randomInt(10000)
    while (this.rooms.has(String(index).padStart(4, '0'))) index = (index + 1) % 10000
    const room = { code: String(index).padStart(4, '0'), seats: [] }
    this.rooms.set(room.code, room)
    return room
  }

  receive(peer: Peer, message: ClientMessage) {
    if (message.type === 'ping') return peer.send({ type: 'pong', at: message.at })
    const current = this.peers.get(peer)
    if (message.type === 'leave') {
      if (current) this.remove(current)
      return peer.send({ type: 'left' })
    }
    if (message.type === 'input') {
      current?.room.match?.submit(current.player.slot,message)
      return
    }
    if (message.type==='skill') {
      if (!current || current.room.match) return peer.send({type:'error',reason:'unavailable'})
      current.player.skill=message.value
      current.player.ready=false
      return this.broadcast(current.room)
    }
    if (message.type === 'position' || message.type === 'swap') {
      if (!current) return peer.send({type:'error',reason:'invalid'})
      return this.position(current,message)
    }
    if (message.type === 'loaded' || message.type === 'stop' || message.type === 'start' || message.type === 'ready' || message.type === 'difficulty') {
      if (!current) return peer.send({ type:'error', reason:'invalid' })
      const { room,player } = current
      const host = room.seats[0] === current
      if (message.type==='difficulty') {
        if (!host || room.match) return peer.send({type:'error',reason:'unavailable'})
        room.difficulty=message.value
        for (const seat of room.seats) seat.player.ready=false
        return this.broadcast(room)
      }
      if (message.type === 'loaded') {
        if (room.match?.id === message.match) room.match.loaded(player.slot)
        return
      }
      if (message.type === 'start') {
        if (!host || room.match || room.swap || room.seats.some(s => !s.peer || !s.player.ready)) {
          return peer.send({ type:'error', reason:'notReady' })
        }
        room.match = new Match(room.seats.map(s => s.player.slot))
        for (const {player:p} of room.seats) room.match.state.players[p.slot]!.skill=p.skill??'speedBurst'
        room.match.state.difficulty=room.difficulty ?? 'normal'
        room.match.state.seed=randomInt(1,0x7fffffff)
      } else if (message.type === 'stop') {
        if (!host || room.match?.id !== message.match) return peer.send({type:'error',reason:'invalid'})
        this.reset(room)
      } else {
        if (room.match) return peer.send({ type:'error',reason:'playing' })
        player.ready = message.value
      }
      return this.broadcast(room)
    }
    if (current) return peer.send({ type: 'error', reason: 'invalid' })
    if (message.type === 'resume') {
      const seat = this.sessions.get(message.token)
      if (!seat) return peer.send({ type: 'error', reason: 'expired' })
      return this.attach(peer, seat)
    }
    const room = message.type === 'create' ? this.createRoom() : this.rooms.get(message.code)
    if (!room) return peer.send({ type: 'error', reason: message.type === 'create' ? 'busy' : 'missing' })
    if (room.seats.length >= CAPACITY) return peer.send({ type: 'error', reason: 'full' })
    if (room.match) return peer.send({type:'error',reason:'playing'})
    const slot = SLOT_ORDER.find(i => room.seats.every(s => s.player.slot !== i))!
    const player = { id: randomUUID(), name: message.name, slot, ready: false, online: true }
    const seat = { room, player, token: randomUUID() }
    room.seats.push(seat)
    this.sessions.set(seat.token, seat)
    this.attach(peer, seat)
  }
}
