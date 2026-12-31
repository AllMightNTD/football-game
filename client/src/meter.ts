import type { LanSession } from './sync.ts'

// Update text and the frame-time trace four times a second, not at the render rate.
export function meter(root:HTMLElement,lan?:LanSession) {
  const display=root.querySelector<HTMLElement>('#performance')!
  const info=display.querySelector('span')!,value=display.querySelector('strong')!
  const chart=display.querySelector('canvas')!
  const ctx=chart.getContext('2d')!
  const samples:number[]=[]
  let elapsed=0,frames=0
  const ms=(n?:number)=>n===undefined?'—':Math.round(n)+' ms'
  const canvas=root.querySelector<HTMLCanvasElement>('#world')!
  return (delta:number,percent:number,calls:number,memory:{geometries:number;textures:number})=>{
    if (display.hidden || !delta || document.hidden) {elapsed=frames=0;return}
    elapsed+=delta
    frames++
    if (elapsed<.25) return
    const fps=Math.round(frames/elapsed)
    samples.push(1000*elapsed/frames)
    if (samples.length>45) samples.shift()
    elapsed=frames=0
    value.textContent=fps+' FPS'
    value.style.color=fps>=50?'#76efbc':fps>=30?'#ffdb76':'#ff9b86'
    // Chromium exposes an estimate of the JS heap, excluding native/GPU memory.
    const heap=(performance as Performance & {memory?:{usedJSHeapSize:number}}).memory?.usedJSHeapSize
    info.textContent='3D '+percent+'% · '+calls+' lượt vẽ'+
      '\n'+canvas.width+'×'+canvas.height+' · '+memory.geometries+' khối · '+memory.textures+' texture'+
      (heap?'\nBộ nhớ JS ≈ '+Math.round(heap/1048576)+' MiB':'')+
      (lan?'\nDao động '+ms(lan.timing.jitter)+'\nĐệm '+ms(lan.timing.delay)+' · Xác nhận '+ms(lan.ackMs):'')
    ctx.clearRect(0,0,180,36)
    ctx.fillStyle='#ffffff48'
    ctx.fillRect(0,26,180,1)
    samples.forEach((v,i)=>{
      ctx.fillStyle=v<21?'#60e7be':v<35?'#ffd55b':'#ff8662'
      ctx.fillRect((45-samples.length+i)*4,36,3,-Math.min(36,Math.max(2,v*.6)))
    })
  }
}
