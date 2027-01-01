import { fileURLToPath } from 'node:url';
import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Ledger } from '../../../protheus-gateway/ledger.mjs';
import { defaultLimits, periodRange, validateLimits } from '../../../protheus-gateway/policy.mjs';
import { createGateway } from '../../../protheus-gateway/server.mjs';

function fixture() {
  const dir=mkdtempSync(join(tmpdir(),'protheus-ledger-'));
  const limits=structuredClone(defaultLimits);
  limits.user.hour.requests=2;
  const ledger=new Ledger(join(dir,'ledger.db'),limits);
  const key='a'.repeat(48); ledger.issueKey('app-key',key,'runium');
  return {dir,ledger,key,limits,close(){ledger.close();rmSync(dir,{recursive:true,force:true});}};
}
test('atomic reservations, reconciliation, revocation and duplicate protection',()=>{
  const f=fixture();
  try {
    const request={user:'one',app:'runium',key:'app-key',provider:'p',model:'m',policy:'auto',tokens:100};
    f.ledger.reserve({...request,id:'request-one'});
    assert.throws(()=>f.ledger.reserve({...request,id:'request-one'}),/duplicate_request/);
    f.ledger.reserve({...request,id:'request-two'});
    assert.throws(()=>f.ledger.reserve({...request,id:'request-three'}),/concurrency/);
    f.ledger.finish('request-one',{state:'success',input:10,output:20,duration:12});
    assert.throws(()=>f.ledger.reserve({...request,id:'request-three'}),/hour_requests/);
    f.ledger.finish('request-two',{state:'interrupted',duration:20});
    const rows=f.ledger.rows('one',0,Date.now()+1000);
    assert.equal(rows.find(r=>r.id==='request-one').charged,30);
    assert.equal(rows.find(r=>r.id==='request-two').usage_source,'reserved');
    f.ledger.revoke('app-key');
    assert.equal(f.ledger.authenticate(f.key),undefined);
    assert.throws(()=>f.ledger.reserve({...request,id:'request-four'}),/key_revoked/);
  } finally { f.close(); }
});
test('calendar and rolling windows honor timezone and DST',()=>{
  const now=Date.parse('2026-03-08T18:00:00Z');
  assert.equal(new Date(periodRange('today','America/New_York',now)[0]).toISOString(),'2026-03-08T05:00:00.000Z');
  assert.equal(new Date(periodRange('week','America/New_York',now)[0]).toISOString(),'2026-03-02T05:00:00.000Z');
  assert.equal(new Date(periodRange('month','America/New_York',now)[0]).toISOString(),'2026-03-01T05:00:00.000Z');
  for(const [p,ms] of [['rolling60',3600000],['rolling24',86400000],['rolling7',604800000],['rolling30',2592000000]])
    assert.equal(periodRange(p,'UTC',now)[0],now-ms);
  assert.throws(()=>periodRange('today','Not/AZone',now));
  assert.throws(()=>validateLimits({}));
});
test('gateway authenticates, isolates usage and never dispatches disabled routes',async()=>{
  const f=fixture(); let dispatches=0;
  const fetcher=async(url,opts)=>{
    if(url.endsWith('/auth/v1/user')) {
      const token=opts.headers.authorization.slice(7);
      return new Response(JSON.stringify({id:token}),{status:token==='invalid'?401:200});
    }
    dispatches++;
    return new Response('data: {"model":"test/model","choices":[{"delta":{"content":"hello"}}]}\n\ndata: {"usage":{"prompt_tokens":4,"completion_tokens":2}}\n\ndata: [DONE]\n\n');
  };
  const {server}=createGateway({database:'unused',authUrl:'https://auth.example',authPublishableKey:'public',
    upstreamUrl:'http://127.0.0.1:1234',upstreamKey:'private',adminIds:['admin'],
    routes:{auto:{approved:true,freeOnlyEnforced:true,cost:{classification:'verified_free',maxMicrousd:0,basis:'synthetic test only'},streaming:true,providerPinned:true,inputLimitEnforced:true,maxInputTokens:4096,verifiedUntil:Date.now()+60000,contextTokens:100000,maxOutputTokens:8192,provider:'test',model:'test/model'}}},{ledger:f.ledger,fetch:fetcher});
  await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
  const base='http://127.0.0.1:'+server.address().port;
  const headers=user=>({authorization:'Bearer '+f.key,'x-omniroute-user-token':user,'content-type':'application/json'});
  try {
    assert.equal((await fetch(base+'/ready')).status,401);
    assert.deepEqual(await (await fetch(base+'/ready',{headers:headers('alice')})).json(),{inferenceEnabled:true});
    const payload={model:'auto',messages:[{role:'user',content:'private prompt'}],max_tokens:20};
    const response=await fetch(base+'/v1/chat/completions',{method:'POST',headers:headers('alice'),body:JSON.stringify(payload)});
    assert.equal(response.status,200); await response.text();
    const alice=await (await fetch(base+'/usage',{headers:headers('alice')})).json();
    const bob=await (await fetch(base+'/usage',{headers:headers('bob')})).json();
    assert.equal(alice.rows.length,1); assert.equal(alice.rows[0].charged,6);
    assert.equal(bob.rows.length,0); assert.ok(!JSON.stringify(alice).includes('private prompt'));
    assert.equal((await fetch(base+'/admin/usage',{headers:headers('bob')})).status,403);
    assert.equal((await fetch(base+'/usage',{headers:headers('invalid')})).status,401);
    assert.equal((await fetch(base+'/v1/chat/completions',{method:'POST',headers:headers('alice'),body:JSON.stringify({...payload,model:'paid'})})).status,503);
    assert.equal(dispatches,1);
  } finally { await new Promise(resolve=>server.close(resolve)); f.close(); }
});
test('fallback is restricted to approved routes and attempts remain linked',async()=>{
  const f=fixture(); let calls=0;
  const {server}=createGateway({authUrl:'https://auth.example',authPublishableKey:'public',
    upstreamUrl:'http://127.0.0.1:1234',upstreamKey:'private',
    routes:{auto:{approved:true,freeOnlyEnforced:true,cost:{classification:'verified_free',maxMicrousd:0,basis:'synthetic test only'},streaming:true,providerPinned:true,inputLimitEnforced:true,maxInputTokens:4096,verifiedUntil:Date.now()+60000,contextTokens:100000,maxOutputTokens:8192,provider:'first',model:'first/model',
      fallbacks:[{approved:true,freeOnlyEnforced:true,cost:{classification:'verified_free',maxMicrousd:0,basis:'synthetic test only'},streaming:true,providerPinned:true,inputLimitEnforced:true,maxInputTokens:4096,verifiedUntil:Date.now()+60000,contextTokens:100000,maxOutputTokens:8192,provider:'second',model:'second/model'}]}}},{
    ledger:f.ledger,fetch:async(url)=>{
      if(url.endsWith('/auth/v1/user')) return new Response('{"id":"alice"}');
      if(++calls===1) return new Response('',{status:429});
      return new Response('data: {"model":"second/model","choices":[{"delta":{"content":"ok"}}]}\n\ndata: {"usage":{"prompt_tokens":2,"completion_tokens":1}}\n\ndata: [DONE]\n\n');
    }
  });
  await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
  try {
    const response=await fetch('http://127.0.0.1:'+server.address().port+'/v1/chat/completions',{
      method:'POST',headers:{authorization:'Bearer '+f.key,'x-omniroute-user-token':'alice'},
      body:JSON.stringify({model:'auto',messages:[{role:'user',content:'test'}],max_tokens:10})
    });
    assert.equal(response.status,200); await response.text();
    const rows=f.ledger.rows('alice',0,Date.now()+1000);
    assert.equal(rows.length,2); assert.equal(rows[0].parent_id,rows[1].parent_id);
    assert.deepEqual(rows.map(r=>r.attempt_number).sort(),[1,2]);
    assert.equal(rows.filter(r=>r.state==='success').length,1);
  } finally { await new Promise(resolve=>server.close(resolve)); f.close(); }
});

