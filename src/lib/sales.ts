/**
 * Sale windows and registration deadlines. Pure, so the server (authoritative)
 * and the event page (display) apply exactly the same rules.
 *
 * All columns are optional: NULL/undefined means "no limit", so events and
 * tickets created before these columns existed keep working untouched.
 */

export type SaleState = "open" | "not_started" | "ended";

const ms = (v: unknown): number | null => {
    if (!v) return null;
    const t = Date.parse(String(v));
    return Number.isNaN(t) ? null : t;
};

/** Is this ticket currently on sale? (passes.sales_start_at / sales_end_at) */
export function passSaleState(
    pass: { sales_start_at?: string | null; sales_end_at?: string | null },
    now: Date = new Date()
): SaleState {
    const start = ms(pass.sales_start_at);
    const end = ms(pass.sales_end_at);
    if (start !== null && now.getTime() < start) return "not_started";
    if (end !== null && now.getTime() >= end) return "ended";
    return "open";
}

/** Has registration for the whole event closed? (events.registration_closes_at) */
export function registrationClosed(
    event: { registration_closes_at?: string | null },
    now: Date = new Date()
): boolean {
    const closes = ms(event.registration_closes_at);
    return closes !== null && now.getTime() >= closes;
}

/** Can this ticket be bought right now: on sale, and not sold out? */
export function passBuyable(
    pass: { quantity_available?: number | null; quantity_sold?: number | null; sales_start_at?: string | null; sales_end_at?: string | null },
    now: Date = new Date()
): boolean {
    return Number(pass.quantity_available ?? 0) - Number(pass.quantity_sold ?? 0) > 0 && passSaleState(pass, now) === "open";
}

/**
 * The ticket to pre-select: the first one that can actually be bought (so when a promo ticket ends or sells out, the page
 * opens on the ticket that is still available), or the first one if none can.
 */
export function firstBuyablePassId<T extends { id: string; quantity_available?: number | null; quantity_sold?: number | null; sales_start_at?: string | null; sales_end_at?: string | null }>(
    passes: T[],
    now: Date = new Date()
): string | null {
    return (passes.find((p) => passBuyable(p, now)) ?? passes[0])?.id ?? null;
}

/**
 * Is a group-ticket PROMO on right now? With a single group ticket, that ticket is the promo. With several (a promo plus
 * the regular-price one that follows it), the promo is the one that has an end date. Used so the "50% off" sentence in the
 * link preview isn't shown while only the full-price group ticket is on sale.
 */
export function groupPromoOpen(
    passes: { type?: string | null; quantity_available?: number | null; quantity_sold?: number | null; sales_start_at?: string | null; sales_end_at?: string | null }[],
    now: Date = new Date()
): boolean {
    const groups = passes.filter((p) => p.type === "group");
    return groups.some((p) => passBuyable(p, now) && (groups.length === 1 || !!p.sales_end_at));
}
