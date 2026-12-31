import { describe,expect,it } from 'vitest'
import { keyboard } from '../client/src/controls.ts'
import { defaults,preferences } from '../client/src/preferences.ts'
import { KICKOFF } from '../shared/tuning.ts'
import { ArrivalClock } from '../client/src/timing.ts'
import { LanSession } from '../client/src/sync.ts'
import { Match } from '../server/match.ts'
import { compactSnapshot,readPacket } from '../shared/compact.ts'
import { COUNTDOWN,matchClock } from '../shared/rules.ts'
import { practice,neutral } from '../shared/training.ts'
import type { InputFrame,Snapshot } from '../shared/protocol.ts'

function snapshot(tick:number):Snapshot {
  return {type:'snapshot',match:'game',tick,ack:[0,0,0,0,0,0],clock:{...matchClock(),phase:'first'},state:practice('striker')}
}

function live() {
  const match=new Match([0,1,2,3,4,5])
  for(let slot=0;slot<6;slot++) match.loaded(slot)
  for(let i=0;i<COUNTDOWN;i++) match.step()
  const send=(seq:number,extra:Partial<InputFrame>={})=>match.submit(2,{
    type:'input',match:match.id,seq,tick:seq,dx:1,dz:0,sprint:false,charging:false,shoot:false,pass:false,...extra,
  })
  return {match,send}
}

describe('LAN performance',()=>{
  it('decodes each snapshot independently, including a power windup and a release',()=>{
    const {match,send}=live()
    send(1,{action:'power',dx:0})
    let swing=false,released=false
    for(let i=0;i<54;i++) {
      const s=match.step()
      if (!s) continue
      const legacy=JSON.stringify(s),packed=compactSnapshot(s)
      expect(packed.length).toBeLessThan(legacy.length*.8)
      expect(JSON.parse(JSON.stringify(readPacket(packed)))).toEqual(JSON.parse(legacy))
      expect(readPacket(legacy)).toEqual(JSON.parse(legacy))
      swing ||= !!s.state.players[2]!.windup
      released ||= !!s.state.release
    }
    expect(swing&&released).toBe(true)
    const room={type:'room',room:{code:'0001',players:[]}}
    expect(readPacket(JSON.stringify(room))).toEqual(room)
  })

  it('applies a release within three steps of a steering burst, and preserves one-shot actions',()=>{
    const {match,send}=live()
    for(let seq=1;seq<=17;seq++) send(seq,{dx:seq===17?0:1,action:seq===8?'skill':undefined})
    match.step()
    match.step()
    const frame=match.step()!
    expect(frame.ack[2]).toBe(17)
    expect(frame.state.players[2]!.active).toBeGreaterThan(0)
    for(let seq=18;seq<=35;seq++) send(seq,{dx:0,shoot:seq===22})
    match.step()
    match.step()
    const kick=match.step()!
    expect(kick.ack[2]).toBe(35)
    expect(kick.state.players[2]!.swing?.kind).toBe('tap')
  })

  it('does not turn a held shot into a tap when input packets arrive together',()=>{
    const {match,send}=live()
    match.state.kickoffLocked=false; match.state.kickoffTakerId=-1
    for(let i=1;i<=10;i++) send(i,{dx:0,charging:true})
    send(11,{dx:0,shoot:true})
    for(let i=0;i<11;i++) match.step()
    expect(match.state.players[2]!.swing?.kind).toBe('long')
  })

  it('adapts the playout delay, tracks gaps and resets on a new timeline',()=>{
    const clock=new ArrivalClock()
    for(let n=1;n<=24;n++) clock.arrive(n*3,n*50,false)
    expect(clock.delay).toBe(55)
    for(let n=25;n<=40;n++) clock.arrive(n*3,n*50+(n%2)*47,false)
    expect(clock.delay).toBeGreaterThan(85)
    expect(clock.delay).toBeLessThanOrEqual(120)
    clock.arrive(129,2150,false)
    expect(clock.gaps).toBe(2)
    clock.arrive(400,4600,true)
    expect(clock.delay).toBe(75)
    expect(clock.gaps+clock.jitter).toBe(0)
  })

  it('keeps the displayed ball close while dribbling, with no change to authoritative state',()=>{
    const lan=new LanSession({code:'1234',match:{id:'game',playing:true},players:[
      {id:'me',slot:2,online:true,name:'Hà Nội',ready:true},
    ]},'me',()=>true)
    const a=snapshot(3)
    a.state.dribbler=2
    lan.receive(a,0)
    for(let i=0;i<8;i++) lan.command({...neutral(),x:1})
    lan.sample(.02,50)
    expect(lan.state.ball.x).toBeGreaterThan(0)
    expect(lan.state.ball.x-lan.state.players[2]!.x).toBeCloseTo(KICKOFF.takerOffset)
    expect(a.state.ball.x).toBe(0)
    lan.receive(snapshot(6),50)
    lan.sample(.02,125)
    expect(lan.state.ball.x).toBe(0)
  })
})

describe('PC bindings',()=>{
  it('keeps alternate shortcuts independent and rejects broken saved layouts',()=>{
    const bad=preferences({classic:{shoot:'KeyS'},wasd:{shoot:'<x>'}})
    expect(bad.classic).toEqual(defaults(false))
    expect(bad.wasd).toEqual(defaults(true))
    expect(bad.assist).toBe(true)
    expect(bad.curlTrail).toBe(true)
    const toggled=preferences({assist:false,curlTrail:false,camera:'close',timedFinishing:true})
    expect(toggled.assist).toBe(false)
    expect(toggled.curlTrail).toBe(false)
    expect(toggled.camera).toBe('close')
    expect(toggled.timedFinishing).toBe(true)
    const good=preferences({classic:{shoot:'KeyK',power:'KeyJ',left:'Digit4'}})
    expect(good.camera).toBe('tele')
    expect(good.timedFinishing).toBe(false)
    const pad=keyboard(practice('striker'),false,()=>{},false,good.classic)
    expect(pad.help().detail).toContain('K + J')
    expect(pad.codes.has('KeyD')).toBe(false)
    pad.down('Digit4');pad.down('KeyJ');pad.down('KeyK');pad.up('KeyK')
    expect(pad.sample(0,0)).toMatchObject({action:'power',shoot:true,x:-1})
    expect(good.wasd.shoot).toBe('Space')
  })
})
