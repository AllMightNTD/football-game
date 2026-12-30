import { createApp } from './http.ts'
import { lanUrls } from './network.ts'

const args = process.argv.slice(2)
const port = Number(process.env.PORT ?? 3000)
if (!Number.isInteger(port) || port < 1 || port > 65535) throw new Error('PORT phải nằm trong khoảng 1–65535.')
const skipBlender = args.includes('--skip-blender')
const { server, wss } = await createApp({
  dev: args.includes('--dev'), skipBlender, force: args.includes('--force-rebuild'),
})
server.on('error', (error: NodeJS.ErrnoException) => {
  console.error(error.code === 'EADDRINUSE' ? `Cổng ${port} đang được dùng. Đặt biến PORT để đổi cổng.` : error)
  process.exit(1)
})
server.listen(port, '0.0.0.0', () => {
  console.log(`\nSÂN PHỦI HÀ NỘI · 3v3\nMáy chủ: http://localhost:${port}\nBlender: http://localhost:${port}/admin`)
  const urls = lanUrls(port)
  for (const url of urls) console.log('LAN:     ' + url)
  if (!urls.length) console.warn('Chưa có địa chỉ LAN IPv4. Hãy kết nối Wi-Fi hoặc Ethernet.')
  if (skipBlender) console.log('[Blender] Đã bỏ qua kiểm tra.')
})

function shutdown() {
  for (const client of wss.clients) client.terminate()
  server.close()
}
process.once('SIGINT', shutdown)
process.once('SIGTERM', shutdown)
