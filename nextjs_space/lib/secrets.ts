import crypto from 'node:crypto'

/**
 * Chiffrement des secrets stockés en base (jeton GitHub de l'espace) : AES-256-GCM,
 * clé dérivée de AUTH_SECRET (scrypt). Format : v1.<iv>.<tag>.<données> en base64url.
 */
function key(purpose: string) {
  const secret = process.env.KYRIONN_SECRETS_KEY || process.env.AUTH_SECRET || process.env.NEXTAUTH_SECRET
  if (!secret) throw new Error('Clé de chiffrement absente (AUTH_SECRET)')
  return crypto.scryptSync(secret, `kyrionn:${purpose}`, 32)
}

export function encryptSecret(plain: string, purpose = 'github'): string {
  const iv = crypto.randomBytes(12)
  const c = crypto.createCipheriv('aes-256-gcm', key(purpose), iv)
  const data = Buffer.concat([c.update(plain, 'utf8'), c.final()])
  return ['v1', iv.toString('base64url'), c.getAuthTag().toString('base64url'), data.toString('base64url')].join('.')
}

export function decryptSecret(enc: string | null | undefined, purpose = 'github'): string | null {
  if (!enc) return null
  const [v, iv, tag, data] = enc.split('.')
  if (v !== 'v1' || !iv || !tag || !data) return null
  try {
    const d = crypto.createDecipheriv('aes-256-gcm', key(purpose), Buffer.from(iv, 'base64url'))
    d.setAuthTag(Buffer.from(tag, 'base64url'))
    return Buffer.concat([d.update(Buffer.from(data, 'base64url')), d.final()]).toString('utf8')
  } catch { return null }
}
