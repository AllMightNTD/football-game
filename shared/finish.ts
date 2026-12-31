import { BALL, END, HZ, SIDE, clamp, distance, speed } from './physics.ts'
import { assistShot } from './assist.ts'
import { touch } from './futsal.ts'
import { POWER, POWER_BAR, SHOT_AIM, draw } from './tuning.ts'
import { anchorAt } from './shotPose.ts'
import { SHOT, begin, contactPoint, interrupt, phase, reaction, selectShot, timings, trajectory } from './shots.ts'
import type { Controls, Player, Practice } from './training.ts'

export function requestShot(s:Practice,i:number,cmd:Controls,nearest:boolean,owner:number,local=false) {
  const p=s.players[i]!, b=s.ball
  if (p.barCancelled || (p.barState==='charging' && (!nearest || s.loose))) {
    // Charging was cancelled mid-hold (lost ball, collision, state change): do not fire a shot on release.
    p.barCancelled=false
    p.barState='idle'
    p.charge=p.barValue=0
    return
  }
  if (p.recovery || p.swing || p.burst || s.heldBy>=0) return
  // A delayed release cannot add artificial hold time or exceed observed possession.
  if(cmd.heldTicks!==undefined && p.barState==='charging' && p.charge>cmd.heldTicks/HZ+1e-9) {
    p.charge=cmd.heldTicks/HZ
    p.barValue=clamp(p.charge/POWER_BAR.profiles[p.barKind!].fillSeconds,0,1)
  }
  const controlled=nearest && !s.loose && (owner===i || (owner<0 && speed(b)<(SHOT_AIM.enabled ? 12 : 10) && (b.y??0)<.42))
  if (cmd.action==='power' && (!controlled || p.reload)) return
  const kind=selectShot(p,b,cmd)
  if (cmd.action==='power' && kind!=='power') return
  const input=cmd.aim??cmd
  const aim=kind==='curl' ? {x:p.team?-1:1,z:0} : input.x||input.z ? input : p.facing
  const seed=s.seed
  begin(p,b,kind,aim,input.z,s)
  if(cmd.stamp) p.swing!.stamp={...cmd.stamp,seed}
  p.swing!.controlled=controlled && kind!=='volley' && kind!=='whiff'
  assistShot(s,p,p.swing!,local)
}

// Follow-through and recovery continue even when the keeper has already caught the ball.
export function afterContact(p:Player,cmd?:Controls) {
  const a=p.swing
  if (!a || p.windup) return
  const t=timings[a.kind]
  const cancel=!!(cmd?.x || cmd?.z) && a.kind!=='blocked' && a.kind!=='whiff'
  if (++a.frame>t.total || (cancel && phase(a)==='recovery')) {
    p.swing=undefined
    p.animation='idle'
    p.recovery=0
  } else p.recovery=t.total-a.frame+1
}

export function advanceSwing(s:Practice,i:number) {
  const p=s.players[i]!, a=p.swing!, b=s.ball
  if (!p.windup) return
  const t=timings[a.kind]
  const d=distance(p,b), y=b.y??0
  if (s.heldBy>=0 || (a.controlled && s.loose && s.lastTouch!==i)) {
    interrupt(p)
    return
  }
  a.frame++
  p.windup=t.contact-a.frame
  p.charge=a.kind==='power'?1.3*a.frame/t.contact:0
  if (a.controlled && !a.fixed && d<1.36 && y<.42 && (SHOT_AIM.enabled ? (a.frame===1 || speed(b)<14) : speed(b)<12) && s.dribbler<0) {
    // A planted strike can turn around the ball. A free pass or volley keeps travelling.
    s.dribbler=i
    touch(s,i)
    const target=contactPoint(p,anchorAt(p.role,{...a,frame:t.contact}))
    const from=Math.atan2(b.z-p.z,b.x-p.x)
    const turn=Math.atan2(target.z-p.z,target.x-p.x)-from
    const angle=from+clamp(Math.atan2(Math.sin(turn),Math.cos(turn)),-.48,.48)
    const reach=d+(Math.max(.65,distance(p,target))-d)*.32
    if (Math.abs(Math.sin((angle-from)/2))>.006 || distance(b,target)>.13) {
      b.x=p.x+Math.cos(angle)*reach
      b.z=p.z+Math.sin(angle)*reach
    }
    b.vx=b.vz=b.spin=0
  }
  if (p.windup) return
  p.charge=0
  const volley=a.kind==='volley'
  const late=Math.max(0,(d-1.04)/.3,volley?Math.abs(y-a.height)-.2:0)
  const badTiming=!a.fixed && a.missRisk ? draw(s)<a.missRisk : false
  if (!a.fixed && (d>1.34 || (volley ? y<.20 || y>SHOT.maxVolley : y>.58) ||
      (s.dribbler>=0 && s.dribbler!==i) || (late>0 && draw(s)<late*.68) || badTiming)) {
    reaction(p,'whiff')
    return
  }
  if (volley) a.height=y
  const anchor=anchorAt(p.role,a)
  const point=contactPoint(p,anchor)
  const {power,direction,lift,spin}=trajectory(s,a,anchor)
  if (!a.fixed) {
    b.x=clamp(point.x,-END,END)
    b.z=clamp(point.z,-SIDE+BALL,SIDE-BALL)
  }
  Object.assign(b,{vx:direction.x*power,vz:direction.z*power,vy:lift,y:volley?y:0,spin,powered:power>31})
  if (spin) b.curveRange=Math.abs((p.team?-END:END)-b.x)
  else delete b.curveRange
  const kind=a.kind==='power'||a.kind==='curl'||a.kind==='chip'?a.kind:'shot'
  s.effect={tick:s.ticks,kind,power,team:p.team,direction,x:b.x,z:b.z,y:b.y}
  s.release={tick:s.ticks,slot:i,kind:a.kind,x:b.x,z:b.z,y:b.y??0,vx:b.vx,vz:b.vz,power,zone:a.zone}
  if(a.stamp) Object.assign(s.release,{stamp:a.stamp,side:a.side,gauge:a.gauge,assist:a.assist,
    vy:lift,spin,curveRange:b.curveRange,powered:b.powered})
  if (s.kickoffLocked) s.kickoffLocked=false
  touch(s,i)
  s.dribbler=-1
  s.loose=12
  p.recovery=t.follow+t.recovery+1
  if (POWER_BAR.enabled) {
    p.stamina=Math.max(0,p.stamina-(a.kind==='power'?POWER_BAR.powerStaminaCost:POWER_BAR.shotStaminaCost))
  }
  if (a.kind==='power') p.reload=Math.round(POWER.cooldown*HZ)
}
