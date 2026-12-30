import { checkBlender } from '../server/blender/bridge.ts'

const result = await checkBlender()
if (process.argv.includes('--json')) {
  console.log(JSON.stringify(result, null, 2))
} else {
  if (result.path) console.log(`${result.source}: ${result.path}`)
  if (result.version) console.log(`Blender ${result.version} (tối thiểu ${result.minVersion})`)
  for (const warning of result.warnings) console.warn(warning)
  if (result.status !== 'ok' || process.argv.includes('--verbose')) {
    console.log(result.stdout)
    if (result.stderr) console.error(result.stderr)
  }
  console.log(`[${result.status.toUpperCase()}] ${result.message} (${result.elapsedMs} ms)`)
}
if (result.status !== 'ok') process.exitCode = 1
