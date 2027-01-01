import { enableEffects, kickSound, wallSound, whistleSound } from './hud.ts'
import { cancelPowerBar, isPassBarKind } from '../../shared/shots.ts'
import { HZ, TEAM_OUTFIELD, clamp, fixedClock } from '../../shared/physics.ts'
import { calls } from '../../shared/futsal.ts'
import { liveHalf, matchClock, stepMatch, type MatchClock } from '../../shared/rules.ts'
import { maybeAutoSwitch, practice, restart, selectClosestHome } from '../../shared/training.ts'
import { pitchView } from './pitch.ts'
import { ASSIST, PLAYER_COLORS, POWER_BAR, ROLE_TAGS, TEAMWORK } from '../../shared/tuning.ts'
import { keyboard } from './controls.ts'
import { periods } from './periods.ts'
import { readProfile, saveProfile } from './profile.ts'
import { mountSettings } from './settingsPanel.ts'
import type { LanSession } from './sync.ts'
import './training.css'

export async function showTraining(root: HTMLElement, lan?: LanSession) {
  document.title = (lan ? 'Phòng ' + lan.room.code + ' · ' : '') + 'VOLTA LIVE'
  document.body.classList.add('training')
  root.innerHTML = `
    <main class="court">
      <canvas id="world" aria-label="Sân Volta Live 5v5"></canvas>
      <canvas id="markers" aria-hidden="true"></canvas>
      <div id="wait" role="status">Đang vào sân…</div>
      <section id="game" aria-label="Volta Live 5v5" hidden>
        <div class="scoreboard" aria-label="Bảng tỉ số">
          <span class="team home">NHÀ</span>
          <strong id="home-score">0</strong>
          <strong id="away-score">0</strong>
          <span class="team away">KHÁCH</span>
          <div class="clock-box">
            <small id="clock-phase">VOLTA</small>
            <time id="clock-time">04:00</time>
          </div>
        </div>
        <div id="goal" role="status" hidden></div>
        <div id="call" role="status" hidden></div>
        <div id="network-notice" role="status" hidden></div>
        <aside id="player-hud" aria-label="Cầu thủ đang điều khiển">
          <div class="hud-top">
            <em id="hud-role">ST</em>
            <strong id="hud-name"></strong>
          </div>
          <div class="hud-row">
            <span>Thể lực</span>
            <div class="meter-track"><i id="stamina-fill"></i></div>
          </div>
          <div class="hud-row">
            <span>Lực</span>
            <div class="power-track">
              <i id="power-fill"></i>
              <b></b><b></b><b></b>
            </div>
          </div>
          <div class="hud-row">
            <span id="tw-label">Teamwork</span>
            <div class="meter-track tw-track"><i id="tw-fill"></i></div>
          </div>
        </aside>
      </section>
      <dialog id="pause-dialog" class="pause-modal" aria-labelledby="pause-title">
        <h2 id="pause-title">${lan ? 'Phòng ' + lan.room.code : 'Tạm dừng'}</h2>
        <div id="pause-settings"></div>
        <div class="pause-actions">
          <button id="resume" class="primary">Tiếp tục</button>
          ${lan
            ? '<button id="leave-match" class="secondary danger">Rời trận</button>'
            : '<button id="rematch" class="secondary">Chơi lại</button><button id="leave-match" class="secondary danger">Về sảnh</button>'}
        </div>
      </dialog>
    </main>`

  const get = <T extends HTMLElement = HTMLElement>(selector: string) => root.querySelector<T>(selector)!
  const wait = get('#wait')
  const lifetime = lan?.abort ?? new AbortController()
  const signal = lifetime.signal
  if (!lan) window.addEventListener('pagehide', event => { if (!event.persisted) lifetime.abort() }, { signal })

  const leaveMatch = () => {
    if (lan) lan.send({ type: 'leave' })
    else location.href = '/'
  }

  try {
    const profile = await readProfile()
    const state = lan?.state ?? practice('striker', true)
    let soloClock: MatchClock = matchClock()
    if (!lan) state.seed = Math.floor(Math.random() * 0x7fffffff)
    ASSIST.passMode = profile.passAssist
    ASSIST.shotMode = profile.shotAssist
    state.autoSwitch = profile.autoSwitch

    const view = await pitchView(get<HTMLCanvasElement>('#world'), get<HTMLCanvasElement>('#markers'), state)
    if (signal.aborted) { view.dispose(); return }

    const game = get('#game')
    const dialog = get<HTMLDialogElement>('#pause-dialog')

    let wasd = profile.wasd
    let audio = profile.audio
    let overheadBar = profile.overheadBar
    let controls = keyboard(state, !!lan, wasd)

    mountSettings(get('#pause-settings'), profile, patch => {
      if (patch.wasd !== undefined) {
        wasd = patch.wasd
        controls.clear()
        controls = keyboard(state, !!lan, wasd)
      }
      if (patch.audio !== undefined) {
        audio = patch.audio
        if (audio) enableEffects()
      }
      if (patch.passAssist !== undefined) ASSIST.passMode = patch.passAssist
      if (patch.shotAssist !== undefined) ASSIST.shotMode = patch.shotAssist
      if (patch.autoSwitch !== undefined) state.autoSwitch = patch.autoSwitch
      if (patch.overheadBar !== undefined) overheadBar = patch.overheadBar
      void saveProfile(patch)
    })

    function resetSoloMatch() {
      clearInput()
      soloClock = matchClock()
      state.score = [0, 0]
      state.ticks = 0
      state.teamwork = [0, 0]
      state.teamworkActive = [0, 0]
      state.selected = 3
      restart(state, 0)
      previous = lastDraw = 0
      draw(0)
    }

    const updatePeriod = periods(game, state, () => (lan ? lan.clock : soloClock), {
      lan,
      onRematch: () => { resetSoloMatch(); resume() },
      onLeave: leaveMatch,
    })

    const homeScore = get('#home-score')
    const awayScore = get('#away-score')
    const goal = get('#goal')
    const call = get('#call')
    const netStatus = get('#network-notice')
    const playerHud = get('#player-hud')
    const hudRole = get('#hud-role')
    const hudName = get('#hud-name')
    const staminaFill = get('#stamina-fill')
    const powerFill = get('#power-fill')
    const twFill = get('#tw-fill')
    const twLabel = get('#tw-label')

    let previous = 0, lastDraw = 0, frame = 0, lastSelected = -1
    let lastEffectTick = -1, lastWallTick = -1, lastPhase = ''
    let hudDirty = false

    function clearInput() {
      controls.clear()
      state.charge = 0
      cancelPowerBar(state.players[state.selected]!, false)
    }

    function updateHud() {
      hudDirty = false
      const clock = lan ? lan.clock : soloClock
      if (lan) {
        const note = !lan.online ? 'Mất kết nối · Đang nối lại…' : !lan.synced ? 'Đang chờ các người chơi…' : ''
        if (netStatus.textContent !== note) netStatus.textContent = note
        if (netStatus.hidden !== !note) netStatus.hidden = !note
      }

      if (clock.phase !== lastPhase) {
        if (audio && (clock.phase === 'live' || clock.phase === 'goldenGoal' || clock.phase === 'result')) {
          whistleSound(clock.phase === 'result')
        }
        lastPhase = clock.phase
      }

      updatePeriod()

      if (state.selected !== lastSelected) {
        const roleIdx = state.selected % TEAM_OUTFIELD
        hudRole.textContent = ROLE_TAGS[roleIdx]!
        hudRole.style.setProperty('--slot-color', PLAYER_COLORS[roleIdx]!)
        const seatName = lan?.room.players.find(p => p.slot === lan.slot)?.name
        hudName.textContent = seatName ?? profile.name
        playerHud.classList.toggle('away', state.selected >= TEAM_OUTFIELD)
        lastSelected = state.selected
      }

      const p = state.players[state.selected]!
      const team = p.team
      staminaFill.style.transform = `scaleX(${clamp(p.stamina, 0, 1)})`
      staminaFill.classList.toggle('low', p.stamina < .28)

      const charging = p.barState === 'charging' && p.charge >= POWER_BAR.showThreshold && !!p.barKind
      const showing = charging || (p.barFeedback > 0 && !!p.barKind)
      const gauge = showing ? clamp(charging ? p.barValue : p.barReleasedValue, 0, 1) : 0
      const isPass = isPassBarKind(p.barKind) || p.barKind === 'keeperThrow' || p.barKind === 'keeperPunt'
      powerFill.style.transform = `scaleX(${gauge})`
      powerFill.dataset.kind = !showing ? '' : isPass ? 'pass' : gauge > .82 ? 'high' : 'shot'

      const twActive = state.teamworkActive[team]
      const twRatio = twActive > 0 ? twActive / (TEAMWORK.durationSec * HZ) : state.teamwork[team] / TEAMWORK.max
      twFill.style.transform = `scaleX(${clamp(twRatio, 0, 1)})`
      twFill.classList.toggle('active', twActive > 0)
      twFill.classList.toggle('ready', twActive === 0 && state.teamwork[team] >= TEAMWORK.max)
      const twKey = wasd ? 'Y' : 'R'
      const nextTwText = twActive > 0 ? 'TEAMWORK' : state.teamwork[team] >= TEAMWORK.max ? `Teamwork (${twKey})` : 'Teamwork'
      if (twLabel.textContent !== nextTwText) twLabel.textContent = nextTwText

      const play = state.setPiece
      const notice = play ? `${calls[play.kind]} · ${play.team ? 'Khách' : 'Nhà'}` : ''
      if (call.textContent !== notice) { call.textContent = notice; call.hidden = !notice }

      if (state.effect && state.effect.tick !== lastEffectTick) {
        lastEffectTick = state.effect.tick
        if (audio) kickSound(state.effect.power, state.effect.kind)
      }
      if (state.wallBounceTick >= 0 && state.wallBounceTick !== lastWallTick) {
        lastWallTick = state.wallBounceTick
        if (audio) wallSound()
      }

      if (homeScore.textContent !== String(state.score[0]) || awayScore.textContent !== String(state.score[1])) {
        homeScore.textContent = String(state.score[0])
        awayScore.textContent = String(state.score[1])
      }

      const celebrating = state.pause > 0 && liveHalf(clock)
      if (goal.hidden && celebrating) {
        goal.textContent = clock.phase === 'goldenGoal'
          ? 'BÀN THẮNG VÀNG!'
          : state.scorer === 0 ? 'GOAL · ĐỘI NHÀ' : 'GOAL · ĐỘI KHÁCH'
        goal.hidden = false
        clearInput()
      } else if (!goal.hidden && !celebrating) {
        goal.hidden = true
      }
    }

    function draw(dt: number) {
      view.render(dt, lan?.room, overheadBar)
      updateHud()
    }

    const advance = fixedClock(() => {
      const input = controls.sample()
      if (lan) {
        lan.command(input)
      } else {
        if (input.change && !state.pause && !state.setPiece && liveHalf(soloClock)) {
          cancelPowerBar(state.players[state.selected]!, false)
          state.selected = selectClosestHome(state)
          state.autoSwitchCooldown = 36
        } else if (liveHalf(soloClock)) {
          maybeAutoSwitch(state, input)
        }
        const commands = Array(TEAM_OUTFIELD * 2).fill(undefined)
        commands[state.selected] = input
        stepMatch(soloClock, state, commands)
        state.charge = state.players[state.selected]!.charge
        hudDirty = true
      }
    })

    let accepting = true
    let lastInput = performance.now()
    function networkInput() {
      const now = performance.now()
      const blocked = lan && (!lan.running || dialog.open || document.hidden)
      if (blocked && accepting) {
        clearInput()
        if (lan.running) lan.command(controls.sample())
      }
      if (!blocked && accepting) advance(Math.min(.1, (now - lastInput) / 1000))
      accepting = !blocked
      lastInput = now
    }
    const inputTimer = lan ? window.setInterval(networkInput, 1000 / HZ) : undefined

    function loop(now: number) {
      const clock = lan ? lan.clock : soloClock
      const blocked = lan ? !lan.running : !liveHalf(soloClock) && soloClock.phase === 'result'
      if (clock.phase === 'result' && dialog.open) dialog.close()
      if ((blocked || dialog.open || document.hidden) && previous && now - previous < 1000 / (document.hidden ? 4 : 24)) {
        frame = requestAnimationFrame(loop)
        return
      }
      const delta = previous ? Math.max(0, (now - previous) / 1000) : 0
      const dt = Math.min(.2, delta)
      previous = now
      if (!lan && !dialog.open) advance(dt)
      if (!document.hidden && !dialog.open && view.canRender(now)) {
        const elapsed = lastDraw ? Math.max(0, (now - lastDraw) / 1000) : 0
        lastDraw = now
        const renderDt = Math.min(.2, elapsed)
        view.adapt(blocked ? 0 : renderDt)
        lan?.sample(renderDt, now)
        draw(renderDt)
      } else if (!document.hidden && (hudDirty || (lan && dialog.open))) {
        lan?.sample(dt, now)
        updateHud()
      }
      frame = requestAnimationFrame(loop)
    }

    function pause() {
      const clock = lan ? lan.clock : soloClock
      if (dialog.open || clock.phase === 'result') return
      if (!lan) cancelAnimationFrame(frame)
      clearInput()
      if (lan?.running) {
        lan.command(controls.sample())
        accepting = false
      }
      dialog.showModal()
    }

    function resume() {
      if (!dialog.open) return
      dialog.close()
      previous = lastDraw = 0
      cancelAnimationFrame(frame)
      frame = requestAnimationFrame(loop)
    }

    get('#resume').onclick = resume
    get('#leave-match').onclick = leaveMatch
    if (!lan) {
      get('#rematch').onclick = () => {
        resetSoloMatch()
        resume()
      }
    }
    dialog.oncancel = e => { e.preventDefault(); resume() }

    function down(code: string) {
      const clock = lan ? lan.clock : soloClock
      if (dialog.open || !liveHalf(clock) || state.pause || (lan && !lan.running)) return
      if (audio) enableEffects()
      controls.down(code)
    }
    function up(code: string, cancel = false) {
      controls.up(code, cancel || dialog.open || !!state.pause)
    }

    window.addEventListener('keydown', e => {
      if (e.altKey || e.metaKey || e.ctrlKey) return
      if (e.code === 'Escape') {
        e.preventDefault()
        if (!e.repeat) {
          if (dialog.open) resume()
          else pause()
        }
        return
      }
      if (dialog.open || !controls.codes.has(e.code)) return
      e.preventDefault()
      if (!e.repeat) down(e.code)
    }, { signal })
    window.addEventListener('keyup', e => up(e.code), { signal })
    window.addEventListener('blur', clearInput, { signal })
    document.addEventListener('visibilitychange', () => {
      if (document.hidden && lan) clearInput()
      else if (document.hidden && !lan && liveHalf(soloClock)) pause()
    }, { signal })
    window.addEventListener('resize', () => { if (dialog.open) draw(0) }, { signal })

    signal.addEventListener('abort', () => {
      window.clearInterval(inputTimer)
      cancelAnimationFrame(frame)
      dialog.close()
      view.dispose()
    }, { once: true })

    draw(0)
    wait.hidden = true
    game.hidden = false
    lan?.loaded()
    frame = requestAnimationFrame(loop)
  } catch (error) {
    wait.textContent = 'Chưa thể mở sân. ' + (error instanceof Error ? error.message : '')
    const exit = document.createElement('button')
    exit.className = 'primary'
    exit.textContent = 'Về sảnh'
    exit.onclick = leaveMatch
    wait.append(exit)
  }
}
