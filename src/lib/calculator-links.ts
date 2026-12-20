// A link opens a reference model only. Do not copy search parameters, private
// customer or sheet IDs, uploaded prices, session state or the current hash.
export const CALCULATOR = "/calculator";
export function calculatorPath(section?: string) {
  return section && /^[a-z0-9-]{1,60}$/.test(section) ? CALCULATOR + "/" + section : CALCULATOR;
}

export function isCalculator(path: string) {
  return path === "/studio/calculator" || path === CALCULATOR || path.startsWith(CALCULATOR + "/");
}

export function oldCalculatorLogin(path: string, search: URLSearchParams) {
  return path === "/login" && search.size === 1 && search.get("next") === "/studio/calculator";
}
