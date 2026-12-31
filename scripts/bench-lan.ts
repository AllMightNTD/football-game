import { strict as assert } from 'node:assert'
import { Match } from '../server/match.ts'
import { HZ } from '../shared/physics.ts'
import { CAPACITY, SNAPSHOT_HZ } from '../shared/protocol.ts'
import { compactSnapshot,readPacket } from '../shared/compact.ts'
import { COUNTDOWN } from '../shared/rules.ts'

const seats=Array.from({length:CAPACITY},(_,slot)=>slot)
const host=new Match(seats)
for(const slot of seats) host.loaded(slot)
for(let i=0;i<COUNTDOWN;i++) host.step()
let count=0, original=0, compact=0
for(let seq=1;seq<=HZ*30;seq++) {
  for(const i of seats) {
    const t=seq/HZ+i
    host.submit(i,{type:'input',match:host.id,seq,tick:seq,
      dx:Math.cos(t),dz:Math.sin(t),sprint:seq%120<60,shoot:seq%111===0,
      charging:false,pass:seq%196===0,action:seq===1&&i===2?'power':undefined})
  }
  const sample=host.step()
  if (!sample) continue
  const long=JSON.stringify(sample),short=compactSnapshot(sample)
  assert.deepEqual(JSON.parse(JSON.stringify(readPacket(short))),JSON.parse(long))
  original+=Buffer.byteLength(long)
  compact+=Buffer.byteLength(short)
  count++
}
assert.equal(count,SNAPSHOT_HZ*30)
const rate=(bytes:number)=>(bytes*CAPACITY/30/1024).toFixed(1)
console.log({samples:count,originalBytes:original,compactBytes:compact,
  originalKiBs:rate(original),compactKiBs:rate(compact),savings:((1-compact/original)*100).toFixed(1)+'%'})
assert.ok(compact < original*.75)
