'use client'
import { useCallback, useEffect, useRef, useState } from 'react'
import Link from 'next/link'
import { toast } from 'sonner'
import { AlertTriangle, Clapperboard, Download, Loader2, Lock, Sparkles, Trash2, Wand2 } from 'lucide-react'
import { VIDEO_ADDON, videoCredits } from '@/lib/billing/plans'
import type { ClientVideo, VideoAccess } from '@/lib/video'

interface Props { access: VideoAccess; configured: boolean; planName: string; creditsAvailable: number; canManageBilling: boolean }

const STATUS: Record<string, { label: string; cls: string }> = {
  queued: { label: 'En file d’attente', cls: 'bg-muted text-muted-foreground' },
  processing: { label: 'Génération en cours', cls: 'bg-primary/15 text-primary' },
  finalizing: { label: 'Finalisation', cls: 'bg-primary/15 text-primary' },
  completed: { label: 'Terminée', cls: 'bg-emerald-500/15 text-emerald-500' },
  failed: { label: 'Échec', cls: 'bg-destructive/15 text-destructive' },
}
const ACTIVE = ['queued', 'processing', 'finalizing']
const ASPECT_CLS: Record<string, string> = { '16:9': 'aspect-video', '9:16': 'aspect-[9/16] max-h-[420px] mx-auto', '1:1': 'aspect-square max-h-[420px] mx-auto' }
const fmtDate = (iso: string) => new Intl.DateTimeFormat('fr-FR', { dateStyle: 'short', timeStyle: 'short', timeZone: 'Europe/Paris' }).format(new Date(iso))
const fmtInt = (n: number) => new Intl.NumberFormat('fr-FR').format(n)
const card = 'rounded-xl border border-border/50 bg-card p-5 sm:p-6 shadow-sm'
const btn = 'inline-flex items-center justify-center gap-2 rounded-lg px-4 py-2 text-sm font-semibold transition-colors disabled:opacity-50 disabled:cursor-not-allowed'

function download(url: string) {
  const a = document.createElement('a')
  a.href = url
  a.download = ''
  document.body.appendChild(a)
  a.click()
  a.remove()
}

