import type { Walk } from '../../shared/types'
import { tr } from '../../shared/i18n'
export function WalkingNotice({ walk }: { walk: Walk }) {
  if (walk.source !== 'google') return null
  return (
    <div className="walking-notice">
      {tr('Marche Google Maps en bêta. Certains trottoirs ou chemins piétons peuvent manquer.')}
      {walk.warnings?.map((message, i) => (
        <div key={i}>{message}</div>
      ))}
    </div>
  )
}
