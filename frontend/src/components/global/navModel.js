import { NAV_GROUPS, PAGE_TITLES } from '../../utils/constants'

/** Flat list of nav pages the role may open: [{ to, label, group, icon }] */
export function visiblePages(isManager) {
  return NAV_GROUPS.flatMap((g) => g.items.filter((i) => isManager || !i.managerOnly).map((i) => ({ ...i, group: g.label })))
}

export function groupOf(path) {
  const root = '/' + (path.split('/')[1] || '')
  return NAV_GROUPS.find((g) => g.items.some((i) => i.to === root))?.label ?? null
}

export const rootOf = (pathname) => '/' + (pathname.split('/')[1] || '')
export const titleOf = (pathname) => PAGE_TITLES[rootOf(pathname)] ?? 'Page not found'
