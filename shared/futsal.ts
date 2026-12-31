import { AREA_RADIUS, BALL, END, HZ, MOUTH, SIDE, clamp, distance, origin, type Point, type Team } from './physics.ts'
import { POWER_BAR } from './tuning.ts'
import { cancelPowerBar, zoneFor } from './shots.ts'
import { hold, inArea, ownEnd } from './keeper.ts'
import type { Controls, Practice } from './training.ts'

export const calls = {
  kickIn:'Đá biên', corner:'Phạt góc', direct:'Đá phạt trực tiếp', indirect:'Đá phạt gián tiếp',
  penalty:'Phạt đền 6 m', ten:'Lỗi tích lũy · 10 m',
}
export interface SetPiece extends Point {
  kind:keyof typeof calls
  team:Team
  taker:number
  time:number
}
export const other = (team:Team):Team=>team===1?0:1
export function touch(s:Practice,index:number) {
  s.lastTouch=index
  if (s.restricted!==index) s.restricted=-1
  if (!s.kickoffLocked && s.kickoffTakerId>=0 && index!==s.kickoffTakerId) s.kickoffTakerId=-1
}

export function award(s:Practice, kind:SetPiece['kind'], team:Team, point:Point) {
  let x=clamp(point.x,-END+.4,END-.4), z=clamp(point.z,-SIDE+.4,SIDE-.4)
  const sign=team===0?1:-1
  const shot=kind==='ten'||kind==='penalty'
  if (shot) { x=sign*(END-(kind==='ten'?AREA_RADIUS+4:AREA_RADIUS)); z=0 }
  if (kind==='corner') { x=sign*(END-.15); z=Math.sign(point.z)* (SIDE-.15) }
  if (kind==='kickIn') z=Math.sign(point.z)*SIDE
  if (kind==='indirect' && inArea(point,other(team))) {
    z=clamp(z,-MOUTH,MOUTH)
    x=sign*(END-AREA_RADIUS)
  }
  s.ball={...origin(),x,z}
  s.heldBy=s.dribbler=s.restricted=-1
  s.kickoffLocked=false
  s.kickoffTakerId=-1
  s.loose=0
  s.effect=undefined
  const candidates=[team*3,team*3+1,team*3+2]
  const taker=candidates.sort((a,b)=>distance(s.players[a]!,s.ball)-distance(s.players[b]!,s.ball))[0]!
  s.setPiece={team,kind,taker,x,z,time:0}
  for (const [i,p] of s.players.entries()) {
    cancelPowerBar(p,false)
    p.swing=undefined
    p.active=p.charge=p.burst=p.windup=p.recovery=p.vx=p.vz=0
    p.animation='idle'
    if (p.keeper) {
      p.keeper.mode='idle'; p.keeper.reaction=0; p.keeper.timer=0
      p.x=ownEnd(p.team)+(p.team?-1:1)*(shot ? .12 : .73)
      p.z=0
    } else if (i===taker) {
      p.x=clamp(x-sign*.76,-END+.3,END-.3)
      p.z=z
      p.facing={x:sign,z:0}
      if (kind==='corner'||kind==='kickIn') {
        p.x=x
        p.z=z-Math.sign(z)*.6
        p.facing={x:kind==='corner'?-sign*.6:0,z:-Math.sign(z)*(kind==='corner' ? .8 : 1)}
      }
    } else if (shot) {
      p.x=sign*(Math.abs(x)-5.4)
      p.z=(i-2.5)*2
    } else if (distance(p,s.ball)<(p.team!==team?5:1.6)) {
      // Move the wall away from the touchline, without pushing a runner off the pitch.
      const ux=x>0?-1:1, uz=z>0?-1:1
      p.x=x+ux*(5.1+.35*(i%3))
      p.z=z+uz*(1+i*1.35)
    }
  }
}

export function goalClearance(s:Practice,team:Team) {
  const p=s.players[6+team]!
  p.x=ownEnd(team)+(team?-1:1)*1.1
  p.z=0; p.facing={x:team?-1:1,z:0}
  s.setPiece=undefined
  s.restricted=6+team
  hold(s,team)
}

export function boundary(s:Practice) {
  const b=s.ball
  const last=s.players[s.lastTouch]?.team ?? (b.x>=0 ? 0 : 1)
  if (Math.abs(b.z)>=SIDE+BALL) {
    award(s,'kickIn',other(last),b)
    return true
  }
  if (Math.abs(b.x)<END+BALL) return false
  const defending:Team=b.x>0?1:0
  if (last===defending) award(s,'corner',other(defending),{x:b.x,z:b.z || 1})
  else goalClearance(s,defending)
  return true
}

export function foul(s:Practice,offender:Team,point:Point) {
  const count=++s.fouls[offender]
  const kind=inArea(point,offender)?'penalty':count>=6?'ten':'direct'
  award(s,kind,other(offender),point)
}

// The taker may aim but all actors stay still until the kick.
export function restartCommand(s:Practice,cmd:Controls|undefined,auto:boolean):Controls|undefined {
  const play=s.setPiece!
  const {kind,team}=play
  const shot=kind==='ten'||kind==='penalty'
  play.time++
  if (kind!=='penalty' && play.time>=4*HZ && !cmd?.shoot && (shot || !cmd?.pass)) {
    if (kind==='corner') goalClearance(s,other(team))
    else award(s,kind==='kickIn'?'kickIn':'indirect',other(team),play)
    return
  }
  const p=s.players[play.taker]!
  if (cmd && (cmd.x || cmd.z)) {
    const x=shot ? (team?-1:1) : cmd.x
    const z=shot ? cmd.z*(kind==='ten' ? .18 : .31) : cmd.z
    const d=Math.hypot(x,z)
    p.facing={x:x/d,z:z/d}
  }
  if (cmd?.charging) {
    if (POWER_BAR.enabled) {
      const barKind=cmd.action && cmd.action in POWER_BAR.profiles ? cmd.action as keyof typeof POWER_BAR.profiles
        : kind==='penalty'?'penalty':kind==='direct'||kind==='ten'?'freeKick':kind==='corner'?'loft':kind==='kickIn'?'pass':'instep'
      const profile=POWER_BAR.profiles[barKind]
      p.barState='charging'
      p.barKind=barKind
      p.charge=Math.min(POWER_BAR.maxWindupHoldSeconds,p.charge+1/HZ)
      p.barValue=clamp(p.charge/profile.fillSeconds,0,1)
      p.barZone=zoneFor(barKind,p.barValue)
    } else {
      p.charge=Math.min(1.3,p.charge+1/HZ)
      p.barValue=clamp(p.charge/1.3,0,1)
    }
  } else if (!cmd?.charging && !cmd?.shoot && !cmd?.pass) {
    cancelPowerBar(p,false)
  }
  if (kind==='penalty' && play.time>=10*HZ) auto=true
  if (auto && play.time>=40) return {x:0,z:0,charging:false,shoot:shot,pass:!shot,sprint:false,change:false}
  if (cmd && (cmd.shoot || (!shot && cmd.pass))) return cmd
}
