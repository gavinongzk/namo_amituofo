import type { Metadata } from 'next'
import { Suspense } from 'react'
import RefugeRegistrationClient from './RefugeRegistrationClient'

export const metadata: Metadata = { robots: { index: false } }

export default function RefugeRegistrationPage() {
  return (
    <Suspense fallback={null}>
      <RefugeRegistrationClient />
    </Suspense>
  )
}
