import * as THREE from 'three'
import { FXAAPass } from 'three/addons/postprocessing/FXAAPass.js'
import { cinemaLens } from './cinema.ts'
import { BokehPass } from 'three/addons/postprocessing/BokehPass.js'
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js'
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js'
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js'
import { ShaderPass } from 'three/addons/postprocessing/ShaderPass.js'
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js'
import { cellAt, CELLS, newGame, next, OFF, WHITE, type Color, type Effect } from '../../../shared/game/index.ts'
import { makeAbyss, type Abyss } from './abyss.ts'
import { makeBoard, type Board } from './board.ts'
import { Rig } from './camera.ts'
import { APOTHEM, BOWL_DEPTH, cellAtPoint, edgeAt, LAVA_Y, MARBLE_R, REST_Y, VX, VZ, X, Z } from './coords.ts'
import type { GroundData } from './ground.ts'
import { G, plunge, read } from './physics.ts'
import { shared } from './glsl.ts'
import { closeMarble, ghostMaterial, marbleGeometry, marbleMaterial, marblePositions, pearlSlots, type MarbleMat } from './marbles.ts'
import { cinemaRatio, CinemaScale, AutoQuality, firstGuess, QUALITY, type Quality, type QualitySetting } from './quality.ts'

interface Marble {
  mesh: THREE.Mesh<THREE.SphereGeometry, MarbleMat>
  color: Color
  cell: number
  lift: number
  tLift: number
  tGlow: number
  slot: number
}
type Job = (dt: number) => boolean

export type StageSound = { hit(strength: number, x: number): void; roll(x: number): void; tip(s: number, x: number): void; drop(s: number): void; splash(): void; erupt?(x: number): void; blurp(k: number, x: number): void; taunt?(fallen: Color): number }
export type Mark = { cell: number; kind: 'target' | 'push' | 'strike' | 'hover' | 'last' | 'select' | 'cursor' | 'hint' | 'good' }

const COLORS: Record<Mark['kind'], [number, number, number, number]> = {
  target: [1.0, 0.5, 0.12, 0.42],
  push: [1.0, 0.09, 0.03, 0.85],
  hover: [1.0, 0.72, 0.36, 1.15],
  strike: [1.0, 0.12, 0.03, 1.6],
  last: [0.55, 0.5, 0.48, 0.16],
  select: [1.0, 0.62, 0.25, 0.8],
  cursor: [0.75, 0.9, 1.0, 0.75],
  hint: [0.4, 0.82, 0.95, 0.8],
  good: [1.0, 0.72, 0.3, 0.95],
}
/**
 * Caps single glaring pixels (a lamp mirrored in polished stone), which the glow would blow up into a cloud, and drops
 * invalid ones (not a number): the glow would spread a single one over the whole picture and turn it black for a moment.
 */
const Limit = {
  name: 'Limit',
  uniforms: { tDiffuse: { value: null as THREE.Texture | null } },
  vertexShader: 'varying vec2 vUv; void main() { vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
  fragmentShader: 'uniform sampler2D tDiffuse; varying vec2 vUv; void main() { vec4 c = texture2D(tDiffuse, vUv); uvec3 b = floatBitsToUint(c.rgb) & 0x7f800000u; if (any(equal(b, uvec3(0x7f800000u)))) c = vec4(0.0, 0.0, 0.0, 1.0); float m = max(c.r, max(c.g, c.b)); c.rgb *= min(1.0, 3.2 / max(m, 1e-4)); gl_FragColor = c; }',
}
const Vignette = {
  name: 'Grade',
  uniforms: { tDiffuse: { value: null as THREE.Texture | null }, uAspect: { value: 1 }, uTime: shared.uTime, uDrama: { value: 0 }, uImpact: { value: 0 } },
  vertexShader: 'varying vec2 vUv; void main() { vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
  fragmentShader: /* glsl */ `uniform sampler2D tDiffuse; uniform float uAspect, uTime, uDrama, uImpact; varying vec2 vUv;
    void main() {
      vec2 toEdge = vUv - 0.5;
      float ca = uImpact * 0.0085 * dot(toEdge, toEdge);
      vec4 c = texture2D(tDiffuse, vUv);
      if (ca > 0.0001) {
        c.r = texture2D(tDiffuse, vUv + toEdge * ca).r;
        c.b = texture2D(tDiffuse, vUv - toEdge * ca).b;
      }
      vec2 d = toEdge * vec2(uAspect, 1.0) / max(uAspect, 1.0) * 2.0;
      float r = length(d);
      c.rgb *= 1.0 + uImpact * 0.24;
      c.rgb += vec3(0.28, 0.07, 0.01) * uImpact * smoothstep(0.2, 1.15, r);
      // Filmic color grade: luminance-neutral split-tone (obsidian-cool shadows, amber highlights) + creamy highlight roll-off
      float lum = dot(c.rgb, vec3(0.2126, 0.7152, 0.0722));
      vec3 split = mix(vec3(0.97, 0.99, 1.04), vec3(1.02, 1.0, 0.96), smoothstep(0.08, 0.65, lum));
      c.rgb *= split;
      c.rgb /= 1.0 + 0.14 * max(vec3(0.0), c.rgb - 0.75);
      c.rgb *= 1.0 - mix(0.5, 0.88, uDrama) * smoothstep(mix(0.45, 0.26, uDrama), 1.22, r);
      float bar = 0.048 * smoothstep(0.35, 1.0, uDrama);
      c.rgb *= smoothstep(bar, bar + 0.008, min(vUv.y, 1.0 - vUv.y));
      float g = fract(sin(dot(vUv * 913.7 + fract(uTime), vec2(12.9898, 78.233))) * 43758.5453) - 0.5;
      c.rgb += c.rgb * g * 0.045 + g * 0.0016;
      gl_FragColor = c;
    }`,
}

/** Speed at which a pushed-off marble rolls towards the rim. */
const ROLL = 1.2

