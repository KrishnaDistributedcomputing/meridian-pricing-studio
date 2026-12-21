import type { TokenRates } from "./ai/cost";
import type { Rates } from "./avd/model";
import type { FabricRates } from "./fabric/engine";

export type DemoPrices = {
  hourly:number; disk:number; reservedMonthly:number;
  tokens:TokenRates; aiRegion:string; fabric:FabricRates; avd:Rates;
  cadPerUsd:number; fetchedAt:string; source:"live"|"cache";
};
