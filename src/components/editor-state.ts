import type { BomLine, EstimateDocument } from "@/lib/pricing/types";
import type { QuoteResult } from "@/lib/azure/resolve";
import { describeCurrentLine } from "@/lib/describe";

/** The timer and every output action share a single writer and the same revision chain. */
export class SheetSaves {
  private timer?: ReturnType<typeof setTimeout>;
  private draft?: EstimateDocument;
  private valid = true;
  private pending?: Promise<boolean>;

  constructor(
    private write: (document: EstimateDocument) => Promise<void>,
    private report: (status: "Unsaved changes" | "Saving…" | "Saved" | "Not saved" | "Check inputs", error?: string) => void,
  ) {}

  // Navigation can run in the same turn as flush(), before React renders "Saved".
  get hasChanges() {
    return !!this.draft;
  }

  discard() {
    clearTimeout(this.timer);
    this.draft = undefined;
  }

  stage(document: EstimateDocument, valid = true) {
    this.draft = document;
    this.valid = valid;
    clearTimeout(this.timer);
    this.report(valid ? "Unsaved changes" : "Check inputs");
    if (valid) this.timer = setTimeout(() => void this.flush(), 700);
  }

  flush(): Promise<boolean> {
    clearTimeout(this.timer);
    if (!this.valid) return Promise.resolve(false);
    if (this.pending) return this.pending;
    if (!this.draft) return Promise.resolve(true);
    this.pending = this.drain().finally(() => { this.pending = undefined; });
    return this.pending;
  }

  private async drain() {
    while (this.draft && this.valid) {
      clearTimeout(this.timer);
      const next = this.draft;
      this.report("Saving…");
      try {
        await this.write(next);
      } catch (error) {
        if (this.draft !== next) continue;
        this.report("Not saved", error instanceof Error ? error.message : "Could not save the sheet.");
        return false;
      }
      if (this.draft === next) this.draft = undefined;
    }
    if (!this.valid) return false;
    this.report("Saved");
    return true;
  }
}

/** One instance per mounted sheet. Each new line request supersedes only that line. */
export class SheetQuotes {
  private requests = new Map<string, symbol>();
  pending = 0;

  async resolve(
    original: EstimateDocument,
    target: BomLine | undefined,
    request: Promise<QuoteResult>,
    read: () => EstimateDocument | null,
    update: (document: EstimateDocument) => void,
    warn: (message: string) => void,
  ) {
    const token = Symbol();
    if (target) this.requests.set(target.id, token);
    this.pending++;
    const current = () => {
      const doc = read();
      if (!doc || doc.currency !== original.currency) return null;
      if (target && this.requests.get(target.id) !== token) return null;
      return doc;
    };
    try {
      const quote = await request;
      const doc = current();
      if (!doc) return;
      if (!quote.lines.length || quote.lines.some(line => line.pricedCurrency !== doc.currency)) {
        throw new Error(quote.warnings?.[0] || "No matching price in this currency. Try again.");
      }
      if (target) {
        const line = doc.items.find(item => item.id === target.id);
        const fresh = quote.lines[0];
        // A replacement has different pricing inputs. A rename, quantity edit or reorder doesn't.
        if (!line || line.draft !== target.draft || line.prices !== target.prices ||
            line.sku !== fresh.sku || line.kind !== fresh.kind || line.region !== fresh.region) return;
        const replacement = describeCurrentLine({
          ...line, draft: fresh.draft, components: fresh.components, prices: fresh.prices,
          pricedAt: fresh.pricedAt, pricedCurrency: fresh.pricedCurrency, priceSource: fresh.priceSource,
          spec: fresh.spec,
        });
        update({ ...doc, items: doc.items.map(item => item === line ? replacement : item) });
      } else {
        const ids = new Set(doc.items.map(item => item.id));
        const additions = quote.lines.filter(line => {
          if (ids.has(line.id)) return false;
          ids.add(line.id);
          return true;
        });
        if (!additions.length) return;
        update({
          ...doc, items: [...doc.items, ...additions.map(describeCurrentLine)],
          ...(quote.fxSource === "unavailable" && doc.fxSource === "live"
            ? {} : { unitsPerUsd: quote.unitsPerUsd || doc.unitsPerUsd, fxSource: quote.fxSource || doc.fxSource }),
        });
      }
      if (quote.warnings?.[0]) warn(quote.warnings[0]);
    } catch (error) {
      if (current()) warn(error instanceof Error ? error.message : "Pricing failed.");
    } finally {
      if (target && this.requests.get(target.id) === token) this.requests.delete(target.id);
      this.pending--;
    }
  }
}
