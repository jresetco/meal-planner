import { TripListScreen } from '@/components/trips/list/trip-list-screen'

export default async function TripPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params
  return <TripListScreen key={id} id={id} />
}
