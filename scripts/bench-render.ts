import { once } from 'node:events'
import { chromium } from '@playwright/test'
import { createApp } from '../server/http.ts'

// Run after npm run build to measure the production bundle in an isolated browser.
const {server,wss}=await createApp({dev:false,skipBlender:true})
server.listen(0,'127.0.0.1')
await once(server,'listening')
try {
  const addr=server.address()
  if (!addr || typeof addr==='string') throw Error('No port')
  const browser=await chromium.launch({headless:true})
  try {
    const page=await browser.newPage({viewport:{width:1280,height:720}})
    const errors:string[]=[]
    page.on('pageerror',error=>errors.push(error.message))
    page.on('console',m=>{ if (m.type()==='error') errors.push(m.text()) })
    const start=performance.now()
    await page.goto('http://127.0.0.1:'+addr.port+'/training')
    await page.waitForSelector('#game:not([hidden])',{timeout:45000})
    const readyMs=Math.round(performance.now()-start)
    await page.keyboard.down('ArrowRight')
    await page.keyboard.press('r')
    const stats=await page.evaluate(async()=>{
      const canvas=document.querySelector<HTMLCanvasElement>('#world')!
      const start=performance.now()
      let t=start
      const frames:number[]=[]
      do {
        const now=await new Promise<number>(resolve=>requestAnimationFrame(resolve))
        if (now>t) frames.push(now-t)
        t=now
      } while(t-start<8000)
      frames.sort((a,b)=>a-b)
      return {
        frames:frames.length,fps:+(frames.length*1000/(t-start)).toFixed(2),
        medianMs:+frames[Math.floor(frames.length*.5)]!.toFixed(1),
        p95Ms:+frames[Math.floor(frames.length*.95)]!.toFixed(1),buffer:[canvas.width,canvas.height],
      }
    })
    if (errors.length) throw Error(errors.join('\n'))
    console.log({readyMs,...stats})
  } finally {await browser.close()}
} finally {
  wss.close()
  server.close()
}
