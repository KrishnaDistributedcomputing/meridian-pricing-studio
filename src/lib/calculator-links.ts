// A link opens a reference model only. Do not copy search parameters, private
// customer or sheet IDs, uploaded prices, session state or the current hash.
export const CALCULATOR = "/calculator";
export function calculatorPath(section?: string) {
  return section && /^[a-z0-9-]{1,60}$/.test(section) ? CALCULATOR + "/" + section : CALCULATOR;
}

export function isCalculator(path: string) {
  return path === "/studio/calculator" || calculatorSection(path) !== null;
}

export function calculatorSection(pathname: string) {
  if (pathname === CALCULATOR) return "";
  return pathname.startsWith(CALCULATOR + "/") ? pathname.slice(CALCULATOR.length + 1) : null;
}

// Only the vanity routes mirror the active reference. Studio has its own
// customer and draft context and must keep its original location.
export function calculatorViewPath(pathname: string, mode: string, designId: string) {
  if (calculatorSection(pathname) === null) return null;
  return calculatorPath(mode === "Architectures" ? designId : mode === "Guided demo" ? "demo" : undefined);
}

export function oldCalculatorLogin(path: string, search: URLSearchParams) {
  return path === "/login" && search.size === 1 && search.get("next") === "/studio/calculator";
}
