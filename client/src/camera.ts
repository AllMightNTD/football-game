import { clamp } from '../../shared/physics.ts'

// Metres, degrees, inverse seconds. The initial view on a 16:9 screen spans about 20 metres.
export const CAMERA = {
  distance:21, pitch:35, fov:30, foreground:1.26, widePitch:49, zoomMin:.68, zoomMax:1.65,
  pan:8, framing:5.6, lookAhead:.095, maxLead:2.5, sprintZoom:.08, shotZoom:.19,
}
export const damping=(rate:number,dt:number)=>dt>0 ? -Math.expm1(-rate*dt) : 1
export function chaseAxis(pos:number,player:number,ball:number,v:number,runner:number,
                          limit:number,radius:number,flight:number,dt:number) {
  const local=player+clamp((ball-player)*.42+runner*.14,-radius,radius)
  const lead=clamp(v*CAMERA.lookAhead,-CAMERA.maxLead,CAMERA.maxLead)
  const target=clamp(local+(ball+lead-local)*flight,-limit,limit)
  return pos+(target-pos)*damping(CAMERA.pan,dt)
}

type Screen={x:number;y:number}
// Render after the 3D scene. A screen-space marker also works on the cached stadium.
export function traceBall(ctx:CanvasRenderingContext2D,at:Screen,r:number) {
  ctx.save()
  ctx.translate(at.x,at.y)
  ctx.shadowColor='#061720'
  ctx.shadowBlur=3
  ctx.strokeStyle='#fff'
  ctx.lineWidth=2
  ctx.beginPath()
  ctx.arc(0,0,r+3,0,Math.PI*2)
  ctx.stroke()
  ctx.fillStyle='#ffe45d'
  ctx.beginPath()
  ctx.arc(0,0,2.4,0,Math.PI*2)
  ctx.fill()
  ctx.restore()
}
