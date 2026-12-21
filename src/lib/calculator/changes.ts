import { CURRENCIES } from "../pricing/types";

export const MAX_CHANGE_AMOUNT = 1_000_000_000_000;
export const MAX_SCHEDULE_DAYS = 36_500;
export const MAX_CHANGES = 100;
export const MAX_DEFERRALS = 20;

export type Proposal = {
  title: string;
  reason: string;
  proposedMonthly: number;
  proposedUpfront: number;
  scheduleDays: number;
  scopeChange: boolean;
  criticalPath: boolean;
  benefit: string;
  workaround: string;
  stakeholders: string;
  contracts: string;
  modelName: string;
  outcome: string;
  impact: string;
  source?: string;
};
export type CreateChange = Proposal & { sheetId: string; action: "create"; expectedUpdatedAt: string; currency: string };
export type DecideChange = {
  sheetId: string;
  action: "approve" | "reject" | "defer";
  changeId: string;
  revision: number;
  note: string;
};
export type ChangeStatus = "pending" | "approved" | "rejected" | "deferred";
export type ChangeDecision = { status: Exclude<ChangeStatus, "pending">; actor: string; note: string; at: string };
export type ProjectChange = Proposal & {
  id: string;
  revision: number;
  status: ChangeStatus;
  author: string;
  createdAt: string;
  currency: string;
  baselineMonthly: number;
  baselineUpfront: number;
  baselineUpdatedAt: string;
  decision: ChangeDecision | null;
  history: ChangeDecision[];
};
export type ChangeRegister = {
  sheetId: string;
  sheetName: string;
  changes: ProjectChange[];
  canEdit: boolean;
  canDecide: boolean;
  currency: string;
  monthly: number;
  upfront: number;
  unpricedCount: number;
  updatedAt: string;
};

export class ChangeError extends Error {
  constructor(message: string, readonly status = 400) {
    super(message);
  }
}

export function changeSheetId(value: unknown): string {
  if (typeof value !== "string" || !/^[a-zA-Z0-9_-]{1,80}$/.test(value)) throw new ChangeError("Choose a valid sheet.");
  return value;
}

function text(value: unknown, field: string, max = 1000) {
  if (typeof value !== "string" || !value.trim() || value.length > max || /[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f\ud800-\udfff]/u.test(value)) {
    throw new ChangeError(`Enter a valid ${field} of 1 to ${max} characters.`);
  }
  return value.trim();
}

function money(value: unknown) {
  if (typeof value !== "number" || !Number.isFinite(value) || value < 0 || value > MAX_CHANGE_AMOUNT) {
    throw new ChangeError("Enter a proposed cost between 0 and 1 trillion.");
  }
  return value;
}

/** Both the form and route accept the same fields. The server supplies identity, status and baseline. */
export function validateChange(input: unknown): CreateChange | DecideChange {
  if (!input || typeof input !== "object" || Array.isArray(input)) throw new ChangeError("Send a change request.");
  const data = input as Record<string, unknown>;
  const { action, currency, expectedUpdatedAt, scheduleDays, scopeChange, criticalPath, changeId, revision } = data;
  const sheetId = changeSheetId(data.sheetId);
  let command: CreateChange | DecideChange;
  if (action === "create") {
    if (typeof currency !== "string" || !CURRENCIES.some((code) => code === currency)) throw new ChangeError("Choose a supported currency.");
    if (typeof expectedUpdatedAt !== "string" || !Number.isFinite(Date.parse(expectedUpdatedAt)) ||
        new Date(expectedUpdatedAt).toISOString() !== expectedUpdatedAt) throw new ChangeError("Reload the sheet before submitting.");
    if (typeof scheduleDays !== "number" || !Number.isInteger(scheduleDays) || Math.abs(scheduleDays) > MAX_SCHEDULE_DAYS) {
      throw new ChangeError("Enter a schedule change in whole days between −36,500 and 36,500.");
    }
    if (typeof scopeChange !== "boolean" || typeof criticalPath !== "boolean") throw new ChangeError("Specify scope and critical path impacts.");
    command = {
      action, sheetId, currency, expectedUpdatedAt, scheduleDays, scopeChange, criticalPath,
      title: text(data.title, "title", 140), reason: text(data.reason, "reason"),
      proposedMonthly: money(data.proposedMonthly), proposedUpfront: money(data.proposedUpfront),
      benefit: text(data.benefit, "benefit"), workaround: text(data.workaround, "workaround"),
      stakeholders: text(data.stakeholders, "stakeholder list"), contracts: text(data.contracts, "contract impact"),
      modelName: text(data.modelName, "model name", 140), outcome: text(data.outcome, "outcome"),
      impact: text(data.impact, "change impact"),
      source: data.source === undefined || data.source === "" ? undefined : text(data.source, "source", 300),
    };
  } else if (action === "approve" || action === "reject" || action === "defer") {
    if (typeof changeId !== "string" || !/^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/.test(changeId)) {
      throw new ChangeError("Choose a valid change request.");
    }
    if (typeof revision !== "number" || !Number.isSafeInteger(revision) || revision < 1) throw new ChangeError("Choose a valid revision.");
    command = { action, sheetId, changeId, revision, note: text(data.note, "decision note") };
  } else {
    throw new ChangeError("Choose an available change action.");
  }
  if (Object.keys(data).some((key) => !Object.hasOwn(command, key))) throw new ChangeError("Unexpected change request field.");
  return command;
}
