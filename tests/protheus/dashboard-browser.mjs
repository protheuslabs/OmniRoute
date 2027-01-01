// Local synthetic data only. Run with Node 24 and the Playwright Chromium browser installed.
import { Ledger } from '../../protheus-gateway/ledger.mjs';
import { defaultLimits } from '../../protheus-gateway/policy.mjs';
import { createGateway } from '../../protheus-gateway/server.mjs';
import { chromium } from '@playwright/test';
const ledger=new Ledger(':memory:',defaultLimits);
const key='fixture-credential-'.repeat(3);
ledger.issueKey('fixture-key',key,'runium',null,null,true);
for(let i=0;i<18;i++){
 const id='fixture-request-'+i;
 ledger.reserve({id,user:'fixture-user-'+i%3,app:'runium',key:'fixture-key',provider:i%2?'Example A':'Example B',model:i%2?'example/fast':'example/balanced',policy:'auto',tokens:1000});
 ledger.finish(id,{state:i===4?'failed':'success',input:300+i*11,output:100+i*7,duration:800+i*48});
}
const {server}=createGateway({authUrl:'https://fixture.invalid',authPublishableKey:'fixture',upstreamUrl:'http://127.0.0.1:1',upstreamKey:'fixture',adminIds:['fixture-user-0']},{ledger,fetch:async(_url,opts)=>new Response(JSON.stringify({id:opts.headers.authorization.slice(7)}))});
await new Promise(r=>server.listen(0,'127.0.0.1',r));
let browser;
try{
 browser=await chromium.launch({headless:true});
 const page=await browser.newPage({viewport:{width:1100,height:850}});
 await page.goto('http://127.0.0.1:'+server.address().port+'/dashboard');
 await page.locator('#key').fill(key); await page.locator('#token').fill('fixture-user-0');
 await page.getByRole('button',{name:'Connect',exact:true}).click();
 await page.locator('#controls').waitFor();
 await page.locator('#scope').selectOption('admin/usage');
 await page.locator('#refresh').click();
 await page.getByText('Loaded 18 records.',{exact:false}).waitFor();
 await page.locator('#bucket').selectOption('hour'); await page.locator('#dimension').selectOption('model');
 if(await page.locator('#rows tr').count()!==18) throw Error('row count');
 if(await page.locator('#chart [role=listitem]').count()!==2) throw Error('breakdown');
 if(process.env.DASHBOARD_SCREENSHOT) await page.screenshot({path:process.env.DASHBOARD_SCREENSHOT,fullPage:true});
 console.log('Dashboard browser verified: 18 rows, hour grouping, model breakdown, admin fixture.');
}finally{await browser?.close(); await new Promise(r=>server.close(r)); ledger.close();}
