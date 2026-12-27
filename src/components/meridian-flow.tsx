"use client";

import { useEffect, useId, useRef, useState, useSyncExternalStore, type CSSProperties } from "react";
import Link from "next/link";
import { azureCalculator, scenarios, workflow } from "@/lib/meridian-workflow";
import { useDisplayFormat, useFormatProfile } from "@/lib/display-client";
import { asCurrency } from "@/lib/cost-models/currency";
import type { CurrencyCode } from "@/lib/pricing/types";
import { demoUrl, designUrl, exampleCurrency, stepAction, walkthroughLink } from "@/lib/cost-models/walkthrough";
import type { Walkthrough } from "./meridian-library";
import { ArchitecturePicker } from "./architecture-picker";
import { FlowIcon } from "./meridian-flow-icons";
import { ServiceIcon } from "./meridian-service-icon";
import { trafficMarker, type Topology } from "./meridian-topologies";
import { Inspector, connectionName, type Selection } from "./meridian-inspector";
import styles from "./meridian-flow.module.css";

const stacked = "(max-width: 1212px)";
function subscribeToLayout(update: () => void) {
  const query = window.matchMedia(stacked);
  query.addEventListener("change", update);
  return () => query.removeEventListener("change", update);
}

type Origin = HTMLButtonElement | SVGGElement;
type MapProps = {
  graph: Topology;
  selected: Selection | null;
  onSelect: (item: Selection, source: Origin) => void;
  failover: boolean;
  compact?: boolean;
};

function Connections({ graph, selected, onSelect, compact, failover }: MapProps) {
  const marker = useId();
  return (
    <svg className={compact ? styles.small : styles.wide}
      viewBox={compact ? "0 0 400 " + graph.mobileRows * 180 : "0 0 800 400"}
      fill="none" preserveAspectRatio="none" role="group" aria-label="Traffic connections">
      <defs>
        <marker id={marker} markerWidth="11" markerHeight="11" refX="9" refY="5" orient="auto" markerUnits="userSpaceOnUse">
          <path d="M0 0 10 5 0 10 2 5Z" fill="#e8f6ff" />
        </marker>
      </defs>
      {graph.connections.map(route => {
        const { from, to, color } = route;
        const d = compact ? route.narrow : route.wide;
        const idle = graph.failover && graph.failover.routes.includes(from + "-" + to) !== failover;
        const active = !selected || selected === route ||
          ("id" in selected && (selected.id === from || selected.id === to));
        const name = connectionName(graph.nodes, route);
        return (
          <g key={from + "-" + to} data-route={from + "-" + to} stroke={color}
            data-idle={idle} aria-description={idle ? "Inactive in this scenario" : undefined}
            className={styles.route} opacity={active ? 1 : .42}
            role="button" tabIndex={0} aria-label={name.replace(" → ", " to ")} aria-pressed={selected === route}
            onClick={event => onSelect(route, event.currentTarget)}
            onKeyDown={event => {
              if (event.key !== "Enter" && event.key !== " ") return;
              event.preventDefault();
              if (!event.repeat) onSelect(route, event.currentTarget);
            }}>
            <title>{name}</title>
            <path d={d} strokeWidth="2.5" markerEnd={"url(#" + marker + ")"} />
            <path d={d} className={styles.stream} strokeLinecap="round" strokeWidth="4" />
            <path d={d} className={styles.hit} stroke="transparent" strokeWidth="28" strokeLinecap="round"
              vectorEffect="non-scaling-stroke" />
          </g>
        );
      })}
    </svg>
  );
}

function updateLink(id: string, index: number, push = false) {
  const url = new URL(window.location.href);
  url.searchParams.set("model", id);
  url.searchParams.set("step", workflow[index].id);
  url.hash = "how-it-works";
  if (push) history.pushState(null, "", url);
  else history.replaceState(null, "", url);
}