export class Stage {
  readonly renderer: THREE.WebGLRenderer
  readonly scene = new THREE.Scene()
  readonly camera = new THREE.PerspectiveCamera(32, 1, 0.5, 260)
  readonly rig = new Rig(this.camera)
  private board!: Board
  private abyss!: Abyss
  private marbles: Marble[] = []
  private readonly fxTarget = Array.from({ length: CELLS }, () => new THREE.Vector4())
  private readonly ghosts: THREE.Mesh<THREE.SphereGeometry, THREE.ShaderMaterial>[] = []
  private readonly jobs = new Set<Job>()
  private readonly key = new THREE.SpotLight(0xffe6cc, 820, 60, 0.36, 0.7, 2)
  private readonly flash = new THREE.PointLight(0xff6a1e, 0, 60, 1.6)
  /** What the flash is heading for; it swells and dies away, it never jumps. */
  private blaze = 0
  private drama = 0
  private impact = 0
  /** What the blow is heading for: a picture brightened at once is seen as flicker. */
  private jolt = 0
  /** Halfway between the two, for both: the first picture of a blow changes hardly anything. */
  private readonly swell = { blaze: 0, jolt: 0 }
  private composer: EffectComposer | null = null
  private bokeh: BokehPass | null = null
  private bloom: UnrealBloomPass | null = null
  private grade: ShaderPass | null = null
  quality: Quality = QUALITY.high
  private scale: CinemaScale | null = null
  private lens: ShaderPass | null = null
  private auto: AutoQuality | null = null
  private last = 0
  private slowmo = 1
  private tSlow = 1
  private fireTarget = 1
  private coldTarget = 0
  reduced = matchMedia('(prefers-reduced-motion: reduce)').matches
  sound: StageSound | null = null
  /** Runs after every frame (labels that follow the scene, tests). */
  onFrame: (() => void) | null = null
  frames = 0
  /** The rock's photographs are loaded (or cannot be). */
  loaded = false
  /** Set by the picture tools: the clock stands still between their steps. */
  frozen = false

  /** Builds everything piece by piece; `tell` hears how far it is (0–1), `pause` lets the page breathe in between. */
  static async create(canvas: HTMLCanvasElement, quality: QualitySetting, from: { ground: Promise<GroundData>; photos: { crust: Promise<Blob>; basalt: Promise<Blob> } }, pause: () => Promise<void>, tell: (p: number, what?: 'rock' | 'fire' | 'load' | 'polish') => void): Promise<Stage> {
    const s = new Stage(canvas)
    tell(0.06, 'rock')
    await pause()
    s.board = makeBoard()
    marblePositions.value = s.board.marbles
    s.scene.add(s.board.group)
    await pause()
    s.abyss = await makeAbyss(from.photos, pause)
    s.scene.add(s.abyss.group)
    s.abyss.onBlurp = (k, x) => s.sound?.blurp(k, x)
    tell(0.16)
    await pause()
    s.light()
    await pause()
    s.setQuality(quality)
    addEventListener('resize', () => s.resize())
    tell(0.26, 'fire')
    await pause()
    await s.warmUp(from.ground, pause, tell)
    s.renderer.setAnimationLoop((t) => s.loop(t))
    return s
  }

