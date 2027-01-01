import { advanceSwing, afterContact, requestShot } from './finish.ts'
import { assistPass, passReach, type Receiver } from './assist.ts'
import { barKindFor, begin, blockedBy, cancelPowerBar, interrupt, isPassBarKind, zoneFor, type Swing, type Style } from './shots.ts'
import { activateTeamwork, addTeamwork, stepTeamwork, teamworkBoost } from './teamwork.ts'
import { boundary, foul, restartCommand, touch, type SetPiece } from './futsal.ts'
import { distribute, keeper, saveAttempt, updateKeeper, type Keeper } from './keeper.ts'
import { ASSIST, DRIBBLE, KICKOFF, POWER_BAR, SHOT_AIM, TEAMWORK, draw, type AutoSwitchMode, type Difficulty, type PowerBarState, type PowerZone, type ShotBarKind, type TimedGrade } from './tuning.ts'
import type { ClipName, Role } from './character.ts'
import {
  BALL, DT, END, HZ, MOUTH, OUTFIELD_COUNT, PLAYER, SIDE, TEAM_OUTFIELD, clamp, distance, keeperIndex, origin, pitch, speed, stepBall,
  type Body, type Football, type Point, type Team,
} from './physics.ts'

export const techniques = [
  'pass','through','loft','loftThrough','oneTwo','drivenPass','threadedThrough','drivenCross','earlyCross','lowCross',
  'curl','chip','trivela','driven','knockOn','slide','tackle','feint','teamwork',
] as const
type Technique = typeof techniques[number]
export type Pass = 'pass' | 'drivenPass' | 'oneTwo' | 'through' | 'loftThrough' | 'threadedThrough' | 'loft' | 'drivenCross' | 'earlyCross' | 'lowCross'
export type KickInput={seq:number;tick:number;received:number;seed:number;aim:Point}
type Kick = 'shot' | Pass | 'curl' | 'chip' | 'trivela' | 'driven'
export interface Controls extends Point {
  aim?: Point // World vector frozen at the kick event, independent of movement.
  // Internal server decisions. These fields are never accepted over the wire.
  stamp?:KickInput
  passPlan?:ReturnType<typeof planPass>
  heldTicks?:number
  action?: Technique
  shield?: boolean
  press?: boolean
  callPress?: boolean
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
  swing?: Swing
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
  stamina: number
  barState: PowerBarState
  barValue: number
  barKind?: ShotBarKind
  barZone?: PowerZone
  timedGrade?: TimedGrade
  barFeedback: number
  barReleasedValue: number
  barCancelled: boolean
  dribbleTimer: number
  overlapRun: number
}

export interface Practice {
  restricted: number
  setPiece?: SetPiece
  impact?: Football & { tick:number }
  heldBy: number
  seed: number
  difficulty: Difficulty
  players: Player[]
  selected: number
  ball: Football
  release?: Football & {y:number; tick:number; slot:number; kind:Style; power?:number; zone?:PowerZone;
    stamp?:KickInput; side?:number; gauge?:number; assist?:Swing['assist']}
  effect?: Point & { y?:number; tick: number; kind: Kick; team: Team; power: number; direction: Point;
    receiver?:Receiver; stamp?:KickInput; lift?:number }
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
  kickoffLocked: boolean
  kickoffTakerId: number
  kickoffTeam: Team
  kickoffTimer: number
  pressMate?: number
  teamwork: [number, number]
  teamworkActive: [number, number]
  wallBounceTick: number
  wallTouched: boolean
  lastPasser: number
  lastPassKind?: Pass
  autoSwitch?: AutoSwitchMode
  autoSwitchCooldown?: number
}

// 5v5 Volta diamond: 0..3 Home (DF, LW, RW, ST), 4..7 Away (DF, LW, RW, ST), 8..9 AI Keepers.
const formation = [
  { x: -13.5, z: 0 }, { x: -6.5, z: -6.4 }, { x: -6.5, z: 6.4 }, { x: -KICKOFF.takerOffset, z: 0 },
  { x: 13.5, z: 0 }, { x: 6.5, z: 6.4 }, { x: 6.5, z: -6.4 }, { x: 6.2, z: 0 },
  { x: -(END - .85), z: 0 }, { x: END - .85, z: 0 },
]

export function practice(role: Role = 'striker', bots = false): Practice {
  const lineup: Role[] = [
    'defender', 'striker', 'striker', role === 'defender' ? 'defender' : 'striker',
    'defender', 'striker', 'striker', 'striker',
    'goalkeeper', 'goalkeeper',
  ]
  const players = formation.map((home, i): Player => ({
    windup: 0, ...origin(), ...home, home,
    keeper: i >= OUTFIELD_COUNT ? keeper() : undefined,
    team: i < TEAM_OUTFIELD || i === keeperIndex(0) ? 0 : 1,
    role: lineup[i]!,
    facing: { x: i < TEAM_OUTFIELD || i === keeperIndex(0) ? 1 : -1, z: 0 },
    animation: 'idle', recovery: 0, charge: 0, burst: 0, cooldown: 0,
    stamina: 1, barState: 'idle', barValue: 0, barFeedback: 0, barReleasedValue: 0, barCancelled: false,
    dribbleTimer: 0, overlapRun: 0,
  }))
  return {
    restricted: -1, heldBy: -1, seed: 97, difficulty: 'normal', players, ball: origin(), selected: 3, score: [0, 0], pause: 0,
    charge: 0, bots, started: false, ticks: 0, lastTouch: -1, loose: 0, dribbler: -1,
    kickoffLocked: KICKOFF.enabled, kickoffTakerId: KICKOFF.enabled ? 3 : -1, kickoffTeam: 0, kickoffTimer: 0,
    teamwork: [0, 0], teamworkActive: [0, 0], wallBounceTick: -1, wallTouched: false, lastPasser: -1,
    autoSwitch: 'auto', autoSwitchCooldown: 0,
  }
}

