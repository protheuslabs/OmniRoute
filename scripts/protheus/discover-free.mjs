import { NOAUTH_PROVIDERS } from '../../src/shared/constants/providers/noauth.ts';
import { FREE_MODEL_BUDGETS } from '../../open-sse/config/freeModelCatalog.data.ts';
import { pathToFileURL } from 'node:url';

// Only documented, public model endpoints may be probed. Discovery never grants
// permission to send user content or register a production route.
export const reviewedEndpoints = Object.freeze({
  aihorde: {
    url: 'https://oai.aihorde.net/v1/models',
    docs: 'https://oai.aihorde.net/docs',
    privacy: 'https://www.aihorde.net/privacy/',
    terms: 'https://www.aihorde.net/terms/',
    auth: 'anonymous',
    billing: 'volunteer service; no published per-request charge',
    sharedApproval: false,
  },
});

export function inventory() {
  const ids = new Set([
    ...Object.keys(NOAUTH_PROVIDERS),
    ...FREE_MODEL_BUDGETS.filter(row => row.freeType === 'keyless').map(row => row.provider),
  ]);
  return [...ids].sort().map(id => {
    const provider = NOAUTH_PROVIDERS[id];
    const rows = FREE_MODEL_BUDGETS.filter(row => row.provider === id && row.freeType === 'keyless');
    const reason = reviewedEndpoints[id] ? 'documented public chat API; shared use review required'
      : provider?.isLocalCli || id === 'minimax-code' ? 'local CLI or profile authentication required'
      : id === 'bilibili-index-translate' ? 'translation endpoint; coding chat not verified'
      : provider?.browserBacked || provider?.subscriptionRisk ? 'unofficial browser or subscription transport'
      : provider?.serviceKinds && !provider.serviceKinds.includes('llm') ? 'not text inference'
      : 'official anonymous chat and shared permission not verified';
    return { id, name: provider?.name ?? id, catalogModels: rows.map(row => row.modelId),
      reason, discovered: true, approved: false, endpoint: reviewedEndpoints[id]?.url ?? null };
  });
}

export function parseModels(value) {
  if (!value || !Array.isArray(value.data)) throw new Error('Invalid model catalog');
  return value.data.filter(row => row && typeof row.id === 'string' && row.id.length <= 200 &&
    (!row.architecture?.output_modalities || row.architecture.output_modalities.includes('text')))
    .slice(0, 500).map(row => ({ id: row.id,
      contextTokens: Number.isSafeInteger(row.context_length) ? row.context_length : null,
      maxOutputTokens: Number.isSafeInteger(row.top_provider?.max_completion_tokens) ? row.top_provider.max_completion_tokens : null,
      workers: Number.isSafeInteger(row.x_horde?.workers) ? row.x_horde.workers : null }));
}

export async function probe(provider, fetcher = fetch) {
  const review = reviewedEndpoints[provider];
  if (!review) throw new Error('Provider has no reviewed public endpoint');
  const response = await fetcher(review.url, { signal: AbortSignal.timeout(15000), redirect: 'error' });
  if (!response.ok || !response.body) throw new Error('Model discovery failed: HTTP ' + response.status);
  const reader = response.body.getReader();
  const chunks = [];
  let size = 0;
  try {
    for (;;) {
      const { value, done } = await reader.read();
      if (done) break;
      size += value.byteLength;
      if (size > 2_000_000) throw new Error('Model catalog exceeds size limit');
      chunks.push(value);
    }
  } finally { await reader.cancel().catch(() => {}); }
  return { provider, checkedAt: new Date().toISOString(), reachable: true,
    approved: false, models: parseModels(JSON.parse(Buffer.concat(chunks).toString('utf8'))) };
}

async function report(shouldProbe) {
  const results = [];
  if (shouldProbe) {
    for (const id of Object.keys(reviewedEndpoints)) {
      try { results.push(await probe(id)); }
      catch (error) { results.push({ provider: id, reachable: false, approved: false, error: error.message }); }
    }
  }
  return { inventory: inventory(), probes: results };
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  if (process.argv.includes('--watch')) {
    // Fixed minimum interval; only public catalog reads, never inference.
    for (;;) {
      console.log(JSON.stringify(await report(true)));
      await new Promise(resolve => setTimeout(resolve, 15 * 60 * 1000));
    }
  } else {
    console.log(JSON.stringify(await report(process.argv.includes('--probe')), null, 2));
  }
}
