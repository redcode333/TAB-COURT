// Live check against a local Ollama model: real system prompt + sample docket -> streamChat ->
// createEngine -> Clerk. Needs Ollama running. Usage: node tests/ollama-smoke.mjs [model]
import { createEngine, buildSystemPrompt } from "../src/engine.js";
import { clerkReview, userPrompt } from "../src/library.js";
import { sampleDocket } from "../src/evidence.js";
import { streamChat, PRESETS } from "../src/llm.js";

const model = process.argv[2] || "qwen2.5:3b";
const baseUrl = PRESETS.ollama.baseUrl;
// First 3 defendants only: keeps the local model's prompt and generation short.
const docket = sampleDocket().docket.slice(0, 3);
const facts = new Map(docket.map((d) => [d.id, d]));

const engine = createEngine();
const t0 = Date.now();
let chunks = 0;
for await (const delta of streamChat({ baseUrl, apiKey: "", model, system: buildSystemPrompt(), user: userPrompt(docket) })) {
  engine.feed(delta);
  chunks++;
}
engine.end();
const secs = ((Date.now() - t0) / 1000).toFixed(1);

const raw = engine.source;
console.log(`model ${model}: ${chunks} chunks, ${raw.length} chars in ${secs}s`);
console.log("--- raw output (first 1500 chars) ---");
console.log(raw.slice(0, 1500));
console.log("--- end raw ---");
console.log("statements:", engine.count, "| parser/ignored notes:", engine.errors.length);
for (const e of engine.errors.slice(0, 12)) console.log("  ", e.slice(0, 220));

const { committed } = engine.roots();
if (!committed || committed.__c !== "Docket") {
  console.log("RESULT: no Docket root parsed");
  process.exit(1);
}
const tried = new Set();
let accepted = 0, thrown = 0;
const clerk = [];
for (const t of committed.trials || []) {
  if (!t || t.pending || t.__c !== "Trial") continue;
  const r = clerkReview(t, facts, tried);
  clerk.push(...r.log);
  if (r.trial) { accepted++; tried.add(r.trial.tabId); } else thrown++;
}
console.log(`trials parsed: ${committed.trials?.length ?? 0} | accepted by Clerk: ${accepted} | thrown out: ${thrown}`);
for (const l of clerk) console.log(`  [${l.level}] ${l.text}`);
console.log(accepted > 0 ? "RESULT: Clerk accepted trials from the model" : "RESULT: Clerk accepted no trials");
process.exit(accepted > 0 ? 0 : 1);
