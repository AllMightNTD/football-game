import { BALL, END, HZ, clamp, curlLaunchAim, distance, shotSpeed, speed, type Football, type Point } from './physics.ts'
import { CURL, POWER, POWER_BAR, draw, type BarKind, type PowerZone, type TimedGrade } from './tuning.ts'
import type { Controls, KickInput, Pass, Player, Practice } from './training.ts'

export const SHOT = { tapSeconds:.12, running:3, longRange:20, maxVolley:1.65, blend:.1, longCap:1.10 }
const PASS_BAR_KINDS = new Set<string>(['pass','oneTwo','drivenPass','through','loftThrough','threadedThrough','loft','drivenCross','earlyCross','lowCross'])
export function isPassBarKind(kind?: string): kind is Pass {
  return !!kind && PASS_BAR_KINDS.has(kind)
}
const shot=(contact:number,follow:number,recovery:number,multiplier:number,degrees=0)=>({
  contact,follow,recovery,multiplier,degrees,total:contact+follow+recovery,
})
// One-based frames at the fixed simulation rate. Miss and block are reaction tracks.
export const timings={
  instep:shot(10,9,8,1),
  stationary:shot(11,9,8,1),
  running:shot(9,10,8,1.04,1),
  driven:shot(10,9,8,1.07,.8),
  tap:shot(10,5,7,.78),
  power:shot(Math.round(POWER.windup*HZ),10,7,POWER.multiplier,POWER.degrees),
  curl:shot(12,11,8,.94),
  trivela:shot(12,10,8,.96,.8),
  chip:shot(10,7,8,.73),
  volley:shot(12,13,11,1.06,2),
  long:shot(16,11,9,SHOT.longCap,2.5),
  whiff:shot(0,9,9,0),
  blocked:shot(0,6,10,0),
}
export type Style=keyof typeof timings
export type Swing={
  kind:Style; frame:number; aim:Point; charge:number; side:number; height:number; foot?:'L'|'R'
  fixed?:boolean; controlled?:boolean; cpu?:number; timed?:TimedGrade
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

export function barKindFor(p:Player,action?:string):BarKind {
  if (action && action in POWER_BAR.profiles) return action as BarKind
  if (distance(p,{x:p.team?-END:END,z:0})>SHOT.longRange) return 'long'
  return 'instep'
}

export function zoneFor(kind:BarKind,g:number):PowerZone {
  const {center,halfWidth}=POWER_BAR.profiles[kind]
  if (g<POWER_BAR.sweetMin) return 'low'
  if (g<=clamp(center+halfWidth,0,1)) return 'sweet'
  return 'high'
}

export function staminaFactor(stamina:number) {
  const {staminaFactorMin,staminaFactorMax}=POWER_BAR
  return staminaFactorMin+(staminaFactorMax-staminaFactorMin)*(1-clamp(stamina,0,1))
}

export function powerBarEval(state:{seed:number},kind:Style,g:number,stamina:number,profileOverride?:BarKind) {
  const barKind:BarKind=profileOverride ?? (kind==='power'||kind==='curl'||kind==='chip'||kind==='trivela'||kind==='long'?kind:'instep')
  const profile=POWER_BAR.profiles[barKind]
  const clampedG=clamp(g,0,1)
  const zone=zoneFor(barKind,clampedG)
  const curveFn=(x:number)=>POWER_BAR.curve==='easeIn'?x*x:x
  // Smooth FCO 4-bar ramp: 1–3.2 bars scale power cleanly while remaining razor-accurate.
  const f=clamp(POWER_BAR.minPowerRatio+(1-POWER_BAR.minPowerRatio)*curveFn(clampedG),POWER_BAR.minPowerRatio,1)
  const styleBonus=kind==='running'?1.03:kind==='driven'?1.07:1
  const power=profile.maxPower*f*styleBonus
  const hi=clamp(profile.center+profile.halfWidth,0,1)
  const overhit=Math.max(0,(clampedG-hi)/Math.max(.01,1-hi))
  const underhit=Math.max(0,(POWER_BAR.sweetMin-clampedG)/Math.max(.01,POWER_BAR.sweetMin))
  const distNorm=overhit*3.2+underhit*.35
  const sf=staminaFactor(stamina)
  const sign=draw(state)<.5?-1:1
  const noise=(draw(state)*2-1)*profile.baseDev*.45
  const devDeg=clamp((profile.baseDev*.45+POWER_BAR.deviationSlopeDeg*distNorm+Math.abs(noise))*sf,0,POWER_BAR.maxDeviationDeg)
  const angleRad=sign*devDeg*Math.PI/180
  const missRisk=zone==='sweet'?0:clamp((overhit>.70?(overhit-.70)*.48:0)+(stamina<.22?underhit*.15:0),0,.30)
  return {barKind,gauge:clampedG,zone,power,deviationDeg:devDeg,angleRad,overhit,missRisk}
}

export function canAim(p:Player,b:Football) {
  const y=b.y??0
  if (y>SHOT.maxVolley+.35) return false
  if (distance(p,b)<=1.45) return true
  // Anticipate an incoming pass rather than magnetising a ball outside playing distance.
  const dt=(y>.42?timings.volley.contact:timings.tap.contact)/HZ
  return distance(p,{x:b.x+b.vx*dt,z:b.z+b.vz*dt})<=1.28
}
export function selectShot(p:Player,b:Football,cmd:Controls):Style {
  if (!canAim(p,b)) return 'whiff'
  if ((b.y??0)>.42 || ((b.y??0)>.12 && (b.vy??0)>2)) return 'volley'
  if (cmd.action==='power'||cmd.action==='curl'||cmd.action==='chip'||cmd.action==='trivela'||cmd.action==='driven') return cmd.action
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

// Compute natural FCO curve side (+1 = shooter's right, -1 = shooter's left).
function curveSide(p:Player,dir:Point,kind:Style,lateral:number) {
  const attackSign=dir.x<0?-1:1
  if (kind==='curl'||kind==='trivela') {
    // Bend naturally toward the far corner when shooting from wide, or follow held vertical aim.
    let bendZ=Math.abs(lateral)>.08 ? Math.sign(lateral)
      : Math.abs(p.z)>.6 ? -Math.sign(p.z)
      : CURL.defaultSide*attackSign
    if (kind==='trivela') bendZ=-bendZ
    return bendZ*attackSign
  }
  return lateral ? Math.sign(lateral)*attackSign : (p.z<0?-1:1)
}

function chooseFoot(p:Player,b:Football,dir:Point,kind:Style,side:number):'L'|'R' {
  if (kind==='curl') return side>0?'L':'R'
  if (kind==='trivela') return side<0?'L':'R'
  const rightDot=-dir.z*(b.x-p.x)+dir.x*(b.z-p.z)
  return rightDot<-.14?'L':'R'
}

export function begin(p:Player,b:Football,kind:Style,aim:Point,lateral=0,state?:{seed:number},barOverride?:BarKind) {
  const q=Math.hypot(aim.x,aim.z)
  const dir=q?{x:aim.x/q,z:aim.z/q}:{x:p.team?-1:1,z:0}
  const side=curveSide(p,dir,kind,lateral)
  const foot=chooseFoot(p,b,dir,kind,side)
  const dt=timings[kind].contact/HZ
  const charge=p.charge
  const barVal=p.barValue
  const height=kind==='volley' ? clamp((b.y??0)+(b.vy??0)*dt-7.5*dt*dt,.23,SHOT.maxVolley):0
  const swing:Swing={kind,frame:0,aim:dir,side,height,charge,foot}
  // Lock power, zone and deviation once on release so contact never re-reads input.
  if (POWER_BAR.enabled && state && kind!=='tap' && kind!=='volley' && kind!=='whiff' && kind!=='blocked') {
    const barKind:BarKind=barOverride ?? (kind==='power'||kind==='curl'||kind==='chip'||kind==='trivela'||kind==='long'?kind:'instep')
    const profile=POWER_BAR.profiles[barKind]
    const g=barVal>0 ? barVal : kind==='power' ? profile.center : clamp(charge/profile.fillSeconds,0,1)
    const evaluated=powerBarEval(state,kind,g,p.stamina,barKind)
    swing.gauge=evaluated.gauge
    swing.zone=evaluated.zone
    swing.lockedPower=evaluated.power
    swing.lockedAngle=evaluated.angleRad
    swing.missRisk=evaluated.missRisk
    const baseLift=barKind==='clearance'?5.8+evaluated.gauge*3.2:barKind==='penalty'?.75+evaluated.gauge*2.2:
      barKind==='freeKick'?2.4+evaluated.gauge*2.5:kind==='driven'?.35:kind==='power'?3.4+evaluated.gauge*1.2:
      kind==='chip'?7.0+1.8*evaluated.gauge:kind==='curl'?4.1+evaluated.gauge*1.3:
      kind==='trivela'?3.2+evaluated.gauge*1.1:kind==='long'?2.2+1.6*evaluated.gauge:.9+evaluated.gauge*1.75
    const overhitMult=barKind==='penalty'?4.4:barKind==='freeKick'?4.0:kind==='chip'?1.4:3.2
    swing.lockedLift=baseLift+evaluated.overhit*overhitMult
    p.barState='released'
    p.barReleasedValue=evaluated.gauge
    p.barZone=evaluated.zone
    p.barKind=barKind
    p.barFeedback=26
    p.timedGrade=undefined
  } else {
    p.barState='idle'
    p.barValue=0
    p.barKind=undefined
    p.timedGrade=undefined
  }
  p.swing=swing
  p.facing=dir
  p.animation='kick'
  p.windup=timings[kind].contact
  p.recovery=timings[kind].contact?0:timings[kind].total
  // Preserve approach momentum on running/curved strikes instead of dead-stopping.
  const keepRun=kind==='running'||kind==='instep'||kind==='curl'||kind==='trivela'||kind==='driven'
  if (keepRun) { p.vx*=.62; p.vz*=.62 }
  else p.vx=p.vz=0
  p.charge=p.barValue=0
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
  const trivela=s.kind==='trivela'
  const curved=curl||trivela
  const spinFor=(power:number)=>curved?s.side*Math.min(CURL.maxSpin,power*CURL.spinPerPower*(trivela?.78:1)):0
  function launch(power:number,lift:number,spin:number,error:number) {
    const aim=curl && s.assist ? curlLaunchAim(state.ball,s.assist,power,lift,spin) : s.aim
    const c=Math.cos(error),sn=Math.sin(error)
    const direction={x:aim.x*c-aim.z*sn,z:aim.z*c+aim.x*sn}
    return {power,direction,lift,spin}
  }
  const yaw=Math.atan2(anchor.x,anchor.z)*.08
  if (s.lockedPower!==undefined && s.cpu===undefined) {
    const power=s.lockedPower
    const spin=spinFor(power)
    const angle=curved?s.side*(s.lockedAngle??0):(s.lockedAngle??0)-yaw*.45
    const lift=s.lockedLift??(.9+(s.gauge??s.charge)*1.75)
    return launch(power,lift,spin,angle)
  }
  const power=s.cpu??(s.kind==='tap'?18*t.multiplier:s.kind==='volley'?26*t.multiplier:shotSpeed(s.kind==='power'?1.3:s.charge)*t.multiplier)
  const error=t.degrees?(draw(state)*2-1)*t.degrees*Math.PI/180:0
  const limit=t.degrees*Math.PI/180
  const yawError=limit ? clamp(error-yaw,-limit,limit) : -yaw
  const spin=spinFor(power)
  const angle=curved?error:yawError
  const lift=s.cpu?0:s.kind==='driven'?.35:s.kind==='power'?3.9:s.kind==='chip'?7.0+1.4*s.charge:
    s.kind==='curl'?4.3:s.kind==='trivela'?3.4:s.kind==='tap'?.45:s.kind==='volley'?1.1-s.height*1.7:
    s.kind==='long'?2.2+1.6*s.charge:1.0+s.charge*1.65
  return launch(power,lift,spin,angle)
}

export function contactPoint(p:Player,anchor:Point) {
  const {x,z}=p.swing!.aim
  const forward=anchor.z+BALL
  return {x:p.x+forward*x+anchor.x*z,z:p.z+forward*z-anchor.x*x}
}
