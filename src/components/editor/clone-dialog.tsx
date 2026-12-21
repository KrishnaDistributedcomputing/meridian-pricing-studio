import { useState } from "react";
import { REGIONS } from "@/lib/azure/regions";
import { CURRENCIES, MODEL_SHORT } from "@/lib/pricing/types";
import { api } from "../api";
import { Dialog } from "../ui";
import { CostField } from "../cost-field";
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
        <CostField label="Switch commitment" help="Change the payment model on lines that offer the selected rate." example="Choose a 1-year reservation to compare eligible VMs with your original estimate.">
          <select className="text-input" value={model} onChange={(event) => setModel(event.target.value)}>
            <option value="">Keep each line</option>
            {MODELS.map((item) => <option key={item} value={item}>{MODEL_SHORT[item]}</option>)}
          </select>
        </CostField>
        <CostField label="Move region" help="Select where to look up new prices. Availability depends on the service." example="Compare Canada East with a sheet priced in Canada Central.">
          <select className="text-input" value={region} onChange={(event) => setRegion(event.target.value)}>
            <option value="">Keep regions</option>
            {REGIONS.map((item) => <option key={item.id} value={item.id}>{item.name}</option>)}
          </select>
        </CostField>
        <CostField label="Currency" help="Choose the currency for the new quote." example="Select CAD for a budget in Canadian dollars.">
          <select className="text-input" value={currency} onChange={(event) => setCurrency(event.target.value)}>
            <option value="">Keep currency</option>
            {CURRENCIES.map((code) => <option key={code}>{code}</option>)}
          </select>
        </CostField>
        <button className="btn primary" disabled={pending}>{pending ? "Repricing…" : "Create the copy"}</button>
      </form>
    </Dialog>
  );
}
