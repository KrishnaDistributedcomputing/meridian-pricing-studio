import {it,expect,vi} from "vitest";
import {costModels} from "./catalog";
import {priceModel} from "./pricing";

vi.mock("../db",()=>({sql:vi.fn(async()=>[])}));
it("reprices every published default in isolation from the deployed cache",async()=>{
  const errors:string[]=[];
  const start=Date.now();
  for(const m of costModels) {
    if(Date.now()-start>480000) throw Error("Retail check timed out");
    try {
      const {quote:q} = await priceModel(m,m.inputs.map(i=>i.initial));
      console.log("[rates]",JSON.stringify([m.id,q.monthly,q.lines.map(l=>l.monthly)]));
      if(q.monthly<=0 || q.annual<=0) errors.push(m.id);
    } catch(e) {
      console.log("[rates]",JSON.stringify([m.id,String(e).slice(0,340)]));
      errors.push(m.id);
    }
  }
  expect(errors).toEqual([]);
},550000);
