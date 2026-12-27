// Run from the repository root with Bicep on PATH, or set BICEP_PATH.
import { test } from "node:test";
import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { configure } from "./github.mjs";

const plan = { name: "test", group: "group", site: "test-abc123", url: "https://test-abc123.azurewebsites.net", cron: "synthetic-cron-value" };
const stage = {name:"test-staging",group:"group-staging",site:"test-staging-def456",url:"https://test-staging-def456.azurewebsites.net",environment:"azure-staging"};
const clientId="11111111-1111-1111-1111-111111111111", appId="22222222-2222-2222-2222-222222222222";
const principalId="33333333-3333-3333-3333-333333333333", subscription="44444444-4444-4444-4444-444444444444";
const tenantId="55555555-5555-5555-5555-555555555555";
const roleId="de139f84-1756-47ae-9be6-808fbbe84772";
const scope = p => `/subscriptions/${subscription}/resourceGroups/${p.group}/providers/Microsoft.Web/sites/${p.site}`;
const fid = subject => ({name:"main",issuer:"https://token.actions.githubusercontent.com",subject,audiences:["api://AzureADTokenExchange"]});

function mock({ ids = true, branch = "main", fail = "", credential, target = plan } = {}) {
  const env = target.environment ?? "azure";
  const state = { client: [], principals: [], credentials: credential ? [credential] : [], roles: [], secrets: [], writes: [],
    target: { id:scope(target), host:new URL(target.url).hostname },
    meta: {full_name:"org/project",id:32,owner:{id:17}},
    policy: {custom_branch_policies:true,protected_branches:false},
    branches: {total_count:1,branch_policies:[{type:"branch",name:branch}]},
    oidc: {use_default:true,use_immutable_subject:ids} };
  const run = (tool, args, input) => {
    const cmd = tool + " " + args.join(" ");
    const option = name => args.includes(name) ? args[args.indexOf(name)+1] : undefined;
    assert.ok(!cmd.includes(plan.cron));
    if (fail && cmd.startsWith(fail)) throw new Error("Access denied");
    if (cmd.startsWith("gh repo view ")) return "org/project";
    if (cmd.startsWith("gh api ")) {
      const path = args[1].slice("repos/org/project".length);
      if (path === "") return JSON.stringify(state.meta);
      if (path === "/environments/"+env) return JSON.stringify({name:env,deployment_branch_policy:state.policy});
      if (path === "/environments/"+env+"/deployment-branch-policies") return JSON.stringify(state.branches);
      if (path === "/actions/oidc/customization/sub") return JSON.stringify(state.oidc);
    }
    if (cmd.startsWith("az ad app list ")) return JSON.stringify(state.client);
    if (cmd.startsWith("az ad app create ")) {
      assert.equal(option("--display-name"),"github-"+target.name);
      state.client.push({displayName:option("--display-name"),appId:clientId,id:appId,
        signInAudience:"AzureADMyOrg",keyCredentials:[],passwordCredentials:[]});
      return JSON.stringify(state.client[0]);
    }
    if (cmd.startsWith("az ad app federated-credential list ")) return JSON.stringify(state.credentials);
    if (cmd.startsWith("az ad app federated-credential create ")) {
      assert.equal(option("--id"),appId);
      state.credentials.push(JSON.parse(option("--parameters")));
      return "";
    }
    if (cmd.startsWith("az ad sp list ")) return JSON.stringify(state.principals);
    if (cmd.startsWith("az ad sp create ")) {
      assert.equal(option("--id"),clientId);
      state.principals.push({id:principalId,appId:clientId,appOwnerOrganizationId:tenantId,servicePrincipalType:"Application",
        accountEnabled:true,keyCredentials:[],passwordCredentials:[]});
      return JSON.stringify(state.principals[0]);
    }
    if (cmd.startsWith("az webapp show ")) return JSON.stringify(state.target);
    if (cmd.startsWith("az account show ")) return JSON.stringify({id:subscription,tenantId});
    if (cmd.startsWith("az role assignment list ")) {
      assert.ok(args.includes("--include-inherited"));
      assert.equal(option("--assignee-object-id"),principalId);
      assert.equal(option("--scope"),scope(target));
      assert.ok(!args.includes("--role"));
      return JSON.stringify(state.roles);
    }
    if (cmd.startsWith("az role assignment create ")) {
      assert.equal(option("--scope"),scope(target));
      assert.equal(option("--role"),roleId);
      assert.equal(option("--assignee-object-id"),principalId);
      state.roles.push({principalId,principalType:"ServicePrincipal",scope:scope(target),
        roleDefinitionId:"/subscriptions/"+subscription+"/providers/Microsoft.Authorization/roleDefinitions/"+roleId});
      return "";
    }
    if (cmd.startsWith("gh secret set ") || cmd.startsWith("gh variable set ")) {
      assert.equal(option("--repo"),"org/project");
      const shared = ["CRON_SECRET","AZURE_APP_URL","AZURE_WEBAPP_NAME"].includes(args[2]);
      assert.equal(option("--env"),shared ? undefined : env);
      if (args[2] === "MERIDIAN_RESOURCE_GROUP") assert.equal(option("--body"),target.group);
      if (args[0] === "secret") {
        if (args[2] === "CRON_SECRET") assert.equal(input,plan.cron);
        state.secrets.push(args[2]);
      }
      state.writes.push(args[2]);
      return "";
    }
    throw new Error("Unexpected command");
  };
  return { state, run };
}

