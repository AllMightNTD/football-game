import { networkLabel } from './socket.ts'
import { HZ } from '../../shared/physics.ts'
import { winner } from '../../shared/rules.ts'
import { icon } from './icons.ts'
import { timeText } from './periods.ts'
import { library } from './archive.ts'
import { KEEP_MATCHES, KEEP_REPLAYS, type MatchInfo } from './recording.ts'
import { cachePanel } from './modelCache.ts'
import './library.css'

let active:HTMLDialogElement|undefined
export function closeLibrary() { active?.close() }

function matchRow(info:MatchInfo,playable:boolean) {
  const row=document.createElement('article')
  row.className='match-record'
  const win=winner(info.score)
  const result=!info.room?'Tập luyện':info.stopped?'Dừng sớm':win===null?'Hòa':
    win===(info.slot<3?0:1)?'Thắng':'Thua'
  row.innerHTML=`<div class="record-meta"><b></b><time></time></div>
    <div class="record-score">
      <span class="record-red"></span><strong></strong><span class="record-blue"></span>
      <small></small>
    </div>
    <button>${icon('play')} Xem lại</button>`
  const label=row.querySelector('b')!
  label.textContent=result
  label.className=result==='Thắng'?'won':result==='Thua'?'lost':''
  const stamp=new Date(info.created).toLocaleString('vi-VN',{
    hour:'2-digit',minute:'2-digit',day:'2-digit',month:'2-digit',year:'numeric',
  })
  row.querySelector('time')!.textContent=stamp
  for (const [i,node] of row.querySelectorAll('span').entries()) {
    const names=info.names.slice(i*3,i*3+3).filter(Boolean)
    node.textContent=names.join(' · ') || (info.room?'Máy':'Đội xanh')
    node.title=(i?'Xanh':'Đỏ')+' · '+node.textContent
  }
  row.querySelector('strong')!.textContent=info.score.join(' – ')
  const notes=[info.room?networkLabel+' '+info.room:'Sân tập',timeText(Math.floor(info.elapsed/HZ))]
  if (info.firstHalf) notes.push('H1 '+info.firstHalf.join('–'))
  if (info.excerpt) notes.push('6 phút cuối')
  if (info.gaps) notes.push('Mất tín hiệu '+info.gaps+' lần')
  row.querySelector('small')!.textContent=notes.join('  ·  ')
  const button=row.querySelector('button')!
  if (!playable) {
    button.disabled=true
    button.textContent='Chỉ kết quả'
  } else button.setAttribute('aria-label','Xem lại trận '+stamp)
  return row
}

export function openLibrary() {
  if (active?.open) return
  const box=document.createElement('dialog')
  active=box
  box.id='match-library'
  box.setAttribute('aria-label','Lịch sử thi đấu')
  box.innerHTML=`<section class="archive-list">
    <div class="archive-title"><div><small>SÂN PHỦI HÀ NỘI</small><h2>Lịch sử thi đấu</h2></div>
      <button class="square" aria-label="Đóng lịch sử">${icon('close')}</button></div>
    <div class="archive-tabs" role="group" aria-label="Lọc trận đấu">
      <button aria-pressed="true">Tất cả</button><button aria-pressed="false">${networkLabel}</button>
      <button aria-pressed="false">Tập luyện</button><small></small>
    </div>
    <div class="archive-rows">Đang đọc lịch sử…</div>
    <div class="archive-note"></div>
    <div class="archive-cache">${icon('cube')} <span></span><button disabled>Xóa cache 3D</button></div>
  </section><section class="replay-screen" hidden></section>`
  const list=box.querySelector<HTMLElement>('.archive-list')!
  const screen=box.querySelector<HTMLElement>('.replay-screen')!
  const rows=list.querySelector<HTMLElement>('.archive-rows')!
  const tabs=list.querySelectorAll<HTMLButtonElement>('.archive-tabs button')
  const count=list.querySelector('.archive-tabs small')!
  const note=list.querySelector('.archive-note')!
  let viewer:AbortController|undefined
  let focus:HTMLElement|undefined
  let filter=0
  function back() {
    viewer?.abort()
    viewer=undefined
    screen.replaceChildren()
    screen.hidden=true
    list.hidden=false
    box.classList.remove('watching')
    focus?.focus({preventScroll:true})
  }
  function watch(info:MatchInfo) {
    const current=new AbortController()
    viewer=current
    screen.hidden=false
    list.hidden=true
    box.classList.add('watching')
    screen.innerHTML=`<button class="replay-back">${icon('back')} Lịch sử</button>
      <p class="replay-loading" role="status">Đang dựng lại trận đấu…</p>`
    const exit=screen.querySelector('button')!
    exit.onclick=back
    exit.focus()
    void import('./viewer.ts').then(module=>module.showReplay(screen,info,current.signal)).catch(()=>{
      if (!current.signal.aborted) {
        current.abort()
        screen.querySelector('p')!.textContent='Không mở được replay. Hãy kiểm tra mẫu 3D hoặc chọn trận khác.'
      }
    })
  }
  box.oncancel=e=>{
    if (viewer) { e.preventDefault(); back() }
  }
  box.onclose=()=>{
    viewer?.abort()
    if (active===box) active=undefined
    box.remove()
  }
  list.querySelector('button')!.onclick=closeLibrary
  document.body.append(box)
  box.showModal()
  void cachePanel(list.querySelector('.archive-cache')!)
  void library().then(({matches,files,offline})=>{
    note.textContent=offline?'Có dữ liệu chỉ lưu tạm. Đóng hoặc tải lại trang có thể làm mất replay.':
      'Trình duyệt này giữ '+KEEP_MATCHES+' kết quả và '+KEEP_REPLAYS+' replay mới nhất.'
    function show(i:number) {
      filter=i
      tabs.forEach((b,n)=>b.setAttribute('aria-pressed',String(n===filter)))
      const found=matches.filter(m=>!filter || !!m.room===(filter===1))
      count.textContent=found.length+' trận'
      rows.replaceChildren()
      rows.scrollTop=0
      if (!found.length) {
        rows.innerHTML=`<div class="archive-empty">${icon('history')}<b>Chưa có trận đấu</b>
        <span>Trận ${networkLabel} tự lưu khi kết thúc. Trong sân tập, nhấn Esc rồi chọn Lưu replay.</span></div>`
      }
      for (const item of found) {
        const row=matchRow(item,files.has(item.id))
        const button=row.querySelector('button')!
        button.onclick=()=>{ focus=button; watch(item) }
        rows.append(row)
      }
    }
    tabs.forEach((b,i)=>b.onclick=()=>show(i))
    show(0)
  }).catch(()=>rows.textContent='Không đọc được lịch sử thi đấu trên trình duyệt này.')
}
