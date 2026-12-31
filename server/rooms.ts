import { applyMove, BLACK, newGame, replay, WHITE, type Color, type Game, type Layout } from '../shared/game/index.ts'
import { backBy, makeCode, type ClientMsg, type End, type NetError, type ServerMsg } from '../shared/net/index.ts'
import { addressKey, roomKey } from './address.ts'
import { BUILD } from './version.ts'

/** Away this long: the other player may claim the win. */
export const CLAIM_MS = 3 * 60_000
/** A room nobody joined. */
export const WAIT_MS = 30 * 60_000
/** A finished game stays open for a rematch. */
export const OVER_MS = 15 * 60_000
/** No move for this long, or both players gone for GONE_MS: the room closes. */
export const IDLE_MS = 3 * 60 * 60_000
export const GONE_MS = 10 * 60_000
export const MAX_ROOMS = 4000
export const MAX_ROOMS_PER_ADDRESS = 16
/** Wrong codes or tokens per address and minute before its connection is closed. */
export const MAX_FAILED = 20
const FAILED_WINDOW = 60_000
/** Close code of a connection replaced by a resume elsewhere. */
export const REPLACED = 4000

export interface Conn {
  send(m: ServerMsg): void
  close(code?: number): void
  ip: string
}
interface Seat {
  conn: Conn | null
  token: string
  name: string
  awaySince: number | null
  wantsRematch: boolean
}
type Index = 0 | 1
export interface Room {
  code: string
  owner: string
  layout: Layout
  seats: [Seat, Seat | null]
  /** Which seat plays black; drawn for every game. */
  black: Index
  game: Game | null
  end: End | null
  /** Who asked to take a move back, and whether that was refused: once per position is enough. */
  undo: { by: Index; refused: boolean } | null
  created: number
  /** Last move, start or end. */
  active: number
}

export interface RoomsOptions {
  now(): number
  random(): number
  token(): string
  claimMs?: number
}

const colorOf = (r: Room, i: Index): Color => (r.black === i ? BLACK : WHITE)

export class Rooms {
  private readonly rooms = new Map<string, Room>()
  private readonly where = new Map<Conn, { room: Room; i: Index }>()
  private readonly failed = new Map<string, { n: number; since: number }>()

  constructor(private readonly o: RoomsOptions) {}

  get size(): number {
    return this.rooms.size
  }
  private get claimMs(): number {
    return this.o.claimMs ?? CLAIM_MS
  }

  message(conn: Conn, m: ClientMsg): void {
    const err = (reason: NetError) => conn.send({ t: 'error', reason })
    if (m.t === 'ping') return conn.send({ t: 'pong' })
    if (m.t === 'create' || m.t === 'join' || m.t === 'resume') {
      if (m.v !== BUILD) return err('version')
      if (m.t === 'create') return this.create(conn, m.name, m.layout)
      // locked out before the lookup: a right guess must not get through either
      const f = this.failed.get(addressKey(conn.ip))
      if (f && f.n > MAX_FAILED && this.o.now() - f.since < FAILED_WINDOW) return conn.close(1008)
      const room = this.rooms.get(m.code)
      if (!room) return this.fail(conn, 'noRoom')
      if (m.t === 'join') {
        if (room.seats[1]) return err('roomFull')
        if (this.where.get(conn)?.room === room) return err('roomFull')
        this.leave(conn)
        room.seats[1] = this.seat(conn, m.name)
        this.where.set(conn, { room, i: 1 })
        conn.send({ t: 'room', code: room.code, token: room.seats[1].token, layout: room.layout })
        return this.start(room)
      }
      const i = room.seats.findIndex((s) => s?.token === m.token)
      if (i < 0) return this.fail(conn, 'badToken')
      return this.resume(conn, room, i as Index)
    }
    const at = this.where.get(conn)
    if (!at) return err('noRoom')
    const { room, i } = at
    const them = room.seats[i === 0 ? 1 : 0]
    const me = room.seats[i]!
    if (m.t === 'leave') return this.leave(conn)
    if (m.t === 'rematch') {
      if (!room.end || !them) return err('tooEarly')
      me.wantsRematch = true
      if (!them.wantsRematch) return void them.conn?.send({ t: 'rematch' })
      return this.start(room)
    }
    if (!room.game || room.end) return err('over')
    if (m.t === 'move') {
      if (room.game.turn !== colorOf(room, i) || m.n !== room.game.moves.length) return err('notYourTurn')
      const next = applyMove(room.game, m.m)
      if (!next) return err('illegal')
      room.game = next
      room.undo = null
      room.active = this.o.now()
      room.end = next.result
      this.all(room, { t: 'move', n: m.n, m: m.m, end: room.end })
    } else if (m.t === 'undo') {
      // a move has come in between: it settled the matter
      if (m.n !== room.game.moves.length) return conn.send({ t: 'undoNo' })
      if (!backBy(m.n, colorOf(room, i))) return err('illegal')
      if (room.undo?.by === i) return void (room.undo.refused && conn.send({ t: 'undoNo' }))
      if (room.undo && !room.undo.refused) return conn.send({ t: 'undoNo' })
      room.undo = { by: i, refused: false }
      them?.conn?.send({ t: 'undo', n: m.n })
    } else if (m.t === 'undoAnswer') {
      const ask = room.undo
      if (!ask || ask.refused || ask.by === i || m.n !== room.game.moves.length) return
      if (!m.ok) {
        ask.refused = true
        return void them?.conn?.send({ t: 'undoNo' })
      }
      room.game = replay(room.layout, room.game.moves.slice(0, -backBy(m.n, colorOf(room, ask.by))))!
      room.undo = null
      room.active = this.o.now()
      for (const k of [0, 1] as const) this.sendState(room, k)
    } else if (m.t === 'resign') this.finish(room, { winner: colorOf(room, i === 0 ? 1 : 0), reason: 'resign' })
    else if (m.t === 'claim') {
      if (!them || them.awaySince === null || this.o.now() - them.awaySince < this.claimMs) return err('tooEarly')
      this.finish(room, { winner: colorOf(room, i), reason: 'away' })
    }
  }

