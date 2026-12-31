import { networkLabel } from './socket.ts'
import { Recorder } from './recording.ts'
import { saveMatch } from './archive.ts'
import { openLibrary } from './library.ts'
import { meter } from './meter.ts'
import { keyEditor,type BarPosition,type CameraPreference,type Quality } from './preferences.ts'
import { options, skillHud } from './skillHud.ts'
import { barSweetSound, barTickSound, enableEffects, kickSound } from './hud.ts'
import { cancelPowerBar } from '../../shared/shots.ts'
import { skills, type Skill } from '../../shared/skills.ts'
import { calls } from '../../shared/futsal.ts'
import { HZ, fixedClock } from '../../shared/physics.ts'
import { teamNames, SLOT_ORDER, type RoomState } from '../../shared/protocol.ts'
import { inReach, practice, restart, stepPractice } from '../../shared/training.ts'
import { icon } from './icons.ts'
import { pitchView } from './pitch.ts'
import { ASSIST, CURL, POWER, POWER_BAR, fieldName, type Difficulty } from '../../shared/tuning.ts'
import { keyboard } from './controls.ts'
import { periods, timeText } from './periods.ts'
import { practiceSkill, readGameOptions, saveGameOptions, readProfile, wasdSetting } from './profile.ts'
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
      <section id="game" aria-label="${lan ? 'Trận '+networkLabel : 'Sân tập 3v3'}" hidden>
        <div class="scoreboard">
          <b class="red">Đỏ</b><strong id="reds">0</strong>
          <div><small>${lan ? networkLabel+' · 3v3' : 'Sân tập 3v3'}</small><time>00:00</time></div>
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
        <aside id="performance" hidden aria-label="Hiệu năng trận đấu"><div><strong></strong><canvas width="180" height="36"></canvas></div><span></span></aside>
        <div id="network-notice" role="status" hidden></div>
        <div id="abilities">
          <div id="skills"><canvas width="64" height="64"></canvas><strong></strong><span></span><i></i></div>
          <div id="special"><canvas width="64" height="64"></canvas><strong></strong><span></span></div>
        </div>
        <div id="call" role="status" hidden></div>
        <div class="match-bottom">
          <div id="active-player"><b></b><span></span></div>
          <div class="bindings"></div>
          <button id="bots">Đấu với máy</button>
          <button id="reset-ball" aria-label="Đặt lại bóng" title="Đặt lại bóng (B)">${icon('retry')}</button>
          ${lan ? '<div id="net-count"></div>' : ''}
        </div>
        <div class="touch-pad">
          <div id="stick" aria-label="Cần di chuyển"><i></i></div>
          <button id="switch" aria-label="Đổi người">${icon('swap')}</button>
          <button id="tackle">Tắc</button>
          <button id="fast">Chạy</button><button id="pass">Chuyền</button><button id="shoot">Sút</button>
        </div>
      </section>
      <dialog class="panel" aria-labelledby="pause-title">
        <section class="play-panel">
        <h2 id="pause-title">${lan ? 'Phòng ' + lan.room.code : 'Tạm dừng'}</h2>
        <div class="play-options">
        <div class="settings">
          <label for="scheme">Điều khiển</label>
          <select id="scheme"><option value="classic">Kiểu FO4 · Mũi tên</option><option value="wasd">Kiểu WASD</option></select>
        </div>
        <div class="settings"><label for="quality">Đồ họa 3D</label>
          <select id="quality"><option value="auto">Tự động</option><option value="fast">Ưu tiên FPS</option><option value="high">Sắc nét</option></select>
        </div>
        <div class="settings"><label for="camera-mode">Camera</label>
          <select id="camera-mode"><option value="tele">Tele Broadcast (FCO)</option><option value="close">Cận cảnh</option></select>
        </div>
        <div class="settings"><label for="bar-position">Vị trí thanh lực</label>
          <select id="bar-position"><option value="overhead">Trên đầu cầu thủ</option><option value="hud">Góc HUD (kiểu FCO)</option></select>
        </div>
        <div class="settings"><label for="level">Thủ môn AI</label><select id="level"><option value="easy">Dễ</option><option value="normal">Vừa</option><option value="hard">Khó</option></select></div>
        <div class="settings"><label for="special-choice">Kỹ năng</label><select id="special-choice">${options}</select></div>
        </div>
        <div class="perf-choice"><small id="special-hint"></small>
          <label><input type="checkbox" id="power-bar-toggle"> Thanh lực 4 vạch</label>
          <label><input type="checkbox" id="timed-finishing-toggle"> Timed Finishing</label>
          <label title="${lan ? 'Trận 3v3 dùng mức hỗ trợ của máy chủ' : ''}"><input type="checkbox" id="assist-toggle"> Hỗ trợ chuyền &amp; sút</label>
          <label><input type="checkbox" id="curl-trail-toggle"> Vệt bóng xoáy</label>
          <label><input type="checkbox" id="show-performance"> Hiệu năng · F3</label></div>
        <small id="storage-alert" hidden>Trình duyệt chặn lưu. Thiết lập chỉ có hiệu lực trong lần chơi này.</small>
        <small class="camera-tip">Cuộn chuột để chỉnh khoảng cách. Dùng nút kính lúp để xem toàn sân.</small>
        ${lan ? `
        <p>Trận ${networkLabel} vẫn tiếp tục khi mở menu. Mỗi người điều khiển một cầu thủ. Giữ phím sút để lấy lực rồi thả.</p>
        <div id="match-roster"></div>
        <div class="row"><button id="quit" class="secondary">Rời trận</button>
          <button id="resume" class="primary">${icon('play')} Tiếp tục</button></div>
        <button id="end-match" class="text-button" hidden>Đưa cả phòng về sảnh chờ</button>` : `
        <p>Đội đỏ tấn công sang phải. Di chuyển để rê bóng. Giữ nút sút để tăng lực rồi thả để sút theo hướng nhìn.</p>
        <p>Tắt “Đấu với máy” để tập tự do và đổi người. Bấm <b id="reset-label">B</b> để đặt lại bóng hoặc <b id="juggle-label">L</b> để tập volley trong Tập tự do.</p>
        <div class="practice-saves">
          <button id="save-practice">${icon('save')} Lưu replay</button>
          <button id="practice-history">${icon('history')} Lịch sử</button>
        </div>
        <small id="save-result" role="status"></small>
        <div class="row"><button id="again" class="secondary">Tập lại</button>
          <button id="resume" class="primary">${icon('play')} Tiếp tục</button></div>`}
        </section>
        <section class="key-panel">
        <h3>Phím điều khiển</h3>
        <details id="key-editor"><summary>Tùy chỉnh phím</summary>
          <div class="edit-toolbar"><small id="key-status" role="status"></small><button id="key-reset">Mặc định</button></div>
          <div id="key-grid"></div>
        </details>
        <div class="key-list"></div>
        </section>
      </dialog>
    </main>`
  const get = <T extends HTMLElement = HTMLElement>(selector: string) => root.querySelector<T>(selector)!
  const wait = get('#wait')
  const lifetime=lan?.abort??new AbortController()
  const signal=lifetime.signal
  if (!lan) window.addEventListener('pagehide',event=>{
    if (!event.persisted) lifetime.abort()
  },{signal})
  const leave = () => lan?.send({type:'leave'})
  try {
    const [profile,settings]=await Promise.all([readProfile(),readGameOptions()])
    POWER_BAR.enabled = settings.powerBar
    POWER_BAR.position = settings.barPosition
    POWER_BAR.timedFinishing = settings.timedFinishing
    ASSIST.enabled = lan ? true : settings.assist
    CURL.trail = settings.curlTrail
    const state = lan?.state ?? practice(profile.role,true)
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
    const view = await pitchView(get('#world'),get('#markers'),state,settings.quality)
    if (signal?.aborted) { view.dispose(); return }
    view.setCameraMode(settings.camera)
    const game = get('#game')
    const updatePeriod = lan && periods(game,lan)
    let wasd = await wasdSetting()
    if (signal?.aborted) { view.dispose(); return }
    const layout=()=>settings[wasd?'wasd':'classic']
    const createControls=()=>keyboard(state,!!lan,reset,wasd,layout())
    let controls=createControls()
    let help = controls.help()
    let attacking = true
    function hints() {
      scheme.options[0]!.text='Kiểu FO4 · '+(settings.classic.left==='ArrowLeft' && settings.classic.right==='ArrowRight' && settings.classic.up==='ArrowUp' && settings.classic.down==='ArrowDown'?'Mũi tên':'Tùy chỉnh')
      help = controls.help()
      get('.bindings').innerHTML = attacking ? help.bar : help.defense
      get('.key-list').innerHTML = help.detail
      if (!lan) {
        get('#reset-label').textContent=controls.label('reset')
        get('#juggle-label').textContent=controls.label('juggle')
      }
      get('#reset-ball').title='Đặt lại bóng ('+controls.label('reset')+')'
    }
    const scheme = get<HTMLSelectElement>('#scheme')
    hints()
    scheme.value = wasd ? 'wasd' : 'classic'
    const dialog = get<HTMLDialogElement>('dialog')
    async function saveOptions() {
      get('#storage-alert').hidden=await saveGameOptions(settings)
    }
    const edit=keyEditor(dialog,signal,next=>{
      settings[wasd?'wasd':'classic']=next
      rebuild()
      void saveOptions()
    })
    function rebuild() {
      controls.clear()
      controls=createControls()
      edit(layout(),wasd)
      hints()
    }
    edit(layout(),wasd)
    scheme.onchange = () => {
      wasd = scheme.value === 'wasd'
      rebuild()
      void wasdSetting(wasd)
    }
    const quality=get<HTMLSelectElement>('#quality')
    quality.value=settings.quality
    quality.onchange=()=>{
      settings.quality=quality.value as Quality
      view.setPreset(settings.quality)
      void saveOptions()
    }
    const cameraSelect=get<HTMLSelectElement>('#camera-mode')
    cameraSelect.value=settings.camera
    cameraSelect.onchange=()=>{
      settings.camera=cameraSelect.value as CameraPreference
      view.setCameraMode(settings.camera)
      void saveOptions()
    }
    const barPosSelect=get<HTMLSelectElement>('#bar-position')
    barPosSelect.value=settings.barPosition
    barPosSelect.onchange=()=>{
      settings.barPosition=barPosSelect.value as BarPosition
      POWER_BAR.position=settings.barPosition
      void saveOptions()
    }
    const showStats=get<HTMLInputElement>('#show-performance')
    const powerBarToggle=get<HTMLInputElement>('#power-bar-toggle')
    powerBarToggle.checked=settings.powerBar
    powerBarToggle.onchange=()=>{
      settings.powerBar=powerBarToggle.checked
      POWER_BAR.enabled=settings.powerBar
      cancelPowerBar(state.players[state.selected]!,false)
      void saveOptions()
    }
    const timedToggle=get<HTMLInputElement>('#timed-finishing-toggle')
    timedToggle.checked=settings.timedFinishing
    timedToggle.onchange=()=>{
      settings.timedFinishing=timedToggle.checked
      POWER_BAR.timedFinishing=settings.timedFinishing
      void saveOptions()
    }
    const assistToggle=get<HTMLInputElement>('#assist-toggle')
    assistToggle.disabled=!!lan
    assistToggle.checked=lan ? true : settings.assist
    assistToggle.onchange=()=>{
      settings.assist=assistToggle.checked
      ASSIST.enabled=settings.assist
      void saveOptions()
    }
    const curlTrailToggle=get<HTMLInputElement>('#curl-trail-toggle')
    curlTrailToggle.checked=settings.curlTrail
    curlTrailToggle.onchange=()=>{
      settings.curlTrail=curlTrailToggle.checked
      CURL.trail=settings.curlTrail
      void saveOptions()
    }
    const stats=meter(root,lan)
    const panel=get('#performance')
    showStats.checked=settings.stats
    panel.hidden=!settings.stats
    showStats.onchange=()=>{
      settings.stats=showStats.checked
      panel.hidden=!settings.stats
      void saveOptions()
    }
    const stick = get('#stick')
    const pad = get('#stick i')
    const bots = get('#bots')
    const zoom = get('#zoom')
    const goal = get('#goal')
    const current = get('#active-player')
    const timer = get('time')
    const red = get('#reds'), blue = get('#blues')
    let close = true, previous = 0, lastDraw=0, frame = 0, lastSelected = -1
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
      cancelPowerBar(state.players[state.selected]!, false)
      releaseStick()
      for (const b of root.querySelectorAll('.held')) b.classList.remove('held')
    }
    let lastBarTick = 0, lastSweetPlayed = -1, lastEffectTick = -1
    const abilities=skillHud(root,state,profile.audio)
    const skill=get('#skills'), skillName=get('#skills strong'), powerStatus=get('#skills span'), bar=get('#skills i')
    const call=get('#call'), foulCount=get('#match-line b')
    let hudDirty=false
    function draw(dt: number) {
      view.render(dt,close,lan?.room,false,controls.aim(x,z),controls.passAction()??'pass')
      updateHud()
    }
    function updateHud() {
      hudDirty=false
      showNetwork()
      if (state.selected !== lastSelected) {
        const model = view.models.find(m => m.role === state.players[state.selected]!.role)!
        get('#active-player b').textContent = String(model.team.number).padStart(2,'0')
        const name=lan ? lan.room.players.find(p => p.slot === lan.slot)!.name
          : state.selected===2 && profile.custom ? profile.name : state.selected===0 ? fieldName(0) : model.team.displayName
        get('#active-player span').textContent=name
        if (!lan) {
          get('#match-line span').textContent=name
        }
        current.classList.toggle('away',state.selected > 2)
        lastSelected = state.selected
      }
      const p = state.players[state.selected]!
      const near = inReach(p,state.ball) && state.heldBy<0
      const tag=controls.label('shoot')+' + '+controls.label('power')+' · PowerShot'
      if (skillName.textContent!==tag) skillName.textContent=tag
      const available=near && !state.pause && !p.recovery && !p.swing && !state.loose && (state.ball.y??0)<.42 &&
        (state.dribbler===state.selected || (state.dribbler<0 && Math.hypot(state.ball.vx,state.ball.vz)<10))
      const winding=p.swing?.kind==='power' && p.windup>0
      const text=winding?'Lấy đà':state.setPiece?'Bóng chết':p.reload?(p.reload/HZ).toFixed(1)+' s':available?'Sẵn sàng':'Cần bóng'
      if (powerStatus.textContent!==text) powerStatus.textContent=text
      const progress=winding ? 1-p.windup/(POWER.windup*HZ) : 1-p.reload/(POWER.cooldown*HZ)
      abilities.draw(controls.label('skill'),progress)
      bar.style.transform='scaleX('+progress+')'
      skill.classList.toggle('winding',!!winding)
      const holder=state.players[state.heldBy]
      const play=state.setPiece
      const foulText='Lỗi  '+state.fouls.join(' – ')
      if (foulCount.textContent!==foulText) foulCount.textContent=foulText
      const taker=play && (lan?.room.players.find(member=>member.slot===play.taker)?.name ?? 'Máy')
      const fixed=play && ['penalty','ten'].includes(play.kind)
      const notice=play ? calls[play.kind]+' · '+(play.team?'Xanh':'Đỏ')+
        (play.taker===state.selected ? ' · Bạn đá · '+(fixed ? controls.label('shoot') : controls.label('pass')+' / '+controls.label('shoot')) : ' · '+taker)+
        ' · '+Math.max(0,Math.ceil((play.kind==='penalty'?10:4)-play.time/HZ))+' s' : holder ? 'Thủ môn '+(holder.team?'Xanh':'Đỏ')+' giữ bóng · '+Math.ceil(4-holder.keeper!.timer/HZ)+' s' :
        state.kickoffLocked ? 'Giao bóng · '+(state.kickoffTeam?'Xanh':'Đỏ')+(state.kickoffTakerId===state.selected ? ' · Chuyền ('+controls.label('pass')+') hoặc Sút ('+controls.label('shoot')+')' : '') : ''
      if (call.textContent!==notice) {call.textContent=notice;call.hidden=!notice}
      current.classList.toggle('ready',available && !state.setPiece)
      if (near !== attacking) {
        attacking = near
        get('.bindings').innerHTML = attacking ? help.bar : help.defense
      }
      if (current.dataset.motion !== p.animation) current.dataset.motion = p.animation
      const style=p.swing?.kind??''
      if (current.dataset.shot!==style) current.dataset.shot=style
      if (current.dataset.barState!==p.barState) current.dataset.barState=p.barState
      const bz=p.barZone??''
      if (current.dataset.barZone!==bz) current.dataset.barZone=bz
      if (state.effect && state.effect.tick !== lastEffectTick) {
        lastEffectTick = state.effect.tick
        if (profile.audio) kickSound(state.effect.power, state.effect.kind)
      }
      if (POWER_BAR.enabled) {
        if (p.barState==='charging' && p.charge>=POWER_BAR.tapSeconds) {
          const now=performance.now()
          if (profile.audio && now-lastBarTick>=110) {
            lastBarTick=now
            barTickSound(p.barValue, p.barZone==='sweet')
          }
        }
        if (p.barState==='released' && p.barZone==='sweet' && p.barFeedback>=24 && lastSweetPlayed!==state.ticks) {
          lastSweetPlayed=state.ticks
          if (profile.audio) barSweetSound()
          if (typeof navigator!=='undefined' && typeof navigator.vibrate==='function') navigator.vibrate(25)
        }
      }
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
    let recording=lan ? undefined : new Recorder()
    const advance = fixedClock(() => {
      const input = controls.sample(x,z)
      if (lan) lan.command(input)
      else {
        stepPractice(state,input)
        hudDirty=true
        recording!.practice(state)
      }
    })
    let accepting = true
    let lastInput = performance.now()
    function networkInput() {
      const now = performance.now()
      const blocked = lan && (!lan.running || dialog.open || document.hidden)
      if (blocked && accepting) {
        clearInput()
        if (lan.running) lan.command(controls.sample(0,0))
      }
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
      const delta=previous ? Math.max(0,(now-previous)/1000) : 0
      const dt = Math.min(.2,delta)
      previous = now
      if (!lan) advance(dt)
      // Frame pacing only affects presentation, not command sampling or AI.
      if (!document.hidden && view.canRender(now)) {
        const elapsed=lastDraw ? Math.max(0,(now-lastDraw)/1000) : 0
        lastDraw=now
        const renderDt=Math.min(.2,elapsed)
        view.adapt(blocked || dialog.open ? 0 : renderDt)
        lan?.sample(renderDt,now)
        draw(renderDt)
        stats(blocked || dialog.open ? 0 : elapsed,view.percent,view.calls,view.memory)
      } else if (!document.hidden && hudDirty) {
        // A busy GPU must not delay skill, cooldown or contact feedback.
        updateHud()
      }
      frame = requestAnimationFrame(loop)
    }
    function pause() {
      if (dialog.open || lan?.clock.phase === 'result') return
      if (!lan) cancelAnimationFrame(frame)
      clearInput()
      if (lan?.running) {
        lan.command(controls.sample(0,0))
        accepting=false
      }
      if (!lan) picker.disabled=state.players.slice(0,3).some(p=>p.rest>0)
      if (recording) {
        get<HTMLButtonElement>('#save-practice').disabled=!recording.ready
        get('#save-result').textContent=recording.ready?'Lưu tối đa 6 phút gần nhất.':'Hãy chơi một lúc trước khi lưu.'
      }
      dialog.showModal()
    }
    function resume() {
      dialog.close()
      previous = lastDraw = 0
      cancelAnimationFrame(frame)
      frame = requestAnimationFrame(loop)
    }
    function reset() {
      clearInput()
      recording?.discontinuity()
      restart(state)
      state.fouls=[0,0]
      for (const p of state.players) p.rest=p.reload=0
      previous = lastDraw = 0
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
    } else {
      get('#practice-history').onclick=openLibrary
      get('#save-practice').onclick=async()=>{
        const id='practice-'+Date.now()+'-'+Math.random().toString(36).slice(2)
        const model=view.models.find(m=>m.role===state.players[2]!.role)
        const name=profile.custom?profile.name:model?.team.displayName??profile.name
        const saved=recording!.finish({id,slot:2,names:['','',name,'','','']})
        if (!saved?.body) return
        const button=get<HTMLButtonElement>('#save-practice')
        button.disabled=true
        const label=get('#save-result')
        label.textContent='Đang lưu…'
        const ok=await saveMatch(saved)
        label.textContent=ok?'Đã lưu vào Lịch sử.':'Chỉ lưu tạm đến khi đóng hoặc tải lại trang.'
      }
      get('#again').onclick = () => {
        recording=new Recorder()
        state.score = [0,0]
        state.ticks = 0
        red.textContent = blue.textContent = '0'
        reset()
        resume()
      }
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
    if (!lan) {
      // Changing mode can keep the same selected player. Refresh the mode HUD separately.
      function showMode() {
        bots.setAttribute('aria-pressed',String(state.bots))
        bots.title=state.bots?'Chuyển sang tập tự do':'Bật hai đồng đội máy và ba đối thủ máy'
        get('#match-line span:last-child').textContent=state.bots?'Đấu với máy':'Tập tự do'
        get('#switch').hidden=state.bots
      }
      showMode()
      bots.onclick=()=>{
        state.bots=!state.bots
        showMode()
        reset()
        hints()
      }
      get('#reset-ball').onclick=reset
    }
    function down(code: string) {
      if (dialog.open || (lan && !lan.running)) return
      // Free practice can restart even during the two-second goal celebration.
      if (state.pause && (lan || controls.key(code)!=='reset')) return
      if (profile.audio) enableEffects()
      if (controls.key(code)==='skill') abilities.attempt()
      controls.down(code)
    }
    function up(code: string, cancel = false) {
      controls.up(code,cancel || dialog.open || !!state.pause)
    }
    window.addEventListener('keydown',e => {
      if (dialog.open || e.altKey || e.metaKey || e.ctrlKey) return
      if (e.code === 'Escape') { e.preventDefault(); if (!e.repeat) pause(); return }
      if (e.code==='F3') {
        e.preventDefault()
        if (!e.repeat) showStats.click()
        return
      }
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
    if (matchMedia('(pointer:coarse) and (hover:none)').matches) {
      get('#special').onpointerdown=e=>{
        e.preventDefault()
        down('skill'); up('skill')
      }
      get('#skills').onpointerdown=e=>{
        e.preventDefault()
        if (!inReach(state.players[state.selected]!,state.ball)) return
        down('power'); down('shoot'); up('shoot',true); up('power')
      }
    }
    for (const [id,code] of [['tackle','tackle'],['fast','fast'],['shoot','shoot'],['pass','pass'],['switch','switch']] as const) {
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
    signal.addEventListener('abort',() => {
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
