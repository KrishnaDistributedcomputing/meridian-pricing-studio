"use client";

import { useLayoutEffect, useRef, useState, type CSSProperties } from "react";
import Link from "next/link";
import { useDisplayFormat } from "@/lib/display-client";
import type { StartingModel } from "@/lib/cost-models/types";
import { apiUsage, defaultApiProfile } from "@/lib/cost-models/serverless";
import { snapshotDay } from "@/lib/architecture/snapshot";
import { chargeLabel } from "@/lib/architecture/charge-label";
import { useStartingCurrency, useStartingQuotes } from "./starting-quotes";
import type { Component } from "@/lib/architecture/types";
import { trafficRoutes } from "@/lib/architecture/routes";
import { FlowArrow, useFlowMotion } from "./flow-motion";
import s from "./landing.module.css";

// The sample uses the same dependency tree and retail quote as the design library.
// Coordinates mark platform centres in the 600 × 336 diagram.
const layout = [
  { x: 104, y: 75, tint: "#42dbec" },
  { x: 300, y: 75, tint: "#58b7ff" },
  { x: 496, y: 75, tint: "#a998ff" },
  { x: 496, y: 244, tint: "#44e2c1" },
  { x: 104, y: 244, tint: "#7bb4ff" },
  { x: 300, y: 244, tint: "#ffbc81" },
];

const defaultSize = { width: 600, height: 336, icon: 114, labelWidth: 112, labelBottom: 76 };

// Follow the transaction, not the cost tree. A caller can appear again on
// the return leg, while diagnostics and host storage are side branches.
const request = trafficRoutes["serverless-api"];
const visits = [
  { node: "source" as const, returning: false },
  ...request.steps.flatMap(({ node, via }) => [
    ...(via === undefined ? [] : [{ node: via, returning: true }]),
    { node, returning: false },
  ]),
];

// Connect the visible faces of each platform. The middle service's label sits
// below its icon, so the lower branches must clear it even when the text wraps.
function linkPath(parent: number, child: number, size: typeof defaultSize, reverse: boolean) {
  const { width, height, icon, labelWidth, labelBottom } = size;
  const scale = icon / 118;
  const point = (i: number) => ({ x: layout[i].x * width / 600, y: layout[i].y * height / 336 });
  const a = point(parent), b = point(child);
  const side = Math.sign(b.x - a.x);
  const line = (start: string, end: string) => reverse ? `M${end} L${start}` : `M${start} L${end}`;
  if (a.y === b.y) {
    const dx = side * (53 * scale + 3);
    const y = a.y + 9.5 * scale;
    return line(`${a.x + dx} ${y}`, `${b.x - dx} ${y}`);
  }
  if (!side) return line(`${a.x} ${a.y + labelBottom + 4}`, `${b.x} ${b.y - 38.5 * scale - 4}`);
  const start = `${a.x + side * 44 * scale} ${a.y + 22 * scale}`;
  const end = `${b.x - side * (27 * scale + 4)} ${b.y - 20 * scale}`;
  const bend = `${a.x + side * (labelWidth / 2 + 26)} ${a.y + 23 * scale}`;
  const approach = `${b.x - side * 65 * scale} ${b.y - 47 * scale}`;
  return reverse ? `M${end} C${approach} ${bend} ${start}` : `M${start} C${bend} ${approach} ${end}`;
}

const icons = [
  <path key="gateway" d="m-8-24-9 9 9 9m16-18 9 9-9 9M4-29-4-1" />,
  <path key="function" d="M-3-37h16L2-21h13L-8 3l6-18h-12z" fill="#ffdf81" stroke="#ffdf81" />,
  <g key="events"><path d="M0-28v26M-6-21v12M6-21v12M-12-26v22M12-26v22M-18-18v6M18-18v6" /></g>,
  <g key="data"><ellipse cy="-25" rx="14" ry="5" /><path d="M-14-25v20c0 7 28 7 28 0v-20M-14-15c0 7 28 7 28 0" /></g>,
  <path key="logs" d="M-16-28V-1H16M-9-8v-6m8 6v-15M7-8v-9M15-8v-21" />,
  <path key="blob" d="M-15-30H15V0H-15ZM-15-18H15M-9-24H-6M-9-8H-6" />,
];

function Platform({ index }: { index: number }) {
  return (
    <svg viewBox="-59 -53 118 91" aria-hidden="true">
      <path d="M-53 2v9L0 36l53-25V2L0-22z" fill="#071c40" stroke="currentColor" strokeOpacity=".65" />
      <path d="M-53 2 0 27 53 2 0-23z" fill="#143762" stroke="currentColor" strokeWidth="1.6" />
      <path d="M-43 2 0 22 43 2 0-18z" fill="currentColor" opacity=".24" />
      <path d="M-53 6 0 31 53 6" fill="none" stroke="currentColor" strokeOpacity=".8" />
      <path d="M-27-32 0-46l27 14v33L0 15-27 1z" fill="#0d2647" stroke="currentColor" strokeOpacity=".55"/>
      <path d="M-27-32 0-46l27 14v33L0 15-27 1z" fill="currentColor" fillOpacity=".36" />
      <path d="M-27-32 0-46l27 14L0-18z" fill="currentColor" fillOpacity=".41" />
      <path d="M0-18 27-32V1L0 15z" fill="#001946" fillOpacity=".36" />
      <g fill="none" stroke="white" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round">{icons[index]}</g>
    </svg>
  );
}

