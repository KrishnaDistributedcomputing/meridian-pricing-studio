import type { WorkDraft } from "../../azure/resolve";
import type { ModelInput } from "../../cost-models/types";
import type { TemplateCategory } from "../../template-categories";
import type { Design } from "../types";
import type { FlowProfile } from "../flow-profile";
import type { TrafficRoute } from "../routes";
import type { NetworkPlan } from "../network/types";
import type { ReferenceUpdate } from "../reference/types";
import type { Runbook } from "../runbooks/types";

export type Workload = {
  id: string;
  category: TemplateCategory;
  region: string;
  design: Design;
  assumption: string;
  inputs: ModelInput[];
  drafts: (region: string, values: number[]) => WorkDraft[];
  route: TrafficRoute;
  flow: FlowProfile;
  operations: { security: string; storage: string; ha: string; dr: string };
  network: Omit<NetworkPlan, "update">;
  update: ReferenceUpdate;
  book: Runbook;
  controlSources: [workload: number, recovery: number];
};
