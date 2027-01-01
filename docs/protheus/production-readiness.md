# Production readiness and free inference

## Release decision

Shared inference remains disabled. The prior local Ollama demonstration used synthetic identities. This increment adds a dedicated Groq outbound pin, zero-cost reservations, lifecycle controls and authenticated readiness. No external provider credential, two real user sessions, or approved hosting was available for a live end-to-end test. No paid resources were provisioned.

## Gates

| Gate | Status | Evidence / remaining work |
| --- | --- | --- |
| G1 Runtime | Partial | Previous local fork build and inference passed. New deployment candidate has not been built or run as a container. |
| G2 Local inference | Passed previously | See activation-siege-results.md. Synthetic identity and local model only. |
| G3 Private gateway | Partial | Real Supabase settings and invalid-user rejection checked; valid user sessions unverified. |
| G4 Accounting | Partial | Deterministic per-user and per-attempt tests pass. Real multi-user provider usage unverified. |
| G5 Quotas | Partial | Atomic reservation and concurrency tests pass. Real provider quota enforcement unverified. |
| G6 Runium | Partial | Availability is checked through authenticated readiness; focused tests and production build pass. Live Vibe Code request unverified. |
| G7 Dogfood | Blocked | Expense tracker and existing-app iteration require authorized live inference. |
| G8 Security | Partial | Independent code review identified and retested dispatch, retention and disconnect issues. Production security acceptance remains open. |
| G9 Deployment | Blocked | Private host, TLS, secrets and verified fork image required. |
| G10 Activation | Blocked | Owner approval required after staging acceptance. |
| G11 External free | Blocked | No authorized provider key available. |
| G12 Economics | Partial | Zero-cost reservations enforce configured ceilings; provider billing, quota synchronization and hard input bounds are not verified. |
| G13 Privacy | Partial | Revocation, pseudonymization, retention and backup tests pass. Upstream/provider retention and deletion require review. |

## Provider inventory

| Candidate | Current evidence | Decision |
| --- | --- | --- |
| Groq | [Services agreement](https://console.groq.com/docs/legal/services-agreement), [limits](https://console.groq.com/docs/rate-limits), [billing](https://console.groq.com/docs/billing-faqs), [data](https://console.groq.com/docs/your-data), [API](https://console.groq.com/docs/openai). Account-specific limits, billing state and available models require authenticated verification. | First candidate for dedicated pin. Disabled pending owner verification. |
| Gemini | [Terms](https://ai.google.dev/gemini-api/terms), [pricing](https://ai.google.dev/gemini-api/docs/pricing). Unpaid data and regional conditions apply. | Disabled. |
| OpenRouter | [FAQ](https://openrouter.ai/docs/faq), [terms](https://openrouter.ai/terms). Free limits and eligibility depend on account and route. | Disabled. |

No provider is counted as verified capacity. Do not purchase credits, pool accounts or use unofficial subscription adapters. The dedicated pin allows only the exact Groq chat endpoint, wire model and credential fingerprint. It does not establish provider billing state or independently enforce a tokenizer upper bound. Route attestations must expire and remain disabled until verified.

## Private deployment candidate

The candidate in `deploy/protheus/compose.yml` uses a dedicated engine network namespace shared with the gateway. Only the gateway is published on host loopback. Put an authorized TLS reverse proxy in front of it. Do not expose the engine dashboard. Docker was unavailable in this environment, so this artifact is unverified.

Supply an independently verified fork image digest in `PROTHEUS_OMNIROUTE_IMAGE`, a protected engine environment file in `PROTHEUS_OMNIROUTE_ENV_FILE`, and a protected JSON configuration path in `PROTHEUS_GATEWAY_CONFIG_PATH`. The JSON must use `/data/ledger.db`, host `0.0.0.0`, upstream `http://127.0.0.1:20128`, `disabled: true` and empty routes. Include the real Supabase URL and publishable key and a scoped upstream key. Run `node deploy/protheus/validate.mjs` from the repository root before `docker compose -f deploy/protheus/compose.yml up --build -d`. Validation checks initial configuration only. Never commit secret files.

The engine requires a persistent encryption key and the pinned connection, model and SHA-256 key fingerprint. Configure the provider credential through the private engine administration path before closing administrative access. Verify the actual outbound request and billing policy in staging before enabling any route. The image must contain this fork's pin; an upstream image alone is insufficient.

An existing private development machine is the lowest incremental hosting cost option. For a separate host, start by evaluating 2–4 vCPU, 8 GB RAM and 40 GB persistent disk, then measure the engine under load. Hosting, backups, TLS and egress may incur costs; no provider or price has been approved. Obtain an actual quote before provisioning.

## Operations and rollback

Monitor the private gateway health and authenticated readiness endpoints, failure rates, reservation totals, storage growth and provider billing. The dashboard uses a private admin key and verified user identity. Its recorded costs are reserved ceilings; actual provider costs remain unknown.

Disable inference by setting `disabled: true` and restarting the gateway. Revoke application keys or users through `keys.mjs`. Back up a live ledger with `node protheus-gateway/backup.mjs <database> <new-backup-path>`. This uses SQLite's backup API and checks integrity. Protect backups and encryption keys separately. Stop services before restoring a tested backup and compatible image. Verify recovery in a disposable environment before production.

## Verification and limitations

Run `node --test tests/unit/protheus/*.test.mjs` with Node 24. Tests cover pinned dispatch, synthetic user isolation, atomic limits, revocation during streaming, disconnects, retention boundaries and backup restoration. Runium focused tests and its production build passed. The new engine integration has not been exercised against Groq or rebuilt as a deployment image.

The local gateway suite reported 21 passing tests. The environment contract and strict documentation accuracy checks also passed. These checks do not establish provider-side billing enforcement.

The real Runium Supabase project's public settings endpoint returned 200 and invalid user tokens were rejected. This does not verify two authenticated users. Create two disposable accounts through normal sign-in and test isolation against the private gateway. Do not share session tokens in chat.

After authorization, verify live model discovery, provider authorization and zero billing, then run the coding quality fixtures and both Vibe Code assignments. Review and apply changes, inspect source in Pro Dev, preview in Simple Dev, and verify supported Visual Dev edits and reload. Record actual latency, token usage, errors, and account isolation. No live model quality or capacity result is claimed.
