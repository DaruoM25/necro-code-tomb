/** Aging module: one moderately branchy function, no mirror test. */

export interface Customer {
  readonly tier: "basic" | "silver" | "gold";
  readonly yearsActive: number;
  readonly blocked: boolean;
}

export interface Order {
  readonly totalCents: number;
  readonly items: number;
  readonly coupon: string | null;
}

export function computeDiscountPercent(customer: Customer, order: Order): number {
  if (customer.blocked) return 0;
  let percent = 0;
  if (customer.tier === "gold") {
    percent = 15;
  } else if (customer.tier === "silver") {
    percent = 8;
  }
  if (customer.yearsActive > 5 && order.totalCents > 10_000) {
    percent += 5;
  }
  if (order.items >= 10 || order.totalCents > 50_000) {
    percent += 3;
  }
  if (order.coupon !== null && order.coupon.startsWith("VIP")) {
    percent += 10;
  }
  return percent > 40 ? 40 : percent;
}
