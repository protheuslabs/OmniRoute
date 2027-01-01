import { DatabaseSync } from 'node:sqlite';
import { createHash } from 'node:crypto';
import { realpathSync } from 'node:fs';
import { reserveMoney, moneyWindowStart } from './money.mjs';

export const digest = value => createHash('sha256').update(value).digest('hex');
export const windows = { hour: 3600000, day: 86400000, week: 604800000, month: 2592000000 };
const scopes = { user: 'user_id', app: 'app_id', provider: 'provider', model: 'model', key: 'key_id' };
export class LimitError extends Error {
  constructor(code) { super(code); this.code = code; }
}
export class Ledger {
  constructor(path, limits, now = Date.now, moneyLimits = null) {
    this.now = now; this.limits = limits; this.moneyLimits = moneyLimits; this.path = path; this.owner = null;
    this.db = new DatabaseSync(path);
    this.db.exec(`PRAGMA journal_mode=WAL; PRAGMA busy_timeout=5000;
      CREATE TABLE IF NOT EXISTS keys (id TEXT PRIMARY KEY, hash TEXT UNIQUE NOT NULL, app TEXT NOT NULL, expires INTEGER, subject TEXT, admin INTEGER NOT NULL DEFAULT 0, revoked INTEGER NOT NULL DEFAULT 0);
      CREATE TABLE IF NOT EXISTS requests (
        id TEXT PRIMARY KEY, parent_id TEXT, attempt_number INTEGER NOT NULL DEFAULT 1, user_id TEXT NOT NULL, app_id TEXT NOT NULL, key_id TEXT NOT NULL,
        provider TEXT NOT NULL, model TEXT NOT NULL, policy TEXT NOT NULL, created INTEGER NOT NULL,
        reserved INTEGER NOT NULL, charged INTEGER NOT NULL, state TEXT NOT NULL, usage_source TEXT NOT NULL,
        input_tokens INTEGER, output_tokens INTEGER, cached_tokens INTEGER, actual_model TEXT, duration_ms INTEGER, first_token_ms INTEGER,
        error TEXT, classification TEXT NOT NULL DEFAULT 'free', estimated_cost REAL, actual_cost REAL);
      CREATE INDEX IF NOT EXISTS requests_created ON requests(created);
      CREATE INDEX IF NOT EXISTS requests_user_created ON requests(user_id,created);
      CREATE TABLE IF NOT EXISTS revoked_users (hash TEXT PRIMARY KEY, revoked INTEGER NOT NULL);
      CREATE TABLE IF NOT EXISTS lifecycle_audit (id INTEGER PRIMARY KEY, action TEXT NOT NULL, created INTEGER NOT NULL, affected INTEGER NOT NULL);
      CREATE TABLE IF NOT EXISTS money_reservations (request_id TEXT PRIMARY KEY, reserved_microusd INTEGER NOT NULL, basis TEXT NOT NULL);
      CREATE TABLE IF NOT EXISTS route_suspensions (provider TEXT NOT NULL, model TEXT NOT NULL,
        reason TEXT NOT NULL, created INTEGER NOT NULL, PRIMARY KEY(provider,model));
      CREATE TABLE IF NOT EXISTS attempts (request_id TEXT NOT NULL, number INTEGER NOT NULL, provider TEXT NOT NULL,
        model TEXT NOT NULL, state TEXT NOT NULL, created INTEGER NOT NULL, duration_ms INTEGER,
        PRIMARY KEY(request_id,number));`);
  }
  acquireOwnership() {
    if (this.owner) throw new Error('Gateway already owns this ledger');
    const path = this.path === ':memory:' ? ':memory:' : realpathSync(this.path) + '.gateway-lock';
    const lock = new DatabaseSync(path);
    try {
      lock.exec('PRAGMA busy_timeout=0; BEGIN IMMEDIATE');
      this.owner = lock;
    } catch (error) {
      lock.close();
      throw new Error('Gateway ledger is already owned', {cause:error});
    }
  }
  releaseOwnership() {
    if (!this.owner) return;
    try { this.owner.exec('ROLLBACK'); } finally { this.owner.close(); this.owner = null; }
  }
  close() { this.releaseOwnership(); this.db.close(); }
  allowances(user) {
    const now = this.now(), result = {};
    for (const [name, ms] of Object.entries(windows)) {
      const row = this.db.prepare('SELECT count(*) requests, coalesce(sum(charged),0) tokens, min(created) oldest FROM requests WHERE user_id=? AND created>?').get(user,now-ms);
      const cap = this.limits.user[name];
      result[name] = { requests:row.requests, tokens:row.tokens, requestLimit:cap.requests, tokenLimit:cap.tokens,
        requestsRemaining:Math.max(0,cap.requests-row.requests), tokensRemaining:Math.max(0,cap.tokens-row.tokens),
        nextExpiry:row.oldest == null ? null : row.oldest+ms };
    }
    return result;
  }
  issueKey(id, secret, app, expires = null, subject = null, admin = false) {
    if (!id || !app || secret.length < 32) throw new Error('Invalid key');
    this.db.prepare('INSERT INTO keys(id,hash,app,expires,subject,admin) VALUES(?,?,?,?,?,?)').run(id,digest(secret),app,expires,subject,admin ? 1 : 0);
  }
  revoke(id) { this.db.prepare('UPDATE keys SET revoked=1 WHERE id=?').run(id); }
  userRevoked(user) {
    return !!this.db.prepare('SELECT 1 FROM revoked_users WHERE hash=?').get(digest(user));
  }
  identityActive(key, user) {
    return !this.userRevoked(user) && !!this.db.prepare('SELECT 1 FROM keys WHERE id=? AND revoked=0 AND (expires IS NULL OR expires>?)').get(key,this.now());
  }
  revokeUser(user, anonymize = false) {
    if (typeof user !== 'string' || !/^[a-zA-Z0-9_-]{1,128}$/.test(user)) throw new Error('Invalid user');
    this.db.exec('BEGIN IMMEDIATE');
    try {
      const hash = digest(user);
      this.db.prepare('INSERT OR IGNORE INTO revoked_users(hash,revoked) VALUES(?,?)').run(hash,this.now());
      const affected = anonymize ? Number(this.db.prepare('UPDATE requests SET user_id=? WHERE user_id=?').run('deleted:'+hash,user).changes) : 0;
      this.db.prepare('INSERT INTO lifecycle_audit(action,created,affected) VALUES(?,?,?)').run(anonymize ? 'anonymize_user' : 'revoke_user',this.now(),affected);
      this.db.exec('COMMIT');
    } catch (error) { this.db.exec('ROLLBACK'); throw error; }
  }
  purgeBefore(cutoff) {
    const now = this.now();
    if (!Number.isSafeInteger(cutoff) || cutoff > Math.min(now - windows.month,moneyWindowStart('month',now))) throw new Error('Retention must preserve at least 30 days of quota history');
    this.db.exec('BEGIN IMMEDIATE');
    try {
      this.db.prepare("DELETE FROM money_reservations WHERE request_id IN (SELECT id FROM requests WHERE created<? AND state!='pending')").run(cutoff);
      const affected = Number(this.db.prepare("DELETE FROM requests WHERE created<? AND state!='pending'").run(cutoff).changes);
      this.db.exec('DELETE FROM attempts WHERE NOT EXISTS (SELECT 1 FROM requests r WHERE r.parent_id=attempts.request_id AND r.attempt_number=attempts.number)');
      this.db.prepare('INSERT INTO lifecycle_audit(action,created,affected) VALUES(?,?,?)').run('purge_history',now,affected);
      this.db.exec('COMMIT');
      return affected;
    } catch (error) { this.db.exec('ROLLBACK'); throw error; }
  }
  authenticate(secret) {
    return this.db.prepare('SELECT id,app,subject,admin FROM keys WHERE hash=? AND revoked=0 AND (expires IS NULL OR expires>?)').get(digest(secret),this.now());
  }
  recover() {
    // Only the exclusive gateway owner can establish that prior requests stopped.
    if (!this.owner) throw new Error('Gateway ownership required for recovery');
    this.db.exec('BEGIN IMMEDIATE');
    try {
      const now = this.now();
      this.db.prepare(`UPDATE attempts SET state='interrupted',
        duration_ms=coalesce(duration_ms, max(0, ? - created))
        WHERE state='pending' AND EXISTS (
          SELECT 1 FROM requests r WHERE r.parent_id=attempts.request_id
          AND r.attempt_number=attempts.number AND r.state='pending'
        )`).run(now);
      this.db.prepare("UPDATE requests SET state='interrupted', error='process_lost', duration_ms=max(0, ? - created) WHERE state='pending'").run(now);
      this.db.exec('COMMIT');
    } catch (error) { this.db.exec('ROLLBACK'); throw error; }
  }
  reserve(r) {
    const now = this.now();
    this.db.exec('BEGIN IMMEDIATE');
    try {
      if (this.db.prepare('SELECT 1 FROM requests WHERE id=?').get(r.id)) throw new LimitError('duplicate_request');
      if (this.userRevoked(r.user)) throw new LimitError('user_revoked');
      const key = this.db.prepare('SELECT 1 FROM keys WHERE id=? AND app=? AND revoked=0 AND (expires IS NULL OR expires>?)').get(r.key,r.app,now);
      if (!key) throw new LimitError('key_revoked');
      if (this.db.prepare('SELECT 1 FROM route_suspensions WHERE provider=? AND model=?').get(r.provider,r.model))
        throw new LimitError('route_suspended');
      const dimensions = { user:r.user, app:r.app, provider:r.provider, model:r.model, key:r.key, platform:'all' };
      for (const [scope, value] of Object.entries(dimensions)) {
        const policy = this.limits[scope];
        if (!policy) throw new LimitError('policy_unavailable');
        const column = scopes[scope];
        const clause = column ? column + '=? AND ' : '';
        const args = column ? [value] : [];
        if (policy.concurrent != null) {
          const row = this.db.prepare('SELECT count(*) n FROM requests WHERE ' + clause + "state='pending'").get(...args);
          if (row.n >= policy.concurrent) throw new LimitError(scope + '_concurrency');
        }
        for (const [window, duration] of Object.entries(windows)) {
          const cap = policy[window];
          if (!cap) continue;
          const row = this.db.prepare('SELECT count(*) n, coalesce(sum(charged),0) tokens FROM requests WHERE ' + clause + 'created>?').get(...args,now-duration);
          if (cap.requests != null && row.n + 1 > cap.requests) throw new LimitError(scope + '_' + window + '_requests');
          if (cap.tokens != null && row.tokens + r.tokens > cap.tokens) throw new LimitError(scope + '_' + window + '_tokens');
        }
      }
      reserveMoney(this.db,this.moneyLimits,r,now,LimitError);
      this.db.prepare("INSERT INTO requests(id,parent_id,attempt_number,user_id,app_id,key_id,provider,model,policy,created,reserved,charged,state,usage_source) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,'pending','reserved')")
        .run(r.id,r.parent ?? r.id,r.attempt ?? 1,r.user,r.app,r.key,r.provider,r.model,r.policy,now,r.tokens,r.tokens);
      this.db.prepare("INSERT INTO attempts(request_id,number,provider,model,state,created) VALUES(?,?,?,?,'pending',?)").run(r.parent ?? r.id,r.attempt ?? 1,r.provider,r.model,now);
      this.db.exec('COMMIT');
    } catch (e) { this.db.exec('ROLLBACK'); throw e; }
  }
  finish(id, result) {
    this.db.exec('BEGIN IMMEDIATE');
    try {
      const row = this.db.prepare("SELECT * FROM requests WHERE id=? AND state='pending'").get(id);
      if (!row) throw new Error('Request not pending');
      const measured = Number.isSafeInteger(result.input) && result.input >= 0 && Number.isSafeInteger(result.output) && result.output >= 0 && Number.isSafeInteger(result.input + result.output);
      this.db.prepare("UPDATE requests SET state=?, usage_source=?, charged=?, input_tokens=?, output_tokens=?, cached_tokens=?, actual_model=?, duration_ms=?, first_token_ms=?, error=?, actual_cost=? WHERE id=?")
        .run(result.state,measured ? 'provider_reported' : 'reserved',measured ? result.input+result.output : row.reserved,
          measured ? result.input : null,measured ? result.output : null, Number.isSafeInteger(result.cached) && result.cached >= 0 ? result.cached : null,
          typeof result.actualModel === 'string' ? result.actualModel.slice(0,200) : null, result.duration,result.firstToken ?? null,result.error ?? null,measured ? null : null,id);
      this.db.prepare('UPDATE attempts SET state=?,duration_ms=? WHERE request_id=? AND number=?').run(result.state,result.duration,row.parent_id,row.attempt_number);
      if (result.error === 'provider_exceeded_verified_bound' ||
          (measured && result.input + result.output > row.reserved)) {
        this.db.prepare('INSERT OR IGNORE INTO route_suspensions(provider,model,reason,created) VALUES(?,?,?,?)')
          .run(row.provider,row.model,'provider_exceeded_verified_bound',this.now());
      }
      this.db.exec('COMMIT');
    } catch (e) { this.db.exec('ROLLBACK'); throw e; }
  }
  rows(user, from, to, app = null) {
    const sql = 'SELECT id,parent_id,attempt_number,user_id,app_id,key_id,provider,model,policy,created,reserved,charged,state,usage_source,input_tokens,output_tokens,cached_tokens,actual_model,duration_ms,first_token_ms,error,classification,estimated_cost,actual_cost,(SELECT reserved_microusd FROM money_reservations WHERE request_id=requests.id) reserved_cost_microusd,(SELECT basis FROM money_reservations WHERE request_id=requests.id) cost_basis FROM requests WHERE created>=? AND created<?' + (user ? ' AND user_id=?' : '') + (app ? ' AND app_id=?' : '') + ' ORDER BY created DESC LIMIT 10001';
    return this.db.prepare(sql).all(...(user ? [from,to,user] : [from,to]), ...(app ? [app] : []));
  }
  summary(user, from, to, app = null) {
    const filter = 'created>=? AND created<?' + (user ? ' AND user_id=?' : '') + (app ? ' AND app_id=?' : '');
    const args = [...(user ? [from,to,user] : [from,to]), ...(app ? [app] : [])];
    const totals = this.db.prepare(`SELECT count(*) requests, coalesce(sum(charged),0) tokens, count(DISTINCT user_id) activeUsers, sum(state='success') successes, sum(state!='success' AND state!='pending') failures, avg(duration_ms) averageDurationMs FROM requests WHERE ` + filter).get(...args);
    const providers = this.db.prepare('SELECT provider,model,count(*) requests,sum(charged) tokens FROM requests WHERE ' + filter + ' GROUP BY provider,model').all(...args);
    const money = this.db.prepare('SELECT coalesce(sum(m.reserved_microusd),0) reservedMicrousd, count(*) - count(m.request_id) unknownCostAttempts, count(r.actual_cost) reportedCostAttempts FROM requests r LEFT JOIN money_reservations m ON m.request_id=r.id WHERE ' + filter).get(...args);
    return {totals,providers,money};
  }
  users() { return this.db.prepare('SELECT count(DISTINCT user_id) count FROM requests').get().count; }
}
