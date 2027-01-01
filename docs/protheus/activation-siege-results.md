# OmniRoute activation evidence

## Scope and result

A private local path ran real inference through the pinned upstream OmniRoute
image, the Protheus gateway, and Runium's server integration, using the
existing local Ollama model. Identity in the integration test was synthetic.
The modified fork's Next.js build is still unverified. No hosted provider,
paid inference, public dashboard or production shared inference was enabled.

The gateway test fixture deliberately attests local bounds for testing. Those
attestations are not evidence that the upstream service enforces them. The
local path proves connectivity and accounting, not production quota safety.

## Evidence

- [Runtime evaluation](runtime-evaluation.md) records image digest, architecture,
  startup and direct streamed inference, and the fork build limitation.
- [Provider inventory](local-provider-inventory.md) records the local model
  and disabled cloud candidates.
- `node --test tests/protheus/gateway.test.mjs` passed 12 tests on Node 24.
  These cover identity and app isolation, duplicate requests, revocation,
  concurrent SQLite reservations, fallback, fragmented streams, durable
  acknowledgement, crash recovery, missing route guarantees and suspension
  after an observed bound violation.
- `node tests/protheus/dashboard-browser.mjs` passed with Playwright Chromium.
  The [dashboard screenshot](evidence/dashboard-local-fixture.png) uses
  synthetic records and identity. It verifies grouping and admin interaction,
  not live multi-user account access.
- Independent code review reproduced an earlier quota overrun and identified
  missing provider pinning, restart recovery and failure acknowledgement gaps.
  The gateway now requires explicit pinning and bound attestations, reserves
  the full declared input bound plus requested output, and suspends a route
  after a reported overrun. Recovery requires exclusive ledger ownership.
  Independent review of deployment configuration remains outstanding.

## Gates

| Gate | State | Evidence or remaining requirement |
| --- | --- | --- |
| G1 Runtime | Passed locally | Pinned upstream image healthy; modified fork build unverified. |
| G2 Live inference | Passed locally | Actual local Ollama output and provider-reported usage through OmniRoute. |
| G3 Gateway | Passed locally with test identity | Real inference through private gateway; identity service was simulated. |
| G4 Accounting | Partial | Per-attempt usage and isolation tested; live identity and billing reconciliation unverified. |
| G5 Quotas | Partial | Concurrent reservations and fail-closed tests pass. Verify hard upstream input/output bounds and provider pinning independently before release. |
| G6 Runium | Partial | Real inference through Runium server endpoint with synthetic identity. Real signed-in browser flow remains to be verified. |
| G7 Dogfood | Unverified | No verified full expense-tracker creation and iteration through the signed-in UI yet. |
| G8 Security | Partial | Independent code review found and reproduced issues; deployment and provider security acceptance remains open. |
| G9 Production | Blocked | No approved private hosting, verified deployment, monitoring or rollback exercise. |
| G10 Activation | Blocked | Explicit owner approval for limited production activation is required. |

## Operating scope

Local inference has no provider token charge. Electricity and hardware use
still apply. For illustration, 50 W for eight hours daily at $0.12/kWh is
about $1.44/month in electricity. Measure actual machine draw and local rates.
No paid infrastructure was provisioned. Shared hosting costs depend on the
approved environment and traffic and require a separate estimate.

Before production, verify the selected image and dependencies, enforce
provider pinning and hard token bounds at dispatch, test real identity and
revocation, establish retention/deletion and backups, exercise monitoring and
rollback, and obtain security acceptance and owner approval. Keep shared
inference disabled until these gates pass.

## Dependency review

A production-dependency npm audit of the fork lockfile reported one high
severity package, `ws` 8.23.3, for
[decompression denial of service](https://github.com/advisories/GHSA-8862-65x6-997w)
and [frame parsing denial of service](https://github.com/advisories/GHSA-25qv-j4h4-x525).
The lockfile and manifest now select 8.23.4. A repeat
`npm audit --omit=dev` reported zero known vulnerabilities at review time.
This audit does not scan the separately pinned upstream container image.
