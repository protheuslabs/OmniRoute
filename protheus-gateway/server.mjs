import { createServer } from 'node:http';
import { randomUUID } from 'node:crypto';
import { once } from 'node:events';
import { readFile } from 'node:fs/promises';
import { Ledger, LimitError } from './ledger.mjs';
import { defaultLimits, validateLimits, periodRange } from './policy.mjs';

const fail = (status, code) => Object.assign(new Error(code), { status, code });
const send = (res, status, data) => {
  res.writeHead(status, { 'content-type':'application/json', 'cache-control':'no-store', 'x-content-type-options':'nosniff' });
  res.end(JSON.stringify(data));
};
async function body(req) {
  let bytes = 0; const chunks = [];
  for await (const chunk of req) {
    bytes += chunk.length;
    if (bytes > 262144) throw fail(413,'body_too_large');
    chunks.push(chunk);
  }
  try { return JSON.parse(Buffer.concat(chunks).toString()); } catch { throw fail(400,'invalid_json'); }
}
function trustedUrl(value, allowLoopback = false) {
  const u = new URL(value);
  if (u.username || u.password || u.search || u.hash ||
      (u.protocol !== 'https:' && !(allowLoopback && u.protocol === 'http:' && ['127.0.0.1','localhost','[::1]'].includes(u.hostname)))) throw new Error('Invalid service URL');
  return u.href.replace(/\/$/,'');
}
export function createGateway(config, dependencies = {}) {
  const ledger = dependencies.ledger ?? new Ledger(config.database,validateLimits(config.limits ?? defaultLimits));
  const fetcher = dependencies.fetch ?? fetch;
  const authUrl = trustedUrl(config.authUrl, true);
  const upstream = trustedUrl(config.upstreamUrl, true);
  const routes = config.routes ?? {};
  const admins = new Set(config.adminIds ?? []);
  const authenticate = async req => {
    const bearer = /^Bearer ([^\s]{32,})$/.exec(req.headers.authorization ?? '')?.[1];
    const key = bearer && ledger.authenticate(bearer);
    if (!key) throw fail(401,'invalid_application_key');
    if (key.subject) return { user:'service:'+key.subject, app:key.app, key:key.id, admin:false };
    const token = req.headers['x-omniroute-user-token'];
    if (typeof token !== 'string' || token.length > 8192) throw fail(401,'user_session_required');
    let response;
    try { response = await fetcher(authUrl + '/auth/v1/user', { headers: { authorization:'Bearer '+token, apikey:config.authPublishableKey }, signal:AbortSignal.timeout(8000), redirect:'error' }); }
    catch { throw fail(503,'identity_unavailable'); }
    if (!response.ok) throw fail(response.status >= 500 ? 503 : 401,'invalid_user_session');
    const user = await response.json();
    if (typeof user.id !== 'string' || !/^[a-zA-Z0-9_-]{1,128}$/.test(user.id)) throw fail(401,'invalid_user_identity');
    return { user:user.id, app:key.app, key:key.id, admin:!!key.admin };
  };
  const eligible = r => r && r.approved === true && r.freeOnlyEnforced === true && r.streaming === true &&
    Number.isSafeInteger(r.verifiedUntil) && r.verifiedUntil > Date.now() &&
    Number.isSafeInteger(r.contextTokens) && r.contextTokens > 0 &&
    Number.isSafeInteger(r.maxOutputTokens) && r.maxOutputTokens > 0 &&
    typeof r.model === 'string' && r.model.length > 0 && typeof r.provider === 'string' && r.provider.length > 0 &&
    !(config.disabledProviders ?? []).includes(r.provider);
  const enabledRoutes = () => Object.fromEntries(Object.entries(routes).filter(([policy,r]) =>
    ['auto','low','medium','high'].includes(policy) && eligible(r)));
  const server = createServer(async (req,res) => {
    res.setHeader('cache-control','no-store');
    let reservation, start, firstToken, result = {}, controller, timer;
    try {
      const url = new URL(req.url,'http://localhost');
      const assets = { '/dashboard': ['dashboard.html','text/html'], '/dashboard.css': ['dashboard.css','text/css'], '/dashboard.js': ['dashboard.js','text/javascript'] };
      if (req.method === 'GET' && Object.hasOwn(assets,url.pathname)) {
        const [file,type] = assets[url.pathname];
        res.writeHead(200,{'content-type':type,'cache-control':'no-store','content-security-policy':"default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; connect-src 'self'; frame-ancestors 'none'",'x-content-type-options':'nosniff'});
        res.end(await readFile(new URL(file,import.meta.url))); return;
      }
      if (url.pathname === '/health' && req.method === 'GET') return send(res,200,{status:'ok',inferenceEnabled:!config.disabled && Object.keys(enabledRoutes()).length > 0});
      const identity = await authenticate(req);
      const available = enabledRoutes();
      if (url.pathname === '/v1/models' && req.method === 'GET') {
        return send(res,200,{object:'list',data: config.disabled ? [] : Object.keys(available).map(id => ({id,object:'model',name:id[0].toUpperCase()+id.slice(1)}))});
      }
      if ((url.pathname === '/usage' || url.pathname === '/admin/usage') && req.method === 'GET') {
        const admin = url.pathname === '/admin/usage';
        if (admin && (!identity.admin || !admins.has(identity.user))) throw fail(403,'admin_required');
        let range;
        try {
          range = periodRange(url.searchParams.get('period') ?? 'today',url.searchParams.get('timezone') ?? 'UTC',Date.now(),
            [Number(url.searchParams.get('from')),Number(url.searchParams.get('to'))]);
        } catch { throw fail(400,'invalid_range'); }
        const rows = ledger.rows(admin ? null : identity.user,...range);
        return send(res,200,{range,timezone:url.searchParams.get('timezone') ?? 'UTC',rows:rows.slice(0,10000),truncated:rows.length>10000,
          summary:ledger.summary(admin ? null : identity.user,...range),limits:ledger.limits.user,allowances:ledger.allowances(identity.user),
          ...(admin ? {registeredInferenceUsers:ledger.users()} : {})});
      }
      if (url.pathname !== '/v1/chat/completions' || req.method !== 'POST') throw fail(404,'not_found');
      if (config.disabled) throw fail(503,'platform_disabled');
      const b = await body(req);
      const primary = available[b.model];
      if (!primary || !Object.hasOwn(available,b.model)) throw fail(503,'no_authorized_free_route');
      if (b.tools || b.response_format) throw fail(400,'unsupported_capability');
      if (!Array.isArray(b.messages) || !b.messages.length || b.messages.length > 100 ||
        b.messages.some(m => !m || !['system','user','assistant'].includes(m.role) || typeof m.content !== 'string')) throw fail(400,'invalid_messages');
      const max = b.max_tokens ?? 4096;
      if (!Number.isSafeInteger(max) || max < 1 || max > 8192) throw fail(400,'invalid_output_limit');
      const id = b.request_id ?? randomUUID();
      if (typeof id !== 'string' || !/^[a-zA-Z0-9_-]{16,100}$/.test(id)) throw fail(400,'invalid_request_id');
      // UTF-8 byte count plus framing is a conservative reservation, not measured tokens.
      const tokens = Buffer.byteLength(JSON.stringify(b.messages)) + 256 + 32*b.messages.length + max;
      const inputBound = Buffer.byteLength(JSON.stringify(b.messages)) + 256 + 32*b.messages.length;
      const candidates = [primary,...(Array.isArray(primary.fallbacks) ? primary.fallbacks : [])]
        .filter(r => eligible(r) && max <= r.maxOutputTokens && inputBound + max <= r.contextTokens).slice(0,3);
      if (!candidates.length) throw fail(400,'context_or_output_limit');
      controller = new AbortController();
      res.on('close', () => { if (!res.writableEnded) controller.abort(); });
      timer = setTimeout(() => controller.abort(),55000);
      let route, upstreamResponse;
      for (let index=0; index<candidates.length; index++) {
        route = candidates[index];
        const attemptId = index ? randomUUID() : id;
        ledger.reserve({id:attemptId,parent:id,attempt:index+1,...identity,provider:route.provider,model:route.model,policy:b.model,tokens});
        reservation = attemptId; start = Date.now();
        try {
          upstreamResponse = await fetcher(upstream + '/v1/chat/completions', {
            method:'POST', redirect:'error', signal:controller.signal,
            headers:{'content-type':'application/json',authorization:'Bearer '+config.upstreamKey},
            body:JSON.stringify({model:route.model,messages:b.messages,max_tokens:max,stream:true,stream_options:{include_usage:true}})
          });
        } catch (error) {
          if (controller.signal.aborted || index === candidates.length-1) throw error;
          ledger.finish(reservation,{state:'failed',error:'upstream_connection',duration:Date.now()-start});
          reservation = undefined; continue;
        }
        if (upstreamResponse.ok && upstreamResponse.body) break;
        const retryable = upstreamResponse.status === 429 || upstreamResponse.status >= 500;
        await upstreamResponse.body?.cancel().catch(()=>{});
        if (!retryable || index === candidates.length-1) throw fail(upstreamResponse.status === 429 ? 429 : 502,'upstream_failed');
        ledger.finish(reservation,{state:'failed',error:'upstream_'+upstreamResponse.status,duration:Date.now()-start});
        reservation = undefined; upstreamResponse = undefined;
      }
      if (!upstreamResponse?.body) throw fail(502,'upstream_failed');
      res.writeHead(200,{'content-type':'text/event-stream','cache-control':'no-store','x-request-id':id,'x-accel-buffering':'no'});
      const reader = upstreamResponse.body.getReader(), decoder = new TextDecoder();
      let buffer = '', doneFrame = false;
      const consume = frame => {
        const data = frame.split('\n').filter(l => l.startsWith('data:')).map(l => l.slice(5).trimStart()).join('\n');
        if (data === '[DONE]') { doneFrame = true; return; }
        if (!data) return;
        const parsed = JSON.parse(data);
        if (parsed.choices?.some(c => c.delta?.content) && !firstToken) firstToken = Date.now()-start;
        if (typeof parsed.model === 'string') {
          result.actualModel = parsed.model;
          if (parsed.model !== route.model) throw fail(502,'unexpected_routed_model');
        }
        if (parsed.usage) {
          result.input = parsed.usage.prompt_tokens; result.output = parsed.usage.completion_tokens;
          result.cached = parsed.usage.prompt_tokens_details?.cached_tokens;
        }
      };
      try {
        for (;;) {
          const part = await reader.read();
          if (part.done) break;
          buffer += decoder.decode(part.value,{stream:true}).replace(/\r\n/g,'\n');
          if (buffer.length > 1048576) throw fail(502,'oversized_stream');
          let boundary;
          while ((boundary=buffer.indexOf('\n\n')) >= 0) {
            const frame=buffer.slice(0,boundary); buffer=buffer.slice(boundary+2); consume(frame);
          }
          if (!res.write(part.value)) await once(res,'drain',{signal:controller.signal});
        }
        if (!doneFrame) throw fail(502,'incomplete_stream');
      } finally { await reader.cancel().catch(()=>{}); reader.releaseLock(); }
      result.state='success';
    } catch (error) {
      result.state = controller?.signal.aborted ? 'interrupted' : 'failed';
      result.error = error.code ?? 'upstream_or_storage_error';
      if (!res.headersSent && !res.destroyed) send(res,error.status ?? (error instanceof LimitError ? 429 : 503),{error:result.error});
    } finally {
      clearTimeout(timer);
      if (reservation) {
        try { ledger.finish(reservation,{...result,duration:Date.now()-start,firstToken}); }
        catch { res.destroy(); return; }
      }
      if (!res.writableEnded && !res.destroyed) res.end();
    }
  });
  return {server,ledger};
}

if (process.argv[1] && import.meta.url === new URL('file:'+process.argv[1]).href) {
  const config = JSON.parse(process.env.PROTHEUS_GATEWAY_CONFIG ?? '{}');
  if (!config.database || !config.authUrl || !config.authPublishableKey || !config.upstreamUrl || !config.upstreamKey) throw new Error('Gateway configuration required');
  const {server,ledger} = createGateway(config);
  ledger.recover();
  server.listen(config.port ?? 43129, config.host ?? '127.0.0.1');
  const stop = () => server.close(() => { ledger.close(); process.exit(0); });
  process.on('SIGTERM',stop); process.on('SIGINT',stop);
}
