import { describe, expect, it } from "vitest";
import { canonicalSku, getVmSpec } from "./specs";

describe("VM size names in any casing", () => {
  it("maps known sizes to Azure's casing", () => {
    expect(canonicalSku("standard_d4s_v5")).toBe("Standard_D4s_v5");
    expect(canonicalSku("STANDARD_E4-2S_V5")).toBe("Standard_E4-2s_v5");
    expect(canonicalSku(" Standard_D4s_v5 ")).toBe("Standard_D4s_v5");
  });

  it("fixes only the tier prefix of an unknown name", () => {
    expect(canonicalSku("standard_Z9s_v9")).toBe("Standard_Z9s_v9");
    expect(canonicalSku("basic_A1")).toBe("Basic_A1");
  });

  it("gives a lowercase name the same spec as the real one", () => {
    const lower = getVmSpec("standard_d4s_v5");
    expect(lower.sku).toBe("Standard_D4s_v5");
    expect(lower).toMatchObject({ vcpus: 4, memoryGiB: 16 });
  });
});
