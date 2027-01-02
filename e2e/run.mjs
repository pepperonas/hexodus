// Browser tests against the built game and server. Usage: npm run build && npm run build:server && npm run e2e [-- <name>]
import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { launch } from './browser.mjs'

const PORT = 4300 + Math.floor(Math.random() * 300)
const URL_ = process.env.E2E_URL ?? `http://127.0.0.1:${PORT}/`
const only = process.argv[2]
const srv = process.env.E2E_URL ? null : spawn(process.execPath, ['dist-server/index.js'], { env: { ...process.env, PORT: String(PORT), CLAIM_MS: '1500' }, stdio: 'inherit' })
await new Promise((ok) => setTimeout(ok, 700))
const browser = await launch()
const errors = []

async function open(o = {}, path = '') {
  const ctx = await browser.newContext({ viewport: { width: 1000, height: 700 }, locale: 'de-DE', serviceWorkers: 'block', ...o })
  const page = await ctx.newPage()
  // the lot: `o.lot` 0 gives this page (or the first player) black, 255 white
  await page.addInitScript((v) => (crypto.getRandomValues = (a) => a.fill(v)), o.lot ?? 0)
  page.on('console', (m) => ['error', 'warning'].includes(m.type()) && !m.text().includes('blocked by Playwright') && errors.push(m.text().slice(0, 300)))
  page.on('pageerror', (e) => errors.push(e.message))
  page.wire = []
  page.on('websocket', (ws) => {
    ws.on('framesent', (f) => page.wire.push(['>', f.payload]))
    ws.on('framereceived', (f) => page.wire.push(['<', f.payload]))
  })
  await page.goto(URL_ + path)
  await page.waitForFunction(() => window.__hexodus?.stage.frames > 3, null, { timeout: 40_000 })
  await page.evaluate(() => window.__hexodus.stage.setQuality('low'))
  return page
}
const state = (p) => p.evaluate(() => {
  const m = window.__hexodus.match()
  return m && { n: m.game.moves.length, turn: m.game.turn, me: m.me, ready: m.ready, auto: m.auto, end: m.end, lost: [...m.game.lost], moves: [...m.game.moves] }
})
const until = (p, f, ms = 20_000) => p.waitForFunction(f, null, { timeout: ms })
const ready = (p) => until(p, () => window.__hexodus.match()?.ready && !window.__hexodus.stage.busy)
/** Plays some legal move with real presses on the board. */
async function act(p, touch = false) {
  await ready(p)
  const before = (await state(p)).n
  for (let tries = 0; tries < 12; tries++) {
    const from = await p.evaluate((skip) => {
      const { stage, match } = window.__hexodus
      const m = match()
      const own = [...m.game.board.keys()].filter((c) => m.game.board[c] === m.me)
      return stage.screen(own[(skip * 5 + m.game.moves.length) % own.length])
    }, tries)
    const press = (q) => (touch ? p.touchscreen.tap(q.x, q.y) : p.mouse.click(q.x, q.y))
    await press(from)
    const to = await p.evaluate(() => {
      const { stage, match } = window.__hexodus
      const o = match().opts[0]
      return o ? stage.screen(o.cells[0]) : null
    })
    if (!to) continue
    await press(to)
    if ((await state(p)).n > before) return
  }
  assert.fail('no move could be made by pressing the board')
}
const hold = async (p, ms) => {
  const b = await p.locator('#me').boundingBox()
  await p.mouse.move(b.x + b.width / 2, b.y + b.height / 2)
  await p.mouse.down()
  await p.waitForTimeout(ms)
  await p.mouse.up()
}
/** Quick taps on the own name plate. */
const taps = async (p, n = 3) => {
  const b = await p.locator('#me').boundingBox()
  // every touch carries its own time, 120 ms apart: a busy computer must not turn quick taps into slow ones
  const cdp = await p.context().newCDPSession(p)
  const t0 = Date.now() / 1000 - n * 0.12
  for (let i = 0; i < n; i++) for (const [type, dt] of [['mousePressed', 0], ['mouseReleased', 0.05]]) {
    await cdp.send('Input.dispatchMouseEvent', { type, x: b.x + b.width / 2, y: b.y + b.height / 2, button: 'left', buttons: 1, clickCount: 1, timestamp: t0 + i * 0.12 + dt })
  }
  await cdp.detach()
}
const films = async (from, to) => {
  const p = await open()
  await p.click('text=Anleitung')
  // the pauses run four times as fast, the marbles at their usual pace
  await p.evaluate(() => {
    const real = window.setTimeout
    window.setTimeout = (f, ms, ...r) => real(f, ms / 4, ...r)
  })
  for (let i = from; i <= to; i++) {
    const had = await p.evaluate(() => window.__hexodus.tour().loops)
    await p.click(`.rail li:nth-child(${i}) button`)
    await p.waitForFunction((n) => window.__hexodus.tour().loops > n, had, { timeout: 40_000 })
  }
  return p
}
async function pair() {
  const a = await open()
  await a.click('text=Online mit Freund')
  await a.fill('#nick', 'Martin')
  await a.click('text=Einladung erstellen')
  const code = (await a.locator('.bigcode').textContent()).trim()
  assert.match(code, /^[A-Z2-9]{6}$/)
  const b = await open({}, `?room=${code}`)
  await b.fill('#nick', 'Kumpel')
  await b.click('.btn.hot')
  await Promise.all([until(a, () => window.__hexodus.match()), until(b, () => window.__hexodus.match())])
  const black = (await state(a)).me === 1 ? a : b
  return { a, b, black, white: black === a ? b : a, code }
}

