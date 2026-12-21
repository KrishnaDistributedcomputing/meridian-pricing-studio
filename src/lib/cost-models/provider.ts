/** A blank amount is unknown. A carrier can quote both links together, two
 * equal amounts separately, or confirm that the charge is already included. */
export const feeBases = {
  circuit: "Total for both links",
  link: "Same price per link × 2",
  included: "Included or waived",
  pending: "Waiting for a quote",
};
export type FeeBasis = keyof typeof feeBases;
export type FeeField = "recurring" | "install";
export type CarrierFees = Record<FeeField, string> & { basis?: Partial<Record<FeeField, FeeBasis>> };

export function circuitFee(row: CarrierFees, field: FeeField) {
  const basis = row.basis?.[field] ?? "circuit";
  if (basis === "included") return 0;
  if (basis === "pending" || !/^\d{1,9}(\.\d{1,2})?$/.test(row[field])) return;
  const cents = Math.round(Number(row[field]) * 100);
  return cents * (basis === "link" ? 2 : 1) / 100;
}

export function providerBudget(monthly: number, charges: CarrierFees[]) {
  if (!Number.isFinite(monthly) || monthly <= 0 || charges.length < 1 || charges.length > 2) return;
  let recurring = 0, setup = 0;
  for (const charge of charges) {
    const monthlyFee = circuitFee(charge, "recurring");
    const installFee = circuitFee(charge, "install");
    if (monthlyFee === undefined || installFee === undefined) return;
    recurring += Math.round(monthlyFee * 100);
    setup += Math.round(installFee * 100);
  }
  const combined = monthly + recurring / 100;
  return { recurring: recurring / 100, setup: setup / 100, combined, firstYear: combined * 12 + setup / 100 };
}
