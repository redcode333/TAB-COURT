// The court's OpenUI engine. @openuidev/lang-core defines the components, generates the system
// prompt from them, and parses the model's streamed OpenUI Lang into an element tree.
import { defineComponent, createLibrary, createParser, createStreamingParser, generateSystemPrompt } from "@openuidev/lang-core";
import { z } from "zod";
import { courtRules } from "./library.js";

export const ENGINE_NAME = "@openuidev/lang-core";

const Charge = defineComponent({
  name: "Charge",
  description: "An accusation against the tab. detail must cite a concrete fact.",
  props: z.object({ name: z.string(), detail: z.string(), severity: z.enum(["low", "medium", "high"]) }),
  component: null,
});
const Plea = defineComponent({
  name: "Plea",
  description: "The tab's defence: why it deserves to live.",
  props: z.object({ argument: z.string(), strength: z.enum(["weak", "fair", "strong"]) }),
  component: null,
});
const Witness = defineComponent({
  name: "Witness",
  description: "Evidence. price: amount seen on the page. deadline: ISO date found on the page. progress: e.g. \"12%\". memory: time since last visit. duplicate: tabId of the copy. audio: only if playing sound.",
  props: z.object({
    kind: z.enum(["price", "deadline", "progress", "memory", "duplicate", "audio", "note"]),
    label: z.string(), value: z.string(), note: z.string().optional(),
  }),
  component: null,
});
const Sentence = defineComponent({
  name: "Sentence",
  description: "Recommended sentence. burn = close forever, pardon = keep and pin, exile = bookmark and close, probation = close and remind in `days` days.",
  props: z.object({ verdict: z.enum(["burn", "pardon", "exile", "probation"]), reason: z.string(), days: z.number().optional() }),
  component: null,
});
const Trial = defineComponent({
  name: "Trial",
  description: "A courtroom for one tab. nickname is a short funny case name (max 5 words).",
  props: z.object({
    tabId: z.number(), nickname: z.string(),
    // nullish: lang-core drops a component whose *required* prop is an unresolved reference. Making
    // these optional lets a not-yet-streamed child arrive as null, which toProps() shows as pending.
    charges: z.array(Charge.ref).nullish(), defense: z.array(Plea.ref).nullish(),
    witnesses: z.array(Witness.ref).nullish(), sentence: Sentence.ref.nullish(),
  }),
  component: null,
});
const Docket = defineComponent({
  name: "Docket",
  description: "Root. One Trial per defendant tab, in the order given.",
  props: z.object({ trials: z.array(Trial.ref), note: z.string().optional() }),
  component: null,
});

export const library = createLibrary({ components: [Docket, Trial, Charge, Plea, Witness, Sentence], root: "Docket" });
const schema = library.toJSONSchema();

// generateSystemPrompt takes a LibrarySpec (library.toSpec(): component signatures and descriptions),
// not the Library object itself. Passing the object renders every signature as "undefined".
export function buildSystemPrompt() {
  const official = generateSystemPrompt({ library: library.toSpec(), promptOptions: { preamble: "" } });
  return `${official}\n\n${courtRules()}`;
}

// lang-core ElementNode { type: "element", statementId, typeName, props, partial } -> the plain
// props objects the court renders. Unresolved (not yet streamed) references arrive as null.
function toProps(node) {
  if (Array.isArray(node)) return node.map(toProps);
  if (node === null || node === undefined) return { pending: true };
  if (typeof node !== "object") return node;
  if (node.type === "element") {
    const out = { __c: node.typeName };
    if (node.statementId) out.__ref = node.statementId;
    if (node.partial) out.__partial = true;
    for (const [k, v] of Object.entries(node.props || {})) out[k] = toProps(v);
    return out;
  }
  return node;
}

// Only lines that look like OpenUI Lang statements reach the parser. Local models sometimes wrap
// output in markdown fences or add a chatty first line; those are dropped instead of breaking the parse.
const isStatement = (line) => /^[A-Za-z_$][\w$]*\s*=/.test(line.trim());
// A statement can span lines (models wrap long calls). It is complete when its brackets balance
// outside strings. A column-0 "name =" line always starts a new statement, so a model that forgets
// a closing bracket can't swallow the rest of the trial.
const STARTS_AT_COLUMN_0 = /^[A-Za-z_$][\w$]*\s*=/;

export function createEngine() {
  const streaming = createStreamingParser(schema, "Docket");
  const oneShot = createParser(schema, "Docket");
  let source = "", buffer = "", clean = "", pending = "";
  let depth = 0;
  let meta = { errors: [] };
  const raw = new Map();
  const dropped = [];

  const flush = () => {
    if (!pending) return;
    clean += pending + "\n";
    raw.set(/^([A-Za-z_$][\w$]*)/.exec(pending)[1], pending);
    pending = ""; depth = 0;
  };
  const scanBrackets = (line) => {
    let inStr = false;
    for (let i = 0; i < line.length; i++) {
      const ch = line[i];
      if (inStr) { if (ch === "\\") i++; else if (ch === '"') inStr = false; continue; }
      if (ch === '"') inStr = true;
      else if (ch === "(" || ch === "[" || ch === "{") depth++;
      else if (ch === ")" || ch === "]" || ch === "}") depth--;
    }
  };
  const takeLine = (rawLine) => {
    const line = rawLine.replace(/\s+$/, "");
    if (!line.trim()) { if (pending) pending += "\n"; return; }
    const startsNew = pending ? STARTS_AT_COLUMN_0.test(line) : isStatement(line);
    if (startsNew) flush();
    if (!pending) {
      if (!isStatement(line)) { if (!line.trim().startsWith("```")) dropped.push(line.trim()); return; }
      pending = line.trim();
    } else {
      pending += "\n" + line;
    }
    scanBrackets(line);
    if (depth <= 0) flush();
  };
  const commitLines = () => {
    let i;
    while ((i = buffer.indexOf("\n")) >= 0) {
      const line = buffer.slice(0, i);
      buffer = buffer.slice(i + 1);
      takeLine(line);
    }
  };
  // the statement still streaming: a finished multi-line prefix plus the partial last line
  const partialLine = () => (pending ? pending + "\n" + buffer : isStatement(buffer) ? buffer : "");

  return {
    feed(chunk) {
      source += chunk; buffer += chunk;
      commitLines();
      streaming.set(clean + partialLine(), false);
    },
    end() {
      if (buffer.trim()) { buffer += "\n"; commitLines(); }
      flush();
      streaming.set(clean, true);
    },
    get source() { return source; },
    get buffer() { return buffer; },
    get errors() {
      return [
        ...dropped.map((l) => `Not OpenUI Lang, ignored: ${l}`),
        ...(meta.errors || []).map((e) => `${e.code} in ${e.component}${e.path ? ` (${e.path})` : ""}: ${e.message}`),
      ];
    },
    get count() { return raw.size; },
    get raw() { return raw; },
    // committed: completed lines only (what the Clerk judges); shown: includes the line still streaming
    roots() {
      const shown = streaming.getResult();
      const committed = clean ? oneShot.parse(clean) : { root: null, meta: {} };
      meta = committed.meta || meta;
      return {
        committed: committed.root ? toProps(committed.root) : null,
        shown: shown.root ? toProps(shown.root) : null,
      };
    },
  };
}
