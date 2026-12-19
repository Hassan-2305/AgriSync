import { Badge } from '../ui'
import { EQUIPMENT_CATEGORIES } from '../../utils/constants'

/** Skills are equipment category keys; show them as small badges. */
export function SkillBadges({ skills = [] }) {
  if (skills.length === 0) return <span className="text-xs text-ink-faint">No skills listed</span>
  return (
    <ul className="flex flex-wrap gap-1.5">
      {skills.map((s) => <li key={s}><Badge tone="brand">{EQUIPMENT_CATEGORIES[s] ?? s}</Badge></li>)}
    </ul>
  )
}
