import dns from 'node:dns'
import net from 'node:net'
import http from 'node:http'
import https from 'node:https'
import { ToolError } from './workspace-fs'
import { toolsConfig } from './config'

/** Adresse IP publique (refuse boucle locale, réseaux privés, lien local / métadonnées cloud, CGNAT, multicast). */
export function isPublicIp(ip: string): boolean {
  if (net.isIPv4(ip)) {
    const [a, b] = ip.split('.').map(Number)
    if (a === 0 || a === 10 || a === 127 || a >= 224) return false
    if (a === 169 && b === 254) return false
    if (a === 172 && b >= 16 && b <= 31) return false
    if (a === 192 && b === 168) return false
    if (a === 100 && b >= 64 && b <= 127) return false
    if (a === 192 && b === 0) return false
    if (a === 198 && (b === 18 || b === 19)) return false
    return true
  }
  if (net.isIPv6(ip)) {
    const l = ip.toLowerCase()
    if (l === '::' || l === '::1') return false
    const mapped = l.match(/^::ffff:(\d+\.\d+\.\d+\.\d+)$/)
    if (mapped) return isPublicIp(mapped[1])
    if (/^(fc|fd|fe8|fe9|fea|feb|ff)/.test(l)) return false
    return true
  }
  return false
}

export function validatePublicUrl(raw: string): URL {
  let u: URL
  try { u = new URL(raw) } catch { throw new ToolError('URL invalide', 'invalide') }
  if (u.protocol !== 'https:' && u.protocol !== 'http:') throw new ToolError('Seuls HTTP et HTTPS sont autorisés', 'refuse')
  if (u.username || u.password) throw new ToolError('Identifiants interdits dans l\'URL', 'refuse')
  if (u.port && !['80', '443'].includes(u.port)) throw new ToolError('Seuls les ports 80 et 443 sont autorisés', 'refuse')
  const h = u.hostname.replace(/^\[|\]$/g, '')
  if (/^(localhost|.*\.local|.*\.internal|.*\.localhost)$/i.test(h)) throw new ToolError('Hôte interne refusé', 'refuse')
  if (net.isIP(h) && !isPublicIp(h)) throw new ToolError('Adresse IP interne refusée', 'refuse')
  return u
}

/** Résolution DNS validée AU MOMENT de la connexion (protection contre le DNS rebinding). */
const safeLookup: net.LookupFunction = (hostname, options, cb) => {
  dns.lookup(hostname, { all: true }, (err, addrs) => {
    if (err) return (cb as any)(err)
    const list = (addrs as dns.LookupAddress[])
    const bad = list.find((a) => !isPublicIp(a.address))
    if (bad || !list.length) return (cb as any)(new ToolError(`Hôte résolu vers une adresse interne (${bad?.address ?? 'aucune'}) : refusé`, 'refuse'))
    if ((options as any)?.all) return (cb as any)(null, list)
    ;(cb as any)(null, list[0].address, list[0].family)
  })
}

const MAX_BYTES = 2_000_000
const ALLOWED_TYPES = /^(text\/|application\/(json|xml|xhtml\+xml|ld\+json|javascript)|application\/[\w.+-]*\+json)/i

function requestOnce(u: URL, signal?: AbortSignal, headers: Record<string, string> = {}): Promise<{ status: number; headers: http.IncomingHttpHeaders; body: string; truncated: boolean }> {
  return new Promise((resolve, reject) => {
    const mod = u.protocol === 'https:' ? https : http
    const req = mod.request(u, { method: 'GET', lookup: safeLookup, timeout: 15_000, signal, headers: { 'User-Agent': 'KYRIONN-Assistant/1.0 (+https://kyrionn-v1.com)', Accept: 'text/html,application/json,text/plain;q=0.9,*/*;q=0.5', ...headers } }, (res) => {
      const status = res.statusCode ?? 0
      if (status >= 300 && status < 400) { res.resume(); return resolve({ status, headers: res.headers, body: '', truncated: false }) }
      const type = String(res.headers['content-type'] ?? '')
      if (type && !ALLOWED_TYPES.test(type)) { res.destroy(); return reject(new ToolError(`Type de contenu non pris en charge : ${type}`, 'refuse')) }
      let size = 0
      const chunks: Buffer[] = []
      let truncated = false
      res.on('data', (c: Buffer) => {
        size += c.length
        if (size > MAX_BYTES) { truncated = true; res.destroy(); return }
        chunks.push(c)
      })
      const done = () => resolve({ status, headers: res.headers, body: Buffer.concat(chunks).toString('utf8'), truncated })
      res.on('end', done)
      res.on('close', done)
    })
    req.on('timeout', () => req.destroy(new ToolError('Délai dépassé (15 s)', 'delai')))
    req.on('error', reject)
    req.end()
  })
}

