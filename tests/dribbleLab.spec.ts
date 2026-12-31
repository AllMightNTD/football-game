import { existsSync } from 'node:fs'
import { expect, test } from '@playwright/test'

test.skip(process.env.TEST_DEV !== '1', 'Lab chỉ mở ở máy chủ phát triển.')
test.beforeAll(() => {
  for (const name of ['player.glb', 'motion.json']) {
    expect(existsSync('assets/cache/dribble/' + name), 'Chạy npm run build:dribble trước khi thử.').toBe(true)
  }
})

test('shows the starting key, reports possession during a dribble and resets the ball', async ({ page }) => {
  await page.goto('/training?lab=dribble')
  const lab = page.locator('#lab')
  await expect(lab.locator('.lab-tip')).toContainText('↓')
  await expect(lab).toHaveAttribute('data-owner', 'Free')
  await page.keyboard.down('ArrowDown')
  await expect(lab.locator('.lab-owner')).toContainText('Kiểm soát')
  await expect(lab).toHaveAttribute('data-owner', 'Controlled')
  await expect(lab).toHaveAttribute('data-speed', '2.50')
  await page.keyboard.press('b')
  await expect(lab).toHaveAttribute('data-owner', 'Free')
  await expect(lab).toHaveAttribute('data-speed', '0.00')
  await expect(lab.locator('.lab-tip')).toBeVisible()
  await page.keyboard.up('ArrowDown')
})

test('moves the player, releases input and resets without a stuck key', async ({ page }) => {
  await page.goto('/training?lab=dribble')
  const lab = page.locator('#lab')
  await expect(lab).toHaveAttribute('data-clip', 'Idle')
  await page.keyboard.down('ArrowRight')
  await expect(lab).toHaveAttribute('data-clip', 'Dribble')
  await expect(lab).toHaveAttribute('data-speed', '2.50')
  await page.keyboard.up('ArrowRight')
  await expect(lab).toHaveAttribute('data-clip', 'Idle')
  await page.keyboard.down('ArrowDown')
  await expect(lab).toHaveAttribute('data-clip', 'Dribble')
  await page.keyboard.press('b')
  await expect(lab).toHaveAttribute('data-speed', '0.00')
  await expect(lab).toHaveAttribute('data-clip', 'Idle')
  await page.keyboard.up('ArrowDown')
  await page.getByRole('link', { name: 'Về sảnh' }).click()
  await expect(page).toHaveURL('/')
})

test('serves only the exact two dev URLs and bypasses the SPA fallback', async ({ request }) => {
  for (const file of ['motion.json', 'player.glb']) {
    const response = await request.get('/lab/' + file)
    expect(response.status()).toBe(200)
    expect(response.headers()['cache-control']).toBe('no-store')
  }
  for (const file of ['player.blend', 'motion.json?foo', 'nested/player.glb', 'extra']) {
    expect((await request.get('/lab/' + file)).status()).toBe(404)
  }
})

test('failed asset load points to the builder and keeps the exit available', async ({ page }) => {
  await page.route('**/lab/player.glb', route => route.fulfill({ status: 503 }))
  await page.goto('/training?lab=dribble')
  await expect(page.getByRole('alert')).toContainText('npm run build:dribble')
  await expect(page.getByRole('alert')).not.toContainText('khởi động lại')
  await expect(page.getByRole('link', { name: 'Về sảnh' })).toBeVisible()
})

test('invalid motion data requires a rebuild and a dev server restart', async ({ page }) => {
  await page.route('**/lab/motion.json', route => route.fulfill({ json: {} }))
  await page.goto('/training?lab=dribble')
  await expect(page.getByRole('alert')).toContainText(/npm run build:dribble.*khởi động lại máy chủ phát triển/)
  await expect(page.getByRole('link', { name: 'Về sảnh' })).toBeVisible()
})

test('unavailable WebGL points to browser support without suggesting an asset rebuild', async ({ page }) => {
  await page.addInitScript(() => {
    const canvas = HTMLCanvasElement.prototype
    canvas.getContext = new Proxy(canvas.getContext, {
      apply: (get, target, args) => args[0] === 'webgl2' ? null : Reflect.apply(get, target, args),
    })
  })
  await page.goto('/training?lab=dribble')
  await expect(page.getByRole('alert')).toContainText('WebGL 2')
  await expect(page.getByRole('alert')).not.toContainText('build:dribble')
  await expect(page.getByRole('link', { name: 'Về sảnh' })).toBeVisible()
})

test('uses saved WASD bindings for both the labels and the movement, then releases on blur', async ({ page }) => {
  await page.goto('/training?lab=dribble')
  const lab = page.locator('#lab')
  await expect(lab).toHaveAttribute('data-clip', 'Idle')
  await page.evaluate(() => new Promise<void>((resolve, reject) => {
    const request = indexedDB.open('san-phui')
    request.onsuccess = () => {
      const tx = request.result.transaction('settings', 'readwrite')
      tx.objectStore('settings').put(true, 'wasd')
      tx.objectStore('settings').put({ wasd: { right: 'KeyJ' } }, 'game')
      tx.oncomplete = () => resolve()
      tx.onerror = () => reject(tx.error)
    }
  }))
  await page.reload()
  await expect(lab.locator('kbd').filter({ hasText: /^J$/ })).toHaveCount(1)
  await expect(lab.locator('.lab-tip')).toContainText('S')
  await page.keyboard.down('ShiftLeft')
  await page.keyboard.down('ShiftRight')
  await page.keyboard.down('j')
  await expect(lab).toHaveAttribute('data-speed', '6.00')
  await page.keyboard.up('ShiftLeft')
  await expect(lab.locator('kbd.active').filter({ hasText: 'Shift' })).toHaveCount(1)
  await page.keyboard.up('ShiftRight')
  await expect(lab).toHaveAttribute('data-speed', '2.50')
  await page.evaluate(() => window.dispatchEvent(new Event('blur')))
  await expect(lab).toHaveAttribute('data-clip', 'Idle')
})

test('toggles F3 diagnostics, camera angle, 0.25x view speed, and single-tick stepping', async ({ page }) => {
  await page.goto('/training?lab=dribble')
  const lab = page.locator('#lab')
  await expect(lab).toHaveAttribute('data-debug', 'false')
  await expect(lab.locator('canvas.lab-debug')).toBeHidden()
  await page.keyboard.press('F3')
  await expect(lab).toHaveAttribute('data-debug', 'true')
  await expect(lab.locator('canvas.lab-debug')).toBeVisible()
  await lab.locator('#lab-camera').click()
  await expect(lab).toHaveAttribute('data-camera', 'top')
  await lab.locator('#lab-rate').click()
  await expect(lab).toHaveAttribute('data-rate', '0.25')
  await lab.locator('#lab-pause').click()
  await expect(lab).toHaveAttribute('data-paused', 'true')
  await expect(lab.locator('#lab-step')).toBeEnabled()
  const before = await lab.locator('.lab-trace').textContent()
  await lab.locator('#lab-step').click()
  await expect(lab.locator('.lab-trace')).not.toHaveText(before ?? '')
  await page.keyboard.press('F3')
  await expect(lab).toHaveAttribute('data-debug', 'false')
})
