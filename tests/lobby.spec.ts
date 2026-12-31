import { expect, test, type WebSocketRoute } from '@playwright/test'
import { lanUrls } from '../server/network.ts'

test('edit a profile, create and invite, join on mobile, ready and leave', async ({ browser, page, baseURL }, testInfo) => {
  const errors: string[] = []
  page.on('pageerror', err => errors.push(err.message))
  await page.goto('/')
  await expect(page.locator('#status span')).toContainText('ms')
  await page.locator('#profile').click()
  await page.locator('#name').fill('Đội#7')
  await page.getByText('Lưu tên').click()
  await expect(page.locator('#error')).toContainText('3–12')
  await page.locator('#name').fill('Hà Nội')
  await page.getByText('Lưu tên').click()
  await page.locator('#sound').click()
  await expect(page.locator('#sound')).toHaveAttribute('aria-pressed', 'false')
  await page.reload()
  await expect(page.locator('#profile')).toHaveText('Hà Nội')
  await expect(page.locator('#sound')).toHaveAttribute('aria-pressed', 'false')
  await page.locator('#sound').click()
  await expect(page.locator('#create')).toBeEnabled()
  await page.evaluate(() => document.fonts.ready)
  await page.screenshot({ path: testInfo.outputPath('home.png') })
  await page.locator('#create').click()
  await expect(page.locator('#code')).toHaveText(/^\d{4}$/)
  const code = await page.locator('#code').innerText()
  await page.locator('#invite').click()
  const mobile = await browser.newPage({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true })
  mobile.on('pageerror', err => errors.push(err.message))
  await mobile.goto(baseURL!)
  await expect(mobile.locator('#join')).toBeEnabled()
  await mobile.evaluate(() => document.fonts.ready)
  await mobile.screenshot({ path: testInfo.outputPath('mobile.png') })
  let invite = baseURL + '/?room=' + code
  if (lanUrls(Number(new URL(baseURL!).port)).length) {
    await expect(page.locator('#qr')).toHaveAttribute('width', '360')
    await expect(page.locator('#url')).toContainText('/?room=' + code)
    await page.screenshot({ path: testInfo.outputPath('invite.png') })
    const url = await page.locator('#url').innerText()
    if (process.env.TEST_LAN === '1') {
      invite = url
      for (const path of ['/admin', '/api/blender']) {
        const result = await page.request.get(new URL(path, url).href)
        expect(result.status()).toBe(403)
      }
    }
    await page.locator('#close').click()
  }
  await mobile.goto(invite)
  await expect(mobile.locator('#room-code')).toHaveValue(code)
  await mobile.locator('#name').fill('Hồ Tây')
  await mobile.locator('#submit-join').tap()
  await expect(page.locator('#roster')).toContainText('Hồ Tây')
  await mobile.locator('#ready').tap()
  await expect(page.locator('#roster .ready')).toContainText('Hồ Tây')
  await expect(page.locator('#count')).toHaveText('2/6')
  await page.screenshot({ path: testInfo.outputPath('room.png') })
  await mobile.screenshot({ path: testInfo.outputPath('room-mobile.png') })
  await mobile.locator('#leave').tap()
  await expect(page.locator('#count')).toHaveText('1/6')
  await mobile.locator('#join').tap()
  await mobile.locator('#room-code').fill(code)
  await mobile.locator('#submit-join').tap()
  await expect(page.locator('#count')).toHaveText('2/6')
  await mobile.close()
  await page.locator('#leave').click()
  await expect(page.locator('#home')).toBeVisible()
  expect(errors).toEqual([])
})

test('host diagnostics and blocked IndexedDB fallback', async ({ page }) => {
  await page.goto('/admin')
  await expect(page.getByRole('status')).toContainText('--skip-blender')
  await expect(page.locator('#host-lan')).toContainText('Nhịp máy chủ')
  await expect(page.locator('#host-lan')).toContainText('KiB/s')
  await page.addInitScript(() => {
    Object.defineProperty(window, 'indexedDB', { get() { throw new Error('disabled') } })
  })
  await page.goto('/')
  await page.locator('#profile').click()
  await page.locator('#name').fill('Linh')
  await page.getByText('Lưu tên').click()
  await expect(page.locator('#toast')).toContainText('chặn lưu trữ')
  await page.locator('#create').click()
  await expect(page.locator('#roster')).toContainText('Linh')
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
  const code = await page.locator('#code').innerText()
  if (!disconnect) throw Error('WebSocket not connected')
  await disconnect()
  await expect(page.locator('#status')).toHaveAttribute('data-state', 'retrying')
  await expect(page.locator('#status span')).toContainText('ms')
  await expect(page.locator('#code')).toHaveText(code)
  await page.locator('#ready').click()
  await expect(page.locator('#roster .ready')).toHaveCount(0)
  await expect(page.locator('#count')).toHaveText('1/6')
})

test('keeps the home menu usable at phone and laptop sizes', async ({ page }, testInfo) => {
  await page.goto('/')
  await expect(page.locator('#create')).toBeEnabled()
  await page.evaluate(() => document.fonts.ready)
  for (const [width, height] of [[320, 568], [390, 844], [844, 390], [1366, 768]] as const) {
    await page.setViewportSize({ width, height })
    await page.screenshot({ path: testInfo.outputPath('home-' + width + '.png') })
    await expect(page.locator('#join')).toBeInViewport({ ratio: 1 })
    const size = await page.evaluate(() => [document.body.scrollWidth, document.body.scrollHeight])
    expect(size[0]).toBeLessThanOrEqual(width)
    expect(size[1]).toBeLessThanOrEqual(height + 1)
  }
})
