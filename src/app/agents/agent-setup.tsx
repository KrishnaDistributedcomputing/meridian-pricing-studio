"use client";

import { useEffect, useRef, useState } from "react";
import { planningExamples, type PlanningExample } from "@/app/(studio)/assistant/examples";
import { azureCalculator } from "@/lib/meridian-workflow";
import { regionLabel } from "@/lib/azure/regions";
import { checkedPlan, sampleArguments } from "./sample-plan";
import styles from "./agents.module.css";

type Setup = { endpoint: string; tools: string[] };

const version = "2025-11-25";
const checks = ["Initialize", "List tools", "Read ExpressRoute"];

function client(signal: AbortSignal) {
  return async function post(method: string, params: object, id?: number) {
    const response = await fetch("/mcp/public", {
      method: "POST", mode: "same-origin", credentials: "omit", cache: "no-store", redirect: "error", signal,
      headers: {
        "Content-Type": "application/json", Accept: "application/json, text/event-stream",
        ...(method !== "initialize" && { "MCP-Protocol-Version": version }),
      },
      body: JSON.stringify({ jsonrpc: "2.0", id, method, params }),
    });
    if (response.status === 429) throw new Error("Too many requests. Wait a minute before retrying.");
    if (response.status === 503) throw new Error("The public service is unavailable. Try again later.");
    if (!response.ok) throw new Error("The server returned HTTP " + response.status + ". Try again later.");
    if (id === undefined) {
      if (response.status !== 202) throw new Error("The initialization notification was not accepted.");
      return;
    }
    const data = await response.json().catch(() => null);
    if (data?.jsonrpc !== "2.0" || data.id !== id || data.error || !data.result || data.result.isError) {
      throw new Error("The server did not return a successful MCP result. Retry the check.");
    }
    return data.result;
  };
}

async function initialize(signal: AbortSignal) {
  const post = client(signal);
  const hello = await post("initialize", { protocolVersion: version, capabilities: {},
    clientInfo: { name: "meridian-connection-check", version: "1.0" } }, 1);
  if (hello.protocolVersion !== version || !hello.capabilities?.tools) {
    throw new Error("The server did not confirm the expected protocol and tool support.");
  }
  await post("notifications/initialized", {});
  return post;
}

async function checkServer(expected: string[], progress: (step: number) => void, signal: AbortSignal) {
  progress(0);
  const post = await initialize(signal);
  progress(1);
  const catalog = await post("tools/list", {}, 2);
  if (!Array.isArray(catalog.tools) || catalog.tools.length !== expected.length ||
      !expected.every(name => catalog.tools.some((t: { name?: string }) => t?.name === name))) {
    throw new Error("The public tool list has changed. Refresh this page and test again.");
  }
  progress(2);
  const read = await post("tools/call", { name: "architecture_get", arguments: { architectureId: "expressroute" } }, 3);
  const design = read.structuredContent;
  if (design?.architectureId !== "expressroute" || !Array.isArray(design.components) || !design.components.length) {
    throw new Error("The ExpressRoute reference design was unavailable. Retry the check.");
  }
}

