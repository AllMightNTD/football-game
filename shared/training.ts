import { activate, running, type Skill } from './skills.ts'
import { award, boundary, foul, other, restartCommand, touch, type SetPiece } from './futsal.ts'
import { distribute, keeper, saveAttempt, updateKeeper, type Keeper } from './keeper.ts'
import { POWER, draw, type Difficulty } from './tuning.ts'
import type { ClipName, Role } from './character.ts'
import {
  BALL, DT, END, HZ, MOUTH, PLAYER, SIDE, clamp, distance, origin, shotSpeed, speed, stepBall,
  type Body, type Football, type Point, type Team,
} from './physics.ts'

export const techniques = ['through','loft','loftThrough','curl','chip','slide','tackle','feint','power','skill'] as const
type Technique = typeof techniques[number]
type Pass = 'pass' | 'through' | 'loft' | 'loftThrough'
type Kick = 'power' | 'shot' | Pass | 'curl' | 'chip'
export interface Controls extends Point {
  action?: Technique
  shield?: boolean
  press?: boolean
  sprint: boolean
  charging: boolean
  shoot: boolean
  pass: boolean
  change: boolean
}
export function neutral(): Controls {
  return { x: 0, z: 0, sprint: false, charging: false, shoot: false, pass: false, change: false }
}

export interface Player extends Body {
  keeper?: Keeper
  team: Team
  role: Role
  facing: Point
  home: Point
  animation: ClipName
  recovery: number
  charge: number
  burst: number
  cooldown: number
  windup: number
  reload: number
  skill: Skill
  active: number
  rest: number
}

export interface Practice {
  fouls: [number,number]
  restricted: number
  setPiece?: SetPiece
  impact?: Football & { tick:number }
  heldBy: number
  seed: number
  difficulty: Difficulty
  players: Player[]
  selected: number
  ball: Football
  effect?: Point & { tick: number; kind: Kick; team: Team; power: number; direction: Point }
  score: [number, number]
  pause: number
  scorer?: Team
  charge: number
  bots: boolean
  started: boolean
  ticks: number
  lastTouch: number
  loose: number
  dribbler: number
}

const formation = [
  { x: -5, z: 5.2 }, { x: -9, z: -4.6 }, { x: -.84, z: 0 },
  { x: 7, z: -5.2 }, { x: 10, z: 4.6 }, { x: 5, z: -2.8 },
  { x: -19.15, z: 0 }, { x: 19.15, z: 0 },
]

export function practice(role: Role, bots = false): Practice {
  // Preserve wire slots 0..5. The last two actors have no input channels.
  const lineup:Role[] = ['striker',role==='defender'?'striker':'defender',role==='defender'?'defender':'striker',
    'striker','defender','striker','goalkeeper','goalkeeper']
  const players = formation.map((home, i): Player => ({
    skill:"speedBurst", active:0, rest:0, windup:0, reload:0, ...origin(), ...home, home, keeper:i>=6 ? keeper() : undefined, team: i < 3 || i===6 ? 0 : 1, role: lineup[i]!,
    facing: { x: i < 3 || i===6 ? 1 : -1, z: 0 }, animation: 'idle', recovery: 0, charge: 0, burst: 0, cooldown: 0,
  }))
  return {
    fouls:[0,0], restricted:-1, heldBy:-1, seed: 97, difficulty:'normal', players, ball: origin(), selected: 2, score: [0, 0], pause: 0,
    charge: 0, bots, started: false, ticks: 0, lastTouch: -1, loose: 0, dribbler: -1,
  }
}

export function restart(state: Practice, kickoff: Team = 0) {
  const { score, ticks, seed, difficulty } = state
  const reloads = state.players.map(({reload,skill,rest})=>({reload,skill,rest}))
  Object.assign(state, practice(state.players[2]!.role, state.bots), { score, ticks, seed, difficulty, fouls:state.fouls, impact:undefined, setPiece:undefined, effect: undefined, scorer: undefined })
  state.players.forEach((p,i)=>Object.assign(p,reloads[i]!))
  if (kickoff === 1) {
    // Keep the same goals and screen directions, rotate the two starting positions.
    for (const i of [2,5]) {
      const home = formation[7-i]!
      Object.assign(state.players[i]!,{x:-home.x,z:-home.z,home:{x:-home.x,z:-home.z}})
    }
  }
}

