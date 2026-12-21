"use client";

import { useDisplayFormat } from "../../lib/display-client";
import { useRef, useState } from "react";
import { exampleCosts, hubCharges, type HubId } from "../../lib/calculator/hub";
import { HubExplorer } from "./hub-explorer";
import { OutcomeStudio } from "./outcome-studio";
import s from "./guided-demo.module.css";

type Step = { title: string; text: string; start?: { id: HubId; route: number; reverse?: boolean } };
const steps: Step[] = [
  { title: "Connect a branch office", text: "A branch user needs an internal ordering app. Trace the IPsec tunnel into the hub. Select VPN Gateway to inspect its subnet and charges.", start: { id: "vpn", route: 0 } },
  { title: "Inspect traffic in both directions", text: "Follow the response from the VM through Azure Firewall. Select the firewall to see its deployment, processing and public IP costs. Toggle Boundaries to check the trust zones.", start: { id: "firewall", route: 0, reverse: true } },
  { title: "Protect database access", text: "The application opens a separate database connection. Select the SQL endpoint to see its private address, DNS requirements and cost.", start: { id: "sqlPe", route: 1 } },
  { title: "Follow a file request", text: "The same app retrieves an invoice through the Blob private endpoint. Compare the endpoint charge with storage capacity and operations.", start: { id: "blob", route: 2 } },
  { title: "Link costs to the design", text: "Use the two fictional calculator lines below. Select Azure Firewall, link each line and check the subtotal. Removing a link frees the charge for another resource." },
  { title: "Price a successful outcome", text: "Change the expected success rate and ramp period. Compare the first-year cost per completed order with all capacity provisioned from day one." },
  { title: "Decide whether to expand", text: "A team requests private invoice storage. Compare the added cost and delivery risk before deciding. This practice decision stays in the demo." },
];
const costs = hubCharges(exampleCosts);
const demoLines = [
  { id: "1", name: "Firewall deployment", detail: "Standard · sample", monthly: 1200 },
  { id: "2", name: "Firewall data", detail: "Processing · sample", monthly: 30 },
];

export function GuidedDemo({ close }: { close: () => void }) {
  const { money: formatMoney } = useDisplayFormat();
  const cad = (n: number) => formatMoney(n, "CAD");
  const [index,setIndex] = useState(0);
  const [practice,setPractice] = useState<Record<string,HubId | undefined>>({});
  const [decision,decide] = useState("");
  const header = useRef<HTMLDivElement>(null);
  const step = steps[index];
  const delta = costs.costs.get("blob")! + costs.costs.get("blobPe")!;
  function advance(next: number) {
    setIndex(next);
    requestAnimationFrame(() => header.current?.scrollIntoView({ block: "start" }));
  }
  return <section className={s.demo} aria-label="Guided demo">
    <div className={s.top} ref={header}>
      <div className={s.row}>
        <strong>Guided demo · {index + 1} of {steps.length}</strong>
        <div className={s.row}>
          <button type="button" onClick={close}>Exit demo</button>
          <button type="button" disabled={!index} onClick={() => advance(index - 1)}>Previous</button>
          {index < steps.length - 1 ? <button type="button" className={s.primary} onClick={() => advance(index + 1)}>Next step →</button>
            : <button type="button" className={s.primary} onClick={close}>Finish demo</button>}
        </div>
      </div>
      <div className={s.progress}>{steps.map((item,i) => <button key={item.title} type="button" aria-label={item.title}
        title={item.title} data-done={i <= index} aria-current={i === index ? "step" : undefined} onClick={() => advance(i)} />)}</div>
      <div aria-live="polite"><h2>{step.title}</h2><p>{step.text}</p></div>
    </div>
    {step.start && <HubExplorer key={index} currency="CAD" start={step.start}/>}
    {index === 4 && <>
      {practice["1"] === "firewall" && practice["2"] === "firewall" &&
        <p role="status" className={s.success}>Both charges are linked. The sample firewall subtotal is CAD 1,230 per month.</p>}
      <HubExplorer currency="CAD" lines={demoLines.map((line) => ({ ...line, target: practice[line.id] }))}
        priceSource="Practice only · two fictional charges" onAssign={(id, target) => setPractice((old) => ({ ...old, [id]: target }))}/>
    </>}
    {index === 5 && <OutcomeStudio currency="CAD" source="Fictional hub budget" monthly={costs.subtotal}/>}
    {index === 6 && <div className={s.practice}>
      <h3>Sample change · Add private invoice storage</h3>
      <p>Customers need to retrieve invoices without opening a support case. The team could keep the current manual process until the next release.</p>
      <div className={s.figures}>
        <div>Existing monthly cost<strong>{cad(costs.subtotal - delta)}</strong></div>
        <div>With storage and endpoint<strong>{cad(costs.subtotal)}</strong></div>
        <div>First-year increase<strong>+{cad(delta*12)}</strong></div>
      </div>
      <p>Assume five extra delivery days and no setup fee. The business owner supports self-service. The team still needs to confirm document retention and access requirements.</p>
      <div className={s.row}>{["Approve", "Defer", "Reject"].map((choice) =>
        <button key={choice} aria-pressed={decision === choice} type="button" onClick={() => decide(choice)}>{choice}</button>)}</div>
      <p role="status">{decision === "Approve" ? "Before delivery, record approval authority and confirm the retention requirements, funding and rollout date." :
        decision === "Defer" ? "Record an owner and a review date. Ask the team to confirm access controls and estimate the cost of continuing manual support." :
        decision === "Reject" ? "Document why the benefit does not justify the trade-off. Keep the existing baseline and communicate the alternative." :
        "Choose a practice decision. Nothing is saved to a real model."}</p>
      <p>For a real review, finish the demo, load your Azure estimates and choose Change requests. Select a saved what-if sheet, record the impact and submit it for an owner decision.</p>
    </div>}
    <div className={s.end}><button type="button" className={s.primary} onClick={() => index === steps.length - 1 ? close() : advance(index+1)}>
      {index === steps.length - 1 ? "Return to cost modeling" : "Continue to " + steps[index+1].title.toLowerCase() + " →"}</button></div>
  </section>;
}
