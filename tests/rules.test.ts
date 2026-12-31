import { timings } from '../shared/shots.ts'
import { describe, expect, it, vi } from 'vitest'
import { END, HZ, origin } from '../shared/physics.ts'
import { KICKOFF } from '../shared/tuning.ts'
import { COUNTDOWN, HALF, INTERVAL, RESULTS, matchClock, stepMatch, winner } from '../shared/rules.ts'
import { neutral, practice } from '../shared/training.ts'
import { clientMessage, type RoomState, type ServerMessage } from '../shared/protocol.ts'
import { Rooms } from '../server/rooms.ts'

describe('two halves',()=>{
  it('locks input, starts on the exact tick, celebrates once and gives the ball to the other side',()=>{
    const c = matchClock(), s = practice('striker')
    const shoot = [undefined,undefined,{...neutral(),shoot:true}]
    for (let i=0;i<COUNTDOWN;i++) {
      expect(c.phase).toBe('countdown')
      stepMatch(c,s,shoot)
    }
    expect([c.phase,c.remaining,s.ticks]).toEqual(['first',HALF,0])
    expect(s.ball).toEqual(origin())
    stepMatch(c,s,shoot)
    expect(s.ball.vx).toBe(0)
    for(let t=1;t<timings.tap.contact;t++) stepMatch(c,s,[])
    expect(s.ball.vx).toBeGreaterThan(0)
    s.ball.x=END+.12
    for (let i=0;i<120&&!s.pause;i++) stepMatch(c,s,[])
    expect(s.score).toEqual([1,0])
    expect(s.pause).toBe(2*HZ)
    const elapsed = HALF-c.remaining
    const goal = structuredClone(s.ball)
    for (let i=1;i<2*HZ;i++) {
      stepMatch(c,s,shoot)
      expect(s.ball).toEqual(goal)
    }
    stepMatch(c,s,shoot)
    expect(s.ball).toEqual(origin())
    expect(s.players[5]!.x).toBeCloseTo(KICKOFF.takerOffset)
    expect(s.players[2]!.x).toBe(-7)
    expect(c.remaining).toBe(HALF-elapsed-2*HZ)
    expect(s.score).toEqual([1,0])
  })
  it('allows a last-tick goal, resets through half-time and locks the final result',()=>{
    const c = matchClock(), s = practice('striker')
    const cross = () => { s.ball={...origin(),x:END+.2,vx:14} }
    for (let i=0;i<COUNTDOWN+HALF-1;i++) stepMatch(c,s,[])
    expect(c.phase).toBe('first')
    cross()
    stepMatch(c,s,[])
    expect(c.phase).toBe('interval')
    expect(c.firstHalf).toEqual([1,0])
    const run = Array.from({length:6},()=>({...neutral(),x:1,shoot:true}))
    for (let i=0;i<INTERVAL;i++) {
      expect(c.phase).toBe('interval')
      stepMatch(c,s,run)
    }
    expect([c.phase,c.remaining,s.pause]).toEqual(['second',HALF,0])
    expect(s.players[5]!.x).toBeCloseTo(KICKOFF.takerOffset)
    expect(s.ball).toEqual(origin())
    for (let i=0;i<HALF-1;i++) stepMatch(c,s,[])
    expect(c.phase).toBe('second')
    cross()
    stepMatch(c,s,[])
    expect(c.phase).toBe('result')
    expect(s.score).toEqual([2,0])
    for (let i=0;i<RESULTS;i++) stepMatch(c,s,run)
    expect(c.remaining).toBe(0)
    expect(c.firstHalf).toEqual([1,0])
    expect(s.score).toEqual([2,0])
    expect(winner(s.score)).toBe(0)
    expect(winner([0,1])).toBe(1)
    expect(winner([3,3])).toBeNull()
  })
})

function setup() {
  const rooms = new Rooms()
  function join(code?:string) {
    let room: RoomState, last: ServerMessage, snapshots = 0
    const peer = {send:(m:ServerMessage)=>{
      last=m
      if (m.type==='room') room=structuredClone(m.room)
      if (m.type==='snapshot') snapshots++
    },close:vi.fn()}
    rooms.receive(peer,code ? {type:'join',code,name:'Guest'} : {type:'create',name:'Host'})
    return {peer,room:()=>room,last:()=>last,snapshots:()=>snapshots}
  }
  const host=join()
  const guest=join(host.room().code)
  return {rooms,host,guest,join}
}

