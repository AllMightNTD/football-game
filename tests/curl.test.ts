import { Mesh, Vector3 } from 'three'
import { rotateBall } from '../client/src/ball.ts'
import { expect, it } from 'vitest'
import { keyboard } from '../client/src/controls.ts'
import { interceptZ, updateKeeper } from '../shared/keeper.ts'
import { DT, END, HZ, speed, stepBall, type Football } from '../shared/physics.ts'
import { poseAt } from '../shared/shotPose.ts'
import { powerBarEval, timings } from '../shared/shots.ts'
import { neutral, practice, stepPractice } from '../shared/training.ts'
import { CURL } from '../shared/tuning.ts'

function fire(keys:string[],blue=false,change=false) {
  const s=practice('striker')
  s.kickoffLocked=false
  s.kickoffTakerId=-1
  s.selected=blue?5:2
  const sign=blue?-1:1
  Object.assign(s.players[s.selected]!,{x:sign*10,z:0,charge:.56,barValue:.75})
  s.ball.x=sign*10.84
  const pad=keyboard(s,false,()=>{},false)
  for (const key of ['KeyZ','KeyD',...keys]) pad.down(key)
  pad.up('KeyD')
  if(change) {pad.up('ArrowDown');pad.down('ArrowUp')}
  stepPractice(s,pad.sample(0,0))
  for(let i=1;i<timings.curl.contact;i++) stepPractice(s,change?{...neutral(),z:-1}:neutral())
  expect(s.release?.kind).toBe('curl')
  return s
}

