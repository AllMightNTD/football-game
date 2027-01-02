import spec from './character.spec.json' with { type:'json' }
import type { Role } from './character.ts'
import { clamp } from './physics.ts'
import { timings, type Style, type Swing } from './shots.ts'

export type Vec=[number,number,number]
export type Pose={joints:Record<string,Vec>;lift:number}
const curve=(x:number)=>{const u=clamp(x,0,1);return u*u*(3-2*u)}
// Each track has distinct backswing, knee flexion, strike, extension, hip rotation,
// chest pitch, opposing arm spread and plant depth (degrees, except depth in metres).
const tracks:Record<Style,[number,number,number,number,number,number,number,number]>={
  instep:     [24,63,-46,-82,15,-6,29,.025],
  stationary: [20,71,-48,-76,18,-9,34,.035],
  running:    [32,62,-50,-92,22,16,37,.052],
  driven:     [26,56,-44,-70,18,18,32,.038],
  tap:        [ 7,30,-39,-56, 0, 4,16,.012],
  curl:       [28,62,-48,-85,26,5,47,.04],
  trivela:    [30,60,-47,-86,24,8,45,.042],
  chip:       [11,49,-43,-64,10,-19,24,.033],
  volley:     [26,65,-88,-121,29,-25,62,.042],
  long:       [36,79,-52,-104,28,-10,51,.067],
  whiff:      [0,0,-29,-75,13,21,46,.062],
  blocked:    [0,0,-46,-29,14,-21,49,.054],
}

function mirrorPose(pose:Pose):Pose {
  const joints:Record<string,Vec>={}
  for (const [key,[x,y,z]] of Object.entries(pose.joints)) {
    const mapped=key.endsWith('.L')?key.slice(0,-2)+'.R':key.endsWith('.R')?key.slice(0,-2)+'.L':key
    joints[mapped]=[x,-y,-z]
  }
  return {lift:pose.lift,joints}
}

function rightPoseAt(s:Swing):Pose {
  const {kind,frame,side}=s, t=timings[kind]
  const [back,bend,contact,finish,twist,tilt,arms,depth]=tracks[kind]
  const u=t.contact?Math.min(1,frame/t.contact):1
  const drive=curve((u-.56)/.44)
  const wind=curve(u/.56)*(1-drive)
  const follow=curve((frame-t.contact)/t.follow)
  const weight=1-curve((frame-t.contact-t.follow)/t.recovery)
  const plant=(wind+drive)*weight
  const air=kind==='volley'
  const blocked=kind==='blocked', miss=kind==='whiff'
  const arc=kind==='curl'?side:kind==='trivela'?-side:0
  const step=kind==='running'||kind==='driven'?Math.sin(Math.PI*u):0
  const reach=air ? -clamp(49+46*s.height,59,113) : contact
  const hip=twist*(-wind+.22*drive+.78*follow)*weight
  const thigh=(back*wind+drive*(reach+(finish-reach)*follow))*weight
  const knee=(bend*wind+drive*((kind==='tap'?9:16)+(blocked?40:air?12:4)*follow))*weight
  const plantKnee=plant*(air?54:kind==='running'||kind==='driven'?31:18)+step*22
  const legTurn=(kind==='trivela'?-arc*30:arc*36)*drive*weight
  const lean=air?24:arc?-arc*17:blocked?-13:miss?15:5
  const toe=kind==='chip'?55:kind==='tap'?22:kind==='driven'?30:air?26:39
  const jump=air?clamp(.02+Math.max(0,s.height-.45)*.32+Math.max(0,s.height-1.35)*.42,.02,.52)*curve((u-.21)/.76)*(1-curve((frame-t.contact)/16)):0
  return {lift:jump-depth*wind+step*.046,joints:{
    Hips:[0,hip,0],
    Chest:[(wind*12+tilt*drive)*weight,-hip*.7,lean*plant],
    Head:[-tilt*plant*.55,-hip*.26,-lean*plant*.62],
    'UpperArm.L':[-31*plant+45*follow*weight,0,arms*plant],
    'LowerArm.L':[-38*plant,0,0],
    'UpperArm.R':[36*plant-70*follow*weight,0,-arms*plant*.8],
    'LowerArm.R':[-30*plant,0,0],
    'UpperLeg.L':[-plantKnee*.53,-hip,air?14*plant:0],
    'LowerLeg.L':[plantKnee,0,0],
    'Foot.L':[-plantKnee*.47,0,0],
    'UpperLeg.R':[thigh,0,(air?-23+45*follow:10+arc*14*follow)*drive*weight],
    'LowerLeg.R':[knee,0,0],
    'Foot.R':[(toe*drive+wind*12)*weight,legTurn,arc*12*plant],
    'Toe.R':[(kind==='chip'?-16:6)*drive*weight,0,0],
  }}
}

export function poseAt(s:Swing):Pose {
  return s.foot==='L' ? mirrorPose(rightPoseAt({...s,side:-s.side,foot:'R'})) : rightPoseAt(s)
}

// Same XYZ rotation order as the Three.js rig. Evaluate the Blender chain on the
// server without loading a rendering engine or trusting client-reported coordinates.
function rotate([x,y,z]:Vec,angles:Vec):Vec {
  const [a,b,c]=angles.map(n=>n*Math.PI/180) as Vec
  const i=x*Math.cos(c)-y*Math.sin(c), j=x*Math.sin(c)+y*Math.cos(c)
  const k=z*Math.cos(b)-i*Math.sin(b)
  return [i*Math.cos(b)+z*Math.sin(b), j*Math.cos(a)-k*Math.sin(a), j*Math.sin(a)+k*Math.cos(a)]
}
const add=(a:Vec,b:Vec):Vec=>[a[0]+b[0],a[1]+b[1],a[2]+b[2]]
export function anchorAt(role:Role,s:Swing) {
  const {height}=spec.presets.find(m=>m.role===role)!.bodyType
  const k=height/1.855
  const left=s.foot==='L'
  const {joints:j,lift}=rightPoseAt(left?{...s,side:-s.side,foot:'R'}:s)
  // Inverse walk from Ball.Anchor through Toe.R, Foot.R, LowerLeg.R, UpperLeg.R and Hips
  // matching exact MPFB2 anatomical bone offsets in tools/blender/rig.py (Y-up glTF coords).
  let v=rotate([0,0,.0975*k],j['Toe.R']!)
  v=rotate(add(v,[-.0044*k,-.0376*k,.1328*k]),j['Foot.R']!)
  v=rotate(add(v,[-.0536*k,-.4511*k,-.0220*k]),j['LowerLeg.R']!)
  v=rotate(add(v,[-.0397*k,-.4593*k,.0372*k]),j['UpperLeg.R']!)
  const [x,y,z]=rotate(add(v,[-.1107*k,-.0055*k,-.0102*k]),j.Hips!)
  return {x:left?-x:x,y:y+.9915*k+lift,z:z+.0067*k}
}
