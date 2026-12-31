import { timings } from '../shared/shots.ts'
import { describe,expect,it } from 'vitest'
import { Float32BufferAttribute } from 'three'
import { keyboard } from '../client/src/controls.ts'
import { displacement,netMotion } from '../client/src/net.ts'
import { award,boundary,foul,goalClearance,touch } from '../shared/futsal.ts'
import { inArea } from '../shared/keeper.ts'
import { BALL, END, HZ, SIDE, origin, speed } from '../shared/physics.ts'
import { playerName } from '../shared/protocol.ts'
import { matchClock,stepMatch } from '../shared/rules.ts'
import { neutral,practice,restart,stepPractice,stepSquads } from '../shared/training.ts'
import { KICKOFF, POWER } from '../shared/tuning.ts'

const idle=neutral()
describe('PC and squads',()=>{
  it('starts all five practice bots without input at kickoff, after B and after a goal',()=>{
    const s=practice('striker',true)
    function checkKickoff() {
      const before=s.ticks
      for (let n=0;n<15;n++) stepPractice(s,idle)
      expect(s.ticks).toBe(before+15)
      expect(s.selected).toBe(2)
      for (const i of [0,1,3,4,5]) {
        const p=s.players[i]!
        expect(Math.hypot(p.x-p.home.x,p.z-p.home.z)).toBeGreaterThan(.1)
      }
      expect(speed(s.players[2]!)).toBe(0)
    }
    checkKickoff()
    restart(s)
    checkKickoff()
    s.score=[1,0]
    s.pause=1
    stepPractice(s,idle)
    checkKickoff()
    expect(s.score).toEqual([1,0])
    // Opponents stay outside the centre circle while kickoff is locked.
    for (let i=0;i<2*HZ;i++) stepPractice(s,idle)
    expect(s.kickoffLocked).toBe(true)
    expect(s.ball).toEqual(origin())
    for (const i of [3,4,5]) expect(Math.hypot(s.players[i]!.x,s.players[i]!.z)).toBeGreaterThanOrEqual(KICKOFF.circleRadius)
    s.bots=false
    restart(s)
    const stopped=s.ticks
    for (let n=0;n<HZ;n++) stepPractice(s,idle)
    expect(s.ticks).toBe(stopped)
    expect(s.players.slice(0,6).every(p=>speed(p)===0)).toBe(true)
  })
  it('keeps the same runner with two AI partners, three opponents and two dedicated keepers',()=>{
    const s=practice('striker',true)
    stepPractice(s,{...idle,change:true,pass:true})
    expect(s.selected).toBe(2)
    expect(s.players.slice(0,6).filter(p=>p.keeper)).toHaveLength(0)
    expect(s.players.slice(6).map(p=>p.role)).toEqual(['goalkeeper','goalkeeper'])
    expect(s.players.slice(0,6).filter(p=>speed(p)>0)).toHaveLength(5)
  })
  it.each([['KeyD','KeyF'],['KeyF','KeyD'],['Space','KeyP']])('consumes %s + %s exactly once',(a,b)=>{
    const live=practice('striker')
    live.kickoffLocked=false; live.kickoffTakerId=-1
    const pad=keyboard(live,false,()=>{},a==='Space')
    pad.down(a);pad.down(b);pad.up(a);pad.up(b)
    expect(pad.sample(0,0)).toMatchObject({action:'power',shoot:true,charging:false})
    expect(pad.sample(0,0).action).toBeUndefined()
  })
  it('validates names after Vietnamese NFC normalization',()=>{
    expect(playerName.parse('  Hồ Tây  ')).toBe('Hồ Tây')
    for (const name of ['An','T#n','A  B','Long\u200bBiên','abcdefghijklm','Hà\nNội']) expect(playerName.safeParse(name).success).toBe(false)
    expect(playerName.parse('012345678912')).toHaveLength(12)
  })
  it('requires possession, locks aim, releases on contact tick, and keeps the cooldown across resets',()=>{
    const s=practice('striker')
    const input={...idle,action:'power' as const}
    const contact=timings.power.contact
    s.ball.x=4
    stepPractice(s,input)
    expect(s.players[2]!.windup).toBe(0)
    s.ball=origin()
    s.kickoffLocked=false; s.kickoffTakerId=-1
    stepPractice(s,input)
    for (let i=1;i<contact-1;i++) stepPractice(s,{...idle,z:1})
    expect(s.effect).toBeUndefined()
    expect(s.players[2]!.windup).toBe(1)
    stepPractice(s,idle)
    expect(s.effect?.kind).toBe('power')
    expect(speed(s.ball)).toBeGreaterThan(36)
    expect(Math.abs(Math.atan2(s.ball.vz,s.ball.vx))).toBeLessThanOrEqual(POWER.degrees*Math.PI/180)
    restart(s)
    s.kickoffLocked=false; s.kickoffTakerId=-1
    expect(s.players[2]!.reload).toBe(HZ*POWER.cooldown)
    stepPractice(s,input)
    expect(s.players[2]!.windup).toBe(0)
    for (let i=1;i<POWER.cooldown*HZ;i++) stepPractice(s,idle)
    stepPractice(s,input)
    expect(s.players[2]!.windup).toBe(contact-1)
  })
  it('can interrupt a windup by winning possession',()=>{
    const s=practice('striker')
    s.kickoffLocked=false; s.kickoffTakerId=-1
    stepPractice(s,{...idle,action:'power'})
    Object.assign(s.players[5]!,{x:1,z:0})
    stepSquads(s,[idle,idle,idle,idle,idle,{...idle,action:'tackle',x:-1}])
    expect(s.players[2]!.windup).toBe(0)
    expect(s.lastTouch).toBe(5)
    expect(s.players[2]!.reload).toBe(0)
  })
})

