"use server";

import { adminClient } from "@/lib/apiV1";
import { authorizeEventOwner, checkEventOwner, verifiedUser, verifiedUserId } from "@/lib/authz";
import { rateLimit } from "@/lib/rateLimit";
import { sendConfirmationEmail } from "@/lib/email";
import { resolveEventSender } from "@/lib/eventEmail";
import { parseOptionalEmail, platformFrom } from "@/lib/platformEmail";
import { SUPPORT_EMAIL_COLUMN_SQL } from "@/lib/supportEmail";
import { explainEmailError } from "@/lib/emailTestHelp";
import { deleteEvent, previewEventDelete, type EventDeletePreview } from "@/lib/eventDelete";
import { cleanEmail, emailProblem } from "@/lib/emailCheck";
import { bounceTrackingWorking, classifyEmailIssues, type DeliveryLite, type EmailIssue, type GuestLite } from "@/lib/emailIssues";
import { resendGuestEmail } from "@/lib/guests";
import { TICKET_CODES_DISCOUNT_SQL, TICKET_CODES_SQL, codeState, discountPercentOf, formatCode, generateCodes, isMissingCodesTable, isMissingDiscountColumn, type CodeState, type TicketCodeRow } from "@/lib/ticketCodes";

/**
 * Deleting an event from the dashboard.
 *
 * The browser sends only its login token. Who you are is worked out HERE from that token
 * (never from anything the page claims), and only the event's owner may continue; see
 * src/lib/eventDelete.ts. The privileged database client is used because the delete has to
 * clear rows that the owner's own browser session isn't allowed to touch.
 */

export type PreviewDeleteResponse = { ok: true; preview: EventDeletePreview } | { ok: false; error: string };
export type DeleteResponse = { ok: true } | { ok: false; error: string };

const notLoggedIn = { ok: false as const, error: "Please log in again." };

export async function previewDeleteEventAction(input: { eventId: string; accessToken: string }): Promise<PreviewDeleteResponse> {
    if (!input || typeof input.eventId !== "string") return { ok: false, error: "Missing event." };
    const userId = await verifiedUserId(input.accessToken);
    if (!userId) return notLoggedIn;
    const r = await previewEventDelete(adminClient(), input.eventId, userId);
    return r.ok ? { ok: true, preview: r.preview } : { ok: false, error: r.error };
}

export async function deleteEventAction(input: { eventId: string; accessToken: string; confirmTitle?: string }): Promise<DeleteResponse> {
    if (!input || typeof input.eventId !== "string") return { ok: false, error: "Missing event." };
    const userId = await verifiedUserId(input.accessToken);
    if (!userId) return notLoggedIn;
    const rl = rateLimit(`delete-event:${userId}`, 10, 10 * 60 * 1000);
    if (!rl.ok) return { ok: false, error: `Too many attempts. Try again in ${rl.retryAfterSec}s.` };
    const r = await deleteEvent(adminClient(), {
        eventId: input.eventId,
        userId,
        confirmTitle: typeof input.confirmTitle === "string" ? input.confirmTitle : undefined,
    });
    return r.ok ? { ok: true } : { ok: false, error: r.error };
}

export type TestEmailResponse = { ok: true; to: string; from: string } | { ok: false; error: string };

/**
 * "Send test email": a sample confirmation email, sent through the same sender setup real registrations use, to the
 * LOGGED-IN organiser's own address only (never an address the page supplies, so it can't be used to email strangers).
 * It reads the event but writes nothing: no order, guest or delivery record. Safe to use on a live event.
 */
