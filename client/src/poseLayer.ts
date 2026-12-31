import { Bone, Euler, Quaternion, type Object3D } from 'three'
import { HZ, clamp } from '../../shared/physics.ts'
import { poseAt, type Pose, type Vec } from '../../shared/shotPose.ts'
import { SHOT, timings, type Style } from '../../shared/shots.ts'
import { POWER_BAR } from '../../shared/tuning.ts'
import type { Player } from '../../shared/training.ts'

// Apply rest-space rotations over locomotion. Save and restore mixer output so
// paused actions do not accumulate offsets when a frame is rendered twice.
export function poseLayer(body:Object3D) {
  body.updateMatrixWorld(true)
  const nodes=new Map<string,{bone:Bone;rest:Quaternion;axes:Quaternion;inv:Quaternion;base:Quaternion}>()
  body.traverse(bone=>{
    if (!(bone instanceof Bone)) return
    const axes=bone.getWorldQuaternion(new Quaternion())
    nodes.set(bone.userData.name??bone.name,{bone,rest:bone.quaternion.clone(),axes,inv:axes.clone().invert(),base:new Quaternion()})
  })
  const delta=new Quaternion(), rotation=new Euler()
  const dirty: Array<()=>void>=[]
  function clear() {
    for (const restore of dirty) restore()
    dirty.length=0
  }
  function apply(joints:Record<string,Vec>,amount:number) {
    const r=Math.PI/180
    for (const [key,[x,y,z]] of Object.entries(joints)) {
      const joint=nodes.get(key)
      if (!joint) continue
      const {bone,base,rest,axes,inv}=joint
      base.copy(bone.quaternion)
      dirty.push(()=>bone.quaternion.copy(base))
      delta.setFromEuler(rotation.set(x*r,y*r,z*r)).premultiply(inv).multiply(axes).premultiply(rest)
      bone.quaternion.slerp(delta,amount)
    }
  }
  let last:Pose|undefined, weight=0, ready=0
  let before:Pose|undefined, previousKind: string|undefined
  function sample(p:Player,dt:number) {
    const a=p.swing,k=p.keeper
    if (a) {
      const cfg=timings[a.kind]
      const blend=SHOT.blend*HZ
      weight=clamp(Math.min(a.frame/blend,(cfg.total+1-a.frame)/blend),0,1)
      const recoil=a.kind==='blocked' || a.kind==='whiff'
      if (previousKind!==a.kind) before=recoil ? last : undefined
      previousKind=a.kind
      last=poseAt(a)
      // Transition from the struck or interrupted pose, never via the idle stance.
      if (before && a.frame<blend) {
        const u=a.frame/blend
        weight=1
        last.lift=before.lift+(last.lift-before.lift)*u
        for (const [name,angles] of Object.entries(last.joints)) {
          const from=before.joints[name]!
          for (const i of [0,1,2] as const) angles[i]=from[i]+(angles[i]-from[i])*u
        }
      }
    } else if (POWER_BAR.enabled && p.barState==='charging' && p.charge>=POWER_BAR.tapSeconds && p.barKind && p.barKind in timings) {
      // Windup prep extends smoothly while holding shoot and holds at peak backswing without looping.
      const kind=p.barKind as Style
      const span=Math.max(.1,POWER_BAR.maxWindupHoldSeconds-POWER_BAR.tapSeconds)
      const hold=clamp((p.charge-POWER_BAR.tapSeconds)/span,0,1)
      const peakFrame=Math.max(1,timings[kind].contact*.56)
      previousKind=undefined
      before=undefined
      last=poseAt({kind,frame:1+hold*(peakFrame-1),aim:p.facing,charge:p.charge,side:1,height:0})
      weight=clamp(hold*1.5,.25,1)
    } else if (last) {
      previousKind=undefined
      before=undefined
      weight=Math.max(0,weight-dt/SHOT.blend)
      if (!weight || p.animation==='dive') last=undefined
    }
    if (last) {
      apply(last.joints,weight)
      return last.lift*weight
    }
    if (!k) return 0
    const low=k.mode==='collect', hands=k.mode==='hold'
    const target=low||hands||k.mode==='ready'?1:0
    ready+=(target-ready)*(1-Math.exp(-19*dt))
    if (ready<.005 || p.animation==='dive') return 0
    const bend=low?57:hands?11:34
    apply({
      Chest:[low?44:hands?8:19,0,0],Head:[low?-17:-10,0,0],
      'UpperLeg.L':[-bend*.55,0,7],'UpperLeg.R':[-bend*.55,0,-7],
      'LowerLeg.L':[bend,0,0],'LowerLeg.R':[bend,0,0],
      'Foot.L':[-bend*.45,0,0],'Foot.R':[-bend*.45,0,0],
      'UpperArm.L':[hands?-33:-24,0,hands?-29:20],'UpperArm.R':[hands?-33:-24,0,hands?29:-20],
      'LowerArm.L':[hands?-52:-21,0,hands?-18:0],'LowerArm.R':[hands?-52:-21,0,hands?18:0],
    },ready)
    return -ready*(low?.095:hands?.005:.035)
  }
  function reset() {
    clear()
    last=before=undefined
    previousKind=undefined
    weight=ready=0
  }
  return {clear,sample,reset}
}
