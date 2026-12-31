import { clamp } from '../../shared/physics.ts'

export type CameraMode = 'tele' | 'close'
// Metres, degrees, inverse seconds. Default 'tele' mirrors FC Online Tele Broadcast (~29m horizontal span).
export const CAMERA = {
  distance:28, pitch:39, fov:28, foreground:1.35, widePitch:49, zoomMin:.65, zoomMax:1.55,
  pan:7.5, framing:5.4, lookAhead:.11, maxLead:3.6, sprintZoom:.02, shotZoom:.07, powerZoom:-.22,
  zFollow:.58,
  presets:{
    tele:  { distance:28, pitch:39, fov:28, zFollow:.58, sprintZoom:.02, shotZoom:.07 },
    close: { distance:21, pitch:35, fov:30, zFollow:1.0, sprintZoom:.06, shotZoom:.14 },
  },
}
export const damping=(rate:number,dt:number)=>dt>0 ? -Math.expm1(-rate*dt) : 1
export function chaseAxis(pos:number,player:number,ball:number,v:number,runner:number,
                          limit:number,radius:number,flight:number,dt:number,scale=1) {
  const local=player+clamp((ball-player)*.42+runner*.14,-radius,radius)
  const lead=clamp(v*CAMERA.lookAhead,-CAMERA.maxLead,CAMERA.maxLead)
  const target=clamp((local+(ball+lead-local)*flight)*scale,-limit,limit)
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