test('stream validates fragmented frames before forwarding and commits before completion',async()=>{
  const f=fixture();
  const route={approved:true,freeOnlyEnforced:true,cost:{classification:'verified_free',maxMicrousd:0,basis:'synthetic test only'},streaming:true,providerPinned:true,inputLimitEnforced:true,maxInputTokens:4096,verifiedUntil:Date.now()+60000,contextTokens:100000,maxOutputTokens:8192,provider:'local',model:'local/model'};
  let mode='valid';
  const {server}=createGateway({authUrl:'https://auth.example',authPublishableKey:'public',upstreamUrl:'http://127.0.0.1:1234',upstreamKey:'private',routes:{auto:route}},{
    ledger:f.ledger,fetch:async url=>{
      if(url.endsWith('/auth/v1/user')) return new Response('{"id":"alice"}');
      const frames=mode==='valid'
        ? ['data: {"model":"local/model","choices":[{"delta":{"content":"ok"}}]}\r','\n\r','\ndata: {"usage":{"prompt_tokens":2,"completion_tokens":1}}\n\ndata: [DONE]\n\n']
        : ['data: {"model":"paid/model","choices":[{"delta":{"content":"secret"}}]}\n\ndata: [DONE]\n\n'];
      return new Response(new ReadableStream({start(c){for(const frame of frames)c.enqueue(new TextEncoder().encode(frame));c.close();}}));
    }
  });
  await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
  const base='http://127.0.0.1:'+server.address().port;
  const post=()=>fetch(base+'/v1/chat/completions',{method:'POST',headers:{authorization:'Bearer '+f.key,'x-omniroute-user-token':'alice'},body:JSON.stringify({model:'auto',messages:[{role:'user',content:'test'}],max_tokens:10})});
  try {
    const good=await post();
    assert.match(await good.text(),/\[DONE\]/);
    assert.equal(f.ledger.rows('alice',0,Date.now()+1000)[0].state,'success');
    mode='bad';
    await assert.rejects(async()=>{const bad=await post(); await bad.text();});
    const rows=f.ledger.rows('alice',0,Date.now()+1000);
    assert.equal(rows.filter(r=>r.state==='failed').length,1);
    assert.equal(rows.find(r=>r.state==='failed').error,'unexpected_routed_model');
  } finally { await new Promise(resolve=>server.close(resolve)); f.close(); }
});

