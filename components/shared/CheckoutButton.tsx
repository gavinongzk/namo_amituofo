"use client"

import { IEvent } from '@/lib/database/models/event.model'
import { useRouter } from 'next/navigation'
import { useEffect, useState } from 'react'
import { Button } from '../ui/button'
import { REGISTRATION_CLOSED_MESSAGE } from '@/lib/utils/registrationDeadline'

const CheckoutButton = ({ event, registrationDeadline }: { event: IEvent; registrationDeadline: number }) => {
  const router = useRouter()
  const isRegistrationClosed = Date.now() >= registrationDeadline
  const [isLoading, setIsLoading] = useState(false)

  // Only prefetch the route
  useEffect(() => {
    if (isRegistrationClosed) return
    router.prefetch(`/events/details/${event._id}/register`)
  }, [event._id, isRegistrationClosed, router])

  const handleRegisterClick = () => {
    setIsLoading(true)
    router.push(`/events/details/${event._id}/register`)
  }

  return (
    <div className="flex w-full items-center">
      {isRegistrationClosed ? (
        <p className="p-2 text-red-400">{REGISTRATION_CLOSED_MESSAGE}</p>
      ) : (
        <Button 
          onClick={handleRegisterClick} 
          aria-label="报名 / Register"
          className="button cta-button cta-attention w-full sm:w-auto sm:min-w-[240px] bg-primary text-primary-foreground font-semibold shadow-md hover:bg-primary/90 hover:shadow-lg focus-visible:ring-2 focus-visible:ring-primary/40 focus-visible:ring-offset-2"
          size="lg"
          disabled={isLoading}
        >
          {isLoading ? '加载中... / Loading...' : '报名 / Register'}
        </Button>
      )}
    </div>
  )
}

export default CheckoutButton