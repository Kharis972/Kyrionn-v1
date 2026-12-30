/**
 * Exécutions d'outils en cours, par conversation (mémoire du serveur).
 * Une coupure réseau n'arrête plus l'exécution : seule une annulation explicite (bouton Arrêter) le fait.
 */
interface Run { ctrl: AbortController; userId: string }
const g = globalThis as unknown as { __kyrionnRuns?: Map<string, Run> }
const runs = (g.__kyrionnRuns ??= new Map())

export function registerRun(conversationId: string, userId: string, ctrl: AbortController) {
  runs.get(conversationId)?.ctrl.abort() // une seule exécution à la fois par conversation
  runs.set(conversationId, { ctrl, userId })
}

export function finishRun(conversationId: string, ctrl: AbortController) {
  if (runs.get(conversationId)?.ctrl === ctrl) runs.delete(conversationId)
}

export function isRunning(conversationId: string) { return runs.has(conversationId) }

/** Annule l'exécution de la conversation si elle appartient à cet utilisateur. */
export function cancelRun(conversationId: string, userId: string) {
  const r = runs.get(conversationId)
  if (!r || r.userId !== userId) return false
  r.ctrl.abort()
  runs.delete(conversationId)
  return true
}
