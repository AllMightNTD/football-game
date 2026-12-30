export const POWER = { multiplier:1.3, degrees:4, windup:.45, cooldown:12, stamina:0 }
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
