import { useState } from "react";
import { REGIONS } from "@/lib/azure/regions";
import { CURRENCIES, MODEL_SHORT } from "@/lib/pricing/types";
import { api } from "../api";
import { Dialog, Field } from "../ui";
import { MODELS } from "./pricing-models";

export function CloneDialog({ id, open, name, onClose, onCloned }: { id: string; open: boolean; name: string; onClose: () => void; onCloned: (id: string) => void }) {
  const [model, setModel] = useState("");
  const [region, setRegion] = useState("");
  const [currency, setCurrency] = useState("");
  const [pending, setPending] = useState(false);
  return (
    <Dialog title="Clone and reprice" open={open} onClose={onClose}>
      <form className="stack" onSubmit={(event) => {
        event.preventDefault();
        setPending(true);
        void api<{ sheet: { id: string } }>(`/api/sheets/${id}/clone`, {
          method: "POST",
          body: JSON.stringify({ name: `${name} copy`, model: model || undefined, region: region || undefined, currency: currency || undefined, riBilling: "monthly" }),
        }).then((data) => onCloned(data.sheet.id)).finally(() => setPending(false));
      }}>
        <Field label="Switch commitment" hint="Only lines that publish the chosen rate change. Usage meters stay as they are.">
          <select className="text-input" value={model} onChange={(event) => setModel(event.target.value)}>
            <option value="">Keep each line</option>
            {MODELS.map((item) => <option key={item} value={item}>{MODEL_SHORT[item]}</option>)}
          </select>
        </Field>
        <Field label="Move region">
          <select className="text-input" value={region} onChange={(event) => setRegion(event.target.value)}>
            <option value="">Keep regions</option>
            {REGIONS.map((item) => <option key={item.id} value={item.id}>{item.name}</option>)}
          </select>
        </Field>
        <Field label="Currency">
          <select className="text-input" value={currency} onChange={(event) => setCurrency(event.target.value)}>
            <option value="">Keep currency</option>
            {CURRENCIES.map((code) => <option key={code}>{code}</option>)}
          </select>
        </Field>
        <button className="btn primary" disabled={pending}>{pending ? "Repricing…" : "Create the copy"}</button>
      </form>
    </Dialog>
  );
}
