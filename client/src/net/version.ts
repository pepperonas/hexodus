/**
 * This page's build version (`v` of create / join / resume). Vite bakes `__BUILD__` into the bundle
 * (vite.config.ts, tools/build-id.ts: the same value the server is built with); "dev" for the dev server and tests.
 */
export const BUILD: string = typeof __BUILD__ === 'string' ? __BUILD__ : 'dev'

/** Release version in SemVer 2.0.0 (`package.json`, baked in via Vite `__VERSION__`). */
export const VERSION: string = typeof __VERSION__ === 'string' ? __VERSION__ : '0.2.0'
