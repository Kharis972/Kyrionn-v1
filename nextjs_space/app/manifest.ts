import type { MetadataRoute } from 'next'

export default function manifest(): MetadataRoute.Manifest {
  return {
    name: 'KYRIONN v1',
    short_name: 'KYRIONN',
    description: 'Plateforme d\'orchestration multi-agents IA — par OBSYR',
    start_url: '/',
    display: 'standalone',
    background_color: '#0A0A0F',
    theme_color: '#7C3AED',
    icons: [
      { src: '/icon-192.png?v=2', sizes: '192x192', type: 'image/png', purpose: 'any' },
      { src: '/icon-512.png?v=2', sizes: '512x512', type: 'image/png', purpose: 'any' },
    ],
  }
}
