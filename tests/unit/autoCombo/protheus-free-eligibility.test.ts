import { test } from "vitest";
import assert from "node:assert/strict";
import {
  classifyConnectionState,
  classifyStrictZeroCostCandidate,
  type FreeAccessState,
} from "../../../open-sse/services/autoCombo/strictZeroCostFilter.ts";
import { SYNTHETIC_NOAUTH_CONNECTION_ID } from "../../../open-sse/services/autoCombo/resilienceCandidateFilter.ts";
import type { FreeModelBudget } from "../../../open-sse/config/freeModelCatalog.ts";

const now = Date.parse("2026-12-01T00:00:00Z");
const options = { now: () => now, minRemainingAllowance: 1, maxStateAgeMs: 180_000 };
const state: FreeAccessState = {
  status: "SAFE",
  remainingFreeAllowance: 10,
  resetAt: null,
  checkedAt: new Date(now).toISOString(),
};

test("invalid or future quota readings cannot authorize free execution", () => {
  for (const change of [
    { checkedAt: new Date(now + 1).toISOString() },
    { checkedAt: "invalid" },
    { checkedAt: new Date(now - 180_001).toISOString() },
    { remainingFreeAllowance: Infinity },
    { remainingFreeAllowance: NaN },
  ]) {
    assert.equal(classifyConnectionState("p", "c", () => ({ ...state, ...change }), options), "state-unknown");
  }
  for (const change of [
    { maxStateAgeMs: NaN },
    { maxStateAgeMs: -1 },
    { minRemainingAllowance: NaN },
    { now: () => NaN },
  ]) {
    assert.equal(classifyConnectionState("p", "c", () => state, { ...options, ...change }), "state-unknown");
  }
  assert.equal(classifyConnectionState("p", "c", () => state, options), "safe");
});

test("a mismatched catalog entry cannot authorize a candidate", () => {
  const entry: FreeModelBudget = {
    provider: "p", modelId: "free", displayName: "free", monthlyTokens: 0,
    creditTokens: 0, freeType: "keyless", poolKey: null, tos: "ok",
  };
  const candidate = { provider: "p", model: "paid", connectionId: SYNTHETIC_NOAUTH_CONNECTION_ID };
  assert.deepEqual(classifyStrictZeroCostCandidate(candidate, entry, () => state, options), { outcome: "not-in-catalog" });
  assert.deepEqual(classifyStrictZeroCostCandidate(
    { ...candidate, model: "free", allowedConnectionIds: ["real-connection"] },
    entry, () => state, options
  ), { outcome: "contradictory-noauth" });
});
