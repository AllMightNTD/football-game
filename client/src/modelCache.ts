import type { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js'
import { database } from './profile.ts'

export interface CachedModel {version:1;hash:string;created:number;data:ArrayBuffer}
const memory=new Map<string,CachedModel>()

async function valid(data:ArrayBuffer,hash:string) {
  if (!(data instanceof ArrayBuffer) || data.byteLength<12) return false
  const view=new DataView(data)
  if (view.getUint32(0,true)!==0x46546c67 || view.getUint32(4,true)!==2 ||
      view.getUint32(8,true)!==data.byteLength) return false
  // Web Crypto is optional on plain HTTP LAN addresses.
  if (hash && globalThis.crypto?.subtle) {
    const bytes=await crypto.subtle.digest('SHA-256',data)
    return Array.from(new Uint8Array(bytes),n=>n.toString(16).padStart(2,'0')).join('')===hash
  }
  return true
}

export async function loadModel(loader:GLTFLoader,name:string,hash:string) {
  const db=await database
  // GLTFLoader extracts its own buffer views before transferring Draco chunks.
  const parse=(data:ArrayBuffer)=>loader.parseAsync(data,'/models/')
  if (hash) {
    try {
      const item=memory.get(name) ?? await db?.get('assetCache',name)
      if (item?.version===1 && item.hash===hash && await valid(item.data,hash)) return await parse(item.data)
    } catch { /* Retry a broken cached model from the host once. */ }
  }
  const response=await fetch('/models/'+name+'.glb'+(hash?'?v='+encodeURIComponent(hash):''))
  if (!response.ok) throw Error('Không tải được mẫu '+name+'.')
  const data=await response.arrayBuffer()
  const received=response.headers.get('X-Model-Hash')
  if ((hash && received && received!==hash) || !await valid(data,hash)) {
    throw Error('Mẫu '+name+' đã thay đổi hoặc bị lỗi. Hãy tải lại trang.')
  }
  const result=await parse(data)
  if (hash) {
    const item:CachedModel={version:1,hash,created:Date.now(),data}
    memory.delete(name)
    try {
      if (db) await db.put('assetCache',item,name)
      else memory.set(name,item)
    } catch { memory.set(name,item) }
  }
  return result
}

export async function cachePanel(root:HTMLElement) {
  const label=root.querySelector('span')!, clear=root.querySelector('button')!
  clear.disabled=true
  const db=await database
  async function refresh() {
    try {
      const items=await db?.getAll('assetCache') ?? []
      const all=[...items,...memory.values()]
      const mb=all.reduce((n,v)=>n+v.data.byteLength,0)/1048576
      label.textContent=all.length+' mẫu 3D · '+mb.toFixed(1)+' MB'+(!db || memory.size?' · Lưu tạm':'')
      clear.disabled=!all.length
    } catch { label.textContent='Không đọc được bộ nhớ đệm.' }
  }
  clear.onclick=async()=>{
    clear.disabled=true
    try {
      await db?.clear('assetCache')
      memory.clear()
      await refresh()
    } catch { label.textContent='Không xóa được bộ nhớ đệm.'; clear.disabled=false }
  }
  await refresh()
}
