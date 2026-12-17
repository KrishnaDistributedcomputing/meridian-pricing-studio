import "server-only";

import { sql, withTransaction, type SqlQuery } from "@/lib/db";
import type { EstimateDb, QueryFn } from "./store";

export function appDb(): EstimateDb {
  const query: QueryFn = (text, params) => sql(text, params ?? []);
  return {
    query,
    transaction: (fn) => withTransaction((inner) => fn(inner as SqlQuery)),
  };
}
