import { CAPACITY, ROOM_CODE, SLOT_ORDER, playerName, type RoomState } from '../../shared/protocol.ts'
import { TEAM_OUTFIELD } from '../../shared/physics.ts'
import { OUTFIELD, PLAYER_COLORS, ROLE_TAGS } from '../../shared/tuning.ts'
import { LanSession } from './sync.ts'
import { icon } from './icons.ts'
import { clickSound } from './hud.ts'
import { readProfile, saveProfile } from './profile.ts'
import { mountSettings } from './settingsPanel.ts'
import { LobbyLink } from './socket.ts'

const template = `
  <header class="top-bar">
    <button id="profile" class="name-pill" aria-label="Đổi tên cầu thủ">
      <span class="badge">P</span>
      <strong></strong>
      ${icon('edit')}
    </button>
    <div class="top-right">
      <span id="conn-note" role="status" hidden></span>
      <button id="open-settings" class="ghost-btn" aria-label="Cài đặt FC Online">
        ${icon('settings')} Cài đặt
      </button>
    </div>
  </header>
  <main class="stage">
    <section id="home">
      <div class="brand">
        <div class="eyebrow">FC ONLINE · 5V5 STREET</div>
        <h1>VOLTA <span>LIVE</span></h1>
      </div>
      <div class="actions">
        <a class="action primary-btn" id="solo" href="/training">
          <span>${icon('play')} Đá Volta Live (Với AI)</span>${icon('arrow')}
        </a>
        <button class="action" id="create" disabled>
          <span>${icon('plus')} Tạo phòng 5v5</span>${icon('arrow')}
        </button>
        <button class="action" id="join" disabled>
          <span>${icon('users')} Vào phòng</span>${icon('arrow')}
        </button>
      </div>
    </section>
    <section id="room" class="panel" hidden>
      <div class="room-head">
        <div>
          <small>VOLTA LIVE 5V5</small>
          <h2>Phòng chờ <button id="code" title="Sao chép mã phòng"></button></h2>
        </div>
        <div class="room-meta">
          <b id="count"></b>
          <button id="invite" class="ghost-btn">${icon('copy')} Sao chép link</button>
        </div>
      </div>
      <div class="team-head">
        <span class="home-tag">ĐỘI NHÀ · 4 CẦU THỦ + TM AI</span>
        <span class="away-tag">ĐỘI KHÁCH · 4 CẦU THỦ + TM AI</span>
      </div>
      <ol id="roster" aria-label="Đội hình 5v5"></ol>
      <div id="swap-box" hidden>
        <span role="status"></span>
        <button class="secondary" id="decline">Từ chối</button>
        <button class="primary" id="accept">Đồng ý</button>
      </div>
      <p id="room-tip" role="status"></p>
      <div class="row">
        <button class="secondary" id="leave">${icon('back')} Rời phòng</button>
        <button class="primary" id="ready"></button>
        <button class="primary" id="start" hidden>${icon('play')} Bắt đầu</button>
      </div>
    </section>
  </main>
  <dialog aria-labelledby="modal-title" class="panel modal">
    <button id="close" class="icon-close" aria-label="Đóng">${icon('close')}</button>
    <h2 id="modal-title"></h2>
    <div id="content"></div>
    <p id="error" role="alert"></p>
  </dialog>
  <div id="toast" hidden role="status"></div>`

const errors = {
  invalid: 'Kiểm tra lại tên cầu thủ và mã phòng.',
  missing: 'Không tìm thấy phòng. Hãy kiểm tra lại mã.',
  full: 'Phòng đã đủ 8 người.',
  expired: 'Đã hết thời gian giữ chỗ. Hãy vào lại phòng.',
  busy: 'Máy chủ đã hết mã phòng. Vui lòng thử lại sau.',
  playing: 'Phòng đang thi đấu.',
  unavailable: 'Vị trí hoặc yêu cầu đổi chỗ đã thay đổi.',
  notReady: 'Mọi người cần nhấn Sẵn sàng trước khi bắt đầu.',
}

