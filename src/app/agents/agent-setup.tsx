"use client";

import { useEffect, useRef, useState } from "react";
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

async function checkServer(expected: string[], progress: (step: number) => void, signal: AbortSignal) {
  const post = client(signal);
  progress(0);
  const hello = await post("initialize", { protocolVersion: version, capabilities: {},
    clientInfo: { name: "meridian-connection-check", version: "1.0" } }, 1);
  if (hello.protocolVersion !== version || !hello.capabilities?.tools) {
    throw new Error("The server did not confirm the expected protocol and tool support.");
  }
  await post("notifications/initialized", {});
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

const sample = { architectureId: "expressroute", region: "eastus", currency: "USD",
  quantities: { circuits: 2 }, rtoMinutes: 120, rpoMinutes: 15, section: "summary" };
type Summary = {
  warnings: string[]; pricedSubtotal: string | null;
  lines: { lineId: string; service: string; sku: string; monthly: string | null; asOf: string; status: string }[];
  componentCount: number; flowCount: number;
  steps: { phase: string; ownerRole: string }[]; readiness: string; blockers: string[];
};

function SamplePlan() {
  const [plan, setPlan] = useState<Summary>();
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
      const result = await client(controller.signal)("tools/call", { name: "plan_workload", arguments: sample }, 4);
      const data = result.structuredContent;
      if (data?.executionEnabled !== false || data.architectureId !== sample.architectureId ||
          !Array.isArray(data.summary?.lines) || !Array.isArray(data.summary?.steps)) {
        throw new Error("The server returned an incomplete plan. Run the check again.");
      }
      setPlan({ ...data.summary, warnings: data.warnings ?? [] });
    } catch (cause) {
      setError(controller.signal.aborted ? "The example timed out. Try again." :
        cause instanceof Error && !(cause instanceof TypeError) ? cause.message : "Could not retrieve the sample plan.");
    } finally {
      window.clearTimeout(timer);
      inFlight.current = null;
      setBusy(false);
    }
  }
  const money = (value: string | null) => value === null ? "Price unavailable" :
    Number(value) <= 0 ? "No additional charge" : Number(value) < .01 ? "Under USD 0.01" :
    "USD " + Number(value).toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  return <div className={styles.sample}>
    <div className={styles.test}>
      <button type="button" className={styles.testButton} onClick={run} disabled={busy}>
        {busy ? "Checking prices…" : "Run sample plan"}
      </button>
      <span>ExpressRoute · 2 circuits · East US · USD · RTO 2 h · RPO 15 min</span>
    </div>
    {error && <p role="alert">{error}</p>}
    {plan && <>
      <div role="status">
        <strong>Sample plan ready</strong> · {plan.componentCount} components · {plan.flowCount} flows · {plan.steps.length} steps · Readiness {plan.readiness}
        <p>{Number(plan.pricedSubtotal) > 0 ? "Priced subtotal " + money(plan.pricedSubtotal) + "/month." : "No verified positive subtotal."} Carrier quotes are missing. A complete budget needs those costs.</p>
      </div>
      <details>
        <summary>Review {plan.lines.length} cost lines and deployment steps</summary>
        <ul>{plan.lines.map(line => <li key={line.lineId}>{line.service} · {line.sku} · {money(line.monthly)}
          {line.monthly != null && <small> · {line.status} · {line.asOf.slice(0, 10)}</small>}</li>)}</ul>
        <ol>{plan.steps.map((item, i) => <li key={i}>{item.phase} · {item.ownerRole}</li>)}</ol>
        {plan.warnings.map((message, i) => <p key={"rate-" + i}>{message}</p>)}
        {plan.blockers.map((message, i) => <p key={i}>{message}</p>)}
      </details>
    </>}
  </div>;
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
    <><div className={styles.test}>
      <button type="button" className={styles.testButton} disabled={!ready || checking} onClick={test}>
        {checking ? "Testing…" : "Test connection"}
      </button>
      <div role="status" aria-live="polite" aria-atomic="true" className={styles.status}>
        {error ? <strong>{checks[step]} failed. {error}</strong> :
          success ? <><strong>Connection verified.</strong> This browser listed all {tools.length} tools and read the ExpressRoute design. Run a sample to check pricing and planning.</> :
          checking ? "Step " + (step + 1) + " of " + checks.length + " · " + checks[step] + "…" :
          "Test this site’s MCP server with a public ExpressRoute lookup. No sign-in required."}
      </div>
    </div>{success && !error && <SamplePlan />}</>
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
          <Copy key={example} value={prompts[example][1]} label="Copy prompt" />
          <details className={styles.example}>
            <summary>Example plan_workload arguments</summary>
            <pre className={styles.snippet}><code>{JSON.stringify(sample, null, 2)}</code></pre>
          </details>
        </section>
      </div>
    </>
  );
}
