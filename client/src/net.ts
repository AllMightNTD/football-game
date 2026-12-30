import type { BufferAttribute } from 'three'
import { BALL, END, MAX_KICK_SPEED, MOUTH, clamp, pitch, speed } from '../../shared/physics.ts'
import { NET } from '../../shared/tuning.ts'
import type { Practice } from '../../shared/training.ts'

export function displacement(seconds:number, velocity:number) {
  const {spring,damping,amplitude}=NET
  if (seconds<=0 || seconds>=1.35) return 0
  const omega=Math.sqrt(Math.max(.01,spring-damping*damping/4))
  return amplitude*clamp(velocity/MAX_KICK_SPEED,.1,1.3)*Math.exp(-damping*seconds/2)*Math.sin(omega*seconds)
}

// Pin the posts, crossbar, base and side seams. Weights are computed once per impact.
export function netMotion(points:BufferAttribute, reduced=false) {
  const rest=points.array.slice()
  const threads:number[]=[]
  const weights=new Float32Array(points.count)
  for (let i=0;i<points.count;i++) {
    if (Math.abs(points.getX(i))>END+.11 && points.getY(i)>.11 && Math.abs(points.getZ(i))<MOUTH-.04) threads.push(i)
  }
  let event=-1, elapsed=0, active=false, velocity=0
  return (hit:Practice['impact'],dt:number,ball:{x:number;y:number;z:number})=>{
    if (!hit || hit.tick!==event) {
      const restore=active
      if (restore) {points.array.set(rest); points.needsUpdate=true}
      active=false
      event=hit?.tick??-1
      if (!hit) return restore
      elapsed=0
      active=!reduced
      velocity=speed(hit)
      const y=BALL+(hit.y??0)
      for (const i of threads) {
        const d2=(rest[i*3+1]!-y)**2+(rest[i*3+2]!-hit.z)**2
        weights[i]=rest[3*i]!*hit.x>0 ? Math.exp(-d2/(2*NET.radius**2)) : 0
      }
    }
    if (!hit) return false
    const t=elapsed
    elapsed+=dt
    const dir=Math.sign(hit.x)
    const depth=pitch.depth*(1-ball.y/pitch.goalHeight)
    const spring=active ? displacement(t,velocity) : 0
    ball.x=dir*(Math.abs(hit.x)+(Math.max(0,depth-2*BALL)+spring*.8)*Math.min(1,elapsed*12))
    if (!active) return false
    const scale=spring/Math.max(1,velocity)
    for (const i of threads) {
      const j=i*3, w=weights[i]!*scale
      if (!weights[i]) continue
      points.setXYZ(i,rest[j]!+w*hit.vx,rest[j+1]!+w*(hit.vy??0),rest[j+2]!+w*hit.vz)
    }
    points.needsUpdate=true
    if (t>=1.35) active=false
    return true
  }
}
