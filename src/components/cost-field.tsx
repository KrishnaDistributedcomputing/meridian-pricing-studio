"use client";

import { cloneElement, useId, useState, type ReactElement, type ReactNode, type FocusEventHandler } from "react";
import { useDisplayFormat } from "@/lib/display-client";
import s from "./cost-field.module.css";

export type CostPreset = number | string | { value: number | string; label: string };
type Control = {
  onFocus?: FocusEventHandler<HTMLInputElement>; id?: string; value?: unknown; name?: string; min?: number | string; max?: number | string;
  step?: number | string; type?: string; disabled?: boolean; required?: boolean; readOnly?: boolean;
  "aria-label"?: string; "aria-invalid"?: boolean | "true" | "false" | "grammar" | "spelling"; "aria-describedby"?: string;
};
type Props = {
  label: string;
  help: ReactNode;
  example: ReactNode;
  children: ReactElement<Control>;
  presets?: readonly CostPreset[];
  onPick?: (raw: string) => void;
  id?: string;
  className?: string;
  compact?: boolean;
  alwaysInput?: boolean;
  hideLabel?: boolean;
};

// Keep the same business validation and serialization as manual entry. Pricing limits
// can change with the selected service, licence count or storage tier.
export function availablePresets(presets: readonly CostPreset[], control: Control, locale: string) {
  const choices = new Map<string, string>();
  for (const item of presets) {
    const value = typeof item === "object" ? item.value : item;
    const raw = String(value);
    if (raw === "custom" || choices.has(raw)) continue;
    if (typeof value === "number" || (control.type === "number" && raw !== "")) {
      const n = Number(value);
      if (!Number.isFinite(n) || (control.min != null && n < +control.min) || (control.max != null && n > +control.max)) continue;
      if (control.step != null && +control.step > 0) {
        const ticks = (n - Number(control.min ?? 0)) / +control.step;
        if (Math.abs(ticks - Math.round(ticks)) > 1e-7) continue;
      }
    }
    choices.set(raw, typeof item === "object" ? item.label : value.toLocaleString(locale, { maximumFractionDigits: 12 }));
  }
  return choices;
}

/** A single labelled control, optionally with shortcuts for common quantities. */
export function CostField({ label, help, example, presets, onPick, id, children, className, compact, alwaysInput, hideLabel }: Props) {
  const uid = useId();
  const { settings: { locale } } = useDisplayFormat();
  const input = children.props;
  const field = id ?? input.id ?? uid;
  const description = [input["aria-describedby"], uid + "-help"].filter(Boolean).join(" ");
  const [custom, setCustom] = useState(false);
  const choices = availablePresets(presets ?? [], input, locale);
  const shortcuts = Boolean(onPick && choices.size);
  const raw = String(input.value ?? "");
  // Typing a number can cross multiple presets. Retain focus until the user
  // explicitly returns to the dropdown.
  const manual = custom || !choices.has(raw);
  const selectId = alwaysInput ? field + "-presets" : field;
  const inputId = shortcuts && !alwaysInput ? field + "-custom" : field;
  const checkbox = input.type === "checkbox";
  const control = cloneElement(children, {
    id: inputId,
    "aria-describedby": description,
    ...(shortcuts && !alwaysInput ? {
      "aria-label": "Custom " + label,
      onFocus: event => { setCustom(true); input.onFocus?.(event); },
    } : {}),
  });
  return <div className={["field", s.field, className, compact && s.compact, checkbox && s.check].filter(Boolean).join(" ")} data-cost-field={label}>
    <label className={hideLabel ? "sr-only" : "field-label " + s.label} htmlFor={field}>{label}</label>
    {shortcuts && <select id={selectId} className="text-input" value={manual ? "custom" : raw}
      aria-label={alwaysInput ? label + " presets" : input["aria-label"]}
      aria-describedby={description} disabled={input.disabled || input.readOnly}
      name={alwaysInput || manual ? undefined : input.name}
      required={!alwaysInput && !manual && input.required}
      aria-invalid={!alwaysInput && !manual ? input["aria-invalid"] : undefined}
      onChange={event => {
        const next = event.currentTarget.value;
        setCustom(next === "custom");
        if (next !== "custom") onPick?.(next);
        else requestAnimationFrame(() => document.getElementById(inputId)?.focus());
      }}>
      {[...choices].map(([value, text]) => <option key={value} value={value}>{text}</option>)}
      <option value="custom">Custom value…</option>
    </select>}
    {(!shortcuts || manual || alwaysInput) && control}
    <div className={s.hint} id={uid + "-help"} data-cost-help="">
      <span>{help}</span>
      <span className={s.example}><b>Example</b> {example}</span>
    </div>
  </div>;
}

export function CostHelpToggle({ label = "Show help and examples", className }: { label?: string; className?: string }) {
  return <label className={[s.toggle, className].filter(Boolean).join(" ")}>
    <input type="checkbox" defaultChecked /> {label}
  </label>;
}
