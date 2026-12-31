import type { Level } from '../../shared/ai/levels.ts'
import { applyMove, BLACK, CELLS, effectOf, newGame, OFF, other, replay, type Color, type Effect, type Game, type Layout } from '../../shared/game/index.ts'
import { backBy, type End } from '../../shared/net/index.ts'
import { Ai } from './ai.ts'
import { humanDelay } from './cheat.ts'
import type { Mark, Stage } from './render/stage.ts'
import { dragLine, nearest, optionAt, options, tap, type Option } from './select.ts'

export type Mode = { kind: 'ai'; level: Level } | { kind: 'local'; turning: boolean } | { kind: 'online' } | { kind: 'guide' }
export interface MatchEvents {
  /** Turn, losses or players changed. */
  update(): void
  end(e: End): void
  /** A move of this player is to be sent; false if it could not leave (then it is not played). */
  send(n: number, m: number): boolean
  /** Guide only: the player's move, before it is played; false refuses it. */
  guide?(e: Effect): boolean
  select(): void
}

/** One game on the stage: input, turns, computer opponent and autopilot. */
export class Match {
  game: Game
  end: End | null = null
  private sel: number[] = []
  private opts: Option[] = []
  private hover: Option | null = null
  private cursor = -1
  private last: number[] = []
  /** Moves are shown one after another, however fast they arrive. */
  private queue: Promise<void> = Promise.resolve()
  private showing = 0
  /** Counts rebuilt boards: a queued animation of an older one is dropped. */
  private era = 0
  /** The position the autopilot is already thinking about. */
  private planned: Game | null = null
  private planTimer: ReturnType<typeof setTimeout> | undefined
  private alive = true
  /** The colour on the near side of the board. */
  near: Color
  private readonly bot = new Ai()
  private readonly pilot = new Ai()
  /** The autopilot plays this side. Known to nobody but this page. */
  auto = false
  /** The best move is shown on this side's turn. Known to nobody but this page. */
  hinting = false
  private hint: { game: Game; effect: Effect } | null = null
  private asked: Game | null = null

  constructor(
    private readonly stage: Stage,
    readonly mode: Mode,
    /** The colour this page plays; with two players here the one that sits at the bottom at first. */
    readonly seat: Color,
    layout: Layout,
    private readonly ev: MatchEvents,
    start?: Game,
  ) {
    this.game = start ?? newGame(layout)
    stage.setBoard(this.game.board)
    this.near = seat
    stage.rig.side(seat !== BLACK)
    this.refresh()
  }

  begin(): void {
    this.stage.intro()
    this.queue = new Promise((ok) => setTimeout(ok, this.stage.reduced ? 100 : 1500))
    void this.queue.then(() => this.turn())
  }
  dispose(): void {
    this.alive = false
    clearTimeout(this.planTimer)
    this.bot.dispose()
    this.pilot.dispose()
    this.stage.setMarks([])
    this.stage.setGhosts([])
    this.stage.setSelected([])
  }

  /** The colour that is played from here: with two players at one screen always the one to move. */
  get me(): Color {
    return this.mode.kind === 'local' ? this.game.turn : this.seat
  }
  get myTurn(): boolean {
    return this.alive && !this.end && this.game.turn === this.me
  }
  /** The player may act now: his turn and the board at rest. */
  get ready(): boolean {
    return this.myTurn && this.showing === 0
  }

  // ---- turns ------------------------------------------------------------------------------------------------------

  private turn(): void {
    if (!this.alive) return
    if (this.mode.kind === 'local' && this.mode.turning && !this.end && this.near !== this.me) {
      this.near = this.me
      this.stage.rig.face(this.near !== BLACK)
    }
    this.ev.update()
    this.refresh()
    if (this.end || this.showing) return
    const g = this.game
    if (g.turn !== this.me) {
      if (this.mode.kind === 'ai') {
        const { level } = this.mode
        void this.bot.move(g, level, 750 + Math.random() * 500).then((m) => this.alive && this.game === g && !this.end && this.play(m))
      }
      if (this.auto || this.hinting) this.pilot.ponder(g)
    } else if (this.auto && this.paused) return
    else if (this.auto && this.planned !== g) {
      this.planned = g
      const t = performance.now()
      void this.pilot.move(g, 'master', 0).then((m) => {
        const wait = humanDelay(Math.random, effectOf(g.board, m).captured) - (performance.now() - t)
        if (this.paused) return
        this.planTimer = setTimeout(() => {
          this.planned = null
          if (this.alive && this.auto && this.game === g && !this.end) this.play(m)
        }, Math.max(0, wait))
      })
    } else if (this.hinting && !this.auto) this.advise(g)
  }

