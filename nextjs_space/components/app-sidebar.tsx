'use client'
import Link from 'next/link'
import { usePathname } from 'next/navigation'
import { signOut, useSession } from 'next-auth/react'
import { Brain, MessageSquare, Bot, Zap, Settings, LogOut, LayoutDashboard, Cpu, ChevronLeft, ChevronRight, CreditCard, ShieldCheck, Menu, X, Clapperboard } from 'lucide-react'
import { BrandWordmark } from '@/components/brand-wordmark'
import { useEffect, useState } from 'react'
import { VIDEO_ENABLED } from '@/lib/features'
import { isOwnerEmail } from '@/lib/owner-email'
import { UserCog } from 'lucide-react'

const navItems = [
  { href: '/dashboard', label: 'Dashboard', icon: LayoutDashboard },
  { href: '/assistant', label: 'Assistant IA', icon: MessageSquare },
  { href: '/agents', label: 'Centre des agents', icon: Bot },
  { href: '/executions', label: 'Exécutions', icon: Cpu },
  { href: '/automations', label: 'Automatisations', icon: Zap },
  ...(VIDEO_ENABLED ? [{ href: '/videos', label: 'Vidéo IA', icon: Clapperboard }] : []),
  { href: '/billing', label: 'Abonnement', icon: CreditCard },
  { href: '/settings', label: 'Paramètres', icon: Settings },
]

function SidebarBody({ collapsed, isAdmin, pathname }: { collapsed: boolean; isAdmin: boolean; pathname: string | null }) {
  const { data: session } = useSession() || {}
  return (
    <>
      <nav aria-label="Navigation de l'espace" className="flex-1 space-y-1 overflow-y-auto p-3">
        {[...navItems, ...(isAdmin ? [{ href: '/admin', label: 'Back-office', icon: ShieldCheck }] : []), ...(isOwnerEmail(session?.user?.email) ? [{ href: '/gestion', label: 'Administration', icon: UserCog }] : [])].map(item => {
          const active = pathname?.startsWith(item.href)
          return (
            <Link key={item.href} href={item.href} title={collapsed ? item.label : undefined} aria-label={collapsed ? item.label : undefined} aria-current={active ? 'page' : undefined} className={`flex items-center gap-3 rounded-lg px-3 py-2.5 text-sm font-medium transition-colors ${active ? 'bg-primary/10 text-primary' : 'text-muted-foreground hover:bg-accent hover:text-foreground'}`}>
              <item.icon className="h-5 w-5 shrink-0" />
              {!collapsed && <span className="truncate">{item.label}</span>}
            </Link>
          )
        })}
      </nav>
      <div className="border-t border-border/50 p-3">
        <div className={`flex items-center gap-3 ${collapsed ? 'justify-center' : ''}`}>
          <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-primary/10 text-sm font-semibold text-primary">
            {session?.user?.name?.[0]?.toUpperCase() ?? '?'}
          </div>
          {!collapsed && (
            <div className="flex-1 min-w-0">
              <div className="truncate text-sm font-medium">{session?.user?.name ?? 'Utilisateur'}</div>
              <div className="truncate text-xs text-muted-foreground">{session?.user?.email ?? ''}</div>
            </div>
          )}
        </div>
        <button onClick={() => signOut({ redirectTo: '/login' })} aria-label={collapsed ? 'Déconnexion' : undefined} className={`mt-3 flex w-full items-center gap-2 rounded-lg px-3 py-2 text-sm text-muted-foreground hover:bg-destructive/10 hover:text-destructive transition-colors ${collapsed ? 'justify-center' : ''}`}>
          <LogOut className="h-4 w-4" />
          {!collapsed && <span>Déconnexion</span>}
        </button>
      </div>
    </>
  )
}

export function AppSidebar({ isAdmin = false }: { isAdmin?: boolean }) {
  const pathname = usePathname()
  const [collapsed, setCollapsed] = useState(false)
  const [mobileOpen, setMobileOpen] = useState(false)

  useEffect(() => { setMobileOpen(false) }, [pathname])
  useEffect(() => {
    if (!mobileOpen) return
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') setMobileOpen(false) }
    document.addEventListener('keydown', onKey)
    const prev = document.body.style.overflow
    document.body.style.overflow = 'hidden'
    return () => { document.removeEventListener('keydown', onKey); document.body.style.overflow = prev }
  }, [mobileOpen])

  return (
    <>
      {/* Barre supérieure mobile */}
      <header className="sticky top-0 z-30 flex h-14 shrink-0 items-center justify-between border-b border-border/50 bg-card/95 px-4 backdrop-blur md:hidden">
        <Link href="/dashboard" className="flex min-w-0 items-center gap-2">
          <Brain className="h-6 w-6 shrink-0 text-primary" />
          <BrandWordmark />
        </Link>
        <button onClick={() => setMobileOpen(true)} aria-label="Ouvrir le menu" className="rounded-lg p-2 text-muted-foreground hover:bg-accent hover:text-foreground">
          <Menu className="h-5 w-5" />
        </button>
      </header>

      {/* Tiroir mobile */}
      <div className={`fixed inset-0 z-40 bg-black/60 transition-opacity md:hidden ${mobileOpen ? 'opacity-100' : 'pointer-events-none opacity-0'}`} onClick={() => setMobileOpen(false)} aria-hidden="true" />
      <aside className={`fixed inset-y-0 left-0 z-50 flex w-72 max-w-[85vw] flex-col border-r border-border/50 bg-card shadow-2xl transition-transform duration-300 md:hidden ${mobileOpen ? 'translate-x-0' : '-translate-x-full'}`} aria-label="Menu mobile" inert={!mobileOpen}>
        <div className="flex h-14 items-center justify-between border-b border-border/50 px-4">
          <Link href="/dashboard" className="flex min-w-0 items-center gap-2">
            <Brain className="h-6 w-6 shrink-0 text-primary" />
            <BrandWordmark />
          </Link>
          <button onClick={() => setMobileOpen(false)} aria-label="Fermer le menu" className="rounded-lg p-2 text-muted-foreground hover:bg-accent hover:text-foreground">
            <X className="h-5 w-5" />
          </button>
        </div>
        <SidebarBody collapsed={false} isAdmin={isAdmin} pathname={pathname} />
      </aside>

      {/* Barre latérale ordinateur / tablette */}
      <aside aria-label="Menu latéral" className={`hidden shrink-0 flex-col border-r border-border/50 bg-card transition-all duration-300 md:flex ${collapsed ? 'w-16' : 'w-64'}`}>
        <div className="flex h-16 items-center justify-between border-b border-border/50 px-4">
          {!collapsed && (
            <Link href="/dashboard" className="flex min-w-0 items-center gap-2">
              <Brain className="h-6 w-6 shrink-0 text-primary" />
              <BrandWordmark />
            </Link>
          )}
          {collapsed && <Brain className="mx-auto h-6 w-6 text-primary" />}
          <button onClick={() => setCollapsed(!collapsed)} aria-label={collapsed ? 'Déplier le menu' : 'Replier le menu'} className="rounded-lg p-1 text-muted-foreground hover:bg-accent hover:text-foreground transition-colors">
            {collapsed ? <ChevronRight className="h-4 w-4" /> : <ChevronLeft className="h-4 w-4" />}
          </button>
        </div>
        <SidebarBody collapsed={collapsed} isAdmin={isAdmin} pathname={pathname} />
      </aside>
    </>
  )
}
