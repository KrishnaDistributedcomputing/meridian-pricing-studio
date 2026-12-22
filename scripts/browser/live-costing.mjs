import {chromium} from "@playwright/test";
import {checkCostingDemo} from "./product-demo.mjs";

// Public, read-only check. No account, real customer data or saved estimates.
const browser=await chromium.launch();
try {
  for(const width of [1360,390]){
    const page=await browser.newPage({baseURL:"https://pricing.azuretools.wiki",viewport:{width,height:900}});
    try {
      await checkCostingDemo({page,live:true,step:label=>console.log(width,label)});
      console.log("Passed live costing",width);
    } finally {await page.close();}
  }
} finally {await browser.close();}