test('separate SQLite connections serialize concurrent quota reservations',async()=>{
  const {Worker}=await import('node:worker_threads');
  const f=fixture();
  const gate=new SharedArrayBuffer(4);
  const moduleUrl=new URL('../../../protheus-gateway/ledger.mjs',import.meta.url).href;
  const policyUrl=new URL('../../../protheus-gateway/policy.mjs',import.meta.url).href;
  const code=`
    const {workerData,parentPort}=require('node:worker_threads');
    (async()=>{
      const {Ledger}=await import(workerData.moduleUrl);
      const {defaultLimits}=await import(workerData.policyUrl);
      const limits=structuredClone(defaultLimits); limits.user.concurrent=1;
      const ledger=new Ledger(workerData.path,limits);
      parentPort.postMessage('ready');
      Atomics.wait(new Int32Array(workerData.gate),0,0);
      try {
        ledger.reserve({id:workerData.id,user:'alice',app:'runium',key:'app-key',provider:'local',model:'m',policy:'auto',tokens:100});
        parentPort.postMessage('reserved');
      } catch(error) {parentPort.postMessage(error.code);}
      finally {ledger.close();}
    })().catch(error=>{throw error;});
  `;
  const workers=[];
  try {
    const ready=[],results=[];
    for(let i=0;i<6;i++){
      const worker=new Worker(code,{eval:true,workerData:{moduleUrl,policyUrl,path:join(f.dir,'ledger.db'),gate,id:'request-'+i}});
      workers.push(worker);
      let readyResolve,resultResolve;
      ready.push(new Promise(resolve=>readyResolve=resolve));
      results.push(new Promise(resolve=>resultResolve=resolve));
      worker.on('message',message=>message==='ready'?readyResolve():resultResolve(message));
      worker.on('error',error=>{throw error;});
    }
    await Promise.all(ready);
    Atomics.store(new Int32Array(gate),0,1); Atomics.notify(new Int32Array(gate),0);
    const outcomes=await Promise.all(results);
    assert.equal(outcomes.filter(x=>x==='reserved').length,1);
    assert.equal(outcomes.filter(x=>x==='user_concurrency').length,5);
  } finally {await Promise.all(workers.map(w=>w.terminate())); f.close();}
});

