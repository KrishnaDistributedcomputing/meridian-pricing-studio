import { organizationRoute } from "../_shared/request";
import { BodyError, readBoundedJson } from "@/lib/bounded-body";
import { isObject, allScopes } from "@/lib/mcp/contract";
import { invoke } from "@/lib/mcp/service";
import { response, problem } from "@/lib/mcp/transport";
export const runtime="nodejs";
export const maxDuration=90;
export const dynamic="force-dynamic";
const dispatch=organizationRoute("assistant",async (req,user)=>{
  if (process.env.MERIDIAN_PLANNING_DISABLED==="true") return response({error:"Planning is disabled."},503);
  try {
    const body=await readBoundedJson(req,256*1024);
    if (!isObject(body) || typeof body.name!=="string" || !isObject(body.arguments)) return response({error:"Invalid request."},400);
    const result=await invoke({user:user.id,org:user.orgId!,name:user.orgName,client:"portal",grants:allScopes,
      currency:user.displayPreferences?.currency??"USD"},body.name,body.arguments,true);
    return response({result});
  } catch (e) {
    const issue=e instanceof BodyError?e:problem(e);
    return response({error:issue.message},issue.status);
  }
});
export function POST(request:Request) {
  return dispatch(request,{params:Promise.resolve({})});
}
