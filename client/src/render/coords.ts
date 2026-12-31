import { CELLS, OFF, Q, R, DIRS } from '../../../shared/game/index.ts'

/** Cell spacing 1; rows run left to right, row A (black's home) lies nearest to the camera at yaw 0. */
export const ROW = Math.sqrt(3) / 2
export const MARBLE_R = 0.44
/** Radius of the bowls' sphere and of their rim: the marbles sit a little deeper than on a flat plate. */
export const BOWL_R = 0.5
export const BOWL_EDGE = 0.385
const BOWL_H = Math.sqrt(BOWL_R ** 2 - BOWL_EDGE ** 2)
export const BOWL_DEPTH = BOWL_R - BOWL_H
/** Height of a resting marble's centre above the plate. */
export const REST_Y = MARBLE_R - BOWL_DEPTH
/** The plate is a hexagon: half the distance between two flat sides. */
export const APOTHEM = 4.36
export const LAVA_Y = -15

export const X = new Float32Array(CELLS + 1)
export const Z = new Float32Array(CELLS + 1)
for (let c = 0; c < CELLS; c++) {
  X[c] = Q[c]! + R[c]! / 2
  Z[c] = R[c]! * ROW
}
/** Unit vectors of the six directions on the plate. */
export const VX = DIRS.map(([q, r]) => q + r / 2)
export const VZ = DIRS.map(([, r]) => r * ROW)

export function cellAtPoint(x: number, z: number, reach = 0.56): number {
  let best = OFF
  let d = reach * reach
  for (let c = 0; c < CELLS; c++) {
    const e = (X[c]! - x) ** 2 + (Z[c]! - z) ** 2
    if (e < d) {
      d = e
      best = c
    }
  }
  return best
}

/** Distance from the centre to the plate's edge at an angle, with rounded corners. */
export function edgeAt(theta: number, apothem = APOTHEM): number {
  // a high-order norm over the three pairs of sides: a hexagon whose corners are softened
  const p = 26
  let s = 0
  for (let k = 0; k < 3; k++) s += Math.abs(Math.cos(theta - Math.PI / 6 - (k * Math.PI) / 3)) ** p
  return apothem / s ** (1 / p)
}
