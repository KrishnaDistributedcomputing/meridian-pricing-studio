// Reuse the application's exact Azure queries in an isolated build process.
import { createServer } from "vite";
import { mkdir, writeFile } from "node:fs/promises";
import { resolve,join } from "node:path";
import { gzipSync } from "node:zlib";
if(process.argv.includes("--if-vercel") && process.env.VERCEL_ENV!=="production")process.exit(0);
const directory=resolve(".retail-cache");
await mkdir(directory,{recursive:true});
const server=await createServer({
  configFile:false,envDir:false,appType:"custom",publicDir:false,
  resolve:{alias:{"@":resolve("src"),"server-only":resolve("src/test/server-only-stub.ts")}},
  server:{middlewareMode:true,watch:null,hmr:false},
  optimizeDeps:{noDiscovery:true},
});
try{
  const {collectRates,retailRetrySeconds}=await server.ssrLoadModule("/src/lib/azure/client.ts");
  const {filename}=await server.ssrLoadModule("/src/lib/azure/release-cache.ts");
  const {costModels:catalog}=await server.ssrLoadModule("/src/lib/cost-models/catalog.ts");
  const {regionalCoverage}=await server.ssrLoadModule("/src/lib/cost-models/region-prices.ts");
  const {excludedServices}=await server.ssrLoadModule("/src/lib/cost-models/region-guide.ts");
  const {locate}=await server.ssrLoadModule("/src/lib/cost-models/regions.ts");
  const {priceModel}=await server.ssrLoadModule("/src/lib/cost-models/pricing.ts");
  const priority=["tenant-gateway","expressroute","avd","serverless-api","three-tier"];
  const costModels=[...priority.map(id=>catalog.find(m=>m.id===id)),...catalog.filter(m=>!priority.includes(m.id))]
    .filter(model=>!process.argv.includes("--sample") || model.id==="tenant-gateway");
  const rates=new Map(),written=new Set();
  let regions=0,defaults=0,alternatives=0;
  // Warm the same international quotes in production as in the browser
  // checks, using only the time remaining after the regional USD quotes.
  // Verification requires every rate. The deployment cache is best effort.
  const verifyCurrencies=process.argv.includes("--verify") && !process.argv.includes("--sample");
  const deadline=Date.now()+(verifyCurrencies ? 1600000 : process.argv.includes("--verify") ? 460000 : 305000);
  let cad=0,eur=0;
  let modelId="";
  async function attempt(fn) {
    while(Date.now()<deadline) {
      try {return await fn();} catch(error){
        const seconds=retailRetrySeconds(error);
        console.warn("Retail lookup incomplete",modelId,seconds??"-",String(error).slice(0,200));
        if(!seconds || Date.now()+(seconds+1)*1000>=deadline) return;
        await new Promise(resolve=>setTimeout(resolve,(seconds+1)*1000));
      }
    }
  }
  async function persist(){
    for(const [key,entry] of rates){
      if(written.has(key)) continue;
      const payload=gzipSync(JSON.stringify({key,...entry}));
      await writeFile(join(directory,filename(key)),payload);
      written.add(key);
    }
  }
  await collectRates(rates,async()=>{
    const coverage=new Map();
    for(const model of costModels){
      if(Date.now()>deadline)break;
      modelId=model.id;
      const data=await attempt(()=>regionalCoverage(model));
      if(data){coverage.set(model.id,data);regions++;}
      await persist();
    }
    for(const model of costModels){
      if(Date.now()>deadline)break;
      modelId=model.id;
      const result=await attempt(()=>priceModel(model,model.inputs.map(i=>i.initial)));
      if(result?.quote.monthly>0) defaults++;
      await persist();
    }
    for(const model of costModels){
      if(Date.now()>deadline)break;
      modelId=model.id;
      const data=coverage.get(model.id);
      if(!data) continue;
      // The reported Midwest location, with eligible US and Europe alternatives.
      const location=["northcentralus","eastus","canadaeast","westeurope"].find(id=>
        id!==model.region && id!==model.secondaryRegion && !excludedServices(model.id,id).length && !data.primary[id]);
      const next=location && locate(model,location);
      if(!next) continue;
      const result=await attempt(()=>priceModel(next,model.inputs.map(i=>i.initial)));
      if(result?.quote.monthly>0)alternatives++;
      await persist();
    }
    if(!process.argv.includes("--sample")){
      for(const model of costModels){
        if(Date.now()>deadline)break;
        modelId=model.id+" CAD";
        const result=await attempt(()=>priceModel(model,model.inputs.map(i=>i.initial),model.title,"CAD"));
        if(result?.quote.currency==="CAD" && result.quote.monthly>0)cad++;
        await persist();
      }
      const aks=locate(catalog.find(model=>model.id==="aks-prod"),"westeurope");
      for(const nodes of [6,8]){
        modelId="aks-prod EUR "+nodes;
        const result=await attempt(()=>priceModel(aks,[nodes,4,2000],aks.title,"EUR"));
        if(result?.quote.currency==="EUR" && result.quote.monthly>0)eur++;
        await persist();
      }
    }
  });
  console.log("Retail cache built",JSON.stringify({regions,defaults,alternatives,cad,eur,lookups:written.size}));
  if(verifyCurrencies && (cad!==costModels.length || eur!==2))
    throw Error("Incomplete international price check");
  if(process.argv.includes("--verify") && [regions,defaults,alternatives].some(n=>n!==costModels.length))
    throw Error("Incomplete live price check");
}finally{await server.close();}
