import { HZ,clamp } from '../../shared/physics.ts'
import { SNAPSHOT_HZ } from '../../shared/protocol.ts'

const interval=1000/SNAPSHOT_HZ
// Clock is relative to packet arrivals. No synchronization of PC clocks is required.
export class ArrivalClock {
  delay=75
  jitter=0
  gaps=0
  private previous=0
  private previousTick=0
  private count=0
  private origin=0

  arrive(tick:number,at:number,reset:boolean) {
    if (reset || !this.previousTick) {
      this.count=0
      this.gaps=this.jitter=0
      this.delay=75
      this.origin=at
    } else {
      const span=(tick-this.previousTick)*1000/HZ
      this.gaps+=Math.max(0,Math.round(span/interval)-1)
      this.jitter+=(Math.min(200,Math.abs(at-this.previous-span))-this.jitter)*.16
      // Filter timestamp noise instead of pushing a late packet straight into the camera.
      const ideal=this.origin+span
      this.origin=ideal+clamp((at-ideal)*.18,-5,5)
      if (++this.count>=6) {
        const target=clamp(interval+5+2*this.jitter,55,120)
        this.delay+=clamp(target-this.delay,-2,6)
      }
    }
    this.previous=at
    this.previousTick=tick
  }

  cursor(now:number) {
    return this.previousTick+(now-this.origin-this.delay)*HZ/1000
  }
}