  closed(conn: Conn): void {
    const at = this.where.get(conn)
    if (!at) return
    this.where.delete(conn)
    const s = at.room.seats[at.i]!
    s.conn = null
    s.awaySince = this.o.now()
    at.room.seats[at.i === 0 ? 1 : 0]?.conn?.send({ t: 'away', claimIn: this.claimMs })
  }

  /** Removes rooms whose time is over; called a few times a minute. */
  tick(): void {
    const now = this.o.now()
    for (const r of this.rooms.values()) {
      // an unanswered invitation outlives its sender's connection: a phone drops it as soon as the messenger opens
      const gone = r.game !== null && r.seats.every((s) => !s || (s.conn === null && s.awaySince !== null && now - s.awaySince > GONE_MS))
      const idle = now - r.active
      if (gone || idle > (!r.game ? WAIT_MS : r.end ? OVER_MS : IDLE_MS)) this.drop(r)
    }
    for (const [k, f] of this.failed) if (now - f.since > FAILED_WINDOW) this.failed.delete(k)
  }

  private create(conn: Conn, name: string, layout: Layout): void {
    const owner = roomKey(conn.ip)
    let mine = 0
    for (const r of this.rooms.values()) if (r.owner === owner) mine++
    if (this.rooms.size >= MAX_ROOMS || mine >= MAX_ROOMS_PER_ADDRESS) return conn.send({ t: 'error', reason: 'tooMany' })
    this.leave(conn)
    let code = makeCode(this.o.random)
    while (this.rooms.has(code)) code = makeCode(this.o.random)
    const now = this.o.now()
    const room: Room = { code, owner, layout, seats: [this.seat(conn, name), null], black: 0, game: null, end: null, undo: null, created: now, active: now }
    this.rooms.set(code, room)
    this.where.set(conn, { room, i: 0 })
    conn.send({ t: 'room', code, token: room.seats[0].token, layout })
  }

  private seat(conn: Conn, name: string): Seat {
    return { conn, token: this.o.token(), name, awaySince: null, wantsRematch: false }
  }

  private start(room: Room): void {
    // who begins is drawn, for every game anew
    room.black = this.o.random() < 0.5 ? 0 : 1
    room.game = newGame(room.layout)
    room.end = null
    room.undo = null
    room.active = this.o.now()
    for (const s of room.seats) if (s) s.wantsRematch = false
    for (const i of [0, 1] as const) this.sendState(room, i)
  }

  private sendState(room: Room, i: Index): void {
    const s = room.seats[i]
    const them = room.seats[i === 0 ? 1 : 0]
    if (!s?.conn || !room.game) return
    const name = (c: Color) => room.seats[c === BLACK ? room.black : room.black === 0 ? 1 : 0]?.name ?? ''
    const claimIn = them && them.awaySince !== null ? Math.max(0, this.claimMs - (this.o.now() - them.awaySince)) : null
    s.conn.send({ t: 'state', layout: room.layout, moves: [...room.game.moves], you: colorOf(room, i), names: { 1: name(BLACK), 2: name(WHITE) }, end: room.end, claimIn, rematch: { me: s.wantsRematch, them: !!them?.wantsRematch }, undo: room.undo && !room.undo.refused && !room.end ? (room.undo.by === i ? 'me' : 'them') : null })
  }

  private resume(conn: Conn, room: Room, i: Index): void {
    const s = room.seats[i]!
    if (s.conn !== conn) {
      this.leave(conn)
      if (s.conn) {
        this.where.delete(s.conn)
        s.conn.close(REPLACED)
      }
    }
    s.conn = conn
    const was = s.awaySince
    s.awaySince = null
    this.where.set(conn, { room, i })
    conn.send({ t: 'room', code: room.code, token: s.token, layout: room.layout })
    this.sendState(room, i)
    if (was !== null) room.seats[i === 0 ? 1 : 0]?.conn?.send({ t: 'back' })
  }

  /** Leaves on purpose: a running game is given up, a waiting or finished one closes. */
  private leave(conn: Conn): void {
    const at = this.where.get(conn)
    if (!at) return
    const { room, i } = at
    if (room.game && !room.end) this.finish(room, { winner: colorOf(room, i === 0 ? 1 : 0), reason: 'resign' })
    this.where.delete(conn)
    room.seats[i === 0 ? 1 : 0]?.conn?.send({ t: 'left' })
    this.drop(room)
  }

  private finish(room: Room, end: End): void {
    room.end = end
    room.active = this.o.now()
    this.all(room, { t: 'end', end })
  }

  private drop(room: Room): void {
    this.rooms.delete(room.code)
    for (const s of room.seats) if (s?.conn) this.where.delete(s.conn)
  }

  private all(room: Room, m: ServerMsg): void {
    for (const s of room.seats) s?.conn?.send(m)
  }

  private fail(conn: Conn, reason: NetError): void {
    const now = this.o.now()
    const key = addressKey(conn.ip)
    const f = this.failed.get(key)
    const n = f && now - f.since < FAILED_WINDOW ? f.n + 1 : 1
    this.failed.set(key, { n, since: n === 1 ? now : f!.since })
    conn.send({ t: 'error', reason })
    if (n > MAX_FAILED) conn.close(1008)
  }
}
