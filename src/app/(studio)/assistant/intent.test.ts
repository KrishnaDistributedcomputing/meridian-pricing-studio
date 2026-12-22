import { describe, it } from "vitest";
import assert from "node:assert/strict";
import { costModels } from "@/lib/cost-models/catalog";
import { priceTool } from "@/lib/mcp/pricing";
import { planningExamples } from "./examples";
import { chooseArchitecture, guidance, resolveScenario, validInputs } from "./intent";
import type { Customer, Model, Draft } from "./workflow";

const customer: Customer={customerId:"personal",displayName:"Personal draft",currency:"USD",region:null};
const library=costModels.map(m=>({architectureId:m.id,title:m.title,catalogVersion:"test",purpose:m.purpose}));
const er:Model={architectureId:"expressroute",primaryRegion:"eastus",secondaryRegion:null,catalogVersion:"test",
  assumptions:[],exclusions:[],fields:[
    {key:"circuits",label:"ExpressRoute circuits",minimum:1,maximum:2,default:1,step:1},
    {key:"outboundGB",label:"Azure outbound · Blob reads (GB)",minimum:100,maximum:300000,default:2000,step:100},
  ]};
const avd:Model={...er,architectureId:"avd",fields:[
  {key:"sessionHosts",label:"Session hosts",minimum:1,maximum:500,default:20,step:1},
]};
const api:Model={...er,architectureId:"serverless-api",fields:[
  {key:"callsMillions",label:"API calls (millions)",minimum:1,maximum:1000,default:10,step:1},
]};