test('usage queries isolate records by application as well as user',()=>{
  const f=fixture();
  try {
    f.ledger.issueKey('other-key','b'.repeat(48),'other');
    const request={user:'alice',provider:'p',model:'m',policy:'auto',tokens:10};
    f.ledger.reserve({...request,id:'one',app:'runium',key:'app-key'});
    f.ledger.finish('one',{state:'success',input:1,output:1,duration:1});
    f.ledger.reserve({...request,id:'two',app:'other',key:'other-key'});
    f.ledger.finish('two',{state:'success',input:1,output:1,duration:1});
    assert.equal(f.ledger.rows('alice',0,Date.now()+1000,'runium').length,1);
    assert.equal(f.ledger.summary('alice',0,Date.now()+1000,'runium').totals.requests,1);
  } finally {f.close();}
});

test('reported model aliases are explicit and exact',async()=>{
  const f=fixture();
  const {server}=createGateway({authUrl:'https://auth.example',authPublishableKey:'public',
    upstreamUrl:'http://127.0.0.1:1234',upstreamKey:'private',
    routes:{auto:{approved:true,freeOnlyEnforced:true,cost:{classification:'verified_free',maxMicrousd:0,basis:'synthetic test only'},streaming:true,providerPinned:true,inputLimitEnforced:true,maxInputTokens:4096,verifiedUntil:Date.now()+60000,
      contextTokens:100000,maxOutputTokens:8192,provider:'local',model:'ollama/model',reportedModel:'model'}}},{
    ledger:f.ledger,fetch:async url=>url.endsWith('/auth/v1/user')
      ? new Response('{"id":"alice"}')
      : new Response('data: {"model":"model","choices":[{"delta":{"content":"ok"}}]}\n\ndata: {"usage":{"prompt_tokens":2,"completion_tokens":1}}\n\ndata: [DONE]\n\n')
  });
  await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
  try {
    const response=await fetch('http://127.0.0.1:'+server.address().port+'/v1/chat/completions',{
      method:'POST',headers:{authorization:'Bearer '+f.key,'x-omniroute-user-token':'alice'},
      body:JSON.stringify({model:'auto',messages:[{role:'user',content:'test'}],max_tokens:10})
    });
    assert.ok((await response.text()).includes('[DONE]'));
    assert.equal(f.ledger.rows('alice',0,Date.now()+1000)[0].actual_model,'model');
  } finally {await new Promise(resolve=>server.close(resolve));f.close();}
});

test('exclusive ownership permits immediate crash recovery without interrupting another gateway',()=>{
  const f=fixture();
  const second=new Ledger(join(f.dir,'ledger.db'),f.limits);
  const request={id:'pending',user:'alice',app:'runium',key:'app-key',provider:'p',model:'m',policy:'auto',tokens:10};
  const config={authUrl:'https://auth.example',authPublishableKey:'public',upstreamUrl:'http://127.0.0.1:1234',upstreamKey:'private'};
  try {
    f.ledger.reserve(request);
    assert.throws(()=>f.ledger.recover(),/ownership required/);
    createGateway(config,{ledger:f.ledger});
    assert.equal(f.ledger.rows('alice',0,Date.now()+1000)[0].state,'interrupted');
    assert.throws(()=>createGateway(config,{ledger:second}),/already owned/);
    f.ledger.reserve({...request,id:'live'});
    assert.throws(()=>second.recover(),/ownership required/);
    assert.equal(f.ledger.rows('alice',0,Date.now()+1000).find(r=>r.id==='live').state,'pending');
  } finally {f.ledger.releaseOwnership();second.close();f.close();}
});

test('failure is not acknowledged when the ledger cannot commit',async()=>{
  const f=fixture();
  const {server}=createGateway({authUrl:'https://auth.example',authPublishableKey:'public',
    upstreamUrl:'http://127.0.0.1:1234',upstreamKey:'private',
    routes:{auto:{approved:true,freeOnlyEnforced:true,cost:{classification:'verified_free',maxMicrousd:0,basis:'synthetic test only'},streaming:true,providerPinned:true,inputLimitEnforced:true,
      maxInputTokens:4096,verifiedUntil:Date.now()+60000,contextTokens:8192,maxOutputTokens:4096,provider:'p',model:'m'}}},{
    ledger:f.ledger,fetch:async url=>url.endsWith('/auth/v1/user') ? new Response('{"id":"alice"}') : new Response('',{status:429})
  });
  await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
  const original=f.ledger.finish.bind(f.ledger);
  f.ledger.finish=()=>{throw new Error('disk failure');};
  try {
    const response=await fetch('http://127.0.0.1:'+server.address().port+'/v1/chat/completions',{
      method:'POST',headers:{authorization:'Bearer '+f.key,'x-omniroute-user-token':'alice'},
      body:JSON.stringify({model:'auto',messages:[{role:'user',content:'test'}],max_tokens:10})
    });
    assert.equal(response.status,503);
    assert.equal((await response.json()).error,'ledger_unavailable');
  } finally {f.ledger.finish=original;await new Promise(resolve=>server.close(resolve));f.close();}
});

