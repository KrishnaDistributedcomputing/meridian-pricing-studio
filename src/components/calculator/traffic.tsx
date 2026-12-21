import { useState } from "react";
import { zoneLabels, type Zone } from "@/lib/topology";
import { type Origin, origins } from "@/lib/calculator/blueprint";
import { Field } from "../ui";
import s from "./builder.module.css";

type Node = { id: string; name: string; zone?: Zone; origin?: Origin };
type Props = {
  nodes: Node[];
  setOrigin: (id: string, origin?: Origin) => void;
  setZone: (id: string, zone: Zone) => void;
};

export function Traffic({ nodes, setOrigin, setZone }: Props) {
  const [selected, select] = useState("");
  const entry = nodes.find((node) => node.origin);
  const active = nodes.find(({ id }) => id === selected) ?? nodes[0];
  const options = nodes.map((node, i) => <option key={node.id} value={node.id}>{i + 1}. {node.name}</option>);
  const assigned = nodes.filter((node) => node.zone && node.zone !== "unassigned").length;
  return (
    <details className={s.traffic}>
      <summary>Traffic source &amp; security boundaries
        <span>{entry?.origin ? origins[entry.origin] + " → " + entry.name : "Choose a source"} · {assigned}/{nodes.length} services assigned</span>
      </summary>
      <div>
        <Field label="Traffic source">
          <select className="text-input" value={entry?.origin ?? ""} onChange={(e) => setOrigin(entry?.id ?? active.id, (e.target.value || undefined) as Origin | undefined)}>
            <option value="">No external source</option>
            {Object.entries(origins).map(([key, label]) => <option key={key} value={key}>{label}</option>)}
          </select>
        </Field>
        <Field label="Entry service">
          <select className="text-input" value={entry?.id ?? active.id} disabled={!entry} onChange={(e) => setOrigin(e.target.value, entry?.origin)}>{options}</select>
        </Field>
        <Field label="Service to assign">
          <select className="text-input" value={active.id} onChange={(e) => select(e.target.value)}>{options}</select>
        </Field>
        <Field label="Security zone">
          <select className="text-input" value={active.zone ?? "unassigned"} onChange={(e) => setZone(active.id, e.target.value as Zone)}>
            {Object.entries(zoneLabels).map(([key, label]) => <option key={key} value={key}>{label}</option>)}
          </select>
        </Field>
      </div>
      <p>Use Connect on the canvas to draw each hop. Follow the dots on the canvas or in 3D view. Dashed amber lines lead to monitoring services. Zones show intended trust boundaries. Verify access rules separately. Add network charges as services.</p>
    </details>
  );
}