export async function sendTestEmailAction(input: { accessToken: string; eventId?: string | null }): Promise<TestEmailResponse> {
    const user = await verifiedUser(input?.accessToken);
    if (!user) return { ok: false, error: "Please log in again." };
    if (!user.email) return { ok: false, error: "Your account has no email address to send the test to." };
    const rl = rateLimit(`test-email:${user.id}`, 5, 10 * 60 * 1000);
    if (!rl.ok) return { ok: false, error: `Too many test emails. Try again in ${rl.retryAfterSec}s.` };

    let event: { tag?: string | null; created_by?: string | null; event_title?: string | null; start_date?: string | null; location?: string | null; image?: string | null; confirmation_template?: string | null } | null = null;
    if (input?.eventId) {
        const db = adminClient();
        const owner = await checkEventOwner(db, input.eventId, user.id);
        if (!owner.ok) return { ok: false, error: owner.error };
        const { data } = await db.from("events").select("*").eq("id", input.eventId).maybeSingle();
        event = data;
    }

    const sender = event ? await resolveEventSender(event) : null;
    const from = sender?.from || platformFrom();
    const site = (process.env.NEXT_PUBLIC_SITE_URL || "").replace(/\/$/, "");
    const date = event?.start_date ? new Date(event.start_date) : null;
    const result = await sendConfirmationEmail({
        to: user.email,
        eventTitle: `[TEST] ${event?.event_title || "Email check"}`,
        eventDate: date && !isNaN(date.getTime()) ? date.toDateString() : "Date to be announced",
        eventLocation: event?.location || "Venue",
        orderRef: "TEST-0000",
        receiptLink: site ? `${site}/${event?.tag ?? ""}` : "#",
        attendeeName: user.email.split("@")[0],
        eventImage: event?.image ?? undefined,
        brandName: sender?.brandName,
        from: sender?.from,
        replyTo: sender?.replyTo,
        resendApiKey: sender?.resendApiKey,
        templateKey: event?.confirmation_template ?? null,
    });
    if (!result.success) return { ok: false, error: explainEmailError((result as { error?: unknown }).error) };
    return { ok: true, to: user.email, from };
}

export type SaveSupportEmailResponse = { ok: true; email: string | null } | { ok: false; error: string; sql?: string };

/**
 * Saves (or clears) the address guests write to with a problem, for ONE event. It is read live when an email is sent or a
 * receipt is shown, so it takes effect immediately: no redeploy. Owner only.
 */
export async function saveSupportEmailAction(input: { accessToken: string; eventId: string; email: string }): Promise<SaveSupportEmailResponse> {
    const auth = await authorizeEventOwner(input?.accessToken, input?.eventId);
    if (!auth.ok) return { ok: false, error: auth.error };
    const raw = typeof input.email === "string" ? input.email.trim() : "";
    const email = raw === "" ? null : parseOptionalEmail(raw);
    if (raw !== "" && !email) return { ok: false, error: "That doesn't look like an email address." };
    const rl = rateLimit(`support-email:${auth.userId}`, 20, 10 * 60 * 1000);
    if (!rl.ok) return { ok: false, error: `Too many changes. Try again in ${rl.retryAfterSec}s.` };

    const { data, error } = await adminClient().from("events").update({ support_email: email }).eq("id", input.eventId).select("id");
    if (error) {
        if (error.code === "42703" || error.code === "PGRST204" || /support_email/i.test(error.message)) {
            return { ok: false, error: "The database doesn't have the support-email column yet. Run this once in the Supabase SQL editor, then press Save again:", sql: SUPPORT_EMAIL_COLUMN_SQL };
        }
        return { ok: false, error: `Couldn't save: ${error.message}` };
    }
    if (!data || data.length === 0) return { ok: false, error: "The event wasn't updated. Please try again." };
    return { ok: true, email };
}


/**
 * Free-ticket codes (organiser only). Each action works out who is calling from the login token and checks they own
 * the event; the codes table has no public access, so everything goes through here.
 */
export interface TicketCodeListItem {
    id: string;
    code: string;
    passId: string;
    passTitle: string;
    note: string | null;
    /** null = free ticket; a number = that percentage off. */
    discountPercent: number | null;
    state: CodeState;
    usedBy: string | null;
    usedAt: string | null;
    createdAt: string | null;
}
export type TicketCodesResponse = { ok: true; codes: TicketCodeListItem[] } | { ok: false; error: string; sql?: string };

