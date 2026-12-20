"use client";

import { useState } from "react";
import { calculatorPath } from "@/lib/calculator-links";
import styles from "./calculator-link.module.css";

export function CalculatorLink({ section }: { section?: string }) {
  const [fallback, show] = useState("");
  const [copied, setCopied] = useState("");
  const path = calculatorPath(section);
  const label = section === "demo" ? "Copy demo link" : section ? "Copy design link" : "Copy calculator link";
  async function copy() {
    const url = new URL(path, window.location.origin).href;
    try {
      await navigator.clipboard.writeText(url);
      show("");
      setCopied(path);
      window.setTimeout(() => setCopied(""), 2200);
    } catch {
      show(url);
    }
  }
  return <span className={styles.wrap}>
    <button className={styles.copy} type="button" title="Shares a starting page only. Your estimates and edits stay private." onClick={copy}>
      <svg aria-hidden="true" width="16" height="16" viewBox="0 0 24 24" stroke="currentColor" strokeWidth="1.8" fill="none" strokeLinecap="round">
        <path d="M10 13a5 5 0 0 0 7.5.5l3-3a5 5 0 0 0-7-7l-1.8 1.7M14 11a5 5 0 0 0-7.5-.5l-3 3a5 5 0 0 0 7 7l1.8-1.7"/>
      </svg>
      <span aria-live="polite">{copied === path ? "Link copied" : label}</span>
    </button>
    {fallback && new URL(fallback).pathname === path &&
      <input type="text" readOnly aria-label="Share link" value={fallback} autoFocus
        onClick={e => e.currentTarget.select()} onFocus={e => e.currentTarget.select()} />}
  </span>;
}
