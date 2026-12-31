// Renders dist/og.jpg (1200 × 630, under 300 KB) from the built game: a marble goes over the edge. Messengers crop to the
// centre square (x 285–915), so title and falling marble lie inside it. Runs after every build. Usage: node tools/og.mjs [out.jpg]
import { existsSync, readFileSync, statSync, writeFileSync } from 'node:fs'
import { createServer } from 'node:http'
import { extname, join, normalize } from 'node:path'
import { launch } from '../e2e/browser.mjs'

const DIST = join(process.cwd(), 'dist')
const OUT = process.argv[2] ?? join(DIST, 'og.jpg')
const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.svg': 'image/svg+xml', '.woff2': 'font/woff2', '.webp': 'image/webp' }
const server = createServer((req, res) => {
  const f = join(DIST, normalize(new URL(req.url, 'http://x').pathname.replace(/\/$/, '/index.html')))
  if (!f.startsWith(DIST) || !existsSync(f) || !statSync(f).isFile()) return res.writeHead(404).end()
  res.writeHead(200, { 'content-type': TYPES[extname(f)] ?? 'application/octet-stream' }).end(readFileSync(f))
})
await new Promise((ok) => server.listen(0, '127.0.0.1', ok))
const b = await launch()
try {
  const page = await b.newPage({ viewport: { width: 1200, height: 630 }, serviceWorkers: 'block' })
  await page.goto(`http://127.0.0.1:${server.address().port}/`)
  await page.waitForFunction(() => window.__hexodus?.stage.frames > 3, null, { timeout: 40_000 })
  await page.evaluate(async () => {
    const { stage, attract } = window.__hexodus
    attract.stop()
    document.querySelectorAll('#panel, #hud, #boot, #toast').forEach((e) => (e.style.display = 'none'))
    stage.setQuality('high')
    stage.frozen = true
    // rows A–I from the near side; the pearl at E1 stands on the rim, three onyx marbles behind it
    const b = new Uint8Array(62)
    const row = [0, 5, 11, 18, 26, 35, 43, 50, 56]
    const put = (r, c, v) => (b[row[r] + c] = v)
    for (const [r, c] of [[4, 5], [4, 6], [4, 7], [3, 5], [5, 3], [2, 4], [6, 4], [3, 2], [5, 6], [2, 2], [1, 3]]) put(r, c, 1)
    for (const [r, c] of [[4, 8], [3, 6], [5, 5], [2, 5], [6, 3], [3, 3], [5, 1], [1, 1], [6, 1], [7, 2], [4, 1], [2, 0]]) put(r, c, 2)
    stage.setBoard(b)
    const rig = stage.rig
    rig.menu = false
    rig.inset = { top: 165, bottom: 40, left: 0, right: 0 }
    rig.yaw = rig.tYaw = 1.02
    rig.pitch = rig.tPitch = 0.5
    rig.zoom = rig.tZoom = 0.86
    for (let i = 0; i < 200; i++) stage.step(1 / 60)
    const s = (r, c) => row[r] + c
    void stage.move({ own: [5, 6, 7].map((c) => ({ from: s(4, c), to: s(4, c + 1) })), pushed: [{ from: s(4, 8), to: 61 }], dir: 0, inline: true, captured: true })
    rig.focus(null)
    for (let i = 0; i < 150; i++) {
      stage.step(1 / 60)
      const m = stage.marbles.find((x) => x.cell === 61)
      if (m && m.mesh.position.y < -0.05) {
        stage.abyss.burst(m.mesh.position.clone(), 60, 5.5, 0.9)
        for (let k = 0; k < 14; k++) stage.step(1 / 60)
        break
      }
    }
    const css = new CSSStyleSheet()
    css.replaceSync(`.og { position: fixed; left: 0; right: 0; top: 34px; text-align: center; z-index: 9 }
      .og .mark { font-size: 124px } .og p + p { margin: 12px 0 0; font: 500 27px/1.2 Figtree; color: #f0e2d6; text-shadow: 0 2px 14px #000 }
      .og::before { content: ''; position: fixed; inset: 0; z-index: -1; background: linear-gradient(180deg, rgba(8,5,5,.72), rgba(8,5,5,.25) 32%, transparent 48%) }`)
    document.adoptedStyleSheets = [css]
    const o = document.createElement('div')
    o.className = 'og'
    o.innerHTML = '<p class="mark">Hex<i>odus</i></p><p>Schieb sechs Kugeln in den Abgrund.</p>'
    document.body.append(o)
    await document.fonts.ready
    stage.draw()
  })
  // the canvas keeps its picture only until the next frame: draw and grab in one go
  await page.evaluate(() => { const { stage } = window.__hexodus; const l = () => { stage.draw(); requestAnimationFrame(l) }; l() })
  await page.waitForTimeout(300)
  for (let q = 90; q >= 50; q -= 6) {
    const jpg = await page.screenshot({ type: 'jpeg', quality: q })
    if (jpg.length > 290 * 1024) continue
    writeFileSync(OUT, jpg)
    console.log(`og.jpg: ${jpg.length} bytes, quality ${q}`)
    break
  }
} finally {
  await b.close()
  server.close()
}