function unit(x: number, z: number): Point {
  const length = Math.hypot(x, z) || 1
  return { x: x / length, z: z / length }
}

export function inReach(p: Player, ball: Football) {
  return (ball.y ?? 0) <= .86 && distance(p,ball) <= 1.34
}

function move(player: Player, input: Point, sprint: boolean) {
  if (player.cooldown) player.cooldown--
  if (player.burst) {
    player.burst--
    player.x += player.vx * DT
    player.z += player.vz * DT
    if (player.recovery) player.recovery--
    return
  }
  const length = Math.min(1, Math.hypot(input.x, input.z))
  const dir = unit(input.x, input.z)
  const target = (running(player,'speedBurst') ? 11.7 : sprint ? 8.6 : 5.6) * length
  if (length > .05 && player.recovery < 12) player.facing = dir
  const dx = target * dir.x - player.vx, dz = target * dir.z - player.vz
  const acceleration = Math.min(1, (length ? 42 : 56) * DT / (Math.hypot(dx, dz) || 1))
  player.vx += dx * acceleration
  player.vz += dz * acceleration
  player.x += player.vx * DT
  player.z += player.vz * DT
  if (player.recovery > 0) player.recovery--
  else player.animation = speed(player) < .2 ? 'idle' : speed(player) > 6 ? 'sprint' : 'run'
}

function constrain(a: Player) {
  a.x = clamp(a.x, -END + PLAYER, END - PLAYER)
  a.z = clamp(a.z, -SIDE + PLAYER, SIDE - PLAYER)
  if (Math.abs(a.x) >= END - PLAYER && a.vx*a.x > 0) a.vx = 0
  if (Math.abs(a.z) >= SIDE - PLAYER && a.vz*a.z > 0) a.vz = 0
  if (!a.recovery && speed(a) < .2) a.animation = 'idle'
}

/** Only extrapolate the local runner. Collisions, kicks and goals belong to the server. */
export function predictRunner(player: Player, input: Controls) {
  drive(player,input)
  constrain(player)
}

function drive(p: Player, cmd: Controls, ball?: Football) {
  if (p.windup) { p.vx=p.vz=0; return }
  const { action } = cmd
  const pressing = ball && cmd.press && !inReach(p,ball)
  const dir = pressing ? unit(ball.x-p.x,ball.z-p.z) : cmd
  if (!p.cooldown && !p.recovery && (action === 'feint' || action === 'slide' || action === 'tackle')) {
    const feint = action === 'feint', slide = action === 'slide'
    const aim = dir.x || dir.z ? unit(dir.x,dir.z) : p.facing
    const pace = slide ? 10 : feint ? 9.6 : 6
    p.facing = aim
    p.vx = aim.x * pace
    p.vz = aim.z * pace
    p.burst = slide ? 14 : feint ? 9 : 6
    p.cooldown = slide ? 65 : 32
    p.animation = slide ? 'dive' : feint ? 'sprint' : 'pass'
    p.recovery = slide ? 34 : feint ? 0 : 16
  }
  const scale = p.recovery && p.animation === 'dive' && !p.burst ? 0 : cmd.shield ? .5 : 1
  move(p,{ x: dir.x * scale, z: dir.z * scale },!cmd.shield && (cmd.sprint || !!pressing))
}

function separate(players: Player[]) {
  for (const [i, a] of players.entries()) {
    for (let j = i+1; j < players.length; j++) {
      const b = players[j]!
      const length = distance(a, b)
      if (length >= 2 * PLAYER) continue
      const d = length ? unit(a.x - b.x, a.z - b.z) : { x: 1, z: 0 }
      const overlap = PLAYER - length / 2
      a.x += d.x * overlap
      a.z += d.z * overlap
      b.x -= d.x * overlap
      b.z -= d.z * overlap
    }
    constrain(a)
  }
}

