/** Utilitaires du proxy d'aperçu (fonctions pures, testées dans scripts/tests/deploy.test.ts). */

export const previewPrefix = (procId: string) => `/api/assistant/preview/${procId}/`

/** Les chemins absolus (« /assets/x.js ») sont réécrits vers le préfixe d'aperçu, et une balise <base> fixe les chemins relatifs. */
export function rewriteHtml(html: string, prefix: string) {
  const withAbs = html.replace(/(\s(?:src|href|action)=["'])\/(?!\/)/gi, `$1${prefix}`)
  const base = `<base href="${prefix}">`
  return /<head[^>]*>/i.test(withAbs) ? withAbs.replace(/<head[^>]*>/i, (m) => `${m}${base}`) : base + withAbs
}

/** Cookies transmis à l'application prévisualisée : jamais les cookies de session de KYRIONN. */
export function filterCookies(header: string | null) {
  if (!header) return ''
  return header.split(/;\s*/).filter((c) => c && !/^(__Secure-|__Host-)?(authjs|next-auth)\./i.test(c)).join('; ')
}
