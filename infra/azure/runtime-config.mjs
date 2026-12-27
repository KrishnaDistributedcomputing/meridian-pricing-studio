// The packaged Azure site uses a single dedicated PostgreSQL Flexible Server.
// Validate the raw URL before any parser can reinterpret query options, user
// info, dot segments, encoded hosts, or a second sslmode parameter.
export function flexibleServer(host) {
  return typeof host === "string" &&
    /^[a-z0-9][a-z0-9-]{1,61}[a-z0-9]\.postgres\.database\.azure\.com$/.test(host);
}

export function runtimeConnection(env) {
  if (env.PRICING_DATABASE_URL || env.DATABASE_URL_UNPOOLED || env.MERIDIAN_DB_ADMIN_PASSWORD ||
      env.MERIDIAN_DB_RUNTIME_PASSWORD || env.NODE_TLS_REJECT_UNAUTHORIZED === "0" ||
      Object.keys(env).some(key => /^PG[A-Z_]/.test(key) && env[key])) {
    throw new Error("Conflicting database or TLS settings.");
  }
  const match = /^postgres(?:ql)?:\/\/meridian_runtime:((?:[a-zA-Z0-9._~!()*'-]|%[a-fA-F0-9]{2})+)@([a-z0-9.-]+):5432\/meridian\?sslmode=verify-full$/.exec(env.DATABASE_URL ?? "");
  if (!match || !flexibleServer(match[2]) || /[\0\r\n]/.test(decodeURIComponent(match[1]))) {
    throw new Error("Invalid Azure runtime connection.");
  }
  return env.DATABASE_URL;
}
