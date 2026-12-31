import { Recorder } from './recording.ts'
import { saveMatch } from './archive.ts'
import { openLibrary, closeLibrary } from './library.ts'
import { options } from './skillHud.ts'
import { skills, type Skill } from '../../shared/skills.ts'
import { CAPACITY, ROOM_CODE, SLOT_ORDER, playerName, type RoomState } from '../../shared/protocol.ts'
import { LanSession } from './sync.ts'
import { icon } from './icons.ts'
import { clickSound, drawSignal } from './hud.ts'
import { readProfile, saveProfile } from './profile.ts'
import { LobbyLink, cloud, networkLabel } from './socket.ts'
import { OUTFIELD, type Difficulty } from '../../shared/tuning.ts'

const template = `
  <header>
    <button id="profile" class="glass" aria-label="Đổi tên cầu thủ">
      <span class="avatar"><canvas width="120" height="120"></canvas></span>
      <strong></strong>${icon('edit')}
    </button>
    <div class="tools">
      <button id="status" class="glass" aria-label="Trạng thái kết nối ${networkLabel}">
        <canvas width="40" height="40"></canvas><b>Đang kết nối</b><span></span>
      </button>
      <button id="sound" class="glass square" aria-label="Âm thanh"></button>
      <button id="screen" class="glass square" aria-label="Toàn màn hình">${icon('full')}</button>
    </div>
  </header>
  <main class="stage">
    <section id="home">
      <div class="brand">
        <div class="eyebrow"><b>3V3</b> BÓNG ĐÁ ĐƯỜNG PHỐ</div>
        <h1><img src="/title.svg" alt="Sân phủi Hà Nội"/></h1>
      </div>
      <div class="actions">
        <button class="action create" id="create" disabled>
          <span>${icon('plus')} Tạo phòng ${icon('arrow')}</span>
        </button>
        <button class="action join" id="join" disabled>
          <span>${icon('users')} Vào phòng ${icon('arrow')}</span>
        </button>
        <a class="train-link" href="/training">${icon('play')} Sân tập 3v3</a>
      </div>
    </section>
    <section id="room" class="panel" hidden>
      <div class="room-head"><span>Phòng chờ 3v3</span><b id="count"></b></div>
      <div class="code-line">
        <button id="code" title="Sao chép mã phòng"></button>
        <button id="invite" class="text-button">${icon('share')} Mời bạn</button>
      </div>
      <div class="lineup-guide"><strong>Chọn vị trí</strong>
        <label>Thủ môn AI <select id="difficulty"><option value="easy">Dễ</option><option value="normal">Vừa</option><option value="hard">Khó</option></select></label>
        <label>Kỹ năng <select id="room-skill">${options}</select></label></div>
      <div class="team-head"><span>Đội đỏ →</span><span>← Đội xanh</span></div>
      <ol id="roster" aria-label="Đội hình"></ol>
      <div id="swap-box" hidden>
        <span role="status"></span>
        <button class="secondary" id="decline">Từ chối</button>
        <button class="primary" id="accept">Đồng ý</button>
      </div>
      <p id="seat-guide">Chọn ô trống để vào đội hoặc chọn người chơi để đề nghị đổi chỗ.</p>
      <p id="room-tip" role="status"></p>
      <div class="row">
        <button class="secondary" id="leave">${icon('back')} Rời phòng</button>
        <button class="primary" id="ready"></button>
        <button class="primary" id="start" hidden>${icon('play')} Bắt đầu</button>
      </div>
    </section>
  </main>
  <footer>
    <a id="characters" class="text-button" href="/characters">${icon('users')} Đội hình</a>
    <button id="history" class="text-button" aria-label="Lịch sử thi đấu">${icon('history')} <span>Lịch sử</span></button>
    <button id="help" class="text-button">${icon('help')} Hướng dẫn</button>
    <button id="lan" class="text-button" aria-label="Địa chỉ ${networkLabel}">${icon('lan')} <span>${cloud?'Chia sẻ game':'Địa chỉ LAN'}</span></button>
    <a id="admin" class="text-button" href="/admin" rel="noopener" target="_blank" aria-label="Blender" hidden>${icon('cube')} Blender</a>
  </footer>
  <dialog aria-labelledby="modal-title" class="panel">
    <button id="close" class="square" aria-label="Đóng">${icon('close')}</button>
    <h2 id="modal-title"></h2>
    <div id="content"></div>
    <p id="error" role="alert"></p>
  </dialog>
  <div id="toast" hidden role="status"></div>`

