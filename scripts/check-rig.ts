import { checkBlender } from '../server/blender/bridge.ts'
import { validateRigs } from '../server/blender/validate.ts'

try {
  const blender = await checkBlender()
  if (blender.status !== 'ok' || !blender.path) throw new Error(blender.message)
  const results = await validateRigs(blender.path)
  console.table(results)
  const checks = results.reduce((sum, result) => sum + result.poseChecks, 0)
  const clips = results.reduce((sum, result) => sum + result.clips, 0)
  console.log(`[OK] ${results.length} tệp hợp lệ, ${checks} phép thử biến dạng và ${clips} lượt kiểm tra clip đạt.`)
} catch (error) {
  console.error(error instanceof Error ? error.message : String(error))
  process.exitCode = 1
}