describe('lineup and rematch',()=>{
  it('protects occupied seats and only exchanges positions with consent, even at capacity',()=>{
    const {rooms,host,guest,join}=setup()
    expect(clientMessage.safeParse({type:'position',slot:6}).success).toBe(false)
    rooms.receive(host.peer,{type:'ready',value:true})
    rooms.receive(host.peer,{type:'position',slot:4})
    expect(host.room().players[0]).toMatchObject({slot:4,ready:false})
    rooms.receive(guest.peer,{type:'position',slot:4})
    expect(guest.last()).toMatchObject({type:'error',reason:'unavailable'})
    const others=Array.from({length:4},()=>join(host.room().code))
    for (const p of [host,guest,...others]) rooms.receive(p.peer,{type:'ready',value:true})
    const request = {type:'position',slot:5,occupant:host.room().players[1]!.id} as const
    rooms.receive(host.peer,request)
    const reply = {type:'swap',request:guest.room().swap!.id,accept:true} as const
    rooms.receive(host.peer,{type:'start'})
    expect(host.last()).toMatchObject({type:'error',reason:'notReady'})
    for (const p of [host,others[0]!]) {
      rooms.receive(p.peer,reply)
      expect(p.last()).toMatchObject({type:'error',reason:'unavailable'})
    }
    rooms.receive(guest.peer,reply)
    const players = host.room().players
    expect(players.map(p=>p.slot)).toEqual([5,4,2,1,0,3])
    expect(players.map(p=>p.ready)).toEqual([false,false,true,true,true,true])
    expect(host.room().swap).toBeUndefined()
    rooms.receive(host.peer,{type:'leave'})
    expect(guest.room().players[0]!.id).toBe(players[1]!.id)
  })

  it('expires an unanswered invitation and clears a pending request after disconnect',()=>{
    vi.useFakeTimers()
    try {
      const {rooms,host,guest}=setup()
      const offer={type:'position',slot:5,occupant:host.room().players[1]!.id} as const
      rooms.receive(host.peer,offer)
      const id=guest.room().swap!.id
      vi.advanceTimersByTime(15000)
      expect(guest.room().swap).toBeUndefined()
      rooms.receive(host.peer,offer)
      rooms.receive(guest.peer,{type:'swap',request:id,accept:true})
      expect(guest.last()).toMatchObject({type:'error',reason:'unavailable'})
      rooms.disconnect(guest.peer)
      expect(host.room().swap).toBeUndefined()
    } finally { vi.useRealTimers() }
  })

  it('returns everyone to the same lobby, preserves roles and starts a clean rematch',()=>{
    const {rooms,host,guest}=setup()
    rooms.receive(guest.peer,{type:'position',slot:3})
    const code=host.room().code
    function start() {
      for (const p of [host,guest]) rooms.receive(p.peer,{type:'ready',value:true})
      rooms.receive(host.peer,{type:'start'})
      const id=host.room().match!.id
      for (const p of [host,guest]) rooms.receive(p.peer,{type:'loaded',match:id})
      return id
    }
    const id=start()
    rooms.receive(host.peer,{type:'position',slot:1})
    expect(host.last()).toMatchObject({type:'error',reason:'unavailable'})
    const total = COUNTDOWN+2*HALF+INTERVAL+RESULTS
    for (let i=0;i<total-1;i++) rooms.tick()
    expect(host.last()).toMatchObject({type:'snapshot',clock:{phase:'result'}})
    rooms.tick()
    for (const p of [host,guest]) {
      expect(p.snapshots()).toBe(total/3-1)
      expect(p.room().code).toBe(code)
      expect(p.room().match).toBeUndefined()
      expect(p.room().players.map(user=>user.slot)).toEqual([2,3])
      expect(p.room().players.some(user=>user.ready)).toBe(false)
    }
    expect(start()).not.toBe(id)
    for(let i=0;i<3;i++) rooms.tick()
    expect(host.last()).toMatchObject({type:'snapshot',clock:{phase:'countdown'},state:{score:[0,0]}})
  })
})
