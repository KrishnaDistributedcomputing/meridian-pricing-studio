// Disposable Linux integration test, invoked from the repository root after npm ci.
// No subscription, shared database, network listener outside loopback, or CI secret.
import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";
import { spawnSync } from "node:child_process";
import { cpSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { createServer } from "node:net";
import { resolve } from "node:path";
import pg from "pg";

process.umask(0o077);
for (const name of Object.keys(process.env)) {
  if (/^PG|DATABASE_URL|^MERIDIAN_DB_/.test(name)) delete process.env[name];
}
const root = mkdtempSync("/tmp/meridian-stage-");
const data = root + "/cluster";
const host = "stage-meridian.postgres.database.azure.com";
const ca = root + "/test.crt";
const env = { PATH:"/usr/bin:/bin", HOME:root, LANG:"C" };
const secret = () => randomBytes(32).toString("hex");
const bootstrap = secret(), admin = secret();
let password = secret(), bin, port, started = false;
let stage = "bootstrap";
const clients = new Set();
function command(file, args, vars = {}, ok = true) {
  const child = spawnSync(file,args,{ cwd:root, env:{...env,...vars}, stdio:"pipe", timeout:90000 });
  assert(!child.error && !child.signal);
  // Assertions never echo arguments, output streams or connection strings.
  if (ok && child.status!==0) {
    const state = child.stderr.toString().match(/SQLSTATE ([0-9A-Z]{5})\b/);
    if (state) console.error("Subprocess SQLSTATE",state[1]);
  }
  assert.equal(child.status,ok ? 0 : 1);
}
async function connect(user, pass, database = "meridian") {
  const db = new pg.Client({host:"127.0.0.1",port,user,password:pass,database,
    connectionTimeoutMillis:8000,ssl:false});
  await db.connect();
  clients.add(db);
  return db;
}
async function denied(query,code = "42501") {
  await assert.rejects(query, error => error.code === code);
}

try {
  stage="PostgreSQL version selection";
  const requested = process.env.TEST_PG_VERSION;
  assert(requested === undefined || requested === "16" || requested === "18");
  const installed = readdirSync("/usr/lib/postgresql").map(Number).filter(n=>n>=15).sort((a,b)=>b-a);
  const version = requested === undefined ? installed[0] : Number(requested);
  assert(installed.includes(version)); // Never silently substitute the runner's default major.
  stage="PostgreSQL " + version + " bootstrap";
  bin = "/usr/lib/postgresql/" + version + "/bin/";
  const socket = createServer();
  await new Promise((done,fail)=>socket.once("error",fail).listen(0,"127.0.0.1",done));
  port = socket.address().port;
  await new Promise(done=>socket.close(done));
  writeFileSync(root+"/password",bootstrap+"\n");
  command(bin+"initdb",["-D",data,"-U","stage_root","-A","scram-sha-256","--pwfile="+root+"/password",
    "--locale=C","-E","UTF8"]);
  rmSync(root+"/password");
  command("openssl",["req","-newkey","rsa:2048","-x509","-days","1","-nodes",
    "-subj","/CN="+host,"-addext","subjectAltName=DNS:"+host,
    "-keyout",root+"/test.key","-out",ca]);
  writeFileSync(data+"/postgresql.auto.conf",[
    "listen_addresses='127.0.0.1'","port="+port,"unix_socket_directories='"+root+"'",
    "ssl=on","ssl_cert_file='"+ca+"'","ssl_key_file='"+root+"/test.key'",
    "log_min_error_statement=panic","log_parameter_max_length_on_error=0",
  ].join("\n")+"\n");
  command(bin+"pg_ctl",["-D",data,"-l",root+"/log","-w","start"]);
  started=true;
  const setup = await connect("stage_root",bootstrap,"postgres");
  assert.equal((await setup.query("select current_setting('server_version_num')::int / 10000 as major")).rows[0].major,version);
  // Synthetic credentials contain only hex. The migration owner is not a superuser.
  await setup.query("create role meridianadmin login createrole createdb password '"+admin+"'");
  for(const name of ["meridian","recovery"]) await setup.query("create database "+name+" owner meridianadmin");
  if (version === 16) {
    // Model Flexible Server's schema owner, admin membership and initial PUBLIC
    // CREATE grant. The service's managed-role restrictions require Azure itself.
    // https://learn.microsoft.com/azure/postgresql/security/security-access-control
    stage="Flexible Server schema ownership fixture";
    await setup.query("create role azure_pg_admin nologin");
    await setup.query("grant azure_pg_admin to meridianadmin");
    for (const name of ["meridian","recovery"]) {
      const fixture = await connect("stage_root",bootstrap,name);
      await fixture.query("alter schema public owner to azure_pg_admin");
      await fixture.query("grant create on schema public to public");
      assert.equal((await fixture.query(`select 1 from pg_namespace
        where nspname='public' and nspowner='azure_pg_admin'::regrole
        and pg_has_role('meridianadmin','azure_pg_admin','USAGE')
        and exists (select 1 from aclexplode(nspacl) where grantee=0 and privilege_type='CREATE')`)).rowCount,1);
    }
  }
  const owner = await connect("meridianadmin",admin);
  const tools = resolve("infra/azure");
  for(const dir of ["migrations","db/migrations","db/canvas-migrations","db/planning-migrations","db/pricing-migrations"]) {
    cpSync(dir,root+"/"+dir,{recursive:true});
  }
  // Keep TLS hostname verification and the production entry points intact. The
  // disposable subprocess can only open a TCP connection to this local cluster.
  const hook = root+"/loopback.mjs";
  writeFileSync(hook,`
    import { Socket } from "node:net";
    const connect=Socket.prototype.connect;
    Socket.prototype.connect=function(port,host,...rest) {
      if (Number(port)!==5432 || host!==${JSON.stringify(host)}) throw new Error("Unexpected staging destination");
      return connect.call(this,${port},"127.0.0.1",...rest);
    };
  `);
  const run = (file,args,vars,ok=true) => command(process.execPath,
    ["--import",hook,tools+"/"+file,...args],{NODE_EXTRA_CA_CERTS:ca,...vars},ok);
  const migrate=(ok=true)=>run("migrate.mjs",[host],{
    MERIDIAN_DB_ADMIN_PASSWORD:admin,MERIDIAN_DB_RUNTIME_PASSWORD:password,
  },ok);
  const check=(ok=true)=>run("check-schema.mjs",[],{
    DATABASE_URL:"postgres://meridian_runtime:"+password+"@"+host+":5432/meridian?sslmode=verify-full",
  },ok);

  stage="clean installation";
  migrate();
  stage="readiness";
  check();
  stage="application DML";
  const app=await connect("meridian_runtime",password);
  if (version === 16) {
    assert.equal((await app.query(`select 1 from pg_namespace
      where nspname='public' and nspowner='azure_pg_admin'::regrole
      and not pg_has_role(current_user,'azure_pg_admin','MEMBER')
      and not has_schema_privilege('public','CREATE')`)).rowCount,1);
    console.log("PASS PostgreSQL 16 Azure-style schema ownership and PUBLIC CREATE revocation");
  }
  await app.query("insert into price_cache (cache_key,payload,fetched_at,fresh_until) values ('stage','[]',now(),now()+interval '1 hour')");
  assert.equal((await app.query("update price_cache set fresh_until=now() where cache_key='stage' returning cache_key")).rowCount,1);
  await app.query("select id from users limit 0");
  await app.query("select id from pc_builds limit 0");
  stage="background price refresh";
  const {rows:[job]}=await app.query("insert into price_refresh_runs (trigger) values ('cron') returning id");
  assert.equal((await app.query(`update price_refresh_runs set finished_at=now(),checked=1,refreshed=1,
    changed=0,failed=0,pruned=0,remaining=0,error=null where id=$1 returning id`,[job.id])).rowCount,1);
  console.log("PASS clean migrations, restricted startup, cache writes and refresh job");
  stage="denied runtime operations";
  for (const sql of [
    "create role stage_owner","create database stage_other","create schema stage_private",
    "create table public.stage_table (id integer)","create temp table stage_temp (id integer)",
    "alter table public.users add column unexpected int","delete from schema_migrations where false",
    "update pricing_schema_migrations set name=name where false","truncate price_cache",
    "select setval('price_refresh_runs_id_seq',9)","update agent_jobs set actor=actor where false",
  ]) await denied(app.query(sql));
  stage="privilege drift rejection";
  await owner.query("grant update(actor) on agent_jobs to public");
  check(false);
  await owner.query("revoke update(actor) on agent_jobs from public");
  check();
  console.log("PASS runtime denials and startup refusal after permission drift");

  stage="offline backup";
  const clientVars={PGPASSWORD:admin,PGHOST:"127.0.0.1",PGPORT:String(port),PGUSER:"meridianadmin",PGSSLMODE:"require"};
  command(bin+"pg_dump",["-Fc","-f",root+"/archive","meridian"],clientVars);
  stage="pending migration";
  const pending=root+"/db/migrations/zz_stage.sql";
  const upgrade="create index stage_upgrade on price_cache(fetched_at);";
  writeFileSync(pending,upgrade+"\nselect 1/0;");
  check(false);
  stage="migration rollback";
  migrate(false);
  assert.equal((await owner.query("select to_regclass('public.stage_upgrade') as marker")).rows[0].marker,null);
  assert.equal((await owner.query("select name from schema_migrations where name='zz_stage.sql'")).rowCount,0);
  stage="upgrade and credential rotation";
  writeFileSync(pending,upgrade);
  const previous=password;
  password=secret();
  migrate();
  migrate();
  check();
  await denied(connect("meridian_runtime",previous),"28P01");
  const rotated=await connect("meridian_runtime",password);
  assert.equal((await rotated.query("select name from schema_migrations where name='zz_stage.sql'")).rowCount,1);
  assert.equal((await rotated.query("delete from price_cache where cache_key='stage' returning cache_key")).rowCount,1);
  console.log("PASS blocked pending migration, atomic rollback, additive upgrade, rerun and rotation");

  stage="restore and validate rollback database";
  command(bin+"pg_restore",["--exit-on-error","--no-owner","-d","recovery",root+"/archive"],clientVars);
  // A logical restore into a newly created database does not restore the
  // database-level ACL. Reconcile it before admitting the web process.
  const recoveryOwner=await connect("meridianadmin",admin,"recovery");
  await recoveryOwner.query("begin");
  await recoveryOwner.query("set local search_path = pg_catalog, public");
  await recoveryOwner.query(readFileSync(tools+"/runtime.sql","utf8"));
  await recoveryOwner.query("commit");
  const restored=await connect("meridian_runtime",password,"recovery");
  assert.equal((await restored.query(readFileSync(tools+"/check-runtime.sql","utf8"))).rowCount,1);
  await denied(restored.query("create temp table stage_temp (id integer)"));
  assert.equal((await restored.query("select name from schema_migrations where name='zz_stage.sql'")).rowCount,0);
  assert.equal((await restored.query("select cache_key from price_cache where cache_key='stage'")).rowCount,1);
  assert.equal((await restored.query("select id from price_refresh_runs where id=$1 and finished_at is not null",[job.id])).rowCount,1);
  await denied(restored.query("delete from schema_migrations where false"));
  console.log("PASS isolated PostgreSQL "+version+" backup and rollback restore");
} catch(error) {
  const code=/^[0-9A-Z]{5}$/.test(error.code) ? error.code : "redacted";
  console.error("Staging failed at",stage,code);
  process.exitCode=1;
} finally {
  await Promise.allSettled([...clients].map(client=>client.end()));
  if(started) command(bin+"pg_ctl",["-D",data,"-m","immediate","-w","stop"]);
  rmSync(root,{recursive:true,force:true});
}
