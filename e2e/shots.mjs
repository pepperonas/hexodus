// Pictures of the key moments, for the eye. Usage: npm run build && node e2e/shots.mjs [folder]   (needs a running server: URL in E2E_URL)
import { mkdirSync } from 'node:fs'
import { launch } from './browser.mjs'
const out = process.argv[2] ?? 'shots'
const url = process.env.E2E_URL ?? 'http://localhost:5191/'
mkdirSync(out, { recursive: true })
const b = await launch()
const sizes = { desk: [1440, 900, 1], phone: [390, 844, 2], land: [844, 390, 2] }
await Promise.all(Object.entries(sizes).map(async ([n, [w, h, s]]) => {
  const p = await (await b.newContext({ viewport: { width: w, height: h }, deviceScaleFactor: s, locale: 'de-DE', serviceWorkers: 'block' })).newPage()
  p.on('pageerror', (e) => console.log(n, e.message))
  const shot = (k) => p.screenshot({ path: `${out}/${n}-${k}.png` })
  await p.goto(url)
  await p.waitForFunction(() => window.__hexodus?.stage.frames > 8, null, { timeout: 40_000 })
  await p.evaluate(() => window.__hexodus.stage.setQuality('high'))
  await p.waitForTimeout(1500)
  await shot('home')
  await p.click('text=So geht')
  await p.waitForTimeout(1800)
  await shot('guide')
  await p.click('text=Überspringen')
  await p.click('text=Gegen die KI')
  await p.waitForTimeout(500)
  await shot('ai')
  await p.click('text=Spiel starten')
  await p.waitForTimeout(2500)
  // a capture, frozen in mid-air
  await p.evaluate(() => {
    const { stage, match } = window.__hexodus
    const g = match().game
    const row = [0, 5, 11, 18, 26, 35, 43, 50, 56]
    const bd = g.board.slice().fill(0)
    for (const [r, c] of [[4, 5], [4, 6], [4, 7], [3, 4], [5, 3], [6, 3], [2, 3]]) bd[row[r] + c] = 1
    for (const [r, c] of [[4, 8], [3, 6], [5, 5], [2, 5], [6, 4], [3, 2]]) bd[row[r] + c] = 2
    match().game = { ...g, board: bd, lost: [0, 2, 5], seen: [] }
    stage.setBoard(bd)
    match().opts = []
    match().sel = []
  })
  const at = (c) => p.evaluate((c) => window.__hexodus.stage.screen(c), c)
  for (const c of [31, 32, 33]) {
    const q = await at(c)
    await p.mouse.click(q.x, q.y)
  }
  const foe = await at(34)
  await p.mouse.move(foe.x, foe.y)
  await p.waitForTimeout(700)
  await shot('push')
  await p.mouse.click(foe.x, foe.y)
  await p.waitForFunction(() => window.__hexodus.stage.marbles.some((m) => m.cell === 61 && m.mesh.position.y < -0.3), null, { timeout: 9000, polling: 'raf' }).catch(() => console.log(n, 'no fall seen'))
  await p.evaluate(() => (window.__hexodus.stage.frozen = true))
  await p.evaluate(() => window.__hexodus.stage.draw())
  await shot('fall')
  await p.evaluate(() => (window.__hexodus.stage.frozen = false))
  await p.locator('.end').waitFor({ timeout: 20_000 })
  await p.waitForTimeout(1600)
  await shot('win')
  await p.evaluate(() => window.__hexodus.stage.outcome(2, false))
  await p.waitForTimeout(2600)
  await p.evaluate(() => (document.querySelector('.end').className = 'end lost', document.querySelector('h1').textContent = 'Niederlage'))
  await shot('lose')
}))
await b.close()
