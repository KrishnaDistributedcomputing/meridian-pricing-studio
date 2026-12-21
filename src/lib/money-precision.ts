// Undo binary summation noise only within a few floating-point steps of an
// exact thousandth of a dollar, including half cents. Retain fractional
// commitment rates and every other sub-cent amount at its original precision.
export function stableTotal(amount: number) {
  if (Math.abs(amount) > Number.MAX_SAFE_INTEGER / 1000) return amount;
  const boundary = Math.round(amount * 1000) / 1000;
  return Math.abs(boundary - amount) <= Math.abs(amount) * Number.EPSILON * 4 ? boundary : amount;
}
