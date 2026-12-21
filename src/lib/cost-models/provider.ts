/** Carrier prices are separate from Microsoft's meters. A missing fee is
 * unknown. Only explicit zeroes indicate a waived or bundled fee. */
export type CarrierFees = { recurring: string; install: string };
export function providerBudget(monthly: number, charges: CarrierFees[]) {
  if (!Number.isFinite(monthly) || monthly <= 0 || charges.length < 1 || charges.length > 2) return;
  let recurring = 0, setup = 0;
  for (const charge of charges) {
    for (const fee of [charge.recurring, charge.install]) {
      if (!/^\d{1,9}(\.\d{1,2})?$/.test(fee)) return;
    }
    recurring += Math.round(Number(charge.recurring) * 100);
    setup += Math.round(Number(charge.install) * 100);
  }
  const combined = monthly + recurring / 100;
  return { recurring: recurring / 100, setup: setup / 100, combined, firstYear: combined * 12 + setup / 100 };
}