function SamplePlan({ example }: { example: PlanningExample }) {
  const request = sampleArguments(example);
  const args = JSON.stringify(request, null, 2);
  const [plan, setPlan] = useState<ReturnType<typeof checkedPlan>>();
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const inFlight = useRef<AbortController | null>(null);
  useEffect(() => () => inFlight.current?.abort(), []);
  async function run() {
    if (inFlight.current) return;
    setBusy(true);
    setError("");
    setPlan(undefined);
    const controller = inFlight.current = new AbortController();
    const timer = window.setTimeout(() => controller.abort(), 90000);
    try {
      const post = await initialize(controller.signal);
      const result = await post("tools/call", { name: "plan_workload", arguments: request }, 2);
      setPlan(checkedPlan(result.structuredContent, example));
    } catch (cause) {
      setError(controller.signal.aborted ? "The example timed out. Try again." :
        cause instanceof Error && !(cause instanceof TypeError) ? cause.message : "Could not retrieve the sample plan.");
    } finally {
      window.clearTimeout(timer);
      inFlight.current = null;
      setBusy(false);
    }
  }
  const money = (value: string | null) => value === null ? "Price unavailable" : Number(value) === 0 ? "No additional charge" :
    (Number(value) < .01 ? "Under " + example.currency + " 0.01" :
      example.currency + " " + Number(value).toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 }));
  const s = plan?.summary;
  const complete = plan?.coverage === "complete";
  const monthly = complete ? s?.totals.monthly : s?.pricedSubtotal;
  return <>
    <blockquote>{example.prompt}</blockquote>
    <div className={styles.test}>
      <button type="button" className={styles.run} onClick={run} disabled={busy}>
        {busy ? "Checking prices…" : "Run sample plan"}
      </button>
      <Copy label="Copy prompt" value={example.prompt} />
      <a className={styles.link} href={"/assistant?example=" + example.id}>Open in Ask Meridian <span aria-hidden="true">→</span></a>
    </div>
    {error && <p className={styles.problem} role="alert">{error}</p>}
    {plan && s && <section className={styles.sample} aria-label="Sample results">
      <div role="status">
        <strong>Sample plan ready</strong> · {s.componentCount} components · {s.flowCount} flows · {s.steps.length} steps · Readiness {s.readiness}
        <p>{monthly && Number(monthly) > 0 ?
          <><b>{complete ? "Monthly estimate" : "Priced subtotal"} · {money(monthly)}</b>
            {complete && <> · {money(s.totals.annual)} annual · Upfront {money(s.totals.upfront)}</>}</> :
          "No verified positive monthly amount."}</p>
      </div>
      {!complete && <p className={styles.gap}>Full total unavailable. {example.id === "expressroute" && "Carrier quotes are missing. "}
        {plan.coverage === "unavailable" ? "Check the region and retry the rate lookup." : "Resolve the pricing gaps before quoting."}</p>}
      {!!plan.warnings.length && <ul>{plan.warnings.map((w, i) => <li key={i}>{w}</li>)}</ul>}
      <details>
        <summary>Review {s.lines.length} cost lines and deployment steps</summary>
        {s.lines.length > 0 ? <ul className={styles.charges}>{s.lines.map(l => <li key={l.lineId}>
          <div>{l.service} · {l.sku}<small>{l.meter} · {regionLabel(l.region)} · {l.status} · {l.asOf.slice(0, 10)}</small></div>
          <b>{money(l.monthly)}{Number(l.monthly) > 0 && "/mo"}
            {Number(l.upfront) > 0 && <small>Upfront {money(l.upfront)}</small>}</b>
        </li>)}</ul> : <p>The rate lookup returned no priced lines. Deployment steps are still available.</p>}
        {s.defaultsUsed.length > 0 && <p>Template defaults · {s.defaultsUsed.map(k => k + " = " + s.quantities[k]).join(", ")}</p>}
        {plan.exclusions.map((x, i) => <p key={i}>{x}</p>)}
        <h3>Deployment sequence</h3>
        <ol>{s.steps.map(item => <li key={item.stepId}>{item.phase} · {item.ownerRole}</li>)}</ol>
        {s.blockers.map((message, i) => <p key={i}>{message}</p>)}
      </details>
      <h3>Build the customer costing sheet</h3>
      <p>Use the draft as a checklist. Add the services manually in{" "}
        <a href={azureCalculator} target="_blank" rel="noopener noreferrer">Azure Pricing Calculator <span aria-hidden="true">↗</span></a>.
        Match the SKUs, region, usage, currency and agreement. Check monthly and upfront costs, then select Export.</p>
      <p>In <a href="/estimates">Calculator estimates</a>, choose Upload calculator export and save the Excel workbook.</p>
    </section>}
    <details className={styles.example}>
      <summary>View plan_workload arguments</summary>
      <pre className={styles.snippet}><code>{args}</code></pre>
      <Copy label="Copy arguments" value={args} />
      <p>Other inputs use the architecture defaults. Omit <code>section</code> in your MCP client for the full design, costs, rollback and readiness checks.</p>
    </details>
  </>;
}

