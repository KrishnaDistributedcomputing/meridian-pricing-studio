"use client";

import { useEffect, useRef } from "react";

export type MenuItem = { label: string; onSelect?: () => void; href?: string; danger?: boolean };

/** Secondary actions, kept out of sight until asked for. A native details element gives keyboard and screen reader support. */
export function MoreMenu({ items, label = "More", ariaLabel, align = "left" }: { items: MenuItem[]; label?: string; ariaLabel?: string; align?: "left" | "right" }) {
  const ref = useRef<HTMLDetailsElement>(null);
  useEffect(() => {
    const close = (event: MouseEvent | KeyboardEvent) => {
      const menu = ref.current;
      if (!menu?.open) return;
      if (event instanceof KeyboardEvent ? event.key === "Escape" : !(event.target instanceof Node && menu.contains(event.target))) menu.open = false;
    };
    document.addEventListener("mousedown", close);
    document.addEventListener("keydown", close);
    return () => {
      document.removeEventListener("mousedown", close);
      document.removeEventListener("keydown", close);
    };
  }, []);
  const done = () => {
    if (!ref.current) return;
    ref.current.open = false;
    // The selected action becomes hidden. Give a newly opened dialog a visible return target.
    ref.current.querySelector("summary")?.focus({ preventScroll: true });
  };
  return (
    <details className={`more-menu${align === "right" ? " align-right" : ""}`} ref={ref}>
      <summary className="btn quiet" aria-label={ariaLabel}>{label}{label === "⋯" ? null : <span aria-hidden="true"> ▾</span>}</summary>
      <div className="menu-pop" role="menu">
        {items.map((item) =>
          item.href ? (
            <a key={item.label} role="menuitem" href={item.href} onClick={done}>{item.label}</a>
          ) : (
            <button key={item.label} type="button" role="menuitem" className={item.danger ? "danger" : ""} onClick={() => { done(); item.onSelect?.(); }}>{item.label}</button>
          ),
        )}
      </div>
    </details>
  );
}