export function MeridianFlow({ models }: { models: Walkthrough[] }) {
  const first = models.find(model => model.id === "expressroute") ?? models[0];
  const [index, setIndex] = useState(0);
  const [example, setExample] = useState(first);
  const [selection, setSelection] = useState<Selection | null>(null);
  const [paused, setPaused] = useState(false);
  const [failover, setFailover] = useState(false);
  const compact = useSyncExternalStore(subscribeToLayout, () => window.matchMedia(stacked).matches, () => false);
  const origin = useRef<Origin | null>(null);
  const restoreFocus = useRef(false);
  const toolbar = useRef<HTMLDivElement>(null);
  const picker = useRef<HTMLDivElement>(null);
  const panel = useRef<HTMLElement>(null);
  const buttons = useRef<(HTMLButtonElement | null)[]>([]);
  const step = workflow[index];
  const graph = example.graph;
  const {settings} = useDisplayFormat();
  const profile = useFormatProfile();
  const [explicit,setExplicit] = useState<CurrencyCode>();
  const preferred = profile?.hasPreferences || settings.currency !== "USD";
  const currency = explicit ?? (preferred ? settings.currency : exampleCurrency(example.id) ?? settings.currency);
  const code = example.featured || preferred || explicit ? currency : undefined;
  const describe = (text:string) => text.replace(/\b(?:USD|CAD|EUR)\b/g,currency);
  const action = stepAction(step, example);
  action.href=walkthroughLink(action.href,example.id,code);
  if (step.id==="estimate" && !example.featured) {
    action.href=demoUrl(example.id,code);
    action.text=describe(action.text);
  }
  const place = describe(example.location);
  const detailId = useId();

  useEffect(() => {
    function restore() {
      const params = new URLSearchParams(window.location.search);
      setExplicit(asCurrency(params.get("currency")));
      const model = models.find(m => m.id === params.get("model"));
      setExample(model ?? first);
      setIndex(Math.max(0, workflow.findIndex(s => s.id === params.get("step"))));
      setSelection(null);
      setFailover(false);
    }
    restore();
    window.addEventListener("popstate", restore);
    return () => window.removeEventListener("popstate", restore);
  }, [first, models]);

  function selectWorkload(model: Walkthrough) {
    setSelection(null);
    setFailover(false);
    setExample(model);
    if (model.id !== example.id) updateLink(model.id, index, true);
  }

  function inspect(item: Selection, source: Origin) {
    origin.current = source;
    setSelection(selection === item ? null : item);
  }

  function diagramControl() {
    return toolbar.current?.querySelector<HTMLButtonElement>('[aria-pressed="true"]')
      ?? picker.current?.querySelector<HTMLButtonElement>('[aria-haspopup="dialog"]');
  }

  function dismiss() {
    restoreFocus.current = true;
    setSelection(null);
  }

  // Restore focus once the inspector (including the mobile dialog) closes.
  // A delayed animation frame can steal the next arrow's Enter key.
  useEffect(() => {
    if (!restoreFocus.current) return;
    restoreFocus.current = false;
    if (selection) return;
    const source = origin.current;
    if (source?.getClientRects().length) {
      source.focus({ preventScroll: true });
      source.scrollIntoView({ block: "nearest" });
    } else diagramControl()?.focus();
  }, [selection]);

  function choose(n: number, reveal = false) {
    setIndex(n);
    updateLink(example.id, n);
    setSelection(null);
    if (reveal) {
      requestAnimationFrame(() => {
        panel.current?.focus({ preventScroll: true });
        panel.current?.scrollIntoView({ block: compact ? "start" : "nearest" });
      });
    }
  }

  function showDiagram() {
    diagramControl()?.focus({ preventScroll: true });
    (example.featured ? toolbar : picker).current?.scrollIntoView({ block: "start" });
  }

  return (
    <section className={styles.flow} id="how-it-works" aria-labelledby="workflow-heading"
      onKeyDown={event => { if (event.key === "Escape" && selection && !compact && !picker.current?.contains(event.target as Node)) dismiss(); }}>
      <div className={styles.heading}>
        <div className={styles.kicker}>About Meridian</div>
        <h1 id="workflow-heading">How Meridian works</h1>
        <p>Choose an architecture and select a service or arrow to see what to cost. Compare usage in the demo, then build your sheet in{" "}
          <a href={azureCalculator} target="_blank" rel="noopener noreferrer">Azure Pricing Calculator <span aria-hidden="true">↗</span></a>
          {" "}and upload the Excel export to Meridian.</p>
      </div>
      <div className={styles.selector} ref={picker}>
        <ArchitecturePicker models={models} current={example} onChoose={selectWorkload} />
        <a className={styles.price} href={demoUrl(example.id,code)} target="_blank" rel="noopener noreferrer">
          Walk through costing <span aria-hidden="true">↗</span>
          <small>Compare usage in {currency}</small>
        </a>
      </div>
      <div className={styles.board}>
        <div className={styles.toolbar} ref={toolbar}>
          <span className={styles.quick}>Quick picks</span>
          <div className={styles.scenarios} role="group" aria-label="Example workload">
            {scenarios.map(item => (
              <button type="button" key={item.id} aria-pressed={example.id === item.id} onClick={() =>
                selectWorkload(models.find(model => model.id === item.id)!)}>{item.label}</button>
            ))}
          </div>
          <button className={styles.jump} type="button" onClick={() => choose(index, true)}>
            Costing steps <span aria-hidden="true">↓</span>
          </button>
          <span className={styles.reduced}>Reduced motion</span>
          <button type="button" className={styles.motion} onClick={() => setPaused(value => !value)}>
            <span aria-hidden="true">{paused ? "▶" : "Ⅱ"}</span> {paused ? "Resume flow" : "Pause flow"}
          </button>
        </div>
        <div className={styles.main}>
          <div className={styles.pathTitle}>
            <strong>Traffic flow</strong>
            <span>Follow the arrows from 1. Select a component to see its costs.</span>
          </div>
          {graph.failover && (
            <div className={styles.simulate} role="group" aria-label="Simulate regional availability">
              <span>Simulate routing</span>
              <button type="button" aria-pressed={!failover} onClick={() => { setFailover(false); setSelection(null); }}>
                Normal operation
              </button>
              <button type="button" aria-pressed={failover} onClick={() => { setFailover(true); setSelection(null); }}>
                Primary down
              </button>
            </div>
          )}
          <div key={example.id} role="group" aria-label={example.label + " architecture"} className={styles.map}
            data-paused={paused} style={{ "--rows": graph.mobileRows } as CSSProperties}>
            <Connections graph={graph} failover={failover} selected={selection} onSelect={inspect} />
            <Connections graph={graph} failover={failover} selected={selection} onSelect={inspect} compact />
            {graph.nodes.map((node, n) => {
              const marker = trafficMarker(node, n);
              const destinations = graph.connections.filter(c => c.from === node.id)
                .map(c => graph.nodes.find(other => other.id === c.to)?.label);
              return (
                <button key={node.id} type="button" data-service={node.id} className={styles.node}
                  style={{
                    "--x": node.wide[0] / 8 + "%", "--y": node.wide[1] / 4 + "%",
                    "--mx": node.narrow[0] / 4 + "%", "--my": node.narrow[1] / (graph.mobileRows * 180) * 100 + "%",
                  } as CSSProperties}
                  aria-pressed={selection === node}
                  data-endpoint={selection && "from" in selection && (selection.from === node.id || selection.to === node.id)}
                  aria-label={`Traffic ${marker}. ${node.label}. ${node.caption}` +
                    (destinations.length ? ". Connects to " + destinations.join(", ") : "")}
                  onClick={event => inspect(node, event.currentTarget)}>
                  <span aria-hidden="true" className={styles.expand}>{selection === node ? "−" : "+"}</span>
                  <span className={styles.number}>{marker}</span>
                  <ServiceIcon kind={node.kind} />
                  <strong>{node.label}</strong>
                  <span className={styles.caption}>{node.caption}</span>
                </button>
              );
            })}
          </div>
          {!!graph.supporting?.length && (
            <div className={styles.support} role="group" aria-label="Supporting services">
              <span>Also included in costing</span>
              {graph.supporting.map(item => (
                <button key={item.id} type="button" aria-pressed={selection === item}
                  onClick={event => inspect(item, event.currentTarget)}>
                  {item.label} <span aria-hidden="true">+</span>
                </button>
              ))}
            </div>
          )}
          <div className={styles.legend}>
            <span aria-live="polite">{failover && graph.failover ? graph.failover.summary : graph.summary}</span>
            <Link prefetch={false} href={designUrl(example.id,code)}>
              {example.featured ? "View " + example.label + " architecture" : "View full architecture"} <span aria-hidden="true">→</span></Link>
          </div>
        </div>
        <div className={styles.details} id={detailId}>
          {selection && <Inspector graph={graph} selection={selection} id={example.id} location={place} currency={currency}
            onDismiss={dismiss} onExplore={setSelection} stepNumber={index + 1} compact={compact} />}
          {(!selection || compact) && (
            <section className={styles.panel} ref={panel} tabIndex={-1} aria-label="Step details">
              <div aria-live="polite" aria-atomic="true">
                <button type="button" className={styles.toMap} onClick={showDiagram}>
                  <span aria-hidden="true">↑ </span>Back to diagram
                </button>
                <div className={styles.progress}>
                  <strong>Step {index + 1} of {workflow.length}</strong> · {step.name}
                </div>
                <div className={styles.context}>{example.label} · {place}</div>
                <h2>{step.title}</h2>
                <p>{step.detail}</p>
                <dl>
                  <div><dt>Input</dt><dd>{step.input}</dd></div>
                  <div><dt>Output</dt><dd>{step.output}</dd></div>
                </dl>
                <div className={styles.note}><strong>{describe(example.notes[step.id][0])}</strong>{describe(example.notes[step.id][1])}</div>
              </div>
              <div className={styles.actions}>
                <a href={action.href} className={step.id === "calculator" ? styles.launch : undefined}
                  target={step.id === "calculator" ? "_blank" : undefined}
                  rel={step.id === "calculator" ? "noopener noreferrer" : undefined}>
                  {action.text} <span aria-hidden="true">↗</span>
                </a>
                <div>
                  <button type="button" disabled={!index} onClick={() => choose(index - 1, true)}>Back</button>
                  <button type="button" onClick={() => choose((index + 1) % workflow.length, true)}>
                    {step.id === "plan" ? "Start over" : step.id === "baseline" ? "See plan" :
                      step.id === "estimate" ? "Build costing sheet" : step.id === "calculator" ? "Upload Excel" : "Next step"} <span aria-hidden="true">→</span>
                  </button>
                </div>
              </div>
            </section>
          )}
        </div>
        <div role="group" aria-label="Meridian workflow steps" className={styles.steps}>
          {workflow.map((item, n) => (
            <button key={item.id} type="button" data-step={item.id} ref={element => { buttons.current[n] = element; }}
              aria-current={index === n ? "step" : undefined} aria-pressed={index === n} aria-controls={detailId}
              aria-label={`Step ${n + 1}. ${item.name}. ${describe(example.notes[item.id][0])}`}
              onClick={() => choose(n, true)} onKeyDown={event => {
                const target = event.key === "ArrowRight" || event.key === "ArrowDown" ? n + 1 :
                  event.key === "ArrowLeft" || event.key === "ArrowUp" ? n - 1 :
                  event.key === "Home" ? 0 : event.key === "End" ? workflow.length - 1 : null;
                if (target === null) return;
                event.preventDefault();
                const next = Math.max(0, Math.min(target, workflow.length - 1));
                choose(next);
                buttons.current[next]?.focus();
              }}>
              <FlowIcon id={item.id} />
              <strong>{n + 1}. {item.name}</strong>
              <span>{item.id === "calculator" ? "Azure Pricing Calculator" : describe(example.notes[item.id][0])}</span>
            </button>
          ))}
        </div>
      </div>
      <p className={styles.explain}>Meridian does not deploy Azure resources.{" "}
        <Link href="/agents">Connect an MCP agent</Link> or <Link href="/agents#visual-studio">try Visual Studio</Link>.
      </p>
    </section>
  );
}
