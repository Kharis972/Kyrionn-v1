import { redirect } from 'next/navigation'
import { auth } from '@/auth'
import { Providers } from '@/components/providers'
import { AppSidebar } from '@/components/app-sidebar'

export default async function AppLayout({ children }: { children: React.ReactNode }) {
  const session = await auth()
  if (!session?.user?.id) redirect('/login')
  // Le rôle est déjà dans le jeton de session : pas de requête base à chaque page (l'accès /admin reste vérifié en base).
  const role = (session.user as { role?: string }).role
  return (
    <Providers>
      <div className="flex h-dvh flex-col overflow-hidden bg-background md:flex-row">
        <AppSidebar isAdmin={role === 'admin'} />
        <main className="min-h-0 min-w-0 flex-1 overflow-y-auto">
          {children}
        </main>
      </div>
    </Providers>
  )
}
