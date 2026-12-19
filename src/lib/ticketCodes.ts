import { randomInt } from "node:crypto";
import type { SupabaseClient } from "@supabase/supabase-js";

/**
 * Ticket codes: single-use (or limited-use) codes an organiser hands out. A valid code either makes ONE ticket free
 * (discount_percent empty) or takes a percentage off its price (e.g. 50), and is used up when the registration is taken, so a
 * forwarded code can't be used twice. A discount code that was started but never paid for becomes usable again after a few minutes.
 *
 * Only the server ever reads or writes the table (it has no public access rules): the browser asks the server whether a
 * code is good, and the server decides again at checkout. Nothing here is a secret from the organiser, but codes are
 * unguessable and wrong guesses are rate-limited.
 */

export const TICKET_CODES_SQL = `create table if not exists public.ticket_codes (
  id uuid primary key default gen_random_uuid(),
  event_id uuid not null references public.events(id) on delete cascade,
  pass_id uuid not null references public.passes(id) on delete cascade,
  code text not null,
  max_uses integer not null default 1 check (max_uses >= 1),
  used_count integer not null default 0,
  used_by_email text,
  used_at timestamptz,
  note text,
  expires_at timestamptz,
  discount_percent integer check (discount_percent between 1 and 99), -- empty = a free ticket
  created_at timestamptz not null default now(),
  unique (event_id, code)
);
alter table public.ticket_codes enable row level security;
-- no policies on purpose: only the server (service role) can read or write codes`;

/** One-time upgrade for a database that already has the table (adds "50% off" style codes). Safe to run twice. */
export const TICKET_CODES_DISCOUNT_SQL = `alter table public.ticket_codes
  add column if not exists discount_percent integer check (discount_percent between 1 and 99);`;

export interface TicketCodeRow {
    id: string;
    event_id: string;
    pass_id: string;
    code: string;
    max_uses: number;
    used_count: number;
    used_by_email?: string | null;
    used_at?: string | null;
    note?: string | null;
    expires_at?: string | null;
    /** Empty = the code makes the ticket free; 1-99 = that percentage off. */
    discount_percent?: number | null;
    created_at?: string | null;
}

/** True when a database error means the discount_percent column hasn't been added yet. */
export const isMissingDiscountColumn = (e: { code?: string; message?: string } | null) =>
    !!e && (e.code === "42703" || e.code === "PGRST204" || /discount_percent/i.test(e.message ?? ""));

type DiscountRow = Pick<TicketCodeRow, "discount_percent">;

/**
 * The percentage a code takes off, or null when the code makes the ticket FREE. A nonsense value (0, negative, not a number)
 * is treated as "no discount" rather than "free": a bad row must never give a ticket away.
 */
export function discountPercentOf(row?: DiscountRow | null): number | null {
    if (!row || row.discount_percent === null || row.discount_percent === undefined) return null;
    const p = Number(row.discount_percent);
    if (!Number.isFinite(p) || p <= 0) return 0; // 0 = "no discount" (see priceWithCode)
    return p >= 100 ? null : Math.round(p);
}

/** A code that charges the (reduced) price, as opposed to a free one. */
export function isDiscountCode(row?: DiscountRow | null): boolean {
    const p = discountPercentOf(row);
    return p !== null;
}

/**
 * What the ticket costs once the code (if any) is applied. THE price rule: used by the server at checkout and mirrored
 * on the page for display. `subtotal` is before the service fee.
 */
export function priceWithCode(input: {
    unitPrice: number;
    guestCount: number;
    isGroup: boolean;
    passIsFree: boolean;
    code?: DiscountRow | null;
}): { subtotal: number; isPaid: boolean; percent: number | null } {
    const unit = Number(input.unitPrice) || 0;
    const full = input.isGroup ? unit : unit * Math.max(1, input.guestCount);
    if (input.passIsFree) return { subtotal: 0, isPaid: false, percent: null };
    if (!input.code) return { subtotal: full, isPaid: full > 0, percent: null };
    const pct = discountPercentOf(input.code);
    if (pct === null) return { subtotal: 0, isPaid: false, percent: null }; // a free-ticket code
    const subtotal = Math.round(full * (100 - pct)) / 100;
    return { subtotal, isPaid: subtotal > 0, percent: pct };
}

