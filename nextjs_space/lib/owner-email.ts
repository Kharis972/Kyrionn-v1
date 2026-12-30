/** Seul compte autorisé à ouvrir l'administration complète (/gestion). Sans dépendance serveur : importable côté client. */
export const OWNER_ADMIN_EMAIL = 'kharis.rollin972@live.fr'

export const isOwnerEmail = (email?: string | null) => (email ?? '').trim().toLowerCase() === OWNER_ADMIN_EMAIL
