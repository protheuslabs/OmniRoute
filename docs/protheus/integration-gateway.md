# Protheus identity and usage gateway

## Status

This is a private evaluation implementation. Local Ollama inference has been verified in an isolated test. No hosted provider, hosting, or public inference has been activated. The existing OmniRoute fork remains the inference engine. The gateway is a separate Node 24 process with its own SQLite ledger. Runium is one application client. Other clients can use the same gateway with their own application key and a session from the configured identity service, or a separately issued service identity.

The default route list is empty. An operator's approval flags are **attestations**, not proof of upstream billing enforcement. Do not enable a route until the private OmniRoute deployment has independently verified dispatch-time free-only enforcement, scoped credentials, provider terms and logging. The upstream guard and catalog checks alone do not provide that guarantee. No paid fallback is implemented.

## Capability and ownership audit

| Capability | Existing upstream | Gateway work and remaining verification |
| --- | --- | --- |
| OpenAI API and streaming | `src/app/api/v1/chat/completions`, `open-sse/handlers` | Gateway forwards streaming text to a private endpoint. Tools and structured output are not exposed by this adapter. |
| Provider discovery and catalog | `src/app/api/v1`, `open-sse/config/freeModelCatalog.ts` | Catalog describes possibilities, not available quota. Gateway exposes configured policy names only. |
| Routing and fallback | `open-sse/services/combo`, `autoCombo` | Reuse upstream execution. Gateway permits up to three explicitly approved targets before streaming, with separate reservations. No fallback after response streaming begins. |
| Quota and pricing | `open-sse/services/autoCombo/strictZeroCostFilter.ts`, `freeAccessQuota.ts` | Existing evidence is incomplete at dispatch. Gateway reserves conservative token estimates in SQLite. Provider account quota and billing enforcement still require upstream verification. |
| Keys and identity | `src/server/authz`, `src/lib/db` | Gateway checks hashed application keys, expiry, revocation and verified identity. Explicit service accounts are available. Existing encryption helpers do not cover every credential path. |
| Usage | `src/lib/usage`, `src/lib/quota` | Separate durable ledger records attempts and timestamps. Reported tokens are distinguished from reservations. Actual cost and upstream provider quota remain unknown. |
| Administration | Upstream dashboard and management APIs | Gateway dashboard requires an admin-scoped app key and an allowlisted verified user. Never expose the upstream management UI. |
| Compression | `open-sse/services/compression` | Upstream capability exists. Gateway does not enable compression or assert its privacy properties. |
| Deployment | Node, Next.js, native SQLite modules | Private persistent OmniRoute plus gateway and persistent disk. No serverless SQLite authority. Full upstream build and production security review remain outstanding. |

See also [acquisition](acquisition-and-operations.md), [provider inventory](provider-audit.json), and the upstream [routing policy](../OMNIROUTE_ROUTING_POLICY.md). Keep the upstream remote and MIT notices. Review and merge upstream changes on a separate branch, then repeat the security and migration tests.

## Trust boundary

The gateway verifies a user access token with the configured Supabase Auth user endpoint. The application key is independently hashed in the gateway database and determines the application ID. Service keys have an explicit service subject and cannot administer users. Admin access requires both an admin-scoped key and an allowlisted user ID. Provider credentials exist only in the private OmniRoute deployment. User tokens, prompts and generated responses are not stored by this gateway. Runium forwards user tokens only to its same-origin server and configured gateway.

The gateway records one row per attempt, linked by `parent_id` and `attempt_number`. Limits conservatively count attempts, including failed attempts, and reserve the full configured, externally enforced maximum input plus the requested maximum output. Provider-reported token counts replace the reservation only when both input and output are valid; a successful stream requires a matching model and valid usage. Reported overages are recorded and fail the request. A detected bound violation suspends the provider/model pair durably. Investigate the upstream enforcement failure before an authorized operator clears the corresponding row in `route_suspensions` while the gateway is stopped. Interrupted or unknown usage retains the reservation. This is an estimate, not a guaranteed tokenizer upper bound. Actual costs and missing model reports remain unknown. A mismatched reported model interrupts the stream. The configured provider label is not proof of the actual upstream provider.

