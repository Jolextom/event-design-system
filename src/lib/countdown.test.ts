import { test } from "node:test";
import assert from "node:assert/strict";
import { formatCountdown, showCountdown } from "./countdown.ts";

const S = 1000, M = 60 * S, H = 60 * M, D = 24 * H;

test("the countdown reads naturally at each scale", () => {
    assert.equal(formatCountdown(2 * D + 4 * H + 30 * M), "2d 4h");
    assert.equal(formatCountdown(5 * H + 20 * M + 12 * S), "5h 20m 12s");
    assert.equal(formatCountdown(5 * H + 3 * M + 7 * S), "5h 03m 07s");
    assert.equal(formatCountdown(20 * M + 12 * S), "20m 12s");
    assert.equal(formatCountdown(42 * S), "42s");
    assert.equal(formatCountdown(500), "1s", "a part-second left still reads as 1s, never 0s");
});
test("no countdown once time is up or for nonsense", () => {
    assert.equal(formatCountdown(0), null);
    assert.equal(formatCountdown(-5), null);
    assert.equal(formatCountdown(NaN), null);
});
test("a ticket shows the countdown only in its last 3 days", () => {
    const now = Date.parse("2026-12-13T09:00:00Z");
    assert.equal(showCountdown("2026-12-13T23:00:00Z", now), true);
    assert.equal(showCountdown("2026-12-15T09:00:00Z", now), true);
    assert.equal(showCountdown("2026-12-17T09:00:00Z", now), false, "too far away: the plain date is shown");
    assert.equal(showCountdown("2026-12-13T08:00:00Z", now), false, "already ended");
    assert.equal(showCountdown(null, now), false);
});
