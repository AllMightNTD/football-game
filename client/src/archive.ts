import { database } from './profile.ts'
import { encode,KEEP_MATCHES,KEEP_REPLAYS,type MatchInfo,type Recording,type Recorder } from './recording.ts'

type Item={info:MatchInfo;file?:Recording}
const temporary=new Map<string,Item>()
const pending=new Map<string,Promise<boolean>>()
const recent=(a:MatchInfo,b:MatchInfo)=>b.created-a.created

export function expired(matches:MatchInfo[],keys:string[]) {
  const saved=new Set(keys)
  const keep=matches.slice().sort(recent).slice(0,KEEP_MATCHES)
  const ids=new Set(keep.map(m=>m.id))
  const files=new Set(keep.filter(m=>saved.has(m.id)).slice(0,KEEP_REPLAYS).map(m=>m.id))
  return {matches:matches.filter(m=>!ids.has(m.id)).map(m=>m.id),replays:keys.filter(k=>!files.has(k))}
}

async function write(item:Item) {
  const db=await database
  if (!db) return false
  const tx=db.transaction(['matches','replays'],'readwrite')
  const matches=tx.objectStore('matches'), replays=tx.objectStore('replays')
  // Delete old files and insert the new one atomically, without fetching older blobs.
  try {
    const [rows,keys]=await Promise.all([matches.getAll(),replays.getAllKeys()])
    const {info,file}=item
    const remove=expired([...rows.filter(m=>m.id!==info.id),info],file?[...keys,info.id]:keys)
    await Promise.all([
      matches.put(info,info.id),file && replays.put(file,info.id),
      ...remove.matches.map(k=>matches.delete(k)),...remove.replays.map(k=>replays.delete(k)),tx.done,
    ])
    return true
  } catch { await tx.done.catch(()=>{}); return false }
}

export function saveMatch(saved:NonNullable<ReturnType<Recorder['finish']>>) {
  const {info,body}=saved
  const job=(async()=>{
    const item:Item={info,file:body && await encode(body)}
    if (await write(item).catch(()=>false)) return true
    // Quota failures should still allow playback until the page is closed.
    temporary.set(info.id,item)
    const remove=expired([...temporary.values()].map(m=>m.info),[...temporary.keys()])
    for (const key of remove.matches) temporary.delete(key)
    for (const key of remove.replays) if (temporary.has(key)) temporary.get(key)!.file=undefined
    if (item.file) await write({info}).catch(()=>false)
    return false
  })().finally(()=>pending.delete(info.id))
  pending.set(info.id,job)
  return job
}

export async function library() {
  await Promise.all(pending.values())
  const db=await database
  let rows:MatchInfo[]=[], keys:string[]=[], offline=!db
  try {
    if (db) {
      const tx=db.transaction(['matches','replays'])
      const result=await Promise.all([tx.objectStore('matches').getAll(),tx.objectStore('replays').getAllKeys(),tx.done])
      rows=result[0]
      keys=result[1]
    }
  } catch { offline=true }
  const all=new Map(rows.map(m=>[m.id,m]))
  const files=new Set(keys)
  for (const [key,item] of temporary) {
    all.set(key,item.info)
    if (item.file) files.add(key)
  }
  return {matches:[...all.values()].sort(recent).slice(0,KEEP_MATCHES),files,offline:offline||!!temporary.size}
}
export async function replayFile(id:string) {
  await pending.get(id)
  return temporary.get(id)?.file ?? (await database)?.get('replays',id)
}
