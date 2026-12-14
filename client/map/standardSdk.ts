import gl from 'mapbox-gl/dist/mapbox-gl-csp.js'
import workerUrl from 'mapbox-gl/dist/mapbox-gl-csp-worker.js?url'
import 'mapbox-gl/dist/mapbox-gl.css'

// Run the vendor's worker unchanged. Bundling a stringified worker with
// the main app can break its module references during minification.
gl.workerUrl = workerUrl
gl.workerCount = 1
export default gl
