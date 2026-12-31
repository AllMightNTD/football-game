import assert from 'node:assert/strict'
import { randomInt, createHash } from 'node:crypto'
import { setTimeout as wait } from 'node:timers/promises'
import { WebSocket } from 'ws'
import { COMPACT_PROTOCOL,readPacket } from '../shared/compact.ts'
import { CAPACITY,type ClientMessage,type ServerMessage,type Snapshot } from '../shared/protocol.ts'
import type { CharacterCatalog } from '../shared/character.ts'

const origin=new URL(process.argv[2]??'http://127.0.0.1:8787').origin
async function http(path:string,status=200) {
  const res=await fetch(origin+path,{signal:AbortSignal.timeout(20000)})
  assert.equal(res.status,status,path+' returned '+res.status)
  return res
}
for (const path of ['/','/training','/characters']) assert.match(await (await http(path)).text(),/id="app"/)
for (const path of ['/admin','/api/lan','/api/blender']) await http(path,404)
const catalog=await http('/models/catalog.json')
const {models}=await catalog.json() as CharacterCatalog
for (const {role,sha256} of [...models,{role:'hanoi',sha256:catalog.headers.get('X-Field-Hash')}]) {
  const res=await http('/models/'+role+'.glb?v='+sha256)
  assert.equal(createHash('sha256').update(new Uint8Array(await res.arrayBuffer())).digest('hex'),sha256)
}
assert.match((await http('/draco/draco_decoder.wasm')).headers.get('Content-Type')??'',/wasm/)
console.log('Web routes, restricted admin, stadium, character hashes and Draco OK')

const code=String(randomInt(10000)).padStart(4,'0')
const sockets:WebSocket[]=[]
async function connect() {
  const ws=new WebSocket(origin.replace(/^http/,'ws')+'/ws?room='+code,COMPACT_PROTOCOL,{origin,handshakeTimeout:15000})
  sockets.push(ws)
  const events:ServerMessage[]=[]
  const frames=new Map<number,Snapshot>()
  let error:Error|undefined
  ws.on('error',e=>{error=e})
  ws.on('message',raw=>{
    const msg=readPacket(String(raw))
    if (msg.type==='snapshot') frames.set(msg.tick,msg)
    else events.push(msg)
  })
  async function until<T>(label:string,fn:()=>T|undefined) {
    const end=Date.now()+15000
    while (Date.now()<end) {
      if (error) throw error
      const fail=events.find(m=>m.type==='error')
      if (fail?.type==='error') throw Error(label+' · '+fail.reason)
      const v=fn()
      if (v) return v
      await wait(30)
    }
    throw Error('Timeout · '+label+' · '+ws.readyState)
  }
  const event=<T extends ServerMessage['type']>(type:T)=>until(type,()=>events.find(m=>m.type===type) as Extract<ServerMessage,{type:T}>|undefined)
  const welcome=await event('welcome')
  assert.equal(ws.protocol,COMPACT_PROTOCOL)
  assert.equal(welcome.local,false)
  assert.equal(welcome.urls[0],origin)
  const send=(m:ClientMessage)=>ws.send(JSON.stringify(m))
  const timer=setInterval(()=>{if(ws.readyState===WebSocket.OPEN) send({type:'ping',at:Date.now()})},3000)
  ws.on('close',()=>clearInterval(timer))
  const room=()=>events.findLast(m=>m.type==='room')?.room
  return {ws,send,event,until,room,frames}
}
try {
  const host=await connect()
  host.send({type:'create',name:'Phủi 1'})
  await host.event('joined')
  assert.equal((await host.event('room')).room.code,code)
  const guests=await Promise.all(Array.from({length:CAPACITY-1},async(_,i)=>{
    const peer=await connect()
    peer.send({type:'join',code,name:'Phủi '+(i+2)})
    await peer.event('joined')
    return peer
  }))
  const peers=[host,...guests]
  for (const p of peers) p.send({type:'ready',value:true})
  await host.until('ready',()=>host.room()?.players.filter(p=>p.ready).length===CAPACITY)
  host.send({type:'start'})
  const match=await host.until('start',()=>host.room()?.match?.id)
  for (const p of peers) p.send({type:'loaded',match})
  await host.until('first half',()=>[...host.frames.values()].find(f=>f.clock.phase==='first'))
  const tick=[...host.frames.keys()].at(-1)!
  const moved=await host.event('joined')
  const seat=host.room()!.players.find(p=>p.id===moved.id)!.slot
  host.send({type:'input',seq:1,tick:tick+1,match,dx:0,dz:-1,charging:false,sprint:false,pass:false,shoot:false})
  await host.until('input acknowledgement',()=>[...host.frames.values()].some(f=>f.ack[seat]===1))
  await Promise.all(peers.map(p=>p.until('synchronized match',()=>p.frames.get(tick))))
  for (const p of peers) assert.deepEqual(p.frames.get(tick),host.frames.get(tick))
  const guest=guests[0]!
  const old=await guest.event('joined')
  guest.ws.terminate()
  const resumed=await connect()
  resumed.send({type:'resume',token:old.token})
  assert.equal((await resumed.event('joined')).id,old.id)
  assert.equal((await resumed.event('room')).room.match?.id,match)
  await resumed.until('resumed match',()=>resumed.frames.size>1)
  host.send({type:'stop',match})
  await host.until('stop',()=>host.room()?.match===undefined)
  console.log('Six real sockets, synchronized snapshots, input, reconnect and stop OK')
} finally {
  for (const ws of sockets) {
    if (ws.readyState===WebSocket.OPEN) {
      ws.send(JSON.stringify({type:'leave'}))
      ws.close()
    } else ws.terminate()
  }
}
