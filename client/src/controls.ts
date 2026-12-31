import { inReach, neutral, type Practice } from '../../shared/training.ts'

const arrows = ['ArrowLeft','ArrowRight','ArrowUp','ArrowDown']
const letters = ['KeyA','KeyD','KeyW','KeyS']
const codes = new Set([...arrows,...letters,'ShiftLeft','ShiftRight','KeyC','KeyQ','KeyZ','KeyE',
  'Space','KeyX','KeyB','KeyY','KeyP','KeyF','KeyR','KeyV','KeyT','KeyG'])

export function keyboard(state: Practice, lan: boolean, reset: () => void, wasd: boolean) {
  const keys = new Set<string>()
  let input = neutral()
  let finish: 'curl'|'chip'|undefined
  const near = () => state.heldBy<0 && inReach(state.players[state.selected]!,state.ball)
  const key = (code: string) => {
    if (code === 'ShiftRight') code = 'ShiftLeft'
    const scheme = wasd ? letters : arrows
    const axis = scheme.indexOf(code)
    if (axis >= 0) return ['left','right','up','down'][axis]!
    if (code === (wasd ? 'KeyP' : 'KeyF')) return 'power'
    if (code === (wasd?'KeyY':'KeyR')) return 'skill'
    if (code === 'KeyQ') return 'chip'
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
    if (k==='skill') {input.action='skill';return}
    if (k === 'reset' && !lan) { reset(); return }
    if (k === 'shoot') {
      finish = keys.has('chip') ? 'chip' : keys.has('curl') ? 'curl' : undefined
      if (!near()) { keys.delete(k); keys.add('press') }
    }
    if (!state.setPiece && (k==='power'||k==='shoot') && keys.has('shoot') && keys.has('power') && near()) {
      // Consume the shoot release so one chord cannot fire two shots.
      keys.delete('shoot')
      input.action='power'
      return
    }
    if (k === 'pass' && keys.delete('shoot')) {
      input.action = 'feint'
      return
    }
    if (k === 'switch' || (k === 'pass' && !wasd && !near())) input.change = !lan
    else if (k === 'pass') input.pass = true
    else if (k === 'loft' && !near()) input.action = 'slide'
    else if (k === 'through' || k === 'loft') {
      input.action = k === 'through' && keys.has('chip') ? 'loftThrough' : k
      input.pass = true
    } else if (k === 'tackle' || k === 'slide') input.action = k
    if ((k === 'feint' || ['left','right','up','down'].includes(k)) && keys.has('feint') &&
        ['left','right','up','down'].some(axis => keys.has(axis))) input.action = 'feint'
  }
  function up(code: string, cancel = false) {
    const k = key(code)
    if (k === 'shoot') keys.delete('press')
    if (keys.delete(k) && k === 'shoot' && !cancel) {
      input.shoot = true
      input.action = keys.has('chip') ? 'chip' : keys.has('curl') ? 'curl' : finish
    }
  }
  function sample(x: number,z: number) {
    input.x = x || Number(keys.has('right')) - Number(keys.has('left'))
    input.z = z || Number(keys.has('down')) - Number(keys.has('up'))
    input.sprint = keys.has('fast')
    input.charging = keys.has('shoot')
    input.shield = keys.has('shield')
    input.press = keys.has('press')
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
    const more = [[wasd?'Y':'R','Kỹ năng đã chọn'],[wasd?'Space + P':'D + F','PowerShot'],['Z + '+shot,'Cứa lòng'],['Q + '+shot,'Lốp bóng'],
      [shot+' → '+pass,'Giả sút'],[wasd?'V + hướng':'Shift + hướng','Đảo hướng'],
      [wasd?'E':'C','Rê sát chân'],[shot,'Áp sát khi thủ'],[wasd?'T':'Space','Tắc bóng'],
      [wasd?'G':'A','Xoạc khi thủ'],[wasd?'Q + F':'Q + W','Chọc khe bổng']]
    if (!lan && !state.bots) more.push([wasd?'C':'S','Đổi người khi thủ'])
    if (!lan) more.push(['B','Đặt lại bóng'])
    const items = (rows:string[][]) => rows.map(([k,title]) => '<span><kbd>'+k+'</kbd> '+title+'</span>').join('')
    return { bar: items(list), defense: items(defense), detail: items([...list.slice(0,6),...more]) }
  }
  return { codes, down, up, sample, help, clear() { keys.clear(); input=neutral() } }
}
