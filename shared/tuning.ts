// SI units. Spin is signed from the shooter's perspective (+1 bends right).
export const CURL = {
  spinPerPower:.6, maxSpin:18, magnus:.05, decay:.8,
  maxMidpointRatio:.08, defaultSide:1, groundDecay:1.7,
  bounceRetention:.82, impactRetention:.28, trail:true,
}
export const ASSIST = {
  enabled:true,
  practice:{pass:.70,shot:.40,curl:.15}, match:{pass:.50,shot:.25,curl:.10},
  // Degrees, metres, fractions of pitch length.
  facingCone:45, keyCone:40, laneRadius:.85, blockedPenalty:60, distancePenalty:.15,
  radius:{pass:.45,through:.7,loft:.85,loftThrough:1}, lead:true, marker:true,
  throughLead:3.8, maxFlight:2.6, receiveGrace:.24,
  shotRange:14, goalAngle:60, cancelAngle:35, margin:.15, powerFactor:.5,
  keeperOffset:.35, oppositeChance:{easy:.85,normal:.65,hard:.45},
}
export const POWER = { multiplier:1.3, degrees:4, windup:.45, cooldown:12, stamina:0 }
export const SHOT_AIM = { enabled:true, maxCarryPull:9.5 }
export const KICKOFF = {
  enabled:true,
  circleRadius:3.0,
  lockSeconds:.2,
  takerOffset:.84,
  botDelay:.65,
}
export type ShotBarKind = 'instep' | 'power' | 'curl' | 'chip' | 'long'
export type PowerZone = 'low' | 'sweet' | 'high'
export type PowerCurve = 'linear' | 'easeIn'
export type PowerBarState = 'idle' | 'charging' | 'released' | 'cancelled'
export interface BarProfile {
  fillSeconds: number
  maxPower: number
  center: number
  halfWidth: number
  baseDev: number
}
export const POWER_BAR = {
  enabled:true,
  position:'overhead' as 'overhead' | 'hud',
  tapSeconds:.15,
  curve:'linear' as PowerCurve,
  minPowerRatio:.56,
  deviationSlopeDeg:1.4,
  maxDeviationDeg:14,
  staminaFactorMin:1.0,
  staminaFactorMax:1.5,
  staminaDrainPerSec:.08,
  staminaRecoverPerSec:.14,
  shotStaminaCost:.04,
  powerStaminaCost:.10,
  maxWindupHoldSeconds:1.15,
  sweetSpotKeeperPenalty:{ easy:.24, normal:.16, hard:.10 } as Record<Difficulty, number>,
  profiles:{
    // Default yellow zone: 75%–85% (center 0.80, width 0.10 -> halfWidth 0.05)
    instep:{ fillSeconds:.80, maxPower:31.0, center:.80, halfWidth:.05, baseDev:.8 },
    power: { fillSeconds:.60, maxPower:40.3, center:.80, halfWidth:.035, baseDev:2.2 },
    curl:  { fillSeconds:.80, maxPower:28.5, center:.80, halfWidth:.05, baseDev:.9 },
    chip:  { fillSeconds:1.00, maxPower:22.6, center:.78, halfWidth:.08, baseDev:1.4 },
    long:  { fillSeconds:.80, maxPower:34.7, center:.84, halfWidth:.05, baseDev:2.4 },
  } as Record<ShotBarKind, BarProfile>,
}
export const difficultyNames = { easy:'Dễ', normal:'Vừa', hard:'Khó' }
export type Difficulty = keyof typeof difficultyNames
// Times in seconds and distances in metres. A save is rolled once, never per frame.
export const KEEPER = {
  easy:   { delay:.32, pace:3.6, reach:1.04, save:.68, catch:.58, error:.58 },
  normal: { delay:.21, pace:4.8, reach:1.32, save:.85, catch:.70, error:.34 },
  hard:   { delay:.13, pace:5.8, reach:1.52, save:.94, catch:.81, error:.17 },
}
export const NET = { spring:112, damping:9, amplitude:.64, radius:1.12 }
export const OUTFIELD = ['Cánh','Hậu vệ','Tiền đạo']
export const fieldName = (slot:number) => ['Trúc Bạch','Ba Đình','Hồ Tây'][slot%3]!

// One repeatable simulation stream. Only the LAN host advances it in multiplayer.
export function draw(s:{seed:number}) {
  s.seed=(Math.imul(s.seed,1664525)+1013904223)>>>0
  return s.seed/4294967296
}
