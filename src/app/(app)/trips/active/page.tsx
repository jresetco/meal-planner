import Link from 'next/link'
import { redirect } from 'next/navigation'
import { EmptyBlock, TripScreen } from '@/components/trips'
import { Button } from '@/components/ui/button'
import { auth } from '@/lib/auth'
import prisma from '@/lib/db'

/** Goes to the active trip's list, so that the "List" tab needs no trip id. */
export default async function ActiveTripPage() {
  const session = await auth()
  if (!session?.user?.householdId) redirect('/auth/login')

  const trip = await prisma.shoppingTrip.findFirst({
    where: { householdId: session.user.householdId, status: 'ACTIVE' },
    select: { id: true },
  })
  if (trip) redirect(`/trips/${trip.id}`)

  return (
    <TripScreen title="List">
      <EmptyBlock title="No active trip">
        <p>Your shopping list appears here once a trip is started.</p>
        <Button asChild className="mt-4">
          <Link href="/trips/new" data-testid="new-trip-btn">New trip</Link>
        </Button>
      </EmptyBlock>
    </TripScreen>
  )
}
