// Development-only HTTP fixture. Synthetic identity and disposable storage.
// Never deploy this fixture or use it for authentication outside local tests.
import { mkdtempSync, rmSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createGateway } from '../../protheus-gateway/server.mjs';

const dir = mkdtempSync(join(tmpdir(), 'protheus-local-gateway-'));
const upstreamUrl = process.env.TEST_GATEWAY_UPSTREAM ?? 'http://127.0.0.1:11434';
const model = process.env.TEST_GATEWAY_MODEL ?? 'qwen2.5:0.5b';
const {server,ledger} = createGateway({
  database:join(dir,'ledger.db'),
  authUrl:'https://identity.invalid', authPublishableKey:'test-only',
  upstreamUrl, upstreamKey:process.env.TEST_GATEWAY_UPSTREAM_KEY_FILE ? readFileSync(process.env.TEST_GATEWAY_UPSTREAM_KEY_FILE,'utf8').trim() : process.env.TEST_GATEWAY_UPSTREAM_KEY ?? 'local-test',
  routes:{auto:{approved:true,freeOnlyEnforced:true,cost:{classification:'verified_free',maxMicrousd:0,basis:'synthetic test only'},streaming:true,providerPinned:true,inputLimitEnforced:true,maxInputTokens:4096,
    verifiedUntil:Date.now()+3600000,contextTokens:8192,maxOutputTokens:4096,
    provider:'local-test',model,reportedModel:process.env.TEST_GATEWAY_REPORTED_MODEL ?? model,reasoningEffort:process.env.TEST_GATEWAY_REASONING_EFFORT}}
}, {fetch:async (url,options)=>{
  if (url === 'https://identity.invalid/auth/v1/user') {
    const user = /^Bearer (test-alice-00000000000000000000000000000000|test-bob-00000000000000000000000000000000)$/.exec(options.headers.authorization)?.[1];
    return new Response(JSON.stringify(user ? {id:user} : {}), {status:user ? 200 : 401});
  }
  return fetch(url,options);
}});
ledger.issueKey('fixture-key','fixture-only-application-key-0000000000000000','runium');
server.listen(Number(process.env.TEST_GATEWAY_PORT ?? 43129),'127.0.0.1',()=>{
  console.log('Local test gateway listening on loopback port '+server.address().port);
});
const stop=()=>server.close(()=>{
  ledger.close(); rmSync(dir,{recursive:true,force:true}); process.exit(0);
});
process.on('SIGINT',stop); process.on('SIGTERM',stop);
