/**
 * Tests HTTP contre le serveur en cours d'exécution (http://localhost:3000) :
 * isolation entre clients, fonctions payantes inaccessibles sur Free, back-office réservé aux admins.
 * Lancement : yarn -s tsx --require dotenv/config scripts/tests/http-isolation.ts
 */
import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { prisma } from '../../lib/db'

const B = process.env.TEST_BASE_URL ?? 'http://localhost:3000'
const results: string[] = []
const check = (name: string, cond: boolean, detail = '') => { results.push(`${cond ? 'OK  ' : 'ÉCHEC'} ${name}${detail ? ` (${detail})` : ''}`); if (!cond) process.exitCode = 1 }

class Client {
  jar = new Map<string, string>()
  cookie() { return [...this.jar].map(([k, v]) => `${k}=${v}`).join('; ') }
  async req(path: string, init: RequestInit = {}) {
    const res = await fetch(B + path, { ...init, redirect: 'manual', headers: { ...(init.headers ?? {}), cookie: this.cookie() } })
    for (const c of res.headers.getSetCookie()) { const [kv] = c.split(';'); const i = kv.indexOf('='); this.jar.set(kv.slice(0, i), kv.slice(i + 1)) }
    return res
  }
  json(path: string, method: string, body?: unknown) {
    return this.req(path, { method, headers: { 'Content-Type': 'application/json' }, body: body === undefined ? undefined : JSON.stringify(body) })
  }
  async signupAndLogin(email: string, password: string) {
    const s = await this.json('/api/signup', 'POST', { email, password, name: 'QA' })
    assert.equal(s.status, 200, `signup ${s.status}`)
    const { csrfToken } = await (await this.req('/api/auth/csrf')).json()
    const form = new URLSearchParams({ csrfToken, email, password, json: 'true' })
    await this.req('/api/auth/callback/credentials', { method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' }, body: form.toString() })
    const sess = await (await this.req('/api/auth/session')).json()
    assert.equal(sess?.user?.email, email, 'session')
    const m = await prisma.workspaceMember.findFirstOrThrow({ where: { user: { email } }, orderBy: { createdAt: 'asc' } })
    return m.workspaceId
  }
}

async function main() {
  const tag = randomUUID().slice(0, 8)
  const pwd = `Qa!${randomUUID().slice(0, 12)}`
  const A = new Client(); const Bc = new Client()
  const wsA = await A.signupAndLogin(`qa+a${tag}@example.com`, pwd)
  const wsB = await Bc.signupAndLogin(`qa+b${tag}@example.com`, pwd)

  // Données de A
  const conv = await (await A.json('/api/conversations', 'POST', { workspaceId: wsA })).json()
  const convId = conv?.conversation?.id as string
  check('A crée une conversation', !!convId)
  const auto = await A.json('/api/automations', 'POST', { workspaceId: wsA, name: 'QA auto', description: '', schedule: '' })
  const autoId = (await auto.json())?.automation?.id as string
  check('A crée une automatisation manuelle (Free)', !!autoId, String(auto.status))

  // Isolation : B ne doit ni lire ni modifier les données de A
  const r1 = await Bc.req(`/api/conversations/${convId}/messages`)
  check('B ne lit pas les messages de A', r1.status === 404 || r1.status === 403, String(r1.status))
  const r2 = await Bc.req(`/api/conversations/${convId}`, { method: 'DELETE' })
  check('B ne supprime pas la conversation de A', r2.status === 404 || r2.status === 403, String(r2.status))
  check('la conversation de A existe toujours', !!(await prisma.conversation.findUnique({ where: { id: convId } })))
  const r3 = await Bc.json(`/api/automations/${autoId}`, 'PATCH', { enabled: false })
  check('B ne modifie pas l’automatisation de A', r3.status === 404 || r3.status === 403, String(r3.status))
  const r4 = await Bc.json('/api/conversations', 'POST', { workspaceId: wsA })
  check('B ne crée rien dans l’espace de A', r4.status === 403 || r4.status === 404, String(r4.status))
  const r5 = await Bc.json('/api/automations', 'POST', { workspaceId: wsA, name: 'intrus', description: '', schedule: '' })
  check('B ne crée pas d’automatisation chez A', r5.status === 403 || r5.status === 404, String(r5.status))
  const r6 = await Bc.json('/api/chat', 'POST', { conversationId: convId, message: 'bonjour', workspaceId: wsA })
  check('B ne discute pas dans la conversation de A', r6.status === 403 || r6.status === 404, String(r6.status))
  const provsB = await (await Bc.req('/api/providers')).json()
  const leak = JSON.stringify(provsB).match(/"(apiKey|key)"\s*:\s*"[^"]+"/)
  check('la liste des fournisseurs ne renvoie aucune clé', !leak)

  // Fonctions payantes sur Free
  const sched = await A.json('/api/automations', 'POST', { workspaceId: wsA, name: 'planifiée', description: '', schedule: '0 9 * * *' })
  check('Free : automatisation planifiée refusée', sched.status === 402 || sched.status === 403, String(sched.status))
  const ov = await A.json('/api/billing/overage', 'PATCH', { enabled: true, capCents: 50000 })
  check('Free : dépassement refusé', ov.status === 403, String(ov.status))
  const ovMax = await A.json('/api/billing/overage', 'PATCH', { enabled: true, capCents: 10_000_000 })
  check('plafond de dépassement > 500 € refusé', ovMax.status === 400, String(ovMax.status))
  const byok = await A.json('/api/providers', 'POST', { name: 'Mon OpenAI', baseUrl: 'https://api.openai.com/v1', apiKey: 'sk-test-qa', models: ['gpt-x'] })
  check('Free : BYOK refusé', byok.status === 402 || byok.status === 403, String(byok.status))
  const ssrf = await A.json('/api/providers', 'POST', { name: 'SSRF', baseUrl: 'http://169.254.169.254/latest', apiKey: '', models: [] })
  check('URL interne refusée', ssrf.status >= 400, String(ssrf.status))
  const ck = await A.json('/api/billing/checkout', 'POST', { kind: 'plan', plan: 'enterprise', interval: 'month' })
  check('checkout Enterprise (non self-serve) refusé', ck.status === 400 || ck.status === 503, String(ck.status))

  // Back-office
  const adm = await A.json('/api/admin/credits', 'POST', { workspaceId: wsA, delta: 100000, note: 'auto-crédit' })
  check('utilisateur standard : ajout de crédits admin refusé', adm.status === 403, String(adm.status))
  const admPage = await A.req('/admin')
  check('utilisateur standard : page /admin introuvable', admPage.status === 404, String(admPage.status))
  const ws = await prisma.workspace.findUniqueOrThrow({ where: { id: wsA } })
  check('aucun crédit obtenu gratuitement', ws.purchasedCredits === 0 && ws.plan === 'free', `${ws.purchasedCredits} / ${ws.plan}`)
  check('B reste sur Free', (await prisma.workspace.findUniqueOrThrow({ where: { id: wsB } })).plan === 'free')

  console.log(results.join('\n'))
  await prisma.$disconnect()
}

main().catch(async (e) => { console.error(results.join('\n')); console.error(e); process.exitCode = 1; await prisma.$disconnect() })
