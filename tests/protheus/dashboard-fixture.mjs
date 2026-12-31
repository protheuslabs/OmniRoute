// Local-only visual fixture. Never use these credentials or this fetch stub in deployment.
import { Ledger } from '../../protheus-gateway/ledger.mjs';
import { defaultLimits } from '../../protheus-gateway/policy.mjs';
import { createGateway } from '../../protheus-gateway/server.mjs';
const ledger=new Ledger(':memory:',defaultLimits);
ledger.issueKey('fixture-key','fixture-credential-'.repeat(3),'runium',null,null,true);
for(let i=0;i<18;i++) {
  const id='fixture-request-'+i;
  ledger.reserve({id,user:'fixture-user-'+(i%3),app:'runium',key:'fixture-key',
    provider:i%2?'Example A':'Example B',model:i%2?'example/fast':'example/balanced',policy:'auto',tokens:1000});
  ledger.finish(id,{state:i===4?'failed':'success',input:300+i*11,output:100+i*7,duration:800+i*48});
}
const {server}=createGateway({authUrl:'https://fixture.invalid',authPublishableKey:'fixture',
  upstreamUrl:'http://127.0.0.1:1',upstreamKey:'fixture',adminIds:['fixture-user-0']},{
  ledger,fetch:async(_url,options)=>new Response(JSON.stringify({id:options.headers.authorization.slice(7)}))
});
server.listen(43129,'127.0.0.1',()=>console.log('Fixture dashboard on localhost:43129'));
process.on('SIGTERM',()=>server.close(()=>ledger.close()));
