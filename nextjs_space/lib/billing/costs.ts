/**
 * Coûts IA réels estimés, en micro-euros (1 € = 1 000 000 µ€) par million de tokens (tarif mixte entrée/sortie).
 * HYPOTHÈSES à ajuster avec les factures réelles des fournisseurs (voir docs/MONETISATION.md).
 */
export const MODEL_COST_MICROS_PER_MTOK: Record<string, number> = {
  'gpt-6.1-terra': 3_000_000,
  'gpt-6-luna': 1_000_000,
  'gemini-4-neon': 500_000,
}
export const DEFAULT_COST_MICROS_PER_MTOK = 3_000_000

/** Multiplicateur de marge appliqué au coût réel pour obtenir les crédits débités (marge brute IA ≈ 67 %). */
export const CREDIT_MARKUP = 3
/** 1 crédit = 0,01 € = 10 000 µ€. */
export const MICROS_PER_CREDIT = 10_000

export function costMicros(model: string, tokens: number): number {
  const rate = MODEL_COST_MICROS_PER_MTOK[model] ?? DEFAULT_COST_MICROS_PER_MTOK
  return Math.ceil((Math.max(0, tokens) * rate) / 1_000_000)
}

/** Crédits à débiter pour un appel. Minimum 1 crédit par appel facturable (plateforme). BYOK = 0. */
export function creditsForCall(model: string, tokens: number, platformKey: boolean): number {
  if (!platformKey) return 0
  return Math.max(1, Math.ceil((costMicros(model, tokens) * CREDIT_MARKUP) / MICROS_PER_CREDIT))
}

export interface Balance { includedLeft: number; purchased: number; overageLeft: number; rollover?: number; promo?: number; reserved?: number }
export interface Allocation { included: number; purchased: number; overage: number }

/**
 * Répartit un débit : d'abord les crédits inclus du forfait, puis les crédits achetés,
 * puis le dépassement autorisé (plafonné). Un éventuel reliquat (appel déjà effectué qui
 * dépasse le solde) est imputé aux crédits inclus : c'est une perte absorbée par la plateforme,
 * jamais une facture surprise pour le client.
 */
export function allocate(charge: number, b: Balance): Allocation {
  let rest = Math.max(0, charge)
  const included = Math.min(rest, Math.max(0, b.includedLeft)); rest -= included
  const purchased = Math.min(rest, Math.max(0, b.purchased)); rest -= purchased
  const overage = Math.min(rest, Math.max(0, b.overageLeft)); rest -= overage
  return { included: included + rest, purchased, overage }
}

export function available(b: Balance): number {
  return Math.max(0, Math.max(0, b.includedLeft) + Math.max(0, b.rollover ?? 0) + Math.max(0, b.promo ?? 0) + Math.max(0, b.purchased) + Math.max(0, b.overageLeft) - Math.max(0, b.reserved ?? 0))
}
