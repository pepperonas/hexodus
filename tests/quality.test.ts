import { expect, it } from 'vitest'
import { cinemaRatio, CinemaScale } from '../client/src/render/quality.ts'

it('supersamples a 1x display within the UHD budget in both orientations', () => {
  expect(cinemaRatio(1920, 1080, 1, 1)).toBeCloseTo(4 / 3)
  expect(cinemaRatio(1920, 1080, 1, 1.5)).toBe(2)
  for (const [w, h] of [[5120, 2880], [2160, 3840], [1200, 1200], [390, 844]] as const) {
    const ratio = cinemaRatio(w, h, 3, 1.5)
    expect(w * h * ratio ** 2).toBeLessThanOrEqual(3840 * 2160 + 1)
    expect(Math.max(w, h) * ratio).toBeLessThanOrEqual(3840)
  }
})

it('ignores tab pauses and avoids repeatedly retrying an overloaded scale', () => {
  const scale = new CinemaScale()
  const run = (ms: number, grow = true) => {
    for (let i = 0; i < 135; i++) scale.frame(ms, grow)
  }
  run(500)
  run(16, false)
  expect(scale.scale).toBe(1)
  run(16)
  const peak = scale.scale
  expect(peak).toBeGreaterThan(1)
  run(25)
  expect(scale.scale).toBeLessThan(1)
  for (let i = 0; i < 12; i++) run(16)
  expect(scale.scale).toBeLessThan(peak)
})
