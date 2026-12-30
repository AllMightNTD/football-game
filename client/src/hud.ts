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
