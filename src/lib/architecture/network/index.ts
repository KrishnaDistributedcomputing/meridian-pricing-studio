import { appNetworks } from "./apps";
import { dataNetworks } from "./data";
import { platformNetworks } from "./platform";
import { serviceNetworks } from "./services";
import type { NetworkPlan } from "./types";

export const networkPlans: Record<string, NetworkPlan> = {
  ...appNetworks, ...dataNetworks, ...platformNetworks, ...serviceNetworks,
};
