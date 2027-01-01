import { expect, test, type WebSocketRoute } from '@playwright/test'

test('minimalist FC Online 4 Volta lobby: edit name, create 8-slot room, join, ready and leave', async ({ browser, page, baseURL }, testInfo) => {
  const errors: string[] = []
  page.on('pageerror', err => errors.push(err.message))
  await page.goto('/')

  // Verify all removed bloat elements are absent
  for (const removed of ['#characters', '#history', '#help', '#admin', '#sound', '#screen', '#status', '#room-skill', '#difficulty']) {
    await expect(page.locator(removed)).toHaveCount(0)
  }
  await expect(page.locator('#solo')).toContainText('Đá Volta Live')
  await expect(page.locator('#create')).toBeEnabled()
  await expect(page.locator('#join')).toBeEnabled()

  // Edit player name
  await page.locator('#profile').click()
  await page.locator('#name').fill('Đội#7')
  await page.getByText('Lưu tên').click()
  await expect(page.locator('#error')).toContainText('3–12')
  await page.locator('#name').fill('VoltaPro')
  await page.getByText('Lưu tên').click()
  await expect(page.locator('#profile strong')).toHaveText('VoltaPro')
  await page.reload()
  await expect(page.locator('#profile strong')).toHaveText('VoltaPro')
  await page.screenshot({ path: testInfo.outputPath('volta-home.png') })

  // FC Online 4 Settings modal in lobby: toggle Pass Assist & Shot Assist and verify persistence
  await page.locator('#open-settings').click()
  await expect(page.locator('#modal-title')).toHaveText('Cài đặt FC Online')
  await page.locator('#set-pass [data-value="semi"]').click()
  await page.locator('#set-shot [data-value="manual"]').click()
  await expect(page.locator('#set-pass [data-value="semi"]')).toHaveClass(/active/)
  await expect(page.locator('#set-shot [data-value="manual"]')).toHaveClass(/active/)
  await page.screenshot({ path: testInfo.outputPath('volta-settings.png') })
  await page.locator('#close').click()
  await page.reload()
  await page.locator('#open-settings').click()
  await expect(page.locator('#set-pass [data-value="semi"]')).toHaveClass(/active/)
  await expect(page.locator('#set-shot [data-value="manual"]')).toHaveClass(/active/)
  // Restore defaults
  await page.locator('#set-pass [data-value="auto"]').click()
  await page.locator('#set-shot [data-value="auto"]').click()
  await page.locator('#close').click()

  // Create 5v5 room (8 seats)
  await page.locator('#create').click()
  await expect(page.locator('#code')).toHaveText(/^\d{4}$/)
  await expect(page.locator('#count')).toHaveText('1/8')
  await expect(page.locator('#roster li')).toHaveCount(8)
  const code = (await page.locator('#code').innerText()).trim()

  // Second browser joins via invite query
  const guest = await browser.newPage({ viewport: { width: 1280, height: 720 } })
  guest.on('pageerror', err => errors.push(err.message))
  try {
    await guest.goto(baseURL + '/?room=' + code)
    await expect(guest.locator('#room-code')).toHaveValue(code)
    await guest.locator('#name').fill('Guest 2')
    await guest.locator('#submit-join').click()
    await expect(page.locator('#roster')).toContainText('Guest 2')
    await expect(page.locator('#count')).toHaveText('2/8')
    await guest.locator('#ready').click()
    await expect(page.locator('#roster .ready')).toContainText('Guest 2')
    await page.screenshot({ path: testInfo.outputPath('volta-room.png') })
    await guest.locator('#leave').click()
    await expect(page.locator('#count')).toHaveText('1/8')
  } finally {
    await guest.close()
  }

  await page.locator('#leave').click()
  await expect(page.locator('#home')).toBeVisible()
  expect(errors).toEqual([])
})

test('restores the room and ready state after an interrupted WebSocket', async ({ page }) => {
  let disconnect: (() => Promise<void>) | undefined
  await page.routeWebSocket('**/ws', (client: WebSocketRoute) => {
    const server = client.connectToServer()
    disconnect = async () => {
      await server.close()
      await client.close()
    }
  })
  await page.goto('/')
  await page.locator('#create').click()
  await page.locator('#ready').click()
  await expect(page.locator('#roster .ready')).toHaveCount(1)
  const code = (await page.locator('#code').innerText()).trim()
  if (!disconnect) throw Error('WebSocket not connected')
  await disconnect()
  await expect(page.locator('#code')).toHaveText(code)
  await page.locator('#ready').click()
  await expect(page.locator('#roster .ready')).toHaveCount(0)
  await expect(page.locator('#count')).toHaveText('1/8')
})