test('routes without hard bounds and provider pinning never dispatch',async()=>{
  const f=fixture(); let dispatched=0;
  const {server}=createGateway({authUrl:'https://auth.example',authPublishableKey:'public',
    upstreamUrl:'http://127.0.0.1:1234',upstreamKey:'private',
    routes:{auto:{approved:true,freeOnlyEnforced:true,cost:{classification:'verified_free',maxMicrousd:0,basis:'synthetic test only'},streaming:true,verifiedUntil:Date.now()+60000,
      contextTokens:8192,maxOutputTokens:4096,provider:'p',model:'m'}}},{
    ledger:f.ledger,fetch:async url=>{if(url.endsWith('/auth/v1/user')) return new Response('{"id":"alice"}');dispatched++;return new Response();}
  });
  await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
  try {
    const response=await fetch('http://127.0.0.1:'+server.address().port+'/v1/chat/completions',{
      method:'POST',headers:{authorization:'Bearer '+f.key,'x-omniroute-user-token':'alice'},
      body:JSON.stringify({model:'auto',messages:[{role:'user',content:'test'}],max_tokens:10})
    });
    assert.equal(response.status,503);assert.equal(dispatched,0);
  } finally {await new Promise(resolve=>server.close(resolve));f.close();}
});

test('reported usage above reservation is recorded and suspends further dispatch',()=>{
  const f=fixture();
  const request={user:'alice',app:'runium',key:'app-key',provider:'p',model:'m',policy:'auto',tokens:10};
  try {
    f.ledger.reserve({...request,id:'first'});
    f.ledger.finish('first',{state:'failed',input:80,output:20,duration:1,error:'provider_exceeded_verified_bound'});
    assert.equal(f.ledger.rows('alice',0,Date.now()+1000)[0].charged,100);
    assert.throws(()=>f.ledger.reserve({...request,id:'second'}),/route_suspended/);
  } finally {f.close();}
});

test('only empty OmniRoute heartbeat chunks are ignored',async()=>{
  const f=fixture();
  let malicious=false;
  const {server}=createGateway({authUrl:'https://auth.example',authPublishableKey:'public',upstreamUrl:'http://127.0.0.1:1234',upstreamKey:'private',
    routes:{auto:{approved:true,freeOnlyEnforced:true,cost:{classification:'verified_free',maxMicrousd:0,basis:'synthetic test only'},streaming:true,providerPinned:true,inputLimitEnforced:true,maxInputTokens:4096,
      verifiedUntil:Date.now()+60000,contextTokens:8192,maxOutputTokens:4096,provider:'p',model:'m'}}},{
    ledger:f.ledger,fetch:async url=>{
      if(url.endsWith('/auth/v1/user')) return new Response('{"id":"alice"}');
      const frames=[
        {object:'chat.completion.chunk',model:'keepalive',choices:malicious ? [{delta:{content:'bad'}}] : []},
        {object:'chat.completion.chunk',model:'m',choices:[{delta:{content:'ok'}}]},
        {model:'m',usage:{prompt_tokens:2,completion_tokens:1},choices:[]}
      ];
      return new Response(frames.map(x=>'data: '+JSON.stringify(x)+'\n\n').join('')+'data: [DONE]\n\n');
    }
  });
  await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
  const post=()=>fetch('http://127.0.0.1:'+server.address().port+'/v1/chat/completions',{
    method:'POST',headers:{authorization:'Bearer '+f.key,'x-omniroute-user-token':'alice'},
    body:JSON.stringify({model:'auto',messages:[{role:'user',content:'test'}],max_tokens:10})
  });
  try {
    const response=await post();const output=await response.text();
    assert.ok(output.includes('[DONE]'));assert.ok(!output.includes('keepalive'));
    malicious=true;
    await assert.rejects(async()=>{const r=await post();await r.text();});
    assert.equal(f.ledger.rows('alice',0,Date.now()+1000).filter(r=>r.error==='unexpected_routed_model').length,1);
  } finally {await new Promise(resolve=>server.close(resolve));f.close();}
});

