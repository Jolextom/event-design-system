/** How far ahead of a ticket's end a live countdown replaces the plain "Ends <date>" line. */
export const COUNTDOWN_WINDOW_MS = 72 * 60 * 60 * 1000;

/** Should a ticket ending at `endIso` show a live countdown right now? (Ends within 3 days and hasn't ended yet.) */
export function showCountdown(endIso: string | null | undefined, now: number = Date.now()): boolean {
    const end = endIso ? Date.parse(endIso) : NaN;
    if (!Number.isFinite(end)) return false;
    const left = end - now;
    return left > 0 && left <= COUNTDOWN_WINDOW_MS;
}

/** "2d 4h", "5h 20m 12s", "20m 12s", "42s"; null once the time is up. */
export function formatCountdown(ms: number): string | null {
    if (!Number.isFinite(ms) || ms <= 0) return null;
    const total = Math.ceil(ms / 1000);
    const d = Math.floor(total / 86400);
    const h = Math.floor((total % 86400) / 3600);
    const m = Math.floor((total % 3600) / 60);
    const s = total % 60;
    if (d > 0) return `${d}d ${h}h`;
    if (h > 0) return `${h}h ${String(m).padStart(2, "0")}m ${String(s).padStart(2, "0")}s`;
    if (m > 0) return `${m}m ${String(s).padStart(2, "0")}s`;
    return `${s}s`;
}