export function restart(state: Practice, kickoff: Team = 0) {
  const { score, ticks, seed, difficulty, selected, teamwork, teamworkActive, autoSwitch } = state
  const taker = kickoff ? 7 : 3
  Object.assign(state, practice(state.players[3]!.role, state.bots), {
    score, ticks, seed, difficulty, selected, teamwork, teamworkActive, autoSwitch,
    impact: undefined, release: undefined, setPiece: undefined, effect: undefined, scorer: undefined,
    kickoffLocked: KICKOFF.enabled, kickoffTakerId: KICKOFF.enabled ? taker : -1,
    kickoffTeam: kickoff, kickoffTimer: 0, wallBounceTick: -1, wallTouched: false, lastPasser: -1, lastPassKind: undefined,
    autoSwitchCooldown: 0,
  })
  if (kickoff === 1) {
    // Rotate Home ST (3) and Away ST (7) so Away takes kickoff while goals stay fixed.
    Object.assign(state.players[7]!, { x: KICKOFF.takerOffset, z: 0, home: { x: KICKOFF.takerOffset, z: 0 } })
    Object.assign(state.players[3]!, { x: -6.2, z: 0, home: { x: -6.2, z: 0 } })
  }
}

function unit(x: number, z: number): Point {
  const length = Math.hypot(x, z) || 1
  return { x: x / length, z: z / length }
}

export function inReach(p: Player, ball: Football) {
  return (ball.y ?? 0) <= .86 && distance(p,ball) <= 1.45
}

function turnToward(current: Point, desired: Point, maxDegPerSec: number): Point {
  const from = Math.atan2(current.z, current.x)
  const to = Math.atan2(desired.z, desired.x)
  const diff = Math.atan2(Math.sin(to - from), Math.cos(to - from))
  const step = maxDegPerSec * Math.PI / 180 * DT
  const next = from + clamp(diff, -step, step)
  return { x: Math.cos(next), z: Math.sin(next) }
}

function move(player: Player, input: Point, sprint: boolean, shield = false, faceOverride?: Point, boosted = false) {
  if (player.cooldown) player.cooldown--
  if (player.dribbleTimer > 0) player.dribbleTimer--
  if (player.overlapRun > 0) player.overlapRun--
  if (player.burst) {
    player.burst--
    player.x += player.vx * DT
    player.z += player.vz * DT
    if (player.recovery) player.recovery--
    return
  }
  const length = Math.min(1, Math.hypot(input.x, input.z))
  const dir = unit(input.x, input.z)
  const profile = DRIBBLE.enabled
    ? (shield && sprint ? DRIBBLE.agile : shield ? DRIBBLE.close : sprint ? DRIBBLE.sprint : DRIBBLE.normal)
    : { speed: sprint ? 8.6 : 5.6, turnDeg: 1800 }
  const target = profile.speed * (boosted ? TEAMWORK.speedMult : 1) * length
  const turnDeg = profile.turnDeg * (boosted ? TEAMWORK.turnMult : 1)
  if (faceOverride) {
    player.facing = turnToward(player.facing, faceOverride, 640)
  } else if (length > .05 && player.recovery < 12) {
    player.facing = turnToward(player.facing, dir, turnDeg)
  }
  // When sprinting without C, steer along facing to give authentic FCO wide turning arcs.
  const moveDir = DRIBBLE.enabled && sprint && !shield && speed(player) > 3.5 ? player.facing : dir
  const dx = target * moveDir.x - player.vx, dz = target * moveDir.z - player.vz
  const acceleration = Math.min(1, (length ? 38 : 52) * DT / (Math.hypot(dx, dz) || 1))
  player.vx += dx * acceleration
  player.vz += dz * acceleration
  player.x += player.vx * DT
  player.z += player.vz * DT
  if (POWER_BAR.enabled) {
    if (sprint && length > .05) player.stamina = Math.max(0, player.stamina - POWER_BAR.staminaDrainPerSec * DT)
    else player.stamina = Math.min(1, player.stamina + POWER_BAR.staminaRecoverPerSec * (boosted ? TEAMWORK.staminaRecoverMult : 1) * DT)
  }
  if (player.recovery > 0) player.recovery--
  else player.animation = speed(player) < .2 ? 'idle' : speed(player) > 6.1 ? 'sprint' : 'run'
}

function constrain(a: Player) {
  a.x = clamp(a.x, -END + PLAYER, END - PLAYER)
  a.z = clamp(a.z, -SIDE + PLAYER, SIDE - PLAYER)
  if (Math.abs(a.x) >= END - PLAYER && a.vx*a.x > 0) a.vx = 0
  if (Math.abs(a.z) >= SIDE - PLAYER && a.vz*a.z > 0) a.vz = 0
  if (!a.recovery && !a.swing && speed(a) < .2) a.animation = 'idle'
}

/** Only extrapolate the local runner. Collisions, kicks and goals belong to the server. */
export function predictRunner(player: Player, input: Controls, boosted = false) {
  drive(player, input, undefined, boosted)
  constrain(player)
}

function drive(p: Player, cmd: Controls, ball?: Football, boosted = false, state?: Practice) {
  if (p.swing) return
  const { action } = cmd
  const hasBall = !!ball && inReach(p, ball)
  const pressing = ball && cmd.press && !hasBall
  const jockey = ball && cmd.shield && !hasBall && !pressing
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
    if (feint && state && hasBall) {
      const beatNearby = state.players.slice(0, OUTFIELD_COUNT).some(o => o.team !== p.team && distance(o, p) <= 3.5)
      if (beatNearby) addTeamwork(state, p.team, TEAMWORK.feintGain)
    }
  }
  const scale = p.recovery && p.animation === 'dive' && !p.burst ? 0 : jockey ? DRIBBLE.jockeyFactor : 1
  const faceOverride = jockey && ball ? unit(ball.x - p.x, ball.z - p.z) : undefined
  move(p, { x: dir.x * scale, z: dir.z * scale }, !jockey && (cmd.sprint || !!pressing), !!cmd.shield && !jockey, faceOverride, boosted)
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

