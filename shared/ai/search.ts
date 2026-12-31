import { CELLS, EMPTY, NEXT, OFF, RING, type Color } from '../game/board.ts'
import { generate, MOVE_SPACE, type Move } from '../game/moves.ts'
import { GOAL, type Game } from '../game/game.ts'

/** Scores: about 100 points to a tenth of a marble; a win is WIN minus the plies it takes. */
export const WIN = 1_000_000
const INF = 2_000_000
const MAX_PLY = 40

export interface Weights {
  /** Value of the 1st … 6th marble a side has lost (the later ones matter more). */
  lost: readonly number[]
  /** Place value by distance from the centre. */
  ring: readonly number[]
  /** Per pair of own neighbours. */
  bond: number
  /** An enemy marble between two own ones on a line: the enemy formation is split. */
  split: number
  /** A rim marble that the enemy could push over with his next move. */
  threat: number
}
export const WEIGHTS: Weights = {
  lost: [0, 1000, 2100, 3300, 4700, 6400, 100_000],
  ring: [90, 80, 55, 10, -80],
  bond: 9,
  split: 14,
  threat: 90,
}

/** Two independent 32-bit keys per cell and colour, from a fixed seed. */
const Z1 = new Int32Array(CELLS * 3)
const Z2 = new Int32Array(CELLS * 3)
let seed = 0x9e3779b9
const rand32 = () => {
  seed = (seed + 0x6d2b79f5) | 0
  let t = Math.imul(seed ^ (seed >>> 15), 1 | seed)
  t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
  return (t ^ (t >>> 14)) | 0
}
for (let i = CELLS; i < CELLS * 3; i++) {
  Z1[i] = rand32()
  Z2[i] = rand32()
}
const TURN1 = rand32()
const TURN2 = rand32()
/** Losses must be part of the key: the same position with another score is another position. */
const L1 = Int32Array.from({ length: 16 }, rand32)
const L2 = Int32Array.from({ length: 16 }, rand32)

const TT_BITS = 20
const TT_SIZE = 1 << TT_BITS
const EXACT = 1
const LOWER = 2
const UPPER = 3

export interface SearchLimits {
  depth: number
  /** Milliseconds; Infinity = until the depth is reached. */
  ms: number
}
export interface SearchResult {
  move: Move
  score: number
  depth: number
  nodes: number
  /** The expected reply (the move to think about while the other side thinks). */
  reply: Move | null
}

class Timeout extends Error {}

/** One searcher with its own board and tables; keep it alive over a game, its table makes every next search faster. */
export class Searcher {
  private readonly b = new Uint8Array(CELLS + 1)
  private me: Color = 1
  private readonly lost = [0, 0, 0]
  private pst = 0 // black minus white
  private h1 = 0
  private h2 = 0
  private readonly ttKey = new Int32Array(TT_SIZE)
  private readonly ttKey2 = new Int32Array(TT_SIZE)
  private readonly ttScore = new Int32Array(TT_SIZE)
  /** move | depth << 12 | flag << 18 | age << 20 */
  private readonly ttData = new Int32Array(TT_SIZE)
  private age = 0
  private readonly moves = Array.from({ length: MAX_PLY + 1 }, () => new Int32Array(256))
  private readonly order = Array.from({ length: MAX_PLY + 1 }, () => new Int32Array(256))
  private readonly killers = new Int32Array((MAX_PLY + 1) * 2).fill(-1)
  private readonly history = new Int32Array(MOVE_SPACE * 3)
  /** Keys of the positions on the current line and in the game since the last loss. */
  private readonly path = new Int32Array(1024)
  private pathLen = 0
  private deadline = Infinity
  private nodes = 0
  private readonly now: () => number
  /** Checked together with the clock: lets the owner break off a search. */
  stopped: () => boolean = () => false

  constructor(
    private readonly w: Weights = WEIGHTS,
    now: () => number = () => performance.now(),
  ) {
    this.now = now
  }

