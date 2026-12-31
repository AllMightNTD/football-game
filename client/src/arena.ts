import {
  CanvasTexture, Color, Float32BufferAttribute, Group, InstancedMesh, Matrix4, Mesh, MeshBasicMaterial,
  MeshLambertMaterial, Object3D, PlaneGeometry, SRGBColorSpace, TextureLoader, type Texture,
} from 'three'
import { END, SIDE } from '../../shared/physics.ts'
import standard from './turf-2048.webp'
import detailed from './turf-4096.webp'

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

// The markings and grass are baked once by scripts/build-turf.ts.
export async function loadTurf(high:boolean) {
  const map=await new TextureLoader().loadAsync(high?detailed:standard)
  map.colorSpace=SRGBColorSpace
  map.anisotropy=high?2:1
  return map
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

export function scenery(source: Group, turf:Texture) {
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
  court.material = new MeshLambertMaterial({map:turf})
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
