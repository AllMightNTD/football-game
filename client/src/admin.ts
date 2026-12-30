import type { BlenderReport } from '../../shared/blender.ts'
import { icon } from './icons.ts'

export function showAdmin(root: HTMLElement) {
  document.title = 'Kiểm tra Blender · Sân phủi Hà Nội'
  root.innerHTML = `
    <main class="admin panel">
      <a class="text-button" href="/">${icon('back')} Sảnh chính</a>
      <h1>Kiểm tra Blender</h1>
      <p class="report" role="status"></p>
      <dl></dl>
      <h3>Nhân vật 3D</h3>
      <p class="build"></p>
      <a class="text-button" href="/characters">${icon('users')} Xem đội hình ${icon('arrow')}</a>
      <h3>Sân tập 3v3</h3>
      <p class="pitch-report"></p>
      <a class="text-button" href="/training">${icon('play')} Vào sân tập ${icon('arrow')}</a>
      <div class="row">
      <button class="primary" disabled>${icon('retry')} Kiểm tra lại</button>
      <button class="secondary" disabled>Dựng lại cầu thủ và sân</button>
      </div>
      <details><summary>Nhật ký Blender</summary><pre></pre></details>
    </main>`
  const button = root.querySelector('button')!
  const rebuild = root.querySelector<HTMLButtonElement>('.secondary')!
  const build = root.querySelector<HTMLElement>('.build')!
  const status = root.querySelector('p')!
  const log = root.querySelector('pre')!
  const info = root.querySelector('dl')!
  async function refresh(method = 'GET', force = false) {
    button.disabled = rebuild.disabled = true
    try {
      const response = await fetch('/api/blender', {
        method, headers: { 'X-Phui-Check': '1', 'X-Phui-Rebuild': force ? '1' : '0' },
      })
      if (!response.ok) throw new Error('Chỉ truy cập được từ localhost trên máy chủ.')
      const data: BlenderReport = await response.json()
      status.dataset.status = data.status
      status.textContent = data.message + (data.status === 'failed' ? ' Sảnh LAN vẫn dùng được.' : '')
      info.replaceChildren()
      const values = {
        'Phiên bản': data.version,
        'Yêu cầu tối thiểu': data.minVersion,
        'Nguồn': data.source,
        'Đường dẫn': data.path,
        'Lần kiểm tra': data.checkedAt && new Date(data.checkedAt).toLocaleString('vi-VN'),
        'Thời gian chạy': data.elapsedMs !== undefined ? data.elapsedMs + ' ms' : undefined,
      }
      for (const [title, value] of Object.entries(values)) {
        if (!value) continue
        const dt = document.createElement('dt')
        dt.textContent = title
        const dd = document.createElement('dd')
        dd.textContent = value
        info.append(dt, dd)
      }
      log.textContent = [...data.warnings, data.stdout, data.stderr].filter(Boolean).join('\n') || 'Chưa có log.'
      const models = data.characters
      build.textContent = (models?.message ?? 'Đang kiểm tra model…')
        + (models?.builtAt ? ' Lần dựng gần nhất lúc ' + new Date(models.builtAt).toLocaleString('vi-VN') : '')
      build.dataset.status = models?.state ?? 'checking'
      root.querySelector('.pitch-report')!.textContent = data.props?.message ?? 'Đang kiểm tra sân…'
      button.disabled = rebuild.disabled = data.status === 'skipped' || data.status === 'checking'
      if (data.status === 'checking') window.setTimeout(() => void refresh(), 750)
    } catch (error) {
      status.textContent = error instanceof Error ? error.message : 'Không kết nối được máy chủ.'
      button.disabled = false
    }
  }
  button.onclick = () => void refresh('POST')
  rebuild.onclick = () => void refresh('POST', true)
  void refresh()
}
