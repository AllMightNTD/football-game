import { CURL, POWER } from './tuning.ts'
/** Metres in the XZ plane. Red attacks right (+X), positive Z is down on screen. */
export const pitch = { length: 56, width: 30, goalWidth: 6.4, goalHeight: 2.38, post: .09, depth: 1.7 }
export const AREA_RADIUS = 8
export const HZ = 60
export const DT = 1 / HZ
export const MAX_KICK_SPEED = 33.5
export const BALL = .215, PLAYER = .43
export const END = pitch.length / 2, SIDE = pitch.width / 2, MOUTH = pitch.goalWidth / 2
export const clamp = (v: number, min: number, max: number) => Math.min(max, Math.max(min, v))
export interface Point { x: number; z: number }
export interface Body extends Point { vx: number; vz: number }
// y is the gap between the bottom of the ball and the turf, spin is the signed sidespin in rad/s.
export interface Football extends Body { y?: number; vy?: number; spin?: number; curveRange?: number; powered?: boolean }
export type Team = 0 | 1
export const distance = (a: Point, b: Point) => Math.hypot(a.x - b.x, a.z - b.z)
export const speed = (a: Body) => Math.hypot(a.vx, a.vz)
export const origin = (): Body => ({ x: 0, z: 0, vx: 0, vz: 0 })
export const shotSpeed = (seconds: number) => 18 + (MAX_KICK_SPEED - 18) * clamp(seconds / 1.3, 0, 1)

export function goal(ball: Point & { y?: number }): Team | undefined {
  if ((ball.y ?? 0) + 2 * BALL > pitch.goalHeight - pitch.post) return
  if (Math.abs(ball.z) + BALL > MOUTH - pitch.post || Math.abs(ball.x) < END + BALL) return
  return ball.x > 0 ? 0 : 1
}

function reflect(ball: Body, x: number, z: number, radius: number, bounce: number, vx = 0, vz = 0) {
  const dx = ball.x - x, dz = ball.z - z
  const distance = Math.hypot(dx, dz)
  if (distance >= radius) return
  const nx = distance ? dx / distance : (vx < 0 ? -1 : 1), nz = distance ? dz / distance : 0
  ball.x += nx * (radius - distance)
  ball.z += nz * (radius - distance)
  const normal = (ball.vx - vx)*nx + (ball.vz - vz)*nz
  if (normal < 0) {
    ball.vx -= nx * normal * (1 + bounce)
    ball.vz -= nz * normal * (1 + bounce)
    return true
  }
}

function limit(ball: Football) {
  const v = speed(ball)
  const cap = MAX_KICK_SPEED*(ball.powered ? POWER.multiplier : 1)
  if (v > cap) {
    ball.vx *= cap / v
    ball.vz *= cap / v
  }
}

// Right-handed X,Y,Z. For v along +X, omega=(0,-spin,0) gives +Z
// from omega x v. The opposite goal reverses both forward and right.
export const omegaY=(ball:Football)=>-clamp(ball.spin??0,-CURL.maxSpin,CURL.maxSpin)
function dampSpin(ball:Football,retention:number) {
  if (ball.spin) ball.spin*=retention
}

function magnus(ball:Football) {
  const spin=-omegaY(ball)
  const k=CURL.decay+(ball.y||ball.vy?0:CURL.groundDecay)
  const decay=Math.exp(-k*DT)
  // Integrate dv/dt=Cm*(omega x v) by rotation: no artificial energy gain.
  const turn=CURL.magnus*spin*(k?(1-decay)/k:DT)
  const ds=speed(ball)*DT
  // At half the range D, lateral drift <= curvature * D²/8.
  // Include a tick of margin for the discrete turn before translation.
  const range=ball.curveRange??pitch.length
  const bound=8*CURL.maxMidpointRatio*ds/(range+2*ds||1)
  const angle=clamp(turn,-bound,bound)
  const c=Math.cos(angle), s=Math.sin(angle), {vx,vz}=ball
  ball.vx=vx*c-vz*s
  ball.vz=vz*c+vx*s
  ball.spin=ds?spin*decay:0
}

