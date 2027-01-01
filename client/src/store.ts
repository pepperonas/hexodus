import type { Level } from '../../shared/ai/levels.ts'
import { isClockPreset, type ClockPreset, type Layout } from '../../shared/game/index.ts'
import { guessLang, type Lang } from './i18n.ts'
import type { QualitySetting } from './render/quality.ts'

export interface Settings {
  lang: Lang
  quality: QualitySetting
  volume: number
  muted: boolean
  name: string
  level: Level
  layout: Layout
  clock: ClockPreset
  /** Two players at one screen: their names, and whether the board turns to the one to move. */
  duo: [string, string]
  turning: boolean
}
const KEY = 'hexodus-settings'
const base = (): Settings => ({ lang: guessLang(), quality: 'auto', volume: 0.7, muted: false, name: '', level: 2, layout: 'daisy', clock: 'none', duo: ['', ''], turning: false })

export function load(): Settings {
  try {
    const raw = JSON.parse(localStorage.getItem(KEY) ?? '{}') as Partial<Settings>
    const s = { ...base(), ...raw }
    if (!isClockPreset(s.clock)) s.clock = 'none'
    return s
  } catch {
    return base()
  }
}
export function save(s: Settings): void {
  try {
    localStorage.setItem(KEY, JSON.stringify(s))
  } catch {
    /* storage blocked: the settings last as long as the page */
  }
}

/** An unfinished game against the computer or between two players here: it survives leaving the page. */
export type Saved = { layout: Layout; moves: number[]; clock?: Exclude<ClockPreset, 'none'>; clockMs?: [number, number] } & ({ level: Level; me: 1 | 2 } | { duo: [string, string] })
const known = (g: Saved): boolean => {
  const baseOk = 'duo' in g ? Array.isArray(g.duo) && g.duo.length === 2 && g.duo.every((n) => typeof n === 'string') : [1, 2, 3, 4, 5].includes(g.level) && (g.me === 1 || g.me === 2)
  const clockVal: unknown = g.clock
  const clockOk = clockVal === undefined || (isClockPreset(clockVal) && clockVal !== 'none' && Array.isArray(g.clockMs) && g.clockMs.length === 2 && g.clockMs.every((v) => typeof v === 'number' && Number.isFinite(v) && v > 0))
  return baseOk && clockOk
}
const GAME = 'hexodus-game'
export function keepGame(g: Saved | null): void {
  try {
    if (g) localStorage.setItem(GAME, JSON.stringify(g))
    else localStorage.removeItem(GAME)
  } catch {
    /* storage blocked */
  }
}
export function savedGame(): Saved | null {
  try {
    const g = JSON.parse(localStorage.getItem(GAME) ?? 'null') as Saved | null
    return g && known(g) && (g.layout === 'daisy' || g.layout === 'classic') && Array.isArray(g.moves) && g.moves.length > 0 ? g : null
  } catch {
    return null
  }
}
