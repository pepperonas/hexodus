export type QualityName = 'low' | 'medium' | 'high' | 'ultra'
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