/** Advance one tick. Substeps are shorter than a post radius even on a maximum shot. */
export function stepBall(ball: Football, players: readonly (Body & {windup?:number})[] = [], intervene?:()=>boolean, touch?:(i:number)=>void, ignore=-1): Team | undefined {
  limit(ball)
  const v = speed(ball)
  if (v > 0) {
    const roll = Math.max(0, 1 - ((ball.y || ball.vy ? .2 : 4.9) + v * .09) * DT / v)
    ball.vx *= roll
    ball.vz *= roll
  }
  if (ball.spin) magnus(ball)
  const steps = Math.max(1, Math.ceil(v * DT / pitch.post))
  for (let step = 0; step < steps; step++) {
    if (ball.y || ball.vy) {
      ball.vy = (ball.vy ?? 0) - 15 * DT / steps
      ball.y = (ball.y ?? 0) + ball.vy * DT / steps
      if (ball.y < 0) {
        dampSpin(ball,CURL.bounceRetention)
        ball.y = 0
        ball.vy = ball.vy < -2 ? -.26 * ball.vy : 0
      }
    }
    ball.x += ball.vx * DT / steps
    ball.z += ball.vz * DT / steps
    if (Math.abs(ball.z)>=SIDE+BALL) return
    if (Math.abs(ball.x)>=END+BALL) return goal(ball)
    if (intervene?.()) return
    if ((ball.y ?? 0) < 1.65) for (const [i,p] of players.entries()) {
      if (i!==ignore && !p.windup && reflect(ball,p.x,p.z,BALL+PLAYER,.36,p.vx,p.vz)) {
        dampSpin(ball,CURL.impactRetention)
        touch?.(i)
      }
    }
    // Leave the playing lines open. Only the frame can send the ball back.
    const side = ball.z < 0 ? -1 : 1, end = ball.x < 0 ? -1 : 1
    if (Math.abs(ball.x) > END - BALL - pitch.post && (ball.y??0)<pitch.goalHeight+pitch.post) {
      if (reflect(ball, end * END, side * MOUTH, BALL + pitch.post, .84)) dampSpin(ball,CURL.impactRetention)
      if (Math.abs(ball.z)<=MOUTH) {
        const section={ x:ball.x,z:(ball.y??0)+BALL,vx:ball.vx,vz:ball.vy??0 }
        if (reflect(section,end*END,pitch.goalHeight,BALL+pitch.post,.8)) {
          dampSpin(ball,CURL.impactRetention)
          ball.x=section.x; ball.y=section.z-BALL; ball.vx=section.vx; ball.vy=section.vz
        }
      }
    }
    limit(ball)
  }
}

/** Plan one unobstructed curl at contact. Rotating the launch rotates the entire ground track. */
export function curlLaunchAim(from:Point,target:Point,power:number,lift:number,spin:number):Point {
  const dx=target.x+Math.sign(target.x)*BALL-from.x, dz=target.z-from.z
  const range=Math.hypot(dx,dz)
  const sim:Football={x:0,z:0,vx:power,vz:0,y:0,vy:lift,spin,curveRange:Math.abs(target.x-from.x)}
  let x=0,z=0,radius=0
  for(let tick=0;tick<3*HZ && speed(sim)>0;tick++) {
    // Recenter each step to measure free flight without the reference path hitting a post.
    sim.x=sim.z=0
    stepBall(sim)
    const next=Math.hypot(x+sim.x,z+sim.z)
    if(next<=radius) break
    const fraction=Math.min(1,(range-radius)/(next-radius))
    x+=sim.x*fraction
    z+=sim.z*fraction
    if(next>=range) break
    radius=next
  }
  const angle=Math.atan2(dz,dx)-Math.atan2(z,x)
  return {x:Math.cos(angle),z:Math.sin(angle)}
}

/** Carry the fractional tick between frames, without tying gameplay speed to rendering FPS. */
export function fixedClock(tick: () => void) {
  let remainder = 0
  return (seconds: number) => {
    remainder += seconds * HZ
    while (remainder >= 1 - 1e-9) {
      remainder -= 1
      tick()
    }
  }
}
