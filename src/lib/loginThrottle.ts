/**
 * A small brake on the sign-in form: after a few wrong passwords in a row, wait a minute before trying again.
 *
 * HONEST LIMIT: this runs in the browser, so it only slows down someone typing guesses into the form (and stops you
 * hammering it by accident). The real protection against guessing is Supabase's own server-side limits on sign-in attempts.
 */
export const MAX_FAILS = 5;
export const LOCK_MS = 60_000;

export interface Throttle {
    fails: number;
    lockedUntil: number;
}

export const FRESH: Throttle = { fails: 0, lockedUntil: 0 };

/** Seconds left on the lock (0 = free to try). */
export function lockSecondsLeft(t: Throttle, now: number = Date.now()): number {
    return t.lockedUntil > now ? Math.ceil((t.lockedUntil - now) / 1000) : 0;
}

/** The state after a sign-in attempt. A success clears everything; the 5th wrong try in a row starts the lock. */
export function afterAttempt(t: Throttle, ok: boolean, now: number = Date.now()): Throttle {
    if (ok) return FRESH;
    const fails = (lockSecondsLeft(t, now) > 0 ? t.fails : t.lockedUntil > 0 ? 0 : t.fails) + 1;
    return fails >= MAX_FAILS ? { fails: 0, lockedUntil: now + LOCK_MS } : { fails, lockedUntil: 0 };
}
