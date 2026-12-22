"use client";

import Link from "next/link";
import { useEffect, useMemo, useRef, useState } from "react";
import { regionLabel } from "@/lib/azure/regions";
import { call, generate, message, type Architecture, type Customer, type Draft, type Model, type Workspace } from "./workflow";
import { chooseArchitecture, guidance, resolveScenario, validInputs, type Scenario } from "./intent";
import { planningExamples } from "./examples";
import { Results } from "./results";
import css from "./assistant.module.css";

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
  const [choice,setChoice] = useState("");
  const [editing,setEditing] = useState(false);
  const controller=useRef<AbortController|null>(null);
  const box=useRef<HTMLTextAreaElement>(null);
  const context=useMemo(()=>({workspaceId:workspace.workspaceId,customerId}),[workspace.workspaceId,customerId]);
  useEffect(()=>()=>controller.current?.abort(),[]);
  function append(query:string,answer:string) {
    setHistory(turns=>[...turns.slice(-5),{query,answer}]);
  }
  function prefill(text:string) {
    setInput(text);
    setError("");
    setChoices([]);
    setChoice("");
    box.current?.focus();
  }
  function reset() {
    prefill("");setHistory([]);setScenario(undefined);setDraft(undefined);
    setWarnings([]);setEditing(false);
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
      setChoice("");setChoices(match.choices.length?match.choices:architectures);
      append(query,/\bfabric\b/i.test(query)?"Fabric capacity and seats have a dedicated calculator. Open Fabric costing or choose another workload.":
        "Which reference architecture should I use? Choose a design or describe the workload in more detail.");
      return;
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
        setScenario(next);setDraft(undefined);setChoices([]);setChoice("");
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
  const examples=planningExamples.filter(example=>architectures.some(a=>a.architectureId===example.id));
  const example=examples.find(item=>item.prompt===input || (scenario && item.id===scenario.model.architectureId));
  const followUps=[
    ...(example?[example.followUp]:[]),
    scenario?.currency==="CAD" ? "Change to USD" : "Change to CAD",
    "What costs the most?", "What's missing?", ...(draft?.plan?["What is the first step?"]:[]),
  ];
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
      {!history.length && examples.length>0 && <div className={css.examples}>
        <h3 id="starter-label">Start with an example</h3>
        <div className={css.prompts} role="group" aria-labelledby="starter-label">
          {examples.map(item=><button type="button" disabled={pending} key={item.id}
            aria-pressed={input===item.prompt} onClick={()=>prefill(item.prompt)}>{item.label}</button>)}
        </div>
        <small aria-live="polite">{example?.hint ?? "Choose a workload to fill in an editable request, or write your own below."}</small>
      </div>}
      {draft && !choices.length && <div className={css.examples}>
        <h3 id="follow-up-label">Try a follow-up</h3>
        <div className={css.prompts} role="group" aria-labelledby="follow-up-label">
          {followUps.map(q=><button type="button" disabled={pending} key={q} aria-pressed={input===q}
            onClick={()=>prefill(q)}>{q}</button>)}
        </div>
        <small>Questions use this draft. Changing the sizing or currency requests a new estimate when you run the agent.</small>
      </div>}
      <form onSubmit={e=>{e.preventDefault();void run(input, choices.find(a=>a.architectureId===choice));}}>
        <div className={css.composer}>
          <textarea ref={box} aria-label="Planning request" aria-describedby="request-help" value={input}
            onChange={e=>{setInput(e.target.value);setChoice("");setChoices([]);}}
            rows={scenario?2:4} maxLength={1200} required disabled={pending}
            placeholder={scenario?"Try “Change to CAD” or “Set RTO to 2 hours”":"Example — Design ExpressRoute with two circuits in Canada Central. Price in CAD."} />
          {choices.length>0 && <div className={css.examples}>
            {/\bfabric\b/i.test(input) && <Link href="/fabric">Open Fabric costing →</Link>}
            <label>Choose a workload
              <select required value={choice} disabled={pending} onChange={e=>setChoice(e.target.value)}>
                <option value="">Choose a design</option>
                {choices.map(a=><option key={a.architectureId} value={a.architectureId}>{a.title}</option>)}
              </select>
            </label>
            {choices.length!==architectures.length && <button type="button" className="btn" disabled={pending}
              onClick={()=>setChoices(architectures)}>Browse all {architectures.length} designs</button>}
          </div>}
          <div className={css.row}>
            <small id="request-help">Review the region, currency and quantities before running. Leave out credentials and personal data.</small>
            {pending?<button type="button" className="btn" onClick={()=>controller.current?.abort()}>Cancel</button>:
              <button className="btn primary" type="submit" disabled={!input.trim() || (!!choices.length && !choice)}>Run agent</button>}
          </div>
        </div>
      </form>
      {!history.length && <small>Meridian matches requests to {architectures.length} Azure designs and fills missing quantities from the template. RTO is the target time to restore service. RPO is the maximum acceptable data loss in time.</small>}
      {pending && <div role="status" className={css.progress}><span aria-hidden="true" />{stage}…</div>}
      {error && <p className={css.alert} role="alert">{error}</p>}
      {scenario && active && !choices.length && <div className={css.scope}>
        <div className={css.row}><h3>{active.title}</h3><Link href={"/architectures/"+active.architectureId}>View reference →</Link></div>
        <div className={css.tags}>
          <span>{regionLabel(scenario.region)}</span><span>{scenario.currency}</span><span>{scenario.environment}</span>
          {scenario.quantities.circuits!=null && <span>{scenario.quantities.circuits===1?"1 circuit":scenario.quantities.circuits+" circuits"}</span>}
          {scenario.secondaryRegion && <span>{active.architectureId==="ai-rag"?"Inference":"Secondary"} · {regionLabel(scenario.secondaryRegion)}</span>}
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
          {!!warnings.length && validInputs(scenario) && <button type="button" className="btn primary" disabled={pending}
            onClick={()=>void run("Use the displayed inputs",undefined,scenario)}>Use displayed inputs</button>}
          <button className="btn" type="button" disabled={pending} onClick={()=>edit(scenario)}>Adjust fields &amp; compare</button>
        </div>
      </div>}
    </section>
    {draft && scenario && <Results key={draft.estimate.estimateRef.id} draft={draft}
      context={workspace.temporary?undefined:context} edit={()=>edit(scenario)} />}
  </>;
}

