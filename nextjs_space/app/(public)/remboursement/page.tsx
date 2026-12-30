import { LegalPage, UPDATED } from '@/components/legal-page'

export const metadata = { title: 'Politique de remboursement — KYRIONN v1' }

export default function Page() {
  return (
    <LegalPage title="Politique de remboursement et de rétractation" updated={UPDATED} sections={[
      { title: 'Abonnements', body: ['Dans les 14 jours suivant la première souscription payante, le consommateur peut se rétracter : le montant payé est remboursé déduction faite de la part correspondant au service déjà fourni, calculée au prorata des jours écoulés ou, si elle est supérieure, de la valeur des crédits IA consommés (1 crédit = 0,01 €).', 'Au-delà, la résiliation prend effet en fin de période, sans remboursement de la période entamée. Un geste commercial reste possible au cas par cas (incident de service avéré, double facturation).'] },
      { title: 'Packs de crédits', body: ['Les crédits non consommés d’un pack peuvent être remboursés dans les 14 jours suivant l’achat. Les crédits consommés ne sont pas remboursables. Lors d’un remboursement, les crédits correspondants sont automatiquement retirés du solde.'] },
      { title: 'Dépassement', body: ['La consommation en dépassement correspond à un service déjà fourni, dans la limite du plafond choisi par le client ; elle n’est pas remboursable, sauf erreur de facturation.'] },
      { title: 'Comment demander un remboursement', body: ['Écrivez à [À COMPLÉTER : e-mail de facturation] en indiquant l’e-mail du compte et la facture concernée. Le remboursement est effectué sur le moyen de paiement d’origine sous 14 jours après acceptation.'] },
    ]} />
  )
}
