import "server-only";
import pg from "pg";

// Only known connection failures may reach logs. Driver messages can include the host,
// database user or query data, and pg-pool's own acquisition timeout carries no code.
const connectionCodes = new Set([
  "ECONNREFUSED", "ECONNRESET", "ETIMEDOUT", "EHOSTUNREACH", "ENETUNREACH", "EPIPE", "EAI_AGAIN",
  "08000", "08001", "08003", "08006", "53300", "57P01", "57P02", "57P03",
]);
export function connectionFailure(error: unknown): string | null {
  const code = (error as { code?: unknown } | null)?.code;
  if (typeof code === "string" && connectionCodes.has(code)) return code;
  if (error instanceof Error && (error.message === "timeout exceeded when trying to connect" ||
      error.message === "Connection terminated due to connection timeout")) return "POOL_TIMEOUT";
  if (error instanceof Error && error.message === "Connection terminated unexpectedly") return "DISCONNECTED";
  return null;
}

export function createPool(options: pg.PoolConfig): pg.Pool {
  const created = new pg.Pool({ connectionTimeoutMillis: 10_000, ...options });
  // pg evicts a disconnected idle client. Consume the error event so it does
  // not crash the worker. Never replay writes that may already have committed.
  created.on("error", error => console.error("Idle database connection closed", connectionFailure(error) ?? "UNKNOWN"));
  return created;
}
