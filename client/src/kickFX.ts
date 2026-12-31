import { isPassBarKind } from '../../shared/shots.ts'
import { CURL, POWER_BAR } from '../../shared/tuning.ts'
import { BALL, HZ, clamp, speed } from '../../shared/physics.ts'
import type { Practice } from '../../shared/training.ts'

type Screen = { x:number; y:number }
type Project = (x:number,y:number,z:number) => Screen
const tau = Math.PI*2

/** Project the strike and trail from the same world coordinates on every camera. */
export function kickFX(ctx: CanvasRenderingContext2D) {
  const reduce = matchMedia('(prefers-reduced-motion: reduce)')
  const path: {x:number;y:number;z:number;tick:number}[] = []
  let lastKick = -1
  function slash(points: number[], color: string) {
    ctx.fillStyle = color
    ctx.beginPath()
    for (let i=0;i<points.length;i+=2) ctx.lineTo(points[i]!,points[i+1]!)
    ctx.fill()
  }
  function glow(radius: number, hue: string) {
    const grad = ctx.createRadialGradient(0,0,1,0,0,radius)
    grad.addColorStop(0,'#ffffffdc')
    grad.addColorStop(.29,hue+'aa')
    grad.addColorStop(1,hue+'00')
    ctx.fillStyle = grad
    ctx.fillRect(-radius,-radius,radius*2,radius*2)
  }
  function burst(pos: Screen, angle: number, radius: number, time: number, color: string, heat: string) {
    ctx.save()
    ctx.translate(pos.x,pos.y)
    ctx.rotate(angle)
    const t = Math.sqrt(time)
    ctx.globalAlpha = (1-time)**1.4
    glow(radius*(1.9-t),heat)
    ctx.lineWidth = 1+radius*.08*(1-time)
    ctx.strokeStyle = '#fffbd3'
    for (let i=0;i<3;i++) {
      ctx.beginPath()
      const k = radius*(.28+1.52*t+i*.16)
      ctx.ellipse(0,0,k*.64,k,.22,i*1.8+t,i*1.8+3.72+t)
      ctx.stroke()
    }
    // Asymmetric alternating wedges leave a broken, hand-inked impact silhouette.
    for (let i=0;i<24;i++) {
      ctx.rotate(tau/24)
      const size = .54+.46*Math.sin(28*i+2)
      const d = radius*(1.1+t)*(.42+size)
      const w = radius*(.04+size*.085)*(1-time)
      const base = radius*(.14+t*.58)
      slash([base,0,d*.57,-w,d,0,d*.54,w*.56],i%3===0?color:heat)
      slash([base,0,d*.58,-w*.5,d*.88,-w*.15,d*.48,w*.32],'#fff')
      const spark = d*(.6+t)
      slash([spark,0,spark+4*w,-w,spark+w,w*.42],i%2?heat:'#fff')
    }
    ctx.restore()
  }
  function charge(s: Practice, project: Project, scale: number) {
    const p = s.players[s.selected]!
    if (s.pause || !s.charge || (POWER_BAR.enabled && (p.barState!=='charging' || p.charge<POWER_BAR.showThreshold || isPassBarKind(p.barKind)))) return
    const v = POWER_BAR.enabled ? p.barValue : s.charge/1.3
    const at = project(p.x,0,p.z)
    const target = project(p.x+p.facing.x,.02,p.z+p.facing.z)
    const a = Math.atan2(target.y-at.y,target.x-at.x)
    const radius = scale*.63
    const color = p.windup ? '#ed80ff' : POWER_BAR.enabled ? (v > .84 ? '#ff473a' : v > .62 ? '#ffba32' : '#4be668') : v > .87 ? '#ff6c23' : '#ffda23'
    ctx.save()
    ctx.translate(at.x,at.y)
    ctx.scale(1,.56)
    ctx.lineWidth = 5
    ctx.strokeStyle = color
    ctx.beginPath()
    ctx.arc(0,0,radius,-Math.PI/2,tau*v-Math.PI/2)
    ctx.stroke()
    if (!reduce.matches) for (let i=0;i<12;i++) {
      const theta = i*tau/12
      const x = radius*Math.sin(theta), y = radius*Math.cos(theta)
      const h = (.32+.22*Math.cos(s.ticks*.3+i*21))*v*scale
      slash([x-4,y,x+.17*h,y-h,x+3,y],color+'a5')
    }
    ctx.restore()
    ctx.save()
    ctx.translate(target.x,target.y)
    ctx.rotate(a)
    ctx.scale(scale,scale)
    for (let i=0;i<2;i++) {
      ctx.translate(.13,.0)
      slash([0,-.09,.13,0,0,.09,.055,0],i===1?'#ffffeb':color)
    }
    ctx.restore()
  }
  return function draw(s: Practice, project: Project, scale: number) {
    charge(s,project,scale)
    // Give opponents a visible cue before the ball leaves the foot.
    if (!reduce.matches) for (const p of s.players) if (p.windup && p.swing?.kind==='power') {
      const at=project(p.x,.04,p.z)
      const r=(1.1-p.charge*.34)*scale
      ctx.save()
      ctx.translate(at.x,at.y)
      ctx.scale(1,.52)
      ctx.lineWidth=Math.max(1.6,scale*.045)
      ctx.shadowColor='#9a2eff'
      ctx.shadowBlur=9
      for (let i=0;i<3;i++) {
        const a=s.ticks*.22+i*tau/3
        ctx.strokeStyle=i===0?'#fff':'#fa71ff'
        ctx.beginPath()
        ctx.arc(0,0,r,a,a+1.44)
        ctx.stroke()
      }
      ctx.restore()
    }
    const e = s.effect, b = s.ball
    if (!e || s.pause) { path.length = 0; lastKick = -1; return }
    const elapsed = (s.ticks-e.tick)/HZ
    if (elapsed < 0 || elapsed > 1.55 || speed(b)<6) return
    const power = e.kind==='power'
    const shot = power || e.kind==='shot' || e.kind==='chip' || e.kind==='curl' || e.kind==='trivela' || e.kind==='driven'
    const origin = project(e.x,BALL+(e.y??0),e.z), ball = project(b.x,BALL+(b.y ?? 0),b.z)
    const r = Math.max(4,Math.abs(project(b.x+BALL,BALL+(b.y ?? 0),b.z).x-ball.x))
    const cool = e.team===1, color = power?'#7517ff':cool?'#245aff':'#ff4116', heat = power?'#ff58da':cool?'#49faff':'#ffd326'
    if (e.tick !== lastKick) {
      lastKick = e.tick
      path.length = 0
      path.push({x:e.x,y:BALL+(e.y??0),z:e.z,tick:e.tick})
    }
    if (path.at(-1)?.tick !== s.ticks) path.push({x:b.x,y:BALL+(b.y ?? 0),z:b.z,tick:s.ticks})
    while (path.length>2 && path[1]!.tick < s.ticks-13) path.shift()
    if (path.length<2) return
    const tail = path[0]!
    const start = project(tail.x,tail.y,tail.z)
    const angle = Math.atan2(ball.y-start.y,ball.x-start.x)
    const length = Math.hypot(ball.x-start.x,ball.y-start.y)
    const strength = power ? 1.48 : shot ? clamp(e.power/27,.65,1.1) : .37
    if (shot && elapsed<.38 && !reduce.matches) {
      // Keep the ball readable even on the first frame after a strike.
      ctx.save()
      ctx.beginPath()
      ctx.rect(origin.x-scale*5,origin.y-scale*5,scale*10,scale*10)
      ctx.arc(ball.x,ball.y,r*.91,0,tau)
      ctx.clip('evenodd')
      burst(origin,angle,scale*(power?.44:.52)*strength,elapsed/.38,color,heat)
      ctx.restore()
    }
    if (((e.kind==='curl'||e.kind==='trivela') && !CURL.trail) || length < r*1.05) return
    ctx.save()
    ctx.translate(ball.x,ball.y)
    ctx.rotate(angle)
    ctx.globalAlpha = (reduce.matches ? .26 : .94)*Math.min(1,(1.55-elapsed)*2)
    const mid = path[Math.floor((path.length-1)*.5)]!
    const m = project(mid.x,mid.y,mid.z)
    const bend = Math.cos(angle)*(m.y-ball.y)-Math.sin(angle)*(m.x-ball.x)
    // Clip out the leather so even a full-power shot preserves the ball silhouette.
    ctx.beginPath()
    ctx.rect(-length-r*5,-length-r*5,2*length+r*10,2*length+r*10)
    ctx.arc(0,0,r*.91,0,tau)
    ctx.clip('evenodd')
    glow(r*(1.35+strength*1.9),heat)
    const width = strength*r
    for (let i=0;i<7;i++) {
      const side = i%2 ? -1 : 1
      const h = width*[1.58,1.12,.69,.34,.17,.09,.058][i]!
      const grad = ctx.createLinearGradient(-length,0,0,0)
      const tint = [color,color,heat,'#fffde3','#ffffff',heat,'#ffffff'][i]!
      grad.addColorStop(0,tint+'00')
      grad.addColorStop(.67,tint+(i===0?'75':'e6'))
      grad.addColorStop(1,tint)
      ctx.fillStyle = grad
      ctx.beginPath()
      for (const edge of [-1,1]) for (let j=0;j<=32;j++) {
        const t = edge < 0 ? j/32 : 1-j/32
        const arc = Math.sin(Math.PI*t)
        const swirl = Math.sin(t*6.4+s.ticks*.38+i)*arc
        const offset = i<4 ? swirl*.22 : side*(1.22+.37*swirl+.26*arc)
        ctx.lineTo(-length*(1-t),bend*arc+width*offset+edge*h*Math.sqrt(t))
      }
      ctx.fill()
    }
    if (!reduce.matches && shot) for (let i=0;i<21;i++) {
      const t = (i*.618+s.ticks*.043)%1, x = -t*length
      const y = (i%2 ? -1 : 1)*width*(1.15+t*(1+Math.sin(i*47)))+bend*Math.sin(t*Math.PI)
      slash([x,y,x-r*(.5+i%3),y+r*.05,x-r*.3,y-r*.12],i%3 ? heat : '#fff')
    }
    ctx.restore()
  }
}
