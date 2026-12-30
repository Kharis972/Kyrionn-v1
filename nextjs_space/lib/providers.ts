import { MODEL_COST_MICROS_PER_MTOK } from '@/lib/billing/costs'

/** Hôtes autorisés à recevoir la clé plateforme. Comparaison stricte du nom d'hôte (pas de sous-chaîne). */
const PLATFORM_HOSTS = new Set(['apps.abacus.ai', 'routellm.abacus.ai'])
export const PLATFORM_BASE_URL = 'https://apps.abacus.ai/v1'
export const PLATFORM_DEFAULT_MODEL = 'gpt-6.1-terra'

function parse(baseUrl: string): URL | null {
  try { return new URL(baseUrl) } catch { return null }
}

export function isPlatformHost(baseUrl: string): boolean {
  const u = parse(baseUrl)
  return !!u && u.protocol === 'https:' && PLATFORM_HOSTS.has(u.hostname)
}

/** Un appel est facturé en crédits s'il utilise la clé plateforme (hôte Abacus, sans clé client ou avec la clé plateforme). */
export function isPlatformKey(baseUrl: string, apiKey: string | null | undefined): boolean {
  return isPlatformHost(baseUrl) && (!apiKey || apiKey === process.env.ABACUSAI_API_KEY)
}

/** La clé plateforme n'est JAMAIS envoyée à un hôte autre qu'Abacus. */
export function resolveApiKey(baseUrl: string, apiKey: string | null | undefined): string {
  if (apiKey) return apiKey
  return isPlatformHost(baseUrl) ? process.env.ABACUSAI_API_KEY ?? '' : ''
}

/** Avec la clé plateforme, seuls les modèles dont le coût est connu sont autorisés (sinon un modèle coûteux serait sous-facturé). */
export function platformModel(model: string | undefined | null): string {
  return model && model in MODEL_COST_MICROS_PER_MTOK ? model : PLATFORM_DEFAULT_MODEL
}

const PRIVATE_HOST = /^(localhost|.*\.local|.*\.internal|metadata\.google\.internal)$/i
const IPV4 = /^\d{1,3}(\.\d{1,3}){3}$/

/** Validation anti-SSRF de l'URL d'un fournisseur client : HTTPS, nom d'hôte public, pas d'IP littérale. */
export function validateProviderUrl(baseUrl: string): string | null {
  const u = parse(baseUrl)
  if (!u) return 'URL invalide'
  if (u.protocol !== 'https:') return 'HTTPS obligatoire'
  if (u.username || u.password) return 'Identifiants interdits dans l\'URL'
  const h = u.hostname
  if (PRIVATE_HOST.test(h) || IPV4.test(h) || h.includes(':') || h.startsWith('[')) return 'Hôte non autorisé (adresse IP ou réseau interne)'
  if (!h.includes('.')) return 'Nom d\'hôte invalide'
  return null
}