function passBall(s:Practice,i:number,direction:Point,power:number,kind:Pass,lift:number,spin=0) {
  const p=s.players[i]!
  if (p.recovery || p.swing || !inReach(p,s.ball)) return false
  p.facing=direction
  p.animation='pass'
  p.recovery=23
  touch(s,i)
  s.loose=12
  s.lastPasser=i
  s.lastPassKind=kind
  s.wallTouched=false
  Object.assign(s.ball,{
    x:clamp(p.x+direction.x*passReach,-END+BALL,END-BALL),
    z:clamp(p.z+direction.z*passReach,-SIDE+BALL,SIDE-BALL),
    vx:direction.x*power,vz:direction.z*power,spin,y:0,vy:lift,powered:false,
  })
  if (spin) s.ball.curveRange=Math.max(8,Math.abs((p.team?-END:END)-s.ball.x))
  else delete s.ball.curveRange
  s.effect={tick:s.ticks,kind,power,team:p.team,direction,x:s.ball.x,z:s.ball.z}
  return true
}

export function passKind(action?:Technique):Pass {
  return isPassBarKind(action) ? action : 'pass'
}
export function planPass(s: Practice,index:number,kind:Pass,aim?:Point,local=false,gauge?:number) {
  const p = s.players[index]!
  const priority = (other: Player) => {
    const d = unit(other.x - p.x, other.z - p.z)
    return (d.x * p.facing.x + d.z * p.facing.z) - distance(other, p) * .036
  }
  const target = s.players.filter(o => !o.keeper && o.team === p.team && o !== p)
    .sort((a,b) => priority(b) - priority(a))[0]!
  const forward = target.team ? -1 : 1
  const g = gauge !== undefined ? clamp(gauge, .15, 1) : undefined
  const isThrough = kind === 'through' || kind === 'loftThrough' || kind === 'threadedThrough'
  const isCross = kind === 'loft' || kind === 'drivenCross' || kind === 'earlyCross' || kind === 'lowCross'
  const high = kind === 'loft' || kind === 'loftThrough' || kind === 'earlyCross' || kind === 'drivenCross'
  const lead = isThrough ? (g !== undefined ? 2.0 + 9.5 * g : ASSIST.throughLead) : 0
  const x = clamp(target.x + forward*lead + target.vx*.35,-END+1,END-1)
  const z = clamp(target.z + target.vz*.35,-SIDE+1,SIDE-1)
  const d = unit(x - p.x, z - p.z)
  const range = Math.max(1,Math.hypot(x-p.x,z-p.z)-.75)
  const flight = clamp(Math.sqrt(range)*.34,.5,1.6)
  const basePower = high ? range/flight + 1 : Math.sqrt(11.6*range + (lead ? 43 : 14))
  let power = kind === 'drivenPass' ? Math.min(29, basePower * 1.32) : basePower
  let lift = kind === 'lowCross' ? 1.1 : high ? 7.5*flight : 0
  if (g !== undefined) {
    const maxP = POWER_BAR.profiles[kind].maxPower
    if (isCross) {
      power = kind === 'lowCross' ? 21 + 5 * g : kind === 'drivenCross' ? 16 + 14 * g : 12 + (maxP - 12) * g
      lift = kind === 'lowCross' ? 1.1 : kind === 'drivenCross' ? 2.2 + 2.6 * g : kind === 'earlyCross' ? 4.5 + 4.8 * g : 4.2 + 6.4 * g
    } else if (isThrough) {
      const scaled = maxP * (.42 + .58 * g)
      power = clamp(basePower * .45 + scaled * .55, 11, maxP) * (kind === 'threadedThrough' ? 1.12 : 1)
      if (kind === 'loftThrough') lift = 4.6 + 5.2 * g
    } else {
      const desiredRange = pitch.length * ASSIST.radius[kind] * clamp(.16 + g * .84, .16, 1)
      const rangePower = Math.sqrt(11.6 * desiredRange + 14) * (kind === 'drivenPass' ? 1.24 : 1.04)
      const factor = kind === 'drivenPass' ? 1.16 + .34 * g : .86 + .34 * g
      power = Math.min(maxP, Math.max(basePower * factor, rangePower))
    }
  }
  // Keep the original power and the exact unassisted path, including restarts.
  const strength=ASSIST.enabled?(local?ASSIST.practice:ASSIST.match).pass:0
  const assisted=aim && strength && !s.kickoffLocked && !s.setPiece
    ? assistPass(s,index,kind,aim,strength,power,lift,lead,g) : undefined
  // Free unassisted pass (no mate in cone) still scales cleanly with the power bar.
  if (g !== undefined && aim && (aim.x || aim.z) && !assisted?.receiver && !isCross && !isThrough) {
    power = kind === 'drivenPass' ? 13 + 16 * g : 9 + 15.5 * g
  }
  // Volta sidewall bank passes travel a longer triangle and lose pace on rebound.
  if (assisted?.receiver?.wallBank) {
    power = Math.min(POWER_BAR.profiles[kind].maxPower, power * 1.28)
  }
  const direction = assisted?.direction ?? d
  const spin = kind === 'earlyCross'
    ? (p.z >= 0 ? -1 : 1) * (direction.x < 0 ? -1 : 1) * (9 + 6 * (g ?? .6))
    : kind === 'threadedThrough'
      ? (p.z >= 0 ? -1 : 1) * (direction.x < 0 ? -1 : 1) * (6 + 4 * (g ?? .55))
      : 0
  return {direction,power,lift,spin,receiver:assisted?.receiver,
    next:assisted?assisted.receiver?.slot:s.players.indexOf(target)}
}

export function passPreview(s: Practice, index: number, aim: Point, local: boolean, kind: Pass = 'pass', gauge?: number) {
  const p = s.players[index]
  if (!ASSIST.enabled || !ASSIST.marker || !p || p.keeper || p.recovery || p.swing || p.windup ||
      s.pause || s.kickoffLocked || s.setPiece || s.heldBy >= 0 || !inReach(p, s.ball)) return undefined
  // Hide preview while charging a shot, but keep it live (with depth selection!) while charging a pass.
  const chargingShot = (p.barState === 'charging' && !isPassBarKind(p.barKind)) || (!POWER_BAR.enabled && s.charge > 0)
  if (chargingShot) return undefined
  if (s.dribbler >= 0 && s.players[s.dribbler]!.team !== p.team) return undefined
  const activeKind = p.barState === 'charging' && isPassBarKind(p.barKind) ? p.barKind : kind
  const activeGauge = gauge ?? (p.barState === 'charging' && isPassBarKind(p.barKind) ? p.barValue : undefined)
  return planPass(s, index, activeKind, aim, local, activeGauge).receiver
}

