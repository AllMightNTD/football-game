import { z } from 'zod'

const foot = z.enum(['L', 'R'])
const surface = z.enum(['inside', 'outside', 'toe', 'sole'])
const vec3 = z.tuple([z.number(), z.number(), z.number()])
const action = z.enum(['Idle', 'Dribble', 'SprintStart', 'SprintDribble', 'CutLeft', 'CutRight'])
export type Foot = z.infer<typeof foot>
export type Surface = z.infer<typeof surface>
export type Vec3 = z.infer<typeof vec3>
export type ActionId = z.infer<typeof action>

const rules: Record<ActionId, { loop: boolean, touches: Foot[], plants: Foot[] }> = {
  Idle: { loop: true, touches: [], plants: ['L', 'R'] },
  Dribble: { loop: true, touches: ['R', 'L'], plants: ['L', 'R'] },
  SprintStart: { loop: false, touches: ['R'], plants: ['L'] },
  SprintDribble: { loop: true, touches: ['R', 'L'], plants: ['L', 'R'] },
  CutLeft: { loop: false, touches: ['R'], plants: ['L'] },
  CutRight: { loop: false, touches: ['L'], plants: ['R'] },
}

const phase = z.number().min(0).lt(1)
const contact = z.strictObject({
  phase, foot, surface,
  shoe: vec3, // Character space at the marker, unlike the foot-local offsets below.
})
const footLock = z.strictObject({ foot, startPhase: phase, endPhase: z.number().min(0).max(1) })
const clipMeta = z.strictObject({
  schemaVersion: z.literal(1),
  clip: action,
  loop: z.boolean(),
  sourceFps: z.literal(60),
  startFrame: z.int(),
  endFrame: z.int(),
  referenceSpeedMps: z.number().nonnegative(),
  cycleDistanceM: z.number().nonnegative(),
  contacts: z.array(contact),
  footLocks: z.array(footLock),
})
const motion = z.strictObject({
  schemaVersion: z.literal(1),
  clips: z.record(action, clipMeta),
  offsets: z.record(foot, z.record(surface, vec3)),
})
export type Contact = z.infer<typeof contact>
export type ClipMeta = z.infer<typeof clipMeta>
export type MotionSet = z.infer<typeof motion>

export function phaseOf(frame: number, start: number, end: number): number {
  if (![frame, start, end].every(Number.isFinite) || end <= start) {
    throw new RangeError('Cần các frame hữu hạn và endFrame lớn hơn startFrame.')
  }
  return (frame - start) / (end - start)
}

function normalizeLocks(clip: ClipMeta) {
  const locks: ClipMeta['footLocks'] = []
  for (const [i, lock] of clip.footLocks.entries()) {
    const { foot, startPhase, endPhase } = lock
    const path = `clips.${clip.clip}.footLocks[${i}]`
    if (startPhase === endPhase || (!clip.loop && startPhase > endPhase)) {
      throw new Error(`${path}.endPhase không tạo thành khoảng trụ hợp lệ.`)
    }
    // The end marker at zero belongs to the seam, with no second fragment.
    const parts = startPhase < endPhase ? [lock] : [{ ...lock, endPhase: 1 }]
    if (startPhase > endPhase && endPhase > 0) parts.push({ ...lock, startPhase: 0 })
    for (const part of parts) {
      if (locks.some(l => l.foot === foot && l.startPhase < part.endPhase && part.startPhase < l.endPhase)) {
        throw new Error(`${path} trùng khoảng trụ của chân ${foot}.`)
      }
      locks.push(part)
    }
  }
  for (const side of rules[clip.clip].plants) {
    if (!locks.some(l => l.foot === side)) throw new Error(`clips.${clip.clip}.footLocks thiếu chân ${side}.`)
  }
  return locks
}

export function parseMotion(value: unknown): MotionSet {
  const result = motion.safeParse(value)
  if (!result.success) throw new Error(z.prettifyError(result.error))
  for (const id of action.options) {
    const clip = result.data.clips[id]
    const { loop, touches } = rules[id]
    const path = `clips.${id}`
    if (clip.clip !== id) throw new Error(`${path}.clip phải là ${id}.`)
    if (clip.loop !== loop) throw new Error(`${path}.loop phải là ${loop}.`)
    if (clip.endFrame <= clip.startFrame) throw new Error(`${path}.endFrame phải lớn hơn startFrame.`)
    if (loop && id !== 'Idle') {
      if (!clip.referenceSpeedMps) throw new Error(`${path}.referenceSpeedMps phải dương.`)
      if (!clip.cycleDistanceM) throw new Error(`${path}.cycleDistanceM phải dương.`)
    }
    if (clip.contacts.length !== touches.length) throw new Error(`${path}.contacts cần ${touches.length} mốc.`)
    for (const [i, touch] of clip.contacts.entries()) {
      if (touch.foot !== touches[i]) throw new Error(`${path}.contacts[${i}].foot phải là ${touches[i]}.`)
      if (i && touch.phase <= clip.contacts[i - 1]!.phase) {
        throw new Error(`${path}.contacts[${i}].phase phải lớn hơn pha trước.`)
      }
    }
    clip.footLocks = normalizeLocks(clip)
  }
  return result.data
}
