import { checkBlender, initialReport } from '../server/blender/bridge.ts'
import { buildCharacters } from '../server/blender/characters.ts'

const skip = process.argv.includes('--skip-blender')
const report = skip ? initialReport(true) : await checkBlender()
const result = await buildCharacters(report, { force: process.argv.includes('--force-rebuild') })
console.log('[' + result.state + ']', result.message)
for (const line of report.warnings) console.warn(line)
if (result.state === 'failed' || (!skip && result.state === 'fallback')) {
  if (report.stderr) console.error(report.stderr)
  if (report.stdout.includes('Traceback')) console.error(report.stdout.slice(-1800))
  process.exitCode = 1
}
