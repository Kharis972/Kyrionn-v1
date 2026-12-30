/** Masque les secrets courants avant tout enregistrement (historique, journaux). */
const PATTERNS: RegExp[] = [
  /\b(sk|rk|pk)_(live|test)_[A-Za-z0-9]{8,}/g,
  /\bsk-[A-Za-z0-9_-]{16,}/g,
  /\bwhsec_[A-Za-z0-9]{8,}/g,
  /\bAKIA[0-9A-Z]{16}\b/g,
  /\bgh[pousr]_[A-Za-z0-9]{20,}/g,
  /\bxox[abprs]-[A-Za-z0-9-]{10,}/g,
  /(Bearer\s+)[A-Za-z0-9._~+/-]{12,}=*/gi,
  /((?:password|passwd|pwd|secret|token|api[_-]?key)\s*[=:]\s*)("[^"]*"|'[^']*'|\S+)/gi,
  /(postgres(?:ql)?:\/\/[^:\s]+:)[^@\s]+@/gi,
  /-----BEGIN [A-Z ]*PRIVATE KEY-----[\s\S]*?-----END [A-Z ]*PRIVATE KEY-----/g,
]

export function redact(text: string, max = 2000): string {
  let out = String(text ?? '')
  for (const re of PATTERNS) {
    out = out.replace(re, (m, p1) => (typeof p1 === 'string' && /[=:\s/]$/.test(p1) ? `${p1}[MASQUÉ]` : '[MASQUÉ]'))
  }
  return out.length > max ? out.slice(0, max) + '…' : out
}

/** Remplace les valeurs exactes du coffre de secrets (≥ 6 caractères) dans un résultat d'outil, récursivement. */
export function maskValues<T>(value: T, secrets: string[]): T {
  const list = secrets.filter((v) => v && v.length >= 6).sort((a, b) => b.length - a.length)
  if (!list.length) return value
  const walk = (v: unknown): unknown => {
    if (typeof v === 'string') { let o = v; for (const x of list) if (o.includes(x)) o = o.split(x).join('[SECRET MASQUÉ]'); return o }
    if (Array.isArray(v)) return v.map(walk)
    if (v && typeof v === 'object') return Object.fromEntries(Object.entries(v).map(([k, x]) => [k, walk(x)]))
    return v
  }
  return walk(value) as T
}

export function redactArgs(args: Record<string, unknown>): Record<string, unknown> {
  const out: Record<string, unknown> = {}
  for (const [k, v] of Object.entries(args ?? {})) {
    if (k === 'contenu' || k === 'nouveau' || k === 'ancien') out[k] = `[${String(v ?? '').length} caractères]`
    else out[k] = typeof v === 'string' ? redact(v, 500) : v
  }
  return out
}
