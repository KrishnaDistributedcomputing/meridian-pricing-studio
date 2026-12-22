import { expect, it } from "vitest";
import { blankDocument, type BomLine } from "./types";
import { diagramOptions } from "./diagram-options";

const vm = { kind:"vm",serviceName:"Virtual Machines",components:[],draft:{} } as unknown as BomLine;
it("only proposes relevant costs for actual lines and leaves the original estimate unchanged",()=>{
  const doc=blankDocument({defaultRegion:"canadaeast",currency:"CAD",items:[vm]});
  expect(diagramOptions(blankDocument())).toEqual([]);
  const choices=diagramOptions(doc);
  expect(choices.map(o=>o.key)).toEqual(["disk","logs","vault","egress"]);
  expect(choices.find(o=>o.key==="logs")?.build(28)).toMatchObject({usage:28,region:"canadaeast",serviceName:"Log Analytics"});
  expect(choices.find(o=>o.key==="disk")?.build(3)).toMatchObject({count:3,region:"canadaeast",size:"P10"});
  expect(doc.items).toEqual([vm]);
});
it("avoids bundled and existing costs",()=>{
  const item={...vm,components:[{label:"Premium SSD", serviceName:"Storage"},{label:"Internet egress",serviceName:"Bandwidth"}]} as BomLine;
  const doc=blankDocument({items:[item,{...vm,kind:"meter",serviceName:"Log Analytics"},{...vm,kind:"meter",serviceName:"Key Vault"}]});
  expect(diagramOptions(doc).map(o=>o.key)).toEqual(["endpoint"]);
  doc.items.push({...vm,kind:"meter",serviceName:"Virtual Network",role:"Private endpoints"});
  expect(diagramOptions(doc)).toEqual([]);
});