  private load(g: Game): void {
    this.b.set(g.board)
    this.b[OFF] = 3
    this.me = g.turn
    this.lost[1] = g.lost[1]
    this.lost[2] = g.lost[2]
    this.pst = 0
    this.h1 = this.h2 = 0
    for (let c = 0; c < CELLS; c++) {
      const v = this.b[c]!
      if (!v) continue
      this.pst += v === 1 ? this.w.ring[RING[c]!]! : -this.w.ring[RING[c]!]!
      this.h1 ^= Z1[v * CELLS + c]!
      this.h2 ^= Z2[v * CELLS + c]!
    }
    if (g.turn === 2) {
      this.h1 ^= TURN1
      this.h2 ^= TURN2
    }
    this.h1 ^= L1[g.lost[1]]! ^ L1[8 + g.lost[2]]!
    this.h2 ^= L2[g.lost[1]]! ^ L2[8 + g.lost[2]]!
    // positions already seen in the game: coming back to one counts as a draw in the search
    this.pathLen = 0
    for (const key of g.seen) {
      let h = key[0] === '2' ? TURN1 : 0
      h ^= L1[g.lost[1]]! ^ L1[8 + g.lost[2]]!
      for (let c = 0; c < CELLS; c++) {
        const v = key.charCodeAt(c + 1) - 48
        if (v) h ^= Z1[v * CELLS + c]!
      }
      this.path[this.pathLen++] = h
    }
    if (this.pathLen && this.path[this.pathLen - 1] === this.h1) this.pathLen--
  }

  private put(c: number, v: number): void {
    const old = this.b[c]!
    if (old) {
      this.pst += old === 1 ? -this.w.ring[RING[c]!]! : this.w.ring[RING[c]!]!
      this.h1 ^= Z1[old * CELLS + c]!
      this.h2 ^= Z2[old * CELLS + c]!
    }
    this.b[c] = v
    if (v) {
      this.pst += v === 1 ? this.w.ring[RING[c]!]! : -this.w.ring[RING[c]!]!
      this.h1 ^= Z1[v * CELLS + c]!
      this.h2 ^= Z2[v * CELLS + c]!
    }
  }

  /** Plays `m`; returns what `unmake` needs: pushed count (0–2), +4 if a marble fell, +8 per own marble of the column. */
  private make(m: Move): number {
    const from = m & 63
    const dir = ((m / 64) | 0) % 6
    const kind = (m / 384) | 0
    const me = this.me
    const foe = 3 - me
    let info = 0
    if (kind === 0) {
      let c = NEXT[from * 6 + dir]!
      let own = 1
      while (this.b[c] === me) {
        own++
        c = NEXT[c * 6 + dir]!
      }
      const front = c
      let opp = 0
      while (this.b[c] === foe) {
        opp++
        c = NEXT[c * 6 + dir]!
      }
      info = opp + own * 8
      if (opp) {
        if (c === OFF) {
          info += 4
          this.loseOne(foe)
        } else this.put(c, foe)
      }
      this.put(front, me)
      this.put(from, EMPTY)
    } else {
      const axis = (kind - 1) >> 1
      const count = ((kind - 1) & 1) + 2
      let c = from
      for (let i = 0; i < count; i++) {
        this.put(NEXT[c * 6 + dir]!, me)
        this.put(c, EMPTY)
        c = NEXT[c * 6 + axis]!
      }
    }
    this.me = foe as Color
    this.h1 ^= TURN1
    this.h2 ^= TURN2
    return info
  }

  private loseOne(c: number): void {
    const base = c === 1 ? 0 : 8
    const n = this.lost[c]!++
    this.h1 ^= L1[base + n]! ^ L1[base + n + 1]!
    this.h2 ^= L2[base + n]! ^ L2[base + n + 1]!
  }

