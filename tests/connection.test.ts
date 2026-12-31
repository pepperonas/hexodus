import { beforeEach, describe, expect, it, vi } from 'vitest'
import { Connection, PING_MS, PONG_MS, ROOM_KEY, type WebSocketLike } from '../client/src/net/connection.ts'

class Sock implements WebSocketLike {
  readyState = 1
  sent: { t: string }[] = []
  closed = false
  onopen: WebSocketLike['onopen'] = null
  onmessage: WebSocketLike['onmessage'] = null
  onclose: WebSocketLike['onclose'] = null
  onerror: WebSocketLike['onerror'] = null
  send(d: string) { this.sent.push(JSON.parse(d) as { t: string }) }
  close() { this.closed = true }
  say(m: object) { this.onmessage?.({ data: JSON.stringify(m) }) }
  get kinds() { return this.sent.map((m) => m.t) }
}
const setup = (held = true) => {
  const socks: Sock[] = []
  const mem = new Map(held ? [[ROOM_KEY, JSON.stringify({ code: 'ABCDEF', token: 'tok' })]] : [])
  const c = new Connection({
    url: 'ws://x', version: 'v', now: () => Date.now(),
    socket: () => (socks.push(new Sock()), socks.at(-1)!),
    setTimeout: (f, ms) => setTimeout(f, ms), clearTimeout: (h) => clearTimeout(h as number),
    storage: { getItem: (k) => mem.get(k) ?? null, setItem: (k, v) => void mem.set(k, v), removeItem: (k) => void mem.delete(k) },
  })
  return { c, socks, mem }
}

describe('connection', () => {
  beforeEach(() => void vi.useFakeTimers())
  it('finds out that an open line is dead, and takes the seat again on a new one', () => {
    const { socks } = setup()
    socks[0]!.onopen!()
    expect(socks[0]!.kinds).toEqual(['resume', 'ping'])
    vi.advanceTimersByTime(1)
    socks[0]!.say({ t: 'pong' })
    vi.advanceTimersByTime(PONG_MS + PING_MS)
    expect(socks[0]!.kinds.filter((k) => k === 'ping')).toHaveLength(2)
    expect(socks).toHaveLength(1)
    vi.advanceTimersByTime(PONG_MS + 600)
    expect(socks[0]!.closed).toBe(true)
    expect(socks).toHaveLength(2)
    socks[1]!.onopen!()
    expect(socks[1]!.kinds[0]).toBe('resume')
  })
  it('gives way to another tab instead of fighting for the seat', () => {
    const { c, socks, mem } = setup()
    const seen: string[] = []
    c.onStatus((s) => seen.push(s))
    socks[0]!.onopen!()
    socks[0]!.onclose!({ code: 4000 })
    vi.advanceTimersByTime(60_000)
    expect(seen.at(-1)).toBe('replaced')
    expect(socks).toHaveLength(1)
    expect(mem.size).toBe(0)
  })
  it('says goodbye later when the line is down', () => {
    const { c, socks, mem } = setup()
    socks[0]!.onopen!()
    socks[0]!.readyState = 3
    socks[0]!.onclose!()
    c.leave()
    expect(mem.size).toBe(0)
    vi.advanceTimersByTime(600)
    socks[1]!.onopen!()
    expect(socks[1]!.kinds).toEqual(['resume', 'leave'])
    expect(socks[1]!.closed).toBe(true)
    vi.advanceTimersByTime(120_000)
    expect(socks).toHaveLength(2)
  })
})
