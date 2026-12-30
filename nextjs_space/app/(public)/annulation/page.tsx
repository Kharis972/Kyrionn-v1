import { LegalPage, UPDATED } from '@/components/legal-page'

export const metadata = { title: "Politique d'annulation — KYRIONN v1" }

export default function Page() {
  return (
    <LegalPage title="Politique d'annulation" updated={UPDATED} sections={[
      { title: 'Annuler un abonnement', body: ['Vous pouvez annuler votre abonnement à tout moment, sans frais, depuis l’onglet Abonnement de votre espace de travail (portail de facturation Stripe).', 'L’annulation prend effet à la fin de la période en cours (mensuelle ou annuelle) : vous conservez l’accès aux fonctionnalités payantes jusqu’à cette date, puis votre espace repasse automatiquement sur l’offre Free. Aucun nouveau prélèvement n’est effectué.'] },
      { title: 'Essai gratuit', body: ['Si vous annulez pendant l’essai gratuit, aucun prélèvement n’est effectué à la fin de l’essai.'] },
      { title: 'Packs de crédits', body: ['Les packs de crédits sont des achats ponctuels, sans engagement ni renouvellement : il n’y a rien à annuler. Les demandes de remboursement de crédits non consommés relèvent de la politique de remboursement.'] },
      { title: 'Remboursement et rétractation', body: ['L’annulation d’un abonnement n’entraîne pas de remboursement de la période entamée, sauf exercice du droit de rétractation de 14 jours ou cas prévus par la politique de remboursement et les conditions générales de vente.'] },
    ]} />
  )
}
