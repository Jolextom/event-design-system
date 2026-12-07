import { test } from "node:test";
import assert from "node:assert/strict";
import { claimCode, codeProblem, codeState, formatCode, generateCodes, normalizeCode, releaseCode, type TicketCodeRow } from "./ticketCodes.ts";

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
