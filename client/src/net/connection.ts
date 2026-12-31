import type { ClientMsg, ServerMsg } from '../../../shared/net/index.ts'
import { BUILD } from './version.ts'

/** The part of a `WebSocket` the connection uses (a fake in tests). `readyState` 1 = open. */
export interface WebSocketLike {
  readonly readyState: number
  send(data: string): void
  close(code?: number): void
  onopen: (() => void) | null
  onmessage: ((e: { data: unknown }) => void) | null
  onclose: ((e?: { code?: number }) => void) | null
  onerror: ((e: unknown) => void) | null
}

/** Waits before the 1st, 2nd, … reconnect attempt; every later attempt waits the last value. */
export const BACKOFF_MS = [500, 1000, 2000, 4000, 8000] as const
/** Where the room's code and resume token live (per tab: a reload resumes, another tab is another player). */
export const ROOM_KEY = 'hexodus-room'

/** Every PING_MS the line is tested; no word from the server within PONG_MS after it: the line is dead. */
export const PING_MS = 12_000
export const PONG_MS = 5000
/** A farewell that could not leave is tried for this long. */
export const LEAVE_MS = 60_000
/** The server's close code when the same seat was taken by another tab. */
const REPLACED = 4000

export type ConnStatus = 'connecting' | 'open' | 'lost' | 'replaced'
export type RoomKey = { code: string; token: string }
type StorageLike = Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>

export interface ConnectionOptions {
  url: string
  socket: (url: string) => WebSocketLike
  now: () => number
  setTimeout: (fn: () => void, ms: number) => unknown
  clearTimeout: (handle: unknown) => void
  /** Default: `sessionStorage` (none where it cannot be used). */
  storage?: StorageLike | null
  /** The build version sent with `resume` (default: this page's, net/version.ts; debug `&fakev=` changes it). */
  version?: string
}

function defaultStorage(): StorageLike | null {
  try {
    return typeof sessionStorage === 'undefined' ? null : sessionStorage
  } catch {
    return null
  }
}

/**
 * One WebSocket to the duel server that reconnects by itself (BACKOFF_MS). It remembers the room it sits in (from the
 * server's `room`, kept in `sessionStorage['hexodus-room']`) and sends `resume` on every open while it holds one.
 * A message sent while the socket is not open is dropped, never queued: a move that did not leave must not leave
 * later and play twice (the resumed state tells the page what the server has).
 */
export class Connection {
  private ws: WebSocketLike | null = null
  private attempts = 0
  private timer: unknown = null
  private beat: unknown = null
  private leaving = false
  private closed = false
  private key: RoomKey | null
  private resuming = false
  private state: ConnStatus = 'connecting'
  private readonly msgCbs = new Set<(m: ServerMsg) => void>()
  private readonly statusCbs = new Set<(s: ConnStatus) => void>()
  private readonly storage: StorageLike | null
  /** When the last server message came (the page's clock). */
  lastMessageAt = 0

  constructor(private readonly o: ConnectionOptions) {
    this.storage = o.storage === undefined ? defaultStorage() : o.storage
    this.key = this.load()
    this.connect()
  }

  get status(): ConnStatus {
    return this.state
  }

  /** The room this connection sits in (code and resume token), or null. */
  get room(): RoomKey | null {
    return this.key ? { ...this.key } : null
  }

  /** Sends now if the socket is open; returns false (and drops the message) otherwise. */
  send(m: ClientMsg): boolean {
    const ws = this.ws
    if (this.closed || !ws || ws.readyState !== 1) return false
    try {
      ws.send(JSON.stringify(m))
      return true
    } catch {
      return false
    }
  }

  on(cb: (m: ServerMsg) => void): () => void {
    this.msgCbs.add(cb)
    return () => this.msgCbs.delete(cb)
  }

  onStatus(cb: (s: ConnStatus) => void): () => void {
    this.statusCbs.add(cb)
    return () => this.statusCbs.delete(cb)
  }

  /** Sends `resume` for the room held (on every open; again when the page retries); false without a room or socket. */
  resume(): boolean {
    if (!this.key) return false
    this.resuming = true
    return this.send({ t: 'resume', v: this.o.version ?? BUILD, code: this.key.code, token: this.key.token })
  }

  /** Forgets the room (leaving it, or a refused resume): no resume on the next open. */
  forget(): void {
    this.key = null
    this.resuming = false
    try {
      this.storage?.removeItem(ROOM_KEY)
    } catch {
      /* storage blocked */
    }
  }

