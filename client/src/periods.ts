import { HZ, TEAM_OUTFIELD } from '../../shared/physics.ts'
import { MATCH_DURATION, RESULTS, liveHalf, winner, type MatchClock } from '../../shared/rules.ts'
import type { Practice } from '../../shared/training.ts'
import type { LanSession } from './sync.ts'
import { ROLE_TAGS } from '../../shared/tuning.ts'

export function timeText(seconds: number) {
  const s = Math.max(0, Math.floor(seconds))
  return String(Math.floor(s / 60)).padStart(2, '0') + ':' + String(s % 60).padStart(2, '0')
}

export interface PeriodCallbacks {
  lan?: LanSession
  onRematch?: () => void
  onLeave?: () => void
}

export function periods(game: HTMLElement, state: Practice, getClock: () => MatchClock, cb: PeriodCallbacks) {
  const timer = game.querySelector<HTMLElement>('#clock-time')!
  const phaseTag = game.querySelector<HTMLElement>('#clock-phase')!
  const overlay = document.createElement('div')
  overlay.id = 'period'
  overlay.hidden = true
  overlay.innerHTML = `
    <div id="kickoff">
      <strong></strong>
      <div><span></span><b></b></div>
    </div>
    <section id="summary" aria-labelledby="result-title">
      <small>VOLTA LIVE · HẾT GIỜ</small>
      <h2 id="result-title"></h2>
      <div class="score-strip">
        <span class="home">NHÀ</span>
        <strong id="final-score"></strong>
        <span class="away">KHÁCH</span>
      </div>
      <p id="result-note"></p>
      <div class="summary-actions">
        <button id="summary-rematch" class="primary">Đá lại</button>
        <button id="summary-leave" class="secondary">Về sảnh</button>
      </div>
      <i id="summary-bar"></i>
    </section>`
  game.append(overlay)
  const get = (selector: string) => overlay.querySelector<HTMLElement>(selector)!
  const intro = get('#kickoff'), board = get('#summary')
  const rematchBtn = overlay.querySelector<HTMLButtonElement>('#summary-rematch')!
  const leaveBtn = overlay.querySelector<HTMLButtonElement>('#summary-leave')!
  const summaryBar = get('#summary-bar')

  rematchBtn.onclick = () => {
    if (cb.lan) cb.lan.send({ type: 'stop', match: cb.lan.match })
    else cb.onRematch?.()
  }
  leaveBtn.onclick = () => {
    if (cb.lan) cb.lan.send({ type: 'leave' })
    else cb.onLeave?.()
  }

  let last = ''
  return () => {
    const clock = getClock()
    const synced = cb.lan ? cb.lan.synced : true
    const { phase, remaining, overtimeTicks } = clock
    const seconds = Math.ceil(remaining / HZ)
    const [home, away] = state.score
    const key = [synced, phase, seconds, Math.floor(overtimeTicks / HZ), home, away, cb.lan?.host ?? true].join('/')
    if (last === key) return
    last = key

    game.dataset.phase = synced ? phase : 'loading'
    if (!synced) {
      phaseTag.textContent = 'VOLTA'
      timer.textContent = timeText(MATCH_DURATION / HZ)
      overlay.hidden = true
      return
    }

    if (phase === 'goldenGoal') {
      phaseTag.textContent = 'BÀN THẮNG VÀNG'
      phaseTag.classList.add('golden')
      timer.textContent = '+' + timeText(Math.floor(overtimeTicks / HZ))
      timer.classList.add('urgent')
    } else {
      phaseTag.textContent = 'VOLTA'
      phaseTag.classList.remove('golden')
      timer.textContent = timeText(phase === 'countdown' ? MATCH_DURATION / HZ : phase === 'result' ? 0 : seconds)
      timer.classList.toggle('urgent', phase === 'live' && seconds <= 15)
    }

    overlay.hidden = liveHalf(clock)
    if (overlay.hidden) return

    const isCountdown = phase === 'countdown'
    intro.hidden = !isCountdown
    board.hidden = isCountdown

    if (isCountdown) {
      const slot = cb.lan ? cb.lan.slot : state.selected
      const isHome = slot < TEAM_OUTFIELD
      get('#kickoff strong').textContent = String(Math.max(1, seconds))
      get('#kickoff span').textContent = isHome ? 'ĐỘI NHÀ →' : '← ĐỘI KHÁCH'
      get('#kickoff b').textContent = `Vị trí ${ROLE_TAGS[slot % TEAM_OUTFIELD]} · 4 phút · Bàn thắng vàng`
      return
    }

    const won = winner(state.score)
    const side = (cb.lan ? cb.lan.slot : state.selected) < TEAM_OUTFIELD ? 0 : 1
    get('#result-title').textContent = won === null ? 'Hòa' : won === side ? 'Chiến thắng' : 'Thất bại'
    get('#final-score').textContent = `${home} – ${away}`

    if (cb.lan) {
      get('#result-note').textContent = `Tự về phòng chờ sau ${Math.max(0, seconds)} giây`
      rematchBtn.textContent = 'Về phòng chờ ngay'
      rematchBtn.hidden = !cb.lan.host
      leaveBtn.hidden = false
      summaryBar.hidden = false
      summaryBar.style.transform = `scaleX(${Math.max(0, remaining / RESULTS)})`
    } else {
      get('#result-note').textContent = clock.overtimeTicks > 0 ? 'Kết thúc bằng Bàn thắng vàng' : 'Hết 4 phút thi đấu'
      rematchBtn.textContent = 'Đá lại'
      rematchBtn.hidden = false
      leaveBtn.hidden = false
      summaryBar.hidden = true
    }
  }
}