  private unmake(m: Move, info: number): void {
    const from = m & 63
    const dir = ((m / 64) | 0) % 6
    const kind = (m / 384) | 0
    const foe = this.me
    const me = 3 - foe
    this.me = me as Color
    this.h1 ^= TURN1
    this.h2 ^= TURN2
    if (kind === 0) {
      // counted, not searched for: another own marble may stand right behind the cell the column moved to
      let front = from
      for (let i = info >> 3; i > 0; i--) front = NEXT[front * 6 + dir]!
      const opp = info & 3
      this.put(from, me)
      this.put(front, opp ? foe : EMPTY)
      if (opp) {
        // the far end of the pushed column goes back to empty, unless it fell
        let e = front
        for (let i = 0; i < opp; i++) e = NEXT[e * 6 + dir]!
        if (info & 4) {
          const base = foe === 1 ? 0 : 8
          const n = --this.lost[foe]!
          this.h1 ^= L1[base + n]! ^ L1[base + n + 1]!
          this.h2 ^= L2[base + n]! ^ L2[base + n + 1]!
        } else this.put(e, EMPTY)
      }
    } else {
      const axis = (kind - 1) >> 1
      const count = ((kind - 1) & 1) + 2
      let c = from
      for (let i = 0; i < count; i++) {
        this.put(c, me)
        this.put(NEXT[c * 6 + dir]!, EMPTY)
        c = NEXT[c * 6 + axis]!
      }
    }
  }

  /** From the side to move. */
  private evaluate(): number {
    const { b, w } = this
    let s = this.pst + w.lost[this.lost[2]!]! - w.lost[this.lost[1]!]!
    let bond = 0
    let split = 0
    let threat = 0
    for (let c = 0; c < CELLS; c++) {
      const v = b[c]!
      if (!v) continue
      const sign = v === 1 ? 1 : -1
      const i = c * 6
      for (let d = 0; d < 3; d++) {
        const x = b[NEXT[i + d]!]!
        if (x === v) bond += sign
        else if (x === 3 - v && b[NEXT[i + d + 3]!] === x) split -= sign
      }
      if (RING[c] === 4) {
        const foe = 3 - v
        for (let d = 0; d < 6; d++) {
          if (NEXT[i + d] !== OFF) continue
          // looking inwards from the rim along the line of a push
          const back = (d + 3) % 6
          let p = NEXT[i + back]!
          let mine = 1
          if (b[p] === v) {
            mine = 2
            p = NEXT[p * 6 + back]!
          }
          let k = 0
          while (k < 3 && b[p] === foe) {
            k++
            p = NEXT[p * 6 + back]!
          }
          if (k > mine) {
            threat -= sign
            break
          }
        }
      }
    }
    s += bond * w.bond + split * w.split + threat * w.threat
    return this.me === 1 ? s : -s
  }

  private tick(): void {
    if ((++this.nodes & 2047) === 0 && (this.now() > this.deadline || this.stopped())) throw new Timeout()
  }

  /** Marbles pushed by `m` (+4 if one falls) without playing it. */
  private pushInfo(m: Move): number {
    if (m >= 384) return 0
    const dir = (m / 64) | 0
    const { b, me } = this
    let c = NEXT[(m & 63) * 6 + dir]!
    while (b[c] === me) c = NEXT[c * 6 + dir]!
    let opp = 0
    while (b[c] === 3 - me) {
      opp++
      c = NEXT[c * 6 + dir]!
    }
    return opp ? opp + (c === OFF ? 4 : 0) : 0
  }

  /** Only marbles that fall: the search never stops in the middle of an exchange. */
  private quiesce(alpha: number, beta: number, ply: number): number {
    this.tick()
    const stand = this.evaluate()
    if (stand >= beta || ply >= MAX_PLY) return stand
    if (stand > alpha) alpha = stand
    let best = stand
    const list = this.moves[ply]!
    const n = generate(this.b, this.me, list)
    for (let i = 0; i < n; i++) {
      const m = list[i]!
      if (!(this.pushInfo(m) & 4)) continue
      let s: number
      if (this.lost[3 - this.me]! + 1 >= GOAL) s = WIN - ply
      else {
        const info = this.make(m)
        s = -this.quiesce(-beta, -alpha, ply + 1)
        this.unmake(m, info)
      }
      if (s > best) {
        best = s
        if (s > alpha) alpha = s
        if (s >= beta) break
      }
    }
    return best
  }

