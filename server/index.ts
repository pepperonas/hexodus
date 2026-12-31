import { randomBytes, randomInt } from 'node:crypto'
import { createReadStream, existsSync, readFileSync, statSync } from 'node:fs'
import { createServer } from 'node:http'
import { extname, join, normalize, resolve, sep } from 'node:path'
import { pipeline } from 'node:stream'
import { WebSocketServer, type WebSocket } from 'ws'
import { isCode, MAX_MESSAGE, parseClient } from '../shared/net/index.ts'
import { addressKey, clientAddress } from './address.ts'
import { CSP } from './csp.ts'
import { Rooms, type Conn } from './rooms.ts'
import { makeSend } from './send.ts'

/** More messages in one second from one connection are not a person playing. */
export const MAX_RATE = 40
export const MAX_PER_ADDRESS = 32

const TYPES: Record<string, string> = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.webp': 'image/webp',
  '.ico': 'image/x-icon',
  '.webmanifest': 'application/manifest+json',
  '.woff2': 'font/woff2',
  '.mp3': 'audio/mpeg',
  '.txt': 'text/plain; charset=utf-8',
  '.xml': 'application/xml; charset=utf-8',
}
/** Files named by their content never change. */
const HASHED = /^assets\/.+-[A-Za-z0-9_-]{8}\.[a-z0-9]+$/

export interface StartOptions {
  port: number
  host?: string
  root: string
  /** Behind the proxy on this machine, which overwrites X-Real-IP. */
  trustProxy?: boolean
  claimMs?: number
  heartbeatMs?: number
}
export interface Running {
  port: number
  rooms: Rooms
  close(): Promise<void>
}

