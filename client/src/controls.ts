import { canAim, SHOT } from '../../shared/shots.ts'
import { HZ } from '../../shared/physics.ts'
import { inReach, neutral, type Practice } from '../../shared/training.ts'

const arrows = ['ArrowLeft','ArrowRight','ArrowUp','ArrowDown']
const letters = ['KeyA','KeyD','KeyW','KeyS']
const codes = new Set([...arrows,...letters,'ShiftLeft','ShiftRight','KeyC','KeyQ','KeyZ','KeyE',
  'Space','KeyX','KeyB','KeyY','KeyP','KeyF','KeyR','KeyV','KeyT','KeyG','KeyL'])

export function keyboard(state: Practice, lan: boolean, reset: () => void, wasd: boolean) {
  const keys = new Set<string>()
  let input = neutral()
  let pressTicks=0
  let finish: 'curl'|'chip'|undefined
  const near = () => state.heldBy<0 && inReach(state.players[state.selected]!,state.ball)
  const key = (code: string) => {
    if (code === 'ShiftRight') code = 'ShiftLeft'
    const scheme = wasd ? letters : arrows
    const axis = scheme.indexOf(code)
    if (axis >= 0) return ['left','right','up','down'][axis]!
    if (code === (wasd ? 'KeyP' : 'KeyF')) return 'power'
    if (code === (wasd?'KeyY':'KeyR')) return 'skill'
    if (code === 'KeyQ') return 'lob'
    if (!wasd && code==='KeyX') return 'chip'
    if (code === 'KeyZ') return 'curl'
    if (code === 'KeyB') return 'reset'
    const bindings: Record<string,string> = wasd
      ? { ShiftLeft:'fast',Space:'shoot',KeyX:'pass',KeyC:'switch',KeyF:'through',KeyR:'loft',KeyE:'shield',KeyV:'feint',KeyT:'tackle',KeyG:'slide' }
      : { KeyE:'fast',KeyD:'shoot',KeyS:'pass',KeyW:'through',KeyA:'loft',KeyC:'shield',ShiftLeft:'feint',Space:'tackle' }
    return bindings[code] ?? code
  }
  function down(code: string) {
    const k = key(code)
    if (keys.has(k)) return
    keys.add(k)
    // Local free practice only. Never send a ball placement command over LAN.
    if (code==='KeyL' && !lan && !state.bots) {
      const p=state.players[state.selected]!
      if (near() && !state.pause && !state.setPiece && !p.swing && !p.recovery && (state.ball.y??0)===0) {
        state.started=true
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
      if (state.heldBy>=0 || !canAim(state.players[state.selected]!,state.ball)) {
        keys.delete(k); keys.add('press'); pressTicks=0
      }
    }
    if (!state.setPiece && (k==='power'||k==='shoot') && keys.has('shoot') && keys.has('power') && near()) {
      // Consume the shoot release so one chord cannot fire two shots.
      keys.delete('shoot')
      input.action='power'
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
    if ((k === 'feint' || ['left','right','up','down'].includes(k)) && keys.has('feint') &&
        ['left','right','up','down'].some(axis => keys.has(axis))) input.action = 'feint'
  }
  function up(code: string, cancel = false) {
    const k = key(code)
    if (k==='shoot' && keys.delete('press') && !cancel && pressTicks<SHOT.tapSeconds*HZ) {
      input.shoot=true
    }
    if (keys.delete(k) && k === 'shoot' && !cancel) {
      input.shoot = true
      input.action = keys.has('chip') || keys.has('lob') ? 'chip' : keys.has('curl') ? 'curl' : finish
    }
  }
  function sample(x: number,z: number) {
    input.x = x || Number(keys.has('right')) - Number(keys.has('left'))
    input.z = z || Number(keys.has('down')) - Number(keys.has('up'))
    input.sprint = keys.has('fast')
    input.charging = keys.has('shoot')
    input.shield = keys.has('shield')
    input.press = keys.has('press')
    if (input.press) pressTicks++
    const frame = input
    input = neutral()
    return frame
  }
  function help() {
    const move = wasd ? 'WASD' : '← ↑ ↓ →', fast = wasd ? 'Shift' : 'E'
    const shot = wasd ? 'Space' : 'D', pass = wasd ? 'X' : 'S'
    const list = [[move,'Di chuyển'],[fast,'Tăng tốc'],[shot,'Sút'],[pass,'Chuyền'],
      [wasd?'F':'W','Chọc khe'],[wasd?'R':'A','Chuyền bổng'],['Esc','Phím']]
    const defense = [list[0]!,list[1]!,[shot,'Áp sát'],[wasd?'T':'Space','Tắc bóng'],
      [wasd?'G':'A','Xoạc'],lan || state.bots ? [wasd?'E':'C','Rê sát chân'] : [wasd?'C':'S','Đổi người'],list[6]!]
    const more = [[wasd?'Y':'R','Kỹ năng đã chọn'],[wasd?'Space + P':'D + F','PowerShot'],['Z + '+shot,'Cứa lòng'],[wasd?'Q + Space':'D + X / Q + D','Lốp bóng'],[shot+' nhanh','Chạm nhanh'],[shot+' bóng bổng','Volley'],
      [shot+' → '+pass,'Giả sút'],[wasd?'V + hướng':'Shift + hướng','Đảo hướng'],
      [wasd?'E':'C','Rê sát chân'],[shot,'Áp sát khi thủ'],[wasd?'T':'Space','Tắc bóng'],
      [wasd?'G':'A','Xoạc khi thủ'],[wasd?'Q + F':'Q + W','Chọc khe bổng']]
    if (!lan && !state.bots) more.push([wasd?'C':'S','Đổi người khi thủ'],['L','Tâng để tập volley'])
    if (!lan) more.push(['B','Đặt lại bóng'])
    const items = (rows:string[][]) => rows.map(([k,title]) => '<span><kbd>'+k+'</kbd> '+title+'</span>').join('')
    return { bar: items(list), defense: items(defense), detail: items([...list.slice(0,6),...more]) }
  }
  return { codes, down, up, sample, help, clear() { keys.clear(); input=neutral() } }
}
