import { Vector3, type Camera } from 'three'
import type { TraceRow } from './simulation.ts'
import type { Vec3 } from '../../../shared/dribble/motion.ts'

export type TraceBuffer = {
  push(row: TraceRow): void
  latest(): TraceRow | undefined
  rows(): readonly TraceRow[]
  clear(): void
  readonly length: number
}

/** Fixed-capacity ring buffer (default 600 ticks = 10 seconds at 60 Hz). */
export function createTraceBuffer(capacity = 600): TraceBuffer {
  const ring: TraceRow[] = []
  let head = 0
  return {
    push(row) {
      if (ring.length < capacity) ring.push(row)
      else {
        ring[head] = row
        head = (head + 1) % capacity
      }
    },
    latest() {
      if (!ring.length) return undefined
      return ring[(head + ring.length - 1) % ring.length]
    },
    rows() {
      return head === 0 ? ring : [...ring.slice(head), ...ring.slice(0, head)]
    },
    clear() {
      ring.length = 0
      head = 0
    },
    get length() {
      return ring.length
    },
  }
}

const projected = new Vector3()

function project(point: Vec3, camera: Camera, width: number, height: number) {
  projected.set(point[0], point[1], point[2]).project(camera)
  if (projected.z > 1) return null
  return { x: (projected.x + 1) * width / 2, y: (1 - projected.y) * height / 2 }
}

function marker(ctx: CanvasRenderingContext2D, x: number, y: number, color: string, label: string, radius = 6) {
  ctx.fillStyle = color
  ctx.strokeStyle = '#061a2c'
  ctx.lineWidth = 2
  ctx.beginPath()
  ctx.arc(x, y, radius, 0, Math.PI * 2)
  ctx.fill()
  ctx.stroke()
  ctx.font = '700 11px "Be Vietnam Pro", sans-serif'
  ctx.fillStyle = color
  ctx.fillText(label, x + radius + 4, y + 4)
}

/** Draw shoe contact point, planted sole anchor, predicted reception path, and live ball on a reused 2D canvas. */
export function drawDebug(ctx: CanvasRenderingContext2D, camera: Camera, row: TraceRow) {
  const { width, height } = ctx.canvas
  ctx.clearRect(0, 0, width, height)
  const ball = project(row.ball, camera, width, height)
  const predicted = row.predicted ? project(row.predicted, camera, width, height) : null
  const shoe = row.shoe ? project(row.shoe, camera, width, height) : null
  const plant = row.plant ? project(row.plant, camera, width, height) : null

  ctx.save()
  if (ball && predicted) {
    ctx.strokeStyle = '#52e5ff'
    ctx.lineWidth = 2
    ctx.setLineDash([6, 4])
    ctx.beginPath()
    ctx.moveTo(ball.x, ball.y)
    ctx.lineTo(predicted.x, predicted.y)
    ctx.stroke()
    ctx.setLineDash([])
    marker(ctx, predicted.x, predicted.y, '#52e5ff', 'Dự đoán', 5)
  }
  if (plant) marker(ctx, plant.x, plant.y, '#ff785a', 'Chân trụ', 6)
  if (shoe) marker(ctx, shoe.x, shoe.y, '#ffd84d', `Giày ${row.foot ?? ''}`, 6)
  if (ball) marker(ctx, ball.x, ball.y, '#70eab7', 'Bóng', 5)
  ctx.restore()
}
