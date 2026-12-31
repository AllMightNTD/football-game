import { test, expect } from '@playwright/test'
import { Rooms } from '../server/rooms.ts'
import { COUNTDOWN, HALF, INTERVAL, RESULTS } from '../shared/rules.ts'
import { clientMessage, type ServerMessage } from '../shared/protocol.ts'

// Drive the real room state machine by tick instead of waiting six minutes in Chromium.
test('PC match panels, input lock and automatic return to lobby',async ({page},info)=>{
  test.setTimeout(80000)
  await page.setViewportSize({width:1280,height:720})
  const issues:string[]=[]
  page.on('pageerror',e=>issues.push(e.message))
  const rooms = new Rooms()
  let advance: (ticks:number)=>void
  let inputs=0
  await page.routeWebSocket('**/ws',ws=>{
    let skip=false
    const peer={ send:(m:ServerMessage)=>{
      if (m.type!=='snapshot'||!skip) ws.send(JSON.stringify(m))
    }, close:()=>void ws.close() }
    advance = ticks=>{
      for(let i=1;i<=ticks;i++) {
        skip=i!==ticks
        rooms.tick()
      }
    }
    ws.onMessage(data=>{
      const message=clientMessage.parse(JSON.parse(String(data)))
      if (message.type==='input') inputs++
      rooms.receive(peer,message)
      if (message.type==='loaded') advance(3)
    })
    peer.send({type:'welcome',urls:[],local:true})
  })
  await page.goto('/')
  await page.locator('#profile').click()
  await page.locator('#name').fill('Hạ Long')
  await page.getByText('Lưu tên').click()
  await page.locator('#create').click()
  await expect(page.locator('#code')).toHaveText(/^\d{4}$/)
  const code=await page.locator('#code').innerText()
  await page.locator('#ready').click()
  await page.locator('#start').click()
  const game=page.locator('#game')
  await expect(game).toHaveAttribute('data-phase','countdown',{timeout:25000})
  await expect(game.locator('#kickoff strong')).toHaveText('3')
  await page.keyboard.press('d')
  await page.screenshot({path:info.outputPath('kickoff.png')})
  expect(inputs).toBe(0)
  advance!(COUNTDOWN-3)
  await expect(game).toHaveAttribute('data-phase','first')
  await expect(game.locator('time')).toHaveText('03:00')
  await expect(game.locator('.bindings')).toContainText('Chọc khe')
  await expect.poll(()=>inputs).toBeGreaterThan(0)
  advance!(HALF)
  await expect(game).toHaveAttribute('data-phase','interval')
  await expect(game.locator('#summary')).toContainText('Hiệp 2 bắt đầu sau 10 giây')
  await page.screenshot({path:info.outputPath('interval.png')})
  advance!(INTERVAL)
  await expect(game).toHaveAttribute('data-phase','second')
  await expect(game.locator('.scoreboard small')).toHaveText('Hiệp 2')
  await page.keyboard.press('Escape')
  await expect(page.locator('#lan-match dialog')).toBeVisible()
  advance!(HALF)
  await expect(game).toHaveAttribute('data-phase','result')
  await expect(page.locator('#lan-match dialog')).toBeHidden()
  await expect(game.locator('#summary button')).toBeVisible()
  await expect(game.locator('.team-names')).toContainText('Hạ Long')
  await expect(game.locator('.split')).toContainText('Hiệp 2')
  await page.screenshot({path:info.outputPath('result.png')})
  advance!(RESULTS)
  await expect(page.locator('#lan-match')).toHaveCount(0)
  await expect(page.locator('#code')).toHaveText(code)
  await expect(page.locator('#ready')).toHaveText('Sẵn sàng')
  await expect(page.locator('#start')).toBeDisabled()
  await page.locator('#history').click()
  const result=page.locator('.match-record')
  await expect(result).toHaveCount(1)
  await expect(result).toContainText('Hạ Long')
  await expect(result).toContainText('LAN '+code)
  await expect(result).toContainText('06:00')
  await expect(result).toContainText('H1')
  await expect(result.locator('button')).toBeEnabled()
  await page.keyboard.press('Escape')
  await expect(page.locator('#code')).toHaveText(code)
  expect(issues).toEqual([])
})
