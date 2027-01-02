import { BufferGeometry, DoubleSide, FrontSide, Group, MeshStandardMaterial, SkinnedMesh, Texture } from 'three'
import { describe, expect, it, vi } from 'vitest'
import { applyKitMaterial } from '../client/src/playerMaterial.ts'

// Stub minimal HTMLCanvasElement 2D context for Node unit test environment
function stubCanvasDocument() {
  const data = new Uint8ClampedArray(512 * 512 * 4).fill(20)
  const ctx = {
    drawImage: vi.fn(),
    getImageData: vi.fn(() => ({ data })),
    putImageData: vi.fn(),
  }
  const canvas = { width: 0, height: 0, getContext: () => ctx }
  vi.stubGlobal('document', { createElement: () => canvas })
}

describe('Task 7: 4-material PBR playerMaterial configuration & Away kit swap', () => {
  it('configures Hair_Cards with alphaTest + DoubleSide, keeps opaque parts FrontSide, and swaps only Volta_Kit albedo for Away', () => {
    stubCanvasDocument()
    const makePbr = (name: string) => {
      const m = new MeshStandardMaterial({ name })
      m.map = new Texture()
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
    applyKitMaterial(home, 'red', 0, false, cache)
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
    applyKitMaterial(awayA, 'red', 1, false, cache)
    applyKitMaterial(awayB, 'red', 1, false, cache)

    const awayMatsA = awayA.children.map(c => (c as SkinnedMesh).material as MeshStandardMaterial)
    const awayMatsB = awayB.children.map(c => (c as SkinnedMesh).material as MeshStandardMaterial)
    // Skin, Hair, and Shoes are shared untouched; ONLY Volta_Kit is cloned with swapped .map + preserved normal/roughness!
    expect(awayMatsA[0]).toBe(skin)
    expect(awayMatsA[1]).toBe(hair)
    expect(awayMatsA[3]).toBe(shoes)
    expect(awayMatsA[2]).not.toBe(kit)
    expect(awayMatsA[2]).toBe(awayMatsB[2]) // Cached & shared across Away players!
    expect(awayMatsA[2]!.map).not.toBe(kit.map)
    expect(awayMatsA[2]!.normalMap).toBe(kit.normalMap)
    expect(awayMatsA[2]!.roughnessMap).toBe(kit.roughnessMap)
    expect(awayMatsA[2]!.side).toBe(FrontSide)
    vi.unstubAllGlobals()
  })
})