  private score(list: Int32Array, order: Int32Array, n: number, first: Move, ply: number): void {
    const { b } = this
    const k1 = this.killers[ply * 2]
    const k2 = this.killers[ply * 2 + 1]
    for (let i = 0; i < n; i++) {
      const m = list[i]!
      let s: number
      if (m === first) s = 1 << 30
      else {
        const p = this.pushInfo(m)
        if (p & 4) s = (1 << 29) + p
        else {
          s = Math.min(1 << 26, this.history[this.me * MOVE_SPACE + m]!)
          if (p) s += (1 << 27) + (p << 20)
          else if (m === k1) s += 1 << 27
          else if (m === k2) s += 1 << 26
          // towards the centre first, larger groups first
          const to = NEXT[(m & 63) * 6 + (((m / 64) | 0) % 6)]!
          s += (RING[m & 63]! - RING[to]!) * 64 + (b[to] === this.me ? 48 : 0)
        }
      }
      order[i] = s
    }
  }

  private negamax(depth: number, alpha: number, beta: number, ply: number): number {
    if (depth <= 0) return this.quiesce(alpha, beta, ply)
    this.tick()
    // a position seen before on this line or in the game: heading for a repetition
    for (let i = this.pathLen - 2; i >= 0; i -= 2) if (this.path[i] === this.h1) return 0
    const slot = (this.h1 & (TT_SIZE - 1)) >>> 0
    let first = -1
    if (this.ttKey[slot] === this.h1 && this.ttKey2[slot] === this.h2) {
      const data = this.ttData[slot]!
      first = data & 4095
      if (((data >> 12) & 63) >= depth) {
        const flag = (data >> 18) & 3
        let s = this.ttScore[slot]!
        if (s > WIN - 100) s -= ply
        else if (s < -WIN + 100) s += ply
        if (flag === EXACT || (flag === LOWER && s >= beta) || (flag === UPPER && s <= alpha)) return s
      }
    }
    const list = this.moves[ply]!
    const order = this.order[ply]!
    const n = generate(this.b, this.me, list)
    if (n === 0) return this.evaluate()
    this.score(list, order, n, first, ply)
    this.path[this.pathLen++] = this.h1
    const alpha0 = alpha
    let best = -INF
    let bestMove = -1
    for (let i = 0; i < n; i++) {
      let j = i
      for (let k = i + 1; k < n; k++) if (order[k]! > order[j]!) j = k
      const m = list[j]!
      const o = order[j]!
      list[j] = list[i]!
      order[j] = order[i]!
      list[i] = m
      order[i] = o
      const pushes = this.pushInfo(m)
      let s: number
      if (pushes & 4 && this.lost[3 - this.me]! + 1 >= GOAL) s = WIN - ply
      else {
        const quiet = pushes === 0
        const info = this.make(m)
        if (i === 0) s = -this.negamax(depth - 1, -beta, -alpha, ply + 1)
        else {
          // late quiet moves are looked at less deeply first, and again in full if they surprise
          const cut = quiet && depth >= 3 && i >= 6 ? (i >= 24 && depth >= 4 ? 2 : 1) : 0
          s = -this.negamax(depth - 1 - cut, -alpha - 1, -alpha, ply + 1)
          if (s > alpha && cut) s = -this.negamax(depth - 1, -alpha - 1, -alpha, ply + 1)
          if (s > alpha && s < beta) s = -this.negamax(depth - 1, -beta, -alpha, ply + 1)
        }
        this.unmake(m, info)
      }
      if (s > best) {
        best = s
        bestMove = m
        if (s > alpha) alpha = s
        if (s >= beta) {
          if (!pushes) {
            if (this.killers[ply * 2] !== m) {
              this.killers[ply * 2 + 1] = this.killers[ply * 2]!
              this.killers[ply * 2] = m
            }
            this.history[this.me * MOVE_SPACE + m]! += depth * depth
          }
          break
        }
      }
    }
    this.pathLen--
    const old = this.ttData[slot]!
    if ((old >>> 20) !== this.age || ((old >> 12) & 63) <= depth || this.ttKey[slot] === this.h1) {
      this.ttKey[slot] = this.h1
      this.ttKey2[slot] = this.h2
      this.ttScore[slot] = best > WIN - 100 ? best + ply : best < -WIN + 100 ? best - ply : best
      this.ttData[slot] = bestMove | (depth << 12) | ((best >= beta ? LOWER : best > alpha0 ? EXACT : UPPER) << 18) | (this.age << 20)
    }
    return best
  }