export function VideoStudio({ access, configured, planName, creditsAvailable, canManageBilling }: Props) {
  const [videos, setVideos] = useState<ClientVideo[]>([])
  const [loading, setLoading] = useState(true)
  const [request, setRequest] = useState('')
  const [duration, setDuration] = useState<number>(5)
  const [aspect, setAspect] = useState<string>('16:9')
  const [busy, setBusy] = useState(false)
  const [credits, setCredits] = useState(creditsAvailable)
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null)
  const cost = videoCredits(duration)
  const canCreate = access.allowed && configured

  const load = useCallback(async () => {
    try {
      const res = await fetch('/api/videos', { cache: 'no-store' })
      const data = await res.json().catch(() => ({}))
      if (!res.ok) throw new Error(data?.error ?? `HTTP ${res.status}`)
      setVideos(data.videos ?? [])
      if (typeof data.credits === 'number') setCredits(data.credits)
      return (data.videos ?? []) as ClientVideo[]
    } catch (e) {
      console.error('Chargement des vidéos impossible', e)
      return null
    } finally { setLoading(false) }
  }, [])

  // Rafraîchit toutes les 8 s tant qu'une vidéo est en cours.
  const schedule = useCallback((list: ClientVideo[] | null) => {
    if (timer.current) clearTimeout(timer.current)
    if (list?.some((v) => ACTIVE.includes(v.status))) timer.current = setTimeout(async () => schedule(await load()), 8000)
  }, [load])

  useEffect(() => {
    load().then(schedule)
    return () => { if (timer.current) clearTimeout(timer.current) }
  }, [load, schedule])

  async function submit(e: React.FormEvent) {
    e.preventDefault()
    if (request.trim().length < 10) return toast.error('Décrivez la vidéo en au moins 10 caractères.')
    setBusy(true)
    try {
      const res = await fetch('/api/videos', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ request, durationSec: duration, aspectRatio: aspect }) })
      const data = await res.json().catch(() => ({}))
      if (!res.ok) { toast.error(data?.error ?? 'Génération impossible'); return }
      toast.success('L’agent Vidéo IA a lancé la génération (1 à 5 minutes en général).')
      setRequest('')
      const list = [data.video as ClientVideo, ...videos]
      setVideos(list)
      schedule(list)
    } catch (err) { console.error(err); toast.error('Erreur réseau') } finally { setBusy(false) }
  }

  async function remove(id: string) {
    if (!window.confirm('Supprimer définitivement cette vidéo ?')) return
    try {
      const res = await fetch(`/api/videos/${id}`, { method: 'DELETE' })
      const data = await res.json().catch(() => ({}))
      if (!res.ok) { toast.error(data?.error ?? 'Suppression impossible'); return }
      setVideos((vs) => vs.filter((v) => v.id !== id))
      toast.success('Vidéo supprimée')
    } catch (err) { console.error(err); toast.error('Erreur réseau') }
  }

  return (
    <div className="mx-auto max-w-6xl space-y-6 p-4 sm:p-6">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="flex items-center gap-2 font-display text-2xl sm:text-3xl font-bold tracking-tight"><Clapperboard className="h-7 w-7 text-rose-500" /> Studio Vidéo IA</h1>
          <p className="mt-1 text-muted-foreground">Décrivez la vidéo souhaitée : l&apos;agent Vidéo IA rédige le scénario visuel et la génère pour vous.</p>
        </div>
        <div className="rounded-lg bg-muted/40 px-3 py-2 text-sm"><span className="text-muted-foreground">Crédits disponibles :</span> <strong>{fmtInt(credits)}</strong></div>
      </div>

      {!access.allowed && (
        <div className="flex flex-col gap-3 rounded-xl border border-rose-500/30 bg-rose-500/10 p-4 text-sm sm:flex-row sm:items-center sm:justify-between">
          <div className="flex gap-3"><Lock className="h-5 w-5 shrink-0 text-rose-500" />
            <div>{access.reason === 'plan'
              ? <>La génération de vidéos est une option des offres payantes. Votre offre actuelle : <strong>{planName}</strong>.</>
              : <>L&apos;option <strong>Vidéo IA</strong> n&apos;est pas activée sur votre espace ({VIDEO_ADDON.priceMonthCents / 100} € TTC / mois, facultative).</>}
              {!canManageBilling && ' Demandez au propriétaire de l’espace de l’activer.'}</div>
          </div>
          {canManageBilling && <Link href="/billing" className={`${btn} bg-primary text-primary-foreground hover:bg-primary/90`}>{access.reason === 'plan' ? 'Voir les offres' : 'Activer l’option'}</Link>}
        </div>
      )}
      {access.allowed && access.viaAdmin && <div className="rounded-xl border border-border bg-muted/40 p-3 text-sm">Accès administrateur : l&apos;option n&apos;est pas souscrite sur cet espace, l&apos;accès vous est ouvert pour les tests. Les crédits sont débités normalement.</div>}
      {access.allowed && !configured && (
        <div className="flex gap-3 rounded-xl border border-amber-500/40 bg-amber-500/10 p-4 text-sm"><AlertTriangle className="h-5 w-5 shrink-0 text-amber-500" /><div><strong>Service vidéo pas encore configuré.</strong> Le fournisseur de génération n&apos;est pas encore connecté : aucune vidéo ne peut être lancée pour l&apos;instant.</div></div>
      )}

      <form onSubmit={submit} className={`${card} space-y-4`}>
        <label className="block text-sm font-medium" htmlFor="video-request">Votre demande</label>
        <textarea id="video-request" value={request} onChange={(e) => setRequest(e.target.value.slice(0, 1500))} rows={4} disabled={!canCreate || busy}
          placeholder="Ex. : Un drone survole une forêt brumeuse au lever du soleil, lumière dorée, style cinématographique."
          className="w-full rounded-lg border border-input bg-background px-3 py-2 text-sm outline-none focus:ring-2 focus:ring-primary/50 disabled:opacity-60" />
        <div className="text-right text-xs text-muted-foreground">{request.length} / 1 500</div>
        <div className="grid gap-4 sm:grid-cols-2">
          <div>
            <div className="mb-1.5 text-sm font-medium">Durée</div>
            <div className="inline-flex rounded-lg border border-border p-1 text-sm">
              {VIDEO_ADDON.durations.map((d) => (
                <button type="button" key={d} onClick={() => setDuration(d)} disabled={!canCreate} className={`rounded-md px-3 py-1.5 ${duration === d ? 'bg-primary text-primary-foreground' : 'text-muted-foreground'}`}>{d} s</button>
              ))}
            </div>
          </div>
          <div>
            <div className="mb-1.5 text-sm font-medium">Format</div>
            <div className="inline-flex rounded-lg border border-border p-1 text-sm">
              {VIDEO_ADDON.aspectRatios.map((a) => (
                <button type="button" key={a} onClick={() => setAspect(a)} disabled={!canCreate} className={`rounded-md px-3 py-1.5 ${aspect === a ? 'bg-primary text-primary-foreground' : 'text-muted-foreground'}`}>{a === '16:9' ? '16:9 paysage' : a === '9:16' ? '9:16 vertical' : '1:1 carré'}</button>
              ))}
            </div>
          </div>
        </div>
        <div className="flex flex-col gap-3 border-t border-border/50 pt-4 sm:flex-row sm:items-center sm:justify-between">
          <p className="text-sm text-muted-foreground">Coût : <strong className="text-foreground">{fmtInt(cost)} crédits</strong>, débités uniquement si la vidéo est livrée.</p>
          <button type="submit" disabled={!canCreate || busy || request.trim().length < 10 || credits < cost} className={`${btn} bg-primary text-primary-foreground hover:bg-primary/90`}>
            {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : <Wand2 className="h-4 w-4" />}{busy ? 'L’agent prépare la vidéo…' : 'Générer la vidéo'}
          </button>
        </div>
        {canCreate && credits < cost && <p className="text-sm text-destructive">Crédits insuffisants pour cette durée. <Link href="/billing" className="underline">Acheter des crédits</Link></p>}
      </form>

      <section className="space-y-4">
        <h2 className="font-display text-xl font-semibold">Mes vidéos</h2>
        {loading ? (
          <div className="flex items-center gap-2 text-sm text-muted-foreground"><Loader2 className="h-4 w-4 animate-spin" /> Chargement…</div>
        ) : videos.length === 0 ? (
          <div className={`${card} flex flex-col items-center gap-2 py-10 text-center text-sm text-muted-foreground`}><Sparkles className="h-6 w-6 text-primary" />Aucune vidéo pour l&apos;instant. Vos créations apparaîtront ici.</div>
        ) : (
          <div className="grid gap-4 md:grid-cols-2">
            {videos.map((v) => {
              const s = STATUS[v.status] ?? { label: v.status, cls: 'bg-muted text-muted-foreground' }
              return (
                <article key={v.id} className={`${card} flex flex-col gap-3`}>
                  <div className="flex items-start justify-between gap-3">
                    <div className="min-w-0">
                      <h3 className="truncate font-semibold">{v.title}</h3>
                      <p className="text-xs text-muted-foreground">{fmtDate(v.createdAt)} · {v.durationSec} s · {v.aspectRatio}{v.status === 'completed' ? ` · ${fmtInt(v.credits)} crédits` : ''}</p>
                    </div>
                    <span className={`shrink-0 rounded-full px-2 py-0.5 text-xs font-medium ${s.cls}`}>{s.label}</span>
                  </div>
                  {v.status === 'completed' && v.url ? (
                    <div className={`overflow-hidden rounded-lg bg-black ${ASPECT_CLS[v.aspectRatio] ?? 'aspect-video'}`}>
                      <video src={v.url} controls playsInline preload="metadata" className="h-full w-full object-contain" onError={() => console.error('Lecture vidéo impossible', v.id)} />
                    </div>
                  ) : ACTIVE.includes(v.status) ? (
                    <div className="flex aspect-video items-center justify-center gap-2 rounded-lg bg-muted/40 text-sm text-muted-foreground"><Loader2 className="h-5 w-5 animate-spin text-primary" /> {s.label}…</div>
                  ) : v.error ? <p className="rounded-lg bg-destructive/10 p-3 text-sm text-destructive">{v.error}</p> : null}
                  <p className="line-clamp-2 text-sm text-muted-foreground">« {v.request} »</p>
                  <div className="mt-auto flex flex-wrap gap-2">
                    {v.status === 'completed' && v.downloadUrl && <button onClick={() => download(v.downloadUrl!)} className={`${btn} border border-border hover:bg-accent`}><Download className="h-4 w-4" />Télécharger</button>}
                    <button onClick={() => remove(v.id)} className={`${btn} text-muted-foreground hover:text-destructive`}><Trash2 className="h-4 w-4" />Supprimer</button>
                  </div>
                </article>
              )
            })}
          </div>
        )}
      </section>
    </div>
  )
}
