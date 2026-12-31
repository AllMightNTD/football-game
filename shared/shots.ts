import { BALL, END, HZ, clamp, distance, shotSpeed, speed, type Football, type Point } from './physics.ts'
import { CURL, POWER, POWER_BAR, draw, type PowerZone, type ShotBarKind } from './tuning.ts'
import type { Controls, KickInput, Player, Practice } from './training.ts'

export const SHOT = { tapSeconds:.15, running:3, longRange:15, maxVolley:1.65, blend:.1, longCap:1.12 }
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
  assist?:Point & {weight:number}
  stamp?:KickInput
  // Values locked once on key release so contact frame never re-reads input or re-rolls deviation.
  gauge?:number; zone?:PowerZone; lockedPower?:number; lockedAngle?:number; lockedLift?:number; missRisk?:number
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

export function barKindFor(p:Player,action?:string):ShotBarKind {
  if (action==='power'||action==='curl'||action==='chip') return action
  if (distance(p,{x:p.team?-END:END,z:0})>SHOT.longRange) return 'long'
  return 'instep'
}

export function zoneFor(kind:ShotBarKind,g:number):PowerZone {
  const {center,halfWidth}=POWER_BAR.profiles[kind]
  if (g<center-halfWidth) return 'low'
  if (g<=center+halfWidth) return 'sweet'
  return 'high'
}

export function staminaFactor(stamina:number) {
  const {staminaFactorMin,staminaFactorMax}=POWER_BAR
  return staminaFactorMin+(staminaFactorMax-staminaFactorMin)*(1-clamp(stamina,0,1))
}

export function powerBarEval(state:{seed:number},kind:Style,g:number,stamina:number) {
  const barKind:ShotBarKind=kind==='power'||kind==='curl'||kind==='chip'||kind==='long'?kind:'instep'
  const profile=POWER_BAR.profiles[barKind]
  const clampedG=clamp(g,0,1)
  const zone=zoneFor(barKind,clampedG)
  const curveFn=(x:number)=>POWER_BAR.curve==='easeIn'?x*x:x
  const norm=curveFn(profile.center)||1
  const f=clamp(POWER_BAR.minPowerRatio+(1-POWER_BAR.minPowerRatio)*(curveFn(clampedG)/norm),POWER_BAR.minPowerRatio,1)
  const styleBonus=kind==='running'?1.04:1
  const power=profile.maxPower*f*styleBonus
  const distNorm=Math.abs(clampedG-profile.center)/profile.halfWidth
  const sf=staminaFactor(stamina)
  const sign=draw(state)<.5?-1:1
  const noise=(draw(state)*2-1)*profile.baseDev*.45
  const devDeg=clamp((profile.baseDev*.55+POWER_BAR.deviationSlopeDeg*distNorm+Math.abs(noise))*sf,0,POWER_BAR.maxDeviationDeg)
  const angleRad=sign*devDeg*Math.PI/180
  // Overhitting past the yellow zone increases launch loft and whiff risk.
  const overhit=Math.max(0,(clampedG-(profile.center+profile.halfWidth))/Math.max(.01,1-(profile.center+profile.halfWidth)))
  const underhit=Math.max(0,((profile.center-profile.halfWidth)-clampedG)/Math.max(.01,profile.center-profile.halfWidth))
  const missRisk=zone==='sweet'?0:clamp((overhit>.75?(overhit-.75)*.55:0)+(stamina<.25?underhit*.18:0),0,.35)
  return {barKind,gauge:clampedG,zone,power,deviationDeg:devDeg,angleRad,overhit,missRisk}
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
  const tapLimit=POWER_BAR.enabled?POWER_BAR.tapSeconds:SHOT.tapSeconds
  if (p.charge<tapLimit) return 'tap'
  if (distance(p,{x:p.team?-END:END,z:0})>SHOT.longRange) return 'long'
  if (speed(p)>=SHOT.running) return 'running'
  return speed(p)<.45?'stationary':'instep'
}

