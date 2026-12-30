'use client'
import { useState, useRef, useEffect, useCallback } from 'react'
import { MessageSquare, Plus, Send, Loader2, Square, Trash2, Brain, ArrowLeft, Wrench, Paperclip, FolderUp, FileUp } from 'lucide-react'
import { toast } from 'sonner'
import { ActionCard, ConfirmCard, NoticeLine, ToolsPanel, AGENT_TOOL, type PendingConfirm, type ToolEvent, type ToolsInfo } from './tools-ui'

interface Conversation { id: string; title: string; updatedAt: string }
interface Message {
  id: string; role: string; content: string; agentId?: string | null
  events?: ToolEvent[]; confirm?: PendingConfirm; notices?: { kind: 'limit' | 'error'; text: string }[]; toolMode?: boolean
}

export function AssistantClient({ initialConversations, workspaceId }: { initialConversations: Conversation[]; workspaceId: string }) {
  const [conversations, setConversations] = useState<Conversation[]>(initialConversations ?? [])
  const [activeId, setActiveId] = useState<string | null>(null)
  const [messages, setMessages] = useState<Message[]>([])
  const [input, setInput] = useState('')
  const [streaming, setStreaming] = useState(false)
  const abortRef = useRef<AbortController | null>(null)
  const runConvRef = useRef<string | null>(null)
  const recoverStopRef = useRef(false)
  const messagesEndRef = useRef<HTMLDivElement>(null)
  const [toolsInfo, setToolsInfo] = useState<ToolsInfo | null>(null)
  const [toolsLoading, setToolsLoading] = useState(false)
  const [toolsOpen, setToolsOpen] = useState(false)
  const [selectedTools, setSelectedTools] = useState<Set<string>>(new Set())
  const storageKey = `kyrionn-tools-${workspaceId}`
  const hasPrefRef = useRef(false)
  const [attachOpen, setAttachOpen] = useState(false)
  const [uploading, setUploading] = useState(false)
  const fileInputRef = useRef<HTMLInputElement>(null)
  const folderInputRef = useRef<HTMLInputElement>(null)
  const textareaRef = useRef<HTMLTextAreaElement>(null)

  // Zone de saisie qui s'agrandit avec le texte (jusqu'à ~40 % de la hauteur d'écran)
  useEffect(() => {
    const el = textareaRef.current
    if (!el) return
    el.style.height = 'auto'
    el.style.height = `${Math.min(el.scrollHeight, Math.round(window.innerHeight * 0.4))}px`
  }, [input])

  // Le dossier natif (webkitdirectory) n'est pas typé par React : attribut posé au montage
  useEffect(() => {
    folderInputRef.current?.setAttribute('webkitdirectory', '')
    folderInputRef.current?.setAttribute('directory', '')
  })

  const scrollToBottom = useCallback(() => {
    messagesEndRef.current?.scrollIntoView?.({ behavior: 'smooth' })
  }, [])

  useEffect(() => { scrollToBottom() }, [messages, scrollToBottom])

  const refreshTools = useCallback(async () => {
    setToolsLoading(true)
    try {
      const res = await fetch(`/api/assistant/tools?workspaceId=${encodeURIComponent(workspaceId)}`)
      if (res.ok) setToolsInfo(await res.json())
      else console.error('Outils : état indisponible', res.status)
    } catch (e) { console.error('Outils : erreur de chargement', e) } finally { setToolsLoading(false) }
  }, [workspaceId])

  // Préférences d'outils mémorisées localement. Sans préférence : Mode agents + tous les outils disponibles.
  useEffect(() => {
    try {
      const raw = localStorage.getItem(storageKey)
      if (raw) {
        hasPrefRef.current = true
        const pref = new Set<string>(JSON.parse(raw))
        // Activation unique du Mode agents pour les préférences enregistrées avant son ajout
        const flag = `kyrionn-agents-mode-${workspaceId}`
        if (!localStorage.getItem(flag)) { pref.add(AGENT_TOOL); localStorage.setItem(flag, '1'); localStorage.setItem(storageKey, JSON.stringify([...pref])) }
        setSelectedTools(pref)
      }
    } catch { /* ignore */ }
    refreshTools()
  }, [storageKey, refreshTools, workspaceId])

  useEffect(() => {
    if (!toolsInfo?.enabled) return
    // Activation unique des outils Git pour les préférences enregistrées avant leur ajout
    const gitFlag = `kyrionn-git-tools-${workspaceId}`
    try {
      if (hasPrefRef.current && !localStorage.getItem(gitFlag)) {
        localStorage.setItem(gitFlag, '1')
        const git = toolsInfo.groups.find(g => g.group === 'git' && g.available)?.outils.map(o => o.name) ?? []
        if (git.length) toggleTools(git, true)
      }
    } catch { /* ignore */ }
    // Activation unique des outils du studio de production pour les préférences existantes
    const studioFlag = `kyrionn-studio-tools-${workspaceId}`
    try {
      if (hasPrefRef.current && !localStorage.getItem(studioFlag)) {
        localStorage.setItem(studioFlag, '1')
        const studio = toolsInfo.groups.find(g => g.group === 'studio' && g.available)?.outils.map(o => o.name) ?? []
        if (studio.length) toggleTools(studio, true)
      }
    } catch { /* ignore */ }
    if (hasPrefRef.current) return
    hasPrefRef.current = true
    try { localStorage.setItem(gitFlag, '1'); localStorage.setItem(studioFlag, '1') } catch { /* ignore */ }
    const avail = toolsInfo.groups.filter(g => g.available).flatMap(g => g.outils.map(o => o.name))
    setSelectedTools(new Set([...avail, AGENT_TOOL]))
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [toolsInfo, workspaceId])

  /** Envoie des fichiers, un dossier complet ou des archives .zip dans l'espace de travail des agents. */
  async function uploadFiles(list: FileList | null) {
    setAttachOpen(false)
    const files = Array.from(list ?? [])
    if (!files.length || uploading) return
    const fichiers = toolsInfo?.groups.find(g => g.group === 'fichiers')
    if (!fichiers?.available) { toast.error(fichiers?.reason ?? 'Import indisponible : outils fichiers désactivés.'); return }
    setUploading(true)
    const t = toast.loading(`Import de ${files.length} fichier(s)…`)
    try {
      const fd = new FormData()
      fd.append('workspaceId', workspaceId)
      for (const f of files) {
        fd.append('files', f)
        fd.append('paths', (f as File & { webkitRelativePath?: string }).webkitRelativePath || f.name)
      }
      const res = await fetch('/api/assistant/upload', { method: 'POST', body: fd })
      const data = await res.json().catch(() => ({}))
      if (!res.ok) { toast.error(data?.error ?? `Import impossible (${res.status})`, { id: t }); return }
      toast.success(`${data.fichiers} fichier(s) importé(s) dans ${data.dossier}`, { id: t })
      const note = `[Fichiers importés dans « ${data.dossier} » : ${data.fichiers} fichier(s)${data.archives?.length ? `, archive(s) extraite(s) : ${data.archives.join(', ')}` : ''}${data.ignores ? `, ${data.ignores} ignoré(s) (node_modules, .git, trop gros…)` : ''}. Lis et traite TOUT le contenu.]`
      setInput(prev => (prev.trim() ? `${prev.trim()}\n\n${note}` : `${note}\n\n`))
      // Le traitement d'un dossier exige les outils : Mode agents + fichiers activés automatiquement
      const needed = [AGENT_TOOL, ...(fichiers.outils.map(o => o.name))]
      if (needed.some(n => !selectedTools.has(n))) toggleTools(needed, true)
      textareaRef.current?.focus()
    } catch (e) {
      console.error('Import de fichiers :', e)
      toast.error('Import impossible (connexion interrompue ou envoi trop volumineux).', { id: t })
    } finally {
      setUploading(false)
      if (fileInputRef.current) fileInputRef.current.value = ''
      if (folderInputRef.current) folderInputRef.current.value = ''
    }
  }

  function toggleTools(names: string[], on: boolean) {
    setSelectedTools(prev => {
      const next = new Set(prev)
      for (const n of names) { if (on) next.add(n); else next.delete(n) }
      try { localStorage.setItem(storageKey, JSON.stringify([...next])); localStorage.setItem(`kyrionn-agents-mode-${workspaceId}`, '1') } catch { /* ignore */ }
      return next
    })
  }

  function activeTools(): string[] {
    if (!toolsInfo?.enabled) return []
    const avail = new Set(toolsInfo.groups.filter(g => g.available).flatMap(g => g.outils.map(o => o.name)))
    avail.add(AGENT_TOOL)
    return [...selectedTools].filter(n => avail.has(n))
  }

  async function stopProc(id: string) {
    try {
      const res = await fetch('/api/assistant/processes', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ workspaceId, id }) })
      if (!res.ok) console.error('Arrêt du processus impossible', await res.text())
    } catch (e) { console.error('Arrêt du processus impossible', e) }
    setTimeout(refreshTools, 1800)
  }

  async function loadConversation(id: string) {
    setActiveId(id)
    try {
      const res = await fetch(`/api/conversations/${id}/messages`)
      if (res.ok) {
        const data = await res.json()
        setMessages(data?.messages ?? [])
      }
    } catch { /* ignore */ }
  }

  async function createConversation(): Promise<string | null> {
    try {
      const res = await fetch('/api/conversations', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ workspaceId }),
      })
      if (res.ok) {
        const data = await res.json()
        const conv = data?.conversation
        if (conv) {
          setConversations(prev => [conv, ...(prev ?? [])])
          setActiveId(conv.id)
          setMessages([])
          return conv.id as string
        }
      }
    } catch { /* ignore */ }
    return null
  }

  async function deleteConversation(id: string) {
    try {
      await fetch(`/api/conversations/${id}`, { method: 'DELETE' })
      setConversations(prev => (prev ?? []).filter((c: any) => c.id !== id))
      if (activeId === id) {
        setActiveId(null)
        setMessages([])
      }
    } catch { /* ignore */ }
  }

  const patchMsg = useCallback((id: string, fn: (m: Message) => Message) => {
    setMessages(prev => (prev ?? []).map(m => (m.id === id ? fn(m) : m)))
  }, [])

  /** Lit un flux de réponse : texte (delta) + événements d'outils KYRIONN. */
  async function readStream(res: Response, msgId: string): Promise<boolean> {
    const reader = res.body?.getReader()
    if (!reader) return false
    const decoder = new TextDecoder()
    let buffer = ''
    let gotDone = false
    while (true) {
      const { done, value } = await reader.read()
      if (done) break
      buffer += decoder.decode(value, { stream: true })
      const lines = buffer.split('\n')
      buffer = lines.pop() ?? ''
      for (const line of lines) {
        if (!line.startsWith('data: ')) continue
        const data = line.slice(6)
        if (data === '[DONE]') continue
        let parsed: any
        try { parsed = JSON.parse(data) } catch { continue }
        const k = parsed?.kyrionn
        if (k) {
          if (k.type === 'tool_start') patchMsg(msgId, m => ({ ...m, events: [...(m.events ?? []), { callId: k.callId, name: k.name, args: k.args ?? {}, status: 'running', agent: k.agent }] }))
          else if (k.type === 'tool_result') patchMsg(msgId, m => {
            const ev: ToolEvent = { callId: k.callId, name: k.name, args: {}, status: k.refused ? 'refused' : k.ok ? 'ok' : 'error', summary: k.summary, result: k.result, duration_ms: k.duration_ms, agent: k.agent }
            const list = m.events ?? []
            const idx = list.findIndex(x => x.callId === k.callId)
            return { ...m, events: idx >= 0 ? list.map((x, i) => (i === idx ? { ...ev, args: x.args } : x)) : [...list, ev] }
          })
          else if (k.type === 'confirmation') patchMsg(msgId, m => ({ ...m, confirm: { pendingId: k.pendingId, callId: k.callId, name: k.name, args: k.args ?? {}, reasons: k.reasons ?? [] } }))
          else if (k.type === 'limit' || k.type === 'error') patchMsg(msgId, m => ({ ...m, notices: [...(m.notices ?? []), { kind: k.type, text: k.message }] }))
          else if (k.type === 'session') patchMsg(msgId, m => ({ ...m, toolMode: true }))
          else if (k.type === 'done') { gotDone = true; refreshTools() }
          continue
        }
        const delta = parsed?.choices?.[0]?.delta?.content ?? ''
        if (delta) patchMsg(msgId, m => ({ ...m, content: (m.content ?? '') + delta }))
      }
    }
    return gotDone
  }

  /**
   * Connexion coupée pendant une exécution d'outils : l'exécution continue sur le serveur et enregistre
   * son résultat en base. On interroge la conversation jusqu'à l'arrivée de la réponse finale.
   */
  async function recoverRun(convId: string, msgId: string) {
    recoverStopRef.current = false
    patchMsg(msgId, m => ({ ...m, notices: [...(m.notices ?? []), { kind: 'limit', text: 'Connexion interrompue — l\'exécution continue sur le serveur. Récupération du résultat en cours…' }] }))
    const deadline = Date.now() + 65 * 60_000
    let idleSince: number | null = null
    while (Date.now() < deadline && !recoverStopRef.current) {
      await new Promise(r => setTimeout(r, 5000))
      if (recoverStopRef.current) return
      try {
        const res = await fetch(`/api/conversations/${convId}/messages`)
        if (res.ok) {
          const list: Message[] = (await res.json())?.messages ?? []
          if (list.length && list[list.length - 1].role === 'assistant') {
            if (!recoverStopRef.current) setMessages(list)
            return
          }
        }
        const st = await fetch(`/api/assistant/cancel?conversationId=${encodeURIComponent(convId)}`)
        const running = st.ok ? Boolean((await st.json())?.running) : true
        if (running) idleSince = null
        else if (idleSince === null) idleSince = Date.now()
        // Plus d'exécution signalée depuis 10 min et aucune réponse : on arrête d'attendre
        else if (Date.now() - idleSince > 10 * 60_000) break
      } catch (e) { console.error('Récupération du résultat :', e) }
    }
    if (recoverStopRef.current) return
    patchMsg(msgId, m => ({ ...m, notices: [...(m.notices ?? []), { kind: 'error', text: 'Résultat introuvable. Rechargez la conversation dans quelques instants ou relancez la demande.' }] }))
  }

  async function sendMessage() {
    if (!input.trim() || streaming) return
    // L'état React n'est pas encore à jour après createConversation : on utilise l'id retourné
    let convId = activeId
    if (!convId) convId = await createConversation()
    const userMsg: Message = { id: `tmp-${Date.now()}`, role: 'user', content: input }
    setMessages(prev => [...(prev ?? []), userMsg])
    const content = input
    setInput('')
    setStreaming(true)

    const msgId = `tmp-a-${Date.now()}`
    setMessages(prev => [...(prev ?? []), { id: msgId, role: 'assistant', content: '' }])
    const tools = activeTools()
    runConvRef.current = convId
    let lostConnection = false

    try {
      const controller = new AbortController()
      abortRef.current = controller
      const res = await fetch('/api/chat', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ conversationId: convId, message: content, workspaceId, ...(tools.length ? { tools } : {}) }),
        signal: controller.signal,
      })
      if (!res.ok) {
        const data = await res.json().catch(() => ({}))
        const msg = data?.error ?? 'Erreur lors de la génération. Veuillez réessayer.'
        const hint = res.status === 402 ? '\n\nGérez votre abonnement ou achetez des crédits depuis la page Abonnement (/billing).' : ''
        patchMsg(msgId, m => ({ ...m, content: msg + hint }))
        return
      }
      const serverConvId = res.headers.get('X-Conversation-Id')
      if (serverConvId && serverConvId !== convId) { setActiveId(serverConvId); convId = serverConvId; runConvRef.current = serverConvId }
      const finished = await readStream(res, msgId)
      if (!finished && tools.length && !controller.signal.aborted) lostConnection = true
    } catch (err: any) {
      if (err?.name !== 'AbortError' && tools.length && convId) {
        console.error('Connexion interrompue (Mode agents) :', err)
        lostConnection = true
      } else if (err?.name !== 'AbortError') {
        console.error('Erreur assistant :', err)
        patchMsg(msgId, m => ({ ...m, content: (m.content ? m.content + '\n\n' : '') + 'Erreur lors de la génération. Veuillez réessayer.' }))
      } else {
        patchMsg(msgId, m => ({ ...m, notices: [...(m.notices ?? []), { kind: 'limit', text: 'Action annulée : la commande en cours et ses processus ont été interrompus.' }] }))
      }
    } finally {
      abortRef.current = null
      if (lostConnection && convId) await recoverRun(convId, msgId)
      runConvRef.current = null
      setStreaming(false)
    }
  }

  /** Réponse à une demande de confirmation : la boucle d'outils reprend dans le même message. */
  async function decide(msgId: string, c: PendingConfirm, approve: boolean) {
    if (streaming) return
    patchMsg(msgId, m => ({ ...m, confirm: { ...c, decided: approve ? 'approved' : 'refused' } }))
    setStreaming(true)
    const convId = activeId
    runConvRef.current = convId
    let lostConnection = false
    try {
      const controller = new AbortController()
      abortRef.current = controller
      const res = await fetch('/api/assistant/confirm', {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ pendingId: c.pendingId, approve }), signal: controller.signal,
      })
      if (!res.ok) {
        const data = await res.json().catch(() => ({}))
        patchMsg(msgId, m => ({ ...m, notices: [...(m.notices ?? []), { kind: 'error', text: data?.error ?? 'Reprise impossible.' }] }))
        return
      }
      const finished = await readStream(res, msgId)
      if (!finished && !controller.signal.aborted) lostConnection = true
    } catch (err: any) {
      if (err?.name !== 'AbortError' && convId) {
        console.error('Connexion interrompue (reprise) :', err)
        lostConnection = true
      } else if (err?.name !== 'AbortError') {
        console.error('Erreur confirmation :', err)
        patchMsg(msgId, m => ({ ...m, notices: [...(m.notices ?? []), { kind: 'error', text: 'Erreur lors de la reprise.' }] }))
      }
    } finally {
      abortRef.current = null
      if (lostConnection && convId) await recoverRun(convId, msgId)
      runConvRef.current = null
      setStreaming(false)
    }
  }

  function cancelGeneration() {
    const convId = runConvRef.current ?? activeId
    recoverStopRef.current = true
    abortRef.current?.abort()
    // Annulation explicite côté serveur : une simple coupure réseau ne l'interrompt plus
    if (convId) {
      fetch('/api/assistant/cancel', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ conversationId: convId }) })
        .catch(e => console.error('Annulation impossible :', e))
    }
    setStreaming(false)
  }

  return (
    <div className="flex h-full min-h-0">
      {/* Sidebar */}
      <div className={`${activeId ? 'hidden md:flex' : 'flex'} w-full md:w-72 md:shrink-0 border-r border-border/50 bg-card/50 flex-col`}>
        <div className="p-3 border-b border-border/50">
          <button onClick={createConversation} className="flex w-full items-center gap-2 rounded-lg bg-primary px-3 py-2.5 text-sm font-semibold text-primary-foreground hover:bg-primary/90 transition-colors">
            <Plus className="h-4 w-4" /> Nouvelle conversation
          </button>
        </div>
        <div className="flex-1 overflow-y-auto p-2 space-y-1">
          {(conversations ?? []).map((c: any) => (
            <div key={c.id} className={`group flex items-center rounded-lg px-3 py-2 cursor-pointer transition-colors ${activeId === c.id ? 'bg-primary/10 text-primary' : 'text-muted-foreground hover:bg-accent'}`} onClick={() => loadConversation(c.id)}>
              <MessageSquare className="h-4 w-4 mr-2 shrink-0" />
              <span className="flex-1 truncate text-sm">{c?.title ?? 'Sans titre'}</span>
              <button onClick={e => { e.stopPropagation(); deleteConversation(c.id) }} aria-label="Supprimer la conversation" className="opacity-100 md:opacity-0 md:group-hover:opacity-100 p-1 rounded hover:bg-destructive/10 hover:text-destructive transition-all">
                <Trash2 className="h-3.5 w-3.5" />
              </button>
            </div>
          ))}
        </div>
      </div>

      {/* Chat */}
      <div className={`${activeId ? 'flex' : 'hidden md:flex'} min-w-0 flex-1 flex-col`}>
        {!activeId ? (
          <div className="flex-1 flex items-center justify-center p-4">
            <div className="text-center">
              <Brain className="mx-auto h-16 w-16 text-primary/30" />
              <h2 className="mt-4 font-display text-xl font-semibold">Assistant KYRIONN</h2>
              <p className="mt-2 text-sm text-muted-foreground max-w-md">Posez une question ou décrivez une application à créer. Avec le Mode agents (bouton outils), l'orchestrateur confie chaque étape à l'agent spécialisé, qui crée réellement les fichiers et teste le résultat.</p>
              <button onClick={createConversation} className="mt-6 inline-flex items-center gap-2 rounded-lg bg-primary px-4 py-2.5 text-sm font-semibold text-primary-foreground hover:bg-primary/90 transition-colors">
                <Plus className="h-4 w-4" /> Démarrer
              </button>
            </div>
          </div>
        ) : (
          <>
            <div className="flex items-center gap-2 border-b border-border/50 px-3 py-2 md:hidden">
              <button onClick={() => setActiveId(null)} aria-label="Retour aux conversations" className="rounded-lg p-2 text-muted-foreground hover:bg-accent hover:text-foreground">
                <ArrowLeft className="h-5 w-5" />
              </button>
              <span className="truncate text-sm font-medium">{(conversations ?? []).find((c: any) => c.id === activeId)?.title ?? 'Conversation'}</span>
            </div>
            <div className="flex-1 overflow-y-auto p-3 sm:p-4 space-y-4">
              {(messages ?? []).map((msg: Message, i: number) => (
                <div key={msg?.id ?? i} className={`flex ${msg?.role === 'user' ? 'justify-end' : 'justify-start'}`}>
                  <div className={`max-w-[88%] sm:max-w-[75%] min-w-0 rounded-xl px-3 py-2.5 sm:px-4 sm:py-3 text-sm break-words ${msg?.role === 'user' ? 'bg-primary text-primary-foreground' : 'bg-card border border-border/50'}`}>
                    {msg.events?.length || msg.confirm || msg.notices?.length ? (
                      <div className="mb-2 space-y-1.5">
                        {(msg.events ?? []).map(ev => <ActionCard key={ev.callId} e={ev} />)}
                        {msg.confirm ? <ConfirmCard c={msg.confirm} busy={streaming} onDecide={(ok) => decide(msg.id, msg.confirm!, ok)} /> : null}
                        {(msg.notices ?? []).map((n, j) => <NoticeLine key={j} kind={n.kind} text={n.text} />)}
                      </div>
                    ) : null}
                    <div className="whitespace-pre-wrap">{msg?.content || (streaming && i === (messages?.length ?? 0) - 1 ? <Loader2 className="h-4 w-4 animate-spin" /> : '')}</div>
                  </div>
                </div>
              ))}
              <div ref={messagesEndRef} />
            </div>
            <div className="border-t border-border/50 p-3 sm:p-4">
              {toolsOpen ? (
                <div className="mb-3 max-h-[50vh] overflow-y-auto rounded-xl border border-border/50 bg-card">
                  <ToolsPanel info={toolsInfo} selected={selectedTools} onToggle={toggleTools} onStop={stopProc} loading={toolsLoading} workspaceId={workspaceId} />
                </div>
              ) : null}
              {attachOpen ? (
                <div className="mb-3 flex flex-wrap gap-2 rounded-xl border border-border/50 bg-card p-2 text-sm">
                  <button onClick={() => fileInputRef.current?.click()} className="inline-flex items-center gap-2 rounded-lg px-3 py-2 hover:bg-accent"><FileUp className="h-4 w-4" /> Fichiers ou archive .zip</button>
                  <button onClick={() => folderInputRef.current?.click()} className="inline-flex items-center gap-2 rounded-lg px-3 py-2 hover:bg-accent"><FolderUp className="h-4 w-4" /> Dossier complet</button>
                  <p className="w-full px-3 pb-1 text-[11px] text-muted-foreground">Les fichiers sont déposés dans l&apos;espace de travail des agents (dossier imports/), les .zip sont extraits. node_modules et .git sont ignorés.</p>
                </div>
              ) : null}
              <input ref={fileInputRef} type="file" multiple hidden onChange={e => uploadFiles(e.target.files)} />
              <input ref={folderInputRef} type="file" multiple hidden onChange={e => uploadFiles(e.target.files)} />
              <div className="flex items-end gap-2">
                <button
                  onClick={() => setAttachOpen(v => !v)}
                  disabled={uploading}
                  aria-label="Joindre des fichiers ou un dossier"
                  aria-expanded={attachOpen}
                  title="Joindre des fichiers, un dossier ou un .zip"
                  className="rounded-lg p-2.5 text-muted-foreground transition-colors hover:bg-accent disabled:opacity-50"
                >
                  {uploading ? <Loader2 className="h-5 w-5 animate-spin" /> : <Paperclip className="h-5 w-5" />}
                </button>
                <button
                  onClick={() => { setToolsOpen(v => !v); if (!toolsOpen) refreshTools() }}
                  aria-label="Outils de KYRIONN"
                  aria-expanded={toolsOpen}
                  title="Outils : fichiers, terminal, Web, Git"
                  className={`relative rounded-lg p-2.5 transition-colors ${activeTools().length ? 'bg-primary/15 text-primary' : 'text-muted-foreground hover:bg-accent'}`}
                >
                  <Wrench className="h-5 w-5" />
                  {activeTools().length ? <span className="absolute -right-1 -top-1 rounded-full bg-primary px-1.5 text-[10px] font-bold text-primary-foreground">{activeTools().length}</span> : null}
                </button>
                <textarea
                  ref={textareaRef}
                  rows={1}
                  value={input}
                  onChange={e => setInput(e.target.value)}
                  onKeyDown={e => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); sendMessage() } }}
                  placeholder={activeTools().includes(AGENT_TOOL) ? 'Décrivez la tâche (Mode agents actif)…' : activeTools().length ? 'Décrivez la tâche (outils actifs)…' : 'Décrivez votre tâche...'}
                  disabled={streaming}
                  className="min-w-0 flex-1 resize-none overflow-y-auto rounded-lg border border-input bg-background px-3 sm:px-4 py-2.5 text-base sm:text-sm leading-6 outline-none focus:ring-2 focus:ring-primary/50 disabled:opacity-50"
                />
                {streaming ? (
                  <button onClick={cancelGeneration} aria-label="Arrêter / annuler l'action en cours" title="Arrêter / annuler l'action en cours" className="rounded-lg bg-destructive/10 p-2.5 text-destructive hover:bg-destructive/20 transition-colors">
                    <Square className="h-5 w-5" />
                  </button>
                ) : (
                  <button onClick={sendMessage} disabled={!input.trim()} aria-label="Envoyer" className="rounded-lg bg-primary p-2.5 text-primary-foreground hover:bg-primary/90 transition-colors disabled:opacity-50">
                    <Send className="h-5 w-5" />
                  </button>
                )}
              </div>
            </div>
          </>
        )}
      </div>
    </div>
  )
}
