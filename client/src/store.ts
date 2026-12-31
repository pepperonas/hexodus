import type { Level } from '../../shared/ai/levels.ts'
import type { Layout } from '../../shared/game/index.ts'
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
  stone: 'black' | 'white' | 'random'
}
const KEY = 'hexodus-settings'
const base = (): Settings => ({ lang: guessLang(), quality: 'auto', volume: 0.7, muted: false, name: '', level: 2, layout: 'daisy', stone: 'black' })

export function load(): Settings {
  try {
    return { ...base(), ...(JSON.parse(localStorage.getItem(KEY) ?? '{}') as Partial<Settings>) }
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
