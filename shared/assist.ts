import { BALL, END, HZ, MOUTH, PLAYER, SIDE, clamp, distance, pitch, stepBall, type Point } from './physics.ts'
import { ASSIST, draw } from './tuning.ts'
import type { Swing } from './shots.ts'
import type { Pass, Player, Practice } from './training.ts'

export type Receiver=Point & {slot:number;blocked:boolean;until:number}
export const passReach=BALL+PLAYER+.13
const unit=(x:number,z:number)=>{
  const d=Math.hypot(x,z)||1
  return {x:x/d,z:z/d}
}
function degrees(a:Point,b:Point) {
  return Math.acos(clamp(a.x*b.x+a.z*b.z,-1,1))*180/Math.PI
}
function mix(a:Point,b:Point,weight:number) {
  return unit(a.x+(b.x-a.x)*weight,a.z+(b.z-a.z)*weight)
}
function obstructed(s:Practice,p:Player,end:Point) {
  const dx=end.x-p.x,dz=end.z-p.z
  return s.players.some(o=>{
    if(o.team===p.team) return false
    const t=((o.x-p.x)*dx+(o.z-p.z)*dz)/(dx*dx+dz*dz)
    return t>0 && t<=1 && Math.hypot(p.x+dx*t-o.x,p.z+dz*t-o.z)<ASSIST.laneRadius
  })
}

// Use the real drag and bounce law on a copy. No lookahead during flight.
function arrival(range:number,power:number,lift:number) {
  const sim={x:-END,z:0,vx:power,vz:0,y:0,vy:lift}
  const line=-END+Math.max(0,range-passReach)
  for(let i=0;i<HZ*ASSIST.maxFlight && sim.vx>0;i++) {
    const from=sim.x
    stepBall(sim)
    if(sim.x>=line && sim.x>from) return (i+(line-from)/(sim.x-from))/HZ
  }
}

// Run once on the simulation that owns the ball. Slot order breaks exact ties.
// When gauge (0..1) is supplied from the unified FCO power bar, low power prefers
// closer teammates while higher power (>2 bars) skips near teammates to pick farther runners.
export function assistPass(s:Practice,index:number,kind:Pass,aim:Point,strength:number,power:number,lift:number,lead:number,gauge?:number) {
  const p=s.players[index]!, held=!!(aim.x||aim.z)
  const raw=held?unit(aim.x,aim.z):p.facing
  const cone=held?ASSIST.keyCone:ASSIST.facingCone
  const maxRange=pitch.length*ASSIST.radius[kind]
  const desiredDist=gauge!==undefined ? maxRange*clamp(.16+gauge*.84,.16,1) : undefined
  let best=Infinity, direction=raw, receiver:Receiver|undefined
  for(const [slot,mate] of s.players.entries()) {
    if(mate===p || mate.team!==p.team || mate.keeper || mate.recovery || mate.swing || mate.windup ||
       slot===s.restricted || slot===s.kickoffTakerId) continue
    const d=distance(p,mate)
    if(!d || d>maxRange) continue
    const angle=degrees(raw,unit(mate.x-p.x,mate.z-p.z))
    if(angle>cone+1e-9) continue
    const base=mix(raw,unit(mate.x-p.x,mate.z-p.z),strength)
    const vx=ASSIST.lead?mate.vx:0, vz=ASSIST.lead?mate.vz:0
    let t=0, x=0, z=0
    // Refine travel time for runners moving along the line of the pass.
    for(let n=0;n<4;n++) {
      x=p.x+base.x*(d+lead)+vx*t
      z=p.z+base.z*(d+lead)+vz*t
      const eta=arrival(Math.hypot(x-p.x,z-p.z),power,lift)
      if(eta===undefined) { t=0; break }
      if(Math.abs(t-eta)<1/HZ) break
      t=eta
    }
    // Reject a lead beyond the lines even when partial assistance would
    // happen to put the actual ball back inside the field.
    if(!t || Math.abs(mate.x+vx*t)>END-BALL || Math.abs(mate.z+vz*t)>SIDE-BALL) continue
    if(Math.abs(x)>END-BALL || Math.abs(z)>SIDE-BALL) continue
    const dir=unit(x-p.x,z-p.z)
    const blocked=obstructed(s,p,{x,z})
    const distScore=desiredDist!==undefined ? Math.abs(d-desiredDist)*1.65 : d*ASSIST.distancePenalty
    const score=angle+distScore+(blocked?ASSIST.blockedPenalty:0)
    if(score>=best) continue
    best=score
    direction=dir
    receiver={slot,x,z,blocked,until:s.ticks+Math.ceil((t+ASSIST.receiveGrace)*HZ)}
  }
  return {direction,receiver}
}

// The aiming point is safe before the original signed bar error is applied.
// Keep the accuracy RNG stream identical even when assistance is disabled.
export function assistShot(s:Practice,p:Player,a:Swing,local:boolean) {
  if(!ASSIST.enabled || s.kickoffLocked || s.setPiece || !a.controlled ||
     ['volley','long','chip','whiff','blocked'].includes(a.kind)) return
  const cfg=local?ASSIST.practice:ASSIST.match
  const curved=a.kind==='curl'||a.kind==='trivela'
  const weight=curved?cfg.curl:cfg.shot*(a.kind==='power'?ASSIST.powerFactor:1)
  const sign=p.team?-1:1, dx=sign*END-p.x
  const d=Math.hypot(dx,p.z)
  if(!weight || a.aim.x*sign<=0) return
  const edge=MOUTH-pitch.goalWidth*ASSIST.margin
  if(a.kind==='curl') {
    // Forward selects the centre; forward diagonals select screen-up/down for either team.
    const z=Math.sign(a.aim.z)*edge
    a.assist={x:sign*END,z,weight}
    a.aim=p.facing=unit(dx,z-p.z)
  } else {
    if(d>ASSIST.shotRange || degrees(unit(dx,-p.z),{x:sign,z:0})>ASSIST.goalAngle) return
    const keeper=s.players[p.team?6:7]!
    const bias=draw({seed:s.seed})
    const occupied=Math.abs(keeper.z)>ASSIST.keeperOffset
    const rawZ=p.z+dx*a.aim.z/a.aim.x
    let side=Math.sign(rawZ) || (bias<.5?-1:1)
    if(occupied && side===Math.sign(keeper.z) && bias<ASSIST.oppositeChance[s.difficulty]) side=-side
    const z=curved?clamp(rawZ,-edge,edge):side*edge
    const ideal=unit(dx,z-p.z)
    if(Math.abs(z)>edge || degrees(a.aim,ideal)>ASSIST.cancelAngle) return
    if(!curved) {
      const blended=mix(a.aim,ideal,weight)
      const safeZ=clamp(p.z+dx*blended.z/blended.x,-edge,edge)
      a.aim=p.facing=unit(dx,safeZ-p.z)
    }
    a.assist={x:sign*END,z,weight}
  }
  // At the chosen horizontal speed, shift the first landing toward the goal.
  // Driven low shots stay flat on the turf.
  if(d<=ASSIST.shotRange && a.lockedLift!==undefined && a.lockedPower && a.kind!=='driven') {
    const base=a.kind==='curl'?4.1+(a.gauge??0)*1.3:a.kind==='trivela'?3.2+(a.gauge??0)*1.1:
      a.kind==='power'?3.4+(a.gauge??0)*1.2:.9+(a.gauge??0)*1.75
    const flight=Math.abs(dx/a.aim.x)/a.lockedPower
    a.lockedLift+=(7.5*flight-base)*weight
  }
}
