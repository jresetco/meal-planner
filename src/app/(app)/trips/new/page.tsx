import { NewTripScreen } from './new-trip-screen'

/** `?from=<trip id>` starts with the text and label of an earlier trip, and with its dates while it is under review. */
export default async function NewTripPage({ searchParams }: {
  searchParams: Promise<{ from?: string | string[] }>
}) {
  const { from } = await searchParams
  return <NewTripScreen fromTripId={typeof from === 'string' && from ? from : null} />
}