const tests = {
  async ai() {
    const p = await open()
    await p.click('text=Gegen die KI')
    await p.click('.heat button:nth-child(3)')
    await p.click('text=Spiel starten')
    for (let i = 0; i < 3; i++) await act(p)
    await ready(p)
    assert.equal((await state(p)).n, 6)
    await p.click('[title="Zug zurück"]')
    assert.equal((await state(p)).n, 4)
    await act(p)
  },
  // the lot gives the computer the first move
  async lot() {
    const p = await open({ lot: 255 })
    await p.click('text=Gegen die KI')
    await p.click('text=Spiel starten')
    await p.locator('#draw >> text=beginnt').waitFor()
    assert.equal((await state(p)).me, 2)
    await until(p, () => document.querySelector('#draw').hidden)
    await ready(p)
    assert.equal((await state(p)).n, 1)
    await act(p)
  },
  async touch() {
    const p = await open({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true })
    await p.tap('text=Gegen die KI')
    await p.tap('text=Spiel starten')
    await act(p, true)
    await act(p, true)
    const wide = await p.evaluate(() => document.documentElement.scrollWidth - innerWidth)
    assert.ok(wide <= 0)
  },
  async keyboard() {
    const p = await open()
    await p.click('text=Gegen die KI')
    await p.click('text=Spiel starten')
    await ready(p)
    for (let i = 0; i < 40 && (await state(p)).n === 0; i++) {
      await p.keyboard.press(i % 7 === 6 ? 'ArrowDown' : 'ArrowRight')
      await p.keyboard.press('Enter')
      for (const k of 'qedzca') await p.keyboard.press(k)
      await p.keyboard.press('Escape')
    }
    assert.ok((await state(p)).n > 0)
  },
  async guide() {
    const p = await open()
    await p.click('text=Anleitung')
    await p.click('.rail li:last-child button')
    await p.click('text=Selbst ausprobieren')
    for (let step = 1; step <= 4; step++) {
      await p.locator('#coach', { hasText: `Schritt ${step} / 4` }).waitFor({ timeout: 15_000 })
      await ready(p)
      // the lesson's own solution, played through the same door as a press
      await p.evaluate((want) => {
        const m = window.__hexodus.match()
        const own = [...m.game.board.keys()].filter((c) => m.game.board[c] === m.me)
        for (const a of own) for (const b of own) {
          m.drag = { from: a, x: 0, z: 0, mode: 'line', moved: true }
          m.move({ cell: b, x: 0, z: 0 })
          m.drag = null
          const o = m.opts.find((o) => (want === 1 ? o.effect.inline : want === 2 ? !o.effect.inline : want === 3 ? o.effect.pushed.length : o.effect.captured))
          if (o) return m.commit(o)
        }
      }, step)
    }
    await p.locator('text=Erste Partie spielen').click({ timeout: 15_000 })
    await until(p, () => window.__hexodus.match()?.mode.kind === 'ai')
  },
  async online() {
    const { a, b, black, white, code } = await pair()
    await act(black)
    await act(white)
    await act(black)
    await until(white, () => window.__hexodus.match().game.moves.length === 3)
    const [x, y] = [await state(a), await state(b)]
    assert.deepEqual(x.moves, y.moves)
    // a third one is turned away
    const c = await open({}, `?room=${code}`)
    await c.click('.btn.hot')
    await c.locator('text=Hier spielen schon zwei').waitFor()
    // reload: the same seat, the same position
    await white.reload()
    await until(white, () => window.__hexodus?.match()?.game.moves.length === 3)
    await act(white)
    await until(black, () => window.__hexodus.match().game.moves.length === 4)
    // leaving counts as giving up
    await white.click('[title="Menü"]')
    await white.click('#toast >> text=Ja')
    await black.locator('h1', { hasText: 'Sieg' }).waitFor()
  },
  async away() {
    const { black, white } = await pair()
    await white.context().close()
    await black.click('#toast >> text=Sieg beanspruchen', { timeout: 12_000 })
    await black.locator('h1', { hasText: 'Sieg' }).waitFor()
  },
  async undoOnline() {
    const { black, white } = await pair()
    const n = (p, k) => p.waitForFunction((k) => window.__hexodus.match().game.moves.length === k && window.__hexodus.match().showing === 0, k, { timeout: 20_000 })
    const ask = '[title="Um Zug zurück bitten"]'
    assert.ok(await black.locator(ask).isDisabled(), 'nothing to take back yet')
    await act(black)
    // refused: the move stands and the button rests
    await black.click(ask)
    await white.click('#toast >> text=Ablehnen')
    await black.locator('text=nicht zurückgeben').waitFor()
    assert.ok(await black.locator(ask).isDisabled())
    // allowed after the answer: both moves go back, on both sides
    await act(white)
    await n(black, 2)
    await black.click(ask)
    await white.locator('text=geht mit zurück').waitFor()
    await white.click('#toast >> text=Erlauben')
    await Promise.all([n(black, 0), n(white, 0)])
    await act(black)
    await n(white, 1)
    // playing on settles the question
    await black.click(ask)
    await white.locator('#toast >> text=Erlauben').waitFor()
    await act(white)
    await black.locator('text=der Zug bleibt').waitFor()
    assert.ok(await white.locator('#toast').isHidden())
    // the autopilot leaves the player time to answer
    await n(black, 2)
    await hold(black, 3200)
    await white.click(ask)
    await black.locator('#toast >> text=Erlauben').waitFor()
    await black.waitForTimeout(9000)
    assert.equal((await state(white)).n, 2)
    await black.click('#toast >> text=Erlauben')
    await Promise.all([n(black, 1), n(white, 1)])
    await act(white)
    await n(white, 3)
  },
  async rematch() {
    const { a, b } = await pair()
    // both see the end when one resigns by the protocol; the page itself offers it only by leaving
    await a.evaluate(() => window.__hexodus.net('resign'))
    await b.locator('h1', { hasText: 'Sieg' }).waitFor()
    await a.click('text=Revanche')
    await b.locator('text=will Revanche').waitFor()
    await b.click('.btn.hot')
    for (const p of [a, b]) await until(p, () => window.__hexodus.match() && !window.__hexodus.match().end)
    assert.notEqual((await state(a)).me, (await state(b)).me)
  },
  async cheat() {
    const { a, b } = await pair()
    await hold(a, 1500)
    assert.equal((await state(a)).auto, false, 'a short press does nothing')
    await hold(a, 3200)
    assert.equal((await state(a)).auto, true)
    assert.equal(await b.evaluate(() => window.__hexodus.match().auto), false)
    const t0 = Date.now()
    // the friend plays by hand, the autopilot answers
    for (let i = 0; i < 3; i++) await act(b)
    const mine = (await state(a)).me
    await until(a, () => window.__hexodus.match().game.moves.length >= 6 && window.__hexodus.match().game.turn !== window.__hexodus.match().me, 30_000)
    assert.ok(Date.now() - t0 > 4000, 'it takes its time like a person')
    // what the friend's page received: nothing but ordinary moves
    const seen = b.wire.filter(([d]) => d === '<').map(([, s]) => JSON.parse(s))
    for (const m of seen.filter((m) => m.t === 'move')) assert.deepEqual(Object.keys(m).sort(), ['end', 'm', 'n', 't'])
    assert.ok(seen.every((m) => ['room', 'state', 'move', 'pong'].includes(m.t)), JSON.stringify(seen.map((m) => m.t)))
    const sent = a.wire.filter(([d]) => d === '>').map(([, s]) => JSON.parse(s))
    assert.ok(sent.filter((m) => m.t === 'move').every((m) => Object.keys(m).sort().join() === 'm,n,t'))
    // hold again: the player is in charge
    await hold(a, 3200)
    assert.equal((await state(a)).auto, false)
    await act(b)
    await a.waitForTimeout(1500)
    const s = await state(a)
    assert.equal(s.turn, mine)
    await act(a)
  },
}

