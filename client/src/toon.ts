import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js'
import {
  BackSide, Color, Float32BufferAttribute, MeshStandardMaterial, ShaderMaterial, SkinnedMesh,
  Vector3, type BufferGeometry, type Object3D,
} from 'three'

// Weld only the extrusion directions. Flat normals still define the colour bands.
function outlineNormals(geometry: BufferGeometry) {
  if (geometry.hasAttribute('outline')) return
  const pos = geometry.getAttribute('position'), n = geometry.getAttribute('normal')
  const sums = new Map<string,Vector3>(), vectors: Vector3[] = []
  const v = new Vector3()
  for (let i=0;i<pos.count;i++) {
    const key = [pos.getX(i),pos.getY(i),pos.getZ(i)].map(x => Math.round(x*8000)).join(',')
    const sum = sums.get(key) ?? new Vector3()
    sums.set(key,sum.add(v.fromBufferAttribute(n,i)))
    vectors.push(sum)
  }
  const data = new Float32Array(pos.count*3)
  vectors.forEach((d,i) => d.normalize().toArray(data,i*3))
  geometry.setAttribute('outline',new Float32BufferAttribute(data,3))
}

const vertexShader = `
  #include <common>
  #include <skinning_pars_vertex>
  attribute vec3 outline;
  varying vec3 N;
  #ifdef KIT
    attribute vec3 kit;
    varying vec3 dye;
  #endif
  void main() {
    #ifdef KIT
      dye = kit;
    #endif
    vec3 transformed = position;
    #ifdef PEN
      vec3 objectNormal = outline;
      transformed += outline * .0065;
    #else
      vec3 objectNormal = normal;
    #endif
    #include <skinbase_vertex>
    #include <skinnormal_vertex>
    #include <skinning_vertex>
    N = normalize(normalMatrix * objectNormal);
    gl_Position = projectionMatrix * modelViewMatrix * vec4(transformed, 1.);
  }
`

const fragmentShader = `
  #ifdef KIT
    varying vec3 dye;
  #else
    uniform vec3 dye;
  #endif
  varying vec3 N;
  void main() {
    vec3 n = normalize(N);
    float sun = dot(n,normalize(vec3(-.48,.77,.49)));
    float edge = 1. - smoothstep(.08,.38,abs(n.z));
    vec3 shade = mix(vec3(.39,.34,.50),vec3(.82,.77,.84),smoothstep(-.14,.035,sun));
    shade = mix(shade,vec3(1.12,1.08,1.04),smoothstep(.37,.52,sun));
    vec3 color = dye * shade;
    float glint = smoothstep(.88,.925,sun);
    color += vec3(.065,.084,.12)*glint + vec3(.12,.17,.26)*edge*max(0.,n.y);
    color *= 1. - .29*edge;
    gl_FragColor = vec4(color,1.);
    #include <colorspace_fragment>
  }
`

export function celShade(body: Object3D, shirt?: string, team?: number, wing=false) {
  const pen = new ShaderMaterial({
    side: BackSide, defines: { PEN: 1 }, vertexShader,
    fragmentShader: 'void main() { gl_FragColor = vec4(.039,.051,.119,1.); }',
  })
  const parts: SkinnedMesh[] = []
  body.traverse(obj => { if (obj instanceof SkinnedMesh) parts.push(obj) })
  const colour=(m:MeshStandardMaterial)=>shirt===m.name ? new Color(team ? 0x1976ff : 0xff3329)
    : wing && m.name==='ink' ? new Color(0x704135) : m.color
  const first=parts[0]
  // The Blender exports split a single skin into 5–6 solid materials. A colour
  // attribute lets the match draw one skin and one ink pass per player.
  if (team!==undefined && first && parts.length>1 && parts.every(m=>
    m.material instanceof MeshStandardMaterial && m.parent===first.parent &&
    m.matrix.equals(first.matrix) && m.bindMatrix.equals(first.bindMatrix) &&
    m.skeleton.bones.length===first.skeleton.bones.length &&
    m.skeleton.bones.every((bone,i)=>bone===first.skeleton.bones[i]))) {
    const pieces=parts.map(m=>{
      outlineNormals(m.geometry)
      const g=m.geometry.clone()
      const c=colour(m.material as MeshStandardMaterial)
      const rgb=new Float32Array(g.getAttribute('position').count*3)
      for (let i=0;i<rgb.length;i+=3) c.toArray(rgb,i)
      g.setAttribute('kit',new Float32BufferAttribute(rgb,3))
      return g
    })
    const joined=mergeGeometries(pieces)
    if (joined) {
      first.geometry=joined
      for (const m of parts.splice(1)) m.removeFromParent()
    }
  }
  for (const mesh of parts) {
    const original = mesh.material
    if (!(original instanceof MeshStandardMaterial)) continue
    const dye=colour(original)
    mesh.material = new ShaderMaterial({ vertexShader, fragmentShader,
      defines:mesh.geometry.hasAttribute('kit')?{KIT:1}:{},uniforms: { dye: { value:dye } } })
    mesh.frustumCulled = false
    outlineNormals(mesh.geometry)
    const ink = new SkinnedMesh(mesh.geometry,pen)
    ink.bind(mesh.skeleton,mesh.bindMatrix)
    ink.frustumCulled = false
    mesh.add(ink)
  }
}
