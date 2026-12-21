import packageJson from "../../package.json";

export const SOFTWARE_VERSION = packageJson.version;
export const DATE_PUBLISHED = "2025-05-01";
export const DATE_MODIFIED = "2026-12-21";

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

function parts(iso: string) {
  const [year, month, day] = iso.split("-").map(Number);
  return { year, month: MONTHS[month - 1], day };
}

export const createdPhrase = `Created ${parts(DATE_PUBLISHED).month} ${parts(DATE_PUBLISHED).year}`;
export const updatedPhrase = `Last updated ${parts(DATE_MODIFIED).month} ${parts(DATE_MODIFIED).day}, ${parts(DATE_MODIFIED).year}`;

export function releaseLine(): string {
  return `v${SOFTWARE_VERSION} · ${createdPhrase} · ${updatedPhrase}`;
}
