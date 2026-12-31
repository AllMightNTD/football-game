import { blocked, choices, skills, type Skill } from '../../shared/skills.ts'
import { POWER } from '../../shared/tuning.ts'
import { HZ } from '../../shared/physics.ts'
import type { Practice } from '../../shared/training.ts'
import { skillSound } from './hud.ts'

export const options=choices.map(id=>'<option value="'+id+'">'+skills[id].name+' · '+skills[id].cooldown+' s hồi</option>').join('')

const glyphs={
  speedBurst:'M39 11 L18 35 H30 L24 53 L47 27 H34 Z',
  dribbleMagnet:'M14 17 H24 V33 A8 8 0 0 0 40 33 V17 H50 V33 A18 18 0 0 1 14 33 Z',
  diveTackle:'M12 43 L26 21 H34 L20 43 Z M25 43 L38 21 H53 L37 43 Z',
  power:'M14 41 L29 13 L35 26 L53 21 L33 51 L28 38 Z',
}
function ring(canvas:HTMLCanvasElement) {
  const ctx=canvas.getContext('2d')!
  const icons=Object.fromEntries(Object.entries(glyphs).map(([k,path])=>[k,new Path2D(path)]))
  let last=''
  return (name:Skill|'power',portion:number,color:string)=>{
    const key=name+Math.round(portion*100)
    if (last===key) return
    last=key
    ctx.clearRect(0,0,64,64)
    ctx.lineCap='round'
    ctx.lineWidth=5
    ctx.strokeStyle='#355267'
    ctx.beginPath();ctx.arc(32,32,28,0,2*Math.PI);ctx.stroke()
    ctx.strokeStyle=color
    ctx.beginPath();ctx.arc(32,32,28,-Math.PI/2,Math.PI*(portion*2-.5));ctx.stroke()
    ctx.fillStyle=portion===1?color:'#bdd0dd'
    ctx.fill(icons[name]!)
  }
}

export function skillHud(root:HTMLElement,state:Practice,audio:boolean) {
  const box=root.querySelector<HTMLElement>('#special')!
  const label=box.querySelector('strong')!, status=box.querySelector('span')!
  const special=ring(box.querySelector('canvas')!)
  const power=ring(root.querySelector('#skills canvas')!)
  const reduced=matchMedia('(prefers-reduced-motion: reduce)')
  let previous=-1, lastRest=0, lastReload=0, warning=0
  function feedback(name:Skill|'power') {
    if (audio) skillSound(name)
    if (reduced.matches) return
    navigator.vibrate?.(name==='power'?35:15)
    if (name==='power') for (const layer of root.querySelectorAll('#world,#markers')) {
      layer.animate(['translateX(-3px) scale(1.012)','translate(3px,2px) scale(1.01)','translateX(-2px) scale(1.006)','none'].map(transform=>({transform})),{duration:165})
    }
  }
  function draw(wasd:boolean,progress:number) {
    const p=state.players[state.selected]!, cfg=skills[p.skill]
    const title=(wasd?'Y':'R')+' · '+cfg.name
    if (label.textContent!==title) {
      label.textContent=title
      box.title=cfg.hint
      box.style.setProperty('--accent',cfg.color)
    }
    const message=p.active?'Đang dùng '+(p.active/HZ).toFixed(1)+' s':p.rest?(p.rest/HZ).toFixed(1)+' s':blocked(state,state.selected)||'Sẵn sàng'
    if (status.textContent!==message) status.textContent=message
    special(p.skill,p.active?p.active/(cfg.seconds*HZ):1-p.rest/(cfg.cooldown*HZ),cfg.color)
    power('power',progress,'#da99ff')
    box.classList.toggle('using',!!p.active)
    box.classList.toggle('denied',performance.now()<warning)
    // Only acknowledge a skill once the simulation accepts it, including over LAN.
    if (previous===state.selected) {
      if (p.rest>lastRest && p.active) feedback(p.skill)
      if (p.reload>lastReload && p.reload>=(POWER.cooldown-.5)*HZ) feedback('power')
    }
    previous=state.selected
    lastRest=p.rest
    lastReload=p.reload
  }
  return {draw,attempt() {
    if (blocked(state,state.selected)) warning=performance.now()+400
  }}
}
