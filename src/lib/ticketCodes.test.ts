import { test } from "node:test";
import assert from "node:assert/strict";
import { claimCode, codeProblem, codeState, formatCode, generateCodes, normalizeCode, releaseCode, type TicketCodeRow, priceWithCode, discountPercentOf, isDiscountCode, reservationDecision, RESERVATION_MS, isMissingDiscountColumn } from "./ticketCodes.ts";

const row = (extra: Partial<TicketCodeRow> = {}): TicketCodeRow => ({ id: "c1", event_id: "e1", pass_id: "p1", code: "K7P29QXM", max_uses: 1, used_count: 0, ...extra });

test("codes are typed any which way and compared in one form", () => {
    assert.equal(normalizeCode(" k7p2-9qxm "), "K7P29QXM");
    assert.equal(formatCode("K7P29QXM"), "K7P2-9QXM");
    assert.equal(normalizeCode(null), "");
});

test("generated codes are unique, 8 characters, and avoid look-alike characters", () => {
    const codes = generateCodes(200);
    assert.equal(new Set(codes).size, 200);
    for (const c of codes) assert.match(c, /^[ABCDEFGHJKMNPQRSTUVWXYZ23456789]{8}$/);
    const taken = new Set(codes);
    assert.ok(generateCodes(20, taken).every((c) => !taken.has(c)));
});

