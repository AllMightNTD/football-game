import { readFileSync } from 'node:fs'
import { Bone, Vector3 } from 'three'
import { poseLayer } from '../client/src/poseLayer.ts'
import { describe,expect,it } from 'vitest'
import { CAMERA,chaseAxis } from '../client/src/camera.ts'
import { keyboard } from '../client/src/controls.ts'
import { neutral,practice,stepPractice,stepSquads,type Controls } from '../shared/training.ts'
import { BALL,distance,speed } from '../shared/physics.ts'
import { contactPoint,phase,timings,type Style } from '../shared/shots.ts'
import { anchorAt,poseAt } from '../shared/shotPose.ts'
import { LanSession } from '../client/src/sync.ts'
import { matchClock } from '../shared/rules.ts'

const idle=neutral()
const shot={...idle,shoot:true}
function start(kind:Style,extra:Partial<Controls>={}) {
  const s=practice('striker'),p=s.players[2]!
  p.x=kind==='long'?-.84:8
  s.ball.x=p.x+.84
  if (kind==='volley') Object.assign(s.ball,{y:.97,vy:1})
  if (kind==='running'||kind==='instep') p.vx=kind==='running'?5:2
  if (kind!=='tap') p.charge=.55
  const action=kind==='curl'||kind==='chip'||kind==='power'?kind:undefined
  stepPractice(s,{...shot,action,...extra})
  return s
}
const releases=['tap','stationary','instep','running','power','curl','chip','long','volley'] as const

