/**
 * Détection des opérations SENSIBLES qui exigent une confirmation explicite de l'utilisateur.
 * Ce n'est PAS une barrière de sécurité : l'isolation (utilisateur dédié, environnement vide, dossier dédié)
 * et les permissions restent les protections principales. Cette liste sert uniquement à demander l'accord.
 */
const RULES: { re: RegExp; reason: string }[] = [
  { re: /\brm\s+(?:-[a-zA-Z]*[rRf]|--recursive|--force)/, reason: 'Suppression récursive ou forcée' },
  { re: /\bfind\b[^|;&]*\s-delete\b/, reason: 'Suppression de fichiers en masse' },
  { re: /\bgit\s+(?:clean\s+-[a-z]*f|reset\s+--hard|branch\s+-D|checkout\s+--\s|restore\s)/, reason: 'Opération Git irréversible' },
  { re: /\bgit\s+push\b|\b(?:npm|yarn|pnpm)\s+publish\b|\bvercel\b|\bnetlify\b|\bfirebase\s+deploy\b/, reason: 'Action externe (publication ou déploiement)' },
  { re: /\b(?:curl|wget|http|httpie)\b[^|;&]*(?:-X\s*(?:POST|PUT|DELETE|PATCH)|--data|\s-d\s|\s-F\s|--upload-file|\s-T\s|--request\s+(?:POST|PUT|DELETE|PATCH))/i, reason: 'Requête réseau qui envoie ou modifie des données' },
  { re: /\b(?:ssh|scp|sftp|rsync|ftp|telnet|nc|ncat|socat)\b/, reason: 'Connexion à une machine distante' },
  { re: /\b(?:sudo|su|doas|chown|mount|umount|mkfs|dd|shutdown|reboot|crontab|systemctl)\b|\bchmod\s+-R\b/, reason: 'Commande système privilégiée ou irréversible' },
  { re: /(?:^|[\s/'"=])\.env(?:\.[\w.-]+)?\b|id_rsa|id_ed25519|\.ssh\/|\.aws\/|\.npmrc|\.netrc|\/etc\/(?:shadow|passwd|sudoers)|\bprintenv\b|(?:^|[;&|]\s*)env\s*(?:$|[;&|])|\bsecrets?\b|credentials/i, reason: 'Accès possible à des secrets' },
  { re: /:\(\)\s*\{|\bkill\s+-9\s+-1\b|\bpkill\b|\bkillall\b/, reason: 'Arrêt de processus en masse' },
]

const SAFE_ABS = [/^\/dev\/null$/, /^\/(?:usr|bin|tmp)(?:\/|$)/]

/** Chemins absolus ou remontées (`..`) qui sortent de l'espace de travail. */
function outsidePaths(cmd: string, wsDir: string): string[] {
  const found: string[] = []
  const tokens = cmd.match(/(?:^|[\s=:'"<>])(~[^\s'"]*|\/[^\s'";|&<>]+|(?:\.\.\/?)+[^\s'";|&<>]*)/g) ?? []
  for (const raw of tokens) {
    const t = raw.replace(/^[\s=:'"<>]/, '')
    if (t.startsWith('/') && (t === wsDir || t.startsWith(wsDir + '/') || SAFE_ABS.some((r) => r.test(t)))) continue
    if (/^https?:/.test(t)) continue
    found.push(t)
  }
  return found
}

export function commandSensitivity(cmd: string, wsDir: string): string[] {
  const reasons = RULES.filter((r) => r.re.test(cmd)).map((r) => r.reason)
  const outside = outsidePaths(cmd, wsDir)
  if (outside.length) reasons.push(`Chemin hors de l'espace de travail : ${outside.slice(0, 3).join(', ')}`)
  return [...new Set(reasons)]
}

export function fileSensitivity(tool: string, relPath: string): string[] {
  const reasons: string[] = []
  if (tool === 'supprimer_fichier') reasons.push('Suppression de fichier ou de dossier')
  if (/(^|\/)\.env(\.|$)|(^|\/)\.npmrc$|(^|\/)\.netrc$|id_rsa|\.pem$|\.key$|secret/i.test(relPath) && tool !== 'lister_fichiers') reasons.push('Fichier susceptible de contenir des secrets')
  return reasons
}
