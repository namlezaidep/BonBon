// B1.57-B1.62: 1 initial attempt + up to 3 retries at +5, +10, +15 minutes = 4 total attempts.
export const EMAIL_RETRY_DELAYS_MINUTES = [5, 10, 15] as const;
export const MAX_EMAIL_ATTEMPTS = 4;

export function nextEmailRetryPlan(attemptCount: number, now: Date): {
  exhausted: boolean;
  nextStatus: 'RETRYING' | 'FAILED';
  nextRetryAt: Date | null;
} {
  if (attemptCount >= MAX_EMAIL_ATTEMPTS) {
    return {exhausted: true, nextStatus: 'FAILED', nextRetryAt: null};
  }
  const delayMinutes = EMAIL_RETRY_DELAYS_MINUTES[Math.max(0, attemptCount - 1)] ?? 15;
  return {
    exhausted: false,
    nextStatus: 'RETRYING',
    nextRetryAt: new Date(now.getTime() + delayMinutes * 60_000),
  };
}
