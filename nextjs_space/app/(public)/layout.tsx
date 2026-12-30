import { AttributionCapture } from '@/components/attribution-capture'

export default function PublicLayout({ children }: { children: React.ReactNode }) {
  return <><AttributionCapture />{children}</>
}
