import { sql } from "../db";
import { allScopes, idOK, InputError, isObject, type Actor, type Data } from "./contract";

// The deployment administrator configures the resource and confidential introspection client.
// Never discover or follow a URL supplied by a requester, token or workbook.
type Config = { resource:string; issuer:string; introspection:string; client:string; secret:string; bindings:Data[] };
function https(value:string) {
  const u=new URL(value);
  if (u.protocol!=="https:" || u.username || u.password || u.hash || u.search) throw new Error("Invalid OAuth URL");
  return value;
}
export function configuration(env:NodeJS.ProcessEnv=process.env):Config|null {
  try {
    if (env.MERIDIAN_MCP_ENABLED!=="true" || !env.MCP_INTROSPECTION_CLIENT || !env.MCP_INTROSPECTION_SECRET) return null;
    const bindings=JSON.parse(env.MCP_BINDINGS??"[]");
    if (!Array.isArray(bindings) || !bindings.length || !bindings.every(b=>isObject(b) && idOK(b.userId) &&
      idOK(b.workspaceId) && idOK(b.clientId) && typeof b.subject==="string" && b.subject && Array.isArray(b.scopes))) return null;
    const origin=https(env.APP_ORIGIN??"");
    if (new URL(origin).pathname!=="/") return null;
    return {resource:new URL(origin).origin+"/mcp",issuer:https(env.MCP_ISSUER??""),
      introspection:https(env.MCP_INTROSPECTION_ENDPOINT??""),client:env.MCP_INTROSPECTION_CLIENT,
      secret:env.MCP_INTROSPECTION_SECRET,bindings};
  } catch { return null; }
}
export function claims(config:Config,t:Data) {
  const now=Date.now()/1000;
  if (!isObject(t) || t.active!==true || t.iss!==config.issuer || !Number.isFinite(t.exp) || t.exp<=now ||
      t.nbf!=null && (!Number.isFinite(t.nbf) || t.nbf>now) ||
      ![t.aud].flat().includes(config.resource) || typeof t.scope!=="string" ||
      typeof t.sub!=="string" || !t.sub || !idOK(t.client_id) || t.grant_type==="client_credentials") throw new InputError("A current delegated access token is required.",401);
  const selected=config.bindings.filter(b=>b.subject===t.sub && b.clientId===t.client_id);
  if (selected.length!==1) throw new InputError("No unique delegated workspace binding.",403);
  const b=selected[0];
  const grants=allScopes.filter(s=>t.scope.split(/\s+/).includes(s) && b.scopes.includes(s));
  if (!grants.length) throw new InputError("No permitted tool scopes.",403);
  return {org:String(b.workspaceId),user:String(b.userId),client:"oauth:"+b.clientId,grants};
}

export async function authenticate(req:Request,config:Config):Promise<Actor> {
  const bearer=req.headers.get("authorization")?.match(/^Bearer ([A-Za-z0-9._~+\/-]+=*)$/i)?.[1];
  if (!bearer || bearer.length>16384) throw new InputError("A delegated access token is required.",401);
  const auth=Buffer.from(encodeURIComponent(config.client)+":"+encodeURIComponent(config.secret)).toString("base64");
  const res=await fetch(config.introspection,{method:"POST",redirect:"error",cache:"no-store",signal:AbortSignal.timeout(5000),
    headers:{authorization:"Basic "+auth,accept:"application/json"},
    body:new URLSearchParams({token:bearer,token_type_hint:"access_token"})});
  if (!res.ok) throw new InputError("The authorization service is unavailable.",503);
  const principal=claims(config,await res.json());
  const [row]=await sql<{name:string;currency:string}>(`select o.name, coalesce(u.display_preferences::jsonb->>'currency','USD') as currency
    from organizations o join memberships m on m.org_id=o.id join users u on u.id=m.user_id
    where o.status='active' and o.id=$1 and u.id=$2`,[principal.org,principal.user]);
  if (!row) throw new InputError("Workspace unavailable.",403);
  return {...principal,name:row.name,currency:row.currency};
}
