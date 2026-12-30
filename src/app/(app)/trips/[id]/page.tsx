import { TripListScreen } from '@/components/trips/list/trip-list-screen'
import { auth } from '@/lib/auth'

export default async function TripPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params
  const session = await auth()
  return <TripListScreen key={id} id={id} viewerId={session?.user.id ?? ''} />
}
