import { defineConfig } from 'vite'
import pkg from './package.json' with { type: 'json' }
import { buildId } from './tools/build-id.ts'
import { bootPage } from './tools/boot-screen.ts'
import { compress } from './tools/compress.ts'
import { swPrecache } from './tools/sw-precache.ts'

/** `__BUILD__`: client and server must be built from the same tree (tools/build-id.ts); an old page is told to reload. */
export default defineConfig(({ command }) => ({
  root: 'client',
  base: './',
  define: { __BUILD__: JSON.stringify(command === 'serve' ? 'dev' : buildId()), __VERSION__: JSON.stringify(pkg.version) },
  plugins: [bootPage(), swPrecache(), compress()],
  worker: { format: 'es' as const },
  build: {
    outDir: '../dist',
    emptyOutDir: true,
    // no data: URLs: the page's content policy does not allow them for fonts
    assetsInlineLimit: 0,
    chunkSizeWarningLimit: 900,
    rollupOptions: { output: { manualChunks: (id: string) => (id.includes('node_modules/three') ? 'three' : undefined) } },
  },
  server: { fs: { allow: ['..'] }, proxy: { '/ws': { target: 'ws://127.0.0.1:4289', ws: true } } },
}))
