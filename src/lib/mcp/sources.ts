import { getCustomer, listCustomers } from "../customers";
import { getSheet, listSheets } from "../sheets";
import { costSheet } from "../pricing/engine";
import { appDb } from "../estimates/app-db";
import { listEstimates, openEstimate } from "../estimates/store";
import { asBytes, sha256 } from "../estimates/store-core";
import { sql } from "../db";
import { type Actor, type Data, type Ref, InputError, deny, digest } from "./contract";

export function offset(cursor?:string) {
  if (!cursor) return 0;
  if (!/^\d{1,8}$/.test(cursor)) throw new InputError("Invalid page cursor.");
  return Number(cursor);
}

export async function customer(p:Actor,id:string) {
  if (id === "personal") return {id,name:"Private planning",currency:p.currency,region:"",updatedAt:""};
  const found = await getCustomer(id);
  if (!found || found.status !== "active") throw deny();
  return found;
}

export async function resolveCustomer(p:Actor, a:Data) {
  const rows = a.customerId ? [await customer(p,a.customerId)] :
    (await listCustomers()).filter(c=>c.status==="active" && c.name.toLowerCase().includes(a.query.toLowerCase().trim()));
  return {customers: rows.slice(0,20).map(c=>({customerId:c.id, displayName:c.name.slice(0,160),
    region:c.region || null,currency:c.currency})),moreAvailable: rows.length>20};
}

const sheetRef = (id:string, date:string) => ({kind:"sheet",id:id+"."+digest(date).slice(0,24),version:1});
const totals = (r:Data) => ({monthly:r.monthlyTotal,annual:r.annualTotal,upfront:r.upfrontTotal});
const amount = (n:number) => Number.isFinite(n) && n>=0 ? n.toFixed(8).replace(/\.?0+$/,"") || "0" : null;
function sheetTotals(r:Data) {
  return {monthly:amount(r.monthly),annual:amount(r.annual),upfront:amount(r.upfront)};
}

export async function costList(p:Actor, a:Data) {
  const c = await customer(p,a.customerId);
  const start=offset(a.cursor), end=start+(a.limit??50);
  const uploads = c.id==="personal" || a.source==="sheets" ? [] :
    (await listEstimates(appDb(),p.user,{tab:"all",customer:c.name})).map(r=>({
      ref:{kind:r.workbookSnapshot?"workbook":"estimate",id:r.id,version:r.currentVersion},
      basis:r.workbookSnapshot?"calculator_snapshot":"planning", title:r.name.slice(0,160),currency:r.currency||null,
      visibility:!r.currency?"hidden":r.monthlyTotal==null?"incomplete":"visible",
      totals:r.currency?totals(r):null,updatedAt:r.updatedAt}));
  const sheets = c.id==="personal" || a.source==="uploads" ? [] :
    (await listSheets(p.user,c)).map(r=>({ref:sheetRef(r.id,r.updatedAt),basis:"customer_sheet",
      title:r.name.slice(0,160),currency:r.currency,totals:r.unpricedCount||!r.items?null:sheetTotals(r),
      visibility:r.unpricedCount||!r.items?"incomplete":"visible",updatedAt:r.updatedAt}));
  return {uploads:uploads.slice(start,end),sheets:sheets.slice(start,end),
    nextCursor:Math.max(uploads.length,sheets.length)>end?String(end):null};
}

export type Source = { title:string; createdAt:string; result:Data; stamp:string };
export async function source(p:Actor,customerId:string,r:Ref,preview=false):Promise<Source> {
  if (customerId==="personal" || !p.grants.includes("estimates.read")) throw deny();
  const c=await customer(p,customerId);
  const norm=(s:string)=>s.trim().toLowerCase();
  if (r.kind==="sheet") {
    const sheet=await getSheet(r.id.slice(0,r.id.lastIndexOf(".")),p.user);
    if (!sheet || sheetRef(sheet.id,sheet.updatedAt).id!==r.id || r.version!==1) throw deny();
    const d=sheet.document;
    if (d.clientId?d.clientId!==c.id:norm(d.clientName)!==norm(c.name)) throw deny();
    const cost=costSheet(d);
    const partial=cost.unpricedCount>0 || !d.items.length;
    const lines=d.items.map((b,i)=>({lineId:b.id,service:b.serviceName,sku:b.sku,quantity:String(b.quantity),region:b.region,
      purchaseOption:b.model,unit:b.prices.standard.unit,monthly:cost.lines[i].unpriced?null:amount(cost.lines[i].monthly),
      upfront:cost.lines[i].unpriced?null:amount(cost.lines[i].upfront)}));
    return {title:sheet.name,createdAt:sheet.updatedAt,stamp:sheet.revision,
      result:{estimateRef:r,currency:d.currency,basis:"customer_sheet",coverage:partial?"partial":"complete",lines,
        totals:partial?{monthly:null,annual:null,upfront:null}:sheetTotals(cost)}};
  }
  const o=await openEstimate(appDb(),p.user,r.id,r.version||undefined);
  if (!o.ok || o.pricingHidden || o.status!=="active" || norm(o.customer)!==norm(c.name) ||
    o.workbookSnapshot!==(r.kind==="workbook")) throw deny();
  const v=o.version;
  const ref={...r,version:v.versionNumber};
  const result:Data={estimateRef:ref,currency:v.currency,basis:o.workbookSnapshot?"calculator_snapshot":"planning",
    totals:totals(v),coverage:v.monthlyTotal==null?"partial":"complete",
    lines:o.lines.map(l=>({lineId:"row-"+l.lineOrder,service:l.service,region:l.region,sku:l.sku,quantity:l.quantity,
      meter:Array.isArray(l.meterIds)?l.meterIds.join(","):"",purchaseOption:l.term,monthly:l.monthlyCost,upfront:l.upfrontCost}))};
  if (preview) {
    if (!o.fileAvailable) throw new InputError("This workbook needs original-file access. Open Calculator estimates to check permissions.",403);
    const [file]=await sql<{file_bytes:unknown;sha256_checksum:string}>(
      "select file_bytes, sha256_checksum from saved_estimate_files where version_id=$1",[v.id]);
    if (!file || sha256(asBytes(file.file_bytes))!==file.sha256_checksum) throw new InputError("Workbook integrity could not be verified.");
    result.fileSha256=file.sha256_checksum;
  }
  return {result,title:o.name,createdAt:v.uploadedAt!,stamp:digest([o.updatedAt,o.currentVersion,v.id])};
}

export async function previewWorkbook(p:Actor,a:Data) {
  const s=await source(p,a.customerId,{kind:"workbook",id:a.uploadId,version:a.version??0},true);
  const v=s.result;
  return {status:"ready",workbookRef:v.estimateRef,basis:v.basis,currency:v.currency,totals:v.totals,
    source:{source:"calculator_export",sourceId:a.uploadId,asOf:s.createdAt,version:String(v.estimateRef.version)},
    fileSha256:v.fileSha256,lineCount:v.lines.length,warnings:v.lines.length?[]:["Only summary figures are available."]};
}
