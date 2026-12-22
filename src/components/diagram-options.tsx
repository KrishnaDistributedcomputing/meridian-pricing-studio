"use client";

import { useState } from "react";
import type { EstimateDocument } from "@/lib/pricing/types";
import type { WorkDraft } from "@/lib/azure/resolve";
import { diagramOptions } from "@/lib/pricing/diagram-options";
import { regionLabel } from "@/lib/azure/regions";
import s from "./diagram-options.module.css";

export function DiagramOptions({doc, busy, add, open}:{doc:EstimateDocument;busy:boolean;add:(drafts:WorkDraft[])=>void;open:()=>void}) {
  const [inputs,setInputs] = useState<Record<string,string>>({});
  const options = diagramOptions(doc);
  return <section aria-label="Supporting services" className={s.options}>
    <div className={s.title}>
      <h3>Supporting services</h3>
      <button className="btn quiet" type="button" disabled={busy} onClick={open}>Add another service</button>
    </div>
    {options.length>0 && <>
      <p>Optional additions for {regionLabel(doc.defaultRegion)} in {doc.currency}. Check usage and shared services first. Adding a line updates the diagram and saves it to this estimate.</p>
      <div className={s.grid}>
        {options.map(o=>{
          const amount=inputs[o.key] ?? String(o.initial);
          const count=Number(amount);
          return <div key={o.key} className={s.option}>
            <b>{o.name}</b><p>{o.why}</p>
            <label>{o.unit}
              <input type="number" className="text-input" min={1} max={100000} step={1} disabled={busy}
                value={amount} aria-label={o.name+" · "+o.unit}
                onChange={e=>setInputs({...inputs,[o.key]:e.target.value})}/>
            </label>
            <button type="button" className="btn" aria-label={"Add and price "+o.name}
              disabled={busy || !Number.isInteger(count) || count<1 || count>100000}
              onClick={()=>add([o.build(count)])}>Add and price</button>
          </div>;
        })}
      </div>
    </>}
    {busy && <p role="status">Checking prices…</p>}
  </section>;
}
