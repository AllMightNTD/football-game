import { createServer, type RequestListener, type Server } from 'node:http'
import { readFile, readdir } from 'node:fs/promises'
import { extname, join, resolve, sep } from 'node:path'
import { checkBlender, initialReport } from './blender/bridge.ts'
import { buildCharacters, digest } from './blender/characters.ts'
import { buildProps } from './blender/props.ts'
import { roles } from '../shared/character.ts'
import { attachNetwork, isHost } from './network.ts'

const mime: Record<string, string> = {
  '.html': 'text/html; charset=utf-8', '.css': 'text/css', '.js': 'text/javascript',
  '.png': 'image/png', '.webp': 'image/webp', '.svg': 'image/svg+xml', '.woff2': 'font/woff2', '.woff': 'font/woff',
  '.glb': 'model/gltf-binary', '.wasm': 'application/wasm', '.json': 'application/json',
}

const models = new Map<string, string>()
models.set('/models/hanoi.glb', resolve('assets/props/hanoi.glb'))
for (const name of ['catalog.json', ...roles.map(role => role + '.glb')]) {
  models.set('/models/' + name, resolve('assets/characters', name))
}
for (const file of ['draco_decoder.wasm', 'draco_wasm_wrapper.js', 'draco_decoder.js']) {
  models.set('/draco/' + file, resolve('node_modules/three/examples/jsm/libs/draco/gltf', file))
}

async function staticSite(): Promise<RequestListener> {
  const root = resolve('dist/client')
  const files = new Set((await readdir(root, { recursive: true })).map(p => '/' + p.split(sep).join('/')))
  return (req, res) => {
    const path = req.url?.split('?')[0] ?? ''
    const file = ['/', '/admin', '/characters', '/training'].includes(path) ? '/index.html' : path
    if (!files.has(file) || !mime[extname(file)]) {
      res.writeHead(404).end()
      return
    }
    void readFile(join(root, file)).then(data => {
      res.writeHead(200, {
        'Content-Type': mime[extname(file)]!,
        'Cache-Control': file.startsWith('/assets/') ? 'public, max-age=31536000, immutable' : 'no-cache',
      }).end(data)
    }, () => res.writeHead(404).end())
  }
}

async function devSite(server: Server) {
  const { createServer: createVite } = await import('vite')
  const vite = await createVite({
    configFile: resolve('client/vite.config.ts'),
    server: { middlewareMode: true, ws: { server, path: '/vite-hmr' } },
  })
  server.once('close', () => { void vite.close() })
  return vite.middlewares
}

export async function createApp(options: { dev: boolean; skipBlender: boolean; force?: boolean }) {
  let report = initialReport(options.skipBlender)
  let checking = false
  async function check(force = false) {
    if (checking) return
    checking = true
    report = initialReport(options.skipBlender)
    try {
      const result = options.skipBlender ? report : await checkBlender()
      result.characters = await buildCharacters(result, { force })
      result.props = await buildProps(result, force)
      console.log('[Sân]', result.props.message)
      report = result
      console.log(`[Blender] ${result.version ?? ''} ${result.message}`)
      console.log('[Model]', result.characters.message)
      for (const warning of result.warnings) console.warn(warning)
    } catch (error) {
      report.status = 'failed'
      report.message = String(error)
    } finally {
      checking = false
    }
  }
  const server = createServer()
  const site: RequestListener = options.dev ? await devSite(server) : await staticSite()
  const loadPair = async () => (await import('../scripts/build-dribble.ts')).readDribblePair('assets/cache/dribble')
  let pair: ReturnType<typeof loadPair> | undefined
  server.on('request', (req, res) => {
    const path = req.url?.split('?')[0]
    if (path === '/admin' || path === '/api/blender' || path === '/api/lan') {
      res.setHeader('Cache-Control', 'no-store')
      if (!isHost(req)) return res.writeHead(403).end('Open http://localhost on the host computer.')
    }
    if (path === '/api/lan') {
      if (req.method!=='GET') return res.writeHead(405).end()
      return res.writeHead(200,{'Content-Type':'application/json'}).end(JSON.stringify(wss.stats()))
    }
    if (path === '/api/blender') {
      if (req.method === 'POST') {
        if (req.headers.origin !== 'http://' + req.headers.host || req.headers['x-phui-check'] !== '1') {
          return res.writeHead(403).end()
        }
        if (!options.skipBlender) void check(req.headers['x-phui-rebuild'] === '1')
      } else if (req.method !== 'GET') return res.writeHead(405).end()
      return res.writeHead(200, { 'Content-Type': 'application/json' }).end(JSON.stringify(report))
    }
    if (req.method !== 'GET' && req.method !== 'HEAD') return res.writeHead(405).end()
    if (path === '/lab' || path?.startsWith('/lab/')) {
      res.setHeader('Cache-Control', 'no-store')
      if (!options.dev || (req.url !== '/lab/player.glb' && req.url !== '/lab/motion.json')) {
        return res.writeHead(404).end()
      }
      // Cache the whole generation, including concurrent requests. A failed lock can be retried.
      const file = req.url
      pair ??= loadPair()
      void pair.then(({ glb, motion }) => {
        res.writeHead(200, { 'Content-Type': mime[extname(file)]! }).end(file === '/lab/player.glb' ? glb : motion)
      }, () => {
        pair = undefined
        res.writeHead(503, { 'Content-Type': 'text/plain; charset=utf-8' })
          .end('Bộ chuyển động chưa sẵn sàng. Hãy đợi xuất xong hoặc chạy npm run build:dribble.')
      })
      return
    }
    const model = path && models.get(path)
    if (model) {
      // One manifest check covers the stadium and all three character files.
      const field=path==='/models/catalog.json'
        ? readFile(models.get('/models/hanoi.glb')!).then(digest,()=>undefined) : undefined
      void Promise.all([readFile(model),field]).then(([data,hash])=>{
        if (hash) res.setHeader('X-Field-Hash',hash)
        if (extname(model)==='.glb') res.setHeader('X-Model-Hash',digest(data))
        res.writeHead(200,{'Content-Type':mime[extname(model)]!,'Cache-Control':'no-cache'}).end(data)
      },()=>res.writeHead(404).end())
      return
    }
    site(req, res)
  })
  const wss = attachNetwork(server)
  server.once('listening', () => void check(options.force))
  return { server, wss }
}
