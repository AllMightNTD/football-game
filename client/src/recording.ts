import { compactSnapshot, readPacket } from '../../shared/compact.ts'
import { HZ, clamp } from '../../shared/physics.ts'
import type { Snapshot } from '../../shared/protocol.ts'
import { HALF, matchClock } from '../../shared/rules.ts'
import type { Practice } from '../../shared/training.ts'
import { interpolate } from './interpolate.ts'

export const KEEP_MATCHES=50, KEEP_REPLAYS=5
export interface MatchInfo {
  id:string
  created:number
  room?:string
  slot:number
  names:string[]
  score:Practice['score']
  firstHalf?:Practice['score']
  elapsed:number
  stopped:boolean
  excerpt:boolean
  gaps:number
  goals:{at:number; team:number}[]
}
export interface Recording {version:1; compressed:boolean; data:Blob}
interface Entry {
  at:number
  packet:string
  cut:boolean
  gap:boolean
  goal?:number
}

// Serialize at capture time. Practice mutates the same player objects every tick.
export class Recorder {
  private entries:Entry[]=[]
  private previous=-1
  private phase=''
  private score:Practice['score']=[0,0]
  private firstHalf?:Practice['score']
  private elapsed=0
  private trainingTick=0
  private reset=false
  private practiceClock=matchClock()

  discontinuity() { this.reset=true }
  practice(state:Practice) {
    if (!state.started && !state.pause) return
    if (++this.trainingTick%3===1 || state.score.some((n,i)=>n!==this.score[i])) {
      this.capture({type:'snapshot',match:'',tick:this.trainingTick,ack:[],clock:this.practiceClock,state},true)
    }
  }
  lan(frame:Snapshot) {
    if (this.phase==='result' || frame.clock.phase==='countdown' || frame.tick<=this.previous) return
    this.capture(frame,false)
  }
  private capture(frame:Snapshot,training:boolean) {
    const {clock,tick,state}=frame
    const phase=clock.phase
    if (phase==='interval' || phase==='second' || phase==='result') this.firstHalf=[...clock.firstHalf]
    this.elapsed=training ? state.ticks : phase==='result' ? HALF*2 : phase==='interval' ? HALF :
      (phase==='second'?2:1)*HALF-clock.remaining
    // Keep a single half-time frame. The waiting time isn't part of playback.
    if (phase==='interval' && this.phase===phase) return
    const last=this.entries.at(-1)
    const breakTime=phase==='second' && this.phase==='interval'
    const gap=!!last && tick-this.previous>HZ/2 && !breakTime
    const cut=this.reset || phase!==this.phase || gap
    const at=last ? last.at+(gap || breakTime ? 3 : tick-this.previous) : 0
    const goal=state.score.findIndex((n,i)=>n>this.score[i]!)
    this.entries.push({at,cut,gap,goal:goal<0 || !last || gap ? undefined : goal,
      packet:compactSnapshot({...frame,match:'',ack:[]})})
    this.previous=tick
    this.score=[...state.score]
    this.phase=phase
    this.reset=false
    while (training && at-this.entries[0]!.at>2*HALF) this.entries.shift()
  }
  get ready() {return this.entries.length>1}
  finish(input:Pick<MatchInfo,'id'|'slot'|'room'|'names'>) {
    if (!this.entries.length) return
    const start=this.entries[0]!.at
    const times=this.entries.map(e=>e.at-start)
    const cuts=this.entries.flatMap((e,i)=>e.cut?[i]:[])
    const info:MatchInfo={...input, created:Date.now(),score:this.score,elapsed:this.elapsed,
      firstHalf:this.firstHalf,stopped:!!input.room && this.phase!=='result',excerpt:start>0,
      gaps:this.entries.filter(e=>e.gap).length,
      goals:this.entries.flatMap(e=>e.goal===undefined?[]:[{at:e.at-start,team:e.goal}])}
    const header=JSON.stringify({times,cuts})
    // Write short blocks instead of duplicating the entire match in a single
    // temporary string. Preserve the version 1 format and all 20 Hz samples.
    if(!this.ready) return {info,body:undefined}
    const parts:BlobPart[]=[header]
    for(let i=0;i<this.entries.length;i+=100) {
      const lines=this.entries.slice(i,i+100).map(e=>e.packet)
      parts.push(new Blob(['\n',lines.join('\n')]))
    }
    return {info,body:new Blob(parts)}
  }
}

export async function encode(body:Blob):Promise<Recording> {
  try {
    if (typeof DecompressionStream!=='undefined') {
      const stream=body.stream().pipeThrough(new CompressionStream('gzip'))
      return {version:1,compressed:true,data:await new Response(stream).blob()}
    }
  } catch { /* Older browsers can still save the original packets. */ }
  return {version:1,compressed:false,data:body}
}

export async function playback(file:Recording,info:MatchInfo) {
  if (file.version!==1) throw Error('Phiên bản replay chưa được hỗ trợ.')
  const text=await (file.compressed
    ? new Response(file.data.stream().pipeThrough(new DecompressionStream('gzip'))).text()
    : file.data.text())
  const lines=text.split('\n')
  const {times,cuts}=JSON.parse(lines.shift()!) as {times:number[];cuts:number[]}
  if (times.length!==lines.length || times.length<2 || times[0]!==0 ||
      times.some((v,i)=>!Number.isFinite(v) || (i && times[i-1]!>=v))) throw Error('Replay bị lỗi.')
  const jumps=new Set(cuts)
  const duration=times.at(-1)!
  // Decode just the two bracketing samples, including after a random seek.
  const cache=new Map<number,Snapshot>()
  function read(index:number) {
    const known=cache.get(index)
    if (known) return known
    const packet=readPacket(lines[index]!)
    if (packet.type!=='snapshot' || packet.state.players.length!==8) throw Error('Replay thiếu dữ liệu.')
    cache.set(index,packet)
    if (cache.size>4) cache.delete(cache.keys().next().value!)
    return packet
  }
  function sample(at:number) {
    let lo=0,hi=times.length
    while (lo+1<hi) {
      const mid=(lo+hi)>>1
      if (times[mid]!<=at) lo=mid
      else hi=mid
    }
    const a=read(lo), b=hi<times.length && !jumps.has(hi) ? read(hi) : a
    const s=a.state
    const t=a===b || !!s.pause!==!!b.state.pause || s.heldBy!==b.state.heldBy ||
      s.setPiece?.kind!==b.state.setPiece?.kind ? 0 : clamp((at-times[lo]!)/(times[hi]!-times[lo]!),0,1)
    const state={...s}
    if (t>0) interpolate(state,a,b,t)
    if (info.room) {
      state.selected=info.slot
      state.charge=state.players[info.slot]!.charge
    }
    return {state,phase:a.clock.phase,index:lo}
  }
  return {duration,sample,crosses:(from:number,to:number)=>cuts.some(i=>i>from && i<=to)}
}
