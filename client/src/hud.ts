let context: AudioContext | undefined

export function clickSound() {
  try {
    context ??= new AudioContext()
    void context.resume().catch(() => {})
    const source = context.createOscillator()
    const gain = context.createGain()
    const now = context.currentTime
    source.frequency.setValueAtTime(580, now)
    source.frequency.exponentialRampToValueAtTime(220, now + 0.06)
    gain.gain.setValueAtTime(0.04, now)
    gain.gain.exponentialRampToValueAtTime(0.0001, now + 0.075)
    source.connect(gain).connect(context.destination)
    source.start(now)
    source.stop(now + 0.08)
  } catch { /* Audio is optional. */ }
}

export function enableEffects() {
  try {
    context ??= new AudioContext()
    if (context.state === 'suspended') void context.resume().catch(() => {})
  } catch { /* Audio is optional. */ }
}

export function kickSound(power: number, kind: string) {
  if (!context || context.state !== 'running') return
  const at = context.currentTime, osc = context.createOscillator(), gain = context.createGain()
  const heavy = kind === 'driven' || kind === 'shot', soft = kind === 'chip' || kind === 'tap'
  osc.type = heavy ? 'triangle' : 'sine'
  const start = heavy ? 160 : soft ? 310 : 220
  const end = heavy ? 42 : soft ? 115 : 68
  const dur = heavy ? .14 : soft ? .075 : .11
  osc.frequency.setValueAtTime(start, at)
  osc.frequency.exponentialRampToValueAtTime(end, at + dur)
  const vol = Math.min(.14, (heavy ? .11 : soft ? .045 : .075) * Math.max(.5, power / 28))
  gain.gain.setValueAtTime(vol, at)
  gain.gain.exponentialRampToValueAtTime(.0001, at + dur)
  osc.connect(gain).connect(context.destination)
  osc.start(at); osc.stop(at + dur + .01)
}

export function wallSound() {
  if (!context || context.state !== 'running') return
  const at = context.currentTime, osc = context.createOscillator(), gain = context.createGain()
  osc.type = 'sine'
  osc.frequency.setValueAtTime(125, at)
  osc.frequency.exponentialRampToValueAtTime(48, at + .09)
  gain.gain.setValueAtTime(.085, at)
  gain.gain.exponentialRampToValueAtTime(.0001, at + .1)
  osc.connect(gain).connect(context.destination)
  osc.start(at); osc.stop(at + .11)
}

export function whistleSound(long = false) {
  if (!context || context.state !== 'running') return
  const at = context.currentTime, dur = long ? .38 : .18
  for (const freq of [2760, 2910]) {
    const osc = context.createOscillator(), gain = context.createGain()
    osc.type = 'sine'
    osc.frequency.setValueAtTime(freq, at)
    gain.gain.setValueAtTime(0, at)
    gain.gain.linearRampToValueAtTime(.028, at + .015)
    gain.gain.setValueAtTime(.026, at + dur - .03)
    gain.gain.exponentialRampToValueAtTime(.0001, at + dur)
    osc.connect(gain).connect(context.destination)
    osc.start(at); osc.stop(at + dur + .01)
  }
}
