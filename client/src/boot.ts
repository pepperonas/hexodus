/**
 * The first few kilobytes: they run while the game's code is still on its way. They start the worker that computes the
 * ground, drive the loading screen (drawn by the HTML and the stylesheet alone, tools/boot-screen.ts) and fetch the rest.
 */
import type { GroundData } from './render/ground.ts'
import basaltUrl from './render/tex/basalt.webp'
import crustUrl from './render/tex/crust.webp'

const root = document.getElementById('boot')!
const bar = root.querySelector<HTMLElement>('.boot-bar b')!
const word = root.querySelector<HTMLElement>('.boot-word')!
const cells = [...root.querySelectorAll('.boot-cells use')]
const reduced = matchMedia('(prefers-reduced-motion: reduce)').matches

export const ground: Promise<GroundData> = new Promise<GroundData>((ok, no) => {
  const w = new Worker(new URL('./render/ground-worker.ts', import.meta.url), { type: 'module' })
  w.onmessage = (e: MessageEvent<GroundData>) => {
    ok(e.data)
    w.terminate()
  }
  w.onerror = no
}).catch(async () => (await import('./render/ground.ts')).makeGround())

// ---- how far it is --------------------------------------------------------------------------------------------------

/** Scripts, roughly; the photographs tell their size themselves. */
const CODE = 160_000
const size = { code: CODE, crust: 330_000, basalt: 350_000 }
const got = { code: 0, crust: 0, basalt: 0 }
let work = 0
let at = 0
let said = -Infinity
function paint(): void {
  const sum = (o: typeof size) => o.code + o.crust + o.basalt
  at = Math.max(at, 0.04 + 0.5 * Math.min(1, sum(got) / sum(size)) + 0.46 * work)
  bar.style.transform = `scaleX(${at})`
  root.setAttribute('aria-valuenow', String(Math.round(at * 100)))
  const lit = Math.floor(at * cells.length + 0.001)
  for (let i = 0; i < lit; i++) cells[i]!.classList.add('on')
}
/** The stage reports its share of the work (0–1); `text`: what is being done, shown long enough to be read. */
export function progress(p: number, text?: string): void {
  work = Math.max(work, p)
  if (text && performance.now() - said > 420) {
    said = performance.now()
    word.textContent = text
  }
  paint()
}

/** The game's code has arrived and runs. */
export function codeHere(): void {
  got.code = size.code
  paint()
}

async function photo(url: string, k: 'crust' | 'basalt'): Promise<Blob> {
  const r = await fetch(url)
  if (!r.ok || !r.body) throw new Error(`${url}: ${r.status}`)
  size[k] = Number(r.headers.get('content-length')) || size[k]
  const parts: Uint8Array<ArrayBuffer>[] = []
  const reader = r.body.getReader()
  for (let x = await reader.read(); !x.done; x = await reader.read()) {
    parts.push(x.value)
    got[k] += x.value.length
    paint()
  }
  return new Blob(parts, { type: 'image/webp' })
}
/** The photographed rock, still packed. */
export const photos = { crust: photo(crustUrl, 'crust'), basalt: photo(basaltUrl, 'basalt') }
for (const p of Object.values(photos)) p.catch(() => {})

let lastPause = performance.now()
/** Lets the browser draw and answer, but only if it had to wait for a while. A hidden tab draws nothing: it goes on. */
export async function pause(after = 24): Promise<void> {
  if (performance.now() - lastPause < after) return
  await new Promise<void>((ok) => {
    const t = setTimeout(ok, 60)
    requestAnimationFrame(() => setTimeout(() => (clearTimeout(t), ok()), 0))
  })
  lastPause = performance.now()
}

const hexagon = (cx: number, cy: number, r: number): string => Array.from({ length: 7 }, (_, i) => `${(cx + r * Math.sin((i * Math.PI) / 3)).toFixed(1)}px ${(cy - r * Math.cos((i * Math.PI) / 3)).toFixed(1)}px`).join(', ')
/** The board opens: a hexagon grows over the loading screen, and through it one sees the game. */
export function reveal(): void {
  if (root.classList.contains('open')) return
  progress(1)
  root.classList.add('open')
  root.setAttribute('aria-hidden', 'true')
  const w = innerWidth
  const h = innerHeight
  const b = root.querySelector('.boot-board')!.getBoundingClientRect()
  const [cx, cy] = [b.left + b.width / 2, b.top + b.height / 2]
  const r = Math.hypot(Math.max(cx, w - cx), Math.max(cy, h - cy)) * 1.17 + 34
  const o = { duration: reduced ? 200 : 960, easing: 'cubic-bezier(0.55, 0, 0.22, 1)', fill: 'both' as const }
  const frame = `0px 0px, ${w}px 0px, ${w}px ${h}px, 0px ${h}px, 0px 0px`
  const hole = (r: number) => ({ clipPath: `polygon(evenodd, ${frame}, ${hexagon(cx, cy, Math.max(0, r))}, 0px 0px)` })
  // the burning rim is a second sheet below the first, with a slightly smaller hole
  if (!reduced) root.querySelector('.boot-edge')!.animate([hole(-1), hole(r - 34)], o)
  const a = reduced ? root.animate([{ opacity: 1 }, { opacity: 0 }], o) : root.querySelector('.boot-cover')!.animate([hole(0), hole(r)], o)
  void a.finished.catch(() => {}).then(() => root.remove())
}
/** The start failed: say so instead of loading for ever. */
export function fail(text: string): void {
  root.classList.add('failed')
  word.textContent = text
}

paint()
// the loading screen must be on the glass before the heavy work begins; the code travels meanwhile
const painted = new Promise<void>((ok) => {
  setTimeout(ok, 150)
  requestAnimationFrame(() => setTimeout(ok, 0))
})
painted.then(() => import('./main.ts')).catch((e: unknown) => {
  const de = navigator.language.startsWith('de')
  const c = document.createElement('canvas')
  if (!c.getContext('webgl2')) fail(de ? 'Dein Browser zeigt keine 3D-Grafik (WebGL 2). Bitte einen aktuellen Browser nehmen.' : 'Your browser shows no 3D graphics (WebGL 2). Please use a current one.')
  else fail(de ? 'Das Laden ist fehlgeschlagen. Bitte die Seite neu laden.' : 'Loading failed. Please reload the page.')
  throw e
})
