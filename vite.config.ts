import { riderPages, publicPagePaths } from './server/publicPages'
import { translator, languages, manifestPath } from './shared/i18n'
import { offlineFiles } from './client/offlineFiles'
import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import { resolve } from 'node:path'
import type { Network } from './shared/types'
import { gunzipSync } from 'node:zlib'
import { createHash } from 'node:crypto'
import { readFileSync, readdirSync, writeFileSync } from 'node:fs'

// Build the worker alongside its exact shell, including CSS, fonts, lazy
// views and the two local workers. Never precache third-party map data.
function offlineShell(): import('vite').Plugin {
  return {
    name: 'haltigo-offline-shell',
    apply: 'build',
    writeBundle({ dir }, bundle) {
      if (!dir) return
      const assets = readdirSync(resolve(dir, 'assets'))
        .sort()
        .filter((name) => /\.(js|css|woff2)$/.test(name) && !/^(plans-|google-)/.test(name))
        .map((name) => '/assets/' + name)
      const entry = assets.find((name) => /^\/assets\/index-.*\.js$/.test(name))
      const read = (name: string) => readFileSync(resolve(dir, name), 'utf8')
      const html = read('index.html')
      if (!entry || !html.includes(entry)) throw Error('Missing Haltigo Maps entry point')
      const recovery = Object.fromEntries(
        languages.map((code) => {
          const tr = translator(code)
          return [
            code,
            {
              title: tr('Haltigo Maps hors connexion'),
              body: tr('Reconnecte-toi à Internet pour retrouver le direct et les alertes.'),
              retry: tr('Réessayer'),
              trip: tr('Ouvre Haltigo Maps pour consulter ton trajet.'),
            },
          ]
        }),
      )
      const manifest = JSON.parse(read('manifest.webmanifest'))
      const manifests = languages.map((code) => {
        const path = manifestPath(code)
        if (code !== 'fr') {
          const translate = translator(code)
          const name = translate(manifest.name)
          const description = translate(manifest.description)
          writeFileSync(
            resolve(dir, path.slice(1)),
            JSON.stringify({ ...manifest, name, lang: code + '-BE', description }),
          )
        }
        return path
      })
      const files = [
        '/haltigo.svg',
        '/rider.css',
        ...publicPagePaths,
        '/icon-192.png',
        '/icon-512.png',
        '/badge.png',
        '/maskable-512.png',
        '/app-180.png',
        ...manifests,
        ...assets,
      ]
      // Pin the entry point, map and their static dependencies. Heavy local
      // layers, the cab and search workers can be cached lazily or on request.
      const essential = new Set(
        files.filter((file) => !file.startsWith('/assets/') || /\.(css|woff2)$/.test(file)),
      )
      function addChunk(key: string) {
        const path = '/' + key
        if (essential.has(path) || !files.includes(path)) return
        essential.add(path)
        const chunk = bundle[key]
        if (chunk?.type === 'chunk') for (const dep of chunk.imports) addChunk(dep)
      }
      addChunk(entry.slice(1))
      for (const path of assets)
        if (/^\/assets\/(MetroMap|localSdk|maplibre-gl-worker)-/.test(path)) addChunk(path.slice(1))
      const core = [...essential].sort()
      const worker = read('alerts.js')
      const hash = createHash('sha256')
        .update(worker)
        .update(html)
        .update(JSON.stringify({ files, core, offlineFiles, recovery }))
      for (const path of files)
        if (!path.startsWith('/assets/')) hash.update(readFileSync(resolve(dir, path.slice(1))))
      const version = hash.digest('hex').slice(0, 20)
      writeFileSync(
        resolve(dir, 'alerts.js'),
        'self.__HALTIGO = ' +
          JSON.stringify({ version, entry, files, core, offlineFiles, recovery }) +
          '\n' +
          worker,
      )
    },
  }
}
// The national entry point only needs local stop names for the shared
// preferences. Keep >1 MB of parsed Charleroi trip rows out of its startup.
function metroDirectory() {
  const { stations, routes, published, version } = JSON.parse(
    gunzipSync(readFileSync(resolve('data/metro.json.gz'))).toString(),
  ) as Network
  return JSON.stringify({ stations, routes, published, version })
}
export default defineConfig({
  define: { __METRO_DIRECTORY__: metroDirectory() },
  root: 'client',
  appType: 'mpa',
  publicDir: 'public',
  plugins: [react(), riderPages(), offlineShell()],
  server: { fs: { allow: ['client', 'shared', 'node_modules'].map((p) => resolve(p)) } },
  build: {
    rolldownOptions: {
      input: {
        index: resolve('client/index.html'),
        plans: resolve('client/plans.html'),
        google: resolve('client/google.html'),
      },
    },
    outDir: '../dist',
    emptyOutDir: true,
    sourcemap: false,
    chunkSizeWarningLimit: 1700,
  },
})