  private constructor(canvas: HTMLCanvasElement) {
    const r = (this.renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' }))
    r.toneMapping = THREE.ACESFilmicToneMapping
    r.toneMappingExposure = 1.08
    r.shadowMap.enabled = true
    r.shadowMap.type = THREE.PCFShadowMap
    this.scene.fog = new THREE.FogExp2(0x090403, 0.0215)

    // asking for a shader's errors waits for its compilation: only while developing
    r.debug.checkShaderErrors = import.meta.env.DEV
  }

  private light(): void {
    const { key } = this
    // far enough out that its mirror image never lies on the plate, whichever side one plays from
    key.position.set(-14, 13, -8)
    key.angle = 0.33
    key.castShadow = true
    key.shadow.camera.near = 12.2
    key.shadow.camera.far = 29
    key.shadow.bias = -0.00035
    key.shadow.normalBias = 0.018
    key.shadow.radius = 4.5
    const rim = new THREE.DirectionalLight(0x7f9dff, 0.75)
    rim.position.set(9, 4, -9)
    const low = new THREE.HemisphereLight(0x10131f, 0x4a1505, 0.55)
    this.scene.add(key, key.target, rim, low, this.flash)
    this.scene.environment = this.makeEnvironment()

    for (let i = 0; i < 5; i++) {
      const g = new THREE.Mesh(marbleGeometry(), ghostMaterial())
      g.visible = false
      this.scene.add(g)
      this.ghosts.push(g)
    }
    // one marble of each kind always stays: when the last one of a colour goes, its shader would go with it
    for (const c of [1, 2] as Color[]) {
      const m = new THREE.Mesh(marbleGeometry(), marbleMaterial(c))
      m.visible = false
      m.castShadow = m.receiveShadow = true
      this.scene.add(m)
    }
  }

  /** Compiles and uploads everything before the first picture, so that neither it nor the first move stutters. */
  private async warmUp(ground: Promise<GroundData>, pause: () => Promise<void>, tell: (p: number, what?: 'load' | 'polish') => void): Promise<void> {
    const r = this.renderer
    const { sim } = this.abyss
    const prog = sim.program
    const empty = new THREE.Scene()
    this.rig.update(0.016, 0, innerWidth, innerHeight)
    // a program depends on what it draws into
    r.setRenderTarget(prog.target)
    r.compile(prog.mesh, this.camera, empty)
    r.setRenderTarget(this.composer?.readBuffer ?? null)
    r.compile(this.scene, this.camera)
    if (this.composer) {
      const quads = new THREE.Group()
      for (const p of this.composer.passes) {
        // the last pass decides by the kind of screen what it compiles: left to the first picture
        if (p instanceof OutputPass) continue
        for (const m of Object.values(p).flat()) if (m instanceof THREE.ShaderMaterial) quads.add(new THREE.Mesh(prog.mesh.geometry, m))
      }
      r.compile(quads, this.camera, empty)
    }
    r.setRenderTarget(null)
    await pause()
    const programs = (r.info.programs ?? []) as unknown as { isReady(): boolean }[]
    const waited = performance.now()
    for (;;) {
      const done = programs.filter((p) => p.isReady()).length
      tell(0.28 + (0.5 * done) / programs.length)
      if (done === programs.length || performance.now() - waited > 15_000) break
      await new Promise((ok) => setTimeout(ok, 12))
    }
    this.abyss.fill(await ground)
    tell(0.8, 'polish')
    for (let done = false; !done; await pause()) {
      done = sim.age(r, 6)
      tell(0.8 + 0.1 * sim.share)
    }
    // the bar moves while the photographs arrive; on a very slow line they may follow later
    const slow = setTimeout(() => tell(0.9, 'load'), 150)
    await Promise.race([this.abyss.ready, new Promise((ok) => setTimeout(ok, 12_000))])
    clearTimeout(slow)
    this.loaded = true
    for (const p of this.abyss.photos) {
      if (p.value) r.initTexture(p.value)
      await pause()
    }
    tell(0.96)
  }

  /** Procedural HDR volcanic cavern dome for PMREM: organic skylight opening, cool rim arch, burning magma horizon. */
  private makeEnvironment(): THREE.Texture {
    const s = new THREE.Scene()
    const dome = new THREE.Mesh(
      new THREE.SphereGeometry(18, 64, 32),
      new THREE.ShaderMaterial({
        side: THREE.BackSide,
        vertexShader: `varying vec3 vDir; void main() { vDir = normalize(position); gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`,
        fragmentShader: /* glsl */ `varying vec3 vDir;
          void main() {
            vec3 d = normalize(vDir);
            float an = atan(d.z, d.x);
            // Deep obsidian cavern roof
            vec3 c = vec3(0.005, 0.005, 0.009);
            // Tight organic overhead cavern skylight (clean specular on Onyx, never washes out dark bowls)
            vec3 keyD = normalize(vec3(-4.0, 7.5, -3.0));
            float kDot = max(0.0, dot(d, keyD));
            c += vec3(7.2, 5.8, 4.4) * pow(kDot, 36.0) + vec3(0.32, 0.25, 0.19) * pow(kDot, 12.0);
            // Restrained warm side reflection across the cavern
            vec3 fillD = normalize(vec3(7.0, 4.8, 3.0));
            c += vec3(1.6, 1.45, 1.3) * pow(max(0.0, dot(d, fillD)), 24.0);
            // Cool slate-blue rim arch behind the board to sculpt black Onyx edges
            vec3 rimD = normalize(vec3(3.0, 3.0, -9.0));
            float rimBand = pow(max(0.0, dot(d, rimD)), 16.0) * smoothstep(-0.08, 0.42, d.y);
            c += vec3(1.25, 1.95, 3.9) * rimBand;
            // Structured molten magma horizon band and glowing lava lake below
            float horiz = exp(-pow((d.y + 0.2) * 5.2, 2.0));
            float ripple = 0.72 + 0.35 * sin(an * 2.0 + 1.0) + 0.25 * sin(an * 5.0 - 0.6) + 0.14 * cos(an * 9.0);
            c += vec3(1.35, 0.27, 0.038) * horiz * max(0.0, ripple);
            float under = smoothstep(0.0, -0.68, d.y);
            c += vec3(0.38, 0.065, 0.01) * under * (0.85 + 0.2 * sin(an * 3.0 + d.y * 5.0));
            gl_FragColor = vec4(c, 1.0);
          }`,
      }),
    )
    s.add(dome)
    const p = new THREE.PMREMGenerator(this.renderer)
    const t = p.fromScene(s, 0.02).texture
    dome.geometry.dispose()
    dome.material.dispose()
    p.dispose()
    return t
  }

  // ---- quality ----------------------------------------------------------------------------------------------------

  setQuality(q: QualitySetting): void {
    if (q === 'auto') {
      this.auto = new AutoQuality(firstGuess(), (n) => this.apply(QUALITY[n]))
      this.apply(QUALITY[this.auto.level])
    } else {
      this.auto = null
      this.apply(QUALITY[q])
    }
  }

  private apply(q: Quality): void {
    this.quality = q
    this.key.shadow.mapSize.set(q.shadow, q.shadow)
    this.key.shadow.map?.dispose()
    this.key.shadow.map = null
    const cinema = q.name === 'cinematic'
    this.scale = cinema ? new CinemaScale() : null
    this.lens = null
    shared.uCinema.value = cinema ? 1 : 0
    this.abyss.setDensity(q.embers, cinema)
    for (const m of this.marbles) m.mesh.geometry = cinema && m.cell === OFF ? closeMarble() : marbleGeometry()
    for (const p of this.composer?.passes ?? []) p.dispose()
    this.composer?.dispose()
    this.composer = this.bokeh = this.bloom = this.grade = null
    if (q.bloom) {
      const target = new THREE.WebGLRenderTarget(4, 4, { type: THREE.HalfFloatType, samples: q.msaa })
      if (cinema) target.depthTexture = new THREE.DepthTexture(4, 4)
      const c = (this.composer = new EffectComposer(this.renderer, target))
      c.setPixelRatio(1)
      c.addPass(new RenderPass(this.scene, this.camera))
      if (q.dof && !cinema) c.addPass((this.bokeh = new BokehPass(this.scene, this.camera, { focus: 14, aperture: 0.00055, maxblur: 0.0055 })))
      c.addPass(cinema ? (this.lens = cinemaLens()) : new ShaderPass(Limit))
      c.addPass((this.bloom = new UnrealBloomPass(new THREE.Vector2(4, 4), 0.3, 0.55, 0.62)))
      // a soft threshold: with a hard one whole patches of lava switch their halo on and off as they breathe
      ;(this.bloom.highPassUniforms as Record<string, THREE.IUniform>).smoothWidth!.value = 0.95
      // what touches the frame would be smeared outwards without end, and its halo vanish at once when it leaves the picture
      const bright = this.bloom.materialHighPassFilter
      bright.fragmentShader = bright.fragmentShader.replace(/\}\s*$/, 'vec2 rim = smoothstep(vec2(0.0), vec2(0.05), min(vUv, 1.0 - vUv)); gl_FragColor.rgb *= rim.x * rim.y; }')
      c.addPass((this.grade = new ShaderPass(Vignette)))
      if (cinema) c.addPass(new FXAAPass())
      c.addPass(new OutputPass())
    }
    this.resize()
  }

  resize(): void {
    if (this.scale) this.scale = new CinemaScale()
    this.sizeBuffers()
  }

