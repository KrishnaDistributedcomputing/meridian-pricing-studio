"use client";

import { useEffect, useId, useRef, useState } from "react";
import Link from "next/link";
import { scenarios, workflow, workflowTarget } from "@/lib/meridian-workflow";
import { FlowIcon } from "./meridian-flow-icons";
import styles from "./meridian-flow.module.css";

// The customer price check and deployment plan branch from the same draft.
// End each line at the edge of the target, so the arrowhead stays clear of its label.
const links = [
  [1, 2, "M180 80 H216", "M180 75 H216"],
  [2, 3, "M380 80 H416", "M300 142 V174"],
  [3, 4, "M580 80 H616", "M220 235 H184"],
  [4, 5, "M700 156 V180 Q700 196 684 196 H316 Q300 196 300 212 V232", "M100 302 V334"],
  [5, 6, "M220 296 H184", "M100 462 V494"],
  [4, 7, "M700 156 V232", "M100 302 V307 Q100 320 113 320 H287 Q300 320 300 333 V334"],
] as const;

function Connectors({ active, compact }: { active: number; compact: boolean }) {
  const marker = useId();
  return (
    <svg className={compact ? styles.small : styles.wide} viewBox={compact ? "0 0 400 640" : "0 0 800 400"}
      fill="none" preserveAspectRatio="none" aria-hidden="true">
      <defs>
        <marker id={marker} markerWidth="10" markerHeight="10" refX="8" refY="5" orient="auto" markerUnits="userSpaceOnUse">
          <path d="M0 0 10 5 0 10 2 5Z" fill="#d7eeff" />
        </marker>
      </defs>
      {links.map(([from, to, wide, narrow]) => (
        <g key={to} className={active === from || active === to ? styles.lit : undefined}
          stroke={to === 7 ? "#ff9eb2" : to > 4 ? "#94efc2" : "#7cc8fd"}>
          <path d={compact ? narrow : wide} strokeWidth="2" markerEnd={"url(#" + marker + ")"} />
          <path d={compact ? narrow : wide} className={styles.stream} strokeLinecap="round" strokeWidth="4" />
        </g>
      ))}
    </svg>
  );
}

export function MeridianFlow() {
  const [index, setIndex] = useState(0);
  const [example, setExample] = useState(scenarios[0]);
  const [paused, setPaused] = useState(false);
  const [reduced, setReduced] = useState(false);
  const panel = useRef<HTMLElement>(null);
  const buttons = useRef<(HTMLButtonElement | null)[]>([]);
  const step = workflow[index];
  const href = workflowTarget(step.id, example.id);
  const detailId = useId();

  useEffect(() => {
    const media = window.matchMedia("(prefers-reduced-motion: reduce)");
    const update = () => setReduced(media.matches);
    update();
    media.addEventListener("change", update);
    return () => media.removeEventListener("change", update);
  }, []);

  function choose(n: number, reveal = false) {
    setIndex(n);
    if (reveal && window.matchMedia("(max-width: 980px)").matches) {
      requestAnimationFrame(() => panel.current?.scrollIntoView({ block: "nearest" }));
    }
  }

  return (
    <section className={styles.flow} id="how-it-works" aria-labelledby="workflow-heading">
      <div className={styles.heading}>
        <div className={styles.kicker}>About Meridian</div>
        <h1 id="workflow-heading">How Meridian works</h1>
        <p>Follow an Azure workload from design to a customer estimate and a deployment plan. Choose an example, then select a numbered step.</p>
      </div>
      <div className={styles.board}>
        <div className={styles.main}>
          <div className={styles.toolbar}>
            <div className={styles.scenarios} role="group" aria-label="Example workload">
              {scenarios.map(item => (
                <button type="button" key={item.id} aria-pressed={example.id === item.id} onClick={() => setExample(item)}>
                  {item.label}
                </button>
              ))}
            </div>
            {reduced ? <span className={styles.motion}>Reduced motion</span> :
              <button type="button" className={styles.motion} onClick={() => setPaused(value => !value)}>
                <span aria-hidden="true">{paused ? "▶" : "Ⅱ"}</span> {paused ? "Resume flow" : "Pause flow"}
              </button>}
          </div>
          <div role="group" aria-label="Meridian workflow steps" className={styles.map} data-paused={paused || reduced}>
            <Connectors active={index + 1} compact={false} />
            <Connectors active={index + 1} compact />
            {workflow.map((item, n) => (
              <button key={item.id} type="button" data-step={item.id} className={styles.node}
                ref={element => { buttons.current[n] = element; }}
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
                <span className={styles.number}>{n + 1}</span>
                <FlowIcon id={item.id} />
                <strong>{item.name}</strong>
                <span className={styles.caption}>{example.notes[item.id][0]}</span>
              </button>
            ))}
            <div className={styles.parallel} aria-hidden="true"><span>In parallel</span></div>
          </div>
          <div className={styles.legend}>
            <span>Meridian pricing</span><span>Customer review</span><span>Deployment planning</span>
          </div>
        </div>
        <section className={styles.panel} id={detailId} ref={panel} aria-label="Step details">
          <div aria-live="polite" aria-atomic="true">
            <div className={styles.progress}>Step {index + 1} of {workflow.length} <span>·</span> {example.location}</div>
            <h2>{step.title}</h2>
            <p>{step.detail}</p>
            <dl>
              <div><dt>Input</dt><dd>{step.input}</dd></div>
              <div><dt>Output</dt><dd>{step.output}</dd></div>
            </dl>
            <div className={styles.note}><strong>{example.label}</strong>{example.notes[step.id][1]}</div>
          </div>
          <div className={styles.actions}>
            <a href={href}>{step.action} <span aria-hidden="true">↗</span></a>
            <div>
              <button type="button" disabled={!index} onClick={() => choose(index - 1)}>Back</button>
              <button type="button" onClick={() => choose((index + 1) % workflow.length)}>
                {index === workflow.length - 1 ? "Start over" : index === 5 ? "See plan" : "Next step"} <span aria-hidden="true">→</span>
              </button>
            </div>
          </div>
        </section>
      </div>
      <p className={styles.explain}>After step 4, verify pricing in steps 5 and 6 or review the rollout in step 7. Meridian does not deploy Azure resources.{" "}
        <Link href="/agents">Connect an MCP agent</Link> or <Link href="/agents#visual-studio">try Visual Studio</Link>.
      </p>
    </section>
  );
}
