// Runs every *.test.ts under tests/<suite> with Node's built-in test runner.
// Node 20 doesn't expand glob patterns passed to --test (Node 21+ does), and
// npm on Windows doesn't expand them in the shell either - so collect the
// files here. Extra args (e.g. --test-concurrency=1) are passed through.
import { readdirSync, statSync } from "node:fs";
import { join } from "node:path";
import { spawnSync } from "node:child_process";

const [suite, ...extraArgs] = process.argv.slice(2);
if (!suite) {
  console.error("Usage: node tests/run.mjs <unit|integration> [node --test args]");
  process.exit(1);
}

function findTests(dir) {
  return readdirSync(dir).flatMap((name) => {
    const path = join(dir, name);
    if (statSync(path).isDirectory()) return findTests(path);
    return name.endsWith(".test.ts") ? [path] : [];
  });
}

const files = findTests(join("tests", suite)).sort();
if (files.length === 0) {
  console.error(`No *.test.ts files found under tests/${suite}`);
  process.exit(1);
}

const result = spawnSync(process.execPath, ["--import", "tsx", "--test", ...extraArgs, ...files], { stdio: "inherit" });
process.exit(result.status ?? 1);