  private sizeBuffers(): void {
    const w = innerWidth
    const h = innerHeight
    const ratio = this.scale ? cinemaRatio(w, h, devicePixelRatio || 1, this.scale.scale) : Math.min(devicePixelRatio || 1, this.quality.ratio)
    this.renderer.setDrawingBufferSize(w, h, ratio)
    // Keep render targets on whole pixels, including fractional browser zoom.
    this.composer?.setSize(Math.floor(w * ratio), Math.floor(h * ratio))
    // the glow needs no fine picture: half the pixels, the same look
    this.bloom?.setSize((w * ratio) / 2, (h * ratio) / 2)
    if (this.grade) this.grade.uniforms.uAspect!.value = w / h
    const px = h * ratio
    this.abyss.group.traverse((o) => {
      const u = ((o as THREE.Points).material as THREE.ShaderMaterial | undefined)?.uniforms?.uPx
      if (u) u.value = px
    })
  }

  // ---- marbles ----------------------------------------------------------------------------------------------------

  /** Puts the marbles where the position says, at once. */
  setBoard(b: Uint8Array): void {
    this.sweep?.()
    this.jobs.clear()
    shared.uFloat.value.z = 0
    this.blaze = 0
    this.falling = 1
    this.land()
    this.tSlow = this.slowmo = 1
    this.fireTarget = 1
    this.coldTarget = 0
    this.rig.focus(null)
    for (const m of this.marbles) {
      this.scene.remove(m.mesh)
      m.mesh.material.dispose()
    }
    this.marbles = []
    let k = 1
    for (let c = 0; c < CELLS; c++) {
      if (!b[c]) continue
      const color = b[c] as Color
      pearlSlots.value[k - 1] = color === WHITE ? 1 : 0
      const mesh = new THREE.Mesh(marbleGeometry(), marbleMaterial(color))
      mesh.castShadow = true
      mesh.receiveShadow = true
      mesh.position.set(X[c]!, REST_Y, Z[c]!)
      mesh.quaternion.setFromEuler(new THREE.Euler(k * 1.7, k * 2.9, k * 0.8))
      this.scene.add(mesh)
      this.marbles.push({ mesh, color, cell: c, lift: 0, tLift: 0, tGlow: 0, slot: k - 1 })
      k++
    }
  }

  /** The board behind the menu: a game in full swing. */
  showcase(): void {
    const g = newGame()
    const b = g.board.slice()
    b.fill(0)
    const put = (cells: string, c: Color) => cells.split(' ').forEach((n) => (b[cellAt(Number(n[1]) - 5, 4 - 'ABCDEFGHI'.indexOf(n[0]!))] = c))
    put('E5 E6 D4 D5 F6 F7 C4 D6 E4 G7 C3', 1)
    put('E7 E8 F8 G6 H7 G8 D7 C5 F5 B3 H8 B4', 2)
    this.setBoard(b)
    this.setMarks([])
    this.setGhosts([])
  }

  /** Hides marbles before `intro()` so an active vocal can finish over the clean board before stones rain down. */
  hideMarbles(): void {
    if (this.reduced) return
    for (const m of this.marbles) m.mesh.visible = false
  }

  /** The marbles drop in one after another at the start of a game. */
  intro(): void {
    if (this.reduced) {
      for (const m of this.marbles) m.mesh.visible = true
      return
    }
    let lastHitAt = 0
    this.marbles.forEach((m, i) => {
      const y0 = 5 + (i % 7) * 0.35
      let t = -((X[m.cell]! + 5) * 0.045 + (m.color === 1 ? 0 : 0.12))
      m.mesh.position.y = y0
      m.mesh.visible = false
      let landed = false
      this.jobs.add((dt) => {
        t += dt
        if (t < 0) return true
        m.mesh.visible = true
        const y = y0 - 0.5 * 26 * t * t
        if (y > REST_Y && !landed) {
          m.mesh.position.y = y
          return true
        }
        if (!landed) {
          landed = true
          t = 0
          const now = performance.now()
          if (now - lastHitAt >= 48) {
            lastHitAt = now
            this.sound?.hit(0.22, X[m.cell]! / 5)
          }
          if (i % 5 === 0) this.board.pulse(X[m.cell]!, Z[m.cell]!, 0.5)
        }
        m.mesh.position.y = REST_Y + Math.abs(Math.sin(t * 16)) * 0.16 * Math.exp(-t * 9)
        return t < 0.6
      })
    })
  }

  /** Marbles of one colour drop in, in the order of their cells (the instructions set up the board). */
  deal(color: Color, gap = 0.09): void {
    let i = 0
    for (const m of [...this.marbles].sort((a, b) => a.cell - b.cell)) {
      if (m.color !== color || m.cell >= CELLS) continue
      m.mesh.visible = false
      let t = -0.05 - i++ * gap
      let landed = false
      this.jobs.add((dt) => {
        t += dt
        if (t < 0) return true
        m.mesh.visible = true
        const y = 3.4 - 13 * t * t
        if (!landed && y > REST_Y) {
          m.mesh.position.y = y
          return true
        }
        if (!landed) {
          landed = true
          t = 0
          this.sound?.hit(0.3, X[m.cell]! / 5)
          this.board.pulse(X[m.cell]!, Z[m.cell]!, 0.3)
        }
        m.mesh.position.y = REST_Y + Math.abs(Math.sin(t * 16)) * 0.16 * Math.exp(-t * 9)
        return t < 0.6
      })
    }
  }
  hide(color: Color): void {
    for (const m of this.marbles) if (m.color === color) m.mesh.visible = false
  }
  /** Marbles that try to move and cannot: they lean in, knock, and roll back. */
  nudge(cells: readonly number[], dir: number): void {
    const dx = VX[dir]!
    const dz = VZ[dir]!
    const axis = new THREE.Vector3(dz, 0, -dx)
    const q = new THREE.Quaternion()
    this.marbles.filter((m) => cells.includes(m.cell)).forEach((m) => {
      let t = 0
      let p0 = 0
      let knocked = false
      this.jobs.add((dt) => {
        t += dt
        const p = t < 0.75 ? 0.13 * Math.abs(Math.sin((t / 0.75) * Math.PI * 2)) : 0
        m.mesh.position.x = X[m.cell]! + dx * p
        m.mesh.position.z = Z[m.cell]! + dz * p
        m.mesh.quaternion.premultiply(q.setFromAxisAngle(axis, (p - p0) / MARBLE_R))
        p0 = p
        if (!knocked && t > 0.16) {
          knocked = true
          if (m.cell === cells.at(-1)) this.sound?.hit(0.5, X[m.cell]! / 5)
        }
        return t < 0.75
      })
    })
  }
  wave(cell: number, strength = 1): void {
    this.board.pulse(X[cell]!, Z[cell]!, strength)
  }