test('money reservations enforce calendar budgets atomically and reject unknown history', async () => {
  const {validateMoneyLimits,moneyWindowStart}=await import('../../../protheus-gateway/money.mjs');
  const f=fixture();
  try {
    const limits=validateMoneyLimits();
    assert.equal(limits.platform.day,0);
    assert.throws(()=>validateMoneyLimits({}),/Invalid monetary limit/);
    assert.equal(new Date(moneyWindowStart('week',Date.parse('2026-03-08T12:00:00Z'))).toISOString(),'2026-03-02T00:00:00.000Z');
    const budgets=Object.fromEntries(['user','app','provider','platform'].map(s=>[s,{day:10,week:20,month:30}]));
    f.ledger.moneyLimits=validateMoneyLimits(budgets);
    budgets.app.day=20;
    const r={user:'alice',app:'runium',key:'app-key',provider:'p',model:'m',policy:'auto',tokens:10,maxCostMicrousd:6,costBasis:'test bound'};
    f.ledger.reserve({...r,id:'money-one'});
    f.ledger.finish('money-one',{state:'interrupted',duration:10});
    assert.throws(()=>f.ledger.reserve({...r,id:'money-two',user:'bob'}),/provider_day_money/);
    assert.equal(f.ledger.db.prepare('SELECT count(*) n FROM money_reservations').get().n,1);
    assert.throws(()=>f.ledger.reserve({...r,id:'missing-cost',maxCostMicrousd:undefined}),/unknown_cost/);
    f.ledger.moneyLimits=null;
    f.ledger.reserve({...r,id:'legacy'});
    f.ledger.finish('legacy',{state:'failed',duration:1});
    f.ledger.moneyLimits=budgets;
    assert.throws(()=>f.ledger.reserve({...r,id:'unknown-history',user:'bob',maxCostMicrousd:0}),/unknown_historical_cost/);
  } finally {f.close();}
});

test('user revocation and retention preserve quota history and remove old records', () => {
  const f=fixture();
  try {
    const r={user:'alice',app:'runium',key:'app-key',provider:'p',model:'m',policy:'auto',tokens:10};
    f.ledger.reserve({...r,id:'retained'});
    f.ledger.finish('retained',{state:'success',input:2,output:1,duration:1});
    f.ledger.revokeUser('alice',true);
    assert.equal(f.ledger.identityActive('app-key','alice'),false);
    assert.throws(()=>f.ledger.reserve({...r,id:'blocked'}),/user_revoked/);
    assert.match(f.ledger.db.prepare('SELECT user_id FROM requests WHERE id=?').get('retained').user_id,/^deleted:/);
    assert.throws(()=>f.ledger.purgeBefore(Date.now()-1000),/30 days/);
    f.ledger.db.prepare('UPDATE requests SET created=? WHERE id=?').run(0,'retained');
    assert.equal(f.ledger.purgeBefore(Date.now()-31*86400000),1);
    assert.equal(f.ledger.db.prepare('SELECT count(*) n FROM attempts').get().n,0);
    assert.equal(f.ledger.db.prepare('SELECT count(*) n FROM lifecycle_audit').get().n,2);
  } finally {f.close();}
});

test('revoking a user during a stream prevents further output',async()=>{
  const f=fixture();
  const route={approved:true,freeOnlyEnforced:true,cost:{classification:'verified_free',maxMicrousd:0,basis:'test'},streaming:true,providerPinned:true,inputLimitEnforced:true,maxInputTokens:100,verifiedUntil:Date.now()+60000,contextTokens:1000,maxOutputTokens:100,provider:'p',model:'m'};
  const {server}=createGateway({authUrl:'https://auth.example',authPublishableKey:'public',upstreamUrl:'http://127.0.0.1:1234',upstreamKey:'private',routes:{auto:route}},{
    ledger:f.ledger,fetch:async url=>{
      if(url.endsWith('/auth/v1/user')) return new Response('{"id":"alice"}');
      return new Response(new ReadableStream({start(c){
        f.ledger.revokeUser('alice');
        c.enqueue(new TextEncoder().encode('data: {"model":"m","choices":[{"delta":{"content":"private"}}]}\n\ndata: {"usage":{"prompt_tokens":2,"completion_tokens":1}}\n\ndata: [DONE]\n\n'));
        c.close();
      }}));
    }
  });
  await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
  try {
    await assert.rejects(async()=>{
      const response=await fetch('http://127.0.0.1:'+server.address().port+'/v1/chat/completions',{method:'POST',headers:{authorization:'Bearer '+f.key,'x-omniroute-user-token':'token'},body:JSON.stringify({model:'auto',messages:[{role:'user',content:'test'}],max_tokens:10})});
      await response.text();
    });
    assert.equal(f.ledger.rows('alice',0,Date.now()+1000)[0].error,'identity_revoked');
    const usage=await fetch('http://127.0.0.1:'+server.address().port+'/usage',{headers:{authorization:'Bearer '+f.key,'x-omniroute-user-token':'token'}});
    assert.equal(usage.status,401);
  } finally {await new Promise(resolve=>server.close(resolve)); f.close();}
});

