// Self-play between two players, spread over processes. Usage: npm run arena -- <a> <b> [games] [jobs] [msScale]
// a, b: a level 1–5, "m" (autopilot, without thinking in the other's time), or "w:<json of weights>:<depth>".
import { spawn } from 'node:child_process'
import { cpus } from 'node:os'
import { chooseMove, MASTER, PLANS, Searcher, WEIGHTS, type Level, type Plan } from '../shared/ai/index.ts'
import { applyMove, BLACK, newGame, type Game } from '../shared/game/index.ts'

const [a = '5', b = '4', games = '20', jobs = String(Math.max(1, Math.floor(cpus().length / 2))), scale = '1', part] = process.argv.slice(2)

function player(spec: string): { s: Searcher; plan: Plan } {
  const m = /^w:(\{.*\}):(\d+)$/.exec(spec)
  if (m) return { s: new Searcher({ ...WEIGHTS, ...JSON.parse(m[1]!) }), plan: { kind: 'best', depth: Number(m[2]), ms: Infinity } }
  const plan: Plan = spec === 'm' ? { kind: 'best', ...MASTER } : { ...PLANS[Number(spec) as Level] }
  if (plan.kind === 'best') plan.ms *= Number(scale)
  return { s: new Searcher(), plan }
}

if (part === undefined) {
  const n = Number(jobs)
  const runs = Array.from({ length: n }, (_, i) => new Promise<string>((ok) => {
    const p = spawn(process.execPath, ['--experimental-transform-types', '--no-warnings', 'tools/arena.ts', a, b, games, jobs, scale, String(i)], { stdio: ['ignore', 'pipe', 'inherit'] })
    let out = ''
    p.stdout.on('data', (d) => (out += d))
    p.on('close', () => ok(out))
  }))
  const t = Date.now()
  const rows = (await Promise.all(runs)).flatMap((o) => o.trim().split('\n').filter(Boolean).map((l) => JSON.parse(l) as { r: number; plies: number; lost: number[] }))
  const w = rows.filter((x) => x.r === 1).length
  const d = rows.filter((x) => x.r === 0).length
  const avg = (f: (x: (typeof rows)[0]) => number) => (rows.reduce((s, x) => s + f(x), 0) / rows.length).toFixed(1)
  console.log(`${a} vs ${b}: +${w} =${d} -${rows.length - w - d}  score ${((100 * (w + d / 2)) / rows.length).toFixed(0)} %  plies ${avg((x) => x.plies)}  marbles taken ${avg((x) => x.lost[1]!)}:${avg((x) => x.lost[0]!)}  ${((Date.now() - t) / 1000).toFixed(0)} s`)
} else {
  for (let k = Number(part); k < Number(games); k += Number(jobs)) {
    const A = player(a)
    const B = player(b)
    const aBlack = k % 2 === 0
    let g: Game = newGame('daisy')
    while (!g.result) {
      const p = (g.turn === BLACK) === aBlack ? A : B
      g = applyMove(g, chooseMove(p.s, g, p.plan, Math.random))!
    }
    const win = g.result.winner
    console.log(JSON.stringify({ r: win === null ? 0 : (win === BLACK) === aBlack ? 1 : -1, plies: g.moves.length, lost: aBlack ? [g.lost[1], g.lost[2]] : [g.lost[2], g.lost[1]] }))
  }
}
