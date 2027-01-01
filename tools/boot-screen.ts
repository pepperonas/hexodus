import type { Plugin } from 'vite'

// the name in Oxanium Bold, 100 units to the em, as outlines: it must not wait for the font
const HEX_ = 'M8.2 75V6H22.6V33H48.2V6H62.6V75H48.2V46H22.6V75ZM80.5 75V6H127.7V19H94.9V33H124.7V46H94.9V62H127.7V75ZM137 72.1 158.6 39.5 138.3 8.9 139.7 6H152.3L166.5 28L180.7 6H193.3L194.7 8.9L174.4 39.5L196 72.1L194.6 75H182L166.5 51.1L151 75H138.4Z'
const ODUS = 'M207.5 58.2V22.8Q207.5 6 224.3 6H247.1Q263.9 6 263.9 22.8V58.2Q263.9 75 247.1 75H224.3Q207.5 75 207.5 58.2ZM221.9 59Q221.9 62 224.9 62H246.5Q249.5 62 249.5 59V22Q249.5 19 246.5 19H224.9Q221.9 19 221.9 22ZM280.8 75V6H307Q335.2 6 335.2 34.2V46.8Q335.2 75 307 75ZM295.2 62H307.8Q320.8 62 320.8 49V32Q320.8 19 307.8 19H295.2ZM350.5 58.2V6H364.9V59Q364.9 62 367.9 62H387.5Q390.5 62 390.5 59V6H404.9V58.2Q404.9 75 388.1 75H367.3Q350.5 75 350.5 58.2ZM419.2 69.8V62H450.2Q453.2 62 453.2 59V51.8Q453.2 48.9 450.7 48.5L431.2 44.5Q419.2 42.1 419.2 28.4V22.8Q419.2 6 436 6H458.9L465.6 11.2V19H436.6Q433.6 19 433.6 22V28.5Q433.6 31.3 436.1 31.8L455.6 35.7Q467.6 38.1 467.6 51.8V58.2Q467.6 75 450.8 75H425.9Z'
const WORD = 472.8

/** Draws the loading screen into the page, so that it stands there before a single line of the game has arrived. */
export function bootScreen(): string {
  const f = (n: number) => String(Math.round(n * 10) / 10)
  const hex = (r: number, x = 0, y = 0) => `M${Array.from({ length: 6 }, (_, i) => `${f(x + r * Math.sin((i * Math.PI) / 3))} ${f(y - r * Math.cos((i * Math.PI) / 3))}`).join('L')}Z`
  const cells: { x: number; y: number; ring: number; a: number }[] = []
  for (let r = -4; r <= 4; r++) for (let q = -4; q <= 4; q++) {
    if (Math.abs(q + r) > 4) continue
    const x = (q + r / 2) * 20
    const y = r * 17.32
    cells.push({ x, y, ring: Math.max(Math.abs(q), Math.abs(r), Math.abs(q + r)), a: Math.atan2(y, x) })
  }
  // the fire spreads from the middle, ring by ring
  cells.sort((a, b) => a.ring - b.ring || a.a - b.a)
  // the plate's corners point sideways, its cells' upwards
  const rim = `M${Array.from({ length: 6 }, (_, i) => `${f(104 * Math.cos((i * Math.PI) / 3))} ${f(104 * Math.sin((i * Math.PI) / 3))}`).join('L')}Z`
  return `<div id="boot" role="progressbar" aria-label="Hexodus" aria-valuemin="0" aria-valuemax="100" aria-valuenow="0">
      <div class="boot-edge"></div>
      <div class="boot-cover">
        <div class="boot-glow"></div>
        <div class="boot-beam"></div>
        <div class="boot-sparks">${'<i></i>'.repeat(20)}</div>
        <div class="boot-mid">
          <div class="boot-board"><div class="boot-halo"></div><svg viewBox="-122 -108 244 216" aria-hidden="true"><defs><radialGradient id="boot-melt"><stop offset="0" stop-color="#fff0c8"/><stop offset=".38" stop-color="#ff993f"/><stop offset=".78" stop-color="#e24b10"/><stop offset="1" stop-color="#7c1c05"/></radialGradient><path id="boot-cell" d="${hex(10.2)}"/></defs><path class="boot-pulse" d="${rim}"/><path class="boot-pulse boot-pulse-2" d="${rim}"/><path class="boot-rim" pathLength="1" d="${rim}"/><g class="boot-cells">${cells.map((c) => `<use href="#boot-cell" x="${f(c.x)}" y="${f(c.y)}"/>`).join('')}</g><path class="boot-seams" pathLength="1" d="${cells.map((c) => hex(11.55, c.x, c.y)).join('')}"/></svg></div>
          <div class="boot-name-wrap"><svg class="boot-name" viewBox="0 0 ${WORD} 80" aria-hidden="true"><defs><linearGradient id="boot-odus" x1="-60%" y1="0%" x2="160%" y2="20%"><stop offset="0%" stop-color="#e55212"/><stop offset="38%" stop-color="#ff8a36"/><stop offset="47%" stop-color="#fff4d6"/><stop offset="53%" stop-color="#ffb86c"/><stop offset="66%" stop-color="#f05e18"/><stop offset="100%" stop-color="#c93b08"/><animateTransform attributeName="gradientTransform" type="translate" values="-0.9 0;0.9 0;0.9 0" keyTimes="0;0.58;1" dur="3.6s" repeatCount="indefinite"/></linearGradient></defs><path d="${HEX_}"/><path d="${ODUS}"/></svg></div>
          <div class="boot-bar"><b></b></div>
          <p class="boot-word"></p>
        </div>
      </div>
    </div>`
}

/** Fills in the loading screen, and lets the browser fetch at once what it would only find out about later. */
export function bootPage(): Plugin {
  return {
    name: 'boot-page',
    transformIndexHtml: {
      order: 'post',
      handler(html, ctx) {
        const out = html.replace('<!-- boot -->', bootScreen())
        if (!ctx.bundle) return out
        const tags: { tag: string; attrs: Record<string, string | boolean>; injectTo: 'head' }[] = []
        const names = Object.keys(ctx.bundle)
        const link = (attrs: Record<string, string | boolean>) => tags.push({ tag: 'link', attrs, injectTo: 'head' })
        for (const n of names) if (/\.js$/.test(n) && !/worker/.test(n) && !out.includes(n)) link({ rel: 'modulepreload', crossorigin: true, href: `./${n}` })
        for (const n of names) if (/\/oxanium[^/]+\.woff2$/.test(n)) link({ rel: 'preload', as: 'font', type: 'font/woff2', crossorigin: true, href: `./${n}` })
        for (const n of names) if (/\/figtree[^/]+\.woff2$/.test(n)) link({ rel: 'preload', as: 'font', type: 'font/woff2', crossorigin: true, href: `./${n}` })
        for (const n of names) if (/\/(basalt|crust)-[^/]+\.webp$/.test(n)) link({ rel: 'preload', as: 'fetch', fetchpriority: 'low', crossorigin: true, href: `./${n}` })
        const missing = ['main-', 'three-', 'oxanium', 'figtree', 'basalt', 'crust'].filter((k) => !tags.some((t) => String(t.attrs.href).includes(k)))
        if (missing.length) throw new Error(`boot-page: nothing to preload for ${missing.join(', ')}`)
        return { html: out, tags }
      },
    },
  }
}
