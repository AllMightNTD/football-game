import { expect, test } from '@playwright/test'

test('solo Volta Live 5v5 match: clean broadcast HUD, zero anime/bloat UI, Esc 4-item pause menu', async ({ page }, testInfo) => {
  test.setTimeout(75000)
  const issues: string[] = []
  const assets = new Set<string>()
  const images: string[] = []
  page.on('pageerror', e => issues.push(e.message))
  page.on('console', m => {
    if (m.type() === 'error' || m.text().includes('PropertyBinding')) issues.push(m.text())
  })
  page.on('response', r => {
    const path = new URL(r.url()).pathname
    if (r.ok() && path.endsWith('.glb')) assets.add(path)
  })
  page.on('request', req => {
    if (req.resourceType() === 'image') images.push(new URL(req.url()).pathname)
  })

  await page.setViewportSize({ width: 1280, height: 720 })
  await page.goto('/')
  await page.locator('#solo').click()
  await expect(page.locator('#game')).toBeVisible({ timeout: 25000 })

  // Only 3 character GLBs loaded; hanoi.glb and ha-noi.png are completely gone
  expect(assets.size).toBe(3)
  expect([...assets].some(p => p.includes('hanoi'))).toBe(false)
  expect(images).not.toContain('/ha-noi.png')

  // Verify every removed button, anime panel, and touch/settings bloat element is absent
  for (const removed of [
    '#abilities', '#skills', '#special', '.bindings', '#bots', '#reset-ball',
    '#zoom', '#expand', '#performance', '.touch-pad', '#match-line', '.match-back',
    '#quality', '#camera-mode', '#bar-position', '#level', '#special-choice', '#key-editor',
  ]) {
    await expect(page.locator(removed)).toHaveCount(0)
  }

  // Verify authentic FC Online 4 Volta HUD elements exist
  await expect(page.locator('.scoreboard')).toBeVisible()
  await expect(page.locator('#clock-time')).toHaveText(/0[34]:\d\d/)
  await expect(page.locator('#player-hud')).toBeVisible()
  await expect(page.locator('#hud-role')).toHaveText('ST')
  await expect(page.locator('#stamina-fill')).toBeVisible()
  await expect(page.locator('.power-track')).toBeVisible()
  await expect(page.locator('.tw-track')).toBeVisible()

  // Wait for 3-second countdown to finish and live match clock to tick down
  await expect(page.locator('#game')).toHaveAttribute('data-phase', 'live', { timeout: 15000 })
  const initialClock = await page.locator('#clock-time').innerText()
  await expect(page.locator('#clock-time')).not.toHaveText(initialClock, { timeout: 10000 })
  await page.screenshot({ path: testInfo.outputPath('volta-match.png') })

  // Open minimalist Esc pause dialog — verify clock pauses and only clean options exist
  await page.keyboard.press('Escape')
  const dialog = page.locator('#pause-dialog')
  await expect(dialog).toBeVisible()
  const pausedClock = await page.locator('#clock-time').innerText()
  await page.waitForTimeout(1200)
  await expect(page.locator('#clock-time')).toHaveText(pausedClock)

  // Toggle FO4 <-> WASD and Audio and verify persistence
  await expect(page.locator('#toggle-scheme')).toContainText('FO4')
  await page.locator('#toggle-scheme').click()
  await expect(page.locator('#toggle-scheme')).toContainText('WASD')
  await page.locator('#toggle-audio').click()
  await expect(page.locator('#toggle-audio')).toContainText('Tắt')
  await page.locator('#resume').click()
  await expect(dialog).toBeHidden()

  // Reload and confirm WASD & audio preference persisted
  await page.reload()
  await expect(page.locator('#game')).toBeVisible({ timeout: 25000 })
  await page.keyboard.press('Escape')
  await expect(page.locator('#toggle-scheme')).toContainText('WASD')
  await expect(page.locator('#toggle-audio')).toContainText('Tắt')

  // Reset scheme & rematch
  await page.locator('#toggle-scheme').click()
  await page.locator('#rematch').click()
  await expect(dialog).toBeHidden()
  await expect(page.locator('#home-score')).toHaveText('0')
  await expect(page.locator('#away-score')).toHaveText('0')
  expect(issues).toEqual([])
})