  /** While a move may be taken back the autopilot keeps still: its move would answer the question. */
  private paused = false
  pause(on: boolean): void {
    if (this.paused === on) return
    this.paused = on
    if (on) {
      clearTimeout(this.planTimer)
      this.planned = null
    } else if (this.auto) this.turn()
  }
  setHint(on: boolean): void {
    this.hinting = on
    this.hint = this.asked = null
    if (!this.auto) this.pilot.cancel()
    if (on && !this.showing) this.turnForPilot()
    this.refresh()
  }
  private advise(g: Game): void {
    if (this.asked === g) return
    this.asked = g
    void this.pilot.move(g, 'hint', 0).then((m) => {
      if (!this.alive || !this.hinting || this.game !== g || this.end) return
      this.hint = { game: g, effect: effectOf(g.board, m) }
      this.refresh()
    })
  }
  setAuto(on: boolean): void {
    this.asked = null
    this.auto = on
    clearTimeout(this.planTimer)
    this.planned = null
    this.pilot.cancel()
    this.clear()
    if (on && !this.showing) this.turnForPilot()
  }
  private turnForPilot(): void {
    if (this.myTurn) this.turn()
    else if (!this.end) this.pilot.ponder(this.game)
  }

  /** Plays a move of this page (player, computer or autopilot). */
  private play(m: number): void {
    const n = this.game.moves.length
    const mine = this.game.turn === this.me
    if (this.mode.kind === 'online' && mine && !this.ev.send(n, m)) return
    this.show(m)
  }

  /** A move from the server: ours comes back as an echo, theirs is new. False: out of step, ask for the whole game. */
  receive(n: number, m: number, end: End | null): boolean {
    if (n < this.game.moves.length) {
      if (this.game.moves[n] !== m) return false
    } else if (n > this.game.moves.length || !this.show(m)) return false
    if (end) this.finish(end)
    return true
  }

  private show(m: number): boolean {
    const next = applyMove(this.game, m)
    if (!next) return false
    const e = effectOf(this.game.board, m)
    this.game = next
    this.clear()
    this.last = [...e.own, ...e.pushed].map((s) => s.to).filter((c) => c < CELLS)
    this.showing++
    const era = this.era
    this.ev.update()
    this.queue = this.queue
      .then(() => (this.alive && era === this.era ? this.stage.move(e) : undefined))
      .then(() => {
        if (era !== this.era) return
        this.showing--
        if (!this.alive) return
        if (next.result && this.mode.kind !== 'guide') this.finish(next.result)
        this.turn()
      })
    return true
  }

  finish(e: End): void {
    if (this.end) return
    this.end = e
    this.auto = false
    this.bot.cancel()
    this.pilot.cancel()
    this.clear()
    this.ev.update()
    // the last marble may still be falling
    void this.queue.then(() => this.stage.landed()).then(() => new Promise((ok) => setTimeout(ok, 250))).then(() => {
      if (!this.alive) return
      this.stage.setMarks([])
      // two players at one screen: somebody here has won
      this.stage.outcome(e.winner, this.mode.kind === 'local' || e.winner === this.me)
      this.ev.end(e)
    })
  }

  /** The server's whole game; rebuilt only where it differs from what stands here. */
  sync(layout: Layout, moves: readonly number[], end: End | null): void {
    const same = layout === this.game.layout && moves.length === this.game.moves.length && moves.every((m, i) => m === this.game.moves[i])
    if (!same) {
      const g = replay(layout, moves)
      if (!g) return
      this.game = g
      this.last = []
      clearTimeout(this.planTimer)
      this.planned = null
      this.pilot.cancel()
      this.rebuild()
    }
    if (end) this.finish(end)
    // also with nothing new: a move that could not be sent has to be made again
    else this.turn()
  }

  /** Takes back to this player's previous turn; with two players here the last move. Online the other player is asked first. */
  get canUndo(): boolean {
    if (this.mode.kind === 'local') return !this.end && this.game.moves.length > 0
    return this.mode.kind !== 'guide' && !this.end && !this.game.result && backBy(this.game.moves.length, this.me) > 0
  }
  undo(): void {
    if (!this.canUndo || this.mode.kind === 'online') return
    this.bot.cancel()
    this.pilot.cancel()
    const back = this.mode.kind === 'ai' ? backBy(this.game.moves.length, this.me) : 1
    this.game = replay(this.game.layout, this.game.moves.slice(0, -back))!
    this.last = []
    this.rebuild()
    this.turn()
  }
  private rebuild(): void {
    this.era++
    this.showing = 0
    this.queue = Promise.resolve()
    this.drag = null
    this.clear()
    this.stage.setBoard(this.game.board)
  }

  // ---- input ------------------------------------------------------------------------------------------------------

  private clear(): void {
    this.sel = []
    this.opts = []
    this.hover = null
    this.refresh()
  }
  private choose(sel: number[]): void {
    this.sel = sel
    this.opts = options(this.game.board, this.me, sel)
    this.hover = null
    this.ev.select()
    this.refresh()
  }
  private commit(o: Option): void {
    if (!this.ready || this.auto) return this.clear()
    if (this.ev.guide && !this.ev.guide(o.effect)) return this.clear()
    this.play(o.move)
  }