Object.assign(tests, {
  // undo while the marbles still drop in: the queued move must not play on the board put back
  async undoEarly() {
    const p = await open()
    await p.click('text=Gegen die KI')
    await p.click('text=Spiel starten')
    await act(p)
    await p.evaluate(() => window.__hexodus.match().undo())
    await p.waitForTimeout(2500)
    const s = await state(p)
    assert.equal(s.n, 0)
    assert.equal(s.ready, true)
    await act(p)
    await ready(p)
  },
  // a falling marble takes the camera along; a tap brings the player back to the board, and the marble still goes down
  async fall() {
    const p = await open()
    await p.click('text=Gegen die KI')
    await p.click('text=Spiel starten')
    await p.evaluate(() => {
      const { stage } = window.__hexodus
      const b = new Uint8Array(62)
      b[33] = b[32] = 1
      b[34] = 2
      stage.setBoard(b)
      window.fell = null
      void stage.move({ own: [{ from: 32, to: 33 }, { from: 33, to: 34 }], pushed: [{ from: 34, to: 61 }], dir: 0, inline: true, captured: true }).then(() => (window.fell = stage.marbles.find((m) => m.cell === 61)?.mesh.position.y ?? -99))
    })
    await p.waitForFunction(() => window.__hexodus.stage.rig.shot.on && window.__hexodus.stage.slowmo < 0.5)
    await p.mouse.click(500, 350)
    await p.waitForFunction(() => window.fell !== null && !window.__hexodus.stage.rig.shot.on)
    assert.ok((await p.evaluate(() => window.fell)) > -14, 'the board is back before the marble is down')
    await p.waitForFunction(() => window.__hexodus.stage.marbles.length === 2, null, { timeout: 15_000 })
    assert.equal(await p.evaluate(() => Math.round(window.__hexodus.stage.camera.fov)), 32)
    assert.equal((await state(p)).n, 0, 'the tap was not a move')
  },
  // A single impulse must decay even if every other display frame takes twice as long.
  async lavaStability() {
    const p = await open({ viewport: { width: 640, height: 400 } })
    const peaks = await p.evaluate(() => {
      const { stage } = window.__hexodus
      stage.frozen = true
      const { sim } = stage.abyss
      const heights = []
      for (const quality of ['cinematic', 'high']) {
        stage.setQuality(quality)
        sim.hit(6, 0, -12, 0.5, 1.05)
        for (let i = 0; i < 180; i++) sim.update(stage.renderer, i % 2 ? 1 / 60 : 1 / 30, 1)
        const target = sim.program.target
        const data = new Uint16Array(target.width * target.height * 4)
        stage.renderer.readRenderTargetPixels(target, 0, 0, target.width, target.height, data)
        // G stores wave height in binary16. Absolute magnitudes sort by unsigned bits.
        let max = 0
        for (let j = 1; j < data.length; j += 4) max = Math.max(max, data[j] & 0x7fff)
        heights.push(max)
      }
      return heights
    })
    for (const peak of peaks) assert.ok(peak > 0 && peak < 0x3c00, 'wave failed to decay below one unit')
  },
  // nothing may flash: from picture to picture the brightness of the whole screen changes only a little
  async flicker() {
    const p = await open({ viewport: { width: 640, height: 400 } })
    await p.evaluate(() => (window.__hexodus.stage.frozen = true))
    await p.click('text=Gegen die KI')
    await p.click('text=Spiel starten')
    await p.evaluate(() => window.__hexodus.stage.setQuality('high'))
    // the second one leaves on the far side: there the camera once flew through the plate
    for (const [cells, dir] of [[[32, 33, 34], 0], [[14, 8, 3], 1]]) {
      const worst = await p.evaluate(([cells, dir]) => {
        const { stage } = window.__hexodus
        const b = new Uint8Array(62)
        const [a, m, z] = cells
        b[a] = b[m] = 1
        b[z] = 2
        stage.setBoard(b)
        for (let i = 0; i < 90; i++) stage.step(1 / 60)
        void stage.move({ own: [{ from: a, to: m }, { from: m, to: z }], pushed: [{ from: z, to: 61 }], dir, inline: true, captured: true })
        const c = new OffscreenCanvas(64, 40)
        const x = c.getContext('2d', { willReadFrequently: true })
        let before = null
        let worst = [0, 0]
        for (let i = 0; i < 620; i++) {
          stage.step(1 / 60)
          stage.draw()
          x.drawImage(stage.renderer.domElement, 0, 0, 64, 40)
          const d = x.getImageData(0, 0, 64, 40).data
          let s = 0
          for (let k = 0; k < d.length; k += 4) s += 0.3 * d[k] + 0.59 * d[k + 1] + 0.11 * d[k + 2]
          s /= 2560
          if (before !== null && Math.abs(s - before) > worst[0]) worst = [Math.abs(s - before), i / 60]
          before = s
        }
        return worst
      }, [cells, dir])
      assert.ok(worst[0] < 9, `brightness jumps by ${worst[0].toFixed(1)} of 255 after ${worst[1].toFixed(2)} s`)
    }
  },
  // the line drops while the autopilot is about to move: it must go on after the reconnect
  async cheatOffline() {
    const { black, white } = await pair()
    await hold(black, 3200)
    await black.evaluate(() => {
      const c = window.__hexodus.conn()
      const s = c.send
      c.send = () => false
      setTimeout(() => ((c.send = s), c.resume()), 9000)
    })
    await black.waitForTimeout(8500)
    assert.equal((await state(white)).n, 0)
    await until(white, () => window.__hexodus.match().game.moves.length === 1, 15_000)
    assert.equal((await state(black)).auto, true)
  },
  // three quick taps show the best move and nothing else; the friend's page learns nothing
  async hint() {
    const { a, b, black, white } = await pair()
    const hint = (p) => p.evaluate(() => window.__hexodus.match().hint && { own: window.__hexodus.match().hint.effect.own.length, now: window.__hexodus.match().hint.game === window.__hexodus.match().game })
    await ready(black)
    await taps(black, 2)
    await black.waitForTimeout(1500)
    assert.equal(await black.evaluate(() => window.__hexodus.match().hinting), false, 'two are not enough')
    await taps(black)
    await until(black, () => window.__hexodus.match().hint)
    assert.ok((await hint(black)).own >= 1)
    await black.waitForTimeout(2500)
    assert.equal((await state(black)).n, 0, 'it only shows, it does not play')
    await act(black)
    await act(white)
    await until(black, () => window.__hexodus.match().hint?.game === window.__hexodus.match().game && window.__hexodus.match().ready)
    await taps(black)
    assert.equal(await hint(black), null)
    for (const p of [a, b]) {
      const all = p.wire.map(([, s]) => JSON.parse(s))
      for (const m of all.filter((m) => m.t === 'move')) assert.ok(Object.keys(m).every((k) => ['end', 'm', 'n', 't'].includes(k)))
      assert.ok(!JSON.stringify(all).includes('hint'))
    }
  },
  async films1() {
    await films(1, 4)
  },
  async films2() {
    const p = await films(5, 8)
    await p.keyboard.press('Escape')
    await p.locator('text=Gegen die KI').waitFor()
  },
  // the loading screen goes away by itself, and says so when the game cannot start
  async start() {
    const p = await open()
    await p.locator('#boot').waitFor({ state: 'detached' })
    const bare = async (prepare) => {
      const ctx = await browser.newContext({ locale: 'de-DE', serviceWorkers: 'block' })
      const q = await ctx.newPage()
      await prepare(q)
      await q.goto(URL_)
      return q
    }
    const [noGl, noPhotos, noCode] = await Promise.all([
      bare((q) => q.addInitScript(() => (HTMLCanvasElement.prototype.getContext = () => null))),
      bare((q) => q.route('**/*.webp', (r) => r.abort())),
      bare((q) => q.route('**/assets/main-*.js', (r) => r.abort())),
    ])
    await noGl.locator('.boot-word', { hasText: 'WebGL' }).waitFor()
    await noPhotos.click('text=Gegen die KI', { timeout: 30_000 })
    await noCode.locator('.boot-word', { hasText: 'fehlgeschlagen' }).waitFor()
  },
  // an unfinished game waits in the menu, also after closing the page
  async resume() {
    const p = await open()
    await p.click('text=Gegen die KI')
    await p.click('text=Spiel starten')
    await act(p)
    await ready(p)
    const { moves } = await state(p)
    await p.click('[title="Menü"]')
    await p.locator('text=Weiterspielen').waitFor()
    await p.reload()
    await p.click('text=Weiterspielen', { timeout: 40_000 })
    await ready(p)
    assert.deepEqual((await state(p)).moves, moves)
    await act(p)
  },
  async local() {
    const p = await open()
    await p.click('text=Zu zweit hier')
    await p.fill('#duo0', 'Ada')
    await p.fill('#duo1', 'Bo')
    await p.click('text=Dreht sich mit')
    await p.click('text=Spiel starten')
    const plate = (id) => p.locator(`${id} b`).textContent()
    const yaw = () => p.evaluate(() => Math.abs(Math.cos(window.__hexodus.stage.rig.home) - 1) > 1)
    await ready(p)
    assert.equal(await plate('#me'), 'Ada')
    // both sides are moved with presses on the board, and it turns to the one to move
    for (let i = 0; i < 3; i++) {
      assert.equal((await state(p)).turn, 1 + (i % 2))
      assert.equal(await yaw(), i % 2 === 1)
      assert.equal(await plate('#me'), i % 2 ? 'Bo' : 'Ada')
      await act(p)
      await ready(p)
      await p.waitForTimeout(1200)
    }
    // the hidden helpers stay away
    await hold(p, 3200)
    assert.equal((await state(p)).auto, false)
    // one move back, the other player's turn again
    await p.click('[title="Zug zurück"]')
    await ready(p)
    let s = await state(p)
    assert.deepEqual([s.n, s.turn], [2, 1])
    // it waits in the menu, also after a reload
    await p.click('[title="Menü"]')
    await p.reload()
    await p.click('text=Weiterspielen', { timeout: 40_000 })
    await ready(p)
    assert.deepEqual((await state(p)).moves, s.moves)
    assert.equal(await plate('#me'), 'Ada')
    // the end names the winner, for the next game lots are drawn again
    await p.evaluate(() => window.__hexodus.match().finish({ winner: 2, reason: 'goal' }))
    await p.locator('text=Das Brett gehört Bo.').waitFor()
    await p.evaluate(() => (crypto.getRandomValues = (a) => a.fill(255)))
    await p.click('text=Noch eine Partie')
    await p.locator('#draw >> text=Bo beginnt').waitFor()
    await ready(p)
    assert.equal(await plate('#me'), 'Bo')
    s = await state(p)
    assert.deepEqual([s.n, s.turn], [0, 1])
  },
  async twoTabs() {
    const { a, b } = await pair()
    const key = await a.evaluate(() => sessionStorage.getItem('hexodus-room'))
    const c = await a.context().newPage()
    await c.addInitScript((k) => sessionStorage.setItem('hexodus-room', k), key)
    await c.goto(URL_)
    await until(c, () => window.__hexodus?.match())
    await a.locator('text=in einem anderen Tab').waitFor()
    await c.waitForTimeout(1500)
    assert.ok(await c.evaluate(() => window.__hexodus.conn().status === 'open'))
    assert.equal(await b.evaluate(() => window.__hexodus.match().end), null)
  },
  // 3 s long-press on Anleitung opens the secret 3D tactics codex; X+C toggles the best-move hint on desktop
  async tacticsAndXc() {
    const p = await open()
    const btn = p.locator('button.choice', { hasText: 'Anleitung' })
    const b = await btn.boundingBox()
    // 3 s hold opens the tactics codex instead of the normal tutorial
    await p.mouse.move(b.x + b.width / 2, b.y + b.height / 2)
    await p.mouse.down()
    await p.waitForTimeout(3200)
    await p.mouse.up()
    await p.locator('.card.tactics').waitFor()
    await p.evaluate(() => {
      const real = window.setTimeout
      window.setTimeout = (f, ms, ...r) => real(f, ms / 6, ...r)
    })
    const railTop0 = (await p.locator('.tx-rail').boundingBox()).y
    for (let i = 1; i <= 7; i++) {
      const had = await p.evaluate(() => window.__hexodus.tour().loops)
      await p.click(`.tx-rail li:nth-child(${i}) button`)
      const topNow = (await p.locator('.tx-rail').boundingBox()).y
      assert.ok(Math.abs(topNow - railTop0) < 0.5, `tactics rail jumped on chapter ${i}: ${railTop0} -> ${topNow}`)
      await p.waitForFunction((n) => window.__hexodus.tour().loops > n, had, { timeout: 30_000 })
    }
    await p.keyboard.press('Escape')
    await p.locator('text=Gegen die KI').waitFor()
    // short click still opens the normal instructions, and its rail stays rock-solid across all 8 chapters
    await btn.click()
    await p.locator('.card:not(.tactics)').waitFor()
    const tourTop0 = (await p.locator('.rail').boundingBox()).y
    for (let i = 1; i <= 8; i++) {
      await p.click(`.rail li:nth-child(${i}) button`)
      const topNow = (await p.locator('.rail').boundingBox()).y
      assert.ok(Math.abs(topNow - tourTop0) < 0.5, `tour rail jumped on chapter ${i}: ${tourTop0} -> ${topNow}`)
    }
    await p.keyboard.press('Escape')
    // start AI game and test X+C desktop shortcut
    await p.click('text=Gegen die KI')
    await p.click('text=Spiel starten')
    await ready(p)
    await p.keyboard.down('KeyX')
    await p.keyboard.press('KeyC')
    await p.keyboard.up('KeyX')
    await until(p, () => window.__hexodus.match().hinting && window.__hexodus.match().hint)
    assert.equal((await state(p)).n, 0, 'X+C only shows the best move, never plays a move')
    await p.keyboard.down('KeyX')
    await p.keyboard.press('KeyC')
    await p.keyboard.up('KeyX')
    assert.equal(await p.evaluate(() => window.__hexodus.match().hinting), false)
    assert.equal(await p.evaluate(() => window.__hexodus.match().hint), null)
  },

  async timedPlay() {
    const p = await open()
    await p.click('text=Zu zweit hier')
    await p.click('button:has-text("5+3")')
    await p.click('text=Spiel starten')
    await ready(p)
    // Both HUD clocks are visible and start at 5:00 (not ticking before move 1)
    assert.equal(await p.locator('#me .clk-val').textContent(), '5:00')
    assert.equal(await p.locator('#foe .clk-val').textContent(), '5:00')
    // Make move 1 -> opponent's clock starts ticking down below 5:00
    await p.evaluate(() => {
      const m = window.__hexodus.match()
      const mv = m.opts?.length ? m.opts[0].move : null
      if (mv === null) m.key({ cursor: 0 })
    })
    await p.evaluate(() => {
      const m = window.__hexodus.match()
      const cells = m.game.board
      for (let c = 0; c < 61; c++) {
        if (cells[c] === m.me) {
          m.tapCell({ cell: c, x: 0, z: 0 })
          if (m.opts.length) {
            m.commit(m.opts[0])
            break
          }
        }
      }
    })
    await until(p, () => {
      const c = window.__hexodus.match().clock
      return c && c.running === 2 && c.ms[2] < 299_400
    })
    const clk = await p.evaluate(() => window.__hexodus.match().clock)
    assert.equal(clk.preset, 'blitz')
    assert.equal(clk.ms[1], 300_000, 'Black keeps full 5:00 on move 1')
    assert.ok(clk.ms[2] < 299_400, 'White clock ticks down after move 1')
  },
})

let bad = 0
const names = Object.keys(tests).filter((n) => !only || only.split(',').includes(n))
// three at a time: they share one graphics card
const lanes = Array.from({ length: 3 }, async () => {
  for (let n = names.shift(); n; n = names.shift()) {
    const t = Date.now()
    try {
      await tests[n]()
      console.log(`ok   ${n} (${((Date.now() - t) / 1000).toFixed(1)} s)`)
    } catch (e) {
      bad++
      console.log(`FAIL ${n}: ${String(e.stack).slice(0, 900)}`)
    }
  }
})
await Promise.all(lanes)
await browser.close()
srv?.kill()
if (errors.length) console.log('console:', [...new Set(errors)].join('\n'))
process.exit(bad || errors.length ? 1 : 0)