function passToMate(s: Practice, index: number, switchOnPass: boolean, kind: Pass,cmd?:Controls,local=false,gauge?:number) {
  // The new keyboard sends an explicit zero vector when no key is held.
  // A legacy untargeted "pass" without an aim still requests auto-selection.
  const aim=cmd?.aim??(cmd?.x||cmd?.z?cmd:undefined)
  const plan=cmd?.passPlan??planPass(s,index,kind,aim,local,gauge)
  const ok=passBall(s,index,plan.direction,plan.power,kind,plan.lift,plan.spin??0)
  if (ok) {
    if (kind === 'oneTwo') s.players[index]!.overlapRun = Math.round(2.25 * HZ)
    if(plan.receiver) s.effect!.receiver=plan.receiver
    if(cmd?.stamp) Object.assign(s.effect!,{stamp:cmd.stamp,lift:plan.lift})
    if(switchOnPass && plan.next!==undefined) s.selected=plan.next
  }
  return ok
}

function computer(s: Practice, i: number, chaser: number) {
  const p = s.players[i]!
  const { ball } = s
  const sign = p.team ? -1 : 1
  if (s.kickoffLocked) {
    if (i === s.kickoffTakerId) {
      move(p, { x: 0, z: 0 }, false)
      p.facing = unit(ball.x - p.x, ball.z - p.z)
      if (s.kickoffTimer >= Math.round(KICKOFF.botDelay * HZ) && passToMate(s, i, false, 'pass')) {
        s.kickoffLocked = false
      }
      return
    }
    const targetX = p.home.x + sign * .8
    const targetZ = p.home.z
    const d = Math.hypot(targetX, targetZ)
    const minR = KICKOFF.circleRadius + PLAYER + 1.2
    const x = p.team !== s.kickoffTeam && d < minR ? (d ? targetX * minR / d : -sign * minR) : targetX
    const z = p.team !== s.kickoffTeam && d < minR ? (d ? targetZ * minR / d : 0) : targetZ
    const delta = unit(x - p.x, z - p.z)
    const factor = Math.min(.67, Math.hypot(x - p.x, z - p.z))
    move(p, { x: delta.x * factor, z: delta.z * factor }, false)
    if (!p.recovery) p.facing = unit(ball.x - p.x, ball.z - p.z)
    return
  }
  let x = p.home.x, z = p.home.z
  const receive = s.effect?.receiver
  const incoming = receive && s.effect?.team === p.team && s.ticks <= receive.until
  const pressing = s.pressMate === i
  const overlapping = p.overlapRun > 0
  const ownPossession = s.dribbler >= 0 && s.players[s.dribbler]!.team === p.team
  const roleIdx = i % TEAM_OUTFIELD
  if (incoming && receive.slot === i && !p.recovery) {
    x = receive.x
    z = receive.z
  } else if (overlapping && !p.recovery) {
    x = clamp(p.x + sign * 12, -END + 3, END - 3)
    z = clamp(p.home.z * .85, -SIDE + 2.5, SIDE - 2.5)
  } else if ((pressing || (!incoming && i === chaser)) && i !== s.kickoffTakerId) {
    x = ball.x
    z = ball.z
  } else if (ownPossession) {
    // Authentic FC Online off-ball support runs: stretch width on wings, create pass lanes, hold DF cover.
    const shift = [-6.5, 4.5, 4.5, 9.5][roleIdx]!
    const wingSign = roleIdx === 1 ? -1 : roleIdx === 2 ? 1 : 0
    const laneZ = wingSign
      ? wingSign * (Math.abs(ball.z) < 4 ? 7.8 : ball.z * wingSign > 0 ? 9.2 : 4.2)
      : roleIdx === 3 ? clamp(-ball.z * .35, -3.5, 3.5) : clamp(ball.z * .3, -3, 3)
    x = clamp(ball.x + shift * sign, -END + 3.5, END - 3.0)
    z = clamp(p.team ? -laneZ : laneZ, -SIDE + 2.2, SIDE - 2.2)
  } else {
    const shift = [-8.0, 0.5, 0.5, 6.0][roleIdx]!
    const laneZ = [0, -5.8, 5.8, 0][roleIdx]!
    x = clamp(ball.x + shift * sign, -END + 3.5, END - 3.5)
    z = clamp(ball.z * .42 + (p.team ? -laneZ : laneZ), -SIDE + 2.2, SIDE - 2.2)
  }
  const delta = unit(x - p.x, z - p.z)
  const receiving = incoming && receive.slot === i
  const factor = Math.min(receiving || overlapping || pressing ? 1 : i === chaser ? .92 : .72, Math.hypot(x - p.x, z - p.z))
  move(p, { x: delta.x * factor, z: delta.z * factor }, !!(receiving || overlapping || pressing || ownPossession), false, undefined, teamworkBoost(s, p.team))
  if (!p.recovery) p.facing = overlapping ? delta : unit(ball.x - p.x, ball.z - p.z)

  // Intelligent on-ball Volta bot: shoot in scoring range, pass to open teammates, or dribble into space.
  if (s.heldBy < 0 && i !== s.kickoffTakerId && distance(p, ball) < 1.15 && !s.loose && !p.recovery && inReach(p, ball) && (s.dribbler < 0 || s.dribbler === i)) {
    const goalX = sign * END
    const distGoal = Math.hypot(goalX - p.x, p.z)
    const opponents = s.players.slice(0, OUTFIELD_COUNT).filter(o => o.team !== p.team)
    const nearestOpp = Math.min(...opponents.map(o => distance(o, p)))
    const shotBlocked = opponents.some(o => {
      const toG = unit(goalX - p.x, -p.z)
      const relX = o.x - p.x, relZ = o.z - p.z
      const proj = relX * toG.x + relZ * toG.z
      return proj > 0 && proj < 3.0 && Math.abs(-relX * toG.z + relZ * toG.x) < 1.05
    })

    // 1. Clean finish inside Volta scoring range
    if (distGoal < 14.5 && !shotBlocked) {
      const gk = s.players[keeperIndex(p.team ? 0 : 1)]!
      const targetZ = Math.abs(gk.z) > .35 ? -Math.sign(gk.z) * (MOUTH - .75) : (draw(s) * 2 - 1) * (MOUTH - .85)
      const dir = unit(goalX - p.x, targetZ - p.z)
      begin(p, ball, (ball.y ?? 0) > .42 ? 'volley' : 'instep', dir)
      p.swing!.cpu = distGoal < 9 ? 22 : 25
      p.swing!.controlled = speed(ball) < 10 && p.swing!.kind !== 'volley'
      return
    }

    // 2. Find an open teammate ahead (or safe outlet when pressed)
    const mates = s.players.slice(0, OUTFIELD_COUNT)
      .map((m, slot) => ({ m, slot }))
      .filter(({ m, slot }) => m.team === p.team && slot !== i && !m.recovery && !m.swing)
      .map(({ m, slot }) => {
        const forwardGain = (m.x - p.x) * sign
        const dMate = distance(m, p)
        const blocked = opponents.some(o => {
          const dx = m.x - p.x, dz = m.z - p.z
          const t = ((o.x - p.x) * dx + (o.z - p.z) * dz) / (dx * dx + dz * dz || 1)
          return t > .08 && t < .92 && Math.hypot(p.x + dx * t - o.x, p.z + dz * t - o.z) < 1.05
        })
        const score = forwardGain * 1.4 - dMate * .25 + (slot === s.selected ? 4.5 : 0) - (blocked ? 25 : 0)
        return { m, slot, forwardGain, dMate, blocked, score }
      })
      .sort((a, b) => b.score - a.score)

    const bestMate = mates[0]
    if (bestMate && !bestMate.blocked && (nearestOpp < 3.2 || bestMate.forwardGain > 3.5)) {
      const aimDir = unit(bestMate.m.x - p.x, bestMate.m.z - p.z)
      const passType: Pass = bestMate.forwardGain > 7.5 && bestMate.dMate > 6 ? 'through' : 'pass'
      p.facing = aimDir
      if (passToMate(s, i, false, passType, { ...neutral(), aim: aimDir, pass: true }, false, .45)) return
    }

    // 3. Otherwise dribble purposefully toward goal & open lane instead of blind punting
    if ((ball.y ?? 0) < .42 && speed(ball) < 11) {
      const dodgeZ = opponents.reduce((acc, o) => {
        const d = distance(o, p)
        if (d < 3.5 && (o.x - p.x) * sign > 0) return acc + (p.z >= o.z ? 1 : -1) * (3.5 - d)
        return acc
      }, 0)
      const carryDir = unit(goalX - p.x, clamp(dodgeZ * 2.2 - p.z * .25, -4, 4))
      p.facing = carryDir
      move(p, carryDir, nearestOpp > 3.2, nearestOpp < 2.2, undefined, teamworkBoost(s, p.team))
      touch(s, i)
      carry(p, ball, nearestOpp < 2.2, nearestOpp > 3.2)
      s.dribbler = i
      s.effect = undefined
      return
    }
  }
}