  /** Height of a rolling marble's centre: down in a bowl, up on the ridge between two. */
  private static ride(p: number): number {
    return REST_Y + (BOWL_DEPTH + 0.0) * Math.sin(Math.PI * p) ** 2 * 0.92
  }

  /** Plays a move; resolves when the board is at rest again and, after a capture, the camera is back. */
  move(e: Effect): Promise<void> {
    const at = new Map(this.marbles.map((m) => [m.cell, m]))
    const steps = [...e.own, ...e.pushed].map((s) => ({ ...s, m: at.get(s.from)! })).filter((s) => s.m)
    const dx = VX[e.dir]!
    const dz = VZ[e.dir]!
    const axis = new THREE.Vector3(dz, 0, -dx)
    const pushed = e.pushed.length
    const T = this.reduced ? 0.3 : pushed ? 0.52 : 0.42
    const own = e.own.length
    const heavy = pushed ? 1 : 0.35
    if (e.captured && !this.reduced) {
      const f = steps.at(-1)!
      this.rig.focus(new THREE.Vector3(X[f.from]! + dx, 0, Z[f.from]! + dz), innerWidth < innerHeight ? 0.03 : 0.12)
    }
    return new Promise((done) => {
      let left = steps.length
      const finish = () => {
        if (--left === 0) done()
      }
      this.sound?.roll(X[steps[0]!.from]! / 5)
      steps.forEach((s, i) => {
        const { m } = s
        const foe = i >= own
        const falls = s.to === OFF
        // the column closes up first, then the push runs through it marble by marble
        const delay = e.inline ? (foe ? 0.07 + (i - own) * 0.035 : i * 0.012) : i * 0.03
        let t = -delay
        let p0 = 0
        let struck = false
        const x0 = X[s.from]!
        const z0 = Z[s.from]!
        m.cell = s.to
        m.tLift = 0
        m.tGlow = 0
        const q = new THREE.Quaternion()
        this.jobs.add((dt) => {
          t += dt
          if (t < 0) return true
          if (!struck) {
            struck = true
            if (foe) {
              this.sound?.hit(1, x0 / 5)
              const hx = x0 - dx * 0.5
              const hz = z0 - dz * 0.5
              this.board.pulse(hx, hz, 1)
              this.abyss.burst(new THREE.Vector3(hx, REST_Y + 0.1, hz), 16, 2.2, 1.05)
              if (!this.reduced) this.abyss.dust(hx, REST_Y + 0.05, hz, 1)
              this.rig.shake = this.reduced ? 0 : Math.max(this.rig.shake, 0.35)
            }
            if (!falls) this.board.track(x0, z0, X[s.to]!, Z[s.to]!, foe ? 1 : 0.42)
            else this.board.track(x0, z0, x0 + dx * 0.7, z0 + dz * 0.7, 1)
          }
          const u = Math.min(1, t / T)
          // a push starts hard and is braked by the bowl; a plain move starts softly
          const p = foe ? 1 - (1 - u) ** 2.4 : u * u * (3 - 2 * u)
          // where the push has slowed to a roll, physics takes over with exactly this speed
          const v = (2.4 * (1 - u) ** 1.4) / T
          const d = p - p0
          p0 = p
          m.mesh.position.set(x0 + dx * p, falls ? REST_Y + BOWL_DEPTH * Math.min(1, p * 2) : Stage.ride(p) + m.lift * (1 - p), z0 + dz * p)
          m.mesh.quaternion.premultiply(q.setFromAxisAngle(axis, d / MARBLE_R))
          if (falls && v <= ROLL) {
            this.fall(m, { x: dx, z: dz }, v, finish)
            return false
          }
          if (u < 1) return true
          m.mesh.position.set(X[s.to]!, REST_Y, Z[s.to]!)
          this.sound?.hit(0.22 * heavy + 0.08, X[s.to]! / 5)
          if (i === 0) this.board.pulse(X[s.to]!, Z[s.to]!, 0.25 + 0.2 * heavy)
          finish()
          return false
        })
      })
    })
  }

