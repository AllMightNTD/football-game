/** The glTF joint names are also the lookup keys in Blender Pose Mode. */
export function jointParents(scarf: boolean) {
  const parents = new Map<string, string | null>([
    ['Root', null], ['Hips', 'Root'], ['Spine', 'Hips'], ['Chest', 'Spine'],
    ['Neck', 'Chest'], ['Head', 'Neck'], ['Ball.Anchor', 'Toe.R'],
  ])
  for (const side of ['.L', '.R']) {
    parents.set('Shoulder' + side, 'Chest')
    parents.set('UpperArm' + side, 'Shoulder' + side)
    parents.set('LowerArm' + side, 'UpperArm' + side)
    parents.set('Hand' + side, 'LowerArm' + side)
    parents.set('UpperLeg' + side, 'Hips')
    parents.set('LowerLeg' + side, 'UpperLeg' + side)
    parents.set('Foot' + side, 'LowerLeg' + side)
    parents.set('Toe' + side, 'Foot' + side)
  }
  if (scarf) parents.set('Scarf.Tail', 'Chest')
  return parents
}