function carry(p: Player, ball: Football, shield: boolean, sprint = false) {
  // Turn around the foot instead of accelerating through the player's collision disc.
  const dx = ball.x-p.x, dz = ball.z-p.z
  const from = Math.atan2(dz,dx)
  const turn = Math.atan2(p.facing.z,p.facing.x)-from
  const angle = from + clamp(Math.atan2(Math.sin(turn),Math.cos(turn)),-.32,.32)
  const radius = Math.hypot(dx,dz)
  if (!DRIBBLE.enabled) {
    const reach = shield ? .68 : .76 + speed(p)*.023
    const r = radius + (reach-radius)*.24
    let pullX = (Math.cos(angle)*r-dx)*HZ
    let pullZ = (Math.sin(angle)*r-dz)*HZ
    if (SHOT_AIM.enabled) {
      const pull = Math.hypot(pullX, pullZ)
      if (pull > SHOT_AIM.maxCarryPull) {
        const k = SHOT_AIM.maxCarryPull / pull
        pullX *= k; pullZ *= k
      }
    }
    ball.vx = p.vx + pullX
    ball.vz = p.vz + pullZ
    ball.spin = 0
    return
  }
  const mode = shield && sprint ? DRIBBLE.agile : shield ? DRIBBLE.close : sprint ? DRIBBLE.sprint : DRIBBLE.normal
  const moving = speed(p) > .35
  // Rhythmic touch-and-chase during sprint: push the ball forward per stride so a visible
  // gap opens up in front of the foot, just like FC Online's E sprint dribble.
  if (sprint && !shield && moving) {
    const forwardDist = dx * p.facing.x + dz * p.facing.z
    const lateralDist = Math.abs(-dx * p.facing.z + dz * p.facing.x)
    if (p.dribbleTimer <= 0 || forwardDist < .62 || lateralDist > .58) {
      p.dribbleTimer = Math.round(mode.touchSec * HZ)
      const targetX = p.x + p.facing.x * mode.push
      const targetZ = p.z + p.facing.z * mode.push
      const pushV = clamp(speed(p) + 2.4, 6.2, 10.6)
      const to = unit(targetX - ball.x, targetZ - ball.z)
      ball.vx = to.x * pushV
      ball.vz = to.z * pushV
      ball.spin = 0
      return
    }
    // Between sprint strides let the ball roll freely ahead instead of magnetizing back.
    return
  }
  const reach = mode.reach + (moving ? speed(p) * .018 : 0)
  const r = radius + (reach - radius) * (shield ? .34 : .25)
  let pullX = (Math.cos(angle)*r-dx)*HZ
  let pullZ = (Math.sin(angle)*r-dz)*HZ
  if (SHOT_AIM.enabled) {
    const pull = Math.hypot(pullX, pullZ)
    if (pull > SHOT_AIM.maxCarryPull) {
      const k = SHOT_AIM.maxCarryPull / pull
      pullX *= k
      pullZ *= k
    }
  }
  ball.vx = p.vx + pullX
  ball.vz = p.vz + pullZ
  ball.spin = 0
}

