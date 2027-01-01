import { randomBytes, randomUUID } from 'node:crypto';
import { Ledger } from './ledger.mjs';
import { defaultLimits } from './policy.mjs';
const [action, value, app, subject] = process.argv.slice(2);
if (!process.env.PROTHEUS_GATEWAY_DB) throw new Error('Set PROTHEUS_GATEWAY_DB to the gateway database');
const ledger = new Ledger(process.env.PROTHEUS_GATEWAY_DB,defaultLimits);
try {
  if (['issue','issue-admin','issue-service'].includes(action) && value && app && (action !== 'issue-service' || subject)) {
    const secret = randomBytes(32).toString('base64url'), id = randomUUID();
    const expires = Number(value);
    if (!Number.isSafeInteger(expires) || expires <= Date.now()) throw new Error('Future expiry required');
    if (subject && !/^[a-zA-Z0-9_-]{1,100}$/.test(subject)) throw new Error('Invalid service identity');
    ledger.issueKey(id,secret,app,expires,action === 'issue-service' ? subject : null,action === 'issue-admin');
    console.log(JSON.stringify({id,secret}));
  } else if (action === 'revoke' && value) ledger.revoke(value);
  else throw new Error('Usage: keys.mjs issue|issue-admin|issue-service <expiry-epoch-ms> <application-id> [service-id] | revoke <key-id>');
} finally { ledger.close(); }
