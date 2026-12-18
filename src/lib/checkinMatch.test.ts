import { test } from "node:test";
import assert from "node:assert/strict";
import { findGuestByScan, scannedCode } from "./checkinMatch.ts";

const guests = [
    { id: "id-1", ref: "EF-MAIN-CHARACTER-FEST--A1B2C3D4" },
    { id: "id-2", ref: "EF-MAIN-CHARACTER-FEST--E5F6A7B8" },
    { id: "id-3", ref: null },
];

test("the ticket's own code finds exactly that guest (any letter case)", () => {
    assert.equal(findGuestByScan(guests, "EF-MAIN-CHARACTER-FEST--A1B2C3D4")?.id, "id-1");
    assert.equal(findGuestByScan(guests, "  ef-main-character-fest--e5f6a7b8 \n")?.id, "id-2");
});

test("a /join/ link finds the guest too", () => {
    assert.equal(findGuestByScan(guests, "https://site.com/main-character-fest-2026-z5fk/join/EF-MAIN-CHARACTER-FEST--E5F6A7B8?x=1")?.id, "id-2");
    assert.equal(scannedCode("https://x.com/t/join/ABC-123/extra"), "ABC-123");
});

test("short or ambiguous scans never pick someone", () => {
    assert.equal(findGuestByScan(guests, "EF"), null);
    assert.equal(findGuestByScan(guests, "EF-MAIN-CHARACTER-FEST-"), null); // matches both: ambiguous
    assert.equal(findGuestByScan(guests, ""), null);
    assert.equal(findGuestByScan(guests, "something unrelated entirely"), null);
});

test("a long unambiguous partial code is still accepted", () => {
    assert.equal(findGuestByScan(guests, "MAIN-CHARACTER-FEST--A1B2C3D4")?.id, "id-1");
    assert.equal(findGuestByScan(guests, "prefix-EF-MAIN-CHARACTER-FEST--A1B2C3D4-suffix")?.id, "id-1");
});

test("a guest id can be scanned and a missing ref is safe", () => {
    assert.equal(findGuestByScan(guests, "id-3")?.id, "id-3");
});
