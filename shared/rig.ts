/** The glTF joint names are also the lookup keys in Blender Pose Mode (58 anatomical bones). */
export const FINGERS = ['Thumb', 'Index', 'Middle', 'Ring', 'Pinky'] as const
export const PHALANGES = ['1', '2', '3'] as const

export function jointParents(scarf: boolean) {
  const parents = new Map<string, string | null>([
    ['Root', null],
    ['Hips', 'Root'],
    ['Spine', 'Hips'],
    ['Spine1', 'Spine'],
    ['Spine2', 'Spine1'],
    ['Chest', 'Spine2'],
    ['Neck', 'Chest'],
    ['Head', 'Neck'],
    ['Jaw', 'Head'],
    ['Eye.L', 'Head'],
    ['Eye.R', 'Head'],
    ['Ball.Anchor', 'Toe.R'],
  ])
  for (const side of ['.L', '.R']) {
    parents.set('Shoulder' + side, 'Chest')
    parents.set('UpperArm' + side, 'Shoulder' + side)
    parents.set('LowerArm' + side, 'UpperArm' + side)
    parents.set('Hand' + side, 'LowerArm' + side)
    for (const finger of FINGERS) {
      parents.set(finger + '1' + side, 'Hand' + side)
      parents.set(finger + '2' + side, finger + '1' + side)
      parents.set(finger + '3' + side, finger + '2' + side)
    }
    parents.set('UpperLeg' + side, 'Hips')
    parents.set('LowerLeg' + side, 'UpperLeg' + side)
    parents.set('Foot' + side, 'LowerLeg' + side)
    parents.set('Toe' + side, 'Foot' + side)
  }
  if (scarf) parents.set('Scarf.Tail', 'Chest')
  return parents
}
