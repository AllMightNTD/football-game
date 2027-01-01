import { caption, defaults, normalizeKey, type Action, type Layout } from './preferences.ts'
import { canAim, SHOT } from '../../shared/shots.ts'
import { HZ } from '../../shared/physics.ts'
import { inReach, neutral, type Pass, type Practice } from '../../shared/training.ts'

export function keyboard(state: Practice, lan: boolean, reset: () => void, wasd: boolean, layout:Layout=defaults(wasd)) {
  const keys = new Set<string>()
  let input = neutral()
  let pressTicks=0
  let lastFastTick=-100
  let lastLoftTick=-100
  let finish: 'power'|'curl'|'chip'|'trivela'|undefined
  let passCharge: { key:'pass'|'through'|'loft'; action:Pass } | undefined
  const near = () => state.heldBy<0 && inReach(state.players[state.selected]!,state.ball)
  const ownKeeperHolding = () => state.heldBy>=0 && state.players[state.heldBy]!.team===state.players[state.selected]!.team
  const takingSetPiece = () => !!state.setPiece && state.setPiece.taker===state.selected
  const canPass = () => near() || ownKeeperHolding() || takingSetPiece()
  const map=new Map(Object.entries(layout).map(([action,code])=>[code,action]))
  const codes=new Set(map.keys())
  if (codes.has('ShiftLeft')) codes.add('ShiftRight')
  const key=(code:string)=>map.get(normalizeKey(code))??code
  const label=(action:Action)=>caption(layout[action]!)
  // Unified FCO screen-aligned 8-direction vector (+X right, +Z down).
  // Movement, passing and shooting share the exact same camera-relative axes.
  function aim(x = 0, z = 0) {
    if (x || z) return { x, z }
    const ax=Number(keys.has('right'))-Number(keys.has('left'))
    const az=Number(keys.has('down'))-Number(keys.has('up'))
    const len=Math.hypot(ax,az)
    return len ? {x:ax/len,z:az/len} : {x:0,z:0}
  }
  function lockAim() {
    input.aim=aim()
  }
  function resolvePassAction(k:'pass'|'through'|'loft'):Pass {
    if (k==='pass') return keys.has('lob')?'oneTwo':keys.has('curl')?'drivenPass':'pass'
    if (k==='through') return keys.has('lob')?'loftThrough':keys.has('curl')?'threadedThrough':'through'
    return keys.has('lob')?'earlyCross':keys.has('curl')?'drivenCross':'loft'
  }
  function down(code: string) {
    const k = key(code)
    if (keys.has(k)) return
    keys.add(k)
    const p=state.players[state.selected]!
    // Local free practice only. Never send a ball placement command over LAN.
    if (k==='juggle' && !lan && !state.bots) {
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
    // Double-tap E while moving with the ball triggers an FCO knock-on burst.
    if (k==='fast') {
      if (near() && state.ticks-lastFastTick<=18 && ['left','right','up','down'].some(a=>keys.has(a))) {
        input.action='knockOn'
      }
      lastFastTick=state.ticks
    }
    // Second tap of D during active shot windup -> Driven Low Shot (D+D) or Timed Finishing.
    if (k==='shoot' && p.swing && p.windup>0) {
      keys.delete(k)
      input.shoot=true
      input.action='driven'
      return
    }
    if ((k==='chip'||k==='curl'||k==='lob'||k==='power'||k==='shield') && keys.has('shoot')) {
      finish=k==='power'?'power':k==='lob'||k==='chip'?'chip':k==='curl'?'curl':'trivela'
    }
    // Allow adding Q or Z modifier even after starting a pass/through/cross charge.
    if ((k==='lob'||k==='curl') && passCharge) {
      passCharge.action=resolvePassAction(passCharge.key)
    }
    if (k === 'shoot') {
      finish = keys.has('power') ? 'power' : keys.has('chip') || keys.has('lob') ? 'chip' :
        keys.has('curl') ? 'curl' : keys.has('shield') ? 'trivela' : undefined
      if (!ownKeeperHolding() && !takingSetPiece() &&
          (state.heldBy>=0 || (state.dribbler!==state.selected && !canAim(p,state.ball)))) {
        keys.delete(k); keys.add('press'); pressTicks=0
      }
    }
    // Fake Shot (D -> S) and Fake Cross (A -> S) cancel the active bar into a sharp feint cut.
    if (k === 'pass' && input.shoot && !near()) input.shoot=false
    if (k === 'pass' && keys.delete('shoot')) {
      finish=undefined
      input.action = 'feint'
      return
    }
    if (k === 'pass' && passCharge?.key==='loft' && keys.delete('loft')) {
      passCharge=undefined
      input.action = 'feint'
      return
    }
    if (k === 'switch' || (k === 'pass' && !wasd && !canPass())) input.change = !lan
    else if (k === 'pass' && canPass()) {
      passCharge={key:'pass',action:resolvePassAction('pass')}
    } else if (k === 'loft' && !canPass()) input.action = 'slide'
    else if (k === 'loft' && canPass()) {
      // Double-tap A triggers an immediate low driven cross (A+A).
      if (near() && !state.kickoffLocked && state.ticks-lastLoftTick<=16) {
        keys.delete('loft')
        passCharge=undefined
        lockAim()
        input.pass=true
        input.action='lowCross'
        lastLoftTick=-100
        return
      }
      lastLoftTick=state.ticks
      passCharge={key:'loft',action:resolvePassAction('loft')}
    } else if (k === 'through') {
      passCharge={key:'through',action:resolvePassAction('through')}
    } else if (k === 'tackle' || k === 'slide') input.action = k
    if ((k === 'feint' || ['left','right','up','down'].includes(k)) && keys.has('feint') &&
        ['left','right','up','down'].some(axis => keys.has(axis))) {
      input.action = keys.has('fast') && near() ? 'knockOn' : 'feint'
    }
  }
  function up(code: string, cancel = false) {
    const k = key(code)
    if (passCharge && passCharge.key === k) {
      const action = resolvePassAction(passCharge.key)
      passCharge = undefined
      keys.delete(k)
      if (!cancel) {
        lockAim()
        input.pass = true
        input.action = action
      }
      return
    }
    if (k==='shoot' && keys.delete('press') && !cancel && pressTicks<SHOT.tapSeconds*HZ) {
      lockAim()
      input.shoot=true
    }
    if (keys.delete(k) && k === 'shoot' && !cancel) {
      lockAim()
      input.shoot = true
      input.action = keys.has('power') ? 'power' : keys.has('chip') || keys.has('lob') ? 'chip' :
        keys.has('curl') ? 'curl' : keys.has('shield') ? 'trivela' : finish
      finish=undefined
    }
  }
  function sample(x: number,z: number) {
    input.x = x || Number(keys.has('right')) - Number(keys.has('left'))
    input.z = z || Number(keys.has('down')) - Number(keys.has('up'))
    if (input.aim && (x || z)) input.aim={x,z}
    input.sprint = keys.has('fast')
    input.charging = keys.has('shoot') || !!passCharge
    if (input.charging && !input.action) {
      if (passCharge) input.action = passCharge.action
      else if (finish) input.action = finish
    }
    input.shield = keys.has('shield')
    input.press = keys.has('press')
    input.callPress = keys.has('lob') && !input.charging && !input.pass && !near()
    if (input.press) pressTicks++
    const frame = input
    input = neutral()
    return frame
  }
  function help() {
    const move=['up','left','down','right'].map(k=>label(k as Action)).join('')==='WASD'?'WASD':
      [label('left'),label('up'),label('down'),label('right')].join(' ')
    const shot=label('shoot'),pass=label('pass'),change=wasd?label('switch'):pass
    const slide=label(wasd?'slide':'loft'),lob=label('lob'),curl=label('curl'),shield=label('shield'),fast=label('fast')
    const loft=label('loft'),through=label('through')
    const list=[[move,'Di chuyển'],[fast,'Tăng tốc'],[shot,'Sút'],[pass,'Chuyền'],
      [through,'Chọc khe'],[loft,'Tạt / Chuyền dài'],['Esc','Phím']]
    const defense=[list[0]!,list[1]!,[shot,'Áp sát'],[shield,'Rà kèm (Jockey)'],
      [lob,'Gọi đồng đội'],lan || state.bots ? [label('tackle'),'Tắc bóng'] : [change,'Đổi người'],list[6]!]
    const more=[
      [curl+' + '+shot,'Cứa lòng: hướng tấn công nhắm giữa, chéo lên/xuống chọn góc'],[lob+' + '+shot,'Sút lốp (Chip)'],
      [shot+' + '+shot,'Sút sệt căng (Driven)'],[shield+' + '+shot,'Sút má ngoài (Trivela)'],
      [shot+' + '+label('power'),'PowerShot (giữ nạp lực)'],[shot+' nhanh','Chạm nhanh / Volley'],
      [pass+' / '+through+' / '+loft,'Giữ để nạp thanh lực 4 vạch (chọn gần/xa)'],
      [lob+' + '+pass,'Đập nhả 1-2'],[curl+' + '+pass,'Chuyền căng sệt'],
      [lob+' + '+through,'Chọc khe bổng'],[curl+' + '+through,'Chọc khe xoáy'],
      [lob+' + '+loft+' / '+curl+' + '+loft,'Tạt sớm / Tạt căng thấp'],
      [loft+' + '+loft,'Căng ngang sệt'],
      [shot+' → '+pass+' / '+loft+' → '+pass,'Giả sút / Giả tạt'],
      [fast+' ×2 / '+fast+'+'+label('feint'),'Đẩy bóng bứt tốc (Knock-on)'],
      [shield+' / '+fast+'+'+shield,'Rê sát chân / Rê nhanh'],
      [label('skill'),'Kỹ năng đã chọn'],[label('tackle')+' / '+slide,'Tắc / Xoạc khi thủ'],
      ['F3','Hiệu năng'],
    ]
    if (!lan && !state.bots) more.push([change,'Đổi người khi thủ'],[label('juggle'),'Tâng để tập volley'])
    if (!lan) more.push([label('reset'),'Đặt lại bóng'])
    const items = (rows:string[][]) => rows.map(([k,title]) => '<span><kbd>'+k+'</kbd> '+title+'</span>').join('')
    return { bar: items(list), defense: items(defense), detail: items([...list.slice(0,6),...more]) }
  }
  const passAction = () => passCharge?.action
  return { codes, key, label, aim, passAction, down, up, sample, help, clear() { keys.clear(); finish=undefined; passCharge=undefined; input=neutral() } }
}
