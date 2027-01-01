import type { CachedModel } from './modelCache.ts'
import { openDB, type IDBPDatabase, type DBSchema } from 'idb'
import { playerName } from '../../shared/protocol.ts'
import type { AssistLevel, AutoSwitchMode } from '../../shared/tuning.ts'

export interface Profile {
  name: string
  custom: boolean
  audio: boolean
  wasd: boolean
  passAssist: AssistLevel
  shotAssist: AssistLevel
  autoSwitch: AutoSwitchMode
  overheadBar: boolean
}

type SettingKey = 'audio' | 'wasd' | 'passAssist' | 'shotAssist' | 'autoSwitch' | 'overheadBar'

interface LocalData extends DBSchema {
  assetCache: { key: string; value: CachedModel }
  profile: { key: 'me'; value: { name: string; custom?: boolean } }
  settings: { key: SettingKey; value: boolean | string }
}

const isAssist = (v: unknown): v is AssistLevel => v === 'auto' || v === 'semi' || v === 'manual'
const isSwitch = (v: unknown): v is AutoSwitchMode => v === 'auto' || v === 'manual'

function openLocal() {
  let blocked = false
  return new Promise<IDBPDatabase<LocalData> | undefined>(resolve => {
    const opening = openDB<LocalData>('san-phui', 2, {
      upgrade(db, old) {
        if (old < 1) {
          db.createObjectStore('profile')
          db.createObjectStore('settings')
        }
        if (old < 2) {
          if (!db.objectStoreNames.contains('assetCache')) db.createObjectStore('assetCache')
        }
      },
      blocked() { blocked = true; resolve(undefined) },
      blocking() { void opening.then(db => db.close()) },
    })
    void opening.then(db => { if (blocked) db.close(); else resolve(db) }, () => resolve(undefined))
  }).catch(() => undefined)
}
export const database = openLocal()

export async function readProfile(): Promise<Profile> {
  const fallback: Profile = {
    custom: false,
    name: 'Player ' + (1 + Math.floor(Math.random() * 99)),
    audio: true,
    wasd: false,
    passAssist: 'auto',
    shotAssist: 'auto',
    autoSwitch: 'auto',
    overheadBar: true,
  }
  try {
    const db = await database
    if (!db) return fallback
    const [saved, audio, wasd, passAssist, shotAssist, autoSwitch, overheadBar] = await Promise.all([
      db.get('profile', 'me'),
      db.get('settings', 'audio'),
      db.get('settings', 'wasd'),
      db.get('settings', 'passAssist'),
      db.get('settings', 'shotAssist'),
      db.get('settings', 'autoSwitch'),
      db.get('settings', 'overheadBar'),
    ])
    const parsed = playerName.safeParse(saved?.name)
    return {
      custom: parsed.success && (saved?.custom ?? !/^(Cầu thủ|Player) \d+$/.test(parsed.data)),
      name: parsed.success ? parsed.data : fallback.name,
      audio: audio !== false,
      wasd: wasd === true,
      passAssist: isAssist(passAssist) ? passAssist : 'auto',
      shotAssist: isAssist(shotAssist) ? shotAssist : 'auto',
      autoSwitch: isSwitch(autoSwitch) ? autoSwitch : 'auto',
      overheadBar: overheadBar !== false,
    }
  } catch {
    return fallback
  }
}

export async function saveProfile(patch: Partial<Profile>): Promise<boolean> {
  try {
    const db = await database
    if (!db) return false
    const current = await readProfile()
    const next: Profile = { ...current, ...patch }
    const tx = db.transaction(['profile', 'settings'], 'readwrite')
    const store = tx.objectStore('settings')
    await Promise.all([
      tx.objectStore('profile').put({ name: next.name, custom: next.custom }, 'me'),
      store.put(next.audio, 'audio'),
      store.put(next.wasd, 'wasd'),
      store.put(next.passAssist, 'passAssist'),
      store.put(next.shotAssist, 'shotAssist'),
      store.put(next.autoSwitch, 'autoSwitch'),
      store.put(next.overheadBar, 'overheadBar'),
      tx.done,
    ])
    return true
  } catch {
    return false
  }
}
