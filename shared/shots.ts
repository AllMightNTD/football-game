import { BALL, END, HZ, clamp, distance, shotSpeed, speed, type Football, type Point } from './physics.ts'
import { POWER, draw } from './tuning.ts'
import type { Controls, Player, Practice } from './training.ts'

export const SHOT = { tapSeconds:.14, running:3, longRange:15, maxVolley:1.65, blend:.1, curl:.94, longCap:1.12 }
const shot=(contact:number,follow:number,recovery:number,multiplier:number,degrees=0)=>({
  contact,follow,recovery,multiplier,degrees,total:contact+follow+recovery,
})
// One-based frames at the fixed simulation rate. Miss and block are reaction tracks.
export const timings={
  instep:shot(10,9,8,1),
  stationary:shot(11,9,8,1),
  running:shot(9,10,8,1.04,1),
  tap:shot(11,5,7,.78),
  power:shot(Math.round(POWER.windup*HZ),9,6,POWER.multiplier,POWER.degrees),
  curl:shot(13,11,8,.92),
  chip:shot(10,7,8,.73),
  volley:shot(12,13,11,1.06,2),
  long:shot(17,11,9,SHOT.longCap,3),
  whiff:shot(0,9,9,0),
  blocked:shot(0,6,10,0),
}
export type Style=keyof typeof timings
export type Swing={
  kind:Style; frame:number; aim:Point; charge:number; side:number; height:number
  fixed?:boolean; controlled?:boolean; cpu?:number
}
export function phase(s:Swing) {
  const t=timings[s.kind]
  return s.frame<t.contact?'windup':s.frame===t.contact && t.contact?'contact':
    s.frame<=t.contact+t.follow?'follow':'recovery'
}
export function blockedBy(s:Practice,index:number) {
  const shooter=s.players[s.lastTouch], opponent=s.players[index]
  if (shooter?.swing && shooter.team!==opponent?.team &&
    (phase(shooter.swing)==='follow'||phase(shooter.swing)==='contact') &&
    shooter.swing.kind!=='blocked' && shooter.swing.kind!=='whiff') {
    reaction(shooter,'blocked')
    s.effect=undefined
  }
}

export function canAim(p:Player,b:Football) {
  const y=b.y??0
  if (y>SHOT.maxVolley+.35) return false
  if (distance(p,b)<=1.34) return true
  // Anticipate an incoming pass rather than magnetising a ball outside playing distance.
  const dt=(y>.42?timings.volley.contact:timings.tap.contact)/HZ
  return distance(p,{x:b.x+b.vx*dt,z:b.z+b.vz*dt})<=1.2
}
export function selectShot(p:Player,b:Football,cmd:Controls):Style {
  if (!canAim(p,b)) return 'whiff'
  if ((b.y??0)>.42 || ((b.y??0)>.12 && (b.vy??0)>2)) return 'volley'
  if (cmd.action==='power'||cmd.action==='curl'||cmd.action==='chip') return cmd.action
  if (p.charge<SHOT.tapSeconds) return 'tap'
  if (distance(p,{x:p.team?-END:END,z:0})>SHOT.longRange) return 'long'
  if (speed(p)>=SHOT.running) return 'running'
  return speed(p)<.45?'stationary':'instep'
}

export function begin(p:Player,b:Football,kind:Style,aim:Point,vertical=0) {
  const q=Math.hypot(aim.x,aim.z)
  const dir=q?{x:aim.x/q,z:aim.z/q}:{x:p.team?-1:1,z:0}
  const side=vertical ? Math.sign(vertical)*(dir.x<0?-1:1) : (p.z<0?-1:1)
  const dt=timings[kind].contact/HZ
  p.swing={kind,frame:0,aim:dir,side,charge:p.charge,height:kind==='volley' ?
    clamp((b.y??0)+(b.vy??0)*dt-7.5*dt*dt,.23,SHOT.maxVolley):0}
  p.facing=dir
  p.animation='kick'
  p.windup=timings[kind].contact
  p.recovery=timings[kind].contact?0:timings[kind].total
  p.vx=p.vz=p.charge=0
  if (p.skill==='dribbleMagnet') p.active=0
}

export function interrupt(p:Player) {
  p.swing=undefined
  p.windup=p.charge=p.vx=p.vz=0
  p.animation='hit'
  p.recovery=19
}

export function reaction(p:Player,kind:'whiff'|'blocked') {
  if (!p.swing) return
  p.swing={...p.swing,kind,frame:1}
  p.windup=p.charge=0
  p.recovery=timings[kind].total
  p.animation='kick'
}

// Returns the initial trajectory only at contact. Rotation of the supporting hip and
// the toe anchor both influence the shot, but the locked aiming vector dominates.
export function trajectory(state:Practice,s:Swing,anchor:Point) {
  const t=timings[s.kind]
  const power=s.cpu??shotSpeed(s.kind==='power'?1.3:s.charge)*t.multiplier
  const spin=s.kind==='curl'?SHOT.curl*s.side:0
  const yaw=Math.atan2(anchor.x,anchor.z)*.10
  const error=t.degrees?(draw(state)*2-1)*t.degrees*Math.PI/180:0
  const limit=t.degrees*Math.PI/180
  const yawError=limit ? clamp(error-yaw,-limit,limit) : -yaw
  const angle=-(.285+Math.max(0,26-power)*.012)*spin+yawError
  const c=Math.cos(angle),sn=Math.sin(angle)
  const direction={x:s.aim.x*c-s.aim.z*sn,z:s.aim.z*c+s.aim.x*sn}
  const lift=s.cpu?0:s.kind==='power'?4.4:s.kind==='chip'?6.9+1.3*s.charge:
    s.kind==='curl'?3.7:s.kind==='tap'?.5:s.kind==='volley'?1.1-s.height*1.7:
    s.kind==='long'?2.1+1.6*s.charge:1.1+s.charge*1.65
  return {power,direction,lift,spin}
}

export function contactPoint(p:Player,anchor:Point) {
  const {x,z}=p.swing!.aim
  const forward=anchor.z+BALL
  return {x:p.x+forward*x+anchor.x*z,z:p.z+forward*z-anchor.x*x}
}
