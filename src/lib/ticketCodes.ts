import { randomInt } from "node:crypto";
import type { SupabaseClient } from "@supabase/supabase-js";

/**
 * Free-ticket codes: single-use (or limited-use) codes an organiser hands out. A valid code makes ONE ticket free, whatever
 * it normally costs, and is used up when the registration completes, so a forwarded code can't be used twice.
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
  created_at timestamptz not null default now(),
  unique (event_id, code)
);
alter table public.ticket_codes enable row level security;
-- no policies on purpose: only the server (service role) can read or write codes`;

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
    created_at?: string | null;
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
