// SI units. Spin is signed from the shooter's perspective (+1 bends right).
export const CURL = {
  spinPerPower:.72, maxSpin:22, magnus:.075, decay:.72,
  maxMidpointRatio:.13, defaultSide:1, groundDecay:1.6,
  bounceRetention:.84, impactRetention:.28,
}
export type AssistLevel = 'auto' | 'semi' | 'manual'
export type AutoSwitchMode = 'auto' | 'manual'
export const ASSIST = {
  enabled:true,
  passMode:'auto' as AssistLevel,
  shotMode:'auto' as AssistLevel,
  passScale:{ auto:1, semi:.58, manual:0 } as Record<AssistLevel, number>,
  passConeScale:{ auto:1, semi:.76, manual:0 } as Record<AssistLevel, number>,
  shotScale:{ auto:1, semi:.52, manual:0 } as Record<AssistLevel, number>,
  shotConeScale:{ auto:1, semi:.68, manual:0 } as Record<AssistLevel, number>,
  wallBankMargin:4.5,
  practice:{pass:.70,shot:.40,curl:.18}, match:{pass:.50,shot:.25,curl:.12},
  // Degrees, metres, fractions of pitch length.
  facingCone:45, keyCone:40, laneRadius:.9, blockedPenalty:60, distancePenalty:.15,
  radius:{pass:.45,drivenPass:.52,oneTwo:.45,through:.72,loftThrough:1,threadedThrough:.76,loft:.85,drivenCross:.85,earlyCross:.92,lowCross:.72}, lead:true, marker:true,
  throughLead:4.8, maxFlight:2.8, receiveGrace:.28,
  shotRange:23, goalAngle:65, cancelAngle:35, margin:.14,
  keeperOffset:.40, oppositeChance:{easy:.85,normal:.65,hard:.45},
}
export const TEAMWORK = {
  max: 100,
  durationSec: 15,
  passGain: 8,
  oneTwoGain: 12,
  wallPassGain: 10,
  tackleGain: 10,
  feintGain: 8,
  concedeGain: 15,
  speedMult: 1.10,
  turnMult: 1.12,
  shotPowerMult: 1.08,
  shotDevMult: .75,
  staminaRecoverMult: 1.40,
} as const
export const SHOT_AIM = { enabled:true, maxCarryPull:10.5 }
export const DRIBBLE = {
  enabled:true,
  // Speed (m/s), turn limit (deg/s), target ball distance (m), touch interval (s), forward knock (m).
  close:  { speed:4.1, turnDeg:560, reach:.52, touchSec:.20, push:.56 },
  agile:  { speed:5.9, turnDeg:460, reach:.60, touchSec:.25, push:.72 },
  normal: { speed:5.5, turnDeg:420, reach:.72, touchSec:.34, push:.88 },
  sprint: { speed:7.8, turnDeg:175, reach:1.28, touchSec:.48, push:1.52 },
  knockOn:{ pushSpeed:11.6, burstSpeed:8.9, burstTicks:34, cooldown:46 },
  jockeyFactor:.78,
}
export const KICKOFF = {
  enabled:true,
  circleRadius:3.8,
  lockSeconds:.2,
  takerOffset:.92,
  botDelay:.65,
}
export type BarKind =
  | 'instep' | 'curl' | 'chip' | 'trivela' | 'long'
  | 'pass' | 'oneTwo' | 'drivenPass'
  | 'through' | 'loftThrough' | 'threadedThrough'
  | 'loft' | 'drivenCross' | 'earlyCross' | 'lowCross'
  | 'clearance' | 'keeperThrow' | 'keeperPunt'
  | 'penalty' | 'freeKick'
