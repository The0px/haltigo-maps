import { createServer } from 'vite'
import { serve } from './index'
const api = await serve(0, true)
const dev = await createServer({
  server: { host: '127.0.0.1', port: 5173, strictPort: true, proxy: { '/api/': api.url.origin } },
})
await dev.listen()
dev.printUrls()
