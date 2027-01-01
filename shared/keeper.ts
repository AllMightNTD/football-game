import { blockedBy } from './shots.ts'
import { AREA_RADIUS, END, HZ, MOUTH, OUTFIELD_COUNT, clamp, distance, keeperIndex, speed, stepBall, type Football, type Point, type Team } from './physics.ts'
import { draw, KEEPER, POWER_BAR, type PowerZone } from './tuning.ts'
import type { Practice, Player } from './training.ts'

export interface Keeper {
  mode: 'idle'|'track'|'ready'|'dive'|'collect'|'hold'|'recover'
  readTick?:number
  shotZone?:PowerZone
  reaction:number
  timer:number
  offset:number
  side:number
}
export const keeper = ():Keeper => ({mode:'idle',reaction:0,timer:0,offset:0,side:0})
export const ownEnd = (team:Team) => team ? END : -END
export function inArea(p:Point,team:Team) {
  return Math.hypot(p.x-ownEnd(team),Math.max(0,Math.abs(p.z)-MOUTH))<=AREA_RADIUS
}

export function hold(s:Practice, team:Team) {
  const idx=keeperIndex(team)
  const p=s.players[idx]!, k=p.keeper!
  k.mode='hold'
  p.facing={x:team?-1:1,z:0}
  k.timer=0
  p.vx=p.vz=0
  p.animation='idle'
  if (s.restricted!==idx) s.restricted=-1
  if (!s.kickoffLocked) s.kickoffTakerId=-1
  s.heldBy=s.lastTouch=idx
  s.dribbler=-1
  s.lastPasser=-1
  s.wallTouched=false
  s.effect=undefined
  Object.assign(s.ball,{x:p.x+p.facing.x*.3,z:p.z,y:.76,vy:0,vx:0,vz:0,spin:0,powered:false})
}

// Forecast a copy with the same spin decay, ground friction and bounces.
export function interceptZ(b:Football,x:number) {
  const sim={...b}
  for (let j=0;j<2*HZ && (x-sim.x)*sim.vx>0;j++) {
    const from=sim.x,z=sim.z
    stepBall(sim)
    if ((x-from)*(x-sim.x)<=0) return z+(sim.z-z)*(x-from)/(sim.x-from)
  }
  return sim.z
}

// Project the current flight, allowing for curl, reaction delay and imperfect reading.
export function updateKeeper(s:Practice,p:Player) {
  const k=p.keeper!, b=s.ball, cfg=KEEPER[s.difficulty]
  const end=ownEnd(p.team), dir=p.team ? -1 : 1
  const depth=(b.x-end)*dir
  if (k.mode==='hold') { k.timer++; return }
  if (k.mode==='recover' && --k.timer>0) { p.vx=p.vz=0; return }
  if (k.mode==='dive' && --k.timer<=0) {
    k.mode='recover'; k.timer=18; return
  }
  const toward=-b.vx*dir
  const eta=toward>1 ? (p.x-b.x)/b.vx : Infinity
  if (s.release && s.release.tick!==k.readTick && s.players[s.release.slot]!.team!==p.team) {
    k.readTick=s.release.tick
    k.shotZone=s.release.zone
    k.reaction=0
  }
  const danger=eta>=0 && eta<1.65 && toward>6
  const prepare=s.players.some(a=>a.team!==p.team && (a.charge || a.windup))
  const collect=depth>=0 && depth<AREA_RADIUS*.72 && inArea(b,p.team) && speed(b)<7 && Math.abs(b.z)<MOUTH+1.2
  let x=end+dir*clamp(2.35-depth*.048,.70,2.2)
  let z=clamp(b.z*clamp(5/(depth+2),.13,.78),-MOUTH+.3,MOUTH-.3)
  let pace=cfg.pace
  if (k.mode!=='dive') {
    k.mode=collect?'collect':prepare||danger?'ready':depth>END*1.35?'idle':'track'
    if (danger) {
      if (!k.reaction) k.offset=(draw(s)*2-1)*cfg.error
      k.reaction++
      const ready=k.reaction>=cfg.delay*HZ
      x=p.x
      if (ready) {
        z=clamp((b.spin?interceptZ(b,p.x):b.z+b.vz*eta)+k.offset,-MOUTH,MOUTH)
        if (eta<.35 && (Math.abs(z-p.z)>.45 || (b.y??0)>.88)) {
          k.side=Math.sign(z-p.z)||1
          k.mode='dive'
          k.timer=29
        }
      }
    } else {
      k.reaction=0
      if (collect) { x=b.x; z=b.z }
    }
  }
  if (k.mode==='dive') {
    pace*=1.37
    z=p.z+k.side*Math.max(0,k.timer-13)*.095
    x=p.x
  }
  const dx=x-p.x, dz=z-p.z
  const f=Math.min(9,pace/(Math.hypot(dx,dz)||1))
  p.vx=dx*f; p.vz=dz*f
  // Keep movement inside the penalty box with a safe margin.
  p.x=end+dir*clamp((p.x-end)*dir+p.vx*dir/HZ,.4,AREA_RADIUS-2.2)
  p.z=clamp(p.z+p.vz/HZ,-MOUTH-1.1,MOUTH+1.1)
  const a=Math.atan2(b.z-p.z,Math.abs(b.x-p.x)+.5)
  p.facing=k.mode==='dive' ? {x:dir*.28,z:k.side*.96} : {x:dir*Math.cos(a),z:Math.sin(a)}
  p.animation=k.mode==='dive'?'dive':speed(p)>.5?'run':'idle'
}

