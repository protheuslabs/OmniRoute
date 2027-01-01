"""Opt-in local fork and gateway smoke test. Requires npm run build:release and local Ollama.
Uses disposable data, a random dashboard password and synthetic user identities.
Never use this fixture as a production identity service.
"""
from pathlib import Path
import os,subprocess,tempfile,socket,time,urllib.request,urllib.error,signal,secrets,json,http.cookiejar
csrf=None
jar=http.cookiejar.CookieJar()
opener=urllib.request.build_opener(urllib.request.HTTPCookieProcessor(jar))
if os.environ.get('PROTHEUS_TEST_LOCAL_INFERENCE') != '1':
 raise SystemExit('Set PROTHEUS_TEST_LOCAL_INFERENCE=1 to authorize local inference.')
root=str(Path(__file__).resolve().parents[2])
def port():
 with socket.socket() as s:s.bind(('127.0.0.1',0));return s.getsockname()[1]
def req(base,path,data=None,key=None,extra=None):
 headers={'Content-Type':'application/json','Origin':base}
 if csrf:headers['x-omniroute-csrf']=csrf
 if key:headers['Authorization']='Bearer '+key
 headers.update(extra or {})
 r=urllib.request.Request(base+path,data=json.dumps(data).encode() if data is not None else None,headers=headers)
 try:
  with opener.open(r,timeout=60) as resp:return resp.status,resp.read()
 except urllib.error.HTTPError as e:return e.code,e.read()
def stop(p):
 if p and p.poll() is None:
  os.killpg(p.pid,signal.SIGTERM)
  try:p.wait(timeout=10)
  except subprocess.TimeoutExpired:os.killpg(p.pid,signal.SIGKILL);p.wait()
with tempfile.TemporaryDirectory(prefix='protheus-fork-e2e-') as d:
 p=g=None
 try:
  n=port();base='http://127.0.0.1:'+str(n);password=secrets.token_urlsafe(32)
  env={'PATH':os.environ['PATH'],'TMPDIR':d};env.update(HOME=d,DATA_DIR=d+'/data',PORT=str(n),HOSTNAME='127.0.0.1',NODE_ENV='production',
   OMNIROUTE_SKIP_SYSTEM_TRUST='1',NEXT_TELEMETRY_DISABLED='1',REQUIRE_API_KEY='true',API_KEY_SECRET=secrets.token_hex(32),JWT_SECRET=secrets.token_hex(32),INITIAL_PASSWORD=password)
  with open(d+'/server.log','w') as log:
   p=subprocess.Popen(['node','dist/server.js'],cwd=root,env=env,stdout=log,stderr=subprocess.STDOUT,start_new_session=True)
   for _ in range(90):
    if p.poll() is not None:raise RuntimeError('fork exited')
    try:
     if req(base,'/api/health')[0]==200:break
    except OSError:pass
    time.sleep(1)
   else:raise RuntimeError('fork health timeout')
   status,body=req(base,'/api/auth/login',{'password':password})
   print('dashboard_login',status,flush=True)
   if status!=200:raise RuntimeError('dashboard login failed')
   status,body=req(base,'/api/auth/csrf')
   if status!=200 or not json.loads(body).get('token'):raise RuntimeError('csrf unavailable')
   csrf=json.loads(body)['token']
   status,body=req(base,'/api/providers',{'provider':'ollama-local','name':'Protheus local evaluation','allowNoCredential':True,'allowOverwrite':False,'providerSpecificData':{'baseUrl':'http://127.0.0.1:11434/v1'}})
   print('provider_create',status,flush=True)
   if status not in (200,201):
    raise RuntimeError('provider creation failed: '+str(status))
   status,body=req(base,'/api/keys',{'name':'Protheus local evaluation','modelAccessMode':'restricted','allowedModels':['ollama-local/qwen3.5:4b'],'noLog':True})
   print('key_create',status,flush=True)
   if status not in (200,201):raise RuntimeError('key creation failed')
   key=json.loads(body)['key']
   status,body=req(base,'/v1/chat/completions',{'model':'ollama-local/qwen3.5:4b','messages':[{'role':'user','content':'Reply with READY only.'}],'max_tokens':100,'reasoning_effort':'none','stream':True,'stream_options':{'include_usage':True}},key)
   events=[json.loads(l[5:].strip()) for l in body.decode().splitlines() if l.startswith('data:') and l[5:].strip()!='[DONE]']
   print('fork_inference',status,'done',b'[DONE]' in body,'models',sorted(set(str(e.get('model')) for e in events)),'usage',[(e['usage'].get('prompt_tokens'),e['usage'].get('completion_tokens')) for e in events if e.get('usage')],flush=True)
   if status!=200 or b'[DONE]' not in body:raise RuntimeError('fork inference failed')
   gn=port();gb='http://127.0.0.1:'+str(gn)
   genv={'PATH':os.environ['PATH'],'HOME':d,'TMPDIR':d};genv.update(TEST_GATEWAY_PORT=str(gn),TEST_GATEWAY_UPSTREAM=base,TEST_GATEWAY_UPSTREAM_KEY=key,
     TEST_GATEWAY_MODEL='ollama-local/qwen3.5:4b',TEST_GATEWAY_REPORTED_MODEL='qwen3.5:4b',TEST_GATEWAY_REASONING_EFFORT='none')
   with open(d+'/gateway.log','w') as glog:
    g=subprocess.Popen(['node','tests/protheus/local-gateway-fixture.mjs'],cwd=root,env=genv,stdout=glog,stderr=subprocess.STDOUT,start_new_session=True)
    for _ in range(20):
     try:
      if req(gb,'/health')[0]==200:break
     except OSError:pass
     time.sleep(.5)
    else:raise RuntimeError('gateway startup failed')
    status,body=req(gb,'/v1/chat/completions',{'model':'auto','messages':[{'role':'user','content':'Reply with READY only.'}],'max_tokens':100,'stream':True},
      'fixture-only-application-key-0000000000000000',{'x-omniroute-user-token':'test-alice-00000000000000000000000000000000'})
    print('gateway_inference',status,'done',b'[DONE]' in body,'ready',b'READY' in body,flush=True)
    if status!=200 or b'[DONE]' not in body:raise RuntimeError('gateway inference failed')
    status,body=req(gb,'/usage?period=today',None,'fixture-only-application-key-0000000000000000',
      {'x-omniroute-user-token':'test-alice-00000000000000000000000000000000'})
    usage=json.loads(body)
    if status!=200 or usage['summary']['totals']['requests']<1:raise RuntimeError('usage not recorded')
    print('recorded_attempts',usage['summary']['totals']['requests'],'tokens',usage['summary']['totals']['tokens'],flush=True)
 finally:stop(g);stop(p)