function ExampleGallery() {
  const [example, select] = useState(planningExamples[0]);
  useEffect(() => {
    // Only a known public preset can be selected. A link never runs a plan.
    const id = new URLSearchParams(window.location.search).get("example");
    const match = planningExamples.find(item => item.id === id);
    if (match) select(match);
  }, []);
  return <section className={styles.card + " " + styles.gallery} aria-labelledby="examples">
    <h2 id="examples">Try a workload plan</h2>
    <p>Run a public example without signing in. Review monthly costs, deployment steps and gaps. Nothing is saved or deployed.</p>
    <div className={styles.switches} role="group" aria-label="Workload examples">
      {planningExamples.map(item => <button type="button" key={item.id} aria-pressed={example.id === item.id}
        onClick={() => select(item)}>{item.label}</button>)}
    </div>
    <div className={styles.scenario}>
      <div className={styles.inputs}>
        <strong>{regionLabel(example.region)}{example.secondaryRegion && " + " + regionLabel(example.secondaryRegion)} · {example.currency}</strong>
        <p>Recovery time (RTO) · {example.rtoMinutes} min<br />Data loss window (RPO) · {example.rpoMinutes} min</p>
      </div>
      <div><strong>What to check</strong><p>{example.id === "expressroute" ?
        "Request a carrier quote for each circuit. Check that the two paths use separate sites and price regional recovery separately." : example.hint}</p></div>
    </div>
    <a className={styles.link} href={"/architectures/" + example.id}>Explore the {example.label} architecture <span aria-hidden="true">→</span></a>
    <SamplePlan key={example.id} example={example} />
  </section>;
}

function ConnectionCheck({ tools }: Pick<Setup, "tools">) {
  const [ready, setReady] = useState(false);
  const [step, setStep] = useState(-1);
  const [error, setError] = useState("");
  const active = useRef<AbortController | null>(null);
  const success = step === checks.length;
  const checking = step >= 0 && !error && !success;
  useEffect(() => {
    setReady(true);
    return () => active.current?.abort();
  }, []);

  async function test() {
    if (active.current) return;
    setError("");
    const controller = active.current = new AbortController();
    const timer = window.setTimeout(() => controller.abort(), 25000);
    try {
      await checkServer(tools, setStep, controller.signal);
      setStep(checks.length);
    } catch (cause) {
      setError(controller.signal.aborted ? "The check timed out. Try again." :
        cause instanceof Error && !(cause instanceof TypeError) ? cause.message : "Unable to reach the public server. Check your connection and retry.");
    } finally {
      window.clearTimeout(timer);
      active.current = null;
    }
  }
  return (
    <div className={styles.test}>
      <button type="button" className={styles.testButton} disabled={!ready || checking} onClick={test}>
        {checking ? "Testing…" : "Test connection"}
      </button>
      <div role="status" aria-live="polite" aria-atomic="true" className={styles.status}>
        {error ? <strong>{checks[step]} failed. {error}</strong> :
          success ? <><strong>Connection verified.</strong> This browser listed all {tools.length} tools and read the ExpressRoute design. Run a sample to check pricing and planning.</> :
          checking ? "Step " + (step + 1) + " of " + checks.length + " · " + checks[step] + "…" :
          "Test this site’s MCP server with a public ExpressRoute lookup. No sign-in required."}
      </div>
    </div>
  );
}

function Copy({ label, value }: { label: string; value: string }) {
  const [message, setMessage] = useState("");
  const timer = useRef<number | undefined>(undefined);
  useEffect(() => () => window.clearTimeout(timer.current), []);
  async function copy() {
    try {
      await navigator.clipboard.writeText(value);
      setMessage("Copied");
    } catch {
      setMessage("Select and copy the text manually.");
    }
    window.clearTimeout(timer.current);
    timer.current = window.setTimeout(() => setMessage(""), 3500);
  }
  return (
    <button className={styles.copy} type="button" onClick={copy} aria-label={label}>
      <svg width="16" height="16" viewBox="0 0 18 18" fill="none" stroke="currentColor" strokeWidth="1.5" aria-hidden="true">
        <rect x="6.25" y="6.25" width="9.75" height="9.75" rx="1.6" />
        <path d="M11.5 4V3.5Q11.5 2 10 2H3.5Q2 2 2 3.5V10Q2 11.5 3.5 11.5H4" />
      </svg>
      <span aria-live="polite">{message || label}</span>
    </button>
  );
}