describe('four-phase shot timeline',()=>{
  it.each(releases)('%s applies one impulse on the contact frame and holds the aim',kind=>{
    const s=start(kind),p=s.players[2]!,t=timings[kind]
    expect(p.swing?.kind).toBe(kind)
    expect(phase(p.swing!)).toBe('windup')
    const startX=p.x
    for(let i=1;i<t.contact;i++) {
      expect(s.release).toBeUndefined()
      expect(speed(s.ball)).toBe(0)
      stepPractice(s,{...idle,x:-1})
    }
    expect(p.x).toBe(startX)
    expect(s.release).toMatchObject({kind,slot:2,tick:t.contact})
    expect(phase(p.swing!)).toBe('contact')
    const foot=anchorAt(p.role,p.swing!)
    expect(distance(contactPoint(p,foot),s.ball)).toBeLessThan(.001)
    expect(s.ball.vx).toBeGreaterThan(10)
    expect(Math.abs(foot.y-BALL-(s.ball.y??0))).toBeLessThan(.23)
    const release=s.release
    for(let j=0;j<t.follow;j++) {
      stepPractice(s,{...idle,x:-1})
      expect(phase(p.swing!)).toBe('follow')
      expect(p.x).toBe(startX)
      expect(s.release).toBe(release)
    }
    stepPractice(s,{...idle,x:-1})
    expect(p.x).toBeLessThan(startX)
    expect(p.swing).toBeUndefined()
  })
  it('uses distinct rig trajectories, including a sweeping aerial leg and the two reactions',()=>{
    const frames=Object.keys(timings).map(kind=>{
      const a={kind:kind as Style,aim:{x:1,z:0},height:.85,charge:1,side:1,frame:4}
      return JSON.stringify([poseAt(a),poseAt({...a,frame:timings[a.kind].contact+3})])
    })
    expect(new Set(frames).size).toBe(11)
  })
  it('reverses spin with the vertical aim and applies no sideways force while charging',()=>{
    for (const z of [1,-1]) {
      const s=start('curl',{z})
      for(let n=1;n<timings.curl.contact;n++) stepPractice(s,idle)
      expect(s.ball.spin!*z).toBeGreaterThan(0)
      expect(s.ball.vz*z).toBeLessThan(0)
    }
  })
  it('whiffs when the ball is pushed away and locks the next shot',()=>{
    const s=start('stationary'),p=s.players[2]!
    s.ball.z=4
    for(let j=1;j<timings.stationary.contact;j++) stepPractice(s,idle)
    expect(p.swing?.kind).toBe('whiff')
    expect(speed(s.ball)).toBe(0)
    expect(s.release).toBeUndefined()
    for(let j=0;j<7;j++) stepPractice(s,{...shot,x:1})
    expect(p.swing?.kind).toBe('whiff')
    expect(p.x).toBe(8)
  })
  it('does not pull an incoming aerial pass back to a late foot',()=>{
    const s=start('volley')
    s.ball.vx=14
    for(let n=1;n<timings.volley.contact;n++) stepPractice(s,idle)
    expect(s.players[2]!.swing?.kind).toBe('whiff')
    expect(s.ball.vx).toBeGreaterThan(12)
    expect(s.release).toBeUndefined()
  })
  it('blocks during follow-through only and preserves the physical rebound',()=>{
    const s=start('stationary')
    s.players[5]!.x=10
    s.players[5]!.z=0
    for(let j=1;j<timings.stationary.contact+3;j++) stepPractice(s,idle)
    expect(s.lastTouch).toBe(5)
    expect(s.players[2]!.swing?.kind).toBe('blocked')
    expect(s.ball.vx).toBeLessThan(0)
    expect(s.effect).toBeUndefined()
    stepPractice(s,shot)
    expect(s.players[2]!.swing?.kind).toBe('blocked')
  })
  it('interrupts a power windup when the carrier is tackled',()=>{
    const s=start('power')
    Object.assign(s.players[5]!,{x:9.84,z:0})
    stepSquads(s,[idle,idle,idle,idle,idle,{...idle,action:'tackle',x:-1}])
    expect(s.players[2]).toMatchObject({animation:'hit',windup:0,reload:0})
    expect(s.release).toBeUndefined()
  })
  it('keeper prepares without reading velocity until the shot leaves the foot',()=>{
    const s=start('power'),g=s.players[7]!.keeper!
    for(let j=1;j<timings.power.contact;j++) stepPractice(s,idle)
    expect(g.mode).toBe('ready')
    expect(g.reaction).toBe(0)
    expect(g.readTick).toBeUndefined()
    stepPractice(s,idle)
    expect(g.readTick).toBe(s.release!.tick)
    expect(g.reaction).toBe(1)
  })
  it('matches a keeper save to the shooter during follow-through',()=>{
    const s=practice('striker')
    s.players[2]!.x=16.5
    s.ball.x=17.34
    s.difficulty='hard'
    s.seed=1
    stepPractice(s,shot)
    for(let j=1;j<timings.tap.contact+5;j++) stepPractice(s,idle)
    expect(s.lastTouch).toBe(7)
    expect(s.players[2]!.swing?.kind).toBe('blocked')
  })
})

it('keeps PC chords separate from passes, defensive press, and WASD',()=>{
  const s=practice('striker'),pad=keyboard(s,false,()=>{},false)
  for(const key of ['KeyX','KeyZ']) {
    pad.down('KeyD'); pad.down(key); pad.up(key); pad.up('KeyD')
    expect(pad.sample(0,0)).toMatchObject({action:key==='KeyX'?'chip':'curl',shoot:true,pass:false})
  }
  const alt=keyboard(s,false,()=>{},true)
  alt.down('KeyX')
  expect(alt.sample(0,0).pass).toBe(true)
  s.ball.z=7
  pad.down('KeyD')
  for (let i=0;i<12;i++) expect(pad.sample(0,0).press).toBe(true)
  pad.up('KeyD')
  expect(pad.sample(0,0).shoot).toBe(false)
  pad.down('KeyD');pad.up('KeyD')
  stepPractice(s,pad.sample(0,0))
  expect(s.players[2]!.swing?.kind).toBe('whiff')
})

