import {clientKey, rateLimit} from "@/lib/auth";
import {costModels} from "@/lib/cost-models/catalog";
import {regionalCoverage} from "@/lib/cost-models/region-prices";
import type {RegionalCoverage} from "@/lib/cost-models/region-guide";
import {respond} from "../shared";

export const runtime = "nodejs";
export const maxDuration = 60;
const pending = new Map<string,Promise<RegionalCoverage>>();

export async function GET(request:Request) {
  const params = new URL(request.url).searchParams;
  const model = params.size === 1 && costModels.find(item=>item.id === params.get("id"));
  if (!model) return respond({error:"Choose a published design."},400);
  try {
    if (!await rateLimit("model-regions:"+clientKey(request),40,60))
      return respond({error:"Wait a minute before checking regional prices again."},429);
    let work = pending.get(model.id);
    if (!work) {
      work = regionalCoverage(model).finally(()=>pending.delete(model.id));
      pending.set(model.id,work);
    }
    const result = await work;
    const ttl = Math.floor((Date.parse(result.fetchedAt)+6*3600000-Date.now())/1000);
    return respond(result,200,Number.isFinite(ttl) ? Math.min(ttl,600) : 0);
  } catch {
    return respond({error:"Regional pricing is temporarily unavailable. Check the selected location directly."},503);
  }
}
