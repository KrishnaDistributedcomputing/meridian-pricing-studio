import { isIP } from "node:net";
import { clientKey, rateLimit } from "@/lib/auth";
import { BodyError, readBoundedJson } from "@/lib/bounded-body";
import { publicOrigin } from "@/lib/origin";
import { digest, isObject } from "@/lib/mcp/contract";
import { publicCall, publicTools } from "@/lib/mcp/public-tools";
import { problem, response, serveRpc, type McpSurface } from "@/lib/mcp/transport";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 90;

const server: McpSurface = {
  serverInfo: {name:"meridian-public", version:"1.0.0"},
  instructions: [
    "Use public Azure planning data only. Never include customer names, credentials, workbooks or private identifiers.",
    "Start with architecture_search and architecture_get, or engine_inputs for services, Fabric, AVD and AI.",
    "Confirm the requested region, currency and assumptions. For a complete workflow call plan_workload.",
    "Show coverage, price sources, exclusions, unpriced items and readiness. A partial subtotal is not a final budget.",
    "Use Azure Pricing Calculator for the customer baseline. Nothing here is saved, approved or deployed.",
  ].join(" "),
  available: publicTools,
  call: publicCall,
};

function allowed(req: Request) {
  const origin=req.headers.get("origin");
  if (origin === null) return true; // Server-side clients can omit Origin.
  if (!origin || origin==="null") return false;
  if (origin==="https://pricing.azuretools.wiki" || origin===publicOrigin()) return true;
  const url=new URL(req.url);
  // Next normalizes loopback requests to localhost. Browsers keep 127.0.0.1
  // (or ::1) in Origin, so compare the actual local host and port as well.
  const loopback=["localhost","127.0.0.1","[::1]"];
  if (!loopback.includes(url.hostname)) return false;
  if (origin === url.origin) return true;
  try {
    const client=new URL(origin);
    return loopback.includes(client.hostname) && client.origin===origin &&
      client.protocol===url.protocol && client.port===url.port && client.host===req.headers.get("host");
  } catch { return false; }
}

function limitKey(req: Request) {
  const text=clientKey(req);
  // App Service may append an ephemeral source port to a forwarded IP.
  const raw=text.match(/^\[([^\]]+)\](?::\d+)?$/)?.[1] ??
    (/^\d{1,3}(?:\.\d{1,3}){3}:\d+$/.test(text) ? text.replace(/:\d+$/,"") : text);
  return digest(isIP(raw) ? raw : "default").slice(0,32);
}

function stopped() {
  return process.env.MERIDIAN_PLANNING_DISABLED==="true" || process.env.MERIDIAN_PUBLIC_MCP_DISABLED==="true";
}

function refusal(req: Request) {
  if (!allowed(req)) return response({error:"Origin denied."},403);
  if (stopped()) return response({error:"Public planning is disabled."},503);
  return null;
}

export async function POST(req:Request) {
  const denied=refusal(req);
  if (denied) return denied;
  // Never downgrade a delegated call or attach the sender's browser session.
  if (req.headers.has("authorization")) return response({error:"This public endpoint accepts no credentials. Use the protected endpoint for delegated access."},400);
  try {
    const key=limitKey(req);
    if (!await rateLimit("public-mcp:"+key,100,60)) return slow();
    const body=await readBoundedJson(req,32*1024);
    if (isObject(body) && body.method==="tools/call" && isObject(body.params) &&
      ["estimate_calculate","rates_lookup","plan_workload"].includes(body.params.name) &&
      !await rateLimit("public-mcp-rates:"+key,12,60)) return slow();
    return await serveRpc(req.headers,body,server);
  } catch (e) {
    const issue=e instanceof BodyError ? e : problem(e);
    return response({jsonrpc:"2.0",id:null,error:{code:e instanceof BodyError ? -32700 : -32603,message:issue.message}},issue.status);
  }
}

function slow() {
  return response({error:"Too many requests. Retry in one minute."},429,{"Retry-After":"60"});
}

// JSON responses only. Legacy clients probe for an optional server event stream.
export function GET(req:Request) {
  return refusal(req) ?? response({message:"Use Streamable HTTP POST. Setup and connection test at /agents."},405,{Allow:"POST"});
}