export function start(o: StartOptions): Promise<Running> {
  const rooms = new Rooms({ now: Date.now, random: () => randomInt(0, 2 ** 31) / 2 ** 31, token: () => randomBytes(16).toString('hex'), claimMs: o.claimMs })
  const root = resolve(o.root)

  const http = createServer((req, res) => {
    if (req.method !== 'GET' && req.method !== 'HEAD') return void res.writeHead(405, { allow: 'GET, HEAD' }).end()
    let path: string
    try {
      path = decodeURIComponent((req.url ?? '/').split('?')[0]!)
    } catch {
      return void res.writeHead(400).end()
    }
    if (path.includes('\0')) return void res.writeHead(400).end()
    if (path === '/') path = '/index.html'
    const file = normalize(join(root, path))
    if (!file.startsWith(root + sep)) return void res.writeHead(403).end()
    let st
    try {
      st = statSync(file)
    } catch {
      return void res.writeHead(404).end()
    }
    if (!st.isFile()) return void res.writeHead(404).end()
    const rel = file.slice(root.length + 1).split(sep).join('/')
    const head = { 'content-type': TYPES[extname(file)] ?? 'application/octet-stream', 'x-content-type-options': 'nosniff', 'content-security-policy': CSP }
    // an invitation says so in the messenger's preview
    const code = rel === 'index.html' ? new URLSearchParams(req.url?.split('?')[1]).get('room') : null
    if (isCode(code)) {
      const html = readFileSync(file, 'utf8')
        .replace(/(<meta (?:name|property)="(?:og|twitter):title" content=")[^"]*/g, '$1Du wirst herausgefordert – Hexodus')
        .replace(/(<meta (?:name|property)="(?:og|twitter):description" content=")[^"]*/g, '$1Öffne den Link und spiel mit. Kein Konto nötig.')
      return void res.writeHead(200, { ...head, 'cache-control': 'no-store' }).end(req.method === 'HEAD' ? undefined : html)
    }
    const modified = Math.floor(st.mtimeMs / 1000) * 1000
    const since = Date.parse(String(req.headers['if-modified-since'] ?? ''))
    const cache = {
      'cache-control': HASHED.test(rel) ? 'public, max-age=31536000, immutable' : rel.startsWith('voices/') ? 'public, max-age=2592000' : 'no-cache',
      'last-modified': new Date(modified).toUTCString(),
    }
    // the build packs scripts and styles more tightly than nginx would on the fly
    let send = file
    if (/\.(js|css)$/.test(rel) && rel.startsWith('assets/')) {
      Object.assign(cache, { vary: 'Accept-Encoding' })
      if (/\bbr\b/.test(String(req.headers['accept-encoding'] ?? '')) && existsSync(`${file}.br`)) {
        send = `${file}.br`
        st = statSync(send)
        Object.assign(head, { 'content-encoding': 'br' })
      }
    }
    if (Number.isFinite(since) && modified <= since) return void res.writeHead(304, cache).end()
    res.writeHead(200, { ...head, ...cache, 'content-length': String(st.size) })
    if (req.method === 'HEAD') return void res.end()
    // closes the file also when the browser goes away in the middle
    pipeline(createReadStream(send), res, () => {})
  })

  let listenFailed: ((e: unknown) => void) | null = null
  http.once('error', (e) => listenFailed?.(e))
  const wss = new WebSocketServer({ server: http, path: '/ws', maxPayload: MAX_MESSAGE, perMessageDeflate: false })
  wss.on('error', (e) => {
    if (!listenFailed) console.error('server error', e)
  })
  const alive = new WeakMap<WebSocket, boolean>()
  const perIp = new Map<string, number>()
  wss.on('connection', (ws, req) => {
    const header = req.headers['x-real-ip']
    const raw = clientAddress(req.socket.remoteAddress ?? '?', typeof header === 'string' ? header : undefined, !!o.trustProxy)
    const ip = addressKey(raw)
    const open = (perIp.get(ip) ?? 0) + 1
    perIp.set(ip, open)
    const conn: Conn = { ip: raw, send: makeSend(ws), close: (code) => ws.close(code ?? 1000) }
    ws.on('close', () => {
      const n = (perIp.get(ip) ?? 1) - 1
      if (n > 0) perIp.set(ip, n)
      else perIp.delete(ip)
      rooms.closed(conn)
    })
    ws.on('error', () => ws.terminate())
    if (open > MAX_PER_ADDRESS) return ws.close(1008, 'too many')
    alive.set(ws, true)
    ws.on('pong', () => alive.set(ws, true))
    let windowStart = Date.now()
    let count = 0
    ws.on('message', (data, binary) => {
      if (ws.readyState !== ws.OPEN) return
      const now = Date.now()
      if (now - windowStart > 1000) {
        windowStart = now
        count = 0
      }
      if (++count > MAX_RATE) return ws.close(1008, 'rate')
      if (binary) return
      try {
        const m = parseClient(data.toString())
        if (m === null || m === 'version') conn.send({ t: 'error', reason: m ?? 'badMessage' })
        else rooms.message(conn, m)
      } catch (e) {
        console.error('message failed', e)
      }
    })
  })

  const timers: ReturnType<typeof setInterval>[] = []
  return new Promise((ok, fail) => {
    listenFailed = (e) => {
      wss.close()
      fail(e)
    }
    http.listen(o.port, o.host ?? '127.0.0.1', () => {
      listenFailed = null
      timers.push(
        setInterval(() => {
          for (const ws of wss.clients) {
            if (!alive.get(ws)) {
              ws.terminate()
              continue
            }
            alive.set(ws, false)
            ws.ping()
          }
        }, o.heartbeatMs ?? 15_000),
        setInterval(() => rooms.tick(), 10_000),
      )
      const a = http.address()
      ok({
        port: typeof a === 'object' && a ? a.port : o.port,
        rooms,
        close: () =>
          new Promise<void>((done) => {
            timers.forEach(clearInterval)
            for (const ws of wss.clients) ws.terminate()
            wss.close()
            http.close(() => done())
            http.closeAllConnections()
          }),
      })
    })
  })
}

// Run directly: PORT, HOST, ROOT, TRUST_PROXY, CLAIM_MS (tests) from the environment.
if (process.argv[1] && /index\.(js|ts)$/.test(process.argv[1]) && process.env.VITEST === undefined) {
  const e = process.env
  start({ port: Number(e.PORT ?? 4289), host: e.HOST ?? '127.0.0.1', root: e.ROOT ?? 'dist', trustProxy: e.TRUST_PROXY === '1', claimMs: e.CLAIM_MS ? Number(e.CLAIM_MS) : undefined }).then(
    (s) => console.log(`hexodus on http://${e.HOST ?? '127.0.0.1'}:${s.port}`),
    (err: unknown) => {
      console.error('hexodus failed to start', err)
      process.exit(1)
    },
  )
}
