import { chromium } from '@playwright/test'
import { preview } from 'vite'
import { spawn } from 'node:child_process'
import { once } from 'node:events'
import { createInterface } from 'node:readline'
import { readFile } from 'node:fs/promises'
import { freemem } from 'node:os'

// Probe the actual Cloudflare build in a fresh, local, single-tab Chromium session.
const seconds=Number(process.argv[2]??60)
const width=Number(process.argv[3]??1280)
const channel=process.argv[4]==='chrome'?'chrome':undefined
if(!Number.isSafeInteger(seconds)||seconds<5||!Number.isSafeInteger(width)||width<320)
  throw Error('Usage: npm run bench:training -- <seconds >= 5> <width >= 320> [chrome]')
const hash=(await readFile('dist/cloudflare/_headers','utf8')).match(/X-Field-Hash: (\w+)/)?.[1]
const server=await preview({configFile:'client/vite.config.ts',mode:'cloudflare',
  preview:{host:'127.0.0.1',port:4271,headers:{'X-Field-Hash':hash??''}}})
const browser=await chromium.launch({channel,args:['--enable-precise-memory-info']})
  .catch(async error=>{await server.close();throw error})
console.log(channel??'chromium',browser.version(),width+'px')
const mib=(n:number)=>Math.round(n/104857.6)/10
let monitor:ReturnType<typeof spawn>|undefined
let peak=0
const errors:string[]=[]
try {
  const page=await browser.newPage({viewport:{width,height:Math.round(width*9/16)}})
  const cdp=await page.context().newCDPSession(page)
  const root=await browser.newBrowserCDPSession()
  page.on('pageerror',e=>errors.push(e.message))
  page.on('console',e=>{if(e.type()==='error') errors.push(e.text())})
  page.on('request',req=>{
    if(/(ha-noi\.png|turf-.*\.webp)/.test(req.url())) console.log('image',req.url())
  })
  page.on('crash',()=>errors.push('Tab crashed'))
  const procs=await root.send('SystemInfo.getProcessInfo')
  console.log('GPU', (await root.send('SystemInfo.getInfo')).gpu.devices[0]?.deviceString)
  if(process.platform==='win32') {
    // Track only the isolated browser. Renderer/GPU private bytes include native memory.
    const ids=procs.processInfo.filter(p=>p.type==='browser'||p.type==='GPU'||p.type==='renderer')
    const list=ids.map(p=>Number(p.id)).join(',')
    console.log('Private MiB (PID order)',ids.map(p=>[p.id,p.type]))
    monitor=spawn('powershell.exe',['-NoProfile','-NonInteractive','-Command',
      '$ids=@('+list+'); $clock=[Diagnostics.Stopwatch]::StartNew(); while ($clock.Elapsed.TotalSeconds -lt '+(seconds+60)+') { $row=foreach ($n in $ids) { $p=Get-Process -Id $n -ErrorAction SilentlyContinue; [Math]::Round($p.PrivateMemorySize64/1MB) }; Write-Output ("$($clock.ElapsedMilliseconds) $row"); Start-Sleep -Milliseconds 250 }'
    ],{windowsHide:true,stdio:['ignore','pipe','ignore']})
    let last=0
    const sample=createInterface({input:monitor.stdout!})
    sample.on('line',row=>{
      const [ms,...sizes]=row.split(' ').map(Number)
      const sum=sizes.reduce((n,v)=>n+v,0)
      if(sum>peak+8 || ms!>last+5000) {
        console.log('private',row,'total',sum)
        last=ms!
      }
      peak=Math.max(sum,peak)
      const free=mib(freemem())
      if((sum>1500 || free<240) && browser.isConnected()) {
        console.error('Memory guard stopped the test. Private MiB',sum,'free system MiB',free)
        monitor?.kill()
        void browser.close()
      }
    })
    await once(sample,'line',{signal:AbortSignal.timeout(10000)})
  }
  await page.addInitScript(()=>{
    const stats={firstFrameMs:0,frames:[] as number[],long:[] as number[],resizes:0,resources:{} as Record<string,number>}
    Object.assign(window,{bench:stats})
    new PerformanceObserver(list=>{
      for(const e of list.getEntries()) stats.long.push(Math.round(e.duration))
    }).observe({type:'longtask',buffered:true})
    for(const type of ['Buffer','Texture','Renderbuffer','Framebuffer','Program','VertexArray']) {
      const proto=WebGL2RenderingContext.prototype
      for(const op of ['create','delete']) {
        const name=op+type,fn=Reflect.get(proto,name)
        if(fn) Reflect.set(proto,name,function(this:WebGL2RenderingContext,...args:unknown[]) {
          stats.resources[type]=(stats.resources[type]??0)+(op==='create'?1:-1)
          return Reflect.apply(fn,this,args)
        })
      }
    }
    const prop=Object.getOwnPropertyDescriptor(HTMLCanvasElement.prototype,'width')!
    Object.defineProperty(HTMLCanvasElement.prototype,'width',{...prop,set(this:HTMLCanvasElement,value:number) {
      if(this.id==='world'||this.id==='markers') stats.resizes++
      prop.set!.call(this,value)
    }})
    // Count submitted pitch frames, including when the GPU skips an rAF.
    let previous=0
    const clear=CanvasRenderingContext2D.prototype.clearRect
    CanvasRenderingContext2D.prototype.clearRect=function(...args) {
      if (this.canvas.id==='markers' && document.querySelector('#game:not([hidden])')) {
        const now=performance.now()
        if(!stats.firstFrameMs) stats.firstFrameMs=Math.round(now)
        if(previous) stats.frames.push(now-previous)
        previous=now
      }
      clear.apply(this,args)
    }
  })
  const started=performance.now()
  await page.goto(new URL('/training',server.resolvedUrls!.local[0]!).href)
  await page.locator('#game').waitFor({state:'visible',timeout:45000})
  console.log('readyMs',Math.round(performance.now()-started))
  await page.keyboard.press('s')
  const active=performance.now()
  for(let i=0;i<=seconds;i+=5) {
    await page.waitForTimeout(Math.max(0,i*1000+active-performance.now()))
    const mem=await cdp.send('Runtime.getHeapUsage')
    const state=await page.evaluate(()=>{
      const stats=Reflect.get(window,'bench')
      const f:number[]=stats.frames.splice(0)
      const canvas=document.querySelector<HTMLCanvasElement>('#world')!
      const duration=f.reduce((x,y)=>x+y,0)
      f.sort((a,b)=>a-b)
      return {time:document.querySelector('time')?.textContent,firstFrameMs:stats.firstFrameMs,
        kickoff:document.querySelector('#call')?.textContent?.startsWith('Giao bóng · Đỏ'),
        buffer:[canvas.width,canvas.height],
        fps:duration?Math.round(10000*f.length/duration)/10:0,p95:Math.round(f[Math.floor(.95*f.length)]??0),
        long:Math.max(0,...stats.long.splice(0)),resizes:stats.resizes,gl:stats.resources}
    })
    console.log(JSON.stringify({sec:i,heap:mib(mem.usedSize),backing:mib(mem.backingStorageSize),...state}))
    if(state.kickoff && i<seconds) await page.keyboard.press('s')
  }
  if(monitor) console.log('peak private MiB',peak)
  await cdp.send('HeapProfiler.collectGarbage')
  const mem=await cdp.send('Runtime.getHeapUsage')
  console.log('retained heap MiB',mib(mem.usedSize),'backing MiB',mib(mem.backingStorageSize))
  console.log('end processes',(await root.send('SystemInfo.getProcessInfo')).processInfo.map(p=>[p.id,p.type]))
  if(errors.length) throw Error(errors.join(', '))
} finally {
  monitor?.kill()
  await browser.close()
  await server.close()
}
