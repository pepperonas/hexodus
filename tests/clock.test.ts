import { describe, expect, it } from 'vitest'
import { aiTimeBudget, CLOCK_PRESETS, CLOCKS, formatClock, isClockPreset } from '../shared/game/clock.ts'
import { parseClient } from '../shared/net/protocol.ts'

describe('clock', () => {
  it('formats minutes, seconds and tenths below 20 seconds cleanly', () => {
    expect(formatClock(300_000)).toBe('5:00')
    expect(formatClock(61_000)).toBe('1:01')
    expect(formatClock(20_000)).toBe('0:20')
    expect(formatClock(19_950)).toBe('0:20')
    expect(formatClock(19_850)).toBe('19.9')
    expect(formatClock(9_420)).toBe('9.5')
    expect(formatClock(50)).toBe('0.1')
    expect(formatClock(0)).toBe('0.0')
    expect(formatClock(-500)).toBe('0.0')
  })

  it('scales AI search budget down smoothly in time trouble', () => {
    expect(aiTimeBudget(300_000, 3_000, 2500)).toBe(2500)
    expect(aiTimeBudget(20_000, 1_000, 2500)).toBeLessThan(2000)
    expect(aiTimeBudget(4_000, 0, 2500)).toBeLessThanOrEqual(400)
    expect(aiTimeBudget(200, 0, 2500)).toBe(120)
  })

  it('validates presets and protocol create messages with optional clock', () => {
    for (const p of CLOCK_PRESETS) {
      expect(isClockPreset(p)).toBe(true)
      expect(CLOCKS[p].initialMs).toBeGreaterThanOrEqual(0)
    }
    expect(isClockPreset('turbo')).toBe(false)
    expect(parseClient('{"t":"create","v":"dev","name":"A","layout":"daisy","clock":"blitz"}')).toEqual({
      t: 'create',
      v: 'dev',
      name: 'A',
      layout: 'daisy',
      clock: 'blitz',
    })
    expect(parseClient('{"t":"create","v":"dev","name":"A","layout":"daisy","clock":"turbo"}')).toBeNull()
  })
})
