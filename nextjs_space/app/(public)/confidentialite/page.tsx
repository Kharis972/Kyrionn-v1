import { LegalPage, EDITOR, UPDATED } from '@/components/legal-page'

export const metadata = { title: 'Politique de confidentialité — KYRIONN v1' }

export default function Page() {
  return (
    <LegalPage title="Politique de confidentialité (RGPD)" updated={UPDATED} sections={[
      { title: 'Responsable du traitement', body: [`${EDITOR}. Délégué à la protection des données, le cas échéant : [À COMPLÉTER].`] },
      { title: 'Données traitées', body: ['Compte : nom, e-mail, mot de passe (stocké sous forme hachée). Usage : conversations, missions, automatisations, journaux de consommation IA. Facturation : offre, statut d’abonnement, montants et identifiants Stripe (aucune donnée de carte). Acquisition : source et campagne d’inscription (paramètres UTM) et parrain éventuel. Prospection Enterprise : nom, e-mail, société, message.'] },
      { title: 'Finalités et bases légales', body: ['Fourniture du service et facturation (exécution du contrat) ; sécurité, prévention de la fraude et des abus de quotas (intérêt légitime) ; obligations comptables et fiscales (obligation légale) ; mesure de l’efficacité des canaux d’acquisition sous forme agrégée (intérêt légitime).', 'Aucun cookie publicitaire ni traceur tiers n’est déposé par l’application. L’attribution d’inscription est mémorisée localement dans le navigateur pendant 30 jours au plus [À VALIDER : nécessité d’un consentement selon les lignes directrices CNIL].'] },
      { title: 'Sous-traitants', body: ['Abacus.AI (hébergement de l’application et accès aux modèles d’IA), Supabase (base de données), Stripe (paiements, facturation, TVA). Lorsque l’utilisateur configure ses propres clés, les contenus sont transmis au fournisseur d’IA qu’il a choisi. [À COMPLÉTER : localisation des données et garanties de transfert hors UE (clauses contractuelles types)].'] },
      { title: 'Durées de conservation', body: ['Données de compte : durée du compte puis 3 ans pour la prospection. Historique des conversations et missions : selon la durée de l’offre (30 jours à illimitée) [À COMPLÉTER : purge automatique à mettre en place]. Pièces comptables : 10 ans. Journaux d’audit : 1 an [À VALIDER].'] },
      { title: 'Vos droits', body: ['Accès, rectification, effacement, limitation, opposition et portabilité : écrivez à [À COMPLÉTER : e-mail]. Vous pouvez introduire une réclamation auprès de la CNIL (www.cnil.fr).'] },
      { title: 'Sécurité', body: ['Chiffrement des échanges (HTTPS), mots de passe hachés, clés d’API jamais renvoyées au navigateur, isolation des données par espace de travail, contrôle d’accès côté serveur et politiques de sécurité au niveau des lignes sur la base de données.'] },
    ]} />
  )
}
