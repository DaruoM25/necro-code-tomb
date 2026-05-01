import { describe, expect, it } from "vitest";
import { applyDiscount, invoiceTotalCents, lineTotalCents } from "./healthyService.js";

describe("healthyService", () => {
  it("totals a line and an invoice", () => {
    expect(lineTotalCents({ unitPriceCents: 250, quantity: 4 })).toBe(1000);
    expect(
      invoiceTotalCents([
        { unitPriceCents: 100, quantity: 2 },
        { unitPriceCents: 50, quantity: 1 },
      ]),
    ).toBe(250);
  });

  it("keeps the discounted total within [0, total]", () => {
    expect(applyDiscount(1000, 0)).toBe(1000);
    expect(applyDiscount(1000, 25)).toBe(750);
    expect(applyDiscount(1000, 250)).toBe(0);
  });
});
