import { makeGround } from './ground.ts'

const g = makeGround()
const c = g.columns
postMessage(g, { transfer: [g.noise.buffer, g.shore.buffer, c.pos.buffer, c.nor.buffer, c.tan.buffer, c.uv.buffer, c.tone.buffer] })
