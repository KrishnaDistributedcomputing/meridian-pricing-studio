// Read-only. Never print Azure CLI responses, credentials, server names or IPs.
import { spawnSync } from "node:child_process";
import { isIPv4 } from "node:net";
import { pathToFileURL } from "node:url";
import { runtimeConnection } from "./runtime-config.mjs";

function requireState(ok, message) {
  if (!ok) throw new Error(message);
}

export function approvedEgress(addresses) {
  requireState(Array.isArray(addresses) && addresses.length > 0 && addresses.length <= 100 &&
    new Set(addresses).size === addresses.length && addresses.every(ip => {
      if (typeof ip !== "string" || !isIPv4(ip)) return false;
      const [first, second] = ip.split(".").map(Number);
      return first > 0 && first < 224 && ![10,127].includes(first) &&
        !(first === 169 && second === 254) && !(first === 192 && second === 168) &&
        !(first === 172 && second >= 16 && second < 32) && !(first === 100 && second >= 64 && second < 128);
    }), "Supply distinct, approved public IPv4 addresses for app and deployment egress.");
  return addresses;
}

export function verifyNetwork(addresses, outbound, rules) {
  const approved = approvedEgress(addresses);
  const current = typeof outbound === "string" ? outbound.split(",").map(ip => ip.trim()) : [];
  requireState(current.length && current.every(ip => approved.includes(ip)),
    "App Service egress is missing from the approved address list.");
  requireState(Array.isArray(rules) && rules.length === approved.length &&
    new Set(rules.map(r => r?.startIpAddress)).size === approved.length &&
    rules.every(r => r && r.startIpAddress === r.endIpAddress && approved.includes(r.startIpAddress)),
    "The server firewall must match the approved addresses exactly. Review existing rules.");
}

function cli(...args) {
  const proc = spawnSync("az", [...args, "--only-show-errors", "--output", "json"], {
    encoding:"utf8", timeout:60000, maxBuffer:4*1024*1024,
  });
  if (proc.status !== 0) throw new Error("Azure inventory failed.");
  return JSON.parse(proc.stdout);
}

// Site-only identity can neither read nor change a sibling database.
export function verifyApp(env, read = cli) {
  const {TARGET: target, SITE_NAME: site, SITE_GROUP: group, SITE_URL: url, POSTGRES_EGRESS: approved} = env;
  requireState(["azure","azure-staging"].includes(target) && typeof site === "string" &&
    /^[a-z][a-z0-9-]{2,23}-[a-z0-9]{6}$/.test(site) &&
    /-staging-[a-z0-9]{6}$/.test(site) === (target === "azure-staging") &&
    typeof group === "string" && /^[a-zA-Z0-9_][a-zA-Z0-9_.()-]{0,89}$/.test(group) &&
    group.endsWith("-staging") === (target === "azure-staging") &&
    url === "https://" + site + ".azurewebsites.net", "Missing or mismatched protected environment target.");
  const addresses = approvedEgress((approved ?? "").split(",").map(ip => ip.trim()));
  const server = site.slice(0,-7) + "-db-" + site.slice(-6);
  const scope = ["-g",group,"-n",site];
  const app = read("webapp","show",...scope,"--query","{host:defaultHostName,https:httpsOnly,egress:outboundIpAddresses}");
  requireState(app?.https === true && app.host === site+".azurewebsites.net","Unexpected Azure site.");
  const config = read("webapp","config","show",...scope,"--query","{startup:appCommandLine,tls:minTlsVersion,ftps:ftpsState}");
  requireState(config?.startup === "sh start.sh" && ["1.2","1.3"].includes(config.tls) && config.ftps === "Disabled",
    "App Service startup or transport policy differs from the restricted package.");
  const settings = read("webapp","config","appsettings","list",...scope,"--query","[*].{name:name,value:((name=='DATABASE_URL' || name=='MERIDIAN_SCHEMA_MODE' || name=='WEBSITE_RUN_FROM_PACKAGE' || name=='SCM_DO_BUILD_DURING_DEPLOYMENT' || name=='NODE_TLS_REJECT_UNAUTHORIZED') && value)}");
  requireState(Array.isArray(settings) && new Set(settings.map(row=>row.name)).size === settings.length,"Missing application settings.");
  const values = Object.fromEntries(settings.map(row=>[row.name,row.value]));
  requireState(values.MERIDIAN_SCHEMA_MODE === "external" && values.WEBSITE_RUN_FROM_PACKAGE === "1" &&
    values.SCM_DO_BUILD_DURING_DEPLOYMENT === "false" &&
    !Object.keys(values).some(k => /^(?:PG[A-Z_]|DB_ADMIN|MERIDIAN_DB_ADMIN|MERIDIAN_DB_RUNTIME|POSTGRES_|DATABASE_URL_|PRICING_DATABASE_URL)/i.test(k)),
    "Complete the isolated database and startup cutover before uploading the package.");
  requireState(new URL(runtimeConnection(values)).hostname === server+".postgres.database.azure.com",
    "The restricted login targets another server.");
  requireState(read("webapp","config","connection-string","list",...scope,"--query","length(@)") === 0,
    "Unexpected App Service connection strings.");
  const current = app.egress?.split(",").map(ip => ip.trim());
  requireState(current?.length && current.every(ip => addresses.includes(ip)), "Application address drift.");
  return { server, group, addresses, app };
}

export function verifySite(env, read = cli) {
  const { server, group, addresses, app } = verifyApp(env, read);
  const db = read("postgres","flexible-server","show","-g",group,"-n",server,"--query",
    "{host:fullyQualifiedDomainName,state:state,retention:backup.backupRetentionDays}");
  requireState(db?.host===server+".postgres.database.azure.com" && db.state==="Ready" && db.retention >= 7,
    "Database readiness or backup policy check failed.");
  verifyNetwork(addresses,app.egress,read("postgres","flexible-server","firewall-rule","list","-g",group,"--server-name",server));
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  try {
    if (process.argv[2] === "--app-only") {
      verifyApp(process.env);
      console.log("PASS Azure app, runtime connection and approved app egress");
      process.exit(0);
    }
    verifySite(process.env);
    console.log("PASS Azure site, dedicated login, server, exact firewall inventory and backup retention");
  } catch {
    console.error("Release blocked. Check the protected target, read permissions, runtime settings and approved firewall inventory.");
    process.exitCode = 1;
  }
}
