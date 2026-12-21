// Run from the repository root with Bicep on PATH, or set BICEP_PATH.
import { test } from "node:test";
import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { configure } from "./github.mjs";

const plan = { name: "test", group: "group", site: "app", url: "https://example.invalid", cron: "synthetic-cron-value" };
function mock({ ids = true, branch = "main", fail = "", credential } = {}) {
  const state = { client: [], principals: [], credentials: credential ? [credential] : [], roles: [], secrets: [] };
  const run = (tool, args, input) => {
    const cmd = tool + " " + args.join(" ");
    assert.ok(!cmd.includes(plan.cron));
    if (fail && cmd.startsWith(fail)) throw new Error("Access denied");
    if (cmd.startsWith("gh repo view ")) return "org/project";
    if (cmd.startsWith("gh api ")) {
      const path = args[1].slice("repos/org/project".length);
      if (path === "") return JSON.stringify({id:32,owner:{id:17}});
      if (path === "/environments/azure") return JSON.stringify({deployment_branch_policy:{custom_branch_policies:true}});
      if (path.endsWith("/deployment-branch-policies")) return JSON.stringify({total_count:1,branch_policies:[{type:"branch",name:branch}]});
      if (path.endsWith("/customization/sub")) return JSON.stringify({use_default:true,use_immutable_subject:ids});
    }
    if (cmd.startsWith("az ad app list ")) return JSON.stringify(state.client);
    if (cmd.startsWith("az ad app create ")) {
      state.client.push({displayName:"github-test",appId:"client",id:"object"});
      return JSON.stringify(state.client[0]);
    }
    if (cmd.startsWith("az ad app federated-credential list ")) return JSON.stringify(state.credentials);
    if (cmd.startsWith("az ad app federated-credential create ")) {
      state.credentials.push(JSON.parse(args[args.indexOf("--parameters")+1]));
      return "";
    }
    if (cmd.startsWith("az ad sp list ")) return JSON.stringify(state.principals);
    if (cmd.startsWith("az ad sp create ")) {
      state.principals.push({id:"principal"});
      return JSON.stringify(state.principals[0]);
    }
    if (cmd.startsWith("az webapp show ")) return '{"id":"site-id"}';
    if (cmd.startsWith("az account show ")) return '{"id":"subscription","tenantId":"tenant"}';
    if (cmd.startsWith("az role assignment list ")) return JSON.stringify(state.roles);
    if (cmd.startsWith("az role assignment create ")) {
      assert.equal(args[args.indexOf("--scope")+1], "site-id");
      state.roles.push({principalId:"principal", scope:"site-id"});
      return "";
    }
    if (cmd.startsWith("gh secret set ")) {
      if (args[2] === "CRON_SECRET") assert.equal(input,plan.cron);
      state.secrets.push(args[2]); return "";
    }
    if (cmd.startsWith("gh variable set ")) return "";
    throw new Error("Unexpected command");
  };
  return { state, run };
}

test("workflow and federation use one environment subject, with repeatable creation", () => {
  assert.match(readFileSync(".github/workflows/azure-deploy.yml","utf8"), /environment:\s*name: azure\s/);
  for (const ids of [true,false]) {
    const {state,run} = mock({ids});
    configure(plan,run);
    configure(plan,run);
    for (const items of [state.client,state.credentials,state.principals,state.roles]) assert.equal(items.length,1);
    assert.equal(state.credentials[0].subject, ids ? "repo:org@17/project@32:environment:azure" : "repo:org/project:environment:azure");
    assert.equal(state.secrets.length,8);
  }
});

test("stop before publication for broad policies, mismatched issuers, format conflicts and failed writes", () => {
  for (const options of [{branch:"*"}, {credential:{issuer:"wrong"}}, {fail:"az ad app federated-credential create"}, {fail:"az role assignment create"}]) {
    const {state,run} = mock(options);
    assert.throws(() => configure(plan,run));
    assert.equal(state.secrets.length,0);
  }
  assert.throws(() => configure({...plan, format:"names"},mock().run), /conflicts/);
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
  const shell = "node() { echo \"$1\"; };\n" + startup.replace("exec node server.js","node server.js");
  const run = mode => spawnSync("sh",["-c",shell],{encoding:"utf8",env:{MERIDIAN_SCHEMA_MODE:mode,DATABASE_URL:"postgres://meridian_runtime:fixture@example.invalid/meridian"}});
  for (const mode of ["external",""]) {
    const result = run(mode);
    assert.equal(result.status,0);
    assert.equal(result.stdout,"scripts/check-schema.mjs\nserver.js\n");
  }
  assert.equal(run("other").status,1);
});
