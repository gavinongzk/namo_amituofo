const DAY_MS = 24 * 60 * 60 * 1000;

export const REGISTRATION_CLOSED_MESSAGE =
  '抱歉，报名已截止。/ Sorry, registration is closed.';

export function getRegistrationDeadline(endDateTime: Date | string, role?: unknown): number {
  const days = role === 'admin' || role === 'superadmin' ? 7 : 1;
  return new Date(endDateTime).getTime() + days * DAY_MS;
}
