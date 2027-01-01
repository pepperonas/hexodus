import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { brotliCompressSync } from 'node:zlib'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { WebSocket } from 'ws'
import { BLACK, CLOCKS, legalMoves, MOVE_GRACE_MS, newGame, replay, WHITE } from '../shared/game/index.ts'
import { cleanName, parseClient, type ServerMsg } from '../shared/net/index.ts'
import { CSP } from '../server/csp.ts'
import { start, type Running } from '../server/index.ts'
import { CLAIM_MS, MAX_FAILED, MAX_ROOMS_PER_ADDRESS, OVER_MS, Rooms, WAIT_MS, type Conn } from '../server/rooms.ts'

const V = 'dev'
class Fake implements Conn {
  got: ServerMsg[] = []
  closedWith: number | null = null
  constructor(public ip = '1.2.3.4') {}
  send(m: ServerMsg) { this.got.push(structuredClone(m)) }
  close(c = 1000) { this.closedWith = c }
  last<T extends ServerMsg['t']>(t: T) { return this.got.filter((m) => m.t === t).at(-1) as Extract<ServerMsg, { t: T }> | undefined }
}
function table(seed = 0.1) {
  let now = 1000
  let k = 0
  const rooms = new Rooms({ now: () => now, random: () => (seed + k++ * 0.137) % 1, token: () => `tok${k++}` })
  const a = new Fake()
  const b = new Fake('5.6.7.8')
  rooms.message(a, { t: 'create', v: V, name: 'Ann', layout: 'daisy' })
  const code = a.last('room')!.code
  return { rooms, a, b, code, wait: (ms: number) => (now += ms), join: () => rooms.message(b, { t: 'join', v: V, code, name: 'Bo' }) }
}
const sides = (t: ReturnType<typeof table>) => (t.a.last('state')!.you === BLACK ? [t.a, t.b] : [t.b, t.a]) as [Fake, Fake]
const first = legalMoves(newGame().board, BLACK)[0]!

