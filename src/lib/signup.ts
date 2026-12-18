function clean(part: string): string {
  return part
    .toLowerCase()
    .replace(/[^a-z0-9._-]+/g, "")
    .replace(/[._-]{2,}/g, ".")
    .replace(/^[^a-z]+/, "")
    .replace(/[^a-z0-9]+$/, "");
}

/**
 * "Jane.Doe+x@contoso.com" → "jane.doe": a starting suggestion the person can change.
 * A local part too short for a username ("sam") takes the company name: "sam.contoso".
 */
export function usernameFromEmail(email: string): string {
  const [localRaw = "", domain = ""] = email.trim().split("@");
  const local = clean(localRaw.split("+")[0]);
  if (!local) return "";
  if (local.length >= 4) return local.slice(0, 32);
  const company = clean(domain.split(".")[0] ?? "").replace(/^[^a-z0-9]+/, "");
  return company ? `${local}.${company}`.slice(0, 32).replace(/[^a-z0-9]+$/, "") : local;
}