function strike(s: Practice, i: number, direction: Point, power: number, kind: Kick = 'shot', lift = 0) {
  const p = s.players[i]!
  if (p.recovery || !inReach(p,s.ball)) return false
  const pass = kind !== 'power' && kind !== 'shot' && kind !== 'chip' && kind !== 'curl'
  p.facing = direction
  if (p.skill==='dribbleMagnet') p.active=0
  p.animation = pass ? 'pass' : 'kick'
  p.recovery = pass ? 23 : 30
  touch(s,i)
  s.loose = 12
  const reach = BALL + PLAYER + .13
  // Start wide and turn towards the original aim over the course of the shot.
  const bend = kind === 'curl' ? (p.z < 0 ? -.94 : .94) : 0
  const a = -(.285 + Math.max(0,26-power)*.012)*bend, c = Math.cos(a), t = Math.sin(a)
  Object.assign(s.ball, {
    x: clamp(p.x + direction.x * reach, -END, END),
    z: clamp(p.z + direction.z * reach, -SIDE + BALL, SIDE - BALL),
    vx: (direction.x*c-direction.z*t)*power, vz: (direction.z*c+direction.x*t)*power,
    spin: bend, y: 0, vy: lift, powered:kind==='power',
  })
  s.effect = { tick: s.ticks, kind, power, team: p.team, direction, x: s.ball.x, z: s.ball.z }
  return true
}

function passToMate(s: Practice, index: number, switchOnPass: boolean, kind: Pass) {
  const p = s.players[index]!
  const priority = (other: Player) => {
    const d = unit(other.x - p.x, other.z - p.z)
    return (d.x * p.facing.x + d.z * p.facing.z) - distance(other, p) * .036
  }
  const target = s.players.filter(o => !o.keeper && o.team === p.team && o !== p)
    .sort((a,b) => priority(b) - priority(a))[0]!
  const forward = target.team ? -1 : 1
  const high = kind === 'loft' || kind === 'loftThrough'
  const lead = kind === 'through' || kind === 'loftThrough' ? 3.8 : 0
  const x = clamp(target.x + forward*lead + target.vx*.35,-END+1,END-1)
  const z = clamp(target.z + target.vz*.35,-SIDE+1,SIDE-1)
  const d = unit(x - p.x, z - p.z)
  const range = Math.max(1,Math.hypot(x-p.x,z-p.z)-.75)
  const flight = clamp(Math.sqrt(range)*.34,.5,1.6)
  const power = high ? range/flight + 1 : Math.sqrt(11.6*range + (lead ? 43 : 14))
  if (strike(s,index,d,power,kind,high ? 7.5*flight : 0) && switchOnPass) {
    s.selected = s.players.indexOf(target)
  }
}

function computer(s: Practice, i: number, chaser: number) {
  const p = s.players[i]!
  const { ball } = s
  const sign = p.team ? -1 : 1
  let x = p.home.x, z = p.home.z
  if (i === chaser) {
    x = ball.x
    z = ball.z
  } else {
    const shift=[1,-6,6][i%3]!
    x = clamp(ball.x + shift*sign, -16, 16)
    z = clamp(ball.z*.43 + Math.sign(p.home.z || -1)*4.6, -8, 8)
  }
  const delta = unit(x - p.x, z - p.z)
  const factor = Math.min(i === chaser ? .92 : .67, Math.hypot(x - p.x, z - p.z))
  move(p, { x: delta.x * factor, z: delta.z * factor }, false)
  if (!p.recovery) p.facing = unit(ball.x - p.x, ball.z - p.z)
  if (s.heldBy<0 && distance(p, ball) < .99 && !s.loose) {
    const dir = unit(sign * END - p.x, (draw(s)*2-1)*2.36 - p.z)
    strike(s, i, dir, Math.abs(p.x - sign * END) < 18 ? 18 : 11)
  }
}

function carry(p: Player, ball: Football, shield: boolean) {
  // Turn around the foot instead of accelerating through the player's collision disc.
  const dx = ball.x-p.x, dz = ball.z-p.z
  const from = Math.atan2(dz,dx)
  const turn = Math.atan2(p.facing.z,p.facing.x)-from
  const angle = from + clamp(Math.atan2(Math.sin(turn),Math.cos(turn)),-.32,.32)
  const radius = Math.hypot(dx,dz)
  if (running(p,'dribbleMagnet')) {
    // Keep the ball in front of the foot even on tight turns, without teleporting it.
    const a=from+clamp(Math.atan2(Math.sin(turn),Math.cos(turn)),-.62,.62)
    ball.vx=(Math.cos(a)*.69-dx)*HZ
    ball.vz=(Math.sin(a)*.69-dz)*HZ
    ball.y=ball.vy=ball.spin=0
    return
  }
  const reach = shield ? .68 : .76 + speed(p)*.023
  const r = radius + (reach-radius)*.24
  ball.vx = p.vx + (Math.cos(angle)*r-dx)*HZ
  ball.vz = p.vz + (Math.sin(angle)*r-dz)*HZ
  ball.spin = 0
}

