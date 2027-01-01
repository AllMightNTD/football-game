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

      // Vibrant floodlit FC Online 4 Volta Live mowed turf stripes (14 crisp bands across 48m)
      const stripes = 14
      const bandW = (END * 2) / stripes
      for (let i = 0; i < stripes; i++) {
        ctx.fillStyle = i % 2 ? '#1c773f' : '#24894a'
        ctx.fillRect(-END + i * bandW, -SIDE, bandW + .03, 2 * SIDE)
      }

      // Fine multi-tone turf fiber grain for realistic close-up surface texture
      const blades = resolution === 2048 ? 75000 : 180000
      let dark = new Path2D(), light = new Path2D()
      for (let i = 0; i < blades; i++) {
        const x = (random() * 2 - 1) * END, y = (random() * 2 - 1) * SIDE
        const path = random() < .52 ? dark : light
        path.rect(x, y, .035, .085)
        if (i % 512 === 511 || i === blades - 1) {
          ctx.fillStyle = '#072a1620'; ctx.fill(dark)
          ctx.fillStyle = '#c4f8d218'; ctx.fill(light)
          dark = new Path2D(); light = new Path2D()
        }
      }

      // Subtle stadium floodlight brightness in center and cool evening falloff at walls
      const flood = ctx.createRadialGradient(0, 0, 3, 0, 0, END * 1.18)
      flood.addColorStop(0, '#e8fff014')
      flood.addColorStop(.62, '#00000000')
      flood.addColorStop(1, '#040a1252')
      ctx.fillStyle = flood
      ctx.fillRect(-END, -SIDE, 2 * END, 2 * SIDE)

      // Subtle natural wear in the six-yard goalkeeper zones
      for (const sign of [-1, 1]) {
        const wear = ctx.createRadialGradient(sign * (END - 1.6), 0, .2, sign * (END - 1.6), 0, 3.2)
        wear.addColorStop(0, '#2c5a3430')
        wear.addColorStop(1, '#2c5a3400')
        ctx.fillStyle = wear
        ctx.fillRect(sign > 0 ? END - 5.5 : -END, -4.5, 5.5, 9)
      }

      // Clean geometric Volta center circle inner shadow ring (minimalist FC Online 4 look)
      ctx.strokeStyle = '#ffffff12'
      ctx.lineWidth = .38
      ctx.beginPath()
      ctx.arc(0, 0, circleR * .58, 0, Math.PI * 2)
      ctx.stroke()

      // Ultra-sharp white broadcast court markings
      ctx.strokeStyle = ctx.fillStyle = '#f4f8fbf0'
      ctx.lineWidth = .11
      ctx.strokeRect(-END + .09, -SIDE + .09, END * 2 - .18, SIDE * 2 - .18)
      ctx.fillRect(-.055, -SIDE, .11, 2 * SIDE)

      const circle = (x: number, z: number, r: number) => {
        ctx.beginPath()
        ctx.arc(x, z, r, 0, Math.PI * 2)
        if (r < .25) ctx.fill()
        else ctx.stroke()
      }
      circle(0, 0, circleR)
      circle(0, 0, .20)

      for (const sign of [-1, 1]) {
        ctx.save()
        ctx.scale(sign, 1)
        // Penalty arc box
        ctx.beginPath()
        ctx.arc(END, -MOUTH, AREA_RADIUS, -Math.PI / 2, -Math.PI, true)
        ctx.lineTo(END - AREA_RADIUS, MOUTH)
        ctx.arc(END, MOUTH, AREA_RADIUS, Math.PI, Math.PI / 2, true)
        ctx.stroke()
        // Crisp 6m goal box inside penalty zone for realistic depth cue
        ctx.lineWidth = .09
        ctx.strokeRect(END - 2.6, -MOUTH - 1.1, 2.6, (MOUTH + 1.1) * 2)
        ctx.lineWidth = .11
        // Penalty spot + second Volta penalty spot
        circle(END - AREA_RADIUS, 0, .15)
        circle(END - 10.5, 0, .11)
        ctx.restore()
      }
      return canvas.toDataURL('image/webp', .93)
    }, { resolution, END, MOUTH, SIDE, AREA_RADIUS, circleR: KICKOFF.circleRadius })
    if (!image.startsWith('data:image/webp;base64,')) throw Error('WebP encoding failed')
    const bytes = Buffer.from(image.split(',')[1]!, 'base64')
    await writeFile('client/src/turf-' + resolution + '.webp', bytes)
    console.log('Turf', resolution, bytes.length, 'bytes')
  }
} finally {
  await browser.close()
}
