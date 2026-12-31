import {
  CanvasTexture, Color, Float32BufferAttribute, Group, InstancedMesh, Matrix4, Mesh, MeshBasicMaterial,
  MeshLambertMaterial, Object3D, PlaneGeometry, SRGBColorSpace,
} from 'three'
import { END, MOUTH, SIDE } from '../../shared/physics.ts'

function paint(width: number, height: number, draw: (ctx: CanvasRenderingContext2D) => void) {
  const canvas = document.createElement('canvas')
  canvas.width = width
  canvas.height = height
  draw(canvas.getContext('2d')!)
  const map = new CanvasTexture(canvas)
  map.colorSpace = SRGBColorSpace
  map.anisotropy = 4
  return map
}

function turf(light: boolean) {
  const resolution = light ? 2048 : 4096
  const map = paint(resolution, resolution/2, ctx => {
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
    const blades = light ? 85000 : 225000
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
  })
  map.anisotropy=light?1:2
  return new MeshLambertMaterial({ map })
}

const shade = paint(64,64,ctx => {
  const g = ctx.createRadialGradient(32,32,1,32,32,32)
  g.addColorStop(0,'#00191c97')
  g.addColorStop(.5,'#03222650')
  g.addColorStop(1,'#03222600')
  ctx.fillStyle = g
  ctx.fillRect(0,0,64,64)
})
const shadowMat = new MeshBasicMaterial({ map: shade, transparent: true, depthWrite: false })
const plane = new PlaneGeometry(1,1).rotateX(-Math.PI/2)

export function shadow(width: number, depth: number) {
  const obj = new Mesh(plane,shadowMat)
  obj.scale.set(width,1,depth)
  obj.position.y = .019
  return obj
}

function banner(text: string, color: string, w: number, h: number) {
  const texture = paint(512,96,ctx => {
    ctx.fillStyle = color
    ctx.fillRect(0,0,512,96)
    ctx.fillStyle = '#fff8cf'
    ctx.textAlign = 'center'
    ctx.font = '900 58px "Be Vietnam Pro", sans-serif'
    ctx.fillText(text,256,68,478)
    ctx.fillStyle = '#ffc036'
    for (const y of [2,89]) ctx.fillRect(0,y,512,4)
  })
  return new Mesh(new PlaneGeometry(w,h), new MeshBasicMaterial({ map: texture }))
}

export function scenery(source: Group, light = false) {
  const arena = new Group()
  const mat = new MeshLambertMaterial({ vertexColors: true, color: new Color(0xffffff) })
  function part(name: string) {
    const mesh = source.getObjectByName(name)
    if (!(mesh instanceof Mesh)) throw new Error('Thiếu bộ phận sân ' + name)
    mesh.material = mat
    return mesh
  }
  const court = part('Court')
  const geo = court.geometry
  const points = geo.getAttribute('position')
  const uvs = new Float32Array(points.count * 2)
  for (let i=0; i<points.count; i++) {
    uvs[i*2] = .5 + points.getX(i)/(2*END)
    uvs[i*2+1] = .5 - points.getZ(i)/(2*SIDE)
  }
  geo.setAttribute('uv', new Float32BufferAttribute(uvs,2))
  court.material = turf(light)
  const street = part('Street')
  const goals = part('Goals')
  arena.add(court, street, goals)
  type Placement = [number, number, number?]
  const props: Record<string, Placement[]> = {
    Tree: [], Stool: [], Scooter: [], Lamp: [], Flag: [],
  }
  for (let x=-36; x<=36; x+=6) {
    if (x !== 0 && x !== -12) props.Tree!.push([x+3,-12.95,x])
    if (x%12 === 0) {
      props.Scooter!.push([x-1.6,-12,.23], [x+.1,12.53,-.25], [x-1.56,12.44,3.63])
      props.Stool!.push([x+.65,-12.4,.4], [x+1.36,-12,-.22])
    } else {
      props.Scooter!.push([x-.94,-12.27,2.56])
      props.Stool!.push([x+1,11.95,2.88], [x+1.66,12.39,3.56], [x+1.59,11.68,.18])
    }
  }
  for (const x of [-20,-10,0,10,20]) {
    props.Flag!.push([x+.25,-11.67,.07])
    props.Lamp!.push([x,-11.73,0])
  }
  for (const sign of [-1,1]) {
    for (const z of [-10,-4,3,9,15]) {
      props.Tree!.push([sign*(24.9+Math.cos(z)),z,z],[sign*29,z+1.25,-z])
      props.Scooter!.push([sign*23,z+.7,1.5])
    }
    for (const x of [5,13,19,26]) props.Tree!.push([sign*x,18.5+Math.cos(x),x])
  }
  const pivot = new Object3D()
  const matrix = new Matrix4()
  for (const [name, entries] of Object.entries(props)) {
    const obj = part(name)
    const batch = new InstancedMesh(obj.geometry,mat,entries.length)
    const shadows = new InstancedMesh(plane,shadowMat,entries.length)
    const size = name === 'Tree' ? 5 : name === 'Scooter' ? 1.9 : .84
    entries.forEach(([x,z,angle],i) => {
      pivot.position.set(x,0,z)
      pivot.rotation.y = angle ?? 0
      pivot.scale.setScalar(name === 'Tree' ? 1+.12*Math.sin(x+z) : 1)
      pivot.updateMatrix()
      batch.setMatrixAt(i,pivot.matrix)
      shadows.setMatrixAt(i,matrix.makeScale(size,1,size*.64).setPosition(x,.056,z))
    })
    arena.add(batch, shadows)
  }
  const signs = ['TRÀ ĐÁ', 'PHỞ HÀ NỘI', 'CÀ PHÊ', 'BÚN CHẢ', 'BÁNH MÌ']
  for (let i=-5; i<=5; i++) {
    const sign = banner(signs[(i+6)%5]!,i%2 ? '#aa3928' : '#0f625c',4.55,.94)
    sign.position.set(i*6,3.19,-13.15)
    sign.rotation.x = -.57
    arena.add(sign)
  }
  for (const x of [-15,-5,5,15]) {
    const ad = banner(Math.abs(x)>10 ? 'SÂN PHỦI  •  HÀ NỘI' : '★   BÓNG ĐÁ  3V3   ★',
      Math.abs(x)>10 ? '#bd3726' : '#12546a',5.85,.77)
    ad.position.set(x,.84,-10.58)
    ad.rotation.x = -.25
    arena.add(ad)
  }
  return arena
}
