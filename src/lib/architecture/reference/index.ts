import { byWorkload } from "../expansion";
import { appUpdates } from "./apps";
import { dataUpdates } from "./data";
import { platformUpdates } from "./platform";
import { serviceUpdates } from "./services";
import type { ReferenceUpdate } from "./types";

export const updates: Record<string, ReferenceUpdate> = {
  ...byWorkload(item => item.update),
  ...appUpdates, ...dataUpdates, ...platformUpdates, ...serviceUpdates,
};
