import { spawn } from 'node:child_process'
import { resolve } from 'node:path'
import { z } from 'zod'
import type { BlenderReport } from '../../shared/blender.ts'
import { findBlender, readConfig } from './discover.ts'

interface RunLog {
  stdout: string
  stderr: string
  code: number | null
  timedOut: boolean
}

export function runProcess(executable: string, args: string[], timeoutMs: number): Promise<RunLog> {
  return new Promise((accept, reject) => {
    const child = spawn(executable, args, {
      windowsHide: true, shell: false, stdio: ['ignore', 'pipe', 'pipe'],
      env: {
        ...process.env, PYTHONIOENCODING: 'utf-8',
        BLENDER_USER_RESOURCES: resolve('assets/cache/blender'),
      },
    })
    const log: RunLog = { stdout: '', stderr: '', code: null, timedOut: false }
    const timer = setTimeout(() => {
      log.timedOut = true
      child.kill('SIGKILL')
    }, timeoutMs)
    for (const channel of ['stdout', 'stderr'] as const) {
      child[channel].setEncoding('utf8').on('data', (part: string) => {
        log[channel] = (log[channel] + part).slice(-65536)
      })
    }
    child.once('error', error => {
      clearTimeout(timer)
      reject(error)
    })
    child.once('close', code => {
      clearTimeout(timer)
      accept({ ...log, code })
    })
  })
}

export function parseVersion(log: string): string {
  const version = /^Blender\s+(\d+\.\d+(?:\.\d+)?)/im.exec(log)?.[1]
  if (!version) throw new Error('Không đọc được phiên bản từ blender --version.')
  return version.split('.').length === 2 ? version + '.0' : version
}

export function meetsMinimum(version: string, minimum: string): boolean {
  const actual = version.split('.').map(Number)
  const required = minimum.split('.').map(Number)
  for (let i = 0; i < 3; i++) {
    const difference = (actual[i] ?? 0) - (required[i] ?? 0)
    if (difference) return difference > 0
  }
  return true
}

const probe = z.object({
  version: z.string(), background: z.literal(true), vertices: z.literal(8),
  fps: z.literal(24), gltf: z.literal(true),
})

export function parseProbe(log: string) {
  const result = /^PHUI_PROBE=(.+)$/m.exec(log)?.[1]
  if (!result) throw new Error('Thiếu kết quả PHUI_PROBE trong log Blender.')
  return probe.parse(JSON.parse(result))
}

export function initialReport(skip: boolean): BlenderReport {
  return {
    status: skip ? 'skipped' : 'checking',
    message: skip ? 'Đã bỏ qua kiểm tra theo cờ --skip-blender.' : 'Đang kiểm tra Blender…',
    stdout: '', stderr: '', warnings: [], minVersion: '',
  }
}

export async function checkBlender(): Promise<BlenderReport> {
  const report = initialReport(false)
  const start = Date.now()
  try {
    const config = await readConfig()
    report.minVersion = config.minVersion
    const installed = await findBlender(config, report.warnings)
    Object.assign(report, installed)
    const run = async (args: string[]) => {
      const log = await runProcess(installed.path, args, config.timeoutMs)
      report.stdout += log.stdout
      report.stderr += log.stderr
      const combined = log.stdout + '\n' + log.stderr
      report.warnings.push(...combined.split(/\r?\n/).filter(line => /\bwarn(ing)?\b/i.test(line)))
      if (log.timedOut) throw new Error(`Blender vượt quá thời gian chờ ${config.timeoutMs} ms.`)
      if (log.code !== 0) throw new Error(`Blender dừng với mã ${log.code}. Xem log để biết chi tiết.`)
      return combined
    }
    report.version = parseVersion(await run(['--version']))
    if (!meetsMinimum(report.version, config.minVersion)) {
      throw new Error(`Blender ${report.version} quá cũ. Cài bản ≥ ${config.minVersion} và cập nhật BLENDER_PATH.`)
    }
    const result = parseProbe(await run([
      '-b', '--factory-startup', '--python-exit-code', '1', '--python', resolve('tools/blender/probe.py'),
    ]))
    if (result.version !== report.version) throw new Error('Phiên bản bpy không khớp với blender --version.')
    report.status = 'ok'
    report.message = 'Headless thành công · bpy tạo khối 8 đỉnh · 24 FPS · có bộ xuất glTF.'
  } catch (error) {
    report.status = 'failed'
    report.message = error instanceof Error ? error.message : String(error)
  }
  report.elapsedMs = Date.now() - start
  report.checkedAt = new Date().toISOString()
  return report
}