describe('open pitch',()=>{
  it('keeps a partial crossing live then awards a kick-in to the other team',()=>{
    const s=practice('striker')
    s.ball={...origin(),z:SIDE+BALL-.03}
    touch(s,4)
    stepPractice(s,idle)
    expect(s.setPiece).toBeUndefined()
    s.ball.vz=4
    stepPractice(s,idle)
    expect(s.setPiece).toMatchObject({team:0,kind:'kickIn',z:SIDE})
    s.selected=s.setPiece!.taker
    stepPractice(s,{...idle,pass:true})
    expect(s.restricted).toBeGreaterThanOrEqual(0)
    expect(s.ball.vz).toBeLessThan(0)
    for (let i=0;i<6;i++) stepPractice(s,idle)
    expect(s.setPiece).toBeUndefined()
    expect(s.ball.z).toBeLessThan(SIDE)
  })
  it('forces possession changes, blocks direct kick-in goals and clears on a second player',()=>{
    const s=practice('striker')
    award(s,'kickIn',0,{x:1,z:-SIDE})
    s.selected=s.setPiece!.taker
    for (let i=0;i<4*HZ;i++) stepPractice(s,idle)
    expect(s.setPiece?.team).toBe(1)
    s.selected=s.setPiece!.taker
    stepPractice(s,{...idle,shoot:true})
    for(let i=1;i<timings.stationary.contact;i++) stepPractice(s,idle)
    expect(s.restricted).toBe(s.selected)
    s.ball={...origin(),x:-END-.18,vx:-10}
    stepPractice(s,idle)
    expect(s.score).toEqual([0,0])
    expect(s.heldBy).toBe(6)
    touch(s,3)
    expect(s.restricted).toBe(-1)
  })
  it('gives a corner on a defensive deflection and a clearance on an attacking miss',()=>{
    const s=practice('striker')
    for (const last of [7,2]) {
      touch(s,last)
      Object.assign(s.ball,{x:END+BALL,z:5})
      expect(boundary(s)).toBe(true)
      if (last===7) expect(s.setPiece).toMatchObject({kind:'corner',team:0})
      else expect(s.heldBy).toBe(7)
    }
    for (let i=0;i<84;i++) stepSquads(s,[])
    expect(s.heldBy).toBe(-1)
    expect(s.ball.vx).toBeLessThan(0)
    goalClearance(s,0)
    s.players[6]!.keeper!.timer=239
    stepSquads(s,[])
    expect(s.setPiece).toMatchObject({kind:'indirect',team:1,x:-(END-8)})
  })
  it('enforces 4 seconds on a sixth foul kick, without cutting short a 6 m penalty',()=>{
    const s=practice('striker')
    for (const kind of ['ten','penalty'] as const) {
      award(s,kind,0,origin())
      s.selected=s.setPiece!.taker
      for(let i=0;i<240;i++) stepPractice(s,idle)
      expect(s.setPiece?.kind).toBe(kind==='ten'?'indirect':'penalty')
    }
    stepPractice(s,{...idle,z:1,shoot:true})
    expect(speed(s.ball)).toBe(0)
    for(let i=1;i<timings.stationary.contact;i++) stepPractice(s,idle)
    expect(s.setPiece).toBeUndefined()
    expect(s.ball.vz).toBeGreaterThan(0)
  })
  it('detects contact before the ball, penalizes the sixth team foul, then resets at halftime',()=>{
    const s=practice('striker')
    Object.assign(s.players[5]!,{x:.05,z:0})
    s.ball.x=1.6
    stepPractice(s,{...idle,x:1,action:'slide'})
    expect(s.setPiece).toMatchObject({kind:'direct',team:1})
    for (let i=1;i<6;i++) foul(s,0,{x:-6,z:0})
    expect(s.setPiece).toMatchObject({kind:'ten',team:1,x:-(END-12)})
    foul(s,0,{x:-(END-3),z:1})
    expect(s.setPiece).toMatchObject({kind:'penalty',team:1,x:-(END-8)})
    expect(s.fouls).toEqual([7,0])
    const clock=matchClock()
    clock.phase='interval'; clock.remaining=1
    stepMatch(clock,s,[])
    expect(s.fouls).toEqual([0,0])
  })
})