export type ShotBarKind = BarKind
export type PowerZone = 'low' | 'sweet' | 'high'
export type TimedGrade = 'green' | 'yellow' | 'red'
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
  timedFinishing:false,
  position:'hud' as 'overhead' | 'hud',
  tapSeconds:.12,
  showThreshold:.04,
  curve:'linear' as PowerCurve,
  minPowerRatio:.45,
  // FCO 4-bar model: 1.0–3.2 bars (0.25–0.80) stay accurate; >3.3 bars overhit.
  sweetMin:.25,
  deviationSlopeDeg:1.8,
  maxDeviationDeg:14,
  staminaFactorMin:1.0,
  staminaFactorMax:1.45,
  staminaDrainPerSec:.07,
  staminaRecoverPerSec:.14,
  shotStaminaCost:.035,
  maxWindupHoldSeconds:1.15,
  sweetSpotKeeperPenalty:{ easy:.22, normal:.15, hard:.09 } as Record<Difficulty, number>,
  profiles:{
    // Shooting (D)
    instep:          { fillSeconds:.78, maxPower:33.5, center:.65, halfWidth:.16, baseDev:.7 },
    curl:            { fillSeconds:.75, maxPower:30.0, center:.58, halfWidth:.15, baseDev:.8 },
    chip:            { fillSeconds:.85, maxPower:23.5, center:.52, halfWidth:.15, baseDev:1.0 },
    trivela:         { fillSeconds:.76, maxPower:31.5, center:.65, halfWidth:.15, baseDev:1.0 },
    long:            { fillSeconds:.82, maxPower:36.5, center:.74, halfWidth:.14, baseDev:1.7 },
    penalty:         { fillSeconds:.80, maxPower:31.5, center:.48, halfWidth:.14, baseDev:.8 },
    freeKick:        { fillSeconds:.82, maxPower:33.0, center:.60, halfWidth:.14, baseDev:.9 },
    // Passing (S)
    pass:            { fillSeconds:.72, maxPower:24.5, center:.42, halfWidth:.25, baseDev:0 },
    oneTwo:          { fillSeconds:.72, maxPower:24.5, center:.42, halfWidth:.25, baseDev:0 },
    drivenPass:      { fillSeconds:.72, maxPower:29.0, center:.55, halfWidth:.22, baseDev:0 },
    // Through balls (W)
    through:         { fillSeconds:.78, maxPower:26.5, center:.55, halfWidth:.25, baseDev:0 },
    loftThrough:     { fillSeconds:.82, maxPower:25.5, center:.58, halfWidth:.22, baseDev:0 },
    threadedThrough: { fillSeconds:.78, maxPower:28.0, center:.60, halfWidth:.22, baseDev:0 },
    // Crosses / Long balls (A)
    loft:            { fillSeconds:.85, maxPower:28.5, center:.62, halfWidth:.24, baseDev:0 },
    drivenCross:     { fillSeconds:.80, maxPower:30.0, center:.62, halfWidth:.22, baseDev:0 },
    earlyCross:      { fillSeconds:.82, maxPower:27.5, center:.58, halfWidth:.22, baseDev:0 },
    lowCross:        { fillSeconds:.60, maxPower:25.5, center:.45, halfWidth:.25, baseDev:0 },
    // Defense & Goalkeeper
    clearance:       { fillSeconds:.60, maxPower:30.0, center:.65, halfWidth:.25, baseDev:1.4 },
    keeperThrow:     { fillSeconds:.72, maxPower:22.0, center:.50, halfWidth:.30, baseDev:0 },
    keeperPunt:      { fillSeconds:.80, maxPower:31.0, center:.68, halfWidth:.22, baseDev:0 },
  } as Record<BarKind, BarProfile>,
}
export const difficultyNames = { easy:'Dễ', normal:'Vừa', hard:'Khó' }
export type Difficulty = keyof typeof difficultyNames
// Times in seconds and distances in metres. A save is rolled once, never per frame.
export const KEEPER = {
  easy:   { delay:.30, pace:4.0, reach:1.18, save:.68, catch:.58, error:.58 },
  normal: { delay:.20, pace:5.2, reach:1.48, save:.85, catch:.70, error:.34 },
  hard:   { delay:.12, pace:6.2, reach:1.70, save:.94, catch:.81, error:.17 },
}
export const NET = { spring:112, damping:9, amplitude:.72, radius:1.2 }
export const OUTFIELD = ['Hậu vệ', 'Cánh trái', 'Cánh phải', 'Tiền đạo'] as const
export const ROLE_TAGS = ['DF', 'LW', 'RW', 'ST'] as const
export const PLAYER_COLORS = ['#30d158', '#0a84ff', '#ffd60a', '#ff3b30'] as const
export const fieldName = (slot:number) => ['Hậu vệ', 'Cánh trái', 'Cánh phải', 'Tiền đạo'][slot%4]!

// One repeatable simulation stream. Only the LAN host advances it in multiplayer.
export function draw(s:{seed:number}) {
  s.seed=(Math.imul(s.seed,1664525)+1013904223)>>>0
  return s.seed/4294967296
}
