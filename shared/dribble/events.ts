import type { ActionId, ClipMeta, Contact } from './motion.ts'

export type Hit = { cycle: number, index: number, at: number, touch: Contact }
export type Cursor = { action: ActionId, epoch: number, cycles: number }

/** Absolute cycle times. The next step owns the marker exactly at to. */
export function scanTouches(from: number, to: number, contacts: readonly Contact[], loop: boolean): Hit[] {
  if (!contacts.length || to <= from) return []
  const start = loop ? Math.floor(from) : 0
  const end = loop ? Math.ceil(to) : 1
  // Bound both the counter and the work for malformed clocks, even with finite inputs.
  if (!Number.isSafeInteger(start) || !Number.isSafeInteger(end) || end - start > 100_000) {
    throw new RangeError('Khoảng quét sự kiện vượt giới hạn an toàn.')
  }
  const hits: Hit[] = []
  for (let cycle = start; cycle < end; cycle++) {
    contacts.forEach((touch, index) => {
      const at = cycle + touch.phase
      if (from <= at && at < to) hits.push({ cycle, index, at, touch })
    })
  }
  return hits.sort((a, b) => a.at - b.at)
}

export function selectCursor(c: Cursor, action: ActionId, phase: number): Cursor {
  if (c.action === action) return c
  if (!(phase >= 0 && phase < 1)) throw new RangeError('Pha vào clip phải thuộc [0, 1).')
  return { action, epoch: c.epoch + 1, cycles: phase }
}

// Snap once on advance so both adjacent scans use the very same boundary.
function snapEnd(from: number, to: number, contacts: readonly Contact[]) {
  const seam = Math.round(to)
  if (seam > from && Math.abs(seam - to) <= 1e-9) return seam
  for (const { phase } of contacts) {
    const marker = Math.round(to - phase) + phase
    if (marker > from && Math.abs(marker - to) <= 1e-9) return marker
  }
  return to
}

/** Rate is the playback multiplier. Duration is the exported clip length in seconds. */
export function advanceCursor(c: Cursor, seconds: number, duration: number, rate: number, meta: ClipMeta):
  { next: Cursor, hits: Hit[] } {
  if (c.action !== meta.clip) throw new Error('Chỉ quét mốc của clip đang được chọn.')
  if (!Number.isFinite(duration) || duration <= 0 || !Number.isFinite(rate) || !Number.isFinite(seconds)) {
    throw new RangeError('Thời lượng hoặc tốc độ phát không hợp lệ.')
  }
  if (seconds <= 0 || rate <= 0) return { next: c, hits: [] }
  const end = c.cycles + seconds * rate / duration
  const cycles = snapEnd(c.cycles, meta.loop ? end : Math.min(end, 1), meta.contacts)
  return { next: { ...c, cycles }, hits: scanTouches(c.cycles, cycles, meta.contacts, meta.loop) }
}
