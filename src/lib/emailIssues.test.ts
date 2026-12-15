import { test } from "node:test";
import assert from "node:assert/strict";
import { bounceTrackingWorking, classifyEmailIssues, type DeliveryLite, type GuestLite } from "./emailIssues.ts";

const NOW = new Date("2026-12-15T12:00:00Z");
const hoursAgo = (h: number) => new Date(NOW.getTime() - h * 3600_000).toISOString();
const titles = new Map([["p1", "Group of 3"]]);

const guest = (id: string, email: string, over: Partial<GuestLite> = {}): GuestLite => ({
    id, first_name: id, last_name: "Test", email, email_status: "registered", check_in: false, created_at: hoursAgo(24), pass_id: "p1", ...over,
});
const sent = (id: string, over: Partial<DeliveryLite> = {}): DeliveryLite => ({ attendee_id: id, status: "sent", created_at: hoursAgo(23), ...over });
const run = (guests: GuestLite[], deliveries: DeliveryLite[]) => classifyEmailIssues({ guests, deliveries, passTitles: titles, now: NOW });

test("the two real cases from this event are flagged", () => {
    const out = run(
        [guest("a", "foyinsolami akinjinmi@gmail.com"), guest("b", "destinyemaudoette@gnail.com")],
        [sent("a"), sent("b")]
    );
    assert.equal(out.length, 2);
    const a = out.find((i) => i.attendeeId === "a")!;
    const b = out.find((i) => i.attendeeId === "b")!;
    assert.equal(a.kind, "invalid");
    assert.equal(b.kind, "typo");
    assert.equal(b.suggestion, "destinyemaudoette@gmail.com");
    assert.equal(a.ticket, "Group of 3");
});

test("a bounce is the strongest signal and carries the provider's reason", () => {
    const out = run([guest("a", "real.looking@gmail.com")], [sent("a", { status: "bounced", bounced_at: hoursAgo(22), bounce_reason: "mailbox does not exist" })]);
    assert.equal(out[0].kind, "bounced");
    assert.equal(out[0].detail, "mailbox does not exist");
});

test("only the LATEST send counts: a fixed address that now delivered is no longer flagged", () => {
    const out = run(
        [guest("a", "right@gmail.com")],
        [sent("a", { status: "bounced", bounced_at: hoursAgo(20), created_at: hoursAgo(21) }), sent("a", { status: "delivered", delivered_at: hoursAgo(1), created_at: hoursAgo(2) })]
    );
    assert.deepEqual(out, []);
});

test("a failed or stuck send is flagged; a fresh one is not", () => {
    assert.equal(run([guest("a", "a@gmail.com")], [sent("a", { status: "failed" })])[0].kind, "failed");
    assert.equal(run([guest("a", "a@gmail.com")], [sent("a", { status: "sending", created_at: hoursAgo(2) })])[0].kind, "failed");
    assert.deepEqual(run([guest("a", "a@gmail.com")], [sent("a", { status: "sending", created_at: new Date(NOW.getTime() - 60_000).toISOString() })]), []);
});

test("a typo address that demonstrably received mail is left alone", () => {
    assert.equal(run([guest("a", "x@gmaill.com")], [sent("a")])[0].kind, "typo"); // sent, but nothing arrived
    assert.deepEqual(run([guest("a", "x@gmaill.com")], [sent("a", { status: "delivered", delivered_at: hoursAgo(1) })]), []);
});

test("never-sent is flagged only after a grace period", () => {
    assert.equal(run([guest("a", "a@gmail.com")], [])[0].kind, "no_record");
    assert.deepEqual(run([guest("a", "a@gmail.com", { created_at: new Date(NOW.getTime() - 60_000).toISOString() })], []), []);
});

test("checked-in guests and healthy guests are never flagged", () => {
    assert.deepEqual(run([guest("a", "bad email@gmail.com", { check_in: true })], []), []);
    assert.deepEqual(run([guest("a", "fine@gmail.com")], [sent("a", { status: "delivered", delivered_at: hoursAgo(1) })]), []);
});

test("worst problems come first", () => {
    const out = run(
        [guest("t", "t@gnail.com"), guest("n", "n@gmail.com"), guest("b", "b@gmail.com"), guest("i", "no at sign")],
        [sent("t"), sent("b", { status: "bounced" }), sent("i")]
    );
    assert.deepEqual(out.map((i) => i.kind), ["bounced", "invalid", "typo", "no_record"]);
});

test("bounce tracking is only 'working' once the provider has reported something back", () => {
    assert.equal(bounceTrackingWorking([sent("a"), sent("b")]), false);
    assert.equal(bounceTrackingWorking([sent("a"), sent("b", { status: "delivered" })]), true);
    assert.equal(bounceTrackingWorking([]), false);
});
