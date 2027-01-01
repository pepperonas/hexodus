import type { Color } from './board.ts'

export const CLOCK_PRESETS = ['none', 'bullet', 'blitz', 'rapid', 'classic'] as const
export type ClockPreset = (typeof CLOCK_PRESETS)[number]

export interface ClockSpec {
  /** Starting time per player in milliseconds (0 when `none`). */
  initialMs: number
  /** Fischer increment added after every completed move in milliseconds. */
  incrementMs: number
  /** Compact label shown in menus and waiting rooms (e.g. `5+3`). */
  label: string
}

export const CLOCKS: Record<ClockPreset, ClockSpec> = {
  none: { initialMs: 0, incrementMs: 0, label: '' },
  bullet: { initialMs: 2 * 60_000, incrementMs: 1_000, label: '2+1' },
  blitz: { initialMs: 5 * 60_000, incrementMs: 3_000, label: '5+3' },
  rapid: { initialMs: 10 * 60_000, incrementMs: 5_000, label: '10+5' },
  classic: { initialMs: 15 * 60_000, incrementMs: 10_000, label: '15+10' },
}

/** Grace pauses granted by the authoritative server so animations never eat player time. */
export const MOVE_GRACE_MS = 550
export const CAPTURE_GRACE_MS = 4200
/** Thresholds for tenths-of-a-second display, warning pulse, and critical tick. */
export const LOW_TIME_MS = 20_000
export const CRITICAL_TIME_MS = 10_000

export interface ClockSnapshot {
  preset: Exclude<ClockPreset, 'none'>
  ms: { 1: number; 2: number }
  /** Which player's clock is currently ticking (null before move 1 or after the game ends). */
  running: Color | null
  /** Remaining grace ms before `running`'s clock starts deducting (roll/fall animation). */
  graceMs: number
}

export const isClockPreset = (s: unknown): s is ClockPreset => typeof s === 'string' && (CLOCK_PRESETS as readonly string[]).includes(s)

/** Formats remaining milliseconds cleanly (`5:00`, `0:20`, and `19.9` … `0.0` below 20 s). */
export function formatClock(ms: number): string {
  const clamped = Math.max(0, ms)
  const tenths = Math.ceil(clamped / 100)
  if (tenths < LOW_TIME_MS / 100) {
    const sec = Math.floor(tenths / 10)
    const t = tenths % 10
    return `${sec}.${t}`
  }
  const totalSec = Math.ceil(clamped / 1000)
  const min = Math.floor(totalSec / 60)
  const sec = totalSec % 60
  return `${min}:${sec < 10 ? '0' : ''}${sec}`
}

/** Computes an adaptive search budget (ms) from remaining clock time and Fischer increment. */
export function aiTimeBudget(restMs: number, incrementMs: number, maxMs: number): number {
  const safeCap = Math.max(120, restMs * 0.45)
  const target = restMs / 22 + incrementMs * 0.75
  return Math.round(Math.max(120, Math.min(maxMs, target, safeCap)))
}
