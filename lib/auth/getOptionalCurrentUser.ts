import { clerkClient } from '@clerk/nextjs/server'
import { cookies } from 'next/headers'

/**
 * Guest registration routes skip Clerk middleware to avoid sign-in interstitials.
 * Verify the session directly so signed-in staff can still use those routes.
 */
export async function getOptionalCurrentUser() {
  const token = cookies().get('__session')?.value
  if (!token) return null

  try {
    const state = await clerkClient.authenticateRequest({
      headerToken: token,
      publishableKey: process.env.NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY,
    })

    const userId = state.toAuth()?.userId
    return userId ? await clerkClient.users.getUser(userId) : null
  } catch (error) {
    console.error('Failed to resolve the optional Clerk user:', error)
    return null
  }
}