SQLite uses WAL and immediate transactions. Reservations and checks are serialized against one database. Use a single persistent local filesystem, never independent replicas or network-mounted SQLite. The gateway holds an exclusive SQLite lock in a separate, canonical-path lock file for its lifetime. Only the owner can mark pending requests interrupted at startup, immediately retaining their reservations. A second gateway cannot recover or dispatch against the same ledger. A running instance with a failed storage write must be taken out of service and investigated. A process crash can leave reservations pending until recovery. No raw prompts or responses are stored by this process. Review upstream logging, caching, telemetry, and provider retention independently before release.

## Operations

Build the gateway image from the repository root with `docker build -f protheus-gateway/Dockerfile -t protheus-gateway .`. Mount a protected persistent volume at `/data`. Bind to loopback or a private network behind HTTPS. The default binds to 127.0.0.1. Do not publish the OmniRoute administrative port. The container needs an explicitly configured private host if accessed through a TLS reverse proxy. Use a private HTTPS upstream or co-locate it on loopback.

Supply `PROTHEUS_GATEWAY_CONFIG` through a secret manager. The JSON contains `database`, `authUrl`, `authPublishableKey`, `upstreamUrl`, `upstreamKey`, optional `host`, `port`, `adminIds`, `limits`, `disabled`, `disabledProviders`, and `routes`. URLs must be HTTPS except for loopback HTTP. The upstream key must be scoped to the private service. Start with `disabled: true` and `routes: {}`. Set `OMNIROUTE_REQUIRE_ENCRYPTION=1`, a persistent strong `STORAGE_ENCRYPTION_KEY`, and `PROTHEUS_REQUIRE_SCOPED_INFERENCE=1` on the upstream. These flags have limited coverage. Verify all other paths separately. Disable request/body logs and inspect actual upstream artifacts before admitting private data.

A route named `auto`, `low`, `medium`, or `high` contains `provider`, `model`, `approved`, `freeOnlyEnforced`, `streaming`, `providerPinned`, `inputLimitEnforced`, `maxInputTokens`, `verifiedUntil` (future Unix milliseconds), `contextTokens`, and `maxOutputTokens`. Optional `reportedModel` specifies an exact upstream response alias. Optional `reasoningEffort: "none"` forwards the verified provider-specific reasoning setting. Empty OmniRoute heartbeat chunks are ignored without establishing model identity. Requests exceeding the declared limits are rejected. Runium requests up to 8,192 output tokens. Optional `fallbacks` contains the same fields. Only explicitly approved, free-enforced entries are used. The model must identify the exact upstream route and any reported model must match. These flags are operator attestations and do not themselves enforce upstream behavior. Do not set them based on a catalog label or token estimate. Independently verify dispatch-time provider pinning, hard input/output limits, billing caps, provider ownership, quota scope, context and streaming support first. The local fixture uses synthetic attestations for tests only and must never be deployed. The current gateway supports text streaming only.

Set `PROTHEUS_GATEWAY_DB` to the same database path for local operator key management. Run `node protheus-gateway/keys.mjs issue <future-epoch-ms> runium` and securely store the returned secret. Use `issue-admin` for an admin application key, or `issue-service <future-epoch-ms> <app> <service-id>` for an explicit service identity. Revoke with `node protheus-gateway/keys.mjs revoke <key-id>`. Never place keys in source control or shell history. Back up the database using a consistent SQLite backup and test restoration. Protect backups and encryption keys separately. Stop the service before restoring. Roll back the container and database together after checking schema compatibility.

Runium server configuration uses `OMNIROUTE_GATEWAY_URL` and `OMNIROUTE_RUNIUM_KEY`. These must be server-only secrets. Its configured Supabase project must match the gateway identity authority. Set the gateway URL to an HTTPS origin. The Runium account configuration must already be enabled. No environment variables are provisioned automatically.

## Usage and limits