  /** Leaves the room for good. If the line is down, the farewell follows as soon as it is back: the other player must not wait for nobody. */
  leave(): void {
    if (this.closed) return
    if (!this.key || this.send({ t: 'leave' })) return this.close()
    const key = this.key
    this.forget()
    this.key = key
    this.leaving = true
    this.msgCbs.clear()
    this.statusCbs.clear()
    this.o.setTimeout(() => this.close(), LEAVE_MS)
  }

  /** The page came back to the front or the network changed: test the line now, or reconnect without waiting. */
  check(): void {
    if (this.closed) return
    if (this.timer !== null) {
      this.o.clearTimeout(this.timer)
      this.timer = null
      this.attempts = 0
      this.connect()
    } else if (this.state === 'open') this.ping()
  }
  private ping(): void {
    this.o.clearTimeout(this.beat)
    const ws = this.ws
    const t = this.o.now()
    this.send({ t: 'ping' })
    this.beat = this.o.setTimeout(() => {
      if (this.ws !== ws || !ws) return
      if (this.lastMessageAt >= t) {
        this.beat = this.o.setTimeout(() => this.ws === ws && this.ping(), PING_MS)
        return
      }
      this.drop(ws)
      this.lost()
    }, PONG_MS)
  }
  /** Lets go of a socket without waiting for its close, which a dead line reports only after minutes. */
  private drop(ws: WebSocketLike): void {
    this.ws = null
    ws.onopen = ws.onmessage = ws.onclose = ws.onerror = null
    try {
      ws.close()
    } catch {
      /* already gone */
    }
  }

  /** Closes for good: no reconnect, the room forgotten. */
  close(): void {
    if (this.closed) return
    this.closed = true
    this.forget()
    if (this.timer !== null) this.o.clearTimeout(this.timer)
    this.timer = null
    this.o.clearTimeout(this.beat)
    if (this.ws) this.drop(this.ws)
    this.msgCbs.clear()
    this.statusCbs.clear()
  }

  private load(): RoomKey | null {
    try {
      const raw = this.storage?.getItem(ROOM_KEY)
      if (!raw) return null
      const v = JSON.parse(raw) as unknown
      if (v && typeof v === 'object' && typeof (v as RoomKey).code === 'string' && typeof (v as RoomKey).token === 'string') return { code: (v as RoomKey).code, token: (v as RoomKey).token }
    } catch {
      /* unreadable: no room */
    }
    return null
  }

  private save(k: RoomKey): void {
    this.key = k
    try {
      this.storage?.setItem(ROOM_KEY, JSON.stringify(k))
    } catch {
      /* storage blocked: the room lives as long as the page */
    }
  }

  private status_(s: ConnStatus): void {
    this.state = s
    for (const cb of [...this.statusCbs]) cb(s)
  }

  private connect(): void {
    if (this.closed) return
    this.status_('connecting')
    let ws: WebSocketLike
    try {
      ws = this.o.socket(this.o.url)
    } catch {
      this.lost()
      return
    }
    this.ws = ws
    ws.onopen = () => {
      if (this.ws !== ws) return
      this.attempts = 0
      if (this.key) this.resume()
      if (this.leaving) {
        this.send({ t: 'leave' })
        return this.close()
      }
      this.status_('open')
      this.ping()
    }
    ws.onmessage = (e) => {
      if (this.ws !== ws) return
      const m = parseServer(e.data)
      if (!m) return
      this.lastMessageAt = this.o.now()
      if (m.t === 'room') this.save({ code: m.code, token: m.token })
      if (this.resuming && (m.t === 'state' || m.t === 'room')) this.resuming = false
      if (this.resuming && m.t === 'error' && (m.reason === 'noRoom' || m.reason === 'badToken')) this.forget()
      for (const cb of [...this.msgCbs]) cb(m)
    }
    ws.onclose = (e) => {
      if (this.ws !== ws) return
      this.ws = null
      if (e?.code === REPLACED) {
        // two tabs with one seat would throw each other out for ever
        this.status_('replaced')
        return this.close()
      }
      this.lost()
    }
    ws.onerror = () => {
      /* a close follows */
    }
  }

  private lost(): void {
    if (this.closed) return
    this.resuming = false
    this.status_('lost')
    const ms = BACKOFF_MS[Math.min(this.attempts, BACKOFF_MS.length - 1)]!
    this.attempts++
    this.timer = this.o.setTimeout(() => {
      this.timer = null
      this.connect()
    }, ms)
  }
}

/** A server message, shape-checked only as far as the client needs it (an object with a string `t`); null otherwise. */
function parseServer(data: unknown): ServerMsg | null {
  if (typeof data !== 'string') return null
  try {
    const v = JSON.parse(data) as unknown
    if (!v || typeof v !== 'object' || Array.isArray(v) || typeof (v as { t?: unknown }).t !== 'string') return null
    return v as ServerMsg
  } catch {
    return null
  }
}