it('keeps goalkeepers in their areas and measures saves under identical shots',()=>{
  const ratings=[]
  for (const difficulty of ['easy','normal','hard'] as const) {
    let catches=0,parries=0,goals=0,dives=0
    for (let i=0;i<400;i++) {
      const s=practice('striker')
      s.seed=(i*2654435761)>>>0
      s.difficulty=difficulty
      s.started=true
      const x=END-14+(i%3)*3,z=(i%7)-3,v=[19,25,31,40][i%4]!,target=(i%17-8)*.29
      Object.assign(s.ball,{x,z,vx:v,vz:v*(target-z)/(END-x),powered:v===40,vy:v/10})
      for (let j=0;j<85 && !s.pause && s.lastTouch!==7 && !s.setPiece;j++) {
        stepPractice(s,idle)
        if (s.players[7]!.keeper!.mode==='dive') dives++
        if (!inArea(s.players[7]!,1)||!inArea(s.players[6]!,0)) throw Error('Keeper left area')
      }
      if (s.pause) goals++
      else if (s.heldBy===7) catches++
      else if (s.lastTouch===7) parries++
    }
    console.log(difficulty,{catches,parries,goals})
    expect(Math.min(catches,parries,goals,dives)).toBeGreaterThan(0)
    expect(catches+parries+goals).toBe(400)
    ratings.push(catches+parries)
  }
  expect(ratings[0]).toBeLessThan(ratings[1]!)
  expect(ratings[1]).toBeLessThan(ratings[2]!)
})

it('moves the struck half of the net, pins the frame and restores the exact mesh',()=>{
  const geo=new Float32BufferAttribute([END+1,.5,0,-(END+1),.5,0,END,1,0],3)
  const rest=geo.array.slice()
  const ripple=netMotion(geo)
  const hit={...origin(),x:END+.24,vx:25,tick:120}
  const ball={x:hit.x,y:BALL,z:0}
  ripple(hit,.12,ball)
  ripple(hit,.1,ball)
  expect(geo.getX(0)).toBeGreaterThan(END+1)
  expect(geo.getX(1)).toBe(-(END+1))
  expect(geo.getX(2)).toBe(END)
  expect(displacement(.1,26)).toBeCloseTo(2*displacement(.1,13))
  for(let i=0;i<15;i++) ripple(hit,.1,ball)
  expect(geo.array).toEqual(rest)
  expect(ripple(hit,.1,ball)).toBe(false)
})
