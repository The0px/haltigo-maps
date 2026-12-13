import segments from './audio/segments.json'

type Segment = { offset: number; duration: number }
const parts = Object.entries(segments).sort(([a], [b]) => b.length - a.length)

// Resolve complete phrases only. A new station must never be replaced with
// a similarly named one or silently omitted from an announcement.
export function clipsFor(text: string): Segment[] | undefined {
  let words = text.trim()
  const clips: Segment[] = []
  while (words) {
    const part = parts.find(([key]) => words === key || words.startsWith(key + ' '))
    if (!part) return
    const [key, [offset, duration]] = part
    clips.push({ offset, duration })
    words = words.slice(key.length).trimStart()
  }
  if (clips.length) return clips
}

async function download() {
  const response = await fetch(new URL('./audio/annonces-fr.mp3', import.meta.url), {
    signal: AbortSignal.timeout(6000),
    redirect: 'error',
  })
  if (!response.ok) throw Error('Audio unavailable')
  return response.arrayBuffer()
}

// One private, cacheable asset for the entire network. Its URL reveals
// neither the chosen station nor the route. Decode it once per ride.
export function announcementPlayer(create: () => AudioContext, load = download) {
  let context: AudioContext | undefined
  let buffer: Promise<AudioBuffer> | undefined
  let sources: AudioBufferSourceNode[] = []
  let sequence = 0
  let playing = false
  let watchdog: ReturnType<typeof setTimeout> | undefined

  function prepare() {
    const ctx = (context ??= create())
    buffer ??= load()
      .then((bytes) => ctx.decodeAudioData(bytes))
      .catch((error) => {
        buffer = undefined
        throw error
      })
    return { ctx, buffer }
  }
  function stop(suspend = true) {
    const active = playing
    sequence++
    playing = false
    clearTimeout(watchdog)
    for (const source of sources) {
      source.onended = null
      source.stop()
      source.disconnect()
    }
    sources = []
    if (suspend && context && context.state !== 'closed') void context.suspend().catch(() => {})
    return active
  }
  function play(clips: Segment[], done: () => void, failed: () => void) {
    stop(false)
    const token = sequence
    playing = true
    const finish = (callback: () => void) => {
      if (sequence !== token) return
      stop()
      callback()
    }
    const fail = () => finish(failed)
    watchdog = setTimeout(fail, 7500)
    async function schedule() {
      const { ctx, buffer } = prepare()
      const [audio] = await Promise.all([buffer, ctx.resume()])
      if (sequence !== token) return
      clearTimeout(watchdog)
      let when = ctx.currentTime + 0.035
      for (const { offset, duration } of clips) {
        if (offset + duration > audio.duration + 0.02) throw Error('Audio incomplete')
        const source = ctx.createBufferSource()
        source.buffer = audio
        source.connect(ctx.destination)
        // The silent gaps in the MP3 allow for decoder padding on mobile.
        source.start(when, offset - 0.02, duration + 0.09)
        sources.push(source)
        when += duration + 0.16
      }
      sources.at(-1)!.onended = () => finish(done)
      watchdog = setTimeout(fail, (when - ctx.currentTime + 3) * 1000)
    }
    void schedule().catch(fail)
  }
  return {
    preload() {
      try {
        const { ctx, buffer } = prepare()
        if (!playing) void ctx.suspend().catch(() => {})
        void buffer.catch(() => {})
      } catch {
        // A browser may need an explicit tap before creating an audio context.
      }
    },
    play,
    stop,
    dispose() {
      stop(false)
      if (context) void context.close().catch(() => {})
    },
  }
}
