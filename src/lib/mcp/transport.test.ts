import { describe, it, expect, vi } from "vitest";
import { allScopes, authorize, checked, matches, tools, type Actor, type Data } from "./contract";
import { claims, configuration } from "./access";
import { modern, rpc } from "./transport";
import { compare } from "./compare";

const actor:Actor={org:"demo",name:"Demo",currency:"CAD",client:"oauth:assistant",user:"user",grants:allScopes};
function request(method:string,params:Data={}) {
  const headers=new Headers({"mcp-protocol-version":modern,"mcp-method":method});
  if (params.name) headers.set("mcp-name",params.name);
  return {headers,body:{method,id:1,jsonrpc:"2.0",params:{...params,_meta:{
    "io.modelcontextprotocol/clientInfo":{name:"test",version:"1.0"},
    "io.modelcontextprotocol/clientCapabilities":{},"io.modelcontextprotocol/protocolVersion":modern,
  }}}};
}
const dispatch=vi.fn(async()=>({example:"ok"}));

describe("Remote tools",()=>{
  it("returns private discovery, scoped tools and callable structured data",async()=>{
    const d=request("server/discover");
    expect((await (await rpc(actor,d.headers,d.body,dispatch)).json()).result).toMatchObject({cacheScope:"private",ttlMs:0,supportedVersions:[modern]});
    const list=request("tools/list");
    const result=(await (await rpc({...actor,grants:["workspace.read"]},list.headers,list.body,dispatch)).json()).result;
    expect(result.tools.map((t:Data)=>t.name)).toEqual(["workspace_context"]);
    const call=request("tools/call",{name:"workspace_context",arguments:{}});
    const data=await (await rpc(actor,call.headers,call.body,dispatch)).json();
    expect(data.result.structuredContent).toEqual({example:"ok"});
    expect(data.result.resultType).toBe("complete");
    expect((await rpc({...actor,grants:[]},call.headers,call.body,dispatch)).status).toBe(403);
    call.headers.set("Mcp-Name","revision_commit");
    expect((await (await rpc(actor,call.headers,call.body,dispatch)).json()).error.code).toBe(-32020);
  });
  it("supports initialize clients and rejects invalid protocol and unknown tools",async()=>{
    const hello=await rpc(actor,new Headers(),{method:"initialize",jsonrpc:"2.0",id:1,params:{protocolVersion:"2025-11-25"}},dispatch);
    expect((await hello.json()).result.protocolVersion).toBe("2025-11-25");
    const call=request("tools/call",{name:"review_decide",arguments:{}});
    expect((await (await rpc(actor,call.headers,call.body,dispatch)).json()).error.code).toBe(-32602);
    call.headers.set("mcp-protocol-version","2001-01-01");
    expect((await rpc(actor,call.headers,call.body,dispatch)).status).toBe(400);
    expect((await rpc(actor,new Headers(),{method:"notifications/initialized",jsonrpc:"2.0"},dispatch)).status).toBe(202);
  });
  it("blocks unknown fields, approval injection and workspace switching",()=>{
    expect(tools).toHaveLength(18);
    for (const t of tools) expect(matches(t.inputSchema,{approve:true})).toBe(false);
    expect(()=>authorize(actor,"workspace_context",{workspaceId:"other"})).toThrow();
    expect(()=>authorize(actor,"workspace_context",{approve:true})).toThrow();
    expect(()=>authorize(actor,"review_decide",{})).toThrow();
    expect(()=>authorize(actor,"workspace_context",JSON.parse('{"__proto__":{}}'))).toThrow();
  });
  it("requires active delegated credentials, a bound subject, exact audience and intersection of grants",()=>{
    expect(configuration({} as NodeJS.ProcessEnv)).toBeNull();
    const config={resource:"https://meridian.example/mcp",issuer:"https://auth.example",client:"resource",secret:"fixture",
      introspection:"https://auth.example/token-status",bindings:[{workspaceId:actor.org,userId:actor.user,
        subject:"user-ref",clientId:"assistant",scopes:["workspace.read"]}]};
    const token={active:true,iss:config.issuer,sub:"user-ref",aud:config.resource,exp:Date.now()/1000+300,
      client_id:"assistant",scope:"workspace.read revisions.commit"};
    expect(claims(config,token)).toMatchObject({grants:["workspace.read"],user:actor.user,org:actor.org});
    for (const override of [{active:false},{sub:"other"},{client_id:"unapproved"},{iss:"other"},{aud:"other"},{exp:1},
      {scope:"revisions.commit"},{grant_type:"client_credentials"}]) expect(()=>claims(config,{...token,...override})).toThrow();
  });
});
it("reconciles exact amounts while preserving missing inputs and ambiguous matches",()=>{
  const fixture=(id:string,monthly:string)=>({estimateRef:{kind:"workbook",id,version:1},basis:"calculator_snapshot",
    currency:"CAD",coverage:"complete",totals:{monthly,annual:null,upfront:"50"},
    lines:[{lineId:"row",service:"VM",sku:"A",unit:"hour",meter:"CPU",region:"eastus",purchaseOption:"payg",monthly}]});
  const before=fixture("one","123.456"), after=fixture("two","123.323");
  const r=checked("estimate_compare",compare(before,after));
  expect(r.change).toEqual({monthly:"-0.133",upfront:"0",annual:null});
  expect(r.lines[0].match).toBe("changed");
  const unknown={...before,lines:[{...before.lines[0],purchaseOption:""}]};
  expect(compare(unknown,unknown).change).toBeNull();
  expect(compare(before,{...after,currency:"USD"}).change).toBeNull();
  expect(compare(before,{...after,coverage:"partial"}).change).toBeNull();
  expect(compare(before,{...after,lines:[...after.lines,...after.lines]}).lines.every(x=>x.match==="unmatched")).toBe(true);
});
