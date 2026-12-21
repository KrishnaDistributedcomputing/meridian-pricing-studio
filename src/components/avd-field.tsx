"use client";

import { useId, useRef, useState, type ReactNode } from "react";
import { avdChoice, avdGuidance, avdOptions, type AvdFieldKey } from "@/lib/avd/inputs";
import { useDisplayFormat } from "@/lib/display-client";
import s from "./avd-costing.module.css";

type Props = {
  field: AvdFieldKey;
  value: number;
  set: (n: number) => void;
  min?: number;
  max?: number;
  external?: boolean;
  fraction?: boolean;
  id?: string;
  children?: ReactNode;
};

export function AvdField({ field, value, set, min = 0, max = 1000000, external, fraction, id, children }: Props) {
  const uid = useId();
  const control = id ?? uid;
  const { settings: { locale } } = useDisplayFormat();
  const { label, meaning, example } = avdGuidance(field, external);
  const options = avdOptions(field, max);
  const [editing, edit] = useState<string>();
  // A provisional digit can temporarily make the entire pool active or desktop-only.
  // Keep the original linkage for this edit and roll back an invalid entry as a whole.
  const start = useRef<Pick<Props, "value" | "set"> | null>(null);
  // Keep typing through preset values, but follow external changes such as Restore and Clear extras.
  const [manualValue, setManual] = useState<number>();
  const manual = max > min && (manualValue === value || !options.includes(value));
  const valid = (raw: string) => (fraction ? /^\d+(\.\d{0,2})?$/.test(raw) : /^\d+$/.test(raw))
    && Number(raw) >= min && Number(raw) <= max;
  const invalid = editing !== undefined && !valid(editing);
  return <div className={children ? s.extraRow : s.field} data-avd-field={field}>
    <div className={s.numeric}>
      <label htmlFor={control}>{label}</label>
      <select id={control} className="text-input" aria-describedby={uid + "-help"} disabled={max === min}
        value={manual ? "custom" : value} onChange={event => {
          const choice = event.currentTarget.value;
          edit(undefined);
          if (choice === "custom") { setManual(value); return; }
          setManual(undefined);
          set(Number(choice));
        }}>
        {options.map(n => <option value={n} key={n}>{avdChoice(field, n, max, locale)}</option>)}
        {max > min && <option value="custom">Custom value…</option>}
      </select>
      {manual && <>
        <input type="number" aria-label={"Custom " + label} aria-describedby={uid + "-range " + uid + "-help"}
          className="text-input" inputMode={fraction ? "decimal" : "numeric"} min={min} max={max} required
          step={fraction ? "0.01" : "1"} value={editing ?? value} aria-invalid={invalid}
          onFocus={() => { start.current = { value, set }; }}
          onBlur={() => { start.current = null; edit(undefined); }}
          onKeyDown={event => { if (event.key === "Enter") event.currentTarget.blur(); }}
          onChange={event => {
            const raw = event.currentTarget.value;
            const initial = start.current ?? { value, set };
            const next = valid(raw) ? Number(raw) : initial.value;
            edit(raw);
            setManual(next);
            if (next !== value) initial.set(next);
          }} />
        <small id={uid + "-range"} role={invalid ? "alert" : undefined}>
          {fraction ? (field === "reserve" ? "Percent" : "CAD") + " with up to two decimals" : "Whole numbers"} from {min} to {max.toLocaleString(locale)}.
          {invalid && " The estimate still uses " + value.toLocaleString(locale) + "."}
        </small>
      </>}
    </div>
    <div className={s.fieldHelp} id={uid + "-help"}>
      <span>{meaning}</span>
      <span className={s.example}><b>Example</b> {example}</span>
      {children}
    </div>
  </div>;
}
