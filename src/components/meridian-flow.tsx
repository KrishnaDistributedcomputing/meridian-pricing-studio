"use client";

import { useId, useRef, useState, type CSSProperties } from "react";
import Link from "next/link";
import { azureCalculator, scenarios, workflow, workflowTarget } from "@/lib/meridian-workflow";
import { FlowIcon } from "./meridian-flow-icons";
import { ServiceIcon } from "./meridian-service-icon";
import { topologies, type Service, type Topology } from "./meridian-topologies";
import styles from "./meridian-flow.module.css";

function Connections({ graph, selected, compact }: { graph: Topology; selected?: string; compact?: boolean }) {
  const marker = useId();
  return (
    <svg className={compact ? styles.small : styles.wide}
      viewBox={compact ? "0 0 400 " + graph.mobileRows * 180 : "0 0 800 400"}
      fill="none" preserveAspectRatio="none" aria-hidden="true">
      <defs>
        <marker id={marker} markerWidth="11" markerHeight="11" refX="9" refY="5" orient="auto" markerUnits="userSpaceOnUse">
          <path d="M0 0 10 5 0 10 2 5Z" fill="#e8f6ff" />
        </marker>
      </defs>
      {graph.connections.map(({ from, to, wide, narrow, color }) => (
        <g key={from + "-" + to} data-route={from + "-" + to} stroke={color}
          opacity={!selected || selected === from || selected === to ? 1 : .27}>
          <path d={compact ? narrow : wide} strokeWidth="2" markerEnd={"url(#" + marker + ")"} />
          <path d={compact ? narrow : wide} className={styles.stream} strokeLinecap="round" strokeWidth="4" />
        </g>
      ))}
    </svg>
  );
}

const design = workflow.findIndex(item => item.id === "design");

