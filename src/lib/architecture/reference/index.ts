import { appUpdates } from "./apps";
import { dataUpdates } from "./data";
import { platformUpdates } from "./platform";
import { serviceUpdates } from "./services";
import type { ReferenceUpdate } from "./types";

export const updates: Record<string, ReferenceUpdate> = {
  ...appUpdates, ...dataUpdates, ...platformUpdates, ...serviceUpdates,
};