  private drag: { from: number; x: number; z: number; mode: 'line' | 'push'; moved: boolean } | null = null
  /** Returns true if the press belongs to the game (else it turns the camera). */
  down(p: { cell: number; x: number; z: number }): boolean {
    this.drag = null
    if (!this.ready || p.cell === OFF) return false
    const own = this.game.board[p.cell] === this.me
    if (!own) return optionAt(this.opts, this.sel, p.cell, p.x, p.z) !== null
    this.drag = { from: p.cell, x: p.x, z: p.z, mode: this.sel.includes(p.cell) ? 'push' : 'line', moved: false }
    return true
  }
  move(p: { cell: number; x: number; z: number }): void {
    const d = this.drag
    if (!d || !this.ready) return
    if (d.mode === 'line') {
      if (p.cell === OFF || (p.cell === d.from && !d.moved)) return
      d.moved = true
      const line = dragLine(this.game.board, this.me, d.from, p.cell)
      if (line.join() !== this.sel.join()) this.choose(line)
    } else {
      // pulling the chosen marbles in a direction
      const far = Math.hypot(p.x - d.x, p.z - d.z)
      if (far > 0.25) d.moved = true
      const m = this.sel.reduce((s, c) => ({ x: s.x + this.at(c).x / this.sel.length, z: s.z + this.at(c).z / this.sel.length }), { x: 0, z: 0 })
      this.preview(far > 0.5 ? nearest(this.opts, this.sel, m.x + p.x - d.x, m.z + p.z - d.z) : null)
    }
  }
  private at(c: number): { x: number; z: number } {
    return this.stage.cellPos(c)
  }
  up(p: { cell: number; x: number; z: number }): void {
    const d = this.drag
    this.drag = null
    if (!this.ready) return
    if (d?.mode === 'push' && d.moved) {
      if (this.hover) this.commit(this.hover)
      return
    }
    if (d?.moved) return
    this.tapCell(p)
  }
  cancelDrag(): void {
    this.drag = null
    this.preview(null)
  }
  private tapCell(p: { cell: number; x: number; z: number }): void {
    if (p.cell === OFF) return this.clear()
    if (this.game.board[p.cell] === this.me) return this.choose(tap(this.sel, p.cell, this.game.board, this.me))
    const o = optionAt(this.opts, this.sel, p.cell, p.x, p.z)
    if (o) this.commit(o)
    else this.clear()
  }
  over(p: { cell: number; x: number; z: number }): void {
    if (this.drag) return
    this.preview(this.ready && p.cell !== OFF ? optionAt(this.opts, this.sel, p.cell, p.x, p.z) : null)
  }
  private preview(o: Option | null): void {
    if (o === this.hover) return
    this.hover = o
    this.refresh()
  }

  /** Keyboard: moves the cursor, or with marbles chosen plays them in that direction. */
  key(action: 'enter' | 'escape' | { cursor: number } | { go: number }): void {
    if (action === 'escape') return this.clear()
    if (!this.ready) return
    if (action === 'enter') {
      if (this.cursor >= 0) this.tapCell({ cell: this.cursor, ...this.at(this.cursor) })
      return
    }
    if ('go' in action) {
      const o = this.opts.find((x) => x.dir === action.go)
      if (o) this.commit(o)
      return
    }
    if (this.cursor < 0) this.cursor = this.game.board.findIndex((v) => v === this.me)
    else this.cursor = this.stage.neighbour(this.cursor, action.cursor)
    this.preview(this.opts.find((o) => o.cells.includes(this.cursor)) ?? null)
    this.refresh()
  }

  private refresh(): void {
    const marks: Mark[] = this.last.map((cell) => ({ cell, kind: 'last' as const }))
    const tip = this.ready && !this.auto && this.hint?.game === this.game ? this.hint.effect : null
    if (tip) for (const s of tip.own) marks.push({ cell: s.from, kind: 'hint' }, { cell: s.to, kind: 'hint' })
    if (this.ready) {
      for (const o of this.opts) {
        const front = o.effect.own.at(-1)!.to
        if (o.effect.pushed.length) marks.push({ cell: front, kind: 'push' })
        else for (const cell of o.effect.inline ? [front] : o.cells) marks.push({ cell, kind: 'target' })
      }
      for (const cell of this.sel) marks.push({ cell, kind: 'select' })
      if (this.hover) for (const s of [...this.hover.effect.own, ...this.hover.effect.pushed]) marks.push({ cell: s.to, kind: this.hover.effect.pushed.length ? 'strike' : 'hover' })
      if (this.cursor >= 0) marks.push({ cell: this.cursor, kind: 'cursor' })
    }
    this.stage.setMarks(marks)
    const e = this.hover?.effect
    this.stage.setSelected(this.ready ? this.sel : [], e ? [...e.own, ...e.pushed].map((s) => s.from) : tip && !this.sel.length ? tip.own.map((s) => s.from) : [])
    // ghosts only where the way is free; a push shows by its red rings
    if (!e && tip && !this.sel.length) this.stage.setGhosts(tip.own.map((s) => s.to).filter((c) => c < CELLS && this.game.board[c] === 0), tip.pushed.length > 0)
    else this.stage.setGhosts(e && this.ready ? e.own.map((s) => s.to).filter((c) => c < CELLS && this.game.board[c] === 0) : [], !!e?.pushed.length)
  }
  get foe(): Color {
    return other(this.me)
  }
}
