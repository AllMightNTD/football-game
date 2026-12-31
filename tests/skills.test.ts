import { expect, it, vi } from 'vitest'
import { keyboard } from '../client/src/controls.ts'
import { Rooms } from '../server/rooms.ts'
import { distance, speed } from '../shared/physics.ts'
import { clientMessage, type ServerMessage } from '../shared/protocol.ts'
import { COUNTDOWN } from '../shared/rules.ts'
import { neutral, practice, restart, stepPractice } from '../shared/training.ts'

const idle=neutral(), use={...idle,action:'skill' as const}

it('uses R once, keeps R loft on WASD and leaves D+F intact',()=>{
  for (const wasd of [false,true]) {
    const pad=keyboard(practice('striker'),false,()=>{},wasd)
    const key=wasd?'KeyY':'KeyR'
    pad.down(key)
    expect(pad.sample(0,0).action).toBe('skill')
    expect(pad.sample(0,0).action).toBeUndefined()
    pad.up(key)
    if (wasd) {pad.down('KeyR');pad.up('KeyR');expect(pad.sample(0,0).action).toBe('loft')}
  }
})

it('accelerates for exactly 120 ticks, then decelerates and rejects early reactivation',()=>{
  const s=practice('striker'),p=s.players[2]!
  p.x=-12
  s.ball.z=5
  const run={...idle,x:1}
  stepPractice(s,{...use,x:1})
  for(let i=1;i<120;i++) stepPractice(s,run)
  expect(p.active).toBe(1)
  expect(speed(p)).toBeCloseTo(10.6)
  stepPractice(s,use)
  expect(p.active).toBe(0)
  expect(p.rest).toBe(480)
  for(let i=0;i<479;i++) stepPractice(s,idle)
  expect(speed(p)).toBe(0)
  stepPractice(s,use)
  expect(p.active).toBe(120)
})

it('holds the ball through a direction change for 90 ticks then releases it',()=>{
  const s=practice('striker'),p=s.players[2]!
  s.kickoffLocked=false; s.kickoffTakerId=-1
  p.skill='dribbleMagnet'
  stepPractice(s,use)
  for(let i=1;i<90;i++) {
    stepPractice(s,{...idle,x:i<45?1:-1})
    expect(distance(p,s.ball)).toBeLessThan(.76)
  }
  expect(p.active).toBe(1)
  stepPractice(s,idle)
  expect(s.dribbler).toBe(-1)
  expect(p.active).toBe(0)
  expect(s.loose).toBeGreaterThan(0)
  restart(s)
  expect(s.players[2]).toMatchObject({skill:'dribbleMagnet',rest:390,active:0})
})

it('rejects a distant magnet, ends it on pass and never pulls a pass back',()=>{
  const s=practice('striker'),p=s.players[2]!
  p.skill='dribbleMagnet'
  s.ball.z=3
  stepPractice(s,use)
  expect(p.rest).toBe(0)
  s.ball.z=0
  stepPractice(s,use)
  expect(p.active).toBe(90)
  stepPractice(s,{...idle,pass:true})
  expect(p.active).toBe(0)
  expect(s.effect?.kind).toBe('pass')
})

it('locks a diving tackle to a nearby ball and keeps the long cooldown',()=>{
  const s=practice('striker'),p=s.players[2]!
  p.skill='diveTackle'
  s.ball.x=5
  stepPractice(s,use)
  expect(p.rest).toBe(0)
  s.ball.x=2
  stepPractice(s,use)
  expect(p.animation).toBe('dive')
  expect(p.rest).toBe(540)
  for (let i=0;i<11;i++) stepPractice(s,idle)
  expect(s.lastTouch).toBe(2)
  expect(s.ball.vx).toBeGreaterThan(15)
})

it('locks the choice at kickoff and replicates accepted durations to both seats',()=>{
  expect(clientMessage.safeParse({type:'skill',value:'unknown'}).success).toBe(false)
  const rooms=new Rooms()
  function join(code?:string) {
    const log:ServerMessage[]=[]
    const peer={send:(m:ServerMessage)=>log.push(structuredClone(m)),close:vi.fn()}
    rooms.receive(peer,code?{type:'join',code,name:'Blue'}:{type:'create',name:'Red'})
    return {peer,log,room:()=>log.findLast(m=>m.type==='room')!.room}
  }
  const a=join(),b=join(a.room().code)
  rooms.receive(a.peer,{type:'ready',value:true})
  rooms.receive(a.peer,{type:'skill',value:'dribbleMagnet'})
  expect(b.room().players[0]).toMatchObject({ready:false,skill:'dribbleMagnet'})
  for (const c of [a,b]) rooms.receive(c.peer,{type:'ready',value:true})
  rooms.receive(a.peer,{type:'start'})
  const match=a.room().match!.id
  for (const c of [a,b]) rooms.receive(c.peer,{type:'loaded',match})
  rooms.receive(a.peer,{type:'skill',value:'speedBurst'})
  expect(a.log.at(-1)).toMatchObject({type:'error',reason:'unavailable'})
  for(let i=0;i<COUNTDOWN;i++) rooms.tick()
  for(let i=1;i<=3;i++) {
    rooms.receive(a.peer,{type:'input',match,tick:COUNTDOWN+i,seq:i,dx:0,dz:0,shoot:false,pass:false,charging:false,sprint:false,action:'skill'})
    rooms.tick()
  }
  const state=(c:typeof a)=>c.log.findLast(m=>m.type==='snapshot')!.state
  expect(state(a).players[2]).toMatchObject({skill:'dribbleMagnet',active:88,rest:478})
  expect(state(a)).toEqual(state(b))
})