const MISSING_CODES_TABLE: TicketCodesResponse = { ok: false, error: "The database doesn't have the ticket-codes table yet. Run this once in the Supabase SQL editor, then reload:", sql: TICKET_CODES_SQL };

async function listCodes(eventId: string): Promise<TicketCodesResponse> {
    const db = adminClient();
    const [{ data, error }, { data: passes }] = await Promise.all([
        db.from("ticket_codes").select("*").eq("event_id", eventId).order("created_at", { ascending: false }).limit(1000),
        db.from("passes").select("id, title").eq("event_id", eventId),
    ]);
    if (error) return isMissingCodesTable(error) ? MISSING_CODES_TABLE : { ok: false, error: `Couldn't load codes: ${error.message}` };
    const titles = new Map((passes ?? []).map((p: { id: string; title: string }) => [p.id, p.title]));
    return {
        ok: true,
        codes: ((data ?? []) as TicketCodeRow[]).map((r) => ({
            id: r.id,
            code: formatCode(r.code),
            passId: r.pass_id,
            passTitle: titles.get(r.pass_id) ?? "(deleted ticket)",
            note: r.note ?? null,
            discountPercent: discountPercentOf(r),
            state: codeState(r),
            usedBy: r.used_by_email ?? null,
            usedAt: r.used_at ?? null,
            createdAt: r.created_at ?? null,
        })),
    };
}

export async function listTicketCodesAction(input: { accessToken: string; eventId: string }): Promise<TicketCodesResponse> {
    const auth = await authorizeEventOwner(input?.accessToken, input?.eventId);
    if (!auth.ok) return { ok: false, error: auth.error };
    return listCodes(input.eventId);
}

export async function createTicketCodesAction(input: { accessToken: string; eventId: string; passId: string; count: number; note?: string; /** omit/null = free ticket; 1-99 = percentage off */ discountPercent?: number | null }): Promise<TicketCodesResponse> {
    const auth = await authorizeEventOwner(input?.accessToken, input?.eventId);
    if (!auth.ok) return { ok: false, error: auth.error };
    const count = Math.floor(Number(input.count));
    if (!Number.isFinite(count) || count < 1 || count > 100) return { ok: false, error: "Choose between 1 and 100 codes." };
    if (typeof input.passId !== "string") return { ok: false, error: "Choose which ticket the codes are for." };
    let discount: number | null = null;
    if (input.discountPercent !== undefined && input.discountPercent !== null) {
        discount = Math.floor(Number(input.discountPercent));
        if (!Number.isFinite(discount) || discount < 1 || discount > 99) return { ok: false, error: "Choose a discount between 1% and 99%, or a free ticket." };
    }
    const rl = rateLimit(`ticket-codes:${auth.userId}`, 20, 10 * 60 * 1000);
    if (!rl.ok) return { ok: false, error: `Too many requests. Try again in ${rl.retryAfterSec}s.` };

    const db = adminClient();
    const { data: pass } = await db.from("passes").select("id").eq("id", input.passId).eq("event_id", input.eventId).maybeSingle();
    if (!pass) return { ok: false, error: "That ticket isn't part of this event." };

    const { data: existing, error: existErr } = await db.from("ticket_codes").select("code").eq("event_id", input.eventId).limit(5000);
    if (existErr) return isMissingCodesTable(existErr) ? MISSING_CODES_TABLE : { ok: false, error: `Couldn't create codes: ${existErr.message}` };
    if ((existing?.length ?? 0) + count > 1000) return { ok: false, error: "That would be more than 1000 codes for this event. Delete some old ones first." };

    const note = typeof input.note === "string" ? input.note.trim().slice(0, 80) || null : null;
    const fresh = generateCodes(count, new Set((existing ?? []).map((r: { code: string }) => r.code)));
    // Free codes are written exactly as before (no new column), so they keep working even before the one-time upgrade below.
    const { error } = await db.from("ticket_codes").insert(
        fresh.map((code) => ({ event_id: input.eventId, pass_id: input.passId, code, note, ...(discount !== null ? { discount_percent: discount } : {}) }))
    );
    if (error) {
        if (discount !== null && isMissingDiscountColumn(error)) {
            return { ok: false, error: "The database needs a one-time upgrade for discount codes. Run this once in the Supabase SQL editor, then create the codes again:", sql: TICKET_CODES_DISCOUNT_SQL };
        }
        return isMissingCodesTable(error) ? MISSING_CODES_TABLE : { ok: false, error: `Couldn't create codes: ${error.message}` };
    }
    return listCodes(input.eventId);
}