  private begin(g: Game, l: SearchLimits): void {
    this.load(g)
    this.nodes = 0
    this.deadline = l.ms === Infinity ? Infinity : this.now() + l.ms
    this.age = (this.age + 1) & 2047
    this.killers.fill(-1)
    for (let i = 0; i < this.history.length; i++) this.history[i]! >>= 3
  }

  /** The best move by iterative deepening. The game must not be over. */
  search(g: Game, l: SearchLimits): SearchResult {
    this.begin(g, l)
    const root = new Int32Array(256)
    const n = generate(this.b, this.me, root)
    const out: SearchResult = { move: root[0]!, score: 0, depth: 0, nodes: 0, reply: null }
    let list = [...root.subarray(0, n)]
    try {
      for (let depth = 1; depth <= Math.min(l.depth, MAX_PLY - 4); depth++) {
        let alpha = -INF
        const done: { m: Move; s: number }[] = []
        for (const m of list) {
          const s = this.child(m, depth, alpha, done.length === 0)
          done.push({ m, s })
          if (s > alpha) {
            alpha = s
            // also from an unfinished depth: its first move is the last depth's best, so a better one is really better
            Object.assign(out, { move: m, score: s, depth })
          }
        }
        done.sort((a, b) => b.s - a.s)
        list = [out.move, ...done.map((x) => x.m).filter((m) => m !== out.move)]
        if (Math.abs(out.score) > WIN - 100) break
      }
    } catch (e) {
      if (!(e instanceof Timeout)) throw e
    }
    out.nodes = this.nodes
    this.load(g)
    this.make(out.move)
    const slot = this.h1 & (TT_SIZE - 1)
    if (this.ttKey[slot] === this.h1 && this.ttKey2[slot] === this.h2) out.reply = this.ttData[slot]! & 4095
    return out
  }

  private child(m: Move, depth: number, alpha: number, full: boolean): number {
    if (this.pushInfo(m) & 4 && this.lost[3 - this.me]! + 1 >= GOAL) return WIN
    this.path[this.pathLen++] = this.h1
    const info = this.make(m)
    let s = full ? -this.negamax(depth - 1, -INF, INF, 1) : -this.negamax(depth - 1, -alpha - 1, -alpha, 1)
    if (!full && s > alpha) s = -this.negamax(depth - 1, -INF, -alpha, 1)
    this.unmake(m, info)
    this.pathLen--
    return s
  }

  /** Every move with its exact score at a fixed depth, best first (the weaker levels choose among them). */
  scoreAll(g: Game, depth: number): { move: Move; score: number }[] {
    this.begin(g, { depth, ms: Infinity })
    const root = new Int32Array(256)
    const n = generate(this.b, this.me, root)
    return [...root.subarray(0, n)].map((move) => ({ move, score: this.child(move, depth, -INF, true) })).sort((a, b) => b.score - a.score)
  }

  /** For tests: the incremental state after playing and taking back equals a fresh load. */
  selfCheck(g: Game): boolean {
    this.load(g)
    const before = [this.b.join(''), this.pst, this.h1, this.h2, this.lost.join()].join('|')
    const list = new Int32Array(256)
    const n = generate(this.b, this.me, list)
    for (let i = 0; i < n; i++) {
      const info = this.make(list[i]!)
      this.unmake(list[i]!, info)
      if ([this.b.join(''), this.pst, this.h1, this.h2, this.lost.join()].join('|') !== before) return false
    }
    return true
  }
}
