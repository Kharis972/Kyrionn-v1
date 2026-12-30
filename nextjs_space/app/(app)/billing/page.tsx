export const dynamic = 'force-dynamic'
import { Suspense } from 'react'
import { redirect } from 'next/navigation'
import { prisma } from '@/lib/db'
import { getSessionAndWorkspace } from '@/lib/workspace'
import { getBillingState } from '@/lib/billing/usage'
import { stripeConfigured } from '@/lib/stripe'
import { BillingClient } from './_components/billing-client'
import { HybridWallet } from './_components/hybrid-wallet'
import { walletAvailable } from '@/lib/billing/wallet-core'

export default async function BillingPage() {
  const { session, workspace, member } = await getSessionAndWorkspace()
  if (!session?.user?.id || !workspace || !member) redirect('/login')
  const [st, user, referralCount, payments, ledger, missionsDone, providers, agents] = await Promise.all([
    getBillingState(workspace.id, workspace),
    prisma.user.findUnique({ where: { id: session.user.id }, select: { referralCode: true } }),
    prisma.user.count({ where: { referredById: session.user.id } }),
    prisma.payment.findMany({ where: { workspaceId: workspace.id }, orderBy: { createdAt: 'desc' }, take: 10 }),
    prisma.creditLedger.findMany({ where: { workspaceId: workspace.id }, orderBy: { createdAt: 'desc' }, take: 10 }),
    prisma.agentExecution.count({ where: { workspaceId: workspace.id, status: { in: ['completed', 'completed_with_errors'] } } }),
    prisma.aiProvider.findMany({ where: { workspaceId: workspace.id, enabled: true }, select: { id: true, name: true, apiKey: true, models: true }, orderBy: { priority: 'asc' } }),
    prisma.agent.findMany({ where: { workspaceId: workspace.id }, select: { id: true, name: true, providerId: true, model: true, funding: true }, orderBy: { name: 'asc' } }),
  ])
  const lotList = [...st.wallet.rollover.map((l) => ({ ...l, source: 'rollover' })), ...st.wallet.promo.map((l) => ({ ...l, source: 'promo' }))]
  return (
    <Suspense>
    <div className="mx-auto w-full max-w-6xl px-4 pt-4 sm:px-6 sm:pt-6">
      <HybridWallet
        canManage={['owner', 'admin'].includes(member.role)}
        byokAllowed={st.plan.byok}
        wallet={{ included: st.balance.includedLeft, rollover: st.balance.rollover ?? 0, promo: st.balance.promo ?? 0, purchased: st.balance.purchased, reserved: st.balance.reserved ?? 0, available: walletAvailable(st.wallet) }}
        lots={lotList.map((l) => ({ id: l.id, source: l.source, remaining: l.remaining, expiresAt: l.expiresAt?.toISOString() ?? null }))}
        routing={{ mode: workspace.routingMode, funding: workspace.defaultFunding }}
        providers={providers.map((p) => ({ id: p.id, name: p.name, byok: !!p.apiKey, models: p.models }))}
        agents={agents}
      />
    </div>
    <BillingClient
      canManage={['owner', 'admin'].includes(member.role)}
      stripeEnabled={stripeConfigured()}
      state={{
        planId: st.planId,
        status: workspace.subscriptionStatus,
        interval: workspace.billingInterval,
        periodStart: st.periodStart.toISOString(),
        periodEnd: workspace.currentPeriodEnd?.toISOString() ?? null,
        cancelAtPeriodEnd: workspace.cancelAtPeriodEnd,
        hasCustomer: !!workspace.stripeCustomerId,
        hasSubscription: !!workspace.stripeSubscriptionId,
        trialUsed: workspace.trialUsed,
        includedUsed: st.includedUsed,
        includedLeft: st.balance.includedLeft,
        purchased: st.balance.purchased,
        overageUsed: st.overageUsed,
        overageEnabled: workspace.overageEnabled,
        overageCapCents: workspace.overageCapCents,
        missionsUsed: st.missionsUsed,
        missionsDone,
        extraSeats: workspace.extraSeats,
        videoAddon: workspace.videoAddon,
      }}
      referral={{ code: user?.referralCode ?? null, count: referralCount }}
      payments={payments.map((p) => ({ id: p.id, kind: p.kind, plan: p.plan, amountCents: p.amountCents, refundedCents: p.refundedCents, status: p.status, createdAt: p.createdAt.toISOString() }))}
      ledger={ledger.map((l) => ({ id: l.id, delta: l.delta, reason: l.reason, note: l.note, createdAt: l.createdAt.toISOString() }))}
    />
    </Suspense>
  )
}
