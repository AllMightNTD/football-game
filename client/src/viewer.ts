import { HZ, clamp } from '../../shared/physics.ts'
import { CURL } from '../../shared/tuning.ts'
import { replayFile } from './archive.ts'
import { icon } from './icons.ts'
import { timeText } from './periods.ts'
import { pitchView } from './pitch.ts'
import { readGameOptions } from './profile.ts'
import { playback,type MatchInfo } from './recording.ts'

export async function showReplay(root:HTMLElement,info:MatchInfo,signal:AbortSignal) {
  if (signal.aborted) return
  const [file,settings]=await Promise.all([replayFile(info.id),readGameOptions()])
  CURL.trail=settings.curlTrail
  if (!file) throw Error('Replay không còn trên máy.')
  const track=await playback(file,info)
  if (signal.aborted) return
  const state=track.sample(0).state
  const room=info.room?{players:info.names.map((name,slot)=>({name,slot,online:true})).filter(p=>p.name)}:undefined
  const get=<T extends HTMLElement=HTMLElement>(s:string)=>root.querySelector<T>(s)!
  const area=document.createElement('div')
  area.className='replay-view'
  area.innerHTML=`<canvas aria-label="Phát lại trận đấu 3D"></canvas><canvas aria-hidden="true"></canvas>
    <div class="replay-score"><b>ĐỎ</b><strong></strong><small></small><strong></strong><b>XANH</b></div>
    <div class="replay-badge">● &nbsp; XEM LẠI</div>
    <div class="replay-bar">
      <div class="replay-track"><input type="range" aria-label="Thời điểm phát" min="0" step="1" value="0"><div></div></div>
      <div class="replay-controls">
        <button id="toggle-replay"></button>
        <button id="rewind-replay" title="Lùi 5 giây (←)" aria-label="Lùi 5 giây">−5s</button>
        <button id="forward-replay" title="Tiến 5 giây (→)" aria-label="Tiến 5 giây">+5s</button>
        <time></time>
        <span>Space · Phát / dừng &nbsp; ← → · Tua 5s</span>
        <select aria-label="Tốc độ phát" id="speed-replay">
          <option value=".5">0,5×</option><option value="1" selected>1×</option><option value="2">2×</option>
        </select>
        <select aria-label="Góc máy" id="camera-replay">
          <option value="wide">Toàn sân</option><option value="ball">Theo bóng</option><option value="player">Theo cầu thủ</option>
        </select>
      </div>
    </div>`
  area.style.visibility='hidden'
  root.append(area)
  const view=await pitchView(get('canvas'),get('canvas + canvas'),state,settings.quality)
  if (signal.aborted) { view.dispose(); return }
  const slider=get<HTMLInputElement>('input')
  const camera=get<HTMLSelectElement>('#camera-replay')
  const speed=get<HTMLSelectElement>('#speed-replay')
  const clock=get('time'),team=get('.replay-score small')
  const score=root.querySelectorAll('.replay-score strong')
  const play=get<HTMLButtonElement>('#toggle-replay')
  const loading=get('p')
  const stamp=(t:number)=>timeText(Math.floor(t/HZ))
  const total=stamp(track.duration)
  let at=0,last=0,frame=0,index=0,playing=false
  slider.max=String(track.duration)
  signal.addEventListener('abort',()=>{
    cancelAnimationFrame(frame)
    view.dispose()
  },{once:true})

  function draw(dt:number,seek=false) {
    try {
      const current=track.sample(at)
      const cut=seek || track.crosses(index,current.index)
      index=current.index
      // Clear optional events that are absent from the new packet when seeking back.
      Object.assign(state,{release:undefined,effect:undefined,impact:undefined,setPiece:undefined,scorer:undefined},current.state)
      if (cut) view.resetEffects()
      view.render(cut?0:dt,camera.value!=='wide',room,camera.value==='ball')
      score.forEach((node,i)=>node.textContent=String(state.score[i]))
      team.textContent=!room?'Tập luyện':current.phase==='first'?'Hiệp 1':current.phase==='interval'?'Hết H1':
        current.phase==='result'?'Hết giờ':'Hiệp 2'
      slider.value=String(Math.round(at))
      slider.setAttribute('aria-valuetext',stamp(at))
      slider.style.setProperty('--progress',100*at/track.duration+'%')
      clock.textContent=stamp(at)+' / '+total
    } catch {
      setPlaying(false)
      loading.hidden=false
      loading.textContent='Đoạn replay này bị lỗi. Hãy tua đến vị trí khác.'
    }
  }
  function loop(now:number) {
    if (!view.canRender(now)) {
      if(playing) frame=requestAnimationFrame(loop)
      return
    }
    const dt=last?Math.min(.25,Math.max(0,(now-last)/1000)):0
    last=now
    const step=dt*Number(speed.value)
    at=Math.min(track.duration,at+step*HZ)
    view.adapt(dt)
    draw(step)
    if (at>=track.duration) setPlaying(false)
    else if (playing) frame=requestAnimationFrame(loop)
  }
  function setPlaying(on:boolean) {
    cancelAnimationFrame(frame)
    playing=on
    last=0
    if (on && at>=track.duration) {
      at=0
      draw(0,true)
    }
    play.innerHTML=icon(on?'pause':at===track.duration?'retry':'play')
    play.title=on?'Tạm dừng (Space)':at===track.duration?'Phát lại (Space)':'Phát (Space)'
    play.setAttribute('aria-label',play.title)
    if (on) frame=requestAnimationFrame(loop)
  }
  function seek(to:number) {
    last=0
    at=clamp(to,0,track.duration)
    loading.hidden=true
    if (at===track.duration || !playing) setPlaying(false)
    draw(0,true)
  }
  for (const goal of info.goals) {
    const marker=document.createElement('button')
    marker.title=(goal.team?'Xanh':'Đỏ')+' ghi bàn · '+stamp(goal.at)
    marker.setAttribute('aria-label',marker.title)
    marker.className=goal.team?'away':'home'
    marker.style.left=100*goal.at/track.duration+'%'
    marker.onclick=()=>{seek(goal.at-3*HZ);setPlaying(true)}
    get('.replay-track div').append(marker)
  }
  play.onclick=()=>setPlaying(!playing)
  slider.oninput=()=>seek(slider.valueAsNumber)
  get('#rewind-replay').onclick=()=>seek(at-5*HZ)
  get('#forward-replay').onclick=()=>seek(at+5*HZ)
  camera.onchange=()=>{ draw(0); camera.blur() }
  speed.onchange=()=>speed.blur()
  root.addEventListener('wheel',event=>{
    if (event.ctrlKey || !(event.target instanceof HTMLCanvasElement)) return
    event.preventDefault()
    if (camera.value==='wide') camera.value='ball'
    view.magnify(event.deltaY)
    draw(0)
  },{passive:false,signal})
  window.addEventListener('keydown',e=>{
    if (e.altKey || e.ctrlKey || e.metaKey || e.target instanceof HTMLSelectElement) return
    if (e.code==='Space') {
      e.preventDefault()
      if (!e.repeat) setPlaying(!playing)
    } else if (e.code==='ArrowLeft'||e.code==='ArrowRight') {
      e.preventDefault()
      seek(at+(e.code==='ArrowLeft'?-5:5)*HZ)
    }
  },{signal})
  window.addEventListener('resize',()=>draw(0),{signal})
  document.addEventListener('visibilitychange',()=>{ if (document.hidden) setPlaying(false) },{signal})
  loading.hidden=true
  area.style.visibility='visible'
  draw(0,true)
  if (loading.hidden) setPlaying(true)
}
