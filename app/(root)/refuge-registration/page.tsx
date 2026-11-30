import type { Metadata } from 'next'
import { Suspense } from 'react'
import { getEventById } from '@/lib/actions/event.actions'
import RefugeRegistrationClient from './RefugeRegistrationClient'

export const metadata: Metadata = { robots: { index: false } }

export default async function RefugeRegistrationPage({
  searchParams,
}: {
  searchParams: { eventId?: string | string[] }
}) {
  const eventId = searchParams.eventId
  const event = typeof eventId === 'string' && /^[a-f0-9]{24}$/i.test(eventId)
    ? await getEventById(eventId)
    : null
  const eventTitle = event && !event.isDraft ? event.title : undefined
  return (
    <Suspense fallback={null}>
      <RefugeRegistrationClient eventTitle={eventTitle} />
    </Suspense>
  )
}
