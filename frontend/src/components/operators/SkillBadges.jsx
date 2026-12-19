import { CategoryIcon } from '../equipment/CategoryIcon'
import { EQUIPMENT_CATEGORIES } from '../../utils/constants'

/** Skills are equipment category keys; show them as chips with the category icon. */
export function SkillBadges({ skills = [] }) {
  if (skills.length === 0) return <span className="text-xs text-ink-faint">No skills listed</span>
  return (
    <ul className="flex flex-wrap gap-1.5">
      {skills.map((s) => (
        <li key={s} className="inline-flex items-center gap-1.5 rounded-full bg-forest-50 py-0.5 pl-2 pr-2.5 text-xs font-semibold text-forest-700 ring-1 ring-inset ring-forest-200">
          <CategoryIcon category={s} className="h-3 w-3" />{EQUIPMENT_CATEGORIES[s] ?? s}
        </li>
      ))}
    </ul>
  )
}
