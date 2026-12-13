import { gunzipSync } from 'node:zlib'
import type { Scenery } from '../client/city/plan'

export const scenery = JSON.parse(
  gunzipSync(await Bun.file(new URL('../data/scenery.json.gz', import.meta.url)).bytes()).toString(),
) as Scenery
