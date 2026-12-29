# Acquisition and operations

## Baseline and synchronization

The fork default remains `release/v3.8.57` at `cbbc450ded22ccfa762631841afd35c2371a1ee3`. Protheus changes are on review branches. Upstream HEAD was `ad56f2b89e6130fe177aeac414e86f07f6f85309` at review on 2026-12-29. No automatic merge was performed.

Keep the MIT license and upstream notices. Fetch upstream, inspect the commit range and dependency changes, merge into a review branch, then run upstream tests plus Protheus security tests. Review schema migrations on disposable database copies before integration. Do not force-push or run migrations against user data during review.

## Acquisition decisions

| Candidate | Evidence | Decision |
| --- | --- | --- |
| OmniRoute | Next.js, SQLite, native adapters, combo and strict-zero-cost filters | Keep existing architecture. Add narrow guards with tests. |
| FreeLLMAPI | MIT, build passed in prior review, single-user trust model | Reference only. No tenant vault established. |
| Portkey Gateway | MIT, Hono gateway, provider and retry code; gateway tests previously failed | Reference for portable gateway patterns. Avoid a second engine. |
| LiteLLM | Broad Python proxy, separately licensed enterprise code; toolchain blocked install | Reference only. Do not import enterprise material. |
| Free Tier Router | MIT, narrow provider set, 77 tests passed in prior review | Reference for simple routing. |
| [Cloudflare LLM Gateway](https://github.com/leeguooooo/cloudflare-llm-gateway) | MIT at `8d5b038`; source review of `src/keypool.ts`, `src/auth.ts`, `src/oidc.ts`, `schema.sql` | Useful cooldown classification and Worker/D1 patterns. Admin key pool is shared, not private provider ownership. Schema stores keys directly. No code acquired. |
| Requested quota router and resource list | GitHub returned 404 for both requested URLs | Unavailable for review. |
| [smart-llm-gateway](https://github.com/MyGitmyth/smart-llm-gateway), [quotamux](https://github.com/tomcatzh/quotamux) | Repository discovery only | Further review possible. No code or dependencies acquired. |

No competitor code was copied. Cloudflare gateway testing and additional candidate analysis remain outstanding.

## Guard limitations

`PROTHEUS_REQUIRE_SCOPED_INFERENCE=1` requires a database API key with an explicit nonempty connection allowlist in the CLIENT_API policy. It rejects anonymous, dashboard and SSO access there. This guard does not establish tenant identity. Other route classes, dispatch paths, administrative APIs, caches and logs still require end to end review.

The strict zero cost pool filter rejects invalid or future quota timestamps, nonfinite values, mismatched catalog entries and contradictory keyless grants. It does not guarantee live pricing at dispatch or atomic quota reservations.

## Coding benchmark

Run `node scripts/protheus/coding-benchmark.mjs --tasks` to export four synthetic JavaScript tasks. `--reference` checks the fixture solutions. To evaluate a locally reviewed candidate, pass `--execute-trusted candidate.json` with task IDs mapped to ES module source strings. Candidate execution is not sandboxed. Review code first or use an isolated disposable environment. The runner never contacts providers. Test duration is harness timing, not inference latency. No model quality ranking is established by reference results.

## Runtime and cost

The upstream application uses Node, Next.js, SQLite and native modules. Use a persistent volume, protected encryption key, backups and a private network for evaluation. Workers cannot run this application unchanged. A lightweight Worker gateway would require separate storage and authorization design. Containers can host the existing service with persistent storage. Vercel ephemeral storage is unsuitable for the local SQLite authority.

Hosting, disk, backup, network egress and monitoring incur costs even when a provider charges zero for inference. No paid resources were provisioned. No cost estimate can be verified without a chosen host, sizing and traffic assumptions.

## Trust boundaries

Scoped API keys restrict connection selection only where the downstream request path enforces the scope. They do not establish user ownership of connections, logs, caches or admin operations. No public multi-tenant service is approved. Keep the strict flags off for ordinary upstream installations until tested in an isolated environment.

Free routing must revalidate live eligibility and all billable dimensions before dispatch, reject unknown prices and bound retries. Scope quota reservations to actual provider account or organization limits. Reconcile on cancellation and never fall back across users. Existing pool checks do not provide those complete guarantees.

## Provider verification

See `provider-audit.json` for source-level configuration locations and official reference links. All entries remain unapproved for production. GitHub states its Models inference API is retired. NVIDIA advertises free development APIs, with production rights unverified. OpenRouter documents PKCE and free model routing. These statements do not establish authenticated capacity. Do not enable browser-cookie, reverse-engineered or subscription adapters without explicit provider authorization.
