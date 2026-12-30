import { describe, expect, it, vi } from 'vitest'
import { checkBlender, meetsMinimum, parseProbe, parseVersion, runProcess } from '../server/blender/bridge.ts'
import * as discovery from '../server/blender/discover.ts'

describe('Blender bridge', () => {
  it('prefers BLENDER_PATH, then config, and reports unusable overrides', async () => {
    const config = { path: process.execPath, minVersion: '4.0.0', timeoutMs: 5000 }
    const warnings: string[] = []
    try {
      vi.stubEnv('BLENDER_PATH', process.execPath)
      expect((await discovery.findBlender(config, warnings)).source).toBe('BLENDER_PATH')
      vi.stubEnv('BLENDER_PATH', './missing-executable-for-test')
      expect((await discovery.findBlender(config, warnings)).source).toBe('blender.config.json')
      expect(warnings[0]).toContain('BLENDER_PATH')
    } finally {
      vi.unstubAllEnvs()
    }
  })

  it('returns a warning report instead of stopping the server if Blender is missing', async () => {
    const missing = vi.spyOn(discovery, 'findBlender').mockRejectedValue(new Error('Không tìm thấy Blender'))
    try {
      const result = await checkBlender()
      expect(result.status).toBe('failed')
      expect(result.message).toContain('Không tìm thấy Blender')
    } finally {
      missing.mockRestore()
    }
  })
  it('parses Blender versions, including abbreviated versions and build logs', () => {
    expect(parseVersion('startup\r\nBlender 4.2.3 LTS\r\nbuild hash: 123')).toBe('4.2.3')
    expect(parseVersion('Blender 5.3')).toBe('5.3.0')
    expect(() => parseVersion('Python 3.11')).toThrow()
    expect(meetsMinimum('4.0.0', '4.0.0')).toBe(true)
    expect(meetsMinimum('4.10.0', '4.9.1')).toBe(true)
    expect(meetsMinimum('3.6.20', '4.0.0')).toBe(false)
  })

  it('accepts only a complete, successful bpy probe', () => {
    const data = { version: '5.3.1', background: true, vertices: 8, fps: 24, gltf: true }
    const log = 'Info: test\r\nPHUI_PROBE=' + JSON.stringify(data) + '\r\nBlender quit'
    expect(parseProbe(log)).toEqual(data)
    expect(() => parseProbe(log.replace('"gltf":true', '"gltf":false'))).toThrow()
    expect(() => parseProbe('Blender quit')).toThrow()
  })

  it('captures both output streams and the exit code', async () => {
    const result = await runProcess(process.execPath, ['-e', 'console.log("out");console.error("err");process.exitCode=7'], 3000)
    expect(result).toMatchObject({ code: 7, timedOut: false })
    expect(result.stdout.trim()).toBe('out')
    expect(result.stderr.trim()).toBe('err')
  })

  it('kills stalled processes on timeout', async () => {
    const result = await runProcess(process.execPath, ['-e', 'setInterval(()=>{},1000)'], 100)
    expect(result.timedOut).toBe(true)
  })
})
