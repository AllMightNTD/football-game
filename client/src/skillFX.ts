import { HZ, speed } from '../../shared/physics.ts'
import { skills } from '../../shared/skills.ts'
import type { Practice } from '../../shared/training.ts'

type Point={x:number;y:number}
type Project=(x:number,y:number,z:number)=>Point
const tau=Math.PI*2

// Reproject a short world-space trail every frame, including during camera pans.
export function skillFX(ctx:CanvasRenderingContext2D) {
  const reduce=matchMedia('(prefers-reduced-motion: reduce)')
  const trails=Array.from({length:6},()=>[] as {x:number;z:number;tick:number}[])
  return (state:Practice,project:Project,scale:number)=>{
    for (const [i,path] of trails.entries()) {
      const p=state.players[i]!
      if (!p.active || state.pause) {path.length=0;continue}
      const cfg=skills[p.skill],t=1-p.active/(HZ*cfg.seconds)
      const foot=project(p.x,.06,p.z),r=scale*.63
      const color=cfg.color
      ctx.save()
      ctx.translate(foot.x,foot.y)
      ctx.globalAlpha=Math.min(1,p.active/5)
      ctx.lineCap='round'
      ctx.strokeStyle=color
      ctx.lineWidth=Math.max(1.5,r*.05)
      ctx.beginPath()
      ctx.ellipse(0,0,r,.48*r,0,0,tau)
      ctx.stroke()
      if (reduce.matches) {ctx.restore();continue}
      if (p.skill==='speedBurst') {
        if (path.at(-1)?.tick!==state.ticks) path.push({x:p.x,z:p.z,tick:state.ticks})
        while (path.length && path[0]!.tick<state.ticks-17) path.shift()
        const tail=path[0]!
        const end=project(tail.x,.08,tail.z)
        const delta=Math.hypot(end.x-foot.x,end.y-foot.y)
        ctx.save()
        ctx.rotate(Math.atan2(end.y-foot.y,end.x-foot.x))
        // Alternating shards taper behind the runner rather than covering their body.
        if (speed(p)>1 && delta>r*.6) for (let j=-3;j<=3;j++) {
          const len=delta*(1-.09*Math.abs(j))*(.91+.09*Math.sin(state.ticks*.4+j))
          const h=r*j*.22, w=r*(j===0?.16:.09)
          const gradient=ctx.createLinearGradient(0,0,len,0)
          gradient.addColorStop(0,color+'00')
          gradient.addColorStop(.29,j%2?'#fff':'#57edff')
          gradient.addColorStop(1,'#046fff00')
          ctx.fillStyle=gradient
          ctx.beginPath()
          ctx.moveTo(0,h); ctx.lineTo(len*.32,h-w);ctx.lineTo(len,h*1.28)
          ctx.lineTo(len*.39,h+w*.65);ctx.fill()
        }
        ctx.restore()
      } else if (p.skill==='dribbleMagnet') {
        const b=project(state.ball.x,.16,state.ball.z)
        ctx.strokeStyle='#eafff7'
        ctx.lineWidth=Math.max(1,r*.035)
        ctx.beginPath()
        ctx.moveTo(0,0);ctx.quadraticCurveTo((b.x-foot.x)*.7,-r*.36,b.x-foot.x,b.y-foot.y)
        ctx.stroke()
        ctx.strokeStyle=color
        ctx.beginPath();ctx.arc(b.x-foot.x,b.y-foot.y,r*.48,0,tau);ctx.stroke()
      } else {
        for(let j=0;j<18;j++) {
          const angle=j*2.4, dist=r*(.62+t*(1+j%4*.35))
          ctx.fillStyle=j%2?'#ffebb6b8':'#ffa745b0'
          ctx.beginPath()
          ctx.arc(Math.sin(angle)*dist,Math.cos(angle)*dist*.51-r*Math.sin(t*Math.PI)*.47,
            r*(.035+(j%5)*.04)*(1-t),0,tau)
          ctx.fill()
        }
      }
      ctx.scale(1,.49)
      for(let j=0;j<3;j++) {
        const angle=j*tau/3+state.ticks*.16
        const radius=r*(p.skill==='diveTackle'?1+t*2.3:1.12+.1*Math.sin(state.ticks*.23+j))
        ctx.strokeStyle=j===0?'#fff':color
        ctx.beginPath()
        ctx.arc(0,0,radius,angle,angle+1.59)
        ctx.stroke()
      }
      ctx.restore()
    }
  }
}
