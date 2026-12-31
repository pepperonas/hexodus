import { createHash } from 'node:crypto'
import { readdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join, relative, resolve } from 'node:path'
import type { Plugin } from 'vite'

/** Fetched by other sites, crawlers, or lazily on demand, never precached at install time. */
const NOT_GAME = /^(og\.jpg|robots\.txt|sitemap\.xml|sw\.js|voices\/)|\.(map|br)$/

/** Puts the list of this build's files, and a version made from their content, into the service worker. */
export function injectPrecache(source: string, files: { name: string; data: Buffer }[]): string {
  const list = files.filter((f) => !NOT_GAME.test(f.name)).sort((a, b) => (a.name < b.name ? -1 : 1))
  const h = createHash('sha256').update(source)
  for (const f of list) h.update(f.name).update('\0').update(f.data)
  return source.replace("'__VERSION__'", `'${h.digest('hex').slice(0, 12)}'`).replace('[] /* __PRECACHE__ */', JSON.stringify(list.map((f) => f.name)))
}

export function swPrecache(): Plugin {
  let out = ''
  return {
    name: 'sw-precache',
    apply: 'build',
    configResolved(c) {
      out = resolve(c.root, c.build.outDir)
    },
    closeBundle() {
      const names = readdirSync(out, { recursive: true, withFileTypes: true }).filter((e) => e.isFile()).map((e) => relative(out, join(e.parentPath, e.name)).split('\\').join('/'))
      const sw = join(out, 'sw.js')
      writeFileSync(sw, injectPrecache(readFileSync(sw, 'utf8'), names.map((name) => ({ name, data: readFileSync(join(out, name)) }))))
      console.log(`sw-precache: ${names.length} files`)
    },
  }
}
