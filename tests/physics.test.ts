import { describe, expect, it } from 'vitest'
import { CELLS, next, OFF } from '../shared/game/index.ts'
import { edgeAt, LAVA_Y, MARBLE_R, VX, VZ, X, Z } from '../client/src/render/coords.ts'
import { G, plunge, read, submerged, type Track } from '../client/src/render/physics.ts'

const V = 1.3
const all: { t: Track; dir: number; cell: number }[] = []
for (let c = 0; c < CELLS; c++) for (let d = 0; d < 6; d++) if (next(c, d) === OFF) all.push({ t: plunge(X[c]! + VX[d]! * 0.886, Z[c]! + VZ[d]! * 0.886, VX[d]! * V, VZ[d]! * V), dir: d, cell: c })
const at = (t: Track, s: number) => {
  const p: number[] = []
  read(t, t.pos, 3, s, p)
  return p as [number, number, number]
}

describe('the fall of a marble', () => {
  it('goes over the rim from every cell in every direction that leads off the board', () => {
    expect(all.length).toBe(54)
    for (const { t } of all) {
      expect(t.tips).toBeGreaterThanOrEqual(0)
      expect(t.leaves).toBeGreaterThan(t.tips)
      expect(t.leaves).toBeLessThan(1.6)
      expect(t.strikes).toBeGreaterThan(t.leaves + 1)
      expect(t.gone).toBeLessThan(t.strikes + 5)
    }
  })
  it('never sinks into the plate', () => {
    for (const { t } of all) for (let i = 0; i < t.n; i++) {
      const [x, y, z] = [t.pos[i * 3]!, t.pos[i * 3 + 1]!, t.pos[i * 3 + 2]!]
      if (y < -0.5) break
      const d = Math.max(0, Math.hypot(x, z) - edgeAt(Math.atan2(z, x)))
      expect(Math.hypot(d, Math.max(0, y + 0.105))).toBeGreaterThan(MARBLE_R + 0.105 - 0.02)
    }
  })
  it('falls freely: a parabola at 9.8, and arrives as fast as the height demands', () => {
    for (const { t } of all) {
      const a = t.leaves + 0.1
      const h = (t.strikes - a) / 2
      const [p0, p1, p2] = [at(t, a), at(t, a + h), at(t, a + 2 * h - 0.01)]
      expect((p0[1] - 2 * p1[1] + p2[1]) / h ** 2).toBeCloseTo(-G, 0)
      expect(p1[0] - p0[0]).toBeCloseTo(p2[0] - p1[0], 1)
      // energy: height, minus what went into its spin (at most two sevenths of the little it had on the rim)
      const v2 = 2 * G * (MARBLE_R - LAVA_Y - MARBLE_R) + V * V
      expect(t.speed ** 2).toBeLessThan(v2 * 1.01)
      expect(t.speed ** 2).toBeGreaterThan(v2 * 0.97)
    }
  })
  it('dives, comes up once and sinks for good', () => {
    const { t } = all[0]!
    const ys = Array.from({ length: 60 }, (_, i) => at(t, t.strikes + ((t.gone - t.strikes) * i) / 60)[1] - LAVA_Y)
    const low = ys.slice(0, 20).indexOf(Math.min(...ys.slice(0, 20)))
    const up = Math.max(...ys.slice(low, 45))
    expect(ys[low]!).toBeLessThan(-0.7)
    expect(up).toBeGreaterThan(-0.3)
    expect(ys.at(-1)!).toBeLessThan(-0.45)
    expect(submerged(0)).toBeCloseTo(0.5)
    expect(submerged(1)).toBe(1)
    expect(submerged(-1)).toBe(0)
  })
})
