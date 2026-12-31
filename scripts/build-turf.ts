import { writeFile } from 'node:fs/promises'
import { chromium } from '@playwright/test'
import { END, MOUTH, SIDE } from '../shared/physics.ts'

// Run manually when the pitch markings change. No browser needed during deployment.
const browser=await chromium.launch()
try {
  const page=await browser.newPage()
  for(const resolution of [2048,4096]) {
    const image=await page.evaluate(({resolution,END,MOUTH,SIDE})=>{
      const canvas=document.createElement('canvas')
      canvas.width=resolution
      canvas.height=resolution/2
      const ctx=canvas.getContext('2d',{alpha:false,willReadFrequently:true})!
      const w = ctx.canvas.width, h = ctx.canvas.height
      ctx.scale(w / (END * 2), h / (SIDE * 2))
      ctx.translate(END, SIDE)
      let seed = 310
      const random = () => (seed = seed * 16807 % 2147483647) / 2147483647
      for (let i=0; i<16; i++) {
        ctx.fillStyle = i % 2 ? '#278855' : '#359859'
        ctx.fillRect(-END + i*END/8, -SIDE, END/8+.01, 2*SIDE)
      }
      for (let i=0; i<8; i++) {
        ctx.fillStyle = i % 2 ? '#053d4c0d' : '#e0ff980c'
        ctx.fillRect(-END,-SIDE+i*SIDE/4,2*END,SIDE/4+.012)
      }
      // Lay the blades in alternating directions, then add wear and a mown midfield emblem.
      const blades = resolution===2048 ? 85000 : 225000
      // Bucket grass blades by colour to avoid hundreds of thousands of fills.
      let groups=[new Path2D(),new Path2D()]
      for (let i=0; i<blades; i++) {
        const x = (random()*2-1)*END, y = (random()*2-1)*SIDE
        const dir = Math.floor(x/2.5)%2 ? 1 : -1
        const path=groups[random()<.51 ? 0 : 1]!
        path.moveTo(x,y)
        path.lineTo(x+.02,y)
        path.lineTo(x+dir*random()*.069,y-random()*.109)
        path.closePath()
        if (i%512===511 || i===blades-1) {
          ctx.fillStyle='#00281f26';ctx.fill(groups[0]!)
          ctx.fillStyle='#edffab35';ctx.fill(groups[1]!)
          groups=[new Path2D(),new Path2D()]
        }
      }
      for (let i=0; i<1650; i++) {
        ctx.fillStyle = '#bcff9d2b'
        const x = random()*40-20, y = random()*20-10
        for (let j=0;j<4;j++) ctx.fillRect(x+random()*.15,y+random()*.15,.014,.058)
      }
      const glow = ctx.createRadialGradient(-4,-2,1,0,0,23)
      glow.addColorStop(0, '#dbff8c20')
      glow.addColorStop(.65,'#076c5b0b')
      glow.addColorStop(1, '#00263b6a')
      ctx.fillStyle = glow
      ctx.fillRect(-END,-SIDE,2*END,2*SIDE)
      ctx.save()
      ctx.fillStyle = '#003e3e1f'
      ctx.beginPath()
      ctx.arc(0,0,3.22,0,Math.PI*2)
      ctx.fill()
      ctx.strokeStyle = ctx.fillStyle = '#edffb624'
      ctx.lineWidth = .072
      ctx.beginPath()
      ctx.arc(0,0,2.59,0,Math.PI*2)
      ctx.stroke()
      ctx.beginPath()
      for (let i=0;i<10;i++) {
        const a = Math.PI*i/5, r = i%2 ? 1.04 : 2.36
        ctx.lineTo(r*Math.sin(a),-r*Math.cos(a))
      }
      ctx.fill()
      for (let i=0;i<60;i++) {
        ctx.rotate(Math.PI/30)
        ctx.fillRect(-.029,2.75,.058,i%5 ? .182 : .364)
      }
      ctx.restore()
      ctx.strokeStyle = ctx.fillStyle = '#f8ffe5e6'
      ctx.lineWidth = .082
      ctx.strokeRect(-END+.07,-SIDE+.07,END*2-.14,SIDE*2-.14)
      ctx.fillRect(-.055,-SIDE,.11,2*SIDE)
      function circle(x: number, z: number, r: number) {
        ctx.beginPath()
        ctx.arc(x,z,r,0,Math.PI*2)
        if (r < .2) ctx.fill()
        else ctx.stroke()
      }
      circle(0,0,3)
      circle(0,0,.148)
      for (const sign of [-1,1]) {
        ctx.save()
        ctx.scale(sign,1)
        ctx.beginPath()
        ctx.arc(END,-MOUTH,6,-Math.PI/2,-Math.PI,true)
        ctx.lineTo(END-6,MOUTH)
        ctx.arc(END,MOUTH,6,Math.PI,Math.PI/2,true)
        ctx.stroke()
        circle(END-6,0,.115)
        circle(END-10,0,.115)
        for (const z of [-SIDE,SIDE]) circle(END,z,.25)
        ctx.restore()
      }

      return canvas.toDataURL('image/webp',.92)
    },{resolution,END,MOUTH,SIDE})
    if(!image.startsWith('data:image/webp;base64,')) throw Error('WebP encoding failed')
    const bytes=Buffer.from(image.split(',')[1]!,'base64')
    await writeFile('client/src/turf-'+resolution+'.webp',bytes)
    console.log('Turf',resolution,bytes.length,'bytes')
  }
} finally {
  await browser.close()
}
