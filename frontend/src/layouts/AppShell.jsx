import { useEffect, useState } from 'react'
import { Outlet, useLocation, useNavigate } from 'react-router-dom'
import * as RadixDialog from '@radix-ui/react-dialog'
import { SidebarContent } from './Sidebar'
import { Topbar } from './Topbar'
import { Breadcrumbs } from '../components/global/Breadcrumbs'
import { CommandPalette } from '../components/global/CommandPalette'
import { PreferencesDialog } from '../components/global/PreferencesDialog'
import { visiblePages } from '../components/global/navModel'
import { useRouteMeta } from '../components/global/useRouteMeta'
import { useAuth } from '../services/auth'
import { getPreferences, usePreferences } from '../hooks/usePreferences'
import { useLocalStorage } from '../hooks/useLocalStorage'
import { cn } from '../utils/cn'

export function AppShell() {
  const [collapsed, setCollapsed] = useLocalStorage('kf_sidebar_collapsed', false)
  const [menuOpen, setMenuOpen] = useState(false)
  const [searchOpen, setSearchOpen] = useState(false)
  const [prefsOpen, setPrefsOpen] = useState(false)
  const { pathname } = useLocation()
  const navigate = useNavigate()
  const { isManager } = useAuth()
  const { title } = useRouteMeta()
  usePreferences()

  useEffect(() => { setMenuOpen(false) }, [pathname])

  // Ctrl/Cmd+K opens (or closes) the search & command palette from anywhere in the shell.
  useEffect(() => {
    const onKey = (e) => {
      if ((e.ctrlKey || e.metaKey) && !e.altKey && !e.shiftKey && e.key.toLowerCase() === 'k') {
        e.preventDefault()
        setMenuOpen(false)
        setSearchOpen((o) => !o)
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [])

  // Default landing page preference: applied once per browser session, only when arriving at "/".
  useEffect(() => {
    if (sessionStorage.getItem('kf_landed')) return
    sessionStorage.setItem('kf_landed', '1')
    const { landing } = getPreferences()
    if (pathname === '/' && landing && landing !== '/' && visiblePages(isManager).some((p) => p.to === landing)) navigate(landing, { replace: true })
  }, []) // eslint-disable-line react-hooks/exhaustive-deps

  const openSearch = () => { setMenuOpen(false); setSearchOpen(true) }

  return (
    <div className="min-h-dvh">
      <a href="#main" className="sr-only focus:not-sr-only focus:fixed focus:left-3 focus:top-3 focus:z-[70] focus:rounded-md focus:bg-white focus:px-4 focus:py-2.5 focus:text-sm focus:font-semibold focus:shadow-lg">Skip to content</a>

      {/* Desktop rail */}
      <aside aria-label="Sidebar" className={cn('fixed inset-y-0 left-0 z-40 hidden transition-[width] duration-200 lg:block', collapsed ? 'w-[72px]' : 'w-64')}>
        <SidebarContent collapsed={collapsed} onSearch={openSearch} />
      </aside>

      {/* Mobile slide-over */}
      <RadixDialog.Root open={menuOpen} onOpenChange={setMenuOpen}>
        <RadixDialog.Portal>
          <RadixDialog.Overlay className="fixed inset-0 z-50 bg-ink/50 animate-overlay-in lg:hidden" />
          <RadixDialog.Content className="fixed inset-y-0 left-0 z-50 w-[17rem] max-w-[85vw] animate-slide-in-left lg:hidden">
            <RadixDialog.Title className="sr-only">Navigation</RadixDialog.Title>
            <RadixDialog.Description className="sr-only">Main navigation menu. Use the group headings to fold sections.</RadixDialog.Description>
            <SidebarContent onNavigate={() => setMenuOpen(false)} onSearch={openSearch} />
          </RadixDialog.Content>
        </RadixDialog.Portal>
      </RadixDialog.Root>

      <div className={cn('transition-[padding] duration-200', collapsed ? 'lg:pl-[72px]' : 'lg:pl-64')}>
        <Topbar collapsed={collapsed} onToggleCollapse={() => setCollapsed((c) => !c)} onOpenMenu={() => setMenuOpen(true)} onOpenSearch={openSearch} onOpenPreferences={() => setPrefsOpen(true)} />
        <Breadcrumbs />
        <main id="main" tabIndex={-1} className="mx-auto w-full max-w-[1440px] px-3 py-5 outline-none sm:px-6 sm:py-7">
          {/* key = pathname re-triggers the 160ms fade on each navigation */}
          <div key={pathname} className="page-enter"><Outlet /></div>
        </main>
      </div>

      {/* Screen readers: announce the new page after a client-side navigation */}
      <p className="sr-only" role="status" aria-live="polite">{title}</p>

      <CommandPalette open={searchOpen} onOpenChange={setSearchOpen} />
      <PreferencesDialog open={prefsOpen} onOpenChange={setPrefsOpen} />
    </div>
  )
}
