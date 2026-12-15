// The external SDK only runs in the map frame. Android packages this same
// policy with the frame and uses a separate synthetic HTTPS origin.
export const googleMapPolicy = [
  "default-src 'none'",
  "script-src 'self' https://maps.googleapis.com https://maps.gstatic.com 'unsafe-eval'",
  "style-src 'self' 'unsafe-inline' https://fonts.googleapis.com",
  'font-src https://fonts.gstatic.com data:',
  "img-src 'self' data: blob: https://*.googleapis.com https://*.gstatic.com https://*.googleusercontent.com https://*.google.com",
  "connect-src 'self' data: blob: https://*.googleapis.com https://*.gstatic.com https://*.google.com",
  "worker-src 'self' blob:",
  'frame-src https://www.google.com',
  "frame-ancestors 'self' https://haltigo.app",
  "base-uri 'none'",
  "form-action 'none'",
].join('; ')
