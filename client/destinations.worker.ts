import { destinations } from '../shared/destinations'

// A large street list should never interrupt a gesture on the map.
self.onmessage = ({ data }: MessageEvent<string>) => {
  self.postMessage({ query: data, options: destinations(data) })
}
