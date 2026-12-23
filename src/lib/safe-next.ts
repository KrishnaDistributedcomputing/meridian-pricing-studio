// Workspace actions such as switching organizations open the estimate list.
// An ordinary sign-in without a destination opens the public homepage.
export const WORKSPACE_HOME = "/estimates";

export function safeNext(value: string | null | undefined, fallback = "/"): string {
  if (!value) return fallback;
  if (!value.startsWith("/") || value.startsWith("//") || value.includes("\\") || value.includes("://")) return fallback;
  return value;
}
