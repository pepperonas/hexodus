import * as THREE from 'three'

const clamp = THREE.MathUtils.clamp
/** Orbits the board: yaw and tilt by dragging beside the marbles, distance by wheel or pinch; everything is damped. */
export class Rig {
  yaw = 0
  pitch = 0.98
  zoom = 1
  private tYaw = 0
  private tPitch = 0.98
  private tZoom = 1
  private home = 0
  /** Steeper in a tall window: there the width is short, and the height would lie idle. */
  private rest = 0.98
  private readonly look = new THREE.Vector3()
  private readonly tLook = new THREE.Vector3()
  menu = true
  private menuMix = 1
  shake = 0
  private readonly eye = new THREE.Vector3()
  /** Extra closeness while a marble falls. */
  dolly = 0
  private tDolly = 0
  distance = 14
  /** Space the interface takes, in px (the board is centred in what is left). */
  inset = { top: 0, bottom: 0, left: 0, right: 0 }
  private readonly shift = { x: 0, y: 0 }

  constructor(readonly camera: THREE.PerspectiveCamera) {}

  /** Faces the board from this player's side. */
  side(white: boolean, now = false): void {
    this.home = white ? Math.PI : 0
    this.tYaw = this.nearest(this.home)
    this.tPitch = this.rest
    this.tZoom = 1
    if (now) this.yaw = this.tYaw
  }
  /** Turns to this player's side and keeps tilt and closeness as they were chosen. */
  face(white: boolean): void {
    this.home = white ? Math.PI : 0
    this.tYaw = this.nearest(this.home)
  }
  private nearest(a: number): number {
    return a + Math.round((this.yaw - a) / (Math.PI * 2)) * Math.PI * 2
  }
  drag(dx: number, dy: number): void {
    this.tYaw -= dx * 0.0062
    this.tPitch = clamp(this.tPitch + dy * 0.005, 0.32, 1.5)
  }
  scale(k: number): void {
    this.tZoom = clamp(this.tZoom * k, 0.55, 1.5)
  }
  /** A view of one's own (the instructions): turn, tilt and closeness relative to the usual one. */
  pose(yaw: number, pitch = 0, zoom = 1): void {
    this.tYaw = this.nearest(this.home + yaw)
    this.tPitch = clamp(this.rest + pitch, 0.32, 1.5)
    this.tZoom = zoom
  }
  reset(): void {
    this.tYaw = this.nearest(this.home)
    this.tPitch = this.rest
    this.tZoom = 1
  }
  focus(p: THREE.Vector3 | null, amount = 0): void {
    this.tDolly = p ? amount : 0
    this.tLook.copy(p ?? new THREE.Vector3()).multiplyScalar(p ? 0.35 : 0)
  }

  /** A camera of its own for a great moment: where it stands and what it looks at; it takes over and gives back softly. */
  readonly shot = { on: false, at: new THREE.Vector3(), look: new THREE.Vector3(), fov: 36, roll: 0 }
  /** How far the shot has taken over, 0–1. */
  mix = 0

  /** Looks after something that falls: towards it and a step back, so that board and lake are both in the picture. */
  follow(p: THREE.Vector3): void {
    this.tDolly = -0.13
    // sideways only a little where a panel stands beside the board: it would slide under it
    const [rx, rz] = [Math.cos(this.yaw), -Math.sin(this.yaw)]
    const side = (p.x * rx + p.z * rz) * (this.menu || this.inset.left > 150 ? 0.36 : 0)
    this.tLook.set(p.x * 0.42 - rx * side, -4.2, p.z * 0.42 - rz * side)
  }

  update(dt: number, time: number, w: number, h: number): void {
    const k = 1 - Math.exp(-dt * 7)
    const rest = w < h ? 1.2 : 0.98
    if (rest !== this.rest) {
      if (this.tPitch === this.rest) this.tPitch = rest
      this.rest = rest
    }
    const slow = 1 - Math.exp(-dt * 2.6)
    this.menuMix += ((this.menu ? 1 : 0) - this.menuMix) * slow
    if (this.menu) this.tYaw = this.yaw + dt * 0.07 * (this.menuMix + 0.3)
    this.yaw += (this.tYaw - this.yaw) * (this.menu ? 1 : 1 - Math.exp(-dt * 5))
    this.pitch += (this.tPitch - this.pitch) * k
    this.zoom += (this.tZoom - this.zoom) * k
    this.dolly += (this.tDolly - this.dolly) * slow
    this.look.lerp(this.tLook, slow)
    const m = THREE.MathUtils.smootherstep(this.menuMix, 0, 1)

    // the free area of the screen decides how far away the board must be
    const fw = Math.max(80, w - this.inset.left - this.inset.right)
    const fh = Math.max(80, h - this.inset.top - this.inset.bottom)
    const tan = Math.tan(THREE.MathUtils.degToRad(16))
    const pitch = THREE.MathUtils.lerp(this.pitch, 0.5 + Math.sin(time * 0.11) * 0.05, m)
    const needW = (5.35 * h) / (tan * fw)
    const needH = ((4.7 * Math.sin(pitch) + 0.9) * h) / (tan * fh)
    // the near side of the board is closer to the eye and therefore larger
    this.distance = (Math.max(needW, needH) + 2.3 * Math.cos(pitch)) * THREE.MathUtils.lerp(this.zoom, 0.97, m) * (1 - this.dolly)
    const c = this.camera
    const s = this.shake
    this.shake *= Math.exp(-dt * 4.8)
    c.position.set(
      this.look.x + Math.sin(this.yaw) * Math.cos(pitch) * this.distance,
      this.look.y + Math.sin(pitch) * this.distance,
      this.look.z + Math.cos(this.yaw) * Math.cos(pitch) * this.distance,
    )
    c.lookAt(this.look.x, this.look.y - 0.1, this.look.z)
    this.mix = Math.min(1, Math.max(0, this.mix + (this.shot.on ? dt / 0.85 : -dt / 1.25)))
    let fov = 32
    if (this.mix > 0) {
      const e = THREE.MathUtils.smootherstep(this.mix, 0, 1)
      this.eye.set(this.look.x, this.look.y - 0.1, this.look.z).lerp(this.shot.look, e)
      c.position.lerp(this.shot.at, e)
      // from below the plate back up: in an arc round its edge, not through it
      const { at } = this.shot
      const deep = THREE.MathUtils.smoothstep(-at.y, 1, 6) * 4 * e * (1 - e) * 8.5
      const r = Math.hypot(at.x, at.z) || 1
      c.position.x += (at.x / r) * deep
      c.position.z += (at.z / r) * deep
      c.lookAt(this.eye)
      // a narrow window needs a wider lens to hold the same scene
      fov = THREE.MathUtils.lerp(32, this.shot.fov * (w < h ? 1.39 : 1), e)
      c.rotateZ(this.shot.roll * e)
    }
    if (c.fov !== fov) c.fov = fov
    if (s > 0.001) {
      c.position.x += Math.sin(time * 71) * s * 0.14
      c.position.y += Math.sin(time * 83 + 1) * s * 0.14
      c.rotateZ(Math.sin(time * 59 + 2) * s * 0.018)
    }
    this.shift.x += ((this.inset.right - this.inset.left) / 2 - this.shift.x) * k
    this.shift.y += ((this.inset.bottom - this.inset.top) / 2 - this.shift.y) * k
    c.aspect = w / h
    c.setViewOffset(w, h, this.shift.x, this.shift.y, w, h)
    c.updateProjectionMatrix()
  }
}
