export type Control = [title: string, design: string, verify: string];
export type Evidence = [source: string, collect: string, investigate: string];
export type Responsibility = [owner: string, action: string, cadenceAndProof: string];
export type Runbook = {
  /** Identities, entry and untrusted edges, data plane. */
  security: Control[];
  /** Workload-specific diagnostics, application events and data access. */
  audit: Evidence[];
  governance: Responsibility[];
  /** What is durable or ephemeral, and how to protect it. */
  data: string;
  /** A concrete failure, a controlled test and a measurable pass condition. */
  availability: [failure: string, exercise: string, pass: string];
  /** Sequential recovery steps including failback. */
  recovery: [prepare: string, restore: string, validate: string, failback: string];
  /** Standby and operations costs outside of the core workload. */
  extra: string;
  /** Optional single input scenario to price using the actual Azure meters. */
  scenario: { name: string; index: number; value: number; rationale: string };
};
