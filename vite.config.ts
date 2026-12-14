import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import { resolve } from 'node:path'
export default defineConfig({
  root: 'client',
  appType: 'mpa',
  publicDir: 'public',
  plugins: [react()],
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
