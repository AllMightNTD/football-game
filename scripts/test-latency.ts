import { createServer } from 'node:http'
import { once } from 'node:events'
import { strict as assert } from 'node:assert'
import { WebSocket } from 'ws'
import { attachNetwork,lanUrls } from '../server/network.ts'
import { COMPACT_PROTOCOL,readPacket } from '../shared/compact.ts'
import { CAPACITY } from '../shared/protocol.ts'
import { HZ } from '../shared/physics.ts'

// Measure send-to-ACK, including the host's 20 Hz snapshot cadence. The test
// intentionally excludes rendering, screen latency and real Wi-Fi contention.
const server=createServer()
const network=attachNetwork(server)
const sockets:WebSocket[]=[]
const samples:number[]=[]
const unconfirmed:Array<Map<number,number>>=[]
let interval:ReturnType<typeof setInterval>|undefined
try {
  server.listen(0,'0.0.0.0')
  await once(server,'listening')
  const addr=server.address()
  if (!addr || typeof addr==='string') throw Error('No server port')
  const url=(lanUrls(addr.port)[0]??'http://127.0.0.1:'+addr.port).replace('http:','ws:')+'/ws'
  console.log('LAN',url)
  await new Promise<void>((resolve,reject)=>{
    const timeout=setTimeout(()=>reject(Error('No ACK from all six players')),25000)
    timeout.unref()
    const completed=new Set<number>()
    let starting=false,seq=0
    function open(index:number,code?:string) {
      const client=new WebSocket(url,COMPACT_PROTOCOL)
      const send=(msg:object)=>client.send(JSON.stringify(msg))
      sockets.push(client)
      let slot=-1,id='',loaded=false
      const pending=new Map<number,number>()
      unconfirmed.push(pending)
      client.on('error',reject)
      client.on('message',raw=>{
        const m=readPacket(raw.toString())
        if (m.type==='error') {reject(Error(m.reason));return}
        if (m.type==='welcome') send(code?{type:'join',code,name:'Máy '+index}:{type:'create',name:'Máy chủ'})
        if (m.type==='joined') {id=m.id;send({type:'ready',value:true})}
        if (m.type==='room') {
          slot=m.room.players.find(p=>p.id===id)!.slot
          if (m.room.match) {
            if (!loaded) {loaded=true;send({type:'loaded',match:m.room.match.id})}
          } else if (!index&&!starting&&m.room.players.every(p=>p.ready)) {
            if (sockets.length<CAPACITY) open(sockets.length,m.room.code)
            else {starting=true;send({type:'start'})}
          }
        }
        if (m.type!=='snapshot'||m.clock.phase!=='first') return
        if (!interval && !index) {
          let next=performance.now()
          interval=setInterval(()=>{
            const now=performance.now()
            if (now<next || seq>=600) return
            next+=1000/HZ
            seq++
            sockets.forEach((ws,i)=>{
              // Move the wings and defenders away from the centre to avoid a goal reset.
              const move=i>1 && seq%120<40
              const frame={type:'input',seq,match:m.match,tick:seq,dx:0,dz:move?(i%2?-1:1):0,
                shoot:false,charging:false,pass:false,sprint:move}
              unconfirmed[i]!.set(seq,now)
              ws.send(JSON.stringify(frame))
            })
          },2)
        }
        const ack=m.ack[slot]!,at=performance.now()
        for(const [n,start] of pending) {
          if (n>ack) break
          samples.push(at-start)
          pending.delete(n)
        }
        if (ack===600) completed.add(index)
        if (completed.size===CAPACITY) {clearTimeout(timeout);resolve()}
      })
    }
    open(0)
  })
  assert.equal(samples.length,CAPACITY*600)
  samples.sort((a,b)=>a-b)
  const percentile=(q:number)=>Number(samples[Math.ceil(q*samples.length)-1]!.toFixed(1))
  console.log({samples:samples.length,medianMs:percentile(.5),p95Ms:percentile(.95),p99Ms:percentile(.99),
    skipped:network.stats().skipped})
} finally {
  clearInterval(interval)
  for(const client of sockets) client.terminate()
  network.close()
  server.close()
}
