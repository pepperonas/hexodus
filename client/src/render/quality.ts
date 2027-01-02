export type QualityName = 'low' | 'medium' | 'high' | 'ultra' | 'cinematic'
export type QualitySetting = QualityName | 'auto'
export interface Quality {
  name: QualityName
  /** Upper limit for the pixel ratio. */
  ratio: number
  shadow: number
  bloom: boolean
  msaa: number
  dof: boolean
  embers: number
}
export const QUALITY: Record<QualityName, Quality> = {
  low: { name: 'low', ratio: 1, shadow: 1024, bloom: false, msaa: 0, dof: false, embers: 0.35 },
  medium: { name: 'medium', ratio: 1.4, shadow: 1024, bloom: true, msaa: 2, dof: false, embers: 0.6 },
  high: { name: 'high', ratio: 1.75, shadow: 2048, bloom: true, msaa: 2, dof: false, embers: 1 },
  cinematic: { name: 'cinematic', ratio: 3, shadow: 4096, bloom: true, msaa: 0, dof: true, embers: 1 },
  ultra: { name: 'ultra', ratio: 3, shadow: 4096, bloom: true, msaa: 4, dof: true, embers: 1 },
}
const ORDER: QualityName[] = ['low', 'medium', 'high', 'ultra']

/**
 * Finds the level this device holds: starts at a guess, steps down when frames take too long, and steps up once if
 * there is plenty of room. After a step down it never goes up again (no flip-flop).
 */
export class AutoQuality {
  private sum = 0
  private n = 0
  private skip = 30
  private fell = false
  constructor(
    public level: QualityName,
    private readonly change: (q: QualityName) => void,
  ) {}
  /** `ms`: time since the last frame. */
  frame(ms: number): void {
    if (ms > 250) return // the tab was away
    if (this.skip > 0) {
      this.skip--
      return
    }
    this.sum += ms
    if (++this.n < 75) return
    const avg = this.sum / this.n
    this.sum = this.n = 0
    const i = ORDER.indexOf(this.level)
    if (avg > 21.5 && i > 0) {
      this.fell = true
      this.set(ORDER[i - 1]!)
    } else if (avg < 9.5 && !this.fell && i < 2) this.set(ORDER[i + 1]!)
  }
  private set(q: QualityName): void {
    this.level = q
    this.skip = 45
    this.change(q)
  }
}
export const firstGuess = (): QualityName => (matchMedia('(pointer: coarse)').matches ? 'medium' : 'high')

/** CSS pixels to render pixels. Aim above native on 1x screens, with a UHD pixel budget. */
export function cinemaRatio(w: number, h: number, dpr: number, scale: number): number {
  const max = Math.min(QUALITY.cinematic.ratio, 3840 / Math.max(w, h), Math.sqrt(3840 * 2160 / (w * h)))
  const base = Math.min(Math.max(dpr, 4 / 3), Math.sqrt(2560 * 1440 / (w * h)))
  return Math.min(max, Math.max(Math.min(dpr, 0.75), base * scale))
}

/** Change only resolution. Avoid oscillation on vsynced screens by remembering the last slow scale. */
export class CinemaScale {
  scale = 1
  private ceiling = 1.5
  private skip = 45
  private count = 0
  private total = 0

  frame(ms: number, canGrow: boolean): boolean {
    if (ms <= 0 || ms > 100) return false
    if (this.skip > 0) {
      this.skip--
      return false
    }
    this.total += ms
    if (++this.count < 90) return false
    const avg = this.total / this.count
    this.count = this.total = 0
    const old = this.scale
    if (avg > 18.5) {
      this.ceiling = Math.min(this.ceiling, old * 0.96)
      this.scale = Math.max(0.55, old * Math.max(0.8, Math.sqrt(16.6 / avg)))
    } else if (avg < 17.1 && canGrow && old < this.ceiling) {
      this.scale = Math.min(this.ceiling, old * 1.08)
    }
    if (old === this.scale) return false
    this.skip = 45
    return true
  }
}
