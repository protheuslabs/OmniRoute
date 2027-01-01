import { readFileSync } from 'node:fs';

const image = process.env.PROTHEUS_OMNIROUTE_IMAGE;
const envFile = process.env.PROTHEUS_OMNIROUTE_ENV_FILE;
const configFile = process.env.PROTHEUS_GATEWAY_CONFIG_PATH;
if (!image || !/^[\w./:-]+@sha256:[a-f0-9]{64}$/.test(image)) throw new Error('A verified image digest is required');
if (!envFile || !configFile) throw new Error('Private configuration paths are required');
const config = JSON.parse(readFileSync(configFile, 'utf8'));
if (config.database !== '/data/ledger.db' || config.host !== '0.0.0.0' || (config.port ?? 43129) !== 43129 ||
    !['http://127.0.0.1:20128','http://localhost:20128'].includes(config.upstreamUrl))
  throw new Error('Configuration must use the private shared network and persistent ledger');
if (config.disabled !== true || Object.keys(config.routes ?? {}).length !== 0)
  throw new Error('Initial deployment must have inference disabled and no routes');
const env = readFileSync(envFile, 'utf8');
for (const name of ['STORAGE_ENCRYPTION_KEY','PROTHEUS_PINNED_PROVIDER','PROTHEUS_PINNED_MODEL',
  'PROTHEUS_PINNED_CONNECTION','PROTHEUS_PINNED_KEY_SHA256']) {
  if (!new RegExp('^' + name + '=\\S+', 'm').test(env)) throw new Error('Missing private setting: ' + name);
}
console.log('Initial configuration validated. This does not verify image provenance or provider authorization.');
