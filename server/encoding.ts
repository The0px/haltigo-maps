import { gzip, gunzip } from 'node:zlib'
import { promisify } from 'node:util'
import type { BunFile } from 'bun'
import type { LiveReply } from '../shared/types'
const compress = promisify(gzip)
const decompress = promisify(gunzip)
export function acceptsGzip(header: string | null) {
  if (!header) return false
  let wildcard = false
  for (const part of header.toLowerCase().split(',')) {
    const [token, weight] = part.trim().split(/\s*;\s*/)
    const quality = weight === undefined ? 1 : Number(weight.replace(/^q\s*=\s*/, ''))
    if (token === 'gzip') return quality > 0 && quality <= 1
    if (token === '*') wildcard = quality > 0 && quality <= 1
  }
  return wildcard
}

// The budget ledger, access tier and deployment scope are server concerns.
// Older Android versions rely on the presence of the pause flag.
export function riderLive(data: LiveReply) {
  const { revision, published, nextPollMs, polling } = data
  const info = { revision, published, nextPollMs, polling: polling.paused ? { paused: true } : {} }
  if (!('vehicles' in data)) return info
  const describe = <T extends { error?: string }>(source: T) =>
    source.error ? { ...source, error: 'network' as const } : source
  return {
    ...info,
    vehicles: describe(data.vehicles),
    updates: describe(data.updates),
    alerts: describe(data.alerts),
  }
}
export async function compressedJson(req: Request, value: unknown, base: Record<string, string>) {
  const body = JSON.stringify(value)
  const headers = { ...base, 'Content-Type': 'application/json; charset=utf-8', Vary: 'Accept-Encoding' }
  if (body.length < 1100 || !acceptsGzip(req.headers.get('accept-encoding')))
    return new Response(body, { headers })
  const bytes = await compress(body, { level: 3 })
  return new Response(bytes, { headers: { ...headers, 'Content-Encoding': 'gzip' } })
}
// Cache only immutable on-disk files from the build. No API responses, search
// strings, coordinates or credentials ever enter this cache.
export class BundleCache {
  private files = new Map<string, Promise<Uint8Array>>()
  private decoded = new Map<string, Promise<Uint8Array>>()
  async dataset(req: Request, file: BunFile, base: Record<string, string>) {
    const headers = {
      ...base,
      'Content-Type': 'application/json',
      Vary: 'Accept-Encoding',
      'Cache-Control': 'private, max-age=86400',
    }
    if (acceptsGzip(req.headers.get('accept-encoding')))
      return new Response(file, { headers: { ...headers, 'Content-Encoding': 'gzip' } })
    // These two packaged public maps are already compressed on disk. Identity
    // clients share one decode per file without ever transferring gzip as JSON.
    let decoded = this.decoded.get(file.name!)
    if (!decoded) {
      decoded = file
        .bytes()
        .then((bytes) => decompress(bytes))
        .catch((error) => {
          this.decoded.delete(file.name!)
          throw error
        })
      this.decoded.set(file.name!, decoded)
    }
    return new Response(new Uint8Array(await decoded), { headers })
  }
  async serve(req: Request, path: string, file: BunFile, base: Record<string, string>) {
    const canCompress =
      file.size >= 800 && file.size <= 5_000_000 && /\.(js|html|css|json|webmanifest|svg)$/.test(path)
    const headers = {
      ...base,
      'Content-Type': base['Content-Type'] || file.type,
      ...(canCompress ? { Vary: 'Accept-Encoding' } : {}),
    }
    if (!canCompress || !acceptsGzip(req.headers.get('accept-encoding')))
      return new Response(file, { headers })
    // A rebuild can replace the app shell while the local server is running.
    // The compressed entry must follow the same revision as the raw file.
    const key = path + ':' + file.lastModified + ':' + file.size
    let bytes = this.files.get(key)
    if (!bytes) {
      const promise = file
        .bytes()
        .then((body) => compress(body, { level: 6 }))
        .catch((err) => {
          this.files.delete(key)
          throw err
        })
      if (this.files.size >= 100) this.files.delete(this.files.keys().next().value!)
      this.files.set(key, promise)
      bytes = promise
    }
    return new Response(new Uint8Array(await bytes), {
      headers: { ...headers, 'Content-Encoding': 'gzip' },
    })
  }
}
