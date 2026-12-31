import { HZ, distance, speed } from './physics.ts'
import type { Player, Practice } from './training.ts'

export const choices=['speedBurst','dribbleMagnet','diveTackle'] as const
export type Skill=typeof choices[number]
export const skills={
  speedBurst:{name:'Tăng tốc',seconds:2,cooldown:10,color:'#4aeaff',hint:'Chạy nhanh trong 2 giây'},
  dribbleMagnet:{name:'Lướt bóng',seconds:1.5,cooldown:8,color:'#68ffae',hint:'Giữ bóng sát chân trong 1,5 giây'},
  diveTackle:{name:'Bay người',seconds:.3,cooldown:9,color:'#ffad45',hint:'Lao về phía bóng trong tầm 4 m'},
}
export const running=(p:Player,skill:Skill)=>p.skill===skill && p.active>0

// The HUD can preview eligibility. The host rechecks it against the live ball.
export function blocked(s:Practice,index:number) {
  const p=s.players[index]!, b=s.ball
  if (p.keeper || s.pause || s.setPiece || s.heldBy>=0) return 'Bóng chết'
  if (p.rest) return 'Đang hồi'
  if (p.windup || p.recovery || p.burst || p.charge) return 'Đang bận'
  if (p.skill==='dribbleMagnet' && (s.loose || distance(b,p)>1.34 || (b.y??0)>.46 ||
      (s.dribbler!==index && (speed(b)>=10 || s.dribbler>=0)))) return 'Cần bóng'
  if (p.skill==='diveTackle') {
    if (p.cooldown) return 'Đang bận'
    if (s.dribbler===index || distance(b,p)<.2) return 'Đang giữ bóng'
    if (distance(b,p)>4 || (b.y??0)>.46) return 'Cần bóng gần'
  }
  return ''
}

export function activate(s:Practice,index:number) {
  if (blocked(s,index)) return
  const p=s.players[index]!, cfg=skills[p.skill]
  p.active=Math.round(HZ*cfg.seconds)
  p.rest=HZ*cfg.cooldown
  if (p.skill==='diveTackle') {
    const d=distance(p,s.ball)
    p.facing={x:(s.ball.x-p.x)/d,z:(s.ball.z-p.z)/d}
    p.vx=p.facing.x*12
    p.vz=p.facing.z*12
    p.burst=p.active
    p.animation='dive'
    p.recovery=34
    p.cooldown=65
  }
}
