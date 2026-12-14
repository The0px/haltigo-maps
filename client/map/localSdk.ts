import { setWorkerUrl } from 'maplibre-gl'
import { savedPlan } from './savedPlan'
import { cityPlan } from '../city/plan'
import workerUrl from 'maplibre-gl/dist/maplibre-gl-worker.mjs?worker&url'
import 'maplibre-gl/dist/maplibre-gl.css'

setWorkerUrl(workerUrl)
export { Map, LngLatBounds, Marker, MercatorCoordinate } from 'maplibre-gl'
export { CityLayer } from './cityLayer'
export { recoverGround } from './savedPlan'
export async function savedStyle() {
  let timer: number | undefined
  const streets = await Promise.race([
    cityPlan().catch(() => undefined),
    new Promise<undefined>((resolve) => {
      timer = window.setTimeout(() => resolve(undefined), 2300)
    }),
  ])
  window.clearTimeout(timer)
  return { style: savedPlan(streets), needsGround: !streets }
}
