"use client";

import { useId, useSyncExternalStore } from "react";
import styles from "./flow-motion.module.css";

// Keep a manual pause across view changes and guided-demo steps in this tab.
// A new system preference supersedes the last choice.
let choice: boolean | undefined;
const listeners = new Set<() => void>();
let preference: MediaQueryList | undefined;
const media = () => preference ??= window.matchMedia("(prefers-reduced-motion: reduce)");
const snapshot = () => choice ?? !media().matches;
const notify = () => listeners.forEach((update) => update());
function followSystem() {
  choice = undefined;
  notify();
}
function subscribe(update: () => void) {
  const query = media();
  listeners.add(update);
  if (listeners.size === 1) query.addEventListener("change", followSystem);
  return () => {
    listeners.delete(update);
    if (!listeners.size) query.removeEventListener("change", followSystem);
  };
}
function toggle() {
  choice = !snapshot();
  notify();
}

export function useFlowMotion() {
  const playing = useSyncExternalStore(subscribe, snapshot, () => false);
  return [playing, toggle] as const;
}

type DotProps = {
  d: string;
  color: string;
  playing: boolean;
  index: number;
  radius?: number;
  duration?: number;
};

// Follow the same SVG geometry as the fixed arrow, including bends and camera changes.
// Negative delays distribute the dots along their routes from the first painted frame.
export function FlowDot({ d, color, playing, index, radius = 4, duration = 2.4, hidePaused }: DotProps & { hidePaused?: boolean }) {
  return <circle className={styles.dot} data-flow-dot="" aria-hidden="true" pointerEvents="none"
    visibility={hidePaused && !playing ? "hidden" : undefined}
    r={radius} fill={color} stroke="#fff" strokeWidth={1.25}
    style={{
      offsetPath: `path("${d}")`,
      animationDuration: `${duration}s`,
      animationDelay: `${-duration * (0.81 - (index % 5) * 0.17)}s`,
      animationPlayState: playing ? "running" : "paused",
    }}/>;
}

type ArrowProps = DotProps & {
  strokeWidth?: number;
  strokeDasharray?: string;
  arrowSize?: number;
  dotColor?: string;
  showDot?: boolean;
};

// The final tangent of d determines the marker direction, even on an elbow or
// a reversed route. Keep the tip at the endpoint and the entire head inside it.
export function FlowArrow({
  d, color, strokeWidth = 1.5, strokeDasharray, arrowSize = 8,
  dotColor = color, showDot = true, ...motion
}: ArrowProps) {
  const id = "flow-" + useId().replace(/[^a-zA-Z0-9_-]/g, "");
  return <>
    <defs>
      <marker id={id} viewBox="0 0 10 10" markerUnits="userSpaceOnUse" orient="auto"
        markerWidth={arrowSize} markerHeight={arrowSize} refX={10} refY={5}>
        <path d="M0 0L10 5L0 10Z" fill={color} stroke="none" />
      </marker>
    </defs>
    <path d={d} markerEnd={`url(#${id})`} data-flow-path="" fill="none"
      stroke={color} strokeWidth={strokeWidth} strokeDasharray={strokeDasharray} />
    {showDot && <FlowDot {...motion} d={d} color={dotColor} hidePaused />}
  </>;
}

type Card = Pick<HTMLElement, "offsetLeft" | "offsetTop" | "offsetWidth" | "offsetHeight">;

// Layout always places a child right of or below its parent. The data can
// travel either way. Reverse the entire curve, including its control points.
export function branchPath(parent: Card, child: Card, sibling: number, count: number, reverse = false) {
  const x = child.offsetLeft - 3;
  const y = child.offsetTop + child.offsetHeight / 2;
  const right = parent.offsetLeft + parent.offsetWidth + 3;
  if (x > right) {
    const mid = (right + x) / 2;
    const spacing = Math.min(10, (parent.offsetHeight - 18) / Math.max(1, count - 1));
    const start = parent.offsetTop + parent.offsetHeight / 2 + (sibling - (count - 1) / 2) * spacing;
    return reverse
      ? `M${x} ${y} C${mid} ${y} ${mid} ${start} ${right} ${start}`
      : `M${right} ${start} C${mid} ${start} ${mid} ${y} ${x} ${y}`;
  }
  // On narrow screens, branch from the parent's underside along its own gutter.
  const step = (child.offsetLeft - parent.offsetLeft - 21) / Math.max(1, count - 1);
  const left = parent.offsetLeft + 5 + (count - 1 - sibling) * step;
  const bottom = parent.offsetTop + parent.offsetHeight + 3;
  return reverse
    ? `M${x} ${y} H${left + 5} Q${left} ${y} ${left} ${y - 5} V${bottom}`
    : `M${left} ${bottom} V${y - 5} Q${left} ${y} ${left + 5} ${y} H${x}`;
}