export function cancelPowerBar(p:Player,markCancelled=true) {
  if (p.barState==='charging') {
    p.barState=markCancelled?'cancelled':'idle'
    p.barCancelled=markCancelled
  } else if (!markCancelled) {
    p.barState='idle'
    p.barCancelled=false
  }
  p.charge=0
  p.barValue=0
  p.barKind=undefined
}

export function begin(p:Player,b:Football,kind:Style,aim:Point,lateral=0,state?:{seed:number}) {
  const q=Math.hypot(aim.x,aim.z)
  const dir=q?{x:aim.x/q,z:aim.z/q}:{x:p.team?-1:1,z:0}
  const side=lateral ? Math.sign(lateral)*(dir.x<0?-1:1) : kind==='curl'?CURL.defaultSide:(p.z<0?-1:1)
  const dt=timings[kind].contact/HZ
  const charge=p.charge
  const barVal=p.barValue
  const height=kind==='volley' ? clamp((b.y??0)+(b.vy??0)*dt-7.5*dt*dt,.23,SHOT.maxVolley):0
  const swing:Swing={kind,frame:0,aim:dir,side,charge,height}
  // Lock power, zone and deviation once on release (section 9.2 & 9.5).
  if (POWER_BAR.enabled && state && kind!=='tap' && kind!=='volley' && kind!=='whiff' && kind!=='blocked') {
    const barKind:ShotBarKind=kind==='power'||kind==='curl'||kind==='chip'||kind==='long'?kind:'instep'
    const profile=POWER_BAR.profiles[barKind]
    const g=barVal>0 ? barVal : kind==='power' ? profile.center : clamp(charge/profile.fillSeconds,0,1)
    const evaluated=powerBarEval(state,kind,g,p.stamina)
    swing.gauge=evaluated.gauge
    swing.zone=evaluated.zone
    swing.lockedPower=evaluated.power
    swing.lockedAngle=evaluated.angleRad
    swing.missRisk=evaluated.missRisk
    const baseLift=kind==='power'?4.4:kind==='chip'?6.5+1.8*evaluated.gauge:
      kind==='curl'?3.7:kind==='long'?2.1+1.6*evaluated.gauge:1.1+evaluated.gauge*1.65
    swing.lockedLift=baseLift+evaluated.overhit*(kind==='chip'?1.2:2.4)
    p.barState='released'
    p.barReleasedValue=evaluated.gauge
    p.barZone=evaluated.zone
    p.barKind=barKind
    p.barFeedback=26
  } else {
    p.barState='idle'
    p.barValue=0
    p.barKind=undefined
  }
  p.swing=swing
  p.facing=dir
  p.animation='kick'
  p.windup=timings[kind].contact
  p.recovery=timings[kind].contact?0:timings[kind].total
  p.vx=p.vz=p.charge=p.barValue=0
  if (p.skill==='dribbleMagnet') p.active=0
}

export function interrupt(p:Player) {
  cancelPowerBar(p,true)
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
  const curl=s.kind==='curl'
  const spinFor=(power:number)=>curl?s.side*Math.min(CURL.maxSpin,power*CURL.spinPerPower):0
  const yaw=Math.atan2(anchor.x,anchor.z)*.10
  if (s.lockedPower!==undefined && s.cpu===undefined) {
    const power=s.lockedPower
    // Mirror the seeded error about the attack axis for opposite curl sides.
    const spin=spinFor(power)
    const angle=curl?s.side*(s.lockedAngle??0):(s.lockedAngle??0)-yaw*.5
    const c=Math.cos(angle),sn=Math.sin(angle)
    const direction={x:s.aim.x*c-s.aim.z*sn,z:s.aim.z*c+s.aim.x*sn}
    const lift=s.lockedLift??(1.1+s.charge*1.65)
    return {power,direction,lift,spin}
  }
  const power=s.cpu??(s.kind==='tap'?18*t.multiplier:s.kind==='volley'?26*t.multiplier:shotSpeed(s.kind==='power'?1.3:s.charge)*t.multiplier)
  const error=t.degrees?(draw(state)*2-1)*t.degrees*Math.PI/180:0
  const limit=t.degrees*Math.PI/180
  const yawError=limit ? clamp(error-yaw,-limit,limit) : -yaw
  const spin=spinFor(power)
  const angle=curl?error:yawError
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
