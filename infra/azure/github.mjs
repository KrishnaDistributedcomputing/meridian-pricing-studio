// Deployment identity setup. Reject drift before adding a credential or role.
// CLI output, token values and secret inputs must not be logged.
import { spawnSync } from "node:child_process";
import { pathToFileURL } from "node:url";

const WEBSITE_CONTRIBUTOR = "de139f84-1756-47ae-9be6-808fbbe84772";
const GUID = /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;
const guid = value => typeof value === "string" && GUID.test(value);
const same = (a,b) => typeof a === "string" && typeof b === "string" && a.toLowerCase() === b.toLowerCase();
const empty = list => Array.isArray(list) && list.length === 0;
function command(tool, args, input) {
  const result = spawnSync(tool, args, { input, encoding: "utf8" });
  if (result.status !== 0) {
    throw new Error(`${tool} ${args.slice(0, 3).join(" ")} failed. Check CLI access, permissions and service availability.`);
  }
  return result.stdout.trim();
}

function subjectFor(api, repo, environment, format) {
  const metadata = api("");
  if (metadata.full_name !== repo || !Number.isSafeInteger(metadata.id) || metadata.id < 1 ||
      !Number.isSafeInteger(metadata.owner?.id) || metadata.owner.id < 1) throw new Error("GitHub repository identity mismatch.");
  const path = "/environments/" + environment;
  const env = api(path);
  const policy = env.deployment_branch_policy;
  const branches = api(path + "/deployment-branch-policies");
  const allowed = branches.branch_policies?.[0];
  if (env.name !== environment || policy?.custom_branch_policies !== true || policy.protected_branches !== false ||
      branches.total_count !== 1 || !Array.isArray(branches.branch_policies) || branches.branch_policies.length !== 1 ||
      allowed?.type !== "branch" || allowed.name !== "main") {
    throw new Error("Restrict the selected environment to the main branch only before setup.");
  }
  const settings = api("/actions/oidc/customization/sub");
  const keys = settings.include_claim_keys;
  if (typeof settings.use_default !== "boolean" || (!settings.use_default || keys?.length) &&
      (!Array.isArray(keys) || keys.length !== 2 || keys[0] !== "repo" || keys[1] !== "context")) {
    throw new Error("Unsupported OIDC template. Review sub customization first.");
  }
  if ("use_immutable_subject" in settings && typeof settings.use_immutable_subject !== "boolean") {
    throw new Error("Invalid GitHub OIDC subject format.");
  }
  const detected = typeof settings.use_immutable_subject === "boolean" ? (settings.use_immutable_subject ? "ids" : "names") : "";
  if (detected && format && detected !== format) throw new Error("OIDC subject format conflicts with the repository configuration.");
  const mode = detected || format;
  if (!["names", "ids"].includes(mode)) throw new Error("Verify the repository OIDC subject format and set --oidc-subject names or ids.");
  const [owner,project] = repo.split("/");
  const plain = "repo:" + repo;
  const immutable = `repo:${owner}@${metadata.owner.id}/${project}@${metadata.id}`;
  return { mode, plain, immutable, subject:(mode === "ids" ? immutable : plain) + ":environment:" + environment };
}