export async function showLobby(root: HTMLElement) {
  document.title = 'VOLTA LIVE · 5v5'
  root.innerHTML = template
  const get = <T extends HTMLElement = HTMLElement>(selector: string) => root.querySelector<T>(selector)!
  const button = (id: string) => get<HTMLButtonElement>('#' + id)
  const dialog = get<HTMLDialogElement>('dialog')
  const content = get('#content')
  const profile = await readProfile()
  const link = new LobbyLink()
  let urls: string[] = []
  let userId = ''
  let room: RoomState | undefined
  let connected = false
  let toastTimer = 0
  let pending = false
  let session: LanSession | undefined
  let lastPing: number | undefined

  function updateMatch(next?: RoomState) {
    if (session && session.match !== next?.match?.id) {
      session.abort.abort()
      session = undefined
      document.body.classList.remove('training', 'in-match')
      document.title = 'VOLTA LIVE · 5v5'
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
    const game = new LanSession(next, userId, m => link.send(m))
    game.ping = lastPing
    session = game
    const mount = document.createElement('div')
    mount.id = 'lan-match'
    document.body.classList.add('in-match')
    document.body.append(mount)
    game.abort.signal.addEventListener('abort', () => mount.remove(), { once: true })
    void import('./training.ts').then(module => {
      if (!game.abort.signal.aborted) return module.showTraining(mount, game)
    }).catch(() => {
      if (game.abort.signal.aborted) return
      link.send({ type: 'leave' })
      notice('Không tải được sân. Hãy tải lại trang.')
    })
  }

  function notice(text: string) {
    const toast = get('#toast')
    window.clearTimeout(toastTimer)
    toast.textContent = text
    toast.hidden = false
    toastTimer = window.setTimeout(() => { toast.hidden = true }, 2800)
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
      root.append(input)
      input.select()
      const copied = document.execCommand('copy')
      input.remove()
      if (!copied) return error('Không thể sao chép: ' + text)
    }
    notice('Đã sao chép ' + text)
  }

  function refreshProfile() {
    get('#profile strong').textContent = profile.name
  }

  async function persist() {
    await saveProfile({ name: profile.name, custom: profile.custom })
    refreshProfile()
  }

  function updateButtons() {
    for (const id of ['create', 'join', 'leave', 'ready']) button(id).disabled = !connected || pending
    button('start').disabled = !connected || pending || !!room?.swap || !room?.players.every(p => p.ready && p.online)
    for (const item of get('#roster').querySelectorAll('button')) {
      item.disabled = !connected || pending || !!room?.swap || !!room?.match
    }
    for (const id of ['accept', 'decline']) button(id).disabled = !connected || pending
    const submit = content.querySelector<HTMLButtonElement>('#submit-join')
    if (submit) submit.disabled = !connected || pending
  }

  function openSettings() {
    modal('Cài đặt FC Online', '')
    dialog.classList.add('modal-wide')
    mountSettings(content, profile, patch => {
      if (profile.audio) clickSound()
      void saveProfile(patch)
    })
  }

  function openForm(code?: string) {
    dialog.classList.remove('modal-wide')
    const joining = code !== undefined
    modal(joining ? 'Vào phòng 5v5' : 'Tên cầu thủ', `
      <form>
        <label for="name">Tên hiển thị</label>
        <input id="name" required minlength="3" maxlength="12" autocomplete="nickname" placeholder="Tên cầu thủ"/>
        <small>3–12 ký tự chữ hoặc số.</small>
        ${joining ? `<label for="room-code">Mã phòng (4 số)</label>
        <input id="room-code" required inputmode="numeric" minlength="4" maxlength="4" pattern="[0-9]{4}" placeholder="0000" autocomplete="off"/>` : ''}
        <button class="primary wide" ${joining ? 'id="submit-join"' : ''}>${joining ? 'Vào phòng' : 'Lưu tên'}</button>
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
      if (!parsed.success) return error('Tên phải có 3–12 ký tự chữ hoặc số.')
      if (!joining || parsed.data !== profile.name) profile.custom = true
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
    button('profile').disabled = !!room
    if (!room) return
    get('#count').textContent = room.players.length + '/' + CAPACITY
    button('code').innerHTML = room.code + icon('copy')
    const list = get('#roster')
    const focus = list.querySelector<HTMLElement>('button:focus')?.parentElement?.dataset.slot
    list.replaceChildren()
    // Interleave Home (0..3) and Away (4..7) rows by role: ST, LW, RW, DF
    const displayOrder = [3, 7, 1, 5, 2, 6, 0, 4]
    for (const slot of displayOrder) {
      const player = room.players.find(p => p.slot === slot)
      const line = document.createElement('li')
      const isAway = slot >= TEAM_OUTFIELD
      const roleIdx = slot % TEAM_OUTFIELD
      line.dataset.team = isAway ? 'away' : 'home'
      line.dataset.slot = String(slot)
      const mine = player?.id === userId
      if (mine) line.classList.add('mine')
      if (!player) line.classList.add('empty')
      else if (player.online && player.ready) line.classList.add('ready')

      const tag = document.createElement('em')
      tag.textContent = ROLE_TAGS[roleIdx]!
      tag.style.setProperty('--slot-color', PLAYER_COLORS[roleIdx]!)

      const name = document.createElement('span')
      name.textContent = player ? player.name + (mine ? ' (Bạn)' : '') : 'AI · ' + OUTFIELD[roleIdx]
      name.title = name.textContent

      const meta = document.createElement('small')
      meta.textContent = player
        ? (!player.online ? 'Mất mạng' : player.ready ? 'Sẵn sàng' : player.id === room.players[0]?.id ? 'Chủ phòng' : 'Đã vào')
        : 'Chọn vị trí'

      const action = document.createElement(mine || player?.online === false ? 'div' : 'button')
      action.append(tag, name, meta)
      if (action instanceof HTMLButtonElement) {
        action.onclick = () => {
          pending = link.send({ type: 'position', slot, occupant: player?.id })
          updateButtons()
        }
      }
      line.append(action)
      list.append(line)
    }
    if (focus) (list.querySelector<HTMLButtonElement>('[data-slot="' + focus + '"] button') ?? button('ready')).focus({ preventScroll: true })
    const swap = room.swap
    get('#swap-box').hidden = !swap
    if (swap) {
      const from = room.players.find(p => p.id === swap.from)!
      const to = room.players.find(p => p.id === swap.to)!
      const asked = swap.to === userId
      const source = ROLE_TAGS[from.slot % TEAM_OUTFIELD] + (from.slot < TEAM_OUTFIELD ? ' Nhà' : ' Khách')
      get('#swap-box span').textContent = asked ? `${from.name} muốn đổi vị trí (${source}).`
        : swap.from === userId ? `Đang chờ ${to.name} đồng ý…` : 'Đang chờ đổi vị trí…'
      button('accept').hidden = !asked
      button('decline').hidden = !asked && swap.from !== userId
      button('decline').textContent = asked ? 'Từ chối' : 'Hủy'
      const reply = (accept: boolean) => {
        pending = link.send({ type: 'swap', request: swap.id, accept })
        updateButtons()
      }
      button('accept').onclick = () => reply(true)
      button('decline').onclick = () => reply(false)
    }
    const mine = room.players.find(player => player.id === userId)
    const ready = mine?.ready
    const host = room.players[0]?.id === userId
    button('start').hidden = !host
    button('ready').className = ready ? 'secondary' : 'primary'
    button('ready').innerHTML = ready ? 'Hủy sẵn sàng' : icon('check') + ' Sẵn sàng'
    const count = room.players.filter(player => player.online && player.ready).length
    const bots = CAPACITY - room.players.length
    get('#room-tip').textContent = `${count}/${room.players.length} sẵn sàng` + (bots ? ` · ${bots} AI tự điền` : ' · Đủ 8 người')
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
    const note = get('#conn-note')
    const msg = state === 'connected' ? '' : state === 'offline' ? 'Ngoại tuyến' : 'Đang kết nối…'
    note.textContent = msg
    note.hidden = !msg
    updateButtons()
  }

  link.onMessage = message => {
    switch (message.type) {
      case 'snapshot':
        if (session?.online && message.match === session.match) session.receive(message)
        return
      case 'welcome':
        urls = message.urls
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
  button('open-settings').onclick = () => openSettings()
  button('create').onclick = () => {
    if (profile.audio) clickSound()
    pending = link.send({ type: 'create', name: profile.name })
    updateButtons()
  }
  button('join').onclick = () => {
    if (profile.audio) clickSound()
    openForm('')
  }
  button('leave').onclick = () => {
    pending = link.send({ type: 'leave' })
    updateButtons()
  }
  button('ready').onclick = () => {
    const mine = room?.players.find(player => player.id === userId)
    if (!mine) return
    pending = link.send({ type: 'ready', value: !mine.ready })
    updateButtons()
  }
  button('start').onclick = () => {
    pending = link.send({ type: 'start' })
    updateButtons()
  }
  button('code').onclick = () => { if (room) void copy(room.code) }
  button('invite').onclick = () => {
    if (!room) return
    const base = urls[0] ?? location.origin
    void copy(base + '/?room=' + room.code)
  }

  refreshProfile()
  link.connect()
  const invited = new URLSearchParams(location.search).get('room')
  if (invited && ROOM_CODE.test(invited)) openForm(invited)
  // Keep SLOT_ORDER imported cleanly so bundle retains canonical order
  void SLOT_ORDER
}