/** No 0/O, 1/I/L: codes get read out loud and typed from paper. */
const ALPHABET = "ABCDEFGHJKMNPQRSTUVWXYZ23456789";
const CODE_LENGTH = 8;

/** What gets stored and compared: upper-case letters and digits only ("k7p2-9qxm " -> "K7P29QXM"). */
export function normalizeCode(raw: unknown): string {
    return String(raw ?? "").toUpperCase().replace(/[^A-Z0-9]/g, "");
}

/** What people see and type: "K7P2-9QXM". */
export function formatCode(code: string): string {
    return code.length === CODE_LENGTH ? `${code.slice(0, 4)}-${code.slice(4)}` : code;
}

/** `count` fresh codes that are not in `taken`. */
export function generateCodes(count: number, taken: Set<string> = new Set()): string[] {
    const out: string[] = [];
    while (out.length < count) {
        let c = "";
        for (let i = 0; i < CODE_LENGTH; i++) c += ALPHABET[randomInt(ALPHABET.length)];
        if (taken.has(c) || out.includes(c)) continue;
        out.push(c);
    }
    return out;
}

export type CodeState = "available" | "used" | "expired";
export function codeState(row: Pick<TicketCodeRow, "max_uses" | "used_count" | "expires_at">, now: Date = new Date()): CodeState {
    if (row.used_count >= row.max_uses) return "used";
    if (row.expires_at && Date.parse(row.expires_at) <= now.getTime()) return "expired";
    return "available";
}

/** Why this code can't be used (for this ticket, if given), as a sentence for the person typing it; null = fine. */
export function codeProblem(row: TicketCodeRow | null | undefined, passId?: string, now: Date = new Date()): string | null {
    if (!row) return "That code isn't valid. Check it and try again.";
    const state = codeState(row, now);
    if (state === "used") return "That code has already been used.";
    if (state === "expired") return "That code has expired.";
    if (passId && row.pass_id !== passId) return "That code is for a different ticket.";
    return null;
}

const MISSING_TABLE = (e: { code?: string; message?: string } | null) => !!e && (e.code === "42P01" || e.code === "PGRST205" || /ticket_codes/i.test(e.message ?? ""));
export const isMissingCodesTable = MISSING_TABLE;

/** The code row for this event, or null (unknown code, or the table hasn't been created yet). */
export async function lookupCode(db: SupabaseClient, eventId: string, raw: unknown): Promise<TicketCodeRow | null> {
    const code = normalizeCode(raw);
    if (code.length < 4) return null;
    const { data, error } = await db.from("ticket_codes").select("*").eq("event_id", eventId).eq("code", code).maybeSingle();
    if (error) {
        if (!MISSING_TABLE(error)) console.error("ticket code lookup failed:", error);
        return null;
    }
    return (data as TicketCodeRow | null) ?? null;
}

/**
 * Takes one use of the code, only if nobody else took it since `row` was read (the update names the count it expects), so two
 * people submitting the same code at the same moment can't both win. True = this caller now owns that use.
 */
export async function claimCode(db: SupabaseClient, row: TicketCodeRow, email: string, now: Date = new Date()): Promise<boolean> {
    const { data, error } = await db
        .from("ticket_codes")
        .update({ used_count: row.used_count + 1, used_by_email: email, used_at: now.toISOString() })
        .eq("id", row.id)
        .eq("used_count", row.used_count)
        .select("id");
    if (error) { console.error("ticket code claim failed:", error); return false; }
    return !!data && data.length > 0;
}