// Check every physics substep so fast shots cannot skip a keeper.
export function saveAttempt(s:Practice) {
  const b=s.ball
  if (Math.abs(b.x)<END-AREA_RADIUS) return false
  const index=keeperIndex(b.x>0 ? 1 : 0)
  const p=s.players[index]!, k=p.keeper!, cfg=KEEPER[s.difficulty]
  const v=speed(b), diving=k.mode==='dive'
  if (k.mode==='recover' || k.mode==='hold' || (s.lastTouch===index && s.loose)) return false
  if (!inArea(b,p.team) || Math.abs(b.x-p.x)>.52 || (b.y??0)>2.02) return false
  const spread=diving ? cfg.reach : .66
  const gap=Math.abs(b.z-p.z)
  if (gap>spread || (!diving && (b.y??0)>1.64)) return false
  const late=v>12 && k.reaction<cfg.delay*HZ
  const lowDriven=(b.y??0)<.25 && v>24
  const sweetPenalty=POWER_BAR.enabled && k.shotZone==='sweet' ? POWER_BAR.sweetSpotKeeperPenalty[s.difficulty] : 0
  const chance=clamp(cfg.save + (18-v)*.012 - .17*(gap/spread)**2 - (late ? .2 : 0) - (lowDriven ? .10 : 0) - sweetPenalty,.12,.99)
  k.mode='recover'; k.timer=diving?31:18
  k.shotZone=undefined
  if (v>6 && draw(s)>chance) { p.animation='hit'; return false }
  blockedBy(s,index)
  const backpass=s.players[s.lastTouch]?.team===p.team
  if (!backpass && (v<=6 || draw(s)<cfg.catch-(v-15)*.015-(diving ? .13 : 0)-(sweetPenalty ? .12 : 0))) {
    hold(s,p.team)
    return true
  }
  const side=Math.sign(b.z-p.z)||1
  s.restricted=-1
  s.lastTouch=index
  s.loose=9
  s.effect=undefined
  b.vx=(p.team?-1:1)*clamp(v*.37,5,13)
  b.vz=side*clamp(v*.27,2,10)
  b.spin=0; b.vy=1.6; b.powered=false
  return true
}

export function distribute(s:Practice,aim?:Point,gauge?:number,mode:'auto'|'throw'|'lowThrow'|'punt'='auto') {
  const p=s.players[s.heldBy]!, k=p.keeper!
  const forward=p.team?-1:1
  let dx=forward, dz=0, d=14
  if (aim && (aim.x || aim.z)) {
    const len=Math.hypot(aim.x,aim.z)||1
    dx=aim.x/len; dz=aim.z/len
    // Prevent kicking backward into own goal.
    if (dx*forward<-.2) { dx=forward*.4; dz=Math.sign(dz)||1; const l=Math.hypot(dx,dz); dx/=l; dz/=l }
  } else {
    const threat=(a:Player)=>Math.min(...s.players.slice(0,OUTFIELD_COUNT).filter(o=>o.team!==p.team).map(o=>distance(o,a)))
    const mate=s.players.slice(0,OUTFIELD_COUNT).filter(o=>o.team===p.team)
      .sort((a,b)=>distance(p,a)-distance(p,b)+1.3*(threat(b)-threat(a)))[0]!
    d=distance(p,mate)||1
    dx=(mate.x-p.x)/d; dz=(mate.z-p.z)/d
  }
  const g=clamp(gauge??.55,.15,1)
  const pace=mode==='auto' ? Math.min(23,Math.sqrt(11*d+16))
    : mode==='lowThrow' ? 14+10*g
    : mode==='throw' ? 11+11*g
    : 16+15*g
  const vy=mode==='auto' ? 1
    : mode==='lowThrow' ? .25
    : mode==='throw' ? 1.4+2.2*g
    : 5.5+4.8*g
  p.facing={x:dx,z:dz}; p.animation='pass'
  Object.assign(s.ball,{x:p.x+dx*.7,z:p.z+dz*.7,y:.7,vy,vx:dx*pace,vz:dz*pace,spin:0,powered:false})
  s.effect={tick:s.ticks,kind:mode==='punt'?'loft':'pass',power:pace,team:p.team,direction:{x:dx,z:dz},x:s.ball.x,z:s.ball.z,y:.7}
  s.heldBy=-1
  s.loose=10
  k.mode='recover'; k.timer=16
}
