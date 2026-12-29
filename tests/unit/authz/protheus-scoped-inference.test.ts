import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

const dir = fs.mkdtempSync(path.join(os.tmpdir(), "protheus-authz-"));
process.env.DATA_DIR = dir;
process.env.API_KEY_SECRET = "disposable-protheus-test";
process.env.PROTHEUS_REQUIRE_SCOPED_INFERENCE = "1";
process.env.REQUIRE_API_KEY = "false";
const db = await import("../../../src/lib/db/apiKeys.ts");
const core = await import("../../../src/lib/db/core.ts");
const { clientApiPolicy } = await import("../../../src/server/authz/policies/clientApi.ts");
const { resolveClientApiKey } = await import("../../../src/sse/services/clientApiKeyResolver.ts");
const { resolveKeyConnectionScope } =
  await import("../../../src/sse/services/keyConnectionScope.ts");

test.after(() => {
  core.resetDbInstance();
  fs.rmSync(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 });
});

function request(key?: string) {
  return {
    request: {
      method: "POST",
      headers: new Headers(key ? { authorization: `Bearer ${key}` } : {}),
      url: "http://localhost/api/v1/chat/completions",
    },
    classification: {
      routeClass: "CLIENT_API" as const,
      reason: "client_api_v1" as const,
      normalizedPath: "/api/v1/chat/completions",
    },
    requestId: "test",
  };
}

test("scoped inference requires a current explicit connection grant", async () => {
  const a = await db.createApiKey("A", "machine-a", [], { allowedConnections: ["connection-a"] });
  const b = await db.createApiKey("B", "machine-b", [], { allowedConnections: ["connection-b"] });
  const unrestricted = await db.createApiKey("unscoped", "machine-c");
  const keyless = await db.createApiKey("keyless", "machine-d", [], {
    allowedConnections: ["noauth"],
  });
  const mixed = await db.createApiKey("mixed", "machine-e", [], {
    allowedConnections: ["connection-a", "noauth"],
  });
  assert.equal((await clientApiPolicy.evaluate(request(a.key))).allow, true);
  assert.equal((await clientApiPolicy.evaluate(request(b.key))).allow, true);
  assert.equal((await clientApiPolicy.evaluate(request(unrestricted.key))).allow, false);
  assert.equal((await clientApiPolicy.evaluate(request(keyless.key))).allow, false);
  assert.equal((await clientApiPolicy.evaluate(request(mixed.key))).allow, false);
  assert.equal((await clientApiPolicy.evaluate(request())).allow, false);
  assert.equal((await clientApiPolicy.evaluate(request("invalid"))).allow, false);
  await db.revokeApiKey(a.id);
  assert.equal((await clientApiPolicy.evaluate(request(a.key))).allow, false);
  assert.equal((await clientApiPolicy.evaluate(request(b.key))).allow, true);
});

test("authorization and dispatch resolve the same presented key and connection scope", async () => {
  const a = await db.createApiKey("precedence A", "machine-f", [], {
    allowedConnections: ["connection-a"],
  });
  const b = await db.createApiKey("precedence B", "machine-g", [], {
    allowedConnections: ["connection-b"],
  });
  for (const [bearer, header, expected] of [
    [a.key, b.key, a],
    ["invalid", b.key, b],
  ] as const) {
    const ctx = request(bearer);
    ctx.request.headers.set("x-api-key", header);
    assert.equal((await clientApiPolicy.evaluate(ctx)).allow, true);
    const resolved = await resolveClientApiKey(ctx.request);
    assert.equal(resolved.valid, true);
    assert.equal(resolved.apiKey, expected.key);
    const metadata = await db.getApiKeyMetadata(resolved.apiKey, { bypassCache: true });
    assert.equal(metadata?.id, expected.id);
    assert.deepEqual(
      (await resolveKeyConnectionScope(metadata)).allowedConnections,
      expected === a ? ["connection-a"] : ["connection-b"]
    );
  }
});