test("workflow and federation use one environment subject, with repeatable creation", () => {
  assert.match(readFileSync(".github/workflows/azure-deploy.yml","utf8"), /environment:\s*name: azure\s/);
  for (const ids of [true,false]) for (const target of [plan,stage]) {
    const {state,run} = mock({ids,target});
    configure(target,run);
    configure(target,run);
    for (const items of [state.client,state.credentials,state.principals,state.roles]) assert.equal(items.length,1);
    const prefix = ids ? "repo:org@17/project@32" : "repo:org/project";
    assert.equal(state.credentials[0].subject, prefix+":environment:"+(target.environment ?? "azure"));
    assert.equal(state.secrets.length,target===plan ? 8 : 6);
    assert.equal(state.secrets.includes("CRON_SECRET"),target===plan);
    assert.deepEqual(new Set(state.writes),new Set(target===plan ?
      ["AZURE_DEPLOY_CLIENT_ID","AZURE_DEPLOY_TENANT_ID","AZURE_DEPLOY_SUBSCRIPTION_ID","AZURE_APP_URL",
        "AZURE_WEBAPP_NAME","CRON_SECRET","MERIDIAN_RESOURCE_GROUP"] :
      ["AZURE_STAGING_CLIENT_ID","AZURE_STAGING_TENANT_ID","AZURE_STAGING_SUBSCRIPTION_ID",
        "AZURE_STAGING_APP_URL","AZURE_STAGING_WEBAPP_NAME","MERIDIAN_RESOURCE_GROUP"]));
  }
});

test("stop before publication for broad policies, mismatched issuers, format conflicts and failed writes", () => {
  for (const options of [{branch:"*"}, {credential:{issuer:"wrong"}}, {fail:"az ad app federated-credential create"}, {fail:"az role assignment create"}]) {
    const {state,run} = mock(options);
    assert.throws(() => configure(plan,run));
    assert.equal(state.writes.length,0);
  }
  assert.throws(() => configure({...plan, format:"names"},mock().run), /conflicts/);
  for (const target of [{...stage,transition:true},{...plan,environment:"azure-staging"},{...stage,environment:"azure"}]) {
    assert.throws(()=>configure(target,mock().run),/Invalid deployment target/);
  }
});

test("reject policy, site, principal or assignment drift before adding any trust", () => {
  for (const alter of [
    s=>s.branches.branch_policies.push({type:"tag",name:"*"}),
    s=>s.branches.branch_policies[0].type="tag",
    s=>s.policy.protected_branches=true,
    s=>s.meta.full_name="other/project",
    s=>s.oidc.include_claim_keys=["repo","ref"],
    s=>s.oidc.use_immutable_subject="false",
    s=>s.target.id=scope(stage),
    s=>s.target.host="other.azurewebsites.net",
    s=>s.client[0].passwordCredentials.push({keyId:"other"}),
    s=>s.client.push(s.client[0]),
    s=>s.principals[0].accountEnabled=false,
    s=>s.principals[0].appId=principalId,
    s=>s.principals[0].appOwnerOrganizationId=subscription,
    s=>s.principals[0].servicePrincipalType="ManagedIdentity",
    s=>s.roles[0].principalId=appId,
    s=>s.roles[0].scope="/subscriptions/"+subscription,
    s=>s.roles[0].roleDefinitionId="other",
    s=>s.roles.push({...s.roles[0],scope:scope(stage)}),
  ]) {
    const {state,run} = mock();
    configure(plan,run);
    state.credentials=[];state.writes=[];
    alter(state);
    assert.throws(()=>configure(plan,run));
    assert.deepEqual(state.credentials,[]);
    assert.deepEqual(state.writes,[]);
  }
});

