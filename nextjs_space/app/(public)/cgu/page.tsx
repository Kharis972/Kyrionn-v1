import { LegalPage, EDITOR, UPDATED } from '@/components/legal-page'

export const metadata = { title: 'Conditions générales d’utilisation — KYRIONN v1' }

export default function Page() {
  return (
    <LegalPage title="Conditions générales d’utilisation (CGU)" updated={UPDATED} sections={[
      { title: '1. Objet', body: [`Les présentes CGU régissent l’accès et l’utilisation du service KYRIONN, plateforme d’orchestration d’agents d’intelligence artificielle, éditée par ${EDITOR}.`] },
      { title: '2. Compte', body: ['L’utilisateur fournit des informations exactes et protège ses identifiants. Un compte est personnel ; le partage d’identifiants est interdit. La création de comptes multiples pour contourner les limites de l’offre gratuite ou le programme de parrainage est interdite et peut entraîner la suspension des comptes concernés et l’annulation des crédits obtenus.'] },
      { title: '3. Utilisation acceptable', body: ['Sont interdits : les usages illégaux, la génération de contenus illicites, haineux ou portant atteinte aux droits de tiers, les tentatives d’intrusion, de contournement des quotas ou de revente non autorisée du service, ainsi que l’envoi de données personnelles sensibles sans base légale.'] },
      { title: '4. Résultats générés par l’IA', body: ['Les réponses des agents sont produites automatiquement par des modèles d’IA et peuvent être inexactes ou incomplètes. L’utilisateur reste seul responsable de la vérification et de l’usage qu’il en fait, notamment avant toute mise en production de code ou décision juridique, financière ou médicale.'] },
      { title: '5. Clés d’API personnelles', body: ['Lorsque l’utilisateur configure ses propres clés auprès d’un fournisseur d’IA tiers, il est soumis aux conditions de ce fournisseur et en supporte les coûts. Les clés sont conservées côté serveur et ne sont jamais réaffichées.'] },
      { title: '6. Disponibilité', body: ['Le service est fourni avec une obligation de moyens. Des interruptions pour maintenance ou incident peuvent survenir. Un engagement de niveau de service (SLA) n’existe que dans un contrat Enterprise signé.'] },
      { title: '7. Suspension et résiliation', body: ['L’utilisateur peut demander la suppression de son compte à tout moment à l’adresse [À COMPLÉTER : e-mail de contact]. L’éditeur peut suspendre un compte en cas de manquement grave aux CGU, après notification sauf urgence (fraude, sécurité).'] },
      { title: '8. Droit applicable', body: ['Les CGU sont soumises au droit français. Le consommateur peut recourir gratuitement à un médiateur de la consommation : [À COMPLÉTER : nom et coordonnées du médiateur].'] },
    ]} />
  )
}
