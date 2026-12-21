"use client";

import { useId, useRef, useState, type ComponentProps } from "react";
import { CostField } from "./cost-field";
import styles from "./finance-guide.module.css";

export const growthPresets = [-25, -10, 0, 5, 10, 15, 20, 30, 50, 100].map(value => ({ value, label: value + "%" }));
export const budgetAmounts = [1000, 2500, 5000, 10000, 25000, 50000, 100000];

type Props = Pick<ComponentProps<typeof CostField>, "label" | "presets" | "help" | "example"> & {
  value: number | null;
  onSet: (n: number) => void;
  disabled: boolean;
  min?: number;
  max?: number;
  whole?: boolean;
  onClear?: () => void;
};

/** Keep incomplete input such as a minus sign out of the automatically saved plan. */
export function PlanNumber({ value, onSet, onClear, disabled, min = 0, max = 1e12, whole = false, ...field }: Props) {
  const [editing, setEditing] = useState<string>();
  const original = useRef(value);
  const errorId = useId();
  const valid = (n: string) => n !== "" && Number(n) >= min && Number(n) <= max && (!whole || Number.isInteger(Number(n)));
  const invalid = editing !== undefined && !valid(editing) && !(onClear && editing === "");
  return <div className={styles.number}>
    <CostField {...field} onPick={raw => {
      setEditing(undefined);
      if (raw === "") onClear?.();
      else if (valid(raw)) onSet(Number(raw));
    }}>
      <input type="number" className="text-input" min={min} max={max} step={whole ? 1 : "any"} disabled={disabled}
        value={editing ?? value ?? ""} aria-invalid={invalid} aria-describedby={invalid ? errorId : undefined}
        onFocus={() => { original.current = value; }}
        onChange={event => {
          const raw = event.target.value;
          setEditing(raw);
          // Reject the whole edit if the final digit makes the typed amount invalid.
          const next = valid(raw) ? Number(raw) : !raw && onClear ? null : original.current;
          if (next !== value) {
            if (next === null) onClear?.();
            else onSet(next);
          }
        }}
        onBlur={() => setEditing(undefined)} />
    </CostField>
    {invalid && <small id={errorId} role="alert">Enter {whole ? "a whole number" : "a number"} from {min} to {max.toLocaleString("en-US")}.</small>}
  </div>;
}