export async function deleteTicketCodeAction(input: { accessToken: string; eventId: string; codeId: string }): Promise<TicketCodesResponse> {
    const auth = await authorizeEventOwner(input?.accessToken, input?.eventId);
    if (!auth.ok) return { ok: false, error: auth.error };
    if (typeof input.codeId !== "string") return { ok: false, error: "Missing code." };
    const { error } = await adminClient().from("ticket_codes").delete().eq("id", input.codeId).eq("event_id", input.eventId);
    if (error) return isMissingCodesTable(error) ? MISSING_CODES_TABLE : { ok: false, error: `Couldn't delete: ${error.message}` };
    return listCodes(input.eventId);
}


// ---------------------------------------------------------------------------
// Email check: guests who probably never got their ticket (bounced / failed / typo'd address),
// fixing an address, and sending the ticket again. Organiser-only, like everything above.
// ---------------------------------------------------------------------------

export type EmailIssuesResponse =
    | { ok: true; issues: EmailIssue[]; guestCount: number; trackingWorking: boolean }
    | { ok: false; error: string };

/** Every row of a (possibly >1000-row) query, one page at a time. */
async function allRows<T>(page: (from: number, to: number) => PromiseLike<{ data: T[] | null; error: { message: string } | null }>): Promise<T[]> {
    const out: T[] = [];
    for (let from = 0; from < 20000; from += 1000) {
        const { data, error } = await page(from, from + 999);
        if (error) throw new Error(error.message);
        out.push(...(data ?? []));
        if (!data || data.length < 1000) break;
    }
    return out;
}

export async function listEmailIssuesAction(input: { accessToken: string; eventId: string }): Promise<EmailIssuesResponse> {
    const auth = await authorizeEventOwner(input?.accessToken, input?.eventId);
    if (!auth.ok) return { ok: false, error: auth.error };
    const db = adminClient();
    try {
        const guests = await allRows<GuestLite>((from, to) =>
            db.from("attendees").select("id, first_name, last_name, email, email_status, check_in, created_at, pass_id").eq("event_id", input.eventId).order("created_at", { ascending: true }).range(from, to)
        );
        const deliveries = await allRows<DeliveryLite>((from, to) =>
            db.from("email_deliveries").select("attendee_id, status, created_at, delivered_at, opened_at, clicked_at, bounced_at, bounce_reason").eq("event_id", input.eventId).order("created_at", { ascending: true }).range(from, to)
        );
        const { data: passes } = await db.from("passes").select("id, title").eq("event_id", input.eventId);
        const passTitles = new Map<string, string>((passes ?? []).map((p: { id: string; title: string }) => [p.id, p.title]));
        return {
            ok: true,
            issues: classifyEmailIssues({ guests, deliveries, passTitles }),
            guestCount: guests.length,
            trackingWorking: bounceTrackingWorking(deliveries),
        };
    } catch (err) {
        console.error("listEmailIssuesAction failed:", err);
        return { ok: false, error: "Couldn't check the emails just now. Please try again." };
    }
}