  /**
   * Over the edge. The path is known from the start (physics.ts); this plays it: time runs slowly while the marble tips
   * and while the lake bursts, the camera watches from the side, falls with it and stays for what comes out of the melt.
   * `done` when the board has the player's attention again.
   */
  private fall(m: Marble, dir: { x: number; z: number }, speed: number, done: () => void): void {
    const p = m.mesh.position
    if (this.scale) m.mesh.geometry = closeMarble()
    const track = plunge(p.x, p.z, dir.x * speed, dir.z * speed)
    const start = m.mesh.quaternion.clone()
    const turn = new THREE.Quaternion()
    const now: number[] = []
    const hit: number[] = []
    read(track, track.pos, 3, track.strikes, hit)
    const [hx, , hz] = hit as [number, number, number]
    this.abyss.attend(hx, hz)
    this.falling++
    this.sweep?.()
    const grand = !this.reduced && !this.rig.menu
    const { out, tips, leaves, strikes } = track
    // beside the rim, on the side the camera is on anyway
    const eye = this.camera.position
    const side = (eye.x - p.x) * -out.z + (eye.z - p.z) * out.x < 0 ? -1 : 1
    const tx = -out.z * side
    const tz = out.x * side
    const narrow = innerWidth < innerHeight ? 1.25 : 1
    const shot = this.rig.shot
    const at = new THREE.Vector3()
    const look = new THREE.Vector3()
    let over = false
    const end = () => {
      if (over) return
      over = true
      this.sweep = null
      shot.on = false
      this.abyss.rush.value = 0
      this.tSlow = 1
      this.rig.focus(null)
      this.land()
      done()
    }
    this.sweep = end
    const S = THREE.MathUtils.smoothstep
    /** 0 above `from`, 1 below `to` (smoothstep itself does not work downwards). */
    const down = (y: number, from: number, to: number) => 1 - S(y, to, from)
    // Dynamic pacing: once the marble leaves the rim, `taunt()` returns the spoken quote length so the extra time goes
    // into the dramatic slow-motion fall and splash impact — never into lingering on empty lava afterwards.
    const fallSim = Math.max(0.8, strikes - leaves)
    let airSlow = 0.42
    let splashExit = 0.95
    let eruptAt = 0.68
    const pace = (t: number): number => {
      if (!grand) return this.reduced ? 1 : t < leaves + 0.1 ? 0.45 : 1
      const tip = 1 - 0.86 * S(t, tips - 0.06, tips + 0.05) * (1 - S(t, leaves + 0.02, leaves + 0.36))
      const burst = 1 - 0.91 * S(t, strikes - 0.15, strikes - 0.02) * (1 - S(t, strikes + 0.07, strikes + 0.36))
      const jet = 1 - 0.44 * S(t, strikes + 0.24, strikes + 0.48) * (1 - S(t, strikes + 0.8, strikes + 1.05))
      const air = 1 - airSlow * S(t, leaves + 0.22, leaves + 0.5) * (1 - S(t, strikes - 0.55, strikes - 0.14))
      return Math.min(tip, burst, jet, t < strikes ? air : 1)
    }
    if (grand) this.sound?.tip(Math.max(0.3, (leaves - tips) / 0.24), p.x / 5)
    let t = 0
    let state = 0
    let trailAt = 0
    this.jobs.add((dt) => {
      t += dt
      read(track, track.pos, 3, t, now)
      p.set(now[0]!, now[1]!, now[2]!)
      read(track, track.turn, 4, t, now)
      m.mesh.quaternion.copy(start).premultiply(turn.set(now[0]!, now[1]!, now[2]!, now[3]!).normalize())
      const glow = m.mesh.material.glow
      const h = p.y - LAVA_Y
      if (!over) this.tSlow = this.slowmo = pace(t)
      if (state === 0 && t > leaves) {
        state = 1
        this.sound?.hit(0.16, p.x / 5)
        const spoken = this.sound?.taunt?.(m.color) ?? 0
        // Allocate speech time to the plunge + splash (~1.2–1.55 s real for splash & crown/jet); cap total show cleanly.
        const targetReal = grand ? THREE.MathUtils.clamp(spoken > 0 ? spoken + 0.2 : 2.8, 2.5, 5.4) : 1.5
        const splashReal = grand ? THREE.MathUtils.clamp(1.2 + (targetReal - 2.5) * 0.12, 1.2, 1.55) : 0.9
        const fallReal = grand ? THREE.MathUtils.clamp(targetReal - splashReal, 1.25, 3.85) : 1.5
        const airSpeed = THREE.MathUtils.clamp(fallSim / fallReal, 0.34, 0.92)
        airSlow = 1 - airSpeed
        splashExit = THREE.MathUtils.clamp(0.82 + (targetReal - 2.5) * 0.1, 0.82, 1.12)
        eruptAt = splashExit * 0.42
        this.sound?.drop(fallReal)
        if (!this.reduced) this.abyss.crumbs(p.x - out.x * 0.33, 0, p.z - out.z * 0.33, out.x, out.z)
      }
      if (state < 2) {
        // the glow of the lake grows on it as it comes nearer
        const near = 1 - S(h, 0.5, 10)
        glow.value = near * near * 0.85
        this.flash.position.set(p.x, LAVA_Y + 0.6, p.z)
        this.blaze = Math.max(this.blaze, near * near * 105)
        if (state === 1 && !this.reduced && p.y < -2.2 && t > trailAt) {
          trailAt = t + 0.08
          this.abyss.burst(p.clone(), 4, 2.4, 0.55)
        }
      }
      if (grand && !over) {
        // from the rim …
        const f = down(p.y, 0.1, -3.2)
        const g = down(p.y, -4, LAVA_Y + 1)
        // on the way down it hangs almost straight above the marble: beneath it the lake rushes up
        const dive = down(p.y, -0.8, -4.5) * (1 - down(p.y, -7, LAVA_Y + 2))
        const age = t - strikes
        // Brake just before impact, recoil dramatically with the molten crown & jet, then release right back to the board.
        const brake = S(age, -0.45, -0.055)
        const recoil = S(age, 0, 0.42)
        const orbit = 0.46 - 0.68 * recoil
        const radius = (3.9 - 2.8 * dive - 0.72 * brake + 2.95 * recoil) * narrow
        const wide = radius * Math.cos(orbit)
        const away = radius * Math.sin(orbit)
        const high = THREE.MathUtils.lerp(1.25, 3.3, f) * (1 - g) + 1.45 * narrow * g + 1.65 * dive
        const y = Math.max(p.y, LAVA_Y + 0.32) + high + 0.75 * recoil
        at.set(p.x + tx * wide + out.x * away, y, p.z + tz * wide + out.z * away)
        at.y = Math.max(at.y, this.abyss.floor(at.x, at.z) + 1.4)
        const target = 0.24 + 0.85 * S(age, 0, 0.32)
        look.set(p.x, Math.max(p.y, LAVA_Y + target), p.z)
        // the eye is never quite as quick as the ball
        const k = shot.on ? 1 - Math.exp(-dt * 16) : 1
        shot.at.lerp(at, k)
        shot.look.lerp(look, shot.on ? 1 - Math.exp(-dt * (22 + 35 * brake)) : 1)
        const flying = state === 1 ? down(p.y, -0.5, -6) : 0
        const ease = 1 - Math.exp(-dt * 6)
        shot.fov += (36 + 20 * flying * (1 - brake) + 8 * recoil - shot.fov) * (shot.on ? ease : 1)
        shot.roll += (side * 0.18 * dive - shot.roll) * (shot.on ? ease : 1)
        this.abyss.rush.value = state === 1 ? (t - leaves) * G * 1.45 : this.abyss.rush.value * Math.exp(-dt * 14)
        // the shaft trembles more and more
        if (state === 1) this.rig.shake = Math.max(this.rig.shake, 0.26 * flying)
        shot.on = true
      }
      if (state === 1 && t >= strikes) {
        state = 2
        // Use the actual velocity off the curved rim and the contact point between frames.
        read(track, track.pos, 3, strikes - 0.02, now)
        this.abyss.splash(hx, hz, (hx - now[0]!) / 0.02, (hz - now[2]!) / 0.02)
        this.sound?.splash()
        this.blaze = 340
        this.board.pulse(0, 0, 2.0)
        if (!this.reduced) {
          this.rig.shake = grand ? 1.55 : 0.7
          if (grand) this.jolt = 1
        }
      }
      if (state >= 2) {
        const age = t - strikes
        glow.value = 0.85 + 0.3 * S(age, 0, 1.4)
        m.mesh.material.coat.value = S(age, 0.02, 0.2) * (1 - 0.45 * S(age, 1, 1.8)) + 0.6 * S(age, 2, 2.9)
        shared.uFloat.value.set(p.x, p.z, S(age, 0.75, 1.1) * (1 - S(age, track.gone - strikes - 0.5, track.gone - strikes)))
        if (age > 1.1) this.abyss.simmer(p.x, p.z, 0.85 * (1 - S(age, 1.9, 3.1)))
        // Erupt right after the central jet so the fountain bursts as the camera sweeps back up
        if (state === 2 && age > eruptAt && !this.reduced) {
          state = 3
          // Vent behind the sinking marble so the fountain silhouettes it instead of hiding it.
          const back = grand ? 1.65 : 0
          this.abyss.erupt(p.x - tx * back + out.x * back * 0.34, p.z - tz * back + out.z * back * 0.34)
          this.sound?.erupt?.(p.x / 14)
          this.blaze = 125
          if (grand) {
            this.rig.shake = Math.max(this.rig.shake, 0.95)
            this.jolt = Math.max(this.jolt, 0.35)
          }
        }
        if (age > (grand ? splashExit : 0.75)) end()
      }
      if (t < track.gone) return true
      end()
      this.abyss.gulp(p.x, p.z)
      this.sound?.blurp(0.8, p.x / 14)
      this.scene.remove(m.mesh)
      m.mesh.material.dispose()
      this.marbles = this.marbles.filter((x) => x !== m)
      return false
    })
  }
  /** Ends the slow motion and brings the camera back at once (set while a marble falls). */
  private sweep: (() => void) | null = null
  skip(): boolean {
    if (!this.sweep) return false
    this.sweep()
    return true
  }
  private falling = 0
  private waiting: (() => void)[] = []
  private land(): void {
    this.falling = Math.max(0, this.falling - 1)
    if (!this.falling) for (const f of this.waiting.splice(0)) f()
  }
  /** Resolves when no marble is on its way down any more. */
  landed(): Promise<void> {
    return this.falling ? new Promise((ok) => this.waiting.push(ok)) : Promise.resolve()
  }

