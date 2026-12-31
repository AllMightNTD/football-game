import { caption, defaults, normalizeKey, type Action, type Layout } from './preferences.ts'
import { canAim, SHOT } from '../../shared/shots.ts'
import { HZ } from '../../shared/physics.ts'
import { inReach, neutral, type Practice } from '../../shared/training.ts'

export function keyboard(state: Practice, lan: boolean, reset: () => void, wasd: boolean, layout:Layout=defaults(wasd)) {
  const keys = new Set<string>()
  let input = neutral()
  let pressTicks=0
  let finish: 'curl'|'chip'|undefined
  const near = () => state.heldBy<0 && inReach(state.players[state.selected]!,state.ball)
  const map=new Map(Object.entries(layout).map(([action,code])=>[code,action]))
  const codes=new Set(map.keys())
  if (codes.has('ShiftLeft')) codes.add('ShiftRight')
  const key=(code:string)=>map.get(normalizeKey(code))??code
  const label=(action:Action)=>caption(layout[action]!)
  // Attack-relative kick camera: Up is forward for both teams, Right is
  // +Z for red and -Z for blue. Movement still follows the pitch view.
  function aim(x = 0, z = 0) {
    if (x || z) return { x, z }
    const forward=Number(keys.has('up'))-Number(keys.has('down'))
    const right=Number(keys.has('right'))-Number(keys.has('left'))
    const scale=(state.players[state.selected]!.team?-1:1)/(Math.hypot(forward,right)||1)
    return {x:forward*scale,z:right*scale}
  }
  function lockAim() {
    input.aim=aim()
  }
  function down(code: string) {
    const k = key(code)
    if (keys.has(k)) return
    keys.add(k)
    // Local free practice only. Never send a ball placement command over LAN.
    if (k==='juggle' && !lan && !state.bots) {
      const p=state.players[state.selected]!
      if (near() && !state.pause && !state.setPiece && !p.swing && !p.recovery && (state.ball.y??0)===0) {
        state.started=true
        state.kickoffLocked=false
        state.kickoffTakerId=-1
        state.dribbler=-1
        state.loose=0
        state.effect=undefined
        Object.assign(state.ball,{vx:0,vz:0,y:.02,vy:6.25,spin:0,powered:false})
      }
      return
    }
    if (k==='skill') {input.action='skill';return}
    if (k === 'reset' && !lan) { reset(); return }
    if ((k==='chip'||k==='curl'||k==='lob') && keys.has('shoot')) finish=k==='lob'?'chip':k
    if (k === 'shoot') {
      finish = keys.has('chip') || keys.has('lob') ? 'chip' : keys.has('curl') ? 'curl' : undefined
      if (state.heldBy>=0 || (state.dribbler!==state.selected && !canAim(state.players[state.selected]!,state.ball))) {
        keys.delete(k); keys.add('press'); pressTicks=0
      }
    }
    if (!state.setPiece && (k==='power'||k==='shoot') && keys.has('shoot') && keys.has('power') && near()) {
      // Consume the shoot release so one chord cannot fire two shots.
      keys.delete('shoot')
      input.action='power'
      lockAim()
      return
    }
    if (k === 'pass' && input.shoot && !near()) input.shoot=false
    if (k === 'pass' && keys.delete('shoot')) {
      input.action = 'feint'
      return
    }
    if (k === 'switch' || (k === 'pass' && !wasd && !near())) input.change = !lan
    else if (k === 'pass') input.pass = true
    else if (k === 'loft' && !near()) input.action = 'slide'
    else if (k === 'through' || k === 'loft') {
      input.action = k === 'through' && keys.has('lob') ? 'loftThrough' : k
      input.pass = true
    } else if (k === 'tackle' || k === 'slide') input.action = k
    if (input.pass && (k==='pass'||k==='through'||k==='loft')) lockAim()
    if ((k === 'feint' || ['left','right','up','down'].includes(k)) && keys.has('feint') &&
        ['left','right','up','down'].some(axis => keys.has(axis))) input.action = 'feint'
  }
  function up(code: string, cancel = false) {
    const k = key(code)
    if (k==='shoot' && keys.delete('press') && !cancel && pressTicks<SHOT.tapSeconds*HZ) {
      lockAim()
      input.shoot=true
    }
    if (keys.delete(k) && k === 'shoot' && !cancel) {
      lockAim()
      input.shoot = true
      input.action = keys.has('chip') || keys.has('lob') ? 'chip' : keys.has('curl') ? 'curl' : finish
    }
  }
  function sample(x: number,z: number) {
    input.x = x || Number(keys.has('right')) - Number(keys.has('left'))
    input.z = z || Number(keys.has('down')) - Number(keys.has('up'))
    if (input.aim && (x || z)) input.aim={x,z} // Analog pad already uses world axes.
    input.sprint = keys.has('fast')
    input.charging = keys.has('shoot')
    if (input.charging && !input.action && finish) input.action = finish
    // During D+Z the arrows select spin only. Do not walk away from a
    // stationary ball or change the range by holding Left instead of Right.
    if (input.action==='curl' && (input.charging || input.shoot) && !x && !z) {
      input.x=input.z=0
    }
    input.shield = keys.has('shield')
    input.press = keys.has('press')
    if (input.press) pressTicks++
    const frame = input
    input = neutral()
    return frame
  }
  function help() {
    const move=['up','left','down','right'].map(k=>label(k as Action)).join('')==='WASD'?'WASD':
      [label('left'),label('up'),label('down'),label('right')].join(' ')
    const shot=label('shoot'),pass=label('pass'),change=wasd?label('switch'):pass
    const slide=label(wasd?'slide':'loft'),lob=label('lob')
    const list=[[move,'Di chuyển'],[label('fast'),'Tăng tốc'],[shot,'Sút'],[pass,'Chuyền'],
      [label('through'),'Chọc khe'],[label('loft'),'Chuyền bổng'],['Esc','Phím']]
    const defense=[list[0]!,list[1]!,[shot,'Áp sát'],[label('tackle'),'Tắc bóng'],
      [slide,'Xoạc'],lan || state.bots ? [label('shield'),'Rê sát chân'] : [change,'Đổi người'],list[6]!]
    const more=[[label('skill'),'Kỹ năng đã chọn'],[shot+' + '+label('power'),'PowerShot'],
      [shot+' + '+label('curl'),'Cứa lòng'],[(wasd?'':shot+' + '+label('chip')+' / ')+lob+' + '+shot,'Lốp bóng'],
      [shot+' nhanh','Chạm nhanh'],[shot+' bóng bổng','Volley'],[shot+' → '+pass,'Giả sút'],
      [label('feint')+' + hướng','Đảo hướng'],[label('shield'),'Rê sát chân'],[shot,'Áp sát khi thủ'],
      [label('tackle'),'Tắc bóng'],[slide,'Xoạc khi thủ'],[lob+' + '+label('through'),'Chọc khe bổng'],
      ['F3','Hiệu năng']]
    if (!lan && !state.bots) more.push([change,'Đổi người khi thủ'],[label('juggle'),'Tâng để tập volley'])
    if (!lan) more.push([label('reset'),'Đặt lại bóng'])
    more.push([label('up'),'Ngắm về khung đối phương'],[label('left')+' / '+label('right'),'Chọn phía cong khi nhả '+shot+' + '+label('curl')])
    const items = (rows:string[][]) => rows.map(([k,title]) => '<span><kbd>'+k+'</kbd> '+title+'</span>').join('')
    return { bar: items(list), defense: items(defense), detail: items([...list.slice(0,6),...more]) }
  }
  return { codes, key, label, aim, down, up, sample, help, clear() { keys.clear(); input=neutral() } }
}
