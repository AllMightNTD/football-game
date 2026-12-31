import type { LinkState } from './socket.ts'

export function drawSignal(canvas: HTMLCanvasElement, state: LinkState, ping?: number) {
  const ctx = canvas.getContext('2d')
  if (!ctx) return
  ctx.clearRect(0, 0, canvas.width, canvas.height)
  const bars = state === 'connected' ? (ping ?? 0) < 100 ? 4 : 3 : 1
  for (let i = 0; i < 4; i++) {
    ctx.fillStyle = i >= bars ? '#ffffff55' : bars === 4 ? '#64edaa' : bars === 3 ? '#ffc53a' : '#ff866e'
    ctx.beginPath()
    ctx.roundRect(2 + i * 10, 30 - i * 8, 7, 8 + i * 8, 2)
    ctx.fill()
  }
}

let context: AudioContext | undefined
export function clickSound() {
  try {
    context ??= new AudioContext()
    void context.resume().catch(() => {})
    const source = context.createOscillator()
    const gain = context.createGain()
    const now = context.currentTime
    source.frequency.setValueAtTime(650, now)
    source.frequency.exponentialRampToValueAtTime(225, now + 0.07)
    gain.gain.setValueAtTime(0.055, now)
    gain.gain.exponentialRampToValueAtTime(0.0001, now + 0.095)
    source.connect(gain).connect(context.destination)
    source.start(now)
    source.stop(now + 0.1)
  } catch { /* Controls remain usable when audio is blocked. */ }
}

// Resume under the input gesture. The one-shot itself follows server acknowledgement.
export function enableEffects() {
  try {
    context ??= new AudioContext()
    if (context.state==='suspended') void context.resume().catch(()=>{})
  } catch { /* Unsupported audio must not block controls. */ }
}

export function skillSound(name:'power'|'speedBurst'|'dribbleMagnet'|'diveTackle') {
  if (!context || context.state!=='running') return
  const [start,end,time]=({
    power:[190,37,.28],speedBurst:[140,960,.17],dribbleMagnet:[680,310,.21],diveTackle:[94,28,.22],
  } as const)[name]
  const at=context.currentTime,volume=context.createGain(),sweep=context.createOscillator()
  sweep.type=name==='diveTackle'?'sawtooth':'triangle'
  sweep.frequency.setValueAtTime(start,at)
  sweep.frequency.exponentialRampToValueAtTime(end,at+time)
  volume.gain.setValueAtTime(0,at)
  volume.gain.linearRampToValueAtTime(name==='power'?.15:.065,at+.009)
  volume.gain.exponentialRampToValueAtTime(.0001,at+time)
  sweep.connect(volume).connect(context.destination)
  sweep.start(at);sweep.stop(at+time)
}

export function barTickSound(g:number,sweet:boolean) {
  if (!context || context.state!=='running') return
  const at=context.currentTime, osc=context.createOscillator(), gain=context.createGain()
  osc.type=sweet?'triangle':'sine'
  osc.frequency.setValueAtTime(sweet ? 880 : 380+g*320, at)
  gain.gain.setValueAtTime(sweet ? .05 : .025, at)
  gain.gain.exponentialRampToValueAtTime(.0001, at+.04)
  osc.connect(gain).connect(context.destination)
  osc.start(at); osc.stop(at+.045)
}

export function barSweetSound() {
  if (!context || context.state!=='running') return
  const at=context.currentTime, osc=context.createOscillator(), gain=context.createGain()
  osc.type='triangle'
  osc.frequency.setValueAtTime(740, at)
  osc.frequency.exponentialRampToValueAtTime(1180, at+.09)
  gain.gain.setValueAtTime(.085, at)
  gain.gain.exponentialRampToValueAtTime(.0001, at+.14)
  osc.connect(gain).connect(context.destination)
  osc.start(at); osc.stop(at+.15)
}

export function kickSound(power:number,kind:string) {
  if (!context || context.state!=='running') return
  const at=context.currentTime, osc=context.createOscillator(), gain=context.createGain()
  const heavy=kind==='power'||kind==='driven', soft=kind==='chip'||kind==='tap'
  osc.type=heavy?'triangle':'sine'
  const start=heavy?155:soft?340:kind==='curl'||kind==='trivela'?260:210
  const end=heavy?34:soft?110:64
  const dur=heavy?.17:soft?.08:.12
  osc.frequency.setValueAtTime(start, at)
  osc.frequency.exponentialRampToValueAtTime(end, at+dur)
  const vol=Math.min(.16, (heavy?.13:soft?.05:.08) * Math.max(.5, power/28))
  gain.gain.setValueAtTime(vol, at)
  gain.gain.exponentialRampToValueAtTime(.0001, at+dur)
  osc.connect(gain).connect(context.destination)
  osc.start(at); osc.stop(at+dur+.01)
}
