import { useEffect, useState } from 'react'
import { Outlet, useLocation } from 'react-router-dom'
import * as RadixDialog from '@radix-ui/react-dialog'
import { SidebarContent } from './Sidebar'
import { Topbar } from './Topbar'
import { useLocalStorage } from '../hooks/useLocalStorage'
import { cn } from '../utils/cn'

export function AppShell() {
  const [collapsed, setCollapsed] = useLocalStorage('kf_sidebar_collapsed', false)
  const [menuOpen, setMenuOpen] = useState(false)
  const { pathname } = useLocation()

  useEffect(() => { setMenuOpen(false) }, [pathname])

  return (
    <div className="min-h-dvh">
      <a href="#main" className="sr-only focus:not-sr-only focus:fixed focus:left-3 focus:top-3 focus:z-50 focus:rounded focus:bg-white focus:px-3 focus:py-2">Skip to content</a>

      {/* Desktop rail */}
      <aside className={cn('fixed inset-y-0 left-0 z-40 hidden transition-[width] duration-200 lg:block', collapsed ? 'w-[72px]' : 'w-64')}>
        <SidebarContent collapsed={collapsed} />
      </aside>

      {/* Mobile slide-over */}
      <RadixDialog.Root open={menuOpen} onOpenChange={setMenuOpen}>
        <RadixDialog.Portal>
          <RadixDialog.Overlay className="fixed inset-0 z-50 bg-ink/50 animate-overlay-in lg:hidden" />
          <RadixDialog.Content className="fixed inset-y-0 left-0 z-50 w-[17rem] max-w-[85vw] animate-slide-in-left lg:hidden">
            <RadixDialog.Title className="sr-only">Navigation</RadixDialog.Title>
            <RadixDialog.Description className="sr-only">Main navigation menu</RadixDialog.Description>
            <SidebarContent onNavigate={() => setMenuOpen(false)} />
          </RadixDialog.Content>
        </RadixDialog.Portal>
      </RadixDialog.Root>

      <div className={cn('transition-[padding] duration-200', collapsed ? 'lg:pl-[72px]' : 'lg:pl-64')}>
        <Topbar collapsed={collapsed} onToggleCollapse={() => setCollapsed((c) => !c)} onOpenMenu={() => setMenuOpen(true)} />
        <main id="main" className="mx-auto w-full max-w-[1440px] px-3 py-5 sm:px-6 sm:py-7">
          {/* key = pathname re-triggers the 160ms fade on each navigation */}
          <div key={pathname} className="page-enter"><Outlet /></div>
        </main>
      </div>
    </div>
  )
}
