import { ReviewScreen } from '@/components/trips/review/review-screen'

export default async function ReviewTripPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params
  return <ReviewScreen key={id} tripId={id} />
}
