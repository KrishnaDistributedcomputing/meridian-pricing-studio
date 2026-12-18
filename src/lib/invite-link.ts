/** Pulls the token out of a pasted invite link, or accepts a bare token. */
export function inviteTokenFrom(value: string): string | null {
  const text = value.trim();
  const match = text.match(/\/join\/([A-Za-z0-9_-]{20,80})(?:[?#/].*)?$/) ?? text.match(/^([A-Za-z0-9_-]{20,80})$/);
  return match ? match[1] : null;
}