export async function safeFetch(raw: string, signal?: AbortSignal, headers?: Record<string, string>) {
  let u = validatePublicUrl(raw)
  for (let hop = 0; hop <= 3; hop++) {
    const r = await requestOnce(u, signal, headers)
    if (r.status >= 300 && r.status < 400 && r.headers.location) {
      u = validatePublicUrl(new URL(String(r.headers.location), u).toString())
      continue
    }
    return { url: u.toString(), ...r }
  }
  throw new ToolError('Trop de redirections', 'refuse')
}

const ENTITIES: Record<string, string> = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ', eacute: 'é', egrave: 'è', agrave: 'à', ccedil: 'ç' }
export function htmlToText(html: string): { title: string; text: string } {
  const title = (html.match(/<title[^>]*>([\s\S]*?)<\/title>/i)?.[1] ?? '').trim()
  const text = html
    .replace(/<(script|style|noscript|svg|nav|footer|header|iframe)[\s\S]*?<\/\1>/gi, ' ')
    .replace(/<!--[\s\S]*?-->/g, ' ')
    .replace(/<(br|\/p|\/div|\/h\d|\/li|\/tr|\/pre)[^>]*>/gi, '\n')
    .replace(/<li[^>]*>/gi, '\n• ')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&(#\d+|#x[0-9a-f]+|\w+);/gi, (m, e: string) => e[0] === '#' ? String.fromCodePoint(e[1] === 'x' || e[1] === 'X' ? parseInt(e.slice(2), 16) : Number(e.slice(1))) : ENTITIES[e.toLowerCase()] ?? m)
    .replace(/[ \t\f\v]+/g, ' ')
    .replace(/\n\s*\n\s*/g, '\n\n')
    .trim()
  return { title: htmlToTextTitle(title), text }
}
function htmlToTextTitle(t: string) { return t.replace(/\s+/g, ' ').slice(0, 200) }

export async function readWebPage(url: string, signal?: AbortSignal, maxChars = 20_000) {
  const r = await safeFetch(url, signal)
  if (r.status >= 400) throw new ToolError(`La page a répondu HTTP ${r.status}`, 'http')
  const type = String(r.headers['content-type'] ?? '')
  const { title, text } = /html/i.test(type) || /<html/i.test(r.body.slice(0, 500)) ? htmlToText(r.body) : { title: '', text: r.body }
  return { source: r.url, titre: title, statut_http: r.status, contenu: text.slice(0, maxChars), tronque: r.truncated || text.length > maxChars }
}

export interface SearchResult { titre: string; url: string; extrait: string }

/** Recherche Web : API Brave Search si une clé est configurée, sinon repli sur la recherche Wikipédia (fr + en). */
export async function searchWeb(query: string, signal?: AbortSignal): Promise<{ fournisseur: string; requete: string; resultats: SearchResult[]; avertissement?: string }> {
  const q = query.trim().slice(0, 300)
  if (!q) throw new ToolError('Requête vide', 'invalide')
  const cfg = toolsConfig()
  if (cfg.braveKey) {
    const r = await safeFetch(`https://api.search.brave.com/res/v1/web/search?q=${encodeURIComponent(q)}&count=8`, signal, { 'X-Subscription-Token': cfg.braveKey, Accept: 'application/json' })
    if (r.status !== 200) throw new ToolError(`Brave Search a répondu HTTP ${r.status}`, 'http')
    const data = JSON.parse(r.body)
    const resultats = (data?.web?.results ?? []).slice(0, 8).map((x: any) => ({ titre: String(x.title ?? ''), url: String(x.url ?? ''), extrait: htmlToText(String(x.description ?? '')).text.slice(0, 300) }))
    return { fournisseur: 'Brave Search', requete: q, resultats }
  }
  const resultats: SearchResult[] = []
  for (const lang of ['fr', 'en']) {
    const r = await safeFetch(`https://${lang}.wikipedia.org/w/api.php?action=query&list=search&srsearch=${encodeURIComponent(q)}&srlimit=4&format=json&utf8=1`, signal)
    if (r.status !== 200) continue
    const data = JSON.parse(r.body)
    for (const x of data?.query?.search ?? []) {
      resultats.push({ titre: `${x.title} (Wikipédia ${lang})`, url: `https://${lang}.wikipedia.org/wiki/${encodeURIComponent(String(x.title).replace(/ /g, '_'))}`, extrait: htmlToText(String(x.snippet ?? '')).text.slice(0, 300) })
    }
  }
  return { fournisseur: 'Wikipédia (repli)', requete: q, resultats, avertissement: 'Recherche limitée à Wikipédia : aucune clé BRAVE_SEARCH_API_KEY configurée. Pour une documentation précise, utilisez lire_page_web avec l\'URL officielle (ex. https://nextjs.org/docs, https://developer.mozilla.org).' }
}
