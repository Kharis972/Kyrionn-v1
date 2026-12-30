export const dynamic = 'force-dynamic'
import { NextResponse } from 'next/server'
import { auth } from '@/auth'
import { prisma } from '@/lib/db'
import { assertCanConsume, recordUsage, QuotaError } from '@/lib/billing/usage'
import { getProviderChain } from '@/lib/llm'
import { rateLimit } from '@/lib/rate-limit'
import { AGENT_TOOL, toolsConfig } from '@/lib/tools/config'
import { toolsPrompt } from '@/lib/tools/registry'
import { orchestratorPrompt } from '@/lib/tools/agents-mode'
import { baseMessages, resolveEnabledTools, sessionInfo, streamToolRun, workspaceForTools } from '@/lib/tools/server'
import { longMessagePointer, saveLongMessage } from '@/lib/tools/inputs'
import { loadGitContext } from '@/lib/github'
import { groupOf } from '@/lib/tools/config'

/** Longueur maximale d'un message (variable KYRIONN_MAX_MESSAGE_CHARS). Au-delà de quelques dizaines de milliers de caractères,
 *  le texte complet est déposé dans l'espace de travail (Mode agents) pour être lu par morceaux. */
const MAX_MESSAGE = Number(process.env.KYRIONN_MAX_MESSAGE_CHARS) || 200_000
const INLINE_TOOLS_MAX = 30_000
const INLINE_CHAT_MAX = 60_000

