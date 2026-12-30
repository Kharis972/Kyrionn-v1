import { LegalPage, EDITOR, UPDATED } from '@/components/legal-page'

export const metadata = { title: 'Mentions légales — KYRIONN v1' }

export default function Page() {
  return (
    <LegalPage title="Mentions légales" updated={UPDATED} sections={[
      { title: 'Éditeur', body: [`Le service KYRIONN est édité par ${EDITOR}.`, 'Directeur de la publication : [À COMPLÉTER].'] },
      { title: 'Hébergement', body: ['Application : Abacus.AI, Inc. — [À COMPLÉTER : adresse et coordonnées de l’hébergeur].', 'Base de données : Supabase, Inc. — [À COMPLÉTER : région d’hébergement choisie et adresse].'] },
      { title: 'Paiements', body: ['Les paiements sont traités par Stripe Payments Europe, Ltd. Aucune donnée de carte bancaire n’est stockée par KYRIONN.'] },
      { title: 'Propriété intellectuelle', body: ['La marque, le logiciel et les contenus du site sont la propriété de l’éditeur, sauf mention contraire. Toute reproduction non autorisée est interdite.'] },
      { title: 'Contact', body: ['Pour toute question : [À COMPLÉTER : adresse e-mail de contact].'] },
    ]} />
  )
}
