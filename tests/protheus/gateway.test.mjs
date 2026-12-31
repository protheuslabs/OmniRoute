import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Ledger } from '../../protheus-gateway/ledger.mjs';
import { defaultLimits, periodRange, validateLimits } from '../../protheus-gateway/policy.mjs';
import { createGateway } from '../../protheus-gateway/server.mjs';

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
    return new Response('data: {"choices":[{"delta":{"content":"hello"}}]}\n\ndata: {"usage":{"prompt_tokens":4,"completion_tokens":2}}\n\ndata: [DONE]\n\n');
  };
  const {server}=createGateway({database:'unused',authUrl:'https://auth.example',authPublishableKey:'public',
    upstreamUrl:'http://127.0.0.1:1234',upstreamKey:'private',adminIds:['admin'],
    routes:{auto:{approved:true,freeOnlyEnforced:true,streaming:true,verifiedUntil:Date.now()+60000,contextTokens:100000,maxOutputTokens:8192,provider:'test',model:'test/model'}}},{ledger:f.ledger,fetch:fetcher});
  await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
  const base='http://127.0.0.1:'+server.address().port;
  const headers=user=>({authorization:'Bearer '+f.key,'x-omniroute-user-token':user,'content-type':'application/json'});
  try {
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
    routes:{auto:{approved:true,freeOnlyEnforced:true,streaming:true,verifiedUntil:Date.now()+60000,contextTokens:100000,maxOutputTokens:8192,provider:'first',model:'first/model',
      fallbacks:[{approved:true,freeOnlyEnforced:true,streaming:true,verifiedUntil:Date.now()+60000,contextTokens:100000,maxOutputTokens:8192,provider:'second',model:'second/model'}]}}},{
    ledger:f.ledger,fetch:async(url)=>{
      if(url.endsWith('/auth/v1/user')) return new Response('{"id":"alice"}');
      if(++calls===1) return new Response('',{status:429});
      return new Response('data: {"model":"second/model","choices":[{"delta":{"content":"ok"}}]}\n\ndata: [DONE]\n\n');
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