export function MeridianFlow() {
  const [index, setIndex] = useState(0);
  const [example, setExample] = useState(scenarios[0]);
  const [service, setService] = useState<Service | null>(null);
  const [paused, setPaused] = useState(false);
  const panel = useRef<HTMLElement>(null);
  const buttons = useRef<(HTMLButtonElement | null)[]>([]);
  const step = workflow[index];
  const graph = topologies[example.id];
  const detailId = useId();

  function choose(n: number, reveal = false, node: Service | null = null) {
    setIndex(n);
    setService(node);
    if (reveal && window.matchMedia("(max-width: 980px)").matches) {
      requestAnimationFrame(() => panel.current?.scrollIntoView({ block: "nearest" }));
    }
  }

  return (
    <section className={styles.flow} id="how-it-works" aria-labelledby="workflow-heading">
      <div className={styles.heading}>
        <div className={styles.kicker}>About Meridian</div>
        <h1 id="workflow-heading">How Meridian works</h1>
        <p>Choose an architecture and explore what drives its cost. After Meridian generates a draft, build the customer costing sheet in{" "}
          <a href={azureCalculator} target="_blank" rel="noopener noreferrer">Azure Pricing Calculator <span aria-hidden="true">↗</span></a>
          {" "}and upload the Excel export to Meridian.</p>
      </div>
      <div className={styles.board}>
        <div className={styles.main}>
          <div className={styles.toolbar}>
            <div className={styles.scenarios} role="group" aria-label="Example workload">
              {scenarios.map(item => (
                <button type="button" key={item.id} aria-pressed={example.id === item.id} onClick={() => {
                  setExample(item);
                  setService(null);
                }}>{item.label}</button>
              ))}
            </div>
            <span className={styles.reduced}>Reduced motion</span>
            <button type="button" className={styles.motion} onClick={() => setPaused(value => !value)}>
              <span aria-hidden="true">{paused ? "▶" : "Ⅱ"}</span> {paused ? "Resume flow" : "Pause flow"}
            </button>
          </div>
          <div key={example.id} role="group" aria-label={example.label + " architecture"} className={styles.map}
            data-paused={paused} style={{ "--rows": graph.mobileRows } as CSSProperties}>
            <Connections graph={graph} selected={service?.id} />
            <Connections graph={graph} selected={service?.id} compact />
            {graph.nodes.map((node, n) => {
              const destinations = graph.connections.filter(c => c.from === node.id)
                .map(c => graph.nodes.find(other => other.id === c.to)?.label);
              return (
                <button key={node.id} type="button" data-service={node.id} className={styles.node}
                  style={{
                    "--x": node.wide[0] / 8 + "%", "--y": node.wide[1] / 4 + "%",
                    "--mx": node.narrow[0] / 4 + "%", "--my": node.narrow[1] / (graph.mobileRows * 180) * 100 + "%",
                  } as CSSProperties}
                  aria-pressed={service?.id === node.id} aria-controls={detailId}
                  aria-label={`${n + 1}. ${node.label}. ${node.caption}` +
                    (destinations.length ? ". Connects to " + destinations.join(", ") : "")}
                  onClick={() => choose(design, true, service?.id === node.id ? null : node)}>
                  <span className={styles.number}>{n + 1}</span>
                  <ServiceIcon kind={node.kind} />
                  <strong>{node.label}</strong>
                  <span className={styles.caption}>{node.caption}</span>
                </button>
              );
            })}
          </div>
          <div className={styles.legend}>
            <span>{graph.summary}</span>
            <Link href={workflowTarget("design", example.id)}>View {example.label} architecture <span aria-hidden="true">→</span></Link>
          </div>
        </div>
        <section className={styles.panel} id={detailId} ref={panel} aria-label="Step details">
          <div aria-live="polite" aria-atomic="true">
            <div className={styles.progress}>Step {index + 1} of {workflow.length} <span>·</span> {example.location}</div>
            <h2>{service?.label ?? step.title}</h2>
            <p>{service?.role ?? step.detail}</p>
            {service ? <div className={styles.cost}><strong>What to cost</strong>{service.cost}</div> :
              <dl>
                <div><dt>Input</dt><dd>{step.input}</dd></div>
                <div><dt>Output</dt><dd>{step.output}</dd></div>
              </dl>}
            <div className={styles.note}><strong>{example.label}</strong>{example.notes[step.id][1]}</div>
          </div>
          <div className={styles.actions}>
            <a href={workflowTarget(step.id, example.id)} className={step.id === "calculator" ? styles.launch : undefined}
              target={step.id === "calculator" ? "_blank" : undefined}
              rel={step.id === "calculator" ? "noopener noreferrer" : undefined}>
              {step.action} <span aria-hidden="true">↗</span>
            </a>
            <div>
              <button type="button" disabled={!index} onClick={() => choose(index - 1)}>Back</button>
              <button type="button" onClick={() => choose((index + 1) % workflow.length)}>
                {step.id === "plan" ? "Start over" : step.id === "baseline" ? "See plan" :
                  step.id === "estimate" ? "Build costing sheet" : step.id === "calculator" ? "Upload Excel" : "Next step"} <span aria-hidden="true">→</span>
              </button>
            </div>
          </div>
        </section>
        <div role="group" aria-label="Meridian workflow steps" className={styles.steps}>
          {workflow.map((item, n) => (
            <button key={item.id} type="button" data-step={item.id} ref={element => { buttons.current[n] = element; }}
              aria-pressed={index === n} aria-controls={detailId}
              aria-label={`Step ${n + 1}. ${item.name}. ${example.notes[item.id][0]}`}
              onClick={() => choose(n, true)} onKeyDown={event => {
                const target = event.key === "ArrowRight" || event.key === "ArrowDown" ? n + 1 :
                  event.key === "ArrowLeft" || event.key === "ArrowUp" ? n - 1 :
                  event.key === "Home" ? 0 : event.key === "End" ? workflow.length - 1 : null;
                if (target === null) return;
                event.preventDefault();
                const next = (target + workflow.length) % workflow.length;
                choose(next);
                buttons.current[next]?.focus();
              }}>
              <FlowIcon id={item.id} />
              <strong>{n + 1}. {item.name}</strong>
              <span>{item.id === "calculator" ? "Azure Pricing Calculator" : example.notes[item.id][0]}</span>
            </button>
          ))}
        </div>
      </div>
      <p className={styles.explain}>Select a component to inspect its cost or follow the seven steps. Meridian does not deploy Azure resources.{" "}
        <Link href="/agents">Connect an MCP agent</Link> or <Link href="/agents#visual-studio">try Visual Studio</Link>.
      </p>
    </section>
  );
}
