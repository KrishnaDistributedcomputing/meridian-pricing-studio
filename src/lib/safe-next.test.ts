import { describe, expect, it } from "vitest";
import { safeNext } from "./safe-next";

describe("workspace entry", () => {
  it("opens estimates by default and for unsafe destinations", () => {
    for (const path of [undefined, null, "", "https://example.org", "//example.org", "/\\other", "relative"]) {
      expect(safeNext(path)).toBe("/estimates");
    }
  });

  it("keeps explicit customer, estimate and architecture links", () => {
    for (const path of ["/overview?customer=abc", "/estimates/abc?upload=1", "/architectures/expressroute#operations", "/calculator"]) {
      expect(safeNext(path)).toBe(path);
    }
    expect(safeNext(undefined, "/welcome")).toBe("/welcome");
  });
});
