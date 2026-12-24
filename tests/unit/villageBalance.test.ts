import { BoxGeometry, MeshStandardMaterial } from 'three'
import { describe, expect, it } from 'vitest'
import { VILLAGE_BALANCE } from '../../data/balance'
import { PLAYER } from '../../data/player'
import { VillageBalance } from '../../game/world/VillageBalance'

const DT = 1 / 60
/** 鎖の付け根から皿の底まで (m)。build_structures.py の HANG と皿の深さ */
const PAN_DROP = 1.42

function create (): { view: VillageBalance, heights: () => { law: number, chaos: number } } {
  const material = new MeshStandardMaterial({ name: 'iron' })
  const parts = Object.fromEntries(['balance_beam', 'balance_pan_law', 'balance_pan_chaos'].map((name) => [name, [{ geometry: new BoxGeometry(), material }]]))
  const post = { model: 'balance_post', position: { x: 0, y: 0, z: 0 }, yaw: 0, scale: 1, solid: null, reach: 0 }
  const view = new VillageBalance(post, parts, { iron: material })
  const [, law, chaos] = view.object.children
  return { view, heights: () => ({ law: law!.position.y, chaos: chaos!.position.y }) }
}

/** しばらく動かし、混沌の皿の高さの範囲を返す */
function watch ({ view, heights }: ReturnType<typeof create>, balance: number, seconds: number): { low: number, high: number } {
  let low = Infinity
  let high = -Infinity
  for (let i = 0; i < seconds / DT; i++) {
    view.update(DT, balance)
    low = Math.min(low, heights().chaos)
    high = Math.max(high, heights().chaos)
  }
  return { low, high }
}

describe('広場の天秤', () => {
  it('傾いた側の皿が沈み、釣り合っていれば揺れ続ける', () => {
    const balance = create()
    watch(balance, -60, 20)
    expect(balance.heights().law).toBeLessThan(balance.heights().chaos)
    watch(balance, 60, 20)
    expect(balance.heights().chaos).toBeLessThan(balance.heights().law)
    watch(balance, 0, 20)
    const { low, high } = watch(balance, 0, 20)
    expect(high - low).toBeGreaterThan(0.02)
    expect(low * high).toBeLessThan(0)
  })

  it('法に寄り切ると止まり、混沌に寄り切ると釣り合ったときより大きく揺れる', () => {
    const range = (value: number) => {
      const balance = create()
      watch(balance, value, 40)
      const { low, high } = watch(balance, value, 20)
      return high - low
    }
    expect(range(-100)).toBeLessThan(0.002)
    expect(range(100)).toBeGreaterThan(range(0))
  })

  it('混沌に寄り切ったまま大きく振れても、皿は主人公の頭より上にある', () => {
    const balance = create()
    watch(balance, 100, 10)
    balance.view.swing()
    const { low } = watch(balance, 100, 20)
    expect(VILLAGE_BALANCE.pivot + low - PAN_DROP).toBeGreaterThan(PLAYER.capsule.height)
  })
})
