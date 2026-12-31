import { expect, test, vi } from 'vitest'
import { budget, pixelScales, renderQueue } from '../client/src/renderBudget.ts'

test('pixel caps hold on a high DPI screen and only 3D scales down during play',()=>{
  for(const preset of ['fast','auto','high'] as const) {
    const limits=budget[preset]
    for(const width of [1280,1920,3840,7680]) {
      const height=width*9/16
      const pixels=(scale:number)=>Math.floor(width*scale)*Math.floor(height*scale)
      const max=pixelScales(width,height,2,false,preset,limits.max)
      const low=pixelScales(width,height,2,false,preset,.48)
      expect(pixels(max.scene)).toBeLessThanOrEqual(limits.pixels)
      expect(pixels(max.hud)).toBeLessThanOrEqual(limits.overlay)
      expect(low.hud).toBe(max.hud)
      expect(low.scene).toBeLessThan(max.scene)
    }
  }
  expect(pixelScales(1280,720,1,false,'auto',budget.auto.start)).toEqual({scene:.8,hud:1})
})

function fakeGpu() {
  return {
    isContextLost:vi.fn(()=>false), TIMEOUT_EXPIRED:1, SYNC_GPU_COMMANDS_COMPLETE:2,
    fenceSync:vi.fn(()=>({})), clientWaitSync:vi.fn(()=>1), deleteSync:vi.fn()
  }
}

test('two unfinished frames block new submissions without waiting on the GPU',()=>{
  const gl=fakeGpu()
  const queue=renderQueue(gl as unknown as WebGL2RenderingContext)
  for(const t of [0,17]) {
    expect(queue.ready(t)).toBe(true)
    queue.submitted()
  }
  for(const t of [34,51,68]) expect(queue.ready(t)).toBe(false)
  expect(gl.clientWaitSync).toHaveBeenCalledWith(gl.fenceSync.mock.results[0]!.value,0,0)
  expect(gl.deleteSync).not.toHaveBeenCalled()
  gl.clientWaitSync.mockReturnValueOnce(3)
  expect(queue.ready(85)).toBe(true)
  queue.submitted()
  expect(gl.deleteSync).toHaveBeenCalledTimes(1)
  gl.isContextLost.mockReturnValue(true)
  expect(queue.ready(102)).toBe(false)
  queue.dispose()
  expect(gl.deleteSync).toHaveBeenCalledTimes(3)
})

test('fast displays draw at 60 Hz without catch-up bursts',()=>{
  for(const rate of [60,120,144,240]) {
    const queue=renderQueue(fakeGpu() as unknown as WebGL2RenderingContext)
    let count=0
    for(let i=0;i<rate;i++) if(queue.ready(i*1000/rate)) count++
    expect(count).toBe(60)
    expect(queue.ready(2000)).toBe(true)
    expect(queue.ready(2001)).toBe(false)
  }
})
