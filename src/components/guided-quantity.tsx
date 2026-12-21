"use client";

import { useId, useState } from "react";
import { useDisplayFormat } from "@/lib/display-client";
import { inputExample } from "@/lib/cost-models/input-examples";
import { inputHelp } from "@/lib/cost-models/input-help";
import { choiceLabel, inputOptions } from "@/lib/cost-models/input-options";
import { validQuantity } from "@/lib/cost-models/controls";
import type { ModelInput } from "@/lib/cost-models/types";
import s from "./guided-quantity.module.css";

type Props = {
  input: ModelInput;
  value: string;
  change: (value: string) => void;
  disabled?: boolean;
  id?: string;
};

export function GuidedQuantity({ input, value, change, disabled, id }: Props) {
  const uid = useId();
  const field = id ?? uid;
  const { settings: { locale } } = useDisplayFormat();
  const { label, min, max, step } = input;
  const example = inputExample(input, locale);
  const { values, custom } = inputOptions(input);
  // Typing a preset on the way to a larger number must never close the input.
  const [typed, setTyped] = useState<string>();
  const invalid = !value.trim() || !validQuantity(input, Number(value));
  const manual = custom && (typed === value || invalid || !values.includes(Number(value)));
  const format = (n: number) => n.toLocaleString(locale);
  return <div className={s.field}>
    <label htmlFor={field}>{label}</label>
    <div className={s.controls}>
      <select id={field} className="text-input" value={manual ? "custom" : value} disabled={disabled}
        aria-describedby={uid + "-help"} onChange={e => {
          const next = e.target.value;
          if (next === "custom") { setTyped(value); return; }
          setTyped(undefined);
          if (next !== value) change(next);
        }}>
        {values.map(n => <option key={n} value={n}>{choiceLabel(input, n, locale)}</option>)}
        {custom && <option value="custom">Custom value…</option>}
      </select>
      {manual && <>
        <input type="number" inputMode="numeric" className="text-input" required aria-label={"Custom " + label}
          min={min} max={max} step={step} disabled={disabled} value={value} aria-invalid={invalid}
          aria-describedby={uid + "-range " + uid + "-help"} onChange={e => {
            setTyped(e.target.value);
            change(e.target.value);
          }}/>
        <small id={uid + "-range"} role={invalid ? "alert" : undefined}>
          {invalid ? "Enter " : "Range "}{format(min)} to {format(max)}{step > 1 ? " in steps of " + format(step) : " in whole numbers"}.
        </small>
      </>}
    </div>
    <small id={uid + "-help"}>
      {inputHelp(input)}
      {example && <span className={s.example}><b>Example</b> {example}</span>}
    </small>
  </div>;
}
