import { describe, expect, it } from "vitest";
import { activeFields, calculatorLine, newDraft, SERVICES, validateDraft, type CalculatorLine } from "./calculator-builder";

function draft(id: string, region = "canadacentral") {
  return newDraft(SERVICES.find((service) => service.id === id)!, region);
}

function settings(line: CalculatorLine) {
  return Object.fromEntries(line.settings.map(({ label, value }) => [label, value]));
}

describe("calculator drafts", () => {
  it.each(SERVICES.filter(({ id }) => id !== "catalog"))("starts $name with a valid configuration", (service) => {
    const initial = newDraft(service, "canadacentral");
    expect(validateDraft(initial)).toBeNull();
    const line = calculatorLine(initial);
    expect(line).toMatchObject({ service: service.name, quantity: 1, region: "Canada Central" });
    expect(settings(line)).toMatchObject({ "Region ID": "canadacentral", "Quantity unit": service.units });
  });

  it("requires a workload, a supported region and a positive whole resource count", () => {
    const vm = draft("vm");
    expect(validateDraft({ ...vm, role: "  " })).toBeTruthy();
    for (const region of ["global", "unknown"]) expect(validateDraft({ ...vm, region })).toBeTruthy();
    for (const quantity of ["", "0", "-1", "1.5", "1000001", "NaN"]) {
      expect(validateDraft({ ...vm, quantity })).toBeTruthy();
    }
    expect(calculatorLine({ ...vm, quantity: "1000000" }).quantity).toBe(1000000);
  });

  it.each([
    ["vm", "sku", " "], ["vm", "sku", "bad"], ["monitor", "daily", "0.015"], ["app", "sku", "unknown"], ["app", "hours", "745"],
    ["aks", "nodes", "2.5"], ["monitor", "daily", "0"], ["monitor", "retention", "30"],
    ["blob", "capacity", "Infinity"], ["disk", "operations", "-1"],
  ])("blocks an invalid %s %s value (%s) before review", (id, key, value) => {
    const item = draft(id);
    item.values[key] = value;
    expect(validateDraft(item)).toBeTruthy();
    expect(() => calculatorLine(item)).toThrow();
  });

  it("rejects Archive with ZRS and Standard HDD with ZRS", () => {
    const blob = draft("blob");
    Object.assign(blob.values, { tier: "Archive", sku: "Standard_ZRS" });
    expect(validateDraft(blob)).toMatch(/Archive/);
    blob.values.sku = "Standard_GRS";
    expect(validateDraft(blob)).toBeNull();

    const disk = draft("disk");
    Object.assign(disk.values, { sku: "S10 · Standard HDD · 128 GiB", replicas: "ZRS" });
    expect(validateDraft(disk)).toMatch(/HDD/);
    disk.values.replicas = "LRS";
    const line = calculatorLine(disk);
    expect(line.sku).toBe("S10");
    expect(settings(line)).toMatchObject({ "Disk SKU": disk.values.sku, Redundancy: "LRS" });
  });
});

describe("calculator review", () => {
  it("drops previous Windows and commitment details after switching to Linux and Spot", () => {
    const vm = draft("vm");
    Object.assign(vm.values, {
      sku: "Standard_D8s_v5", os: "Windows Server", license: "Azure Hybrid Benefit",
      plan: "3-year savings plan", payment: "Upfront",
    });
    const line = calculatorLine(vm);
    expect(line.sku).toBe("Standard_D8s_v5");
    expect(settings(line)).toMatchObject({ "Windows licensing": "Azure Hybrid Benefit", "Billing frequency": "Upfront" });
    Object.assign(vm.values, { os: "Linux", plan: "Spot" });
    const keys = activeFields(vm).map((field) => field.key);
    expect(keys).not.toContain("license");
    expect(keys).not.toContain("payment");
    const changed = settings(calculatorLine(vm));
    expect(changed).not.toHaveProperty("Windows licensing");
    expect(changed).not.toHaveProperty("Billing frequency");
  });

  it("requires a different destination only for inter-region traffic", () => {
    const network = draft("network");
    Object.assign(network.values, { sku: "Inter-region transfer", destination: "Canada Central" });
    expect(validateDraft(network)).toMatch(/destination/i);
    network.values.destination = "East US";
    expect(settings(calculatorLine(network))["Destination region"]).toBe("East US");
    network.values.sku = "Internet egress";
    expect(settings(calculatorLine(network))).not.toHaveProperty("Destination region");
  });

  it("keeps SQL vCores and storage per database separate from the database count", () => {
    const sql = draft("sql");
    sql.quantity = "3";
    Object.assign(sql.values, { sku: "GP_Gen5_8", storage: "512", plan: "1-year reservation", license: "Azure Hybrid Benefit" });
    const line = calculatorLine(sql);
    expect(line).toMatchObject({ sku: "GP_Gen5_8", quantity: 3 });
    expect(settings(line)).toMatchObject({
      "Quantity unit": "Databases", "vCores per database": 8, "Data storage per DB (GB)": 512,
      "SQL licensing": "Azure Hybrid Benefit", "Billing frequency": "Monthly",
    });
  });

  it("accepts a custom global meter and preserves numeric usage per resource", () => {
    const custom = draft("catalog", "global");
    expect(validateDraft(custom)).toBeTruthy();
    Object.assign(custom, { role: "  Secrets  ", quantity: "2", notes: "  Monthly usage " });
    expect(validateDraft(custom)).toBeTruthy();
    Object.assign(custom.values, {
      service: " Key Vault ", sku: " Standard ", product: "Key Vault", meter: "Operations",
      unit: "10K operations", usage: "1.25",
    });
    const line = calculatorLine(custom);
    expect(line).toMatchObject({
      service: "Key Vault", role: "Secrets", sku: "Standard", notes: "Monthly usage", region: "Global", quantity: 2,
    });
    expect(settings(line)).toMatchObject({
      "Product / tier": "Key Vault", "Meter name": "Operations", "Billing unit": "10K operations",
      "Units per resource / month": 1.25,
    });
  });
});
