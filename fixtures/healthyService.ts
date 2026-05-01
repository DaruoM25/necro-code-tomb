/** Healthy tombstone: small pure functions, low branching, covered by a mirror test. */

export interface InvoiceLine {
  readonly unitPriceCents: number;
  readonly quantity: number;
}

export function lineTotalCents(line: InvoiceLine): number {
  return line.unitPriceCents * line.quantity;
}

export function invoiceTotalCents(lines: readonly InvoiceLine[]): number {
  return lines.reduce((sum, line) => sum + lineTotalCents(line), 0);
}

export function applyDiscount(totalCents: number, percent: number): number {
  if (percent <= 0) return totalCents;
  const bounded = percent > 100 ? 100 : percent;
  return Math.round(totalCents * (1 - bounded / 100));
}
