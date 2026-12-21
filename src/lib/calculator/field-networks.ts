import { networkError, networkWarning, suggestNetwork, type NetworkBox } from "./networks";

/** Only suggest blocks that fit the parent and leave existing subnets in place. */
export function networkPresets(box: NetworkBox, boxes: NetworkBox[]) {
  const subnet = box.kind === "subnet";
  const suggestion = suggestNetwork(box.kind, boxes.filter(b => b.id !== box.id), box.region, box.parentId);
  const base = (box.id ? box.cidr : suggestion.cidr).split("/")[0];
  const sizes = subnet ? [22, 24, 26, 27, 28, 29] : [16, 20, 22, 24];
  return sizes.flatMap(prefix => {
    const cidr = base + "/" + prefix;
    const candidate = { ...box, name: suggestion.name, cidr };
    if (networkError(candidate, boxes) || networkWarning(candidate, boxes)) return [];
    const size = 2 ** (32 - prefix);
    return [{ value: cidr, label: cidr + " · " + (subnet ? (size - 5) + " assignable" : size + " addresses") }];
  });
}
