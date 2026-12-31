import { readPacket } from '../shared/compact.ts'
import { expect, test } from '@playwright/test'
import { lanUrls } from '../server/network.ts'
import type { InputFrame, Snapshot } from '../shared/protocol.ts'

// Two WebGL windows share a software GPU when run headlessly. Keep the desktop layout.
test.use({ trace: 'off', deviceScaleFactor: .75 })

test('two PC browsers start a LAN match, control opposite players, reconnect and return', async ({page,browser,baseURL},info) => {
  test.setTimeout(150000)
  const issues: string[] = []
  const ip = lanUrls(Number(new URL(baseURL!).port))[0]
  const guest = await browser.newPage({viewport:{ width:1024,height:640 },deviceScaleFactor:.6})
  await page.setViewportSize({width:1280,height:720})
  const inputs: InputFrame[] = []
  const guestInputs: InputFrame[] = []
  const frames = new Map<number,Snapshot>()
  let compact=0
  let same = 0
  let joined = 0
  for (const p of [page,guest]) {
    p.on('pageerror',e => issues.push(e.message))
    p.on('console',m => {
      if (m.type() === 'error' && !m.text().includes('WebSocket connection')) issues.push(m.text())
    })
  }
  // Keep the LAN stream native. Proxying all 80 packets/s through the test runner
  // can stall one client under software WebGL and falsely trip the heartbeat.
  await guest.addInitScript(() => {
    const Native = window.WebSocket
    class GuestSocket extends Native {
      constructor(url: string | URL, protocols?: string | string[]) {
        super(url,protocols)
        if (this.url.endsWith('/ws')) {
          window.addEventListener('cut-game-socket',()=>this.close(),{once:true})
        }
      }
    }
    window.WebSocket = GuestSocket
  })
  for (const tab of [page,guest]) tab.on('websocket',socket => {
    if (!socket.url().endsWith('/ws')) return
    socket.on('framesent',event => {
      const msg = JSON.parse(String(event.payload))
      if (msg.type==='input') (tab===page ? inputs : guestInputs).push(msg)
    })
    socket.on('framereceived',event => {
      const raw=String(event.payload)
      const msg=readPacket(raw)
      if (msg.type==='snapshot' && raw.includes('"layout":1')) compact++
      if (tab===guest && msg.type==='joined') joined++
      if (msg.type==='snapshot') {
        const other = frames.get(msg.tick)
        if (other && other.match===msg.match && other.state.ball.x===msg.state.ball.x) same++
        else frames.set(msg.tick,msg)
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
    const code = await page.locator('#code').innerText()
    await guest.goto((process.env.TEST_LAN && ip ? ip : baseURL) + '/?room=' + code)
    await guest.locator('#name').fill('Tuấn')
    await guest.locator('#submit-join').click()
    await guest.locator('#roster [data-slot="4"] button').click()
    await expect(page.locator('#roster [data-slot="4"]')).toContainText('Tuấn')
    await page.locator('#roster [data-slot="4"] button').click()
    await expect(guest.locator('#swap-box')).toContainText('Minh')
    await guest.locator('#accept').click()
    await expect(guest.locator('#roster .mine')).toHaveAttribute('data-slot','2')
    await guest.locator('#roster [data-slot="5"] button').click()
    await expect(page.locator('#roster [data-slot="2"] button')).toBeVisible()
    await page.locator('#roster [data-slot="2"] button').click()
    await expect(page.locator('#roster .mine')).toHaveAttribute('data-slot','2')
    await guest.locator('#room-skill').selectOption('diveTackle')
    await page.locator('#difficulty').selectOption('hard')
    await expect(guest.locator('#difficulty')).toHaveValue('hard')
    await guest.locator('#ready').click()
    await expect(page.locator('#start')).toBeDisabled()
    await expect(guest.locator('#start')).toBeHidden()
    await page.locator('#ready').click()
    await expect(page.locator('#start')).toBeEnabled()
    await page.screenshot({path:info.outputPath('lan-lobby.png'),animations:'disabled'})
    await page.locator('#start').click()
    for (const p of [page,guest]) {
      await expect(p.locator('#game')).toBeVisible({timeout:30000})
      await expect(p.locator('#game')).toHaveAttribute('data-live','true',{timeout:35000})
      await expect(p.locator('.touch-pad')).toBeHidden()
      await expect(p.locator('.bindings')).toBeVisible()
    }
    await expect(guest.locator('#special')).toContainText('Bay người')
    await expect(page.locator('#match-line')).toContainText('Tuấn')
    await expect(page.locator('#level')).toHaveValue('hard')
    await expect(page.locator('#active-player')).toContainText('Minh')
    await expect(guest.locator('#active-player.away')).toContainText('Tuấn')
    await expect(page.locator('#game')).toHaveAttribute('data-live','true')
    await page.keyboard.down('ArrowUp')
    await expect.poll(()=>inputs.some(p=>p.dz<0),{timeout:12000}).toBe(true)
    await page.keyboard.up('ArrowUp')
    await page.keyboard.press('Space')
    await expect.poll(()=>inputs.some(p=>p.action==='tackle'),{timeout:12000}).toBe(true)
    await expect(guest.locator('#game')).toHaveAttribute('data-live','true')
    await guest.keyboard.down('ArrowRight')
    await expect.poll(()=>guestInputs.some(p=>p.dx>0),{timeout:12000}).toBe(true)
    await expect.poll(()=>[...frames.values()].some(f=>f.state.players[5]!.vx>0),{timeout:12000}).toBe(true)
    await guest.keyboard.up('ArrowRight')
    expect(inputs.every((v,i)=>v.seq===i+1 && v.dx!==undefined && !('position' in v))).toBe(true)
    await expect.poll(()=>same,{timeout:10000}).toBeGreaterThan(3)
    await page.screenshot({path:info.outputPath('lan-pitch.png')})
    expect(compact).toBeGreaterThan(3)
    await page.keyboard.press('F3')
    await expect(page.locator('#performance')).toContainText('Dao động',{timeout:12000})
    await page.screenshot({path:info.outputPath('lan-performance.png')})
    const beforeDrop=joined
    await guest.evaluate(()=>window.dispatchEvent(new Event('cut-game-socket')))
    await expect.poll(()=>joined,{timeout:15000}).toBe(beforeDrop+1)
    await expect(guest.locator('#net-ping')).toHaveText(/ms$/,{timeout:15000})
    await expect(guest.locator('#active-player.away')).toContainText('Tuấn')
    await page.keyboard.press('Escape')
    await expect(page.locator('#match-roster')).toContainText('Tuấn')
    await page.locator('#end-match').click()
    for (const p of [page,guest]) {
      await expect(p.locator('#lan-match')).toHaveCount(0,{timeout:15000})
      await expect(p.locator('#room')).toBeVisible()
      await expect(p.locator('#count')).toHaveText('2/6')
      await expect(p.locator('#roster .ready')).toHaveCount(0)
      await p.locator('#history').click()
      const row=p.locator('.match-record')
      await expect(row).toHaveCount(1)
      await expect(row).toContainText('Dừng sớm')
      await expect(row).toContainText('Tuấn')
      await expect(row).toContainText('Minh')
      await expect(row.locator('button')).toBeEnabled()
    }
    expect(issues).toEqual([])
  } catch (error) {
    console.log({joined, guestInput:guestInputs.at(-1), hostInput:inputs.at(-1),
      latest:[...frames.values()].at(-1)?.tick, same, issues})
    console.log(await guest.locator('body').innerText({timeout:3000}).catch(()=>'' ))
    throw error
  } finally { await guest.close() }
})
