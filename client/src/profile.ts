import { choices, type Skill } from '../../shared/skills.ts'
import { openDB, type DBSchema } from 'idb'
import { playerName } from '../../shared/protocol.ts'
import type { Role } from '../../shared/character.ts'

interface LocalData extends DBSchema {
  profile: { key: 'me'; value: { name: string; custom?:boolean; role?: Role } }
  settings: { key: 'audio' | 'wasd' | 'skill'; value: boolean | Skill }
}

async function openLocal() {
  try {
    return await openDB<LocalData>('san-phui', 1, {
      upgrade(db) {
        db.createObjectStore('profile')
        db.createObjectStore('settings')
      },
    })
  } catch {
    return undefined
  }
}

const database = openLocal()

export async function wasdSetting(value?: boolean) {
  try {
    const db = await database
    if (value !== undefined) await db?.put('settings',value,'wasd')
    return (await db?.get('settings','wasd')) === true
  } catch {
    return false
  }
}

export async function readProfile() {
  const fallback = { custom:false, name: 'Cầu thủ ' + (1 + Math.floor(Math.random() * 99)), audio: true, role: 'striker' as Role }
  try {
    const db = await database
    const saved = await db?.get('profile', 'me')
    const name = playerName.safeParse(saved?.name)
    return { custom:name.success && (saved?.custom ?? !/^Cầu thủ \d+$/.test(name.data)), name: name.success ? name.data : fallback.name, audio: (await db?.get('settings', 'audio')) !== false,
      role: saved?.role ?? fallback.role }
  } catch {
    return fallback
  }
}

export async function saveProfile(name: string, audio: boolean, role: Role, custom=true) {
  try {
    const db = await database
    if (!db) return false
    const tx = db.transaction(['profile', 'settings'], 'readwrite')
    await Promise.all([
      tx.objectStore('profile').put({ name, role, custom }, 'me'),
      tx.objectStore('settings').put(audio, 'audio'),
      tx.done,
    ])
    return true
  } catch {
    return false
  }
}

export async function practiceSkill(value?:Skill):Promise<Skill> {
  try {
    const db=await database
    if (value) await db?.put('settings',value,'skill')
    const saved=await db?.get('settings','skill')
    if (typeof saved==='string' && choices.includes(saved)) return saved
  } catch { /* Session-only selection when storage is unavailable. */ }
  return value??'speedBurst'
}
