'use client'
import { useCallback, useEffect, useState } from 'react'
import { Factory, RefreshCw, Download, ChevronDown, ChevronRight, Loader2, Image as ImageIcon, Package } from 'lucide-react'
import { AGENT_NAMES } from '@/lib/agents'

interface Tache { id: string; titre: string; agent: string; phase: number; statut: string; tentatives: number; preuve?: string; erreur?: string }
interface Livrable { fichier: string; type: string; octets: number; sha256: string; url?: string }
interface Projet {
  projet: string; slug: string; type: string; statut: string; phase_courante: number; maj_le: string
  phases: { num: number; nom: string; statut: string }[]
  taches: Tache[]; livrables: Livrable[]; journal: { t: string; agent?: string; message: string }[]
  progression: { terminees: number; total: number; pourcentage: number }
}

export const STATUT_LABEL: Record<string, string> = { en_attente: 'En attente', en_cours: 'En cours', termine: 'Terminé', echec: 'Échec', bloque: 'Bloqué', en_validation: 'En validation' }
const STATUT_TONE: Record<string, string> = {
  en_attente: 'bg-muted text-muted-foreground', en_cours: 'bg-primary/15 text-primary', termine: 'bg-emerald-500/15 text-emerald-300',
  echec: 'bg-red-500/15 text-red-300', bloque: 'bg-amber-500/15 text-amber-300', en_validation: 'bg-sky-500/15 text-sky-300',
}
export function StatutBadge({ s }: { s: string }) {
  return <span className={`shrink-0 rounded px-1.5 py-0.5 text-[10px] font-semibold ${STATUT_TONE[s] ?? 'bg-muted'}`}>{STATUT_LABEL[s] ?? s}</span>
}
const octets = (n: number) => (n > 1048576 ? `${(n / 1048576).toFixed(1)} Mo` : n > 1024 ? `${Math.round(n / 1024)} Ko` : `${n} o`)
const isImage = (f: string) => /\.(png|jpe?g|webp)$/i.test(f)

