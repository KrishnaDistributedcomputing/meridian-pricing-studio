import type { CostModel, ModelInput } from "./types";

export const controlInputs = [
  { label: "Additional private endpoints", min: 0, max: 200, step: 1, initial: 0, role: "Additional private endpoints", icon: "network", component:"Private Link", detail:"730 hours each. Data processing and private DNS are separate." },
  { label: "Key Vault operations (10,000s)", min: 0, max: 100000, step: 1, initial: 0, role: "Additional vault operations", icon:"catalog", component:"Key Vault", detail:"Additional Standard operations in blocks of 10,000. Excludes HSM and certificates." },
  { label: "Additional audit logs (GB)", min: 0, max: 5000, step: 1, initial: 0, role: "Additional audit ingestion", icon:"monitor", component:"Audit logs", detail:"Analytics Logs ingestion. Existing ingestion is combined before applying meter tiers. Retention and Sentinel are separate." },
  { label: "Recovery copy (GB)", min: 0, max: 1000000, step: 1, initial: 0, role: "Additional recovery copy", icon:"blob", component:"Recovery copy", detail:"Additional Cool GRS blob capacity in the source region. Excludes writes, retrieval, replication transfer and the restore environment." },
] as const;
export const modelReturnKey = "meridian.model-quote-return";
export function withControls<T extends CostModel>(model: T): T {
  if (model.withControls) return model;
  return { ...model, withControls:true, inputs:[...model.inputs,...controlInputs], assumptions:[
    ...model.assumptions,
    "Optional controls are additional to the base configuration. Zero adds no service. Private endpoints use a global meter. Other additions use the workload region or its existing log meter. Check eligibility and data residency before deployment.",
  ] };
}
export function validQuantity({ min, max, step }: Pick<ModelInput, "min" | "max" | "step">, v: number) {
  return Number.isSafeInteger(v) && v >= min && v <= max && (v - min) % step === 0;
}

export function validInputs(model: CostModel, values: unknown): values is number[] {
  return Array.isArray(values) && values.length === model.inputs.length &&
    model.inputs.every((input, i) => validQuantity(input, values[i]));
}
