export const dynamic = 'force-dynamic'
import { redirect } from 'next/navigation'
import { videoContext } from '@/lib/video-context'
import { planName, videoProviderConfigured } from '@/lib/video'
import { getBillingState } from '@/lib/billing/usage'
import { available } from '@/lib/billing/costs'
import { VideoStudio } from './_components/video-studio'
import { VIDEO_ENABLED } from '@/lib/features'

export default async function VideosPage() {
  if (!VIDEO_ENABLED) redirect('/dashboard')
  const ctx = await videoContext()
  if (!ctx) redirect('/login')
  const st = await getBillingState(ctx.workspace.id)
  return (
    <VideoStudio
      access={ctx.access}
      configured={videoProviderConfigured()}
      planName={planName(ctx.workspace)}
      creditsAvailable={available(st.balance)}
      canManageBilling={['owner', 'admin'].includes(ctx.member.role)}
    />
  )
}
