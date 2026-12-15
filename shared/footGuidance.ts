import { language, languages } from './i18n'
import { stepText } from './journey'
import type { Walk } from './types'
import { stepHeading, walkCourse } from './walking'

export function nativeFoot(walk?: Walk, selected = language()) {
  if (!walk || walk.path.length < 2 || walk.distance < 1) return
  const { offsets } = walkCourse(walk)
  return {
    path: walk.path,
    duration: Math.max(1, Math.round(walk.duration)),
    cues: walk.steps.map((step, i) => ({
      at: offsets[i],
      direction: step.type === 'depart' ? 'start' : stepHeading(step),
      text: stepText(step, selected),
      // A language change while walking must also reach the locked-screen service.
      labels: Object.fromEntries(languages.map((code) => [code, stepText(step, code)])),
    })),
  }
}
