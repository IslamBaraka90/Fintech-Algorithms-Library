// Copy to an empty consumer project after installing the tarball. A test
// inside the repository could silently resolve the package's self-reference.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { topics, runner } from "fintech-algorithms";

const require = createRequire(import.meta.url);
const read = (file) => JSON.parse(readFileSync(new URL("./node_modules/fintech-algorithms/" + file, import.meta.url), "utf8"));
const docs = read("docs.json");
const pkg = read("package.json");
assert.equal(pkg.version, docs.package.version);
assert.deepEqual(pkg.dependencies ?? {}, {});
assert.ok(topics.length > 0);
assert.equal(topics.length, docs.counts.topics);
assert.equal(docs.counts.verified, topics.length);
assert.deepEqual(Object.keys(pkg.exports).sort(),
  [".", "./package.json", ...docs.topics.map(t => "./" + t.path)].sort());
assert.equal(require(pkg.name + "/package.json").version, pkg.version);
assert.deepEqual(require(pkg.name).topics, topics);
assert.deepEqual(docs.topics.map(t => t.id).sort(), topics.map(t => t.id).sort());

// Only floating-point asset pricing results allow rounding differences.
function checkFactors(actual, expected, label) {
  if (typeof expected === "number") {
    assert.ok(Number.isFinite(actual) && Math.abs(actual - expected) < 1e-6, label);
  } else if (expected && typeof expected === "object") {
    assert.equal(Array.isArray(actual), Array.isArray(expected), label);
    if (Array.isArray(expected)) assert.equal(actual.length, expected.length, label);
    for (const [key, value] of Object.entries(expected)) {
      assert.ok(Object.hasOwn(actual, key), label + "." + key);
      checkFactors(actual[key], value, label + "." + key);
    }
  } else {
    assert.deepEqual(actual, expected, label);
  }
}

let examples = 0;
let asynchronous = 0;
for (const { id, import: { subpath, entry }, api, verification, example } of docs.topics) {
  assert.ok(api && example, id);
  assert.equal(verification.tier, "verified", id);
  const esm = await import(subpath);
  const cjs = require(subpath);
  const run = await runner(id);
  assert.equal(typeof run, "function", id);
  for (const mod of [esm, cjs]) {
    assert.equal(mod.meta.id, id);
    assert.equal(mod[entry], run, id);
    assert.equal(mod.run, run, id);
  }
  if (verification.via !== "python-reference") continue;
  assert.ok(example.verified && !example.outputElided && example.args.every(a => !a.elided), id);
  const args = example.args.map(a => structuredClone(a.value));
  const result = run(...args);
  assert.equal(result instanceof Promise, example.call.startsWith("await "), id);
  if (result instanceof Promise) asynchronous++;
  const actual = await result;
  if (id.startsWith("D17-")) checkFactors(actual, example.output, id);
  else assert.deepEqual(actual, example.output, id);
  assert.deepEqual(args, example.args.map(a => a.value), id);
  examples++;
}
assert.ok(examples > 0);
console.log(pkg.name, pkg.version, topics.length, "ESM + CommonJS subpaths,", examples, "Python reference examples,", asynchronous, "async");
