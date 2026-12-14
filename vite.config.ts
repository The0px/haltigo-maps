import { translator, languages, manifestPath } from './shared/i18n'
import { offlineFiles } from './client/offlineFiles'
import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import { resolve } from 'node:path'
import { createHash } from 'node:crypto'
import { readFileSync, readdirSync, writeFileSync } from 'node:fs'

// Build the worker alongside its exact shell, including CSS, fonts, lazy
// views and the two local workers. Never precache third-party map data.
function offlineShell(): import('vite').Plugin {
  return {
    name: 'haltigo-offline-shell',
    apply: 'build',
    writeBundle({ dir }) {
      if (!dir) return
      const assets = readdirSync(resolve(dir, 'assets'))
        .sort()
        .filter(
          (name) => /\.(js|css|woff2)$/.test(name) && !/^(plans-|standardSdk-|mapbox-gl-)/.test(name),
        )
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
          const description = translator(code)(manifest.description)
          writeFileSync(
            resolve(dir, path.slice(1)),
            JSON.stringify({ ...manifest, lang: code + '-BE', description }),
          )
        }
        return path
      })
      const files = [
        '/haltigo.svg',
        '/icon-192.png',
        '/icon-512.png',
        '/badge.png',
        '/maskable-512.png',
        '/app-180.png',
        ...manifests,
        ...assets,
      ]
      const worker = read('alerts.js')
      const hash = createHash('sha256')
        .update(worker)
        .update(html)
        .update(JSON.stringify({ files, offlineFiles, recovery }))
      for (const path of files)
        if (!path.startsWith('/assets/')) hash.update(readFileSync(resolve(dir, path.slice(1))))
      const version = hash.digest('hex').slice(0, 20)
      writeFileSync(
        resolve(dir, 'alerts.js'),
        'self.__HALTIGO = ' +
          JSON.stringify({ version, entry, files, offlineFiles, recovery }) +
          '\n' +
          worker,
      )
    },
  }
}
export default defineConfig({
  root: 'client',
  appType: 'mpa',
  publicDir: 'public',
  plugins: [react(), offlineShell()],
  server: { fs: { allow: ['client', 'shared', 'node_modules'].map((p) => resolve(p)) } },
  build: {
    rolldownOptions: {
      input: { index: resolve('client/index.html'), plans: resolve('client/plans.html') },
    },
    outDir: '../dist',
    emptyOutDir: true,
    sourcemap: false,
    chunkSizeWarningLimit: 1700,
  },
})
