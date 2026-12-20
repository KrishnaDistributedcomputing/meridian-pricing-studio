import { REGIONS } from "../azure/regions";

export type NetworkBox = {
  id: string;
  kind: "vnet" | "subnet";
  name: string;
  cidr: string;
  region: string;
  parentId?: string;
  x: number;
  y: number;
};

const regions = new Set(REGIONS.filter(r => r.geography !== "Global").map(r => r.id));

// Use unsigned address values and an exclusive upper bound, so adjacent ranges never overlap.
type Block = { start: number; end: number; prefix: number };
function parse(cidr: string): Block | undefined {
  const parts = /^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})\/(\d{1,2})$/.exec(cidr);
  if (!parts) return;
  const octets = parts.slice(1, 5).map(Number);
  const prefix = Number(parts[5]);
  if (octets.some(n => n > 255) || prefix > 32) return;
  const ip = octets.reduce((address, octet) => address * 256 + octet, 0);
  const size = 2 ** (32 - prefix);
  const start = ip - ip % size;
  return { start, end: start + size, prefix };
}

function format(start: number, prefix: number) {
  const address = [24, 16, 8, 0].map(shift => (start >>> shift) & 255).join(".");
  return address + "/" + prefix;
}

const overlaps = (a: Block, b: Block) => a.start < b.end && b.start < a.end;
const contains = (outer: Block, inner: Block) => outer.start <= inner.start && inner.end <= outer.end;

// https://learn.microsoft.com/azure/virtual-network/virtual-networks-faq
const excluded = ["224.0.0.0/4", "255.255.255.255/32", "127.0.0.0/8", "169.254.0.0/16", "168.63.129.16/32"].map(cidr => parse(cidr)!);
const privateSpace = ["10.0.0.0/8", "172.16.0.0/12", "192.168.0.0/16"].map(cidr => parse(cidr)!);

function conflict(range: Block, peers: NetworkBox[]) {
  return peers.find(peer => {
    const other = parse(peer.cidr);
    return other && overlaps(range, other);
  });
}

export function networkError(box: NetworkBox, boxes: NetworkBox[]): string {
  const { kind, name, cidr, parentId, region } = box;
  if (kind !== "vnet" && kind !== "subnet") return "Choose a virtual network or subnet.";
  const subnet = kind === "subnet";
  // https://learn.microsoft.com/azure/azure-resource-manager/management/resource-name-rules#microsoftnetwork
  if (subnet ? name.length < 1 || name.length > 80 : name.length < 2 || name.length > 64) {
    return subnet ? "Enter a subnet name of 1–80 characters." : "Enter a VNet name of 2–64 characters.";
  }
  if (!/^[a-z0-9](?:[a-z0-9._-]*[a-z0-9_])?$/i.test(name)) {
    return "Use letters, digits, periods, hyphens or underscores. Start with a letter or digit and end with a letter, digit or underscore.";
  }
  if (!regions.has(region)) return "Choose a commercial Azure region.";
  if (!subnet && parentId !== undefined) return "A VNet cannot be nested inside another network.";

  const others = boxes.filter(b => !box.id || b.id !== box.id);
  const parent = subnet && parentId ? others.find(b => b.id === parentId && b.kind === "vnet") : undefined;
  if (subnet && !parent) return "Choose a parent VNet for this subnet.";
  if (parent && parent.region !== region) return "The subnet must use the same region as its parent VNet.";

  const peers = others.filter(b => b.kind === kind && b.parentId === parentId);
  if (peers.some(b => b.name.toLowerCase() === name.toLowerCase())) {
    return subnet ? "This subnet name is already in use in the selected VNet." : "Choose a unique VNet name on this canvas.";
  }
  // https://learn.microsoft.com/azure/azure-resource-manager/management/azure-subscription-service-limits#networking-limits
  if (subnet && peers.length >= 3000) return "This VNet has reached Azure’s limit of 3,000 subnets.";

  const parentSpace = parent && parse(parent.cidr);
  if (!cidr && parentSpace && !freeCidr([parentSpace], peers, 24)) {
    return "No free IPv4 block remains in this VNet. Expand its range or choose a different VNet.";
  }
  const range = parse(cidr);
  if (!range || range.prefix < 2 || range.prefix > 29) {
    return "Enter an IPv4 CIDR with a prefix from /2 to /29, such as " + (subnet ? "10.0.0.0/24." : "10.0.0.0/16.");
  }
  const canonical = format(range.start, range.prefix);
  if (cidr !== canonical) return "Use the network address " + canonical + " for this CIDR.";
  const reserved = excluded.find(block => overlaps(block, range));
  if (reserved) return "Choose a range outside Azure’s reserved addresses at " + format(reserved.start, reserved.prefix) + ".";

  if (parent) {
    if (!parentSpace || !contains(parentSpace, range)) return "The subnet must fit inside " + parent.name + " (" + parent.cidr + ").";
    const other = conflict(range, peers);
    if (other) return "This subnet overlaps " + other.name + " (" + other.cidr + "). Choose a free range.";
  } else if (box.id) {
    // The editor cascades region changes. A smaller address space must still cover every child.
    for (const child of others) {
      if (child.kind !== "subnet" || child.parentId !== box.id) continue;
      const space = parse(child.cidr);
      if (!space || !contains(range, space)) return "Keep subnet " + child.name + " (" + child.cidr + ") inside this VNet.";
    }
  }
  return "";
}

