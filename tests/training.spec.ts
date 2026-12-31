import { expect, test } from '@playwright/test'

test('loads a street pitch, moves, powers up, shoots, passes and restarts', async ({ page }, testInfo) => {
  test.setTimeout(75000)
  const issues: string[] = []
  const assets = new Set<string>()
  page.on('pageerror',e => issues.push(e.message))
  page.on('console',m => {
    if (m.type() === 'error' || m.text().includes('PropertyBinding')) issues.push(m.text())
  })
  page.on('response',r => {
    const path = new URL(r.url()).pathname
    if (r.ok() && path.endsWith('.glb')) assets.add(path)
  })
  await page.goto('/')
  await page.locator('#sound').click()
  await page.getByRole('link',{ name: 'Sân tập 3v3' }).click()
  await expect(page.locator('#game')).toBeVisible({ timeout: 20000 })
  expect(assets.size).toBe(4)
  const player = page.locator('#active-player')
  await expect(player).toContainText('Hồ Tây')
  await expect(page.locator('.touch-pad')).toBeHidden()
  await expect(page.locator('.bindings')).toBeVisible()
  await page.screenshot({path: testInfo.outputPath('training.png')})
  await expect(page.locator('.bindings')).toContainText('Chọc khe')
  await expect(page.locator('#special')).toContainText('R · Tăng tốc')
  await page.keyboard.press('r')
  await expect(page.locator('#special span')).toHaveText(/\d\.\d s/)
  await page.keyboard.down('e')
  await page.keyboard.down('ArrowUp')
  await expect(player).toHaveAttribute('data-motion','sprint')
  await page.keyboard.up('ArrowUp')
  await page.keyboard.up('e')
  await page.keyboard.press('b')
  await expect(player).toHaveAttribute('data-motion','idle')
  await page.keyboard.down('d')
  await page.keyboard.press('f')
  await page.keyboard.up('d')
  await expect(page.locator('#skills span')).toHaveText(/\d+,?\.?\d* s/,{timeout:12000})
  await page.keyboard.press('b')
  await page.keyboard.press('s')
  await expect(player).not.toContainText('Hồ Tây')
  await page.getByRole('button',{ name:'Thu xa' }).click()
  await expect(page.locator('#zoom')).toHaveAccessibleName('Phóng gần')
  await page.mouse.wheel(0,-120)
  await expect(page.locator('#zoom')).toHaveAccessibleName('Thu xa')
  await page.keyboard.press('Escape')
  await expect(page.locator('.key-list')).toContainText('Cứa lòng')
  await page.locator('#level').selectOption('hard')
  await expect(page.locator('#level')).toHaveValue('hard')
  await page.locator('#special-choice').selectOption('dribbleMagnet')
  await page.locator('#scheme').selectOption('wasd')
  await page.locator('#resume').click()
  await expect(page.locator('.bindings')).toContainText('WASD')
  await expect(page.locator('#special')).toContainText('Y · Lướt bóng')
  await page.keyboard.down('w')
  await expect(player).toHaveAttribute('data-motion','run')
  await page.keyboard.up('w')
  await page.locator('#bots').click()
  await expect(page.locator('#bots')).toHaveAttribute('aria-pressed','true')
  await page.keyboard.press('c')
  await expect(player).toContainText('Hồ Tây')
  await page.keyboard.press('Escape')
  await expect(page.getByRole('dialog')).toBeVisible()
  await page.locator('#again').click()
  await expect(page.getByRole('dialog')).toBeHidden()
  await expect(page.locator('#reds')).toHaveText('0')
  await expect(player).toContainText('Hồ Tây')
  for (const width of [844,640]) {
    await page.setViewportSize({width,height:390})
    await expect(page.locator('#stick')).toBeHidden()
    await expect(page.locator('#shoot')).toBeHidden()
    await expect(page.locator('.bindings')).toBeInViewport({ratio:1})
  }
  expect(issues).toEqual([])
})

test('touch controls work in portrait and landscape',async ({browser,baseURL},testInfo) => {
  test.setTimeout(55000)
  const page = await browser.newPage({ viewport:{width:390,height:844},isMobile:true,hasTouch:true })
  try {
    await page.goto(baseURL+'/training')
    await expect(page.locator('#game')).toBeVisible({timeout:20000})
    await page.screenshot({path:testInfo.outputPath('training-phone.png')})
    await page.locator('#switch').tap()
    await expect(page.locator('#active-player')).toContainText('Trúc Bạch')
    await page.locator('#reset-ball').tap()
    await page.setViewportSize({width:844,height:390})
    await expect(page.locator('#stick')).toBeInViewport({ratio:1})
    await page.screenshot({path:testInfo.outputPath('training-landscape.png')})
    const stick = (await page.locator('#stick').boundingBox())!
    const cdp = await page.context().newCDPSession(page)
    const touchPoints = [{ x:stick.x+stick.width*.82, y:stick.y+stick.height/2, id:1 }]
    await cdp.send('Input.dispatchTouchEvent',{type:'touchStart',touchPoints})
    await expect(page.locator('#active-player')).toHaveAttribute('data-motion','run')
    await cdp.send('Input.dispatchTouchEvent',{type:'touchEnd',touchPoints:[]})
    await page.locator('#reset-ball').tap()
    // A fast kick can finish while Playwright is waiting for the mobile tap to settle.
    const observed=await page.evaluateHandle(()=>{
      const marker=document.querySelector<HTMLElement>('#active-player')!
      const state={kicked:false}
      const watch=new MutationObserver(()=>{
        if (marker.dataset.motion==='kick') {state.kicked=true;watch.disconnect()}
      })
      watch.observe(marker,{attributes:true,attributeFilter:['data-motion']})
      return state
    })
    await page.locator('#shoot').tap()
    await expect.poll(()=>observed.evaluate(s=>s.kicked)).toBe(true)
  } finally { await page.close() }
})

test('PC selects each shot from the keyboard without sending a second kick',async ({page})=>{
  test.setTimeout(120000)
  await page.setViewportSize({width:960,height:600})
  const now=new Date('2026-01-01T12:00:00Z')
  await page.clock.install({time:now})
  await page.clock.pauseAt(new Date(+now+1000))
  await page.goto('/training')
  await page.waitForSelector('#game:not([hidden])',{state:'attached',timeout:25000})
  const player=page.locator('#active-player')
  for (const [key,style] of [['','tap'],['z','curl'],['x','chip'],['l','volley'],['f','power']] as const) {
    await page.keyboard.press('b')
    await page.clock.runFor(36)
    if (key==='l') {
      await page.keyboard.press('l')
      await page.clock.runFor(220)
    }
    await page.keyboard.down('d')
    if (key && key!=='l') await page.keyboard.press(key)
    await page.keyboard.up('d')
    await page.clock.runFor(80)
    expect(await player.getAttribute('data-shot')).toBe(style)
    if (style==='power') {
      expect(await page.locator('#skills span').textContent()).toBe('Lấy đà')
      await page.clock.runFor(430)
      expect(await page.locator('#skills span').textContent()).toMatch(/^1[12]\./)
    }
  }
})