// Interpolate at exactly half the travelled planar distance, relative to launch.
function midpoint(b:Football) {
  const sim={...b}, d=b.curveRange!
  let left=d/2
  for(let i=0;i<HZ*3;i++) {
    const {x,z}=sim
    stepBall(sim)
    const ds=Math.hypot(sim.x-x,sim.z-z)
    if(ds>=left) {
      const dx=x-b.x+(sim.x-x)*left/ds, dz=z-b.z+(sim.z-z)*left/ds
      return {bend:(b.vx*dz-b.vz*dx)/speed(b)/d,actual:Math.sign(b.vx)*dz/d}
    }
    left-=ds
  }
  throw Error('Did not reach halfway')
}
it('TC-A-01 bends toward chosen corner from either end by at least 2% of range',()=>{
  const red=fire(['ArrowRight','ArrowDown'],false)
  expect(midpoint(red.ball).bend).toBeGreaterThan(.02)
  expect(red.ball.spin).toBeGreaterThan(10)
  const blue=fire(['ArrowLeft','ArrowUp'],true)
  expect(midpoint(blue.ball).bend).toBeGreaterThan(.02)
  expect(blue.ball.spin).toBeGreaterThan(10)
})
it('TC-A-02 opposite vertical corner mirrors bend to within 5%',()=>{
  const down=midpoint(fire(['ArrowRight','ArrowDown']).ball)
  const up=midpoint(fire(['ArrowRight','ArrowUp']).ball)
  expect(up.bend).toBeLessThan(-.02)
  expect(Math.abs(1+up.bend/down.bend)).toBeLessThanOrEqual(.05)
})
it('TC-A-03 neutral or pure horizontal aim at center uses default curve side',()=>{
  const expected=fire(['ArrowRight']).ball, neutralBall=fire([]).ball
  expect(neutralBall.spin).toBeCloseTo(expected.spin!,8)
  expect(neutralBall.vx).toBeCloseTo(expected.vx,8)
  expect(neutralBall.vz).toBeCloseTo(expected.vz,8)
  expect(expected.spin).toBeGreaterThan(0)
  // From the bottom wing with pure ArrowRight, Z+D bends naturally inward toward the far post (-Z).
  const s=practice('striker')
  s.kickoffLocked=false; s.kickoffTakerId=-1
  Object.assign(s.players[2]!,{x:10,z:5,charge:.56,barValue:.75})
  Object.assign(s.ball,{x:10.84,z:5})
  const pad=keyboard(s,false,()=>{},false)
  pad.down('KeyZ'); pad.down('ArrowRight'); pad.down('KeyD'); pad.up('KeyD')
  stepPractice(s,pad.sample(0,0))
  for(let i=1;i<timings.curl.contact;i++) stepPractice(s,neutral())
  expect(s.ball.spin!).toBeLessThan(0)
})
it('TC-A-04 opposing keys cancel on both axes',()=>{
  expect(fire(['ArrowRight','ArrowLeft','ArrowUp','ArrowDown']).ball).toEqual(fire([]).ball)
})
it('TC-A-05 reversing after release before the next tick cannot change flight',()=>{
  const a=fire(['ArrowRight','ArrowDown']).ball,b=fire(['ArrowRight','ArrowDown'],false,true).ball
  expect(b.vx).toBeCloseTo(a.vx,9)
  expect(b.vy).toBeCloseTo(a.vy!,9)
  expect(b.vz).toBeCloseTo(a.vz,9)
  expect(b.spin).toBeCloseTo(a.spin!,9)
  for(let i=0;i<24;i++) {
    stepBall(a);stepBall(b)
    expect(b.vx).toBeCloseTo(a.vx,9)
    expect(b.vz).toBeCloseTo(a.vz,9)
    expect(b.spin).toBeCloseTo(a.spin!,9)
  }
})
it('TC-A-06 zero spin preserves the previous straight flight and drag',()=>{
  for(const action of [undefined,'power'] as const) {
    const s=practice('striker')
    s.kickoffLocked=false
    s.kickoffTakerId=-1
    Object.assign(s.players[2]!,{x:12,charge:.60,barValue:.75})
    s.ball.x=12.84
    const expected=powerBarEval({seed:s.seed},action??'stationary',.75,1).power
    stepPractice(s,{...neutral(),shoot:true,action})
    for(let i=0;i<36&&!s.release;i++) stepPractice(s,neutral())
    const b=s.ball, vx=b.vx,vz=b.vz
    expect(s.release?.kind).toBe(action??'stationary')
    expect(speed(b)).toBeCloseTo(expected,8)
    expect(b.spin).toBe(0)
    for(let n=0;n<14;n++) {
      const v=speed(b),drag=(b.y||b.vy) ? .2 : 4.9
      stepBall(b)
      expect(speed(b)).toBeCloseTo(v-(drag+v*.09)*DT,9)
      expect(b.vz*vx-b.vx*vz).toBeCloseTo(0,9)
    }
  }
})
it('TC-A-07 visible panel rotates toward the bend at the physical angular rate',()=>{
  for(const keys of [['ArrowRight','ArrowUp'],['ArrowRight','ArrowDown']]) {
    const b=fire(keys).ball,mesh=new Mesh()
    rotateBall(mesh,b,DT)
    const marker=new Vector3(1,0,0).applyQuaternion(mesh.quaternion)
    expect(marker.z).toBeCloseTo(Math.sin(b.spin!*DT),10)
  }
})
it('TC-A-08 turn is continuous and bounded per step',()=>{
  const b=fire(['ArrowRight','ArrowDown']).ball
  for(let i=0;i<24;i++) {
    const a=Math.atan2(b.vz,b.vx)
    stepBall(b)
    const delta=Math.atan2(b.vz,b.vx)-a
    expect(delta).toBeGreaterThan(0)
    expect(delta).toBeLessThanOrEqual(CURL.magnus*CURL.maxSpin*DT+1e-9)
  }
})
it('TC-A-09 air decay matches exp(-k t), ground and collision damp faster',()=>{
  const b=fire(['ArrowRight']).ball,w=b.spin!
  for(let i=0;i<24;i++) stepBall(b)
  expect(b.spin).toBeCloseTo(w*Math.exp(-CURL.decay*24*DT),10)
  const impact={...b,y:.001,vy:-4,x:0}
  stepBall(impact)
  expect(impact.spin!).toBeLessThan(b.spin!*CURL.bounceRetention)
  const hit={...b,x:0,z:0}
  stepBall(hit,[{x:.7,z:0,vx:0,vz:0}])
  expect(hit.spin!).toBeLessThan(b.spin!*CURL.impactRetention)
})
it('TC-A-10 keeper reads the actual curve without mutating the ball (TC-1.1)',()=>{
  const s=fire(['ArrowRight']),b={...s.ball},keeper=s.players[7]!
  const x=keeper.x,predicted=interceptZ(b,x)
  Object.assign(keeper.keeper!,{reaction:20,offset:0,readTick:s.ticks})
  updateKeeper(s,keeper)
  expect(keeper.vz).toBeGreaterThan(0)
  expect(s.ball).toEqual(b)
  expect(Math.abs(predicted-(b.z+(x-b.x)*b.vz/b.vx))).toBeGreaterThan(1)
  for(let i=0;i<80;i++) {
    const from={...b}
    stepBall(b)
    if(b.x>=x) {
      expect(predicted).toBeCloseTo(from.z+(x-from.x)*(b.z-from.z)/(b.x-from.x),8)
      return
    }
  }
  throw Error('No goal line crossing')
})
it('TC-A-11 contact foot and spin agree (TC-8.1-03)',()=>{
  for(const keys of [['ArrowRight','ArrowUp'],['ArrowRight','ArrowDown']]) {
    const s=fire(keys), a=s.players[2]!.swing!
    expect(a.frame).toBe(timings.curl.contact)
    const footKey=a.foot==='L'?'Foot.L':'Foot.R'
    expect(poseAt(a).joints[footKey]![2]).toBe(12*Math.sign(s.ball.spin!))
  }
})
it('TC-A-12 caps spin and midpoint drift even for extreme power',()=>{
  const extreme:Football={x:0,z:0,vx:40,vz:0,y:1,vy:5,spin:999,curveRange:END}
  expect(midpoint(extreme).actual).toBeLessThanOrEqual(CURL.maxMidpointRatio+1e-6)
})