// Disconnected VNets can reuse addresses. Peered VNets require nonoverlapping space.
export function networkWarning(box: NetworkBox, boxes: NetworkBox[]): string {
  const range = parse(box.cidr);
  if (!range || box.kind !== "vnet") return "";
  const other = conflict(range, boxes.filter(b => b.kind === "vnet" && (!box.id || b.id !== box.id)));
  return other ? "This VNet overlaps " + other.name + " (" + other.cidr + "). Choose separate address ranges before peering them." : "";
}

// Jump over occupied blocks instead of enumerating addresses. Try smaller ranges only
// when a full /16 VNet or /24 subnet no longer fits.
function freeCidr(pools: Block[], peers: NetworkBox[], preferred: number): string {
  const used = peers.map(b => parse(b.cidr)).filter(b => b !== undefined).sort((a, b) => a.start - b.start);
  for (let prefix = preferred; prefix <= 29; prefix++) {
    const size = 2 ** (32 - prefix);
    for (const pool of pools) {
      if (pool.prefix > prefix) continue;
      let start = pool.start;
      for (const other of used) {
        if (other.start >= start + size) break;
        if (other.end > start) start = Math.ceil(other.end / size) * size;
      }
      if (start + size <= pool.end) return format(start, prefix);
    }
  }
  return "";
}

export function suggestNetwork(kind: NetworkBox["kind"], boxes: NetworkBox[], region: string, parentId?: string): NetworkBox {
  const vnets = boxes.filter(b => b.kind === "vnet");
  const parent = kind === "vnet" ? undefined : parentId
    ? vnets.find(b => b.id === parentId)
    : vnets.find(b => b.region === region) ?? vnets[0];
  const peers = kind === "vnet" ? vnets : boxes.filter(b => b.kind === "subnet" && b.parentId === parent?.id);
  const names = new Set(peers.map(b => b.name.toLowerCase()));
  let n = 1;
  while (names.has(kind + "-" + n)) n++;
  const space = parent && parse(parent.cidr);
  return {
    id: "", kind, name: kind + "-" + n, region: parent?.region ?? region, x: 0, y: 0,
    ...(parent && { parentId: parent.id }),
    cidr: kind === "vnet" ? freeCidr(privateSpace, peers, 16) : space ? freeCidr([space], peers, 24) : "",
  };
}
