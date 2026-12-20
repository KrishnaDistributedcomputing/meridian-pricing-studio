import { describe, expect, it } from "vitest";
import { REGIONS } from "../azure/regions";
import { networkError, networkWarning, suggestNetwork, type NetworkBox } from "./networks";

const vnet: NetworkBox = {
  kind: "vnet", id: "a", name: "vnet-1", cidr: "10.0.0.0/16", region: "canadacentral", x: 5, y: 30,
};
const subnet: NetworkBox = {
  ...vnet, kind: "subnet", parentId: "a", id: "b", name: "subnet-1", cidr: "10.0.0.0/24",
};
const canvas = [vnet, subnet];

describe("Azure IPv4 canvas networks", () => {
  it("starts with an unplaced VNet and increments independent VNet and subnet suggestions", () => {
    expect(suggestNetwork("vnet", [], vnet.region)).toEqual({ ...vnet, id: "", x: 0, y: 0 });
    const second = suggestNetwork("vnet", canvas, "eastus");
    expect(second).toMatchObject({ name: "vnet-2", cidr: "10.1.0.0/16", region: "eastus" });
    const next = suggestNetwork("subnet", canvas, "eastus", vnet.id);
    expect(next).toMatchObject({ name: "subnet-2", cidr: "10.0.1.0/24", region: vnet.region, parentId: "a" });
    expect(networkError(second, canvas)).toBe("");
    expect(networkWarning(second, canvas)).toBe("");
    expect(networkError(next, canvas)).toBe("");
  });

  it("accepts every commercial region and rejects Global and unknown regions", () => {
    for (const { id, geography } of REGIONS) {
      expect(networkError({ ...vnet, region: id }, []) === "", id).toBe(geography !== "Global");
    }
    expect(networkError({ ...vnet, region: "bad" }, [])).toMatch(/region/);
  });

  it("enforces canonical IPv4 notation, block boundaries and the Azure prefix limits", () => {
    for (const cidr of ["", "10.1/16", "10.0.0.0", "10.0.0.256/24", "0.0.0.0/1", "10.0.0.0/30",
      "10.0.0.0/32", "2001:db8::/64", " 10.0.0.0/16", "10.0.0.0/16 ", "10.0.0.0/16/24"]) {
      expect(networkError({ ...vnet, cidr }, []), cidr).toMatch(/IPv4 CIDR/);
    }
    expect(networkError({ ...vnet, cidr: "10.0.07.245/23" }, [])).toContain("10.0.6.0/23");
    for (const cidr of ["0.0.0.0/2", "10.0.0.0/8", "100.64.0.0/10", "192.168.255.248/29"]) {
      expect(networkError({ ...vnet, cidr }, []), cidr).toBe("");
    }
  });

  it("excludes any range covering a reserved Azure address", () => {
    for (const cidr of ["127.0.0.0/8", "169.254.1.0/24", "239.1.1.0/24", "255.255.255.248/29", "168.63.129.16/29"]) {
      expect(networkError({ ...vnet, cidr }, []), cidr).toMatch(/reserved/);
    }
    expect(networkError({ ...vnet, cidr: "168.63.129.8/29" }, [])).toBe("");
  });

  it("checks Azure name syntax and case-insensitive uniqueness within the selected VNet", () => {
    for (const name of ["a", "a".repeat(65), "-web", "web-", "web.", "web app", "_db"]) {
      expect(networkError({ ...vnet, name }, []), name).not.toBe("");
    }
    expect(networkError({ ...vnet, name: "Net.A-1_" }, [])).toBe("");
    expect(networkError({ ...subnet, name: "x" }, canvas)).toBe("");
    expect(networkError({ ...subnet, name: "x".repeat(81) }, canvas)).toMatch(/name/);
    expect(networkError({ ...subnet, id: "", name: "SUBNET-1", cidr: "10.0.1.0/24" }, canvas)).toMatch(/name/);
  });

  it("requires a real parent VNet and places subnets inside its range and region", () => {
    for (const parentId of [undefined, "", "none", subnet.id]) {
      expect(networkError({ ...subnet, id: "", parentId }, canvas)).toMatch(/parent VNet/);
    }
    expect(networkError({ ...vnet, parentId: "other" }, canvas)).toMatch(/nested/);
    expect(networkError({ ...subnet, region: "eastus" }, canvas)).toMatch(/region/);
    expect(networkError({ ...subnet, cidr: "10.0.0.0/15" }, canvas)).toMatch(/inside/);
    expect(networkError({ ...subnet, cidr: "10.1.0.0/24" }, canvas)).toMatch(/inside/);
    expect(networkError({ ...subnet, cidr: vnet.cidr }, canvas)).toBe("");
  });

  it("prevents same-parent overlaps and unsafe parent edits while allowing adjacency and region migration", () => {
    const draft = { ...subnet, id: "", name: "db" };
    for (const cidr of ["10.0.0.0/24", "10.0.0.0/23", "10.0.0.248/29"]) {
      expect(networkError({ ...draft, cidr }, canvas)).toMatch(/overlaps subnet-1/);
    }
    expect(networkError({ ...draft, cidr: "10.0.1.0/24" }, canvas)).toBe("");
    expect(networkError({ ...vnet, cidr: "10.0.0.0/25" }, canvas)).toContain("subnet-1");
    expect(networkError({ ...vnet, cidr: "10.0.0.0/24", region: "eastus" }, canvas)).toBe("");
    expect(networkError(subnet, canvas)).toBe("");
    expect(networkWarning(vnet, canvas)).toBe("");
  });

  it("warns about peering while allowing independent VNets to reuse ranges and subnet names", () => {
    const isolated = { ...vnet, id: "c", name: "isolated", region: "eastus" };
    expect(networkError(isolated, canvas)).toBe("");
    expect(networkWarning(isolated, canvas)).toMatch(/overlaps vnet-1.*peering/);
    const boxes = [...canvas, isolated];
    const child = suggestNetwork("subnet", boxes, "eastus");
    expect(child).toMatchObject({ parentId: "c", cidr: subnet.cidr, name: subnet.name, region: "eastus" });
    expect(networkWarning(child, boxes)).toBe("");
    expect(networkError(child, boxes)).toBe("");
  });

  it("skips occupied pools, reuses gaps and handles VNet exhaustion without suggesting overlaps", () => {
    expect(suggestNetwork("vnet", [{ ...vnet, cidr: "10.0.0.0/8" }], "eastus").cidr).toBe("172.16.0.0/16");
    const third = { ...subnet, id: "d", name: "subnet-3", cidr: "10.0.2.0/23" };
    expect(suggestNetwork("subnet", [third, ...canvas], "eastus").cidr).toBe("10.0.1.0/24");
    const small = { ...vnet, cidr: "192.168.16.0/24" };
    const first = { ...subnet, cidr: "192.168.16.0/25" };
    const last = suggestNetwork("subnet", [small, first], "eastus");
    expect(last.cidr).toBe("192.168.16.128/25");
    const full = [small, first, { ...last, id: "e" }];
    const extra = suggestNetwork("subnet", full, "eastus");
    expect(extra.cidr).toBe("");
    expect(networkError(extra, full)).toMatch(/No free/);
  });
});
