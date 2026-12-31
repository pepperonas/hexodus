import type { Color, Layout } from '../game/index.ts'
import { LAYOUTS } from '../game/index.ts'

/** Larger messages are refused; nothing a client sends comes near. */
export const MAX_MESSAGE = 1024
/** Without 0/O, 1/I/L, which are mistaken for each other. */
export const CODE_ALPHABET = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789'
export const CODE_LENGTH = 6
export const NAME_MAX = 16

export type NetError = 'badMessage' | 'version' | 'noRoom' | 'roomFull' | 'badToken' | 'tooMany' | 'notYourTurn' | 'illegal' | 'over' | 'tooEarly'
export type EndReason = 'goal' | 'repetition' | 'quiet' | 'resign' | 'away'
export type End = { winner: Color | null; reason: EndReason }

/** `v`: the build version; a page from another build is told to reload. */
export type ClientMsg =
  | { t: 'create'; v: string; name: string; layout: Layout }
  | { t: 'join'; v: string; code: string; name: string }
  | { t: 'resume'; v: string; code: string; token: string }
  /** `n`: number of moves played before this one (a stale click never plays twice). */
  | { t: 'move'; n: number; m: number }
  | { t: 'resign' }
  /** Take the win when the other player has been away long enough. */
  | { t: 'claim' }
  | { t: 'rematch' }
  | { t: 'leave' }
  /** Answered with `pong`: a phone's socket can be dead and still call itself open. */
  | { t: 'ping' }

export type ServerMsg =
  | { t: 'room'; code: string; token: string; layout: Layout }
  /** The whole game: at the start, after a resume, at a rematch. `claimIn`: ms until the win may be claimed, null while both are here. */
  | { t: 'state'; layout: Layout; moves: number[]; you: Color; names: { 1: string; 2: string }; end: End | null; claimIn: number | null; rematch: { me: boolean; them: boolean } }
  | { t: 'move'; n: number; m: number; end: End | null }
  | { t: 'end'; end: End }
  | { t: 'away'; claimIn: number }
  | { t: 'back' }
  /** The other player wants another game. */
  | { t: 'rematch' }
  | { t: 'left' }
  | { t: 'pong' }
  | { t: 'error'; reason: NetError }

export function makeCode(random: () => number): string {
  let c = ''
  for (let i = 0; i < CODE_LENGTH; i++) c += CODE_ALPHABET[Math.min(CODE_ALPHABET.length - 1, Math.floor(random() * CODE_ALPHABET.length))]
  return c
}
export const isCode = (s: unknown): s is string => typeof s === 'string' && s.length === CODE_LENGTH && [...s].every((c) => CODE_ALPHABET.includes(c))

/** Control and bidi characters: invisible, or able to reorder what stands around them. */
const HIDDEN = /[\p{Cc}\u200b-\u200f\u2028-\u202e\u2060-\u2069\ufeff]/gu
export function cleanName(s: unknown): string {
  if (typeof s !== 'string') return ''
  return Array.from(s.replace(HIDDEN, '').replace(/\s+/g, ' ').trim()).slice(0, NAME_MAX).join('').trim()
}

const VERSION = /^[0-9a-z.-]{1,32}$/
/** Reads a client message; null for anything that is not exactly one. 'version': a hello without a usable version. */
export function parseClient(raw: string): ClientMsg | 'version' | null {
  let o: Record<string, unknown>
  try {
    o = JSON.parse(raw) as Record<string, unknown>
  } catch {
    return null
  }
  if (typeof o !== 'object' || o === null || Array.isArray(o)) return null
  const v = o.v
  switch (o.t) {
    case 'create':
    case 'join':
    case 'resume':
      if (typeof v !== 'string' || !VERSION.test(v)) return 'version'
      if (o.t === 'create') return LAYOUTS.includes(o.layout as Layout) ? { t: 'create', v, name: cleanName(o.name), layout: o.layout as Layout } : null
      if (!isCode(o.code)) return null
      if (o.t === 'join') return { t: 'join', v, code: o.code, name: cleanName(o.name) }
      return typeof o.token === 'string' && o.token.length <= 64 ? { t: 'resume', v, code: o.code, token: o.token } : null
    case 'move':
      return Number.isSafeInteger(o.n) && Number.isSafeInteger(o.m) ? { t: 'move', n: o.n as number, m: o.m as number } : null
    case 'resign':
    case 'claim':
    case 'rematch':
    case 'leave':
    case 'ping':
      return { t: o.t }
    default:
      return null
  }
}