describe('rooms', () => {
  it('pairs two players, sends both the same game and opposite colours', () => {
    const t = table()
    t.join()
    const [x, y] = [t.a.last('state')!, t.b.last('state')!]
    expect(new Set([x.you, y.you])).toEqual(new Set([BLACK, WHITE]))
    expect(x.names).toEqual(y.names)
    expect(Object.values(x.names).sort()).toEqual(['Ann', 'Bo'])
  })
  it('accepts only the mover, only legal moves, only at the right count', () => {
    const t = table()
    t.join()
    const [black, white] = sides(t)
    t.rooms.message(white, { t: 'move', n: 0, m: first })
    expect(white.last('error')!.reason).toBe('notYourTurn')
    t.rooms.message(black, { t: 'move', n: 0, m: 2687 })
    expect(black.last('error')!.reason).toBe('illegal')
    t.rooms.message(black, { t: 'move', n: 0, m: first })
    t.rooms.message(black, { t: 'move', n: 0, m: first })
    expect(black.last('error')!.reason).toBe('notYourTurn')
    expect(white.got.filter((m) => m.t === 'move')).toEqual([{ t: 'move', n: 0, m: first, end: null }])
  })
  it('plays a whole game to its end and draws the colours anew for the rematch', () => {
    const t = table()
    t.join()
    const [black, white] = sides(t)
    let g = newGame()
    let s = 5
    while (!g.result) {
      const all = legalMoves(g.board, g.turn)
      s = (s * 48271) % 2147483647
      const m = all[s % all.length]!
      t.rooms.message(g.turn === BLACK ? black : white, { t: 'move', n: g.moves.length, m })
      g = replay('daisy', [...g.moves, m])!
    }
    expect(black.last('move')!.end).toEqual(g.result)
    t.rooms.message(black, { t: 'move', n: g.moves.length, m: first })
    expect(black.last('error')!.reason).toBe('over')
    t.rooms.message(black, { t: 'rematch' })
    expect(white.last('rematch')).toBeTruthy()
    t.rooms.message(white, { t: 'resume', v: V, code: t.code, token: white.last('room')!.token })
    expect(white.last('state')!.rematch).toEqual({ me: false, them: true })
    t.rooms.message(white, { t: 'rematch' })
    expect(new Set([black.last('state')!.you, white.last('state')!.you])).toEqual(new Set([BLACK, WHITE]))
    expect(black.last('state')!.moves).toEqual([])
  })
  it('takes a move back only when the other player agrees', () => {
    const t = table()
    t.join()
    const [black, white] = sides(t)
    const reply = legalMoves(replay('daisy', [first])!.board, WHITE)[0]!
    t.rooms.message(black, { t: 'undo', n: 0 })
    expect(black.last('error')!.reason).toBe('illegal')
    t.rooms.message(black, { t: 'move', n: 0, m: first })
    t.rooms.message(white, { t: 'undo', n: 1 })
    expect(white.last('error')!.reason).toBe('illegal')
    // refused: the other player is not asked again in the same position
    t.rooms.message(black, { t: 'undo', n: 1 })
    expect(white.last('undo')).toEqual({ t: 'undo', n: 1 })
    t.rooms.message(black, { t: 'undoAnswer', n: 1, ok: true })
    expect(black.got.filter((m) => m.t === 'state')).toHaveLength(1)
    t.rooms.message(white, { t: 'undoAnswer', n: 1, ok: false })
    expect(black.last('undoNo')).toBeTruthy()
    t.rooms.message(black, { t: 'undo', n: 1 })
    expect(white.got.filter((m) => m.t === 'undo')).toHaveLength(1)
    // a move settles an open question; a late yes changes nothing
    t.rooms.message(white, { t: 'move', n: 1, m: reply })
    t.rooms.message(white, { t: 'undo', n: 2 })
    const next = legalMoves(replay('daisy', [first, reply])!.board, BLACK)[0]!
    t.rooms.message(black, { t: 'move', n: 2, m: next })
    t.rooms.message(black, { t: 'undoAnswer', n: 2, ok: true })
    expect(black.got.filter((m) => m.t === 'state')).toHaveLength(1)
    // the question survives a lost line; a yes takes the answer back as well
    t.rooms.message(white, { t: 'undo', n: 3 })
    t.rooms.message(black, { t: 'resume', v: V, code: t.code, token: black.last('room')!.token })
    expect(black.last('state')!.undo).toBe('them')
    t.rooms.message(black, { t: 'undoAnswer', n: 3, ok: true })
    for (const p of [black, white]) expect(p.last('state')).toMatchObject({ moves: [first], undo: null })
    t.rooms.message(white, { t: 'move', n: 1, m: reply })
    expect(black.last('move')).toMatchObject({ n: 1, m: reply })
  })
  it('draws who begins: both sides about equally often', () => {
    let n = 0
    for (let i = 0; i < 200; i++) {
      const t = table((i * 0.6180339) % 1)
      t.join()
      if (t.a.last('state')!.you === BLACK) n++
    }
    expect(n).toBeGreaterThan(70)
    expect(n).toBeLessThan(130)
  })
  it('refuses a third player, unknown rooms, wrong tokens and other versions', () => {
    const t = table()
    t.join()
    const c = new Fake('9.9.9.9')
    t.rooms.message(c, { t: 'join', v: V, code: t.code, name: '' })
    expect(c.last('error')!.reason).toBe('roomFull')
    t.rooms.message(c, { t: 'resume', v: V, code: t.code, token: 'x' })
    expect(c.last('error')!.reason).toBe('badToken')
    t.rooms.message(c, { t: 'join', v: 'old', code: t.code, name: '' })
    expect(c.last('error')!.reason).toBe('version')
    for (let i = 0; i < MAX_FAILED; i++) t.rooms.message(c, { t: 'join', v: V, code: 'AAAAAA', name: '' })
    expect(c.closedWith).toBe(1008)
  })
  it('locks a guessing address out before the lookup, a whole IPv6 network at once, and only for a while', () => {
    const t = table()
    for (let i = 0; i <= MAX_FAILED; i++) t.rooms.message(new Fake(`2001:db8:1:2::${i.toString(16)}`), { t: 'join', v: V, code: 'AAAAAA', name: '' })
    const c = new Fake('2001:db8:1:2::ffff')
    t.rooms.message(c, { t: 'join', v: V, code: t.code, name: '' })
    expect(c.closedWith).toBe(1008)
    expect(c.got).toEqual([])
    t.wait(61_000)
    t.rooms.message(c, { t: 'join', v: V, code: t.code, name: '' })
    expect(c.last('state')).toBeTruthy()
  })
  it('keeps the seat of a dropped player and gives the whole game back on resume', () => {
    const t = table()
    t.join()
    const [black, white] = sides(t)
    t.rooms.message(black, { t: 'move', n: 0, m: first })
    const token = black.last('room')!.token
    t.rooms.closed(black)
    expect(white.last('away')!.claimIn).toBe(CLAIM_MS)
    const again = new Fake()
    t.rooms.message(again, { t: 'resume', v: V, code: t.code, token })
    expect(again.last('state')!.moves).toEqual([first])
    expect(white.last('back')).toBeTruthy()
  })
  it('lets the win be claimed after three minutes, not before', () => {
    const t = table()
    t.join()
    const [black, white] = sides(t)
    t.rooms.closed(white)
    t.wait(CLAIM_MS - 1)
    t.rooms.message(black, { t: 'claim' })
    expect(black.last('error')!.reason).toBe('tooEarly')
    t.wait(1)
    t.rooms.message(black, { t: 'claim' })
    expect(black.last('end')!.end).toEqual({ winner: BLACK, reason: 'away' })
  })
  it('counts leaving as giving up, limits rooms per address and clears old ones', () => {
    const t = table()
    t.join()
    t.rooms.message(t.a, { t: 'leave' })
    expect(t.b.last('end')!.end.reason).toBe('resign')
    expect(t.b.last('left')).toBeTruthy()
    expect(t.rooms.size).toBe(0)
    const many = Array.from({ length: MAX_ROOMS_PER_ADDRESS + 1 }, () => new Fake('7.7.7.7'))
    for (const c of many) t.rooms.message(c, { t: 'create', v: V, name: '', layout: 'classic' })
    expect(many.at(-1)!.last('error')!.reason).toBe('tooMany')
    t.wait(Math.max(WAIT_MS, OVER_MS) + 1)
    t.rooms.tick()
    expect(t.rooms.size).toBe(0)
  })
  it('enforces server-authoritative chess clocks, grace pauses, increments, no online undo, and timeouts', () => {
    let now = 1000
    let k = 0
    const rooms = new Rooms({ now: () => now, random: () => (0.1 + k++ * 0.137) % 1, token: () => `tok${k++}` })
    const a = new Fake()
    const b = new Fake('5.6.7.8')
    rooms.message(a, { t: 'create', v: V, name: 'Ann', layout: 'daisy', clock: 'bullet' })
    const code = a.last('room')!.code
    expect(a.last('room')!.clock).toBe('bullet')
    rooms.message(b, { t: 'join', v: V, code, name: 'Bo' })
    const [black, white] = (a.last('state')!.you === BLACK ? [a, b] : [b, a]) as [Fake, Fake]
    const init = CLOCKS.bullet.initialMs
    expect(black.last('state')!.clock).toEqual({ preset: 'bullet', ms: { 1: init, 2: init }, running: null, graceMs: 0 })

    // Move 0 (Black): starts White's clock with grace pause; Black keeps initialMs
    rooms.message(black, { t: 'move', n: 0, m: first })
    expect(white.last('move')!.clock).toEqual({ preset: 'bullet', ms: { 1: init, 2: init }, running: WHITE, graceMs: MOVE_GRACE_MS })

    // Undo is disallowed in timed online games
    rooms.message(black, { t: 'undo', n: 1 })
    expect(black.last('error')!.reason).toBe('illegal')

    // Wait grace + 5000 ms, then White moves: loses 5000 ms and gains +1000 ms Fischer increment
    now += MOVE_GRACE_MS + 5000
    const reply = legalMoves(replay('daisy', [first])!.board, WHITE)[0]!
    rooms.message(white, { t: 'move', n: 1, m: reply })
    expect(black.last('move')!.clock).toEqual({
      preset: 'bullet',
      ms: { 1: init, 2: init - 5000 + CLOCKS.bullet.incrementMs },
      running: BLACK,
      graceMs: MOVE_GRACE_MS,
    })

    // Black runs out of time -> server finishes the game on tick()
    now += MOVE_GRACE_MS + init + 10
    rooms.tick()
    expect(white.last('end')!.end).toEqual({ winner: WHITE, reason: 'time' })
    expect(black.last('end')!.end).toEqual({ winner: WHITE, reason: 'time' })

    // Rematch resets both clocks cleanly
    rooms.message(black, { t: 'rematch' })
    rooms.message(white, { t: 'rematch' })
    expect(black.last('state')!.clock).toEqual({ preset: 'bullet', ms: { 1: init, 2: init }, running: null, graceMs: 0 })
  })
})

