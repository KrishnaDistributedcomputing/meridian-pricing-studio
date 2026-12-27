import { test } from "node:test";
import assert from "node:assert/strict";
import { verifySite, verifyApp, approvedEgress, verifyNetwork } from "./release-check.mjs";
import { ready } from "./health.mjs";
import { readFileSync } from "node:fs";

const ip = "20.30.40.50", runner = "20.30.40.51";
const rule = ip => ({startIpAddress:ip,endIpAddress:ip});
function fixture(staging = true) {
  const name = staging ? "sample-staging" : "sample";
  const site = name + "-abc123", host = site + ".azurewebsites.net";
  const server = name + "-db-abc123.postgres.database.azure.com";
  const env = { SITE_GROUP:"rg-"+name, SITE_NAME:site, SITE_URL:"https://"+host,
    TARGET:staging ? "azure-staging" : "azure", POSTGRES_EGRESS:ip+","+runner };
  const data = {
    app:{host,https:true,egress:ip}, config:{startup:"sh start.sh",tls:"1.2",ftps:"Disabled"},
    settings:{DATABASE_URL:"postgres://meridian_runtime:test@"+server+":5432/meridian?sslmode=verify-full",
      MERIDIAN_SCHEMA_MODE:"external",WEBSITE_RUN_FROM_PACKAGE:"1",SCM_DO_BUILD_DURING_DEPLOYMENT:"false"},
    extra:0, db:{state:"Ready",host:server,retention:7}, rules:[rule(ip),rule(runner)],
  };
  let dbReads = 0;
  function read(...args) {
    assert.equal(args[args.indexOf("-g")+1],env.SITE_GROUP);
    if (args[0] === "postgres") {
      dbReads++;
      assert.ok(args.includes(name+"-db-abc123"));
      return args[2] === "show" ? data.db : data.rules;
    }
    assert.ok(args.includes(site));
    if (args[1] === "show") return data.app;
    if (args[2] === "show") return data.config;
    if (args[2] === "appsettings") return Object.entries(data.settings).map(([name,value])=>({name,value}));
    if (args[2] === "connection-string") return data.extra;
    throw new Error("Unexpected CLI call");
  }
  return { env, data, read, reads:()=>dbReads };
}

test("operator verifies both scopes, application deployment uses only its site", () => {
  for (const staging of [true,false]) {
    const {env,read,reads} = fixture(staging);
    verifyApp(env,read);
    assert.equal(reads(),0);
    verifySite(env,read);
    assert.equal(reads(),2);
  }
});
test("reject ambiguous, stale, private or blanket firewall entries", () => {
  for (const list of [[],[ip,ip],["0.0.0.0"],["127.0.0.1"],["10.0.0.1"],["192.168.0.2"],["172.18.0.1"],["::1"],["*"]]) {
    assert.throws(()=>approvedEgress(list));
  }
  for (const rules of [[],[rule(ip)],[rule(ip),rule(ip)],[rule(ip),rule("0.0.0.0")],
    [rule(ip),{...rule(runner),endIpAddress:ip}],[rule(ip),rule(runner),rule("20.30.40.52")]]) {
    assert.throws(()=>verifyNetwork([ip,runner],ip,rules));
  }
  assert.throws(()=>verifyNetwork([ip],ip+","+runner,[rule(ip)]));
});
test("reject cross-environment selection, admin paths, stale config, denied access and backup drift", () => {
  for (const alter of [
    f=>f.env.TARGET="azure", f=>f.env.SITE_GROUP="rg-prod", f=>f.env.SITE_URL+="/",
    f=>f.data.app.egress="20.30.40.60", f=>f.data.app.https=false, f=>f.data.config.ftps="AllAllowed",
    f=>f.data.config.tls="1.0", f=>f.data.config.startup="npm start", f=>f.data.extra=1,
    f=>f.data.settings.MERIDIAN_SCHEMA_MODE="", f=>f.data.settings.PGPASSWORD="fixture",
    f=>f.data.settings.DATABASE_URL_UNPOOLED="fixture", f=>f.data.settings.NODE_TLS_REJECT_UNAUTHORIZED="0",
    f=>f.data.settings.DATABASE_URL=f.data.settings.DATABASE_URL.replace("meridian_runtime","meridianadmin"),
    f=>f.data.settings.DATABASE_URL=f.data.settings.DATABASE_URL.replace("sample-staging","sample"),
    f=>f.data.db.retention=6, f=>f.data.db.state="Stopped", f=>f.data.db.host="other",
    f=>f.read=()=>{ throw new Error("Permission denied"); },
  ]) {
    const f=fixture(); alter(f);
    assert.throws(()=>verifySite(f.env,f.read));
  }
});
test("health requires the deployed revision, no redirects or stale responses",async ()=>{
  const sha="a".repeat(40), url=fixture().env.SITE_URL;
  const request = (revision,status=200) => async (_path,options)=>{
    assert.equal(options.redirect,"error");
    return Response.json({ready:true,revision},{status});
  };
  assert.equal(await ready(url,sha,request(sha)),true);
  assert.equal(await ready(url,sha,request(sha,302)),false);
  assert.equal(await ready(url,sha,request("b".repeat(40))),false);
  assert.equal(await ready(url,sha,async()=>new Response("ok")),false);
});
test("only main deploy jobs use OIDC, after isolated security validation",()=>{
  const workflow=readFileSync(".github/workflows/azure-deploy.yml","utf8");
  assert.doesNotMatch(workflow.split("\n  staging:")[0],/id-token: write/);
  assert.match(workflow,/needs: \[checks, security\]/);
  assert.match(workflow,/name: azure-staging\s/);
  assert.match(workflow,/github.ref == 'refs\/heads\/main'/);
  assert.equal(workflow.match(/id-token: write/g)?.length,2);
  assert.doesNotMatch(workflow,/secrets: inherit|MERIDIAN_DB_ADMIN_PASSWORD|pull_request_target/);
});