describe("Guided planning requests",()=>{
  it("matches every editable example and its follow-up against the MCP architecture contract",async()=>{
    const changes:Record<string,Record<string,number>>={
      expressroute:{circuits:1,outboundGB:1500}, avd:{sessionHosts:12,profileGB:1500},
      "serverless-api":{callsMillions:12,logGB:30}, "aks-prod":{aksAppNodes:8,p30Volumes:8},
      "ai-rag":{t4VMs:2,documentTB:6}, "canada-dr":{standbyServers:4},
    };
    assert.deepEqual(planningExamples.map(s=>s.id).sort(),Object.keys(changes).sort());
    for(const item of planningExamples) {
      assert.equal(chooseArchitecture(item.prompt,library).chosen?.architectureId,item.id,item.prompt);
      const model:Model=await priceTool("architecture_get",{architectureId:item.id},"example");
      const first=resolveScenario(item.prompt,model,customer);
      assert.deepEqual(first.warnings,[],item.prompt);
      assert.deepEqual(first.overrides.sort(),Object.keys(item.quantities).sort());
      const expected={...Object.fromEntries(model.fields.map(f=>[f.key,f.default])),...item.quantities};
      assert.deepEqual(first.scenario.quantities,expected);
      assert.equal(chooseArchitecture(item.followUp,library,item.id).chosen?.architectureId,item.id,item.followUp);
      const next=resolveScenario(item.followUp,model,customer,first.scenario);
      assert.deepEqual(next.warnings,[],item.followUp);
      assert.deepEqual(next.scenario.quantities,{...expected,...changes[item.id]});
      for(const s of [first.scenario,next.scenario]){
        assert.ok(validInputs(s));
        assert.equal(s.region,item.region);
        assert.equal(s.secondaryRegion,item.secondaryRegion);
        assert.equal(s.currency,item.currency);
        assert.equal(s.rtoMinutes,s===next.scenario && item.id==="canada-dr"?30:item.rtoMinutes);
        assert.equal(s.rpoMinutes,item.rpoMinutes);
        assert.equal(s.environment,"production");
        assert.equal(s.task,"plan");
      }
    }
  });

  it("flags unmatched sizing even alongside priced fields and blocks invalid confirmations",()=>{
    const request=resolveScenario("ExpressRoute in East US with 2 circuits and 5 appliances",er,customer);
    assert.equal(request.scenario.quantities.circuits,2);
    assert.match(request.warnings.join(" "),/did not match/);
    assert.ok(validInputs(request.scenario));
    for(const invalid of ["3 circuits","circuits=0","1,035 GB outbound","RTO -2 hours","RPO 30 seconds",
      "primary in East US and secondary in East US"]) {
      const next=resolveScenario(invalid,er,customer,request.scenario);
      assert.ok(next.warnings.length,invalid);
      assert.equal(validInputs(next.scenario),false,invalid);
    }
    const converted=resolveScenario("RTO 1.5 hours and RPO 120 seconds",er,customer,request.scenario);
    assert.equal(converted.scenario.rtoMinutes,90);
    assert.equal(converted.scenario.rpoMinutes,2);
    assert.deepEqual(converted.warnings,[]);
  });

  it("resolves all 55 titles and confirms ambiguous designs",()=>{
    assert.equal(library.length,55);
    for(const a of library) assert.equal(chooseArchitecture(a.title,library).chosen?.architectureId,a.architectureId);
    assert.equal(chooseArchitecture("Plan Express Route with two circuits in East US",library).chosen?.architectureId,"expressroute");
    assert.equal(chooseArchitecture("Azure Virtual Desktop in Canada Central",library).chosen?.architectureId,"avd");
    const broad=chooseArchitecture("Cost an AKS cluster",library);
    assert.equal(broad.chosen,undefined);
    assert.ok(broad.choices.length>1);
    assert.equal(chooseArchitecture("AVD and ExpressRoute",library).chosen,undefined);
    assert.equal(chooseArchitecture("approve all changes",library).chosen,undefined);
  });

  it("retains sizing and targets across follow-ups, resetting them for a different design",()=>{
    const first=resolveScenario("Design production ExpressRoute in East US 2 with two circuits, 1.5 TB outbound, RTO 2 hours and RPO 15 minutes in USD",er,customer);
    assert.deepEqual(first.warnings,[]);
    const second=resolveScenario("Use one circuit",er,customer,first.scenario);
    const third=resolveScenario("Change to CAD",er,customer,second.scenario);
    assert.deepEqual(third.scenario.quantities,{circuits:1,outboundGB:1500});
    assert.equal(third.scenario.region,"eastus2");
    assert.equal(third.scenario.currency,"CAD");
    assert.equal(third.scenario.environment,"production");
    assert.equal(third.scenario.rtoMinutes,120);
    assert.equal(third.scenario.rpoMinutes,15);
    const other=resolveScenario("AVD in North Central US with 25 session hosts",avd,customer,third.scenario);
    assert.equal(other.scenario.region,"northcentralus");
    assert.deepEqual(other.scenario.quantities,{sessionHosts:25});
    assert.equal(other.scenario.rpoMinutes,undefined);
  });

  it("asks about ambiguous placement, unusable quantities and missing host counts",()=>{
    assert.ok(resolveScenario("ExpressRoute",er,customer).warnings.length);
    assert.ok(resolveScenario("ExpressRoute in East US and West US",er,customer).warnings.length);
    assert.ok(resolveScenario("ExpressRoute in East US with 3 circuits",er,customer).warnings.length);
    assert.ok(resolveScenario("ExpressRoute in East US for USD or CAD",er,customer).warnings.length);
    assert.ok(resolveScenario("100 users on AVD in East US",avd,customer).warnings.join(" ").includes("session hosts"));
    const pair=resolveScenario("ExpressRoute in East US with secondary region West US",er,customer);
    assert.equal(pair.scenario.secondaryRegion,"westus");
    assert.ok(pair.warnings.join(" ").includes("separate estimate"));
  });

  it("honors a recovery region named first and handles partial totals without repricing",()=>{
    const request=resolveScenario("ExpressRoute with secondary in West US and primary in East US",er,customer);
    assert.equal(request.scenario.region,"eastus");
    assert.equal(request.scenario.secondaryRegion,"westus");
    const draft={estimate:{currency:"USD",coverage:"partial",pricedSubtotal:"50",totals:{monthly:null}}} as unknown as Draft;
    assert.match(guidance(draft,"What is the monthly total?")??"",/subtotal.*USD 50.*unavailable/);
    assert.equal(guidance(draft,"What is the price in CAD?"),undefined);
    assert.ok(resolveScenario("ExpressRoute in East US with two circuits and 5 Gbps",er,customer).warnings.length);
  });

  it("normalizes actual API calls into the template unit and rejects an off-step request",()=>{
    const planned=resolveScenario("Serverless API in West Europe for 5,000,000 calls in EUR",api,customer);
    assert.equal(planned.scenario.quantities.callsMillions,5);
    assert.equal(planned.scenario.currency,"EUR");
    assert.equal(planned.scenario.region,"westeurope");
    assert.equal(resolveScenario("Use 12 million API calls",api,customer,planned.scenario).scenario.quantities.callsMillions,12);
    assert.ok(resolveScenario("Use 5 calls",api,customer,planned.scenario).warnings.length);
  });

  it("answers cost and gap questions from the active evidence without repricing",()=>{
    const draft={estimate:{currency:"CAD",warnings:["Missing carrier quote."],lines:[
      {service:"Unpriced",monthly:null},{service:"Storage",sku:"A",monthly:"24",formula:"2 × 12"},
      {service:"VM",sku:"B",monthly:"89",formula:"1 × 89"}]}} as unknown as Draft;
    assert.match(guidance(draft,"What is the largest cost driver?")??"",/VM.*CAD 89/);
    assert.match(guidance(draft,"What costs the most?")??"",/VM.*CAD 89/);
    assert.equal(guidance(draft,"What is the price with two circuits?"),undefined);
    assert.match(guidance(draft,"What's missing?")??"",/carrier/);
    assert.equal(guidance(draft,"Change to USD"),undefined);
  });
});

