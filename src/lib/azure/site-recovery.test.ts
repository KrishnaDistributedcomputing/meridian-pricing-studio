import { describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));

describe("Site Recovery settings on a VM draft", async () => {
  const { siteRecoveryOf, SITE_RECOVERY_CHANGE_GB } = await import("./resolve");

  it("is off without a target, or when the target is the source region", () => {
    expect(siteRecoveryOf({}, "eastus")).toBeNull();
    expect(siteRecoveryOf({ siteRecovery: null }, "eastus")).toBeNull();
    expect(siteRecoveryOf({ siteRecovery: { targetRegion: "eastus" } }, "eastus")).toBeNull();
  });

  it("defaults the changed data and keeps what the sheet set", () => {
    expect(siteRecoveryOf({ siteRecovery: { targetRegion: "WestUS2" } }, "eastus")).toEqual({ targetRegion: "westus2", changeGb: SITE_RECOVERY_CHANGE_GB });
    expect(siteRecoveryOf({ siteRecovery: { targetRegion: "westus2", changeGb: 120 } }, "eastus")).toEqual({ targetRegion: "westus2", changeGb: 120 });
    expect(siteRecoveryOf({ siteRecovery: { targetRegion: "westus2", changeGb: -5 } }, "eastus")?.changeGb).toBe(0);
  });
});