export async function POST(req: Request) {
  const session = await auth()
  if (!session?.user?.id) return NextResponse.json({ error: 'Non autorisé' }, { status: 401 })

  const body = await req.json()
  const { conversationId, message, workspaceId } = body ?? {}
  if (typeof workspaceId !== 'string') return NextResponse.json({ error: 'Espace requis' }, { status: 400 })

  if (!message || typeof message !== 'string') return NextResponse.json({ error: 'Message requis' }, { status: 400 })
  if (message.length > MAX_MESSAGE) return NextResponse.json({ error: `Message trop long (${MAX_MESSAGE.toLocaleString('fr-FR')} caractères max.). Pour un dossier complet, utilisez le bouton trombone (import de fichiers, de dossier ou d'archive .zip).` }, { status: 400 })
  if (!rateLimit(`chat:${session.user.id}`, 30, 60_000)) return NextResponse.json({ error: 'Trop de messages, patientez une minute' }, { status: 429 })

  // Verify workspace access
  const member = await prisma.workspaceMember.findFirst({
    where: { userId: session.user.id, workspaceId },
  })
  if (!member) return NextResponse.json({ error: 'Accès refusé' }, { status: 403 })

  // Choix par mission (financement / fournisseur), figé pour toute l'exécution, y compris les sous-agents.
  let chain: Awaited<ReturnType<typeof getProviderChain>>
  try {
    chain = await getProviderChain(workspaceId, {
      funding: typeof body.funding === 'string' ? body.funding : null,
      providerId: typeof body.providerId === 'string' ? body.providerId : null,
    })
    await assertCanConsume(workspaceId, { platformKey: chain[0].platformKey })
  } catch (e) {
    if (e instanceof QuotaError) return NextResponse.json({ error: e.message, code: e.code, upgrade: true }, { status: 402 })
    throw e
  }

  // Conversation existante : vérifier l'appartenance
  let convId = typeof conversationId === 'string' ? conversationId : undefined
  if (convId) {
    const own = await prisma.conversation.findFirst({ where: { id: convId, workspaceId, userId: session.user.id }, select: { id: true } })
    if (!own) return NextResponse.json({ error: 'Conversation introuvable' }, { status: 404 })
  }

  // Historique (le message courant n'est enregistré qu'après une réponse valide du fournisseur,
  // pour qu'un échec ne laisse pas de message orphelin dupliqué à la tentative suivante)
  const history = convId
    ? await prisma.message.findMany({ where: { conversationId: convId }, orderBy: { createdAt: 'desc' }, take: 19 })
    : []

  const systemPrompt = `Tu es KYRIONN, l'assistant d'orchestration multi-agents d'OBSYR, avec 20 agents spécialisés (studio de production : Product Manager, Architecte, UI/UX, Frontend, Backend/API, Data, Mobile, DevOps, QA, Sécurité, Documentation, Création visuelle, Livraison, Relecteur ; et Full-Stack, Next.js, IA/LLM, Analytics, Facturation, sous la direction de l'Orchestrateur). Réponds en français, de manière structurée et précise.`
  const plainChatRules = `\n\nCETTE RÉPONSE EST EN MODE CONVERSATION SIMPLE : aucun agent n'est lancé et aucun outil n'est disponible (pas de fichiers, pas de terminal, pas de Web). Tu peux conseiller, expliquer et écrire du code dans ta réponse, mais ne prétends jamais avoir créé des fichiers, exécuté du code ou fait travailler des agents.
Si l'utilisateur demande de créer une application, de réaliser ou d'exécuter quelque chose, explique en une phrase qu'il doit activer le « Mode agents » et les outils (bouton clé à molette à gauche du champ de saisie) : l'Orchestrateur confiera alors réellement chaque partie aux agents, qui écriront les fichiers et lanceront les commandes dans un espace de travail dédié. Puis donne quand même la meilleure aide possible en texte.
Si l'utilisateur donne un dépôt Git/GitHub ou veut travailler sur un dépôt : ne dis JAMAIS que KYRIONN ne peut pas cloner ou modifier un dépôt et ne lui demande pas quelle interface il utilise. Explique que KYRIONN le fait lui-même : activer le « Mode agents » avec la famille d'outils « Git / GitHub », puis renvoyer la demande ; pour un dépôt privé ou pour publier les modifications, le propriétaire ajoute d'abord un jeton GitHub dans Paramètres → GitHub.
Pour faire traiter un dossier entier, l'utilisateur peut l'importer avec le bouton trombone (fichiers, dossier ou archive .zip) en Mode agents.`

  // Mode outils (fichiers / terminal / Web) : uniquement si activé sur le serveur ET demandé par l'utilisateur
  if (Array.isArray(body.tools) && body.tools.length && toolsConfig().enabled) {
    const { groups, enabled } = resolveEnabledTools(member.role, body.tools)
    if (enabled.size) {
      const wsDir = workspaceForTools(workspaceId, enabled)
      if (!convId) {
        const conv = await prisma.conversation.create({ data: { title: message.slice(0, 60), userId: session.user.id, workspaceId } })
        convId = conv.id
      }
      await prisma.message.create({ data: { conversationId: convId, role: 'user', content: message } })
      const hist = history.reverse().map((m) => ({ role: m.role, content: m.content }))
      // Message très long : texte complet déposé dans entrees/ et lu par morceaux par les agents
      let modelMessage = message
      if (message.length > INLINE_TOOLS_MAX) {
        if (wsDir) modelMessage = longMessagePointer(message, saveLongMessage(wsDir, message))
        else modelMessage = `${message.slice(0, INLINE_TOOLS_MAX)}\n\n[… message tronqué : ${message.length} caractères au total. Activez les outils Fichiers pour que le texte complet soit traité.]`
      }
      const github = [...enabled].some((t) => groupOf(t) === 'git') ? await loadGitContext(workspaceId, session.user.id) : undefined
      return streamToolRun({
        req, userId: session.user.id, workspaceId, conversationId: convId, chain, enabled, wsDir, github,
        state: { messages: baseMessages(systemPrompt + (enabled.has(AGENT_TOOL) ? orchestratorPrompt(!!wsDir, !!wsDir && enabled.has('preparer_espace')) : '') + toolsPrompt(enabled, groups, wsDir, github), hist, modelMessage), pendingCalls: [], steps: 0, startedAt: Date.now(), trace: [] },
        sessionInfo: { ...sessionInfo(groups, enabled, wsDir), github: github ? { connecte: !!github.token, compte: github.login } : undefined },
      })
    }
  }

  const chatMessages = [
    { role: 'system', content: systemPrompt + plainChatRules },
    ...history.reverse().filter((m) => m.content).map((m) => ({ role: m.role, content: m.content.length > 20_000 ? `${m.content.slice(0, 20_000)}\n… [tronqué dans l'historique]` : m.content })),
    { role: 'user', content: message.length > INLINE_CHAT_MAX ? `${message.slice(0, INLINE_CHAT_MAX)}\n\n[… message tronqué en conversation simple : ${message.length} caractères au total. Indique à l'utilisateur d'activer le « Mode agents » avec les outils Fichiers pour faire traiter le texte complet.]` : message },
  ]

  try {
    // Fournisseur principal puis secours ; nouvel essai sur erreur transitoire (5xx, 429 hors quota, délai dépassé)
    let response: Response | null = null
    let provider = chain[0]
    let quotaExhausted = false
    for (const p of chain) {
      for (let attempt = 0; attempt <= p.maxRetries && !response; attempt++) {
        // Le délai ne couvre que l'attente de la réponse initiale, pas la durée du streaming
        const ctrl = new AbortController()
        const onAbort = () => ctrl.abort()
        req.signal.addEventListener('abort', onAbort)
        const timer = setTimeout(() => ctrl.abort(), p.timeout)
        try {
          const res = await fetch(`${p.baseUrl}/chat/completions`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${p.apiKey}` },
            body: JSON.stringify({ model: p.model, messages: chatMessages, stream: true, stream_options: { include_usage: true }, max_tokens: 3000 }),
            signal: ctrl.signal,
          })
          clearTimeout(timer)
          if (res.ok) { response = res; provider = p; break }
          req.signal.removeEventListener('abort', onAbort)
          const errText = await res.text().catch(() => '')
          const quota = /insufficient_quota|credits_exhausted/.test(errText)
          console.error(`LLM API error [${p.name}] tentative ${attempt + 1}:`, res.status, errText.slice(0, 300))
          if (quota) { quotaExhausted = true; break }
          if (res.status !== 429 && res.status < 500) break
        } catch (e) {
          clearTimeout(timer)
          req.signal.removeEventListener('abort', onAbort)
          if (req.signal.aborted) return new Response(null, { status: 499 })
          console.error(`LLM API network error [${p.name}] tentative ${attempt + 1}:`, (e as Error).message)
        }
        await new Promise((r) => setTimeout(r, 800 * (attempt + 1)))
      }
      if (response) break
    }

    if (!response) {
      const error = quotaExhausted
        ? 'Le service IA est momentanément indisponible. Notre équipe a été alertée ; réessayez dans quelques minutes.'
        : 'Le fournisseur IA ne répond pas pour le moment. Réessayez dans quelques instants.'
      return NextResponse.json({ error, code: quotaExhausted ? 'provider_quota' : 'provider_unavailable' }, { status: 503 })
    }

    // Réponse valide : créer la conversation si besoin et enregistrer le message utilisateur
    if (!convId) {
      const conv = await prisma.conversation.create({ data: { title: message.slice(0, 60), userId: session.user.id, workspaceId } })
      convId = conv.id
    }
    await prisma.message.create({ data: { conversationId: convId, role: 'user', content: message } })
    const model = provider.model
    const platformKey = provider.platformKey
    const providerName = provider.name
    const finalConvId = convId
    const upstream = response

    let fullContent = ''
    let usageTokens = 0
    const stream = new ReadableStream({
      async start(controller) {
        const reader = upstream.body?.getReader()
        const decoder = new TextDecoder()
        const encoder = new TextEncoder()
        try {
          let partialRead = ''
          while (true) {
            const { done, value } = await reader!.read()
            if (done) break
            partialRead += decoder.decode(value, { stream: true })
            const lines = partialRead.split('\n')
            partialRead = lines.pop() ?? ''
            for (const line of lines) {
              if (line.startsWith('data: ')) {
                const data = line.slice(6)
                if (data === '[DONE]') continue
                try {
                  const parsed = JSON.parse(data)
                  if (parsed?.usage?.total_tokens) usageTokens = parsed.usage.total_tokens
                  const delta = parsed?.choices?.[0]?.delta?.content ?? ''
                  fullContent += delta
                } catch { /* skip */ }
              }
              controller.enqueue(encoder.encode(line + '\n'))
            }
          }
        } catch (error: any) {
          console.error('Stream error:', error)
        } finally {
          // Save assistant message
          try {
            await prisma.message.create({
              data: { conversationId: finalConvId, role: 'assistant', content: fullContent },
            })
          } catch { /* ignore save error */ }
          const tokens = usageTokens || Math.ceil((JSON.stringify(chatMessages).length + fullContent.length) / 4)
          if (fullContent) await recordUsage(workspaceId, { kind: 'chat', refId: finalConvId, userId: session.user!.id, provider: providerName, model, tokens, platformKey })
          controller.close()
        }
      },
    })

    return new Response(stream, {
      headers: {
        'Content-Type': 'text/event-stream',
        'Cache-Control': 'no-cache',
        'Connection': 'keep-alive',
        'X-Conversation-Id': finalConvId,
      },
    })
  } catch (error: any) {
    console.error('Chat error:', error)
    return NextResponse.json({ error: 'Erreur lors de la communication avec le fournisseur IA' }, { status: 500 })
  }
}