  // ---- marks ------------------------------------------------------------------------------------------------------

  setMarks(marks: readonly Mark[]): void {
    for (const f of this.fxTarget) f.w = 0
    const rank = { last: 0, target: 1, select: 2, push: 3, hint: 2.5, good: 1, hover: 4, strike: 5, cursor: 6 }
    for (const m of [...marks].sort((a, b) => rank[a.kind] - rank[b.kind])) if (m.cell < CELLS) this.fxTarget[m.cell]!.set(...COLORS[m.kind])
  }

  setSelected(cells: readonly number[], glow: readonly number[] = []): void {
    for (const m of this.marbles) {
      m.tLift = cells.includes(m.cell) ? 0.13 : 0
      m.tGlow = cells.includes(m.cell) ? 0.9 : glow.includes(m.cell) ? 0.35 : 0
    }
  }

  setGhosts(cells: readonly number[], hot = false): void {
    this.ghosts.forEach((g, i) => {
      const c = cells[i]
      g.userData.on = c !== undefined
      if (c === undefined) return
      g.position.set(X[c]!, REST_Y, Z[c]!)
      ;(g.material.uniforms.uColor!.value as THREE.Color).setRGB(1, hot ? 0.28 : 0.6, hot ? 0.1 : 0.25)
    })
  }

  // ---- picking ----------------------------------------------------------------------------------------------------

  private readonly ray = new THREE.Raycaster()
  private readonly plane = new THREE.Plane(new THREE.Vector3(0, 1, 0), 0)
  /** What lies under a screen point: the marble hit first, else the cell; and the point on the plate. */
  pick(px: number, py: number): { cell: number; x: number; z: number } {
    this.ray.setFromCamera(new THREE.Vector2((px / innerWidth) * 2 - 1, 1 - (py / innerHeight) * 2), this.camera)
    const p = new THREE.Vector3()
    let best: { cell: number; d: number } | null = null
    for (const m of this.marbles) {
      if (m.cell >= CELLS) continue
      const s = new THREE.Sphere(m.mesh.position, MARBLE_R * 1.08)
      if (this.ray.ray.intersectSphere(s, p)) {
        const d = p.distanceTo(this.camera.position)
        if (!best || d < best.d) best = { cell: m.cell, d }
      }
    }
    if (!this.ray.ray.intersectPlane(this.plane, p)) return { cell: OFF, x: 99, z: 99 }
    return { cell: best?.cell ?? cellAtPoint(p.x, p.z), x: p.x, z: p.z }
  }
  /** Screen position of a cell (the guide's finger, the tests). */
  screen(cell: number): { x: number; y: number } {
    const v = new THREE.Vector3(X[cell]!, REST_Y, Z[cell]!).project(this.camera)
    return { x: ((v.x + 1) / 2) * innerWidth, y: ((1 - v.y) / 2) * innerHeight }
  }
  cellPos(cell: number): { x: number; z: number } {
    return { x: X[cell]!, z: Z[cell]! }
  }
  /** The neighbouring cell in a screen direction; the cell itself at the rim. */
  neighbour(cell: number, angle: number): number {
    const n = next(cell, this.directionAt(angle))
    return n === OFF ? cell : n
  }
  /** The board direction (0–5) that points most nearly to a screen angle (0 = right, counter-clockwise). */
  directionAt(angle: number): number {
    let best = 0
    let top = -9
    const a = this.screen(30)
    for (let d = 0; d < 6; d++) {
      const v = new THREE.Vector3(X[30]! + VX[d]!, REST_Y, Z[30]! + VZ[d]!).project(this.camera)
      const sx = ((v.x + 1) / 2) * innerWidth - a.x
      const sy = a.y - ((1 - v.y) / 2) * innerHeight
      const s = (sx * Math.cos(angle) + sy * Math.sin(angle)) / Math.hypot(sx, sy)
      if (s > top) {
        top = s
        best = d
      }
    }
    return best
  }

  // ---- the end ----------------------------------------------------------------------------------------------------

