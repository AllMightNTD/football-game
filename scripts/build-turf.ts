import { writeFile } from 'node:fs/promises'
import { chromium } from '@playwright/test'
import { AREA_RADIUS, END, MOUTH, SIDE } from '../shared/physics.ts'
import { KICKOFF } from '../shared/tuning.ts'

// Run manually when the pitch markings change. No browser needed during deployment.
const browser = await chromium.launch()
try {
  const page = await browser.newPage()
  for (const resolution of [2048, 4096]) {
    const image = await page.evaluate(({ resolution, END, MOUTH, SIDE, AREA_RADIUS, circleR }) => {
      const canvas = document.createElement('canvas')
      canvas.width = resolution
      canvas.height = Math.round(resolution * SIDE / END)
      const ctx = canvas.getContext('2d', { alpha: false, willReadFrequently: true })!
      const w = ctx.canvas.width, h = ctx.canvas.height
      ctx.scale(w / (END * 2), h / (SIDE * 2))
      ctx.translate(END, SIDE)
      let seed = 412
      const random = () => (seed = seed * 16807 % 2147483647) / 2147483647
      // Clean realistic floodlit synthetic Volta turf stripes (muted emerald tones)
      for (let i = 0; i < 12; i++) {
        ctx.fillStyle = i % 2 ? '#1f6a43' : '#25764a'
        ctx.fillRect(-END + i * END / 6, -SIDE, END / 6 + .02, 2 * SIDE)
      }
      // Subtle micro-grain texture
      const blades = resolution === 2048 ? 60000 : 150000
      let groups = [new Path2D(), new Path2D()]
      for (let i = 0; i < blades; i++) {
        const x = (random() * 2 - 1) * END, y = (random() * 2 - 1) * SIDE
        const path = groups[random() < .5 ? 0 : 1]!
        path.rect(x, y, .04, .09)
        if (i % 512 === 511 || i === blades - 1) {
          ctx.fillStyle = '#0825181c'; ctx.fill(groups[0]!)
          ctx.fillStyle = '#b4e8c416'; ctx.fill(groups[1]!)
          groups = [new Path2D(), new Path2D()]
        }
      }
      // Subtle floodlight falloff toward outer walls
      const light = ctx.createRadialGradient(0, 0, 2, 0, 0, END * 1.15)
      light.addColorStop(0, '#d8ffe80d')
      light.addColorStop(.7, '#00000000')
      light.addColorStop(1, '#040b1448')
      ctx.fillStyle = light
      ctx.fillRect(-END, -SIDE, 2 * END, 2 * SIDE)

      // Crisp Volta court lines (no corner arcs, no star emblem)
      ctx.strokeStyle = ctx.fillStyle = '#eef6f2e8'
      ctx.lineWidth = .10
      ctx.strokeRect(-END + .08, -SIDE + .08, END * 2 - .16, SIDE * 2 - .16)
      ctx.fillRect(-.055, -SIDE, .11, 2 * SIDE)
      const circle = (x: number, z: number, r: number) => {
        ctx.beginPath()
        ctx.arc(x, z, r, 0, Math.PI * 2)
        if (r < .25) ctx.fill()
        else ctx.stroke()
      }
      circle(0, 0, circleR)
      circle(0, 0, .18)
      for (const sign of [-1, 1]) {
        ctx.save()
        ctx.scale(sign, 1)
        ctx.beginPath()
        ctx.arc(END, -MOUTH, AREA_RADIUS, -Math.PI / 2, -Math.PI, true)
        ctx.lineTo(END - AREA_RADIUS, MOUTH)
        ctx.arc(END, MOUTH, AREA_RADIUS, Math.PI, Math.PI / 2, true)
        ctx.stroke()
        circle(END - AREA_RADIUS, 0, .14)
        ctx.restore()
      }
      return canvas.toDataURL('image/webp', .92)
    }, { resolution, END, MOUTH, SIDE, AREA_RADIUS, circleR: KICKOFF.circleRadius })
    if (!image.startsWith('data:image/webp;base64,')) throw Error('WebP encoding failed')
    const bytes = Buffer.from(image.split(',')[1]!, 'base64')
    await writeFile('client/src/turf-' + resolution + '.webp', bytes)
    console.log('Turf', resolution, bytes.length, 'bytes')
  }
} finally {
  await browser.close()
}