test("a code is good once, only for its own ticket, and not after it expires", () => {
    const now = new Date("2026-12-10T00:00:00Z");
    assert.equal(codeProblem(row(), "p1", now), null);
    assert.match(codeProblem(null) ?? "", /isn't valid/);
    assert.match(codeProblem(row({ used_count: 1 }), "p1", now) ?? "", /already been used/);
    assert.match(codeProblem(row(), "other", now) ?? "", /different ticket/);
    assert.match(codeProblem(row({ expires_at: "2026-12-01T00:00:00Z" }), "p1", now) ?? "", /expired/);
    assert.equal(codeState(row({ max_uses: 3, used_count: 2 }), now), "available");
});

/** A tiny stand-in for the database: update().eq().eq().select() changes only rows that match every filter. */
function fakeDb(rows: TicketCodeRow[]) {
    return {
        from: () => {
            const filters: [string, unknown][] = []; let patch: Record<string, unknown> | null = null; let wantRows = false;
            const matches = () => rows.filter((r) => filters.every(([k, v]) => (r as any)[k] === v));
            const q: any = {
                select: (cols?: string) => { wantRows = true; void cols; return q; },
                update: (p: Record<string, unknown>) => { patch = p; return q; },
                eq: (k: string, v: unknown) => (filters.push([k, v]), q),
                maybeSingle: async () => ({ data: matches()[0] ?? null, error: null }),
                then: (res: any, rej: any) => {
                    const hit = matches();
                    if (patch) hit.forEach((r) => Object.assign(r, patch));
                    return Promise.resolve({ data: wantRows ? hit.map((r) => ({ id: r.id })) : null, error: null }).then(res, rej);
                },
            };
            return q;
        },
    } as any;
}

test("two people using the same single-use code at the same moment: only one gets it", async () => {
    const rows = [row()];
    const db = fakeDb(rows);
    const both = await Promise.all([claimCode(db, { ...rows[0] }, "a@x.com"), claimCode(db, { ...rows[0] }, "b@x.com")]);
    assert.deepEqual(both.sort(), [false, true]);
    assert.equal(rows[0].used_count, 1);
    assert.ok(rows[0].used_by_email === "a@x.com" || rows[0].used_by_email === "b@x.com");
});

test("a code given back (the registration failed) can be used again", async () => {
    const rows = [row()];
    const db = fakeDb(rows);
    assert.equal(await claimCode(db, { ...rows[0] }, "a@x.com"), true);
    await releaseCode(db, "c1");
    assert.equal(rows[0].used_count, 0);
    assert.equal(rows[0].used_by_email, null);
    assert.equal(await claimCode(db, { ...rows[0] }, "c@x.com"), true);
});

test("price rule: no code, free code, 50% code", () => {
    const base = { unitPrice: 15000, guestCount: 1, isGroup: false, passIsFree: false };
    assert.deepEqual(priceWithCode(base), { subtotal: 15000, isPaid: true, percent: null });
    assert.deepEqual(priceWithCode({ ...base, code: { discount_percent: null } }), { subtotal: 0, isPaid: false, percent: null });
    assert.deepEqual(priceWithCode({ ...base, code: {} }), { subtotal: 0, isPaid: false, percent: null }); // old rows: no column = free
    assert.deepEqual(priceWithCode({ ...base, code: { discount_percent: 50 } }), { subtotal: 7500, isPaid: true, percent: 50 });
});

test("price rule: group tickets are one flat price; individual tickets are per person", () => {
    assert.equal(priceWithCode({ unitPrice: 45000, guestCount: 3, isGroup: true, passIsFree: false, code: { discount_percent: 50 } }).subtotal, 22500);
    assert.equal(priceWithCode({ unitPrice: 45000, guestCount: 3, isGroup: true, passIsFree: false }).subtotal, 45000);
    assert.equal(priceWithCode({ unitPrice: 15000, guestCount: 2, isGroup: false, passIsFree: false }).subtotal, 30000);
});

test("price rule: odd percentages round to the kobo, and a bad value can never give a ticket away", () => {
    assert.equal(priceWithCode({ unitPrice: 15000, guestCount: 1, isGroup: false, passIsFree: false, code: { discount_percent: 33 } }).subtotal, 10050);
    assert.equal(priceWithCode({ unitPrice: 1001, guestCount: 1, isGroup: false, passIsFree: false, code: { discount_percent: 33 } }).subtotal, 670.67);
    // 0, negative or garbage = no discount (full price), NOT free
    for (const bad of [0, -5, Number.NaN]) {
        assert.equal(priceWithCode({ unitPrice: 15000, guestCount: 1, isGroup: false, passIsFree: false, code: { discount_percent: bad } }).subtotal, 15000, String(bad));
    }
    // 100% is free
    assert.equal(priceWithCode({ unitPrice: 15000, guestCount: 1, isGroup: false, passIsFree: false, code: { discount_percent: 100 } }).isPaid, false);
});

test("a free ticket stays free whatever the code", () => {
    assert.equal(priceWithCode({ unitPrice: 0, guestCount: 1, isGroup: false, passIsFree: true, code: { discount_percent: 50 } }).isPaid, false);
    assert.equal(priceWithCode({ unitPrice: 15000, guestCount: 1, isGroup: false, passIsFree: true }).subtotal, 0);
});

test("discountPercentOf / isDiscountCode", () => {
    assert.equal(discountPercentOf({ discount_percent: 50 }), 50);
    assert.equal(discountPercentOf({ discount_percent: null }), null);
    assert.equal(discountPercentOf(null), null);
    assert.equal(isDiscountCode({ discount_percent: 50 }), true);
    assert.equal(isDiscountCode({ discount_percent: null }), false);
    assert.equal(isDiscountCode({}), false);
});

test("an unfinished discount checkout releases its code: mine right away, anyone else after the hold", () => {
    const now = new Date("2026-12-19T20:00:00Z");
    const ago = (min: number) => new Date(now.getTime() - min * 60_000).toISOString();
    const row = (min: number) => ({ used_by_email: "ada@x.com", used_at: ago(min) });
    // they paid: it's really used
    assert.equal(reservationDecision(row(1), { finishedOrder: true, email: "ada@x.com", now }), "finished");
    // same person trying again: open at once (any case)
    assert.equal(reservationDecision(row(1), { finishedOrder: false, email: "ADA@x.com", now }), "open");
    // somebody else right after: busy; after the hold: open
    assert.equal(reservationDecision(row(2), { finishedOrder: false, email: "bola@x.com", now }), "busy");
    assert.equal(reservationDecision(row(2), { finishedOrder: false, now }), "busy");
    assert.equal(reservationDecision(row(16), { finishedOrder: false, email: "bola@x.com", now }), "open");
    assert.equal(RESERVATION_MS, 15 * 60_000);
    // no timestamp recorded: don't lock it forever
    assert.equal(reservationDecision({ used_by_email: null, used_at: null }, { finishedOrder: false, now }), "open");
});

test("a missing discount column is recognised", () => {
    assert.equal(isMissingDiscountColumn({ code: "42703", message: 'column "discount_percent" does not exist' }), true);
    assert.equal(isMissingDiscountColumn({ code: "PGRST204", message: "Could not find the 'discount_percent' column" }), true);
    assert.equal(isMissingDiscountColumn({ code: "23505", message: "duplicate key" }), false);
    assert.equal(isMissingDiscountColumn(null), false);
});
