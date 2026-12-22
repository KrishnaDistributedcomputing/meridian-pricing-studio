export const WORKSPACE_HOME = "/estimates";

export function safeNext(value: string | null | undefined, fallback = WORKSPACE_HOME): string {
  if (!value) return fallback;
  if (!value.startsWith("/") || value.startsWith("//") || value.includes("\\") || value.includes("://")) return fallback;
  return value;
}
