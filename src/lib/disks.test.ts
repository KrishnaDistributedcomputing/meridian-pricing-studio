import { describe, expect, it } from "vitest";
import { DISK_PRODUCT, DISK_SERIES_LABEL, diskGib, diskSizes, type DiskSeries } from "./disks";

const TIERED: DiskSeries[] = ["premium", "standard-ssd", "standard-hdd"];

describe("managed disk sizes", () => {
  it("uses Azure's tier prefixes", () => {
    expect(diskSizes("premium").every((size) => size.sku.startsWith("P"))).toBe(true);
    expect(diskSizes("standard-ssd").every((size) => size.sku.startsWith("E"))).toBe(true);
    expect(diskSizes("standard-hdd").every((size) => size.sku.startsWith("S"))).toBe(true);
  });

  it("lists sizes in ascending order up to 32 TiB", () => {
    for (const series of TIERED) {
      const gib = diskSizes(series).map((size) => size.gib);
      expect(gib).toEqual([...gib].sort((a, b) => a - b));
      expect(new Set(gib).size).toBe(gib.length);
      expect(gib.at(-1)).toBe(32767);
    }
  });

  it("starts HDD at S4 (32 GiB) and SSD tiers at 4 GiB", () => {
    expect(diskSizes("standard-hdd")[0]).toEqual({ sku: "S4", gib: 32 });
    expect(diskSizes("premium")[0]).toEqual({ sku: "P1", gib: 4 });
    expect(diskSizes("standard-ssd")[0]).toEqual({ sku: "E1", gib: 4 });
  });

  it("has no fixed sizes for Premium SSD v2 or Ultra", () => {
    expect(diskSizes("premium-v2")).toEqual([]);
    expect(diskSizes("ultra")).toEqual([]);
  });

  it("looks up capacity by SKU", () => {
    expect(diskGib("premium", "P30")).toBe(1024);
    expect(diskGib("standard-ssd", "E10")).toBe(128);
    expect(diskGib("standard-hdd", "S80")).toBe(32767);
    expect(diskGib("premium", "E10")).toBeNull();
    expect(diskGib("ultra", "P30")).toBeNull();
  });

  it("labels every series and names the Retail API product for tiered ones", () => {
    for (const series of [...TIERED, "premium-v2", "ultra"] as DiskSeries[]) expect(DISK_SERIES_LABEL[series]).toBeTruthy();
    expect(DISK_PRODUCT.premium).toBe("Premium SSD Managed Disks");
    expect(Object.keys(DISK_PRODUCT).sort()).toEqual([...TIERED].sort());
  });
});
