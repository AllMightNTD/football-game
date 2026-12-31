import { options, skillHud } from './skillHud.ts'
import { enableEffects } from './hud.ts'
import { skills, type Skill } from '../../shared/skills.ts'
import { calls } from '../../shared/futsal.ts'
import { HZ, fixedClock } from '../../shared/physics.ts'
import { teamNames, SLOT_ORDER, type RoomState } from '../../shared/protocol.ts'
import { inReach, practice, restart, stepPractice } from '../../shared/training.ts'
import { icon } from './icons.ts'
import { pitchView } from './pitch.ts'
import { POWER, fieldName, type Difficulty } from '../../shared/tuning.ts'
import { keyboard } from './controls.ts'
import { periods, timeText } from './periods.ts'
import { practiceSkill, readProfile, wasdSetting } from './profile.ts'
import type { LanSession } from './sync.ts'
import './training.css'

export async function showTraining(root: HTMLElement, lan?: LanSession) {
  document.title = (lan ? 'Phòng ' + lan.room.code : 'Sân tập 3v3') + ' · Sân phủi Hà Nội'
  document.body.classList.add('training')
  root.innerHTML = `
    <main class="court">
      <canvas id="world" aria-label="Sân bóng 3D Hà Nội"></canvas>
      <canvas id="markers" aria-hidden="true"></canvas>
      ${lan ? `<div class="match-back net-code">${icon('lan')} Phòng ${lan.room.code}<b id="net-ping"></b></div>`
        : `<a class="match-back" href="/" aria-label="Sảnh chính">${icon('back')} <span>Sảnh chính</span></a>`}
      <div id="wait" role="status">Đang vào sân…</div>
      <section id="game" aria-label="${lan ? 'Trận LAN' : 'Sân tập 3v3'}" hidden>
        <div class="scoreboard">
          <b class="red">Đỏ</b><strong id="reds">0</strong>
          <div><small>${lan ? 'LAN · 3v3' : 'Sân tập 3v3'}</small><time>00:00</time></div>
          <strong id="blues">0</strong><b class="blue">Xanh</b>
        </div>
        <div id="match-line"><span></span><b></b><span></span></div>
        <div class="game-tools">
          <button id="zoom" aria-label="Thu xa" title="Thu xa">${icon('wider')}</button>
          ${lan ? `<button id="expand" aria-label="Toàn màn hình" title="Toàn màn hình">${icon('full')}</button>
            <button id="pause" aria-label="Menu trận" title="Menu trận (Esc)">Esc</button>`
            : `<button id="pause" aria-label="Tạm dừng" title="Tạm dừng (Esc)">${icon('pause')}</button>`}
        </div>
        <div id="goal" role="status" hidden></div>
        <div id="network-notice" role="status" hidden></div>
        <div id="abilities">
          <div id="skills"><canvas width="64" height="64"></canvas><strong></strong><span></span><i></i></div>
          <div id="special"><canvas width="64" height="64"></canvas><strong></strong><span></span></div>
        </div>
        <div id="call" role="status" hidden></div>
        <div class="match-bottom">
          <div id="active-player"><b></b><span></span></div>
          <div class="bindings"></div>
          <button id="bots" aria-pressed="false">Đấu với máy</button>
          <button id="reset-ball" aria-label="Đặt lại bóng" title="Đặt lại bóng (B)">${icon('retry')}</button>
          ${lan ? '<div id="net-count"></div>' : ''}
        </div>
        <div class="touch-pad">
          <div id="stick" aria-label="Cần di chuyển"><i></i></div>
          <button id="switch" aria-label="Đổi người">${icon('swap')}</button>
          <button id="fast">Chạy</button><button id="pass">Chuyền</button><button id="shoot">Sút</button>
        </div>
      </section>
      <dialog class="panel" aria-labelledby="pause-title">
        <h2 id="pause-title">${lan ? 'Phòng ' + lan.room.code : 'Tạm dừng'}</h2>
        <div class="settings">
          <label for="scheme">Điều khiển</label>
          <select id="scheme"><option value="classic">Mũi tên · E D S W A</option><option value="wasd">WASD · Shift Space X</option></select>
        </div>
        <div class="settings"><label for="level">Thủ môn AI</label><select id="level"><option value="easy">Dễ</option><option value="normal">Vừa</option><option value="hard">Khó</option></select></div>
        <div class="settings"><label for="special-choice">Kỹ năng</label><select id="special-choice">${options}</select></div>
        <small id="special-hint"></small>
        <div class="key-list"></div>
        <small class="camera-tip">Cuộn chuột để chỉnh khoảng cách. Dùng nút kính lúp để xem toàn sân.</small>
        ${lan ? `
        <p>Trận LAN vẫn tiếp tục khi mở menu. Mỗi người điều khiển một cầu thủ. Giữ phím sút để lấy lực rồi thả.</p>
        <div id="match-roster"></div>
        <div class="row"><button id="quit" class="secondary">Rời trận</button>
          <button id="resume" class="primary">${icon('play')} Tiếp tục</button></div>
        <button id="end-match" class="text-button" hidden>Đưa cả phòng về sảnh chờ</button>` : `
        <p>Đội đỏ tấn công sang phải. Di chuyển để rê bóng. Giữ nút sút để tăng lực rồi thả để sút theo hướng nhìn.</p>
        <p>Đấu với máy giữ cố định cầu thủ của bạn. Tập tự do cho phép đổi người. Nhấn B để đặt lại bóng hoặc bật Đấu với máy để chơi 3v3.</p>
        <div class="row"><button id="again" class="secondary">Tập lại</button>
          <button id="resume" class="primary">${icon('play')} Tiếp tục</button></div>`}
      </dialog>
    </main>`
  const get = <T extends HTMLElement = HTMLElement>(selector: string) => root.querySelector<T>(selector)!
  const wait = get('#wait')
  const signal = lan?.abort.signal
  const leave = () => lan?.send({type:'leave'})
  try {
    const profile=await readProfile()
    const state = lan?.state ?? practice(profile.role)
    if (!lan) state.seed=Math.floor(Math.random()*0x7fffffff)
    const picker=get<HTMLSelectElement>('#special-choice')
    const loadout=lan ? lan.room.players.find(p=>p.slot===lan.slot)?.skill??'speedBurst' : await practiceSkill()
    function selectSkill(name:Skill) {
      picker.value=name
      get('#special-hint').textContent=skills[name].hint+(lan?' · Thay đổi tại phòng chờ':'')
      if (!lan) for (const p of state.players.slice(0,3)) {
        p.skill=name
        p.active=0
      }
    }
    selectSkill(loadout)
    picker.disabled=!!lan
    picker.onchange=()=>{
      const name=picker.value as Skill
      selectSkill(name)
      void practiceSkill(name)
    }
    const level=get<HTMLSelectElement>('#level')
    level.disabled=!!lan
    level.value=lan?.room.difficulty ?? state.difficulty
    level.onchange=()=>state.difficulty=level.value as Difficulty
    const view = await pitchView(get('#world'),get('#markers'),state)
    if (signal?.aborted) { view.dispose(); return }
    const game = get('#game')
    const updatePeriod = lan && periods(game,lan)
    let wasd = await wasdSetting()
    if (signal?.aborted) { view.dispose(); return }
    let controls = keyboard(state,!!lan,reset,wasd)
    let help = controls.help()
    let attacking = true
    function hints() {
      help = controls.help()
      get('.bindings').innerHTML = attacking ? help.bar : help.defense
      get('.key-list').innerHTML = help.detail
    }
    hints()
    const scheme = get<HTMLSelectElement>('#scheme')
    scheme.value = wasd ? 'wasd' : 'classic'
    scheme.onchange = () => {
      wasd = scheme.value === 'wasd'
      controls = keyboard(state,!!lan,reset,wasd)
      hints()
      void wasdSetting(wasd)
    }
    const dialog = get<HTMLDialogElement>('dialog')
    const stick = get('#stick')
    const pad = get('#stick i')
    const bots = get('#bots')
    const zoom = get('#zoom')
    const goal = get('#goal')
    const current = get('#active-player')
    const timer = get('time')
    const red = get('#reds'), blue = get('#blues')
    let close = true, previous = 0, frame = 0, lastSelected = -1
    let pointer: number | undefined
    let x = 0, z = 0
    let lastRoom: RoomState | undefined
    const netStatus = get('#network-notice')
    function showNetwork() {
      if (!lan) return
      if (lan.room !== lastRoom) {
        lastRoom = lan.room
        const members = lan.room.players
        get('#match-line span').textContent=teamNames(lan.room,0)
        get('#match-line span:last-child').textContent=teamNames(lan.room,1)
        get('#net-count').textContent = members.filter(p => p.online).length + ' người · ' + (6-members.length) + ' máy · 2 TM AI'
        get('#end-match').hidden = !lan.host
        const roster = get('#match-roster')
        roster.replaceChildren()
        for (const i of SLOT_ORDER) {
          const seat = members.find(p => p.slot === i)
          const line = document.createElement('span')
          const name = !seat ? 'Máy' : seat.name + (seat.online ? '' : ' · Mất mạng')
          line.textContent = ['Cánh','HV','TĐ'][i%3]+' · '+name
          line.title = line.textContent
          roster.append(line)
        }
      }
      const ping = lan.online ? (lan.ping ?? '…') + ' ms' : 'Mất mạng'
      const latency = get('#net-ping')
      if (latency.textContent !== ping) {
        latency.textContent = ping
        latency.classList.toggle('slow',!lan.online || (lan.ping ?? 0) > 100)
      }
      if (game.dataset.live !== String(lan.running)) game.dataset.live = String(lan.running)
      updatePeriod?.()
      const note = !lan.online ? 'Mất kết nối · Đang nối lại…' : !lan.synced
        ? 'Đang chờ các máy vào sân…' : ''
      if (netStatus.textContent !== note) netStatus.textContent = note
      if (netStatus.hidden !== !note) netStatus.hidden = !note
    }
    function releaseStick() {
      x = z = 0
      pointer = undefined
      pad.style.transform = ''
    }
    function clearInput() {
      controls.clear()
      state.charge = 0
      releaseStick()
      for (const b of root.querySelectorAll('.held')) b.classList.remove('held')
    }
    const abilities=skillHud(root,state,profile.audio)
    const skill=get('#skills'), skillName=get('#skills strong'), powerStatus=get('#skills span'), bar=get('#skills i')
    const call=get('#call'), foulCount=get('#match-line b')
    function draw(dt: number) {
      view.render(dt,close,lan?.room)
      showNetwork()
      if (state.selected !== lastSelected) {
        const model = view.models.find(m => m.role === state.players[state.selected]!.role)!
        get('#active-player b').textContent = String(model.team.number).padStart(2,'0')
        const name=lan ? lan.room.players.find(p => p.slot === lan.slot)!.name
          : state.selected===2 && profile.custom ? profile.name : state.selected===0 ? fieldName(0) : model.team.displayName
        get('#active-player span').textContent=name
        if (!lan) {
          get('#match-line span').textContent=name
          get('#match-line span:last-child').textContent=state.bots ? 'Máy' : 'Tập tự do'
        }
        current.classList.toggle('away',state.selected > 2)
        lastSelected = state.selected
      }
      const p = state.players[state.selected]!
      const near = inReach(p,state.ball) && state.heldBy<0
      const tag=(wasd?'Space + P':'D + F')+' · PowerShot'
      if (skillName.textContent!==tag) skillName.textContent=tag
      const available=near && !state.pause && !p.recovery && !p.swing && !state.loose && (state.ball.y??0)<.42 &&
        (state.dribbler===state.selected || (state.dribbler<0 && Math.hypot(state.ball.vx,state.ball.vz)<10))
      const winding=p.swing?.kind==='power' && p.windup>0
      const text=winding?'Lấy đà':state.setPiece?'Bóng chết':p.reload?(p.reload/HZ).toFixed(1)+' s':available?'Sẵn sàng':'Cần bóng'
      if (powerStatus.textContent!==text) powerStatus.textContent=text
      const progress=winding ? 1-p.windup/(POWER.windup*HZ) : 1-p.reload/(POWER.cooldown*HZ)
      abilities.draw(wasd,progress)
      bar.style.transform='scaleX('+progress+')'
      skill.classList.toggle('winding',!!winding)
      const holder=state.players[state.heldBy]
      const play=state.setPiece
      const foulText='Lỗi  '+state.fouls.join(' – ')
      if (foulCount.textContent!==foulText) foulCount.textContent=foulText
      const taker=play && (lan?.room.players.find(member=>member.slot===play.taker)?.name ?? 'Máy')
      const fixed=play && ['penalty','ten'].includes(play.kind)
      const notice=play ? calls[play.kind]+' · '+(play.team?'Xanh':'Đỏ')+
        (play.taker===state.selected ? ' · Bạn đá · '+(fixed ? wasd?'Space':'D' : wasd?'X / Space':'S / D') : ' · '+taker)+
        ' · '+Math.max(0,Math.ceil((play.kind==='penalty'?10:4)-play.time/HZ))+' s' : holder ? 'Thủ môn '+(holder.team?'Xanh':'Đỏ')+' giữ bóng · '+Math.ceil(4-holder.keeper!.timer/HZ)+' s' : ''
      if (call.textContent!==notice) {call.textContent=notice;call.hidden=!notice}
      current.classList.toggle('ready',available && !state.setPiece)
      if (near !== attacking) {
        attacking = near
        get('.bindings').innerHTML = attacking ? help.bar : help.defense
      }
      if (current.dataset.motion !== p.animation) current.dataset.motion = p.animation
      const style=p.swing?.kind??''
      if (current.dataset.shot!==style) current.dataset.shot=style
      if (!lan) {
        const time = timeText(Math.floor(state.ticks / HZ))
        if (timer.textContent !== time) timer.textContent = time
      }
      if (red.textContent !== String(state.score[0]) || blue.textContent !== String(state.score[1])) {
        red.textContent = String(state.score[0])
        blue.textContent = String(state.score[1])
      }
      const celebrating = state.pause && (!lan || lan.clock.phase==='first' || lan.clock.phase==='second')
      if (goal.hidden && celebrating) {
        goal.textContent = state.scorer === 0 ? 'Đội đỏ ghi bàn!' : 'Đội xanh ghi bàn!'
        goal.hidden = false
        clearInput()
      } else if (!goal.hidden && !celebrating) goal.hidden = true
    }
    const advance = fixedClock(() => {
      const input = controls.sample(x,z)
      if (lan) lan.command(input)
      else stepPractice(state,input)
    })
    let accepting = true
    let lastInput = performance.now()
    function networkInput() {
      const now = performance.now()
      const blocked = lan && !lan.running
      if (blocked && accepting) clearInput()
      if (!blocked && accepting) advance(Math.min(.1,(now-lastInput)/1000))
      accepting = !blocked
      lastInput = now
    }
    // Sample LAN controls independently of GPU frame delivery.
    const inputTimer = lan ? window.setInterval(networkInput,1000/HZ) : undefined
    function loop(now: number) {
      const blocked = lan && !lan.running
      if (lan?.clock.phase==='result' && dialog.open) dialog.close()
      // No live input during a break. Save GPU time while the panel covers the field.
      if ((blocked || dialog.open || document.hidden) && previous && now-previous<1000/(document.hidden?4:24)) {
        frame = requestAnimationFrame(loop)
        return
      }
      const dt = previous ? Math.min(.2,(now-previous)/1000) : 0
      previous = now
      if (!lan) advance(dt)
      view.adapt(blocked || dialog.open ? 0 : dt)
      lan?.sample(dt,now)
      draw(dt)
      frame = requestAnimationFrame(loop)
    }
    function pause() {
      if (dialog.open || lan?.clock.phase === 'result') return
      if (!lan) cancelAnimationFrame(frame)
      clearInput()
      if (!lan) picker.disabled=state.players.slice(0,3).some(p=>p.rest>0)
      dialog.showModal()
    }
    function resume() {
      dialog.close()
      previous = 0
      cancelAnimationFrame(frame)
      frame = requestAnimationFrame(loop)
    }
    function reset() {
      clearInput()
      restart(state)
      state.fouls=[0,0]
      for (const p of state.players) p.rest=p.reload=0
      previous = 0
      draw(0)
    }
    get('#pause').onclick = pause
    get('#resume').onclick = resume
    dialog.oncancel = e => { e.preventDefault(); resume() }
    if (lan) {
      get('#quit').onclick = leave
      get('#end-match').onclick = () => lan.send({type:'stop',match:lan.match})
      get('#switch').hidden = bots.hidden = get('#reset-ball').hidden = true
      const full = get('#expand')
      full.hidden = !document.fullscreenEnabled
      full.onclick = async () => {
        try {
          if (document.fullscreenElement) await document.exitFullscreen()
          else await document.documentElement.requestFullscreen()
        } catch { full.hidden = true }
      }
      document.addEventListener('fullscreenchange',() => {
        full.innerHTML = icon(document.fullscreenElement ? 'exit' : 'full')
      }, {signal})
    } else get('#again').onclick = () => {
      state.score = [0,0]
      state.ticks = 0
      red.textContent = blue.textContent = '0'
      reset()
      resume()
    }
    window.addEventListener('wheel',e => {
      if (e.ctrlKey || dialog.open || lan?.clock.phase==='result') return
      e.preventDefault()
      if (!close) zoom.click()
      view.magnify(e.deltaY)
    },{passive:false,signal})
    zoom.onclick = () => {
      close = !close
      zoom.innerHTML = icon(close ? 'wider' : 'zoom')
      zoom.title = close ? 'Thu xa' : 'Phóng gần'
      zoom.setAttribute('aria-label', zoom.title)
    }
    if (!lan) bots.onclick = () => {
      state.bots = !state.bots
      bots.setAttribute('aria-pressed',String(state.bots))
      get('#switch').hidden=state.bots
      hints()
      reset()
    }
    if (!lan) get('#reset-ball').onclick = reset
    function down(code: string) {
      if (state.pause || dialog.open || (lan && !lan.running)) return
      if (profile.audio) enableEffects()
      if (code===(wasd?'KeyY':'KeyR')) abilities.attempt()
      controls.down(code)
    }
    function up(code: string, cancel = false) {
      controls.up(code,cancel || dialog.open || !!state.pause)
    }
    window.addEventListener('keydown',e => {
      if (dialog.open || e.altKey || e.metaKey || e.ctrlKey) return
      if (e.code === 'Escape') { e.preventDefault(); if (!e.repeat) pause(); return }
      if (!controls.codes.has(e.code)) return
      e.preventDefault()
      if (!e.repeat) down(e.code)
    },{signal})
    window.addEventListener('keyup',e => up(e.code),{signal})
    window.addEventListener('blur',clearInput,{signal})
    document.addEventListener('visibilitychange',() => {
      if (document.hidden && lan) clearInput()
      else if (document.hidden && state.started) pause()
    },{signal})
    function drag(e: PointerEvent) {
      if (pointer !== e.pointerId) return
      const area = stick.getBoundingClientRect()
      const dx = e.clientX-area.left-area.width/2, dz = e.clientY-area.top-area.height/2
      const radius = area.width*.35
      const length = Math.max(radius,Math.hypot(dx,dz))
      x = dx/length
      z = dz/length
      pad.style.transform = `translate(${x*radius}px,${z*radius}px)`
    }
    stick.onpointerdown = e => {
      if (pointer !== undefined) return
      pointer = e.pointerId
      stick.setPointerCapture(pointer)
      drag(e)
    }
    stick.onpointermove = drag
    stick.onlostpointercapture = releaseStick
    for (const [id,code] of [['fast','fast'],['shoot','shoot'],['pass','pass'],['switch','switch']] as const) {
      const button = get('#'+id)
      button.onpointerdown = e => {
        e.preventDefault()
        button.setPointerCapture(e.pointerId)
        button.classList.add('held')
        down(code)
      }
      button.onpointerup = () => up(code)
      button.onlostpointercapture = () => {
        button.classList.remove('held')
        up(code,true)
      }
    }
    window.addEventListener('resize',() => { if (dialog.open) draw(0) },{signal})
    signal?.addEventListener('abort',() => {
      window.clearInterval(inputTimer)
      cancelAnimationFrame(frame)
      dialog.close()
      view.dispose()
    },{once:true})
    draw(0)
    wait.hidden = true
    game.hidden = false
    lan?.loaded()
    frame = requestAnimationFrame(loop)
  } catch (error) {
    wait.textContent = 'Chưa thể mở sân. ' + (error instanceof Error ? error.message : 'Kiểm tra bộ mẫu Blender.')
    if (lan) {
      const exit = document.createElement('button')
      exit.className = 'primary wide'
      exit.textContent = 'Rời phòng'
      exit.onclick = leave
      wait.append(exit)
    }
  }
}
