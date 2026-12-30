import { DM_Sans, Plus_Jakarta_Sans, JetBrains_Mono } from 'next/font/google'
import './globals.css'
import { ThemeProvider } from '@/components/theme-provider'
import { Toaster } from '@/components/ui/sonner'
import { ChunkLoadErrorHandler } from '@/components/chunk-load-error-handler'
import type { Metadata, Viewport } from 'next'
import { SITE_URL } from '@/lib/brand'

const dmSans = DM_Sans({ subsets: ['latin'], variable: '--font-sans' })
const jakartaSans = Plus_Jakarta_Sans({ subsets: ['latin'], variable: '--font-display' })
const jetbrainsMono = JetBrains_Mono({ subsets: ['latin'], variable: '--font-mono' })

export const metadata: Metadata = {
  title: 'KYRIONN v1 — Plateforme d\'orchestration d\'agents IA',
  description: 'KYRIONN orchestre 20 agents IA spécialisés (Product Manager, Architecte, Full-Stack, Sécurité, DevOps, QA…) pour décomposer, exécuter et valider vos tâches complexes. Gratuit pour démarrer. Une marque d\'OBSYR CORP.',
  applicationName: 'KYRIONN',
  keywords: ['KYRIONN', 'agents IA', 'orchestration multi-agents', 'automatisation IA', 'assistant IA', 'OBSYR'],
  metadataBase: new URL(SITE_URL),
  alternates: { canonical: '/' },
  robots: { index: true, follow: true },
  verification: { google: 'EjX9uprQtfSnJfFb_NgXzRgdC3Dyyf7fhR0iBsXcofg' },
  icons: {
    icon: '/favicon.svg?v=2',
    shortcut: '/favicon.svg?v=2',
    apple: '/icon-192.png?v=2',
  },
  manifest: '/manifest.webmanifest',
  openGraph: {
    title: 'KYRIONN v1 — Plateforme d\'orchestration d\'agents IA',
    description: 'KYRIONN orchestre 20 agents IA spécialisés pour décomposer, exécuter et valider vos tâches complexes.',
    url: SITE_URL,
    siteName: 'KYRIONN',
    locale: 'fr_FR',
    type: 'website',
    images: ['/og-image.png?v=2'],
  },
  appleWebApp: {
    capable: true,
    title: 'KYRIONN v1',
  },
}

export const viewport: Viewport = {
  width: 'device-width',
  initialScale: 1,
  viewportFit: 'cover',
  themeColor: '#7C3AED',
}

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="fr" suppressHydrationWarning>
      <head>
        <script src="https://apps.abacus.ai/chatllm/appllm-lib.js" async />
      </head>
      <body className={`${dmSans.variable} ${jakartaSans.variable} ${jetbrainsMono.variable} font-sans`} suppressHydrationWarning>
        <ThemeProvider attribute="class" defaultTheme="dark" enableSystem disableTransitionOnChange>
          {children}
          <Toaster />
          <ChunkLoadErrorHandler />
        </ThemeProvider>
      </body>
    </html>
  )
}
