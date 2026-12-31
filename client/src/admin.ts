import { cachePanel } from './modelCache.ts'
import type { BlenderReport } from '../../shared/blender.ts'
import { icon } from './icons.ts'

export function showAdmin(root: HTMLElement) {
  document.title = 'Quản trị LAN · Sân phủi Hà Nội'
  root.innerHTML = `
    <main class="admin panel">
      <a class="text-button" href="/">${icon('back')} Sảnh chính</a>
      <h1>Máy chủ LAN</h1>
      <div id="host-lan">Đang đo kết nối…</div>
      <small>Thông số cập nhật mỗi 2 giây. Nhịp mục tiêu 60 Hz. Số lượt bỏ qua tính từ lúc bật máy chủ.</small>
      <h2>Kiểm tra Blender</h2>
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
      <h3>Bộ nhớ đệm trên trình duyệt này</h3>
      <div id="admin-cache"><span></span> · <button class="text-button">Xóa cache 3D</button></div>
    </main>`
  void cachePanel(root.querySelector('#admin-cache')!)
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
  type Sample={now:number;rooms:number;matches:number;seats:number;clients:number;skipped:number;bytes:number;steps:number;simulationHz:number}
  let last:Sample|undefined
  const network=root.querySelector<HTMLElement>('#host-lan')!
  async function updateNetwork() {
    if (!root.isConnected || !network.isConnected) return
    if (!document.hidden) try {
      const response=await fetch('/api/lan',{cache:'no-store'})
      if(!response.ok) throw Error()
      const s:Sample=await response.json()
      const dt=last && s.now>last.now ? (s.now-last.now)/1000 : 0
      const rate=last && dt ? ((s.bytes-last.bytes)/dt/1024).toFixed(1)+' KiB/s':'…'
      const hz=last && dt ? Math.round((s.steps-last.steps)/dt)+' Hz':'…'
      const rows=[
        ['Phòng',s.rooms],['Đang đấu',s.matches],['Người trong phòng',s.seats],['Kết nối',s.clients],
        ['Nhịp máy chủ',hz],['Gửi trạng thái',rate],['Bỏ qua do nghẽn',s.skipped],
      ]
      network.replaceChildren(...rows.map(([key,value])=>{
        const item=document.createElement('div'),num=document.createElement('strong')
        num.textContent=String(value)
        item.append(num,String(key))
        return item
      }))
      last=s
    } catch {network.textContent='Chưa đọc được thông số LAN.'}
    window.setTimeout(updateNetwork,2000)
  }
  void updateNetwork()
}
