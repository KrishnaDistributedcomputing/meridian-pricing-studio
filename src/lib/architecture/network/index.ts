import { byWorkload } from "../expansion";
import { appNetworks } from "./apps";
import { dataNetworks } from "./data";
import { platformNetworks } from "./platform";
import { serviceNetworks } from "./services";
import { updates } from "../reference";
import type { NetworkPlan } from "./types";

const base: Record<string, NetworkPlan> = {
  ...byWorkload(item => item.network),
  ...appNetworks, ...dataNetworks, ...platformNetworks, ...serviceNetworks,
};

// Keep the original connection numbers stable, even for previously shared designs.
export const networkPlans: Record<string, NetworkPlan> = Object.fromEntries(
  Object.entries(base).map(([id, plan]) => {
    const update = updates[id];
    return [id, { ...plan, update, paths: [...plan.paths, ...update.paths] }];
  }),
);
