import { FootGraph, type StreetData, type FootQuery } from '../shared/foot'
import { api } from './api'
import { offlineFiles } from './offlineFiles'

let graph: Promise<FootGraph> | undefined
// Only the public graph is loaded. Route requests and GPS fixes stay in
// memory in this worker, which is terminated when the batch goes idle.
self.onmessage = async ({ data: { id, query } }: MessageEvent<{ id: number; query: FootQuery }>) => {
  try {
    graph ??= api<StreetData>(offlineFiles.paths).then((data) => new FootGraph(data))
    const result = (await graph).search(query)
    self.postMessage({ id, result, available: true })
  } catch {
    graph = undefined
    self.postMessage({ id, available: false })
  }
}