export function LandingDiagram({ title, nodes, order }: { title: string; nodes: Component[]; order: StartingModel[] }) {
  const { money, date } = useDisplayFormat();
  const { currency, query } = useStartingCurrency();
  const { results } = useStartingQuotes(order, undefined, currency);
  const result = results["serverless-api"];
  const quote = result?.quote;
  const snapshot = !quote && currency === "USD";
  const price = (amount: number) => quote || snapshot ? chargeLabel(amount, currency, money, "Included")
    : result?.error ? "Unavailable" : "Pricing…";
  const prices = new Map(quote?.lines.map(line => [line.architectureRole, line.monthly]));
  const charges = nodes.map(node => node[3].map((role, i) => quote ? prices.get(role)! : node[4][i]));
  const [playing, toggle] = useFlowMotion();
  const diagram = useRef<HTMLDivElement>(null);
  const [size, setSize] = useState(defaultSize);
  useLayoutEffect(() => {
    const chart = diagram.current!;
    const hub = chart.querySelector<HTMLElement>('[data-node="1"]');
    const label = hub?.querySelector<HTMLElement>("[data-service-label]");
    if (!hub || !label) return;
    function measure() {
      if (!hub || !label || !chart.clientWidth) return;
      setSize({ width: chart.clientWidth, height: chart.clientHeight, icon: hub.offsetWidth,
        labelWidth: label.offsetWidth, labelBottom: label.offsetTop + label.offsetHeight - hub.offsetHeight / 2 });
    }
    measure();
    const observer = new ResizeObserver(measure);
    [chart, hub, label].forEach(element => observer.observe(element));
    return () => observer.disconnect();
  }, []);
  const [selected, select] = useState<number | null>(null);
  const amounts = charges.map(items => items.reduce((sum, cost) => sum + cost, 0));
  const total = amounts.reduce((sum, cost) => sum + cost, 0);
  return (
    <figure className={s.sample}>
      <figcaption>
        <span><strong>{title}</strong>{snapshot ? `${date(snapshotDay("serverless-api"))} snapshot` : "Azure retail"} · {apiUsage(defaultApiProfile.values).callsM}M calls/mo · {currency}</span>
        <strong>{price(total)}</strong>
      </figcaption>
      <div ref={diagram} className={s.diagram} role="group" aria-label="Select a service to inspect its costs">
        <svg viewBox={`0 0 ${size.width} ${size.height}`} preserveAspectRatio="none" className={s.edges} aria-hidden="true">
          {nodes.map((node, i) => {
            const parent = node[2], reverse = !!node[7];
            if (parent < 0) return null;
            const { tint } = layout[i];
            const d = linkPath(parent, i, size, reverse);
            return <g key={i} opacity={selected === null || selected === i || selected === parent ? 1 : 0.4}
              data-flow-from={reverse ? i : parent} data-flow-to={reverse ? parent : i}>
              <path d={d} stroke={tint} fill="none" strokeWidth="8" opacity=".13" />
              <FlowArrow d={d} playing={playing} color={tint} dotColor="#fff" index={i} duration={2.6}
                strokeWidth={1.8} radius={size.width < 420 ? 2.5 : 3.5} arrowSize={size.width < 420 ? 8 : 10} />
            </g>;
          })}
        </svg>
        {nodes.map(([label], i) => (
          <button type="button" key={label} aria-pressed={selected === i}
            aria-label={label + ", " + price(amounts[i]) + " per month"} aria-controls="service-costs"
            data-node={i}
            onClick={() => select(selected === i ? null : i)}
            style={{ left: layout[i].x / 6 + "%", top: layout[i].y / 3.36 + "%", "--tint": layout[i].tint } as CSSProperties}>
            <Platform index={i} />
            <span data-service-label="">{label}<b>{price(amounts[i])}</b></span>
            <span className={s.visitNumbers} aria-hidden="true">
              {visits.map((visit, j) => visit.node === i && <span key={j}>{j + 1}</span>)}
            </span>
          </button>
        ))}
      </div>
      <ol className={s.requestPath} aria-label="API request flow">
        {visits.map(({ node, returning }, i) => (
          <li key={i} data-active={selected === node}>
            <span className={s.stepNumber}>{i + 1}</span>
            <span>{i === 0 ? <strong>Start · </strong> : i === visits.length - 1 ? <strong>End · </strong> : null}
              {returning && "Back to "}{node === "source" ? request.source : nodes[node][0]}</span>
          </li>
        ))}
      </ol>
      <div className={s.sampleBar}>
        <div aria-live="polite" id="service-costs">
          {selected === null
            ? <>{result?.error ? "Live rates unavailable." : "Select a service for details."} <Link href={"/architectures/serverless-api" + query}>View design</Link></>
            : nodes[selected][3].map((role, i) => <span key={role}>{role} · {price(charges[selected][i])}</span>)}
        </div>
        <button type="button" onClick={toggle} aria-label={playing ? "Pause flow" : "Play flow"}>
          <svg aria-hidden="true" viewBox="0 0 12 12" width="11" height="11" fill="currentColor">
            <path d={playing ? "M2 1h3v10H2zM7 1h3v10H7z" : "M2 1l9 5-9 5z"} />
          </svg>
          {playing ? "Pause" : "Play"}
        </button>
      </div>
    </figure>
  );
}