/** Gives a claimed use back (the registration it was for didn't happen). Best effort. */
export async function releaseCode(db: SupabaseClient, rowId: string): Promise<void> {
    const { data } = await db.from("ticket_codes").select("used_count").eq("id", rowId).maybeSingle();
    const n = Number((data as { used_count?: number } | null)?.used_count ?? 0);
    if (n > 0) await db.from("ticket_codes").update({ used_count: n - 1, ...(n - 1 === 0 ? { used_by_email: null, used_at: null } : {}) }).eq("id", rowId);
}


/** How long a started-but-unpaid discount code stays held for the person who started it. */
export const RESERVATION_MS = 15 * 60 * 1000;

/**
 * A fully-used DISCOUNT code whose buyer never finished paying (the Paystack window was closed) shouldn't be lost forever.
 *   finished  they paid: the code is really used
 *   open      the same person is trying again, or the hold ran out: it can be taken
 *   busy      someone started it moments ago: wait
 */
export function reservationDecision(
    row: Pick<TicketCodeRow, "used_by_email" | "used_at">,
    ctx: { finishedOrder: boolean; email?: string | null; now?: Date }
): "finished" | "open" | "busy" {
    if (ctx.finishedOrder) return "finished";
    const mine = !!ctx.email && !!row.used_by_email && row.used_by_email.toLowerCase() === ctx.email.toLowerCase();
    if (mine) return "open";
    const at = row.used_at ? Date.parse(row.used_at) : NaN;
    if (!Number.isFinite(at)) return "open";
    return (ctx.now ?? new Date()).getTime() - at > RESERVATION_MS ? "open" : "busy";
}

/** Did whoever holds this code complete (pay for) their registration? */
async function holderFinished(db: SupabaseClient, row: TicketCodeRow): Promise<boolean> {
    if (!row.used_by_email) return false;
    const { count } = await db
        .from("orders_table")
        .select("id", { count: "exact", head: true })
        .eq("event_id", row.event_id)
        .eq("email", row.used_by_email)
        .eq("status", "completed");
    return (count ?? 0) > 0;
}

const BUSY_MESSAGE = "Someone has just started using that code. If that was you, pay with the same email you started with; otherwise try again in a few minutes.";

/**
 * Why this code can't be used right now (null = fine): codeProblem(), plus the rule that an unfinished discount checkout
 * releases its code. `email` is the person checking out (the code-box check on the page doesn't know it yet).
 */
export async function codeProblemFor(
    db: SupabaseClient,
    row: TicketCodeRow | null | undefined,
    opts: { passId?: string; email?: string | null; now?: Date }
): Promise<string | null> {
    const now = opts.now ?? new Date();
    const base = codeProblem(row, opts.passId, now);
    if (!row || base !== "That code has already been used." || !isDiscountCode(row)) return base;
    const decision = reservationDecision(row, { finishedOrder: await holderFinished(db, row), email: opts.email, now });
    if (decision === "busy") return BUSY_MESSAGE;
    if (decision === "finished") return base;
    return codeProblem({ ...row, used_count: 0 }, opts.passId, now); // free to take: still check expiry and the ticket
}

/** Takes the code for this registration: a fresh use, or (discount codes only) over an abandoned checkout. */
export async function claimOrRetakeCode(db: SupabaseClient, row: TicketCodeRow, email: string, now: Date = new Date()): Promise<boolean> {
    if (row.used_count < row.max_uses) return claimCode(db, row, email, now);
    if (!isDiscountCode(row)) return false;
    if (reservationDecision(row, { finishedOrder: await holderFinished(db, row), email, now }) !== "open") return false;
    // Take over the hold only if nobody else did since we read it (the update names the timestamp it expects).
    let q = db.from("ticket_codes").update({ used_by_email: email, used_at: now.toISOString() }).eq("id", row.id).eq("used_count", row.used_count);
    q = row.used_at ? q.eq("used_at", row.used_at) : q.is("used_at", null);
    const { data, error } = await q.select("id");
    if (error) { console.error("ticket code retake failed:", error); return false; }
    return !!data && data.length > 0;
}
