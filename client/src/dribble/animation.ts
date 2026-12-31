import { AnimationMixer, LoopOnce, PropertyBinding, type AnimationClip, type Object3D } from 'three'
import { DT } from '../../../shared/physics.ts'
import { advanceCursor, selectCursor, type Cursor } from '../../../shared/dribble/events.ts'
import type { Mode } from '../../../shared/dribble/intent.ts'
import type { ActionId, MotionSet } from '../../../shared/dribble/motion.ts'

const blendSeconds = { close: .1, normal: .14, sprint: .2 }
const idle = (): Readonly<Cursor> => Object.freeze({ action: 'Idle', cycles: 0, epoch: 0 })

export function makeAnimator(rig: Object3D, clips: AnimationClip[], set: MotionSet) {
  const mixer = new AnimationMixer(rig)
  const ids = Object.keys(set.clips) as ActionId[]
  const rates = {} as Record<ActionId, number> // cycles per second for planTouch
  if (clips.length !== ids.length) throw new Error('Số Action trong GLB và motion.json khác nhau.')
  const layers = ids.map(id => {
    const meta = set.clips[id], clip = clips.find(c => c.name === id)
    const duration = (meta.endFrame - meta.startFrame) / meta.sourceFps
    if (!clip || !clip.validate() || !(Math.abs(clip.duration - duration) < 1e-5)) {
      throw new Error('Thiếu Action hoặc sai thời lượng ' + id)
    }
    const action = mixer.clipAction(clip)
    if (!meta.loop) {
      action.setLoop(LoopOnce, 1)
      action.clampWhenFinished = true
    }
    return { id, meta, clip, action, from: 0 }
  })
  const byName = Object.fromEntries(layers.map(l => [l.id, l])) as Record<ActionId, typeof layers[number]>
  let cursor = idle(), elapsed = 0, duration = 0

  function reset() {
    mixer.stopAllAction()
    cursor = idle()
    duration = elapsed = 0
    for (const { id, action, clip } of layers) {
      action.setEffectiveWeight(id === 'Idle' ? 1 : 0)
      rates[id] = 1 / clip.duration
    }
    // Initialize the two render endpoints at the authored starting pose, without ticking the mixer.
    const { clip, action } = byName.Idle
    for (const track of clip.tracks) PropertyBinding.create(rig, track.name).setValue(track.values, 0)
    action.play()
  }
  reset()

  function select(id: ActionId, mode: Mode, phase: number, blendOverride?: number) {
    if (cursor.action === id) return
    cursor = Object.freeze(selectCursor(cursor, id, phase))
    // Reversing a fade must start from the actual mix, including a partially visible target.
    for (const layer of layers) layer.from = layer.action.getEffectiveWeight()
    const { action, clip } = byName[id]
    action.reset().play()
    action.time = phase * clip.duration
    duration = blendOverride ?? blendSeconds[mode]
    elapsed = 0
  }

  function rateAt(id: ActionId, speed: number) {
    const { meta, clip } = byName[id]
    return (meta.loop && id !== 'Idle' ? speed / meta.referenceSpeedMps : 1) / clip.duration
  }

  function step(speed: number, fixedRate?: number) {
    elapsed += DT
    const progress = elapsed >= duration - 1e-9 ? 1 : elapsed / duration
    for (const { id, action, clip, from } of layers) {
      rates[id] = fixedRate !== undefined && id === cursor.action ? fixedRate / clip.duration : rateAt(id, speed)
      if (!action.isScheduled()) continue
      action.setEffectiveTimeScale(rates[id] * clip.duration)
      const weight = from * (1 - progress) + (cursor.action === id ? progress : 0)
      action.setEffectiveWeight(weight)
      if (!weight) action.stop()
    }
    const { action, meta, clip } = byName[cursor.action]
    const { hits, next } = advanceCursor(cursor, DT, clip.duration, action.timeScale, meta)
    mixer.update(DT)
    cursor = Object.freeze(next)
    return hits
  }

  function entryPhase(id: ActionId) {
    const { action, clip, meta } = byName[id]
    // A quick reversal rejoins a loop still in the blend at its current phase.
    if (action.isScheduled()) return action.time / clip.duration
    const source = set.clips[cursor.action].footLocks
    const phase = cursor.cycles % 1
    const distance = (p: number) => Math.min(Math.abs(p - phase), 1 - Math.abs(p - phase))
    const nearest = source.reduce((a, b) => distance(a.startPhase) <= distance(b.startPhase) ? a : b)
    return meta.footLocks.find(l => l.foot === nearest.foot)?.startPhase ?? 0
  }

  function dispose() {
    mixer.stopAllAction()
    mixer.uncacheRoot(rig)
  }

  return { select, step, entryPhase, reset, get cursor() { return cursor }, rates, rateAt, dispose,
    get blending() { return elapsed < duration - 1e-9 },
  }
}
