import { checkBlender, initialReport } from '../server/blender/bridge.ts'
import { buildProps } from '../server/blender/props.ts'

const skip = process.argv.includes('--skip-blender')
const report = skip ? initialReport(true) : await checkBlender()
const result = await buildProps(report, process.argv.includes('--force-rebuild'))
console.log('[' + result.state + ']', result.message)
if (result.state === 'failed' || (!skip && result.state === 'fallback')) {
  console.error(report.stdout.slice(-1600), report.stderr)
  process.exitCode = 1
}
