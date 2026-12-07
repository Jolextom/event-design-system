import { NextRequest, NextResponse } from "next/server";
import { adminClient } from "@/lib/apiV1";
import { isLimited, rateLimit } from "@/lib/rateLimit";
import { codeProblem, lookupCode } from "@/lib/ticketCodes";

/**
 * POST /api/v1/events/[tag]/ticket-code   body: { code }
 *
 * "Is this free-ticket code good, and which ticket does it unlock?" Used by the event page's "Have a code?" box. It does NOT
 * use the code up (that happens when the registration completes, in checkout), and the server checks the code again then.
 * Wrong guesses are limited per visitor, so codes can't be guessed.
 */
export async function POST(req: NextRequest, { params }: { params: Promise<{ tag: string }> }) {
    const { tag } = await params;
    try {
        const { code } = await req.json();
        if (typeof code !== "string" || code.length === 0 || code.length > 40) {
            return NextResponse.json({ error: "Enter your code." }, { status: 400 });
        }

        const ip = (req.headers.get("x-forwarded-for") || "").split(",")[0].trim() || req.headers.get("x-real-ip") || "unknown";
        const missKey = `ticket-code-miss:${tag}:${ip}`;
        if (isLimited(missKey, 8, 10 * 60 * 1000)) {
            return NextResponse.json({ error: "Too many wrong codes. Please try again in a few minutes." }, { status: 429 });
        }

        const db = adminClient();
        const { data: event } = await db.from("events").select("id").eq("tag", tag).maybeSingle();
        if (!event) return NextResponse.json({ error: "Event not found" }, { status: 404 });

        const row = await lookupCode(db, event.id, code);
        const problem = codeProblem(row);
        if (problem || !row) {
            if (!row) rateLimit(missKey, 8, 10 * 60 * 1000); // an unknown code counts as a miss
            return NextResponse.json({ error: problem ?? "That code isn't valid." }, { status: row ? 403 : 404 });
        }
        return NextResponse.json({ ok: true, passId: row.pass_id });
    } catch (err) {
        console.error(`POST /api/v1/events/${tag}/ticket-code failed:`, err);
        return NextResponse.json({ error: "Couldn't check that code. Try again." }, { status: 500 });
    }
}