const errors = {
  invalid: 'Kiểm tra lại tên cầu thủ và mã phòng.',
  missing: 'Không tìm thấy phòng. Hãy kiểm tra lại mã.',
  full: 'Phòng đã đủ 6 người.',
  expired: 'Đã hết thời gian giữ chỗ. Hãy vào lại phòng.',
  busy: 'Máy chủ đã hết mã phòng. Vui lòng thử lại sau.',
  playing: 'Phòng đang thi đấu. Hãy đợi chủ phòng kết thúc trận.',
  unavailable: 'Vị trí hoặc yêu cầu đổi chỗ đã thay đổi. Hãy chọn lại.',
  notReady: 'Chủ phòng có thể bắt đầu khi mọi người đã sẵn sàng.',
}

export async function showLobby(root: HTMLElement) {
  root.innerHTML = template
  const get = <T extends HTMLElement = HTMLElement>(selector: string) => root.querySelector<T>(selector)!
  const button = (id: string) => get<HTMLButtonElement>('#' + id)
  const dialog = get<HTMLDialogElement>('dialog')
  const content = get('#content')
  const status = button('status')
  const profile = await readProfile()
  const link = new LobbyLink()
  let urls: string[] = []
  let selectedUrl = ''
  let userId = ''
  let room: RoomState | undefined
  let connected = false
  let toastTimer = 0
  let pending = false
  let session: LanSession | undefined
  let lastPing: number | undefined
  let recording:Recorder|undefined
  let starters:string[]=[]
  button('history').onclick=openLibrary

  function saveLan() {
    if (!session || !recording) return
    const {slot,room,match}=session
    const saved=recording.finish({id:match+'-'+slot,slot,names:starters,room:room.code})
    recording=undefined
    if (saved) void saveMatch(saved).then(ok=>{
      if (!ok && !session) notice('Lịch sử chỉ lưu tạm trong trang này.')
    })
  }

  function updateMatch(next?: RoomState) {
    if (session && session.match !== next?.match?.id) {
      saveLan()
      session.abort.abort()
      session = undefined
      document.body.classList.remove('training','in-match')
      document.title = 'Sân phủi Hà Nội · Bóng đá đường phố 3v3'
    }
    if (!next?.match) return
    if (session) {
      session.room = next
      if (!session.online) {
        session.online = true
        if (session.ready) session.loaded()
      }
      return
    }
    dialog.close()
    closeLibrary()
    starters=Array.from({length:CAPACITY},(_,i)=>next.players.find(p=>p.slot===i)?.name??'')
    recording=new Recorder()
    const game = new LanSession(next,userId,m => link.send(m))
    game.ping = lastPing
    session = game
    const mount = document.createElement('div')
    mount.id = 'lan-match'
    document.body.classList.add('in-match')
    document.body.append(mount)
    game.abort.signal.addEventListener('abort',() => mount.remove(),{once:true})
    void import('./training.ts').then(module => {
      if (!game.abort.signal.aborted) return module.showTraining(mount,game)
    }).catch(() => {
      if (game.abort.signal.aborted) return
      link.send({ type:'leave' })
      notice('Không tải được sân. Hãy tải lại trang.')
    })
  }

  function notice(text: string) {
    const toast = get('#toast')
    window.clearTimeout(toastTimer)
    toast.textContent = text
    toast.hidden = false
    toastTimer = window.setTimeout(() => { toast.hidden = true }, 3200)
  }

  function error(text: string) {
    if (dialog.open) get('#error').textContent = text
    else notice(text)
  }

  function modal(title: string, html: string) {
    get('#modal-title').textContent = title
    get('#error').textContent = ''
    content.innerHTML = html
    if (!dialog.open) dialog.showModal()
    content.querySelector('input')?.focus()
  }

  async function copy(text: string) {
    try {
      await navigator.clipboard.writeText(text)
    } catch {
      const input = document.createElement('textarea')
      input.value = text
      input.style.position = 'fixed'
      input.style.opacity = '0'
      ;(dialog.open ? dialog : root).append(input)
      input.select()
      const copied = document.execCommand('copy')
      input.remove()
      if (!copied) return error('Hãy chọn và sao chép thủ công: ' + text)
    }
    if (dialog.open) get('#copied').textContent = 'Đã sao chép liên kết'
    else notice('Đã sao chép ' + text)
  }

  function showLink(code?: string) {
    if (!connected) {
      if (status.dataset.state === 'offline') link.connect()
      return notice('Đang kết nối lại với máy chủ…')
    }
    if (!urls.length) return notice('Máy chủ chưa có địa chỉ LAN. Hãy kiểm tra Wi-Fi hoặc Ethernet.')
    modal(code ? 'Mời bạn vào phòng' : cloud?'Chia sẻ game':'Kết nối LAN', `
      <p>${cloud?'Gửi liên kết hoặc quét mã QR để chơi qua Internet.':'Kết nối cùng mạng Wi-Fi hoặc LAN rồi quét mã QR trên thiết bị khác.'}</p>
      <canvas id="qr" aria-label="Mã QR vào sảnh"></canvas>
      <select aria-label="Địa chỉ máy chủ" ${urls.length < 2 ? 'hidden' : ''}></select>
      <p id="url"></p>
      <button class="primary wide" id="copy">${icon('copy')} <span id="copied">Sao chép liên kết</span></button>`)
    const select = get<HTMLSelectElement>('#content select')
    for (const url of urls) select.add(new Option(url, url))
    select.value = selectedUrl
    function draw() {
      selectedUrl = select.value
      const url = selectedUrl + (code ? '/?room=' + code : '')
      get('#url').textContent = url
      get('#copied').textContent = 'Sao chép liên kết'
      button('copy').onclick = () => void copy(url)
      const canvas = get<HTMLCanvasElement>('#qr')
      void import('qrcode').then(qr => qr.default.toCanvas(canvas, url, { width: 360, margin: 3 }))
        .catch(() => error('Không tạo được mã QR. Hãy dùng liên kết bên trên.'))
    }
    select.onchange = draw
    draw()
  }

  function refreshProfile() {
    get('#profile strong').textContent = profile.name
    button('sound').innerHTML = icon(profile.audio ? 'sound' : 'muted')
    button('sound').setAttribute('aria-pressed', String(profile.audio))
    button('sound').title = profile.audio ? 'Tắt âm thanh' : 'Bật âm thanh'
  }

  async function persist() {
    const saved = await saveProfile(profile.name, profile.audio, profile.role, profile.custom)
    refreshProfile()
    if (!saved) notice('Trình duyệt chặn lưu trữ. Thay đổi chỉ có hiệu lực trong phiên này.')
  }

  function updateButtons() {
    for (const id of ['create', 'join', 'leave', 'ready']) button(id).disabled = !connected || pending
    button('start').disabled = !connected || pending || !!room?.swap || !room?.players.every(p => p.ready && p.online)
    for (const item of get('#roster').querySelectorAll('button')) {
      item.disabled = !connected || pending || !!room?.swap || !!room?.match
    }
    for (const id of ['accept','decline']) button(id).disabled = !connected || pending
    const submit = content.querySelector<HTMLButtonElement>('#submit-join')
    if (submit) submit.disabled = !connected || pending
  }

  function openForm(code?: string) {
    const joining = code !== undefined
    modal(joining ? 'Vào phòng' : 'Tên cầu thủ', `
      <form>
        <label for="name">Tên hiển thị</label>
        <input id="name" required minlength="3" maxlength="12" autocomplete="nickname" placeholder="Tên cầu thủ"/>
        <small>3–12 ký tự, dùng chữ, số và một khoảng trắng giữa các từ.</small>
        ${joining ? `<label for="room-code">Mã phòng</label>
        <input id="room-code" required inputmode="numeric" minlength="4" maxlength="4" pattern="[0-9]{4}" placeholder="0000" autocomplete="off"/>` : ''}
        <button class="primary wide" ${joining ? 'id="submit-join"' : ''}>${joining ? 'Vào phòng' : 'Lưu tên'} ${icon('arrow')}</button>
      </form>`)
    const name = get<HTMLInputElement>('#name')
    name.value = profile.name
    if (joining) {
      const digits = get<HTMLInputElement>('#room-code')
      digits.value = code
      digits.oninput = () => { digits.value = digits.value.replace(/\D/g, '') }
      if (!code) digits.focus()
    }
    if (document.activeElement === name) name.select()
    updateButtons()
    const form = get<HTMLFormElement>('form')
    form.onsubmit = async event => {
      event.preventDefault()
      if (form.ariaBusy === 'true') return
      const parsed = playerName.safeParse(name.value)
      if (!parsed.success) return error('Tên phải có 3–12 ký tự chữ hoặc số, cách nhau bằng một dấu cách.')
      if (!joining || parsed.data!==profile.name) profile.custom=true
      profile.name = parsed.data
      form.ariaBusy = 'true'
      await persist()
      form.ariaBusy = 'false'
      if (!dialog.open || !form.isConnected) return
      if (!joining) return dialog.close()
      const value = get<HTMLInputElement>('#room-code').value
      if (!ROOM_CODE.test(value)) return error('Nhập mã phòng gồm 4 chữ số.')
      pending = link.send({ type: 'join', code: value, name: profile.name })
      updateButtons()
    }
  }

  function updateRoom(next?: RoomState) {
    room = next
    updateMatch(next)
    get('#room').hidden = !room
    get('#home').hidden = !!room
    get('#characters').hidden = !!room
    button('profile').disabled = !!room
    if (!room) return
    get('#count').textContent = room.players.length + '/' + CAPACITY
    button('code').innerHTML = room.code + icon('copy')
    const list = get('#roster')
    const focus = list.querySelector<HTMLElement>('button:focus')?.parentElement?.dataset.slot
    list.replaceChildren()
    for (const slot of SLOT_ORDER) {
      const player = room.players.find(p => p.slot === slot)
      const line = document.createElement('li')
      const name = document.createElement('span')
      const label = document.createElement('b')
      const position = OUTFIELD[slot%3]!
      line.dataset.team = slot < 3 ? 'red' : 'blue'
      line.dataset.slot = String(slot)
      const mine = player?.id === userId
      const team = slot < 3 ? 'Đỏ' : 'Xanh'
      name.textContent = player ? player.name + (mine ? ' (Bạn)' : '') : 'Chọn vị trí này'
      if (mine) line.classList.add('mine')
      name.title = name.textContent
      const role = document.createElement('small')
      role.textContent = position + (player && player.id === room.players[0]?.id ? ' · Chủ phòng' : '')
      if (player) role.title=skills[player.skill??'speedBurst'].hint
      if (!player) line.classList.add('empty')
      else {
        label.textContent = !player.online ? 'Mất mạng' : player.ready ? 'Sẵn sàng' : 'Đã vào'
        if (player.online && player.ready) line.classList.add('ready')
      }
      const action = document.createElement(mine || player?.online === false ? 'div' : 'button')
      action.append(name,role,label)
      if (action instanceof HTMLButtonElement) {
        const title = player ? 'Đề nghị đổi chỗ với ' + player.name : 'Chọn vị trí'
        action.title = title + ' · ' + position + ' đội ' + team
        action.setAttribute('aria-label',action.title)
        action.onclick = () => {
          pending = link.send({type:'position',slot,occupant:player?.id})
          updateButtons()
        }
      }
      line.append(action)
      list.append(line)
    }
    if (focus) (list.querySelector<HTMLButtonElement>('[data-slot="'+focus+'"] button') ?? button('ready')).focus({preventScroll:true})
    const swap = room.swap
    get('#swap-box').hidden = !swap
    get('#seat-guide').hidden = !!swap
    if (swap) {
      const from = room.players.find(p => p.id === swap.from)!
      const to = room.players.find(p => p.id === swap.to)!
      const asked = swap.to === userId
      const source = OUTFIELD[from.slot%3] + (from.slot < 3 ? ' Đỏ' : ' Xanh')
      get('#swap-box span').textContent = asked ? from.name + ' muốn đổi chỗ. Bạn sẽ chơi ' + source + '.'
        : swap.from === userId ? 'Đang chờ ' + to.name + ' đồng ý đổi chỗ…' : 'Đang chờ xác nhận đổi vị trí…'
      button('accept').hidden = !asked
      button('decline').hidden = !asked && swap.from !== userId
      button('decline').textContent = asked ? 'Từ chối' : 'Hủy yêu cầu'
      const reply = (accept:boolean) => {
        pending = link.send({type:'swap',request:swap.id,accept})
        updateButtons()
      }
      button('accept').onclick = () => reply(true)
      button('decline').onclick = () => reply(false)
    }
    const mine=room.players.find(player=>player.id===userId)
    const ready=mine?.ready
    const picker=get<HTMLSelectElement>('#room-skill')
    picker.value=mine?.skill??'speedBurst'
    picker.disabled=!!room.match
    picker.onchange=()=>link.send({type:'skill',value:picker.value as Skill})
    const host = room.players[0]?.id === userId
    const level=get<HTMLSelectElement>('#difficulty')
    level.value=room.difficulty ?? 'normal'
    level.disabled=!host || !!room.match
    level.onchange=()=>link.send({type:'difficulty',value:level.value as Difficulty})
    button('start').hidden = !host
    button('ready').className = ready ? 'secondary' : 'primary'
    button('ready').innerHTML = ready ? 'Hủy sẵn sàng' : icon('check') + ' Sẵn sàng'
    const count = room.players.filter(player => player.online && player.ready).length
    const bots = CAPACITY - room.players.length
    get('#room-tip').textContent = count + '/' + room.players.length + ' sẵn sàng'
      + (bots ? ' · ' + bots + ' cầu thủ máy' : ' · Đủ đội hình 3v3') + ' · 2 thủ môn AI'
      + (!host && ready ? ' · Chờ chủ phòng' : '')
  }

  link.onState = (state, ping) => {
    connected = state === 'connected'
    if (ping !== undefined) {
      lastPing = ping
      if (session) session.ping = ping
    }
    if (!connected) session?.disconnect()
    if (state === 'offline' && room) {
      updateRoom()
      notice(errors.expired)
    }
    if (!connected) pending = false
    if (cloud && !room && ping===undefined) get('#status span').textContent=''
    status.dataset.state = state
    get('#status b').textContent = { connecting: 'Đang kết nối', retrying: 'Đang nối lại', offline: 'Thử lại', connected: networkLabel }[state]
    get('#status span').textContent = ping === undefined ? '' : ping + ' ms'
    drawSignal(get('#status canvas'), state, ping)
    updateButtons()
  }
  link.onMessage = message => {
    switch (message.type) {
      case 'snapshot':
        if (session?.online && message.match===session.match) {
          session.receive(message)
          recording?.lan(message)
          if (message.clock.phase==='result') saveLan()
        }
        return
      case 'welcome':
        urls = message.urls
        if (!urls.includes(selectedUrl)) selectedUrl = urls[0] ?? ''
        get('#admin').hidden = !message.local
        break
      case 'error':
        pending = false
        if (message.reason === 'expired') {
          dialog.close()
          updateRoom()
        }
        error(errors[message.reason])
        break
      case 'joined':
        userId = message.id
        dialog.close()
        break
      case 'room':
        pending = false
        updateRoom(message.room)
        break
      case 'left':
        pending = false
        updateRoom()
    }
    updateButtons()
  }
  button('close').onclick = () => dialog.close()
  button('profile').onclick = () => openForm()
  button('sound').onclick = async () => {
    button('sound').disabled = true
    profile.audio = !profile.audio
    if (profile.audio) clickSound()
    await persist()
    button('sound').disabled = false
  }
  button('screen').hidden = !document.fullscreenEnabled
  button('screen').onclick = async () => {
    try {
      if (document.fullscreenElement) await document.exitFullscreen()
      else await document.documentElement.requestFullscreen()
    } catch { notice('Thiết bị chưa hỗ trợ toàn màn hình.') }
  }
  document.onfullscreenchange = () => {
    button('screen').innerHTML = icon(document.fullscreenElement ? 'exit' : 'full')
  }
  root.addEventListener('click', event => {
    const target = (event.target as Element).closest('button')
    if (target && target.id !== 'sound' && profile.audio) clickSound()
  }, true)
  button('help').onclick = () => modal('Hướng dẫn chơi '+networkLabel, `
    <ol class="steps">
      <li>Nhấn vào tên ở góc trái để đổi tên cầu thủ.</li>
      <li>Một người chọn <b>Tạo phòng</b>, sau đó nhấn <b>Mời bạn</b> để mở mã QR.</li>
      <li>${cloud?'Bạn bè mở liên kết mời hoặc quét QR,':'Bạn bè cùng mạng quét QR hoặc mở địa chỉ LAN,'} chọn <b>Vào phòng</b> và nhập mã 4 số.</li>
      <li>Chọn vị trí trống ở đội Đỏ hoặc Xanh. Muốn đổi chỗ với bạn, chọn tên họ để gửi đề nghị.</li>
      <li>Mỗi người nhấn <b>Sẵn sàng</b>. Chủ phòng nhấn <b>Bắt đầu</b>. Máy chơi các vị trí còn trống.</li>
    </ol><p>Đội Đỏ giao bóng trước. Hai hiệp, mỗi hiệp 3 phút, nghỉ 10 giây. Đội Xanh giao bóng hiệp hai. Sau trận, cả phòng về sảnh chờ.</p><p>Di chuyển bằng phím mũi tên, E tăng tốc, S chuyền, W chọc khe, A chuyền bổng. Giữ D lấy lực rồi thả để sút. Nhấn D + F khi có bóng để sút PowerShot. Chọn một kỹ năng ở phòng chờ, bấm R để dùng trong trận. Mỗi đội có 3 cầu thủ và 1 thủ môn máy. Trong trận ${networkLabel}, mỗi người điều khiển một cầu thủ. Nhấn Esc để xem tổ hợp phím hoặc đổi sang WASD.</p>`)
  button('lan').onclick = status.onclick = () => showLink()
  button('create').onclick = () => {
    pending = link.send({ type: 'create', name: profile.name })
    updateButtons()
  }
  button('join').onclick = () => openForm('')
  button('leave').onclick = () => {
    pending = link.send({ type: 'leave' })
    updateButtons()
  }
  button('invite').onclick = () => showLink(room?.code)
  button('code').onclick = () => { if (room) void copy(room.code) }
  button('ready').onclick = () => {
    const ready = room?.players.find(p => p.id === userId)?.ready
    link.send({ type: 'ready', value: !ready })
  }
  button('start').onclick = () => {
    pending = link.send({ type: 'start' })
    updateButtons()
  }
  window.addEventListener('pagehide', () => { if (room) link.send({ type: 'leave' }) })
  refreshProfile()
  const invite = new URLSearchParams(location.search).get('room')
  if (invite && ROOM_CODE.test(invite)) {
    openForm(invite)
    history.replaceState(null, '', '/')
  }
  link.connect()
  void import('./ball.ts').then(module => module.renderAvatar(get('.avatar canvas'))).catch(() => {})
}
