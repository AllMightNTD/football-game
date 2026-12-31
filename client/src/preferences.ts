export type Quality='auto'|'fast'|'high'
export type CameraPreference='tele'|'close'
export type BarPosition='overhead'|'hud'
export const names={
  left:'Sang trái',up:'Đi lên',down:'Đi xuống',right:'Sang phải',fast:'Tăng tốc',
  shoot:'Sút / áp sát',pass:'Chuyền',power:'Sút mạnh',curl:'Cứa lòng',chip:'Lốp bóng',
  through:'Chọc khe',lob:'Bổng / lốp',loft:'Chuyền bổng',shield:'Rê sát chân',
  feint:'Đảo hướng',tackle:'Tắc bóng',skill:'Kỹ năng',slide:'Xoạc',switch:'Đổi người',
  reset:'Đặt lại bóng',juggle:'Tâng bóng',
}
export type Action=keyof typeof names
export type Layout=Partial<Record<Action,string>>
export type Preferences={quality:Quality;camera:CameraPreference;barPosition:BarPosition;stats:boolean;powerBar:boolean;timedFinishing:boolean;assist:boolean;curlTrail:boolean;classic:Layout;wasd:Layout}
export function defaults(wasd:boolean):Layout {
  return wasd ? {
    left:'KeyA',up:'KeyW',down:'KeyS',right:'KeyD',fast:'ShiftLeft',shoot:'Space',
    pass:'KeyX',power:'KeyP',curl:'KeyZ',through:'KeyF',lob:'KeyQ',loft:'KeyR',
    shield:'KeyE',feint:'KeyV',tackle:'KeyT',skill:'KeyY',slide:'KeyG',switch:'KeyC',
    reset:'KeyB',juggle:'KeyL',
  } : {
    left:'ArrowLeft',up:'ArrowUp',down:'ArrowDown',right:'ArrowRight',fast:'KeyE',
    shoot:'KeyD',pass:'KeyS',power:'KeyF',curl:'KeyZ',chip:'KeyX',through:'KeyW',
    lob:'KeyQ',loft:'KeyA',shield:'KeyC',feint:'ShiftLeft',tackle:'Space',
    skill:'KeyR',reset:'KeyB',juggle:'KeyL',
  }
}
export const normalizeKey=(code:string)=>code==='ShiftRight'?'ShiftLeft':code
export const allowedKey=(code:string)=>/^(Key[A-Z]|Digit[0-9]|Arrow(Left|Right|Up|Down)|ShiftLeft|Space)$/.test(code)
const captions:Record<string,string>={ArrowLeft:'←',ArrowRight:'→',ArrowUp:'↑',ArrowDown:'↓',ShiftLeft:'Shift'}
export const caption=(code:string)=>captions[code]??code.replace(/^(Key|Digit)/,'')

function restore(wasd:boolean,saved?:Layout) {
  const map=defaults(wasd)
  if (!saved) return map
  const used=new Set<string>()
  for (const id of Object.keys(map) as Action[]) {
    const code=saved[id]??map[id]!
    if (typeof code!=='string'||!allowedKey(code)||used.has(code)) return defaults(wasd)
    used.add(code)
    map[id]=code
  }
  return map
}

export function preferences(saved?:Partial<Preferences>):Preferences {
  return {
    quality:saved?.quality==='fast'||saved?.quality==='high'?saved.quality:'auto',
    camera:saved?.camera==='close'?'close':'tele',
    barPosition:saved?.barPosition==='hud'?'hud':'overhead',
    stats:saved?.stats===true,powerBar:saved?.powerBar!==false,timedFinishing:saved?.timedFinishing===true,
    assist:saved?.assist!==false,curlTrail:saved?.curlTrail!==false,
    classic:restore(false,saved?.classic),wasd:restore(true,saved?.wasd),
  }
}

// The same mapping drives keyboard input, HUD hints and the pause menu.
export function keyEditor(dialog:HTMLDialogElement,signal:AbortSignal|undefined,
  update:(layout:Layout)=>void) {
  const grid=dialog.querySelector<HTMLElement>('#key-grid')!
  const status=dialog.querySelector<HTMLElement>('#key-status')!
  let waiting:Action|undefined,layout:Layout={},wasd=false
  function cancel() {
    waiting=undefined
    status.textContent='Chọn một thao tác rồi nhấn phím mới. Esc để hủy.'
    for(const button of grid.querySelectorAll('button')) button.setAttribute('aria-pressed','false')
  }
  function draw(next:Layout,alternate:boolean) {
    layout=next
    wasd=alternate
    grid.replaceChildren()
    for (const id of Object.keys(layout) as Action[]) {
      const button=document.createElement('button')
      button.type='button'
      button.dataset.action=id
      const label=document.createElement('kbd')
      label.textContent=caption(layout[id]!)
      const name=!wasd && id==='pass'?'Chuyền / đổi người':!wasd && id==='loft'?'Bổng / xoạc':names[id]
      button.append(name,label)
      button.onclick=()=>{
        cancel()
        waiting=id
        button.setAttribute('aria-pressed','true')
        status.textContent='Nhấn phím mới cho “'+name+'” hoặc Esc để hủy.'
      }
      grid.append(button)
    }
    cancel()
  }
  dialog.querySelector<HTMLButtonElement>('#key-reset')!.onclick=()=>update(defaults(wasd))
  dialog.addEventListener('close',cancel,{signal})
  grid.closest('details')!.addEventListener('toggle',cancel,{signal})
  dialog.addEventListener('keydown',event=>{
    if (!waiting || event.altKey || event.metaKey || event.ctrlKey) return
    if(event.code==='Tab'){cancel();return}
    event.preventDefault()
    event.stopPropagation()
    if (event.repeat) return
    if (event.code==='Escape') {cancel();return}
    const code=normalizeKey(event.code)
    if (!allowedKey(code)) {
      status.textContent='Chọn A–Z, 0–9, mũi tên, Shift hoặc Space.'
      return
    }
    const taken=(Object.keys(layout) as Action[]).find(k=>layout[k]===code && k!==waiting)
    if (taken) {
      status.textContent=caption(code)+' đang dùng cho “'+names[taken]+'”. Chọn phím khác.'
      return
    }
    const id=waiting
    update({...layout,[id]:code})
    status.textContent=names[id]+' · '+caption(code)
    grid.querySelector<HTMLButtonElement>('[data-action="'+id+'"]')?.focus({preventScroll:true})
  },{signal})
  return draw
}
