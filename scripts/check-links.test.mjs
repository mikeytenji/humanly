import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { dirname, join } from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));
const checker = join(here, "check-links.mjs");

function run(fixture) {
  return spawnSync(
    process.execPath,
    [checker, join(here, "fixtures", "check-links", fixture)],
    { encoding: "utf8" },
  );
}

test("valid JSON examples pass and other languages are untouched", () => {
  const result = run("valid");
  assert.equal(result.status, 0, result.stderr);
  assert.match(result.stdout, /JSON examples/);
});

test("malformed JSON fails with the source file and line", () => {
  const result = run("malformed");
  assert.equal(result.status, 1);
  assert.match(result.stderr, /README\.md:3 invalid JSON example:/);
});

test("marked JSON fragments are skipped", () => {
  const result = run("fragment");
  assert.equal(result.status, 0, result.stderr);
});

test("internal link checking still fails on a broken link", () => {
  const result = run("broken-link");
  assert.equal(result.status, 1);
  assert.match(result.stderr, /README\.md -> does-not-exist\.md/);
});