it('preserves the contact event across 20 Hz LAN samples',()=>{
  const c=new LanSession({code:'1234',players:[{id:'a',name:'Anh',online:true,ready:true,slot:2}],match:{id:'m',playing:true}},'a',()=>true)
  const s=start('stationary')
  for (let j=2;j<=12;j++) {
    stepPractice(s,idle)
    if (j===9||j===12) c.receive({type:'snapshot',clock:matchClock(),state:structuredClone(s),tick:j,match:'m',ack:[0,0,0,0,0,0]},(j-9)*1000/60)
  }
  c.sample(.01,92)
  expect(c.state.effect).toBeUndefined()
  expect(c.state.ball.vx).toBe(0)
  c.sample(.02,109)
  expect(c.state.effect?.tick).toBe(11)
  expect(c.state.players[2]!.swing!.frame).toBeCloseTo(11.04)
})

it('damps a fast reversal without overshooting and is independent of FPS',()=>{
  function run(fps:number) {
    let x=0
    for(let j=0;j<fps;j++) x=chaseAxis(x,0,20,40,0,19,4,1,1/fps)
    expect(x).toBeLessThanOrEqual(19)
    const next=chaseAxis(x,0,17,-40,0,19,4,1,1/fps)
    expect(next).toBeGreaterThan(17-CAMERA.maxLead)
    return x
  }
  expect(run(30)).toBeCloseTo(run(144),8)
})

it.each(['defender','striker'] as const)('matches the actual %s Blender rig for every contact',role=>{
  // Read only the GLB hierarchy. No textures, GPU or Draco decoder are needed.
  const bytes=readFileSync('assets/characters/'+role+'.glb')
  type Joint={name:string;children?:number[];translation?:number[];scale?:number[];rotation?:number[]}
  const nodes:Joint[]=JSON.parse(bytes.toString('utf8',20,20+bytes.readUInt32LE(12))).nodes
  const bones=nodes.map(n=>{
    const bone=new Bone()
    bone.name=n.name
    if (n.translation) bone.position.fromArray(n.translation)
    if (n.rotation) bone.quaternion.fromArray(n.rotation)
    if (n.scale) bone.scale.fromArray(n.scale)
    return bone
  })
  nodes.forEach((n,i)=>n.children?.forEach(j=>bones[i]!.add(bones[j]!)))
  const rig=bones.find(b=>b.name==='Rig')!,toe=rig.getObjectByName('Ball.Anchor')!
  const layer=poseLayer(rig)
  for(const kind of releases) {
    const p=start(kind).players[2]!
    p.role=role
    const a=p.swing!
    a.frame=timings[kind].contact
    for(const h of kind==='volley'?[.21,.6,1,1.65]:[0]) {
      a.height=h
      rig.position.y=layer.sample(p,1/60)
      const at=toe.getWorldPosition(new Vector3())
      expect(at.distanceTo(anchorAt(role,a))).toBeLessThan(.001)
      expect(Math.abs(at.y-h-BALL)).toBeLessThan(BALL)
      layer.clear()
    }
  }
})

it('allows the volley setup only in free practice and leaves X separate from Q + W',()=>{
  for(const [lan,bots] of [[true,false],[false,true],[false,false]] as const) {
    const s=practice('striker',bots),pad=keyboard(s,lan,()=>{},false)
    pad.down('KeyL');pad.up('KeyL')
    if (lan||bots) { expect(s.ball.vy??0).toBe(0);continue }
    for(let j=0;j<14;j++) stepPractice(s,idle)
    pad.down('KeyD');pad.up('KeyD')
    for(let j=0;j<timings.volley.contact;j++) stepPractice(s,pad.sample(0,0))
    expect(s.release?.kind).toBe('volley')
    pad.down('KeyX');pad.down('KeyW')
    expect(pad.sample(0,0).action).toBe('through')
    pad.up('KeyX');pad.up('KeyW')
    pad.down('KeyQ');pad.down('KeyW')
    expect(pad.sample(0,0).action).toBe('loftThrough')
  }
})
