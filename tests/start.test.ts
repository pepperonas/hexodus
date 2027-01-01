import { createHash } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { AFTER_COLUMNS, Ground, makeGround, Rng, SEED } from '../client/src/render/ground.ts'
import { bootScreen } from '../tools/boot-screen.ts'

const sum = (a: { buffer: ArrayBufferLike; byteOffset: number; byteLength: number }) => createHash('sha256').update(new Uint8Array(a.buffer, a.byteOffset, a.byteLength)).digest('hex').slice(0, 12)

describe('ground', () => {
  it('comes out the same as ever: a faster way of computing it must not move a stone', () => {
    const g = makeGround()
    // noise and shore are rounded to bytes; positions depend on the last bit of sin and cos, hence only their number
    expect([sum(g.noise), sum(g.shore)]).toEqual(['364ae952882f', '2ef8defa0abc'])
    expect(g.columns.pos.length / 3).toBe(239805)
    for (const k of ['nor', 'tan', 'tone'] as const) expect(g.columns[k].length).toBe(g.columns.pos.length)
  })
  it('hands the random numbers on where the columns leave off', () => {
    const g = new Ground(new Rng(SEED))
    g.columns()
    expect(g.rng.state).toBe(AFTER_COLUMNS)
  })
})
describe('loading screen', () => {
  it('stands in the page as a whole: 61 cells, the name as outlines, nothing the content policy forbids', () => {
    const s = bootScreen()
    expect(s.match(/<use /g)).toHaveLength(61)
    expect(s).toContain('role="progressbar"')
    expect(s).not.toMatch(/style=|<script|<style|NaN|undefined/)
    expect(s.length).toBeLessThan(9000)
  })
})
describe('version', () => {
  const SEMVER = /^(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)(?:-[0-9A-Za-z-]+(?:\.[0-9A-Za-z-]+)*)?(?:\+[0-9A-Za-z-]+(?:\.[0-9A-Za-z-]+)*)?$/
  it('follows SemVer 2.0.0 and stays in sync between package.json and package-lock.json', () => {
    const pkg = JSON.parse(readFileSync('package.json', 'utf8')) as { version: string }
    const lock = JSON.parse(readFileSync('package-lock.json', 'utf8')) as { version: string; packages: { '': { version: string } } }
    expect(pkg.version).toMatch(SEMVER)
    expect(lock.version).toBe(pkg.version)
    expect(lock.packages[''].version).toBe(pkg.version)
  })
})