test("require explicit subject verification and isolate legacy transition from staging", () => {
  const {state,run} = mock();
  delete state.oidc.use_immutable_subject;
  assert.throws(()=>configure(plan,run),/Verify the repository/);
  state.oidc={use_default:false,include_claim_keys:["repo","context"]};
  configure({...plan,format:"ids"},run);
  assert.equal(state.credentials[0].subject,"repo:org@17/project@32:environment:azure");
  const legacy=fid("repo:org/project:ref:refs/heads/main");
  const candidate=mock({credential:legacy});
  assert.throws(()=>configure(plan,candidate.run),/trust/);
  configure({...plan,transition:true},candidate.run);
  assert.equal(candidate.state.credentials.length,2);
  assert.deepEqual(candidate.state.credentials[0],legacy);
  const other=mock({credential:fid("repo:org/project:ref:refs/heads/other")});
  assert.throws(()=>configure({...plan,transition:true},other.run),/trust/);
  assert.throws(()=>configure(stage,mock({target:stage,credential:legacy}).run),/trust/);
});

test("compiled ARM closes the firewall by default and isolates runtime credentials and optional monitoring grants", () => {
  const arm = JSON.parse(execFileSync(process.env.BICEP_PATH || "bicep", ["build","infra/azure/main.bicep","--stdout"], {encoding:"utf8"}));
  const resources = Object.values(arm.resources);
  const rules = resources.filter(r => r.type.endsWith("/firewallRules"));
  assert.deepEqual(arm.parameters.postgresEgress.defaultValue,[]);
  assert.equal(rules.length,1);
  assert.match(rules[0].copy.count,/length\(parameters\('postgresEgress'\)/);
  assert.match(rules[0].condition,/not\(equals\(.*'0\.0\.0\.0'/);
  assert.equal(rules[0].properties.startIpAddress,rules[0].properties.endIpAddress);
  assert.match(rules[0].properties.startIpAddress,/parameters\('postgresEgress'\)\[copyIndex\(\)\]/);
  const settings = resources.find(r=>r.type==="Microsoft.Web/sites").properties.siteConfig.appSettings;
  assert.equal(settings.find(v=>v.name==="MERIDIAN_SCHEMA_MODE").value,"external");
  assert.equal(settings.filter(v=>v.name.startsWith("MERIDIAN_AZURE_")).length,3);
  assert.doesNotMatch(JSON.stringify(settings)+JSON.stringify(arm.variables)+JSON.stringify(arm.outputs),/dbAdmin|meridianadmin/);
  assert.match(arm.variables.databaseUrl,/meridian_runtime:.*verify-full.*dbRuntimePassword/);
  assert.equal(arm.parameters.dbRuntimePassword.type.toLowerCase(),"securestring");
  assert.equal(arm.parameters.assignMonitoringReader.defaultValue,false);
  const assignments = resources.filter(r=>r.type.endsWith("/roleAssignments"));
  assert.equal(assignments.length,3);
  assert.ok(assignments.every(a=>a.scope && a.condition.includes("assignMonitoringReader")));
});

test("invalid egress fails before any Azure call", () => {
  for (const ip of ["0.0.0.0","10.0.0.1/8","*","127.1"]) {
    const result = spawnSync("bash", ["infra/azure/provision.sh","--postgres-ip",ip], {encoding:"utf8",
      env:{PATH:process.env.PATH, MERIDIAN_DB_ADMIN_PASSWORD:"test", MERIDIAN_DB_RUNTIME_PASSWORD:"x".repeat(30)}});
    assert.equal(result.status,2);
    assert.match(result.stderr,/IPv4 addresses/);
  }
});

test("package startup checks the external schema without invoking migrations", () => {
  const script = readFileSync("infra/azure/package.sh","utf8");
  const startup = script.split("<<'SH'\n")[1].split("\nSH\n")[0];
  const shell = "cat() { echo fixture; }; node() { echo \"$1\"; };\n" + startup.replace("exec node server.js","node server.js");
  const run = (mode,user="meridian_runtime") => spawnSync("sh",["-c",shell],{encoding:"utf8",
    env:{MERIDIAN_SCHEMA_MODE:mode,DATABASE_URL:"postgres://"+user+":fixture@example.invalid/meridian?sslmode=verify-full"}});
  const result = run("external");
  assert.equal(result.status,0);
  assert.equal(result.stdout,"scripts/check-schema.mjs\nserver.js\n");
  for (const denied of [run("other"),run(""),run("external","meridianadmin"),run("external","meridian_runtime_admin")]) {
    assert.notEqual(denied.status,0);
    assert.equal(denied.stdout,"");
  }
});
