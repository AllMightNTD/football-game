import { networkLabel } from './socket.ts'
import { teamNames } from '../../shared/protocol.ts'
import { HZ } from '../../shared/physics.ts'
import { HALF, INTERVAL, RESULTS, liveHalf, winner, type Phase } from '../../shared/rules.ts'
import type { LanSession } from './sync.ts'
import { OUTFIELD } from '../../shared/tuning.ts'

const titles: Record<Phase,string> = {
  countdown:'Sắp bắt đầu', first:'Hiệp 1', interval:'Giữa hiệp', second:'Hiệp 2', result:'Hết giờ',
}

export function timeText(seconds:number) {
  return String(Math.floor(seconds/60)).padStart(2,'0') + ':' + String(seconds%60).padStart(2,'0')
}

export function periods(game: HTMLElement, lan: LanSession) {
  const timer = game.querySelector('time')!
  const label = game.querySelector('.scoreboard small')!
  const overlay = document.createElement('div')
  overlay.id = 'period'
  overlay.hidden = true
  overlay.innerHTML = `
    <div id="kickoff">
      <strong></strong><span></span><b></b>
    </div>
    <section id="summary" aria-labelledby="result-title">
      <small></small><h2 id="result-title"></h2>
      <div class="score-strip"><b class="red">Đỏ</b><strong></strong><b class="blue">Xanh</b></div>
      <div class="team-names"><span></span><span></span></div>
      <div class="split"><span></span><span></span></div>
      <p></p>
      <button class="primary" hidden>Về phòng chờ ngay</button>
      <i></i>
    </section>`
  game.append(overlay)
  const get = (selector:string) => overlay.querySelector<HTMLElement>(selector)!
  const board = get('#summary'), intro = get('#kickoff')
  const back = overlay.querySelector('button')!
  back.onclick = () => lan.send({type:'stop',match:lan.match})
  let last = ''
  return () => {
    const {phase,remaining,firstHalf} = lan.clock
    const seconds = Math.ceil(remaining/HZ)
    const {score} = lan.state
    const key = [lan.synced,phase,seconds,lan.host,...score].join('/')
    if (last===key) return
    last = key
    game.dataset.phase = lan.synced ? phase : 'loading'
    label.textContent = lan.synced ? titles[phase] : networkLabel+' · 3v3'
    timer.textContent = timeText(phase==='countdown' ? HALF/HZ : phase==='result' ? 0 : seconds)
    timer.classList.toggle('urgent',liveHalf(lan.clock) && seconds<=15)
    overlay.hidden = !lan.synced || liveHalf(lan.clock)
    if (overlay.hidden) return
    const introMode = phase==='countdown'
    intro.hidden = !introMode
    board.hidden = introMode
    if (introMode) {
      get('#kickoff strong').textContent = String(seconds)
      get('#kickoff span').textContent = lan.slot < 3 ? 'Đội Đỏ   →' : '←   Đội Xanh'
      get('#kickoff b').textContent = OUTFIELD[lan.slot%3]+' · Đỏ giao bóng'
      return
    }
    const end = phase==='result'
    const won = winner(score)
    const [red,blue] = score
    const [a,b] = firstHalf
    const side = lan.slot < 3 ? 0 : 1
    get('#summary small').textContent = end ? 'Kết quả · Phòng '+lan.room.code : 'Hết hiệp 1'
    get('#result-title').textContent = !end ? 'Nghỉ giữa hiệp' : won===null ? 'Hai đội hòa' :
      won===side ? 'Đội bạn thắng!' : 'Đội bạn thua'
    get('.team-names span').textContent=teamNames(lan.room,0)
    get('.team-names span:last-child').textContent=teamNames(lan.room,1)
    get('.score-strip strong').textContent = red+' – '+blue
    get('.split span').textContent = end ? 'Hiệp 1  ·  '+a+' – '+b : 'Xanh giao bóng hiệp 2'
    get('.split span:last-child').textContent = end ? 'Hiệp 2  ·  '+(red-a)+' – '+(blue-b) :
      (side===0 ? 'Bạn tấn công sang phải →' : '← Bạn tấn công sang trái')
    get('#summary p').textContent = (end ? 'Xem lại ở Lịch sử · Tự về phòng chờ sau ' : 'Hiệp 2 bắt đầu sau ')+seconds+' giây'
    back.hidden = !end || !lan.host
    get('#summary i').style.transform = 'scaleX('+remaining/(end ? RESULTS : INTERVAL)+')'
  }
}
