# Free inference acquisition

## Baseline and boundaries

This work extends the existing private gateway and catalog. PR #1 is merged;
PR #2 remains open with failing CI at the time of this review. The gateway
must remain disabled for shared production inference until its release gates
pass. The Runium integration is a separate change.

## Keyless inventory

Run `node --experimental-strip-types scripts/protheus/discover-free.mjs` for
the current catalog inventory. Add `--probe` for one bounded public model
catalog request per reviewed endpoint. Discovery does not register routes,
send prompts, or grant authorization. Use `--watch` for a JSON line per public catalog check every 15 minutes.
This process does not activate routes. Do not poll inference for health.

The current inventory has 12 entries. AI Horde exposes a documented anonymous
OpenAI compatible chat API. The live catalog returned 25 models on the review
host. A synthetic streaming request to `koboldcpp/L3-8B-Stheno-v3.2`
returned HTTP 200 and an OK text delta in 17.62 seconds. A previous request
to the first catalog entry returned HTTP 400. These observations do not
establish sustained capacity, coding quality, or gateway integration.
[API](https://oai.aihorde.net/docs) · [Terms](https://www.aihorde.net/terms/) ·
[Privacy](https://www.aihorde.net/privacy/)

AI Horde workers receive requests and queue availability varies. Shared
production approval, privacy review, and wire pin support are outstanding.
No user source was sent in the probe. Browser integrations for DuckDuckGo
and Cloudflare Playground are excluded. Local CLI and profile bridges
require separate authentication. Rosebud and Veo are non chat services.
Bilibili is a translation endpoint. Muse Spark lacks verified official
anonymous chat authorization. Other catalog keyless rows are inspected
alongside the NOAUTH registry; neither a catalog flag nor a successful probe
is permission to activate a route.

## Provider setup

| Provider | Access | Official evidence | Production decision |
| --- | --- | --- | --- |
| OpenRouter | Personal key or PKCE, free variants | [Free variants](https://openrouter.ai/docs/guides/routing/model-variants/free), [limits](https://openrouter.ai/docs/api_reference/limits), [OAuth](https://openrouter.ai/docs/guides/overview/auth/oauth) | Account limits apply. No shared account verified. |
| Groq | Developer API key | [Limits](https://console.groq.com/docs/rate-limits), [billing](https://console.groq.com/docs/billing-faqs), [agreement](https://console.groq.com/docs/legal/services-agreement) | Organization limits, plan and permission must be checked. |
| Gemini | Project API key | [Pricing](https://ai.google.dev/gemini-api/docs/pricing), [terms](https://ai.google.dev/gemini-api/terms), [limits](https://ai.google.dev/gemini-api/docs/rate-limits) | Free access varies by model, project and region. Free data terms differ. |
| Workers AI | Scoped account token | [Pricing](https://developers.cloudflare.com/workers-ai/platform/pricing/) | 10,000 Neurons/day allocation; paid plans and some models can bill. No token conversion assumed. |
| GitHub Models | Retired | [GitHub notice](https://docs.github.com/en/github-models) | Excluded. |
| FreeAI.com | Personal token documented | [Integration guide](https://www.freeai.com/docs/integrations) | Personal inquiry INQ-000208 and shared inquiry INQ-000195 remain unresolved. Remains disabled. |

The private dashboard exposes setup links and configured route status to
authorized administrators. It does not infer remaining quota from catalog
counts. Provider credentials are never included in its response.

## Owner actions

1. Required for shared activation: finish PR #2 CI and review the dispatch,
   input bound, quota and billing controls. Configure private persistent
   hosting and HTTPS using [production readiness](production-readiness.md).
   No paid infrastructure is provisioned here.
2. Required for a managed provider: review the provider agreement and
   eligibility, create an authorized organization project and key in its
   official console, then configure the private engine credential store.
   Start with [Groq](https://console.groq.com/keys) or
   [OpenRouter](https://openrouter.ai/settings/keys). Check billing settings
   and actual organization limits. Account creation and terms acceptance
   require the owner. No credit purchase is required by this procedure.
3. Optional: connect a personal OpenRouter account in Runium using its
   authorization screen. Free model routing is subject to account limits and
   provider availability. Personal keys remain in the browser session.
4. Optional: create an eligible [Gemini key](https://aistudio.google.com/apikey)
   or [Workers AI token](https://dash.cloudflare.com/profile/api-tokens).
   Check identity, plan and data terms in each console. Paid plans can incur
   charges. Do not put keys in chat or source control.

## Capacity and release gates

Verified shared capacity remains zero. The live anonymous probe is a single
observation and supplies no defensible requests per day or token budget.
No centrally managed credentials or real multiuser sessions were available.
No inference spending or production activation was authorized by this review.

| Gate | Status | Evidence |
| --- | --- | --- |
| A1 | Partial | Registry inventory and documented AI Horde endpoint; other candidates need review. |
| A2 | Partial | Anonymous streaming worked directly; shared activation not approved. |
| A3–A4 | Blocked | No authorized platform account or measured shared quota. |
| A5 | Partial | Runium guided setup for OpenRouter, Groq and Gemini. |
| A6 | Partial | OpenRouter PKCE implemented; real account consent not tested. |
| A7 | Partial | Runium OpenRouter free requests set a zero price ceiling. |
| A8 | Unverified | No live multi-provider fallback test. |
| A9 | Partial | Gateway tests cover accounting; real user sessions outstanding. |
| A10 | Blocked | Built in inference requires an approved shared route. |
| A11 | Partial | Personal setup implemented; live account onboarding outstanding. |
| A12–A13 | Blocked | Production security, hosting, billing and release approval outstanding. |

The prior gateway supports bounded reservations and fallback for approved
routes. This change does not establish a production route or provider side
billing enforcement. Complete the live coding tournament and Runium proposal,
persistence, isolation and export exercises after an authorized account is
available. Never count the same organization allocation once per model.

## Live coding probe

The opt in command `node scripts/protheus/benchmark-aihorde.mjs --run-synthetic`
submits one synthetic proposal task to an online text worker. It records
latency, model identity, stream completion and exact proposal validity without
retaining generated text. The [result](aihorde-synthetic-benchmark.json) matched
the requested model and completed the stream. The proposal did not match the
required JSON and exact file content. Provider usage was unavailable.
This single task is not a coding quality ranking or a capacity guarantee.

## FreeAI.com personal access

FreeAI documents personal API tokens and OpenAI-compatible coding clients. The
upstream `free-ai` registry entry points to free.ai, a different service. Do not
reuse it for FreeAI.com. The FreeAI.com API documents
`https://www.freeai.com/api/v1` and `auto/coding:free`. Its fixed anonymous
demo cannot accept arbitrary coding prompts.

The [provider terms](https://www.cheaperinference.com/legal/terms) require
written permission for shared access through a product or service. Applicability
to hosted personal FreeAI.com connections remains under clarification in
INQ-000208. The earlier shared platform inquiry INQ-000195 remains separate.
The [privacy policy](https://www.freeai.com/privacy) warns that model
providers may train on inputs.

The gateway has no tenant owned provider credential dispatch. Do not insert a
personal token into the shared upstream credential store or enable a route for
other users. A future implementation must bind credentials to verified users,
protect stored secrets, isolate usage and revocation, and verify free billing
at dispatch. No live authenticated coding benchmark or production route has
been verified.
