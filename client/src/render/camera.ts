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
  reset(): void {
    this.tYaw = this.nearest(this.home)
    this.tPitch = this.rest
    this.tZoom = 1
  }
  focus(p: THREE.Vector3 | null, amount = 0): void {
    this.tDolly = p ? amount : 0
    this.tLook.copy(p ?? new THREE.Vector3()).multiplyScalar(p ? 0.35 : 0)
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
    const tan = Math.tan(THREE.MathUtils.degToRad(this.camera.fov / 2))
    const pitch = THREE.MathUtils.lerp(this.pitch, 0.5 + Math.sin(time * 0.11) * 0.05, m)
    const needW = (5.35 * h) / (tan * fw)
    const needH = ((4.7 * Math.sin(pitch) + 0.9) * h) / (tan * fh)
    // the near side of the board is closer to the eye and therefore larger
    this.distance = (Math.max(needW, needH) + 2.3 * Math.cos(pitch)) * THREE.MathUtils.lerp(this.zoom, 0.97, m) * (1 - this.dolly)
    const c = this.camera
    const s = this.shake
    this.shake *= Math.exp(-dt * 6)
    c.position.set(
      this.look.x + Math.sin(this.yaw) * Math.cos(pitch) * this.distance,
      this.look.y + Math.sin(pitch) * this.distance,
      this.look.z + Math.cos(this.yaw) * Math.cos(pitch) * this.distance,
    )
    c.lookAt(this.look.x, this.look.y - 0.1, this.look.z)
    if (s > 0.001) {
      c.position.x += Math.sin(time * 71) * s * 0.12
      c.position.y += Math.sin(time * 83 + 1) * s * 0.12
    }
    this.shift.x += ((this.inset.right - this.inset.left) / 2 - this.shift.x) * k
    this.shift.y += ((this.inset.bottom - this.inset.top) / 2 - this.shift.y) * k
    c.aspect = w / h
    c.setViewOffset(w, h, this.shift.x, this.shift.y, w, h)
    c.updateProjectionMatrix()
  }
}
