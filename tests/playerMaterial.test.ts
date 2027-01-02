import { BufferGeometry, DoubleSide, FrontSide, Group, MeshStandardMaterial, SkinnedMesh, Texture } from 'three'
import { describe, expect, it, vi } from 'vitest'
import { applyKitMaterial } from '../client/src/playerMaterial.ts'

// Stub minimal HTMLCanvasElement 2D context tracking exact size & pixel transforms
function stubCanvasDocument(fillRgb: [number, number, number] = [20, 20, 20]) {
  let lastSize = 0
  let lastData: Uint8ClampedArray | undefined
  const canvas = {
    width: 0,
    height: 0,
    getContext: () => ({
      drawImage: vi.fn(),
      getImageData: vi.fn((_x: number, _y: number, w: number, h: number) => {
        lastSize = w
        const data = new Uint8ClampedArray(w * h * 4)
        for (let i = 0; i < data.length; i += 4) {
          data[i] = fillRgb[0]
          data[i + 1] = fillRgb[1]
          data[i + 2] = fillRgb[2]
          data[i + 3] = 255
        }
        lastData = data
        return { data }
      }),
      putImageData: vi.fn(),
    }),
  }
  vi.stubGlobal('document', { createElement: () => canvas })
  return { getSize: () => lastSize, getData: () => lastData! }
}

describe('Task 7: 4-material PBR playerMaterial configuration & Away kit swap', () => {
  it('configures Hair_Cards with alphaTest + DoubleSide, keeps opaque parts FrontSide, preserves 1024px Away albedo on real GPUs and smoothly ramps mid-grey jersey pixels', () => {
    const tracker = stubCanvasDocument([130, 130, 130]) // Neutral mid-grey (lum ~0.51) edge pixel
    const makePbr = (name: string) => {
      const m = new MeshStandardMaterial({ name })
      const map = new Texture()
      ;(map as unknown as { image: { width: number; height: number } }).image = { width: 1024, height: 1024 }
      m.map = map
      m.normalMap = new Texture()
      m.roughnessMap = new Texture()
      return m
    }
    const skin = makePbr('Skin_Face')
    const hair = makePbr('Hair_Cards')
    const kit = makePbr('Volta_Kit')
    const shoes = makePbr('Futsal_Shoes')

    const makeBody = () => {
      const g = new Group()
      for (const m of [skin, hair, kit, shoes]) {
        const sm = new SkinnedMesh(new BufferGeometry(), m)
        sm.userData.number = 10
        g.add(sm)
      }
      return g
    }

    const cache = new Map<BufferGeometry, BufferGeometry>()
    const home = makeBody()
    applyKitMaterial(home, 'red', 0, false, cache, false)
    const homeMats = home.children.map(c => (c as SkinnedMesh).material as MeshStandardMaterial)
    expect(homeMats[0]!.side).toBe(FrontSide) // Skin_Face
    expect(homeMats[1]!.side).toBe(DoubleSide) // Hair_Cards
    expect(homeMats[1]!.alphaTest).toBeCloseTo(0.42, 5)
    expect(homeMats[1]!.transparent).toBe(false)
    expect(homeMats[1]!.depthWrite).toBe(true)
    expect(homeMats[2]).toBe(kit) // Home keeps exact Volta_Kit
    expect(homeMats[3]!.side).toBe(FrontSide) // Futsal_Shoes

    const awayA = makeBody()
    const awayB = makeBody()
    applyKitMaterial(awayA, 'red', 1, false, cache, false)
    applyKitMaterial(awayB, 'red', 1, false, cache, false)

    const awayMatsA = awayA.children.map(c => (c as SkinnedMesh).material as MeshStandardMaterial)
    const awayMatsB = awayB.children.map(c => (c as SkinnedMesh).material as MeshStandardMaterial)
    expect(awayMatsA[0]).toBe(skin)
    expect(awayMatsA[1]).toBe(hair)
    expect(awayMatsA[3]).toBe(shoes)
    expect(awayMatsA[2]).not.toBe(kit)
    expect(awayMatsA[2]).toBe(awayMatsB[2])
    expect(awayMatsA[2]!.map).not.toBe(kit.map)
    expect(awayMatsA[2]!.normalMap).toBe(kit.normalMap)
    expect(awayMatsA[2]!.roughnessMap).toBe(kit.roughnessMap)
    expect(awayMatsA[2]!.side).toBe(FrontSide)
    // Real GPU preserves native 1024px Away jersey albedo!
    expect(tracker.getSize()).toBe(1024)
    // Neutral mid-grey pixel in jersey top (y=0, x=0) must be smoothly tinted toward blue/white ramp, NOT left untouched (130,130,130)!
    const d = tracker.getData()
    expect(d[2]!).toBeGreaterThan(d[0]! + 25)

    // Software GPU caps Away canvas at 512px and switches Hair_Cards to FrontSide
    const swCache = new Map<BufferGeometry, BufferGeometry>()
    const swAway = makeBody()
    applyKitMaterial(swAway, 'red', 1, false, swCache, true)
    expect(tracker.getSize()).toBe(512)
    expect((swAway.children[1] as SkinnedMesh).material).toMatchObject({ side: FrontSide })
    vi.unstubAllGlobals()
  })
})