test('purge preserves the entire calendar month on day 31',()=>{
  const f=fixture();
  try {
    f.ledger.now=()=>Date.parse('2026-01-31T18:00:00Z');
    assert.throws(()=>f.ledger.purgeBefore(Date.parse('2026-01-01T12:00:00Z')),/30 days/);
    assert.equal(f.ledger.purgeBefore(Date.parse('2026-01-01T00:00:00Z')),0);
  } finally {f.close();}
});

test('disconnect during authentication never dispatches',async()=>{
  const {request}=await import('node:http');
  const f=fixture(); let release,entered,dispatches=0;
  const authStarted=new Promise(r=>entered=r), authWait=new Promise(r=>release=r);
  const route={approved:true,freeOnlyEnforced:true,cost:{classification:'verified_free',maxMicrousd:0,basis:'test'},streaming:true,providerPinned:true,inputLimitEnforced:true,maxInputTokens:100,verifiedUntil:Date.now()+60000,contextTokens:1000,maxOutputTokens:100,provider:'p',model:'m'};
  const {server}=createGateway({authUrl:'https://auth.example',authPublishableKey:'public',upstreamUrl:'http://127.0.0.1:1234',upstreamKey:'private',routes:{auto:route}},{
    ledger:f.ledger,fetch:async url=>{
      if(url.endsWith('/auth/v1/user')) {entered(); await authWait; return new Response('{"id":"alice"}');}
      dispatches++; return new Response('',{status:500});
    }
  });
  await new Promise(r=>server.listen(0,'127.0.0.1',r));
  try {
    const req=request('http://127.0.0.1:'+server.address().port+'/v1/chat/completions',{method:'POST',headers:{authorization:'Bearer '+f.key,'x-omniroute-user-token':'token'}});
    req.on('error',()=>{});
    req.end(JSON.stringify({model:'auto',messages:[{role:'user',content:'test'}],max_tokens:10}));
    await authStarted;
    req.destroy();
    await new Promise(r=>setTimeout(r,30));
    release();
    await new Promise(r=>setTimeout(r,30));
    assert.equal(dispatches,0);
    assert.equal(f.ledger.rows('alice',0,Date.now()+1000).length,0);
  } finally {release(); await new Promise(r=>server.close(r)); f.close();}
});

test('consistent backup restores the ledger without overwriting an existing file',async()=>{
  const {execFile}=await import('node:child_process');
  const {promisify}=await import('node:util');
  const {DatabaseSync}=await import('node:sqlite');
  const run=promisify(execFile);
  const f=fixture();
  const script=fileURLToPath(new URL('../../../protheus-gateway/backup.mjs',import.meta.url));
  const dest=join(f.dir,'backup.db'), restored=join(f.dir,'restored.db');
  try {
    f.ledger.reserve({id:'backup-request',user:'alice',app:'runium',key:'app-key',provider:'p',model:'m',policy:'auto',tokens:10});
    f.ledger.finish('backup-request',{state:'success',input:2,output:1,duration:1});
    const result=await run(process.execPath,[script,join(f.dir,'ledger.db'),dest]);
    assert.equal(JSON.parse(result.stdout).status,'verified');
    await assert.rejects(()=>run(process.execPath,[script,join(f.dir,'ledger.db'),dest]));
    await run(process.execPath,[script,dest,restored]);
    const copy=new DatabaseSync(restored,{readOnly:true});
    try {assert.equal(copy.prepare('SELECT charged FROM requests WHERE id=?').get('backup-request').charged,3);}
    finally {copy.close();}
  } finally {f.close();}
});
