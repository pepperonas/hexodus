import * as THREE from 'three'
import { LAVA_Y, MARBLE_R } from './coords.ts'
import type { Drops } from './fx.ts'

const sectors = 240
const rows = 24
const tau = 2 * Math.PI
const smooth = THREE.MathUtils.smoothstep

/** Cross section from the inside of the cavity, around the rolled lip and back into the lake. */
const profile = Array.from({ length: rows + 1 }, (_, i) => {
  const d = i - rows / 2
  const side = Math.sign(d)
  const angle = Math.min(1, Math.abs(d) / 4) * Math.PI / 2
  const h = 1 - Math.max(0, Math.abs(d) - 4) / 8
  return { h, roll: Math.cos(angle), width: side * Math.sin(angle), bend: Math.sin(Math.PI * h) }
})

/** A single moving surface supplies both the geometry and the initial conditions for shed drops. */
export class SplashSheet {
  readonly geometry = new THREE.PlaneGeometry(1, 1, sectors, rows)
  private readonly pos = this.geometry.getAttribute('position') as THREE.BufferAttribute
  private readonly columns = Array.from({ length: sectors + 1 }, (_, i) => {
    const a = i % sectors * tau / sectors
    return { a, x: Math.cos(a), z: Math.sin(a), speed: 0, rough: 0, finger: 0, release: 0, emit: false }
  })
  private readonly origin = new THREE.Vector3()
  private readonly drift = new THREE.Vector3()
  private readonly tip = new THREE.Vector3()
  private readonly velocity = new THREE.Vector3()

  constructor() {
    this.pos.setUsage(THREE.DynamicDrawUsage)
    const uv = this.geometry.getAttribute('uv')
    for (let i = 0; i < uv.count; i++) uv.setY(i, profile[Math.floor(i / (sectors + 1))]!.h)
  }

  /** Smooth the rolled rim, joining the two copies of the texture seam. */
  smoothNormals(): void {
    this.geometry.computeVertexNormals()
    const n = this.geometry.getAttribute('normal')
    for (let i = 0; i < n.count; i += sectors + 1) {
      const j = i + sectors
      const x = n.getX(i) + n.getX(j)
      const y = n.getY(i) + n.getY(j)
      const z = n.getZ(i) + n.getZ(j)
      const length = Math.hypot(x, y, z) || 1
      n.setXYZ(i, x / length, y / length, z / length)
      n.setXYZ(j, x / length, y / length, z / length)
    }
  }

  start(x: number, z: number, vx: number, vz: number): void {
    this.origin.set(x, LAVA_Y, z)
    this.drift.set(vx, 0, vz).multiplyScalar(0.52)
    const phase = Math.random() * tau
    const count = 12 + Math.floor(Math.random() * 5)
    const peaks = Array.from({ length: count }, (_, i) => ({
      angle: (i + 0.22 + 0.56 * Math.random()) * tau / count,
      release: 0.11 + Math.random() * 0.23,
      size: 0.45 + Math.random() * 0.55,
    }))
    for (const c of this.columns) {
      const peak = peaks[Math.floor(c.a * count / tau)]!
      const offset = (c.a - peak.angle) * count / tau
      c.finger = peak.size * Math.exp(-37 * offset * offset)
      c.release = peak.release
      c.emit = Math.abs(c.a - peak.angle) <= Math.PI / sectors
      c.rough = 0.53 * Math.sin(c.a * 9 + phase) + 0.31 * Math.sin(c.a * 27 - phase) + 0.16 * Math.cos(c.a * 43 + phase)
      c.speed = 3.85 + 0.43 * Math.sin(3 * c.a + phase) + 0.32 * Math.cos(7 * c.a - phase)
        + 0.16 * Math.sin(23 * c.a + phase) + 0.24 * (vx * c.x + vz * c.z)
    }
  }

  private lip(c: SplashSheet['columns'][number], t: number, to: THREE.Vector3): number {
    // The contact circle grows from a point to the equator before the sheet spreads freely.
    const depth = Math.min(MARBLE_R, 12 * t)
    const root = Math.sqrt(depth * (2 * MARBLE_R - depth)) + (1.05 + 0.21 * c.rough) * (Math.sqrt(t + 0.032) - Math.sqrt(0.032))
    const pull = smooth(t, 0.005, 0.115) * (1 - smooth(t, c.release, c.release + 0.18))
    const height = Math.max(-0.45, t * (c.speed + 2.45 * pull * c.finger - 4.9 * t))
    const radius = root + (1.1 + c.speed * 0.12 + c.finger * 0.58) * t
    to.set(c.x * radius, height, c.z * radius).addScaledVector(this.drift, t)
    return root
  }

  update(t: number, dt: number, drops: Pick<Drops, 'throw'>): void {
    const thickness = smooth(t, 0, 0.04) * (0.063 - 0.032 * smooth(t, 0.08, 0.52))
    const tip = this.tip
    for (let i = 0; i <= sectors; i++) {
      const c = this.columns[i]!
      const lipSize = thickness * (1 + 0.37 * c.rough + 0.4 * c.finger)
      const at = c.release
      if (c.emit && t >= at && i < sectors) {
        c.emit = false
        this.lip(c, at - 0.001, this.velocity)
        this.lip(c, at, tip)
        const v = this.velocity.sub(tip).multiplyScalar(-1000)
        // Advance only the fraction of this frame after separation.
        const late = Math.min(dt, t - at)
        tip.add(this.origin).addScaledVector(v, late)
        tip.y += lipSize - 4.9 * late * late
        v.y -= 9.8 * late
        const size = 0.048 + 0.066 * c.finger
        drops.throw(tip.x, tip.y, tip.z, v.x, v.y, v.z, size, 0.94)
        // A thinner thread follows the leading globule.
        for (let j = 1; j <= 2; j++) {
          const k = 1 - 0.12 * j
          drops.throw(tip.x, tip.y - j * size * 0.7, tip.z, v.x * k, v.y * k, v.z * k, size * (0.76 - j * 0.18), 1.01)
        }
      }
      const root = this.lip(c, t, tip)
      for (let j = 0; j <= rows; j++) {
        const { h, width, roll, bend } = profile[j]!
        const flare = h * h
        const half = lipSize * (0.43 + 0.57 * h ** 8 + 1.7 * (1 - h) ** 3)
        const r = root * (1 - flare) - 0.11 * bend + half * width
        this.pos.setXYZ(j * (sectors + 1) + i, c.x * r + tip.x * flare,
          (tip.y + 0.63) * h - 0.63 + lipSize * roll, c.z * r + tip.z * flare)
      }
    }
    this.pos.needsUpdate = true
  }
}
