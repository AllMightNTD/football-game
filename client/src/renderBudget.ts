import type { Quality } from './preferences.ts'

// Limit each pixel surface independently. A 4K display must not imply 4K targets.
export const budget = {
  auto: {pixels:1_500_000,overlay:2_100_000,start:.8,max:1},
  fast: {pixels:1_250_000,overlay:1_500_000,start:.58,max:.67},
  high: {pixels:3_600_000,overlay:3_600_000,start:1,max:1},
}
export function pixelScales(width:number,height:number,dpr:number,compact:boolean,preset:Quality,quality:number) {
  const limits=budget[preset]
  const density=Math.min(dpr,compact?1.25:1.65)
  const area=width*height
  return {
    scene:Math.min(density,Math.sqrt(limits.pixels/area))*quality,
    hud:Math.min(density,Math.sqrt(limits.overlay/area)),
  }
}

// One fence per submitted frame, with at most two frames outstanding. Query
// without blocking. Input and the fixed physics clock keep running while busy.
export function renderQueue(gl:WebGL2RenderingContext) {
  const waiting:WebGLSync[]=[]
  let due=0
  const interval=1000/60
  function ready(now:number) {
    if (now+.5<due || gl.isContextLost()) return false
    while(waiting.length) {
      const first=waiting[0]!
      if(gl.clientWaitSync(first,0,0)===gl.TIMEOUT_EXPIRED) break
      gl.deleteSync(first)
      waiting.shift()
    }
    if(waiting.length>=2) return false
    // Retain fractional frame time on high-refresh displays, never queue catch-up draws.
    due=now-due>=interval?now+interval:due+interval
    return true
  }
  function submitted() {
    if(waiting.length>=2) return
    const fence=gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE,0)
    if(fence) waiting.push(fence)
  }
  function dispose() {
    for(const fence of waiting) gl.deleteSync(fence)
    waiting.length=0
  }
  return {ready,submitted,dispose}
}
