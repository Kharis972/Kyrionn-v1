import { test } from 'node:test'
import assert from 'node:assert/strict'

process.env.ABACUSAI_API_KEY = 'test-platform-secret'

const load = () => import('../../lib/providers')

test('isPlatformHost : comparaison stricte du nom d’hôte', async () => {
  const { isPlatformHost } = await load()
  assert.equal(isPlatformHost('https://apps.abacus.ai/v1'), true)
  assert.equal(isPlatformHost('http://apps.abacus.ai/v1'), false)
  assert.equal(isPlatformHost('https://apps.abacus.ai.evil.com/v1'), false)
  assert.equal(isPlatformHost('https://evil.com/apps.abacus.ai'), false)
  assert.equal(isPlatformHost('https://apps.abacus.ai@evil.com/v1'), false)
  assert.equal(isPlatformHost('pas une url'), false)
})

test('resolveApiKey : la clé plateforme ne fuit jamais vers un hôte tiers', async () => {
  const { resolveApiKey } = await load()
  assert.equal(resolveApiKey('https://evil.com/v1', null), '')
  assert.equal(resolveApiKey('https://apps.abacus.ai.evil.com/v1', ''), '')
  assert.equal(resolveApiKey('https://apps.abacus.ai/v1', null), 'test-platform-secret')
  assert.equal(resolveApiKey('https://api.openai.com/v1', 'sk-client'), 'sk-client')
})

test('isPlatformKey : appel facturé seulement via la clé plateforme', async () => {
  const { isPlatformKey } = await load()
  assert.equal(isPlatformKey('https://apps.abacus.ai/v1', null), true)
  assert.equal(isPlatformKey('https://apps.abacus.ai/v1', 'test-platform-secret'), true)
  assert.equal(isPlatformKey('https://apps.abacus.ai/v1', 'cle-client'), false)
  assert.equal(isPlatformKey('https://api.openai.com/v1', null), false)
})

test('platformModel : modèles inconnus remplacés par le modèle par défaut', async () => {
  const { platformModel } = await load()
  assert.equal(platformModel('gpt-6-luna'), 'gpt-6-luna')
  assert.equal(platformModel('modele-tres-cher'), 'gpt-6.1-terra')
  assert.equal(platformModel(null), 'gpt-6.1-terra')
})

test('validateProviderUrl : anti-SSRF', async () => {
  const { validateProviderUrl } = await load()
  assert.equal(validateProviderUrl('https://api.openai.com/v1'), null)
  for (const u of [
    'http://api.openai.com/v1', 'https://localhost:11434/v1', 'https://127.0.0.1/v1', 'https://169.254.169.254/latest',
    'https://[::1]/v1', 'https://metadata.google.internal/', 'https://user:pass@api.openai.com/v1', 'https://intranet/v1',
    'https://foo.local/v1', 'file:///etc/passwd', 'n importe quoi',
  ]) {
    assert.notEqual(validateProviderUrl(u), null, u)
  }
})