/** The same fixed step runs on the practice page and on the LAN host. */
export function stepPractice(s: Practice, input: Controls) {
  if (input.change && !s.pause && !s.setPiece && !s.bots) {
    s.players[s.selected]!.charge = 0
    s.selected = (s.selected + 1) % 3
  }
  if (input.x || input.z || input.shoot || input.pass || input.charging || input.action || input.press) s.started = true
  const commands: (Controls | undefined)[] = []
  commands[s.selected] = input
  stepSquads(s,commands,true)
  s.charge = s.players[s.selected]!.charge
}

export function stepSquads(s: Practice, inputs: readonly (Controls | undefined)[], local = false) {
  if (s.pause > 0) {
    if (--s.pause === 0) restart(s)
    return
  }
  if (!local) s.started = true
  if (s.started) s.ticks++
  if (s.loose) s.loose--
  for (const [i,p] of s.players.entries()) {
    if (p.reload) p.reload--
    if (p.rest) p.rest--
    if (p.active && --p.active===0 && p.skill==='dribbleMagnet' && s.dribbler===i) {
      s.dribbler=-1
      s.ball.vx=p.vx+p.facing.x*3
      s.ball.vz=p.vz+p.facing.z*3
      s.loose=10
    }
  }
  const play=s.setPiece
  if (play) {
    const cmd=restartCommand(s,inputs[play.taker],!inputs[play.taker])
    if (!cmd) return
    const p=s.players[play.taker]!
    s.setPiece=undefined
    if (cmd.pass) passToMate(s,play.taker,local && !s.bots && play.team===0,'pass')
    else strike(s,play.taker,p.facing,shotSpeed(p.charge),'shot',1.1+p.charge*1.65)
    // Start exactly at the mark. Place the kicker behind the ball to avoid self-contact.
    Object.assign(s.ball,{x:play.x,z:play.z})
    p.x=play.x-p.facing.x*.78
    p.z=play.z-p.facing.z*.78
    constrain(p)
    p.charge=0
    if (play.kind==='kickIn'||play.kind==='indirect') s.restricted=play.taker
    return
  }
  const field=s.players.slice(0,6)
  // Resolve activation before moving anyone so all slots use the same starting positions.
  for (const [i,cmd] of inputs.entries()) {
    if (i<6 && cmd?.action==='skill' && !cmd.pass && !cmd.shoot && !cmd.charging) activate(s,i)
  }
  const chasers = [0,3].map(i => [i,i+1,i+2].reduce((a,b)=>distance(field[a]!,s.ball)<distance(field[b]!,s.ball)?a:b))
  for (const [i, player] of s.players.entries()) {
    const cmd = inputs[i]
    if (player.keeper) {
      if (s.started || s.heldBy>=0) updateKeeper(s,player)
    } else if (cmd) drive(player,cmd,s.ball)
    else if (s.started && s.bots) computer(s, i, chasers[player.team]!)
    else move(player, { x: 0, z: 0 }, false)
  }
  separate(field)
  if (s.heldBy>=0) {
    const holder=s.players[s.heldBy]!
    if (holder.keeper!.timer>=HZ*4) award(s,'indirect',other(holder.team),holder)
    else if (holder.keeper!.timer>=HZ*1.4) distribute(s)
    return
  }
  const { ball } = s
  const owner = s.dribbler
  s.dribbler = -1
  // Resolve contested touches by distance, independent of message arrival order.
  const near = field.map((p,i) => ({ i, d: distance(p, ball) }))
    .filter(({i,d}) => inputs[i] && d <= 1.34 && (ball.y ?? 0) <= .86).sort((a,b) => a.d-b.d)
  const tackle = near.find(({i,d}) => {
    const p = s.players[i]!
    if (!p.burst || !p.recovery || (ball.y ?? 0) > .46) return false
    const forward = (ball.x-p.x)*p.facing.x+(ball.z-p.z)*p.facing.z
    const protectedBall = owner >= 0 && (inputs[owner]?.shield || running(field[owner]!,'dribbleMagnet'))
    return forward > .14 && d <= (protectedBall ? .79 : p.animation==='dive' ? 1.25 : 1.04)
  })
  // A slide hitting an opponent near the play before contacting the ball is a foul.
  for (const [i,p] of field.entries()) {
    if (p.animation!=='dive' || !p.burst || tackle?.i===i || s.lastTouch===i) continue
    const victim=field.find(a=>a.team!==p.team && distance(a,p)<=2*PLAYER+.05 && distance(a,ball)<2.6)
    if (victim) { foul(s,p.team,victim); return }
  }
  if (tackle && (!s.loose || (running(field[tackle.i]!,'diveTackle') && tackle.i!==s.lastTouch))) {
    const p = s.players[tackle.i]!
    const velocity = running(p,'diveTackle') ? 18 : p.animation === 'dive' ? 14 : 8
    Object.assign(ball,{vx:p.facing.x*velocity,vz:p.facing.z*velocity,spin:0,vy:1})
    s.loose = 9
    touch(s,tackle.i)
    s.effect = undefined
  }
  const first = near.find(({i}) => !s.players[i]!.recovery)?.i
  for (const [i,p] of s.players.entries()) {
    const cmd = inputs[i]
    if (!cmd || first !== i || p.recovery || s.loose) {
      if (p.skill==='dribbleMagnet') p.active=0
      p.windup = p.charge = 0
      continue
    }
    // The action is committed on the server, and can still be interrupted by a tackle.
    if (cmd.action==='power' && !p.reload && !p.windup && (owner===i || speed(ball)<10)) {
      if (p.skill==='dribbleMagnet') p.active=0
      p.windup=Math.round(POWER.windup*HZ)
      p.animation='idle'
      p.vx=p.vz=0
    }
    if (p.windup) {
      ball.vx=ball.vz=ball.vy=ball.y=0
      touch(s,i)
      s.dribbler=i
      p.charge=1.3*(1-p.windup/(POWER.windup*HZ))
      if (--p.windup===0) {
        const a=(2*draw(s)-1)*POWER.degrees*Math.PI/180
        const {x,z}=p.facing
        const aim={x:x*Math.cos(a)-z*Math.sin(a),z:x*Math.sin(a)+z*Math.cos(a)}
        if (strike(s,i,aim,shotSpeed(1.3)*POWER.multiplier,'power',4.4)) p.reload=Math.round(POWER.cooldown*HZ)
        s.dribbler=-1
        p.charge=0
      }
      continue
    }
    if (cmd.shoot) {
      const kind = cmd.action === 'chip' || cmd.action === 'curl' ? cmd.action : 'shot'
      const power = shotSpeed(p.charge)
      const lift = kind === 'chip' ? 6.9 + 1.3*p.charge : kind === 'curl' ? 3.7 : 1.1+p.charge*1.65
      strike(s,i,p.facing,power*(kind === 'chip' ? .73 : kind === 'curl' ? .92 : 1),kind,lift)
    } else if (cmd.pass) {
      const kind = cmd.action
      passToMate(s,i,local && !s.bots,kind === 'loft' || kind === 'through' || kind === 'loftThrough' ? kind : 'pass')
    }
    p.charge = cmd.charging && !p.recovery ? Math.min(1.3, p.charge + DT) : 0
    if (!s.loose && (running(p,'dribbleMagnet') || speed(p) > .15 || cmd.shield || i === owner) && (speed(ball) < 12 || i === owner)) {
      touch(s,i)
      carry(p,ball,!!cmd.shield)
      s.dribbler = i
      s.effect = undefined
    }
  }
  // During a magnet turn the ball follows the owner's foot. Keep collisions with everyone else.
  const carried=s.dribbler>=0 && running(field[s.dribbler]!,'dribbleMagnet')
  const ignore=carried?s.dribbler:s.loose?s.lastTouch:-1
  const scored = stepBall(ball,field,()=>saveAttempt(s),i=>touch(s,i),ignore)
  if (s.heldBy>=0) return
  if (scored===undefined || s.restricted>=0) { boundary(s); return }
  s.impact={...ball,tick:s.ticks}
  s.score[scored]++
  s.scorer = scored
  s.charge = 0
  s.pause = HZ * 2
  ball.vx = ball.vz = 0
  for (const player of s.players) {
    player.active = player.windup = player.charge = 0
    player.animation = player.team === scored ? 'celebrate' : 'hit'
    player.vx = player.vz = 0
  }
}
