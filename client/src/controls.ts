import { canAim, SHOT } from '../../shared/shots.ts'
import { HZ } from '../../shared/physics.ts'
import { inReach, neutral, type Pass, type Practice } from '../../shared/training.ts'

type Action =
  | 'left' | 'up' | 'down' | 'right' | 'fast' | 'shoot' | 'pass'
  | 'curl' | 'chip' | 'through' | 'lob' | 'loft' | 'shield'
  | 'feint' | 'tackle' | 'teamwork' | 'slide' | 'switch'

const CLASSIC: Record<string, Action> = {
  ArrowLeft: 'left', ArrowUp: 'up', ArrowDown: 'down', ArrowRight: 'right',
  KeyE: 'fast', KeyD: 'shoot', KeyS: 'pass', KeyZ: 'curl', KeyX: 'chip',
  KeyW: 'through', KeyQ: 'lob', KeyA: 'loft', KeyC: 'shield',
  ShiftLeft: 'feint', ShiftRight: 'feint', Space: 'tackle', KeyR: 'teamwork',
}

const WASD: Record<string, Action> = {
  KeyA: 'left', KeyW: 'up', KeyS: 'down', KeyD: 'right',
  ShiftLeft: 'fast', ShiftRight: 'fast', Space: 'shoot', KeyX: 'pass',
  KeyZ: 'curl', KeyF: 'through', KeyQ: 'lob', KeyR: 'loft',
  KeyE: 'shield', KeyV: 'feint', KeyT: 'tackle', KeyG: 'slide',
  KeyC: 'switch', KeyY: 'teamwork',
}

export function keyboard(state: Practice, lan: boolean, wasd = false) {
  const keys = new Set<string>()
  let input = neutral()
  let pressTicks = 0
  let lastFastTick = -100
  let lastLoftTick = -100
  let finish: 'curl' | 'chip' | 'trivela' | undefined
  let passCharge: { key: 'pass' | 'through' | 'loft'; action: Pass } | undefined

  const table = wasd ? WASD : CLASSIC
  const codes = new Set(Object.keys(table))
  const key = (code: string): string => table[code] ?? code

  const near = () => state.heldBy < 0 && inReach(state.players[state.selected]!, state.ball)
  const ownKeeperHolding = () => state.heldBy >= 0 && state.players[state.heldBy]!.team === state.players[state.selected]!.team
  const takingSetPiece = () => !!state.setPiece && state.setPiece.taker === state.selected
  const canPass = () => near() || ownKeeperHolding() || takingSetPiece()

  // Unified FC Online screen-aligned 8-direction vector (+X right, +Z down).
  function aim() {
    const ax = Number(keys.has('right')) - Number(keys.has('left'))
    const az = Number(keys.has('down')) - Number(keys.has('up'))
    const len = Math.hypot(ax, az)
    return len ? { x: ax / len, z: az / len } : { x: 0, z: 0 }
  }
  function lockAim() {
    input.aim = aim()
  }
  function resolvePassAction(k: 'pass' | 'through' | 'loft'): Pass {
    if (k === 'pass') return keys.has('lob') ? 'oneTwo' : keys.has('curl') ? 'drivenPass' : 'pass'
    if (k === 'through') return keys.has('lob') ? 'loftThrough' : keys.has('curl') ? 'threadedThrough' : 'through'
    return keys.has('lob') ? 'earlyCross' : keys.has('curl') ? 'drivenCross' : 'loft'
  }

  function down(code: string) {
    const k = key(code)
    if (keys.has(k)) return
    keys.add(k)
    const p = state.players[state.selected]!

    if (k === 'teamwork') {
      input.action = 'teamwork'
      return
    }
    // Double-tap E while moving with the ball triggers an FCO knock-on burst.
    if (k === 'fast') {
      if (near() && state.ticks - lastFastTick <= 18 && ['left', 'right', 'up', 'down'].some(a => keys.has(a))) {
        input.action = 'knockOn'
      }
      lastFastTick = state.ticks
    }
    // Second tap of D during active shot windup -> Driven Low Shot (D+D).
    if (k === 'shoot' && p.swing && p.windup > 0) {
      keys.delete(k)
      input.shoot = true
      input.action = 'driven'
      return
    }
    if ((k === 'chip' || k === 'curl' || k === 'lob' || k === 'shield') && keys.has('shoot')) {
      finish = k === 'lob' || k === 'chip' ? 'chip' : k === 'curl' ? 'curl' : 'trivela'
    }
    if ((k === 'lob' || k === 'curl') && passCharge) {
      passCharge.action = resolvePassAction(passCharge.key)
    }
    if (k === 'shoot') {
      finish = keys.has('chip') || keys.has('lob') ? 'chip' : keys.has('curl') ? 'curl' : keys.has('shield') ? 'trivela' : undefined
      if (!ownKeeperHolding() && !takingSetPiece() &&
          (state.heldBy >= 0 || (state.dribbler !== state.selected && !canAim(p, state.ball)))) {
        keys.delete(k); keys.add('press'); pressTicks = 0
      }
    }
    // Fake Shot (D -> S) and Fake Cross (A -> S)
    if (k === 'pass' && input.shoot && !near()) input.shoot = false
    if (k === 'pass' && keys.delete('shoot')) {
      finish = undefined
      input.action = 'feint'
      return
    }
    if (k === 'pass' && passCharge?.key === 'loft' && keys.delete('loft')) {
      passCharge = undefined
      input.action = 'feint'
      return
    }
    if (k === 'switch' || (k === 'pass' && !wasd && !canPass())) {
      input.change = !lan
    } else if (k === 'pass' && canPass()) {
      passCharge = { key: 'pass', action: resolvePassAction('pass') }
    } else if (k === 'loft' && !canPass()) {
      input.action = 'slide'
    } else if (k === 'loft' && canPass()) {
      // Double-tap A triggers an immediate low driven cross (A+A).
      if (near() && !state.kickoffLocked && state.ticks - lastLoftTick <= 16) {
        keys.delete('loft')
        passCharge = undefined
        lockAim()
        input.pass = true
        input.action = 'lowCross'
        lastLoftTick = -100
        return
      }
      lastLoftTick = state.ticks
      passCharge = { key: 'loft', action: resolvePassAction('loft') }
    } else if (k === 'through') {
      passCharge = { key: 'through', action: resolvePassAction('through') }
    } else if (k === 'tackle' || k === 'slide') {
      input.action = k
    }
    if ((k === 'feint' || ['left', 'right', 'up', 'down'].includes(k)) && keys.has('feint') &&
        ['left', 'right', 'up', 'down'].some(axis => keys.has(axis))) {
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
    if (k === 'shoot' && keys.delete('press') && !cancel && pressTicks < SHOT.tapSeconds * HZ) {
      lockAim()
      input.shoot = true
    }
    if (keys.delete(k) && k === 'shoot' && !cancel) {
      lockAim()
      input.shoot = true
      input.action = keys.has('chip') || keys.has('lob') ? 'chip' :
        keys.has('curl') ? 'curl' : keys.has('shield') ? 'trivela' : finish
      finish = undefined
    }
  }

  function sample() {
    input.x = Number(keys.has('right')) - Number(keys.has('left'))
    input.z = Number(keys.has('down')) - Number(keys.has('up'))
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

  return {
    codes,
    key,
    aim,
    down,
    up,
    sample,
    clear() {
      keys.clear()
      finish = undefined
      passCharge = undefined
      input = neutral()
    },
  }
}