  /** Victory: fire rises and the winner's marbles float. Defeat: the fire goes out. */
  outcome(winner: Color | null, mine: boolean): void {
    if (winner === null) {
      this.fireTarget = 0.55
      return
    }
    this.fireTarget = mine ? 1.22 : 0.22
    this.coldTarget = mine ? 0 : 0.85
    if (mine) for (let i = 0; i < 5; i++) setTimeout(() => {
      this.board.pulse(0, 0, 0.8)
      this.abyss.burst(new THREE.Vector3((Math.random() - 0.5) * 7, 0.4, (Math.random() - 0.5) * 6), 55, 5, 1.7)
    }, i * 420)
    if (this.reduced) return
    for (const m of this.marbles) {
      if (m.color !== winner || m.cell >= CELLS) continue
      let t = -Math.hypot(X[m.cell]!, Z[m.cell]!) * 0.12 - 0.2
      const x0 = X[m.cell]!
      const z0 = Z[m.cell]!
      const q = new THREE.Quaternion()
      const ax = new THREE.Vector3(z0 + 0.1, 0.6, -x0).normalize()
      this.jobs.add((dt) => {
        t += dt
        if (t < 0) return true
        const k = 1 - Math.exp(-t * 0.9)
        m.mesh.position.set(x0, REST_Y + k * (0.75 + 0.3 * Math.sin(t * 1.3 + x0 + z0)), z0)
        m.mesh.quaternion.premultiply(q.setFromAxisAngle(ax, dt * 0.7 * k))
        m.tGlow = k * (mine ? 0.45 : 0.25)
        return true
      })
    }
  }

  // ---- frame ------------------------------------------------------------------------------------------------------

  private loop(now: number): void {
    const ms = this.last ? now - this.last : 16
    this.last = now
    if (this.frozen) return
    // never in the middle of a fall: the change would be seen
    if (!this.sweep) this.auto?.frame(ms)
    if (!this.sweep && this.rig.mix === 0 && this.scale?.frame(ms, !this.rig.menu)) this.sizeBuffers()
    this.step(Math.min(0.05, ms / 1000))
    this.draw()
  }

  /** Advances the scene by `real` seconds. */
  step(real: number): void {
    this.slowmo += (this.tSlow - this.slowmo) * (1 - Math.exp(-real * 9))
    const dt = real * this.slowmo
    shared.uTime.value += dt
    shared.uFire.value += (this.fireTarget - shared.uFire.value) * (1 - Math.exp(-real * 1.6))
    shared.uCold.value += (this.coldTarget - shared.uCold.value) * (1 - Math.exp(-real * 1.2))
    for (const j of [...this.jobs]) if (!j(dt)) this.jobs.delete(j)
    const k = 1 - Math.exp(-real * 14)
    for (const v of this.board.marbles) v.w = 0
    for (const m of this.marbles) {
      const before = m.lift
      m.lift += (m.tLift - m.lift) * k
      if (m.cell < CELLS) {
        if (Math.abs(m.lift - before) > 1e-5 || m.tLift) m.mesh.position.y += m.lift - before
        const g = m.mesh.material.glow
        g.value += (m.tGlow - g.value) * k
      }
      this.board.marbles[m.slot]!.set(m.mesh.position.x, m.mesh.position.y, m.mesh.position.z, m.mesh.visible ? 1 : 0)
    }
    this.board.fx.forEach((f, i) => {
      const t = this.fxTarget[i]!
      if (t.w > 0) {
        if (f.w < 0.02) f.set(t.x, t.y, t.z, f.w)
        f.x += (t.x - f.x) * k
        f.y += (t.y - f.y) * k
        f.z += (t.z - f.z) * k
      }
      f.w += (t.w - f.w) * k
    })
    for (const g of this.ghosts) {
      const u = g.material.uniforms.uAlpha!
      u.value += ((g.userData.on ? 1 : 0) - u.value) * k
      g.visible = u.value > 0.01
    }
    this.scene.environmentIntensity = 1 - 0.45 * shared.uCold.value
    const soft = 1 - Math.exp(-real * 18)
    this.swell.blaze += (this.blaze - this.swell.blaze) * soft
    this.swell.jolt += (this.jolt - this.swell.jolt) * soft
    this.flash.intensity += (this.swell.blaze - this.flash.intensity) * soft
    this.blaze *= Math.exp(-real * 2.1)
    this.impact += (this.swell.jolt - this.impact) * (1 - Math.exp(-real * 10))
    this.jolt *= Math.exp(-real * 3)
    this.drama += ((this.rig.shot.on ? 1 : 0) - this.drama) * (1 - Math.exp(-real * 2.5))
    if (this.bloom) this.bloom.strength = 0.3 + this.impact * 0.52
    if (this.grade) {
      this.grade.uniforms.uDrama!.value = this.drama
      this.grade.uniforms.uImpact!.value = this.impact
    }
    this.abyss.update(dt, this.renderer)
    ;(this.scene.fog as THREE.FogExp2).density = 0.0215 * Math.min(1, 15 / this.rig.distance)
    this.rig.update(real, shared.uTime.value, innerWidth, innerHeight)
  }

  draw(): void {
    if (this.bokeh) {
      // the blur comes and goes softly, and lies behind and before what the camera looks at
      const k = this.rig.menu ? 1 : THREE.MathUtils.smoothstep(this.rig.mix, 0.3, 1)
      const u = this.bokeh.uniforms as Record<string, THREE.IUniform>
      this.bokeh.enabled = k > 0 && !this.reduced
      u.aperture!.value = 0.00055 * k
      u.maxblur!.value = 0.0055 * k
      u.focus!.value = THREE.MathUtils.lerp(this.rig.distance - 0.5, this.camera.position.distanceTo(this.rig.shot.look), this.rig.menu ? 0 : k)
    }
    if (this.lens && this.composer) {
      const u = this.lens.uniforms
      const k = this.rig.menu ? 1 : THREE.MathUtils.smoothstep(this.rig.mix, 0.3, 1)
      this.camera.updateMatrixWorld()
      u.uInverse!.value.multiplyMatrices(this.camera.matrixWorld, this.camera.projectionMatrixInverse)
      u.tDepth!.value = this.composer.readBuffer.depthTexture
      u.uAmount!.value = this.reduced ? 0 : k
      u.uTime!.value = shared.uTime.value
      u.uFocus!.value = this.rig.menu ? this.rig.distance - 0.5 : this.camera.position.distanceTo(this.rig.shot.look)
    }
    if (this.composer) this.composer.render()
    else this.renderer.render(this.scene, this.camera)
    this.frames++
    this.onFrame?.()
  }

  get busy(): boolean {
    return this.jobs.size > 0 || this.rig.mix > 0.01
  }
}
