const defaultBudget = { pixels: 2300000, maxRatio: 2, minRatio: 1 }

// Bound the backing buffer on high-density screens, both in the cab and
// on the moving, transparent vehicle layer. Keep the static map sharp.
export function renderScale(
  width: number,
  height: number,
  ratio = window.devicePixelRatio,
  quality = 1,
  budget = defaultBudget,
) {
  const full = Math.min(ratio, budget.maxRatio, Math.sqrt(budget.pixels / (width * height)))
  return Math.min(full, Math.max(budget.minRatio, full * quality))
}

// Three restores GPU resources on its original canvas. Stop drawing until
// that transition has completed, keeping the live journey and camera intact.
export function watchContext(canvas: EventTarget, onChange: (lost: boolean) => void) {
  let lost = false
  const pause = (event: Event) => {
    event.preventDefault()
    if (lost) return
    lost = true
    onChange(true)
  }
  const resume = () => {
    if (!lost) return
    lost = false
    onChange(false)
  }
  canvas.addEventListener('webglcontextlost', pause)
  canvas.addEventListener('webglcontextrestored', resume)
  return () => {
    canvas.removeEventListener('webglcontextlost', pause)
    canvas.removeEventListener('webglcontextrestored', resume)
  }
}

// Lower supersampling only after sustained missed frames, with a much slower
// recovery. Pauses at stations, background tabs and single stalls are idle time.
export class RenderQuality {
  private start = 0
  private previous = -Infinity
  private frames = 0
  private good = 0
  private slow = 0
  private quality = 1

  sample(now: number, continuous = now - this.previous <= 150) {
    const gap = now - this.previous
    // At 5 fps every frame used to look like a pause. Only react quickly
    // when several consecutive requested frames actually arrive late.
    this.slow = continuous && gap > 44 ? this.slow + 1 : 0
    if (this.slow >= 4) {
      this.quality = Math.max(0.5, this.quality - 0.25)
      this.start = now
      this.frames = this.good = this.slow = 0
    } else if (!continuous || gap > 150) {
      this.start = now
      this.frames = this.good = 0
    } else {
      this.frames++
      const elapsed = now - this.start
      if (elapsed >= 2000) {
        const fps = (this.frames * 1000) / elapsed
        this.good = fps >= 58 ? this.good + 1 : 0
        if (fps < 54) this.quality = Math.max(0.5, this.quality - 0.125)
        if (this.good >= 6) {
          this.quality = Math.min(1, this.quality + 0.125)
          this.good = 0
        }
        this.frames = 0
        this.start = now
      }
    }
    this.previous = now
    return this.quality
  }
}

// Follow the display clock while an object moves. Accumulate the deadline
// rather than rounding each frame independently, including on 90/144 Hz displays.
const frameMs = 1000 / 60
export function renderLoop(
  paint: (now: number, quality: number) => boolean | void,
  host: Pick<
    Window,
    'document' | 'performance' | 'requestAnimationFrame' | 'cancelAnimationFrame'
  > = window,
) {
  const quality = new RenderQuality()
  let frame: number | undefined
  let due = 0

  function cancel() {
    if (frame != null) host.cancelAnimationFrame(frame)
    frame = undefined
    due = 0
  }
  function request() {
    if (frame == null && !host.document.hidden) frame = host.requestAnimationFrame(render)
  }
  function render(now: number) {
    frame = undefined
    if (host.document.hidden) {
      due = 0
      return
    }
    // Keep a stable phase between display refreshes. At 120 Hz, a small
    // timestamp fluctuation must not turn a pair of 16 ms frames into 25 + 8.
    const late = now - due
    if (late < -3) return request()
    if (!paint(now, quality.sample(now, due !== 0))) {
      due = 0
      return
    }
    // Follow small refresh-rate drift (e.g. 119.88 Hz) slowly. Larger
    // offsets are normal when 60 does not divide the display refresh rate.
    const drift = Math.abs(late) < 1.5 ? late / 12 : 0
    due = (due && late < frameMs ? due + drift : now) + frameMs
    request()
  }
  // MapLibre already moved the camera. Align the overlay before composition.
  function flush() {
    cancel()
    render(host.performance.now())
  }
  return { request, cancel, flush }
}
