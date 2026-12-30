import { access, readFile, readdir, stat } from 'node:fs/promises'
import { constants } from 'node:fs'
import { delimiter, join, resolve } from 'node:path'
import { z } from 'zod'

const configSchema = z.object({
  path: z.string().trim(),
  minVersion: z.string().regex(/^\d+\.\d+\.\d+$/),
  timeoutMs: z.number().int().min(1000).max(600000),
})
export type Config = z.infer<typeof configSchema>
type Candidate = { path: string; source: string }

export async function readConfig(): Promise<Config> {
  const raw = await readFile('blender.config.json', 'utf8')
  const config = configSchema.safeParse(JSON.parse(raw.replace(/^\uFEFF/, '')))
  if (!config.success) throw new Error('Kiểm tra path, minVersion và timeoutMs trong blender.config.json.')
  return config.data
}

async function subfolders(dir: string) {
  try {
    const items = await readdir(dir, { withFileTypes: true })
    return items.filter(item => item.isDirectory() && /^blender/i.test(item.name))
      .map(item => item.name).sort((a, b) => b.localeCompare(a, 'en', { numeric: true }))
  } catch {
    return []
  }
}

async function* candidates(config: Config): AsyncGenerator<Candidate> {
  const env = process.env
  if (env.BLENDER_PATH?.trim()) yield { path: env.BLENDER_PATH, source: 'BLENDER_PATH' }
  if (config.path) yield { path: config.path, source: 'blender.config.json' }
  const source = 'Tự phát hiện'
  if (process.platform === 'win32') {
    const roots = [env.ProgramFiles, env['ProgramFiles(x86)'], env.LOCALAPPDATA && join(env.LOCALAPPDATA, 'Programs')]
    for (const root of roots) {
      if (!root) continue
      const dir = join(root, 'Blender Foundation')
      for (const name of await subfolders(dir)) yield { path: join(dir, name, 'blender.exe'), source }
    }
    if (env['ProgramFiles(x86)']) {
      yield { path: join(env['ProgramFiles(x86)'], 'Steam/steamapps/common/Blender/blender.exe'), source }
    }
  } else if (process.platform === 'darwin') {
    for (const dir of ['/Applications', join(env.HOME ?? '/', 'Applications')]) {
      yield { path: join(dir, 'Blender.app/Contents/MacOS/Blender'), source }
      for (const name of await subfolders(dir)) yield { path: join(dir, name, 'Contents/MacOS/Blender'), source }
    }
  } else {
    for (const path of ['/usr/bin/blender', '/usr/local/bin/blender', '/snap/bin/blender', '/opt/blender/blender']) {
      yield { path, source }
    }
    for (const name of await subfolders('/opt')) yield { path: join('/opt', name, 'blender'), source }
  }
  for (const dir of (env.PATH ?? '').split(delimiter)) {
    if (dir) yield { path: join(dir, process.platform === 'win32' ? 'blender.exe' : 'blender'), source: 'PATH' }
  }
}

export async function findBlender(config: Config, warnings: string[]): Promise<Candidate> {
  for await (const candidate of candidates(config)) {
    const path = resolve(candidate.path.trim().replace(/^"|"$/g, ''))
    try {
      await access(path, constants.X_OK)
      if ((await stat(path)).isFile()) return { path, source: candidate.source }
    } catch { /* Continue with the next installation. */ }
    if (['BLENDER_PATH', 'blender.config.json'].includes(candidate.source)) {
      warnings.push(`${candidate.source} không trỏ đến file thực thi được: ${path}`)
    }
  }
  throw new Error(`Không tìm thấy Blender. Cài Blender ≥ ${config.minVersion} và đặt BLENDER_PATH trỏ đến file thực thi.`)
}
