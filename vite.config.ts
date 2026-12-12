import react from '@vitejs/plugin-react'
import { writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { defineConfig, loadEnv, type Plugin } from 'vite'
import { buildInfo } from './scripts/buildInfo.ts'

/** GitHub Pages serves the site from https://ntran306.github.io/ViRLE-Dashboard/. */
const PAGES_BASE = '/ViRLE-Dashboard/'

/**
 * GitHub Pages has no SPA rewrite: an unknown path such as /ViRLE-Dashboard/sessions/<runId> gets 404.html.
 * Writing index.html there too makes every deep link boot the app, and the router (basename = BASE_URL) takes over.
 */
function spaFallback404(): Plugin {
  return {
    name: 'spa-fallback-404',
    apply: 'build',
    writeBundle(options, bundle) {
      const index = bundle['index.html']
      if (!options.dir || index?.type !== 'asset') throw new Error('spa-fallback-404: index.html not in the bundle')
      writeFileSync(join(options.dir, '404.html'), index.source)
    },
  }
}

// https://vite.dev/config/
export default defineConfig(({ mode }) => {
  const pages = mode === 'pages'
  if (pages && loadEnv(mode, process.cwd(), 'VITE_').VITE_DATA_SOURCE === 'fixture') {
    // e.g. a stray VITE_DATA_SOURCE in .env.local: the public site must use the Firebase source.
    throw new Error('The GitHub Pages build (--mode pages) must use the Firebase source, not fixtures.')
  }
  // C5: the dashboard version (package.json + short git SHA + build date) and the DATA_RULES.md version, shown in the
  // footer and written into every export (src/version.ts).
  const info = buildInfo(process.cwd())
  return {
    define: {
      __APP_VERSION__: JSON.stringify(info.appVersion),
      __RULES_VERSION__: JSON.stringify(info.rulesVersion),
    },
    // `npm run dev` / `npm run build` serve from /; `npm run build:pages` from /ViRLE-Dashboard/.
    base: pages ? PAGES_BASE : '/',
    plugins: [react(), ...(pages ? [spaFallback404()] : [])],
  }
})
