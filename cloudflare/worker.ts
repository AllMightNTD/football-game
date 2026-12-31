import { DurableObject } from 'cloudflare:workers'
import { Rooms, type Peer } from '../server/rooms.ts'
import { HZ } from '../shared/physics.ts'
import { ROOM_CODE, clientMessage, type Snapshot } from '../shared/protocol.ts'
import { COMPACT_PROTOCOL, compactSnapshot } from '../shared/compact.ts'

interface Env {
  ASSETS: Fetcher
  PITCHES: DurableObjectNamespace<FootballRoom>
}

export default {
  async fetch(request:Request,env:Env) {
    const url=new URL(request.url)
    if (url.pathname==='/ws') {
      if (request.method!=='GET' || request.headers.get('Upgrade')?.toLowerCase()!=='websocket')
        return new Response('WebSocket required',{status:426})
      if (request.headers.get('Origin')!==url.origin) return new Response('Forbidden',{status:403})
      const code=url.searchParams.get('room')
      if (!code || !ROOM_CODE.test(code)) return new Response('Invalid room',{status:400})
      const id=env.PITCHES.idFromName('3v3:'+code)
      return env.PITCHES.get(id).fetch(request)
    }
    if (request.method!=='GET' && request.method!=='HEAD') return new Response(null,{status:405})
    if (url.pathname==='/training' || url.pathname==='/characters') {
      return env.ASSETS.fetch(new Request(new URL('/',url),request))
    }
    // No administrative API, filesystem access or SPA fallback on the public origin.
    return new Response('Not found',{status:404})
  },
} satisfies ExportedHandler<Env>

const step=1000/HZ
const encoder=new TextEncoder()

export class FootballRoom extends DurableObject<Env> {
  private rooms?:Rooms
  private peers=new Map<WebSocket,Peer>()
  private next=0
  private timer?:ReturnType<typeof setTimeout>
  private snapshots=new WeakMap<Snapshot,string>()

  // Use the server clock, never the arrival rate of input packets.
  private schedule() {
    if (this.timer!==undefined || !this.rooms?.counts().matches || !this.peers.size) return
    this.next=Date.now()+step
    const pump=()=>{
      this.timer=undefined
      if (!this.rooms?.counts().matches || !this.peers.size) return
      const now=Date.now()
      this.next=Math.max(this.next,now-1000)
      for(let i=0;i<12 && this.next<=now;i++) {
        this.rooms.tick()
        this.next+=step
      }
      this.timer=setTimeout(pump,Math.max(1,this.next-now))
    }
    this.timer=setTimeout(pump,step)
  }

  override async fetch(request:Request) {
    const url=new URL(request.url)
    const code=url.searchParams.get('room')!
    const rooms=this.rooms??=new Rooms(code)
    if (this.peers.size>=12) return new Response('Room busy',{status:429})
    const pair=new WebSocketPair()
    const [client,socket]=[pair[0],pair[1]]
    const short=request.headers.get('Sec-WebSocket-Protocol')?.split(',').some(v=>v.trim()===COMPACT_PROTOCOL)
    const headers=new Headers()
    if (short) headers.set('Sec-WebSocket-Protocol',COMPACT_PROTOCOL)
    socket.accept()
    let active=false
    let updated=Date.now(), allowance=120
    const peer:Peer={
      send:message=>{
        if (socket.readyState!==WebSocket.OPEN) return
        if (message.type==='joined') active=true
        if (message.type==='left') active=false
        if (message.type==='snapshot' && short) {
          let data=this.snapshots.get(message)
          if (!data) {
            data=compactSnapshot(message)
            this.snapshots.set(message,data)
          }
          socket.send(data)
        } else socket.send(JSON.stringify(message))
      },
      close:()=>finish(1000),
    }
    this.peers.set(socket,peer)
    const finish=(status:number)=>{
      if (!this.peers.delete(socket)) return
      clearInterval(alive)
      rooms.disconnect(peer)
      if (socket.readyState===WebSocket.OPEN || socket.readyState===WebSocket.CLOSING) socket.close(status)
    }
    // Browsers send an application ping every three seconds, even in the waiting room.
    const alive=setInterval(()=>{
      if (Date.now()-updated>15000 || !active) finish(1000)
    },15000)
    socket.addEventListener('close',()=>finish(1000))
    socket.addEventListener('error',()=>finish(1011))
    socket.addEventListener('message',({data})=>{
      if (!this.peers.has(socket)) return
      const now=Date.now()
      allowance=Math.min(120,allowance+(now-updated)*.1)
      updated=now
      if (allowance<1) return
      allowance--
      if (typeof data!=='string' || data.length>2048 || encoder.encode(data).length>2048) return finish(1009)
      let raw:unknown
      try { raw=JSON.parse(data) } catch { /* Reject malformed messages below. */ }
      const msg=clientMessage.safeParse(raw)
      if (!msg.success) return peer.send({type:'error',reason:'invalid'})
      rooms.receive(peer,msg.data)
      if (msg.data.type==='start' || msg.data.type==='resume') this.schedule()
    })
    peer.send({type:'welcome',urls:[url.origin],local:false})
    return new Response(null,{status:101,webSocket:client,headers})
  }
}
