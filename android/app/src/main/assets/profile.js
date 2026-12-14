// Both origins are served from the APK. Only these preferences and rolling
// limits follow the update. Never transfer push credentials or a journey.
const allowed = [
  'mytec-preferences',
  'mytec-favorites',
  'mytec-budget-map',
  'mytec-budget-directions',
  'mytec-budget-search',
]
const channel = window.HaltigoProfile
if (location.origin === 'https://mytec.nxtaigen.com') {
  const values = {}
  for (const key of allowed) {
    try {
      const value = localStorage.getItem(key)
      if (value && value.length < 24000 && typeof JSON.parse(value) === 'object') values[key] = value
    } catch {
      /* Leave an unreadable entry behind. */
    }
  }
  channel.postMessage(JSON.stringify(values))
} else {
  channel.onmessage = (event) => {
    try {
      const values = JSON.parse(event.data)
      for (const key of allowed) {
        if (typeof values[key] === 'string' && !localStorage.getItem(key)) {
          localStorage.setItem(key, values[key])
        }
      }
      channel.postMessage('done')
    } catch {
      channel.postMessage('skip')
    }
  }
  channel.postMessage('ready')
}
