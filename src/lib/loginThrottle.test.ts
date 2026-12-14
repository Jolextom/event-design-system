import { test } from "node:test";
import assert from "node:assert/strict";
import { FRESH, LOCK_MS, afterAttempt, lockSecondsLeft } from "./loginThrottle.ts";

test("four wrong passwords are fine; the fifth locks sign-in for a minute", () => {
    let t = FRESH; const now = 1_000_000;
    for (let i = 0; i < 4; i++) { t = afterAttempt(t, false, now); assert.equal(lockSecondsLeft(t, now), 0); }
    t = afterAttempt(t, false, now);
    assert.equal(lockSecondsLeft(t, now), 60);
    assert.equal(lockSecondsLeft(t, now + 30_000), 30);
    assert.equal(lockSecondsLeft(t, now + LOCK_MS), 0, "free again after a minute");
});

test("a correct password clears the count, and the count starts over after a lock", () => {
    const now = 5_000_000;
    let t = afterAttempt(afterAttempt(FRESH, false, now), false, now);
    assert.equal(afterAttempt(t, true, now).fails, 0);
    for (let i = 0; i < 3; i++) t = afterAttempt(t, false, now);
    assert.ok(lockSecondsLeft(t, now) > 0);
    const later = now + LOCK_MS + 1;
    t = afterAttempt(t, false, later);
    assert.equal(lockSecondsLeft(t, later), 0);
    assert.equal(t.fails, 1, "after the lock ends the count starts over");
});
