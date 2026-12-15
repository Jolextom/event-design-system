import { emailProblem, suggestEmail } from "./emailCheck.ts";

/**
 * Which guests probably did NOT get their ticket email, and why. Pure logic (no database),
 * so it can be tested; the dashboard action feeds it the event's guests and delivery log.
 *
 * One entry per guest, showing the most serious reason:
 *   bounced    the mail provider told us the address doesn't exist / rejected it
 *   invalid    the address can't work at all (space, no @, no ".com"…)
 *   failed     we tried to send and it failed (or never confirmed)
 *   typo       looks like a typo of a popular provider (gnail.com) and nothing has arrived there
 *   no_record  no ticket email was ever recorded for them
 */
export type IssueKind = "bounced" | "invalid" | "failed" | "typo" | "no_record";

export interface GuestLite {
    id: string;
    first_name: string | null;
    last_name: string | null;
    email: string;
    email_status: string | null;
    check_in: boolean | null;
    created_at: string | null;
    pass_id: string | null;
}

export interface DeliveryLite {
    attendee_id: string | null;
    status: string | null;
    created_at: string | null;
    delivered_at?: string | null;
    opened_at?: string | null;
    clicked_at?: string | null;
    bounced_at?: string | null;
    bounce_reason?: string | null;
}

export interface EmailIssue {
    attendeeId: string;
    name: string;
    email: string;
    ticket: string | null;
    kind: IssueKind;
    detail: string;
    /** A corrected address to pre-fill, when we can guess one. */
    suggestion: string | null;
    lastTriedAt: string | null;
}

const RANK: Record<IssueKind, number> = { bounced: 0, invalid: 1, failed: 2, typo: 3, no_record: 4 };
/** A send that has been "sending" this long never finished. */
const STUCK_MS = 15 * 60 * 1000;

const time = (iso: string | null | undefined) => (iso ? Date.parse(iso) || 0 : 0);

/** True once any delivery event proves the mail reached the inbox provider at the current address. */
function arrived(d: DeliveryLite): boolean {
    return d.status === "delivered" || !!d.delivered_at || !!d.opened_at || !!d.clicked_at;
}

/**
 * Has Resend's event webhook ever reported back for this event? If never, bounces can't be detected
 * at all and the dashboard says so (the webhook has to be switched on in Resend).
 */
export function bounceTrackingWorking(deliveries: DeliveryLite[]): boolean {
    return deliveries.some((d) => d.status === "bounced" || d.status === "delivered" || d.status === "complained" || !!d.delivered_at || !!d.bounced_at || !!d.opened_at);
}

export function classifyEmailIssues(input: {
    guests: GuestLite[];
    deliveries: DeliveryLite[];
    passTitles: Map<string, string>;
    now?: Date;
    /** Don't call a brand-new registration "never sent" while its email is still on the way. */
    graceMs?: number;
}): EmailIssue[] {
    const now = (input.now ?? new Date()).getTime();
    const grace = input.graceMs ?? 15 * 60 * 1000;

    const byGuest = new Map<string, DeliveryLite[]>();
    for (const d of input.deliveries) {
        if (!d.attendee_id) continue;
        const list = byGuest.get(d.attendee_id) ?? [];
        list.push(d);
        byGuest.set(d.attendee_id, list);
    }

    const issues: EmailIssue[] = [];
    for (const g of input.guests) {
        if (g.check_in) continue; // they're at the event: they clearly have their pass
        const list = (byGuest.get(g.id) ?? []).sort((a, b) => time(b.created_at) - time(a.created_at));
        const latest = list[0];
        const base = {
            attendeeId: g.id,
            name: `${g.first_name ?? ""} ${g.last_name ?? ""}`.trim() || "Guest",
            email: g.email,
            ticket: g.pass_id ? input.passTitles.get(g.pass_id) ?? null : null,
            lastTriedAt: latest?.created_at ?? null,
        };
        const problem = emailProblem(g.email);
        const suggestion = problem ? null : suggestEmail(g.email);

        let found: { kind: IssueKind; detail: string } | null = null;
        if (latest && (latest.status === "bounced" || latest.bounced_at)) {
            found = { kind: "bounced", detail: latest.bounce_reason?.trim() || "The email bounced: the address doesn't exist or rejected it." };
        } else if (problem) {
            found = { kind: "invalid", detail: problem };
        } else if (latest && (latest.status === "failed" || (latest.status === "sending" && now - time(latest.created_at) > STUCK_MS))) {
            found = { kind: "failed", detail: "The last email couldn't be sent." };
        } else if (suggestion && !(latest && arrived(latest))) {
            found = { kind: "typo", detail: `Looks like a typo. Did they mean ${suggestion}?` };
        } else if (!latest && now - time(g.created_at) > grace) {
            found = { kind: "no_record", detail: "No ticket email has been recorded for this person." };
        }
        if (found) issues.push({ ...base, ...found, suggestion });
    }

    return issues.sort((a, b) => RANK[a.kind] - RANK[b.kind] || a.name.localeCompare(b.name));
}