const prompts = [
  ["Estimate", "Use Meridian to price a two-circuit ExpressRoute design in East US in USD. Check the default quantities with me. Separate the Azure subtotal from carrier charges and flag any missing prices."],
  ["Design", "Use Meridian to find a virtual desktop architecture for 100 users in Canada Central. Write a numbered design showing sign-in, trust boundaries, profile storage and failover. List what still needs confirmation."],
  ["Plan", "Use Meridian’s plan_workload for ExpressRoute in East US in USD. Draft a deployment plan with owners, dependencies, tests, stop conditions and rollback. Keep deployment blocked until the evidence is reviewed."],
];

export function AgentSetup({ endpoint, tools }: Setup) {
  const clients = [
    { name: "VS Code", guide: "https://code.visualstudio.com/docs/agents/reference/mcp-configuration",
      note: <>For Copilot, add the <code>meridian</code> entry to <code>mcpServers</code> in <code>~/.copilot/mcp-config.json</code> or your workspace’s <code>.mcp.json</code>. Preserve existing entries.</>,
      setup: JSON.stringify({ mcpServers: { meridian: { type: "http", url: endpoint, tools } } }, null, 2) },
    { name: "Visual Studio", guide: "https://learn.microsoft.com/en-us/visualstudio/ide/mcp-servers",
      note: <>For Visual Studio Copilot, merge the <code>meridian</code> entry into <code>servers</code> in your solution’s <code>.mcp.json</code>. The <a href="#visual-studio">standalone planner</a> works without Copilot.</>,
      setup: JSON.stringify({ servers: { meridian: { type: "http", url: endpoint } } }, null, 2) },
    { name: "Codex", guide: "https://developers.openai.com/codex/mcp/",
      note: <>Run this in the Codex CLI environment. Check the configured servers with <code>codex mcp list</code>.</>,
      setup: "codex mcp add meridian --url " + endpoint },
    { name: "Claude Code", guide: "https://code.claude.com/docs/en/mcp",
      note: <>Run this in your project directory. Check the connection with <code>claude mcp get meridian</code>.</>,
      setup: "claude mcp add --transport http meridian " + endpoint },
  ];
  const [clientIndex, setClientIndex] = useState(0);
  const [example, setExample] = useState(0);
  const client = clients[clientIndex];
  return (
    <>
      <section className={styles.connection} aria-labelledby="endpoint">
        <div className={styles.row}>
          <h2 id="endpoint">Public server URL</h2>
          <span>Streamable HTTP · No authentication</span>
        </div>
        <div className={styles.endpoint}>
          <code>{endpoint}</code>
          <Copy value={endpoint} label="Copy URL" />
        </div>
        <ConnectionCheck tools={tools} />
        <p className={styles.warning}>Use public workload details only. Keep customer data, workbooks and credentials out of requests.
          This server cannot read saved estimates, save drafts or deploy resources.</p>
      </section>
      <ExampleGallery />
      <div className={styles.columns}>
        <section className={styles.card} aria-labelledby="client">
          <h2 id="client"><span>1</span> Add Meridian to your client</h2>
          <div className={styles.switches} role="group" aria-label="MCP client">
            {clients.map(({ name }, i) => <button type="button" key={name} aria-pressed={clientIndex === i}
              onClick={() => setClientIndex(i)}>{name}</button>)}
          </div>
          <p>{client.note}</p>
          <pre className={styles.snippet}><code>{client.setup}</code></pre>
          <div className={styles.row}>
            <Copy key={client.name} value={client.setup} label="Copy setup" />
            <a href={client.guide}>{client.name} documentation</a>
          </div>
        </section>
        <section className={styles.card} aria-labelledby="prompts">
          <h2 id="prompts"><span>2</span> Give your agent a task</h2>
          <div className={styles.switches} role="group" aria-label="Example task">
            {prompts.map(([title], i) => <button type="button" key={title} aria-pressed={example === i}
              onClick={() => setExample(i)}>{title}</button>)}
          </div>
          <p>Paste the prompt into your connected client and review any tool requests before approving them.</p>
          <blockquote>{prompts[example][1]}</blockquote>
          <Copy key={example} value={prompts[example][1]} label="Copy task" />
        </section>
      </div>
    </>
  );
}
