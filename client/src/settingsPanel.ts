import type { AssistLevel, AutoSwitchMode } from '../../shared/tuning.ts'
import type { Profile } from './profile.ts'

export type GameSettings = Pick<Profile, 'wasd' | 'passAssist' | 'shotAssist' | 'autoSwitch' | 'overheadBar' | 'audio'>

interface RowSpec<K extends keyof GameSettings> {
  key: K
  id: string
  label: string
  options: readonly { value: GameSettings[K]; label: string }[]
}

const assistOptions: readonly { value: AssistLevel; label: string }[] = [
  { value: 'auto', label: 'Tự động' },
  { value: 'semi', label: 'Bán tự động' },
  { value: 'manual', label: 'Thủ công' },
]

const rows: readonly RowSpec<keyof GameSettings>[] = [
  {
    key: 'wasd',
    id: 'set-wasd',
    label: 'Điều khiển',
    options: [
      { value: false, label: 'FO4' },
      { value: true, label: 'WASD' },
    ],
  },
  {
    key: 'passAssist',
    id: 'set-pass',
    label: 'Hỗ trợ chuyền',
    options: assistOptions,
  },
  {
    key: 'shotAssist',
    id: 'set-shot',
    label: 'Hỗ trợ sút',
    options: assistOptions,
  },
  {
    key: 'autoSwitch',
    id: 'set-switch',
    label: 'Đổi người tự động',
    options: [
      { value: 'auto' as AutoSwitchMode, label: 'Tự động' },
      { value: 'manual' as AutoSwitchMode, label: 'Thủ công' },
    ],
  },
  {
    key: 'overheadBar',
    id: 'set-bar',
    label: 'Thanh lực trên đầu',
    options: [
      { value: true, label: 'Bật' },
      { value: false, label: 'Tắt' },
    ],
  },
  {
    key: 'audio',
    id: 'set-audio',
    label: 'Âm thanh',
    options: [
      { value: true, label: 'Bật' },
      { value: false, label: 'Tắt' },
    ],
  },
]

/** Render FC Online 4 segmented settings rows into container. Mutates live state and invokes onChange. */
export function mountSettings(
  container: HTMLElement,
  state: GameSettings,
  onChange: (patch: Partial<GameSettings>) => void,
) {
  const wrap = document.createElement('div')
  wrap.className = 'fco-settings'

  const updaters: (() => void)[] = []

  for (const row of rows) {
    const line = document.createElement('div')
    line.className = 'fco-setting-row'
    line.id = row.id

    const label = document.createElement('span')
    label.className = 'fco-setting-label'
    label.textContent = row.label

    const group = document.createElement('div')
    group.className = 'fco-seg'
    group.setAttribute('role', 'radiogroup')
    group.setAttribute('aria-label', row.label)

    const buttons: { btn: HTMLButtonElement; value: GameSettings[keyof GameSettings] }[] = []
    for (const opt of row.options) {
      const btn = document.createElement('button')
      btn.type = 'button'
      btn.className = 'fco-seg-btn'
      btn.textContent = opt.label
      btn.dataset.value = String(opt.value)
      btn.onclick = () => {
        if (state[row.key] === opt.value) return
        ;(state as Record<string, unknown>)[row.key] = opt.value
        sync()
        onChange({ [row.key]: opt.value } as Partial<GameSettings>)
      }
      group.append(btn)
      buttons.push({ btn, value: opt.value })
    }

    const syncRow = () => {
      const current = state[row.key]
      for (const { btn, value } of buttons) {
        const active = current === value
        btn.classList.toggle('active', active)
        btn.setAttribute('aria-checked', String(active))
      }
    }
    updaters.push(syncRow)
    line.append(label, group)
    wrap.append(line)
  }

  function sync() {
    for (const fn of updaters) fn()
  }

  sync()
  container.replaceChildren(wrap)
  return { sync }
}
