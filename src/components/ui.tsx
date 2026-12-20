"use client";

import { useDisplayFormat } from "@/lib/display-client";
import { cloneElement, isValidElement, useEffect, useId, useState } from "react";
import { formatPercent } from "@/lib/format";

export function Tip({ label }: { label: string }) {
  const id = useId();
  const [place, setPlace] = useState<{ left: number; top: number } | null>(null);
  // Fixed to the viewport and clamped so the bubble never runs off either edge
  // or gets cut by a scrolling parent.
  const show = (event: { currentTarget: HTMLElement }) => {
    const box = event.currentTarget.getBoundingClientRect();
    const width = Math.min(260, window.innerWidth * 0.7);
    const left = Math.max(8, Math.min(box.left + box.width / 2 - width / 2, window.innerWidth - width - 8));
    setPlace({ left, top: box.bottom + 6 });
  };
  return (
    <span className="tip" onMouseEnter={show} onFocus={show} onMouseLeave={() => setPlace(null)} onBlur={() => setPlace(null)}>
      <button type="button" className="tip-btn" aria-describedby={id} aria-label="Explanation">
        i
      </button>
      <span role="tooltip" id={id} className={`tip-pop${place ? " on" : ""}`} style={place ?? undefined}>
        {label}
      </span>
    </span>
  );
}

export function Money({ value, currency, digits }: { value: number; currency: string; digits?: number }) {
  const { money, rate } = useDisplayFormat();
  return <span className="num">{digits == null ? money(value, currency) : rate(value, currency, digits)}</span>;
}

export function Percent({ value }: { value: number | null }) {
  if (value == null) return <span className="muted">—</span>;
  const good = value > 0.004;
  return <span className={`num ${good ? "good" : ""}`}>{formatPercent(value)}</span>;
}

export function Segmented<T extends string>({
  value,
  options,
  onChange,
  label,
}: {
  value: T;
  options: { value: T; label: string }[];
  onChange: (value: T) => void;
  label: string;
}) {
  return (
    <div className="segmented" role="radiogroup" aria-label={label}>
      {options.map((option) => (
        <button key={option.value} type="button" role="radio" aria-checked={value === option.value} className={value === option.value ? "on" : ""} onClick={() => onChange(option.value)}>
          {option.label}
        </button>
      ))}
    </div>
  );
}

export function Field({ label, hint, children }: { label: string; hint?: string; children: React.ReactNode }) {
  const generated = useId();
  // Without a hint the label can wrap the control. With one, the tip is a button, and a label
  // wrapping a button labels the button, so the control is tied to the label by id instead.
  if (!hint || !isValidElement<{ id?: string }>(children)) {
    return (
      <label className="field">
        <span className="field-label">
          {label}
          {hint ? <Tip label={hint} /> : null}
        </span>
        {children}
      </label>
    );
  }
  const id = children.props.id ?? generated;
  return (
    <div className="field">
      <span className="field-label">
        <label htmlFor={id}>{label}</label>
        <Tip label={hint} />
      </span>
      {cloneElement(children, { id })}
    </div>
  );
}

export function Dialog({
  title,
  open,
  onClose,
  children,
}: {
  title: string;
  open: boolean;
  onClose: () => void;
  children: React.ReactNode;
}) {
  useEffect(() => {
    if (!open) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open, onClose]);
  if (!open) return null;
  return (
    <div className="dialog-back" onMouseDown={onClose}>
      <div className="dialog" role="dialog" aria-modal="true" aria-label={title} onMouseDown={(event) => event.stopPropagation()}>
        <header className="dialog-head">
          <h2>{title}</h2>
          <button type="button" className="icon-btn" onClick={onClose} aria-label="Close">
            ×
          </button>
        </header>
        {children}
      </div>
    </div>
  );
}

