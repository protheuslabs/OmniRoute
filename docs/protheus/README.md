# Protheus Labs evaluation

See [production readiness](production-readiness.md) for current gates, deployment candidate and remaining owner actions.

This fork retains OmniRoute's MIT license, attribution and history. Its initial upstream baseline is `cbbc450ded22ccfa762631841afd35c2371a1ee3`. The upstream remote points to cheaper-inference/OmniRoute.

Set `OMNIROUTE_REQUIRE_ENCRYPTION=1` and a persistent strong `STORAGE_ENCRYPTION_KEY` to require encryption on the central credential helper paths. Restart to change the key. This does not migrate plaintext rows or cover writes outside those helpers. Back up the key securely and verify recovery before changing it.

Run `node --import tsx --test tests/unit/protheus-required-encryption.test.ts tests/unit/db-encryption.test.ts` after installing dependencies. Set `NODE_ENV=test` and use an isolated data directory for other tests.

This fork is under evaluation. Shared inference is not approved. Tenant ownership, quota reservations, zero-cost dispatch, credential isolation, full build and independent security acceptance remain release gates. Do not expose the default dashboard or anonymous inference endpoint publicly.

Fetch upstream into a review branch, inspect changes and license notices, merge, then run upstream and Protheus tests before merging. Do not force-push upstream.
