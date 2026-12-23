import { describe, expect, it } from "vitest";
import { safeNext, WORKSPACE_HOME } from "./safe-next";

describe("workspace entry", () => {
  it("opens the homepage by default and for unsafe destinations", () => {
    for (const path of [undefined, null, "", "https://example.org", "//example.org", "/\\other", "relative"]) {
      expect(safeNext(path)).toBe("/");
    }
  });

  it("keeps the workspace shortcut separate from the default sign-in destination", () => {
    expect(WORKSPACE_HOME).toBe("/estimates");
    expect(safeNext(WORKSPACE_HOME)).toBe("/estimates");
  });

  it("keeps explicit customer, estimate and architecture links", () => {
    for (const path of ["/", "/#cost-models", "/?model=expressroute#cost-models", "/assistant?example=avd", "/overview?customer=abc", "/estimates/abc?upload=1", "/architectures/expressroute#operations", "/calculator"]) {
      expect(safeNext(path)).toBe(path);
    }
    expect(safeNext(undefined, "/welcome")).toBe("/welcome");
  });
});
