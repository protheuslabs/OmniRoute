// Public setup information only. A catalog entry never authorizes a route.
export const acquisitionProviders = Object.freeze([
  { id:'freeai-com', name:'FreeAI.com', access:'Documented free coding route', auth:'Personal API token',
    signup:'https://www.freeai.com/', keys:'https://www.freeai.com/settings/api',
    docs:'https://www.freeai.com/docs/integrations',
    setup:'Create a personal token in FreeAI Settings → API. Use auto/coding:free only after approval.',
    billing:'The provider lists this route as free. Account billing and upstream guarantees remain unverified.',
    permission:'Personal hosted access is under review in INQ-000208. Shared access remains under INQ-000195. Tenant credential dispatch is unavailable.' },

  { id:'openrouter', name:'OpenRouter', access:'Free model variants', auth:'OAuth PKCE or API key',
    signup:'https://openrouter.ai/', keys:'https://openrouter.ai/settings/keys',
    docs:'https://openrouter.ai/docs/guides/routing/model-variants/free',
    setup:'Authorize a personal key or create an organization key. Restrict routes to free variants and zero maximum prices.',
    billing:'Paid models and add-ons can incur charges. Free model limits are account dependent.',
    permission:'Review shared application terms before enabling a platform key.' },
  { id:'groq', name:'Groq', access:'Developer tier', auth:'API key',
    signup:'https://console.groq.com/', keys:'https://console.groq.com/keys',
    docs:'https://console.groq.com/docs/rate-limits',
    setup:'Create a developer project and key; check model and organization limits in the console.',
    billing:'Verify the account plan and spend controls. Do not assume all models are free.',
    permission:'Verify the services agreement for shared end user requests.' },
  { id:'gemini', name:'Google Gemini', access:'Free tier for eligible models and projects', auth:'API key',
    signup:'https://aistudio.google.com/', keys:'https://aistudio.google.com/apikey',
    docs:'https://ai.google.dev/gemini-api/docs/rate-limits',
    setup:'Create a key in an eligible project and inspect tier and model limits.',
    billing:'Paid projects can incur charges. Free tier data terms differ from paid terms.',
    permission:'Review region, data terms and application eligibility.' },
  { id:'cloudflare-ai', name:'Cloudflare Workers AI', access:'Daily allocation in Neurons', auth:'Account API token',
    signup:'https://dash.cloudflare.com/', keys:'https://dash.cloudflare.com/profile/api-tokens',
    docs:'https://developers.cloudflare.com/workers-ai/platform/pricing/',
    setup:'Create a scoped token for Workers AI and check plan and model access.',
    billing:'Paid plans can bill beyond the free allocation. Some models require paid access.',
    permission:'Verify account plan and shared application permissions.' },
  { id:'aihorde', name:'AI Horde', access:'Volunteer queue, anonymous API', auth:'Anonymous or optional key',
    signup:'https://aihorde.net/', keys:'https://aihorde.net/register',
    docs:'https://oai.aihorde.net/docs',
    setup:'Check live model availability and review privacy and shared usage before approval.',
    billing:'Volunteer capacity has no published per-request price; availability and wait times vary.',
    permission:'Shared production approval and privacy review are outstanding. Workers receive prompts.' },
]);

export function acquisitionStatus(routes, eligible) {
  const active = Object.values(routes).filter(eligible);
  return acquisitionProviders.map(provider => ({
    ...provider,
    status: active.some(route => route.provider === provider.id) ? 'configured' : 'not configured',
    quota: 'unknown',
    renewal: 'unknown',
  }));
}