function ProjetCard({ p }: { p: Projet }) {
  const [open, setOpen] = useState(false)
  const [log, setLog] = useState(false)
  const phase = p.phases?.[p.phase_courante - 1]?.nom ?? '—'
  return (
    <div className="rounded-lg border border-border/50 bg-background/40 p-2.5">
      <button onClick={() => setOpen((v) => !v)} className="flex w-full items-start gap-2 text-left">
        {open ? <ChevronDown className="mt-0.5 h-3.5 w-3.5 shrink-0" /> : <ChevronRight className="mt-0.5 h-3.5 w-3.5 shrink-0" />}
        <span className="min-w-0 flex-1">
          <span className="block truncate font-semibold">{p.projet}</span>
          <span className="block text-[11px] text-muted-foreground">{p.type} · phase {p.phase_courante}/10 : {phase} · {p.progression.terminees}/{p.progression.total} tâche(s) · {p.livrables.length} livrable(s)</span>
        </span>
        <StatutBadge s={p.statut} />
      </button>
      <div className="mt-2 h-1.5 overflow-hidden rounded-full bg-muted" role="progressbar" aria-valuenow={p.progression.pourcentage} aria-valuemin={0} aria-valuemax={100}>
        <div className="h-full rounded-full bg-primary transition-all" style={{ width: `${p.progression.pourcentage}%` }} />
      </div>
      {open ? (
        <div className="mt-2.5 space-y-2.5">
          <div className="flex flex-wrap gap-1">
            {p.phases.map((ph) => <span key={ph.num} title={STATUT_LABEL[ph.statut]} className={`rounded px-1.5 py-0.5 text-[10px] ${STATUT_TONE[ph.statut] ?? 'bg-muted'}`}>{ph.num}. {ph.nom}</span>)}
          </div>
          {p.taches.length ? (
            <div className="space-y-1">
              <p className="text-[11px] font-semibold">Tâches</p>
              {p.taches.map((t) => (
                <div key={t.id} className="rounded-md bg-background/60 px-2 py-1.5">
                  <div className="flex items-start gap-2">
                    <span className="min-w-0 flex-1"><b className="font-mono text-[10px]">{t.id}</b> {t.titre}</span>
                    <StatutBadge s={t.statut} />
                  </div>
                  <p className="text-[10px] text-muted-foreground">{AGENT_NAMES[t.agent] ?? t.agent} · phase {t.phase}{t.tentatives ? ` · ${t.tentatives} échec(s)` : ''}</p>
                  {t.preuve ? <p className="break-all text-[10px] text-emerald-300/90">Preuve : {t.preuve}</p> : null}
                  {t.erreur ? <p className="break-all text-[10px] text-red-300">Erreur : {t.erreur}</p> : null}
                </div>
              ))}
            </div>
          ) : <p className="text-[11px] text-muted-foreground">Aucune tâche enregistrée.</p>}
          {p.livrables.length ? (
            <div className="space-y-1">
              <p className="text-[11px] font-semibold">Livrables vérifiés</p>
              {p.livrables.map((l) => (
                <div key={l.fichier} className="flex items-center gap-2 rounded-md bg-background/60 px-2 py-1.5">
                  {isImage(l.fichier) ? <ImageIcon className="h-3.5 w-3.5 shrink-0 text-muted-foreground" /> : <Package className="h-3.5 w-3.5 shrink-0 text-muted-foreground" />}
                  <span className="min-w-0 flex-1 truncate font-mono text-[11px]" title={`SHA-256 ${l.sha256}`}>{l.fichier} · {octets(l.octets)}</span>
                  {l.url ? <a href={l.url} download className="inline-flex items-center gap-1 rounded px-1.5 py-1 text-primary hover:bg-primary/10" aria-label={`Télécharger ${l.fichier}`}><Download className="h-3 w-3" /></a> : null}
                </div>
              ))}
              {p.livrables.filter((l) => l.url && isImage(l.fichier)).slice(0, 4).map((l) => (
                // eslint-disable-next-line @next/next/no-img-element
                <img key={`img-${l.fichier}`} src={`${l.url}&apercu=1`} alt={`Image générée ${l.fichier}`} className="max-h-48 rounded-md border border-border/50" />
              ))}
            </div>
          ) : null}
          {p.journal.length ? (
            <div>
              <button onClick={() => setLog((v) => !v)} className="flex items-center gap-1 text-[11px] font-semibold">{log ? <ChevronDown className="h-3 w-3" /> : <ChevronRight className="h-3 w-3" />} Journal ({p.journal.length})</button>
              {log ? (
                <pre className="mt-1 max-h-56 overflow-auto rounded-md bg-background/80 p-2 font-mono text-[10px] leading-relaxed whitespace-pre-wrap break-all">
                  {p.journal.map((j) => `${j.t.slice(11, 19)} [${j.agent ?? 'orchestrator'}] ${j.message}`).join('\n')}
                </pre>
              ) : null}
            </div>
          ) : null}
        </div>
      ) : null}
    </div>
  )
}

/** Projets du studio de production : progression réelle lue dans les manifestes de l'espace. */
export function ProductionPanel({ workspaceId }: { workspaceId: string }) {
  const [projets, setProjets] = useState<Projet[] | null>(null)
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const load = useCallback(async () => {
    setLoading(true)
    try {
      const res = await fetch(`/api/assistant/exports?workspaceId=${encodeURIComponent(workspaceId)}&projets=1`, { cache: 'no-store' })
      const j = await res.json().catch(() => ({}))
      if (!res.ok) { setError(j.error ?? `Erreur ${res.status}`); setProjets([]) } else { setError(null); setProjets(j.projets ?? []) }
    } catch (e) { console.error('Studio : chargement des projets', e); setError('Projets indisponibles') } finally { setLoading(false) }
  }, [workspaceId])
  useEffect(() => { load() }, [load])
  return (
    <div className="rounded-lg border border-border/50 bg-background/30 p-2.5">
      <div className="flex items-center gap-2">
        <Factory className="h-3.5 w-3.5 text-primary" />
        <p className="font-semibold">Projets du studio</p>
        <button onClick={load} disabled={loading} className="ml-auto inline-flex items-center gap-1 rounded px-2 py-1 text-[11px] hover:bg-secondary disabled:opacity-50">
          {loading ? <Loader2 className="h-3 w-3 animate-spin" /> : <RefreshCw className="h-3 w-3" />} Actualiser
        </button>
      </div>
      {error ? <p className="mt-1 text-[11px] text-amber-300">{error}</p> : null}
      {projets && !projets.length && !error ? <p className="mt-1 text-[11px] text-muted-foreground">Aucun projet pour l&apos;instant. Activez le Mode agents et le groupe Studio, puis décrivez ce que vous voulez produire.</p> : null}
      <div className="mt-2 space-y-2">{(projets ?? []).map((p) => <ProjetCard key={p.slug} p={p} />)}</div>
    </div>
  )
}
