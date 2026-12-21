"use client";

import { useId, useState } from "react";
import { createPortal } from "react-dom";
import { regionLabel, regionsByGeography } from "@/lib/azure/regions";
import { networkError, networkWarning, suggestNetwork, type NetworkBox } from "@/lib/calculator/networks";
import { useDisplayFormat } from "@/lib/display-client";
import { Dialog } from "../ui";
import { CostField } from "../cost-field";
import { networkPresets } from "@/lib/calculator/field-networks";
import { Icon } from "./icons";
import s from "./network-editor.module.css";

type Props = {
  initial: NetworkBox;
  boxes: NetworkBox[];
  save: (box: NetworkBox) => void;
  close: () => void;
};

const groups = regionsByGeography().filter(group => group.geography !== "Global");

export function NetworkEditor({ initial, boxes, save, close }: Props) {
  const [draft, setDraft] = useState(initial);
  const [customRange, setCustomRange] = useState(Boolean(initial.id));
  const [customName, setCustomName] = useState(Boolean(initial.id));
  const { settings } = useDisplayFormat();
  const details = useId();
  const feedback = useId();
  const subnet = initial.kind === "subnet";
  const title = (initial.id ? "Edit " : "Add ") + (subnet ? "subnet" : "virtual network (VNet)");
  const vnets = boxes.filter(box => box.kind === "vnet");
  const parent = subnet ? vnets.find(box => box.id === draft.parentId) : undefined;
  const children = !subnet && initial.id ? boxes.filter(box => box.parentId === initial.id).length : 0;
  const candidate = {
    ...draft, name: draft.name.trim(), cidr: draft.cidr.trim(), region: parent?.region ?? draft.region,
  };
  const needsVnet = subnet && !vnets.length;
  const presets = networkPresets(initial.parentId === draft.parentId
    ? initial : { ...initial, id: "", parentId: draft.parentId, region: candidate.region }, boxes);
  function setCidr(cidr: string) {
    setCustomRange(true);
    setDraft({ ...draft, cidr });
  }
  const error = needsVnet ? "" : networkError(candidate, boxes);
  const warning = needsVnet || error ? "" : networkWarning(candidate, boxes);
  const size = error || needsVnet ? 0 : 2 ** (32 - Number(candidate.cidr.split("/")[1]));
  const format = (value: number) => value.toLocaleString(settings.locale);
  const suggestion = (vnet: NetworkBox) => suggestNetwork(
    "subnet", boxes.filter(box => box.id !== initial.id), vnet.region, vnet.id,
  );

  function chooseParent(id: string) {
    const target = vnets.find(box => box.id === id);
    if (!target) return;
    const proposed = suggestion(target);
    setDraft({
      ...draft, parentId: target.id, region: target.region,
      name: customName ? draft.name : proposed.name,
      cidr: customRange ? draft.cidr : proposed.cidr,
    });
  }

  // Keep the modal clear of the canvas drag controls and their button styles.
  if (typeof document === "undefined") return null;
  return createPortal(
    <Dialog open title={title} onClose={close}>
      {needsVnet ? <div className={s.form}>
        <p>Create a virtual network first. Each subnet needs a parent VNet for its address range and Azure region.</p>
        <div className={s.actions}><button className="btn" type="button" onClick={close}>Back to canvas</button></div>
      </div> : <form className={s.form} noValidate onSubmit={event => {
        event.preventDefault();
        event.stopPropagation();
        if (!error) save(candidate);
      }}>
        {subnet && <CostField label="Parent VNet" help="Choose the network that contains this subnet." example="Place snet-app in vnet-web.">
          <select className="text-input" required value={parent?.id ?? ""} onChange={event=>chooseParent(event.target.value)}>
            {!parent && <option value="" disabled>Choose a VNet</option>}
            {vnets.map(vnet => <option value={vnet.id} key={vnet.id}>{vnet.name} · {vnet.cidr} · {regionLabel(vnet.region)}</option>)}
          </select>
        </CostField>}
        <div className={s.fields}>
          <CostField label={subnet ? "Subnet name" : "VNet name"} help="Give this boundary a unique, recognizable name." example={subnet ? "snet-app" : "vnet-web"}>
            <input className="text-input" value={draft.name} required autoComplete="off" spellCheck={false}
              aria-describedby={error ? feedback : undefined}
              onChange={event=>{ setCustomName(true); setDraft({...draft, name:event.target.value}); }} />
          </CostField>
          {!subnet && <CostField label="Azure region" help="Subnets inherit this location." example="Select Canada Central for a Toronto deployment.">
            <select className="text-input" required value={draft.region} onChange={event=>setDraft({...draft, region:event.target.value})}>
              {!groups.some(group=>group.regions.some(region=>region.id===draft.region)) && <option value={draft.region} disabled>Choose a region</option>}
              {groups.map(group=><optgroup key={group.geography} label={group.geography}>
                {group.regions.map(region=><option key={region.id} value={region.id}>{region.name}{region.access && " · "+region.access}</option>)}
              </optgroup>)}
            </select>
          </CostField>}
          <div className={subnet ? s.range : s.full}>
            <CostField label="IPv4 address range (CIDR)" presets={presets} onPick={setCidr} alwaysInput
              help="Choose a suggested block or enter your network address and prefix. A smaller prefix number gives more addresses."
              example={subnet ? "A /24 has 251 assignable addresses." : "10.0.0.0/16 contains 65,536 addresses."}>
              <input className="text-input" value={draft.cidr} required autoComplete="off" spellCheck={false}
                placeholder={subnet ? "10.0.1.0/24" : "10.0.0.0/16"} aria-describedby={details+" "+feedback}
                onChange={event => setCidr(event.target.value)} />
            </CostField>
          </div>
        </div>
        <div className={s.hint} id={details}>
          {subnet && parent ? <>
            <span>Use a range inside <b>{parent.cidr}</b> in {regionLabel(parent.region)}.</span>
            <button type="button" onClick={()=>{
              setDraft({...draft,cidr:suggestion(parent).cidr});
              setCustomRange(false);
            }}>Suggest range</button>
          </> : <span>{subnet ? "Choose a parent VNet to set the subnet region." : "Avoid overlap with networks you plan to connect."}</span>}
        </div>
        <div className={s.summary} data-error={!!error} aria-live="polite" aria-atomic="true" id={feedback}>
          <span className={s.symbol}><Icon name={initial.kind} size={24} /></span>
          {error ? <strong>{error}</strong> : <div>
            <strong>{subnet ? format(size - 5)+" assignable IPv4 addresses" : format(size)+" IPv4 addresses"}</strong>
            <p>{subnet ? <>{format(size)} total · <a href="https://learn.microsoft.com/en-us/azure/virtual-network/virtual-networks-faq" target="_blank" rel="noreferrer">Azure reserves five per subnet</a></>
              : children ? children+(children===1 ? " subnet inherits " : " subnets inherit ")+regionLabel(draft.region)
                : "Subnets will inherit "+regionLabel(draft.region)+"."}</p>
          </div>}
        </div>
        {!!children && draft.region !== initial.region && <p className={s.warning} role="status">
          Saving moves {children === 1 ? "the subnet" : "all "+children+" subnets"} from {regionLabel(initial.region)} to {regionLabel(draft.region)} on the canvas.
        </p>}
        {warning && <p className={s.warning} role="status">{warning}</p>}
        <p className={s.cost}>This boundary adds no cost and deploys nothing to Azure. Price gateways, peering and data transfer separately.</p>
        <div className={s.actions}>
          <button type="button" className="btn" onClick={close}>Cancel</button>
          <button type="submit" className="btn primary" disabled={!!error}>{initial.id ? "Save changes" : subnet ? "Add subnet" : "Add VNet"}</button>
        </div>
      </form>}
    </Dialog>, document.body,
  );
}
