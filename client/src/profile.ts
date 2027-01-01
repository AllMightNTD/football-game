import type { CachedModel } from './modelCache.ts'
import { openDB, type IDBPDatabase, type DBSchema } from 'idb'
import { playerName } from '../../shared/protocol.ts'

export interface Profile {
  name: string
  custom: boolean
  audio: boolean
  wasd: boolean
}

interface LocalData extends DBSchema {
  assetCache: { key: string; value: CachedModel }
  profile: { key: 'me'; value: { name: string; custom?: boolean } }
  settings: { key: 'audio' | 'wasd'; value: boolean }
}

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
  }
  try {
    const db = await database
    const saved = await db?.get('profile', 'me')
    const parsed = playerName.safeParse(saved?.name)
    const audio = (await db?.get('settings', 'audio')) !== false
    const wasd = (await db?.get('settings', 'wasd')) === true
    return {
      custom: parsed.success && (saved?.custom ?? !/^(Cầu thủ|Player) \d+$/.test(parsed.data)),
      name: parsed.success ? parsed.data : fallback.name,
      audio,
      wasd,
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
    await Promise.all([
      tx.objectStore('profile').put({ name: next.name, custom: next.custom }, 'me'),
      tx.objectStore('settings').put(next.audio, 'audio'),
      tx.objectStore('settings').put(next.wasd, 'wasd'),
      tx.done,
    ])
    return true
  } catch {
    return false
  }
}
