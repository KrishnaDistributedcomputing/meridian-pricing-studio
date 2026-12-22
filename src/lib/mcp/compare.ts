import { randomUUID } from "node:crypto";
import { decimalSubtract } from "../estimates/money";
import { type Data, InputError } from "./contract";

function delta(a:Data,b:Data) {
  const change=(k:string)=>a[k]==null || b[k]==null?null:decimalSubtract(String(b[k]),String(a[k]));
  return {monthly:change("monthly"),annual:change("annual"),upfront:change("upfront")};
}
function basis(r:Data) {
  return {ref:r.estimateRef,basis:r.basis,currency:r.currency,totals:r.totals};
}
function lineKey(l:Data) {
  const fields=[l.service,l.sku,l.meter,l.region,l.unit,l.purchaseOption];
  return fields.every(x=>typeof x==="string" && x.trim()) ? JSON.stringify(fields.map(x=>x.trim().toLowerCase())) : "";
}
export function compare(a:Data,b:Data) {
  const issues:string[]=[];
  if (a.currency!==b.currency) issues.push("Currencies differ. Compare in one currency.");
  if ([a,b].some(r=>r.coverage!=="complete" || r.totals.monthly==null)) issues.push("One or more prices are incomplete.");
  const terms=(x:Data)=>[...new Set<string>(x.lines.map((l:Data)=>String(l.purchaseOption||"").trim().toLowerCase()))].sort().join("|");
  if ([a,b].some(r=>!r.lines.length || r.lines.some((l:Data)=>!String(l.purchaseOption??"").trim())) || terms(a)!==terms(b)) issues.push("Purchase terms differ or are missing.");
  const comparable=issues.length===0;
  const lines:Data[]=[];
  const groups=(list:Data[])=>{
    const index=new Map<string,Data[]>();
    for (const line of list) {
      const key=lineKey(line);
      if (!index.has(key)) index.set(key,[]);
      index.get(key)!.push(line);
    }
    return index;
  };
  const left=groups(a.lines),right=groups(b.lines);
  for (const key of new Set([...left.keys(),...right.keys()])) {
    const old=left.get(key)??[],next=right.get(key)??[];
    const ambiguous=!key || old.length>1 || next.length>1;
    if (!ambiguous && old.length && next.length) {
      const x=old[0], y=next[0];
      const change=comparable?delta(x,y):null;
      const equal=change && change.monthly!=null && Number(change.monthly)===0 &&
        (change.upfront==null?x.upfront===y.upfront:Number(change.upfront)===0) && x.quantity===y.quantity;
      lines.push({beforeLineId:x.lineId,afterLineId:y.lineId,match:!change?"unmatched":equal?"unchanged":"changed",change});
    } else {
      for (const x of old) lines.push({beforeLineId:x.lineId,afterLineId:null,match:ambiguous?"unmatched":"removed",change:null});
      for (const y of next) lines.push({beforeLineId:null,afterLineId:y.lineId,match:ambiguous?"unmatched":"added",change:null});
    }
  }
  if (lines.length>1000) throw new InputError("Compare at most 1,000 line matches at once.");
  if (!lines.length || lines.some(l=>l.match==="unmatched")) issues.push("Review unmatched lines. Check the SKU, region, billing unit, meter and term.");
  return {before:basis(a),after:basis(b),comparable,change:comparable?delta(a.totals,b.totals):null,
    issues,lines,comparisonRef:{kind:"comparison",id:randomUUID(),version:1}};
}
