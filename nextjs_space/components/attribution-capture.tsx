'use client'
import { useEffect } from 'react'

const KEY = 'fp_attribution'
const TTL = 30 * 86_400_000

export interface Attribution { ref?: string; utmSource?: string; utmCampaign?: string }

/** Lit ref / utm_* dans l'URL ; sinon la dernière attribution mémorisée (30 jours, premier contact). */
export function readAttribution(): Attribution {
  const q = new URLSearchParams(window.location.search)
  const fromUrl: Attribution = { ref: q.get('ref') ?? undefined, utmSource: q.get('utm_source') ?? undefined, utmCampaign: q.get('utm_campaign') ?? undefined }
  if (fromUrl.ref || fromUrl.utmSource) return fromUrl
  try {
    const raw = localStorage.getItem(KEY)
    if (!raw) return {}
    const v = JSON.parse(raw) as Attribution & { at: number }
    if (Date.now() - v.at > TTL) return {}
    return { ref: v.ref, utmSource: v.utmSource, utmCampaign: v.utmCampaign }
  } catch { return {} }
}

/** Mémorise l'attribution du premier contact sans écraser une attribution existante encore valide. */
export function AttributionCapture() {
  useEffect(() => {
    try {
      const q = new URLSearchParams(window.location.search)
      const ref = q.get('ref'), utmSource = q.get('utm_source'), utmCampaign = q.get('utm_campaign')
      if (!ref && !utmSource) return
      const raw = localStorage.getItem(KEY)
      if (raw && Date.now() - (JSON.parse(raw).at ?? 0) < TTL) return
      localStorage.setItem(KEY, JSON.stringify({ ref, utmSource, utmCampaign, at: Date.now() }))
    } catch { /* stockage indisponible : attribution ignorée */ }
  }, [])
  return null
}
