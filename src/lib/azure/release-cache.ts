import "server-only";
import { CURRENCIES } from "../pricing/types";
import {createHash} from "node:crypto";
import {readFile} from "node:fs/promises";
import {join} from "node:path";
import {promisify} from "node:util";
import {gunzip} from "node:zlib";
import type {RetailItem} from "./client";

export const SIX_HOURS=6*3600000;
export type PublicRates={fetchedAt:string;items:RetailItem[]};
export const filename=(key:string)=>createHash("sha256").update(key).digest("hex")+".json.gz";
const inflate=promisify(gunzip);

// This directory is inside the deployment package, outside the public web root.
// The release cannot prolong an item's effective date or its original cache TTL.
export async function releaseRates(key:string,ttl:number,now:number):Promise<PublicRates|undefined>{
  const currency=CURRENCIES.find(code=>key.startsWith(code+"|"));
  if(!currency) return;
  try {
    const compressed=await readFile(join(process.cwd(),".retail-cache",filename(key)));
    const record=JSON.parse((await inflate(compressed,{maxOutputLength:16*1024*1024})).toString("utf8"));
    const age=now-Date.parse(record.fetchedAt);
    if(record.key!==key || !Number.isFinite(age) || age<0 || age>=Math.min(SIX_HOURS,ttl) ||
       !Array.isArray(record.items) || !record.items.length || record.items.some((row:RetailItem)=>row.currencyCode!==currency)) return;
    return {items:record.items,fetchedAt:record.fetchedAt};
  } catch {
    return;
  }
}
