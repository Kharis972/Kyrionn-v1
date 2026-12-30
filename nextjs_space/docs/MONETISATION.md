# KYRIONN — Monétisation (documentation technique)

> Les montants sont toujours des **entiers en centimes d'euro** (ou micro-euros pour les coûts IA). Aucun flottant.
> 1 crédit = 0,01 € de prix de vente. Coût IA × `CREDIT_MARKUP` (3) = crédits débités → marge brute IA ≈ 67 %.

## Fichiers clés

| Fichier | Rôle |
|---|---|
| `lib/billing/plans.ts` | Grille (Free/Starter/Pro/Business/Enterprise), packs, dépassement, parrainage, `effectivePlanId` |
| `lib/billing/costs.ts` | Coût par modèle (hypothèses), conversion coût → crédits, répartition inclus/achetés/dépassement |
| `lib/billing/usage.ts` | État de facturation, `assertCanConsume` (contrôle serveur), `recordUsage`, `grantCredits` idempotent, alertes 80/100 % |
| `lib/billing/limits.ts` | Limites d'automatisations par offre |
| `lib/billing/webhook.ts` | Traitement des événements Stripe (source de vérité) |
| `lib/billing/metrics.ts` | Marge, LTV, ratios (fonctions pures testées) |
| `lib/stripe.ts` | Client Stripe, lookup keys, frais estimés |
| `lib/providers.ts` | Anti-SSRF, la clé plateforme ne part que vers les hôtes Abacus |
| `app/api/webhooks/stripe` | Webhook signé (HMAC), idempotent (`PaymentEvent.id` + clés métier) |
| `app/api/billing/*` | checkout, portail client, dépassement, parrainage |
| `app/api/admin/*` | Ajustement de crédits, dépenses marketing (admin uniquement, audité) |
| `app/(app)/billing` | Page Abonnement : offre, consommation, packs, dépassement, résiliation transparente |
| `app/(app)/admin` | Back-office : KPI, rentabilité, coûts IA, acquisition, alertes, audit |
| `app/(public)/pricing` | Page tarifs + comparatif + FAQ |
| `db/supabase/002_monetisation.sql` | Migration (tables, index, RLS) |

## Règles de sécurité

1. Aucune donnée bancaire n'est stockée : seuls des identifiants Stripe (`cus_`, `sub_`, `pi_`, `in_`).
2. Aucun droit n'est accordé depuis le navigateur : la page de retour du checkout n'active rien, seul le webhook signé le fait.
3. Un pack n'est crédité que si `payment_status = paid` et `amount_subtotal` = prix du pack.
4. Un abonnement non actif (`canceled`, `unpaid`, `incomplete`…) retombe sur Free (`effectivePlanId`). `past_due` garde l'offre pendant la période de grâce Stripe.
5. Le dépassement n'est possible qu'avec un abonnement actif, plafonné (max 500 €), notifié, et facturé sur la facture de renouvellement (`invoice.created`).
6. Remboursement d'un pack : reprise proportionnelle des crédits (différentielle pour les remboursements partiels successifs), sans solde négatif.
7. RLS activée sur toutes les tables du schéma `flowpilot` ; l'application accède à la base uniquement côté serveur.
8. Admin : `User.role = 'admin'` (à attribuer manuellement en base). Toute action admin est journalisée (`AuditLog`).

## Mise en service Stripe (à faire par l'exploitant)

1. Renseigner `STRIPE_SECRET_KEY` (mode test d'abord).
2. `yarn -s tsx --require dotenv/config scripts/stripe-setup.ts` → crée produits et prix (lookup keys `fp_<offre>_<month|year>`, `fp_seat_*`, `fp_credits_*`).
3. Créer le webhook `https://<domaine>/api/webhooks/stripe` avec : `checkout.session.completed`, `checkout.session.async_payment_succeeded`, `customer.subscription.created|updated|deleted`, `invoice.paid`, `invoice.payment_failed`, `invoice.created`, `charge.refunded`. Copier le secret dans `STRIPE_WEBHOOK_SECRET`.
4. Activer le portail client (changement d'offre, moyen de paiement, factures, résiliation) et, si souhaité, Stripe Tax puis `STRIPE_AUTOMATIC_TAX=true`.
5. Codes promo : créés dans Stripe (Coupons → Codes promo) ; le checkout les accepte (`allow_promotion_codes`).
6. Tester avec les cartes de test Stripe (paiement réussi, 3DS, échec) avant de passer en mode live.

## Tests

```bash
# Unitaires (sans base) : grille, crédits, dépassement, lookup keys, anti-SSRF, non-fuite de la clé plateforme
node_modules/.bin/tsx --test scripts/tests/billing.test.ts scripts/tests/providers.test.ts
# Intégration (base réelle, espace [QA] temporaire nettoyé à la fin) : idempotence, webhook signé, fraude, remboursements, quotas
node_modules/.bin/tsx --require dotenv/config --test scripts/tests/integration.db.ts
```

## Non implémenté (volontairement ou faute de prérequis)

- Marketplace d'agents avec commission : coût (modération, paiements aux vendeurs via Stripe Connect, KYC) supérieur au revenu probable tant qu'il n'existe pas de base d'utilisateurs.
- Affiliation rémunérée en argent : remplacée par un parrainage en crédits (coût réel ≈ 3,3 € par filleul payant).
- API publique payante : à ouvrir avec l'offre Enterprise.
- Application des sièges Business : la fonction d'invitation de membres n'existe pas encore.
- Purge de l'historique selon l'offre, rappel de fin d'essai : à faire avec un worker planifié.
