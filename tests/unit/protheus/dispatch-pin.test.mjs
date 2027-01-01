import test from 'node:test';
import assert from 'node:assert/strict';
import { assertProtheusDispatchPin } from '../../../open-sse/handlers/chatCore/protheusDispatchPin.ts';

test('dedicated dispatch rejects missing configuration and changed targets',()=>{
  const env={PROTHEUS_PINNED_DISPATCH:'1',PROTHEUS_PINNED_PROVIDER:'groq',
    PROTHEUS_PINNED_MODEL:'llama',PROTHEUS_PINNED_CONNECTION:'connection',
    PROTHEUS_PINNED_WIRE_MODEL:'llama-wire'};
  const target={provider:'groq',model:'llama',connectionId:'connection',body:{model:'llama-wire'}};
  assert.doesNotThrow(()=>assertProtheusDispatchPin(target,env));
  for(const change of [{provider:'paid'},{model:'other'},{connectionId:'other'},{body:{model:'other'}}])
    assert.throws(()=>assertProtheusDispatchPin({...target,...change},env),/not authorized/);
  assert.throws(()=>assertProtheusDispatchPin(target,{PROTHEUS_PINNED_DISPATCH:'1'}),/not authorized/);
  assert.doesNotThrow(()=>assertProtheusDispatchPin(target,{}));
});

test('outbound pin rejects alternate hosts, models, credentials and redirects',async()=>{
  const {assertProtheusWirePin}=await import('../../../open-sse/executors/protheusWirePin.ts');
  const {createHash}=await import('node:crypto');
  const env={PROTHEUS_PINNED_DISPATCH:'1',PROTHEUS_PINNED_PROVIDER:'groq',
    PROTHEUS_PINNED_MODEL:'model',PROTHEUS_PINNED_CONNECTION:'connection',
    PROTHEUS_PINNED_KEY_SHA256:createHash('sha256').update('secret').digest('hex')};
  const url='https://api.groq.com/openai/v1/chat/completions';
  const init={method:'POST',headers:{authorization:'Bearer secret'},body:JSON.stringify({model:'model'})};
  assert.equal(assertProtheusWirePin('groq',url,init,env).redirect,'error');
  for(const [p,u,i] of [['other',url,init],['groq',url+'?x=1',init],
    ['groq','https://example.com',init],['groq',url,{...init,headers:{authorization:'Bearer other'}}],
    ['groq',url,{...init,body:'{"model":"other"}'}],['groq',url,{...init,body:'{}'}]])
    assert.throws(()=>assertProtheusWirePin(p,u,i,env),/not authorized/);
  assert.throws(()=>assertProtheusWirePin('groq',url,init,{...env,PROTHEUS_PINNED_KEY_SHA256:''}),/not authorized/);
});
