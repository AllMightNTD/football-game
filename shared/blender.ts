import type { BuildStatus } from './character.ts'

export interface BlenderReport {
  status: 'checking' | 'ok' | 'failed' | 'skipped'
  message: string
  minVersion: string
  path?: string
  source?: string
  version?: string
  checkedAt?: string
  elapsedMs?: number
  stdout: string
  stderr: string
  warnings: string[]
  characters?: BuildStatus
  props?: BuildStatus
}