function recordPassCompletion(s: Practice, receiverSlot: number) {
  const passer = s.lastPasser
  if (passer < 0 || passer === receiverSlot) return
  const from = s.players[passer], to = s.players[receiverSlot]
  if (from && to && !to.keeper && from.team === to.team) {
    const gain = s.wallTouched ? TEAMWORK.wallPassGain : s.lastPassKind === 'oneTwo' ? TEAMWORK.oneTwoGain : TEAMWORK.passGain
    addTeamwork(s, to.team, gain)
  }
  s.lastPasser = -1
  s.lastPassKind = undefined
  s.wallTouched = false
}

/** Switch solo human control to the closest Team 0 outfield player (slots 0..3). */
export function selectClosestHome(s: Practice) {
  const candidates = Array.from({ length: TEAM_OUTFIELD }, (_, idx) => idx).filter(idx => idx !== s.selected)
  candidates.sort((a, b) => distance(s.players[a]!, s.ball) - distance(s.players[b]!, s.ball))
  return candidates[0] ?? s.selected
}

/** Auto-switch in solo mode when opponent controls the ball or on loose balls, like FC Online 4. */
export function maybeAutoSwitch(s: Practice, input: Controls) {
  if (s.autoSwitchCooldown && s.autoSwitchCooldown > 0) s.autoSwitchCooldown--
  if (s.autoSwitch !== 'auto' || !s.bots || s.pause || s.setPiece || s.kickoffLocked || s.heldBy >= 0) return
  if (s.autoSwitchCooldown && s.autoSwitchCooldown > 0) return
  const current = s.players[s.selected]!
  if (current.swing || current.barState === 'charging' || input.charging) return
  // Never switch away while Team 0 is actively dribbling
  if (s.dribbler >= 0 && s.dribbler < TEAM_OUTFIELD) return
  const curDist = distance(current, s.ball)
  const closest = selectClosestHome(s)
  const bestDist = distance(s.players[closest]!, s.ball)
  if (closest !== s.selected && bestDist + 3.2 < curDist) {
    cancelPowerBar(current, false)
    s.selected = closest
    s.autoSwitchCooldown = 36
  }
}

