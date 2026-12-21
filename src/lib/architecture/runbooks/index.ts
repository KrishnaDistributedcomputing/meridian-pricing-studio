import { byWorkload } from "../expansion";
import { aiBooks } from "./ai";
import { appBooks } from "./apps";
import { platformBooks } from "./platform";
import type { Runbook } from "./types";

// Resolve on the server. Each public page receives just its own instructions.
const books = new Map(Object.entries({ ...aiBooks, ...appBooks, ...platformBooks, ...byWorkload(item => item.book) }));
export function runbook(id: string): Runbook {
  const value = books.get(id);
  if (!value) throw new Error("No operating instructions for " + id);
  return value;
}
