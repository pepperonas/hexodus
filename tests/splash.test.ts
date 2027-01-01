import { expect, it, vi } from 'vitest'
import { SplashSheet } from '../client/src/render/splash.ts'
import { LAVA_Y } from '../client/src/render/coords.ts'

it('keeps the rim closed and releases each cluster once, even across long frames', () => {
  const sheet = new SplashSheet()
  const emit = vi.fn()
  const drops = { throw: emit }
  const random = vi.spyOn(Math, 'random').mockReturnValue(0.5)
  try {
    sheet.start(2, 3, 1, 0)
  } finally {
    random.mockRestore()
  }
  sheet.update(0.09, 0.09, drops)
  expect(emit).not.toHaveBeenCalled()
  sheet.update(0.24, 0.15, drops)
  const pos = sheet.geometry.getAttribute('position')
  const width = sheet.geometry.parameters.widthSegments
  for (let i = 0; i < pos.count; i += width + 1) {
    expect(pos.getX(i)).toBeCloseTo(pos.getX(i + width))
    expect(pos.getY(i)).toBeCloseTo(pos.getY(i + width))
    expect(pos.getZ(i)).toBeCloseTo(pos.getZ(i + width))
  }
  sheet.update(0.5, 0.26, drops)
  expect(emit).toHaveBeenCalledTimes(14 * 3)
  for (const [x, y, z, vx, vy, vz] of emit.mock.calls) {
    expect(y).toBeGreaterThan(LAVA_Y)
    expect(vy).toBeGreaterThan(0)
    expect((x - 2) * vx + (z - 3) * vz).toBeGreaterThan(0)
  }
})
