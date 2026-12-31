// Draws the app icons from one SVG: an ember-edged hexagon, the onyx marble pushing the pearl over its edge. Usage: npm run icons
import { writeFileSync, readFileSync } from 'node:fs'
import { launch } from '../e2e/browser.mjs'

const hex = (cx, cy, r) => Array.from({ length: 6 }, (_, k) => [cx + r * Math.sin((k * Math.PI) / 3), cy - r * Math.cos((k * Math.PI) / 3)].map((v) => v.toFixed(1)).join(',')).join(' ')
const defs = `<defs>
<linearGradient id="e" x1="0" y1="0" x2="0.35" y2="1"><stop offset="0" stop-color="#ffd59a"/><stop offset=".5" stop-color="#ff7a2f"/><stop offset="1" stop-color="#b5300a"/></linearGradient>
<linearGradient id="s" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#2b2225"/><stop offset="1" stop-color="#0c090b"/></linearGradient>
<radialGradient id="o" cx=".36" cy=".28" r=".8"><stop offset="0" stop-color="#fff"/><stop offset=".07" stop-color="#8d8594"/><stop offset=".26" stop-color="#2a252e"/><stop offset=".66" stop-color="#060507"/><stop offset="1" stop-color="#ff6a1e"/></radialGradient>
<radialGradient id="p" cx=".36" cy=".28" r=".8"><stop offset="0" stop-color="#fff"/><stop offset=".45" stop-color="#f6ebdc"/><stop offset=".8" stop-color="#dcb48c"/><stop offset="1" stop-color="#b0562a"/></radialGradient></defs>`
const mark = `<polygon points="${hex(256, 256, 236)}" fill="url(#e)" stroke="url(#e)" stroke-width="24" stroke-linejoin="round"/>
<polygon points="${hex(256, 256, 206)}" fill="url(#s)" stroke="url(#s)" stroke-width="16" stroke-linejoin="round"/>
<circle cx="190" cy="222" r="96" fill="url(#o)"/><circle cx="344" cy="310" r="80" fill="url(#p)"/>`
const svg = (inner, bg = '') => `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 512 512">${defs}${bg}${inner}</svg>`
const plain = svg(mark)
// phones cut their own shape: full-bleed ground, the mark inside the safe zone
const full = svg(`<g transform="translate(256 256) scale(.7) translate(-256 -256)">${mark}</g>`, '<rect width="512" height="512" fill="#140c0a"/>')
const out = 'client/public/'
writeFileSync(out + 'favicon.svg', plain)

const b = await launch()
const page = await b.newPage()
const png = async (src, size) => {
  await page.setViewportSize({ width: size, height: size })
  await page.setContent(`<style>*{margin:0}svg{display:block;width:${size}px;height:${size}px}</style>${src}`)
  return page.screenshot({ omitBackground: true })
}
for (const [f, src, size] of [['icon-180', full, 180], ['icon-192', plain, 192], ['icon-512', plain, 512], ['icon-maskable-512', full, 512]]) writeFileSync(`${out}${f}.png`, await png(src, size))
const imgs = []
for (const size of [16, 32, 48]) imgs.push({ size, png: await png(plain, size) })
await b.close()
const head = Buffer.alloc(6 + 16 * imgs.length)
head.writeUInt16LE(1, 2)
head.writeUInt16LE(imgs.length, 4)
let at = head.length
imgs.forEach((i, k) => {
  const e = 6 + 16 * k
  head[e] = head[e + 1] = i.size
  head.writeUInt16LE(1, e + 4)
  head.writeUInt16LE(32, e + 6)
  head.writeUInt32LE(i.png.length, e + 8)
  head.writeUInt32LE(at, e + 12)
  at += i.png.length
})
writeFileSync(out + 'favicon.ico', Buffer.concat([head, ...imgs.map((i) => i.png)]))
