import type { Snapshot } from '../../shared/protocol.ts'
import type { Player, Practice } from '../../shared/training.ts'

// Live and replay share the contact timing. Only a live client predicts a runner.
export function interpolate(state:Practice,a:Snapshot,b:Snapshot,t:number,local?:{slot:number;player:Player}) {
  const lerp = (x: number, y: number) => x + (y-x)*t
  state.ball = {
    ...b.state.ball, x: lerp(a.state.ball.x,b.state.ball.x), z: lerp(a.state.ball.z,b.state.ball.z),
    y: lerp(a.state.ball.y ?? 0,b.state.ball.y ?? 0),
  }
  // A snapshot can straddle the contact frame. Insert the recorded foot event
  // between the samples so the ball cannot fly away during the windup.
  const tick=lerp(a.state.ticks,b.state.ticks)
  state.ticks=Math.floor(tick)
  const release=b.state.release
  const crossing=release && release.tick>a.state.ticks && release.tick<=b.state.ticks
  if (crossing) {
    const before=tick<release.tick
    const f=before ? (tick-a.state.ticks)/(release.tick-a.state.ticks)
      : (tick-release.tick)/(b.state.ticks-release.tick||1)
    const left=before?a.state.ball:release, right=before?release:b.state.ball
    for (const key of ['x','z','y'] as const) state.ball[key]=(left[key]??0)*(1-f)+(right[key]??0)*f
    if (before) {
      state.ball.vx=a.state.ball.vx
      state.ball.vz=a.state.ball.vz
      state.ball.spin=a.state.ball.spin
      state.ball.vy=a.state.ball.vy
    }
  }
  const visible=crossing && tick<release.tick?a.state:b.state
  state.release=visible.release
  state.effect = visible.effect
  state.lastTouch = visible.lastTouch
  state.players = b.state.players.map((player,i) => {
    const prev=a.state.players[i]!
    if (player.swing || prev.swing) {
      const swing=player.swing
      const frame=swing ? swing.frame-(b.state.ticks-tick) : 0
      const earlier=frame<=0 && t<1
      const source=earlier ? prev : player
      const pose=earlier && prev.swing ? {...prev.swing,frame:prev.swing.frame+tick-a.state.ticks}
        : swing && frame>0 ? {...swing,frame}:undefined
      return {...source,x:lerp(prev.x,player.x),z:lerp(prev.z,player.z),swing:pose}
    }
    if (local?.slot===i) return local.player
    const from = a.state.players[i]!
    return { ...player, x: lerp(from.x,player.x), z: lerp(from.z,player.z) }
  })
  return {lerp,crossing}
}