export type FixEmailResponse = { ok: true; emailChanged: boolean; sent: boolean; note?: string } | { ok: false; error: string };

/** The guest, only if they belong to this event (so an id from another event can never be touched). */
async function guestOfEvent(eventId: string, attendeeId: unknown) {
    if (typeof attendeeId !== "string" || !attendeeId) return null;
    const { data } = await adminClient().from("attendees").select("id, event_id, order_id, email").eq("id", attendeeId).eq("event_id", eventId).maybeSingle();
    return data as { id: string; event_id: string; order_id: string | null; email: string } | null;
}

/**
 * Correct a guest's email and (optionally) send their ticket again to the new address. When the guest is the person who
 * bought the order, the order's own email is corrected too, so their receipt and the group's "buyer" stay in step.
 */
export async function fixGuestEmailAction(input: { accessToken: string; eventId: string; attendeeId: string; email: string; resend?: boolean }): Promise<FixEmailResponse> {
    const auth = await authorizeEventOwner(input?.accessToken, input?.eventId);
    if (!auth.ok) return { ok: false, error: auth.error };
    const rl = rateLimit(`fix-guest-email:${auth.userId}`, 60, 10 * 60 * 1000);
    if (!rl.ok) return { ok: false, error: `Too many changes. Try again in ${rl.retryAfterSec}s.` };

    const email = cleanEmail(input.email);
    const problem = emailProblem(email);
    if (problem) return { ok: false, error: problem };

    const guest = await guestOfEvent(input.eventId, input.attendeeId);
    if (!guest) return { ok: false, error: "That guest isn't part of this event." };

    const db = adminClient();
    const changed = guest.email.trim().toLowerCase() !== email;
    if (changed) {
        const { data: same } = await db.from("attendees").select("id, email").eq("event_id", input.eventId).ilike("email", email.replace(/[\\%_]/g, (c) => `\\${c}`));
        if ((same ?? []).some((r: { id: string; email: string }) => r.id !== guest.id && r.email.trim().toLowerCase() === email)) {
            return { ok: false, error: "That email is already used by another guest in this event." };
        }
        const { error } = await db.from("attendees").update({ email }).eq("id", guest.id).eq("event_id", input.eventId);
        if (error) {
            return { ok: false, error: error.code === "23505" ? "That email is already used by another guest in this event." : `Couldn't update the email: ${error.message}` };
        }
        if (guest.order_id) await db.from("orders_table").update({ email }).eq("id", guest.order_id).eq("email", guest.email);
    }

    if (!input.resend) return { ok: true, emailChanged: changed, sent: false };
    const res = await resendGuestEmail({ attendeeId: guest.id, organiserUserId: auth.userId }, db);
    return res.ok
        ? { ok: true, emailChanged: changed, sent: true }
        : { ok: true, emailChanged: changed, sent: false, note: changed ? `Email corrected, but the ticket wasn't sent: ${res.error}` : res.error };
}

/** Send a guest's ticket (or invite) again to the address they already have. */
export async function resendGuestTicketAction(input: { accessToken: string; eventId: string; attendeeId: string }): Promise<FixEmailResponse> {
    const auth = await authorizeEventOwner(input?.accessToken, input?.eventId);
    if (!auth.ok) return { ok: false, error: auth.error };
    const rl = rateLimit(`resend-guest:${auth.userId}`, 60, 10 * 60 * 1000);
    if (!rl.ok) return { ok: false, error: `Too many sends. Try again in ${rl.retryAfterSec}s.` };
    const guest = await guestOfEvent(input.eventId, input.attendeeId);
    if (!guest) return { ok: false, error: "That guest isn't part of this event." };
    const res = await resendGuestEmail({ attendeeId: guest.id, organiserUserId: auth.userId }, adminClient());
    return res.ok ? { ok: true, emailChanged: false, sent: true } : { ok: false, error: res.error };
}
