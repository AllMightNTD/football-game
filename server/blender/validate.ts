import { resolve } from 'node:path'
import { z } from 'zod'
import { clipNames, roles } from '../../shared/character.ts'
import { runProcess } from './bridge.ts'
import { readConfig } from './discover.ts'

const stats = z.object({
  file: z.string(),
  bones: z.number().int().min(58).max(59),
  vertices: z.number().int().positive(),
  maxInfluences: z.number().int().min(1).max(4),
  poseChecks: z.number().int().min(8),
  clips: z.literal(clipNames.length),
})

export async function validateRigs(executable: string, directory = 'assets/characters') {
  const { timeoutMs } = await readConfig()
  const log = await runProcess(executable, [
    '-b', '--factory-startup', '--python-exit-code', '1',
    '--python', resolve('tools/blender/validate_rig.py'), '--', '--models', resolve(directory),
  ], timeoutMs)
  const data = /^PHUI_RIG=(.+)$/m.exec(log.stdout)?.[1]
  if (log.timedOut) throw new Error('Hết thời gian kiểm tra khung xương.')
  if (!data || log.code !== 0) throw new Error((log.stdout + '\n' + log.stderr).slice(-2200))
  const results = z.array(stats).length(roles.length * 2).parse(JSON.parse(data))
  for (const role of roles) {
    const blend = results.find(r => r.file === role + '.blend')
    const glb = results.find(r => r.file === role + '.glb')
    if (!blend || !glb || blend.bones !== glb.bones || blend.poseChecks !== glb.poseChecks) {
      throw new Error('Sai cấu trúc khung xương giữa Blender và GLB của ' + role)
    }
  }
  return results
}
