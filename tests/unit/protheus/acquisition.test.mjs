import test from 'node:test';
import assert from 'node:assert/strict';
import { inventory, parseModels, probe } from '../../../scripts/protheus/discover-free.mjs';
import { acquisitionStatus } from '../../../protheus-gateway/acquisition.mjs';

test('discovery inventories keyless transports without approving them', () => {
  const rows=inventory();
  assert.ok(rows.some(r=>r.id==='aihorde' && r.endpoint));
  assert.ok(rows.some(r=>r.id==='codex-app-server' && /CLI/.test(r.reason)));
  assert.ok(rows.every(r=>!r.approved));
});
test('discovery only probes reviewed endpoints and rejects malformed catalogs', async () => {
  await assert.rejects(probe('https://example.com'), /reviewed/);
  assert.throws(()=>parseModels({data:null}), /Invalid/);
  const result=await probe('aihorde', async ()=>new Response(JSON.stringify({data:[
    {id:'chat',context_length:4096,top_provider:{max_completion_tokens:512},x_horde:{workers:2}},
    {id:'image',architecture:{output_modalities:['image']}},
  ]})));
  assert.deepEqual(result.models,[{id:'chat',contextTokens:4096,maxOutputTokens:512,workers:2}]);
  assert.equal(result.approved,false);
});
test('dashboard never invents quota or approval from mere catalog presence', () => {
  const rows=acquisitionStatus({auto:{provider:'groq',approved:false}}, r=>r.approved);
  assert.ok(rows.every(r=>r.status==='not configured' && r.quota==='unknown'));
  assert.equal(acquisitionStatus({auto:{provider:'groq',approved:true}},r=>r.approved).find(r=>r.id==='groq').status,'configured');
});

test('acquisition status requires an authorized administrator', async () => {
  const { mkdtempSync, rmSync } = await import('node:fs');
  const { tmpdir } = await import('node:os');
  const { join } = await import('node:path');
  const { Ledger } = await import('../../../protheus-gateway/ledger.mjs');
  const { createGateway } = await import('../../../protheus-gateway/server.mjs');
  const dir=mkdtempSync(join(tmpdir(),'acquisition-test-'));
  const ledger=new Ledger(join(dir,'ledger.db'));
  ledger.issueKey('admin-key','a'.repeat(48),'runium',null,null,true);
  const {server}=createGateway({authUrl:'https://auth.example',authPublishableKey:'public',
    upstreamUrl:'http://127.0.0.1:1234',upstreamKey:'private',adminIds:['admin']},
    {ledger,fetch:async (_url,opts)=>new Response(JSON.stringify({id:opts.headers.authorization.slice(7)}))});
  await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
  const url='http://127.0.0.1:'+server.address().port+'/admin/acquisition';
  const headers=user=>({authorization:'Bearer '+'a'.repeat(48),'x-omniroute-user-token':user});
  try {
    assert.equal((await fetch(url,{headers:headers('user')})).status,403);
    const response=await fetch(url,{headers:headers('admin')});
    assert.equal(response.status,200);
    const data=await response.json();
    assert.ok(data.providers.every(p=>p.quota==='unknown'));
    assert.ok(!JSON.stringify(data).includes('private'));
  } finally {
    await new Promise(resolve=>server.close(resolve));
    ledger.close(); rmSync(dir,{recursive:true,force:true});
  }
});
