import { AnimationMixer, type AnimationAction, type AnimationClip, type Object3D } from 'three'
import { clipNames, type AnimationSpec, type ClipName } from '../../shared/character.ts'

export const motionLabels: Record<ClipName, string> = {
  idle: 'Đứng nghỉ', run: 'Chạy', sprint: 'Nước rút', kick: 'Sút',
  pass: 'Chuyền', dive: 'Bay người', celebrate: 'Ăn mừng', hit: 'Va chạm',
}

// One mixer per rig. The same delta drives all players, including hidden mobile slots.
export function createMotion(body: Object3D, clips: AnimationClip[], spec: AnimationSpec) {
  const mixer = new AnimationMixer(body)
  const actions = new Map<ClipName, AnimationAction>()
  for (const name of clipNames) {
    const clip = clips.find(c => c.name === name)
    const settings = spec.clips[name]
    if (!clip || Math.abs(clip.duration * spec.fps - settings.frames) > .001) {
      throw new Error('Thiếu clip hoặc sai thời lượng của động tác ' + motionLabels[name])
    }
    actions.set(name, mixer.clipAction(clip).setEffectiveTimeScale(settings.speed))
  }
  let current: AnimationAction | undefined
  function stop() {
    mixer.stopAllAction()
    current = undefined
  }
  function play(name: ClipName, frame?: number, blend=false) {
    const next = actions.get(name)!
    if (current===next && blend) {
      next.paused=false
      next.time=(frame??0)/spec.fps
      return
    }
    if (frame !== undefined && !blend || current === next) stop()
    next.reset().setEffectiveWeight(1).play()
    if (current) next.crossFadeFrom(current, frame===undefined ? .14 : .075, false)
    next.time = (frame ?? 0) / spec.fps
    current = next
    mixer.update(0)
  }
  // Keep one live, paused action while charging. Mixer time still blends the joints.
  function pose(name:ClipName,frame:number,dt:number) {
    if (current!==actions.get(name)) play(name,frame,true)
    current!.paused=true
    current!.time=frame/spec.fps
    mixer.update(dt)
  }
  function advance(delta: number) {
    mixer.update(delta)
    return Math.floor((current?.time ?? 0) * spec.fps + .00001)
  }
  return { play, advance, stop, pose }
}
