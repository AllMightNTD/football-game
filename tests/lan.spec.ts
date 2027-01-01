import { readPacket } from '../shared/compact.ts'
import { expect, test } from '@playwright/test'
import { lanUrls } from '../server/network.ts'
import type { InputFrame, Snapshot } from '../shared/protocol.ts'

test.use({ trace: 'off', deviceScaleFactor: .75 })

test('two PC browsers start a 5v5 Volta room, play with compact sync, reconnect and leave cleanly', async ({ page, browser, baseURL }, info) => {
  test.setTimeout(150000)
  const issues: string[] = []
  const ip = lanUrls(Number(new URL(baseURL!).port))[0]
  const guest = await browser.newPage({ viewport: { width: 1024, height: 640 }, deviceScaleFactor: .6 })
  await page.setViewportSize({ width: 1280, height: 720 })
  const inputs: InputFrame[] = []
  const guestInputs: InputFrame[] = []
  const frames = new Map<number, Snapshot>()
  let compact = 0
  let same = 0
  let joined = 0

  for (const p of [page, guest]) {
    p.on('pageerror', e => issues.push(e.message))
    p.on('console', m => {
      if (m.type() === 'error' && !m.text().includes('WebSocket connection')) issues.push(m.text())
    })
  }

  await guest.addInitScript(() => {
    const Native = window.WebSocket
    class GuestSocket extends Native {
      constructor(url: string | URL, protocols?: string | string[]) {
        super(url, protocols)
        if (this.url.endsWith('/ws')) {
          window.addEventListener('cut-game-socket', () => this.close(), { once: true })
        }
      }
    }
    window.WebSocket = GuestSocket
  })

  for (const tab of [page, guest]) tab.on('websocket', socket => {
    if (!socket.url().endsWith('/ws')) return
    socket.on('framesent', event => {
      const msg = JSON.parse(String(event.payload))
      if (msg.type === 'input') (tab === page ? inputs : guestInputs).push(msg)
    })
    socket.on('framereceived', event => {
      const raw = String(event.payload)
      const msg = readPacket(raw)
      if (msg.type === 'snapshot' && raw.includes('"layout":2')) compact++
      if (tab === guest && msg.type === 'joined') joined++
      if (msg.type === 'snapshot') {
        const other = frames.get(msg.tick)
        if (other && other.match === msg.match && other.state.ball.x === msg.state.ball.x) same++
        else frames.set(msg.tick, msg)
      }
    })
  })

  try {
    await page.goto('/')
    await page.locator('#profile').click()
    await page.locator('#name').fill('Minh')
    await page.getByText('Lưu tên').click()
    await page.locator('#create').click()
    await expect(page.locator('#code')).toHaveText(/^\d{4}$/)
    const code = (await page.locator('#code').innerText()).trim()

    await guest.goto((process.env.TEST_LAN && ip ? ip : baseURL) + '/?room=' + code)
    await guest.locator('#name').fill('Tuấn')
    await guest.locator('#submit-join').click()
    await expect(page.locator('#count')).toHaveText('2/8')

    // Host is slot 3 (Home ST), Guest is slot 7 (Away ST)
    await guest.locator('#ready').click()
    await expect(page.locator('#start')).toBeDisabled()
    await page.locator('#ready').click()
    await expect(page.locator('#start')).toBeEnabled()
    await page.locator('#start').click()

    for (const p of [page, guest]) {
      await expect(p.locator('#game')).toBeVisible({ timeout: 30000 })
      await expect(p.locator('#game')).toHaveAttribute('data-phase', 'live', { timeout: 35000 })
      await expect(p.locator('#abilities')).toHaveCount(0)
      await expect(p.locator('.bindings')).toHaveCount(0)
    }
    await expect(page.locator('#hud-name')).toHaveText('Minh')
    await expect(guest.locator('#player-hud.away #hud-name')).toHaveText('Tuấn')

    await page.keyboard.down('ArrowUp')
    await expect.poll(() => inputs.some(p => p.dz < 0), { timeout: 12000 }).toBe(true)
    await page.keyboard.up('ArrowUp')

    await guest.keyboard.down('ArrowRight')
    await expect.poll(() => guestInputs.some(p => p.dx > 0), { timeout: 12000 }).toBe(true)
    await expect.poll(() => [...frames.values()].some(f => f.state.players[7]!.vx > 0), { timeout: 12000 }).toBe(true)
    await guest.keyboard.up('ArrowRight')

    await expect.poll(() => same, { timeout: 10000 }).toBeGreaterThan(3)
    expect(compact).toBeGreaterThan(3)
    await page.screenshot({ path: info.outputPath('volta-lan.png') })

    // Reconnect guest mid-match
    const beforeDrop = joined
    await guest.evaluate(() => window.dispatchEvent(new Event('cut-game-socket')))
    await expect.poll(() => joined, { timeout: 15000 }).toBe(beforeDrop + 1)
    await expect(guest.locator('#player-hud.away #hud-name')).toHaveText('Tuấn')

    // Host leaves match via Esc menu
    await page.keyboard.press('Escape')
    await expect(page.locator('#pause-dialog')).toBeVisible()
    await page.locator('#leave-match').click()
    await expect(page.locator('#lan-match')).toHaveCount(0, { timeout: 15000 })
    await expect(page.locator('#home')).toBeVisible()
    expect(issues).toEqual([])
  } finally {
    await guest.close()
  }
})
