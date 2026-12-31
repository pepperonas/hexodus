import { readdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { brotliCompressSync, constants } from 'node:zlib'
import type { Plugin } from 'vite'

/** Writes a tightly packed copy next to every script and stylesheet; the server hands it out (server/index.ts). */
export function compress(): Plugin {
  let out = ''
  return {
    name: 'compress',
    apply: 'build',
    configResolved(c) {
      out = resolve(c.root, c.build.outDir, 'assets')
    },
    closeBundle() {
      for (const f of readdirSync(out).filter((f) => /\.(js|css)$/.test(f))) {
        const data = readFileSync(join(out, f))
        writeFileSync(join(out, `${f}.br`), brotliCompressSync(data, { params: { [constants.BROTLI_PARAM_QUALITY]: 11, [constants.BROTLI_PARAM_LGWIN]: 22, [constants.BROTLI_PARAM_SIZE_HINT]: data.length } }))
      }
    },
  }
}
