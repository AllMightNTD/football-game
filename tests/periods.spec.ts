import { test, expect } from '@playwright/test'
import { Rooms } from '../server/rooms.ts'
import { COUNTDOWN, MATCH_DURATION, RESULTS } from '../shared/rules.ts'
import { END, HZ, origin } from '../shared/physics.ts'
import { clientMessage, type ServerMessage } from '../shared/protocol.ts'

test('Volta match flow: countdown -> 4:00 live -> Golden Goal -> result -> return to lobby', async ({ page }, info) => {
  test.setTimeout(80000)
  await page.setViewportSize({ width: 1280, height: 720 })
  const issues: string[] = []
  page.on('pageerror', e => issues.push(e.message))
  const rooms = new Rooms()
  let advance: (ticks: number) => void
  let inputs = 0

  await page.routeWebSocket('**/ws', ws => {
    let skip = false
    const peer = {
      send: (m: ServerMessage) => {
        if (m.type !== 'snapshot' || !skip) ws.send(JSON.stringify(m))
      },
      close: () => void ws.close(),
    }
    advance = ticks => {
      for (let i = 1; i <= ticks; i++) {
        skip = i !== ticks
        rooms.tick()
      }
    }
    ws.onMessage(data => {
      const message = clientMessage.parse(JSON.parse(String(data)))
      if (message.type === 'input') inputs++
      rooms.receive(peer, message)
      if (message.type === 'loaded') advance(3)
    })
    peer.send({ type: 'welcome', urls: [], local: true })
  })

  await page.goto('/')
  await page.locator('#profile').click()
  await page.locator('#name').fill('Hạ Long')
  await page.getByText('Lưu tên').click()
  await page.locator('#create').click()
  await expect(page.locator('#code')).toHaveText(/^\d{4}$/)
  const code = (await page.locator('#code').innerText()).trim()
  await page.locator('#ready').click()
  await page.locator('#start').click()

  const game = page.locator('#game')
  await expect(game).toHaveAttribute('data-phase', 'countdown', { timeout: 25000 })
  await expect(game.locator('#kickoff strong')).toHaveText('3')
  await page.keyboard.press('d')
  await page.screenshot({ path: info.outputPath('volta-kickoff.png') })
  expect(inputs).toBe(0)

  // Advance into 04:00 live regulation
  advance!(COUNTDOWN - 3)
  await expect(game).toHaveAttribute('data-phase', 'live')
  await expect(game.locator('#clock-time')).toHaveText('04:00')
  await expect.poll(() => inputs).toBeGreaterThan(0)

  // Advance through 4:00 tied 0-0 -> enters Golden Goal
  advance!(MATCH_DURATION)
  await expect(game).toHaveAttribute('data-phase', 'goldenGoal')
  await expect(game.locator('#clock-phase')).toHaveText('BÀN THẮNG VÀNG')
  await page.screenshot({ path: info.outputPath('volta-golden-goal.png') })

  // Score winning golden goal and finish celebration -> result
  const matchState = (rooms as unknown as { rooms: Map<string, { match?: { state: { kickoffLocked: boolean; ball: ReturnType<typeof origin> } } }> }).rooms.get(code)!.match!.state
  matchState.kickoffLocked = false
  matchState.ball = { ...origin(), x: END + .2, vx: 15, vz: 0 }
  advance!(3)
  advance!(2 * HZ)
  await expect(game).toHaveAttribute('data-phase', 'result')
  await expect(game.locator('#result-title')).toHaveText('Chiến thắng')
  await expect(game.locator('#final-score')).toHaveText('1 – 0')
  await page.screenshot({ path: info.outputPath('volta-result.png') })

  // Automatic return to waiting room after 10s result timer
  advance!(RESULTS)
  await expect(page.locator('#lan-match')).toHaveCount(0)
  await expect(page.locator('#code')).toHaveText(code)
  await expect(page.locator('#ready')).toHaveText('Sẵn sàng')
  await expect(page.locator('#start')).toBeDisabled()
  expect(issues).toEqual([])
})
