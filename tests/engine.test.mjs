// Runs the scripted sample trial through the real @openuidev/lang-core engine and the Clerk.
// npm install && npm test
import assert from "node:assert";
import { createEngine, buildSystemPrompt, ENGINE_NAME } from "../src/engine.js";
import { clerkReview } from "../src/library.js";
import { DEMO_SCRIPT, prosecute } from "../src/prosecutor.js";
import { sampleDocket } from "../src/evidence.js";

console.log("engine:", ENGINE_NAME);
const prompt = buildSystemPrompt();
assert.ok(prompt.includes("Trial") && prompt.includes("TAB COURT"), "system prompt should describe the library and the court");

function run(text, chunked) {
  const e = createEngine();
  if (chunked) { let i = 0; while (i < text.length) { const n = 1 + Math.floor(Math.random() * 15); e.feed(text.slice(i, i + n)); e.roots(); i += n; } }
  else e.feed(text);
  e.end();
  return e;
}

const { docket } = sampleDocket();
const facts = new Map(docket.map((d) => [d.id, d]));

for (const chunked of [false, true]) {
  const e = run(DEMO_SCRIPT, chunked);
  const { committed } = e.roots();
  assert.ok(committed, "root should parse");
  assert.strictEqual(committed.__c, "Docket");
  assert.strictEqual(committed.trials.length, 9);
  const tried = new Set(); const logs = [];
  for (const t of committed.trials) {
    assert.strictEqual(t.__c, "Trial");
    const r = clerkReview(t, facts, tried);
    assert.ok(r.trial, `trial ${t.tabId} should pass`);
    tried.add(r.trial.tabId); logs.push(...r.log);
  }
  assert.strictEqual(logs.length, 3, "the Clerk should catch the three planted lies: " + JSON.stringify(logs));
  console.log(chunked ? "streamed" : "one-shot", "ok:", e.count, "statements,", e.errors.length, "errors");
}

// forward refs stay pending mid-stream
const e = createEngine();
e.feed('root = Docket([t1, t2], "x")\nt1 = Trial(311, "A", t1c, t1d, t1w, t1s)\n');
const mid = e.roots().committed;
// lang-core drops array items that are not defined yet, so only t1 is in the array mid-stream.
assert.strictEqual(mid.trials.length, 1, "undefined trial refs are not yet in the array");
assert.ok(mid.trials[0].sentence.pending, "unstreamed sentence should be pending");
assert.ok(mid.trials[0].charges.pending, "unstreamed charges should be pending");

// chatty local-model output is tolerated
const chatty = run("Sure! Here is the court:\n```\n" + prosecute(docket) + "```\n", true);
assert.strictEqual(chatty.roots().committed.trials.length, 9);
console.log("ALL ENGINE TESTS PASSED");

// a local model wrapping one call across lines
const wrapped = createEngine();
const lines = prosecute(docket).split("\n");
const t1c = lines.findIndex((l) => l.startsWith("t1c ="));
lines[t1c] = lines[t1c].replace(/, "/g, ',\n  "');
wrapped.feed(lines.join("\n")); wrapped.end();
const wr = wrapped.roots().committed;
assert.strictEqual(wr.trials.length, 9);
assert.ok(Array.isArray(wr.trials[0].charges) && wr.trials[0].charges[0].__c === "Charge", "wrapped statement should parse whole");
console.log("WRAPPED STATEMENT OK");
