import { gunzipSync } from 'node:zlib'
import { resolve } from 'node:path'
import { FootGraph, type FootQuery } from '../shared/foot'
export { FootGraph, walkSeconds, type FootQuery, type StreetData } from '../shared/foot'

let graph: Promise<FootGraph | undefined> | undefined
export function localFootGraph() {
  graph ??= Bun.file(resolve(import.meta.dir, '../data/foot.json.gz'))
    .bytes()
    .then((bytes) => new FootGraph(JSON.parse(gunzipSync(bytes).toString())))
    .catch(() => undefined)
  return graph
}

export async function localWalk(query: FootQuery) {
  return (await localFootGraph())?.search(query)
}
