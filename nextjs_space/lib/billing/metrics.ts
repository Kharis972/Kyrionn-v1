/** Calculs financiers purs (centimes entiers) — testables sans base. */
export const microsToCents = (micros: number) => Math.round(micros / 10000)

/** Marge brute en pourcentage entier (null si aucun revenu). */
export function grossMarginPct(revenueCents: number, costCents: number): number | null {
  if (revenueCents <= 0) return null
  return Math.round(((revenueCents - costCents) / revenueCents) * 100)
}

/** LTV estimée = ARPU mensuel × marge brute / churn mensuel. Null si churn nul (non calculable honnêtement). */
export function estimateLtvCents(arpuCents: number, marginPct: number | null, monthlyChurnPct: number | null): number | null {
  if (marginPct === null || !monthlyChurnPct || monthlyChurnPct <= 0) return null
  return Math.round((arpuCents * (marginPct / 100)) / (monthlyChurnPct / 100))
}

export function ratioPct(part: number, whole: number): number | null {
  return whole > 0 ? Math.round((part / whole) * 1000) / 10 : null
}
