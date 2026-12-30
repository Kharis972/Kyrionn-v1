import { test } from 'node:test'
import assert from 'node:assert/strict'
import { AGENT_PERMISSIONS, filterToolsForAgent } from '../../lib/tools/agent-permissions'
import { DELEGABLE_AGENTS } from '../../lib/agents'
import { TOOL_GROUPS, AGENT_TOOL } from '../../lib/tools/config'

const ALL = new Set<string>([...Object.values(TOOL_GROUPS).flat(), AGENT_TOOL])

test('chaque agent délégable a une entrée de permissions explicite', () => {
  for (const slug of DELEGABLE_AGENTS) assert.ok(AGENT_PERMISSIONS[slug], `permissions manquantes pour ${slug}`)
})

test('aucun sous-agent ne reçoit le déploiement ni la délégation', () => {
  for (const slug of DELEGABLE_AGENTS) {
    const t = filterToolsForAgent(slug, ALL)
    assert.ok(!t.has(AGENT_TOOL), slug)
    for (const d of TOOL_GROUPS.deploiement) assert.ok(!t.has(d), `${slug} a ${d}`)
  }
})

test('le Web est toujours conservé, le terminal refusé au rôle documentation', () => {
  const doc = filterToolsForAgent('documentation', ALL)
  assert.ok(doc.has('rechercher_web') && doc.has('ecrire_fichier'))
  assert.ok(!doc.has('executer_commande') && !doc.has('git_pousser'))
})

test('backend : fichiers, terminal et git ; agent inconnu : fichiers seulement', () => {
  const be = filterToolsForAgent('backend', ALL)
  assert.ok(be.has('executer_commande') && be.has('git_commit') && be.has('ecrire_fichier'))
  const unk = filterToolsForAgent('inconnu', ALL)
  assert.ok(unk.has('lire_fichier') && !unk.has('executer_commande') && !unk.has('creer_archive'))
})

test('ne donne jamais un outil qui n\'était pas activé', () => {
  const t = filterToolsForAgent('fullstack', new Set(['rechercher_web']))
  assert.deepEqual([...t], ['rechercher_web'])
})
