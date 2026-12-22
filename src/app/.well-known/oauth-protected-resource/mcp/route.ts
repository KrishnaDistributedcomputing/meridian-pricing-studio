import { configuration } from "@/lib/mcp/access";
import { allScopes } from "@/lib/mcp/contract";
import { response } from "@/lib/mcp/transport";
export const dynamic="force-dynamic";
export function GET() {
  const config=configuration();
  if (!config || process.env.MERIDIAN_PLANNING_DISABLED==="true") return response({error:"Remote planning is disabled."},404);
  return response({resource:config.resource,authorization_servers:[config.issuer],scopes_supported:allScopes,bearer_methods_supported:["header"]});
}