export function configure({ name, group, site, url, format, transition, cron, environment = "azure" }, run = command) {
  const staging = environment === "azure-staging";
  if ((!staging && environment !== "azure") || staging !== name.endsWith("-staging") || staging !== group?.endsWith("-staging") ||
      (staging && transition) || !/^[a-z][a-z0-9-]{2,23}$/.test(name) || !site.startsWith(name+"-") ||
      !/^[a-z0-9]{6}$/.test(site.slice(name.length+1)) || !group || (!staging && !cron)) {
    throw new Error("Invalid deployment target. Use a dedicated -staging name and no legacy trust for azure-staging.");
  }
  const az = (...args) => JSON.parse(run("az", [...args, "-o", "json"]));
  const repo = run("gh", ["repo", "view", "--json", "nameWithOwner", "-q", ".nameWithOwner"]);
  if (!/^[\w.-]+\/[\w.-]+$/.test(repo) || (run === command && repo !== "KrishnaDistributedcomputing/meridian-pricing-studio")) throw new Error("Cannot identify the GitHub repository.");
  const api = path => JSON.parse(run("gh", ["api", "repos/" + repo + path, "-H", "X-GitHub-Api-Version: 2026-03-10"]));
  const {mode, plain, immutable, subject} = subjectFor(api,repo,environment,format);
  const { id, tenantId } = az("account", "show");
  const target = az("webapp", "show", "-g", group, "-n", site, "--query", "{id:id,host:defaultHostName}");
  const scope = `/subscriptions/${id}/resourceGroups/${group}/providers/Microsoft.Web/sites/${site}`;
  if (!guid(id) || !guid(tenantId) || !same(target?.id, scope) || !target.host || url !== "https://" + target.host) {
    throw new Error("Deployment subscription, site or URL mismatch.");
  }

  const issuer = "https://token.actions.githubusercontent.com";
  const audience = "api://AzureADTokenExchange";
  const valid = item => item?.issuer === issuer && Array.isArray(item.audiences) &&
    item.audiences.length === 1 && item.audiences[0] === audience && !item.claimsMatchingExpression;
  const expected = item => valid(item) && item.subject === subject;
  const display = "github-" + name;
  const apps = az("ad", "app", "list", "--display-name", display, "--all").filter(item => item.displayName === display);
  if (apps.length > 1) throw new Error("Ambiguous deployment app name. Resolve duplicate registrations before continuing.");
  const app = apps[0] || az("ad", "app", "create", "--display-name", display, "--sign-in-audience", "AzureADMyOrg");
  if (!guid(app?.appId) || !guid(app.id) || app.displayName !== display || app.signInAudience !== "AzureADMyOrg" ||
      !empty(app.passwordCredentials) || !empty(app.keyCredentials)) throw new Error("Expected a dedicated single-tenant app with no passwords or certificates.");

  function trust() {
    const credentials = az("ad", "app", "federated-credential", "list", "--id", app.id);
    const legacy = credentials.filter(item => !expected(item));
    const recognized = legacy.every(item => valid(item) && ["main", "env-azure", "env-azure-ids"].includes(item.name) &&
      [plain, immutable].some(prefix => [prefix + ":ref:refs/heads/main", prefix + ":environment:azure"].includes(item.subject)));
    if (legacy.length && (!recognized || transition !== true)) {
      throw new Error("Existing trust differs from the selected environment. Audit it before staging a transition.");
    }
    if (credentials.filter(expected).length > 1) throw new Error("Duplicate environment credentials.");
    return {credentials,legacy};
  }
  const {credentials,legacy} = trust();
  if (legacy.length) console.warn("Legacy deployment trust remains active. Verify staging, then retire obsolete credentials explicitly.");
  const principals = az("ad", "sp", "list", "--filter", "appId eq '" + app.appId + "'");
  if (!Array.isArray(principals) || principals.length > 1) throw new Error("Ambiguous deployment principal.");
  const principal = principals[0] || az("ad", "sp", "create", "--id", app.appId);
  if (!guid(principal?.id) || !same(principal.appId,app.appId) || !same(principal.appOwnerOrganizationId,tenantId) ||
      principal.servicePrincipalType !== "Application" || principal.accountEnabled !== true ||
      !empty(principal.passwordCredentials) || !empty(principal.keyCredentials)) {
    throw new Error("Expected an enabled, dedicated application principal in the deployment tenant.");
  }
  // Filtering by role would hide a pre-existing subscription or group grant.
  function assigned() {
    const roles = az("role", "assignment", "list", "--scope", scope, "--include-inherited",
      "--assignee-object-id", principal.id, "--fill-principal-name", "false", "--fill-role-definition-name", "false");
    if (empty(roles)) return false;
    const role = roles?.[0];
    const definition = "/providers/Microsoft.Authorization/roleDefinitions/" + WEBSITE_CONTRIBUTOR;
    if (!Array.isArray(roles) || roles.length !== 1 || !same(role?.principalId,principal.id) ||
        role.principalType !== "ServicePrincipal" || !same(role.scope,scope) || role.condition ||
        ![definition, "/subscriptions/" + id + definition].some(value => same(role.roleDefinitionId,value))) {
      throw new Error("Unexpected or inherited Azure deployment role. Review the dedicated website assignment.");
    }
    return true;
  }
  const exists = assigned();
  if (!credentials.some(expected)) {
    const credential = { name: "env-" + environment + (mode === "ids" ? "-ids" : ""), issuer, subject, audiences: [audience] };
    if (credentials.some(item => item.name === credential.name)) throw new Error("Credential name already used by a different subject.");
    run("az", ["ad", "app", "federated-credential", "create", "--id", app.id, "--parameters", JSON.stringify(credential), "-o", "none"]);
  }
  if (!trust().credentials.some(expected)) throw new Error("Federation verification failed. Check propagation and retry.");
  if (!exists) {
    run("az", ["role", "assignment", "create", "--assignee-object-id", principal.id, "--assignee-principal-type", "ServicePrincipal",
      "--role", WEBSITE_CONTRIBUTOR, "--scope", scope, "-o", "none"]);
  }
  if (!assigned() || subjectFor(api,repo,environment,format).subject !== subject) throw new Error("Deployment authorization verification failed.");

  const repository = ["--repo",repo];
  const destination = [...repository,"--env",environment];
  const prefix = staging ? "AZURE_STAGING_" : "AZURE_DEPLOY_";
  for (const [key,value] of Object.entries({CLIENT_ID:app.appId,TENANT_ID:tenantId,SUBSCRIPTION_ID:id})) {
    run("gh",["secret","set",prefix+key,...destination],value);
  }
  run("gh",["variable","set","MERIDIAN_RESOURCE_GROUP",...destination,"--body",group]);
  // The production workflow reads the existing repository variables at job
  // selection time. Staging must never fall back to their values or its cron.
  if (!staging) run("gh",["secret","set","CRON_SECRET",...repository],cron);
  for (const [key,value] of Object.entries({APP_URL:url,WEBAPP_NAME:site})) {
    run("gh",["variable","set",(staging ? "AZURE_STAGING_" : "AZURE_")+key,...(staging ? destination : repository),"--body",value]);
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  try {
    const [name, group, site, url, format, transition, environment] = process.argv.slice(2);
    configure({ name, group, site, url, format, transition: transition === "1", cron: process.env.CRON_SECRET, environment });
    console.log("Verified environment federation and site assignment. Test staging login before retiring older trust.");
  } catch (error) {
    console.error(error instanceof SyntaxError ? "Unexpected Azure or GitHub CLI output." : error.message);
    process.exitCode = 1;
  }
}
