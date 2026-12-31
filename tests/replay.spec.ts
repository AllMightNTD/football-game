import { test, expect,type Page } from '@playwright/test'

async function savePractice(page:Page) {
  await page.goto('/training')
  await expect(page.locator('#game')).toBeVisible({timeout:30000})
  // This drill needs an uncontested ball while waiting for the clock.
  await page.locator('#bots').click()
  await page.keyboard.down('ArrowRight')
  await expect(page.locator('.scoreboard time')).not.toHaveText('00:00',{timeout:12000})
  await page.keyboard.up('ArrowRight')
  // The ball now stays on the centre spot until a legal kickoff.
  await page.keyboard.press('b')
  await page.keyboard.down('d')
  await page.keyboard.press('f')
  await page.keyboard.up('d')
  await expect(page.locator('#skills span')).toHaveText(/s$/,{timeout:12000})
  await page.keyboard.press('Escape')
  await page.locator('#save-practice').click()
}

test('PC practice, 3D replay controls, cache hits, repair and isolated cache clearing',async({page},info)=>{
  test.setTimeout(105000)
  const issues:string[]=[],downloads:string[]=[]
  page.on('pageerror',err=>issues.push(err.message))
  page.on('request',r=>{
    const path=new URL(r.url()).pathname
    if (path.endsWith('.glb')) downloads.push(path)
  })
  await savePractice(page)
  await expect(page.locator('#save-result')).toContainText('Đã lưu')
  expect(downloads).toHaveLength(4)
  await page.locator('#practice-history').click()
  await expect(page.locator('.archive-cache')).toContainText('4 mẫu')
  await page.locator('.match-record button').click()
  const toggle=page.locator('#toggle-replay')
  await expect(toggle).toHaveAccessibleName(/Tạm dừng/,{timeout:30000})
  await page.keyboard.press('Space')
  await expect(toggle).toHaveAccessibleName(/Phát/)
  await page.keyboard.press('ArrowLeft')
  const seek=page.locator('.replay-track input')
  await expect(seek).toHaveValue('0')
  await page.locator('#camera-replay').selectOption('ball')
  await page.locator('#speed-replay').selectOption('.5')
  await seek.focus()
  await page.keyboard.press('ArrowRight')
  await expect.poll(async()=>Number(await seek.inputValue())).toBeGreaterThan(0)
  await page.keyboard.press('End')
  await expect(toggle).toHaveAccessibleName(/Phát lại/)
  await page.locator('#rewind-replay').click()
  await toggle.click()
  await expect.poll(async()=>Number(await seek.inputValue())).toBeGreaterThan(0)
  await page.screenshot({path:info.outputPath('practice-replay.png')})
  await page.keyboard.press('Escape')
  await expect(page.locator('.replay-screen canvas')).toHaveCount(0)
  await page.keyboard.press('Escape')
  await expect(page.locator('#resume')).toBeVisible()
  await page.locator('#resume').click()
  await page.keyboard.press('b')
  await expect(page.locator('#active-player')).toHaveAttribute('data-motion','idle')
  await page.goto('/')
  await page.locator('#history').click()
  await expect(page.locator('.match-record')).toHaveCount(1)
  await page.locator('.archive-tabs button').nth(1).click()
  await expect(page.locator('.archive-empty')).toBeVisible()
  await page.locator('.archive-tabs button').last().click()
  await expect(page.locator('.match-record button')).toBeEnabled()
  await page.goto('/characters')
  await expect(page.locator('#playback')).toBeVisible({timeout:25000})
  expect(downloads).toHaveLength(4)
  await page.evaluate(()=>new Promise<void>((resolve,reject)=>{
    const req=indexedDB.open('san-phui')
    req.onsuccess=()=>{
      const tx=req.result.transaction('assetCache','readwrite')
      const store=tx.objectStore('assetCache')
      const item=store.get('striker')
      item.onsuccess=()=>store.put({...item.result,hash:'stale'},'striker')
      tx.oncomplete=()=>{req.result.close();resolve()}
      tx.onabort=()=>reject(tx.error)
    }
  }))
  await page.reload()
  await expect(page.locator('#playback')).toBeVisible({timeout:25000})
  expect(downloads.slice(4)).toEqual(['/models/striker.glb'])
  await page.goto('/')
  await page.locator('#history').click()
  await page.locator('.archive-cache button').click()
  await expect(page.locator('.archive-cache')).toContainText('0 mẫu')
  await page.reload()
  await page.locator('#history').click()
  await expect(page.locator('.match-record button')).toBeEnabled()
  expect(issues).toEqual([])
})

test('storage unavailable still allows a temporary replay',async({page})=>{
  test.setTimeout(75000)
  await page.addInitScript(()=>Object.defineProperty(window,'indexedDB',{get(){throw Error('blocked')}}))
  await savePractice(page)
  await expect(page.locator('#save-result')).toContainText('lưu tạm')
  await page.locator('#practice-history').click()
  await expect(page.locator('.archive-note')).toContainText('lưu tạm')
  await page.locator('.match-record button').click()
  await expect(page.locator('#toggle-replay')).toBeVisible({timeout:25000})
})

test('upgrade v1 profile and settings without deleting custom names',async({page})=>{
  await page.goto('/models/catalog.json')
  await page.evaluate(()=>new Promise<void>((resolve,reject)=>{
    const req=indexedDB.open('san-phui',1)
    req.onupgradeneeded=()=>{
      req.result.createObjectStore('profile').put({name:'Tây Hồ',custom:true},'me')
      req.result.createObjectStore('settings').put(false,'audio')
    }
    req.onsuccess=()=>{req.result.close();resolve()}
    req.onerror=()=>reject(req.error)
  }))
  await page.goto('/')
  await expect(page.locator('#profile')).toContainText('Tây Hồ')
  await page.locator('#history').click()
  await expect(page.locator('.archive-empty')).toBeVisible()
  expect(await page.evaluate(()=>new Promise(resolve=>{
    const req=indexedDB.open('san-phui')
    req.onsuccess=()=>{
      const db=req.result
      const audio=db.transaction('settings').objectStore('settings').get('audio')
      audio.onsuccess=()=>{resolve([db.version,db.objectStoreNames.length,audio.result]);db.close()}
    }
  }))).toEqual([2,5,false])
})
