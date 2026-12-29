// Runs trusted candidate solutions against synthetic development tasks.
// No provider calls or downloads are made. This is not a sandbox.
import { mkdtemp, writeFile, rm, readFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { spawnSync } from "node:child_process";

const tasks = {
  clamp: {
    prompt: "Export clamp(value, min, max). Clamp a finite value to inclusive bounds.",
    test: `import test from "node:test";
import assert from "node:assert/strict";
import { clamp } from "./solution.mjs";
test("bounds", () => { assert.equal(clamp(-1,0,5),0); assert.equal(clamp(8,0,5),5); assert.equal(clamp(3,0,5),3); });`,
    reference: "export const clamp = (v, min, max) => Math.min(max, Math.max(min, v));",
  },
  unique: {
    prompt: "Export unique(values) returning distinct values in first-seen order.",
    test: `import test from "node:test";
import assert from "node:assert/strict";
import { unique } from "./solution.mjs";
test("order", () => { assert.deepEqual(unique([2,1,2,0,1]),[2,1,0]); assert.deepEqual(unique([]),[]); });`,
    reference: "export const unique = values => [...new Set(values)];",
  },
  slug: {
    prompt: "Export slug(text), lowercasing ASCII letters and joining alphanumeric words with hyphens.",
    test: `import test from "node:test";
import assert from "node:assert/strict";
import { slug } from "./solution.mjs";
test("normalization", () => { assert.equal(slug(" Hello, World! "),"hello-world"); assert.equal(slug("A  42"),"a-42"); assert.equal(slug("!"),""); });`,
    reference: 'export const slug = text => (text.toLowerCase().match(/[a-z0-9]+/g) ?? []).join("-");',
  },
  totals: {
    prompt: "Export totals(items) summing price * quantity for each item. Return 0 for an empty list.",
    test: `import test from "node:test";
import assert from "node:assert/strict";
import { totals } from "./solution.mjs";
test("sum", () => { assert.equal(totals([]),0); assert.equal(totals([{price:3,quantity:2},{price:4,quantity:1}]),10); });`,
    reference: "export const totals = items => items.reduce((sum, item) => sum + item.price * item.quantity, 0);",
  },
};

const args = process.argv.slice(2);
if (args[0] === "--tasks") {
  console.log(JSON.stringify(Object.fromEntries(Object.entries(tasks).map(([id,t]) => [id,t.prompt])), null, 2));
} else {
  const reference = args[0] === "--reference";
  if (!reference && (args[0] !== "--execute-trusted" || !args[1])) {
    console.error("Usage: --tasks | --reference | --execute-trusted candidate.json");
    process.exit(2);
  }
  const candidates = reference
    ? Object.fromEntries(Object.entries(tasks).map(([id,t]) => [id,t.reference]))
    : JSON.parse(await readFile(args[1], "utf8"));
  const results = [];
  for (const [id, task] of Object.entries(tasks)) {
    if (typeof candidates[id] !== "string") {
      results.push({ task: id, status: "missing" });
      continue;
    }
    const dir = await mkdtemp(join(tmpdir(), "protheus-benchmark-"));
    try {
      await writeFile(join(dir, "solution.mjs"), candidates[id]);
      await writeFile(join(dir, "solution.test.mjs"), task.test);
      const start = performance.now();
      const run = spawnSync(process.execPath, ["--test", "solution.test.mjs"], {
        cwd: dir, timeout: 5000, maxBuffer: 1024 * 1024,
        env: { PATH: process.env.PATH, HOME: dir, NODE_ENV: "test" },
      });
      results.push({ task: id, status: run.status === 0 ? "passed" : "failed", testMs: Math.round(performance.now() - start) });
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  }
  console.log(JSON.stringify({ mode: reference ? "reference" : "trusted-candidate", results }, null, 2));
  if (results.some(r => r.status !== "passed")) process.exitCode = 1;
}
