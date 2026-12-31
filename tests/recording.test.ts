import { expect, test } from 'vitest'
import { Match } from '../server/match.ts'
import { expired } from '../client/src/archive.ts'
import { encode, playback, Recorder, type MatchInfo } from '../client/src/recording.ts'
import { practice } from '../shared/training.ts'
import { HALF, matchClock } from '../shared/rules.ts'
import type { Snapshot } from '../shared/protocol.ts'

const seat={id:'test-5',slot:5,room:'0042',names:['','','Hà Nội','','','Hạ Long']}

test('an entire 60 Hz server match records both halves, compresses and seeks by local slot',async()=>{
  const match=new Match([])
  const recorder=new Recorder()
  let frame:Snapshot|undefined
  while (match.clock.phase!=='result') {
    frame=match.step()
    if (frame) recorder.lan(frame)
  }
  const saved=recorder.finish(seat)!
  expect(saved.info.score).toEqual(match.state.score)
  expect(saved.info.elapsed).toBe(HALF*2)
  expect(saved.info.firstHalf).toEqual(match.clock.firstHalf)
  expect(saved.info.stopped).toBe(false)
  expect(saved.info.goals).toHaveLength(match.state.score[0]+match.state.score[1])
  expect(saved.info.gaps).toBe(0)
  const file=await encode(saved.body!)
  expect(file.compressed).toBe(true)
  expect(file.data.size).toBeLessThan(saved.body!.size)
  const track=await playback(file,saved.info)
  expect(Math.floor(track.duration/60)).toBe(360)
  const end=track.sample(track.duration)
  expect(end.state.selected).toBe(5)
  expect(end.state.ball).toEqual(frame!.state.ball)
  expect(end.state.score).toEqual(frame!.state.score)
  expect(end.phase).toBe('result')
  expect(track.sample(HALF+100).phase).toBe('second')
  expect(track.sample(0).phase).toBe('first')
  for (const goal of saved.info.goals) {
    expect(track.sample(goal.at).state.score[goal.team]).toBe(track.sample(goal.at-1).state.score[goal.team]!+1)
  }
},20000)

test('duplicate packets are ignored and missing stretches skip without interpolation',async()=>{
  const state=practice('striker')
  const r=new Recorder()
  const packet:Snapshot={type:'snapshot',match:'m',tick:1,state,ack:[],clock:matchClock()}
  r.lan(packet)
  expect(r.finish(seat)).toBeUndefined()
  packet.clock.phase='first'
  state.ball.x=0
  r.lan(packet)
  state.ball.x=7
  r.lan(packet)
  state.ball.x=3
  r.lan({...packet,tick:4})
  state.ball.x=13
  r.lan({...packet,tick:124})
  const {info,body}=r.finish(seat)!
  expect(info.gaps).toBe(1)
  expect(info.stopped).toBe(true)
  const track=await playback({version:1,compressed:false,data:body!},info)
  expect(track.duration).toBe(6)
  expect(track.sample(1).state.ball.x).toBeCloseTo(1)
  expect(track.sample(5).state.ball.x).toBe(3)
  expect(track.sample(6).state.ball.x).toBe(13)
  expect(track.crosses(1,2)).toBe(true)
  await expect(playback({version:1,compressed:false,data:new Blob(['bad'])},info)).rejects.toThrow()
})

test('free practice clips retain six minutes with no interpolation across B resets',async()=>{
  const r=new Recorder()
  const state=practice('striker')
  r.practice(state)
  expect(r.ready).toBe(false)
  state.started=true
  for(let i=1;i<=2*HALF+6;i++) {
    state.ticks=i
    state.ball.x=1
    r.practice(state)
  }
  r.discontinuity()
  state.ticks++
  state.ball.x=15
  r.practice(state)
  const {info,body}=r.finish({...seat,room:undefined,slot:2})!
  expect(info.excerpt).toBe(true)
  expect(info.elapsed).toBe(state.ticks)
  const track=await playback({version:1,compressed:false,data:body!},info)
  expect(track.duration).toBe(2*HALF)
  expect(track.sample(track.duration-1).state.ball.x).toBe(1)
  expect(track.sample(track.duration).state.ball.x).toBe(15)
})

test('history and replay retention are independent and prune orphan files',()=>{
  const rows=Array.from({length:55},(_,i)=>({created:i,id:String(i)}) as MatchInfo)
  const gone=expired(rows,['unknown','6','8','12','20','23','37','51'])
  expect(gone.matches).toEqual(['0','1','2','3','4'])
  expect(gone.replays).toEqual(['unknown','6','8'])
})
