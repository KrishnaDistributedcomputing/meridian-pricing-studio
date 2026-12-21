// Deployment identity setup. Fail closed on incomplete CLI/API responses.
// Credential drift is reported for review rather than overwriting unrelated trust.
import { spawnSync } from "node:child_process";
import { pathToFileURL } from "node:url";

function command(tool, args, input) {
  const result = spawnSync(tool, args, { input, encoding: "utf8" });
  if (result.status !== 0) {
    // Do not print command output, parameters or tokens from either CLI.
    throw new Error(`${tool} ${args.slice(0, 3).join(" ")} failed. Check CLI access, permissions and service availability.`);
  }
  return result.stdout.trim();
}

export function configure({ name, group, site, url, format, transition, cron }, run = command) {
  const az = (...args) => JSON.parse(run("az", [...args, "-o", "json"]));
  const repo = run("gh", ["repo", "view", "--json", "nameWithOwner", "-q", ".nameWithOwner"]);
  if (!/^[\w.-]+\/[\w.-]+$/.test(repo)) throw new Error("Cannot identify the GitHub repository.");
  const api = path => JSON.parse(run("gh", ["api", "repos/" + repo + path, "-H", "X-GitHub-Api-Version: 2026-03-10"]));
  const policy = api("/environments/azure").deployment_branch_policy;
  const branches = api("/environments/azure/deployment-branch-policies");
  const allowed = branches.branch_policies?.[0];
  if (!policy?.custom_branch_policies || branches.total_count !== 1 || allowed?.type !== "branch" || allowed.name !== "main") {
    throw new Error("Restrict the azure environment to the main branch only before setup.");
  }

  const settings = api("/actions/oidc/customization/sub");
  if (settings.use_default !== true && settings.include_claim_keys?.join(",") !== "repo,context") {
    throw new Error("Unsupported OIDC template. Review sub customization first.");
  }
  const detected = typeof settings.use_immutable_subject === "boolean" ? (settings.use_immutable_subject ? "ids" : "names") : "";
  if (detected && format && detected !== format) throw new Error("OIDC subject format conflicts with the repository configuration.");
  const mode = detected || format;
  if (!["names", "ids"].includes(mode)) throw new Error("Verify the repository OIDC subject format and set --oidc-subject names or ids.");
  const metadata = api("");
  if (!Number.isSafeInteger(metadata.id) || !Number.isSafeInteger(metadata.owner?.id)) throw new Error("Missing GitHub repository or owner ID.");
  const [owner, project] = repo.split("/");
  const plain = "repo:" + repo;
  const immutable = `repo:${owner}@${metadata.owner.id}/${project}@${metadata.id}`;
  const subject = (mode === "ids" ? immutable : plain) + ":environment:azure";
  const issuer = "https://token.actions.githubusercontent.com";
  const audience = "api://AzureADTokenExchange";
  const valid = item => item.issuer === issuer && item.audiences?.length === 1 && item.audiences[0] === audience;
  const expected = item => valid(item) && item.subject === subject;
  const display = "github-" + name;
  const apps = az("ad", "app", "list", "--display-name", display).filter(item => item.displayName === display);
  if (apps.length > 1) throw new Error("Ambiguous deployment app name. Resolve duplicate registrations before continuing.");
  const app = apps[0] || az("ad", "app", "create", "--display-name", display);
  if (!app?.appId || !app.id) throw new Error("Missing Entra application identifiers.");
  const list = () => az("ad", "app", "federated-credential", "list", "--id", app.id);
  const credentials = list();
  const legacy = credentials.filter(item => !expected(item));
  if (legacy.length) {
    const recognized = legacy.every(item => valid(item) && ["main", "env-azure", "env-azure-ids"].includes(item.name) &&
      [plain, immutable].some(prefix => [prefix + ":ref:refs/heads/main", prefix + ":environment:azure"].includes(item.subject)));
    if (!recognized || !transition) throw new Error("Existing trust differs from the selected environment. Audit it before staging a transition.");
    console.warn("Legacy deployment trust remains active. Verify staging, then retire obsolete credentials explicitly.");
  }
  if (!credentials.some(expected)) {
    const credential = { name: mode === "ids" ? "env-azure-ids" : "env-azure", issuer, subject, audiences: [audience] };
    if (credentials.some(item => item.name === credential.name)) throw new Error("Credential name already used by a different subject.");
    run("az", ["ad", "app", "federated-credential", "create", "--id", app.id, "--parameters", JSON.stringify(credential), "-o", "none"]);
  }
  if (list().filter(expected).length !== 1) throw new Error("Federation verification failed. Check propagation and retry.");

  const principals = az("ad", "sp", "list", "--filter", "appId eq '" + app.appId + "'");
  if (principals.length > 1) throw new Error("Ambiguous deployment principal.");
  const principal = principals[0] || az("ad", "sp", "create", "--id", app.appId);
  const scope = az("webapp", "show", "-g", group, "-n", site).id;
  const { id, tenantId } = az("account", "show");
  if (!principal.id || !scope || !id || !tenantId) throw new Error("Deployment identity or scope unavailable.");
  const assigned = () => az("role", "assignment", "list", "--scope", scope, "--role", "Website Contributor")
    .some(item => item.principalId === principal.id && item.scope?.toLowerCase() === scope.toLowerCase());
  if (!assigned()) {
    run("az", ["role", "assignment", "create", "--assignee-object-id", principal.id, "--assignee-principal-type", "ServicePrincipal",
      "--role", "Website Contributor", "--scope", scope, "-o", "none"]);
  }
  if (!assigned()) throw new Error("Website Contributor verification failed. Check propagation and retry.");
  const secrets = { AZURE_DEPLOY_CLIENT_ID: app.appId, AZURE_DEPLOY_TENANT_ID: tenantId, AZURE_DEPLOY_SUBSCRIPTION_ID: id, CRON_SECRET: cron };
  for (const [key, value] of Object.entries(secrets)) run("gh", ["secret", "set", key, "--repo", repo], value);
  run("gh", ["variable", "set", "AZURE_APP_URL", "--repo", repo, "--body", url]);
  run("gh", ["variable", "set", "AZURE_WEBAPP_NAME", "--repo", repo, "--body", site]);
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  try {
    const [name, group, site, url, format, transition] = process.argv.slice(2);
    if (!process.env.CRON_SECRET) throw new Error("Missing cron credential.");
    configure({ name, group, site, url, format, transition: transition === "1", cron: process.env.CRON_SECRET });
    console.log("Verified azure environment federation and site assignment. Test staging login before retiring older trust.");
  } catch (error) {
    console.error(error instanceof SyntaxError ? "Unexpected Azure or GitHub CLI output." : error.message);
    process.exitCode = 1;
  }
}
