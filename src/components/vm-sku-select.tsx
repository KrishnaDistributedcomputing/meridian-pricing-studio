"use client";

import { useMemo, useState } from "react";
import { everySku } from "@/lib/vm/specs";
import { useReference } from "@/lib/reference-client";

const shortName = (sku: string) => sku.replace(/^Standard_/, "");

/** Group by the size letter(s) before the first digit: D, E, NC, HB… */
function groupOf(sku: string): string {
  const match = shortName(sku).match(/^[A-Za-z]+/);
  return match ? match[0].toUpperCase() : "Other";
}

/**
 * Drop-down of every Azure VM size Meridian knows (the published price list across all regions),
 * grouped by series, with a filter box to narrow a long list.
 */
export function VmSkuSelect({ value, onChange, id, "aria-label": label, "aria-describedby": help }: {
  value: string; onChange: (sku: string) => void; id?: string; "aria-label"?: string; "aria-describedby"?: string;
}) {
  const { vmSkus } = useReference();
  const all = useMemo(() => everySku(vmSkus), [vmSkus]);
  const [filter, setFilter] = useState("");
  const groups = useMemo(() => {
    const needle = filter.trim().toLowerCase().replace(/^standard_/, "");
    const map = new Map<string, typeof all>();
    for (const item of all) {
      const text = `${shortName(item.sku)} ${item.spec ? `${item.spec.vcpus} vcpu ${item.spec.memoryGiB} gib ${item.spec.gpuName ?? ""}` : ""}`.toLowerCase();
      if (needle && !text.includes(needle) && item.sku !== value) continue;
      const key = groupOf(item.sku);
      map.set(key, [...(map.get(key) ?? []), item]);
    }
    return [...map].sort(([a], [b]) => a.localeCompare(b));
  }, [all, filter, value]);
  const shown = groups.reduce((sum, [, items]) => sum + items.length, 0);
  return (
    <div className="vm-sku-select">
      <input className="text-input" value={filter} onChange={(event) => setFilter(event.target.value)} placeholder={`Filter ${all.length.toLocaleString()} VM sizes`} aria-label="Filter VM sizes" aria-describedby={help} />
      <select id={id} className="text-input" value={value} onChange={(event) => onChange(event.target.value)} aria-label={label ?? "VM size"} aria-describedby={help}>
        {all.some((item) => item.sku === value) ? null : <option value={value}>{shortName(value)}</option>}
        {groups.map(([group, items]) => (
          <optgroup key={group} label={`${group}-series`}>
            {items.map(({ sku, spec }) => (
              <option key={sku} value={sku}>
                {shortName(sku)}{spec ? ` · ${spec.vcpus} vCPU · ${spec.memoryGiB} GiB${spec.gpus ? ` · ${spec.gpus}× ${spec.gpuName ?? "GPU"}` : ""}` : " · vCPU not known"}
              </option>
            ))}
          </optgroup>
        ))}
      </select>
      <p className="field-note">{shown.toLocaleString()} of {all.length.toLocaleString()} sizes shown</p>
    </div>
  );
}