describe('protocol', () => {
  it('reads valid messages and refuses the rest', () => {
    expect(parseClient('{"t":"move","n":3,"m":7}')).toEqual({ t: 'move', n: 3, m: 7 })
    expect(parseClient('{"t":"undoAnswer","n":3,"ok":true}')).toEqual({ t: 'undoAnswer', n: 3, ok: true })
    for (const s of ['{"t":"undo"}', '{"t":"undoAnswer","n":1,"ok":1}', '', '[]', 'null', '1', '{"t":"move","n":1.5,"m":2}', '{"t":"join","v":"1","code":"abc"}', '{"t":"nope"}', '{"t":"create","v":"1","layout":"x"}']) expect(parseClient(s)).toBeNull()
    expect(parseClient('{"t":"create","layout":"daisy"}')).toBe('version')
    expect(cleanName('  a\u202eb\n c ' + 'x'.repeat(40))).toHaveLength(16)
  })
  it('has no word for the autopilot: neither side can learn of it', () => {
    const src = ['shared/net/protocol.ts', 'server/rooms.ts', 'server/index.ts'].map((f) => readFileSync(f, 'utf8')).join('')
    expect(src).not.toMatch(/cheat|autopilot|master/i)
  })
})

describe('http and socket', () => {
  let s: Running
  const root = mkdtempSync(join(tmpdir(), 'hexodus-'))
  beforeAll(async () => {
    writeFileSync(join(root, 'index.html'), '<meta property="og:title" content="Hexodus"><p>page</p>')
    mkdirSync(join(root, 'assets'))
    writeFileSync(join(root, 'assets/app-abcd1234.js'), 'let a = 1')
    writeFileSync(join(root, 'assets/app-abcd1234.js.br'), brotliCompressSync('let a = 1'))
    mkdirSync(join(root, 'voices/m'), { recursive: true })
    writeFileSync(join(root, 'voices/m/001.mp3'), 'ID3')
    s = await start({ port: 0, root })
  })
  afterAll(() => s.close())
  const get = (p: string) => fetch(`http://127.0.0.1:${s.port}${p}`)
  it('serves the page, an invitation preview, and nothing outside its folder', async () => {
    expect((await get('/')).headers.get('content-security-policy')).toBe(CSP)
    expect(await (await get('/?room=ABCDEF')).text()).toContain('herausgefordert')
    expect(await (await get('/?room=<script>')).text()).toContain('content="Hexodus"')
    const mp3 = await get('/voices/m/001.mp3')
    expect(mp3.headers.get('content-type')).toBe('audio/mpeg')
    expect(mp3.headers.get('cache-control')).toContain('max-age=')
    expect((await get('/..%2f..%2fetc/passwd')).status).toBe(403)
    expect((await get('/nope')).status).toBe(404)
  })
  it('hands out packed scripts to those who can read them', async () => {
    const get = (enc: string) => fetch(`http://127.0.0.1:${s.port}/assets/app-abcd1234.js`, { headers: { 'accept-encoding': enc } })
    const packed = await get('gzip, br')
    expect(packed.headers.get('content-encoding')).toBe('br')
    expect(packed.headers.get('vary')).toBe('Accept-Encoding')
    expect(await packed.text()).toBe('let a = 1')
    const plain = await get('gzip')
    expect(plain.headers.get('content-encoding')).toBeNull()
    expect(await plain.text()).toBe('let a = 1')
  })
  it('answers over a real socket', async () => {
    const ws = new WebSocket(`ws://127.0.0.1:${s.port}/ws`)
    await new Promise((ok) => ws.on('open', ok))
    const next = () => new Promise<ServerMsg>((ok) => ws.once('message', (d) => ok(JSON.parse(String(d)) as ServerMsg)))
    const a = next()
    ws.send('garbage')
    expect(await a).toEqual({ t: 'error', reason: 'badMessage' })
    const b = next()
    ws.send(JSON.stringify({ t: 'create', v: V, name: 'x', layout: 'daisy' }))
    expect((await b).t).toBe('room')
    ws.close()
  })
  it('nginx sends the same content policy', () => {
    expect(readFileSync('deploy/hexodus.celox.io.conf', 'utf8')).toContain(`Content-Security-Policy "${CSP}"`)
  })
})
