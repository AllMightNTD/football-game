import { createHash } from 'node:crypto'
import { copyFile, mkdir, readFile, writeFile } from 'node:fs/promises'
import { roles,type CharacterCatalog } from '../shared/character.ts'

// Only runtime files are public. Blender projects, logs and source maps stay local.
const target='dist/cloudflare'
const catalog:CharacterCatalog=JSON.parse(await readFile('assets/characters/catalog.json','utf8'))
const headers=[
  '/*','  X-Content-Type-Options: nosniff','  Referrer-Policy: same-origin',
  '/assets/*','  Cache-Control: public, max-age=31536000, immutable',
]
await mkdir(target+'/models',{recursive:true})
await mkdir(target+'/draco',{recursive:true})
for (const role of [...roles,'hanoi']) {
  const data=await readFile('assets/'+(role==='hanoi'?'props':'characters')+'/'+role+'.glb')
  const hash=createHash('sha256').update(data).digest('hex')
  if (role==='hanoi') {
    headers.push('/models/catalog.json','  Cache-Control: no-cache','  X-Field-Hash: '+hash)
  } else if (catalog.models.find(m=>m.role===role)?.sha256!==hash) {
    throw Error('GLB không khớp với catalog.json · '+role)
  }
  headers.push('/models/'+role+'.glb','  Content-Type: model/gltf-binary','  X-Model-Hash: '+hash)
  await writeFile(target+'/models/'+role+'.glb',data)
}
await copyFile('assets/characters/catalog.json',target+'/models/catalog.json')
for (const file of ['draco_decoder.wasm','draco_wasm_wrapper.js','draco_decoder.js']) {
  await copyFile('node_modules/three/examples/jsm/libs/draco/gltf/'+file,target+'/draco/'+file)
}
// Publish only the immutable commit ID. Never expose build credentials or branch data.
const commit=process.env.WORKERS_CI_COMMIT_SHA ?? process.env.GITHUB_SHA
if (commit && /^[a-f0-9]{40}$/i.test(commit)) {
  headers.push('/release.json','  Cache-Control: no-store')
  await writeFile(target+'/release.json',JSON.stringify({commit})+'\n')
}
await writeFile(target+'/_headers',headers.join('\n')+'\n')
console.log('Cloudflare assets ready in '+target)