The default rolling windows are one hour, 24 hours, seven days and 30 days. Calendar views use the selected IANA timezone and Monday-based weeks. `/usage` returns only the caller's records. `/admin/usage` returns authorized platform records. Non-admin usage rows and summaries are scoped to the verified user and application. Both accept `period` and `timezone`, including custom ranges with epoch millisecond `from` and `to`. The dashboard at `/dashboard` accepts credentials in memory only. The latest 10,000 rows are displayed and exported. Narrow the date range for complete CSV exports. Server totals cover the full requested range.

Policies for user, app, provider, model, key and platform must all define concurrency and request/token caps for each window. See `policy.mjs` for defaults. Shared scope limits apply across all matching identities. A fallback consumes a separate reservation. Emergency disable uses `disabled: true` and requires restarting the gateway with the new configuration. Monetary limits, live provider quota synchronization, tenant-owned provider vaults and automatic retention/deletion are not implemented. Do not activate shared production until those controls and independent review are complete.

## Provider authorization

| Provider | Evidence | Decision |
| --- | --- | --- |
| OpenRouter | [Terms](https://openrouter.ai/terms), [OAuth](https://openrouter.ai/docs/guides/overview/auth/oauth), [free router](https://openrouter.ai/docs/guides/routing/routers/free-router) | Free routing and OAuth documented. Shared commercial authorization, actual account capacity and retention require review. Disabled. |
| Gemini | [Additional terms](https://aistudio.google.com/docs/terms) | Unpaid service has data and regional restrictions, including paid-only API clients in EEA, Switzerland and UK. Verify audience and region. Disabled. |
| Groq | [Rate limits](https://console.groq.com/docs/rate-limits), [terms](https://groq.com/terms-of-use) | Website terms do not govern GroqCloud. Obtain applicable Services Agreement and verify organization quotas. Disabled. |
| Z.AI | [Pricing](https://docs.z.ai/guides/overview/pricing) | Paid token pricing exists. A limited-time free label does not establish zero-cost production access. Disabled. |
| FreeAI | [Runium authorization investigation](https://github.com/jakerslam/Runium/blob/main/docs/quality/built-in-free-ai.md) | Inquiry remains unresolved. No route enabled. |

Local Ollama was tested through the built fork and private gateway with synthetic identity; no hosted provider was tested with authenticated live credentials. No subscription pooling or unofficial account adapters are authorized. User-owned paid credits and platform-managed paid inference remain outside this release.

## Capacity assumptions

Illustrative coding workload, not measured demand. Assume four tasks per user per day, three requests per task, 8,000 input and 2,000 output tokens per request. No verified shared free capacity is currently available. Count shared provider organization limits once.

| Active users | Requests/day | Tokens/day | Concurrent users at 2 requests each |
| ---: | ---: | ---: | ---: |
| 1 | 12 | 120,000 | 2 |
| 5 | 60 | 600,000 | 10 |
| 25 | 300 | 3,000,000 | 50 |
| 100 | 1,200 | 12,000,000 | 200 |
| 500 | 6,000 | 60,000,000 | 1,000 |

The default platform concurrency cap is five, so excess simultaneous requests are rejected. Actual exhaustion depends on verified provider limits, shared organization pools and token reservations. There is no verified capacity for five recurring users yet. Hosting, storage, backups and egress can cost money even with free inference. No infrastructure was provisioned.

## Verification and release gates

Run `node --test tests/protheus/gateway.test.mjs` with Node 24. Tests use simulated identity and inference, isolated SQLite files, and cover reservations, duplicate requests, revocation, user isolation, admin access, fallback and calendar/rolling boundaries. [Dashboard screenshot](evidence/admin-fixture.png) uses synthetic data from `tests/protheus/dashboard-fixture.mjs`. These unit tests do not measure live inference or provider quality. See [activation evidence](activation-siege-results.md) for the separate local inference check. The existing coding benchmark fixtures remain available for authorized live evaluation.

Before release, the owner must verify provider terms and configured quotas, establish a zero-cost dispatch guarantee, provision approved private hosting and secrets, review upstream content retention and credential ownership, run real coding benchmarks through Runium, test interruption and concurrent accounts against the deployed service, and obtain independent security review. The fork release build and local inference passed; production deployment remains unverified. Retention, deletion, full administrative analytics and provider quota reconciliation require further work. No release is approved by this document.
