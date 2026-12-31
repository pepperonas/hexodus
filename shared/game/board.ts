/** The board: 61 cells of a hexagon with edge 5, in axial coordinates (q, r); `OFF` stands for everything beyond the rim. */
export const RADIUS = 4
export const CELLS = 61
export const OFF = 61

export const EMPTY = 0
export const BLACK = 1
export const WHITE = 2
export type Color = 1 | 2
export const other = (c: Color): Color => (c === BLACK ? WHITE : BLACK)

/** Six directions counter-clockwise; `d + 3` is the opposite of `d`. Directions 0–2 double as the three line axes. */
export const DIRS: readonly (readonly [number, number])[] = [
  [1, 0],
  [1, -1],
  [0, -1],
  [-1, 0],
  [-1, 1],
  [0, 1],
]

export const Q = new Int8Array(CELLS)
export const R = new Int8Array(CELLS)
/** Distance from the centre, 0–4. */
export const RING = new Uint8Array(CELLS)
const byCoord = new Map<string, number>()

let n = 0
for (let r = -RADIUS; r <= RADIUS; r++) {
  for (let q = -RADIUS; q <= RADIUS; q++) {
    if (Math.abs(q + r) > RADIUS) continue
    Q[n] = q
    R[n] = r
    RING[n] = Math.max(Math.abs(q), Math.abs(r), Math.abs(q + r))
    byCoord.set(`${q},${r}`, n++)
  }
}

export const cellAt = (q: number, r: number): number => byCoord.get(`${q},${r}`) ?? OFF

/** NEXT[cell * 6 + dir]: the neighbour, or OFF. OFF's own neighbours are OFF, so walks never need a bounds check. */
export const NEXT = new Uint8Array((CELLS + 1) * 6).fill(OFF)
for (let c = 0; c < CELLS; c++) for (let d = 0; d < 6; d++) NEXT[c * 6 + d] = cellAt(Q[c]! + DIRS[d]![0], R[c]! + DIRS[d]![1])

export const next = (cell: number, dir: number): number => NEXT[cell * 6 + dir]!

/** Official notation: rows A (bottom) to I (top), diagonals 1 to 9. */
export const cellName = (c: number): string => 'ABCDEFGHI'[RADIUS - R[c]!]! + String(Q[c]! + RADIUS + 1)
