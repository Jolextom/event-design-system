import { test } from "node:test";
import assert from "node:assert/strict";
import { firstBuyablePassId, passBuyable } from "./sales.ts";

const now = new Date("2026-12-14T09:00:00Z");
const promo = { id: "group", quantity_available: 33, quantity_sold: 5, sales_end_at: "2026-12-13T23:00:00Z" };
const single = { id: "single", quantity_available: 200, quantity_sold: 12, sales_end_at: null };

test("a ticket whose sale window has ended, or that sold out, can't be bought", () => {
    assert.equal(passBuyable(promo, now), false);
    assert.equal(passBuyable(promo, new Date("2026-12-13T12:00:00Z")), true);
    assert.equal(passBuyable({ ...single, quantity_sold: 200 }, now), false);
    assert.equal(passBuyable(single, now), true);
});

test("the page opens on the ticket that is still available when the first one has ended", () => {
    assert.equal(firstBuyablePassId([promo, single], now), "single");
    assert.equal(firstBuyablePassId([promo, single], new Date("2026-12-13T12:00:00Z")), "group", "while the promo runs it stays first");
    assert.equal(firstBuyablePassId([promo], now), "group", "nothing buyable: still the first, so the page shows its status");
    assert.equal(firstBuyablePassId([], now), null);
});

import { groupPromoOpen } from "./sales.ts";

test("the '50% off' preview line follows the promo ticket, not the full-price group ticket that comes after it", () => {
    const promoT = { type: "group", quantity_available: 33, quantity_sold: 20, sales_end_at: "2026-12-16T22:59:00Z" };
    const regular = { type: "group", quantity_available: 40, quantity_sold: 0, sales_start_at: "2026-12-16T23:00:00Z" };
    assert.equal(groupPromoOpen([promoT, regular], new Date("2026-12-14T09:00:00Z")), true, "promo running");
    assert.equal(groupPromoOpen([promoT, regular], new Date("2026-12-17T09:00:00Z")), false, "only the full-price group ticket is on sale");
    assert.equal(groupPromoOpen([{ ...promoT, quantity_sold: 33 }, { ...regular, sales_start_at: null }], new Date("2026-12-15T09:00:00Z")), false, "promo sold out");
    assert.equal(groupPromoOpen([{ type: "group", quantity_available: 33, quantity_sold: 5 }], new Date("2026-12-15T09:00:00Z")), true, "a lone group ticket is the promo");
    assert.equal(groupPromoOpen([{ type: "individual", quantity_available: 200, quantity_sold: 0 }]), false);
});
