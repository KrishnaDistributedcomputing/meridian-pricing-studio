"use client";

import { useSyncExternalStore } from "react";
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
export function FlowDot({ d, color, playing, index, radius = 4, duration = 2.4 }: DotProps) {
  return <circle className={styles.dot} data-flow-dot="" aria-hidden="true" pointerEvents="none"
    r={radius} fill={color} stroke="#fff" strokeWidth={1.25}
    style={{
      offsetPath: `path("${d}")`,
      animationDuration: `${duration}s`,
      animationDelay: `${-duration * (0.81 - (index % 5) * 0.17)}s`,
      animationPlayState: playing ? "running" : "paused",
    }}/>;
}
