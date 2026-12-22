"use client";

import Link from "next/link";
import { useEffect, useMemo, useRef, useState } from "react";
import { regionLabel } from "@/lib/azure/regions";
import { call, generate, message, type Architecture, type Customer, type Draft, type Model, type Workspace } from "./workflow";
import { chooseArchitecture, guidance, resolveScenario, type Scenario } from "./intent";
import { Results } from "./results";
import css from "./assistant.module.css";

const examples = [
  ["ExpressRoute", "Design ExpressRoute in East US with two circuits, 2,000 GB outbound, RTO 120 minutes and RPO 15 minutes in USD."],
  ["Virtual desktops", "Price AVD in Canada Central for 12 session hosts and 2,000 GB of profiles in CAD."],
  ["Serverless API", "Plan a production serverless API for 5 million calls in West Europe in EUR."],
];
type Props = {
  workspace: Workspace; architectures: Architecture[]; customerId: string; initialPrompt: string;
  lock: (value:boolean) => void; edit: (scenario:Scenario) => void;
};
type Turn = { query:string; answer:string };

export function PlanningAgent({workspace,architectures,customerId,initialPrompt,lock,edit}:Props) {
  const [input,setInput] = useState(initialPrompt);
  const [history,setHistory] = useState<Turn[]>([]);
  const [choices,setChoices] = useState<Architecture[]>([]);
  const [scenario,setScenario] = useState<Scenario>();
  const [draft,setDraft] = useState<Draft>();
  const [warnings,setWarnings] = useState<string[]>([]);
  const [error,setError] = useState("");
  const [stage,setStage] = useState("");
  const [promptForChoice,setPromptForChoice] = useState("");
  const [editing,setEditing] = useState(false);
  const controller=useRef<AbortController|null>(null);
  const box=useRef<HTMLTextAreaElement>(null);
  const context=useMemo(()=>({workspaceId:workspace.workspaceId,customerId}),[workspace.workspaceId,customerId]);
  useEffect(()=>()=>controller.current?.abort(),[]);
  function append(query:string,answer:string) {
    setHistory(turns=>[...turns.slice(-5),{query,answer}]);
  }
  function reset() {
    setInput("");setHistory([]);setScenario(undefined);setDraft(undefined);
    setWarnings([]);setChoices([]);setError("");setPromptForChoice("");setEditing(false);
    box.current?.focus();
  }
  async function run(text:string,chosen?:Architecture,confirmed?:Scenario) {
    const query=text.trim();
    if(!query || controller.current)return;
    setError("");
    const followup=draft && !chosen && !confirmed && guidance(draft,query);
    if(followup) {append(query,followup);setInput("");return;}
    if(!confirmed && /\b(?:approve|publish|order|execute|purchase|delete|apply|save|share|deploy)\b/i.test(query) &&
        !/\b(?:plan|planning|design|estimate|price|cost|prepare|draft)\b/i.test(query)) {
      append(query,"I can prepare a draft and explain costs. Use the private review controls to save a package. Azure changes require a separate process.");
      setInput("");return;
    }
    const match=chooseArchitecture(query,architectures,scenario?.model.architectureId);
    const architecture=chosen??match.chosen;
    if(!confirmed && !architecture) {
      setPromptForChoice(query);setChoices(match.choices.length?match.choices:architectures);
      append(query,/\bfabric\b/i.test(query)?"Fabric capacity and seats have a dedicated calculator. Open Fabric costing or choose another workload.":
        "Which reference architecture should I use? Choose a design or describe the workload in more detail.");
      setInput("");return;
    }
    const c=controller.current=new AbortController();
    const {signal}=c;
    lock(true);setStage("Matching the architecture and checking customer settings");
    try {
      let next=confirmed;
      if(!next && architecture) {
        const [{customers},model]=await Promise.all([
          call<{customers:Customer[]}>("customer_resolve",context,signal),
          call<Model>("architecture_get",{workspaceId:workspace.workspaceId,architectureId:architecture.architectureId,catalogVersion:architecture.catalogVersion},signal),
        ]);
        signal.throwIfAborted();
        const customer=customers.find(c=>c.customerId===customerId);
        if(!customer) throw new Error("Choose an active customer in this workspace.");
        const result=resolveScenario(query,model,customer,scenario);
        next=result.scenario;
        setScenario(next);setDraft(undefined);setChoices([]);setPromptForChoice("");
        setWarnings(result.warnings);
        if(result.warnings.length){
          append(query,"Please review the sizing and location before I check prices.");
          setInput("");setEditing(true);return;
        }
      }
      if(!next)return;
      setWarnings([]);setEditing(false);setDraft(undefined);
      const result=await generate({...next,context,temporary:workspace.temporary},signal,setStage);
      signal.throwIfAborted();
      setDraft(result);setInput("");
      const estimate=result.estimate;
      const count=estimate.lines.length;
      const label=estimate.coverage==="complete"?"priced":estimate.coverage==="partial"?"partially priced":"awaiting verified prices";
      const design=result.design?" The design traces "+result.design.flows.length+" connections.":"";
      const plan=result.plan?" The "+result.plan.steps.length+"-step plan requires human review.":"";
      append(query,"I prepared a draft with "+count+" line "+(count===1?"item":"items")+" · "+label+"."+design+plan);
    } catch(cause) {
      if(!signal.aborted)setError(message(cause));
    } finally {
      controller.current=null;
      if(!signal.aborted || box.current) {setStage("");lock(false);}
    }
  }
  const active=architectures.find(a=>a.architectureId===scenario?.model.architectureId);
  const latest=history.at(-1);
  const pending=!!stage;
  return <>
    <section className={"card "+css.card+" "+css.agent} aria-labelledby="planner-heading">
      <div className={css.row}>
        <h2 id="planner-heading">{scenario?"Refine this plan":"What would you like to build?"}</h2>
        {history.length>0 && <button type="button" className="btn" disabled={pending} onClick={reset}>New conversation</button>}
      </div>
      {history.length>1 && <details><summary>Previous requests · {history.length-1}</summary>
        {history.slice(0,-1).map(({query,answer},i)=><div className={css.exchange} key={i}>
          <p><strong>You</strong> {query}</p><p><strong>Meridian</strong> {answer}</p>
        </div>)}
      </details>}
      {latest && <div className={css.exchange} aria-live="polite">
        <p><strong>You</strong> {latest.query}</p>
        <p><strong>Meridian</strong> {latest.answer}</p>
      </div>}
      <form onSubmit={e=>{e.preventDefault();void run(input);}}>
        <div className={css.composer}>
          <textarea ref={box} aria-label="Planning request" value={input} onChange={e=>setInput(e.target.value)}
            rows={scenario?2:3} maxLength={1200} required disabled={pending}
            placeholder={scenario?"Try “Change to CAD” or “Set RTO to 2 hours”":"Example — Design ExpressRoute with two circuits in Canada Central. Price in CAD."} />
          <div className={css.row}>
            <small>Include an Azure region, currency and sizing. Leave out credentials.</small>
            {pending?<button type="button" className="btn" onClick={()=>controller.current?.abort()}>Cancel</button>:
              <button className="btn primary" type="submit" disabled={!input.trim()}>Run agent</button>}
          </div>
        </div>
      </form>
      {!history.length && <div className={css.prompts} aria-label="Example planning requests">
        {examples.map(([label,prompt])=><button type="button" disabled={pending} key={label}
          onClick={()=>{setInput(prompt);box.current?.focus();}}>{label}</button>)}
      </div>}
      {!history.length && <small>This guided agent matches requests to {architectures.length} Azure designs. Template defaults fill missing quantities. Only the listed inputs affect pricing.</small>}
      {draft && <div className={css.prompts}>
        {["What costs the most?", "What's missing?", scenario?.currency==="CAD" ? "Change to USD" : "Change to CAD"].map((q,i)=><button type="button" disabled={pending} key={q}
          onClick={()=>void run(i===0?"What is the largest cost driver?":q)}>{q}</button>)}
      </div>}
      {pending && <div role="status" className={css.progress}><span aria-hidden="true" />{stage}…</div>}
      {error && <p className={css.alert} role="alert">{error}</p>}
      {choices.length>0 && <>
        {/\bfabric\b/i.test(promptForChoice) && <Link href="/fabric">Open Fabric costing →</Link>}
        <label>Choose a workload
          <select value="" disabled={pending} onChange={e=>{
            const picked=choices.find(a=>a.architectureId===e.target.value);if(picked)void run(promptForChoice,picked);
          }}>
            <option value="">Choose a design</option>
            {choices.map(a=><option key={a.architectureId} value={a.architectureId}>{a.title}</option>)}
          </select>
        </label>
        {choices.length!==architectures.length && <button type="button" className="btn" disabled={pending}
          onClick={()=>setChoices(architectures)}>Browse all {architectures.length} designs</button>}
      </>}
      {scenario && active && !choices.length && <div className={css.scope}>
        <div className={css.row}><h3>{active.title}</h3><Link href={"/architectures/"+active.architectureId}>View reference →</Link></div>
        <div className={css.tags}>
          <span>{regionLabel(scenario.region)}</span><span>{scenario.currency}</span><span>{scenario.environment}</span>
          {scenario.quantities.circuits!=null && <span>{scenario.quantities.circuits===1?"1 circuit":scenario.quantities.circuits+" circuits"}</span>}
          {scenario.secondaryRegion && <span>Recovery · {regionLabel(scenario.secondaryRegion)}</span>}
          {scenario.rtoMinutes!=null && <span>RTO {scenario.rtoMinutes} min</span>}
          {scenario.rpoMinutes!=null && <span>RPO {scenario.rpoMinutes} min</span>}
        </div>
        {warnings.length>0 && <div className={css.alert} role="alert">{warnings.map(w=><p key={w}>{w}</p>)}
          {active.architectureId==="avd" && <Link href="/avd">Open AVD costing →</Link>}
        </div>}
        <details open={editing} onToggle={e=>setEditing(e.currentTarget.open)}>
          <summary>Review agent inputs · {scenario.model.fields.length} quantities</summary>
          <ul>{scenario.model.fields.map(f=><li key={f.key}>{f.label} · <strong>{scenario.quantities[f.key]}</strong>
            {scenario.quantities[f.key]===f.default?" (template value)":""}</li>)}</ul>
          <p>{scenario.model.assumptions.join(" ")}</p>
        </details>
        <div className={css.actions}>
          {!!warnings.length && <button type="button" className="btn primary" disabled={pending}
            onClick={()=>void run("Use the displayed inputs",undefined,scenario)}>Use displayed inputs</button>}
          <button className="btn" type="button" disabled={pending} onClick={()=>edit(scenario)}>Adjust fields &amp; compare</button>
        </div>
      </div>}
    </section>
    {draft && scenario && <Results key={draft.estimate.estimateRef.id} draft={draft}
      context={workspace.temporary?undefined:context} edit={()=>edit(scenario)} />}
  </>;
}