/** The same fixed step runs on solo Volta matches and on the multiplayer host. */
export function stepPractice(s: Practice, input: Controls) {
  if (input.change && !s.pause && !s.setPiece) {
    const cancelled=s.players[s.selected]!.barState==='charging' || input.charging
    cancelPowerBar(s.players[s.selected]!, false)
    s.selected = selectClosestHome(s)
    s.autoSwitchCooldown = 36
    if(cancelled) {
      s.players[s.selected]!.barCancelled=true
      input={...input,charging:true,shoot:false,action:undefined}
    }
  } else {
    maybeAutoSwitch(s, input)
  }
  // The AI must be able to take the first touch, including after a goal or a reset.
  if (s.bots || input.x || input.z || input.shoot || input.pass || input.charging || input.action || input.press) s.started = true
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
  if (s.started) {
    s.ticks++
    stepTeamwork(s)
  }
  if (s.kickoffLocked && (Math.hypot(s.ball.x, s.ball.z) > .25 || speed(s.ball) > .5 || (s.ball.y ?? 0) > .1)) {
    s.kickoffLocked = false
    s.kickoffTakerId = -1
  }
  if (s.kickoffLocked && s.started) s.kickoffTimer++
  if (s.loose) s.loose--
  for (const p of s.players) {
    afterContact(p, inputs[s.players.indexOf(p)])
    if (p.barFeedback && --p.barFeedback===0 && p.barState==='released') {
      p.barState='idle'
      p.barKind=undefined
    }
  }
  const play=s.setPiece
  if (play) {
    const p=s.players[play.taker]!
    if (!p.swing) {
      const cmd=restartCommand(s,inputs[play.taker],!inputs[play.taker])
      if (!cmd) return
      if (cmd.pass) {
        const g=POWER_BAR.enabled && p.barState==='charging' ? (p.charge<POWER_BAR.tapSeconds?.28:p.barValue) : undefined
        const kind=passKind(cmd.action)
        passToMate(s,play.taker,local && play.team===0,kind,cmd,local,g)
        cancelPowerBar(p,false)
      } else {
        const barOverride=play.kind==='penalty'?'penalty':'freeKick'
        begin(p,s.ball,'stationary',p.facing,0,POWER_BAR.enabled?s:undefined,barOverride)
        p.swing!.fixed=true
      }
      p.x=play.x-p.facing.x*.78
      p.z=play.z-p.facing.z*.78
      p.charge=0
    }
    Object.assign(s.ball,{x:play.x,z:play.z})
    if (p.swing) {
      advanceSwing(s,play.taker)
      if (p.windup) return
    }
    s.setPiece=undefined
    constrain(p)
    return
  }
  const field=s.players.slice(0,OUTFIELD_COUNT)
  // Resolve Teamwork activation and teammate press before movement.
  s.pressMate = undefined
  for (const [i,cmd] of inputs.entries()) {
    if (i<OUTFIELD_COUNT && cmd?.action==='teamwork' && !cmd.pass && !cmd.shoot && !cmd.charging) {
      activateTeamwork(s, field[i]!.team)
    }
    if (i<OUTFIELD_COUNT && cmd?.callPress && !inReach(field[i]!,s.ball)) {
      const base = field[i]!.team * TEAM_OUTFIELD
      const mates = Array.from({length:TEAM_OUTFIELD},(_,n)=>base+n).filter(slot=>slot!==i && !inputs[slot])
      if (mates.length) s.pressMate = mates.sort((a,b)=>distance(field[a]!,s.ball)-distance(field[b]!,s.ball))[0]
    }
  }
  const chasers = [0, TEAM_OUTFIELD].map(base =>
    Array.from({length:TEAM_OUTFIELD},(_,n)=>base+n).reduce((a,b)=>distance(field[a]!,s.ball)<distance(field[b]!,s.ball)?a:b),
  )
  for (const [i, player] of s.players.entries()) {
    const cmd = inputs[i]
    if (player.keeper) {
      if (s.started || s.heldBy>=0) updateKeeper(s,player)
    } else if (player.swing) continue
    else if (cmd) drive(player,cmd,s.ball,teamworkBoost(s,player.team),s)
    else if (s.started && (s.bots || player.overlapRun > 0 || s.pressMate === i)) computer(s, i, chasers[player.team]!)
    else move(player, { x: 0, z: 0 }, false, false, undefined, teamworkBoost(s,player.team))
  }
  for (const p of field) {
    if (p.windup && field.some(o=>o.team!==p.team && o.burst && o.recovery && distance(p,o)<2*PLAYER+.04)) interrupt(p)
  }
  separate(field)
  if (s.kickoffLocked) {
    // Keep opponents outside the centre circle and pin the ball until a valid kickoff pass or shot.
    const minR = KICKOFF.circleRadius + PLAYER
    for (const p of field) {
      if (p.team === s.kickoffTeam) continue
      const r = Math.hypot(p.x, p.z)
      if (r < minR) {
        const nx = r ? p.x / r : (p.team ? 1 : -1)
        const nz = r ? p.z / r : 0
        p.x = nx * minR
        p.z = nz * minR
        const inward = p.vx * nx + p.vz * nz
        if (inward < 0) {
          p.vx -= nx * inward
          p.vz -= nz * inward
        }
      }
    }
  }
  if (s.heldBy>=0) {
    const holder=s.players[s.heldBy]!
    let userCharging=false
    for (const [i,p] of field.entries()) {
      if (p.windup) interrupt(p)
      const cmd=inputs[i]
      if (p.team===holder.team && cmd) {
        if (cmd.pass || cmd.shoot) {
          const isPunt=cmd.shoot || cmd.action==='loft' || cmd.action==='drivenCross' || cmd.action==='earlyCross'
          const mode=isPunt ? 'punt' : cmd.action==='drivenPass' ? 'lowThrow' : 'throw'
          const g=holder.barState==='charging' ? clamp(holder.barValue,.18,1) : .45
          cancelPowerBar(holder,false)
          cancelPowerBar(p,false)
          distribute(s,cmd.aim,g,mode)
          return
        }
        if (cmd.charging) {
          userCharging=true
          const bk=cmd.action==='pass'||cmd.action==='drivenPass'||cmd.action==='oneTwo' ? 'keeperThrow' : 'keeperPunt'
          const profile=POWER_BAR.profiles[bk]
          holder.barState='charging'; holder.barKind=bk
          holder.charge=Math.min(POWER_BAR.maxWindupHoldSeconds,holder.charge+DT)
          holder.barValue=clamp(holder.charge/profile.fillSeconds,0,1)
          holder.barZone=zoneFor(bk,holder.barValue)
          p.barState='charging'; p.barKind=bk; p.charge=holder.charge; p.barValue=holder.barValue; p.barZone=holder.barZone
          continue
        }
      }
      if (p.barState==='charging') cancelPowerBar(p,true)
    }
    if (!userCharging && holder.barState==='charging') cancelPowerBar(holder,false)
    if (holder.keeper!.timer>=HZ*2.5 || (!userCharging && holder.keeper!.timer>=HZ*1.4)) distribute(s)
    return
  }
  const { ball } = s
  const owner = s.dribbler
  s.dribbler = -1
  // Resolve contested touches by distance, independent of message arrival order.
  const near = field.map((p,i) => ({ i, d: distance(p, ball) }))
    .filter(({i,d}) => inputs[i] && d <= 1.45 && (ball.y ?? 0) <= .86).sort((a,b) => a.d-b.d)
  const tackle = near.find(({i,d}) => {
    const p = s.players[i]!
    if (!p.burst || !p.recovery || (ball.y ?? 0) > .46) return false
    const forward = (ball.x-p.x)*p.facing.x+(ball.z-p.z)*p.facing.z
    const protectedBall = owner >= 0 && inputs[owner]?.shield
    return forward > .14 && d <= (protectedBall ? .79 : p.animation==='dive' ? 1.25 : 1.04)
  })
  // A slide hitting an opponent near the play before contacting the ball is a foul.
  for (const [i,p] of field.entries()) {
    if (p.animation!=='dive' || !p.burst || tackle?.i===i || s.lastTouch===i) continue
    const victim=field.find(a=>a.team!==p.team && distance(a,p)<=2*PLAYER+.05 && distance(a,ball)<2.6)
    if (victim) { foul(s,p.team,victim); return }
  }
  if (tackle && !s.kickoffLocked && tackle.i!==s.kickoffTakerId && !s.loose) {
    const p = s.players[tackle.i]!
    const velocity = p.animation === 'dive' ? 14 : 8
    Object.assign(ball,{vx:p.facing.x*velocity,vz:p.facing.z*velocity,spin:0,vy:1})
    s.loose = 9
    blockedBy(s,tackle.i)
    touch(s,tackle.i)
    s.lastPasser = -1
    s.wallTouched = false
    if (owner >= 0 && field[owner]!.team !== p.team) addTeamwork(s, p.team, TEAMWORK.tackleGain)
    s.effect = undefined
  }
  const first = near.find(({i}) => !s.players[i]!.recovery && (s.kickoffLocked ? i===s.kickoffTakerId : i!==s.kickoffTakerId))?.i
  for (const [i,p] of field.entries()) {
    const cmd = inputs[i]
    if (cmd && !cmd.charging && !cmd.shoot && p.barCancelled) {
      p.barCancelled = false
      p.barState = 'idle'
    }
    if (s.kickoffLocked) {
      cancelPowerBar(p, false)
      if (!cmd || i !== s.kickoffTakerId || p.recovery || p.swing) continue
      if (cmd.pass && inReach(p, ball)) {
        const passed = passToMate(s,i,local && p.team===0,passKind(cmd.action),cmd,local)
        if (passed) {
          s.kickoffLocked = false
          s.loose = Math.max(s.loose, Math.round(KICKOFF.lockSeconds * HZ))
        }
      } else if (cmd.shoot && inReach(p, ball)) {
        requestShot(s,i,cmd,true,-1)
        const sw = (p as Player).swing
        if (sw) sw.fixed = true
      }
      continue
    }
    if (i === s.kickoffTakerId) {
      p.windup = 0
      cancelPowerBar(p, false)
      continue
    }
    if (cmd && (cmd.shoot || cmd.action==='driven')) requestShot(s,i,cmd,first===i,owner,local)
    if (p.swing) continue
    if (!cmd || first !== i || p.recovery || s.loose) {
      p.windup = 0
      cancelPowerBar(p, p.barState==='charging' || p.barCancelled)
      continue
    }
    if (cmd.action === 'knockOn' && DRIBBLE.enabled && !p.cooldown && (ball.y ?? 0) < .42) {
      const dir = cmd.x || cmd.z ? unit(cmd.x, cmd.z) : p.facing
      p.facing = dir
      p.vx = dir.x * DRIBBLE.knockOn.burstSpeed
      p.vz = dir.z * DRIBBLE.knockOn.burstSpeed
      p.burst = DRIBBLE.knockOn.burstTicks
      p.cooldown = DRIBBLE.knockOn.cooldown
      p.animation = 'sprint'
      Object.assign(ball, { vx: dir.x * DRIBBLE.knockOn.pushSpeed, vz: dir.z * DRIBBLE.knockOn.pushSpeed, spin: 0 })
      touch(s, i)
      s.loose = 8
      s.effect = undefined
      continue
    }
    if (cmd.pass) {
      const charged=POWER_BAR.enabled && p.barState==='charging' && isPassBarKind(p.barKind)
      const g=charged ? (p.charge<POWER_BAR.tapSeconds ? .26 : p.barValue) : undefined
      const kind=passKind(cmd.action)
      const hadVisibleBar=charged && p.charge>=POWER_BAR.showThreshold
      const releasedKind=p.barKind
      cancelPowerBar(p, false)
      passToMate(s,i,local && p.team===0,kind,cmd,local,g)
      if (hadVisibleBar && g!==undefined) {
        p.barState='released'
        p.barReleasedValue=g
        p.barKind=releasedKind
        p.barZone=zoneFor(releasedKind!,g)
        p.barFeedback=18
      }
    }
    if (cmd.charging && !p.recovery && !p.barCancelled) {
      const passing=isPassBarKind(cmd.action)
      const airborne = !passing && ((ball.y ?? 0) > .42 || ((ball.y ?? 0) > .12 && (ball.vy ?? 0) > 2))
      if (POWER_BAR.enabled && !airborne) {
        const barKind = barKindFor(p, cmd.action)
        const profile = POWER_BAR.profiles[barKind]
        p.barState = 'charging'
        p.barKind = barKind
        p.charge = Math.min(POWER_BAR.maxWindupHoldSeconds, p.charge + DT)
        p.barValue = clamp(p.charge / profile.fillSeconds, 0, 1)
        p.barZone = zoneFor(barKind, p.barValue)
      } else if (!POWER_BAR.enabled) {
        p.charge = Math.min(1.3, p.charge + DT)
        p.barValue = clamp(p.charge / 1.3, 0, 1)
      } else {
        cancelPowerBar(p, false)
      }
    } else if (!cmd.charging && !cmd.shoot && !cmd.pass) {
      cancelPowerBar(p, false)
    }
    if (!s.loose && (ball.y??0)<.42 && (speed(p) > .15 || cmd.shield || i === owner) && (speed(ball) < 13 || i === owner)) {
      if (s.lastPasser >= 0 && s.lastPasser !== i) recordPassCompletion(s, i)
      touch(s,i)
      carry(p,ball,!!cmd.shield,!!cmd.sprint)
      s.dribbler = i
      s.effect = undefined
    }
  }
  // Apply a single impulse after all players have moved and tackles have been resolved.
  for (const [i,p] of field.entries()) if (p.windup) advanceSwing(s,i)
  if (s.kickoffLocked) {
    Object.assign(ball, origin())
    return
  }
  // Present the contact pose at the launch position for exactly one tick.
  if (s.release?.tick===s.ticks) return
  // During controlled dribbling, ignore self-collision so sharp diagonal cuts do not reflect off the carrier.
  const carried=s.dribbler>=0 && (SHOT_AIM.enabled || field[s.dribbler]!.windup)
  const ignore=carried?s.dribbler:s.loose?s.lastTouch:s.kickoffTakerId>=0?s.kickoffTakerId:-1
  const scored = stepBall(ball,field,()=>saveAttempt(s),i=>{
    if (s.effect?.receiver) delete s.effect.receiver
    blockedBy(s,i)
    if (s.lastPasser >= 0 && s.lastPasser !== i) recordPassCompletion(s, i)
    touch(s,i)
  },ignore,() => {
    s.wallBounceTick = s.ticks
    s.wallTouched = true
  })
  if (s.heldBy>=0) return
  if (scored===undefined || s.restricted>=0) { boundary(s); return }
  s.impact={...ball,tick:s.ticks}
  s.score[scored]++
  s.scorer = scored
  addTeamwork(s, scored === 0 ? 1 : 0, TEAMWORK.concedeGain)
  s.charge = 0
  s.pause = HZ * 2
  s.lastPasser = -1
  s.wallTouched = false
  ball.vx = ball.vz = ball.spin = 0
  for (const player of s.players) {
    cancelPowerBar(player, false)
    player.swing=undefined
    player.windup = player.charge = 0
    player.animation = player.team === scored ? 'celebrate' : 'hit'
    player.vx = player.vz = 0
  }
}
