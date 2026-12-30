import test from 'node:test'
import assert from 'node:assert/strict'
import { availability, toolsConfig } from '../../lib/tools/config'
import { getExecutionCapabilities, signWorker } from '../../lib/exec-engine/capabilities'

test('production : la variable d\'environnement seule n\'active rien et la cause est précise', () => {
  const prev = { ...process.env }
  Object.assign(process.env, { NODE_ENV: 'production', KYRIONN_TOOLS_ENABLED: 'true', KYRIONN_TOOLS_ALLOW_PRODUCTION: 'true' })
  delete process.env.KYRIONN_WORKER_URL
  const g = availability('owner', toolsConfig())
  assert.equal(g.find((x) => x.group === 'terminal')?.available, false)
  assert.match(g.find((x) => x.group === 'terminal')?.reason ?? '', /KYRIONN_WORKER_URL/)
  assert.equal(g.find((x) => x.group === 'web')?.available, true)
  process.env = prev
})

test('production sans worker : capacités toutes indisponibles avec cause', async () => {
  const prev = { ...process.env }
  Object.assign(process.env, { NODE_ENV: 'production' })
  delete process.env.KYRIONN_WORKER_URL
  const c = await getExecutionCapabilities(true)
  assert.equal(c.worker.ok, false)
  assert.equal(c.isolation.forte, false)
  for (const k of ['filesystem', 'terminal', 'git', 'build', 'zip', 'deployment', 'studio'] as const) assert.equal(c[k].ok, false)
  process.env = prev
})

test('développement : contrôles réels, isolation déclarée faible', async () => {
  const c = await getExecutionCapabilities(true)
  assert.equal(c.mode, 'local-dev')
  assert.equal(c.isolation.forte, false)
  assert.equal(c.filesystem.ok, true)
  assert.equal(c.terminal.ok, true)
})

test('signature HMAC stable et dépendante du corps', () => {
  const a = signWorker('s', 'GET', '/health', '', 1)
  assert.equal(a['x-kyrionn-signature'], signWorker('s', 'GET', '/health', '', 1)['x-kyrionn-signature'])
  assert.notEqual(a['x-kyrionn-signature'], signWorker('s', 'GET', '/health', 'x', 1)['x-kyrionn-signature'])
})
