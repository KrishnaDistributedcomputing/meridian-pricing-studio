import { installed } from "@/lib/mcp/preview";
import { BodyError, readBoundedJson } from "@/lib/bounded-body";
import { runInOrg } from "@/lib/tenant";
import { rateLimit, clientKey } from "@/lib/auth";
import { configuration, authenticate } from "@/lib/mcp/access";
import { rpc, response, problem } from "@/lib/mcp/transport";
import { invoke } from "@/lib/mcp/service";

export const runtime="nodejs";
export const maxDuration=90;
export const dynamic="force-dynamic";

export async function POST(request:Request) {
  const config=configuration();
  if (!config || process.env.MERIDIAN_PLANNING_DISABLED==="true") return response({error:"Remote planning is disabled."},503);
  const origin=request.headers.get("origin");
  if (origin!==null && origin!==new URL(config.resource).origin) return response({error:"Origin denied."},403);
  try {
    if (!await rateLimit("mcp:"+clientKey(request),240,60)) return response({error:"Slow down."},429);
    const p=await authenticate(request,config);
    if (!await installed()) return response({error:'Private planning storage is unavailable.'},503);
    const body=await readBoundedJson(request,256*1024);
    return await runInOrg(p.org,()=>rpc(p,request.headers,body,invoke));
  } catch(e) {
    if (e instanceof BodyError) return response({jsonrpc:"2.0",id:null,error:{code:-32700,message:e.message}},e.status);
    const issue=problem(e);
    return response({error:issue.message},issue.status,issue.status===401?
      {"WWW-Authenticate":`Bearer resource_metadata="${new URL(config.resource).origin}/.well-known/oauth-protected-resource/mcp"`}:{});
  }
}
