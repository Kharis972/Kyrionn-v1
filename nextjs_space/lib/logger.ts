import { randomUUID } from 'crypto'

type Level = 'debug' | 'info' | 'warn' | 'error'
const SECRET_KEYS = /(key|secret|token|password|authorization|cookie)/i

function scrub(data: Record<string, unknown>): Record<string, unknown> {
  const out: Record<string, unknown> = {}
  for (const [k, v] of Object.entries(data)) out[k] = SECRET_KEYS.test(k) ? '[masqué]' : v
  return out
}

/** Journal structuré JSON (une ligne par événement). Les champs ressemblant à des secrets sont masqués. */
export function log(level: Level, event: string, data: Record<string, unknown> = {}) {
  const line = JSON.stringify({ ts: new Date().toISOString(), level, event, ...scrub(data) })
  if (level === 'error') console.error(line)
  else if (level === 'warn') console.warn(line)
  else console.log(line)
}

export function correlationId(req?: Request): string {
  return req?.headers.get('x-correlation-id') || randomUUID()
}
