// Explicit one-request synthetic benchmark. Never accepts user source or credentials.
import { performance } from 'node:perf_hooks';

if (!process.argv.includes('--run-synthetic')) {
  console.error('Pass --run-synthetic to submit one public synthetic coding task.');
  process.exit(1);
}
const endpoint='https://oai.aihorde.net/v1';
const catalog=await fetch(endpoint+'/models',{signal:AbortSignal.timeout(15000),redirect:'error'});
if (!catalog.ok) throw new Error('Catalog unavailable');
const models=(await catalog.json()).data;
const model=models.filter(m=>m.x_horde?.workers>0 && m.architecture?.output_modalities?.includes('text'))
  .sort((a,b)=>b.x_horde.workers-a.x_horde.workers)[0]?.id;
if (!model) throw new Error('No online text worker');
const start=performance.now();
const response=await fetch(endpoint+'/chat/completions',{
  method:'POST',redirect:'error',signal:AbortSignal.timeout(125000),
  headers:{'content-type':'application/json',authorization:'Bearer 0000000000'},
  body:JSON.stringify({model,stream:true,max_tokens:256,messages:[{role:'user',
    content:'Return only a JSON object with a "changes" array containing one object with path "sum.js" and content "export function sum(a, b) { return a + b; }".'}]}),
});
if (!response.ok || !response.body) throw new Error('Inference HTTP '+response.status);
const reader=response.body.getReader(), decoder=new TextDecoder();
let buffer='', text='', first=null, actual=null, complete=false, bytes=0, usage=null;
try {
  for (;;) {
    const {value,done}=await reader.read();
    if (done) break;
    bytes+=value.byteLength;
    if (bytes>100000) throw new Error('Stream size limit exceeded');
    buffer+=decoder.decode(value,{stream:true});
    let newline;
    while ((newline=buffer.indexOf('\n'))>=0) {
      const line=buffer.slice(0,newline).trim(); buffer=buffer.slice(newline+1);
      if (!line.startsWith('data:')) continue;
      const data=line.slice(5).trim();
      if (data==='[DONE]') { complete=true; continue; }
      const chunk=JSON.parse(data);
      actual=chunk.model??actual; usage=chunk.usage??usage;
      const delta=chunk.choices?.[0]?.delta?.content;
      if (typeof delta==='string' && delta) { first??=performance.now(); text+=delta; }
    }
  }
} finally { await reader.cancel().catch(()=>{}); }
let valid=false;
try {
  const parsed=JSON.parse(text);
  valid=Array.isArray(parsed.changes) && parsed.changes.length===1 &&
    parsed.changes[0].path==='sum.js' && parsed.changes[0].content==='export function sum(a, b) { return a + b; }';
} catch { /* Report malformed proposal without retaining output. */ }
console.log(JSON.stringify({checkedAt:new Date().toISOString(),provider:'aihorde',requestedModel:model,
  actualModel:actual,identityMatched:actual===model,streamComplete:complete,
  firstTokenMs:first===null?null:Math.round(first-start),durationMs:Math.round(performance.now()-start),
  proposalValid:valid,providerUsage:usage,usageSource:usage?'provider_reported':'unknown'},null,2));
