import { useEffect, useState } from 'react'
import { useLocation } from 'react-router-dom'
import { getFarmer } from '../../services/farmers'
import { groupOf, rootOf, titleOf } from './navModel'

const farmerNames = new Map()

function useFarmerName(id) {
  const [name, setName] = useState(() => (id ? farmerNames.get(id) ?? null : null))
  useEffect(() => {
    if (!id) { setName(null); return undefined }
    if (farmerNames.has(id)) { setName(farmerNames.get(id)); return undefined }
    let live = true
    getFarmer(id).then((f) => { farmerNames.set(id, f.name); if (live) setName(f.name) }).catch(() => { if (live) setName(null) })
    return () => { live = false }
  }, [id])
  return name
}

/**
 * What the current route is called: { title, crumbs: [{label, to?}] }.
 * Dynamic routes get a real label (/farmers/:id -> the farmer's name, not "Farmers").
 */
export function useRouteMeta() {
  const { pathname } = useLocation()
  const root = rootOf(pathname)
  const rest = pathname.split('/').filter(Boolean)
  const farmerId = root === '/farmers' && rest[1] ? Number(rest[1]) : null
  const farmerName = useFarmerName(farmerId)
  const pageTitle = titleOf(pathname)
  const group = groupOf(pathname)

  const crumbs = [{ label: 'KrishiFlow', to: '/' }]
  if (root !== '/') {
    if (group) crumbs.push({ label: group })
    crumbs.push({ label: pageTitle, to: farmerId ? root : undefined })
    if (farmerId) crumbs.push({ label: farmerName ?? `Farmer #${farmerId}` })
  } else {
    crumbs.push({ label: 'Dashboard' })
  }
  const title = farmerId ? (farmerName ?? 'Farmer') : pageTitle
  return { title, crumbs }
}
