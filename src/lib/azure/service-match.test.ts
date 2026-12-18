import { describe, expect, it } from "vitest";
import { catalogLinkTarget, catalogServiceHref, matchCatalogService, serviceCandidates } from "./service-match";

const services = [
  { serviceFamily: "Networking", serviceName: "Application Gateway" },
  { serviceFamily: "Networking", serviceName: "Azure Firewall" },
  { serviceFamily: "Networking", serviceName: "Azure DNS" },
  { serviceFamily: "Networking", serviceName: "Azure Bastion" },
  { serviceFamily: "Networking", serviceName: "Azure DDoS Protection" },
  { serviceFamily: "Security", serviceName: "Key Vault" },
  { serviceFamily: "Management and Governance", serviceName: "Azure Monitor" },
  { serviceFamily: "Identity", serviceName: "Azure Active Directory" },
];

describe("catalog service links", () => {
  it("resolves calculator names, parentheticals, and an optional region", () => {
    expect(serviceCandidates("Microsoft Entra ID (formerly Azure AD)")).toEqual([
      "Microsoft Entra ID",
      "Azure Active Directory",
      "Microsoft Entra External ID",
    ]);
    expect(matchCatalogService("Microsoft Entra ID (formerly Azure AD)", services)?.serviceName).toBe("Azure Active Directory");
    expect(matchCatalogService("Azure Monitor", services)?.serviceFamily).toBe("Management and Governance");
    expect(matchCatalogService("Key Vault", services)?.serviceName).toBe("Key Vault");
    expect(matchCatalogService("Application Gateway", services)?.serviceName).toBe("Application Gateway");
    expect(matchCatalogService("Firewall", services)?.serviceName).toBe("Azure Firewall");
    expect(catalogServiceHref("Application Gateway", "Canada Central")).toBe("/catalog?service=Application+Gateway&region=canadacentral");
    expect(catalogServiceHref("Azure DNS", "Zone 1, DNS, Public")).toBe("/catalog?service=Azure+DNS");
    const target = catalogLinkTarget("Azure DNS", "eastus", services);
    expect(target).toMatchObject({ serviceName: "Azure DNS", family: "Networking", regionId: "eastus", synced: true });
    expect(catalogLinkTarget("Azure DNS", "eastus", [])).toMatchObject({ serviceName: "Azure DNS", synced: false, regionId: "eastus" });
  });
});

describe("service retirements", () => {
  it("flags retired catalog services and leaves live ones alone", async () => {
    const { serviceRetirement } = await import("./service-match");
    expect(serviceRetirement("Service Fabric Mesh")).toMatchObject({ status: "retired", date: "28 April 2021" });
    expect(serviceRetirement("Time Series Insights")?.replacement).toMatch(/Data Explorer/);
    expect(serviceRetirement("Azure Spring Cloud")?.status).toBe("retiring");
    expect(serviceRetirement("Service Fabric")).toBeNull();
    expect(serviceRetirement("Specialized Compute")).toBeNull();
    expect(serviceRetirement("Azure Machine Learning")).toBeNull();
  });
});
