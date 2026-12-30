import { prisma } from '@/lib/db'
import { recordUsage, QuotaError, type UsageInput } from '@/lib/billing/usage'
import { filterChain, modelCompatible, resolveFunding } from '@/lib/billing/wallet-core'
import { PLANS, effectivePlanId } from '@/lib/billing/plans'
import { isPlatformKey, platformModel, resolveApiKey, PLATFORM_BASE_URL, PLATFORM_DEFAULT_MODEL } from '@/lib/providers'

export interface LlmMessage { role: 'system' | 'user' | 'assistant'; content: string }
export interface LlmResult { content: string; tokens: number; provider: string; model: string; platformKey: boolean }

export interface ProviderCfg { id?: string; name: string; baseUrl: string; apiKey: string; model: string; timeout: number; maxRetries: number; platformKey: boolean }

/** Choix de routage pour une exécution : mission (prioritaire) puis agent puis espace. */
export interface RoutingChoice { agentSlug?: string; funding?: string | null; providerId?: string | null; model?: string | null }

export { isPlatformKey }

const DEFAULT_PROVIDER: ProviderCfg = {
  name: 'Abacus RouteLLM', baseUrl: PLATFORM_BASE_URL, apiKey: process.env.ABACUSAI_API_KEY ?? '',
  model: PLATFORM_DEFAULT_MODEL, timeout: 90000, maxRetries: 1, platformKey: true,
}

/**
 * Fournisseur principal puis secours, par priorité. Repli sur la clé plateforme si aucun n'est configuré.
 * Les fournisseurs du client (BYOK) ne sont utilisés que si l'offre active l'autorise (cas d'un passage à une offre inférieure).
 */
export async function getProviderChain(workspaceId: string, choice: RoutingChoice = {}): Promise<ProviderCfg[]> {
  const [rows, ws, agent] = await Promise.all([
    prisma.aiProvider.findMany({ where: { workspaceId, enabled: true }, orderBy: [{ isPrimary: 'desc' }, { priority: 'asc' }] }),
    prisma.workspace.findUnique({ where: { id: workspaceId }, select: { plan: true, subscriptionStatus: true, routingMode: true, defaultFunding: true } }),
    choice.agentSlug ? prisma.agent.findUnique({ where: { slug_workspaceId: { slug: choice.agentSlug, workspaceId } }, select: { providerId: true, model: true, funding: true } }) : null,
  ])
  const byok = ws ? PLANS[effectivePlanId(ws)].byok : false
  const funding = resolveFunding(choice.funding, agent?.funding, ws?.defaultFunding)
  const providerId = choice.providerId || agent?.providerId || null
  const wantedModel = choice.model || agent?.model || null
  const manual = ws?.routingMode === 'manual' && !!providerId
  const chain: ProviderCfg[] = []
  for (const p of rows) {
    if (!p.isPrimary && !p.isFallback && p.id !== providerId) continue
    const baseUrl = p.baseUrl.replace(/\/$/, '')
    const platformKey = isPlatformKey(baseUrl, p.apiKey)
    if (!platformKey && !byok) continue
    const apiKey = platformKey ? process.env.ABACUSAI_API_KEY ?? '' : resolveApiKey(baseUrl, p.apiKey)
    if (!apiKey) continue
    const useWanted = p.id === providerId && wantedModel && modelCompatible(p.models, wantedModel)
    const model = useWanted ? wantedModel! : p.models[0]
    chain.push({
      id: p.id, name: p.name, baseUrl, apiKey,
      model: platformKey ? platformModel(model) : model || DEFAULT_PROVIDER.model,
      timeout: Math.max(p.timeout, 60000), maxRetries: Math.min(p.maxRetries, 3), platformKey,
    })
  }
  // Financement plateforme sans fournisseur plateforme configuré : clé plateforme par défaut.
  const base = chain.length && !(funding === 'platform' && !chain.some((c) => c.platformKey)) ? chain : [...chain, DEFAULT_PROVIDER]
  const out = filterChain(base, { funding, providerId, manual })
  if (!out.length) {
    throw new QuotaError(funding === 'byok'
      ? 'Aucune clé personnelle (BYOK) active pour cette exécution. Kyrionn ne bascule jamais sur la clé plateforme sans votre choix : ajoutez une clé ou choisissez le financement « Plateforme ».'
      : 'Le fournisseur imposé pour cet agent est indisponible ou incompatible. Choisissez-en un autre ou repassez en routage automatique.', 'funding')
  }
  return out
}

export async function callLlm(workspaceId: string, messages: LlmMessage[], opts: { json?: boolean; maxTokens?: number; routing?: RoutingChoice; usage?: Omit<UsageInput, 'provider' | 'model' | 'tokens' | 'platformKey'> } = {}): Promise<LlmResult> {
  const chain = await getProviderChain(workspaceId, { agentSlug: opts.usage?.agentSlug, ...opts.routing })
  const errors: string[] = []
  for (const p of chain) {
    for (let attempt = 0; attempt <= p.maxRetries; attempt++) {
      const ctrl = new AbortController()
      const timer = setTimeout(() => ctrl.abort(), p.timeout)
      try {
        const res = await fetch(`${p.baseUrl}/chat/completions`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${p.apiKey}` },
          body: JSON.stringify({
            model: p.model, messages, max_tokens: opts.maxTokens ?? 2500, temperature: 0.3,
            ...(opts.json ? { response_format: { type: 'json_object' } } : {}),
          }),
          signal: ctrl.signal,
        })
        if (!res.ok) {
          const retryable = res.status === 429 || res.status >= 500
          errors.push(`${p.name}: HTTP ${res.status}`)
          if (!retryable) break
          await new Promise((r) => setTimeout(r, 1000 * (attempt + 1)))
          continue
        }
        const data = await res.json()
        const content: string = data?.choices?.[0]?.message?.content ?? ''
        if (!content) { errors.push(`${p.name}: réponse vide`); continue }
        const tokens: number = data?.usage?.total_tokens ?? Math.ceil((JSON.stringify(messages).length + content.length) / 4)
        if (opts.usage) await recordUsage(workspaceId, { ...opts.usage, provider: p.name, model: p.model, tokens, platformKey: p.platformKey })
        return { content, tokens, provider: p.name, model: p.model, platformKey: p.platformKey }
      } catch (e) {
        errors.push(`${p.name}: ${(e as Error).name === 'AbortError' ? 'timeout' : (e as Error).message}`)
      } finally {
        clearTimeout(timer)
      }
    }
  }
  throw new Error(`Tous les fournisseurs ont échoué — ${errors.join(' ; ')}`)
}

/** Extrait un objet JSON d'une réponse de modèle (tolère les blocs ```json). */
export function extractJson(text: string): unknown {
  const cleaned = text.replace(/```(?:json)?/g, '').trim()
  const start = cleaned.indexOf('{')
  const end = cleaned.lastIndexOf('}')
  if (start === -1 || end <= start) throw new Error('Aucun JSON dans la réponse')
  return JSON.parse(cleaned.slice(start, end + 1))
}
